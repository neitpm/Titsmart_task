-- ============================================================================
-- MIGRATION: 20261230_platform_super_admin_and_entitlements.sql
-- Mục tiêu: Hạ tầng Multi-Tenant SaaS & Portal Super Admin (`platform-admin/`)
--   1. Tạo bảng platform_admins, company_subscriptions, platform_audit_logs
--      cùng hệ bảng companies, company_users, modules, company_modules.
--   2. Chuẩn hóa bảng public.modules khớp đúng 10 mã module của permissionCatalog.ts.
--   3. Viết hàm public.company_has_module(p_company_id uuid, p_module_code text).
--   4. Siết RLS cho companies, company_modules, company_subscriptions:
--      Company User chỉ được SELECT dữ liệu của công ty mình, cấm INSERT/UPDATE/DELETE.
--   5. Gắn company_id mặc định (Tenant #1: 00000000-0000-0000-0000-000000000001)
--      cho toàn bộ dữ liệu công ty hiện tại đang vận hành, không làm gián đoạn hệ thống.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- PHẦN 1: CÁC BẢNG QUẢN TRỊ NỀN TẢNG SAAS & THUÊ BAO CÔNG TY
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(50) UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  tax_code VARCHAR(50),
  slogan VARCHAR(255),
  logo_url TEXT,
  hotline VARCHAR(50),
  address TEXT,
  plan VARCHAR(50) NOT NULL DEFAULT 'standard',
  status VARCHAR(50) NOT NULL DEFAULT 'active', -- 'active' | 'locked' | 'expired' | 'suspended'
  admin_email VARCHAR(255) NOT NULL,
  admin_phone VARCHAR(50),
  max_users INT NOT NULL DEFAULT 25,
  max_storage_gb INT NOT NULL DEFAULT 20,
  start_date DATE DEFAULT CURRENT_DATE,
  expiry_date DATE,
  internal_categories JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS tax_code VARCHAR(50);
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS slogan VARCHAR(255);
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS hotline VARCHAR(50);
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS plan VARCHAR(50) DEFAULT 'standard';
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS admin_email VARCHAR(255);
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS admin_phone VARCHAR(50);
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS max_users INT DEFAULT 25;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS max_storage_gb INT DEFAULT 20;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS start_date DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS expiry_date DATE;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS internal_categories JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.company_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID,
  email VARCHAR(255) NOT NULL,
  username VARCHAR(100),
  company_role VARCHAR(50) NOT NULL DEFAULT 'staff', -- 'company_admin' | 'staff'
  status VARCHAR(50) NOT NULL DEFAULT 'active',       -- 'active' | 'locked' | 'invited'
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(company_id, email)
);

CREATE TABLE IF NOT EXISTS public.modules (
  id VARCHAR(50) PRIMARY KEY,
  code VARCHAR(50) UNIQUE,
  key VARCHAR(50) UNIQUE,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  icon VARCHAR(100),
  category VARCHAR(50),
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_core BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS code VARCHAR(50);
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS key VARCHAR(50);
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS icon VARCHAR(100);
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS sort_order INT DEFAULT 0;
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS is_core BOOLEAN DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.company_modules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  module_id VARCHAR(50) NOT NULL REFERENCES public.modules(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at DATE DEFAULT CURRENT_DATE,
  expires_at DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(company_id, module_id)
);

CREATE TABLE IF NOT EXISTS public.platform_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.company_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  plan_name TEXT NOT NULL DEFAULT 'standard',
  max_users INT NOT NULL DEFAULT 25,
  price_vnd BIGINT NOT NULL DEFAULT 0,
  billing_cycle TEXT NOT NULL DEFAULT 'yearly', -- 'monthly' | 'quarterly' | 'yearly' | 'custom'
  starts_at DATE NOT NULL DEFAULT CURRENT_DATE,
  expires_at DATE,
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'pending' | 'expired' | 'cancelled'
  note TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.platform_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID,
  actor_email TEXT,
  actor_name TEXT,
  action TEXT NOT NULL,
  target_company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
  target_company_code TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.company_branding (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  company_name VARCHAR(255) NOT NULL,
  company_slogan VARCHAR(255),
  company_logo TEXT,
  hotline VARCHAR(50),
  email VARCHAR(255),
  address TEXT,
  updated_by VARCHAR(100),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.company_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  allow_direct_fund_approval BOOLEAN DEFAULT FALSE,
  allow_dual_checker_reviewer BOOLEAN DEFAULT FALSE,
  default_accountant_id UUID,
  default_accountant_name VARCHAR(255),
  updated_by VARCHAR(100),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.company_project_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(company_id, name)
);

CREATE TABLE IF NOT EXISTS public.company_expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  code VARCHAR(50),
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(company_id, name)
);

