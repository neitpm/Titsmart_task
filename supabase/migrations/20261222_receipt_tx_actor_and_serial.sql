-- ==============================================================================
-- MIGRATION: 20261222_receipt_tx_actor_and_serial.sql
-- Mục đích:
--   1. Đảm bảo public.inventory_transactions có đủ các cột:
--      performed_by_name, created_by_name, specs, material_code, unit_price, total_price.
--   2. Cập nhật RPC confirm_purchase_goods_receipt(...) ghi đầy đủ Người lập
--      (v_actor.actor_name), Số seri/Thông số (v_item->>'specs'), mã vật tư, đơn giá, thành tiền
--      vào inventory_transactions và cập nhật specs vào materials.
--   3. Backfill Người lập & Số seri cho các giao dịch nhập kho cũ từ goods_receipts/items.
-- ==============================================================================

ALTER TABLE public.inventory_transactions
  ADD COLUMN IF NOT EXISTS performed_by_name TEXT,
  ADD COLUMN IF NOT EXISTS created_by_name TEXT,
  ADD COLUMN IF NOT EXISTS specs TEXT,
  ADD COLUMN IF NOT EXISTS material_code TEXT,
  ADD COLUMN IF NOT EXISTS unit_price NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_price NUMERIC DEFAULT 0;

