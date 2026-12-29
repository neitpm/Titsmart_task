-- ============================================================================
-- MIGRATION: 20261229_enforce_rbac_and_company_rls.sql
-- Mục tiêu Đợt 3: Siết bảo mật Supabase ở tầng Database (RLS + RPC)
--   1. Tạo bộ helper định danh & kiểm tra quyền trong PostgreSQL tương thích
--      cả phiên auth.uid() và cơ chế đăng nhập hiện tại của app.
--   2. Xóa bỏ các policy mở toang allow_all_* / USING (true), áp dụng
--      cô lập theo company_id và kiểm tra quyền RBAC theo thao tác.
--   3. Bảo vệ cấu hình hệ thống, bảng lương, chứng từ UNC, phê duyệt cấp quỹ,
--      nghiệm thu công việc, ký số bảng lương và khóa/mở khóa tài khoản ở RPC.
--   4. Thiết kế an toàn có điều kiện (IF EXISTS / to_jsonb) để chạy mượt trên
--      cả Cloud Supabase hiện tại lẫn DB Local multi-tenant.
-- ============================================================================

-- ============================================================================
-- PHẦN 1: HELPER ĐỊNH DANH, COMPANY_ID & RBAC TRONG POSTGRESQL
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_actor_profile()
RETURNS TABLE (
  actor_id TEXT,
  actor_username TEXT,
  actor_email TEXT,
  actor_name TEXT,
  actor_role TEXT,
  company_id UUID,
  company_role TEXT,
  role_level TEXT,
  actor_rank INTEGER,
  permissions TEXT[],
  is_system_admin BOOLEAN,
  is_director BOOLEAN,
  is_highest BOOLEAN,
  is_locked BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_jwt JSONB := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  v_jwt_email TEXT := LOWER(TRIM(COALESCE(v_jwt->>'email', '')));
  v_jwt_company TEXT := NULLIF(TRIM(COALESCE(v_jwt->'app_metadata'->>'company_id', '')), '');
  v_eng RECORD;
  v_role_lower TEXT;
  v_level_lower TEXT;
  v_company_role TEXT := '';
  v_rank INTEGER := 3;
  v_is_sys_admin BOOLEAN := FALSE;
  v_is_dir BOOLEAN := FALSE;
  v_is_high BOOLEAN := FALSE;
  v_is_locked BOOLEAN := FALSE;
  v_perms TEXT[] := ARRAY[]::TEXT[];
  v_cid UUID := '00000000-0000-0000-0000-000000000001'::UUID;
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  SELECT
    e.id::TEXT AS eid,
    COALESCE(e.username, '') AS eusername,
    COALESCE(e.email, '') AS eemail,
    COALESCE(e.name, e.username, 'Nhân sự') AS ename,
    COALESCE(e.title, e.role, 'Nhân viên') AS etitle,
    COALESCE(e.role, '') AS raw_role,
    COALESCE(e.role_level, '') AS raw_role_level,
    COALESCE(to_jsonb(e)->>'company_role', '') AS raw_company_role,
    NULLIF(TRIM(COALESCE(to_jsonb(e)->>'company_id', '')), '') AS raw_company_id,
    COALESCE(e.is_locked, FALSE) AS raw_locked,
    COALESCE(e.is_active, TRUE) AS raw_active,
    COALESCE(
      (SELECT array_agg(val) FROM jsonb_array_elements_text(COALESCE(e.permissions, '[]'::jsonb)) AS val),
      ARRAY[]::TEXT[]
    ) AS eperms
  INTO v_eng
  FROM public.engineers e
  WHERE e.auth_user_id = v_uid
     OR e.id::TEXT = v_uid::TEXT
     OR (v_jwt_email <> '' AND LOWER(TRIM(COALESCE(e.email, ''))) = v_jwt_email)
  ORDER BY
    (e.auth_user_id = v_uid) DESC,
    (e.id::TEXT = v_uid::TEXT) DESC
  LIMIT 1;

  IF NOT FOUND THEN
    IF v_jwt_company ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_cid := v_jwt_company::UUID;
    END IF;
    v_is_sys_admin := (v_jwt_email = 'admin@titsmart.vn');
    RETURN QUERY SELECT
      v_uid::TEXT,
      COALESCE(v_jwt->'user_metadata'->>'username', v_jwt_email, v_uid::TEXT)::TEXT,
      v_jwt_email::TEXT,
      COALESCE(v_jwt->'user_metadata'->>'name', v_jwt_email, 'Người dùng')::TEXT,
      COALESCE(v_jwt->>'role', 'Nhân viên')::TEXT,
      v_cid,
      ''::TEXT,
      'level3'::TEXT,
      3,
      ARRAY[]::TEXT[],
      v_is_sys_admin,
      FALSE,
      v_is_sys_admin,
      FALSE;
    RETURN;
  END IF;

  IF v_jwt_company ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_cid := v_jwt_company::UUID;
  ELSIF v_eng.raw_company_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_cid := v_eng.raw_company_id::UUID;
  END IF;

  v_perms := COALESCE(v_eng.eperms, ARRAY[]::TEXT[]);
  v_company_role := LOWER(TRIM(COALESCE(v_eng.raw_company_role, '')));
  v_role_lower := LOWER(COALESCE(v_eng.raw_role, '') || ' ' || COALESCE(v_eng.etitle, ''));
  v_level_lower := LOWER(TRIM(COALESCE(v_eng.raw_role_level, '')));
  v_is_locked := (v_eng.raw_locked IS TRUE) OR (v_eng.raw_active IS FALSE);

  v_is_sys_admin := (
    LOWER(TRIM(COALESCE(v_eng.eusername, ''))) = 'admin'
    OR LOWER(TRIM(COALESCE(v_eng.ename, ''))) = 'admin'
    OR LOWER(TRIM(COALESCE(v_eng.raw_role, ''))) IN ('admin', 'system_admin', 'quản trị viên', 'quản trị hệ thống')
    OR LOWER(TRIM(COALESCE(v_eng.etitle, ''))) IN ('quản trị viên', 'quản trị hệ thống')
    OR LOWER(TRIM(COALESCE(v_eng.eemail, ''))) = 'admin@titsmart.vn'
    OR 'SYSTEM_ADMIN' = ANY(v_perms)
  );

  v_is_dir := (
    (v_role_lower LIKE '%giám đốc%'
     OR v_role_lower LIKE '%giam doc%'
     OR v_role_lower LIKE '%ban giám đốc%'
     OR v_role_lower LIKE '%chủ tịch%'
     OR v_role_lower LIKE '%chu tich%'
     OR v_role_lower LIKE '%director%'
     OR v_role_lower LIKE '%lãnh đạo%')
    AND v_role_lower NOT LIKE '%tổ trưởng%'
  );

  IF v_level_lower IN ('level1', '1', 'cap_1', 'cấp 1') THEN
    v_rank := 1;
  ELSIF v_level_lower IN ('level2', '2', 'cap_2', 'cấp 2') THEN
    v_rank := 2;
  ELSIF v_level_lower IN ('level3', '3', 'cap_3', 'cấp 3') THEN
    v_rank := 3;
  ELSIF v_level_lower ~ '^(level_?|cap_?|cấp )?[0-9]+$' THEN
    v_rank := GREATEST(1, COALESCE(NULLIF(regexp_replace(v_level_lower, '[^0-9]', '', 'g'), '')::INTEGER, 3));
  ELSE
    IF v_company_role = 'company_admin' OR v_is_dir THEN
      v_rank := 1;
    ELSIF v_role_lower LIKE '%quản lý%' OR v_role_lower LIKE '%chỉ huy trưởng%' OR v_role_lower LIKE '%trưởng phòng%' OR v_role_lower LIKE '%manager%' THEN
      v_rank := 2;
    ELSE
      v_rank := 3;
    END IF;
  END IF;

  v_is_high := (
    v_rank = 1
    OR v_is_dir
    OR v_company_role = 'company_admin'
    OR 'FULL_ACCESS' = ANY(v_perms)
  );

  RETURN QUERY SELECT
    v_eng.eid,
    v_eng.eusername,
    v_eng.eemail,
    v_eng.ename,
    v_eng.etitle,
    v_cid,
    v_company_role,
    v_eng.raw_role_level,
    v_rank,
    v_perms,
    v_is_sys_admin,
    v_is_dir,
    v_is_high,
    v_is_locked;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_current_user_company_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cid UUID;
BEGIN
  SELECT p.company_id INTO v_cid FROM public.current_actor_profile() p LIMIT 1;
  RETURN COALESCE(v_cid, '00000000-0000-0000-0000-000000000001'::UUID);
END;
$$;

CREATE OR REPLACE FUNCTION public.row_in_current_company(p_row_company_id TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_cid UUID;
  v_row_cid TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;
  v_user_cid := public.get_current_user_company_id();
  v_row_cid := COALESCE(NULLIF(TRIM(COALESCE(p_row_company_id, '')), ''), '00000000-0000-0000-0000-000000000001');
  RETURN v_row_cid = v_user_cid::TEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_current_system_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_p RECORD;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;
  SELECT * INTO v_p FROM public.current_actor_profile() LIMIT 1;
  IF NOT FOUND OR v_p.is_locked THEN
    RETURN FALSE;
  END IF;
  RETURN v_p.is_system_admin
    OR v_p.company_role = 'company_admin'
    OR 'MANAGE_SETTINGS' = ANY(v_p.permissions)
    OR 'MANAGE_PERMISSIONS' = ANY(v_p.permissions)
    OR 'MANAGE_COMPANY_PORTAL' = ANY(v_p.permissions)
    OR 'SYSTEM_ADMIN' = ANY(v_p.permissions);
END;
$$;

CREATE OR REPLACE FUNCTION public.has_app_permission(p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_p RECORD;
  v_perm TEXT := UPPER(TRIM(COALESCE(p_perm, '')));
  v_sys_perms CONSTANT TEXT[] := ARRAY[
    'VIEW_USERS', 'EDIT_USERS', 'MANAGE_USERS', 'MANAGE_PERMISSIONS',
    'VIEW_ACTIVITY_LOG', 'MANAGE_SETTINGS', 'MANAGE_COMPANY_PORTAL',
    'EXPORT_DATA', 'SYSTEM_ADMIN'
  ];
  v_tech_only_perms CONSTANT TEXT[] := ARRAY[
    'MANAGE_SETTINGS', 'MANAGE_COMPANY_PORTAL', 'SYSTEM_ADMIN'
  ];
BEGIN
  IF auth.uid() IS NULL OR v_perm = '' THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_p FROM public.current_actor_profile() LIMIT 1;
  IF NOT FOUND OR v_p.is_locked THEN
    RETURN FALSE;
  END IF;

  -- 1. System Admin: có các quyền hệ thống + các quyền được gán tường minh
  IF v_p.is_system_admin THEN
    IF v_perm = ANY(v_sys_perms) THEN
      RETURN TRUE;
    END IF;
    RETURN v_perm = ANY(v_p.permissions);
  END IF;

  -- 2. Giám đốc / Cấp 1 / Ban điều hành: có toàn bộ quyền nghiệp vụ
  IF v_p.is_highest THEN
    IF NOT (v_perm = ANY(v_tech_only_perms)) THEN
      RETURN TRUE;
    END IF;
    RETURN v_perm = ANY(v_p.permissions);
  END IF;

  -- 3. Người dùng thường: kiểm tra trực tiếp trong mảng permissions (+ legacy alias)
  IF v_perm = ANY(v_p.permissions) THEN
    RETURN TRUE;
  END IF;

  IF v_perm = 'MANAGE_PERMISSIONS' AND 'manage_system_access' = ANY(v_p.permissions) THEN
    RETURN TRUE;
  END IF;
  IF v_perm = 'MANAGE_COMPANY_PORTAL' AND 'company_admin' = ANY(v_p.permissions) THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

-- Đồng bộ resolve_purchase_actor() dùng chung current_actor_profile()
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
  v_p RECORD;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn (auth.uid() IS NULL).';
  END IF;

  SELECT * INTO v_p FROM public.current_actor_profile() LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy hồ sơ nhân sự tương ứng với phiên đăng nhập.';
  END IF;
  IF v_p.is_locked THEN
    RAISE EXCEPTION 'Tài khoản của bạn đang bị khóa. Không thể thực hiện thao tác.';
  END IF;

  RETURN QUERY SELECT
    v_p.actor_id,
    v_p.actor_name,
    v_p.actor_role,
    v_p.permissions,
    (v_p.is_highest OR v_p.is_system_admin),
    v_p.actor_rank;
END;
$$;

-- ============================================================================
-- PHẦN 2: RPC ĐĂNG NHẬP AN TOÀN (KHÔNG LỘ BẢNG ENGINEERS CHO ANON)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.resolve_login_identity(p_identifier TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := LOWER(TRIM(COALESCE(p_identifier, '')));
  v_eng RECORD;
BEGIN
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;

  SELECT
    e.id,
    e.username,
    e.email,
    e.name,
    e.role,
    e.title,
    e.role_level,
    e.is_locked,
    e.is_active,
    e.auth_user_id
  INTO v_eng
  FROM public.engineers e
  WHERE (v_clean LIKE '%@%' AND LOWER(TRIM(COALESCE(e.email, ''))) = v_clean)
     OR (v_clean NOT LIKE '%@%' AND LOWER(TRIM(COALESCE(e.username, ''))) = v_clean)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'id', v_eng.id,
    'username', v_eng.username,
    'email', v_eng.email,
    'name', v_eng.name,
    'role', v_eng.role,
    'title', v_eng.title,
    'role_level', v_eng.role_level,
    'is_locked', COALESCE(v_eng.is_locked, FALSE),
    'is_active', COALESCE(v_eng.is_active, TRUE),
    'auth_user_id', v_eng.auth_user_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_login_fallback(p_identifier TEXT, p_password TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := LOWER(TRIM(COALESCE(p_identifier, '')));
  v_eng RECORD;
BEGIN
  IF v_clean = '' OR COALESCE(p_password, '') = '' THEN
    RETURN NULL;
  END IF;

  SELECT
    e.id,
    e.username,
    e.email,
    e.name,
    e.phone,
    e.role,
    e.title,
    e.role_level,
    e.is_locked,
    e.is_active,
    e.project_codes,
    e.permissions,
    to_jsonb(e)->>'company_id' AS company_id,
    to_jsonb(e)->>'company_role' AS company_role,
    to_jsonb(e)->>'platform_role' AS platform_role
  INTO v_eng
  FROM public.engineers e
  WHERE (
      (v_clean LIKE '%@%' AND LOWER(TRIM(COALESCE(e.email, ''))) = v_clean)
      OR (v_clean NOT LIKE '%@%' AND LOWER(TRIM(COALESCE(e.username, ''))) = v_clean)
    )
    AND COALESCE(e.password, '') <> ''
    AND e.password = p_password
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'id', v_eng.id,
    'username', v_eng.username,
    'email', v_eng.email,
    'name', v_eng.name,
    'phone', v_eng.phone,
    'role', v_eng.role,
    'title', v_eng.title,
    'role_level', v_eng.role_level,
    'is_locked', COALESCE(v_eng.is_locked, FALSE),
    'is_active', COALESCE(v_eng.is_active, TRUE),
    'project_codes', COALESCE(v_eng.project_codes, ARRAY[]::TEXT[]),
    'permissions', COALESCE(v_eng.permissions, '[]'::jsonb),
    'company_id', COALESCE(NULLIF(v_eng.company_id, ''), '00000000-0000-0000-0000-000000000001'),
    'company_role', v_eng.company_role,
    'platform_role', v_eng.platform_role
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_login_identity(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_login_fallback(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_actor_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_current_user_company_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.row_in_current_company(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_current_system_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_app_permission(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_purchase_actor() TO authenticated;

-- Helper nội bộ migration để xóa sạch toàn bộ policy cũ trên một bảng trước khi tạo mới
CREATE OR REPLACE FUNCTION public._drop_all_policies_on_table(p_table TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_pol RECORD;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = p_table
  ) THEN
    RETURN;
  END IF;

  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', p_table);

  FOR v_pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = p_table
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, p_table);
  END LOOP;
END;
$$;

-- ============================================================================
-- PHẦN 3: SIẾT RLS NHÓM CẤU HÌNH HỆ THỐNG & NHÂN SỰ
-- ============================================================================

-- 3.1 Các bảng cấu hình multi-tenant (nếu tồn tại trên DB)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'company_settings',
    'company_roles',
    'company_users',
    'company_project_categories',
    'company_expense_categories',
    'company_branding',
    'company_modules',
    'company_task_statuses'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      PERFORM public._drop_all_policies_on_table(t);

      EXECUTE format(
        'CREATE POLICY "rbac_select_%s" ON public.%I FOR SELECT TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id''))',
        t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_insert_%s" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.is_current_system_admin() OR public.has_app_permission(''MANAGE_SETTINGS'') OR public.has_app_permission(''MANAGE_PERMISSIONS'')))',
        t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_update_%s" ON public.%I FOR UPDATE TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.is_current_system_admin() OR public.has_app_permission(''MANAGE_SETTINGS'') OR public.has_app_permission(''MANAGE_PERMISSIONS''))) WITH CHECK (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.is_current_system_admin() OR public.has_app_permission(''MANAGE_SETTINGS'') OR public.has_app_permission(''MANAGE_PERMISSIONS'')))',
        t, t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_delete_%s" ON public.%I FOR DELETE TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.is_current_system_admin() OR public.has_app_permission(''MANAGE_SETTINGS'') OR public.has_app_permission(''MANAGE_PERMISSIONS'')))',
        t, t, t
      );
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'companies') THEN
    PERFORM public._drop_all_policies_on_table('companies');
    CREATE POLICY "rbac_select_companies" ON public.companies FOR SELECT TO authenticated
      USING (id::TEXT = public.get_current_user_company_id()::TEXT);
    CREATE POLICY "rbac_update_companies" ON public.companies FOR UPDATE TO authenticated
      USING (id::TEXT = public.get_current_user_company_id()::TEXT AND public.is_current_system_admin())
      WITH CHECK (id::TEXT = public.get_current_user_company_id()::TEXT AND public.is_current_system_admin());
    REVOKE ALL ON TABLE public.companies FROM anon;
    GRANT SELECT, UPDATE ON TABLE public.companies TO authenticated;
  END IF;
END $$;

-- 3.2 Bảng engineers: Khóa hoàn toàn anon, chặn user thường tự nâng quyền / khóa người khác
SELECT public._drop_all_policies_on_table('engineers');
REVOKE ALL ON TABLE public.engineers FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.engineers TO authenticated;

CREATE POLICY "rbac_select_engineers" ON public.engineers
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(engineers)->>'company_id'));

CREATE POLICY "rbac_insert_engineers" ON public.engineers
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(engineers)->>'company_id')
    AND (public.is_current_system_admin() OR public.has_app_permission('MANAGE_USERS'))
  );

CREATE POLICY "rbac_update_engineers" ON public.engineers
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(engineers)->>'company_id')
    AND (
      public.is_current_system_admin()
      OR public.has_app_permission('MANAGE_USERS')
      OR public.has_app_permission('EDIT_USERS')
      OR id::TEXT = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
      OR auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    public.row_in_current_company(to_jsonb(engineers)->>'company_id')
    AND (
      public.is_current_system_admin()
      OR public.has_app_permission('MANAGE_USERS')
      OR public.has_app_permission('EDIT_USERS')
      OR id::TEXT = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
      OR auth_user_id = auth.uid()
    )
  );

CREATE POLICY "rbac_delete_engineers" ON public.engineers
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(engineers)->>'company_id')
    AND (public.is_current_system_admin() OR public.has_app_permission('MANAGE_USERS'))
  );