-- ============================================================================
-- PHẦN 2: CHUẨN HÓA 10 MODULE KHỚP permissionCatalog.ts
-- ============================================================================

-- Xóa các bản ghi module cũ không thuộc bộ 10 mã module chuẩn (nếu tồn tại từ bản nháp trước)
DELETE FROM public.company_modules
WHERE module_id NOT IN (
  'dashboard', 'projects', 'tasks', 'finance', 'materials',
  'documents', 'hr', 'collaboration', 'personal', 'system'
);

DELETE FROM public.modules
WHERE id NOT IN (
  'dashboard', 'projects', 'tasks', 'finance', 'materials',
  'documents', 'hr', 'collaboration', 'personal', 'system'
);

INSERT INTO public.modules (id, code, key, name, description, icon, category, sort_order, is_active, is_core)
VALUES
  ('dashboard',     'dashboard',     'dashboard',     'Trung tâm Điều hành',              'KPI điều hành, biểu đồ dòng tiền/lãi lỗ, cảnh báo rủi ro, xuất Excel 4 sheet', 'space_dashboard',        'Executive',  1,  TRUE, FALSE),
  ('projects',      'projects',      'projects',      'Quản lý Dự án',                    'Danh sách dự án và 8 phân hệ chi tiết trong từng công trình',                 'account_tree',           'Operations', 2,  TRUE, FALSE),
  ('tasks',         'tasks',         'tasks',         'Công việc & Kế hoạch',             'Tổng quan việc, giao việc, việc của tôi, lịch kế hoạch và xử lý sự cố',       'task_alt',               'Operations', 3,  TRUE, FALSE),
  ('finance',       'finance',       'finance',       'Tài chính & Mua hàng',             'Quản trị chi phí, đặt hàng YCMH, chứng từ, thanh toán ngưỡng 5tr & P&L',      'account_balance_wallet', 'Finance',    4,  TRUE, FALSE),
  ('materials',     'materials',     'materials',     'Kho Vật tư & Tài sản',             'Tổng kho, tồn kho, nhập/xuất kho, lịch sử giao dịch và cấp phát tài sản',      'inventory_2',            'Supply',     5,  TRUE, FALSE),
  ('documents',     'documents',     'documents',     'Theo dõi Hồ sơ',                   'Quản lý hồ sơ đầu vào/đầu ra, đối soát hợp đồng & giá trị quyết toán',         'folder_open',            'Operations', 6,  TRUE, FALSE),
  ('hr',            'hr',            'hr',            'Nhân sự, Chấm công GPS & Lương',   'Hồ sơ nhân sự, phòng ban, chấm công GPS/Watermark, nghỉ phép & bảng lương',   'groups',                 'HR',         7,  TRUE, FALSE),
  ('collaboration', 'collaboration', 'collaboration', 'Giao tiếp & Phê duyệt',            'Trung tâm phê duyệt, thông báo Realtime, chat nội bộ và hộp thư email',        'forum',                  'Teamwork',   8,  TRUE, FALSE),
  ('personal',      'personal',      'personal',      'Tài khoản Cá nhân & Giao diện',    'Hồ sơ cá nhân, tùy chọn giao diện (Chuẩn / Hiện đại / Công Trường ERP)',       'manage_accounts',        'Core',       9,  TRUE, TRUE),
  ('system',        'system',        'system',        'Tiện ích Xuất File & Tài liệu',    'Xuất báo cáo xlsx/csv/pdf/docx và trình xem PDF cảm ứng',                      'picture_as_pdf',         'Utilities',  10, TRUE, FALSE)
ON CONFLICT (id) DO UPDATE SET
  code        = EXCLUDED.code,
  key         = EXCLUDED.key,
  name        = EXCLUDED.name,
  description = EXCLUDED.description,
  icon        = EXCLUDED.icon,
  category    = EXCLUDED.category,
  sort_order  = EXCLUDED.sort_order,
  is_active   = EXCLUDED.is_active,
  is_core     = EXCLUDED.is_core;

