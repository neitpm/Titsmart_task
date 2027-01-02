-- Đồng bộ company_id cho các bản ghi tasks cũ bị NULL hoặc lệch công ty so với dự án cha
-- Tránh lỗi UPDATE khớp 0 dòng (406 Not Acceptable khi gọi .single()) dưới RLS rbac_update_tasks

UPDATE public.tasks t
SET company_id = p.company_id
FROM public.projects p
WHERE t.project_code = p.code
  AND p.company_id IS NOT NULL
  AND (t.company_id IS NULL OR t.company_id <> p.company_id);
