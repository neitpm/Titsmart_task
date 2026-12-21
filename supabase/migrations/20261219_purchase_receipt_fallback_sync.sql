-- Migration: Fallback sync material_plans by (project_code, stt) when material_plan_id is NULL
-- Note: Run this in Supabase SQL Editor.

-- 1. Preview legacy purchase_request_items missing material_plan_id
-- SELECT pri.id, pr.project_code, pri.stt, pri.name, mp.id AS matched_plan_id
-- FROM public.purchase_request_items pri
-- JOIN public.purchase_requests pr ON pr.id = pri.purchase_request_id
-- JOIN public.material_plans mp ON mp.project_code = pr.project_code AND mp.stt = pri.stt
-- WHERE (pri.material_plan_id IS NULL OR pri.material_plan_id = '')
--   AND pri.stt IS NOT NULL AND pri.stt <> '';

-- 2. Backfill legacy purchase_request_items.material_plan_id
UPDATE public.purchase_request_items pri
SET material_plan_id = mp.id::TEXT
FROM public.purchase_requests pr
JOIN public.material_plans mp ON mp.project_code = pr.project_code
WHERE pri.purchase_request_id = pr.id
  AND mp.stt = pri.stt
  AND (pri.material_plan_id IS NULL OR pri.material_plan_id = '')
  AND pri.stt IS NOT NULL
  AND pri.stt <> '';

-- 3. Update confirm_purchase_goods_receipt RPC with (project_code, stt) fallback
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
  v_proj_mat_id UUID;
  v_tx_id UUID;
  v_all_received BOOLEAN;
  v_next_status TEXT;
  v_fallback_plan_id UUID;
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

    IF p_warehouse_mode = 'general_then_transfer' THEN
      SELECT id INTO v_gen_mat_id
      FROM public.materials
      WHERE project_code = 'KHO_CHUNG' AND LOWER(name) = LOWER(v_pri.name)
      LIMIT 1 FOR UPDATE;

      IF v_gen_mat_id IS NULL THEN
        INSERT INTO public.materials (code, name, unit, current_stock, status, project_code, project_name, company_id)
        VALUES (
          'KC-' || SUBSTRING(v_pri.id::TEXT, 1, 8),
          v_pri.name,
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
        material_id, material_name, source_or_project, type, quantity, unit, date, company_id,
        purchase_request_id, purchase_order_id, goods_receipt_id, notes
      ) VALUES (
        v_gen_mat_id, v_pri.name, 'KHO_CHUNG', 'IMPORT', v_qty, COALESCE(v_pri.unit, 'Cái'),
        COALESCE(p_received_date, CURRENT_DATE), v_req.company_id,
        p_request_id, v_req.purchase_order_id, v_receipt_id,
        'Nhập Kho chung từ ' || v_req.code
      );

      INSERT INTO public.inventory_transactions (
        material_id, material_name, source_or_project, type, quantity, unit, date, company_id,
        purchase_request_id, purchase_order_id, goods_receipt_id, notes
      ) VALUES (
        v_gen_mat_id, v_pri.name, v_req.project_code, 'TRANSFER', v_qty, COALESCE(v_pri.unit, 'Cái'),
        COALESCE(p_received_date, CURRENT_DATE), v_req.company_id,
        p_request_id, v_req.purchase_order_id, v_receipt_id,
        'Chuyển từ Kho chung sang ' || v_req.project_code || ' (' || v_req.code || ')'
      );
    END IF;

    SELECT id INTO v_proj_mat_id
    FROM public.materials
    WHERE project_code = v_req.project_code AND LOWER(name) = LOWER(v_pri.name)
    LIMIT 1 FOR UPDATE;

    IF v_proj_mat_id IS NULL THEN
      INSERT INTO public.materials (code, name, unit, current_stock, status, project_code, project_name, company_id)
      VALUES (
        'VT-' || SUBSTRING(v_pri.id::TEXT, 1, 8),
        v_pri.name,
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
          status = 'Đã có hàng'
      WHERE id = v_proj_mat_id;
    END IF;

    INSERT INTO public.inventory_transactions (
      material_id, material_name, source_or_project, type, quantity, unit, date, company_id,
      purchase_request_id, purchase_order_id, goods_receipt_id, notes
    ) VALUES (
      v_proj_mat_id, v_pri.name, v_req.project_code, 'IMPORT', v_qty, COALESCE(v_pri.unit, 'Cái'),
      COALESCE(p_received_date, CURRENT_DATE), v_req.company_id,
      p_request_id, v_req.purchase_order_id, v_receipt_id,
      COALESCE(v_item->>'note', 'Nhập kho dự án từ ' || v_req.code)
    )
    RETURNING id INTO v_tx_id;

    INSERT INTO public.goods_receipt_items (
      goods_receipt_id, purchase_request_item_id, material_id, received_quantity, serial_specs, note, inventory_transaction_id
    ) VALUES (
      v_receipt_id, v_pri.id, v_proj_mat_id::TEXT, v_qty, v_item->>'specs', v_item->>'note', v_tx_id::TEXT
    );

    v_new_received := COALESCE(v_pri.received_quantity, 0) + v_qty;
    v_new_remaining := GREATEST(0, v_effective_remaining - v_qty);

    UPDATE public.purchase_request_items
    SET received_quantity = v_new_received,
        remaining_quantity = v_new_remaining,
        actual_received_date = COALESCE(p_received_date, CURRENT_DATE),
        serial_specs = COALESCE(v_item->>'specs', serial_specs),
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
