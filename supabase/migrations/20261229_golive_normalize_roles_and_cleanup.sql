-- ============================================================================
-- MIGRATION: 20261229_golive_normalize_roles_and_cleanup.sql
-- Mục tiêu Giai đoạn 4 (Go-Live):
--   1. Đảm bảo chỉ có tài khoản kỹ thuật `admin` giữ quyền SYSTEM_ADMIN /
--      quản trị hệ thống (MANAGE_PERMISSIONS, MANAGE_SETTINGS, MANAGE_COMPANY_PORTAL).
--   2. Gỡ các quyền hệ thống thừa khỏi toàn bộ tài khoản nghiệp vụ và chuẩn hóa
--      bộ quyền + cấp bậc theo ROLE_TEMPLATES (cuongtv/tuan -> Ban Giám đốc,
--      tienta -> Kế toán trưởng level2, dan/trungnd/tien/htbinh -> QLDA level2,
--      tienit -> Kỹ thuật/Nhân viên level3).
--   3. Đánh dấu tách biệt các dự án kiểm thử QA (TEST-QA-2112, QA-2026, QA-2512-E2E)
--      khỏi dữ liệu vận hành khi bàn giao Go-Live.
-- ============================================================================

-- 1. Chuẩn hóa quyền tài khoản System Admin kỹ thuật (`admin`)
UPDATE public.engineers
SET role = 'Quản trị viên',
    title = 'Quản trị viên',
    permissions = '["VIEW_USERS","EDIT_USERS","MANAGE_USERS","MANAGE_PERMISSIONS","VIEW_ACTIVITY_LOG","MANAGE_SETTINGS","MANAGE_COMPANY_PORTAL","EXPORT_DATA"]'::jsonb,
    updated_by = 'GO_LIVE_NORMALIZE',
    updated_at = NOW()
WHERE LOWER(TRIM(COALESCE(username, ''))) = 'admin';

-- 2. Chuẩn hóa Giám đốc (`cuongtv`, `tuan`) theo mẫu DIRECTOR (Level 1, không giữ quyền hệ thống kỹ thuật)
UPDATE public.engineers
SET role_level = 'level1',
    permissions = '[
      "VIEW_DASHBOARD","VIEW_DASHBOARD_CASHFLOW","VIEW_DASHBOARD_PERSONNEL_COST",
      "VIEW_PROJECTS","CREATE_PROJECTS","EDIT_PROJECTS","DELETE_PROJECTS","VIEW_PROJECT_DIAGRAM","MANAGE_PROJECT_DIAGRAM",
      "VIEW_TASKS","VIEW_ALL_TASKS","EDIT_TASKS","DELETE_TASKS","ASSIGN_TASKS","UPDATE_TASK_PROGRESS","APPROVE_TASKS","COMMENT_TASKS","IMPORT_TASKS",
      "VIEW_WORK_PLAN","MANAGE_WORK_PLAN","VIEW_FIELD_LOGS","MANAGE_FIELD_LOGS","VIEW_ISSUES","CREATE_ISSUES","RESOLVE_ISSUES",
      "VIEW_FINANCE","EDIT_PRICES","VIEW_FINANCIAL_PERFORMANCE","VIEW_PAYMENTS","EDIT_PAYMENTS","VIEW_EXPENSES","EDIT_EXPENSES","VIEW_OFFICE_COSTS","MANAGE_OFFICE_COSTS",
      "CREATE_PURCHASE_REQUEST","APPROVE_PURCHASE_ORDER","CHECK_FUND_REQUEST","APPROVE_FUND_REQUEST","PROCESS_FUND_TRANSFER","CONFIRM_FUND_RECEIPT",
      "VIEW_MATERIALS","IMPORT_MATERIALS","EDIT_MATERIALS","UPDATE_MATERIAL_STATUS","MANAGE_INVENTORY","VIEW_INVENTORY_LOGS",
      "VIEW_DOCUMENTS","CREATE_DOCUMENTS","EDIT_DOCUMENTS","DELETE_DOCUMENTS","MANAGE_DOCUMENTS",
      "VIEW_USERS","EDIT_USERS","MANAGE_USERS","MANAGE_DEPARTMENTS","VIEW_ALL_ATTENDANCE","MANAGE_ATTENDANCE","APPROVE_LEAVE_STEP1","APPROVE_LEAVE_FINAL","APPROVE_ATTENDANCE_ADJUSTMENT","MANAGE_PAYROLL","SIGN_PAYROLL",
      "USE_EMAIL","USE_CHAT","EXPORT_DATA","VIEW_ACTIVITY_LOG"
    ]'::jsonb,
    updated_by = 'GO_LIVE_NORMALIZE',
    updated_at = NOW()
