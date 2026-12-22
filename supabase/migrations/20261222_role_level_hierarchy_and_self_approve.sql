-- ==============================================================================
-- MIGRATION: 20261222_role_level_hierarchy_and_self_approve.sql
-- Mục đích:
--   1. Thêm cột role_level vào public.engineers và backfill dữ liệu cũ.
--   2. Chuẩn hóa resolve_purchase_actor() nhận diện cấp bậc động theo role_level
--      (không suy diễn ngược từ permissions như APPROVE_LEAVE_FINAL / DELETE_PROJECTS).
--   3. Cho phép Cấp 1 (is_highest = true) tự kiểm tra / tự phê duyệt phiếu của mình
--      trong transition_purchase_request và review_fund_request; chặn Cấp 2 ghi đè Cấp 1.
-- ==============================================================================

-- 1. Thêm cột role_level vào bảng engineers
ALTER TABLE public.engineers ADD COLUMN IF NOT EXISTS role_level TEXT;

-- Backfill dữ liệu cũ cho những dòng chưa có role_level
UPDATE public.engineers
SET role_level = CASE
  WHEN LOWER(COALESCE(to_jsonb(engineers)->>'company_role', '')) = 'company_admin' THEN 'level1'
  WHEN (
    LOWER(COALESCE(role, '') || ' ' || COALESCE(title, '')) ~ '(giám đốc|giam doc|chủ tịch|chu tich|ban giám đốc|director)'
    AND LOWER(COALESCE(role, '') || ' ' || COALESCE(title, '')) NOT LIKE '%tổ trưởng%'
  ) THEN 'level1'
  WHEN LOWER(COALESCE(role, '') || ' ' || COALESCE(title, '')) ~ '(quản lý|quan ly|chỉ huy trưởng|chi huy truong|trưởng phòng|truong phong|\bpm\b|manager)' THEN 'level2'
  ELSE 'level3'
END
WHERE role_level IS NULL OR TRIM(role_level) = '';

-- 2. Cập nhật resolve_purchase_actor() trả về thêm actor_rank động
DROP FUNCTION IF EXISTS public.resolve_purchase_actor();

CREATE OR REPLACE FUNCTION public.resolve_purchase_actor()
RETURNS TABLE (
  actor_id TEXT,
  actor_name TEXT,
  actor_role TEXT,
  permissions TEXT[],
  is_highest BOOLEAN,
  actor_rank INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_eng RECORD;
  v_role_lower TEXT;
  v_level_lower TEXT;
  v_rank INTEGER := 3;
  v_is_highest BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn (auth.uid() IS NULL).';
  END IF;

  SELECT
    e.id::TEXT AS eid,
    COALESCE(e.name, e.username, 'Nhân sự') AS ename,
    COALESCE(e.title, e.role, 'Nhân viên') AS erole,
    COALESCE(e.role, '') AS raw_role,
    COALESCE(e.role_level, '') AS raw_role_level,
    COALESCE(to_jsonb(e)->>'company_role', '') AS raw_company_role,
    COALESCE(
      (SELECT array_agg(val) FROM jsonb_array_elements_text(COALESCE(e.permissions, '[]'::jsonb)) AS val),
      ARRAY[]::TEXT[]
    ) AS eperms
  INTO v_eng
  FROM public.engineers e
  WHERE e.auth_user_id = v_uid OR e.id::TEXT = v_uid::TEXT
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT
      v_uid::TEXT,
      COALESCE(auth.jwt()->>'name', auth.jwt()->>'email', 'Người dùng')::TEXT,
      COALESCE(auth.jwt()->>'role', 'Nhân viên')::TEXT,
      ARRAY[]::TEXT[],
      FALSE,
      3;
    RETURN;
  END IF;

  v_role_lower := LOWER(COALESCE(v_eng.raw_role, '') || ' ' || COALESCE(v_eng.erole, ''));
  v_level_lower := LOWER(TRIM(COALESCE(v_eng.raw_role_level, '')));

  IF v_level_lower IN ('level1', '1', 'cap_1', 'cấp 1') THEN
    v_rank := 1;
  ELSIF v_level_lower IN ('level2', '2', 'cap_2', 'cấp 2') THEN
    v_rank := 2;
  ELSIF v_level_lower IN ('level3', '3', 'cap_3', 'cấp 3') THEN
    v_rank := 3;
  ELSIF v_level_lower ~ '^(level_?|cap_?|cấp )?[0-9]+$' THEN
    v_rank := GREATEST(1, COALESCE(NULLIF(regexp_replace(v_level_lower, '[^0-9]', '', 'g'), '')::INTEGER, 3));
  ELSE
    -- Fallback khi dữ liệu cũ chưa có role_level (không suy diễn từ permissions)
    IF LOWER(v_eng.raw_company_role) = 'company_admin'
       OR (
         (v_role_lower LIKE '%giám đốc%' OR v_role_lower LIKE '%giam doc%' OR v_role_lower LIKE '%chủ tịch%' OR v_role_lower LIKE '%director%')
         AND v_role_lower NOT LIKE '%tổ trưởng%'
       ) THEN
      v_rank := 1;
    ELSIF v_role_lower LIKE '%quản lý%' OR v_role_lower LIKE '%chỉ huy trưởng%' OR v_role_lower LIKE '%trưởng phòng%' OR v_role_lower LIKE '%manager%' THEN
      v_rank := 2;
    ELSE
      v_rank := 3;
    END IF;
  END IF;

  v_is_highest := (
    v_rank = 1
    OR LOWER(v_eng.raw_company_role) = 'company_admin'
    OR 'FULL_ACCESS' = ANY(v_eng.eperms)
    OR 'SYSTEM_ADMIN' = ANY(v_eng.eperms)
  );

  RETURN QUERY SELECT
    v_eng.eid,
    v_eng.ename,
    v_eng.erole,
    v_eng.eperms,
    v_is_highest,
    v_rank;
END;
$$;

-- 3. Cập nhật transition_purchase_request: cho phép Cấp 1 tự duyệt và chặn Cấp 2 ghi đè Cấp 1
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

-- 4. Cập nhật review_fund_request (bản 13 tham số trên bảng fund_requests):
--    cho phép Cấp 1 (v_actor.is_highest) tự kiểm tra / tự phê duyệt và chặn Cấp 2 ghi đè Cấp 1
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
