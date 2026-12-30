-- Yêu cầu Thanh toán Ngoài Dự án (Bảng lương & Chi phí Văn phòng)
-- Phân luồng Ngưỡng 5.000.000 đ (SELF_PAID < 5tr vs ACCOUNTANT_TRANSFER >= 5tr) & Khóa UNC

-- 1. Bổ sung cột phân loại nguồn & luồng thanh toán trên public.fund_requests
ALTER TABLE public.fund_requests
  ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'PROJECT',
  ADD COLUMN IF NOT EXISTS source_ref TEXT,
  ADD COLUMN IF NOT EXISTS payment_flow_type TEXT NOT NULL DEFAULT 'ACCOUNTANT_TRANSFER',
  ADD COLUMN IF NOT EXISTS payroll_item_ids JSONB DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_fund_requests_company_source
  ON public.fund_requests(company_id, source_type, source_ref);

-- Đảm bảo expenses có cột fund_request_id & unique index để ghi nhận tự động không trùng lặp
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS fund_request_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_fund_request_id
  ON public.expenses(fund_request_id)
  WHERE fund_request_id IS NOT NULL;

-- 2. Cập nhật create_fund_request (gỡ bản cũ 17 tham số để tránh overload PGRST203)
DROP FUNCTION IF EXISTS public.create_fund_request(
  TEXT, TEXT, NUMERIC, TEXT, TEXT, DATE,
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT,
  TEXT, TEXT, TEXT, TEXT, BOOLEAN
);

DROP FUNCTION IF EXISTS public.create_fund_request(
  TEXT, TEXT, NUMERIC, TEXT, TEXT, DATE,
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT,
  TEXT, TEXT, TEXT, TEXT, BOOLEAN,
  TEXT, TEXT, TEXT, JSONB, TEXT
);

