import { Permission } from '../types';

export interface ModuleSubTabDef {
  key: string;
  label: string;
  description?: string;
}

export interface SystemModuleDef {
  key: string;
  label: string;
  icon: string;
  description: string;
  core?: boolean;
  subTabs?: ModuleSubTabDef[];
}

/**
 * Cây 10 nhóm module & tab con thực tế của hệ thống TITSMART.
 * Single Source of Truth dùng cho Admin Console và bộ lọc giao diện Người dùng cuối.
 */
export const SYSTEM_MODULE_TREE: SystemModuleDef[] = [
  {
    key: 'dashboard',
    label: 'Trung tâm Điều hành',
    icon: 'space_dashboard',
    description: 'KPI điều hành, biểu đồ dòng tiền/lãi lỗ, cảnh báo rủi ro, xuất Excel 4 sheet',
  },
  {
    key: 'projects',
    label: 'Quản lý Dự án',
    icon: 'account_tree',
    description: 'Danh sách dự án và 8 phân hệ chi tiết trong từng công trình',
    subTabs: [
      { key: 'overview', label: 'Tổng quan dự án' },
      { key: 'plan', label: 'Kế hoạch dự án' },
      { key: 'tasks', label: 'Tiến độ / Kanban / Nghiệm thu' },
      { key: 'cost-plan', label: 'Vật tư & Chi phí' },
      { key: 'documents', label: 'Hồ sơ dự án' },
      { key: 'diagram', label: 'Thư viện / Sơ đồ' },
      { key: 'inventory', label: 'Kho dự án' },
      { key: 'field-logs', label: 'Nhật ký hiện trường' },
    ],
  },
  {
    key: 'tasks',
    label: 'Công việc & Kế hoạch',
    icon: 'task_alt',
    description: 'Tổng quan việc, giao việc, việc của tôi, lịch kế hoạch và xử lý sự cố',
    subTabs: [
      { key: 'tasks-overview', label: 'Tổng quan công việc' },
      { key: 'task-assignment', label: 'Giao việc' },
      { key: 'my-tasks', label: 'Việc của tôi' },
      { key: 'work-plan', label: 'Kế hoạch (Cá nhân / Dự án / Lộ trình)' },
      { key: 'issues', label: 'Xử lý sự cố' },
    ],
  },
  {
    key: 'finance',
    label: 'Tài chính & Mua hàng',
    icon: 'account_balance_wallet',
    description: 'Quản trị chi phí, đặt hàng YCMH, chứng từ, thanh toán ngưỡng 5tr & P&L',
    subTabs: [
      { key: 'OVERVIEW', label: 'Tổng quan chi phí & Tồn quỹ' },
      { key: 'TECH', label: 'Đặt hàng (YCMH / PO / Nhận hàng)' },
      { key: 'DOCS', label: 'Chứng từ' },
      { key: 'FINANCE', label: 'Thanh toán & Cấp quỹ' },
      { key: 'EXPENSE', label: 'Chi phí & Tồn quỹ nhân sự' },
      { key: 'PROFIT', label: 'Hiệu quả tài chính (P&L)' },
    ],
  },
  {
    key: 'materials',
    label: 'Kho Vật tư & Tài sản',
    icon: 'inventory_2',
    description: 'Tổng kho, tồn kho, nhập/xuất kho, lịch sử giao dịch và cấp phát tài sản',
    subTabs: [
      { key: 'OVERVIEW', label: 'Tổng quan kho' },
      { key: 'STOCK', label: 'Tồn kho hiện tại' },
      { key: 'IMPORT', label: 'Nhập kho' },
      { key: 'EXPORT', label: 'Phiếu xuất kho' },
      { key: 'TRANSACTIONS', label: 'Nhập / Xuất & Lịch sử giao dịch' },
      { key: 'ASSETS', label: 'Cấp phát tài sản / Hoàn trả / Chuyển giao' },
    ],
  },
  {
    key: 'documents',
    label: 'Theo dõi Hồ sơ',
    icon: 'folder_open',
    description: 'Quản lý hồ sơ đầu vào/đầu ra, đối soát hợp đồng & giá trị quyết toán',
  },
  {
    key: 'hr',
    label: 'Nhân sự, Chấm công GPS & Lương',
    icon: 'groups',
    description: 'Hồ sơ nhân sự, phòng ban, chấm công GPS/Watermark, nghỉ phép & bảng lương',
    subTabs: [
      { key: 'personnel', label: 'Nhân sự / Phòng ban / Điều chuyển' },
      { key: 'attendance_gps', label: 'Chấm công GPS / MiniMap / Watermark' },
      { key: 'leave_adjustment', label: 'Nghỉ phép & Điều chỉnh công' },
      { key: 'payroll', label: 'Bảng lương / Ký số / Khiếu nại' },
    ],
  },
  {
    key: 'collaboration',
    label: 'Giao tiếp & Phê duyệt',
    icon: 'forum',
    description: 'Trung tâm phê duyệt, thông báo Realtime, chat nội bộ và hộp thư email',
    subTabs: [
      { key: 'approval_center', label: 'Trung tâm phê duyệt' },
      { key: 'notifications', label: 'Thông báo Realtime' },
      { key: 'chat', label: 'Chat nội bộ' },
      { key: 'email', label: 'Hộp thư Email nội bộ' },
    ],
  },
  {
    key: 'personal',
    label: 'Tài khoản Cá nhân & Giao diện',
    icon: 'manage_accounts',
    description: 'Hồ sơ cá nhân, tùy chọn giao diện (Chuẩn / Hiện đại / Công Trường ERP)',
    core: true,
  },
  {
    key: 'system',
    label: 'Tiện ích Xuất File & Tài liệu',
    icon: 'picture_as_pdf',
    description: 'Xuất báo cáo xlsx/csv/pdf/docx và trình xem PDF cảm ứng',
  },
];

