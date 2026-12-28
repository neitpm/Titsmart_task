-- 1. Đối soát & sửa lại các đơn mua hàng lỡ bị cộng đúp paid_amount > tổng tiền đơn hàng (bao gồm YCMH-277186)
WITH order_totals AS (
  SELECT
    pr.id,
    pr.code,
    pr.paid_amount,
    COALESCE(SUM(COALESCE(NULLIF(pri.total_amount, 0), pri.unit_price * COALESCE(NULLIF(pri.ordered_quantity, 0), NULLIF(pri.approved_quantity, 0), pri.requested_quantity, 0))), 0) AS total_order
  FROM public.purchase_requests pr
  LEFT JOIN public.purchase_request_items pri ON pri.purchase_request_id = pr.id
  GROUP BY pr.id, pr.code, pr.paid_amount
)
UPDATE public.purchase_requests pr
SET
  paid_amount = ot.total_order,
  updated_at = NOW()
FROM order_totals ot
WHERE pr.id = ot.id
  AND ot.total_order > 0
  AND pr.paid_amount > ot.total_order;

-- Đồng bộ lại paid_amount trên từng dòng item nếu item bị cộng vượt total_amount
UPDATE public.purchase_request_items
SET paid_amount = total_amount
WHERE total_amount > 0
  AND paid_amount > total_amount;

