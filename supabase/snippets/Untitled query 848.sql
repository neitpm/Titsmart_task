-- Chuẩn hóa quy trình Yêu cầu mua hàng (Single Source of Truth)
-- Bảng nghiệp vụ riêng, Audit bất biến, Xác thực auth.uid()/JWT và Transaction kho nguyên tử

CREATE TABLE IF NOT EXISTS public.purchase_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  company_id TEXT,
  project_code TEXT NOT NULL,
  project_name TEXT,
  creator_id TEXT NOT NULL,
  creator_name TEXT NOT NULL,
  creator_title TEXT,
  checker_id TEXT,
  checker_name TEXT,
  checker_title TEXT,
  reviewer_id TEXT,
  reviewer_name TEXT,
  reviewer_title TEXT,
  purchaser_id TEXT,
  purchaser_name TEXT,
  needed_date DATE,
  priority TEXT NOT NULL DEFAULT 'normal',
  reason TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING_CHECK',
  warehouse_mode TEXT NOT NULL DEFAULT 'project_direct',
  version INTEGER NOT NULL DEFAULT 1,
  purchase_order_id UUID,
  goods_receipt_id UUID,
  input_document_id TEXT,
  payment_request_id TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.purchase_request_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_request_id UUID NOT NULL REFERENCES public.purchase_requests(id) ON DELETE CASCADE,
  material_plan_id TEXT,
  stt TEXT,
  name TEXT NOT NULL,
  unit TEXT,
  plan_quantity NUMERIC NOT NULL DEFAULT 0,
  requested_quantity NUMERIC NOT NULL DEFAULT 0,
  approved_quantity NUMERIC NOT NULL DEFAULT 0,
  ordered_quantity NUMERIC NOT NULL DEFAULT 0,
  received_quantity NUMERIC NOT NULL DEFAULT 0,
  remaining_quantity NUMERIC NOT NULL DEFAULT 0,
  returned_quantity NUMERIC NOT NULL DEFAULT 0,
  item_status TEXT NOT NULL DEFAULT 'Chưa đặt',
  supplier_name TEXT,
  unit_price NUMERIC NOT NULL DEFAULT 0,
  vat_percent NUMERIC NOT NULL DEFAULT 0,
  total_amount NUMERIC NOT NULL DEFAULT 0,
  paid_amount NUMERIC NOT NULL DEFAULT 0,
  expected_date DATE,
  actual_received_date DATE,
  serial_specs TEXT,
  doc_type TEXT,
  attachment_url TEXT,
  attachment_name TEXT,
  note TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.purchase_request_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_request_id UUID NOT NULL REFERENCES public.purchase_requests(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT,
  prev_status TEXT,
  next_status TEXT,
  reason TEXT,
  quantity_snapshot JSONB,
  amount_snapshot NUMERIC,
  attachment_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_request_id UUID NOT NULL REFERENCES public.purchase_requests(id) ON DELETE CASCADE,
  po_code TEXT NOT NULL,
  supplier_name TEXT,
  total_amount NUMERIC NOT NULL DEFAULT 0,
  vat_amount NUMERIC NOT NULL DEFAULT 0,
  expected_date DATE,
  doc_url TEXT,
  doc_name TEXT,
  created_by_id TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_request_id UUID NOT NULL REFERENCES public.purchase_requests(id) ON DELETE CASCADE,
  purchase_order_id UUID REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  receipt_code TEXT NOT NULL,
  warehouse_mode TEXT NOT NULL DEFAULT 'project_direct',
  received_date DATE NOT NULL,
  receiver_id TEXT NOT NULL,
  receiver_name TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'CONFIRMED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.goods_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  goods_receipt_id UUID NOT NULL REFERENCES public.goods_receipts(id) ON DELETE CASCADE,
  purchase_request_item_id UUID NOT NULL REFERENCES public.purchase_request_items(id) ON DELETE CASCADE,
  material_id TEXT,
  received_quantity NUMERIC NOT NULL DEFAULT 0,
  serial_specs TEXT,
  note TEXT,
  inventory_transaction_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_purchase_requests_project ON public.purchase_requests(project_code, status);
CREATE INDEX IF NOT EXISTS idx_purchase_requests_company ON public.purchase_requests(company_id, status);
CREATE INDEX IF NOT EXISTS idx_pr_items_request ON public.purchase_request_items(purchase_request_id);
CREATE INDEX IF NOT EXISTS idx_pr_history_request ON public.purchase_request_history(purchase_request_id, created_at DESC);

ALTER TABLE public.inventory_transactions
  ADD COLUMN IF NOT EXISTS purchase_request_id UUID,
  ADD COLUMN IF NOT EXISTS purchase_order_id UUID,
  ADD COLUMN IF NOT EXISTS goods_receipt_id UUID,
  ADD COLUMN IF NOT EXISTS input_document_id TEXT,
  ADD COLUMN IF NOT EXISTS payment_request_id TEXT;

CREATE INDEX IF NOT EXISTS idx_inv_tx_purchase_request ON public.inventory_transactions(purchase_request_id);

-- Bật Supabase Realtime cho các bảng nghiệp vụ mua hàng & kho
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.purchase_requests; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.purchase_request_items; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.goods_receipts; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.goods_receipt_items; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory_transactions; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- Xác thực người dùng từ auth.uid() / JWT (không tin tham số actor từ client)
CREATE OR REPLACE FUNCTION public.resolve_purchase_actor()
RETURNS TABLE (
  actor_id TEXT,
  actor_name TEXT,
  actor_role TEXT,
  permissions TEXT[],
  is_highest BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID;
  v_eng RECORD;
  v_role_lower TEXT;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn (auth.uid() is null).';
  END IF;

  SELECT
    e.id::TEXT AS eid,
    COALESCE(e.name, e.username, 'Nhân sự') AS ename,
    COALESCE(e.title, e.role, 'Nhân viên') AS erole,
    COALESCE(e.role, '') AS raw_role,
    COALESCE(
      (SELECT array_agg(val) FROM jsonb_array_elements_text(COALESCE(e.permissions, '[]'::jsonb)) AS val),
      ARRAY[]::TEXT[]
    ) AS eperms
  INTO v_eng
  FROM public.engineers e
  WHERE e.id::TEXT = v_uid::TEXT
     OR e.auth_user_id::TEXT = v_uid::TEXT
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT
      v_uid::TEXT,
      COALESCE(auth.jwt()->>'name', auth.jwt()->>'email', 'Người dùng')::TEXT,
      COALESCE(auth.jwt()->>'role', 'Nhân viên')::TEXT,
      ARRAY[]::TEXT[],
      FALSE;
    RETURN;
  END IF;

  v_role_lower := LOWER(COALESCE(v_eng.raw_role, '') || ' ' || COALESCE(v_eng.erole, ''));
  RETURN QUERY SELECT
    v_eng.eid,
    v_eng.ename,
    v_eng.erole,
    v_eng.eperms,
    (
      v_role_lower LIKE '%admin%'
      OR v_role_lower LIKE '%giám đốc%'
      OR v_role_lower LIKE '%ban giám đốc%'
      OR v_role_lower LIKE '%director%'
      OR v_role_lower LIKE '%quản trị%'
    );
END;
$$;

-- Trả về phiếu đầy đủ kèm items, history, version, updatedAt
CREATE OR REPLACE FUNCTION public.get_purchase_request_full(p_request_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_req JSONB;
  v_items JSONB;
  v_history JSONB;
BEGIN
  SELECT to_jsonb(pr.*) INTO v_req
  FROM public.purchase_requests pr
  WHERE pr.id = p_request_id;

  IF v_req IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(pri.*) ORDER BY pri.stt NULLS LAST, pri.id), '[]'::JSONB)
  INTO v_items
  FROM public.purchase_request_items pri
  WHERE pri.purchase_request_id = p_request_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(prh.*) ORDER BY prh.created_at ASC), '[]'::JSONB)
  INTO v_history
  FROM public.purchase_request_history prh
  WHERE prh.purchase_request_id = p_request_id;

  RETURN v_req || jsonb_build_object(
    'purchase_request_items', v_items,
    'purchase_request_history', v_history
  );