-- ============================================================================
-- PHẦN 3: KHỞI TẠO TENANT #1 (CÔNG TY ĐANG VẬN HÀNH) & BACKFILL DỮ LIỆU
-- ============================================================================

INSERT INTO public.companies (
  id, code, name, slogan, plan, status, admin_email, max_users, max_storage_gb, start_date, expiry_date
) VALUES (
  '00000000-0000-0000-0000-000000000001',
  'TITSMART',
  'CÔNG TY CỔ PHẦN TITSMART',
  'PROJECT MANAGER',
  'enterprise',
  'active',
  'admin@titsmart.vn',
  999,
  100,
  CURRENT_DATE,
  (CURRENT_DATE + INTERVAL '10 years')::DATE
)
ON CONFLICT (id) DO UPDATE SET
  status      = COALESCE(NULLIF(public.companies.status, ''), 'active'),
  max_users   = GREATEST(COALESCE(public.companies.max_users, 0), 999),
  expiry_date = COALESCE(public.companies.expiry_date, (CURRENT_DATE + INTERVAL '10 years')::DATE);

-- Cấp đủ 10 module cho Tenant #1
INSERT INTO public.company_modules (company_id, module_id, enabled, is_enabled, starts_at)
SELECT '00000000-0000-0000-0000-000000000001'::UUID, m.id, TRUE, TRUE, CURRENT_DATE
FROM public.modules m
ON CONFLICT (company_id, module_id) DO UPDATE SET
  enabled    = TRUE,
  is_enabled = TRUE,
  updated_at = NOW();

-- Seed 1 bản ghi subscription ban đầu cho Tenant #1 nếu chưa có
INSERT INTO public.company_subscriptions (
  company_id, plan_name, max_users, price_vnd, billing_cycle, starts_at, expires_at, status, note
)
SELECT
  '00000000-0000-0000-0000-000000000001'::UUID,
  'enterprise',
  999,
  0,
  'yearly',
  CURRENT_DATE,
  (CURRENT_DATE + INTERVAL '10 years')::DATE,
  'active',
  'Khởi tạo Tenant mặc định hệ thống (dữ liệu đang vận hành)'
WHERE NOT EXISTS (
  SELECT 1 FROM public.company_subscriptions
  WHERE company_id = '00000000-0000-0000-0000-000000000001'::UUID
);

-- Bổ sung cột company_role, platform_role cho bảng engineers
ALTER TABLE public.engineers ADD COLUMN IF NOT EXISTS company_id UUID;
ALTER TABLE public.engineers ADD COLUMN IF NOT EXISTS company_role TEXT DEFAULT 'staff';
ALTER TABLE public.engineers ADD COLUMN IF NOT EXISTS platform_role TEXT DEFAULT 'user';

