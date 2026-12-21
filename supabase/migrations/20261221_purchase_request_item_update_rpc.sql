-- Migration: Support per-item updates (UPDATE_ITEMS) & direct APPROVE from PENDING_CHECK in transition_purchase_request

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
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  SELECT * INTO v_req FROM public.purchase_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy yêu cầu mua hàng (%).', p_request_id;
  END IF;

  IF p_expected_version IS NOT NULL AND v_req.version <> p_expected_version THEN
    RAISE EXCEPTION 'Phiếu đã được cập nhật bởi người khác (version % != %). Vui lòng làm mới.', v_req.version, p_expected_version;
  END IF;

  -- Chặn người tạo tự kiểm tra hoặc tự phê duyệt (kể cả thao tác từng dòng UPDATE_ITEMS)
  IF p_action IN ('CHECK', 'APPROVE', 'UPDATE_ITEMS') AND v_req.creator_id = v_actor.actor_id THEN
    RAISE EXCEPTION 'Người lập phiếu không được tự kiểm tra hoặc tự phê duyệt phiếu của chính mình.';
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
