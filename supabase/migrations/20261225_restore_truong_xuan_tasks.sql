-- ============================================================================
-- Script khôi phục 7 đầu mục tab Tiến độ (public.tasks + public.material_plans)
-- Dự án: TSM - VIETTEL HĐ TRƯỜNG XUÂN (code: TSM-VIETTEL-HD-TRUONG-XUAN)
-- An toàn: Dùng WHERE NOT EXISTS để không chèn trùng nếu dữ liệu đang tồn tại.
-- ============================================================================

INSERT INTO public.tasks (
  id, stt, code, name, project_code, project_name,
  volume, unit, progress, status, purchase_status, constr_status,
  is_done, is_section_header, section_name, parent_id, priority
)
SELECT
  v.id::uuid, v.stt, v.code, v.name,
  'TSM-VIETTEL-HD-TRUONG-XUAN',
  'TSM - VIETTEL HĐ TRƯỜNG XUÂN',
  v.volume, v.unit, v.progress, v.status, v.purchase_status, v.constr_status,
  false, v.is_section_header, 'Hàng hóa', v.parent_id::uuid, 'Medium'
FROM (
  VALUES
    ('f2a906d0-d84c-4071-b25b-7c0e18379579', '1',       'TSK-1797827626575', 'Hàng hóa',            0::numeric, '',    0::numeric,    'Chưa làm', '',               '',                true,  NULL),
    ('ccc013bc-946d-4304-87b0-090c98dfa5cd', '1.1',     'TSK-1797827645288', 'Máy vi tính để bàn',  6::numeric, 'Cái', 0.25::numeric, 'Đang làm', 'Chưa đặt hàng',  'Đang thi công',   false, NULL),
    ('e7b36c27-105f-4a53-9e4d-e291e5a2fd4d', '1.1.1.1', 'TSK-1797950326842', 'may tinhs moi',       5::numeric, 'cái', 0.5::numeric,  'Đang làm', 'Đã có hàng',     'Chưa thi công',   false, 'aa6674be-d795-4ac7-a6f3-61f3086ff0f5'),
    ('b30cc8f3-9310-40e8-ad55-ffbb965ab99b', '1.2',     'TSK-1797827662958', 'Máy in',              6::numeric, 'Cái', 0.75::numeric, 'Đang làm', 'Đã có hàng',     'Đang thi công',   false, NULL),
    ('792acfdf-c193-476c-8c3b-4c112f2584ed', '1.3',     'TSK-1797827673370', 'Máy scan',            6::numeric, 'Cái', 0.25::numeric, 'Đang làm', 'Chưa đặt hàng',  'Đang thi công',   false, NULL),
    ('fb628412-037d-4717-8fdf-ffbbcd345e22', '1.4',     'TSK-1797827686239', 'Bản quyền ',          6::numeric, 'Cái', 0.68::numeric, 'Đang làm', 'Đang giao hàng', 'Đang thi công',   false, NULL),
    ('a222c0e8-63ff-46ba-98fd-c9a13a2a4207', '1.5',     'TSK-1797827712826', 'Vật tư phụ',          6::numeric, 'Cái', 0.25::numeric, 'Đang làm', 'Chưa đặt hàng',  'Đang thi công',   false, NULL)
) AS v(id, stt, code, name, volume, unit, progress, status, purchase_status, constr_status, is_section_header, parent_id)
WHERE NOT EXISTS (
  SELECT 1 FROM public.tasks t
  WHERE t.project_code = 'TSM-VIETTEL-HD-TRUONG-XUAN'
    AND (t.id = v.id::uuid OR (t.stt = v.stt AND TRIM(t.name) = TRIM(v.name)))
);

INSERT INTO public.material_plans (
  id, project_code, stt, job_content, unit, contract_volume, ordered_status
)
SELECT
  v.id::uuid, 'TSM-VIETTEL-HD-TRUONG-XUAN', v.stt, v.job_content, v.unit, v.contract_volume, v.ordered_status
FROM (
  VALUES
    ('007cca39-1d26-4436-9887-d96b0f83fdc9', '1',       'Hàng hóa',            '',    0::numeric, ''),
    ('0bd5f123-a8bb-44ba-9bc6-1e95ebc6c16f', '1.1',     'Máy vi tính để bàn',  'Cái', 6::numeric, 'Chưa đặt hàng'),
    ('62e38838-0b76-417d-ba7e-47c80ab1758a', '1.1.1.1', 'may tinhs moi',       'cái', 5::numeric, 'Đã có hàng'),
    ('0e18484e-34a0-433b-b8bf-f1aa4bab7386', '1.2',     'Máy in',              'Cái', 6::numeric, 'Đã có hàng'),
    ('20fd3e3e-ad26-41e8-a1a4-56da30ca6430', '1.3',     'Máy scan',            'Cái', 6::numeric, 'Chưa đặt hàng'),
    ('54df93ed-1a13-4f2a-ab20-9f4d5009843f', '1.4',     'Bản quyền ',          'Cái', 6::numeric, 'Đang giao hàng'),
    ('12b70105-049d-4a52-80b4-65dfc6836b74', '1.5',     'Vật tư phụ',          'Cái', 6::numeric, 'Chưa đặt hàng')
) AS v(id, stt, job_content, unit, contract_volume, ordered_status)
WHERE NOT EXISTS (
  SELECT 1 FROM public.material_plans m
  WHERE m.project_code = 'TSM-VIETTEL-HD-TRUONG-XUAN'
    AND (m.id = v.id::uuid OR (m.stt = v.stt AND TRIM(m.job_content) = TRIM(v.job_content)))
);