-- Cập nhật hàm current_actor_profile để luôn ưu tiên company_id trên hồ sơ engineers nếu có
CREATE OR REPLACE FUNCTION public.current_actor_profile()
RETURNS TABLE (
  actor_id TEXT,
  actor_username TEXT,
  actor_email TEXT,
  actor_name TEXT,
  actor_role TEXT,
  company_id UUID,
  company_role TEXT,
  role_level TEXT,
  actor_rank INTEGER,
  permissions TEXT[],
  is_system_admin BOOLEAN,
  is_director BOOLEAN,
  is_highest BOOLEAN,
  is_locked BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_jwt JSONB := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  v_jwt_email TEXT := LOWER(TRIM(COALESCE(v_jwt->>'email', '')));
  v_jwt_company TEXT := NULLIF(TRIM(COALESCE(v_jwt->'app_metadata'->>'company_id', '')), '');
  v_eng RECORD;
  v_role_lower TEXT;
  v_level_lower TEXT;
  v_company_role TEXT := '';
  v_rank INTEGER := 3;
  v_is_sys_admin BOOLEAN := FALSE;
  v_is_dir BOOLEAN := FALSE;
  v_is_high BOOLEAN := FALSE;
  v_is_locked BOOLEAN := FALSE;
  v_perms TEXT[] := ARRAY[]::TEXT[];
  v_cid UUID := '00000000-0000-0000-0000-000000000001'::UUID;
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  SELECT
    e.id::TEXT AS eid,
    COALESCE(e.username, '') AS eusername,
    COALESCE(e.email, '') AS eemail,
    COALESCE(e.name, e.username, 'Nhân sự') AS ename,
    COALESCE(e.title, e.role, 'Nhân viên') AS etitle,
    COALESCE(e.role, '') AS raw_role,
    COALESCE(e.role_level, '') AS raw_role_level,
    COALESCE(to_jsonb(e)->>'company_role', '') AS raw_company_role,
    NULLIF(TRIM(COALESCE(to_jsonb(e)->>'company_id', '')), '') AS raw_company_id,
    COALESCE(e.is_locked, FALSE) AS raw_locked,
    COALESCE(e.is_active, TRUE) AS raw_active,
    COALESCE(
      (SELECT array_agg(val) FROM jsonb_array_elements_text(COALESCE(e.permissions, '[]'::jsonb)) AS val),
      ARRAY[]::TEXT[]
    ) AS eperms
  INTO v_eng
  FROM public.engineers e
  WHERE e.auth_user_id = v_uid
     OR e.id::TEXT = v_uid::TEXT
     OR (v_jwt_email <> '' AND LOWER(TRIM(COALESCE(e.email, ''))) = v_jwt_email)
  ORDER BY
    (e.auth_user_id = v_uid) DESC,
    (e.id::TEXT = v_uid::TEXT) DESC
  LIMIT 1;

  IF NOT FOUND THEN
    IF v_jwt_company ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_cid := v_jwt_company::UUID;
    END IF;
    v_is_sys_admin := (v_jwt_email = 'admin@titsmart.vn');
    RETURN QUERY SELECT
      v_uid::TEXT,
      COALESCE(v_jwt->'user_metadata'->>'username', v_jwt_email, v_uid::TEXT)::TEXT,
      v_jwt_email::TEXT,
      COALESCE(v_jwt->'user_metadata'->>'name', v_jwt_email, 'Người dùng')::TEXT,
      COALESCE(v_jwt->>'role', 'Nhân viên')::TEXT,
      v_cid,
      COALESCE(v_jwt->'app_metadata'->>'company_role', '')::TEXT,
      'level3'::TEXT,
      3,
      ARRAY[]::TEXT[],
      v_is_sys_admin,
      FALSE,
      v_is_sys_admin,
      FALSE;
    RETURN;
  END IF;

  IF v_eng.raw_company_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_cid := v_eng.raw_company_id::UUID;
  ELSIF v_jwt_company ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_cid := v_jwt_company::UUID;
  END IF;

  v_perms := COALESCE(v_eng.eperms, ARRAY[]::TEXT[]);
  v_company_role := LOWER(TRIM(COALESCE(v_eng.raw_company_role, '')));
  v_role_lower := LOWER(COALESCE(v_eng.raw_role, '') || ' ' || COALESCE(v_eng.etitle, ''));
  v_level_lower := LOWER(TRIM(COALESCE(v_eng.raw_role_level, '')));
  v_is_locked := (v_eng.raw_locked IS TRUE) OR (v_eng.raw_active IS FALSE);

  v_is_sys_admin := (
    v_company_role = 'company_admin'
    OR LOWER(TRIM(COALESCE(v_eng.eusername, ''))) = 'admin'
    OR LOWER(TRIM(COALESCE(v_eng.ename, ''))) = 'admin'
    OR LOWER(TRIM(COALESCE(v_eng.raw_role, ''))) IN ('admin', 'system_admin', 'quản trị viên', 'quản trị hệ thống')
    OR LOWER(TRIM(COALESCE(v_eng.etitle, ''))) IN ('quản trị viên', 'quản trị hệ thống')
    OR LOWER(TRIM(COALESCE(v_eng.eemail, ''))) = 'admin@titsmart.vn'
    OR 'SYSTEM_ADMIN' = ANY(v_perms)
  );

  v_is_dir := (
    (v_role_lower LIKE '%giám đốc%'
     OR v_role_lower LIKE '%giam doc%'
     OR v_role_lower LIKE '%ban giám đốc%'
     OR v_role_lower LIKE '%chủ tịch%'
     OR v_role_lower LIKE '%chu tich%'
     OR v_role_lower LIKE '%director%'
     OR v_role_lower LIKE '%lãnh đạo%')
    AND v_role_lower NOT LIKE '%tổ trưởng%'
  );

  IF v_level_lower IN ('level1', '1', 'cap_1', 'cấp 1') THEN
    v_rank := 1;
  ELSIF v_level_lower IN ('level2', '2', 'cap_2', 'cấp 2') THEN
    v_rank := 2;
  ELSIF v_level_lower IN ('level3', '3', 'cap_3', 'cấp 3') THEN
    v_rank := 3;
  ELSIF v_level_lower ~ '^(level_?|cap_?|cấp )?[0-9]+$' THEN
    v_rank := GREATEST(1, COALESCE(NULLIF(regexp_replace(v_level_lower, '[^0-9]', '', 'g'), '')::INTEGER, 3));
  ELSE
    IF v_company_role = 'company_admin' OR v_is_dir THEN
      v_rank := 1;
    ELSIF v_role_lower LIKE '%quản lý%' OR v_role_lower LIKE '%chỉ huy trưởng%' OR v_role_lower LIKE '%trưởng phòng%' OR v_role_lower LIKE '%manager%' THEN
      v_rank := 2;
    ELSE
      v_rank := 3;
    END IF;
  END IF;

  v_is_high := (
    v_rank = 1
    OR v_is_dir
    OR v_company_role = 'company_admin'
    OR 'FULL_ACCESS' = ANY(v_perms)
  );

  RETURN QUERY SELECT
    v_eng.eid,
    v_eng.eusername,
    v_eng.eemail,
    v_eng.ename,
    v_eng.etitle,
    v_cid,
    v_company_role,
    v_eng.raw_role_level,
    v_rank,
    v_perms,
    v_is_sys_admin,
    v_is_dir,
    v_is_high,
    v_is_locked;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_current_user_company_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cid UUID;
BEGIN
  SELECT p.company_id INTO v_cid FROM public.current_actor_profile() p LIMIT 1;
  IF v_cid IS NOT NULL THEN
    RETURN v_cid;
  END IF;

  BEGIN
    v_cid := NULLIF(TRIM(COALESCE((current_setting('request.jwt.claims', true)::jsonb -> 'app_metadata' ->> 'company_id'), '')), '')::UUID;
    IF v_cid IS NOT NULL THEN
      RETURN v_cid;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN '00000000-0000-0000-0000-000000000001'::UUID;
END;
$$;

-- Trigger tự động gán company_id từ phiên đăng nhập khi client không truyền lên
CREATE OR REPLACE FUNCTION public.assign_default_company_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.company_id IS NULL THEN
    NEW.company_id := public.get_current_user_company_id();
  END IF;
  RETURN NEW;
END;
$$;

-- Cập nhật RPC resolve_login_identity trả thêm company_id & company_role
CREATE OR REPLACE FUNCTION public.resolve_login_identity(p_identifier TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := LOWER(TRIM(COALESCE(p_identifier, '')));
  v_eng RECORD;
BEGIN
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;

  SELECT
    e.id,
    e.username,
    e.email,
    e.name,
    e.role,
    e.title,
    e.role_level,
    e.is_locked,
    e.is_active,
    e.auth_user_id,
    COALESCE(to_jsonb(e)->>'company_id', '00000000-0000-0000-0000-000000000001') AS company_id,
    COALESCE(to_jsonb(e)->>'company_role', 'staff') AS company_role
  INTO v_eng
  FROM public.engineers e
  WHERE (v_clean LIKE '%@%' AND LOWER(TRIM(COALESCE(e.email, ''))) = v_clean)
     OR (v_clean NOT LIKE '%@%' AND LOWER(TRIM(COALESCE(e.username, ''))) = v_clean)
  ORDER BY (LOWER(TRIM(COALESCE(e.email, ''))) = v_clean) DESC, e.created_at ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'id', v_eng.id,
    'username', v_eng.username,
    'email', v_eng.email,
    'name', v_eng.name,
    'role', v_eng.role,
    'title', v_eng.title,
    'role_level', v_eng.role_level,
    'is_locked', COALESCE(v_eng.is_locked, FALSE),
    'is_active', COALESCE(v_eng.is_active, TRUE),
    'auth_user_id', v_eng.auth_user_id,
    'company_id', v_eng.company_id,
    'company_role', v_eng.company_role
  );
END;
$$;

-- Gắn company_id cho toàn bộ bảng nghiệp vụ & backfill dữ liệu đang vận hành về Tenant #1
DO $$
DECLARE
  t TEXT;
  idx_name TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'engineers',
    'projects',
    'tasks',
    'task_progress_reports',
    'project_members',
    'materials',
    'material_plans',
    'purchasing_plans',
    'expenses',
    'labor_payrolls',
    'fund_requests',
    'fund_request_history',
    'purchase_requests',
    'purchase_request_items',
    'purchase_request_history',
    'purchase_orders',
    'goods_receipts',
    'inventory_transactions',
    'attendance_logs',
    'field_logs',
    'issues',
    'document_tracks',
    'notifications',
    'direct_messages',
    'email_accounts',
    'emails',
    'activity_logs',
    'departments',
    'department_transfer_history',
    'company_project_categories',
    'company_expense_categories',
    'company_branding',
    'company_settings',
    'company_task_statuses'
  ]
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

