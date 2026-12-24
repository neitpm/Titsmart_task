-- ============================================================================
-- Migration: 20261224_enforce_purchase_payment_before_receive.sql
-- Mục tiêu:
--   1. Bổ sung payment_terms ('PREPAID' | 'CREDIT'), payment_status, paid_amount
--      trên purchase_request_items.
--   2. Cập nhật RPC transition_purchase_request để lưu payment_terms & payment_status
--      khi Đặt hàng (ORDER) / cập nhật item.
--   3. Khóa chặt RPC confirm_purchase_goods_receipt: chặn nhận hàng nhập kho nếu
--      vật tư là PREPAID mà chưa thanh toán (hoặc chưa được Kế toán chi tiền).
-- ============================================================================

ALTER TABLE public.purchase_request_items
  ADD COLUMN IF NOT EXISTS payment_terms TEXT NOT NULL DEFAULT 'PREPAID',
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'UNPAID',
  ADD COLUMN IF NOT EXISTS paid_amount NUMERIC NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.transition_purchase_request(
  p_request_id UUID,
  p_action TEXT,
  p_expected_version INTEGER DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_items_patch JSONB DEFAULT NULL,
  p_po_data JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_req public.purchase_requests%ROWTYPE;
  v_actor RECORD;
  v_next_status TEXT;
  v_po_id UUID;
  v_creator_rank INTEGER := 3;
  v_creator_level TEXT := '';
  v_creator_role TEXT := '';
  v_creator_company_role TEXT := '';
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  SELECT * INTO v_req FROM public.purchase_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy yêu cầu mua hàng (%).', p_request_id;
  END IF;

  IF p_expected_version IS NOT NULL AND v_req.version <> p_expected_version THEN
    RAISE EXCEPTION 'Phiếu đã được cập nhật bởi người khác (version % != %). Vui lòng làm mới.', v_req.version, p_expected_version;
  END IF;

  -- Cấp 1 (is_highest) được phép tự kiểm tra / tự phê duyệt phiếu của chính mình; cấp dưới bị chặn
  IF p_action IN ('CHECK', 'APPROVE', 'UPDATE_ITEMS')
     AND v_req.creator_id = v_actor.actor_id
     AND NOT v_actor.is_highest THEN
    RAISE EXCEPTION 'Người lập phiếu không được tự kiểm tra hoặc tự phê duyệt phiếu của chính mình.';
  END IF;

  -- Xác định thứ bậc của người lập phiếu để chặn Cấp 2 ghi đè Cấp 1
  SELECT
    LOWER(TRIM(COALESCE(e.role_level, ''))),
    LOWER(COALESCE(e.role, '') || ' ' || COALESCE(e.title, '')),
    LOWER(COALESCE(to_jsonb(e)->>'company_role', ''))
  INTO v_creator_level, v_creator_role, v_creator_company_role
  FROM public.engineers e
  WHERE e.id::TEXT = v_req.creator_id OR e.auth_user_id::TEXT = v_req.creator_id
  LIMIT 1;

  IF v_creator_level IN ('level1', '1', 'cap_1', 'cấp 1')
     OR v_creator_company_role = 'company_admin'
     OR (v_creator_level = '' AND (v_creator_role LIKE '%giám đốc%' OR v_creator_role LIKE '%chủ tịch%') AND v_creator_role NOT LIKE '%tổ trưởng%') THEN
    v_creator_rank := 1;
  END IF;

  IF v_creator_rank = 1 AND NOT v_actor.is_highest THEN
    IF p_action IN ('REJECT', 'CANCEL', 'PAUSE') THEN
      RAISE EXCEPTION 'Không đủ thẩm quyền: Cấp dưới không được từ chối, hủy hoặc tạm dừng phiếu của Cấp 1.';
    END IF;
    IF p_action IN ('CHECK', 'APPROVE', 'UPDATE_ITEMS')
       AND COALESCE(v_req.checker_id, '') <> v_actor.actor_id
       AND COALESCE(v_req.reviewer_id, '') <> v_actor.actor_id THEN
      RAISE EXCEPTION 'Không đủ thẩm quyền: Cấp dưới không được can thiệp phiếu của Cấp 1 khi không được chỉ định.';
    END IF;
  END IF;

  IF p_action = 'CHECK' THEN
    IF v_req.status <> 'PENDING_CHECK' THEN
      RAISE EXCEPTION 'Chỉ phiếu ở trạng thái Chờ kiểm tra kỹ thuật mới được xác nhận kiểm tra.';
    END IF;
    IF NOT v_actor.is_highest AND v_req.checker_id IS NOT NULL AND v_req.checker_id <> '' AND v_req.checker_id <> v_actor.actor_id THEN
      RAISE EXCEPTION 'Bạn không phải người kiểm tra được phân công cho phiếu này.';
    END IF;
    v_next_status := 'CHECKED_WAITING_APPROVAL';

  ELSIF p_action = 'APPROVE' THEN
    IF v_req.status NOT IN ('PENDING_CHECK', 'CHECKED_WAITING_APPROVAL', 'RE_APPROVAL_REQUIRED') THEN
      RAISE EXCEPTION 'Phiếu không ở trạng thái Chờ kiểm tra hoặc Chờ phê duyệt.';
    END IF;
    IF NOT v_actor.is_highest
       AND NOT ('APPROVE_PURCHASE_ORDER' = ANY(v_actor.permissions))
       AND (v_req.reviewer_id IS NULL OR v_req.reviewer_id = '' OR v_req.reviewer_id <> v_actor.actor_id) THEN
      RAISE EXCEPTION 'Bạn không có quyền phê duyệt phiếu mua hàng này.';
    END IF;
    v_next_status := 'APPROVED';

  ELSIF p_action = 'UPDATE_ITEMS' THEN
    IF v_req.status IN ('COMPLETED', 'CANCELLED', 'REJECTED') THEN
      RAISE EXCEPTION 'Không thể cập nhật mục vật tư của phiếu đã kết thúc.';
    END IF;
    IF NOT v_actor.is_highest
       AND COALESCE(v_req.checker_id, '') <> v_actor.actor_id
       AND COALESCE(v_req.reviewer_id, '') <> v_actor.actor_id
       AND NOT ('APPROVE_PURCHASE_ORDER' = ANY(v_actor.permissions)) THEN
      RAISE EXCEPTION 'Bạn không có quyền cập nhật mục vật tư cho phiếu này.';
    END IF;
    v_next_status := v_req.status;

  ELSIF p_action = 'ORDER' THEN
    IF v_req.status NOT IN ('APPROVED', 'ORDERED', 'PARTIAL_RECEIVED') THEN
      RAISE EXCEPTION 'Chỉ phiếu Đã duyệt – chờ đặt hàng hoặc Đang đặt/nhận hàng mới được xác nhận đặt hàng.';
    END IF;
    IF NOT v_actor.is_highest
       AND NOT ('CREATE_PURCHASE_REQUEST' = ANY(v_actor.permissions))
       AND NOT ('APPROVE_PURCHASE_ORDER' = ANY(v_actor.permissions))
       AND NOT ('MANAGE_INVENTORY' = ANY(v_actor.permissions))
       AND (v_req.purchaser_id IS NULL OR v_req.purchaser_id <> v_actor.actor_id) THEN
      RAISE EXCEPTION 'Bạn không có quyền xác nhận đặt hàng cho phiếu này.';
    END IF;
    v_next_status := 'ORDERED';

    INSERT INTO public.purchase_orders (
      purchase_request_id, po_code, supplier_name, total_amount, vat_amount, expected_date, doc_url, doc_name, created_by_id, created_by
    ) VALUES (
      p_request_id,
      COALESCE(p_po_data->>'poCode', 'PO-' || v_req.code),
      COALESCE(p_po_data->>'supplierName', ''),
      COALESCE((p_po_data->>'totalAmount')::NUMERIC, 0),
      COALESCE((p_po_data->>'vatAmount')::NUMERIC, 0),
      COALESCE((p_po_data->>'expectedDate')::DATE, v_req.needed_date),
      p_po_data->>'docUrl',
      p_po_data->>'docName',
      v_actor.actor_id,
      v_actor.actor_name
    )
    RETURNING id INTO v_po_id;

  ELSIF p_action = 'RECONCILE' THEN
    IF v_req.status <> 'RECEIVED' THEN
      RAISE EXCEPTION 'Chỉ phiếu Đã nhận đủ mới được chuyển sang Đối soát chứng từ.';
    END IF;
    v_next_status := 'DOCUMENT_RECONCILIATION';

  ELSIF p_action = 'COMPLETE' THEN
    IF v_req.status NOT IN ('RECEIVED', 'DOCUMENT_RECONCILIATION') THEN
      RAISE EXCEPTION 'Phiếu chưa đủ điều kiện Hoàn tất.';
    END IF;
    v_next_status := 'COMPLETED';

  ELSIF p_action = 'REJECT' THEN
    IF v_req.status IN ('COMPLETED', 'CANCELLED', 'REJECTED') THEN
      RAISE EXCEPTION 'Không thể từ chối phiếu đã kết thúc.';
    END IF;
    IF NOT v_actor.is_highest
       AND COALESCE(v_req.checker_id, '') <> v_actor.actor_id
       AND COALESCE(v_req.reviewer_id, '') <> v_actor.actor_id
       AND NOT ('APPROVE_PURCHASE_ORDER' = ANY(v_actor.permissions)) THEN
      RAISE EXCEPTION 'Bạn không có quyền từ chối phiếu này.';
    END IF;
    v_next_status := 'REJECTED';

  ELSIF p_action = 'CANCEL' THEN
    IF v_req.status IN ('ORDERED', 'PARTIAL_RECEIVED', 'RECEIVED', 'COMPLETED') THEN
      RAISE EXCEPTION 'Không thể hủy phiếu đã đặt hàng hoặc đã nhập kho.';
    END IF;
    IF NOT v_actor.is_highest AND v_req.creator_id <> v_actor.actor_id THEN
      RAISE EXCEPTION 'Chỉ người tạo hoặc quản trị cấp cao mới có quyền hủy phiếu.';
    END IF;
    v_next_status := 'CANCELLED';

  ELSIF p_action = 'PAUSE' THEN
    v_next_status := 'PAUSED';
  ELSIF p_action = 'REQUEST_REAPPROVAL' THEN
    v_next_status := 'RE_APPROVAL_REQUIRED';
  ELSE
    RAISE EXCEPTION 'Hành động không hợp lệ: %', p_action;
  END IF;

  UPDATE public.purchase_requests
  SET status = v_next_status,
      purchase_order_id = COALESCE(v_po_id, purchase_order_id),
      version = version + 1,
      updated_by = v_actor.actor_name,
      updated_at = NOW()
  WHERE id = p_request_id;

  IF p_items_patch IS NOT NULL AND jsonb_typeof(p_items_patch) = 'array' THEN
    UPDATE public.purchase_request_items AS pri
    SET item_status = COALESCE(patch->>'itemStatus', pri.item_status),
        approved_quantity = COALESCE((patch->>'approvedQuantity')::NUMERIC, pri.approved_quantity),
        ordered_quantity = COALESCE((patch->>'orderedQuantity')::NUMERIC, pri.ordered_quantity),
        remaining_quantity = COALESCE(
          (patch->>'remainingQuantity')::NUMERIC,
          GREATEST(0, COALESCE((patch->>'orderedQuantity')::NUMERIC, pri.ordered_quantity) - pri.received_quantity - pri.returned_quantity)
        ),
        supplier_name = COALESCE(patch->>'supplierName', pri.supplier_name),
        unit_price = COALESCE((patch->>'unitPrice')::NUMERIC, pri.unit_price),
        vat_percent = COALESCE((patch->>'vatPercent')::NUMERIC, pri.vat_percent),
        total_amount = COALESCE((patch->>'totalAmount')::NUMERIC, pri.total_amount),
        paid_amount = COALESCE((patch->>'paidAmount')::NUMERIC, pri.paid_amount),
        payment_terms = COALESCE(NULLIF(TRIM(patch->>'paymentTerms'), ''), pri.payment_terms),
        payment_status = CASE
          WHEN COALESCE((patch->>'paidAmount')::NUMERIC, pri.paid_amount, 0) > 0 THEN
            COALESCE(
              NULLIF(TRIM(patch->>'paymentStatus'), ''),
              CASE
                WHEN COALESCE((patch->>'totalAmount')::NUMERIC, pri.total_amount, 0) > 0
                     AND COALESCE((patch->>'paidAmount')::NUMERIC, pri.paid_amount, 0) < COALESCE((patch->>'totalAmount')::NUMERIC, pri.total_amount, 0)
                  THEN 'PARTIAL_PAID'
                ELSE 'SELF_PAID_UNDER_5M'
              END
            )
          ELSE COALESCE(NULLIF(TRIM(patch->>'paymentStatus'), ''), pri.payment_status)
        END,
        expected_date = COALESCE((patch->>'expectedDate')::DATE, pri.expected_date),
        doc_type = COALESCE(patch->>'docType', pri.doc_type),
        attachment_url = COALESCE(patch->>'attachmentUrl', pri.attachment_url),
        attachment_name = COALESCE(patch->>'attachmentName', pri.attachment_name),
        note = COALESCE(patch->>'note', patch->>'supplierNote', pri.note),
        updated_by = v_actor.actor_name,
        updated_at = NOW()
    FROM jsonb_array_elements(p_items_patch) AS patch
    WHERE pri.purchase_request_id = p_request_id
      AND (pri.id::TEXT = patch->>'id' OR pri.material_plan_id = patch->>'id');
  END IF;

  INSERT INTO public.purchase_request_history (
    purchase_request_id, action, actor_id, actor_name, actor_role, prev_status, next_status, reason
  ) VALUES (
    p_request_id, p_action, v_actor.actor_id, v_actor.actor_name, v_actor.actor_role, v_req.status, v_next_status, p_note
  );

  RETURN public.get_purchase_request_full(p_request_id);
END;
$$;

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

    -- Khóa chặt quy trình: PREPAID phải thanh toán (hoặc được Kế toán xác nhận chi tiền) trước khi Nhận hàng
    IF COALESCE(v_pri.payment_terms, 'PREPAID') <> 'CREDIT'
       AND COALESCE(v_pri.paid_amount, 0) <= 0
       AND COALESCE(v_pri.payment_status, 'UNPAID') NOT IN ('SELF_PAID_UNDER_5M', 'PAID_BY_ACCOUNTANT', 'PARTIAL_PAID')
       AND COALESCE(v_req.paid_amount, 0) <= 0
       AND COALESCE(v_req.payment_status, 'UNPAID') NOT IN ('SELF_PAID_UNDER_5M', 'PAID_BY_ACCOUNTANT', 'PARTIAL_PAID') THEN
      RAISE EXCEPTION 'Vật tư "%" chưa được thanh toán (hoặc chưa được Kế toán xác nhận chi tiền). Vui lòng hoàn tất bước Thanh toán trước khi Nhận hàng.', v_pri.name;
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