END;
$$;

-- RPC chuyển trạng thái nghiệp vụ (CHECK, APPROVE, ORDER, RECONCILE, COMPLETE, REJECT, CANCEL, PAUSE, REQUEST_REAPPROVAL)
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

  -- Chặn người tạo tự kiểm tra hoặc tự phê duyệt
  IF p_action IN ('CHECK', 'APPROVE') AND v_req.creator_id = v_actor.actor_id THEN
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
    IF v_req.status NOT IN ('CHECKED_WAITING_APPROVAL', 'RE_APPROVAL_REQUIRED') THEN
      RAISE EXCEPTION 'Phiếu chưa qua bước kiểm tra hoặc không ở trạng thái Chờ phê duyệt.';
    END IF;
    IF NOT v_actor.is_highest
       AND NOT ('APPROVE_PURCHASE_ORDER' = ANY(v_actor.permissions))
       AND (v_req.reviewer_id IS NULL OR v_req.reviewer_id = '' OR v_req.reviewer_id <> v_actor.actor_id) THEN
      RAISE EXCEPTION 'Bạn không có quyền phê duyệt phiếu mua hàng này.';
    END IF;
    v_next_status := 'APPROVED';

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
       AND v_req.checker_id <> v_actor.actor_id
       AND v_req.reviewer_id <> v_actor.actor_id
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

