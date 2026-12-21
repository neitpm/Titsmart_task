-- Migration: Fix RLS policies on departments & department_transfer_history, seed 7 departments, and backfill engineers.department_id
-- Safe & idempotent for Supabase Local and Production.

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all access to departments" ON public.departments;
CREATE POLICY "Allow all access to departments"
  ON public.departments
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

ALTER TABLE public.department_transfer_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all access to department_transfer_history" ON public.department_transfer_history;
CREATE POLICY "Allow all access to department_transfer_history"
  ON public.department_transfer_history
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

INSERT INTO public.departments (code, name, description, sort_order)
VALUES
  ('PB-UNASSIGNED', 'Chưa phân phòng', 'Nhân sự chưa được phân công vào phòng ban cụ thể', 0),
  ('PB-BGD', 'Ban Giám Đốc', 'Lãnh đạo điều hành công ty', 1),
  ('PB-KT', 'Phòng Kỹ thuật & Thi công', 'Kỹ sư, đội trưởng, giám sát công trình', 2),
  ('PB-KD', 'Phòng Kinh doanh & Đấu thầu', 'Phát triển dự án, đấu thầu, quan hệ khách hàng', 3),
  ('PB-KTTC', 'Phòng Kế toán & Tài chính', 'Quản lý tài chính, chi phí, bảng lương', 4),
  ('PB-HCNS', 'Phòng Hành chính Nhân sự', 'Tuyển dụng, chấm công, hành chính tổng hợp', 5),
  ('PB-CNTT', 'Phòng Công nghệ thông tin', 'Quản trị hệ thống, phần mềm và hạ tầng CNTT', 6)
ON CONFLICT (code) DO NOTHING;

-- Backfill engineers.department_id from departments matching department_code or department_name
UPDATE public.engineers e
SET department_id = d.id
FROM public.departments d
WHERE e.department_id IS NULL
  AND (
    (COALESCE(e.department_code, '') <> '' AND UPPER(TRIM(e.department_code)) = UPPER(TRIM(d.code)))
    OR (COALESCE(e.department_name, '') <> '' AND LOWER(TRIM(e.department_name)) = LOWER(TRIM(d.name)))
  );
