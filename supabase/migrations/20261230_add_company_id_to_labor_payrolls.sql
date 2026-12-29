-- ============================================================================
-- MIGRATION: 20261230_add_company_id_to_labor_payrolls.sql
-- Bổ sung cột company_id + backfill Tenant #1 cho bảng labor_payrolls, email_accounts, emails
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

NOTIFY pgrst, 'reload schema';