export type PermissionActionType =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'import'
  | 'export'
  | 'sign'
  | 'admin';

export interface PermissionItemDef {
  key: Permission;
  label: string;
  actionType: PermissionActionType;
}

export interface PermissionGroupDef {
  moduleKey: string;
  title: string;
  items: PermissionItemDef[];
}

export const ALL_PERMISSION_GROUPS: PermissionGroupDef[] = [
  {
    moduleKey: 'dashboard',
    title: '1. Trung tâm Điều hành (Dashboard)',
    items: [
      { key: 'VIEW_DASHBOARD', label: 'Xem Dashboard tổng quan', actionType: 'view' },
      { key: 'VIEW_DASHBOARD_CASHFLOW', label: 'Xem biểu đồ dòng tiền (Cash Flow)', actionType: 'view' },
      { key: 'VIEW_DASHBOARD_PERSONNEL_COST', label: 'Xem chi phí nhân sự tổng hợp', actionType: 'view' },
    ],
  },
  {
    moduleKey: 'projects',
    title: '2. Quản lý Dự án',
    items: [
      { key: 'VIEW_PROJECTS', label: 'Xem danh sách & chi tiết dự án', actionType: 'view' },
      { key: 'CREATE_PROJECTS', label: 'Tạo mới dự án', actionType: 'create' },
      { key: 'EDIT_PROJECTS', label: 'Chỉnh sửa thông tin dự án', actionType: 'edit' },
      { key: 'DELETE_PROJECTS', label: 'Xóa dự án', actionType: 'delete' },
      { key: 'VIEW_PROJECT_DIAGRAM', label: 'Xem Thư viện / Sơ đồ dự án', actionType: 'view' },
      { key: 'MANAGE_PROJECT_DIAGRAM', label: 'Tải lên / Sửa / Xóa Thư viện', actionType: 'edit' },
    ],
  },
  {
    moduleKey: 'tasks',
    title: '3. Công việc, Kế hoạch, Hiện trường & Sự cố',
    items: [
      { key: 'VIEW_TASKS', label: 'Xem công việc được giao', actionType: 'view' },
      { key: 'VIEW_ALL_TASKS', label: 'Xem công việc toàn công ty', actionType: 'view' },
      { key: 'EDIT_TASKS', label: 'Thêm / Sửa công việc', actionType: 'edit' },
      { key: 'DELETE_TASKS', label: 'Xóa công việc', actionType: 'delete' },
      { key: 'ASSIGN_TASKS', label: 'Giao việc cho nhân sự', actionType: 'approve' },
      { key: 'UPDATE_TASK_PROGRESS', label: 'Cập nhật % & trạng thái tiến độ', actionType: 'edit' },
      { key: 'APPROVE_TASKS', label: 'Nghiệm thu hoàn thành công việc', actionType: 'approve' },
      { key: 'COMMENT_TASKS', label: 'Thảo luận / Bình luận công việc', actionType: 'create' },
      { key: 'IMPORT_TASKS', label: 'Nhập Excel / OCR tiến độ', actionType: 'import' },
      { key: 'VIEW_WORK_PLAN', label: 'Xem kế hoạch công việc', actionType: 'view' },
      { key: 'MANAGE_WORK_PLAN', label: 'Lập / Chỉnh sửa kế hoạch công việc', actionType: 'edit' },
      { key: 'VIEW_FIELD_LOGS', label: 'Xem nhật ký hiện trường', actionType: 'view' },
      { key: 'MANAGE_FIELD_LOGS', label: 'Cập nhật nhật ký hiện trường', actionType: 'create' },
      { key: 'VIEW_ISSUES', label: 'Xem danh sách sự cố', actionType: 'view' },
      { key: 'CREATE_ISSUES', label: 'Báo cáo sự cố mới', actionType: 'create' },
      { key: 'RESOLVE_ISSUES', label: 'Xử lý / Đóng sự cố', actionType: 'approve' },
    ],
  },
  {
    moduleKey: 'finance',
    title: '4. Tài chính, Mua hàng, Cấp quỹ & P&L',
    items: [
      { key: 'VIEW_FINANCE', label: 'Xem bảng giá & tổng quan chi phí', actionType: 'view' },
      { key: 'EDIT_PRICES', label: 'Cập nhật đơn giá, VAT', actionType: 'edit' },
      { key: 'VIEW_FINANCIAL_PERFORMANCE', label: 'Xem hiệu quả tài chính (P&L)', actionType: 'view' },
      { key: 'VIEW_PAYMENTS', label: 'Xem kế hoạch thanh toán', actionType: 'view' },
      { key: 'EDIT_PAYMENTS', label: 'Cập nhật thanh toán', actionType: 'edit' },
      { key: 'VIEW_EXPENSES', label: 'Xem chi phí công trình', actionType: 'view' },
      { key: 'EDIT_EXPENSES', label: 'Thêm / Sửa chi phí công trình', actionType: 'edit' },
      { key: 'VIEW_OFFICE_COSTS', label: 'Xem chi phí văn phòng', actionType: 'view' },
      { key: 'MANAGE_OFFICE_COSTS', label: 'Quản lý chi phí văn phòng', actionType: 'edit' },
      { key: 'CREATE_PURCHASE_REQUEST', label: 'Tạo yêu cầu mua hàng (YCMH)', actionType: 'create' },
      { key: 'APPROVE_PURCHASE_ORDER', label: 'Duyệt đơn đặt hàng (PO)', actionType: 'approve' },
      { key: 'CHECK_FUND_REQUEST', label: 'Kiểm tra yêu cầu cấp quỹ', actionType: 'approve' },
      { key: 'APPROVE_FUND_REQUEST', label: 'Duyệt yêu cầu cấp quỹ (Lãnh đạo)', actionType: 'approve' },
      { key: 'PROCESS_FUND_TRANSFER', label: 'Xử lý chi chuyển khoản (Kế toán)', actionType: 'approve' },
      { key: 'CONFIRM_FUND_RECEIPT', label: 'Xác nhận đã nhận tiền cấp quỹ', actionType: 'approve' },
    ],
  },
  {
    moduleKey: 'materials',
    title: '5. Kho Vật tư & Cấp phát Tài sản',
    items: [
      { key: 'VIEW_MATERIALS', label: 'Xem vật tư & tồn kho', actionType: 'view' },
      { key: 'IMPORT_MATERIALS', label: 'Nhập Excel vật tư', actionType: 'import' },
      { key: 'EDIT_MATERIALS', label: 'Thêm / Sửa / Xóa vật tư', actionType: 'edit' },
      { key: 'UPDATE_MATERIAL_STATUS', label: 'Cập nhật trạng thái đặt/giao hàng', actionType: 'edit' },
      { key: 'MANAGE_INVENTORY', label: 'Nhập / Xuất / Chuyển kho & Cấp phát TS', actionType: 'create' },
      { key: 'VIEW_INVENTORY_LOGS', label: 'Xem lịch sử giao dịch kho', actionType: 'view' },
    ],
  },
  {
    moduleKey: 'documents',
    title: '6. Hồ sơ & Chứng từ',
    items: [
      { key: 'VIEW_DOCUMENTS', label: 'Xem danh sách hồ sơ & chứng từ', actionType: 'view' },
      { key: 'CREATE_DOCUMENTS', label: 'Thêm mới hồ sơ đầu vào/ra', actionType: 'create' },
      { key: 'EDIT_DOCUMENTS', label: 'Cập nhật thông tin & tình trạng ký', actionType: 'edit' },
      { key: 'DELETE_DOCUMENTS', label: 'Xóa hồ sơ', actionType: 'delete' },
      { key: 'MANAGE_DOCUMENTS', label: 'Toàn quyền đối soát & quyết toán hồ sơ', actionType: 'approve' },
    ],
  },
  {
    moduleKey: 'hr',
    title: '7. Nhân sự, Chấm công GPS & Lương',
    items: [
      { key: 'VIEW_USERS', label: 'Xem danh sách nhân sự', actionType: 'view' },
      { key: 'EDIT_USERS', label: 'Chỉnh sửa hồ sơ nhân sự', actionType: 'edit' },
      { key: 'MANAGE_USERS', label: 'Quản lý tài khoản & điều chuyển nhân sự', actionType: 'create' },
      { key: 'MANAGE_DEPARTMENTS', label: 'Quản lý cơ cấu phòng ban', actionType: 'edit' },
      { key: 'VIEW_ALL_ATTENDANCE', label: 'Xem chấm công toàn công ty', actionType: 'view' },
      { key: 'MANAGE_ATTENDANCE', label: 'Cấu hình ca làm & quản lý chấm công', actionType: 'edit' },
      { key: 'APPROVE_LEAVE_STEP1', label: 'Duyệt nghỉ phép Bước 1 (Quản lý)', actionType: 'approve' },
      { key: 'APPROVE_LEAVE_FINAL', label: 'Duyệt nghỉ phép Bước 2 (Ban GĐ)', actionType: 'approve' },
      { key: 'APPROVE_ATTENDANCE_ADJUSTMENT', label: 'Duyệt giải trình / bù công', actionType: 'approve' },
      { key: 'MANAGE_PAYROLL', label: 'Tính & quản lý bảng lương', actionType: 'edit' },
      { key: 'SIGN_PAYROLL', label: 'Ký số xác nhận bảng lương', actionType: 'sign' },
    ],
  },
  {
    moduleKey: 'collaboration',
    title: '8. Giao tiếp Nội bộ',
    items: [
      { key: 'USE_EMAIL', label: 'Sử dụng hộp thư Email nội bộ', actionType: 'create' },
      { key: 'USE_CHAT', label: 'Sử dụng Chat nội bộ', actionType: 'create' },
    ],
  },
  {
    moduleKey: 'system',
    title: '9. Xuất dữ liệu & Quản trị Hệ thống',
    items: [
      { key: 'EXPORT_DATA', label: 'Xuất báo cáo (Excel / CSV / PDF / Word)', actionType: 'export' },
      { key: 'VIEW_ACTIVITY_LOG', label: 'Xem nhật ký hoạt động & Audit Log', actionType: 'view' },
      { key: 'MANAGE_PERMISSIONS', label: 'Phân quyền vai trò & cấp bậc', actionType: 'admin' },
      { key: 'MANAGE_SETTINGS', label: 'Cấu hình thông số hệ thống', actionType: 'admin' },
      { key: 'MANAGE_COMPANY_PORTAL', label: 'Quản trị cổng công ty', actionType: 'admin' },
    ],
  },
];

