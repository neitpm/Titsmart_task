-- Migration: Fallback sync material_plans by (project_code, stt) when material_plan_id is NULL
-- Note: Run this in Supabase SQL Editor.

-- 1. Preview legacy purchase_request_items missing material_plan_id
-- SELECT pri.id, pr.project_code, pri.stt, pri.name, mp.id AS matched_plan_id
-- FROM public.purchase_request_items pri
-- JOIN public.purchase_requests pr ON pr.id = pri.purchase_request_id
-- JOIN public.material_plans mp ON mp.project_code = pr.project_code AND mp.stt = pri.stt
-- WHERE (pri.material_plan_id IS NULL OR pri.material_plan_id = '')
--   AND pri.stt IS NOT NULL AND pri.stt <> '';

-- 2. Backfill legacy purchase_request_items.material_plan_id
UPDATE public.purchase_request_items pri
SET material_plan_id = mp.id::TEXT
FROM public.purchase_requests pr
JOIN public.material_plans mp ON mp.project_code = pr.project_code
WHERE pri.purchase_request_id = pr.id
  AND mp.stt = pri.stt
  AND (pri.material_plan_id IS NULL OR pri.material_plan_id = '')
  AND pri.stt IS NOT NULL
  AND pri.stt <> '';