-- RPC nhận hàng & nhập kho nguyên tử (1 transaction duy nhất, rollback toàn bộ nếu bất kỳ bước nào lỗi)
CREATE OR REPLACE FUNCTION public.confirm_purchase_goods_receipt(
  p_request_id UUID,
  p_expected_version INTEGER DEFAULT NULL,
  p_received_date DATE DEFAULT CURRENT_DATE,
  p_warehouse_mode TEXT DEFAULT 'project_direct',
  p_note TEXT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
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
  v_gen_mat_id UUID;
  v_proj_mat_id UUID;
  v_tx_id UUID;
  v_all_received BOOLEAN;
  v_next_status TEXT;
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

    IF v_qty > v_pri.remaining_quantity THEN
      RAISE EXCEPTION 'Số lượng thực nhận (%) của "%" vượt quá số còn chờ nhận (%).', v_qty, v_pri.name, v_pri.remaining_quantity;
    END IF;

    -- Mô hình Kho chung -> Chuyển kho dự án: tăng Kho chung rồi giảm Kho chung & tăng Kho dự án trong cùng 1 transaction (không tồn kho kép)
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

      -- 1) IMPORT vào Kho chung (+qty)
      INSERT INTO public.inventory_transactions (
        material_id, material_name, source_or_project, type, quantity, unit, date, company_id,
        purchase_request_id, purchase_order_id, goods_receipt_id, notes
      ) VALUES (
        v_gen_mat_id, v_pri.name, 'KHO_CHUNG', 'IMPORT', v_qty, COALESCE(v_pri.unit, 'Cái'),
        COALESCE(p_received_date, CURRENT_DATE), v_req.company_id,
        p_request_id, v_req.purchase_order_id, v_receipt_id,
        'Nhập Kho chung từ ' || v_req.code
      );

      -- 2) EXPORT/TRANSFER khỏi Kho chung (-qty) -> tổng Kho chung giữ nguyên (không tồn kho kép)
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

    -- Tăng tồn kho tại Kho dự án (+qty)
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

    v_new_received := v_pri.received_quantity + v_qty;
    v_new_remaining := GREATEST(0, v_pri.remaining_quantity - v_qty);

    UPDATE public.purchase_request_items
    SET received_quantity = v_new_received,
        remaining_quantity = v_new_remaining,
        actual_received_date = COALESCE(p_received_date, CURRENT_DATE),
        serial_specs = COALESCE(v_item->>'specs', serial_specs),
        item_status = CASE WHEN v_new_remaining = 0 THEN 'Đã nhận đủ' ELSE 'Nhận một phần' END,
        updated_by = v_actor.actor_name,
        updated_at = NOW()
    WHERE id = v_pri.id;
  END LOOP;

  SELECT NOT EXISTS (
    SELECT 1 FROM public.purchase_request_items
    WHERE purchase_request_id = p_request_id
      AND item_status NOT IN ('Từ chối', 'Trả hàng')
      AND remaining_quantity > 0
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
$$;