-- Cập nhật RPC confirm_purchase_goods_receipt
CREATE OR REPLACE FUNCTION public.confirm_purchase_goods_receipt(
  p_request_id uuid,
  p_expected_version integer DEFAULT NULL::integer,
  p_received_date date DEFAULT CURRENT_DATE,
  p_warehouse_mode text DEFAULT 'project_direct'::text,
  p_note text DEFAULT NULL::text,
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_req public.purchase_requests%ROWTYPE;
  v_actor RECORD;
  v_receipt_id UUID;
  v_receipt_code TEXT;
  v_item JSONB;
  v_pri public.purchase_request_items%ROWTYPE;
  v_qty NUMERIC;
  v_new_received NUMERIC;
  v_new_remaining NUMERIC;
  v_effective_remaining NUMERIC;
  v_gen_mat_id UUID;
  v_gen_mat_code TEXT;
  v_proj_mat_id UUID;
  v_proj_mat_code TEXT;
  v_tx_id UUID;
  v_all_received BOOLEAN;
  v_next_status TEXT;
  v_fallback_plan_id UUID;
  v_specs TEXT;
  v_unit_price NUMERIC;
  v_total_price NUMERIC;
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  SELECT * INTO v_req FROM public.purchase_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy yêu cầu mua hàng (%).', p_request_id;
  END IF;

  IF p_expected_version IS NOT NULL AND v_req.version <> p_expected_version THEN
    RAISE EXCEPTION 'Phiếu đã được cập nhật bởi người khác (version % != %). Vui lòng tải lại.', v_req.version, p_expected_version;
  END IF;

  IF v_req.status NOT IN ('ORDERED', 'PARTIAL_RECEIVED', 'SHORT_DELIVERY', 'WAREHOUSE_SYNC_ERROR') THEN
    RAISE EXCEPTION 'Phiếu ở trạng thái % không thể xác nhận nhận hàng.', v_req.status;
  END IF;

  IF NOT v_actor.is_highest
     AND NOT ('MANAGE_INVENTORY' = ANY(v_actor.permissions))
     AND NOT ('CREATE_PURCHASE_REQUEST' = ANY(v_actor.permissions))
     AND v_req.creator_id <> v_actor.actor_id THEN
    RAISE EXCEPTION 'Bạn không có quyền xác nhận nhận hàng & nhập kho.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Danh sách vật tư nhận hàng không hợp lệ.';
  END IF;

  v_receipt_code := 'PN-' || v_req.code || '-' || TO_CHAR(NOW(), 'YYMMDDHH24MISS');
  INSERT INTO public.goods_receipts (
    purchase_request_id, purchase_order_id, receipt_code, warehouse_mode, received_date, receiver_id, receiver_name, note, status
  ) VALUES (
    p_request_id, v_req.purchase_order_id, v_receipt_code, COALESCE(p_warehouse_mode, 'project_direct'),
    COALESCE(p_received_date, CURRENT_DATE), v_actor.actor_id, v_actor.actor_name, p_note, 'CONFIRMED'
  )
  RETURNING id INTO v_receipt_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'receivedQuantity')::NUMERIC, 0);
    IF v_qty <= 0 THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_pri
    FROM public.purchase_request_items
    WHERE purchase_request_id = p_request_id
      AND (id::TEXT = v_item->>'id' OR material_plan_id = v_item->>'id')
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy dòng vật tư (%) trong phiếu.', v_item->>'id';
    END IF;

    v_effective_remaining := CASE
      WHEN COALESCE(v_pri.ordered_quantity, 0) <= 0 AND COALESCE(v_pri.remaining_quantity, 0) <= 0
        THEN GREATEST(0, COALESCE(NULLIF(v_pri.approved_quantity, 0), v_pri.requested_quantity, 0) - COALESCE(v_pri.received_quantity, 0) - COALESCE(v_pri.returned_quantity, 0))
      ELSE COALESCE(v_pri.remaining_quantity, 0)
    END;

    IF v_qty > v_effective_remaining THEN
      RAISE EXCEPTION 'Số lượng thực nhận (%) của "%" vượt quá số còn chờ nhận (%).', v_qty, v_pri.name, v_effective_remaining;
    END IF;

    v_specs := NULLIF(TRIM(COALESCE(v_item->>'specs', v_pri.serial_specs, '')), '');
    v_unit_price := COALESCE(v_pri.unit_price, 0);
    v_total_price := ROUND(v_qty * v_unit_price);

    IF p_warehouse_mode = 'general_then_transfer' THEN
      SELECT id, code INTO v_gen_mat_id, v_gen_mat_code
      FROM public.materials
      WHERE project_code = 'KHO_CHUNG' AND LOWER(name) = LOWER(v_pri.name)
      LIMIT 1 FOR UPDATE;

      IF v_gen_mat_id IS NULL THEN
        v_gen_mat_code := 'KC-' || SUBSTRING(v_pri.id::TEXT, 1, 8);
        INSERT INTO public.materials (code, name, specs, unit, current_stock, status, project_code, project_name, company_id)
        VALUES (
          v_gen_mat_code,
          v_pri.name,
          v_specs,
          COALESCE(v_pri.unit, 'Cái'),
          0,
          'Kho chung',
          'KHO_CHUNG',
          'Kho chung',
          v_req.company_id
        )
        RETURNING id INTO v_gen_mat_id;
      END IF;

      INSERT INTO public.inventory_transactions (
        material_id, material_code, material_name, specs, source_or_project, type, quantity, unit, unit_price, total_price,
        date, company_id, purchase_request_id, purchase_order_id, goods_receipt_id,
        performed_by_name, created_by_name, notes
      ) VALUES (
        v_gen_mat_id, v_gen_mat_code, v_pri.name, v_specs, 'KHO_CHUNG', 'IMPORT', v_qty, COALESCE(v_pri.unit, 'Cái'), v_unit_price, v_total_price,
        COALESCE(p_received_date, CURRENT_DATE), v_req.company_id, p_request_id, v_req.purchase_order_id, v_receipt_id,
        v_actor.actor_name, v_actor.actor_name, 'Nhập Kho chung từ ' || v_req.code
      );

      INSERT INTO public.inventory_transactions (
        material_id, material_code, material_name, specs, source_or_project, type, quantity, unit, unit_price, total_price,
        date, company_id, purchase_request_id, purchase_order_id, goods_receipt_id,
        performed_by_name, created_by_name, notes
      ) VALUES (
        v_gen_mat_id, v_gen_mat_code, v_pri.name, v_specs, v_req.project_code, 'TRANSFER', v_qty, COALESCE(v_pri.unit, 'Cái'), v_unit_price, v_total_price,
        COALESCE(p_received_date, CURRENT_DATE), v_req.company_id, p_request_id, v_req.purchase_order_id, v_receipt_id,
        v_actor.actor_name, v_actor.actor_name, 'Chuyển từ Kho chung sang ' || v_req.project_code || ' (' || v_req.code || ')'
      );
    END IF;

    SELECT id, code INTO v_proj_mat_id, v_proj_mat_code
    FROM public.materials
    WHERE project_code = v_req.project_code AND LOWER(name) = LOWER(v_pri.name)
    LIMIT 1 FOR UPDATE;

    IF v_proj_mat_id IS NULL THEN
      v_proj_mat_code := 'VT-' || SUBSTRING(v_pri.id::TEXT, 1, 8);
      INSERT INTO public.materials (code, name, specs, unit, current_stock, status, project_code, project_name, company_id)
      VALUES (
        v_proj_mat_code,
        v_pri.name,
        v_specs,
        COALESCE(v_pri.unit, 'Cái'),
        v_qty,
        'Đã có hàng',
        v_req.project_code,
        COALESCE(v_req.project_name, v_req.project_code),
        v_req.company_id
      )
      RETURNING id INTO v_proj_mat_id;
    ELSE
      UPDATE public.materials
      SET current_stock = COALESCE(current_stock, 0) + v_qty,
          specs = COALESCE(v_specs, specs),
          status = 'Đã có hàng'
      WHERE id = v_proj_mat_id;
    END IF;

    INSERT INTO public.inventory_transactions (
      material_id, material_code, material_name, specs, source_or_project, type, quantity, unit, unit_price, total_price,
      date, company_id, purchase_request_id, purchase_order_id, goods_receipt_id,
      performed_by_name, created_by_name, notes
    ) VALUES (
      v_proj_mat_id, v_proj_mat_code, v_pri.name, v_specs, v_req.project_code, 'IMPORT', v_qty, COALESCE(v_pri.unit, 'Cái'), v_unit_price, v_total_price,
      COALESCE(p_received_date, CURRENT_DATE), v_req.company_id, p_request_id, v_req.purchase_order_id, v_receipt_id,
      v_actor.actor_name, v_actor.actor_name, COALESCE(NULLIF(TRIM(v_item->>'note'), ''), 'Nhập kho dự án từ ' || v_req.code)
    )
    RETURNING id INTO v_tx_id;

    INSERT INTO public.goods_receipt_items (
      goods_receipt_id, purchase_request_item_id, material_id, received_quantity, serial_specs, note, inventory_transaction_id
    ) VALUES (
      v_receipt_id, v_pri.id, v_proj_mat_id::TEXT, v_qty, v_specs, v_item->>'note', v_tx_id::TEXT
    );

    v_new_received := COALESCE(v_pri.received_quantity, 0) + v_qty;
    v_new_remaining := GREATEST(0, v_effective_remaining - v_qty);

    UPDATE public.purchase_request_items
    SET received_quantity = v_new_received,
        remaining_quantity = v_new_remaining,
        actual_received_date = COALESCE(p_received_date, CURRENT_DATE),
        serial_specs = COALESCE(v_specs, serial_specs),
        item_status = CASE WHEN v_new_remaining = 0 THEN 'Đã nhận đủ' ELSE 'Nhận một phần' END,
        updated_by = v_actor.actor_name,
        updated_at = NOW()
    WHERE id = v_pri.id;

    IF v_pri.material_plan_id IS NOT NULL AND v_pri.material_plan_id <> '' THEN
      UPDATE public.material_plans
      SET ordered_status = CASE WHEN v_new_remaining = 0 THEN 'Đã có hàng' ELSE 'Nhận một phần' END,
          expected_date = COALESCE(p_received_date::TEXT, expected_date),
          updated_by = v_actor.actor_name,
          updated_at = NOW()
      WHERE id::TEXT = v_pri.material_plan_id;
    ELSIF v_pri.stt IS NOT NULL AND v_pri.stt <> '' THEN
      SELECT id INTO v_fallback_plan_id
      FROM public.material_plans
      WHERE project_code = v_req.project_code AND stt = v_pri.stt
      LIMIT 1;

      IF v_fallback_plan_id IS NOT NULL THEN
        UPDATE public.material_plans
        SET ordered_status = CASE WHEN v_new_remaining = 0 THEN 'Đã có hàng' ELSE 'Nhận một phần' END,
            expected_date = COALESCE(p_received_date::TEXT, expected_date),
            updated_by = v_actor.actor_name,
            updated_at = NOW()
        WHERE id = v_fallback_plan_id;

        UPDATE public.purchase_request_items
        SET material_plan_id = v_fallback_plan_id::TEXT
        WHERE id = v_pri.id;
      END IF;
    END IF;
  END LOOP;

  SELECT NOT EXISTS (
    SELECT 1 FROM public.purchase_request_items
    WHERE purchase_request_id = p_request_id
      AND COALESCE(item_status, '') NOT IN ('Từ chối', 'Trả hàng', 'Đã nhận đủ')
      AND (
        COALESCE(remaining_quantity, 0) > 0
        OR COALESCE(item_status, '') IN ('Đang giao', 'Đang giao hàng', 'Nhận một phần', 'Giao thiếu', 'Đang đặt hàng', 'Chờ đặt hàng')
        OR GREATEST(
          0,
          COALESCE(NULLIF(ordered_quantity, 0), NULLIF(approved_quantity, 0), requested_quantity, 0)
          - COALESCE(received_quantity, 0)
          - COALESCE(returned_quantity, 0)
        ) > 0
      )
  ) INTO v_all_received;

  v_next_status := CASE WHEN v_all_received THEN 'RECEIVED' ELSE 'PARTIAL_RECEIVED' END;

  UPDATE public.purchase_requests
  SET status = v_next_status,
      warehouse_mode = COALESCE(p_warehouse_mode, warehouse_mode),
      goods_receipt_id = v_receipt_id,
      version = version + 1,
      updated_by = v_actor.actor_name,
      updated_at = NOW()
  WHERE id = p_request_id;

  INSERT INTO public.purchase_request_history (
    purchase_request_id, action, actor_id, actor_name, actor_role, prev_status, next_status, reason, quantity_snapshot
  ) VALUES (
    p_request_id,
    CASE WHEN v_all_received THEN 'RECEIVE_FULL' ELSE 'RECEIVE_PARTIAL' END,
    v_actor.actor_id,
    v_actor.actor_name,
    v_actor.actor_role,
    v_req.status,
    v_next_status,
    COALESCE(p_note, v_receipt_code),
    p_items
  );

  RETURN public.get_purchase_request_full(p_request_id);