-- Trigger bảo vệ chống user thường tự leo thang quyền (permissions, role_level, is_locked)
CREATE OR REPLACE FUNCTION public.guard_engineer_privilege_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_manage_perms BOOLEAN;
  v_can_manage_users BOOLEAN;
BEGIN
  -- Cho phép các migration/service_role (auth.uid() IS NULL ở SQL console)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  v_can_manage_perms := public.is_current_system_admin() OR public.has_app_permission('MANAGE_PERMISSIONS');
  v_can_manage_users := v_can_manage_perms OR public.has_app_permission('MANAGE_USERS');

  IF NOT v_can_manage_perms THEN
    IF NEW.permissions IS DISTINCT FROM OLD.permissions
       OR COALESCE(NEW.role_level, '') IS DISTINCT FROM COALESCE(OLD.role_level, '') THEN
      RAISE EXCEPTION 'Không có quyền thay đổi phân quyền hoặc cấp bậc tài khoản.';
    END IF;
  END IF;

  IF NOT v_can_manage_users THEN
    IF COALESCE(NEW.is_locked, FALSE) IS DISTINCT FROM COALESCE(OLD.is_locked, FALSE)
       OR COALESCE(NEW.is_active, TRUE) IS DISTINCT FROM COALESCE(OLD.is_active, TRUE)
       OR COALESCE(NEW.role, '') IS DISTINCT FROM COALESCE(OLD.role, '') THEN
      RAISE EXCEPTION 'Không có quyền khóa/mở khóa hoặc thay đổi vai trò tài khoản.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_engineer_privilege_fields ON public.engineers;
