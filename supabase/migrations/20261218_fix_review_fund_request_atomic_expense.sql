-- BƯỚC 0 (Chạy kiểm tra trùng trước khi tạo UNIQUE INDEX):
-- SELECT fund_request_id, COUNT(*) FROM public.expenses WHERE fund_request_id IS NOT NULL GROUP BY fund_request_id HAVING COUNT(*) > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_fund_request_id_unique ON public.expenses(fund_request_id) WHERE fund_request_id IS NOT NULL;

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
AS $$
DECLARE
  v_req public.fund_requests%ROWTYPE;
  v_actor RECORD;
  v_next_status TEXT := p_target_status;
  v_prev_before_info TEXT;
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

  -- Chặn người tạo tự kiểm tra hoặc tự phê duyệt
  IF v_next_status IN ('CHECKED_WAITING_APPROVAL', 'APPROVED_WAITING_ACCOUNTING') AND v_req.creator_id = v_actor.actor_id THEN
    RAISE EXCEPTION 'Người lập phiếu không được tự kiểm tra hoặc tự phê duyệt phiếu của chính mình.';
  END IF;

  -- Kiểm tra luồng chuyển trạng thái hợp lệ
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
    IF v_req.status NOT IN ('CHECKED_WAITING_APPROVAL', 'NEED_MORE_INFO') THEN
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
      reviewer_signature = CASE WHEN v_next_status = 'APPROVED_WAITING_ACCOUNTING' AND p_signature IS NOT NULL THEN p_signature ELSE reviewer_signature END,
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
    p_request_id, v_next_status, v_actor.actor_id, v_actor.actor_name, v_actor.actor_role, v_req.status, v_next_status,
    p_note, COALESCE(p_received_amount, p_transfer_amount, v_req.amount), p_transfer_doc_url, p_signature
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

-- Backfill idempotent các phiếu COMPLETED chưa có bút toán trong expenses
WITH missing AS (
  SELECT
    fr.id,
    fr.project_code,
    COALESCE(fr.updated_at::date, fr.created_at::date, CURRENT_DATE) AS tx_date,
    COALESCE(fr.purpose, 'Cấp quỹ hoàn tất: ' || fr.code) AS purpose_text,
    COALESCE(fr.received_amount, fr.transfer_amount, 0) AS final_amount,
    COALESCE(fr.creator_name, 'Nhân sự') AS receiver_name,
    fr.code
  FROM public.fund_requests fr
  WHERE fr.status = 'COMPLETED'
    AND COALESCE(fr.received_amount, fr.transfer_amount, 0) > 0
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.code = fr.project_code)
    AND NOT EXISTS (SELECT 1 FROM public.expenses e WHERE e.fund_request_id = fr.id::text)
),
ins AS (
  INSERT INTO public.expenses (
    project_code, date, content, description, category,
    unit, quantity, amount, total_amount, income_amount,
    spender_name, fund_request_id, notes
  )
  SELECT
    m.project_code, m.tx_date, 'Cấp quỹ', 'Cấp quỹ hoàn tất: ' || m.purpose_text,
    'Cấp quỹ', 'đợt', 1, 0, 0, m.final_amount, m.receiver_name,
    m.id::text, 'Cấp quỹ hoàn tất theo phiếu ' || m.code || ' [FUND_ID:' || m.id::text || ']'
  FROM missing m
  ON CONFLICT (fund_request_id) WHERE fund_request_id IS NOT NULL DO NOTHING
  RETURNING id, fund_request_id, income_amount
)
SELECT id AS expense_id, fund_request_id, income_amount FROM ins;

