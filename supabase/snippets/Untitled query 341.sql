-- Chuẩn hóa quy trình Yêu cầu cấp quỹ theo "một phiếu - một nguồn dữ liệu - một luồng trạng thái"
-- Bảng nghiệp vụ riêng fund_requests + fund_request_history, xác thực auth.uid() và RPC kiểm soát version

CREATE TABLE IF NOT EXISTS public.fund_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  company_id TEXT,
  project_code TEXT NOT NULL,
  project_name TEXT,
  type TEXT NOT NULL DEFAULT 'Tạm ứng',
  amount NUMERIC NOT NULL DEFAULT 0,
  purpose TEXT NOT NULL DEFAULT '',
  needed_date DATE,
  creator_id TEXT NOT NULL,
  creator_name TEXT NOT NULL,
  creator_title TEXT,
  creator_signature TEXT,
  checker_id TEXT,
  checker_name TEXT,
  checker_title TEXT,
  checker_signature TEXT,
  reviewer_id TEXT,
  reviewer_name TEXT,
  reviewer_title TEXT,
  reviewer_signature TEXT,
  accountant_id TEXT,
  accountant_name TEXT,
  accountant_signature TEXT,
  receiver_signature TEXT,
  transfer_amount NUMERIC,
  transfer_date DATE,
  transaction_code TEXT,
  transfer_doc_url TEXT,
  transfer_note TEXT,
  received_amount NUMERIC,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING_CHECK',
  previous_status_before_info TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fund_request_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fund_request_id UUID NOT NULL REFERENCES public.fund_requests(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT,
  prev_status TEXT,
  next_status TEXT,
  reason TEXT,
  amount_snapshot NUMERIC,
  attachment_url TEXT,
  signature_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fund_requests_project ON public.fund_requests(project_code, status);
CREATE INDEX IF NOT EXISTS idx_fund_requests_company ON public.fund_requests(company_id, status);
CREATE INDEX IF NOT EXISTS idx_fund_request_history_req ON public.fund_request_history(fund_request_id, created_at DESC);

-- Bật Supabase Realtime cho fund_requests & fund_request_history
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.fund_requests; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.fund_request_history; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- Di chuyển toàn bộ phiếu cấp quỹ cũ từ activity_logs sang fund_requests (idempotent)
INSERT INTO public.fund_requests (
  id, code, company_id, project_code, project_name, type, amount, purpose, needed_date,
  creator_id, creator_name, creator_title, creator_signature,
  checker_id, checker_name, checker_title, checker_signature,
  reviewer_id, reviewer_name, reviewer_title, reviewer_signature,
  accountant_id, accountant_name, accountant_signature, receiver_signature,
  transfer_amount, transfer_date, transaction_code, transfer_doc_url, transfer_note,
  note, status, version, created_at, updated_at
)
SELECT
  al.id,
  COALESCE(NULLIF(al.action::jsonb->>'code', ''), NULLIF(al.action::jsonb->>'requestCode', ''), 'CQ-' || SUBSTRING(al.id::TEXT, 1, 6)),
  al.action::jsonb->>'companyId',
  COALESCE(NULLIF(al.action::jsonb->>'projectCode', ''), al.project, 'COMPANY'),
  COALESCE(NULLIF(al.action::jsonb->>'projectName', ''), al.project, 'Dự án'),
  COALESCE(NULLIF(al.action::jsonb->>'type', ''), 'Tạm ứng'),
  COALESCE(NULLIF(al.action::jsonb->>'amount', '')::NUMERIC, 0),
  COALESCE(NULLIF(al.action::jsonb->>'purpose', ''), NULLIF(al.action::jsonb->>'reason', ''), ''),
  CASE WHEN COALESCE(al.action::jsonb->>'neededDate', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (al.action::jsonb->>'neededDate')::DATE ELSE NULL END,
  COALESCE(NULLIF(al.action::jsonb->>'creatorId', ''), NULLIF(al.action::jsonb->>'requesterId', ''), ''),
  COALESCE(NULLIF(al.action::jsonb->>'creatorName', ''), NULLIF(al.action::jsonb->>'requesterName', ''), al.user, 'Nhân sự'),
  al.action::jsonb->>'creatorTitle',
  al.action::jsonb->>'creatorSignature',
  al.action::jsonb->>'checkerId',
  al.action::jsonb->>'checkerName',
  al.action::jsonb->>'checkerTitle',
  al.action::jsonb->>'checkerSignature',
  COALESCE(al.action::jsonb->>'reviewerId', al.action::jsonb->>'approverId'),
  COALESCE(al.action::jsonb->>'reviewerName', al.action::jsonb->>'approverName'),
  al.action::jsonb->>'reviewerTitle',
  al.action::jsonb->>'reviewerSignature',
  al.action::jsonb->>'accountantId',
  al.action::jsonb->>'accountantName',
  al.action::jsonb->>'accountantSignature',
  al.action::jsonb->>'receiverSignature',
  CASE WHEN COALESCE(al.action::jsonb->>'transferAmount', '') ~ '^\d+(\.\d+)?$' THEN (al.action::jsonb->>'transferAmount')::NUMERIC ELSE NULL END,
  CASE WHEN COALESCE(al.action::jsonb->>'transferDate', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (al.action::jsonb->>'transferDate')::DATE ELSE NULL END,
  al.action::jsonb->>'transactionCode',
  al.action::jsonb->>'transferDocUrl',
  al.action::jsonb->>'transferNote',
  al.action::jsonb->>'note',
  COALESCE(NULLIF(al.action::jsonb->>'status', ''), 'PENDING_CHECK'),
  1,
  COALESCE(al.timestamp, NOW()),
  COALESCE(al.timestamp, NOW())
FROM public.activity_logs al
WHERE al.icon = 'FUND_REQUEST'
  AND al.action IS NOT NULL
  AND LEFT(TRIM(al.action), 1) = '{'
ON CONFLICT (id) DO NOTHING;

-- Helper trả về phiếu đầy đủ kèm history bất biến
CREATE OR REPLACE FUNCTION public.get_fund_request_full(p_request_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_req JSONB;
  v_history JSONB;
BEGIN
  SELECT to_jsonb(fr.*) INTO v_req
  FROM public.fund_requests fr
  WHERE fr.id = p_request_id;

  IF v_req IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(frh.*) ORDER BY frh.created_at ASC), '[]'::JSONB)
  INTO v_history
  FROM public.fund_request_history frh
  WHERE frh.fund_request_id = p_request_id;

  RETURN v_req || jsonb_build_object('fund_request_history', v_history);
END;
$$;

-- RPC tạo phiếu cấp quỹ mới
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
  p_is_draft BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_actor RECORD;
  v_id UUID := gen_random_uuid();
  v_code TEXT;
  v_init_status TEXT;
  v_company_id TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  SELECT (to_jsonb(e.*)->>'company_id') INTO v_company_id FROM public.engineers e WHERE e.id::TEXT = v_actor.actor_id LIMIT 1;

  v_code := 'CQ-' || TO_CHAR(NOW(), 'YYMMDD') || '-' || UPPER(SUBSTRING(v_id::TEXT, 1, 4));
  v_init_status := CASE
    WHEN COALESCE(p_is_draft, FALSE) THEN 'DRAFT'
    WHEN p_checker_id IS NOT NULL AND p_checker_id <> '' THEN 'PENDING_CHECK'
    ELSE 'CHECKED_WAITING_APPROVAL'
  END;

  INSERT INTO public.fund_requests (
    id, code, company_id, project_code, project_name, type, amount, purpose, needed_date,
    creator_id, creator_name, creator_title, creator_signature,
    checker_id, checker_name, checker_title,
    reviewer_id, reviewer_name, reviewer_title,
    accountant_id, accountant_name, note, status, version, updated_by
  ) VALUES (
    v_id, v_code, v_company_id, COALESCE(p_project_code, 'COMPANY'), COALESCE(p_project_name, p_project_code),
    COALESCE(p_type, 'Tạm ứng'), GREATEST(0, COALESCE(p_amount, 0)), COALESCE(p_purpose, ''), p_needed_date,
    v_actor.actor_id, v_actor.actor_name, v_actor.actor_role, p_creator_signature,
    p_checker_id, p_checker_name, p_checker_title,
    p_reviewer_id, p_reviewer_name, p_reviewer_title,
    p_accountant_id, p_accountant_name, p_note, v_init_status, 1, v_actor.actor_name
  );

  INSERT INTO public.fund_request_history (
    fund_request_id, action, actor_id, actor_name, actor_role, prev_status, next_status, reason, amount_snapshot, signature_url
  ) VALUES (
    v_id, 'CREATE', v_actor.actor_id, v_actor.actor_name, v_actor.actor_role, NULL, v_init_status, p_purpose, p_amount, p_creator_signature
  );

  RETURN public.get_fund_request_full(v_id);
END;
$$;

-- RPC xử lý toàn bộ chuyển trạng thái cấp quỹ (kiểm tra quyền, trạng thái, version và lưu chữ ký/UNC)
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
    IF NOT v_actor.is_highest AND v_req.creator_id <> v_actor.actor_id THEN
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

  RETURN public.get_fund_request_full(p_request_id);
END;
$$;