CREATE OR REPLACE FUNCTION public.create_fund_request(
  p_project_code TEXT,
  p_project_name TEXT,
  p_amount NUMERIC,
  p_type TEXT,
  p_purpose TEXT,
  p_needed_date DATE,
  p_checker_id TEXT DEFAULT NULL,
  p_checker_name TEXT DEFAULT NULL,
  p_checker_title TEXT DEFAULT NULL,
  p_reviewer_id TEXT DEFAULT NULL,
  p_reviewer_name TEXT DEFAULT NULL,
  p_reviewer_title TEXT DEFAULT NULL,
  p_accountant_id TEXT DEFAULT NULL,
  p_accountant_name TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_creator_signature TEXT DEFAULT NULL,
  p_is_draft BOOLEAN DEFAULT FALSE,
  p_source_type TEXT DEFAULT 'PROJECT',
  p_source_ref TEXT DEFAULT NULL,
  p_payment_flow_type TEXT DEFAULT 'ACCOUNTANT_TRANSFER',
  p_payroll_item_ids JSONB DEFAULT '[]'::jsonb,
  p_transfer_doc_url TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_id UUID := gen_random_uuid();
  v_code TEXT;
  v_init_status TEXT;
  v_company_id TEXT;
  v_source_type TEXT := UPPER(COALESCE(NULLIF(TRIM(p_source_type), ''), 'PROJECT'));
  v_flow_type TEXT := UPPER(COALESCE(NULLIF(TRIM(p_payment_flow_type), ''), 'ACCOUNTANT_TRANSFER'));
  v_amount NUMERIC := GREATEST(0, COALESCE(p_amount, 0));
  v_proj_code TEXT := COALESCE(NULLIF(TRIM(p_project_code), ''), CASE WHEN v_source_type = 'OFFICE' THEN 'OFFICE' ELSE 'COMPANY' END);
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  SELECT (to_jsonb(e.*)->>'company_id') INTO v_company_id FROM public.engineers e WHERE e.id::TEXT = v_actor.actor_id LIMIT 1;

  IF v_source_type NOT IN ('PROJECT', 'PAYROLL', 'OFFICE', 'GENERAL') THEN
    RAISE EXCEPTION 'Loại nguồn thanh toán không hợp lệ: %', v_source_type;
  END IF;

  IF v_flow_type NOT IN ('SELF_PAID', 'ACCOUNTANT_TRANSFER') THEN
    RAISE EXCEPTION 'Hình thức thanh toán không hợp lệ: %', v_flow_type;
  END IF;

  IF v_amount >= 5000000 AND v_flow_type = 'SELF_PAID' THEN
    RAISE EXCEPTION 'Khoản từ 5.000.000 đ trở lên bắt buộc qua Kế toán xử lý.';
  END IF;

  v_code := CASE
    WHEN v_source_type = 'PAYROLL' THEN 'LG-'
    WHEN v_source_type = 'OFFICE' THEN 'VP-'
    ELSE 'CQ-'
  END || TO_CHAR(NOW(), 'YYMMDD') || '-' || UPPER(SUBSTRING(v_id::TEXT, 1, 4));

  v_init_status := CASE
    WHEN COALESCE(p_is_draft, FALSE) THEN 'DRAFT'
    WHEN v_flow_type = 'SELF_PAID' THEN 'COMPLETED'
    WHEN p_checker_id IS NOT NULL AND p_checker_id <> '' THEN 'PENDING_CHECK'
    ELSE 'CHECKED_WAITING_APPROVAL'
  END;

  INSERT INTO public.fund_requests (
    id, code, company_id, project_code, project_name, type, amount, purpose, needed_date,
    creator_id, creator_name, creator_title, creator_signature,
    checker_id, checker_name, checker_title,
    reviewer_id, reviewer_name, reviewer_title,
    accountant_id, accountant_name, note, status, version, updated_by,
    source_type, source_ref, payment_flow_type, payroll_item_ids,
    transfer_amount, transfer_date, transfer_doc_url, received_amount
  ) VALUES (
    v_id, v_code, v_company_id, v_proj_code, COALESCE(NULLIF(TRIM(p_project_name), ''), v_proj_code),
    COALESCE(NULLIF(TRIM(p_type), ''), CASE WHEN v_source_type = 'PAYROLL' THEN 'Chi trả lương' WHEN v_source_type = 'OFFICE' THEN 'Chi phí văn phòng' ELSE 'Tạm ứng' END),
    v_amount, COALESCE(p_purpose, ''), p_needed_date,
    v_actor.actor_id, v_actor.actor_name, v_actor.actor_role, p_creator_signature,
    p_checker_id, p_checker_name, p_checker_title,
    p_reviewer_id, p_reviewer_name, p_reviewer_title,
    p_accountant_id, p_accountant_name, p_note, v_init_status, 1, v_actor.actor_name,
    v_source_type, NULLIF(TRIM(COALESCE(p_source_ref, '')), ''), v_flow_type, COALESCE(p_payroll_item_ids, '[]'::jsonb),
    CASE WHEN v_init_status = 'COMPLETED' THEN v_amount ELSE NULL END,
    CASE WHEN v_init_status = 'COMPLETED' THEN COALESCE(p_needed_date, CURRENT_DATE) ELSE NULL END,
    NULLIF(TRIM(COALESCE(p_transfer_doc_url, '')), ''),
    CASE WHEN v_init_status = 'COMPLETED' THEN v_amount ELSE NULL END
  );

  INSERT INTO public.fund_request_history (
    fund_request_id, action, actor_id, actor_name, actor_role, prev_status, next_status,
    reason, amount_snapshot, attachment_url, signature_url
  ) VALUES (
    v_id, 'CREATE', v_actor.actor_id, v_actor.actor_name, v_actor.actor_role, NULL, v_init_status,
    p_purpose, v_amount, NULLIF(TRIM(COALESCE(p_transfer_doc_url, '')), ''), p_creator_signature
  );

  -- Nếu là Thanh toán tự chi (< 5tr) hoàn tất ngay: ghi nhận chi phí vào public.expenses
  IF v_init_status = 'COMPLETED' AND v_flow_type = 'SELF_PAID' AND v_amount > 0 THEN
    INSERT INTO public.expenses (
      project_code, date, content, description, category,
      unit, quantity, amount, total_amount, income_amount,
      invoice_url, spender_name, fund_request_id, notes
    ) VALUES (
      v_proj_code,
      COALESCE(p_needed_date, CURRENT_DATE),
      COALESCE(NULLIF(TRIM(p_type), ''), CASE WHEN v_source_type = 'PAYROLL' THEN 'Chi trả lương' ELSE 'Chi phí văn phòng' END),
      COALESCE(NULLIF(TRIM(p_purpose), ''), v_code),
      CASE WHEN v_source_type = 'PAYROLL' THEN 'Chi trả lương' WHEN v_source_type = 'OFFICE' THEN 'Chi phí văn phòng' ELSE 'Chi phí tự chi' END,
      'đợt',
      1,
      v_amount,
      v_amount,
      0,
      NULLIF(TRIM(COALESCE(p_transfer_doc_url, '')), ''),
      COALESCE(v_actor.actor_name, 'Nhân sự'),
      v_id::text,
      'Thanh toán tự chi (< 5tr) theo phiếu ' || v_code || ' [FUND_ID:' || v_id::text || ']'
    )
    ON CONFLICT (fund_request_id) WHERE fund_request_id IS NOT NULL DO NOTHING;
  END IF;

  RETURN public.get_fund_request_full(v_id);
END;
$$;

-- 3. Cập nhật review_fund_request: giữ nguyên chữ ký 13 tham số, bổ sung ghi nhận chi phí công ty khi COMPLETED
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
  v_final_amount NUMERIC := 0;
  v_is_company_expense BOOLEAN := FALSE;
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

  IF COALESCE(v_req.amount, 0) >= 5000000
     AND UPPER(COALESCE(v_req.payment_flow_type, 'ACCOUNTANT_TRANSFER')) = 'SELF_PAID' THEN
    RAISE EXCEPTION 'Khoản từ 5.000.000 đ trở lên bắt buộc qua Kế toán xử lý.';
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
       AND NOT ('PROCESS_FUND_TRANSFER' = ANY(v_actor.permissions)) THEN
      RAISE EXCEPTION 'Chỉ kế toán có quyền PROCESS_FUND_TRANSFER hoặc cấp có thẩm quyền mới được tiếp nhận chuyển tiền.';
    END IF;

  ELSIF v_next_status = 'TRANSFERRED_WAITING_CONFIRMATION' THEN
    IF v_req.status NOT IN ('APPROVED_WAITING_ACCOUNTING', 'ACCOUNTING_PROCESSING') THEN
      RAISE EXCEPTION 'Phiếu chưa được duyệt chi hoặc chưa ở bước chuyển tiền.';
    END IF;
    IF NOT v_actor.is_highest
       AND NOT ('PROCESS_FUND_TRANSFER' = ANY(v_actor.permissions)) THEN
      RAISE EXCEPTION 'Chỉ kế toán có quyền PROCESS_FUND_TRANSFER hoặc cấp có thẩm quyền mới được xác nhận chuyển tiền.';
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
    v_final_amount := COALESCE(p_received_amount, v_req.received_amount, v_req.transfer_amount, v_req.amount, 0);
    IF v_final_amount <= 0 THEN
      RAISE EXCEPTION 'Số tiền thực nhận (p_received_amount) phải lớn hơn 0 khi hoàn tất phiếu cấp quỹ.';
    END IF;
    IF v_final_amount <> COALESCE(v_req.transfer_amount, v_req.amount, 0)
       AND NULLIF(TRIM(COALESCE(p_note, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Số tiền thực nhận khác số chuyển khoản, vui lòng nhập lý do đối soát.';
    END IF;

    v_is_company_expense := UPPER(COALESCE(v_req.payment_flow_type, 'ACCOUNTANT_TRANSFER')) = 'SELF_PAID'
      OR UPPER(COALESCE(v_req.source_type, 'PROJECT')) IN ('PAYROLL', 'OFFICE');

    IF v_is_company_expense THEN
      INSERT INTO public.expenses (
        project_code, date, content, description, category,
        unit, quantity, amount, total_amount, income_amount,
        invoice_url, spender_name, fund_request_id, notes
      ) VALUES (
        COALESCE(NULLIF(TRIM(v_req.project_code), ''), CASE WHEN UPPER(COALESCE(v_req.source_type, '')) = 'OFFICE' THEN 'OFFICE' ELSE 'COMPANY' END),
        COALESCE(p_transfer_date, v_req.transfer_date, CURRENT_DATE),
        COALESCE(NULLIF(TRIM(v_req.type), ''), CASE WHEN UPPER(COALESCE(v_req.source_type, '')) = 'PAYROLL' THEN 'Chi trả lương' ELSE 'Chi phí văn phòng' END),
        COALESCE(NULLIF(TRIM(v_req.purpose), ''), v_req.code),
        CASE WHEN UPPER(COALESCE(v_req.source_type, '')) = 'PAYROLL' THEN 'Chi trả lương' ELSE 'Chi phí văn phòng' END,
        'đợt',
        1,
        v_final_amount,
        v_final_amount,
        0,
        COALESCE(p_transfer_doc_url, v_req.transfer_doc_url),
        COALESCE(v_req.creator_name, v_actor.actor_name, 'Nhân sự'),
        p_request_id::text,
        'Thanh toán hoàn tất theo phiếu ' || v_req.code || ' [FUND_ID:' || p_request_id::text || ']'
      )
      ON CONFLICT (fund_request_id) WHERE fund_request_id IS NOT NULL DO NOTHING;
    ELSE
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
        v_final_amount,
        COALESCE(v_req.creator_name, v_actor.actor_name, 'Nhân sự'),
        p_request_id::text,
        'Cấp quỹ hoàn tất theo phiếu ' || v_req.code || ' [FUND_ID:' || p_request_id::text || ']'
      )
      ON CONFLICT (fund_request_id) WHERE fund_request_id IS NOT NULL DO NOTHING;
    END IF;
  END IF;

  RETURN public.get_fund_request_full(p_request_id);
END;
$$;