export const ALL_PERMISSION_KEYS: Permission[] = Array.from(
  new Set(ALL_PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key)))
);

/**
 * Quy đổi các permission key chữ thường cũ (legacy portal) sang Permission chuẩn UPPER_SNAKE_CASE.
 */
export const LEGACY_PERMISSION_MAP: Record<string, Permission | Permission[]> = {
  view_projects: 'VIEW_PROJECTS',
  create_project: 'CREATE_PROJECTS',
  edit_project: 'EDIT_PROJECTS',
  delete_project: 'DELETE_PROJECTS',
  view_progress: 'VIEW_TASKS',
  import_progress: 'IMPORT_TASKS',
  manage_tasks: ['EDIT_TASKS', 'DELETE_TASKS'],
  assign_tasks: 'ASSIGN_TASKS',
  update_progress: 'UPDATE_TASK_PROGRESS',
  accept_tasks: 'APPROVE_TASKS',
  view_site_diary: 'VIEW_FIELD_LOGS',
  edit_site_diary: 'MANAGE_FIELD_LOGS',
  view_materials: 'VIEW_MATERIALS',
  import_materials: 'IMPORT_MATERIALS',
  manage_materials: 'EDIT_MATERIALS',
  update_material_status: 'UPDATE_MATERIAL_STATUS',
  transfer_materials: 'MANAGE_INVENTORY',
  view_price_list: 'VIEW_FINANCE',
  edit_price_vat: 'EDIT_PRICES',
  view_payment_plan: 'VIEW_PAYMENTS',
  update_payment: 'EDIT_PAYMENTS',
  view_project_cost: 'VIEW_EXPENSES',
  manage_project_cost: 'EDIT_EXPENSES',
  review_fund_request: 'CHECK_FUND_REQUEST',
  approve_fund_request: 'APPROVE_FUND_REQUEST',
  process_fund_transfer: 'PROCESS_FUND_TRANSFER',
  confirm_fund_received: 'CONFIRM_FUND_RECEIPT',
  view_people: 'VIEW_USERS',
  edit_people: 'EDIT_USERS',
  manage_people: 'MANAGE_USERS',
  manage_system_access: 'MANAGE_PERMISSIONS',
  view_attendance: 'VIEW_ALL_ATTENDANCE',
  approve_leave_level_1: 'APPROVE_LEAVE_STEP1',
  approve_leave_level_2: 'APPROVE_LEAVE_FINAL',
  export_reports: 'EXPORT_DATA',
  view_activity_logs: 'VIEW_ACTIVITY_LOG',
  view_library: 'VIEW_PROJECT_DIAGRAM',
  edit_library: 'MANAGE_PROJECT_DIAGRAM',
  view_documents: 'VIEW_DOCUMENTS',
  create_document: 'CREATE_DOCUMENTS',
  update_document_status: 'EDIT_DOCUMENTS',
  delete_document: 'DELETE_DOCUMENTS',
  manage_documents: 'MANAGE_DOCUMENTS',
  company_admin: 'MANAGE_COMPANY_PORTAL',
};

