import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useAuthStore, isSystemAdmin, isDirector, hasPermission } from '../services/authStore';
import { useUIStore } from '../services/uiStore';
import { useRoleLevelStore, CustomRoleLevel, DEFAULT_ROLE_LEVELS } from '../services/roleLevelStore';
import { useRealtimeStore } from '../services/realtimeStore';
import { deleteStorageFiles, uploadAttachment } from '../utils/fileUploadHelper';
import { Permission } from '../types';
import { ChangePasswordModal } from '../components/common/ChangePasswordModal';
import { Toast } from '../components/common/Toast';
import { Modal } from '../components/common/Modal';
import { CustomSelect } from '../components/common/CustomSelect';
import { registerWebDeviceToken } from '../services/notificationDispatchService';
import { requestSystemNotificationPermission, sendSystemNotification } from '../services/systemNotificationService';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import { api } from '../services/apiSupabase';
import { PersonalOverviewTab } from '../components/settings/PersonalOverviewTab';
import {
  PersonalAttendanceSubTab,
  PersonalLeaveSubTab,
  PersonalProjectsSubTab,
  PersonalPayrollSubTab,
  PersonalJournalSubTab,
  formatPersonalActivityAction,
} from '../components/settings/PersonalSubTabs';
import { useTableDisplay, TablePaginationFooter } from '../components/common/TablePagination';
import {
  CompanyAppSettings,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_LOCALE_SETTINGS,
  DEFAULT_NOTIFICATION_CATEGORIES,
  DEFAULT_PROJECT_TYPES,
  UserAppSettings,
  fetchCompanyAppSettingsFromCloud,
  fetchUserAppSettingsFromCloud,
  saveCompanyAppSettingsToCloud,
  saveUserAppSettingsToCloud,
} from '../services/appSettingsService';
import { AppSettingsPersonalTabs } from '../components/settings/AppSettingsPersonalTabs';
import { AppSettingsCompanyTabs } from '../components/settings/AppSettingsCompanyTabs';
import { AppSettingsDomainTabs } from '../components/settings/AppSettingsDomainTabs';
import { AppSettingsSystemTabs } from '../components/settings/AppSettingsSystemTabs';

type AppSettingsTab =
  | 'app_display'
  | 'app_notifications'
  | 'app_locale'
  | 'app_security'
  | 'app_company'
  | 'app_org_roles'
  | 'app_permissions'
  | 'app_approvals'
  | 'app_attendance'
  | 'app_finance'
  | 'app_inventory'
  | 'app_documents'
  | 'app_projects'
  | 'app_sync'
  | 'app_integrations'
  | 'app_backup'
  | 'app_audit';

type SettingsTab = 'account' | AppSettingsTab;

const LEGACY_TAB_MAP: Record<string, SettingsTab> = {
  account: 'account',
  appearance: 'app_display',
  notifications: 'app_notifications',
  general: 'app_company',
  roles: 'app_permissions',
  categories: 'app_projects',
  activity_logs: 'app_audit',
};

const APP_SETTINGS_TITLES: Record<AppSettingsTab, string> = {
  app_display: 'Giao diện & hiển thị',
  app_notifications: 'Thông báo',
  app_locale: 'Ngôn ngữ, ngày giờ & đơn vị',
  app_security: 'Thiết bị & bảo mật',
  app_company: 'Thông tin công ty',
  app_org_roles: 'Phòng ban, chức danh & cấp bậc',
  app_permissions: 'Vai trò & phân quyền',
  app_approvals: 'Quy trình phê duyệt',
  app_attendance: 'Chấm công & nghỉ phép',
  app_finance: 'Tài chính, quỹ & thanh toán',
  app_inventory: 'Kho & vật tư',
  app_documents: 'Hồ sơ & lưu trữ',
  app_projects: 'Dự án & công việc',
  app_sync: 'Đồng bộ dữ liệu',
  app_integrations: 'Tích hợp',
  app_backup: 'Sao lưu / xuất dữ liệu',
  app_audit: 'Nhật ký bảo mật & audit',
};

const ALL_PERMISSION_GROUPS: {
  title: string;
  items: { key: Permission; label: string }[];
}[] = [
  {
    title: 'Dự án & Tổng quan',
    items: [
      { key: 'VIEW_PROJECTS', label: 'Xem danh sách dự án' },
      { key: 'CREATE_PROJECTS', label: 'Tạo dự án mới' },
      { key: 'EDIT_PROJECTS', label: 'Sửa thông tin dự án' },
      { key: 'DELETE_PROJECTS', label: 'Xóa dự án' },
    ]
  },
  {
    title: 'Tiến độ công việc',
    items: [
      { key: 'VIEW_TASKS', label: 'Xem tiến độ' },
      { key: 'IMPORT_TASKS', label: 'Nhập Excel/OCR' },
      { key: 'EDIT_TASKS', label: 'Thêm/Sửa/Xóa công việc' },
      { key: 'ASSIGN_TASKS', label: 'Giao việc' },
      { key: 'UPDATE_TASK_PROGRESS', label: 'Cập nhật % và Trạng thái' },
      { key: 'APPROVE_TASKS', label: 'Nghiệm thu công việc' },
      { key: 'VIEW_FIELD_LOGS', label: 'Xem nhật ký công trường' },
      { key: 'MANAGE_FIELD_LOGS', label: 'Cập nhật nhật ký công trường' },
    ]
  },
  {
    title: 'Kế hoạch vật tư',
    items: [
      { key: 'VIEW_MATERIALS', label: 'Xem danh sách vật tư' },
      { key: 'IMPORT_MATERIALS', label: 'Nhập Excel vật tư' },
      { key: 'EDIT_MATERIALS', label: 'Sửa/Xóa vật tư' },
      { key: 'UPDATE_MATERIAL_STATUS', label: 'Cập nhật trạng thái vật tư' },
      { key: 'MANAGE_INVENTORY', label: 'Nhập/Xuất/Chuyển kho' },
      { key: 'VIEW_INVENTORY_LOGS', label: 'Xem lịch sử kho' },
    ]
  },
  {
    title: 'Tổng quan & Dự án',
    items: [
      { key: 'VIEW_DASHBOARD', label: 'Xem Dashboard tổng quan' },
      { key: 'VIEW_DASHBOARD_CASHFLOW', label: 'Xem biểu đồ dòng tiền (Cash Flow)' },
      { key: 'VIEW_DASHBOARD_PERSONNEL_COST', label: 'Xem chi phí nhân sự tổng hợp' },
      { key: 'VIEW_PROJECTS', label: 'Xem danh sách dự án' },
      { key: 'CREATE_PROJECTS', label: 'Tạo mới dự án' },
      { key: 'EDIT_PROJECTS', label: 'Chỉnh sửa dự án' },
      { key: 'DELETE_PROJECTS', label: 'Xóa dự án' },
      { key: 'VIEW_WORK_PLAN', label: 'Xem kế hoạch công việc' },
      { key: 'MANAGE_WORK_PLAN', label: 'Lập/Sửa kế hoạch công việc' },
    ]
  },
  {
    title: 'Công việc, Hiện trường & Sự cố',
    items: [
      { key: 'VIEW_TASKS', label: 'Xem công việc được giao' },
      { key: 'VIEW_ALL_TASKS', label: 'Xem công việc toàn công ty' },
      { key: 'ASSIGN_TASKS', label: 'Giao việc cho nhân sự' },
      { key: 'EDIT_TASKS', label: 'Thêm/Sửa công việc' },
      { key: 'DELETE_TASKS', label: 'Xóa công việc' },
      { key: 'IMPORT_TASKS', label: 'Nhập Excel công việc' },
      { key: 'UPDATE_TASK_PROGRESS', label: 'Cập nhật tiến độ công việc' },
      { key: 'APPROVE_TASKS', label: 'Duyệt/Nghiệm thu công việc' },
      { key: 'COMMENT_TASKS', label: 'Thảo luận/Bình luận công việc' },
      { key: 'VIEW_FIELD_LOGS', label: 'Xem nhật ký hiện trường' },
      { key: 'MANAGE_FIELD_LOGS', label: 'Tạo/Sửa/Xóa nhật ký hiện trường' },
      { key: 'VIEW_ISSUES', label: 'Xem danh sách sự cố' },
      { key: 'CREATE_ISSUES', label: 'Báo cáo sự cố mới' },
      { key: 'RESOLVE_ISSUES', label: 'Xử lý/Đóng sự cố' },
    ]
  },
  {
    title: 'Tài chính, Thu-Chi & Mua sắm',
    items: [
      { key: 'VIEW_FINANCE', label: 'Xem bảng giá & tổng quan tài chính' },
      { key: 'EDIT_PRICES', label: 'Cập nhật giá, VAT' },
      { key: 'VIEW_FINANCIAL_PERFORMANCE', label: 'Xem hiệu quả tài chính (Lãi/Lỗ)' },
      { key: 'VIEW_PAYMENTS', label: 'Xem Kế hoạch thanh toán' },
      { key: 'EDIT_PAYMENTS', label: 'Cập nhật thanh toán' },
      { key: 'VIEW_EXPENSES', label: 'Xem chi phí công trình' },
      { key: 'EDIT_EXPENSES', label: 'Quản lý chi phí công trình' },
      { key: 'VIEW_OFFICE_COSTS', label: 'Xem chi phí văn phòng' },
      { key: 'MANAGE_OFFICE_COSTS', label: 'Quản lý chi phí văn phòng' },
      { key: 'CREATE_PURCHASE_REQUEST', label: 'Tạo yêu cầu mua hàng' },
      { key: 'APPROVE_PURCHASE_ORDER', label: 'Xác nhận/Duyệt đơn đặt hàng' },
      { key: 'CHECK_FUND_REQUEST', label: 'Kiểm tra yêu cầu cấp quỹ' },
      { key: 'APPROVE_FUND_REQUEST', label: 'Duyệt yêu cầu cấp quỹ (Lãnh đạo)' },
      { key: 'PROCESS_FUND_TRANSFER', label: 'Xử lý chuyển khoản cấp quỹ (Kế toán)' },
      { key: 'CONFIRM_FUND_RECEIPT', label: 'Xác nhận đã nhận tiền cấp quỹ' },
    ]
  },
  {
    title: 'Nhân sự, Chấm công & Tiền lương',
    items: [
      { key: 'VIEW_USERS', label: 'Xem nhân sự' },
      { key: 'EDIT_USERS', label: 'Chỉnh sửa nhân sự' },
      { key: 'MANAGE_USERS', label: 'Quản lý tài khoản nhân sự' },
      { key: 'MANAGE_DEPARTMENTS', label: 'Quản lý & điều chuyển phòng ban' },
      { key: 'VIEW_ALL_ATTENDANCE', label: 'Xem bảng chấm công tất cả nhân sự' },
      { key: 'MANAGE_ATTENDANCE', label: 'Cấu hình & quản lý chấm công' },
      { key: 'APPROVE_LEAVE_STEP1', label: 'Duyệt phép Cấp 1' },
      { key: 'APPROVE_LEAVE_FINAL', label: 'Duyệt phép Cấp 2 (Ban GĐ)' },
      { key: 'APPROVE_ATTENDANCE_ADJUSTMENT', label: 'Duyệt điều chỉnh / bù công' },
      { key: 'MANAGE_PAYROLL', label: 'Quản lý & tính bảng lương' },
      { key: 'SIGN_PAYROLL', label: 'Ký số xác nhận bảng lương' },
    ]
  },
  {
    title: 'Giao tiếp & Hệ thống',
    items: [
      { key: 'USE_EMAIL', label: 'Sử dụng Email nội bộ' },
      { key: 'USE_CHAT', label: 'Sử dụng Chat nội bộ' },
      { key: 'EXPORT_DATA', label: 'Xuất báo cáo (Excel/PDF)' },
      { key: 'VIEW_ACTIVITY_LOG', label: 'Xem lịch sử hoạt động' },
      { key: 'MANAGE_PERMISSIONS', label: 'Cấp quyền hệ thống' },
      { key: 'MANAGE_SETTINGS', label: 'Cấu hình hệ thống & cấp bậc' },
      { key: 'MANAGE_COMPANY_PORTAL', label: 'Quản trị cổng công ty' },
    ]
  },
  {
    title: 'Hồ sơ & Tài liệu',
    items: [
      { key: 'VIEW_PROJECT_DIAGRAM', label: 'Xem Thư viện' },
      { key: 'MANAGE_PROJECT_DIAGRAM', label: 'Chỉnh sửa Thư viện' },
      { key: 'VIEW_DOCUMENTS', label: 'Xem hồ sơ & chứng từ' },
      { key: 'CREATE_DOCUMENTS', label: 'Thêm mới hồ sơ gửi đi' },
      { key: 'EDIT_DOCUMENTS', label: 'Cập nhật thông tin & tình trạng ký' },
      { key: 'DELETE_DOCUMENTS', label: 'Xóa hồ sơ' },
      { key: 'MANAGE_DOCUMENTS', label: 'Toàn quyền quản lý hồ sơ' },
    ]
  }
];