-- Đánh dấu Admin Tenant #1 và đồng bộ company_users từ engineers
UPDATE public.engineers
SET company_role = CASE
      WHEN LOWER(COALESCE(username, '')) = 'admin'
        OR LOWER(COALESCE(email, '')) = 'admin@titsmart.vn'
        OR LOWER(COALESCE(role, '')) IN ('admin', 'system_admin', 'quản trị viên')
      THEN 'company_admin'
      ELSE COALESCE(NULLIF(company_role, ''), 'staff')
    END,
    company_id = COALESCE(company_id, '00000000-0000-0000-0000-000000000001'::UUID)
WHERE company_id = '00000000-0000-0000-0000-000000000001'::UUID
   OR company_id IS NULL;

INSERT INTO public.company_users (company_id, user_id, email, username, company_role, status)
SELECT
  COALESCE(e.company_id, '00000000-0000-0000-0000-000000000001'::UUID),
  e.id,
  COALESCE(NULLIF(LOWER(TRIM(e.email)), ''), LOWER(TRIM(COALESCE(e.username, e.id::TEXT))) || '@titsmart.local'),
  e.username,
  COALESCE(NULLIF(e.company_role, ''), CASE WHEN LOWER(COALESCE(e.role, '')) = 'admin' THEN 'company_admin' ELSE 'staff' END),
  CASE WHEN COALESCE(e.is_locked, FALSE) OR COALESCE(e.is_active, TRUE) = FALSE THEN 'locked' ELSE 'active' END
