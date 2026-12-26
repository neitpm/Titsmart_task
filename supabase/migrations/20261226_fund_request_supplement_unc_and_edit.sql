-- 1. RPC: Bổ sung / cập nhật chứng từ UNC & Mã giao dịch sau khi đã chuyển tiền hoặc hoàn tất
CREATE OR REPLACE FUNCTION public.supplement_fund_request_unc(
  p_request_id UUID,
  p_transfer_doc_url TEXT DEFAULT NULL,
  p_transaction_code TEXT DEFAULT NULL,
  p_transfer_date DATE DEFAULT NULL,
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
  v_has_perm BOOLEAN := FALSE;
  v_merged_urls TEXT;
  v_reason TEXT;
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  SELECT * INTO v_req FROM public.fund_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy yêu cầu cấp quỹ (%).', p_request_id;
  END IF;

  IF v_req.status NOT IN ('TRANSFERRED_WAITING_CONFIRMATION', 'COMPLETED') THEN
    RAISE EXCEPTION 'Chỉ phiếu Đã chuyển tiền hoặc Hoàn tất mới được bổ sung UNC (%).', v_req.status;
  END IF;

  v_has_perm := v_actor.is_highest
    OR ('PROCESS_FUND_TRANSFER' = ANY(v_actor.permissions))
    OR (COALESCE(v_req.accountant_id, '') = v_actor.actor_id)
    OR EXISTS (
      SELECT 1 FROM public.fund_request_history h
      WHERE h.fund_request_id = p_request_id
        AND h.action IN ('TRANSFERRED_WAITING_CONFIRMATION', 'TRANSFER')
        AND h.actor_id = v_actor.actor_id
    );

  IF NOT v_has_perm THEN
    RAISE EXCEPTION 'Bạn không có quyền bổ sung chứng từ UNC cho phiếu này.';
  END IF;

  v_merged_urls := NULLIF(TRIM(COALESCE(p_transfer_doc_url, '')), '');

  UPDATE public.fund_requests
  SET transfer_doc_url = COALESCE(v_merged_urls, transfer_doc_url),
      transaction_code = COALESCE(NULLIF(TRIM(COALESCE(p_transaction_code, '')), ''), transaction_code),
      transfer_date = COALESCE(p_transfer_date, transfer_date),
      version = version + 1,
      updated_by = v_actor.actor_name,
      updated_at = NOW()
  WHERE id = p_request_id;

  v_reason := COALESCE(
    NULLIF(TRIM(COALESCE(p_note, '')), ''),
    'Bổ sung chứng từ UNC / Mã giao dịch'
      || CASE WHEN NULLIF(TRIM(COALESCE(p_transaction_code, '')), '') IS NOT NULL THEN ' (' || TRIM(p_transaction_code) || ')' ELSE '' END
  );

  INSERT INTO public.fund_request_history (
    fund_request_id, action, actor_id, actor_name, actor_role, prev_status, next_status,
    reason, amount_snapshot, attachment_url
  ) VALUES (
    p_request_id, 'SUPPLEMENT_UNC', v_actor.actor_id, v_actor.actor_name, v_actor.actor_role, v_req.status, v_req.status,
    v_reason, COALESCE(v_req.transfer_amount, v_req.amount), v_merged_urls
  );

  RETURN public.get_fund_request_full(p_request_id);
END;
$$;

-- 2. RPC: Chỉnh sửa nội dung phiếu cấp quỹ khi chưa chi tiền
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

GRANT EXECUTE ON FUNCTION public.supplement_fund_request_unc(UUID, TEXT, TEXT, DATE, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_fund_request_details(UUID, NUMERIC, TEXT, DATE, TEXT, TEXT, TEXT) TO anon, authenticated;
