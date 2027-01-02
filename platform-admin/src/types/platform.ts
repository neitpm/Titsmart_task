export interface PlatformAdminProfile {
  id: string;
  auth_user_id: string | null;
  email: string;
  name: string;
  is_active: boolean;
  created_at: string;
}

export interface PlatformModuleCatalogItem {
  id: string;
  code: string;
  key?: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  category?: string | null;
  sort_order?: number;
  is_active?: boolean;
  is_core?: boolean;
}

export interface CompanyModuleItem {
  module_id: string;
  code: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  is_core: boolean;
  is_enabled: boolean;
  starts_at?: string | null;
  expires_at?: string | null;
}

export interface CompanySubscriptionItem {
  id: string;
  company_id: string;
  plan_name: string;
  max_users: number;
  price_vnd: number;
  billing_cycle: string;
  starts_at: string;
  expires_at: string | null;
  status: string;
  note?: string | null;
  created_at: string;
  companies?: {
    id: string;
    code: string;
    name: string;
    status: string;
    expiry_date: string | null;
    plan: string;
  };
}

export interface CompanyBrandingInfo {
  company_id?: string;
  company_name?: string | null;
  company_slogan?: string | null;
  company_logo?: string | null;
  hotline?: string | null;
  address?: string | null;
  email?: string | null;
  updated_at?: string | null;
}

export interface PlatformCompany {
  id: string;
  code: string;
  name: string;
  tax_code?: string | null;
  slogan?: string | null;
  logo_url?: string | null;
  hotline?: string | null;
  address?: string | null;
  plan: string;
  status: string;
  effective_status: string;
  admin_email: string;
  admin_phone?: string | null;
  max_users: number;
  start_date?: string | null;
  expiry_date?: string | null;
  created_at: string;
  updated_at?: string;
  user_count: number;
  active_user_count?: number;
  enabled_modules: string[];
  modules: CompanyModuleItem[];
  latest_subscription?: CompanySubscriptionItem | null;
}

export interface CompanyAdminAccount {
  id: string;
  name: string;
  username: string;
  email: string;
  phone?: string;
  role: string;
  title?: string;
  company_role?: string;
  auth_user_id?: string | null;
  is_locked?: boolean;
  is_active?: boolean;
  created_at?: string;
}

export interface PlatformAuditLogItem {
  id: string;
  actor_id?: string | null;
  actor_email?: string | null;
  actor_name?: string | null;
  action: string;
  target_company_id?: string | null;
  target_company_code?: string | null;
  details: Record<string, any>;
  created_at: string;
}

export interface PlatformBillingSettings {
  id: string;
  bank_id: string;
  account_no: string;
  account_name: string;
  sepay_webhook_secret: string;
  grace_period_days: number;
  reminder_days_before: number;
  updated_at?: string;
}

export interface SubscriptionInvoiceItem {
  id: string;
  company_id: string;
  subscription_id?: string | null;
  invoice_code: string;
  plan_name: string;
  billing_cycle: 'monthly' | 'quarterly' | 'semi_annual' | 'yearly' | 'custom';
  period_months: number;
  amount_vnd: number;
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  vietqr_url?: string | null;
  bank_id?: string | null;
  account_no?: string | null;
  account_name?: string | null;
  payment_reference?: string | null;
  payment_source?: 'sepay_webhook' | 'manual_admin' | null;
  paid_at?: string | null;
  due_date: string;
  note?: string | null;
  created_at: string;
  company?: {
    id: string;
    code: string;
    name: string;
    status?: string;
    expiry_date?: string | null;
  } | null;
}

export interface PaymentWebhookLogItem {
  id: string;
  sepay_tx_id?: string | null;
  gateway?: string | null;
  transfer_amount?: number | null;
  content?: string | null;
  extracted_invoice_code?: string | null;
  matched_invoice_id?: string | null;
  processing_status: string;
  processing_message?: string | null;
  created_at: string;
}

export interface DbTableHealthItem {
  table_name: string;
  row_estimate: number;
  total_bytes: number;
  total_mb: number;
}

export interface StorageBucketHealthItem {
  bucket_id: string;
  file_count: number;
  total_bytes: number;
  total_mb: number;
}

export interface PlatformDbHealth {
  tables: DbTableHealthItem[];
  storage: StorageBucketHealthItem[];
  total_db_mb: number;
  total_storage_mb: number;
  generated_at?: string;
}

export interface CleanupLogsResult {
  keep_days: number;
  cutoff: string;
  deleted_notifications: number;
  deleted_webhook_logs: number;
  deleted_activity_logs: number;
  total_deleted: number;
}

export const MODULE_CATALOG_FALLBACK: PlatformModuleCatalogItem[] = [
  { id: 'dashboard', code: 'dashboard', name: 'Trung tâm Điều hành', description: 'KPI điều hành, biểu đồ dòng tiền/lãi lỗ, cảnh báo rủi ro, xuất Excel 4 sheet', is_core: false },
  { id: 'projects', code: 'projects', name: 'Quản lý Dự án', description: 'Danh sách dự án và 8 phân hệ chi tiết trong từng công trình', is_core: false },
  { id: 'tasks', code: 'tasks', name: 'Công việc & Kế hoạch', description: 'Tổng quan việc, giao việc, việc của tôi, lịch kế hoạch và xử lý sự cố', is_core: false },
  { id: 'finance', code: 'finance', name: 'Tài chính & Mua hàng', description: 'Quản trị chi phí, đặt hàng YCMH, chứng từ, thanh toán ngưỡng 5tr & P&L', is_core: false },
  { id: 'materials', code: 'materials', name: 'Kho Vật tư & Tài sản', description: 'Tổng kho, tồn kho, nhập/xuất kho, lịch sử giao dịch và cấp phát tài sản', is_core: false },
  { id: 'documents', code: 'documents', name: 'Theo dõi Hồ sơ', description: 'Quản lý hồ sơ đầu vào/đầu ra, đối soát hợp đồng & giá trị quyết toán', is_core: false },
  { id: 'hr', code: 'hr', name: 'Nhân sự, Chấm công GPS & Lương', description: 'Hồ sơ nhân sự, phòng ban, chấm công GPS/Watermark, nghỉ phép & bảng lương', is_core: false },
  { id: 'collaboration', code: 'collaboration', name: 'Giao tiếp & Phê duyệt', description: 'Trung tâm phê duyệt, thông báo Realtime, chat nội bộ và hộp thư email', is_core: false },
  { id: 'personal', code: 'personal', name: 'Tài khoản Cá nhân & Giao diện', description: 'Hồ sơ cá nhân, tùy chọn giao diện (Chuẩn / Hiện đại / Công Trường ERP)', is_core: true },
  { id: 'system', code: 'system', name: 'Tiện ích Xuất File & Tài liệu', description: 'Xuất báo cáo xlsx/csv/pdf/docx và trình xem PDF cảm ứng', is_core: false },
];