CREATE TRIGGER trg_guard_engineer_privilege_fields
  BEFORE UPDATE ON public.engineers
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_engineer_privilege_fields();

-- 3.3 Bảng departments & department_transfer_history
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['departments', 'department_transfer_history']
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      PERFORM public._drop_all_policies_on_table(t);
      EXECUTE format(
        'CREATE POLICY "rbac_select_%s" ON public.%I FOR SELECT TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id''))',
        t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_write_%s" ON public.%I FOR ALL TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.is_current_system_admin() OR public.has_app_permission(''MANAGE_DEPARTMENTS'') OR public.has_app_permission(''MANAGE_USERS''))) WITH CHECK (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.is_current_system_admin() OR public.has_app_permission(''MANAGE_DEPARTMENTS'') OR public.has_app_permission(''MANAGE_USERS'')))',
        t, t, t, t
      );
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    END IF;
  END LOOP;
END $$;

-- 3.4 Bảng activity_logs: Cô lập chặt COMPANY_APP_SETTINGS, ROLE_LEVELS_CONFIG, PAYROLL_CONFIRMATION
SELECT public._drop_all_policies_on_table('activity_logs');
REVOKE ALL ON TABLE public.activity_logs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.activity_logs TO authenticated;

CREATE POLICY "rbac_select_activity_logs" ON public.activity_logs
  FOR SELECT TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(activity_logs)->>'company_id')
    AND (
      CASE
        WHEN COALESCE(icon, '') = 'PAYROLL_CONFIRMATION' THEN
          public.has_app_permission('MANAGE_PAYROLL')
          OR public.is_current_system_admin()
          OR COALESCE((CASE WHEN LEFT(TRIM(COALESCE(action, '')), 1) = '{' THEN action::jsonb->>'userId' ELSE '' END), '') =
             (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
        WHEN COALESCE(icon, '') LIKE 'USER_APP_SETTINGS_%' THEN
          public.is_current_system_admin()
          OR icon = 'USER_APP_SETTINGS_' || (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
        ELSE TRUE
      END
    )
  );

CREATE POLICY "rbac_insert_activity_logs" ON public.activity_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(activity_logs)->>'company_id')
    AND (
      CASE
        WHEN COALESCE(icon, '') IN ('COMPANY_APP_SETTINGS', 'ROLE_LEVELS_CONFIG') THEN
          public.is_current_system_admin()
          OR public.has_app_permission('MANAGE_SETTINGS')
          OR public.has_app_permission('MANAGE_PERMISSIONS')
        WHEN COALESCE(icon, '') = 'PAYROLL_CONFIRMATION' THEN
          public.has_app_permission('MANAGE_PAYROLL')
          OR (
            public.has_app_permission('SIGN_PAYROLL')
            AND COALESCE((CASE WHEN LEFT(TRIM(COALESCE(action, '')), 1) = '{' THEN action::jsonb->>'userId' ELSE '' END), '') =
                (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
          )
        WHEN COALESCE(icon, '') LIKE 'USER_APP_SETTINGS_%' THEN
          public.is_current_system_admin()
          OR icon = 'USER_APP_SETTINGS_' || (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
        ELSE TRUE
      END
    )
  );

CREATE POLICY "rbac_update_activity_logs" ON public.activity_logs
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(activity_logs)->>'company_id')
    AND (
      CASE
        WHEN COALESCE(icon, '') IN ('COMPANY_APP_SETTINGS', 'ROLE_LEVELS_CONFIG') THEN
          public.is_current_system_admin()
          OR public.has_app_permission('MANAGE_SETTINGS')
          OR public.has_app_permission('MANAGE_PERMISSIONS')
        WHEN COALESCE(icon, '') = 'PAYROLL_CONFIRMATION' THEN
          public.has_app_permission('MANAGE_PAYROLL')
          OR (
            public.has_app_permission('SIGN_PAYROLL')
            AND COALESCE((CASE WHEN LEFT(TRIM(COALESCE(action, '')), 1) = '{' THEN action::jsonb->>'userId' ELSE '' END), '') =
                (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
          )
        WHEN COALESCE(icon, '') IN ('LEAVE_REQUEST', 'ATTENDANCE_ADJUSTMENT') THEN
          public.is_current_system_admin()
          OR public.has_app_permission('APPROVE_LEAVE_STEP1')
          OR public.has_app_permission('APPROVE_LEAVE_FINAL')
          OR public.has_app_permission('APPROVE_ATTENDANCE_ADJUSTMENT')
          OR public.has_app_permission('MANAGE_ATTENDANCE')
          OR COALESCE((CASE WHEN LEFT(TRIM(COALESCE(action, '')), 1) = '{' THEN COALESCE(action::jsonb->>'requesterId', action::jsonb->>'userId') ELSE '' END), '') =
             (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
        WHEN COALESCE(icon, '') LIKE 'USER_APP_SETTINGS_%' THEN
          public.is_current_system_admin()
          OR icon = 'USER_APP_SETTINGS_' || (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
        ELSE public.is_current_system_admin()
      END
    )
  )
  WITH CHECK (
    public.row_in_current_company(to_jsonb(activity_logs)->>'company_id')
    AND (
      CASE
        WHEN COALESCE(icon, '') IN ('COMPANY_APP_SETTINGS', 'ROLE_LEVELS_CONFIG') THEN
          public.is_current_system_admin()
          OR public.has_app_permission('MANAGE_SETTINGS')
          OR public.has_app_permission('MANAGE_PERMISSIONS')
        WHEN COALESCE(icon, '') = 'PAYROLL_CONFIRMATION' THEN
          public.has_app_permission('MANAGE_PAYROLL')
          OR (
            public.has_app_permission('SIGN_PAYROLL')
            AND COALESCE((CASE WHEN LEFT(TRIM(COALESCE(action, '')), 1) = '{' THEN action::jsonb->>'userId' ELSE '' END), '') =
                (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
          )
        ELSE TRUE
      END
    )
  );

CREATE POLICY "rbac_delete_activity_logs" ON public.activity_logs
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(activity_logs)->>'company_id')
    AND (
      public.is_current_system_admin()
      OR (COALESCE(icon, '') = 'PAYROLL_CONFIRMATION' AND public.has_app_permission('MANAGE_PAYROLL'))
      OR (
        COALESCE(icon, '') IN ('LEAVE_REQUEST', 'ATTENDANCE_ADJUSTMENT')
        AND COALESCE((CASE WHEN LEFT(TRIM(COALESCE(action, '')), 1) = '{' THEN COALESCE(action::jsonb->>'requesterId', action::jsonb->>'userId') ELSE '' END), '') =
            (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
      )
    )
  );

-- ============================================================================
-- PHẦN 4: SIẾT RLS NHÓM TÀI CHÍNH, MUA HÀNG & LƯƠNG
-- ============================================================================

-- 4.1 fund_requests & fund_request_history
SELECT public._drop_all_policies_on_table('fund_requests');
REVOKE ALL ON TABLE public.fund_requests FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fund_requests TO authenticated;

CREATE POLICY "rbac_select_fund_requests" ON public.fund_requests
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(fund_requests)->>'company_id'));