END;
$function$;

-- Backfill Người lập & Số seri cho các giao dịch cũ từ goods_receipts / goods_receipt_items / materials
UPDATE public.inventory_transactions it
SET performed_by_name = COALESCE(NULLIF(TRIM(it.performed_by_name), ''), gr.receiver_name),
    created_by_name = COALESCE(NULLIF(TRIM(it.created_by_name), ''), gr.receiver_name)
FROM public.goods_receipts gr
WHERE it.goods_receipt_id = gr.id
  AND (it.performed_by_name IS NULL OR TRIM(it.performed_by_name) = '');

UPDATE public.inventory_transactions it
SET specs = COALESCE(NULLIF(TRIM(it.specs), ''), NULLIF(TRIM(gri.serial_specs), ''))
FROM public.goods_receipt_items gri
WHERE gri.inventory_transaction_id = it.id::TEXT
  AND (it.specs IS NULL OR TRIM(it.specs) = '')
  AND gri.serial_specs IS NOT NULL
  AND TRIM(gri.serial_specs) <> '';

UPDATE public.inventory_transactions it
SET material_code = COALESCE(NULLIF(TRIM(it.material_code), ''), m.code),
    specs = COALESCE(NULLIF(TRIM(it.specs), ''), NULLIF(TRIM(m.specs), ''))
FROM public.materials m
WHERE it.material_id = m.id
  AND ((it.material_code IS NULL OR TRIM(it.material_code) = '') OR (it.specs IS NULL OR TRIM(it.specs) = ''));