FROM public.engineers e
ON CONFLICT (company_id, email) DO UPDATE SET
  user_id      = EXCLUDED.user_id,
  username     = EXCLUDED.username,
  company_role = EXCLUDED.company_role,
  status       = EXCLUDED.status,
  updated_at   = NOW();

-- Đảm bảo phòng ban (departments) cũng có RLS cô lập theo company_id
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'departments') THEN
    ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "rbac_select_departments" ON public.departments;
    DROP POLICY IF EXISTS "rbac_write_departments" ON public.departments;
    CREATE POLICY "rbac_select_departments" ON public.departments FOR SELECT TO authenticated
      USING (public.row_in_current_company(to_jsonb(departments)->>'company_id'));
    CREATE POLICY "rbac_write_departments" ON public.departments FOR ALL TO authenticated
      USING (
        public.row_in_current_company(to_jsonb(departments)->>'company_id')
        AND (public.is_current_system_admin() OR public.has_app_permission('MANAGE_DEPARTMENTS') OR public.has_app_permission('MANAGE_USERS'))
      )
      WITH CHECK (
        public.row_in_current_company(to_jsonb(departments)->>'company_id')
        AND (public.is_current_system_admin() OR public.has_app_permission('MANAGE_DEPARTMENTS') OR public.has_app_permission('MANAGE_USERS'))
      );
    REVOKE ALL ON TABLE public.departments FROM anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.departments TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'department_transfer_history') THEN
    ALTER TABLE public.department_transfer_history ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "rbac_select_department_transfer_history" ON public.department_transfer_history;
    DROP POLICY IF EXISTS "rbac_write_department_transfer_history" ON public.department_transfer_history;
    CREATE POLICY "rbac_select_department_transfer_history" ON public.department_transfer_history FOR SELECT TO authenticated
      USING (public.row_in_current_company(to_jsonb(department_transfer_history)->>'company_id'));
    CREATE POLICY "rbac_write_department_transfer_history" ON public.department_transfer_history FOR ALL TO authenticated
      USING (
        public.row_in_current_company(to_jsonb(department_transfer_history)->>'company_id')
        AND (public.is_current_system_admin() OR public.has_app_permission('MANAGE_DEPARTMENTS') OR public.has_app_permission('MANAGE_USERS'))
      )
      WITH CHECK (
        public.row_in_current_company(to_jsonb(department_transfer_history)->>'company_id')
        AND (public.is_current_system_admin() OR public.has_app_permission('MANAGE_DEPARTMENTS') OR public.has_app_permission('MANAGE_USERS'))
      );
    REVOKE ALL ON TABLE public.department_transfer_history FROM anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_transfer_history TO authenticated;
  END IF;