-- 2. Khóa chỉnh sửa số tiền trên phiếu Cấp quỹ khi đã chuyển tiền / đã có UNC
CREATE OR REPLACE FUNCTION public.update_fund_request_details(
  p_request_id UUID,
  p_amount NUMERIC DEFAULT NULL,
  p_purpose TEXT DEFAULT NULL,
  p_needed_date DATE DEFAULT NULL,
  p_project_code TEXT DEFAULT NULL,
  p_project_name TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.fund_requests%ROWTYPE;
  v_actor RECORD;
  v_is_creator BOOLEAN := FALSE;
  v_next_amount NUMERIC;
  v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  SELECT * INTO v_req FROM public.fund_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy yêu cầu cấp quỹ (%).', p_request_id;
  END IF;

  IF v_req.status IN ('TRANSFERRED_WAITING_CONFIRMATION', 'COMPLETED')
     OR COALESCE(TRIM(v_req.transfer_doc_url), '') <> '' THEN
    RAISE EXCEPTION 'Phiếu đã chuyển tiền hoặc đã có UNC, không thể chỉnh sửa số tiền!';
  END IF;

  IF v_req.status NOT IN ('DRAFT', 'PENDING_CHECK', 'CHECKED_WAITING_APPROVAL', 'NEED_MORE_INFO') THEN
    RAISE EXCEPTION 'Chỉ phiếu chưa duyệt chi mới được chỉnh sửa nội dung (%).', v_req.status;
  END IF;

  v_is_creator := COALESCE(v_req.creator_id, '') = v_actor.actor_id
    OR LOWER(TRIM(COALESCE(v_req.creator_name, ''))) = LOWER(TRIM(COALESCE(v_actor.actor_name, '')));

  IF NOT v_actor.is_highest AND NOT v_is_creator THEN
    RAISE EXCEPTION 'Chỉ người lập phiếu hoặc Cấp 1 mới được chỉnh sửa phiếu cấp quỹ.';
  END IF;

  v_next_amount := COALESCE(p_amount, v_req.amount);
  IF v_next_amount IS NULL OR v_next_amount <= 0 THEN
    RAISE EXCEPTION 'Số tiền đề nghị phải lớn hơn 0.';
  END IF;

  UPDATE public.fund_requests
  SET amount = v_next_amount,
      purpose = COALESCE(NULLIF(TRIM(COALESCE(p_purpose, '')), ''), purpose),
      needed_date = COALESCE(p_needed_date, needed_date),
      project_code = COALESCE(NULLIF(TRIM(COALESCE(p_project_code, '')), ''), project_code),
      project_name = COALESCE(NULLIF(TRIM(COALESCE(p_project_name, '')), ''), project_name),
      note = COALESCE(p_note, note),
      version = version + 1,
      updated_by = v_actor.actor_name,
      updated_at = NOW()
  WHERE id = p_request_id;

  v_reason := 'Chỉnh sửa nội dung phiếu'
    || CASE WHEN v_next_amount <> v_req.amount THEN ' (Số tiền: ' || v_req.amount::TEXT || ' -> ' || v_next_amount::TEXT || ')' ELSE '' END;

  INSERT INTO public.fund_request_history (
    fund_request_id, action, actor_id, actor_name, actor_role, prev_status, next_status,
    reason, amount_snapshot
  ) VALUES (
    p_request_id, 'EDIT_DETAILS', v_actor.actor_id, v_actor.actor_name, v_actor.actor_role, v_req.status, v_req.status,
    v_reason, v_next_amount
  );

  RETURN public.get_fund_request_full(p_request_id);
END;
$$;

-- 3. Khóa sửa p_transfer_amount trong review_fund_request nếu đã có chứng từ UNC
CREATE OR REPLACE FUNCTION public.review_fund_request(
  p_request_id UUID,
  p_target_status TEXT,
  p_expected_version INTEGER DEFAULT NULL,
  p_accountant_id TEXT DEFAULT NULL,
  p_accountant_name TEXT DEFAULT NULL,
  p_transfer_amount NUMERIC DEFAULT NULL,
  p_transfer_date DATE DEFAULT NULL,
  p_transaction_code TEXT DEFAULT NULL,
  p_transfer_doc_url TEXT DEFAULT NULL,
  p_transfer_note TEXT DEFAULT NULL,
  p_received_amount NUMERIC DEFAULT NULL,
  p_signature TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.fund_requests%ROWTYPE;
  v_actor RECORD;
  v_next_status TEXT := p_target_status;
  v_prev_before_info TEXT;
  v_creator_rank INTEGER := 3;
  v_creator_level TEXT := '';
  v_creator_role TEXT := '';
  v_creator_company_role TEXT := '';
  v_is_reassign BOOLEAN := FALSE;
  v_history_reason TEXT := p_note;
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  SELECT * INTO v_req FROM public.fund_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy yêu cầu cấp quỹ (%).', p_request_id;
  END IF;

  IF p_expected_version IS NOT NULL AND v_req.version <> p_expected_version THEN
    RAISE EXCEPTION 'Phiếu cấp quỹ đã được cập nhật bởi người khác (version % != %). Vui lòng tải lại.', v_req.version, p_expected_version;
  END IF;

  IF v_req.status IN ('COMPLETED', 'REJECTED') THEN
    RAISE EXCEPTION 'Phiếu cấp quỹ đã kết thúc (%). Không thể thao tác thêm.', v_req.status;
  END IF;

  IF COALESCE(TRIM(v_req.transfer_doc_url), '') <> ''
     AND p_transfer_amount IS NOT NULL
     AND p_transfer_amount <> v_req.transfer_amount THEN
    RAISE EXCEPTION 'Đã có chứng từ UNC, không được sửa số tiền thực chuyển!';
  END IF;

  -- Cấp 1 (is_highest) được phép tự kiểm tra / tự phê duyệt phiếu của chính mình; cấp dưới bị chặn
  IF v_next_status IN ('CHECKED_WAITING_APPROVAL', 'APPROVED_WAITING_ACCOUNTING')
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
    IF v_next_status = 'REJECTED' THEN
      RAISE EXCEPTION 'Không đủ thẩm quyền: Cấp dưới không được từ chối phiếu cấp quỹ của Cấp 1.';
    END IF;
    IF v_next_status IN ('CHECKED_WAITING_APPROVAL', 'APPROVED_WAITING_ACCOUNTING')
       AND COALESCE(v_req.checker_id, '') <> v_actor.actor_id
       AND COALESCE(v_req.reviewer_id, '') <> v_actor.actor_id THEN
      RAISE EXCEPTION 'Không đủ thẩm quyền: Cấp dưới không được can thiệp phiếu cấp quỹ của Cấp 1 khi không được chỉ định.';
    END IF;
  END IF;

  IF v_next_status = 'PENDING_CHECK' THEN
    IF v_req.status NOT IN ('DRAFT', 'NEED_MORE_INFO') THEN
      RAISE EXCEPTION 'Không thể chuyển từ % sang PENDING_CHECK.', v_req.status;
    END IF;
    v_prev_before_info := NULL;

  ELSIF v_next_status = 'CHECKED_WAITING_APPROVAL' THEN
    IF v_req.status NOT IN ('PENDING_CHECK', 'NEED_MORE_INFO') THEN
      RAISE EXCEPTION 'Chỉ phiếu Chờ kiểm tra mới được xác nhận kiểm tra.';
    END IF;
    IF NOT v_actor.is_highest AND v_req.checker_id IS NOT NULL AND v_req.checker_id <> '' AND v_req.checker_id <> v_actor.actor_id THEN
      RAISE EXCEPTION 'Bạn không phải người kiểm tra được phân công.';
    END IF;
    v_prev_before_info := NULL;

  ELSIF v_next_status = 'APPROVED_WAITING_ACCOUNTING' THEN
    IF v_req.status IN ('APPROVED_WAITING_ACCOUNTING', 'ACCOUNTING_PROCESSING')
       AND NULLIF(TRIM(COALESCE(p_accountant_id, '')), '') IS NOT NULL
       AND (v_actor.is_highest OR ('APPROVE_FUND_REQUEST' = ANY(v_actor.permissions))) THEN
      v_is_reassign := TRUE;
      v_history_reason := COALESCE(
        NULLIF(TRIM(COALESCE(p_note, '')), ''),
        'Phân công / Chuyển kế toán xử lý: ' || COALESCE(NULLIF(TRIM(COALESCE(p_accountant_name, '')), ''), p_accountant_id)
      );
    ELSIF v_req.status NOT IN ('CHECKED_WAITING_APPROVAL', 'NEED_MORE_INFO') THEN
      RAISE EXCEPTION 'Phiếu phải qua bước kiểm tra trước khi phê duyệt.';
    END IF;

    IF NOT v_actor.is_highest
       AND NOT ('APPROVE_FUND_REQUEST' = ANY(v_actor.permissions))
       AND (v_req.reviewer_id IS NULL OR v_req.reviewer_id <> v_actor.actor_id) THEN
      RAISE EXCEPTION 'Bạn không có quyền phê duyệt cấp quỹ.';
    END IF;
    v_prev_before_info := NULL;

  ELSIF v_next_status = 'ACCOUNTING_PROCESSING' THEN
    IF v_req.status <> 'APPROVED_WAITING_ACCOUNTING' THEN
      RAISE EXCEPTION 'Chỉ phiếu Đã duyệt chờ kế toán mới được tiếp nhận xử lý.';
    END IF;
    IF NOT v_actor.is_highest
       AND NOT ('PROCESS_FUND_TRANSFER' = ANY(v_actor.permissions))
       AND (v_req.accountant_id IS NULL OR v_req.accountant_id <> v_actor.actor_id) THEN
      RAISE EXCEPTION 'Chỉ kế toán hoặc cấp có thẩm quyền mới được tiếp nhận chuyển tiền.';
    END IF;

  ELSIF v_next_status = 'TRANSFERRED_WAITING_CONFIRMATION' THEN
    IF v_req.status NOT IN ('APPROVED_WAITING_ACCOUNTING', 'ACCOUNTING_PROCESSING') THEN
      RAISE EXCEPTION 'Phiếu chưa được duyệt chi hoặc chưa ở bước chuyển tiền.';
    END IF;
    IF NOT v_actor.is_highest
       AND NOT ('PROCESS_FUND_TRANSFER' = ANY(v_actor.permissions))
       AND (v_req.accountant_id IS NULL OR v_req.accountant_id <> v_actor.actor_id) THEN
      RAISE EXCEPTION 'Chỉ kế toán hoặc cấp có thẩm quyền mới được xác nhận chuyển tiền.';
    END IF;

  ELSIF v_next_status = 'COMPLETED' THEN
    IF v_req.status <> 'TRANSFERRED_WAITING_CONFIRMATION' THEN
      RAISE EXCEPTION 'Chỉ phiếu Đã chuyển khoản – chờ xác nhận mới được xác nhận đã nhận tiền.';
    END IF;
    IF NOT v_actor.is_highest
       AND COALESCE(v_req.creator_id, '') <> v_actor.actor_id
       AND LOWER(TRIM(COALESCE(v_req.creator_name, ''))) <> LOWER(TRIM(COALESCE(v_actor.actor_name, ''))) THEN
      RAISE EXCEPTION 'Chỉ người nhận/người lập phiếu hoặc lãnh đạo mới được xác nhận đã nhận tiền.';
    END IF;

  ELSIF v_next_status = 'NEED_MORE_INFO' THEN
    v_prev_before_info := v_req.status;

  ELSIF v_next_status = 'REJECTED' THEN
    IF NOT v_actor.is_highest
       AND v_req.checker_id <> v_actor.actor_id
       AND v_req.reviewer_id <> v_actor.actor_id
       AND NOT ('APPROVE_FUND_REQUEST' = ANY(v_actor.permissions)) THEN
      RAISE EXCEPTION 'Bạn không có quyền từ chối phiếu cấp quỹ này.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Trạng thái đích không hợp lệ: %', v_next_status;
  END IF;

  UPDATE public.fund_requests
  SET status = v_next_status,
      previous_status_before_info = COALESCE(v_prev_before_info, previous_status_before_info),
      accountant_id = COALESCE(p_accountant_id, accountant_id),
      accountant_name = COALESCE(p_accountant_name, accountant_name),
      transfer_amount = COALESCE(p_transfer_amount, transfer_amount),
      transfer_date = COALESCE(p_transfer_date, transfer_date),
      transaction_code = COALESCE(p_transaction_code, transaction_code),
      transfer_doc_url = COALESCE(p_transfer_doc_url, transfer_doc_url),
      transfer_note = COALESCE(p_transfer_note, transfer_note),
      received_amount = COALESCE(p_received_amount, received_amount),
      checker_signature = CASE WHEN v_next_status = 'CHECKED_WAITING_APPROVAL' AND p_signature IS NOT NULL THEN p_signature ELSE checker_signature END,
      reviewer_signature = CASE WHEN v_next_status = 'APPROVED_WAITING_ACCOUNTING' AND NOT v_is_reassign AND p_signature IS NOT NULL THEN p_signature ELSE reviewer_signature END,
      accountant_signature = CASE WHEN v_next_status IN ('ACCOUNTING_PROCESSING', 'TRANSFERRED_WAITING_CONFIRMATION') AND p_signature IS NOT NULL THEN p_signature ELSE accountant_signature END,
      receiver_signature = CASE WHEN v_next_status = 'COMPLETED' AND p_signature IS NOT NULL THEN p_signature ELSE receiver_signature END,
      version = version + 1,
      updated_by = v_actor.actor_name,
      updated_at = NOW()
  WHERE id = p_request_id;

  INSERT INTO public.fund_request_history (
    fund_request_id, action, actor_id, actor_name, actor_role, prev_status, next_status,
    reason, amount_snapshot, attachment_url, signature_url
  ) VALUES (
    p_request_id,
    CASE WHEN v_is_reassign THEN 'REASSIGN_ACCOUNTANT' ELSE v_next_status END,
    v_actor.actor_id, v_actor.actor_name, v_actor.actor_role, v_req.status, v_next_status,
    v_history_reason, COALESCE(p_received_amount, p_transfer_amount, v_req.amount), p_transfer_doc_url, p_signature
  );

  IF v_next_status = 'COMPLETED' THEN
    IF COALESCE(p_received_amount, v_req.received_amount, 0) <= 0 THEN
      RAISE EXCEPTION 'Số tiền thực nhận (p_received_amount) phải lớn hơn 0 khi hoàn tất phiếu cấp quỹ.';
    END IF;
    IF COALESCE(p_received_amount, v_req.received_amount) <> COALESCE(v_req.transfer_amount, v_req.amount, 0)
       AND NULLIF(TRIM(COALESCE(p_note, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Số tiền thực nhận khác số chuyển khoản, vui lòng nhập lý do đối soát.';
    END IF;
    INSERT INTO public.expenses (
      project_code, date, content, description, category,
      unit, quantity, amount, total_amount, income_amount,
      spender_name, fund_request_id, notes
    ) VALUES (
      v_req.project_code,
      COALESCE(p_transfer_date, v_req.transfer_date, CURRENT_DATE),
      'Cấp quỹ',
      'Cấp quỹ hoàn tất: ' || COALESCE(v_req.purpose, v_req.code),
      'Cấp quỹ',
      'đợt',
      1,
      0,
      0,
      COALESCE(p_received_amount, v_req.received_amount),
      COALESCE(v_req.creator_name, v_actor.actor_name, 'Nhân sự'),
      p_request_id::text,
      'Cấp quỹ hoàn tất theo phiếu ' || v_req.code || ' [FUND_ID:' || p_request_id::text || ']'
    )
    ON CONFLICT (fund_request_id) WHERE fund_request_id IS NOT NULL DO NOTHING;
  END IF;

  RETURN public.get_fund_request_full(p_request_id);
END;
$$;
