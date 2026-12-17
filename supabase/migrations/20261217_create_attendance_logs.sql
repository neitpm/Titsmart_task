-- Tạo bảng attendance_logs trên Production nếu chưa tồn tại
CREATE TABLE IF NOT EXISTS public.attendance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT,
  user_name TEXT,
  project_code TEXT,
  project_name TEXT,
  check_in_time TIMESTAMPTZ DEFAULT NOW(),
  check_out_time TIMESTAMPTZ,
  company_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Enable all for authenticated users" ON public.attendance_logs;
CREATE POLICY "Enable all for authenticated users"
  ON public.attendance_logs FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Enable read for anon" ON public.attendance_logs;
CREATE POLICY "Enable read for anon"
  ON public.attendance_logs FOR SELECT TO anon USING (true);