WHERE LOWER(TRIM(COALESCE(username, ''))) IN ('cuongtv', 'tuan');

-- 3. Chuẩn hóa Kế toán trưởng (`tienta`) theo mẫu ACCOUNTANT (Level 2, gỡ MANAGE_PERMISSIONS / DELETE_PROJECTS)
UPDATE public.engineers
SET role_level = 'level2',
    permissions = '[
      "VIEW_DASHBOARD","VIEW_DASHBOARD_CASHFLOW","VIEW_DASHBOARD_PERSONNEL_COST",
      "VIEW_PROJECTS",
      "VIEW_FINANCE","EDIT_PRICES","VIEW_FINANCIAL_PERFORMANCE","VIEW_PAYMENTS","EDIT_PAYMENTS",
      "VIEW_EXPENSES","EDIT_EXPENSES","VIEW_OFFICE_COSTS","MANAGE_OFFICE_COSTS",
      "CHECK_FUND_REQUEST","APPROVE_FUND_REQUEST","PROCESS_FUND_TRANSFER","CONFIRM_FUND_RECEIPT",
      "VIEW_DOCUMENTS","CREATE_DOCUMENTS","EDIT_DOCUMENTS","MANAGE_DOCUMENTS",
      "VIEW_USERS","VIEW_ALL_ATTENDANCE","MANAGE_PAYROLL","SIGN_PAYROLL",
      "USE_EMAIL","USE_CHAT","EXPORT_DATA","VIEW_ACTIVITY_LOG"
    ]'::jsonb,
    updated_by = 'GO_LIVE_NORMALIZE',
    updated_at = NOW()
WHERE LOWER(TRIM(COALESCE(username, ''))) = 'tienta';

-- 4. Chuẩn hóa Quản lý dự án / Trưởng phòng (`tien`) theo mẫu PROJECT_MANAGER (Level 2)
UPDATE public.engineers
SET role_level = 'level2',
    permissions = '[
      "VIEW_DASHBOARD","VIEW_DASHBOARD_CASHFLOW","VIEW_DASHBOARD_PERSONNEL_COST",
      "VIEW_PROJECTS","CREATE_PROJECTS","EDIT_PROJECTS","VIEW_PROJECT_DIAGRAM","MANAGE_PROJECT_DIAGRAM",
      "VIEW_TASKS","VIEW_ALL_TASKS","EDIT_TASKS","DELETE_TASKS","ASSIGN_TASKS","UPDATE_TASK_PROGRESS","APPROVE_TASKS","COMMENT_TASKS","IMPORT_TASKS",
      "VIEW_WORK_PLAN","MANAGE_WORK_PLAN","VIEW_FIELD_LOGS","MANAGE_FIELD_LOGS","VIEW_ISSUES","CREATE_ISSUES","RESOLVE_ISSUES",
      "VIEW_MATERIALS","IMPORT_MATERIALS","EDIT_MATERIALS","UPDATE_MATERIAL_STATUS","VIEW_INVENTORY_LOGS",
      "VIEW_FINANCE","VIEW_FINANCIAL_PERFORMANCE","VIEW_PAYMENTS","VIEW_EXPENSES","EDIT_EXPENSES","CREATE_PURCHASE_REQUEST","CHECK_FUND_REQUEST","CONFIRM_FUND_RECEIPT",
      "VIEW_DOCUMENTS","CREATE_DOCUMENTS","EDIT_DOCUMENTS","MANAGE_DOCUMENTS",
      "VIEW_USERS","VIEW_ALL_ATTENDANCE","APPROVE_LEAVE_STEP1","APPROVE_ATTENDANCE_ADJUSTMENT","SIGN_PAYROLL",
      "USE_EMAIL","USE_CHAT","EXPORT_DATA","VIEW_ACTIVITY_LOG"
    ]'::jsonb,
    updated_by = 'GO_LIVE_NORMALIZE',
    updated_at = NOW()
