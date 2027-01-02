-- Điểm chấm công phụ (Trạm / Khu vực) của dự án + cột đối soát GPS cho attendance_logs.
-- Chỉ THÊM bảng/cột, không sửa dữ liệu cũ. Chạy lại nhiều lần an toàn.

CREATE TABLE IF NOT EXISTS public.project_stations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  company_id UUID NOT NULL DEFAULT public.get_current_user_company_id()
    REFERENCES public.companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  address TEXT,
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m INTEGER NOT NULL DEFAULT 200 CHECK (radius_m > 0),
  note TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_stations_comp_proj
  ON public.project_stations(company_id, project_id);
CREATE INDEX IF NOT EXISTS idx_project_stations_project
  ON public.project_stations(project_id);

-- RLS: cùng công ty được xem; người có quyền dự án được thêm/sửa.
-- KHÔNG cấp DELETE: trạm ngừng dùng chỉ chuyển is_active = false để giữ lịch sử chấm công.
ALTER TABLE public.project_stations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.project_stations FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.project_stations TO authenticated;
GRANT ALL ON TABLE public.project_stations TO service_role;

DROP POLICY IF EXISTS "rbac_select_project_stations" ON public.project_stations;
CREATE POLICY "rbac_select_project_stations" ON public.project_stations
  FOR SELECT TO authenticated
  USING (public.row_in_current_company(company_id::text));

DROP POLICY IF EXISTS "rbac_insert_project_stations" ON public.project_stations;
CREATE POLICY "rbac_insert_project_stations" ON public.project_stations
  FOR INSERT TO authenticated
  WITH CHECK (
    public.row_in_current_company(company_id::text)
    AND (public.has_app_permission('EDIT_PROJECTS') OR public.has_app_permission('CREATE_PROJECTS'))
    -- projects cũng có RLS nên chỉ thấy dự án của chính công ty mình
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id)
  );

DROP POLICY IF EXISTS "rbac_update_project_stations" ON public.project_stations;
CREATE POLICY "rbac_update_project_stations" ON public.project_stations
  FOR UPDATE TO authenticated
  USING (
    public.row_in_current_company(company_id::text)
    AND public.has_app_permission('EDIT_PROJECTS')
  )
  WITH CHECK (
    public.row_in_current_company(company_id::text)
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id)
  );

-- attendance_logs: cột đối soát trạm & GPS.
-- Lưu ý: ứng dụng hiện ghi phiên chấm công dạng JSON vào activity_logs (icon = 'ATTENDANCE_SESSION');
-- các trường tương ứng trong JSON là stationId, stationName, checkInLat, checkInLng,
-- checkInAccuracyMeters, checkInDistanceMeters, matchedBy.
ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS station_id UUID REFERENCES public.project_stations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS checkin_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS checkin_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS accuracy_m DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS distance_m DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS matched_by TEXT CHECK (matched_by IN ('center', 'station'));

CREATE INDEX IF NOT EXISTS idx_attendance_logs_station
  ON public.attendance_logs(station_id) WHERE station_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