export const normalizePermissions = (raw: unknown): Permission[] => {
  if (!Array.isArray(raw)) return [];
  const validSet = new Set<string>(ALL_PERMISSION_KEYS);
  const result = new Set<Permission>();

  raw.forEach((entry) => {
    const str = String(entry || '').trim();
    if (!str) return;
    const upper = str.toUpperCase();
    if (validSet.has(upper)) {
      result.add(upper as Permission);
      return;
    }
    const lower = str.toLowerCase();
    const mapped = LEGACY_PERMISSION_MAP[lower];
    if (Array.isArray(mapped)) {
      mapped.forEach((p) => result.add(p));
    } else if (mapped) {
      result.add(mapped);
    }
  });

  return Array.from(result);
};

export interface RoleTemplateDef {
  id: string;
  name: string;
  title: string;
  description: string;
  defaultLevel: number;
  dataScope: 'company' | 'assigned';
  permissions: Permission[];
}

/**
 * 7 Vai trò mẫu chuẩn nghiệp vụ doanh nghiệp
 */
export const ROLE_TEMPLATES: RoleTemplateDef[] = [
  {
    id: 'DIRECTOR',
    name: 'Ban Giám đốc',
    title: 'Giám đốc',
    description: 'Toàn quyền điều hành nghiệp vụ, phê duyệt tài chính, nhân sự, dự án toàn công ty.',
    defaultLevel: 1,
    dataScope: 'company',
    permissions: ALL_PERMISSION_KEYS.filter(
      (p) => p !== 'MANAGE_COMPANY_PORTAL' && p !== 'MANAGE_SETTINGS'
    ),
  },
  {
    id: 'PROJECT_MANAGER',
    name: 'Quản lý dự án / Chỉ huy trưởng',
    title: 'Quản lý dự án',
    description: 'Điều hành dự án, giao việc, nghiệm thu, duyệt phép cấp 1, kiểm tra cấp quỹ và theo dõi chi phí.',
    defaultLevel: 2,
    dataScope: 'company',
    permissions: [
      'VIEW_DASHBOARD', 'VIEW_DASHBOARD_CASHFLOW', 'VIEW_DASHBOARD_PERSONNEL_COST',
      'VIEW_PROJECTS', 'CREATE_PROJECTS', 'EDIT_PROJECTS', 'VIEW_PROJECT_DIAGRAM', 'MANAGE_PROJECT_DIAGRAM',
      'VIEW_TASKS', 'VIEW_ALL_TASKS', 'EDIT_TASKS', 'DELETE_TASKS', 'ASSIGN_TASKS', 'UPDATE_TASK_PROGRESS', 'APPROVE_TASKS', 'COMMENT_TASKS', 'IMPORT_TASKS',
      'VIEW_WORK_PLAN', 'MANAGE_WORK_PLAN', 'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS', 'VIEW_ISSUES', 'CREATE_ISSUES', 'RESOLVE_ISSUES',
      'VIEW_MATERIALS', 'IMPORT_MATERIALS', 'EDIT_MATERIALS', 'UPDATE_MATERIAL_STATUS', 'VIEW_INVENTORY_LOGS',
      'VIEW_FINANCE', 'VIEW_FINANCIAL_PERFORMANCE', 'VIEW_PAYMENTS', 'VIEW_EXPENSES', 'EDIT_EXPENSES', 'CREATE_PURCHASE_REQUEST', 'CHECK_FUND_REQUEST', 'CONFIRM_FUND_RECEIPT',
      'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS', 'MANAGE_DOCUMENTS',
      'VIEW_USERS', 'VIEW_ALL_ATTENDANCE', 'APPROVE_LEAVE_STEP1', 'APPROVE_ATTENDANCE_ADJUSTMENT', 'SIGN_PAYROLL',
      'USE_EMAIL', 'USE_CHAT', 'EXPORT_DATA', 'VIEW_ACTIVITY_LOG',
    ],
  },
  {
    id: 'ACCOUNTANT',
    name: 'Kế toán trưởng / Kế toán thanh toán',
    title: 'Kế toán trưởng',
    description: 'Quản lý công nợ, thanh toán ngưỡng >= 5tr, chi chuyển khoản cấp quỹ, đối soát chứng từ & bảng lương.',
    defaultLevel: 2,
    dataScope: 'company',
    permissions: [
      'VIEW_DASHBOARD', 'VIEW_DASHBOARD_CASHFLOW', 'VIEW_DASHBOARD_PERSONNEL_COST',
      'VIEW_PROJECTS',
      'VIEW_FINANCE', 'EDIT_PRICES', 'VIEW_FINANCIAL_PERFORMANCE', 'VIEW_PAYMENTS', 'EDIT_PAYMENTS',
      'VIEW_EXPENSES', 'EDIT_EXPENSES', 'VIEW_OFFICE_COSTS', 'MANAGE_OFFICE_COSTS',
      'CHECK_FUND_REQUEST', 'APPROVE_FUND_REQUEST', 'PROCESS_FUND_TRANSFER', 'CONFIRM_FUND_RECEIPT',
      'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS', 'MANAGE_DOCUMENTS',
      'VIEW_USERS', 'VIEW_ALL_ATTENDANCE', 'MANAGE_PAYROLL', 'SIGN_PAYROLL',
      'USE_EMAIL', 'USE_CHAT', 'EXPORT_DATA', 'VIEW_ACTIVITY_LOG',
    ],
  },
  {
    id: 'PROCUREMENT_WAREHOUSE',
    name: 'Mua hàng & Thủ kho',
    title: 'Thủ kho / Mua hàng',
    description: 'Lập YCMH, nhận hàng, quản lý tồn kho, nhập xuất kho và cấp phát/hoàn trả tài sản.',
    defaultLevel: 3,
    dataScope: 'company',
    permissions: [
      'VIEW_PROJECTS',
      'VIEW_TASKS', 'UPDATE_TASK_PROGRESS',
      'VIEW_MATERIALS', 'IMPORT_MATERIALS', 'EDIT_MATERIALS', 'UPDATE_MATERIAL_STATUS', 'MANAGE_INVENTORY', 'VIEW_INVENTORY_LOGS',
      'VIEW_FINANCE', 'EDIT_PRICES', 'CREATE_PURCHASE_REQUEST', 'APPROVE_PURCHASE_ORDER', 'CONFIRM_FUND_RECEIPT',
      'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS',
      'VIEW_USERS', 'SIGN_PAYROLL', 'USE_EMAIL', 'USE_CHAT', 'EXPORT_DATA',
    ],
  },
  {
    id: 'ENGINEER',
    name: 'Kỹ sư / Tổ trưởng hiện trường',
    title: 'Kỹ sư hiện trường',
    description: 'Nhận việc, cập nhật tiến độ công việc, nhật ký hiện trường, báo sự cố và tạo yêu cầu cấp quỹ/vật tư.',
    defaultLevel: 3,
    dataScope: 'assigned',
    permissions: [
      'VIEW_PROJECTS', 'VIEW_PROJECT_DIAGRAM',
      'VIEW_TASKS', 'UPDATE_TASK_PROGRESS', 'COMMENT_TASKS', 'VIEW_WORK_PLAN',
      'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS', 'VIEW_ISSUES', 'CREATE_ISSUES',
      'VIEW_MATERIALS', 'UPDATE_MATERIAL_STATUS',
      'VIEW_EXPENSES', 'CREATE_PURCHASE_REQUEST', 'CONFIRM_FUND_RECEIPT',
      'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS',
      'VIEW_USERS', 'SIGN_PAYROLL', 'USE_EMAIL', 'USE_CHAT',
    ],
  },
  {
    id: 'HR_ADMIN',
    name: 'Nhân sự / Hành chính',
    title: 'Nhân sự - Hành chính',
    description: 'Quản lý hồ sơ nhân sự, phòng ban, cấu hình ca làm, theo dõi chấm công, phép & chi phí văn phòng.',
    defaultLevel: 2,
    dataScope: 'company',
    permissions: [
      'VIEW_DASHBOARD', 'VIEW_DASHBOARD_PERSONNEL_COST',
      'VIEW_PROJECTS',
      'VIEW_OFFICE_COSTS', 'MANAGE_OFFICE_COSTS',
      'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS',
      'VIEW_USERS', 'EDIT_USERS', 'MANAGE_USERS', 'MANAGE_DEPARTMENTS',
      'VIEW_ALL_ATTENDANCE', 'MANAGE_ATTENDANCE', 'APPROVE_LEAVE_STEP1', 'APPROVE_ATTENDANCE_ADJUSTMENT',
      'MANAGE_PAYROLL', 'SIGN_PAYROLL',
      'USE_EMAIL', 'USE_CHAT', 'EXPORT_DATA',
    ],
  },
  {
    id: 'STAFF',
    name: 'Nhân viên văn phòng',
    title: 'Nhân viên',
    description: 'Thực hiện công việc được giao, chấm công cá nhân, xem phiếu lương và giao tiếp nội bộ.',
    defaultLevel: 3,
    dataScope: 'assigned',
    permissions: [
      'VIEW_PROJECTS', 'VIEW_TASKS', 'UPDATE_TASK_PROGRESS', 'COMMENT_TASKS', 'VIEW_WORK_PLAN',
      'VIEW_MATERIALS', 'VIEW_DOCUMENTS', 'VIEW_USERS', 'SIGN_PAYROLL', 'USE_EMAIL', 'USE_CHAT',
    ],
  },
];

