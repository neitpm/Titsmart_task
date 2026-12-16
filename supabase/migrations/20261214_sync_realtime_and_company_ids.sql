-- Backfill NULL company_id records to default company and enable realtime sync on missing tables
INSERT INTO public.companies (
  id, code, name, plan, status, admin_email, max_users, max_storage_gb
) VALUES (
  '00000000-0000-0000-0000-000000000002',
  'TITSMART_TEST',
  'TITSMART - Tài khoản kiểm thử',
  'trial',
  'active',
  'test@titsmart.vn',
  5,
  1
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.company_modules (company_id, module_id)
SELECT '00000000-0000-0000-0000-000000000002', id
FROM public.modules
ON CONFLICT (company_id, module_id) DO NOTHING;

DO $$
DECLARE
  v_default_company uuid := '00000000-0000-0000-0000-000000000001';
  v_tbl text;
  v_tables text[] := ARRAY[
    'projects',
    'tasks',
    'materials',
    'inventory_transactions',
    'material_plans',
    'purchasing_plans',
    'expenses',
    'labor_payrolls',
    'document_tracks',
    'issues',
    'field_logs',
    'activity_logs',
    'notifications'
  ];
  v_rt_tables text[] := ARRAY[
    'materials',
    'inventory_transactions',
    'document_tracks',
    'material_plans',
    'purchasing_plans',
    'labor_payrolls',
    'field_logs'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'company_id'
    ) THEN
      EXECUTE format('UPDATE public.%I SET company_id = $1 WHERE company_id IS NULL', v_tbl)
      USING v_default_company;
    END IF;
  END LOOP;

  -- Sync engineers into default company and company_users
  UPDATE public.engineers
  SET company_id = v_default_company,
      company_role = COALESCE(
        NULLIF(company_role, ''),
        CASE
          WHEN LOWER(COALESCE(role, '')) LIKE '%quản trị%' OR LOWER(COALESCE(username, '')) = 'admin' THEN 'company_admin'
          WHEN LOWER(COALESCE(role, '')) LIKE '%giám đốc%' THEN 'director'
          WHEN LOWER(COALESCE(role, '')) LIKE '%quản lý%' OR LOWER(COALESCE(role, '')) = 'pm' THEN 'pm'
          ELSE 'staff'
        END
      )
  WHERE company_id IS NULL OR company_id = '00000000-0000-0000-0000-000000000002' OR company_role IS NULL OR company_role = '';

  INSERT INTO public.company_users (company_id, user_id, email, username, company_role, status)
  SELECT
    COALESCE(e.company_id, v_default_company),
    e.id,
    LOWER(TRIM(e.email)),
    e.username,
    COALESCE(NULLIF(e.company_role, ''), 'staff'),
    CASE WHEN e.is_active IS FALSE THEN 'inactive' ELSE 'active' END
  FROM public.engineers e
  WHERE e.email IS NOT NULL AND TRIM(e.email) <> ''
  ON CONFLICT (company_id, email) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    username = EXCLUDED.username,
    company_role = EXCLUDED.company_role,
    status = EXCLUDED.status;

  -- Add missing business tables to supabase_realtime publication
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_tbl IN ARRAY v_rt_tables LOOP
      IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = v_tbl
      ) AND NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
      END IF;
    END LOOP;
  END IF;
END $$;