END $$;

-- ============================================================================
-- PHẦN 4: HÀM KIỂM TRA QUYỀN MODULE & SIẾT RLS BẢNG SAAS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.company_has_module(
  p_company_id UUID,
  p_module_code TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company RECORD;
  v_mod_core BOOLEAN := FALSE;
  v_enabled BOOLEAN := FALSE;
  v_mod_expires DATE;
  v_norm_code TEXT := LOWER(TRIM(COALESCE(p_module_code, '')));
BEGIN
  IF p_company_id IS NULL OR v_norm_code = '' THEN
    RETURN FALSE;
  END IF;

  SELECT c.status, c.expiry_date
  INTO v_company
  FROM public.companies c
  WHERE c.id = p_company_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF LOWER(COALESCE(v_company.status, '')) <> 'active' THEN
    RETURN FALSE;
  END IF;

  IF v_company.expiry_date IS NOT NULL AND v_company.expiry_date < CURRENT_DATE THEN
    RETURN FALSE;
  END IF;

  SELECT COALESCE(m.is_core, FALSE)
  INTO v_mod_core
  FROM public.modules m
  WHERE LOWER(m.id) = v_norm_code
     OR LOWER(COALESCE(m.code, '')) = v_norm_code
     OR LOWER(COALESCE(m.key, '')) = v_norm_code
  LIMIT 1;

  IF COALESCE(v_mod_core, FALSE) THEN
    RETURN TRUE;
  END IF;

  SELECT COALESCE(cm.is_enabled, cm.enabled, FALSE), cm.expires_at
  INTO v_enabled, v_mod_expires
  FROM public.company_modules cm
  JOIN public.modules m ON m.id = cm.module_id
  WHERE cm.company_id = p_company_id
    AND (
      LOWER(m.id) = v_norm_code
      OR LOWER(COALESCE(m.code, '')) = v_norm_code
      OR LOWER(COALESCE(m.key, '')) = v_norm_code
    )
  LIMIT 1;

  IF NOT FOUND OR v_enabled IS NOT TRUE THEN
    RETURN FALSE;
  END IF;

  IF v_mod_expires IS NOT NULL AND v_mod_expires < CURRENT_DATE THEN
    RETURN FALSE;
  END IF;

  RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.company_has_module(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_active_platform_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_jwt_email TEXT := LOWER(TRIM(COALESCE((current_setting('request.jwt.claims', true)::jsonb ->> 'email'), '')));
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.is_active = TRUE
      AND (
        pa.auth_user_id = v_uid
        OR (v_jwt_email <> '' AND LOWER(TRIM(pa.email)) = v_jwt_email)
      )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_active_platform_admin() TO authenticated;

-- Helper dọn policy trước khi tạo mới
CREATE OR REPLACE FUNCTION public._drop_saas_policies(p_table TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = p_table
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, p_table);
  END LOOP;
END;
$$;

-- Siết chặt: Company User CHỈ được SELECT dữ liệu của công ty mình trên companies, company_modules, company_subscriptions;
-- CẤM HOÀN TOÀN INSERT/UPDATE/DELETE từ phía client công ty.
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
SELECT public._drop_saas_policies('companies');
REVOKE ALL ON TABLE public.companies FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.companies FROM authenticated;
GRANT SELECT ON TABLE public.companies TO authenticated;
CREATE POLICY "saas_select_own_company" ON public.companies
  FOR SELECT TO authenticated
  USING (
    id::TEXT = public.get_current_user_company_id()::TEXT
    OR public.is_active_platform_admin()
  );

ALTER TABLE public.company_modules ENABLE ROW LEVEL SECURITY;
SELECT public._drop_saas_policies('company_modules');
REVOKE ALL ON TABLE public.company_modules FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.company_modules FROM authenticated;
GRANT SELECT ON TABLE public.company_modules TO authenticated;
CREATE POLICY "saas_select_own_company_modules" ON public.company_modules
  FOR SELECT TO authenticated
  USING (
    company_id::TEXT = public.get_current_user_company_id()::TEXT
    OR public.is_active_platform_admin()
  );

ALTER TABLE public.company_subscriptions ENABLE ROW LEVEL SECURITY;
SELECT public._drop_saas_policies('company_subscriptions');
REVOKE ALL ON TABLE public.company_subscriptions FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.company_subscriptions FROM authenticated;
GRANT SELECT ON TABLE public.company_subscriptions TO authenticated;
CREATE POLICY "saas_select_own_company_subscriptions" ON public.company_subscriptions
  FOR SELECT TO authenticated
  USING (
    company_id::TEXT = public.get_current_user_company_id()::TEXT
    OR public.is_active_platform_admin()
  );

ALTER TABLE public.modules ENABLE ROW LEVEL SECURITY;
SELECT public._drop_saas_policies('modules');
REVOKE ALL ON TABLE public.modules FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.modules FROM authenticated;
GRANT SELECT ON TABLE public.modules TO authenticated;
CREATE POLICY "saas_select_modules_authenticated" ON public.modules
  FOR SELECT TO authenticated
  USING (TRUE);

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
SELECT public._drop_saas_policies('platform_admins');
REVOKE ALL ON TABLE public.platform_admins FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.platform_admins FROM authenticated;
GRANT SELECT ON TABLE public.platform_admins TO authenticated;
CREATE POLICY "saas_select_self_platform_admin" ON public.platform_admins
  FOR SELECT TO authenticated
  USING (
    auth_user_id = auth.uid()
    OR LOWER(TRIM(email)) = LOWER(TRIM(COALESCE((current_setting('request.jwt.claims', true)::jsonb ->> 'email'), '')))
  );

ALTER TABLE public.platform_audit_logs ENABLE ROW LEVEL SECURITY;
SELECT public._drop_saas_policies('platform_audit_logs');
REVOKE ALL ON TABLE public.platform_audit_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.platform_audit_logs FROM authenticated;
GRANT SELECT ON TABLE public.platform_audit_logs TO authenticated;
CREATE POLICY "saas_select_platform_audit_logs" ON public.platform_audit_logs
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin());

ALTER TABLE public.company_users ENABLE ROW LEVEL SECURITY;
SELECT public._drop_saas_policies('company_users');
REVOKE ALL ON TABLE public.company_users FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.company_users TO authenticated;
CREATE POLICY "saas_select_company_users" ON public.company_users
  FOR SELECT TO authenticated
  USING (
    company_id::TEXT = public.get_current_user_company_id()::TEXT
    OR public.is_active_platform_admin()
  );
CREATE POLICY "saas_write_company_users" ON public.company_users
  FOR ALL TO authenticated
  USING (
    company_id::TEXT = public.get_current_user_company_id()::TEXT
    AND (public.is_current_system_admin() OR public.has_app_permission('MANAGE_USERS'))
  )
  WITH CHECK (
    company_id::TEXT = public.get_current_user_company_id()::TEXT
    AND (public.is_current_system_admin() OR public.has_app_permission('MANAGE_USERS'))
  );

DROP FUNCTION IF EXISTS public._drop_saas_policies(TEXT);

-- Seed tài khoản Super Admin mặc định cho Portal quản trị sàn (auth_user_id sẽ được liên kết tự động hoặc khi bootstrap)
INSERT INTO public.platform_admins (email, name, is_active)
VALUES ('superadmin@titsmart.vn', 'TITSMART Super Admin', TRUE)
ON CONFLICT (email) DO UPDATE SET
  is_active  = TRUE,
  updated_at = NOW();

-- Cập nhật cache schema PostgREST
NOTIFY pgrst, 'reload schema';