export const getDefaultNavigationConfig = (): Record<string, boolean> => {
  const cfg: Record<string, boolean> = {};
  SYSTEM_MODULE_TREE.forEach((mod) => {
    cfg[mod.key] = true;
    mod.subTabs?.forEach((sub) => {
      cfg[`${mod.key}.${sub.key}`] = true;
    });
  });
  return cfg;
};

export const isModuleEnabledFromConfig = (
  config: Record<string, boolean> | undefined | null,
  moduleKey: string,
  subTabKey?: string
): boolean => {
  if (!config) return true;
  if (config[moduleKey] === false) return false;
  if (subTabKey && config[`${moduleKey}.${subTabKey}`] === false) return false;
  return true;
};

export const DEFAULT_INTERNAL_CATALOGS: Record<string, string[]> = {
  project_type: ['Xây dựng Dân dụng', 'Cơ điện M&E', 'Hạ tầng Giao thông', 'Nội thất & Hoàn thiện', 'Bảo trì Nhà máy', 'Trạm biến áp 110kV', 'Hệ thống CNTT'],
  cost_type: ['Vật tư / Thiết bị', 'TT Tiền công thợ', 'Ăn uống / Tiếp khách', 'Xăng xe / Đi lại', 'Văn phòng phẩm', 'Chi phí khác'],
  material_type: ['Thiết bị chính', 'Vật tư phụ', 'Dây cáp / Dẫn điện', 'Tủ bảng điện', 'Công cụ dụng cụ'],
  document_type: ['Hợp đồng', 'Phụ lục hợp đồng', 'Biên bản nghiệm thu', 'Hóa đơn GTGT', 'Chứng từ thanh toán', 'Hồ sơ hoàn công'],
  task_status: ['Chưa làm', 'Đang làm', 'Chờ nhận việc', 'Có thắc mắc', 'Chờ nghiệm thu', 'Hoàn thành', 'Tạm dừng'],
};

export const CATALOG_TYPE_LABELS: { key: string; label: string }[] = [
  { key: 'project_type', label: 'Loại dự án' },
  { key: 'cost_type', label: 'Loại chi phí' },
  { key: 'material_type', label: 'Loại vật tư' },
  { key: 'document_type', label: 'Loại tài liệu' },
  { key: 'task_status', label: 'Trạng thái công việc' },
];