WHERE LOWER(TRIM(COALESCE(username, ''))) = 'tien';

-- 5. Hạ tài khoản nhân viên IT (`tienit`) từ level1 -> level3 (tránh quyền điều hành tối cao ngoài phạm vi)
UPDATE public.engineers
SET role_level = 'level3',
    permissions = '[
      "VIEW_PROJECTS","VIEW_PROJECT_DIAGRAM",
      "VIEW_TASKS","UPDATE_TASK_PROGRESS","COMMENT_TASKS","VIEW_WORK_PLAN","VIEW_FIELD_LOGS","MANAGE_FIELD_LOGS","VIEW_ISSUES","CREATE_ISSUES",
      "VIEW_MATERIALS","UPDATE_MATERIAL_STATUS",
      "VIEW_EXPENSES","CREATE_PURCHASE_REQUEST","CONFIRM_FUND_RECEIPT",
      "VIEW_DOCUMENTS","CREATE_DOCUMENTS","EDIT_DOCUMENTS",
      "VIEW_USERS","SIGN_PAYROLL","USE_EMAIL","USE_CHAT"
    ]'::jsonb,
    updated_by = 'GO_LIVE_NORMALIZE',
    updated_at = NOW()
WHERE LOWER(TRIM(COALESCE(username, ''))) = 'tienit';

-- 6. Gỡ bỏ tuyệt đối các quyền quản trị hệ thống thừa khỏi toàn bộ tài khoản nghiệp vụ (khác `admin`)
UPDATE public.engineers
SET permissions = COALESCE(
      (
        SELECT jsonb_agg(elem)
        FROM jsonb_array_elements_text(COALESCE(permissions, '[]'::jsonb)) AS elem
        WHERE elem NOT IN ('MANAGE_PERMISSIONS', 'MANAGE_SETTINGS', 'MANAGE_COMPANY_PORTAL', 'SYSTEM_ADMIN')
      ),
      '[]'::jsonb
    ),
    updated_by = 'GO_LIVE_NORMALIZE',
    updated_at = NOW()
WHERE LOWER(TRIM(COALESCE(username, ''))) <> 'admin'
  AND permissions ?| ARRAY['MANAGE_PERMISSIONS', 'MANAGE_SETTINGS', 'MANAGE_COMPANY_PORTAL', 'SYSTEM_ADMIN'];

-- 7. Gỡ VIEW_ACTIVITY_LOG khỏi các tài khoản nhân viên / kỹ sư / giám sát cấp 3
UPDATE public.engineers
SET permissions = COALESCE(
      (
        SELECT jsonb_agg(elem)
        FROM jsonb_array_elements_text(COALESCE(permissions, '[]'::jsonb)) AS elem
        WHERE elem <> 'VIEW_ACTIVITY_LOG'
      ),
      '[]'::jsonb
    ),
    updated_by = 'GO_LIVE_NORMALIZE',
    updated_at = NOW()
WHERE LOWER(TRIM(COALESCE(username, ''))) <> 'admin'
  AND COALESCE(role_level, 'level3') = 'level3'
  AND permissions ? 'VIEW_ACTIVITY_LOG';

-- 8. Đánh dấu tách biệt các dự án test QA trước khi Go-Live (không xóa mất chứng từ lịch sử ngoài ý muốn)
UPDATE public.projects
SET status = 'archived',
    updated_by = 'GO_LIVE_NORMALIZE',
    updated_at = NOW()
WHERE UPPER(COALESCE(code, '')) IN ('TEST-QA-2112', 'QA-2026', 'QA-2512-E2E')
  AND LOWER(COALESCE(status, '')) <> 'archived';