CREATE POLICY "rbac_insert_fund_requests" ON public.fund_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(fund_requests)->>'company_id')
    AND (
      creator_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
      OR public.has_app_permission('CHECK_FUND_REQUEST')
      OR public.has_app_permission('APPROVE_FUND_REQUEST')
    )
  );

CREATE POLICY "rbac_update_fund_requests" ON public.fund_requests
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(fund_requests)->>'company_id')
    AND (
      (
        status IN ('DRAFT', 'PENDING_CHECK', 'NEED_MORE_INFO')
        AND COALESCE(TRIM(transfer_doc_url), '') = ''
        AND (
          creator_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
          OR public.has_app_permission('CHECK_FUND_REQUEST')
          OR public.has_app_permission('APPROVE_FUND_REQUEST')
        )
      )
      OR (
        public.has_app_permission('APPROVE_FUND_REQUEST')
        OR public.has_app_permission('PROCESS_FUND_TRANSFER')
      )
    )
  )
  WITH CHECK (
    public.row_in_current_company(to_jsonb(fund_requests)->>'company_id')
  );

CREATE POLICY "rbac_delete_fund_requests" ON public.fund_requests
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(fund_requests)->>'company_id')
    AND (
      (status IN ('DRAFT', 'PENDING_CHECK') AND creator_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1))
      OR public.has_app_permission('APPROVE_FUND_REQUEST')
    )
  );

SELECT public._drop_all_policies_on_table('fund_request_history');
REVOKE ALL ON TABLE public.fund_request_history FROM anon;
GRANT SELECT, INSERT ON TABLE public.fund_request_history TO authenticated;

CREATE POLICY "rbac_select_fund_request_history" ON public.fund_request_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.fund_requests fr
      WHERE fr.id = fund_request_id
        AND public.row_in_current_company(to_jsonb(fr)->>'company_id')
    )
  );

CREATE POLICY "rbac_insert_fund_request_history" ON public.fund_request_history
  FOR INSERT TO authenticated
  WITH CHECK (
    actor_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
    AND EXISTS (
      SELECT 1 FROM public.fund_requests fr
      WHERE fr.id = fund_request_id
        AND public.row_in_current_company(to_jsonb(fr)->>'company_id')
    )
  );

-- 4.2 purchase_requests, purchase_request_items, purchase_orders & bảng con
SELECT public._drop_all_policies_on_table('purchase_requests');
REVOKE ALL ON TABLE public.purchase_requests FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.purchase_requests TO authenticated;

CREATE POLICY "rbac_select_purchase_requests" ON public.purchase_requests
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(purchase_requests)->>'company_id'));

CREATE POLICY "rbac_insert_purchase_requests" ON public.purchase_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(purchase_requests)->>'company_id')
    AND (
      public.has_app_permission('CREATE_PURCHASE_REQUEST')
      OR public.has_app_permission('APPROVE_PURCHASE_ORDER')
      OR public.has_app_permission('EDIT_PAYMENTS')
      OR public.has_app_permission('MANAGE_INVENTORY')
    )
  );

CREATE POLICY "rbac_update_purchase_requests" ON public.purchase_requests
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(purchase_requests)->>'company_id')
    AND (
      public.has_app_permission('APPROVE_PURCHASE_ORDER')
      OR public.has_app_permission('EDIT_PAYMENTS')
      OR public.has_app_permission('PROCESS_FUND_TRANSFER')
      OR (
        status IN ('DRAFT', 'PENDING_CHECK', 'APPROVED', 'ORDERED', 'PARTIAL_RECEIVED', 'RECEIVED', 'DOCUMENT_RECONCILIATION')
        AND (
          creator_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
          OR public.has_app_permission('CREATE_PURCHASE_REQUEST')
          OR public.has_app_permission('MANAGE_INVENTORY')
        )
      )
    )
  )
  WITH CHECK (public.row_in_current_company(to_jsonb(purchase_requests)->>'company_id'));

CREATE POLICY "rbac_delete_purchase_requests" ON public.purchase_requests
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(purchase_requests)->>'company_id')
    AND (
      (status IN ('DRAFT', 'PENDING_CHECK') AND creator_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1))
      OR public.has_app_permission('APPROVE_PURCHASE_ORDER')
    )
  );

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'purchase_request_items',
    'purchase_orders',
    'purchase_request_history',
    'goods_receipts',
    'goods_receipt_items',
    'purchase_goods_receipts',
    'purchase_request_audit_logs'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      PERFORM public._drop_all_policies_on_table(t);
      EXECUTE format(
        'CREATE POLICY "rbac_select_%s" ON public.%I FOR SELECT TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id''))',
        t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_insert_%s" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.has_app_permission(''CREATE_PURCHASE_REQUEST'') OR public.has_app_permission(''APPROVE_PURCHASE_ORDER'') OR public.has_app_permission(''EDIT_PAYMENTS'') OR public.has_app_permission(''PROCESS_FUND_TRANSFER'') OR public.has_app_permission(''MANAGE_INVENTORY'')))',
        t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_update_%s" ON public.%I FOR UPDATE TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.has_app_permission(''CREATE_PURCHASE_REQUEST'') OR public.has_app_permission(''APPROVE_PURCHASE_ORDER'') OR public.has_app_permission(''EDIT_PAYMENTS'') OR public.has_app_permission(''PROCESS_FUND_TRANSFER'') OR public.has_app_permission(''MANAGE_INVENTORY''))) WITH CHECK (public.row_in_current_company(to_jsonb(%I)->>''company_id''))',
        t, t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_delete_%s" ON public.%I FOR DELETE TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.has_app_permission(''APPROVE_PURCHASE_ORDER'') OR public.has_app_permission(''DELETE_PROJECTS'')))',
        t, t, t
      );
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    END IF;
  END LOOP;
END $$;

-- 4.3 expenses
SELECT public._drop_all_policies_on_table('expenses');
REVOKE ALL ON TABLE public.expenses FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.expenses TO authenticated;

CREATE POLICY "rbac_select_expenses" ON public.expenses
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(expenses)->>'company_id'));

CREATE POLICY "rbac_insert_expenses" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(expenses)->>'company_id')
    AND (
      public.has_app_permission('EDIT_EXPENSES')
      OR public.has_app_permission('MANAGE_OFFICE_COSTS')
      OR public.has_app_permission('EDIT_PAYMENTS')
      OR public.has_app_permission('PROCESS_FUND_TRANSFER')
      OR public.has_app_permission('CREATE_PURCHASE_REQUEST')
      OR public.has_app_permission('APPROVE_FUND_REQUEST')
    )
  );

CREATE POLICY "rbac_update_expenses" ON public.expenses
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(expenses)->>'company_id')
    AND (
      public.has_app_permission('EDIT_EXPENSES')
      OR public.has_app_permission('MANAGE_OFFICE_COSTS')
      OR public.has_app_permission('EDIT_PAYMENTS')
      OR public.has_app_permission('PROCESS_FUND_TRANSFER')
      OR public.has_app_permission('APPROVE_FUND_REQUEST')
    )
  )
  WITH CHECK (public.row_in_current_company(to_jsonb(expenses)->>'company_id'));

CREATE POLICY "rbac_delete_expenses" ON public.expenses
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(expenses)->>'company_id')
    AND (
      public.has_app_permission('EDIT_EXPENSES')
      OR public.has_app_permission('MANAGE_OFFICE_COSTS')
      OR public.has_app_permission('APPROVE_FUND_REQUEST')
    )
  );

-- 4.4 labor_payrolls + bảng payrolls / monthly_payrolls (nếu tồn tại)
SELECT public._drop_all_policies_on_table('labor_payrolls');
REVOKE ALL ON TABLE public.labor_payrolls FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.labor_payrolls TO authenticated;

CREATE POLICY "rbac_select_labor_payrolls" ON public.labor_payrolls
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(labor_payrolls)->>'company_id'));

CREATE POLICY "rbac_insert_labor_payrolls" ON public.labor_payrolls
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(labor_payrolls)->>'company_id')
    AND (
      public.has_app_permission('MANAGE_PAYROLL')
      OR public.has_app_permission('EDIT_EXPENSES')
      OR public.has_app_permission('EDIT_PAYMENTS')
    )
  );

