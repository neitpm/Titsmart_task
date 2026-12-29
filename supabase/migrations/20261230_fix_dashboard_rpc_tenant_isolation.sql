-- ============================================================================
-- MIGRATION: 20261230_fix_dashboard_rpc_tenant_isolation.sql
-- Mục tiêu:
--   1. Sửa lỗi "COALESCE types text and uuid cannot be matched" trong
--      get_dashboard_overview / get_dashboard_charts / get_dashboard_summary
--      bằng ép kiểu company_id::TEXT an toàn (hỗ trợ cả cột UUID lẫn TEXT).
--   2. Cô lập chặt 3 RPC Dashboard theo company_id của phiên hiện tại.
--   3. Cập nhật current_actor_profile() nhận thêm fallback user_metadata.company_id
--      và khớp username nội bộ khi auth_user_id chưa kịp liên kết.
--   4. Đảm bảo bảng labor_payrolls, email_accounts, emails có cột company_id
--      và backfill về Tenant #1 (00000000-0000-0000-0000-000000000001).
-- ============================================================================

DO $$
DECLARE
  t TEXT;
  idx_name TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['labor_payrolls', 'email_accounts', 'emails']
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS company_id UUID', t);
      EXECUTE format('UPDATE public.%I SET company_id = %L::UUID WHERE company_id IS NULL', t, '00000000-0000-0000-0000-000000000001');
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN company_id SET DEFAULT public.get_current_user_company_id()', t);
      EXECUTE format('DROP TRIGGER IF EXISTS trg_assign_default_company_id ON public.%I', t);
      EXECUTE format('CREATE TRIGGER trg_assign_default_company_id BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.assign_default_company_id()', t);
      idx_name := 'idx_' || t || '_company_id';
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (company_id)', idx_name, t);
    END IF;
  END LOOP;
