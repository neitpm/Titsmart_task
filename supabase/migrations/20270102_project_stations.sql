-- Tạo bảng trạm chấm công GPS theo dự án (public.project_stations)
CREATE TABLE IF NOT EXISTS public.project_stations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  address text,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  radius_m integer NOT NULL DEFAULT 500,
  note text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_stations_project_id
  ON public.project_stations (project_id);

CREATE INDEX IF NOT EXISTS idx_project_stations_project_active
  ON public.project_stations (project_id, is_active);

ALTER TABLE public.project_stations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rbac_select_project_stations" ON public.project_stations;
CREATE POLICY "rbac_select_project_stations" ON public.project_stations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_stations.project_id
        AND public.row_in_current_company(to_jsonb(p)->>'company_id')
    )
  );

DROP POLICY IF EXISTS "rbac_insert_project_stations" ON public.project_stations;
CREATE POLICY "rbac_insert_project_stations" ON public.project_stations
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_stations.project_id
        AND public.row_in_current_company(to_jsonb(p)->>'company_id')
        AND (public.has_app_permission('EDIT_PROJECTS') OR public.has_app_permission('CREATE_PROJECTS'))
    )
  );

DROP POLICY IF EXISTS "rbac_update_project_stations" ON public.project_stations;
CREATE POLICY "rbac_update_project_stations" ON public.project_stations
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_stations.project_id
        AND public.row_in_current_company(to_jsonb(p)->>'company_id')
        AND (public.has_app_permission('EDIT_PROJECTS') OR public.has_app_permission('CREATE_PROJECTS'))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_stations.project_id
        AND public.row_in_current_company(to_jsonb(p)->>'company_id')
        AND (public.has_app_permission('EDIT_PROJECTS') OR public.has_app_permission('CREATE_PROJECTS'))
    )
  );

DROP POLICY IF EXISTS "rbac_delete_project_stations" ON public.project_stations;
CREATE POLICY "rbac_delete_project_stations" ON public.project_stations
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_stations.project_id
        AND public.row_in_current_company(to_jsonb(p)->>'company_id')
        AND (public.has_app_permission('DELETE_PROJECTS') OR public.has_app_permission('EDIT_PROJECTS'))
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_stations TO authenticated;

NOTIFY pgrst, 'reload schema';