// Activity log helpers
const parseDateKey = (timestamp: string): string => {
  const value = (timestamp || '').trim();
  if (!value) return 'unknown';
  const iso = new Date(value);
  if (!Number.isNaN(iso.getTime())) return iso.toISOString().split('T')[0];
  const parts = value.split(' ');
  const datePart = parts.length > 1 ? parts[1] : parts[0];
  const [d, m, y] = datePart.split('/');
  if (y && m && d) return `${y.padStart(4, '0')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return 'unknown';
};

const formatDateLabel = (dateKey: string): string => {
  if (dateKey === 'unknown') return 'Không xác định';
  const today = new Date().toISOString().split('T')[0];
  const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
  if (dateKey === today) return 'Hôm nay';
  if (dateKey === yesterday) return 'Hôm qua';
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
};

const parseTime = (timestamp: string): string => {
  const value = (timestamp || '').trim();
  if (!value) return '';
  const iso = new Date(value);
  if (!Number.isNaN(iso.getTime())) return iso.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const parts = value.split(' ');
  return parts.length > 1 ? parts[0] : value;
};

const isTechnicalSystemLog = (action?: string): boolean => {
  const text = String(action || '').trim().toLowerCase();
  if (!text.startsWith('{')) return false;
  return (
    text.includes('device_id') ||
    text.includes('push_subscription') ||
    text.includes('user_agent') ||
    text.includes('webdevice_')
  );
};

type ActivityModule = 'all' | 'tasks' | 'attendance' | 'expenses' | 'field_logs' | 'library' | 'inventory' | 'documents';

const getActivityModule = (action?: string): Exclude<ActivityModule, 'all'> => {
  const text = String(action || '').toLowerCase();
  if (text.includes('chấm công') || text.includes('nghỉ phép') || text.includes('vào ca') || text.includes('ra ca')) return 'attendance';
  if (text.includes('chi phí') || text.includes('cấp quỹ') || text.includes('phiếu chi') || text.includes('thanh toán') || text.includes('bảng lương')) return 'expenses';
  if (text.includes('nhật ký hiện trường')) return 'field_logs';
  if (text.includes('thư viện') || text.includes('bản vẽ') || text.includes('hình ảnh thư viện')) return 'library';
  if (text.includes('kho') || text.includes('tồn kho') || text.includes('vật tư')) return 'inventory';
  if (text.includes('hồ sơ') || text.includes('chứng từ') || text.includes('tài liệu')) return 'documents';
  return 'tasks';
};

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const engineers = useRealtimeStore((state) => state.engineers || []);
  const updateEngineer = useRealtimeStore((state) => state.updateEngineer);
  const currentEngineer = useMemo(() => engineers.find((engineer) =>
    engineer.id === user?.id ||
    (user?.username && engineer.username === user.username) ||
    (user?.name && engineer.name?.trim().toLowerCase() === user.name.trim().toLowerCase())
  ), [engineers, user]);
  // Tab Phân quyền & Cấu hình công ty dành cho Company Admin / Quản trị viên
  const isSysAdmin = isSystemAdmin(user);
  const isDir = isDirector(user);
  const isCompanyAdmin = user?.companyRole === 'company_admin' || isSysAdmin || (user?.role === 'admin');
  const isManagerUser = isCompanyAdmin || isDir || ['pm', 'quản lý', 'manager', 'trưởng phòng', 'chỉ huy trưởng'].some(k => String(user?.role || '').toLowerCase().includes(k) || String((user as any)?.title || '').toLowerCase().includes(k));
  const canEditCompany = isCompanyAdmin || isDir;
  const canManageRoles = isCompanyAdmin || isDir || hasPermission(user, 'MANAGE_PERMISSIONS');
  const canManageApprovals = isCompanyAdmin || isDir || hasPermission(user, 'APPROVE_FUND_REQUEST');
  const canViewOrg = isManagerUser || hasPermission(user, 'VIEW_USERS') || hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'MANAGE_PERMISSIONS');
  const canAccessAttendance = isManagerUser || hasPermission(user, 'APPROVE_LEAVE_STEP1') || hasPermission(user, 'APPROVE_LEAVE_FINAL') || hasPermission(user, 'MANAGE_PAYROLL');
  const canAccessFinance = isManagerUser || hasPermission(user, 'VIEW_FINANCE') || hasPermission(user, 'CHECK_FUND_REQUEST') || hasPermission(user, 'APPROVE_FUND_REQUEST') || hasPermission(user, 'PROCESS_FUND_TRANSFER') || hasPermission(user, 'EDIT_PRICES') || hasPermission(user, 'EDIT_EXPENSES');
  const canAccessInventory = isManagerUser || hasPermission(user, 'MANAGE_INVENTORY') || hasPermission(user, 'EDIT_MATERIALS');
  const canAccessDocuments = isManagerUser || hasPermission(user, 'MANAGE_DOCUMENTS') || hasPermission(user, 'EDIT_DOCUMENTS');
  const canAccessProjects = isManagerUser || hasPermission(user, 'CREATE_PROJECTS') || hasPermission(user, 'EDIT_PROJECTS') || hasPermission(user, 'ASSIGN_TASKS') || hasPermission(user, 'MANAGE_WORK_PLAN');
  const canAccessSystemAdmin = isSysAdmin || isCompanyAdmin;
  const canExportData = canAccessSystemAdmin || hasPermission(user, 'EXPORT_DATA');
  const isAdmin = isCompanyAdmin;
  const canViewLogs = isCompanyAdmin || hasPermission(user, 'VIEW_ACTIVITY_LOG');

  const [activeTab, setActiveTabState] = useState<SettingsTab>(() => {
    const requestedTab = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
    if (!requestedTab) return 'account';
    if (requestedTab in LEGACY_TAB_MAP) return LEGACY_TAB_MAP[requestedTab];
    if (requestedTab in APP_SETTINGS_TITLES) return requestedTab as AppSettingsTab;
    return 'account';
  });

  const setActiveTab = (next: SettingsTab | string) => {
    if (next in LEGACY_TAB_MAP) {
      setActiveTabState(LEGACY_TAB_MAP[next]);
    } else if (next in APP_SETTINGS_TITLES || next === 'account') {
      setActiveTabState(next as SettingsTab);
    }
  };
  const [isConfirmLogoutOpen, setIsConfirmLogoutOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));
  const [pushNotif, setPushNotif] = useState(true);
  const [attendanceReminder, setAttendanceReminder] = useState(true);
  const [taskNotif, setTaskNotif] = useState(true);
  const [cacheSize, setCacheSize] = useState('12.4 MB');
  const [showReportBugModal, setShowReportBugModal] = useState(false);
  const [bugDescription, setBugDescription] = useState('');

  // Language & Font size interactive state
  const [language, setLanguage] = useState<'vi' | 'en'>(() => {
    return (localStorage.getItem('titsmart_language') as 'vi' | 'en') || 'vi';
  });
  const [fontSize, setFontSize] = useState<'small' | 'medium' | 'large'>(() => {
    return (localStorage.getItem('titsmart_font_size') as any) || 'medium';
  });
  const [showLanguageModal, setShowLanguageModal] = useState(false);
  const [showFontSizeModal, setShowFontSizeModal] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (fontSize === 'small') {
      root.style.fontSize = '14px';
    } else if (fontSize === 'large') {
      root.style.fontSize = '18px';
    } else {
      root.style.fontSize = '16px';
    }
    localStorage.setItem('titsmart_font_size', fontSize);
  }, [fontSize]);

  const handleSelectLanguage = (lang: 'vi' | 'en') => {
    setLanguage(lang);
    localStorage.setItem('titsmart_language', lang);
    setShowLanguageModal(false);
    triggerToast(lang === 'vi' ? 'Đã đổi ngôn ngữ sang Tiếng Việt' : 'Language set to English', 'success');
  };

  const handleSelectFontSize = (size: 'small' | 'medium' | 'large') => {
    setFontSize(size);
    setShowFontSizeModal(false);
    const label = size === 'small' ? 'Nhỏ' : size === 'large' ? 'Lớn' : 'Vừa (Chuẩn)';
    triggerToast(`Đã đổi kích thước chữ thành: ${label}`, 'success');
  };

  const handleClearCache = () => {
    try {
      setCacheSize('0.0 MB');
      sessionStorage.clear();
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('titsmart_cache_') || key.startsWith('blob_')) {
          localStorage.removeItem(key);
        }
      });
      triggerToast('Đã xóa bộ nhớ đệm (Cache) thành công!', 'success');
    } catch {
      triggerToast('Lỗi khi xóa bộ nhớ đệm!', 'warning');
    }
  };

  const handleLogout = async () => {
    setIsConfirmLogoutOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };
  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' as 'success' | 'info' | 'warning' | 'error' });

  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' | 'error' = 'success') => {
    setToastState({ show: true, message, type });
    setTimeout(() => setToastState({ show: false, message: '', type: 'success' }), 3000);
  };

  // UI Store branding & interface
  const {
    companyName,
    companySlogan,
    companyLogo,
    companyHotline,
    companyAddress,
    companyEmail,
    allowDirectFundApproval,
    setAllowDirectFundApproval,
    allowDualCheckerReviewerRole,
    setAllowDualCheckerReviewerRole,
    defaultAccountantId,
    defaultAccountantName,
    setDefaultAccountant,
    saveBrandingToCloud,
    sidebarShowToggleButton,
    sidebarHoverToExpand,
    setSidebarShowToggleButton,
    setSidebarHoverToExpand,
    showNotificationBell,
    setShowNotificationBell,
    autoShowNotificationPopup,
    setAutoShowNotificationPopup,
    showChatWidget,
    setShowChatWidget,
    tablePaginationMode,
    tablePageSize,
    appViewMode,
    enableTableColumnResize,
    setEnableTableColumnResize,
    resetTableColumnWidths,
    showTableHorizontalScrollbar,
    setShowTableHorizontalScrollbar,
    setAppViewMode,
    setTablePaginationMode,
    setTablePageSize,
  } = useUIStore();
  const [hideScrollbars, setHideScrollbars] = useState(() => localStorage.getItem('titsmart_hide_scrollbars') === 'true');

  const [inputCompanyName, setInputCompanyName] = useState(companyName || 'TITSMART');
  const [inputCompanySlogan, setInputCompanySlogan] = useState(companySlogan || 'Project Manager');
  const [inputCompanyLogo, setInputCompanyLogo] = useState<string | null>(companyLogo || null);
  const [inputCompanyHotline, setInputCompanyHotline] = useState(companyHotline || '');
  const [inputCompanyAddress, setInputCompanyAddress] = useState(companyAddress || '');
  const [inputCompanyEmail, setInputCompanyEmail] = useState(companyEmail || '');
  const [savingBranding, setSavingBranding] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Danh mục nội bộ công ty
  const [internalProjectTypes, setInternalProjectTypes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(`titsmart_company_project_types_${user?.companyId || 'default'}`);
      return saved ? JSON.parse(saved) : ['Xây dựng Dân dụng', 'Cơ điện M&E', 'Hạ tầng Giao thông', 'Nội thất & Hoàn thiện', 'Bảo trì Nhà máy'];
    } catch {
      return ['Xây dựng Dân dụng', 'Cơ điện M&E', 'Hạ tầng Giao thông', 'Nội thất & Hoàn thiện', 'Bảo trì Nhà máy'];
    }
  });

  const [internalExpenseCats, setInternalExpenseCats] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(`titsmart_company_expense_cats_${user?.companyId || 'default'}`);
      return saved ? JSON.parse(saved) : ['Vật tư / Thiết bị', 'TT Tiền công thợ', 'Ăn uống / Tiếp khách', 'Xăng xe / Đi lại', 'Văn phòng phẩm', 'Chi phí khác'];
    } catch {
      return ['Vật tư / Thiết bị', 'TT Tiền công thợ', 'Ăn uống / Tiếp khách', 'Xăng xe / Đi lại', 'Văn phòng phẩm', 'Chi phí khác'];
    }
  });

  const [newProjectTypeInput, setNewProjectTypeInput] = useState('');
  const [newExpenseCatInput, setNewExpenseCatInput] = useState('');

  const handleAddProjectType = () => {
    const val = newProjectTypeInput.trim();
    if (!val) return;
    if (internalProjectTypes.includes(val)) {
      triggerToast('Loại dự án này đã tồn tại trong danh mục!', 'warning');
      return;
    }
    const updated = [...internalProjectTypes, val];
    setInternalProjectTypes(updated);
    setNewProjectTypeInput('');
    localStorage.setItem(`titsmart_company_project_types_${user?.companyId || 'default'}`, JSON.stringify(updated));
    triggerToast(`Đã thêm loại dự án "${val}"`, 'success');
  };

  const handleRemoveProjectType = (idx: number) => {
    const updated = internalProjectTypes.filter((_, i) => i !== idx);
    setInternalProjectTypes(updated);
    localStorage.setItem(`titsmart_company_project_types_${user?.companyId || 'default'}`, JSON.stringify(updated));
    triggerToast('Đã xóa loại dự án khỏi danh mục!', 'info');
  };

  const handleAddExpenseCat = () => {
    const val = newExpenseCatInput.trim();
    if (!val) return;
    if (internalExpenseCats.includes(val)) {
      triggerToast('Danh mục chi phí này đã tồn tại!', 'warning');
      return;
    }
    const updated = [...internalExpenseCats, val];
    setInternalExpenseCats(updated);
    setNewExpenseCatInput('');
    localStorage.setItem(`titsmart_company_expense_cats_${user?.companyId || 'default'}`, JSON.stringify(updated));
    triggerToast(`Đã thêm danh mục chi phí "${val}"`, 'success');
  };

  const handleRemoveExpenseCat = (idx: number) => {
    const updated = internalExpenseCats.filter((_, i) => i !== idx);
    setInternalExpenseCats(updated);
    localStorage.setItem(`titsmart_company_expense_cats_${user?.companyId || 'default'}`, JSON.stringify(updated));
    triggerToast('Đã xóa mục chi phí khỏi danh mục!', 'info');
  };

  // Role Level Store
  const { levels, fetchLevelsFromCloud, addLevel, updateLevel, deleteLevel } = useRoleLevelStore();
  const [activeLevelId, setActiveLevelId] = useState<string>('level1');
  const [isEditingLevel, setIsEditingLevel] = useState(false);
  const [isCreatingLevel, setIsCreatingLevel] = useState(false);

  const [formLevelName, setFormLevelName] = useState('');
  const [formLevelDesc, setFormLevelDesc] = useState('');
  const [formLevelRole, setFormLevelRole] = useState('');
  const [formLevelPerms, setFormLevelPerms] = useState<Permission[]>([]);
  const [savingLevel, setSavingLevel] = useState(false);

  // Password & Push
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isPushRegistered, setIsPushRegistered] = useState<boolean>(() => {
    try {
      return localStorage.getItem('titsmart_push_enabled') === 'true' || (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted');
    } catch {
      return false;
    }
  });
  const [isRegisteringPush, setIsRegisteringPush] = useState(false);

  // Activity Logs Store & State
  const activityLogs = useRealtimeStore(state => state.activityLogs);
  const projects = useRealtimeStore(state => state.projects);
  const tasks = useRealtimeStore(state => state.tasks || []);
  const materials = useRealtimeStore(state => state.materials || []);
  const inventoryTransactions = useRealtimeStore(state => state.inventoryTransactions || []);
  const documents = useRealtimeStore(state => state.documentTracks || []);
  const logActivity = useRealtimeStore(state => state.logActivity);
  const fetchActivityLogs = useRealtimeStore(state => state.fetchActivityLogs);

  const [userAppSettings, setUserAppSettings] = useState<UserAppSettings>({
    notificationCategories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
    urgentAlertsOnly: false,
    locale: { ...DEFAULT_LOCALE_SETTINGS },
  });
  const [savingUserSettings, setSavingUserSettings] = useState(false);
  const [userSettingsError, setUserSettingsError] = useState<string | null>(null);

  const [companyAppSettings, setCompanyAppSettings] = useState<CompanyAppSettings>({
    allowDirectFundApproval: Boolean(allowDirectFundApproval),
    allowDualCheckerReviewerRole: Boolean(allowDualCheckerReviewerRole),
    blockSelfApproval: true,
    defaultAccountantId: defaultAccountantId || '',
    defaultAccountantName: defaultAccountantName || '',
    projectTypes: DEFAULT_PROJECT_TYPES,
    expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
  });
  const [savingCompanySettings, setSavingCompanySettings] = useState(false);
  const [companySettingsError, setCompanySettingsError] = useState<string | null>(null);
  const personalTasks = tasks.filter((task: any) => String(task.assignedEngineerId || '').toLowerCase() === String(user?.id || '').toLowerCase() || String(task.assignedEngineerName || '').trim().toLowerCase() === String(user?.name || '').trim().toLowerCase());
  const personalProjects = projects.filter((project: any) => (currentEngineer?.projectCodes || []).some(code => String(code).toLowerCase() === String(project.code || project.id).toLowerCase()));
  const [personalTab, setPersonalTab] = useState<'profile' | 'overview' | 'attendance' | 'leave' | 'contract' | 'projects' | 'payroll' | 'journal'>('overview');
  const [isPersonalMenuOpen, setIsPersonalMenuOpen] = useState(true);
  const [isAppSettingsMenuOpen, setIsAppSettingsMenuOpen] = useState(true);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isAccountActionMenuOpen, setIsAccountActionMenuOpen] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileDraft, setProfileDraft] = useState({
    name: '', email: '', phone: '', joinDate: '', address: '', identityNumber: '', emergencyContactName: '', emergencyPhone: ''
  });
  const [personalAttendance, setPersonalAttendance] = useState<any[]>([]);
  const [personalLeaves, setPersonalLeaves] = useState<any[]>([]);
  const [personalAdjustments, setPersonalAdjustments] = useState<any[]>([]);
  const [personalPayroll, setPersonalPayroll] = useState<any[]>([]);
  const [personalDataLoading, setPersonalDataLoading] = useState(false);
  const [personalDataError, setPersonalDataError] = useState<string | null>(null);
  useEffect(() => {
    if (!currentEngineer || isEditingProfile) return;
    setProfileDraft({
      name: currentEngineer.name || user?.name || '',
      email: currentEngineer.email || user?.email || '',
      phone: currentEngineer.phone || user?.phone || '',
      joinDate: currentEngineer.joinDate || '',
      address: currentEngineer.address || '',
      identityNumber: currentEngineer.identityNumber || '',
      emergencyContactName: currentEngineer.emergencyContactName || '',
      emergencyPhone: currentEngineer.emergencyPhone || '',
    });
  }, [currentEngineer, isEditingProfile, user?.name, user?.email, user?.phone]);

  const handleSaveProfile = async () => {
    if (!currentEngineer?.id || !profileDraft.name.trim()) {
      triggerToast('Vui lòng nhập họ tên.', 'warning');
      return;
    }
    setIsSavingProfile(true);
    try {
      await updateEngineer(currentEngineer.id, {
        ...profileDraft,
        name: profileDraft.name.trim(),
        email: profileDraft.email.trim(),
        phone: profileDraft.phone.trim(),
        address: profileDraft.address.trim(),
        identityNumber: profileDraft.identityNumber.trim(),
        emergencyContactName: profileDraft.emergencyContactName.trim(),
        emergencyPhone: profileDraft.emergencyPhone.trim(),
      });
      triggerToast('Đã lưu thông tin cá nhân.', 'success');
      setIsEditingProfile(false);
    } catch (error: any) {
      triggerToast(`Không thể lưu thông tin: ${error?.message || 'Lỗi kết nối'}`, 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };
  const loadPersonalData = React.useCallback(async () => {
    if (!user) return;
    setPersonalDataLoading(true);
    setPersonalDataError(null);
    try {
      const [attendance, leaves, adjustments, payroll] = await Promise.all([
        api.attendance.getByUser(user.id, user.name),
        api.leaves.getAll(),
        api.adjustments.getAll(),
        api.payroll.getAll(new Date().getMonth() + 1, new Date().getFullYear()),
      ]);
      setPersonalAttendance(Array.isArray(attendance) ? attendance : []);
      const names = [user.name, currentEngineer?.name].filter(Boolean).map(value => String(value).trim().toLowerCase());
      setPersonalLeaves((Array.isArray(leaves) ? leaves : []).filter((item: any) => names.includes(String(item.userName || item.employeeName || item.requesterName || '').trim().toLowerCase()) || String(item.userId || item.employeeId || '') === String(user.id)));
      setPersonalAdjustments((Array.isArray(adjustments) ? adjustments : []).filter((item: any) => names.includes(String(item.userName || '').trim().toLowerCase()) || String(item.userId || '') === String(user.id)));
      setPersonalPayroll((Array.isArray(payroll) ? payroll : []).filter((item: any) => String(item.userId || item.user_id || '') === String(user.id) || names.includes(String(item.userName || item.employeeName || '').trim().toLowerCase())));
    } catch (err: any) {
      setPersonalDataError(err?.message || 'Không thể tải dữ liệu cá nhân. Vui lòng thử lại.');
    } finally {
      setPersonalDataLoading(false);
    }
  }, [user, currentEngineer]);

  useEffect(() => {
    if (!user || activeTab !== 'account') return;
    loadPersonalData();
  }, [activeTab, loadPersonalData]);
  const attendanceCompleted = personalAttendance.filter((item: any) => item.checkOutTime || item.check_out_time).length;
  const leaveApproved = personalLeaves.filter((item: any) => String(item.status || '').toLowerCase().includes('duyệt') || String(item.status || '').toLowerCase() === 'approved').length;
  const tasksDone = personalTasks.filter((task: any) => task.isDone || String(task.status || '').toLowerCase().includes('hoàn thành')).length;

  const logFundConfigChange = async (enabled: boolean) => {
    try {
      if (logActivity) {
        await logActivity(
          `${enabled ? 'BẬT' : 'TẮT'} cấu hình "Cho phép Lãnh đạo duyệt trực tiếp cấp quỹ (bỏ qua bước kiểm tra)"`,
          'Cài đặt hệ thống'
        );
      }
    } catch {}
  };

  const [logSearchQuery, setLogSearchQuery] = useState('');
  const [logModuleFilter, setLogModuleFilter] = useState<ActivityModule>('all');
  const [logDateFrom, setLogDateFrom] = useState('');
  const [logDateTo, setLogDateTo] = useState('');
  const [selectedDetailLog, setSelectedDetailLog] = useState<any | null>(null);

  useEffect(() => {
    fetchLevelsFromCloud();
    if (canViewLogs) {
      fetchActivityLogs();
    }
    fetchUserAppSettingsFromCloud(user?.id)
      .then((res) => {
        setUserAppSettings(res);
        setLanguage(res.locale.language);
      })
      .catch(() => {});
    fetchCompanyAppSettingsFromCloud()
      .then((res) => {
        if (!res) return;
        setCompanyAppSettings((prev) => ({
          ...prev,
          ...res,
          projectTypes: Array.isArray(res.projectTypes) && res.projectTypes.length > 0 ? res.projectTypes : prev.projectTypes,
          expenseCategories: Array.isArray(res.expenseCategories) && res.expenseCategories.length > 0 ? res.expenseCategories : prev.expenseCategories,
        }));
        if (typeof res.allowDirectFundApproval === 'boolean') setAllowDirectFundApproval(res.allowDirectFundApproval);
        if (typeof res.allowDualCheckerReviewerRole === 'boolean') setAllowDualCheckerReviewerRole(res.allowDualCheckerReviewerRole);
        if (res.defaultAccountantId !== undefined) setDefaultAccountant(res.defaultAccountantId, res.defaultAccountantName);
      })
      .catch(() => {});
  }, [fetchLevelsFromCloud, canViewLogs, user?.id]);

  const handleUpdateUserAppSettings = async (next: UserAppSettings) => {
    setUserAppSettings(next);
    setLanguage(next.locale.language);
    setSavingUserSettings(true);
    setUserSettingsError(null);
    try {
      const saved = await saveUserAppSettingsToCloud(user?.id, user?.name || user?.username, next);
      setUserAppSettings(saved);
      triggerToast('Đã lưu và đồng bộ cài đặt cá nhân lên Cloud', 'success');
    } catch (err: any) {
      setUserSettingsError('Chưa đồng bộ được Cloud (đã lưu cục bộ)');
      triggerToast('Đã lưu cục bộ, nhưng lỗi đồng bộ Cloud', 'warning');
    } finally {
      setSavingUserSettings(false);
    }
  };

  const handleUpdateCompanyAppSettings = async (patch: Partial<CompanyAppSettings>, auditMsg?: string) => {
    const next: CompanyAppSettings = { ...companyAppSettings, ...patch };
    setCompanyAppSettings(next);
    if (patch.allowDirectFundApproval !== undefined) setAllowDirectFundApproval(patch.allowDirectFundApproval);
    if (patch.allowDualCheckerReviewerRole !== undefined) setAllowDualCheckerReviewerRole(patch.allowDualCheckerReviewerRole);
    if (patch.defaultAccountantId !== undefined) setDefaultAccountant(patch.defaultAccountantId, patch.defaultAccountantName);

    setSavingCompanySettings(true);
    setCompanySettingsError(null);
    try {
      const saved = await saveCompanyAppSettingsToCloud(next, user?.name || user?.username || 'Admin');
      setCompanyAppSettings(saved);
      if (auditMsg && logActivity) {
        logActivity(auditMsg, 'Cài đặt hệ thống');
      }
      triggerToast('Đã lưu cấu hình công ty lên Cloud', 'success');
    } catch (err: any) {
      setCompanySettingsError('Lỗi đồng bộ Cloud');
      triggerToast('Không thể đồng bộ cấu hình công ty lên Cloud', 'error');
    } finally {
      setSavingCompanySettings(false);
    }
  };

  useEffect(() => {
    setInputCompanyName(companyName || 'TITSMART');
    setInputCompanySlogan(companySlogan || 'Project Manager');
    setInputCompanyLogo(companyLogo || null);
    setInputCompanyHotline(companyHotline || '');
    setInputCompanyAddress(companyAddress || '');
    setInputCompanyEmail(companyEmail || '');
  }, [companyName, companySlogan, companyLogo, companyHotline, companyAddress, companyEmail]);

  const currentLevel = levels.find((l) => l.id === activeLevelId) || levels[0] || DEFAULT_ROLE_LEVELS[0];

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) {
      triggerToast('Chỉ Quản trị viên (Admin) mới có quyền đổi logo công ty!', 'warning');
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      triggerToast('Ảnh logo không được vượt quá 5MB!', 'warning');
      return;
    }

    try {
      const uploadRes = await uploadAttachment(file, 'company_branding');
      if (uploadRes && uploadRes.url) {
        setInputCompanyLogo(uploadRes.url);
        triggerToast('Tải ảnh logo lên đám mây thành công!', 'success');
      }
    } catch {
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        if (base64) setInputCompanyLogo(base64);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveBranding = async () => {
    if (!isAdmin) {
      triggerToast('Chỉ Quản trị viên mới có quyền cập nhật thông tin thương hiệu!', 'warning');
      return;
    }
    setSavingBranding(true);
    try {
      await saveBrandingToCloud({
        companyName: inputCompanyName.trim() || 'TITSMART',
        companySlogan: inputCompanySlogan.trim() || 'Project Manager',
        companyLogo: inputCompanyLogo,
        hotline: inputCompanyHotline.trim(),
        address: inputCompanyAddress.trim(),
        adminEmail: inputCompanyEmail.trim(),
        updatedBy: user?.username || 'Admin',
      });
      triggerToast('Đã lưu thông tin thương hiệu công ty thành công!', 'success');
    } catch (err: any) {
      triggerToast(`Lỗi khi lưu cài đặt: ${err?.message || err}`, 'error');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleStartCreateLevel = () => {
    setIsCreatingLevel(true);
    setIsEditingLevel(false);
    const nextNum = levels.length + 1;
    setFormLevelName(`Cấp ${nextNum} - `);
    setFormLevelDesc('');
    setFormLevelRole('');
    setFormLevelPerms([
      'VIEW_PROJECTS',
      'VIEW_TASKS', 'UPDATE_TASK_PROGRESS', 'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS',
      'VIEW_MATERIALS', 'UPDATE_MATERIAL_STATUS',
      'VIEW_USERS',
      'VIEW_PROJECT_DIAGRAM', 'VIEW_DOCUMENTS'
    ]);
  };

  const handleStartEditLevel = (lvl: CustomRoleLevel) => {
    setIsCreatingLevel(false);
    setIsEditingLevel(true);
    setFormLevelName(lvl.name);
    setFormLevelDesc(lvl.description || '');
    setFormLevelRole(lvl.defaultRoleName || '');
    setFormLevelPerms([...lvl.permissions]);
  };

  const handleSaveRoleLevel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formLevelName.trim()) return;

    setSavingLevel(true);
    try {
      if (isCreatingLevel) {
        const created = await addLevel({
          name: formLevelName.trim(),
          description: formLevelDesc.trim(),
          defaultRoleName: formLevelRole.trim(),
          permissions: formLevelPerms
        }, user?.username || 'Admin');
        setActiveLevelId(created.id);
        triggerToast(`Đã thêm mới "${created.name}" thành công!`, 'success');
      } else if (isEditingLevel && currentLevel) {
        await updateLevel(currentLevel.id, {
          name: formLevelName.trim(),
          description: formLevelDesc.trim(),
          defaultRoleName: formLevelRole.trim(),
          permissions: formLevelPerms
        }, user?.username || 'Admin');
        triggerToast(`Đã cập nhật cấp "${formLevelName.trim()}" thành công!`, 'success');
      }
      setIsCreatingLevel(false);
      setIsEditingLevel(false);
    } catch (err: any) {
      triggerToast(`Lỗi: ${err.message || err}`, 'error');
    } finally {
      setSavingLevel(false);
    }
  };

  const handleDeleteRoleLevel = async (lvl: CustomRoleLevel) => {
    if (lvl.isBuiltin) {
      triggerToast('Không thể xóa các cấp mặc định của hệ thống.', 'warning');
      return;
    }
    try {
      await deleteLevel(lvl.id, user?.username || 'Admin');
      setActiveLevelId(levels[0]?.id || 'level1');
      triggerToast(`Đã xóa "${lvl.name}"`, 'success');
    } catch (err: any) {
      triggerToast(`Lỗi: ${err.message || err}`, 'error');
    }
  };

  const handleTogglePushNotifications = async (enable: boolean) => {
    if (!enable) {
      setIsPushRegistered(false);
      localStorage.setItem('titsmart_push_enabled', 'false');
      triggerToast('Đã tắt nhận chuông điện thoại khi tắt app trên thiết bị này.', 'info');
      return;
    }

    setIsRegisteringPush(true);
    try {
      await requestSystemNotificationPermission();
      const ok = await registerWebDeviceToken(user?.id, user?.username);
      if (ok) {
        setIsPushRegistered(true);
        localStorage.setItem('titsmart_push_enabled', 'true');
        sendSystemNotification({
          title: 'Đã kích hoạt thông báo đẩy!',
          body: 'Điện thoại của bạn giờ đây sẽ nhận được chuông và thông báo ngay cả khi tắt ứng dụng.',
        });
        triggerToast('Đã kích hoạt chuông điện thoại khi tắt app thành công!', 'success');
      } else {
        triggerToast('Vui lòng cấp quyền thông báo trong Cài đặt của máy!', 'warning');
      }
    } catch {
      triggerToast('Lỗi khi kích hoạt thông báo đẩy!', 'error');
    } finally {
      setIsRegisteringPush(false);
    }
  };

  // Filtered activity logs
  const filteredLogs = useMemo(() => {
    return activityLogs.filter((log) => {
      if (isTechnicalSystemLog(log.action)) return false;
      if (logModuleFilter !== 'all' && getActivityModule(log.action) !== logModuleFilter) return false;

      const dateKey = parseDateKey(log.timestamp);
      if (logDateFrom && dateKey !== 'unknown' && dateKey < logDateFrom) return false;
      if (logDateTo && dateKey !== 'unknown' && dateKey > logDateTo) return false;

      if (logSearchQuery.trim()) {
        const query = logSearchQuery.toLowerCase();
        const actionMatch = (log.action || '').toLowerCase().includes(query);
        const userMatch = (log.user || '').toLowerCase().includes(query);
        const projectMatch = (log.project || '').toLowerCase().includes(query);
        if (!actionMatch && !userMatch && !projectMatch) return false;
      }
      return true;
    });
  }, [activityLogs, logModuleFilter, logDateFrom, logDateTo, logSearchQuery]);

  const activityLogsPagination = useTableDisplay(
    filteredLogs,
    `${logModuleFilter}|${logDateFrom}|${logDateTo}|${logSearchQuery}`,
    'settings-activity-logs'
  );

  const handleExportLogs = async () => {
    if (filteredLogs.length === 0) {
      triggerToast('Không có dữ liệu nhật ký để xuất!', 'warning');
      return;
    }
    const data = filteredLogs.map((log, idx) => ({
      'STT': idx + 1,
      'Thời gian': log.timestamp,
      'Nhân sự thực hiện': log.user || 'Hệ thống',
      'Dự án liên quan': log.project || 'Toàn hệ thống',
      'Hành động chi tiết': log.action || ''
    }));

    await exportToStyledExcel({
      fileName: `Nhat_ky_hoat_dong_${new Date().toISOString().split('T')[0]}.xlsx`,
      sheetName: 'NhatKy',
      title: 'BÁO CÁO NHẬT KÝ HOẠT ĐỘNG HỆ THỐNG',
      data
    });
  };

  return (
    <div className="flex flex-col flex-1 min-h-full bg-slate-50 relative overflow-hidden">
      {/* Top Header Bar synchronized pl-3 */}
      <section className="bg-white border-b border-slate-200 px-3 h-12 flex items-center gap-2 shadow-sm shrink-0">
        <MobileMenuTrigger />
        <h2 className="page-title text-base md:text-lg font-extrabold text-slate-900 border-l-4 border-[#002060] pl-2 uppercase tracking-wide shrink-0">
          CÀI ĐẶT VÀ CÁ NHÂN
        </h2>
        <span className="material-symbols-outlined text-slate-400 text-[13px] shrink-0 select-none">
          arrow_forward_ios
        </span>
        <span className="text-sm md:text-base font-bold text-slate-700 truncate">
          {activeTab === 'account'
            ? personalTab === 'overview'
              ? 'Tổng quan cá nhân'
              : personalTab === 'profile'
              ? 'Tài khoản'
              : personalTab === 'attendance'
              ? 'Chấm công cá nhân'
              : personalTab === 'leave'
              ? 'Nghỉ phép cá nhân'
              : personalTab === 'contract'
              ? 'Hợp đồng của tôi'
              : personalTab === 'projects'
              ? 'Dự án đang tham gia'
              : personalTab === 'payroll'
              ? 'Bảng lương cá nhân'
              : 'Nhật ký cá nhân'
            : APP_SETTINGS_TITLES[activeTab as AppSettingsTab] || 'Cài đặt ứng dụng'}
        </span>
      </section>

      {/* MOBILE GROUPED SETTINGS TABLE (iOS / Material3 Settings Pane) */}
      <div className="md:hidden flex-1 overflow-y-auto bg-slate-100 p-3 space-y-4 pb-20 custom-scrollbar">

        {/* SECTION: TÀI KHOẢN */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider px-3">TÀI KHOẢN</div>
          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 shadow-2xs overflow-hidden">
            {/* Avatar + Tên + Chức vụ (tap -> Edit Profile) */}
            <div
              onClick={() => navigate('/account')}
              className="p-3.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-12 h-12 rounded-2xl bg-[#002060] text-white font-bold text-base flex items-center justify-center uppercase shrink-0 border border-slate-200 shadow-2xs overflow-hidden">
                  {(currentEngineer?.avatar || user?.avatar) ? (
                    <img src={currentEngineer?.avatar || user?.avatar} alt="" className="w-full h-full object-cover" />
                  ) : (
                    (currentEngineer?.name || user?.name) ? (currentEngineer?.name || user?.name)!.charAt(0) : 'U'
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-sm font-extrabold text-slate-900 truncate leading-snug">
                    {currentEngineer?.name || user?.name || 'Kỹ sư công trình'}
                  </h4>
                  <p className="text-xs text-slate-500 font-medium truncate">
                    {currentEngineer?.title || currentEngineer?.role || user?.title || user?.role || 'Nhân sự TITSMART'}
                  </p>
                </div>
              </div>
              <span className="material-symbols-outlined text-slate-400 text-lg shrink-0">chevron_right</span>
            </div>

            {/* Đổi mật khẩu */}
            <div
              onClick={() => setIsChangePasswordOpen(true)}
              className="p-3.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 text-xs font-bold text-slate-800">
                <span className="material-symbols-outlined text-primary text-lg">lock_reset</span>
                <span>Đổi mật khẩu</span>
              </div>
              <span className="material-symbols-outlined text-slate-400 text-lg">chevron_right</span>
            </div>

            {/* Đăng xuất */}
            <div
              onClick={() => setIsConfirmLogoutOpen(true)}
              className="p-3.5 flex items-center justify-between gap-3 active:bg-rose-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 text-xs font-bold text-rose-600">
                <span className="material-symbols-outlined text-lg">logout</span>
                <span>Đăng xuất khỏi thiết bị</span>
              </div>
              <span className="material-symbols-outlined text-rose-400 text-lg">chevron_right</span>
            </div>
          </div>
        </div>

        {/* SECTION: HIỂN THỊ */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider px-3">HIỂN THỊ</div>
          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 shadow-2xs overflow-hidden text-xs font-bold text-slate-800">
            {/* Chế độ tối (Dark Mode) toggle */}
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-indigo-600 text-lg">dark_mode</span>
                <span>Chế độ tối (Dark Mode)</span>
              </div>
              <input
                type="checkbox"
                checked={isDarkMode}
                onChange={(e) => {
                  const val = e.target.checked;
                  setIsDarkMode(val);
                  if (val) document.documentElement.classList.add('dark');
                  else document.documentElement.classList.remove('dark');
                  localStorage.setItem('titsmart_dark_mode', val ? 'true' : 'false');
                  triggerToast(val ? 'Đã bật giao diện Tối!' : 'Đã chuyển về giao diện Sáng!', 'info');
                }}
                className="w-5 h-5 rounded accent-primary cursor-pointer"
              />
            </div>

            {/* Ngôn ngữ */}
            <div
              onClick={() => setShowLanguageModal(true)}
              className="p-3.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-blue-600 text-lg">language</span>
                <span>Ngôn ngữ</span>
              </div>
              <span className="text-xs font-bold text-primary flex items-center gap-1">
                <span>{language === 'vi' ? 'Tiếng Việt' : 'English'}</span>
                <span className="material-symbols-outlined text-slate-400 text-base">chevron_right</span>
              </span>
            </div>

            {/* Kích thước chữ */}
            <div
              onClick={() => setShowFontSizeModal(true)}
              className="p-3.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-teal-600 text-lg">format_size</span>
                <span>Kích thước chữ</span>
              </div>
              <span className="text-xs font-bold text-slate-500 flex items-center gap-1">
                <span>{fontSize === 'small' ? 'Nhỏ' : fontSize === 'large' ? 'Lớn' : 'Vừa (Chuẩn)'}</span>
                <span className="material-symbols-outlined text-slate-400 text-base">chevron_right</span>
              </span>
            </div>
          </div>
        </div>

        {/* SECTION: THÔNG BÁO */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider px-3">THÔNG BÁO</div>
          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 shadow-2xs overflow-hidden text-xs font-bold text-slate-800">
            {/* Thông báo đẩy */}
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-amber-600 text-lg">notifications_active</span>
                <span>Thông báo đẩy (Push Notifications)</span>
              </div>
              <input
                type="checkbox"
                checked={pushNotif}
                onChange={(e) => {
                  setPushNotif(e.target.checked);
                  handleTogglePushNotifications(e.target.checked);
                }}
                className="w-5 h-5 rounded accent-primary cursor-pointer"
              />
            </div>

            {/* Nhắc nhở chấm công */}
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-emerald-600 text-lg">alarm</span>
                <span>Nhắc nhở chấm công tự động</span>
              </div>
              <input
                type="checkbox"
                checked={attendanceReminder}
                onChange={(e) => {
                  setAttendanceReminder(e.target.checked);
                  triggerToast(e.target.checked ? 'Đã bật Nhắc nhở chấm công!' : 'Đã tắt Nhắc nhở chấm công!', 'info');
                }}
                className="w-5 h-5 rounded accent-primary cursor-pointer"
              />
            </div>

            {/* Việc mới được giao */}
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-blue-600 text-lg">task</span>
                <span>Thông báo công việc mới</span>
              </div>
              <input
                type="checkbox"
                checked={taskNotif}
                onChange={(e) => {
                  setTaskNotif(e.target.checked);
                  triggerToast(e.target.checked ? 'Đã bật Thông báo việc mới!' : 'Đã tắt Thông báo việc mới!', 'info');
                }}
                className="w-5 h-5 rounded accent-primary cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* SECTION: DỮ LIỆU & BỘ NHỚ */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider px-3">DỮ LIỆU & BỘ NHỚ</div>
          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 shadow-2xs overflow-hidden text-xs font-bold text-slate-800">
            {/* Làm mới dữ liệu */}
            <div
              onClick={() => {
                const st = useRealtimeStore.getState();
                Promise.all([st.fetchProjects(), st.fetchTasks(), st.fetchMaterials(), st.fetchEngineers(), st.fetchActivityLogs()]).catch(() => {});
                triggerToast('Đã làm mới dữ liệu đám mây thành công!', 'success');
              }}
              className="p-3.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-primary text-lg">sync</span>
                <span>Làm mới toàn bộ dữ liệu</span>
              </div>
              <span className="material-symbols-outlined text-slate-400 text-lg">refresh</span>
            </div>

            {/* Xóa cache */}
            <div
              onClick={handleClearCache}
              className="p-3.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-slate-500 text-lg">cleaning_services</span>
                <span>Xóa bộ nhớ đệm (Cache)</span>
              </div>
              <span className="text-xs font-mono text-slate-400">{cacheSize}</span>
            </div>

            {/* Phiên bản */}
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-slate-400 text-lg">info</span>
                <span>Phiên bản ứng dụng</span>
              </div>
              <span className="text-xs font-mono font-bold text-primary">v3.9.31</span>
            </div>
          </div>
        </div>

        {/* SECTION: HỖ TRỢ */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider px-3">HỖ TRỢ</div>
          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 shadow-2xs overflow-hidden text-xs font-bold text-slate-800">
            {/* Hướng dẫn sử dụng */}
            <div
              onClick={() => alert('Đang mở Hướng dẫn sử dụng hệ thống TITSMART')}
              className="p-3.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-blue-600 text-lg">help</span>
                <span>Hướng dẫn sử dụng</span>
              </div>
              <span className="material-symbols-outlined text-slate-400 text-lg">chevron_right</span>
            </div>

            {/* Báo lỗi */}
            <div
              onClick={() => alert('Gửi phản hồi báo lỗi tới kỹ thuật viên')}
              className="p-3.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 text-rose-600">
                <span className="material-symbols-outlined text-lg">bug_report</span>
                <span>Báo lỗi kỹ thuật</span>
              </div>
              <span className="material-symbols-outlined text-rose-400 text-lg">chevron_right</span>
            </div>
          </div>
        </div>

      </div>

      {/* Main Settings Layout (Desktop 2-Pane View) */}
      <div className="hidden md:flex flex-1 overflow-hidden">
        {/* Left Settings Sidebar */}
        <aside className="w-52 md:w-56 bg-white border-r border-slate-200 p-2 flex flex-col justify-between shrink-0 overflow-y-auto custom-scrollbar">
          <div className="space-y-2">
            {/* Cá nhân */}
            <div>
              <nav className="space-y-0.5">
                <button type="button" onClick={() => { const wasOverview = activeTab === 'account' && personalTab === 'overview'; setActiveTab('account'); setPersonalTab('overview'); setIsPersonalMenuOpen(open => wasOverview ? !open : true); }} className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-none text-xs font-bold transition-colors text-left cursor-pointer ${activeTab === 'account' && personalTab === 'overview' ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
                  <span className="flex items-center gap-2 whitespace-nowrap"><span className="material-symbols-outlined text-[18px]">person</span><span>Cá nhân</span></span>
                </button>
                {isPersonalMenuOpen && <div className="ml-2 border-l border-slate-200 pl-1 space-y-0.5">
                  {([
                    ['overview', 'Tổng quan', 'dashboard'],
                    ['profile', 'Tài khoản', 'account_circle'], ['attendance', 'Chấm công', 'fingerprint'], ['leave', 'Nghỉ phép', 'event_busy'],
                    ['contract', 'Hợp đồng', 'description'], ['projects', 'Dự án', 'folder_open'],
                    ['payroll', 'Bảng lương', 'payments'], ['journal', 'Nhật ký cá nhân', 'history'],
                  ] as const).map(([key, label, icon], idx) => (
                    <React.Fragment key={key}>
                      {idx === 1 && <div className="my-1 border-t border-slate-200" />}
                      <button
                        type="button"
                        onClick={() => { setActiveTab('account'); setPersonalTab(key); setIsPersonalMenuOpen(true); }}
                        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-none text-xs text-left border-l-[3px] transition-colors cursor-pointer ${
                          activeTab === 'account' && personalTab === key
                            ? 'border-l-[#002060] bg-blue-50/70 text-[#002060] font-semibold'
                            : 'border-l-transparent bg-transparent text-slate-600 hover:bg-slate-100/70 hover:text-slate-900 font-medium'
                        }`}
                      >
                        <span className={`material-symbols-outlined text-[16px] ${activeTab === 'account' && personalTab === key ? 'text-[#002060]' : 'text-slate-400'}`}>{icon}</span>
                        <span className="truncate">{label}</span>
                      </button>
                    </React.Fragment>
                  ))}
                </div>}

                {/* Cài đặt ứng dụng */}
                <button
                  type="button"
                  onClick={() => setIsAppSettingsMenuOpen(open => !open)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-none text-xs font-bold transition-colors text-left cursor-pointer ${
                    activeTab !== 'account'
                      ? 'bg-slate-100 text-slate-900'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2 whitespace-nowrap"><span className="material-symbols-outlined text-[18px]">tune</span><span>Cài đặt ứng dụng</span></span>
                  <span className="material-symbols-outlined text-[16px] text-slate-400">{isAppSettingsMenuOpen ? 'expand_less' : 'expand_more'}</span>
                </button>
                {isAppSettingsMenuOpen && (
                  <div className="ml-2 border-l border-slate-200 pl-1 space-y-0.5">
                    {([
                      { key: 'app_display', label: 'Giao diện & hiển thị', icon: 'palette', visible: true, group: 1 },
                      { key: 'app_notifications', label: 'Thông báo', icon: 'notifications', visible: true, group: 1 },
                      { key: 'app_locale', label: 'Ngôn ngữ, ngày giờ & đơn vị', icon: 'language', visible: true, group: 1 },
                      { key: 'app_security', label: 'Thiết bị & bảo mật', icon: 'security', visible: true, group: 1 },
                      { key: 'app_company', label: 'Thông tin công ty', icon: 'domain', visible: canEditCompany, group: 2 },
                      { key: 'app_org_roles', label: 'Phòng ban, chức danh & cấp bậc', icon: 'groups', visible: canViewOrg, group: 2 },
                      { key: 'app_permissions', label: 'Vai trò & phân quyền', icon: 'admin_panel_settings', visible: canManageRoles, group: 2 },
                      { key: 'app_approvals', label: 'Quy trình phê duyệt', icon: 'approval', visible: canManageApprovals, group: 2 },
                      { key: 'app_attendance', label: 'Chấm công & nghỉ phép', icon: 'fingerprint', visible: canAccessAttendance, group: 2 },
                      { key: 'app_finance', label: 'Tài chính, quỹ & thanh toán', icon: 'account_balance_wallet', visible: canAccessFinance, group: 2 },
                      { key: 'app_inventory', label: 'Kho & vật tư', icon: 'inventory_2', visible: canAccessInventory, group: 2 },
                      { key: 'app_documents', label: 'Hồ sơ & lưu trữ', icon: 'folder_open', visible: canAccessDocuments, group: 2 },
                      { key: 'app_projects', label: 'Dự án & công việc', icon: 'assignment', visible: canAccessProjects, group: 2 },
                      { key: 'app_sync', label: 'Đồng bộ dữ liệu', icon: 'cloud_sync', visible: canAccessSystemAdmin, group: 3 },
                      { key: 'app_integrations', label: 'Tích hợp', icon: 'extension', visible: canAccessSystemAdmin, group: 3 },
                      { key: 'app_backup', label: 'Sao lưu / xuất dữ liệu', icon: 'download', visible: canExportData, group: 3 },
                      { key: 'app_audit', label: 'Nhật ký bảo mật & audit', icon: 'history', visible: canViewLogs, group: 3 },
                    ] as const)
                      .filter((item) => item.visible)
                      .map((item, idx, arr) => {
                        const prev = arr[idx - 1];
                        const showDivider = prev && prev.group !== item.group;
                        const isActive = activeTab === item.key;
                        return (
                          <React.Fragment key={item.key}>
                            {showDivider && <div className="my-1 border-t border-slate-200" />}
                            <button
                              type="button"
                              onClick={() => setActiveTab(item.key)}
                              className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-none text-xs text-left border-l-[3px] transition-colors cursor-pointer ${
                                isActive
                                  ? 'border-l-[#002060] bg-blue-50/70 text-[#002060] font-semibold'
                                  : 'border-l-transparent bg-transparent text-slate-600 hover:bg-slate-100/70 hover:text-slate-900 font-medium'
                              }`}
                            >
                              <span className={`material-symbols-outlined text-[16px] shrink-0 ${isActive ? 'text-[#002060]' : 'text-slate-400'}`}>{item.icon}</span>
                              <span className="truncate">{item.label}</span>
                            </button>
                          </React.Fragment>
                        );
                      })}
                  </div>
                )}
              </nav>
            </div>
          </div>

          <div className="p-2.5 bg-slate-50 rounded border border-slate-200 text-[11px] text-slate-500 mt-3">
            <div className="font-bold text-slate-700 truncate">{companyName}</div>
            <div className="text-[10px] text-slate-400 truncate">{companySlogan}</div>
            <div className="mt-0.5 font-mono text-[10px] text-[#002060]">v{import.meta.env.VITE_APP_VERSION || '3.9.175'}</div>
          </div>
        </aside>

        {/* Right Settings Body */}
        <main className="flex-1 bg-white overflow-y-auto p-0 custom-scrollbar">
          <div className="w-full space-y-0">

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleLogoUpload}
              className="hidden"
            />
            {(activeTab === 'app_display' || activeTab === 'app_notifications' || activeTab === 'app_locale' || activeTab === 'app_security') && (
              <AppSettingsPersonalTabs
                activeKey={activeTab}
                user={user}
                activityLogs={activityLogs}
                userSettings={userAppSettings}
                savingUserSettings={savingUserSettings}
                userSettingsError={userSettingsError}
                onUpdateUserSettings={handleUpdateUserAppSettings}
                fontSize={fontSize}
                onChangeFontSize={handleSelectFontSize}
                isPushRegistered={isPushRegistered}
                isRegisteringPush={isRegisteringPush}
                onTogglePush={handleTogglePushNotifications}
                onOpenChangePassword={() => setIsChangePasswordOpen(true)}
                onLogout={() => setIsConfirmLogoutOpen(true)}
                triggerToast={triggerToast}
              />
            )}

            {(activeTab === 'app_company' || activeTab === 'app_org_roles' || activeTab === 'app_permissions' || activeTab === 'app_approvals') && (
              <AppSettingsCompanyTabs
                activeKey={activeTab}
                canEditCompany={canEditCompany}
                canViewOrg={canViewOrg}
                canManageRoles={canManageRoles}
                canManageApprovals={canManageApprovals}
                companyName={companyName}
                inputCompanyName={inputCompanyName}
                setInputCompanyName={setInputCompanyName}
                inputCompanySlogan={inputCompanySlogan}
                setInputCompanySlogan={setInputCompanySlogan}
                inputCompanyHotline={inputCompanyHotline}
                setInputCompanyHotline={setInputCompanyHotline}
                inputCompanyEmail={inputCompanyEmail}
                setInputCompanyEmail={setInputCompanyEmail}
                inputCompanyAddress={inputCompanyAddress}
                setInputCompanyAddress={setInputCompanyAddress}
                inputCompanyLogo={inputCompanyLogo}
                onResetLogo={() => {
                  if (inputCompanyLogo) deleteStorageFiles([inputCompanyLogo]);
                  setInputCompanyLogo(null);
                  triggerToast('Đã khôi phục logo mặc định!', 'info');
                }}
                onTriggerLogoUpload={() => fileInputRef.current?.click()}
                savingBranding={savingBranding}
                onSaveBranding={handleSaveBranding}
                engineers={engineers}
                levels={levels}
                activeLevelId={activeLevelId}
                setActiveLevelId={setActiveLevelId}
                isEditingLevel={isEditingLevel}
                isCreatingLevel={isCreatingLevel}
                onStartCreateLevel={handleStartCreateLevel}
                onStartEditLevel={handleStartEditLevel}
                onCancelEditLevel={() => {
                  setIsCreatingLevel(false);
                  setIsEditingLevel(false);
                }}
                onDeleteLevel={handleDeleteRoleLevel}
                formLevelName={formLevelName}
                setFormLevelName={setFormLevelName}
                formLevelDesc={formLevelDesc}
                setFormLevelDesc={setFormLevelDesc}
                formLevelRole={formLevelRole}
                setFormLevelRole={setFormLevelRole}
                formLevelPerms={formLevelPerms}
                setFormLevelPerms={setFormLevelPerms}
                savingLevel={savingLevel}
                onSaveRoleLevel={handleSaveRoleLevel}
                permissionGroups={ALL_PERMISSION_GROUPS}
                companySettings={companyAppSettings}
                savingCompanySettings={savingCompanySettings}
                companySettingsError={companySettingsError}
                onUpdateCompanySettings={handleUpdateCompanyAppSettings}
                activityLogs={activityLogs}
              />
            )}

            {(activeTab === 'app_attendance' || activeTab === 'app_finance' || activeTab === 'app_inventory' || activeTab === 'app_documents' || activeTab === 'app_projects') && (
              <AppSettingsDomainTabs
                activeKey={activeTab}
                user={user}
                canAccessAttendance={canAccessAttendance}
                canAccessFinance={canAccessFinance}
                canAccessInventory={canAccessInventory}
                canAccessDocuments={canAccessDocuments}
                canAccessProjects={canAccessProjects}
                canEditCompanyConfig={canEditCompany}
                companySettings={companyAppSettings}
                savingCompanySettings={savingCompanySettings}
                companySettingsError={companySettingsError}
                onUpdateCompanySettings={handleUpdateCompanyAppSettings}
                projects={projects}
                tasks={tasks}
                materials={materials}
                inventoryTransactions={inventoryTransactions}
                documents={documents}
                triggerToast={triggerToast}
              />
            )}

            {(activeTab === 'app_sync' || activeTab === 'app_integrations' || activeTab === 'app_backup' || activeTab === 'app_audit') && (
              <AppSettingsSystemTabs
                activeKey={activeTab}
                canAccessSystemAdmin={canAccessSystemAdmin}
                canExportData={canExportData}
                canViewAudit={canViewLogs}
                isPushRegistered={isPushRegistered}
                projects={projects}
                tasks={tasks}
                materials={materials}
                engineers={engineers}
                activityLogs={activityLogs}
                filteredLogs={filteredLogs}
                auditPagination={activityLogsPagination}
                logSearchQuery={logSearchQuery}
                setLogSearchQuery={setLogSearchQuery}
                logModuleFilter={logModuleFilter}
                setLogModuleFilter={setLogModuleFilter}
                logDateFrom={logDateFrom}
                setLogDateFrom={setLogDateFrom}
                logDateTo={logDateTo}
                setLogDateTo={setLogDateTo}
                onExportLogs={handleExportLogs}
                triggerToast={triggerToast}
              />
            )}

            {/* TAB 6: TÀI KHOẢN & MẬT KHẨU */}
            {activeTab === 'account' && (
              <div className="space-y-0 animate-in fade-in duration-150">
                {personalTab === 'overview' && (
                  <PersonalOverviewTab
                    user={user}
                    currentEngineer={currentEngineer}
                    personalAttendance={personalAttendance}
                    personalLeaves={personalLeaves}
                    personalAdjustments={personalAdjustments}
                    personalPayroll={personalPayroll}
                    personalTasks={personalTasks}
                    personalProjects={personalProjects}
                    activityLogs={activityLogs}
                    isLoading={personalDataLoading}
                    error={personalDataError}
                    onRetry={loadPersonalData}
                    onSelectPersonalTab={(tab) => setPersonalTab(tab)}
                    onSelectSettingsTab={(tab) => setActiveTab(tab)}
                    onEditProfile={() => {
                      setPersonalTab('profile');
                      setIsEditingProfile(true);
                    }}
                    onChangePassword={() => setIsChangePasswordOpen(true)}
                    onLogout={() => setIsConfirmLogoutOpen(true)}
                  />
                )}

                {personalTab === 'profile' && <div className="bg-white border-b border-slate-200 p-3 space-y-3">
                  <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
                    <div className="w-12 h-12 rounded bg-slate-100 text-[#002060] flex items-center justify-center font-bold text-xl border border-slate-200 overflow-hidden shrink-0">
                      {currentEngineer?.avatar ? <img src={currentEngineer.avatar} alt="Ảnh người dùng" className="w-full h-full object-cover" /> : (user?.name ? user.name.charAt(0).toUpperCase() : 'A')}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{user?.name || user?.username}</h3>
                      <p className="text-xs text-slate-500">Tên đăng nhập: <strong className="font-mono text-slate-700">{user?.username}</strong></p>
                      <span className="inline-block mt-1 px-2 py-0.5 text-[10px] font-bold bg-blue-50 text-[#002060] border border-blue-200">
                        {user?.role === 'admin' ? 'Quản trị viên (Admin)' : (user?.title || user?.role || 'Nhân viên')}
                      </span>
                    </div>
                  </div>

                  {isEditingProfile && <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-b border-slate-200 pb-3">
                    {([
                      ['name', 'Họ tên', 'text'], ['email', 'Email', 'email'], ['phone', 'Số điện thoại', 'tel'],
                      ['joinDate', 'Ngày vào công ty', 'date'], ['address', 'Địa chỉ', 'text'], ['identityNumber', 'Số CCCD', 'text'],
                      ['emergencyContactName', 'Liên hệ khẩn cấp', 'text'], ['emergencyPhone', 'SĐT khẩn cấp', 'tel'],
                    ] as const).map(([key, label, type]) => (
                      <label key={key} className="block">
                        <span className="mb-1 block text-[10px] font-bold uppercase text-slate-400">{label}</span>
                        <input type={type} value={profileDraft[key]} onChange={e => setProfileDraft(prev => ({ ...prev, [key]: e.target.value }))} className="w-full border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-[#002060]" />
                      </label>
                    ))}
                    <div className="md:col-span-2 flex justify-end gap-2 pt-1">
                      <button type="button" onClick={() => setIsEditingProfile(false)} disabled={isSavingProfile} className="border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer">Hủy</button>
                      <button type="button" onClick={handleSaveProfile} disabled={isSavingProfile} className="bg-[#002060] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50 cursor-pointer">{isSavingProfile ? 'Đang lưu...' : 'Lưu thay đổi'}</button>
                    </div>
                  </div>}

                  {!isEditingProfile && <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 divide-y divide-slate-100 border-b border-slate-200 pb-2 text-xs">
                    {[
                      ['Email', user?.email || currentEngineer?.email],
                      ['Số điện thoại', user?.phone || currentEngineer?.phone],
                      ['Ngày vào công ty', currentEngineer?.joinDate],
                      ['Địa chỉ', currentEngineer?.address],
                      ['Số CCCD', currentEngineer?.identityNumber],
                      ['Liên hệ khẩn cấp', currentEngineer?.emergencyContactName],
                      ['SĐT khẩn cấp', currentEngineer?.emergencyPhone],
                    ].map(([label, value]) => (
                      <div key={label} className="py-2 flex items-center justify-between gap-3">
                        <span className="text-slate-500">{label}</span>
                        <span className={`font-semibold break-words text-right ${value ? 'text-slate-800' : 'text-amber-700'}`}>{value || 'Chưa cập nhật'}</span>
                      </div>
                    ))}
                  </div>}
                  {!isEditingProfile && <div className="flex justify-end gap-2 pt-1">
                    <div className="relative min-w-52">
                      <button type="button" onClick={() => setIsAccountActionMenuOpen(open => !open)} className="flex w-full items-center justify-between border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer">
                        <span>Thao tác tài khoản</span><span className="material-symbols-outlined text-base text-slate-500">{isAccountActionMenuOpen ? 'expand_less' : 'expand_more'}</span>
                      </button>
                      {isAccountActionMenuOpen && <div className="absolute right-0 z-30 mt-1 w-full overflow-hidden border border-slate-200 bg-white p-1 shadow-md">
                        <button type="button" onClick={() => { setIsEditingProfile(true); setIsAccountActionMenuOpen(false); }} className="block w-full px-2.5 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer">Chỉnh sửa thông tin</button>
                        <button type="button" onClick={() => { setIsChangePasswordOpen(true); setIsAccountActionMenuOpen(false); }} className="block w-full px-2.5 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer">Đổi mật khẩu</button>
                        <button type="button" onClick={() => { setIsConfirmLogoutOpen(true); setIsAccountActionMenuOpen(false); }} className="block w-full px-2.5 py-1.5 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer">Đăng xuất</button>
                      </div>}
                    </div>
                  </div>}

                </div>}

                {personalTab === 'attendance' && (
                  <PersonalAttendanceSubTab
                    logs={personalAttendance}
                    loading={personalDataLoading}
                    error={personalDataError}
                    onRetry={loadPersonalData}
                  />
                )}

                {personalTab === 'leave' && (
                  <PersonalLeaveSubTab
                    leaves={personalLeaves}
                    currentEngineer={currentEngineer}
                    loading={personalDataLoading}
                    error={personalDataError}
                    onRetry={loadPersonalData}
                  />
                )}

                {personalTab === 'contract' && (
                  <div className="bg-white border border-slate-200 p-6 text-center text-xs text-slate-500">
                    Chưa có hợp đồng được ghi nhận (Hệ thống chưa có bảng dữ liệu hợp đồng lao động).
                  </div>
                )}

                {personalTab === 'projects' && (
                  <PersonalProjectsSubTab
                    projects={personalProjects}
                    tasks={personalTasks}
                    user={user}
                  />
                )}

                {personalTab === 'payroll' && (
                  <PersonalPayrollSubTab
                    payrolls={personalPayroll}
                    loading={personalDataLoading}
                    error={personalDataError}
                    onRetry={loadPersonalData}
                  />
                )}

                {personalTab === 'journal' && (
                  <PersonalJournalSubTab logs={activityLogs} user={user} />
                )}
              </div>
            )}

          </div>
        </main>
      </div>

      {/* Log Detail Modal */}
      {selectedDetailLog && (
        <Modal
          isOpen={Boolean(selectedDetailLog)}
          onClose={() => setSelectedDetailLog(null)}
          title="Chi tiết thao tác nhật ký"
          size="md"
        >
          <div className="p-4 space-y-3">
            <div>
              <span className="text-xs font-bold text-slate-500 uppercase block mb-1">Hành động:</span>
              <div className="text-sm font-semibold text-slate-800 bg-slate-50 p-3 rounded-xl border border-slate-200">
                {selectedDetailLog.action}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-slate-400 font-bold block mb-0.5">Nhân sự:</span>
                <span className="font-bold text-slate-800">{selectedDetailLog.user || 'Hệ thống'}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-slate-400 font-bold block mb-0.5">Dự án:</span>
                <span className="font-bold text-primary">{selectedDetailLog.project || 'Toàn hệ thống'}</span>
              </div>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
              <span className="text-slate-400 font-bold block mb-0.5">Thời gian:</span>
              <span className="font-mono text-slate-700">{selectedDetailLog.timestamp}</span>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedDetailLog(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Change Password Modal */}
      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        onClose={() => setIsChangePasswordOpen(false)}
        onSuccess={() => triggerToast('Đổi mật khẩu tài khoản thành công!', 'success')}
      />

      {/* Confirm Logout Modal */}
      <Modal
        isOpen={isConfirmLogoutOpen}
        onClose={() => setIsConfirmLogoutOpen(false)}
        title="Xác nhận đăng xuất"
        icon="logout"
        size="md"
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-xl">warning</span>
            </div>
            <div>
              <p className="text-sm font-bold text-slate-800">Bạn có chắc chắn muốn đăng xuất?</p>
              <p className="text-xs text-slate-500 mt-0.5">Phiên làm việc hiện tại của bạn sẽ kết thúc.</p>
            </div>
          </div>
          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsConfirmLogoutOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white transition-colors shadow-2xs cursor-pointer flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-sm">logout</span>
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* LANGUAGE SELECTOR MODAL */}
      {showLanguageModal && (
        <Modal
          isOpen={showLanguageModal}
          onClose={() => setShowLanguageModal(false)}
          title="Chọn ngôn ngữ hiển thị"
          icon="language"
          size="sm"
        >
          <div className="p-4 space-y-2">
            {[
              { code: 'vi', name: 'Tiếng Việt (Mặc định)', flag: '🇻🇳' },
              { code: 'en', name: 'English (Mỹ / Quốc tế)', flag: '🇺🇸' },
            ].map((item) => (
              <div
                key={item.code}
                onClick={() => handleSelectLanguage(item.code as any)}
                className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  language === item.code
                    ? 'bg-blue-50/80 border-primary text-primary font-bold shadow-2xs'
                    : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="text-xl">{item.flag}</span>
                  <span className="text-xs">{item.name}</span>
                </div>
                {language === item.code && (
                  <span className="material-symbols-outlined text-primary text-base font-bold">check</span>
                )}
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* FONT SIZE SELECTOR MODAL */}
      {showFontSizeModal && (
        <Modal
          isOpen={showFontSizeModal}
          onClose={() => setShowFontSizeModal(false)}
          title="Chọn kích thước chữ"
          icon="format_size"
          size="sm"
        >
          <div className="p-4 space-y-2">
            {[
              { key: 'small', label: 'Nhỏ', desc: 'Hiển thị nhiều thông tin hơn' },
              { key: 'medium', label: 'Vừa (Chuẩn)', desc: 'Mặc định cân bằng của TITSmart' },
              { key: 'large', label: 'Lớn', desc: 'Dễ đọc, chữ to rõ nét' },
            ].map((item) => (
              <div
                key={item.key}
                onClick={() => handleSelectFontSize(item.key as any)}
                className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  fontSize === item.key
                    ? 'bg-teal-50/80 border-teal-600 text-teal-800 font-bold shadow-2xs'
                    : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold'
                }`}
              >
                <div>
                  <div className="text-xs font-bold">{item.label}</div>
                  <div className="text-[10.5px] text-slate-400 font-normal">{item.desc}</div>
                </div>
                {fontSize === item.key && (
                  <span className="material-symbols-outlined text-teal-600 text-base font-bold">check</span>
                )}
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Toast */}
      <Toast
        show={toastState.show}
        message={toastState.message}
        type={toastState.type}
        onClose={() => setToastState((prev) => ({ ...prev, show: false }))}
      />
    </div>
  );
};
export default SettingsPage;