END $$;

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
  v_jwt_username TEXT := LOWER(TRIM(COALESCE(v_jwt->'user_metadata'->>'username', SPLIT_PART(v_jwt_email, '@', 1))));
  v_jwt_company TEXT := NULLIF(
    TRIM(COALESCE(v_jwt->'app_metadata'->>'company_id', v_jwt->'user_metadata'->>'company_id', '')),
    ''
  );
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
     OR (
       e.auth_user_id IS NULL
       AND v_jwt_username <> ''
       AND LOWER(TRIM(COALESCE(e.username, ''))) = v_jwt_username
       AND (v_jwt_company IS NULL OR COALESCE(to_jsonb(e)->>'company_id', '') = v_jwt_company)
     )
  ORDER BY
    (e.auth_user_id = v_uid) DESC,
    (e.id::TEXT = v_uid::TEXT) DESC,
    (v_jwt_email <> '' AND LOWER(TRIM(COALESCE(e.email, ''))) = v_jwt_email) DESC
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
      COALESCE(v_jwt->'app_metadata'->>'company_role', '')::TEXT,
      'level3'::TEXT,
      3,
      ARRAY[]::TEXT[],
      v_is_sys_admin,
      FALSE,
      v_is_sys_admin,
      FALSE;
    RETURN;
  END IF;

  IF v_eng.raw_company_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_cid := v_eng.raw_company_id::UUID;
  ELSIF v_jwt_company ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_cid := v_jwt_company::UUID;
  END IF;

  v_perms := COALESCE(v_eng.eperms, ARRAY[]::TEXT[]);
  v_company_role := LOWER(TRIM(COALESCE(v_eng.raw_company_role, '')));
  v_role_lower := LOWER(COALESCE(v_eng.raw_role, '') || ' ' || COALESCE(v_eng.etitle, ''));
  v_level_lower := LOWER(TRIM(COALESCE(v_eng.raw_role_level, '')));
  v_is_locked := (v_eng.raw_locked IS TRUE) OR (v_eng.raw_active IS FALSE);

  v_is_sys_admin := (
    v_company_role = 'company_admin'
    OR LOWER(TRIM(COALESCE(v_eng.eusername, ''))) = 'admin'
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

CREATE OR REPLACE FUNCTION public.get_dashboard_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cid TEXT := public.get_current_user_company_id()::TEXT;
  v_projects_total int := 0;
  v_projects_active int := 0;
  v_projects_done int := 0;
  v_total_income numeric := 0;
  v_total_expense numeric := 0;
  v_engineers_total int := 0;
  v_docs_total int := 0;
BEGIN
  SELECT
    count(*),
    count(*) FILTER (WHERE COALESCE(status, '') NOT IN ('COMPLETED', 'DONE', 'Hoàn thành')),
    count(*) FILTER (WHERE status IN ('COMPLETED', 'DONE', 'Hoàn thành'))
  INTO v_projects_total, v_projects_active, v_projects_done
  FROM public.projects
  WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid;

  SELECT
    COALESCE(SUM(COALESCE(income_amount, 0)), 0),
    COALESCE(SUM(COALESCE(amount, 0)), 0)
  INTO v_total_income, v_total_expense
  FROM public.expenses
  WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid;

  SELECT count(*)
  INTO v_engineers_total
  FROM public.engineers
  WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid;

  SELECT count(*)
  INTO v_docs_total
  FROM public.document_tracks
  WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid;

  RETURN jsonb_build_object(
    'projectsTotal', v_projects_total,
    'projectsActive', v_projects_active,
    'projectsDone', v_projects_done,
    'totalIncome', v_total_income,
    'totalExpense', v_total_expense,
    'balanceFund', v_total_income - v_total_expense,
    'engineersTotal', v_engineers_total,
    'docsTotal', v_docs_total
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_dashboard_overview(
  p_company_id text DEFAULT NULL,
  p_project_codes text[] DEFAULT NULL,
  p_date_from text DEFAULT NULL,
  p_date_to text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cid TEXT := public.get_current_user_company_id()::TEXT;
  v_projects_total int := 0;
  v_projects_active int := 0;
  v_projects_done int := 0;
  v_contract_value numeric := 0;

  v_tasks_total int := 0;
  v_tasks_done int := 0;
  v_tasks_in_progress int := 0;
  v_tasks_overdue int := 0;

  v_attendance_today int := 0;

  v_materials_total int := 0;
  v_materials_out int := 0;

  v_docs_total int := 0;
  v_docs_overdue int := 0;

  v_total_income numeric := 0;
  v_total_expense numeric := 0;

  v_risk_alerts jsonb := '[]'::jsonb;
  v_today text := to_char(CURRENT_DATE, 'YYYY-MM-DD');
BEGIN
  IF p_company_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     AND public.is_active_platform_admin() THEN
    v_cid := p_company_id;
  END IF;

  -- 1. Dự án
  SELECT
    count(*),
    count(*) FILTER (WHERE COALESCE(status, '') NOT IN ('completed', 'COMPLETED', 'DONE', 'Hoàn thành', 'on_hold')),
    count(*) FILTER (WHERE status IN ('completed', 'COMPLETED', 'DONE', 'Hoàn thành')),
    COALESCE(SUM(COALESCE(contract_value, 0)), 0)
  INTO v_projects_total, v_projects_active, v_projects_done, v_contract_value
  FROM public.projects
  WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
    AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR code = ANY(p_project_codes));

  -- 2. Công việc
  SELECT
    count(*) FILTER (WHERE COALESCE(is_section_header, false) = false),
    count(*) FILTER (WHERE COALESCE(is_section_header, false) = false AND (COALESCE(is_done, false) = true OR status = 'Hoàn thành' OR COALESCE(progress, 0) >= 100)),
    count(*) FILTER (WHERE COALESCE(is_section_header, false) = false AND COALESCE(is_done, false) = false AND status = 'Đang làm'),
    count(*) FILTER (WHERE COALESCE(is_section_header, false) = false AND COALESCE(is_done, false) = false AND COALESCE(status, '') <> 'Hoàn thành' AND COALESCE(progress, 0) < 100 AND due_date IS NOT NULL AND left(due_date::text, 10) < v_today)
  INTO v_tasks_total, v_tasks_done, v_tasks_in_progress, v_tasks_overdue
  FROM public.tasks
  WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
    AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes));

  -- 3. Chấm công hôm nay
  SELECT count(DISTINCT uid)
  INTO v_attendance_today
  FROM (
    SELECT COALESCE(to_jsonb(al)->>'user_id', to_jsonb(al)->>'engineer_id', to_jsonb(al)->>'user_name', al.id::text) AS uid
    FROM public.attendance_logs al
    WHERE COALESCE(NULLIF(TRIM(COALESCE(al.company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
      AND left(COALESCE(to_jsonb(al)->>'check_in_time', to_jsonb(al)->>'timestamp', to_jsonb(al)->>'created_at', ''), 10) = v_today
    UNION
    SELECT COALESCE(to_jsonb(act)->>'user_id', to_jsonb(act)->>'user', act.id::text) AS uid
    FROM public.activity_logs act
    WHERE COALESCE(NULLIF(TRIM(COALESCE(act.company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
      AND left(COALESCE(act."timestamp"::text, ''), 10) = v_today
      AND act.action::text ILIKE '%ATTENDANCE%'
  ) att;

  -- 4. Vật tư
  SELECT
    count(*),
    count(*) FILTER (WHERE (COALESCE(initial_stock, 0) + COALESCE(total_import, 0) - COALESCE(total_export, 0)) <= 0)
  INTO v_materials_total, v_materials_out
  FROM public.materials
  WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
    AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes));

  -- 5. Hồ sơ
  SELECT
    count(*),
    count(*) FILTER (WHERE due_date IS NOT NULL AND left(due_date::text, 10) < v_today AND COALESCE(doc_status, '') NOT IN ('Hoàn tất', 'Đã thanh toán', 'Đã thu'))
  INTO v_docs_total, v_docs_overdue
  FROM public.document_tracks
  WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
    AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes));

  -- 6. Tài chính thực tế (Expenses)
  SELECT
    COALESCE(SUM(COALESCE(income_amount, 0)), 0),
    COALESCE(SUM(CASE WHEN lower(trim(COALESCE(content, ''))) = 'quỹ' THEN 0 ELSE COALESCE(amount, 0) END), 0)
  INTO v_total_income, v_total_expense
  FROM public.expenses
  WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
    AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
    AND (p_date_from IS NULL OR left(COALESCE(date, created_at)::text, 10) >= p_date_from)
    AND (p_date_to IS NULL OR left(COALESCE(date, created_at)::text, 10) <= p_date_to);

  -- 7. Top 10 cảnh báo rủi ro theo company_id
  SELECT COALESCE(jsonb_agg(item), '[]'::jsonb)
  INTO v_risk_alerts
  FROM (
    SELECT * FROM (
      SELECT
        'TASK' AS kind,
        id::text AS id,
        name AS title,
        COALESCE(project_name, project_code, '') AS project,
        left(due_date::text, 10) AS ref_date,
        'Công việc quá hạn' AS reason,
        1 AS priority
      FROM public.tasks
      WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
        AND COALESCE(is_section_header, false) = false
        AND COALESCE(is_done, false) = false
        AND COALESCE(status, '') <> 'Hoàn thành'
        AND due_date IS NOT NULL
        AND left(due_date::text, 10) < v_today
        AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
      ORDER BY due_date ASC
      LIMIT 4
    ) t1
    UNION ALL
    SELECT * FROM (
      SELECT
        'DOC' AS kind,
        id::text AS id,
        COALESCE(contract_no, company, 'Hồ sơ') AS title,
        COALESCE(project_code, '') AS project,
        left(due_date::text, 10) AS ref_date,
        'Hồ sơ quá hạn thanh toán/thu' AS reason,
        2 AS priority
      FROM public.document_tracks
      WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
        AND due_date IS NOT NULL
        AND left(due_date::text, 10) < v_today
        AND COALESCE(doc_status, '') NOT IN ('Hoàn tất', 'Đã thanh toán', 'Đã thu')
        AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
      ORDER BY due_date ASC
      LIMIT 3
    ) t2
    UNION ALL
    SELECT * FROM (
      SELECT
        'MATERIAL' AS kind,
        id::text AS id,
        name AS title,
        COALESCE(project_name, project_code, '') AS project,
        '' AS ref_date,
        'Vật tư hết tồn kho' AS reason,
        3 AS priority
      FROM public.materials
      WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
        AND (COALESCE(initial_stock, 0) + COALESCE(total_import, 0) - COALESCE(total_export, 0)) <= 0
        AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
      LIMIT 3
    ) t3
    ORDER BY priority ASC
    LIMIT 10
  ) item;

  RETURN jsonb_build_object(
    'projects', jsonb_build_object(
      'total', v_projects_total,
      'active', v_projects_active,
      'completed', v_projects_done,
      'contractValue', v_contract_value
    ),
    'tasks', jsonb_build_object(
      'total', v_tasks_total,
      'completed', v_tasks_done,
      'inProgress', v_tasks_in_progress,
      'overdue', v_tasks_overdue
    ),
    'attendance', jsonb_build_object(
      'todayCount', v_attendance_today
    ),
    'materials', jsonb_build_object(
      'total', v_materials_total,
      'outOfStock', v_materials_out
    ),
    'documents', jsonb_build_object(
      'total', v_docs_total,
      'overdue', v_docs_overdue
    ),
    'finance', jsonb_build_object(
      'totalIncome', v_total_income,
      'totalExpense', v_total_expense,
      'balance', v_total_income - v_total_expense
    ),
    'riskAlerts', v_risk_alerts
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_dashboard_charts(
  p_company_id text DEFAULT NULL,
  p_project_codes text[] DEFAULT NULL,
  p_date_from text DEFAULT NULL,
  p_date_to text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cid TEXT := public.get_current_user_company_id()::TEXT;
  v_cashflow jsonb := '[]'::jsonb;
  v_workload jsonb := '[]'::jsonb;
  v_today date := CURRENT_DATE;
BEGIN
  IF p_company_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     AND public.is_active_platform_admin() THEN
    v_cid := p_company_id;
  END IF;

  -- Dòng tiền thực tế theo tháng (6 tháng gần nhất) theo company_id
  SELECT COALESCE(jsonb_agg(row_to_json(c) ORDER BY c.ym), '[]'::jsonb)
  INTO v_cashflow
  FROM (
    SELECT
      to_char(date_trunc('month', COALESCE(date::date, created_at::date)), 'YYYY-MM') AS ym,
      'T' || to_char(date_trunc('month', COALESCE(date::date, created_at::date)), 'MM/YY') AS label,
      COALESCE(SUM(COALESCE(income_amount, 0)), 0) AS income,
      COALESCE(SUM(CASE WHEN lower(trim(COALESCE(content, ''))) = 'quỹ' THEN 0 ELSE COALESCE(amount, 0) END), 0) AS expense
    FROM public.expenses
    WHERE COALESCE(NULLIF(TRIM(COALESCE(company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid
      AND COALESCE(date::date, created_at::date) >= date_trunc('month', v_today) - interval '5 months'
      AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
    GROUP BY 1, 2
  ) c;

  -- Khối lượng công việc 14 ngày gần nhất theo company_id
  SELECT COALESCE(jsonb_agg(row_to_json(w) ORDER BY w.day_str), '[]'::jsonb)
  INTO v_workload
  FROM (
    SELECT
      d.day_str,
      to_char(d.day_date, 'DD/MM') AS label,
      (SELECT count(*) FROM public.tasks t WHERE COALESCE(NULLIF(TRIM(COALESCE(t.company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid AND COALESCE(t.is_section_header, false) = false AND left(t.created_at::text, 10) = d.day_str AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR t.project_code = ANY(p_project_codes))) AS created_count,
      (SELECT count(*) FROM public.tasks t WHERE COALESCE(NULLIF(TRIM(COALESCE(t.company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid AND COALESCE(t.is_section_header, false) = false AND left(t.completed_at::text, 10) = d.day_str AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR t.project_code = ANY(p_project_codes))) AS completed_count,
      (SELECT count(*) FROM public.tasks t WHERE COALESCE(NULLIF(TRIM(COALESCE(t.company_id::TEXT, '')), ''), '00000000-0000-0000-0000-000000000001') = v_cid AND COALESCE(t.is_section_header, false) = false AND COALESCE(t.is_done, false) = false AND COALESCE(t.status, '') <> 'Hoàn thành' AND left(t.due_date::text, 10) = d.day_str AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR t.project_code = ANY(p_project_codes))) AS overdue_count
    FROM (
      SELECT
        gs::date AS day_date,
        to_char(gs::date, 'YYYY-MM-DD') AS day_str
      FROM generate_series(v_today - interval '13 days', v_today, interval '1 day') gs
    ) d
  ) w;

  RETURN jsonb_build_object(
    'cashflowMonthly', v_cashflow,
    'taskWorkloadDaily', v_workload
  );
END;
$$;

NOTIFY pgrst, 'reload schema';
