import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Camera, ChevronDown, KeyRound, Lock, LogOut, Pencil, Trash2 } from 'lucide-react';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useAuthStore, isSystemAdmin, isDirector, hasPermission } from '../services/authStore';
import { MAX_COMPANY_NAME_LEN, MAX_COMPANY_SLOGAN_LEN, useUIStore } from '../services/uiStore';
import { useRoleLevelStore, CustomRoleLevel, DEFAULT_ROLE_LEVELS } from '../services/roleLevelStore';
import { useRealtimeStore } from '../services/realtimeStore';
import { deleteStorageFiles, uploadAttachment } from '../utils/fileUploadHelper';
import { translateDbError } from '../utils/formValidation';
import { Permission } from '../types';
import { ChangePasswordModal } from '../components/common/ChangePasswordModal';
import { showToast } from '../services/toastStore';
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
  // Các tab Quản trị hệ thống chỉ hiển thị cho System Admin hoặc Company Admin; Người dùng cuối chỉ thấy Cá nhân + Tùy chọn cá nhân
  const isSysAdmin = isSystemAdmin(user);
  const isCompanyAdmin = user?.companyRole === 'company_admin' || isSysAdmin;
  const canEditCompany = isCompanyAdmin;
  const canManageRoles = isCompanyAdmin;
  const canManageApprovals = isCompanyAdmin;
  const canViewOrg = isCompanyAdmin;
  const canAccessAttendance = isCompanyAdmin;
  const canAccessFinance = isCompanyAdmin;
  const canAccessInventory = isCompanyAdmin;
  const canAccessDocuments = isCompanyAdmin;
  const canAccessProjects = isCompanyAdmin;
  const canAccessSystemAdmin = isCompanyAdmin;
  const canExportData = isCompanyAdmin;
  const isAdmin = isCompanyAdmin;
  const canViewLogs = isCompanyAdmin;

  const location = useLocation();
  const resolveTabFromSearch = (search: string): SettingsTab => {
    const requestedTab = new URLSearchParams(search).get('tab');
    if (!requestedTab) return 'account';
    if (requestedTab in LEGACY_TAB_MAP) return LEGACY_TAB_MAP[requestedTab];
    if (requestedTab in APP_SETTINGS_TITLES || requestedTab === 'account') return requestedTab as SettingsTab;
    return 'account';
  };

  const [activeTab, setActiveTabState] = useState<SettingsTab>(() => resolveTabFromSearch(location.search));

  useEffect(() => {
    const requestedTab = new URLSearchParams(location.search).get('tab');
    if (!requestedTab) return;
    setActiveTabState(resolveTabFromSearch(location.search));
  }, [location.search]);

  const setActiveTab = (next: SettingsTab | string) => {
    if (next in LEGACY_TAB_MAP) {
      setActiveTabState(LEGACY_TAB_MAP[next]);
    } else if (next in APP_SETTINGS_TITLES || next === 'account') {
      setActiveTabState(next as SettingsTab);
    }
  };
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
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
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' | 'error' = 'success') => {
    showToast(message, type);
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
    appThemeMode,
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
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const isAdminOrHr = Boolean(
    isSystemAdmin(user) || hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'EDIT_USERS')
  );
  const [profileDraft, setProfileDraft] = useState({
    name: '', avatar: '', email: '', phone: '', joinDate: '', address: '', identityNumber: '', emergencyContactName: '', emergencyPhone: ''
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
      avatar: currentEngineer.avatar || (user as any)?.avatar || '',
      email: currentEngineer.email || user?.email || '',
      phone: currentEngineer.phone || user?.phone || '',
      joinDate: currentEngineer.joinDate || '',
      address: currentEngineer.address || '',
      identityNumber: currentEngineer.identityNumber || '',
      emergencyContactName: currentEngineer.emergencyContactName || '',
      emergencyPhone: currentEngineer.emergencyPhone || '',
    });
  }, [currentEngineer, isEditingProfile, user?.name, user?.email, user?.phone, (user as any)?.avatar]);

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      triggerToast('Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WebP).', 'warning');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      triggerToast('Kích thước ảnh đại diện tối đa 5MB.', 'warning');
      return;
    }
    setIsUploadingAvatar(true);
    try {
      const uploadRes = await uploadAttachment(file, 'avatars');
      setProfileDraft((prev) => ({ ...prev, avatar: uploadRes.url }));
      triggerToast('Đã tải ảnh đại diện mới. Nhấn "Lưu thay đổi" để cập nhật.', 'info');
    } catch (error: any) {
      triggerToast(translateDbError(error, 'Không thể tải ảnh đại diện'), 'error');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleCancelEditProfile = () => {
    setIsEditingProfile(false);
    if (currentEngineer) {
      setProfileDraft({
        name: currentEngineer.name || user?.name || '',
        avatar: currentEngineer.avatar || (user as any)?.avatar || '',
        email: currentEngineer.email || user?.email || '',
        phone: currentEngineer.phone || user?.phone || '',
        joinDate: currentEngineer.joinDate || '',
        address: currentEngineer.address || '',
        identityNumber: currentEngineer.identityNumber || '',
        emergencyContactName: currentEngineer.emergencyContactName || '',
        emergencyPhone: currentEngineer.emergencyPhone || '',
      });
    }
  };

  const handleSaveProfile = async () => {
    if (!currentEngineer?.id || !profileDraft.name.trim()) {
      triggerToast('Vui lòng nhập họ tên.', 'warning');
      return;
    }
    const normalizePhone = (val: string) => val.replace(/[\s().-]+/g, '');
    const isValidPhone = (val: string) => {
      const trimmed = val.trim();
      if (!trimmed) return true;
      return /^\+?[0-9]{8,15}$/.test(normalizePhone(trimmed));
    };
    if (!isValidPhone(profileDraft.phone)) {
      triggerToast('Số điện thoại không hợp lệ (cần 8–15 chữ số).', 'warning');
      return;
    }
    if (!isValidPhone(profileDraft.emergencyPhone)) {
      triggerToast('SĐT khẩn cấp không hợp lệ (cần 8–15 chữ số).', 'warning');
      return;
    }
    const trimmedEmail = profileDraft.email.trim();
    if (isAdminOrHr && trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      triggerToast('Định dạng email không hợp lệ.', 'warning');
      return;
    }

    setIsSavingProfile(true);
    try {
      const nextName = profileDraft.name.trim();
      const nextAvatar = profileDraft.avatar || '';
      const nextPhone = profileDraft.phone.trim();
      const previousAvatar = currentEngineer.avatar || '';

      await updateEngineer(currentEngineer.id, {
        name: nextName,
        avatar: nextAvatar,
        phone: nextPhone,
        address: profileDraft.address.trim(),
        identityNumber: profileDraft.identityNumber.trim(),
        emergencyContactName: profileDraft.emergencyContactName.trim(),
        emergencyPhone: profileDraft.emergencyPhone.trim(),
        ...(isAdminOrHr
          ? {
              email: trimmedEmail,
              joinDate: profileDraft.joinDate,
            }
          : {}),
      });

      if (user) {
        useAuthStore.getState().updateUser({
          ...user,
          name: nextName,
          avatar: nextAvatar,
          phone: nextPhone,
          ...(isAdminOrHr ? { email: trimmedEmail } : {}),
        });
      }

      if (previousAvatar && previousAvatar !== nextAvatar && previousAvatar.includes('/avatars/')) {
        void deleteStorageFiles([previousAvatar]).catch(() => {});
      }

      triggerToast('Đã lưu thông tin hồ sơ cá nhân.', 'success');
      setIsEditingProfile(false);
    } catch (error: any) {
      triggerToast(translateDbError(error, 'Lỗi khi cập nhật hồ sơ'), 'error');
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
        companyName: (inputCompanyName.trim() || 'TITSMART').slice(0, MAX_COMPANY_NAME_LEN),
        companySlogan: (inputCompanySlogan.trim() || 'Project Manager').slice(0, MAX_COMPANY_SLOGAN_LEN),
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
      {/* Top Header Bar synchronized pl-3 with pr-14 on Mobile */}
      <section className="bg-white border-b border-slate-200 pl-3 pr-32 sm:pr-20 md:pr-3 h-12 flex items-center gap-1.5 shadow-sm shrink-0 select-none relative no-drag-region electron-no-drag">
        <MobileMenuTrigger />
        <h2 className="page-title text-xs sm:text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-[#002060] pl-2 uppercase tracking-wide shrink-0">
          <span className="sm:hidden">CÀI ĐẶT</span>
          <span className="hidden sm:inline">CÀI ĐẶT VÀ CÁ NHÂN</span>
        </h2>
        <span className="material-symbols-outlined text-slate-500 text-[13px] shrink-0 select-none">
          arrow_forward_ios
        </span>
        <span className="text-xs sm:text-sm md:text-base font-bold text-slate-700 truncate min-w-0">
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

      {/* MOBILE SINGLE NAV SELECTOR (Full real features, 0 scroll, 0 empty cells) */}
      <div className="md:hidden relative w-full bg-slate-50 border-b border-slate-200 shrink-0 select-none">
        <button
          type="button"
          onClick={() => setIsMobileNavOpen((v) => !v)}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer active:bg-slate-100 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="text-slate-500 font-medium shrink-0 text-xs">Đang xem:</span>
            <span className="text-[#002060] font-extrabold text-xs truncate">
              {activeTab === 'account' ? 'Cá nhân' : 'Cài đặt'} • {
                activeTab === 'account'
                  ? personalTab === 'overview'
                    ? 'Tổng quan'
                    : personalTab === 'profile'
                    ? 'Tài khoản'
                    : personalTab === 'attendance'
                    ? 'Chấm công'
                    : personalTab === 'leave'
                    ? 'Nghỉ phép'
                    : personalTab === 'contract'
                    ? 'Hợp đồng'
                    : personalTab === 'projects'
                    ? 'Dự án'
                    : personalTab === 'payroll'
                    ? 'Bảng lương'
                    : 'Nhật ký cá nhân'
                  : APP_SETTINGS_TITLES[activeTab as AppSettingsTab] || 'Cài đặt'
              }
            </span>
          </div>
          <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${isMobileNavOpen ? 'rotate-180 text-[#002060]' : ''}`} />
        </button>

        {/* Mobile Dropdown Menu for all Settings/Personal Sections */}
        {isMobileNavOpen && (
          <>
            <div className="fixed inset-0 z-[9990]" onClick={() => setIsMobileNavOpen(false)} />
            <div className="absolute left-0 right-0 top-full z-[9995] bg-white border-b border-slate-200 shadow-xl max-h-[65vh] overflow-y-auto divide-y divide-slate-100 custom-scrollbar text-xs">
              {/* NHÓM CÁ NHÂN */}
              <div className="p-2 space-y-1">
                <div className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider px-2 py-1">
                  CÁ NHÂN
                </div>
                {([
                  ['overview', 'Tổng quan cá nhân', 'dashboard'],
                  ['profile', 'Tài khoản cá nhân', 'account_circle'],
                  ['attendance', 'Chấm công cá nhân', 'fingerprint'],
                  ['leave', 'Nghỉ phép cá nhân', 'event_busy'],
                  ['contract', 'Hợp đồng của tôi', 'description'],
                  ['projects', 'Dự án đang tham gia', 'folder_open'],
                  ['payroll', 'Bảng lương cá nhân', 'payments'],
                  ['journal', 'Nhật ký cá nhân', 'history'],
                ] as const).map(([key, label, icon]) => {
                  const isActive = activeTab === 'account' && personalTab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setActiveTab('account');
                        setPersonalTab(key as any);
                        setIsMobileNavOpen(false);
                      }}
                      className={`w-full px-2.5 py-2 rounded-md text-left text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isActive ? 'bg-blue-50/70 text-[#002060] font-bold' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="material-symbols-outlined text-[16px] text-slate-500">{icon}</span>
                        <span className="truncate">{label}</span>
                      </span>
                      {isActive && <span className="material-symbols-outlined text-[16px] text-[#002060]">check</span>}
                    </button>
                  );
                })}
              </div>

              {/* NHÓM CÀI ĐẶT ỨNG DỤNG */}
              <div className="p-2 space-y-1">
                <div className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider px-2 py-1">
                  CÀI ĐẶT ỨNG DỤNG
                </div>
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
                          onClick={() => {
                            setActiveTab(item.key);
                            setIsMobileNavOpen(false);
                          }}
                          className={`w-full px-2.5 py-2 rounded-md text-left text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            isActive ? 'bg-blue-50/70 text-[#002060] font-bold' : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span className="material-symbols-outlined text-[16px] text-slate-500">{item.icon}</span>
                            <span className="truncate">{item.label}</span>
                          </span>
                          {isActive && <span className="material-symbols-outlined text-[16px] text-[#002060]">check</span>}
                        </button>
                      </React.Fragment>
                    );
                  })}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Main Settings Layout (Shared for both Mobile & Desktop) */}
      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* Left Settings Sidebar (Hidden on Mobile) */}
        <aside className={`hidden md:flex w-52 md:w-56 bg-white border-r ${appThemeMode === 'ops_erp' ? 'border-[#D4D4D8]' : 'border-slate-200'} p-2 flex-col justify-between shrink-0 overflow-y-auto custom-scrollbar`}>
          <div className="space-y-2">
            {isSysAdmin && (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className="w-full px-2.5 py-2 bg-[#002060] text-white text-xs font-bold flex items-center justify-between gap-2 cursor-pointer hover:bg-[#00184a]"
              >
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">admin_panel_settings</span>
                  <span>Mở Admin Console</span>
                </span>
                <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
              </button>
            )}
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
                            ? appThemeMode === 'ops_erp'
                              ? 'border-l-[#932616] bg-[#F3F4F6] text-[#932616] font-semibold'
                              : 'border-l-[#002060] bg-blue-50/70 text-[#002060] font-semibold'
                            : 'border-l-transparent bg-transparent text-slate-600 hover:bg-slate-100/70 hover:text-slate-900 font-medium'
                        }`}
                      >
                        <span className={`material-symbols-outlined text-[16px] ${activeTab === 'account' && personalTab === key ? (appThemeMode === 'ops_erp' ? 'text-[#932616]' : 'text-[#002060]') : 'text-slate-500'}`}>{icon}</span>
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
                              <span className={`material-symbols-outlined text-[16px] shrink-0 ${isActive ? 'text-[#002060]' : 'text-slate-500'}`}>{item.icon}</span>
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
            <div className="text-[11px] text-slate-500 truncate">{companySlogan}</div>
            <div className="mt-0.5 font-sans tabular-nums text-[11px] text-[#002060]">v{import.meta.env.VITE_APP_VERSION || '3.9.175'}</div>
          </div>
        </aside>

        {/* Right Settings Body */}
        <main className="flex-1 bg-white overflow-y-auto p-0 custom-scrollbar pb-16 md:pb-0 overflow-x-hidden">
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

                {personalTab === 'profile' && (() => {
                  const displayedAvatar = isEditingProfile
                    ? profileDraft.avatar
                    : (currentEngineer?.avatar || (user as any)?.avatar || '');
                  const displayedName = (isEditingProfile ? profileDraft.name : (user?.name || currentEngineer?.name)) || user?.username || 'U';
                  const displayedRole = user?.role === 'admin'
                    ? 'Quản trị viên (Admin)'
                    : (currentEngineer?.title || user?.title || user?.role || 'Nhân viên');
                  const renderReadField = (label: string, value?: string) => (
                    <div key={label} className="flex flex-col gap-0.5 py-1.5 border-b border-slate-100 last:border-b-0">
                      <span className="text-[11px] font-medium text-slate-500">{label}</span>
                      <span className={`text-[13px] break-words ${value ? 'font-semibold text-slate-900 tabular-nums' : 'font-normal italic text-slate-400'}`}>
                        {value || 'Chưa cập nhật'}
                      </span>
                    </div>
                  );

                  return (
                    <div className="space-y-4">
                      {/* Header Hồ sơ & Nút thao tác */}
                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div /* allow-badge-border */ className="w-14 h-14 rounded-full border border-slate-200 bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center text-primary font-bold text-xl">
                              {displayedAvatar ? (
                                <img src={displayedAvatar} alt="Ảnh đại diện" className="w-full h-full object-cover" />
                              ) : (
                                displayedName.charAt(0).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <h3 className="text-base font-bold text-slate-900 truncate">{displayedName}</h3>
                              <p className="text-xs text-slate-500">
                                Tên đăng nhập: <span className="font-semibold font-sans tabular-nums text-slate-700">{user?.username || '-'}</span>
                              </p>
                              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 pt-0.5">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                                <span>{displayedRole}</span>
                              </div>
                            </div>
                          </div>

                          <input
                            ref={avatarInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleAvatarFileChange}
                            className="hidden"
                          />

                          {!isEditingProfile ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setIsEditingProfile(true)}
                                className="h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer bg-primary text-white hover:opacity-95 transition-opacity"
                              >
                                <Pencil size={15} />
                                <span>Chỉnh sửa hồ sơ</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsChangePasswordOpen(true)}
                                className="h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
                              >
                                <KeyRound size={15} />
                                <span>Đổi mật khẩu</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsConfirmLogoutOpen(true)}
                                className="h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 transition-colors"
                              >
                                <LogOut size={15} />
                                <span>Đăng xuất</span>
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => avatarInputRef.current?.click()}
                                disabled={isUploadingAvatar || isSavingProfile}
                                className="h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
                              >
                                <Camera size={15} />
                                <span>{isUploadingAvatar ? 'Đang tải...' : 'Đổi ảnh'}</span>
                              </button>
                              {profileDraft.avatar && (
                                <button
                                  type="button"
                                  onClick={() => setProfileDraft((prev) => ({ ...prev, avatar: '' }))}
                                  disabled={isUploadingAvatar || isSavingProfile}
                                  className="h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-50 transition-colors"
                                >
                                  <Trash2 size={15} />
                                  <span>Xóa ảnh</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 3 Nhóm thông tin hồ sơ */}
                      {!isEditingProfile ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="md:col-span-2 rounded-xl border border-slate-200 bg-white p-4">
                            <h4 className="text-xs font-bold text-slate-800 mb-3">Thông tin cá nhân & Liên hệ</h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
                              {renderReadField('Họ tên', currentEngineer?.name || user?.name)}
                              {renderReadField('Email', currentEngineer?.email || user?.email)}
                              {renderReadField('Số điện thoại', currentEngineer?.phone || user?.phone)}
                              {renderReadField('Địa chỉ', currentEngineer?.address)}
                            </div>
                          </div>

                          <div className="rounded-xl border border-slate-200 bg-white p-4">
                            <h4 className="text-xs font-bold text-slate-800 mb-3">Công việc & Pháp lý</h4>
                            <div>
                              {renderReadField('Ngày vào công ty', currentEngineer?.joinDate)}
                              {renderReadField('Số CCCD', currentEngineer?.identityNumber)}
                            </div>
                          </div>

                          <div className="rounded-xl border border-slate-200 bg-white p-4">
                            <h4 className="text-xs font-bold text-slate-800 mb-3">Liên hệ khẩn cấp</h4>
                            <div>
                              {renderReadField('Người liên hệ khẩn cấp', currentEngineer?.emergencyContactName)}
                              {renderReadField('SĐT khẩn cấp', currentEngineer?.emergencyPhone)}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Nhóm 1: Thông tin cá nhân & Liên hệ */}
                            <div className="md:col-span-2 rounded-xl border border-slate-200 bg-white p-4">
                              <h4 className="text-xs font-bold text-slate-800 mb-3">Thông tin cá nhân & Liên hệ</h4>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <label className="block">
                                  <span className="mb-1 block text-xs font-semibold text-slate-600">
                                    Họ tên <span className="text-rose-500">*</span>
                                  </span>
                                  <input
                                    type="text"
                                    value={profileDraft.name}
                                    onChange={(e) => setProfileDraft((prev) => ({ ...prev, name: e.target.value }))}
                                    placeholder="Nhập họ tên..."
                                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                                  />
                                </label>

                                <label className="block">
                                  <span className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
                                    <span>Email</span>
                                    {!isAdminOrHr && <Lock size={12} className="text-slate-400" />}
                                  </span>
                                  <input
                                    type="email"
                                    value={profileDraft.email}
                                    disabled={!isAdminOrHr}
                                    onChange={(e) => setProfileDraft((prev) => ({ ...prev, email: e.target.value }))}
                                    placeholder="name@company.vn"
                                    className={
                                      isAdminOrHr
                                        ? 'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10'
                                        : 'h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-[13px] font-medium text-slate-500 cursor-not-allowed'
                                    }
                                  />
                                  {!isAdminOrHr && (
                                    <span className="mt-1 block text-[11px] text-slate-500">
                                      Liên hệ Admin để thay đổi email đăng nhập
                                    </span>
                                  )}
                                </label>

                                <label className="block">
                                  <span className="mb-1 block text-xs font-semibold text-slate-600">Số điện thoại</span>
                                  <input
                                    type="tel"
                                    value={profileDraft.phone}
                                    onChange={(e) => setProfileDraft((prev) => ({ ...prev, phone: e.target.value }))}
                                    placeholder="09xx xxx xxx"
                                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 tabular-nums"
                                  />
                                </label>

                                <label className="block">
                                  <span className="mb-1 block text-xs font-semibold text-slate-600">Địa chỉ</span>
                                  <input
                                    type="text"
                                    value={profileDraft.address}
                                    onChange={(e) => setProfileDraft((prev) => ({ ...prev, address: e.target.value }))}
                                    placeholder="Nhập địa chỉ hiện tại..."
                                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                                  />
                                </label>
                              </div>
                            </div>

                            {/* Nhóm 2: Công việc & Pháp lý */}
                            <div className="rounded-xl border border-slate-200 bg-white p-4">
                              <h4 className="text-xs font-bold text-slate-800 mb-3">Công việc & Pháp lý</h4>
                              <div className="space-y-3.5">
                                <label className="block">
                                  <span className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
                                    <span>Ngày vào công ty</span>
                                    {!isAdminOrHr && <Lock size={12} className="text-slate-400" />}
                                  </span>
                                  <input
                                    type="date"
                                    value={profileDraft.joinDate}
                                    disabled={!isAdminOrHr}
                                    onChange={(e) => setProfileDraft((prev) => ({ ...prev, joinDate: e.target.value }))}
                                    className={
                                      isAdminOrHr
                                        ? 'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 tabular-nums'
                                        : 'h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-[13px] font-medium text-slate-500 cursor-not-allowed tabular-nums'
                                    }
                                  />
                                </label>

                                <label className="block">
                                  <span className="mb-1 block text-xs font-semibold text-slate-600">Số CCCD</span>
                                  <input
                                    type="text"
                                    value={profileDraft.identityNumber}
                                    onChange={(e) => setProfileDraft((prev) => ({ ...prev, identityNumber: e.target.value }))}
                                    placeholder="Nhập số CCCD..."
                                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 tabular-nums"
                                  />
                                </label>
                              </div>
                            </div>

                            {/* Nhóm 3: Liên hệ khẩn cấp */}
                            <div className="rounded-xl border border-slate-200 bg-white p-4">
                              <h4 className="text-xs font-bold text-slate-800 mb-3">Liên hệ khẩn cấp</h4>
                              <div className="space-y-3.5">
                                <label className="block">
                                  <span className="mb-1 block text-xs font-semibold text-slate-600">Người liên hệ khẩn cấp</span>
                                  <input
                                    type="text"
                                    value={profileDraft.emergencyContactName}
                                    onChange={(e) => setProfileDraft((prev) => ({ ...prev, emergencyContactName: e.target.value }))}
                                    placeholder="Họ tên người thân..."
                                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                                  />
                                </label>

                                <label className="block">
                                  <span className="mb-1 block text-xs font-semibold text-slate-600">SĐT khẩn cấp</span>
                                  <input
                                    type="tel"
                                    value={profileDraft.emergencyPhone}
                                    onChange={(e) => setProfileDraft((prev) => ({ ...prev, emergencyPhone: e.target.value }))}
                                    placeholder="09xx xxx xxx"
                                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 tabular-nums"
                                  />
                                </label>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={handleCancelEditProfile}
                              disabled={isSavingProfile || isUploadingAvatar}
                              className="h-9 px-4 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer transition-colors"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              onClick={handleSaveProfile}
                              disabled={isSavingProfile || isUploadingAvatar}
                              className="h-9 px-4 rounded-lg text-xs font-semibold bg-primary text-white hover:opacity-95 disabled:opacity-50 cursor-pointer transition-opacity"
                            >
                              {isSavingProfile ? 'Đang lưu...' : 'Lưu thay đổi'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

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
              <div className="text-sm font-semibold text-slate-800 bg-slate-50 p-3 rounded-none border border-slate-200">
                {selectedDetailLog.action}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-none border border-slate-200">
                <span className="text-slate-500 font-bold block mb-0.5">Nhân sự:</span>
                <span className="font-bold text-slate-800">{selectedDetailLog.user || 'Hệ thống'}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-none border border-slate-200">
                <span className="text-slate-500 font-bold block mb-0.5">Dự án:</span>
                <span className="font-bold text-primary">{selectedDetailLog.project || 'Toàn hệ thống'}</span>
              </div>
            </div>
            <div className="p-3 bg-slate-50 rounded-none border border-slate-200 text-xs">
              <span className="text-slate-500 font-bold block mb-0.5">Thời gian:</span>
              <span className="font-sans tabular-nums text-slate-700">{selectedDetailLog.timestamp}</span>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedDetailLog(null)}
                className="px-4 py-2 rounded-none text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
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
              className="px-4 py-2 rounded-none text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-2 rounded-none text-xs font-bold bg-red-600 hover:bg-red-700 text-white transition-colors shadow-2xs cursor-pointer flex items-center gap-1.5"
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
                className={`p-3 rounded-none border flex items-center justify-between cursor-pointer transition-all ${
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
                className={`p-3 rounded-none border flex items-center justify-between cursor-pointer transition-all ${
                  fontSize === item.key
                    ? appThemeMode === 'ops_erp'
                      ? 'bg-[#F3F4F6] border-[#932616] text-[#932616] font-bold shadow-2xs'
                      : 'bg-blue-50/80 border-[#002060] text-[#002060] font-bold shadow-2xs'
                    : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold'
                }`}
              >
                <div>
                  <div className="text-xs font-bold">{item.label}</div>
                  <div className="text-[11px] text-slate-500 font-normal">{item.desc}</div>
                </div>
                {fontSize === item.key && (
                  <span className={`material-symbols-outlined text-base font-bold ${appThemeMode === 'ops_erp' ? 'text-[#932616]' : 'text-[#002060]'}`}>check</span>
                )}
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
};
export default SettingsPage;