CREATE POLICY "rbac_update_labor_payrolls" ON public.labor_payrolls
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(labor_payrolls)->>'company_id')
    AND (
      public.has_app_permission('MANAGE_PAYROLL')
      OR public.has_app_permission('EDIT_EXPENSES')
      OR public.has_app_permission('EDIT_PAYMENTS')
    )
  )
  WITH CHECK (public.row_in_current_company(to_jsonb(labor_payrolls)->>'company_id'));

CREATE POLICY "rbac_delete_labor_payrolls" ON public.labor_payrolls
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(labor_payrolls)->>'company_id')
    AND (
      public.has_app_permission('MANAGE_PAYROLL')
      OR public.has_app_permission('EDIT_EXPENSES')
    )
  );

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['payrolls', 'monthly_payrolls']
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      PERFORM public._drop_all_policies_on_table(t);
      EXECUTE format(
        'CREATE POLICY "rbac_select_%s" ON public.%I FOR SELECT TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.has_app_permission(''MANAGE_PAYROLL'') OR COALESCE(to_jsonb(%I)->>''user_id'', to_jsonb(%I)->>''engineer_id'', '''') = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)))',
        t, t, t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_insert_%s" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND public.has_app_permission(''MANAGE_PAYROLL''))',
        t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_update_%s" ON public.%I FOR UPDATE TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.has_app_permission(''MANAGE_PAYROLL'') OR (public.has_app_permission(''SIGN_PAYROLL'') AND COALESCE(to_jsonb(%I)->>''user_id'', to_jsonb(%I)->>''engineer_id'', '''') = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)))) WITH CHECK (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.has_app_permission(''MANAGE_PAYROLL'') OR (public.has_app_permission(''SIGN_PAYROLL'') AND COALESCE(to_jsonb(%I)->>''user_id'', to_jsonb(%I)->>''engineer_id'', '''') = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1))))',
        t, t, t, t, t, t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_delete_%s" ON public.%I FOR DELETE TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND public.has_app_permission(''MANAGE_PAYROLL''))',
        t, t, t
      );
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- PHẦN 5: SIẾT RLS NHÓM DỰ ÁN, CÔNG VIỆC, KHO, CHẤM CÔNG & CHỨNG TỪ
-- ============================================================================

-- 5.1 projects & project_members
SELECT public._drop_all_policies_on_table('projects');
REVOKE ALL ON TABLE public.projects FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.projects TO authenticated;

CREATE POLICY "rbac_select_projects" ON public.projects
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(projects)->>'company_id'));

CREATE POLICY "rbac_insert_projects" ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(projects)->>'company_id')
    AND public.has_app_permission('CREATE_PROJECTS')
  );

CREATE POLICY "rbac_update_projects" ON public.projects
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(projects)->>'company_id')
    AND (
      public.has_app_permission('EDIT_PROJECTS')
      OR public.has_app_permission('CREATE_PROJECTS')
      OR public.has_app_permission('UPDATE_TASK_PROGRESS')
    )
  )
  WITH CHECK (public.row_in_current_company(to_jsonb(projects)->>'company_id'));

CREATE POLICY "rbac_delete_projects" ON public.projects
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(projects)->>'company_id')
    AND public.has_app_permission('DELETE_PROJECTS')
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'project_members') THEN
    PERFORM public._drop_all_policies_on_table('project_members');
    CREATE POLICY "rbac_select_project_members" ON public.project_members FOR SELECT TO authenticated
      USING (public.row_in_current_company(to_jsonb(project_members)->>'company_id'));
    CREATE POLICY "rbac_write_project_members" ON public.project_members FOR ALL TO authenticated
      USING (public.row_in_current_company(to_jsonb(project_members)->>'company_id') AND (public.has_app_permission('EDIT_PROJECTS') OR public.has_app_permission('CREATE_PROJECTS') OR public.has_app_permission('MANAGE_USERS')))
      WITH CHECK (public.row_in_current_company(to_jsonb(project_members)->>'company_id'));
    REVOKE ALL ON TABLE public.project_members FROM anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.project_members TO authenticated;
  END IF;
END $$;

-- 5.2 tasks & task_progress_reports
SELECT public._drop_all_policies_on_table('tasks');
REVOKE ALL ON TABLE public.tasks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tasks TO authenticated;

CREATE POLICY "rbac_select_tasks" ON public.tasks
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(tasks)->>'company_id'));

CREATE POLICY "rbac_insert_tasks" ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(tasks)->>'company_id')
    AND (
      public.has_app_permission('EDIT_TASKS')
      OR public.has_app_permission('IMPORT_TASKS')
      OR public.has_app_permission('ASSIGN_TASKS')
      OR public.has_app_permission('MANAGE_WORK_PLAN')
    )
  );

CREATE POLICY "rbac_update_tasks" ON public.tasks
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(tasks)->>'company_id')
    AND (
      public.has_app_permission('EDIT_TASKS')
      OR public.has_app_permission('ASSIGN_TASKS')
      OR public.has_app_permission('UPDATE_TASK_PROGRESS')
      OR public.has_app_permission('APPROVE_TASKS')
      OR public.has_app_permission('COMMENT_TASKS')
      OR public.has_app_permission('MANAGE_WORK_PLAN')
    )
  )
  WITH CHECK (public.row_in_current_company(to_jsonb(tasks)->>'company_id'));

CREATE POLICY "rbac_delete_tasks" ON public.tasks
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(tasks)->>'company_id')
    AND (
      public.has_app_permission('DELETE_TASKS')
      OR public.has_app_permission('EDIT_TASKS')
      OR public.has_app_permission('DELETE_PROJECTS')
    )
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'task_progress_reports') THEN
    PERFORM public._drop_all_policies_on_table('task_progress_reports');
    CREATE POLICY "rbac_select_task_progress_reports" ON public.task_progress_reports FOR SELECT TO authenticated
      USING (public.row_in_current_company(to_jsonb(task_progress_reports)->>'company_id'));
    CREATE POLICY "rbac_insert_task_progress_reports" ON public.task_progress_reports FOR INSERT TO authenticated
      WITH CHECK (public.row_in_current_company(to_jsonb(task_progress_reports)->>'company_id') AND (public.has_app_permission('UPDATE_TASK_PROGRESS') OR public.has_app_permission('EDIT_TASKS') OR public.has_app_permission('APPROVE_TASKS')));
    CREATE POLICY "rbac_update_task_progress_reports" ON public.task_progress_reports FOR UPDATE TO authenticated
      USING (public.row_in_current_company(to_jsonb(task_progress_reports)->>'company_id') AND (public.has_app_permission('APPROVE_TASKS') OR public.has_app_permission('EDIT_TASKS')))
      WITH CHECK (public.row_in_current_company(to_jsonb(task_progress_reports)->>'company_id'));
    REVOKE ALL ON TABLE public.task_progress_reports FROM anon;
    GRANT SELECT, INSERT, UPDATE ON TABLE public.task_progress_reports TO authenticated;
  END IF;
END $$;

-- 5.3 materials, material_plans, purchasing_plans & inventory_transactions
SELECT public._drop_all_policies_on_table('materials');
REVOKE ALL ON TABLE public.materials FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.materials TO authenticated;

CREATE POLICY "rbac_select_materials" ON public.materials
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(materials)->>'company_id'));

CREATE POLICY "rbac_insert_materials" ON public.materials
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(materials)->>'company_id')
    AND (
      public.has_app_permission('IMPORT_MATERIALS')
      OR public.has_app_permission('EDIT_MATERIALS')
      OR public.has_app_permission('MANAGE_INVENTORY')
      OR public.has_app_permission('CREATE_PURCHASE_REQUEST')
    )
  );

CREATE POLICY "rbac_update_materials" ON public.materials
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(materials)->>'company_id')
    AND (
      public.has_app_permission('EDIT_MATERIALS')
      OR public.has_app_permission('UPDATE_MATERIAL_STATUS')
      OR public.has_app_permission('MANAGE_INVENTORY')
      OR public.has_app_permission('EDIT_PRICES')
    )
  )
  WITH CHECK (public.row_in_current_company(to_jsonb(materials)->>'company_id'));

CREATE POLICY "rbac_delete_materials" ON public.materials
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(materials)->>'company_id')
    AND (
      public.has_app_permission('EDIT_MATERIALS')
      OR public.has_app_permission('MANAGE_INVENTORY')
      OR public.has_app_permission('DELETE_PROJECTS')
    )
  );

SELECT public._drop_all_policies_on_table('inventory_transactions');
REVOKE ALL ON TABLE public.inventory_transactions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.inventory_transactions TO authenticated;

CREATE POLICY "rbac_select_inventory_transactions" ON public.inventory_transactions
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(inventory_transactions)->>'company_id'));

CREATE POLICY "rbac_insert_inventory_transactions" ON public.inventory_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(inventory_transactions)->>'company_id')
    AND (
      public.has_app_permission('MANAGE_INVENTORY')
      OR public.has_app_permission('IMPORT_MATERIALS')
      OR public.has_app_permission('UPDATE_MATERIAL_STATUS')
      OR public.has_app_permission('CREATE_PURCHASE_REQUEST')
    )
  );

CREATE POLICY "rbac_update_inventory_transactions" ON public.inventory_transactions
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(inventory_transactions)->>'company_id')
    AND (public.has_app_permission('MANAGE_INVENTORY') OR public.has_app_permission('EDIT_MATERIALS'))
  )
  WITH CHECK (public.row_in_current_company(to_jsonb(inventory_transactions)->>'company_id'));

CREATE POLICY "rbac_delete_inventory_transactions" ON public.inventory_transactions
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(inventory_transactions)->>'company_id')
    AND public.has_app_permission('MANAGE_INVENTORY')
  );

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['material_plans', 'purchasing_plans']
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      PERFORM public._drop_all_policies_on_table(t);
      EXECUTE format(
        'CREATE POLICY "rbac_select_%s" ON public.%I FOR SELECT TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id''))',
        t, t, t
      );
      EXECUTE format(
        'CREATE POLICY "rbac_write_%s" ON public.%I FOR ALL TO authenticated USING (public.row_in_current_company(to_jsonb(%I)->>''company_id'') AND (public.has_app_permission(''EDIT_MATERIALS'') OR public.has_app_permission(''IMPORT_MATERIALS'') OR public.has_app_permission(''CREATE_PURCHASE_REQUEST'') OR public.has_app_permission(''EDIT_PRICES'') OR public.has_app_permission(''EDIT_PAYMENTS'') OR public.has_app_permission(''MANAGE_INVENTORY''))) WITH CHECK (public.row_in_current_company(to_jsonb(%I)->>''company_id''))',
        t, t, t, t
      );
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    END IF;
  END LOOP;
END $$;

-- 5.4 attendance_logs
SELECT public._drop_all_policies_on_table('attendance_logs');
REVOKE ALL ON TABLE public.attendance_logs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.attendance_logs TO authenticated;

CREATE POLICY "rbac_select_attendance_logs" ON public.attendance_logs
  FOR SELECT TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(attendance_logs)->>'company_id')
    AND (
      user_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
      OR public.has_app_permission('VIEW_ALL_ATTENDANCE')
      OR public.has_app_permission('MANAGE_ATTENDANCE')
      OR public.has_app_permission('MANAGE_PAYROLL')
      OR public.has_app_permission('VIEW_USERS')
    )
  );

CREATE POLICY "rbac_insert_attendance_logs" ON public.attendance_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(to_jsonb(attendance_logs)->>'company_id')
    AND (
      user_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
      OR public.has_app_permission('MANAGE_ATTENDANCE')
      OR public.has_app_permission('MANAGE_PAYROLL')
    )
  );

CREATE POLICY "rbac_update_attendance_logs" ON public.attendance_logs
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(attendance_logs)->>'company_id')
    AND (
      user_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
      OR public.has_app_permission('MANAGE_ATTENDANCE')
      OR public.has_app_permission('MANAGE_PAYROLL')
    )
  )
  WITH CHECK (public.row_in_current_company(to_jsonb(attendance_logs)->>'company_id'));

CREATE POLICY "rbac_delete_attendance_logs" ON public.attendance_logs
  FOR DELETE TO authenticated
  USING (
    public.row_in_current_company(to_jsonb(attendance_logs)->>'company_id')
    AND (public.has_app_permission('MANAGE_ATTENDANCE') OR public.has_app_permission('MANAGE_PAYROLL'))
  );

-- 5.5 document_tracks, field_logs, issues, notifications, direct_messages
SELECT public._drop_all_policies_on_table('document_tracks');
REVOKE ALL ON TABLE public.document_tracks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.document_tracks TO authenticated;

CREATE POLICY "rbac_select_document_tracks" ON public.document_tracks FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(document_tracks)->>'company_id'));
CREATE POLICY "rbac_insert_document_tracks" ON public.document_tracks FOR INSERT TO authenticated
  WITH CHECK (public.row_in_current_company(to_jsonb(document_tracks)->>'company_id') AND (public.has_app_permission('CREATE_DOCUMENTS') OR public.has_app_permission('MANAGE_DOCUMENTS')));
CREATE POLICY "rbac_update_document_tracks" ON public.document_tracks FOR UPDATE TO authenticated
  USING (public.row_in_current_company(to_jsonb(document_tracks)->>'company_id') AND (public.has_app_permission('EDIT_DOCUMENTS') OR public.has_app_permission('MANAGE_DOCUMENTS')))
  WITH CHECK (public.row_in_current_company(to_jsonb(document_tracks)->>'company_id'));
CREATE POLICY "rbac_delete_document_tracks" ON public.document_tracks FOR DELETE TO authenticated
  USING (public.row_in_current_company(to_jsonb(document_tracks)->>'company_id') AND (public.has_app_permission('DELETE_DOCUMENTS') OR public.has_app_permission('MANAGE_DOCUMENTS')));

SELECT public._drop_all_policies_on_table('field_logs');
REVOKE ALL ON TABLE public.field_logs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.field_logs TO authenticated;

CREATE POLICY "rbac_select_field_logs" ON public.field_logs FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(field_logs)->>'company_id'));
CREATE POLICY "rbac_insert_field_logs" ON public.field_logs FOR INSERT TO authenticated
  WITH CHECK (public.row_in_current_company(to_jsonb(field_logs)->>'company_id') AND (public.has_app_permission('MANAGE_FIELD_LOGS') OR public.has_app_permission('UPDATE_TASK_PROGRESS') OR public.has_app_permission('EDIT_TASKS')));
CREATE POLICY "rbac_update_field_logs" ON public.field_logs FOR UPDATE TO authenticated
  USING (public.row_in_current_company(to_jsonb(field_logs)->>'company_id') AND (public.has_app_permission('MANAGE_FIELD_LOGS') OR public.has_app_permission('EDIT_TASKS')))
  WITH CHECK (public.row_in_current_company(to_jsonb(field_logs)->>'company_id'));
CREATE POLICY "rbac_delete_field_logs" ON public.field_logs FOR DELETE TO authenticated
  USING (public.row_in_current_company(to_jsonb(field_logs)->>'company_id') AND (public.has_app_permission('MANAGE_FIELD_LOGS') OR public.has_app_permission('EDIT_TASKS')));

SELECT public._drop_all_policies_on_table('issues');
REVOKE ALL ON TABLE public.issues FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.issues TO authenticated;

CREATE POLICY "rbac_select_issues" ON public.issues FOR SELECT TO authenticated
  USING (public.row_in_current_company(to_jsonb(issues)->>'company_id'));
CREATE POLICY "rbac_insert_issues" ON public.issues FOR INSERT TO authenticated
  WITH CHECK (public.row_in_current_company(to_jsonb(issues)->>'company_id') AND (public.has_app_permission('CREATE_ISSUES') OR public.has_app_permission('MANAGE_FIELD_LOGS') OR public.has_app_permission('EDIT_TASKS')));
CREATE POLICY "rbac_update_issues" ON public.issues FOR UPDATE TO authenticated
  USING (public.row_in_current_company(to_jsonb(issues)->>'company_id') AND (public.has_app_permission('RESOLVE_ISSUES') OR public.has_app_permission('CREATE_ISSUES') OR public.has_app_permission('EDIT_TASKS')))
  WITH CHECK (public.row_in_current_company(to_jsonb(issues)->>'company_id'));
CREATE POLICY "rbac_delete_issues" ON public.issues FOR DELETE TO authenticated
  USING (public.row_in_current_company(to_jsonb(issues)->>'company_id') AND (public.has_app_permission('RESOLVE_ISSUES') OR public.has_app_permission('EDIT_TASKS')));

SELECT public._drop_all_policies_on_table('notifications');
REVOKE ALL ON TABLE public.notifications FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notifications TO authenticated;

CREATE POLICY "rbac_all_notifications" ON public.notifications FOR ALL TO authenticated
  USING (public.row_in_current_company(to_jsonb(notifications)->>'company_id'))
  WITH CHECK (public.row_in_current_company(to_jsonb(notifications)->>'company_id'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'direct_messages') THEN
    PERFORM public._drop_all_policies_on_table('direct_messages');
    CREATE POLICY "rbac_select_direct_messages" ON public.direct_messages FOR SELECT TO authenticated
      USING (
        public.row_in_current_company(to_jsonb(direct_messages)->>'company_id')
        AND (
          sender_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
          OR receiver_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
          OR COALESCE(receiver_id, '') = ''
        )
      );
    CREATE POLICY "rbac_insert_direct_messages" ON public.direct_messages FOR INSERT TO authenticated
      WITH CHECK (
        public.row_in_current_company(to_jsonb(direct_messages)->>'company_id')
        AND sender_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
      );
    CREATE POLICY "rbac_update_direct_messages" ON public.direct_messages FOR UPDATE TO authenticated
      USING (
        public.row_in_current_company(to_jsonb(direct_messages)->>'company_id')
        AND (
          sender_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
          OR receiver_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1)
        )
      )
      WITH CHECK (public.row_in_current_company(to_jsonb(direct_messages)->>'company_id'));
    CREATE POLICY "rbac_delete_direct_messages" ON public.direct_messages FOR DELETE TO authenticated
      USING (
        public.row_in_current_company(to_jsonb(direct_messages)->>'company_id')
        AND (sender_id = (SELECT p.actor_id FROM public.current_actor_profile() p LIMIT 1) OR public.is_current_system_admin())
      );
    REVOKE ALL ON TABLE public.direct_messages FROM anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.direct_messages TO authenticated;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public._drop_all_policies_on_table(TEXT);

-- ============================================================================
-- PHẦN 6: XÁC THỰC QUYỀN NGAY TRONG CÁC POSTGRESQL RPC NHẠY CẢM
-- ============================================================================

-- 6.1 review_fund_request: Kiểm tra chặt CHECK / APPROVE / PROCESS_FUND_TRANSFER / CONFIRM_FUND_RECEIPT + khóa UNC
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
    IF NOT v_actor.is_highest AND NOT public.has_app_permission('CHECK_FUND_REQUEST') THEN
      RAISE EXCEPTION 'Bạn không có quyền CHECK_FUND_REQUEST để kiểm tra yêu cầu cấp quỹ.';
    END IF;
    IF NOT v_actor.is_highest AND v_req.checker_id IS NOT NULL AND v_req.checker_id <> '' AND v_req.checker_id <> v_actor.actor_id THEN
      RAISE EXCEPTION 'Bạn không phải người kiểm tra được phân công.';
    END IF;
    v_prev_before_info := NULL;

  ELSIF v_next_status = 'APPROVED_WAITING_ACCOUNTING' THEN
    IF v_req.status IN ('APPROVED_WAITING_ACCOUNTING', 'ACCOUNTING_PROCESSING')
       AND NULLIF(TRIM(COALESCE(p_accountant_id, '')), '') IS NOT NULL
       AND (v_actor.is_highest OR public.has_app_permission('APPROVE_FUND_REQUEST')) THEN
      v_is_reassign := TRUE;
      v_history_reason := COALESCE(
        NULLIF(TRIM(COALESCE(p_note, '')), ''),
        'Phân công / Chuyển kế toán xử lý: ' || COALESCE(NULLIF(TRIM(COALESCE(p_accountant_name, '')), ''), p_accountant_id)
      );
    ELSIF v_req.status NOT IN ('CHECKED_WAITING_APPROVAL', 'NEED_MORE_INFO') THEN
      RAISE EXCEPTION 'Phiếu phải qua bước kiểm tra trước khi phê duyệt.';
    END IF;

    IF NOT v_actor.is_highest AND NOT public.has_app_permission('APPROVE_FUND_REQUEST') THEN
      RAISE EXCEPTION 'Bạn không có quyền APPROVE_FUND_REQUEST để phê duyệt cấp quỹ.';
    END IF;
    v_prev_before_info := NULL;

  ELSIF v_next_status = 'ACCOUNTING_PROCESSING' THEN
    IF v_req.status <> 'APPROVED_WAITING_ACCOUNTING' THEN
      RAISE EXCEPTION 'Chỉ phiếu Đã duyệt chờ kế toán mới được tiếp nhận xử lý.';
    END IF;
    IF NOT v_actor.is_highest AND NOT public.has_app_permission('PROCESS_FUND_TRANSFER') THEN
      RAISE EXCEPTION 'Chỉ kế toán có quyền PROCESS_FUND_TRANSFER hoặc cấp có thẩm quyền mới được tiếp nhận chuyển tiền.';
    END IF;

  ELSIF v_next_status = 'TRANSFERRED_WAITING_CONFIRMATION' THEN
    IF v_req.status NOT IN ('APPROVED_WAITING_ACCOUNTING', 'ACCOUNTING_PROCESSING') THEN
      RAISE EXCEPTION 'Phiếu chưa được duyệt chi hoặc chưa ở bước chuyển tiền.';
    END IF;
    IF NOT v_actor.is_highest AND NOT public.has_app_permission('PROCESS_FUND_TRANSFER') THEN
      RAISE EXCEPTION 'Chỉ kế toán có quyền PROCESS_FUND_TRANSFER hoặc cấp có thẩm quyền mới được xác nhận chuyển tiền.';
    END IF;

  ELSIF v_next_status = 'COMPLETED' THEN
    IF v_req.status <> 'TRANSFERRED_WAITING_CONFIRMATION' THEN
      RAISE EXCEPTION 'Chỉ phiếu Đã chuyển khoản – chờ xác nhận mới được xác nhận đã nhận tiền.';
    END IF;
    IF NOT v_actor.is_highest
       AND NOT public.has_app_permission('CONFIRM_FUND_RECEIPT') THEN
      RAISE EXCEPTION 'Bạn không có quyền CONFIRM_FUND_RECEIPT để xác nhận đã nhận tiền.';
    END IF;
    IF NOT v_actor.is_highest
       AND COALESCE(v_req.creator_id, '') <> v_actor.actor_id
       AND LOWER(TRIM(COALESCE(v_req.creator_name, ''))) <> LOWER(TRIM(COALESCE(v_actor.actor_name, ''))) THEN
      RAISE EXCEPTION 'Chỉ người nhận/người lập phiếu hoặc lãnh đạo mới được xác nhận đã nhận tiền.';
    END IF;

  ELSIF v_next_status = 'NEED_MORE_INFO' THEN
    IF NOT v_actor.is_highest
       AND NOT public.has_app_permission('CHECK_FUND_REQUEST')
       AND NOT public.has_app_permission('APPROVE_FUND_REQUEST')
       AND NOT public.has_app_permission('PROCESS_FUND_TRANSFER') THEN
      RAISE EXCEPTION 'Bạn không có quyền yêu cầu bổ sung thông tin phiếu cấp quỹ.';
    END IF;
    v_prev_before_info := v_req.status;

  ELSIF v_next_status = 'REJECTED' THEN
    IF NOT v_actor.is_highest
       AND NOT public.has_app_permission('CHECK_FUND_REQUEST')
       AND NOT public.has_app_permission('APPROVE_FUND_REQUEST') THEN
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

-- 6.2 submit_task_progress_report: Xác thực quyền UPDATE_TASK_PROGRESS / APPROVE_TASKS trước khi ghi
CREATE OR REPLACE FUNCTION public.submit_task_progress_report(
  p_task_id TEXT,
  p_reported_volume NUMERIC,
  p_report_date DATE DEFAULT CURRENT_DATE,
  p_note TEXT DEFAULT NULL,
  p_images JSONB DEFAULT '[]'::jsonb,
  p_reporter_id TEXT DEFAULT NULL,
  p_reporter_name TEXT DEFAULT NULL,
  p_mark_pending_acceptance BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_actor RECORD;
  v_task public.tasks%ROWTYPE;
  v_total_vol NUMERIC;
  v_prev_vol NUMERIC;
  v_new_vol NUMERIC;
  v_ratio NUMERIC;
  v_pct NUMERIC;
  v_is_over BOOLEAN;
  v_extra NUMERIC;
  v_next_status TEXT;
  v_next_constr TEXT;
  v_report_id UUID;
  v_images JSONB;
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();

  IF NOT v_actor.is_highest
     AND NOT public.has_app_permission('UPDATE_TASK_PROGRESS')
     AND NOT public.has_app_permission('EDIT_TASKS')
     AND NOT public.has_app_permission('APPROVE_TASKS') THEN
    RAISE EXCEPTION 'Bạn không có quyền cập nhật tiến độ công việc.';
  END IF;

  IF NOT p_mark_pending_acceptance
     AND NOT v_actor.is_highest
     AND NOT public.has_app_permission('APPROVE_TASKS') THEN
    RAISE EXCEPTION 'Chỉ người có quyền APPROVE_TASKS mới được nghiệm thu hoàn thành công việc trực tiếp.';
  END IF;

  IF p_reported_volume IS NULL OR p_reported_volume < 0 THEN
    RAISE EXCEPTION 'Khối lượng báo cáo không hợp lệ (%).', p_reported_volume;
  END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE id::TEXT = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy công việc (%).', p_task_id;
  END IF;

  v_total_vol := GREATEST(COALESCE(v_task.volume, 0), 0);
  v_prev_vol := COALESCE(
    v_task.completed_volume,
    CASE
      WHEN v_total_vol > 0 THEN
        ROUND((CASE WHEN COALESCE(v_task.progress, 0) > 1 THEN v_task.progress / 100.0 ELSE COALESCE(v_task.progress, 0) END) * v_total_vol, 4)
      ELSE 0
    END
  );

  v_new_vol := GREATEST(0, v_prev_vol + p_reported_volume);

  IF v_total_vol > 0 THEN
    v_ratio := LEAST(1.0, ROUND(v_new_vol / v_total_vol, 4));
    v_is_over := v_new_vol > v_total_vol;
    v_extra := GREATEST(0, v_new_vol - v_total_vol);
  ELSE
    v_ratio := CASE WHEN COALESCE(v_task.progress, 0) > 1 THEN LEAST(1.0, v_task.progress / 100.0) ELSE LEAST(1.0, COALESCE(v_task.progress, 0)) END;
    v_is_over := FALSE;
    v_extra := 0;
  END IF;

  v_pct := ROUND(v_ratio * 100.0, 2);

  IF v_pct >= 100 THEN
    v_next_status := CASE WHEN p_mark_pending_acceptance THEN 'Chờ nghiệm thu' ELSE 'Hoàn thành' END;
    v_next_constr := CASE WHEN p_mark_pending_acceptance THEN 'Chờ nghiệm thu' ELSE 'Hoàn thành' END;
  ELSIF v_new_vol > 0 OR v_pct > 0 THEN
    v_next_status := 'Đang làm';
    v_next_constr := 'Đang làm';
  ELSE
    v_next_status := COALESCE(v_task.status, 'Chưa làm');
    v_next_constr := COALESCE(v_task.constr_status, 'Chưa làm');
  END IF;

  v_images := COALESCE(p_images, '[]'::jsonb);

  INSERT INTO public.task_progress_reports (
    task_id, project_code, report_date, reported_volume, cumulative_volume,
    progress_percent, is_over_volume, extra_volume, note, images,
    reporter_id, reporter_name
  ) VALUES (
    v_task.id::TEXT, v_task.project_code, COALESCE(p_report_date, CURRENT_DATE),
    p_reported_volume, v_new_vol, v_pct, v_is_over, v_extra,
    NULLIF(TRIM(COALESCE(p_note, '')), ''), v_images,
    COALESCE(NULLIF(TRIM(COALESCE(p_reporter_id, '')), ''), v_actor.actor_id),
    COALESCE(NULLIF(TRIM(COALESCE(p_reporter_name, '')), ''), v_actor.actor_name)
  )
  RETURNING id INTO v_report_id;

  UPDATE public.tasks
  SET completed_volume = v_new_vol,
      extra_volume = v_extra,
      progress = v_ratio,
      status = v_next_status,
      constr_status = v_next_constr,
      is_done = (v_next_status = 'Hoàn thành'),
      completed_at = CASE WHEN v_next_status = 'Hoàn thành' THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
      updated_by = COALESCE(NULLIF(TRIM(COALESCE(p_reporter_name, '')), ''), v_actor.actor_name, updated_by),
      updated_at = NOW()
  WHERE id = v_task.id;

  IF NULLIF(TRIM(COALESCE(p_note, '')), '') IS NOT NULL OR jsonb_array_length(v_images) > 0 THEN
    INSERT INTO public.field_logs (
      project_code, task_id, note, work_done, images, date, timestamp,
      created_by_id, created_by_name
    ) VALUES (
      v_task.project_code,
      v_task.id::TEXT,
      COALESCE(NULLIF(TRIM(COALESCE(p_note, '')), ''), format('Báo cáo sản lượng +%s %s (Lũy kế %s/%s %s)', p_reported_volume, COALESCE(v_task.unit, ''), v_new_vol, v_total_vol, COALESCE(v_task.unit, ''))),
      format('+%s %s (%s%%)', p_reported_volume, COALESCE(v_task.unit, ''), v_pct),
      v_images,
      COALESCE(p_report_date, CURRENT_DATE)::TEXT,
      NOW()::TEXT,
      COALESCE(NULLIF(TRIM(COALESCE(p_reporter_id, '')), ''), v_actor.actor_id),
      COALESCE(NULLIF(TRIM(COALESCE(p_reporter_name, '')), ''), v_actor.actor_name)
    );
  END IF;

  RETURN jsonb_build_object(
    'reportId', v_report_id,
    'taskId', v_task.id,
    'reportedVolume', p_reported_volume,
    'cumulativeVolume', v_new_vol,
    'totalVolume', v_total_vol,
    'progressRatio', v_ratio,
    'progressPercent', v_pct,
    'isOverVolume', v_is_over,
    'extraVolume', v_extra,
    'status', v_next_status
  );
END;
$function$;

-- 6.3 RPC Nghiệm thu công việc (yêu cầu APPROVE_TASKS)
CREATE OR REPLACE FUNCTION public.accept_task_completion(
  p_task_id TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_task public.tasks%ROWTYPE;
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  IF NOT v_actor.is_highest AND NOT public.has_app_permission('APPROVE_TASKS') THEN
    RAISE EXCEPTION 'Bạn không có quyền nghiệm thu công việc (APPROVE_TASKS).';
  END IF;

  SELECT * INTO v_task FROM public.tasks WHERE id::TEXT = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy công việc (%).', p_task_id;
  END IF;

  UPDATE public.tasks
  SET status = 'Hoàn thành',
      constr_status = 'Hoàn thành',
      progress = 1.0,
      is_done = TRUE,
      completed_at = COALESCE(completed_at, NOW()),
      updated_by = v_actor.actor_name,
      updated_at = NOW(),
      notes = COALESCE(NULLIF(TRIM(COALESCE(p_note, '')), ''), notes)
  WHERE id = v_task.id;

  RETURN jsonb_build_object('taskId', v_task.id, 'status', 'Hoàn thành', 'acceptedBy', v_actor.actor_name);
END;
$$;

-- 6.4 RPC Ký số bảng lương (yêu cầu SIGN_PAYROLL và chỉ cho ký bảng lương của chính mình hoặc có MANAGE_PAYROLL)
CREATE OR REPLACE FUNCTION public.sign_payroll_confirmation(
  p_user_id TEXT,
  p_month INTEGER,
  p_year INTEGER,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_existing_id UUID;
  v_merged JSONB;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();

  IF NOT public.has_app_permission('SIGN_PAYROLL') AND NOT public.has_app_permission('MANAGE_PAYROLL') THEN
    RAISE EXCEPTION 'Bạn không có quyền SIGN_PAYROLL để ký xác nhận bảng lương.';
  END IF;

  IF COALESCE(p_user_id, '') <> v_actor.actor_id AND NOT public.has_app_permission('MANAGE_PAYROLL') AND NOT v_actor.is_highest THEN
    RAISE EXCEPTION 'Không được phép ký xác nhận hoặc chỉnh sửa bảng lương của nhân sự khác.';
  END IF;

  v_merged := COALESCE(p_payload, '{}'::jsonb) || jsonb_build_object(
    'userId', p_user_id,
    'month', p_month,
    'year', p_year,
    'signatureStatus', 'signed',
    'signedByUserId', v_actor.actor_id,
    'signedByName', v_actor.actor_name,
    'signedAt', v_now,
    'updatedAt', v_now,
    'updatedBy', v_actor.actor_name
  );

  SELECT al.id INTO v_existing_id
  FROM public.activity_logs al
  WHERE al.icon = 'PAYROLL_CONFIRMATION'
    AND LEFT(TRIM(COALESCE(al.action, '')), 1) = '{'
    AND al.action::jsonb->>'userId' = p_user_id
    AND (al.action::jsonb->>'month')::INTEGER = p_month
    AND (al.action::jsonb->>'year')::INTEGER = p_year
  ORDER BY al.timestamp DESC
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.activity_logs
    SET action = v_merged::TEXT,
        "user" = COALESCE(v_merged->>'userName', v_actor.actor_name),
        timestamp = v_now
    WHERE id = v_existing_id;
  ELSE
    INSERT INTO public.activity_logs (
      "user", project, icon, action, timestamp
    ) VALUES (
      COALESCE(v_merged->>'userName', v_actor.actor_name),
      'PAYROLL_' || p_year || '_' || p_month,
      'PAYROLL_CONFIRMATION',
      v_merged::TEXT,
      v_now
    )
    RETURNING id INTO v_existing_id;
  END IF;

  RETURN v_merged || jsonb_build_object('id', v_existing_id, 'cloudId', v_existing_id);
END;
$$;

-- 6.5 RPC Khóa / Mở khóa tài khoản người dùng (yêu cầu System Admin hoặc MANAGE_USERS)
CREATE OR REPLACE FUNCTION public.set_engineer_lock_status(
  p_engineer_id UUID,
  p_locked BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_target public.engineers%ROWTYPE;
BEGIN
  SELECT * INTO v_actor FROM public.resolve_purchase_actor();
  IF NOT public.is_current_system_admin() AND NOT public.has_app_permission('MANAGE_USERS') THEN
    RAISE EXCEPTION 'Bạn không có quyền khóa/mở khóa tài khoản (MANAGE_USERS).';
  END IF;

  SELECT * INTO v_target FROM public.engineers WHERE id = p_engineer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy tài khoản nhân sự (%).', p_engineer_id;
  END IF;

  IF v_target.id::TEXT = v_actor.actor_id THEN
    RAISE EXCEPTION 'Không thể tự khóa chính tài khoản đang đăng nhập.';
  END IF;

  IF LOWER(COALESCE(v_target.username, '')) = 'admin' AND NOT public.is_current_system_admin() THEN
    RAISE EXCEPTION 'Không được phép khóa tài khoản System Admin.';
  END IF;

  UPDATE public.engineers
  SET is_locked = p_locked,
      is_active = NOT p_locked,
      updated_by = v_actor.actor_name,
      updated_at = NOW()
  WHERE id = p_engineer_id;

  RETURN jsonb_build_object(
    'id', p_engineer_id,
    'isLocked', p_locked,
    'isActive', NOT p_locked
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.accept_task_completion(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sign_payroll_confirmation(TEXT, INTEGER, INTEGER, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_engineer_lock_status(UUID, BOOLEAN) TO authenticated;
