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

type SettingsTab = 'general' | 'roles' | 'categories' | 'appearance' | 'notifications' | 'activity_logs' | 'account';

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
  const canManageRoles = isCompanyAdmin || hasPermission(user, 'MANAGE_PERMISSIONS');
  const isAdmin = isCompanyAdmin;
  const canViewLogs = isCompanyAdmin || hasPermission(user, 'VIEW_ACTIVITY_LOG');

  // Nếu không phải Quản trị viên công ty, không được xem tab Cấu hình công ty (general) & Phân quyền (roles)
  const isGeneralStaff = !isCompanyAdmin;
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    const requestedTab = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
    if (requestedTab === 'general' || requestedTab === 'roles' || requestedTab === 'categories' || requestedTab === 'appearance' || requestedTab === 'notifications' || requestedTab === 'activity_logs') {
      return requestedTab;
    }
    return 'account';
  });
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
  const logActivity = useRealtimeStore(state => state.logActivity);
  const fetchActivityLogs = useRealtimeStore(state => state.fetchActivityLogs);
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
  useEffect(() => {
    if (!user || activeTab !== 'account') return;
    Promise.all([
      api.attendance.getByUser(user.id, user.name),
      api.leaves.getAll(),
      api.adjustments.getAll(),
      api.payroll.getAll(new Date().getMonth() + 1, new Date().getFullYear()),
    ]).then(([attendance, leaves, adjustments, payroll]) => {
      setPersonalAttendance(Array.isArray(attendance) ? attendance : []);
      const names = [user.name, currentEngineer?.name].filter(Boolean).map(value => String(value).trim().toLowerCase());
      setPersonalLeaves((Array.isArray(leaves) ? leaves : []).filter((item: any) => names.includes(String(item.userName || item.employeeName || item.requesterName || '').trim().toLowerCase()) || String(item.userId || item.employeeId || '') === String(user.id)));
      setPersonalAdjustments((Array.isArray(adjustments) ? adjustments : []).filter((item: any) => names.includes(String(item.userName || '').trim().toLowerCase()) || String(item.userId || '') === String(user.id)));
      setPersonalPayroll((Array.isArray(payroll) ? payroll : []).filter((item: any) => String(item.userId || item.user_id || '') === String(user.id) || names.includes(String(item.userName || item.employeeName || '').trim().toLowerCase())));
    }).catch(() => {});
  }, [activeTab, user, currentEngineer]);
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
  }, [fetchLevelsFromCloud, canViewLogs]);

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
      <section className="bg-white border-b border-slate-200 px-3 h-12 flex items-center shadow-sm shrink-0">
        <MobileMenuTrigger />
        <h2 className="page-title text-base md:text-lg font-extrabold text-slate-900 uppercase tracking-wide">
          CÀI ĐẶT VÀ CÁ NHÂN
        </h2>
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
                useRealtimeStore.getState().fetchAllFromCloud();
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
        <aside className="w-44 md:w-48 bg-white border-r border-slate-200 p-2 flex flex-col justify-between shrink-0 overflow-y-auto custom-scrollbar">
          <div className="space-y-4">
            {/* Cấu hình công ty (Dành cho Company Admin) */}
            {!isGeneralStaff && (
              <div>
                <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-3 mb-1.5">
                  Cấu hình công ty & Quy trình
                </div>
                <nav className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('general')}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold transition-all text-left cursor-pointer ${
                      activeTab === 'general'
                        ? 'bg-blue-50 text-primary border border-blue-200/80 shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="material-symbols-outlined text-lg">domain</span>
                    <span>Thông tin & Thương hiệu</span>
                  </button>

                  {/* Tab Phân quyền & Cấp bậc: Hiển thị cho Company Admin hoặc người có quyền MANAGE_PERMISSIONS */}
                  {canManageRoles && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('roles')}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold transition-all text-left cursor-pointer ${
                        activeTab === 'roles'
                          ? 'bg-blue-50 text-primary border border-blue-200/80 shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="material-symbols-outlined text-lg">settings_accessibility</span>
                      <span>Phân quyền & Cấp bậc</span>
                    </button>
                  )}

                  {/* Tab Danh mục nội bộ công ty */}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('categories')}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold transition-all text-left cursor-pointer ${
                        activeTab === 'categories'
                          ? 'bg-blue-50 text-primary border border-blue-200/80 shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="material-symbols-outlined text-lg">category</span>
                      <span>Danh mục nội bộ công ty</span>
                    </button>
                  )}
                </nav>
              </div>
            )}

            {/* Giao diện & Tiện ích cá nhân (Tất cả tài khoản đều có) */}
            <div>
              <nav className="space-y-1">
                <button type="button" onClick={() => { const wasOverview = activeTab === 'account' && personalTab === 'overview'; setActiveTab('account'); setPersonalTab('overview'); setIsPersonalMenuOpen(open => wasOverview ? !open : true); }} className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-md text-xs font-bold transition-all text-left cursor-pointer ${activeTab === 'account' && personalTab === 'overview' ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
                  <span className="flex items-center gap-2.5 whitespace-nowrap"><span className="material-symbols-outlined text-lg">dashboard_customize</span><span>Tổng quan cá nhân</span></span>
                </button>
                {isPersonalMenuOpen && <div className="ml-3 border-l-2 border-blue-100 pl-2 space-y-0.5">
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
                        <span>{label}</span>
                      </button>
                    </React.Fragment>
                  ))}
                </div>}
                <button
                  type="button"
                  onClick={() => setIsAppSettingsMenuOpen(open => !open)}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-md text-xs font-bold transition-all text-left cursor-pointer ${
                    activeTab === 'appearance' || activeTab === 'notifications'
                      ? 'bg-slate-100 text-slate-900'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 whitespace-nowrap"><span className="material-symbols-outlined text-lg">tune</span><span>Cài đặt ứng dụng</span></span>
                </button>
                {isAppSettingsMenuOpen && <div className="ml-3 border-l-2 border-blue-100 pl-3 space-y-0.5">
                  <button type="button" onClick={() => setActiveTab('appearance')} className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs font-semibold text-left ${activeTab === 'appearance' ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}>
                    <span className="material-symbols-outlined text-[16px] text-slate-400">palette</span><span>Giao diện</span>
                  </button>
                  <button type="button" onClick={() => setActiveTab('notifications')} className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs font-semibold text-left ${activeTab === 'notifications' ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}>
                    <span className="material-symbols-outlined text-[16px] text-slate-400">notifications</span><span>Thông báo</span>
                  </button>
                </div>}
              </nav>
            </div>

            {/* Dữ liệu & Nhật ký */}
            {canViewLogs && (
              <div>
                <nav className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('activity_logs')}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold transition-all text-left cursor-pointer ${
                      activeTab === 'activity_logs'
                        ? 'bg-blue-50 text-primary border border-blue-200/80 shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="material-symbols-outlined text-lg">history</span>
                    <span>Nhật ký hoạt động</span>
                  </button>
                </nav>
              </div>
            )}

            <div>
              <nav className="space-y-1">
              </nav>
            </div>
          </div>

          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-[11px] text-slate-500">
            <div className="font-bold text-slate-700">{companyName}</div>
            <div className="text-[10px] text-slate-400 truncate">{companySlogan}</div>
            <div className="mt-1 font-mono text-[10px] text-primary">v{import.meta.env.VITE_APP_VERSION || '3.8.355'}</div>
          </div>
        </aside>

        {/* Right Settings Body */}
        <main className="flex-1 bg-slate-50 overflow-y-auto p-4 md:p-8 custom-scrollbar">
          <div className="max-w-5xl mx-auto space-y-6">

            {/* TAB 1: THÔNG TIN & THƯƠNG HIỆU */}
            {activeTab === 'general' && !isGeneralStaff && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900">Thông tin chung & Thương hiệu</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tùy chỉnh tên công ty, biểu trưng Logo và slogan hiển thị trên toàn bộ ứng dụng và báo cáo.
                  </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Tên công ty / Doanh nghiệp <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={inputCompanyName}
                        onChange={(e) => setInputCompanyName(e.target.value)}
                        placeholder="Ví dụ: TITSMART..."
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-60"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Slogan / Tiêu ngữ công ty
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={inputCompanySlogan}
                        onChange={(e) => setInputCompanySlogan(e.target.value)}
                        placeholder="Ví dụ: Project Manager..."
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Hotline liên hệ
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={inputCompanyHotline}
                        onChange={(e) => setInputCompanyHotline(e.target.value)}
                        placeholder="VD: 0979.888.643"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Email đại diện công ty
                      </label>
                      <input
                        type="email"
                        disabled={!isAdmin}
                        value={inputCompanyEmail}
                        onChange={(e) => setInputCompanyEmail(e.target.value)}
                        placeholder="VD: contact@doanhnghiep.vn"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Địa chỉ trụ sở
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={inputCompanyAddress}
                        onChange={(e) => setInputCompanyAddress(e.target.value)}
                        placeholder="VD: Số 123 Đường Điện Biên..."
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-60"
                      />
                    </div>
                  </div>

                  {/* Khối Xem trước thương hiệu (Live Preview) */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Xem trước thương hiệu hiển thị</div>
                    <div className="flex items-center gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
                      <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center p-1 overflow-hidden shrink-0">
                        <img src={inputCompanyLogo || './logo.png'} alt="Logo" className="w-full h-full object-contain" />
                      </div>
                      <div>
                        <div className="text-sm font-extrabold text-slate-900">{inputCompanyName || 'TÊN CÔNG TY'}</div>
                        <div className="text-xs text-slate-500 font-medium">{inputCompanySlogan || 'Slogan công ty'}</div>
                        {(inputCompanyHotline || inputCompanyEmail) && (
                          <div className="text-[11px] text-primary mt-0.5">
                            {inputCompanyHotline && `Hotline: ${inputCompanyHotline}`}
                            {inputCompanyHotline && inputCompanyEmail && ' • '}
                            {inputCompanyEmail && `Email: ${inputCompanyEmail}`}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-100">
                    <label className="block text-xs font-bold text-slate-700 mb-2">
                      Logo thương hiệu
                    </label>
                    <div className="flex items-center gap-4">
                      <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 flex items-center justify-center p-2 shadow-2xs overflow-hidden shrink-0">
                        <img
                          src={inputCompanyLogo || './logo.png'}
                          alt="Logo Preview"
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="space-y-1.5">
                        {isAdmin && (
                          <div className="flex items-center gap-2">
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept="image/*"
                              onChange={handleLogoUpload}
                              className="hidden"
                            />
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-sm text-primary">upload</span>
                              <span>Tải lên logo</span>
                            </button>
                            {inputCompanyLogo && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (inputCompanyLogo) deleteStorageFiles([inputCompanyLogo]);
                                  setInputCompanyLogo(null);
                                  triggerToast('Đã khôi phục logo mặc định!', 'info');
                                }}
                                className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-sm">delete</span>
                                <span>Khôi phục mặc định</span>
                              </button>
                            )}
                          </div>
                        )}
                        <p className="text-[11px] text-slate-400">
                          Định dạng PNG, JPG, SVG trong suốt. Kích thước tối đa 5MB.
                        </p>
                      </div>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-end">
                      <button
                        type="button"
                        disabled={savingBranding}
                        onClick={handleSaveBranding}
                        className="px-5 py-2.5 rounded-xl text-xs font-bold bg-primary text-white hover:bg-blue-800 disabled:opacity-50 transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        {savingBranding ? (
                          <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                        ) : (
                          <span className="material-symbols-outlined text-sm">save</span>
                        )}
                        <span>{savingBranding ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Cấu hình Quy trình Cấp Quỹ (Company Admin) */}
                {isAdmin && (
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-4">
                    <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
                      <span className="material-symbols-outlined text-xl text-primary">account_balance_wallet</span>
                      <div>
                        <h2 className="text-sm font-extrabold text-slate-800">Quy trình duyệt cấp quỹ dự án</h2>
                        <p className="text-xs text-slate-500">Cấu hình luồng kiểm tra, duyệt và kế toán xử lý chuyển khoản</p>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {/* Tùy chọn 1: Cho phép duyệt trực tiếp */}
                      <div className="flex items-start justify-between gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                        <div>
                          <span className="text-xs font-bold text-slate-800 block">Cho phép Lãnh đạo duyệt trực tiếp (bỏ qua bước kiểm tra)</span>
                          <span className="text-[11px] text-slate-500 block mt-0.5">
                            Khi bật, Lãnh đạo có thể phê duyệt ngay khi có yêu cầu cấp quỹ mà không cần chờ Người kiểm tra xác nhận. Mọi lượt bật/tắt đều được lưu vào nhật ký hệ thống.
                          </span>
                        </div>
                        <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-200/60 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              setAllowDirectFundApproval(true);
                              await logFundConfigChange(true);
                              triggerToast('Đã BẬT cấu hình cho phép duyệt trực tiếp cấp quỹ!', 'success');
                            }}
                            className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
                              allowDirectFundApproval ? 'bg-white text-emerald-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Bật
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setAllowDirectFundApproval(false);
                              await logFundConfigChange(false);
                              triggerToast('Đã TẮT cấu hình duyệt trực tiếp (bắt buộc qua bước kiểm tra)!', 'info');
                            }}
                            className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
                              !allowDirectFundApproval ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Tắt
                          </button>
                        </div>
                      </div>

                      {/* Tùy chọn 2: Cho phép người kiểm tra kiêm người duyệt */}
                      <div className="flex items-start justify-between gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                        <div>
                          <span className="text-xs font-bold text-slate-800 block">Cho phép Người kiểm tra kiêm nhiệm Người duyệt</span>
                          <span className="text-[11px] text-slate-500 block mt-0.5">
                            Mặc định TẮT (Người kiểm tra không được duyệt lại yêu cầu). Khi BẬT, một nhân sự có thể vừa kiểm tra vừa phê duyệt đơn cấp quỹ nếu công ty có nhu cầu kiêm nhiệm.
                          </span>
                        </div>
                        <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-200/60 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              setAllowDualCheckerReviewerRole(true);
                              if (logActivity) {
                                await logActivity('Đã BẬT cấu hình cho phép Người kiểm tra kiêm Người duyệt cấp quỹ', 'Hệ thống');
                              }
                              triggerToast('Đã BẬT chế độ cho phép kiêm nhiệm kiểm tra & duyệt!', 'success');
                            }}
                            className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
                              allowDualCheckerReviewerRole ? 'bg-white text-emerald-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Bật
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setAllowDualCheckerReviewerRole(false);
                              if (logActivity) {
                                await logActivity('Đã TẮT cấu hình cho phép Người kiểm tra kiêm Người duyệt cấp quỹ', 'Hệ thống');
                              }
                              triggerToast('Đã TẮT chế độ kiêm nhiệm (Bắt buộc người duyệt và người kiểm tra riêng biệt)!', 'info');
                            }}
                            className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
                              !allowDualCheckerReviewerRole ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Tắt
                          </button>
                        </div>
                      </div>

                      {/* Tùy chọn 3: Kế toán phụ trách mặc định */}
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                        <label className="block text-xs font-bold text-slate-800">
                          Nhân sự Kế toán phụ trách chuyển khoản mặc định
                        </label>
                        <p className="text-[11px] text-slate-500">
                          Hệ thống sẽ tự động gán kế toán này khi nhân viên tạo yêu cầu cấp quỹ (nhân viên không cần tự chọn thủ công để tránh sai sót).
                        </p>
                        <select
                          value={defaultAccountantId || ''}
                          onChange={(e) => {
                            const selectedId = e.target.value;
                            const eng = engineers.find(item => item.id === selectedId);
                            setDefaultAccountant(selectedId, eng?.name || '');
                            triggerToast(`Đã thiết lập Kế toán phụ trách: ${eng?.name || 'Tự do'}`, 'success');
                          }}
                          className="w-full md:w-80 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20"
                        >
                          <option value="">-- Để trống (Chọn kế toán khi duyệt) --</option>
                          {engineers
                            .filter(eng => !eng.isLocked && !(eng as any).is_locked)
                            .map(eng => (
                              <option key={eng.id} value={eng.id}>
                                {eng.name} ({eng.title || eng.role || 'Nhân sự'})
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: CẤU HÌNH CẤP PHÂN QUYỀN (Roles & Permissions) */}
            {activeTab === 'roles' && isAdmin && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <div>
                    <h1 className="text-xl font-extrabold text-slate-900">Phân quyền & Cấp bậc hệ thống</h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Cấu hình các cấp độ quản trị (Cấp 1, Cấp 2, Kế toán, Kho...) và bộ quyền chi tiết cho từng cấp.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleStartCreateLevel}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-primary hover:bg-blue-800 shadow-xs transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">add</span>
                    <span>Thêm cấp mới</span>
                  </button>
                </div>

                {/* Level Manager Container */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col md:flex-row min-h-[500px]">
                  {/* Left List of Levels */}
                  <div className="w-full md:w-64 border-r border-slate-200 bg-slate-50/70 p-3 space-y-2 shrink-0">
                    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider px-2">
                      Danh mục Cấp độ ({levels.length})
                    </div>
                    <div className="space-y-1.5">
                      {levels.map((lvl) => {
                        const isActive = !isCreatingLevel && lvl.id === activeLevelId;
                        return (
                          <div
                            key={lvl.id}
                            onClick={() => {
                              setIsCreatingLevel(false);
                              setIsEditingLevel(false);
                              setActiveLevelId(lvl.id);
                            }}
                            className={`p-3 rounded-xl border text-left cursor-pointer transition-all group ${
                              isActive
                                ? 'bg-white border-primary/50 shadow-xs ring-1 ring-primary/20'
                                : 'bg-white/60 hover:bg-white border-slate-200/80 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-primary' : 'bg-slate-300'}`}></span>
                                  <span className={`text-xs font-bold truncate block ${isActive ? 'text-primary' : 'text-slate-800'}`}>
                                    {lvl.name}
                                  </span>
                                </div>
                                {lvl.defaultRoleName && (
                                  <span className="text-[10px] text-slate-500 font-medium pl-3.5 block truncate">
                                    {lvl.defaultRoleName}
                                  </span>
                                )}
                              </div>
                              {!lvl.isBuiltin && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteRoleLevel(lvl);
                                  }}
                                  className="opacity-100 md:opacity-0 md:group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600 transition-opacity"
                                  title="Xóa cấp này"
                                >
                                  <span className="material-symbols-outlined text-sm">delete</span>
                                </button>
                              )}
                            </div>
                            <div className="mt-1 pl-3.5 text-[10px] text-slate-400 font-mono">
                              {lvl.permissions.length} quyền được gán
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Detail / Form */}
                  <div className="flex-1 flex flex-col bg-white overflow-hidden">
                    {isCreatingLevel || isEditingLevel ? (
                      /* EDIT/CREATE FORM */
                      <form onSubmit={handleSaveRoleLevel} className="flex-1 flex flex-col p-6 space-y-4 overflow-y-auto custom-scrollbar">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                          <div>
                            <h3 className="text-sm font-bold text-slate-900">
                              {isCreatingLevel ? 'Thêm cấp phân quyền mới' : `Chỉnh sửa: ${currentLevel?.name}`}
                            </h3>
                            <p className="text-xs text-slate-500">Đặt tên cấp và chọn bộ quyền mặc định</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setIsCreatingLevel(false);
                                setIsEditingLevel(false);
                              }}
                              className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                            >
                              Hủy
                            </button>
                            <button
                              type="submit"
                              disabled={savingLevel || !formLevelName.trim()}
                              className="px-4 py-1.5 rounded-lg text-xs font-bold text-white bg-primary hover:bg-blue-800 disabled:opacity-50 transition-all shadow-xs cursor-pointer"
                            >
                              {savingLevel ? 'Đang lưu...' : 'Lưu cấp quyền'}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Tên cấp phân quyền <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              value={formLevelName}
                              onChange={(e) => setFormLevelName(e.target.value)}
                              placeholder="VD: Cấp 4 - Kế toán..."
                              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                              required
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Chức danh gợi ý
                            </label>
                            <input
                              type="text"
                              value={formLevelRole}
                              onChange={(e) => setFormLevelRole(e.target.value)}
                              placeholder="VD: Kế toán trưởng, Quản lý kho..."
                              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Mô tả phạm vi trách nhiệm
                          </label>
                          <input
                            type="text"
                            value={formLevelDesc}
                            onChange={(e) => setFormLevelDesc(e.target.value)}
                            placeholder="VD: Phụ trách hóa đơn, tạm ứng, duyệt quỹ..."
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                          />
                        </div>

                        {/* Checklist */}
                        <div className="pt-2 border-t border-slate-100">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-bold text-slate-700 uppercase">Quyền hạn thuộc cấp</span>
                            <button
                              type="button"
                              onClick={() => {
                                const allKeys = ALL_PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));
                                if (allKeys.every((k) => formLevelPerms.includes(k))) {
                                  setFormLevelPerms([]);
                                } else {
                                  setFormLevelPerms(allKeys);
                                }
                              }}
                              className="text-xs font-bold text-primary hover:underline cursor-pointer"
                            >
                              {ALL_PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key)).every((k) => formLevelPerms.includes(k))
                                ? 'Bỏ chọn tất cả'
                                : 'Chọn tất cả'}
                            </button>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {ALL_PERMISSION_GROUPS.map((grp) => (
                              <div key={grp.title} className="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/50 space-y-1">
                                <div className="text-[11px] font-bold text-slate-600 uppercase border-b border-slate-200 pb-1">
                                  {grp.title}
                                </div>
                                {grp.items.map((item) => {
                                  const isChecked = formLevelPerms.includes(item.key);
                                  return (
                                    <label key={item.key} className="flex items-center gap-2 text-xs text-slate-700 hover:text-slate-900 cursor-pointer select-none py-0.5">
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() => {
                                          setFormLevelPerms((prev) =>
                                            prev.includes(item.key) ? prev.filter((p) => p !== item.key) : [...prev, item.key]
                                          );
                                        }}
                                        className="w-3.5 h-3.5 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
                                      />
                                      <span className={isChecked ? 'font-semibold text-slate-800' : 'text-slate-600'}>
                                        {item.label}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            ))}
                          </div>
                        </div>
                      </form>
                    ) : (
                      /* VIEW DETAIL */
                      currentLevel && (
                        <div className="flex-1 flex flex-col p-6 space-y-4 overflow-y-auto custom-scrollbar">
                          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-base font-extrabold text-slate-900">{currentLevel.name}</h3>
                                {currentLevel.isBuiltin && (
                                  <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-blue-100 text-blue-700">
                                    Mặc định
                                  </span>
                                )}
                              </div>
                              {currentLevel.description && (
                                <p className="text-xs text-slate-500 mt-0.5">{currentLevel.description}</p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleStartEditLevel(currentLevel)}
                              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl shadow-2xs transition-colors cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-sm text-primary">edit</span>
                              <span>Chỉnh sửa cấp</span>
                            </button>
                          </div>

                          <div className="flex items-center justify-between text-xs text-slate-500 pb-1">
                            <span>
                              Đang kích hoạt: <strong className="text-primary font-mono">{currentLevel.permissions.length}</strong> quyền
                            </span>
                            {currentLevel.defaultRoleName && (
                              <span>
                                Chức danh gợi ý: <strong className="text-slate-800">{currentLevel.defaultRoleName}</strong>
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {ALL_PERMISSION_GROUPS.map((grp) => {
                              const activeInGroup = grp.items.filter((i) => currentLevel.permissions.includes(i.key));
                              return (
                                <div
                                  key={grp.title}
                                  className={`p-3 rounded-xl border ${
                                    activeInGroup.length > 0 ? 'border-blue-100 bg-blue-50/20' : 'border-slate-100 bg-slate-50/30 opacity-60'
                                  } space-y-1`}
                                >
                                  <div className="flex items-center justify-between border-b border-slate-200/70 pb-1 mb-1">
                                    <span className="text-[11px] font-bold text-slate-700 uppercase">{grp.title}</span>
                                    <span className="text-[10px] font-mono text-slate-400">
                                      {activeInGroup.length}/{grp.items.length}
                                    </span>
                                  </div>
                                  {grp.items.map((item) => {
                                    const has = currentLevel.permissions.includes(item.key);
                                    return (
                                      <div
                                        key={item.key}
                                        className={`flex items-center gap-1.5 text-xs py-0.5 ${
                                          has ? 'text-slate-800 font-semibold' : 'text-slate-400 line-through'
                                        }`}
                                      >
                                        <span className={`material-symbols-outlined text-xs ${has ? 'text-emerald-600' : 'text-slate-300'}`}>
                                          {has ? 'check_circle' : 'cancel'}
                                        </span>
                                        <span>{item.label}</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB DANH MỤC NỘI BỘ CÔNG TY */}
            {activeTab === 'categories' && isAdmin && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900">Danh mục nội bộ doanh nghiệp</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tùy chỉnh các phân loại dự án, quy trình và danh mục chi phí phục vụ quản trị nội bộ công ty.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Cột 1: Phân loại loại dự án */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div>
                        <h2 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                          <span className="material-symbols-outlined text-base text-primary">domain</span>
                          Phân loại Loại dự án
                        </h2>
                        <span className="text-[11px] text-slate-400">Danh mục dùng khi tạo mới hoặc lọc dự án</span>
                      </div>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {internalProjectTypes.length} mục
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newProjectTypeInput}
                        onChange={(e) => setNewProjectTypeInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddProjectType())}
                        placeholder="Thêm loại dự án mới..."
                        className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={handleAddProjectType}
                        className="px-3.5 py-2 bg-primary hover:bg-blue-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs shrink-0 cursor-pointer flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-sm">add</span>
                        <span>Thêm</span>
                      </button>
                    </div>

                    <div className="space-y-1.5 max-h-[350px] overflow-y-auto custom-scrollbar">
                      {internalProjectTypes.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 bg-slate-50/60 hover:bg-slate-100/70 transition-colors"
                        >
                          <span className="text-xs font-bold text-slate-700">{item}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveProjectType(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-white transition-colors cursor-pointer"
                            title="Xóa mục này"
                          >
                            <span className="material-symbols-outlined text-sm">delete</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Cột 2: Danh mục chi phí nội bộ */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div>
                        <h2 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                          <span className="material-symbols-outlined text-base text-emerald-600">receipt_long</span>
                          Danh mục Chi phí nội bộ
                        </h2>
                        <span className="text-[11px] text-slate-400">Dùng cho phiếu chi và yêu cầu cấp quỹ</span>
                      </div>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {internalExpenseCats.length} mục
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newExpenseCatInput}
                        onChange={(e) => setNewExpenseCatInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddExpenseCat())}
                        placeholder="Thêm nhóm chi phí mới..."
                        className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={handleAddExpenseCat}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs shrink-0 cursor-pointer flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-sm">add</span>
                        <span>Thêm</span>
                      </button>
                    </div>

                    <div className="space-y-1.5 max-h-[350px] overflow-y-auto custom-scrollbar">
                      {internalExpenseCats.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 bg-slate-50/60 hover:bg-slate-100/70 transition-colors"
                        >
                          <span className="text-xs font-bold text-slate-700">{item}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveExpenseCat(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-white transition-colors cursor-pointer"
                            title="Xóa mục này"
                          >
                            <span className="material-symbols-outlined text-sm">delete</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: GIAO DIỆN THANH ĐIỀU HƯỚNG */}
            {activeTab === 'appearance' && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900">Giao diện thanh điều hướng</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tùy chỉnh hành vi hiển thị và tương tác của thanh menu bên trái màn hình.
                  </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-4">
                  <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-xl text-slate-600">side_navigation</span>
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">Chế độ thanh điều hướng (Desktop)</span>
                        <span className="text-[11px] text-slate-500">
                          {sidebarShowToggleButton
                            ? 'Đang ghim: Giữ nguyên độ rộng cố định trên màn hình máy tính.'
                            : 'Đang rê chuột: Tự động bung rộng khi rê chuột vào thanh menu.'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-200/60 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSidebarShowToggleButton(true);
                          setSidebarHoverToExpand(false);
                          triggerToast('Đã chuyển thanh điều hướng sang chế độ Ghim cố định', 'success');
                        }}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          sidebarShowToggleButton ? 'bg-white text-primary shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Ghim
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSidebarHoverToExpand(true);
                          setSidebarShowToggleButton(false);
                          triggerToast('Đã chuyển thanh điều hướng sang chế độ Rê chuột bung menu', 'success');
                        }}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          sidebarHoverToExpand ? 'bg-white text-primary shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Rê chuột
                      </button>
                    </div>
                  </div>

                  {/* Row 1.5: Ẩn thanh cuộn */}
                  <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-xl text-slate-600">linear_scale</span>
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">Ẩn thanh cuộn (Scrollbar)</span>
                        <span className="text-[11px] text-slate-500">
                          {hideScrollbars
                            ? 'Đang ẩn: Giấu các thanh cuộn ngang/dọc để giao diện gọn hơn (vẫn cuộn được bằng chuột).'
                            : 'Đang hiện: Hiển thị thanh cuộn mặc định của hệ thống.'}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hideScrollbars}
                      onClick={() => {
                        const next = !hideScrollbars;
                        setHideScrollbars(next);
                        localStorage.setItem('titsmart_hide_scrollbars', String(next));
                        document.documentElement.classList.toggle('hide-all-scrollbars', next);
                        triggerToast(next ? 'Đã ẩn thanh cuộn' : 'Đã hiện lại thanh cuộn', 'success');
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        hideScrollbars ? 'bg-[#002060]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                          hideScrollbars ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="material-symbols-outlined text-xl text-primary">view_stream</span>
                        <div>
                          <span className="text-xs font-bold text-slate-800 block">Kiểu hiển thị danh sách & phân trang</span>
                          <span className="text-[11px] text-slate-500">
                            {tablePaginationMode === 'infinite'
                              ? 'Đang bật Cuộn vô tận: Vuốt hoặc cuộn chuột xuống đáy sẽ tự động nạp tiếp dữ liệu.'
                              : 'Đang bật Phân trang truyền thống: Bấm nút chuyển trang Đầu, Trước, Sau, Cuối.'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-200/60 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setTablePaginationMode('infinite');
                            triggerToast('Đã chuyển sang chế độ Cuộn tải thêm (Infinite Scroll)', 'success');
                          }}
                          className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1 cursor-pointer ${
                            tablePaginationMode === 'infinite' ? 'bg-white text-primary shadow-xs' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <span className="material-symbols-outlined text-sm">history_toggle_off</span>
                          <span>Cuộn tải thêm</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTablePaginationMode('pagination');
                            triggerToast('Đã chuyển sang chế độ Phân trang truyền thống', 'success');
                          }}
                          className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1 cursor-pointer ${
                            tablePaginationMode === 'pagination' ? 'bg-white text-primary shadow-xs' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <span className="material-symbols-outlined text-sm">auto_stories</span>
                          <span>Phân trang</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200/70">
                      <span className="text-xs font-semibold text-slate-600">Số lượng dòng nạp mỗi lần:</span>
                      <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg border border-slate-200/60">
                        {[25, 50, 100].map((size) => (
                          <button
                            key={size}
                            type="button"
                            onClick={() => {
                              setTablePageSize(size);
                              triggerToast(`Đã đổi số dòng nạp mỗi lần thành ${size} dòng`, 'success');
                            }}
                            className={`px-3 py-1 text-xs font-bold rounded-md transition-all cursor-pointer ${
                              tablePageSize === size ? 'bg-white text-primary shadow-xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {size} dòng
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div>
                      <span className="text-xs font-bold text-slate-800 block">Kiểu hiển thị chung</span>
                      <span className="text-[11px] text-slate-500">Áp dụng cho các tab có danh sách tương thích.</span>
                    </div>
                    <CustomSelect value={appViewMode} onChange={e => setAppViewMode(e.target.value as typeof appViewMode)} className="h-9 w-44 rounded-md border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700">
                      <option value="grid">Dạng thẻ</option><option value="compact_grid">Thẻ thu gọn</option><option value="table">Bảng gọn</option><option value="table_detailed">Bảng chi tiết</option><option value="kanban">Bảng Kanban</option>
                    </CustomSelect>
                  </div>

                  {/* Row 4: Cho phép tùy chỉnh độ rộng cột bảng dữ liệu */}
                  <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-xl text-slate-600">view_column</span>
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">Cho phép tùy chỉnh độ rộng cột</span>
                        <span className="text-[11px] text-slate-500">
                          {enableTableColumnResize
                            ? 'Bật: Tất cả bảng dữ liệu nghiệp vụ hiển thị tay nắm kéo mép cột để điều chỉnh.'
                            : 'Tắt: Bảng dùng độ rộng chuẩn mặc định, không hiện tay kéo.'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {enableTableColumnResize && (
                        <button
                          type="button"
                          onClick={() => {
                            resetTableColumnWidths();
                            triggerToast('Đã khôi phục toàn bộ độ rộng cột mặc định cho tất cả bảng', 'success');
                          }}
                          className="px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                          title="Khôi phục lại độ rộng chuẩn ban đầu"
                        >
                          Khôi phục mặc định
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const nextVal = !enableTableColumnResize;
                          setEnableTableColumnResize(nextVal);
                          triggerToast(
                            nextVal
                              ? 'Đã BẬT tính năng kéo chỉnh độ rộng cột trên toàn bộ bảng'
                              : 'Đã TẮT tính năng kéo chỉnh độ rộng cột (dùng độ rộng chuẩn)',
                            'success'
                          );
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                          enableTableColumnResize ? 'bg-primary' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                            enableTableColumnResize ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Tùy chọn 6: Hiển thị thanh cuộn ngang có tay kéo cho bảng dữ liệu */}
                  <div className="flex items-center justify-between p-3.5 bg-slate-50/80 rounded-xl border border-slate-200 hover:border-slate-300 transition-colors">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-xl text-slate-600">swap_horiz</span>
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">Hiển thị thanh cuộn ngang cho bảng dữ liệu</span>
                        <span className="text-[11px] text-slate-500">
                          {showTableHorizontalScrollbar
                            ? 'Bật: Tất cả bảng dữ liệu và thanh lọc hiển thị thanh cuộn ngang có tay kéo rõ ràng, dễ cuộn và thao tác.'
                            : 'Tắt: Ẩn thanh cuộn cố định, hỗ trợ cuộn linh hoạt bằng chuột, touchpad và cảm ứng.'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const nextVal = !showTableHorizontalScrollbar;
                          setShowTableHorizontalScrollbar(nextVal);
                          triggerToast(
                            nextVal
                              ? 'Đã BẬT thanh cuộn ngang cho toàn bộ bảng và thanh lọc'
                              : 'Đã TẮT hiển thị thanh cuộn ngang cố định',
                            'success'
                          );
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                          showTableHorizontalScrollbar ? 'bg-primary' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                            showTableHorizontalScrollbar ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: THÔNG BÁO & CHUÔNG */}
            {activeTab === 'notifications' && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900">Thông báo & Chuông điện thoại</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cấu hình nhận chuông cuộc gọi/công việc mới khi tắt ứng dụng và các tiện ích chuông trên app.
                  </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-4">
                  {/* Row 1: Push Notifications */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-xl text-slate-600">notifications_active</span>
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">Chuông điện thoại khi tắt ứng dụng</span>
                        <span className="text-[11px] text-slate-500">Điện thoại vẫn đổ chuông khi có việc mới ngay cả khi tắt màn hình</span>
                      </div>
                    </div>
                    <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-200/60 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePushNotifications(true)}
                        disabled={isRegisteringPush}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          isPushRegistered ? 'bg-white text-emerald-600 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        {isRegisteringPush ? '...' : 'Bật'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTogglePushNotifications(false)}
                        disabled={isRegisteringPush}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          !isPushRegistered ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Tắt
                      </button>
                    </div>
                  </div>

                  {/* Row 2: Bell Icon */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-xl text-slate-600">notifications</span>
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">Nút chuông thông báo nổi</span>
                        <span className="text-[11px] text-slate-500">Hiển thị nút chuông ở góc phải màn hình</span>
                      </div>
                    </div>
                    <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-200/60 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setShowNotificationBell(true);
                          triggerToast('Đã bật nút chuông thông báo nổi', 'success');
                        }}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          showNotificationBell ? 'bg-white text-emerald-600 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Bật
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowNotificationBell(false);
                          triggerToast('Đã ẩn nút chuông thông báo nổi', 'info');
                        }}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          !showNotificationBell ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Tắt
                      </button>
                    </div>
                  </div>

                  {/* Row 3: Auto Notification Popup */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-xl text-slate-600">web_stories</span>
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">Tự động hiện thông báo khi mở ứng dụng</span>
                        <span className="text-[11px] text-slate-500">Bật cửa sổ nhắc việc quan trọng khi vừa đăng nhập</span>
                      </div>
                    </div>
                    <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-200/60 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAutoShowNotificationPopup(true);
                          triggerToast('Đã bật nhắc thông báo khi mở ứng dụng', 'success');
                        }}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          autoShowNotificationPopup ? 'bg-white text-emerald-600 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Bật
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAutoShowNotificationPopup(false);
                          triggerToast('Đã tắt nhắc thông báo khi mở ứng dụng', 'info');
                        }}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          !autoShowNotificationPopup ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Tắt
                      </button>
                    </div>
                  </div>

                  {/* Row 4: Chat Widget */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-xl text-slate-600">forum</span>
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">Nút Chat nội bộ</span>
                        <span className="text-[11px] text-slate-500">Bật/tắt thanh trò chuyện trực tiếp giữa các nhân sự</span>
                      </div>
                    </div>
                    <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-200/60 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setShowChatWidget(true);
                          triggerToast('Đã bật nút Chat nội bộ', 'success');
                        }}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          showChatWidget ? 'bg-white text-emerald-600 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Bật
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowChatWidget(false);
                          triggerToast('Đã ẩn nút Chat nội bộ', 'info');
                        }}
                        className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                          !showChatWidget ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Tắt
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: NHẬT KÝ HOẠT ĐỘNG */}
            {activeTab === 'activity_logs' && canViewLogs && (
              <div className="space-y-4 animate-in fade-in duration-150">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-extrabold text-slate-900">Nhật ký hoạt động hệ thống</h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Theo dõi lịch sử thao tác của các tài khoản và nhân sự trong toàn bộ dự án.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportLogs}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-white border border-slate-200 hover:bg-slate-50 text-emerald-700 flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm text-emerald-600">file_download</span>
                      <span>Xuất Excel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        fetchActivityLogs();
                        triggerToast('Đã tải lại nhật ký mới nhất!', 'info');
                      }}
                      className="p-1.5 rounded-xl text-xs font-bold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 transition-colors shadow-2xs cursor-pointer"
                      title="Làm mới"
                    >
                      <span className="material-symbols-outlined text-base">refresh</span>
                    </button>
                  </div>
                </div>

                {/* Filter Toolbar */}
                <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">search</span>
                    <input
                      type="text"
                      value={logSearchQuery}
                      onChange={(e) => setLogSearchQuery(e.target.value)}
                      placeholder="Tìm hành động, nhân sự..."
                      className="w-full pl-8 pr-2 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-1 focus:ring-primary focus:bg-white focus:outline-none"
                    />
                  </div>

                  <select
                    value={logModuleFilter}
                    onChange={(e) => setLogModuleFilter(e.target.value as ActivityModule)}
                    className="h-8 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="all">Tất cả phân hệ</option>
                    <option value="tasks">Công việc</option>
                    <option value="attendance">Chấm công</option>
                    <option value="expenses">Chi phí</option>
                    <option value="field_logs">Nhật ký hiện trường</option>
                    <option value="library">Thư viện</option>
                    <option value="inventory">Kho</option>
                    <option value="documents">Hồ sơ</option>
                  </select>

                  <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 h-8 text-[11px]">
                    <span className="text-slate-400 font-bold">Từ</span>
                    <input
                      type="date"
                      value={logDateFrom}
                      onChange={(e) => setLogDateFrom(e.target.value)}
                      className="bg-transparent text-slate-700 font-medium focus:outline-none w-24 cursor-pointer"
                    />
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-400 font-bold">Đến</span>
                    <input
                      type="date"
                      value={logDateTo}
                      onChange={(e) => setLogDateTo(e.target.value)}
                      className="bg-transparent text-slate-700 font-medium focus:outline-none w-24 cursor-pointer"
                    />
                  </div>

                  {(logSearchQuery || logModuleFilter !== 'all' || logDateFrom || logDateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogSearchQuery('');
                        setLogModuleFilter('all');
                        setLogDateFrom('');
                        setLogDateTo('');
                        triggerToast('Đã xóa bộ lọc nhật ký', 'info');
                      }}
                      className="px-2.5 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold transition-colors cursor-pointer"
                      title="Xóa bộ lọc"
                    >
                      Xóa lọc
                    </button>
                  )}
                </div>

                {/* Logs List Container */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                  <div className="p-3 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between text-xs text-slate-500 font-medium">
                    <span>Tổng số: <strong className="text-primary font-mono">{filteredLogs.length}</strong> thao tác</span>
                  </div>

                  <div className="max-h-[500px] overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
                    {filteredLogs.length === 0 ? (
                      <div className="p-12 text-center text-slate-400 text-xs">
                        Không tìm thấy nhật ký hoạt động nào phù hợp.
                      </div>
                    ) : (
                      filteredLogs.map((log) => {
                        const timeStr = parseTime(log.timestamp);
                        const dateStr = parseDateKey(log.timestamp);
                        return (
                          <div
                            key={log.id}
                            onClick={() => setSelectedDetailLog(log)}
                            className="p-3 hover:bg-slate-50/80 transition-colors cursor-pointer flex items-start justify-between gap-3"
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <div className="w-8 h-8 rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center text-primary shrink-0 mt-0.5">
                                <span className="material-symbols-outlined text-base">history</span>
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs text-slate-800 font-semibold leading-relaxed break-words">
                                  {log.action}
                                </div>
                                <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400 flex-wrap">
                                  <span className="font-bold text-slate-600">{log.user || 'Hệ thống'}</span>
                                  <span>•</span>
                                  <span className="font-mono text-primary">{log.project || 'Toàn hệ thống'}</span>
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-[11px] font-mono font-bold text-slate-600 block">{timeStr}</span>
                              <span className="text-[10px] text-slate-400">{formatDateLabel(dateStr)}</span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 6: TÀI KHOẢN & MẬT KHẨU */}
            {activeTab === 'account' && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900">
                    {personalTab === 'overview'
                      ? 'Tổng quan cá nhân'
                      : personalTab === 'profile'
                      ? 'Tài khoản'
                      : personalTab === 'attendance'
                      ? 'Chấm công cá nhân'
                      : personalTab === 'leave'
                      ? 'Nghỉ phép cá nhân'
                      : personalTab === 'contract'
                      ? 'Hợp đồng với công ty'
                      : personalTab === 'projects'
                      ? 'Dự án đang tham gia'
                      : personalTab === 'payroll'
                      ? 'Bảng lương cá nhân'
                      : 'Nhật ký cá nhân'}
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {personalTab === 'overview'
                      ? 'Kiểm soát hồ sơ cá nhân, công việc cần xử lý, bảo mật tài khoản và cấu hình đang áp dụng.'
                      : 'Quản lý thông tin đăng nhập và đổi mật khẩu bảo vệ tài khoản của bạn.'}
                  </p>
                </div>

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

                {personalTab === 'profile' && <div className="bg-white rounded-lg border border-slate-200 shadow-2xs p-6 space-y-4">
                  <div className="flex items-center gap-4 pb-4 border-b border-slate-100">
                    <div className="w-16 h-16 rounded-md bg-primary/10 text-primary flex items-center justify-center font-bold text-2xl border border-primary/20 overflow-hidden">
                      {currentEngineer?.avatar ? <img src={currentEngineer.avatar} alt="Ảnh người dùng" className="w-full h-full object-cover" /> : (user?.name ? user.name.charAt(0).toUpperCase() : 'A')}
                    </div>
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">{user?.name || user?.username}</h3>
                      <p className="text-xs text-slate-500">Tên đăng nhập: <strong className="font-mono text-slate-700">{user?.username}</strong></p>
                  <span className="inline-block mt-1 px-2.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-primary border border-blue-200">
                        {user?.role === 'admin' ? 'Quản trị viên (Admin)' : (user?.title || user?.role || 'Nhân viên')}
                      </span>
                    </div>
                  </div>

                  {isEditingProfile && <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-b border-slate-100 pb-4">
                    {([
                      ['name', 'Họ tên', 'text'], ['email', 'Email', 'email'], ['phone', 'Số điện thoại', 'tel'],
                      ['joinDate', 'Ngày vào công ty', 'date'], ['address', 'Địa chỉ', 'text'], ['identityNumber', 'Số CCCD', 'text'],
                      ['emergencyContactName', 'Liên hệ khẩn cấp', 'text'], ['emergencyPhone', 'SĐT khẩn cấp', 'tel'],
                    ] as const).map(([key, label, type]) => (
                      <label key={key} className="block">
                        <span className="mb-1 block text-[10px] font-bold uppercase text-slate-400">{label}</span>
                        <input type={type} value={profileDraft[key]} onChange={e => setProfileDraft(prev => ({ ...prev, [key]: e.target.value }))} className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-primary focus:ring-1 focus:ring-primary/20" />
                      </label>
                    ))}
                    <div className="md:col-span-2 flex justify-end gap-2 pt-1">
                      <button type="button" onClick={() => setIsEditingProfile(false)} disabled={isSavingProfile} className="rounded-md border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Hủy</button>
                      <button type="button" onClick={handleSaveProfile} disabled={isSavingProfile} className="rounded-md bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary/90 disabled:opacity-50">{isSavingProfile ? 'Đang lưu...' : 'Lưu thay đổi'}</button>
                    </div>
                  </div>}

                  {!isEditingProfile && <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-b border-slate-100 pb-4">
                    {[
                      ['Email', user?.email || currentEngineer?.email],
                      ['Số điện thoại', user?.phone || currentEngineer?.phone],
                      ['Ngày vào công ty', currentEngineer?.joinDate],
                      ['Địa chỉ', currentEngineer?.address],
                      ['Số CCCD', currentEngineer?.identityNumber],
                      ['Liên hệ khẩn cấp', currentEngineer?.emergencyContactName],
                      ['SĐT khẩn cấp', currentEngineer?.emergencyPhone],
                    ].map(([label, value]) => (
                      <div key={label} className="border border-slate-200 rounded-md bg-slate-50 px-3 py-2">
                        <div className="text-[10px] font-bold uppercase text-slate-400">{label}</div>
                        <div className="mt-0.5 text-xs font-semibold text-slate-700 break-words">{value || 'Chưa cập nhật'}</div>
                      </div>
                    ))}
                  </div>}
                  {!isEditingProfile && <div className="flex justify-end gap-2 pt-1">
                    <div className="relative min-w-52">
                      <button type="button" onClick={() => setIsAccountActionMenuOpen(open => !open)} className="flex w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-2xs hover:bg-slate-50">
                        <span>Thao tác tài khoản</span><span className="material-symbols-outlined text-base text-slate-500">{isAccountActionMenuOpen ? 'expand_less' : 'expand_more'}</span>
                      </button>
                      {isAccountActionMenuOpen && <div className="absolute right-0 z-30 mt-1 w-full overflow-hidden rounded-md border border-slate-200 bg-white p-1 shadow-lg">
                        <button type="button" onClick={() => { setIsEditingProfile(true); setIsAccountActionMenuOpen(false); }} className="block w-full rounded px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100">Chỉnh sửa thông tin</button>
                        <button type="button" onClick={() => { setIsChangePasswordOpen(true); setIsAccountActionMenuOpen(false); }} className="block w-full rounded px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100">Đổi mật khẩu</button>
                        <button type="button" onClick={() => { setIsConfirmLogoutOpen(true); setIsAccountActionMenuOpen(false); }} className="block w-full rounded px-3 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50">Đăng xuất</button>
                      </div>}
                    </div>
                  </div>}

                </div>}

                {personalTab !== 'overview' && personalTab !== 'profile' && <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-2xs">
                  {personalTab === 'attendance' && (() => {
                    const fmtDt = (v?: string) => {
                      if (!v) return '-';
                      const d = new Date(v);
                      return Number.isNaN(d.getTime()) ? v : d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
                    };
                    const fmtDate = (v?: string) => {
                      if (!v) return '-';
                      const d = new Date(v);
                      return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
                    };
                    return <><h3 className="mb-3 text-base font-extrabold text-slate-800">Chấm công cá nhân</h3><div className="mb-4 grid grid-cols-3 gap-3">{[['Tổng ngày công', personalAttendance.length], ['Đã chấm ra', attendanceCompleted], ['Chưa chấm ra', Math.max(0, personalAttendance.length - attendanceCompleted)]].map(([label, value]) => <div key={String(label)} className="rounded-md border border-slate-200 bg-slate-50 p-3"><div className="text-xs font-semibold text-slate-500">{label}</div><div className="mt-1 text-xl font-bold text-primary tabular-nums">{value}</div></div>)}</div><div className="mb-3 h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-2 bg-primary rounded-full" style={{ width: `${personalAttendance.length ? Math.round(attendanceCompleted / personalAttendance.length * 100) : 0}%` }} /></div>{personalAttendance.slice(0, 20).map((item: any, index) => <div key={item.id || index} className="grid grid-cols-3 gap-3 border-b border-slate-100 py-2 text-xs tabular-nums"><span className="font-medium text-slate-700">{fmtDate(item.checkInTime || item.check_in_time || item.date)}</span><span className="text-slate-600">Vào: {fmtDt(item.checkInTime || item.check_in_time)}</span><span className="text-slate-600">Ra: {fmtDt(item.checkOutTime || item.check_out_time)}</span></div>)}{!personalAttendance.length && <p className="text-xs text-slate-400">Chưa có dữ liệu chấm công trên local.</p>}</>;
                  })()}
                  {personalTab === 'leave' && <><h3 className="mb-3 text-base font-extrabold text-slate-800">Nghỉ phép cá nhân</h3><div className="mb-4 grid grid-cols-3 gap-3">{[['Tổng đơn', personalLeaves.length], ['Đã duyệt', leaveApproved], ['Đang chờ', Math.max(0, personalLeaves.length - leaveApproved)]].map(([label, value]) => <div key={String(label)} className="rounded-md border border-slate-200 bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">{label}</div><div className="mt-1 text-xl font-extrabold text-primary">{value}</div></div>)}</div>{personalLeaves.map((item: any, index) => <div key={item.id || index} className="border-b border-slate-100 py-3 text-xs"><b>{item.leaveType || item.type || 'Nghỉ phép'}</b><span className="ml-3 text-slate-500">{item.startDate || item.start_date || '-'} → {item.endDate || item.end_date || '-'}</span><span className="ml-3 text-primary">{item.status || 'Chờ duyệt'}</span></div>)}{!personalLeaves.length && <p className="text-xs text-slate-400">Chưa có đơn nghỉ phép cá nhân trên local.</p>}</>}
                  {personalTab === 'contract' && <><h3 className="mb-3 text-base font-extrabold text-slate-800">Hợp đồng với công ty</h3><div className="grid grid-cols-2 gap-3 text-xs"><div className="rounded-md bg-slate-50 p-3">Loại hợp đồng: Chưa cập nhật</div><div className="rounded-md bg-slate-50 p-3">Số hợp đồng: Chưa cập nhật</div><div className="rounded-md bg-slate-50 p-3">Ngày ký: Chưa cập nhật</div><div className="rounded-md bg-slate-50 p-3">Ngày kết thúc: Chưa cập nhật</div></div><p className="mt-3 text-xs text-slate-400">Local hiện chưa có bảng dữ liệu hợp đồng.</p></>}
                  {personalTab === 'projects' && <><h3 className="mb-3 text-base font-extrabold text-slate-800">Dự án đang tham gia</h3><div className="mb-4 grid grid-cols-3 gap-3">{[['Tổng dự án', personalProjects.length], ['Tổng công việc', personalTasks.length], ['Hoàn thành', tasksDone]].map(([label, value]) => <div key={String(label)} className="rounded-md border border-slate-200 bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">{label}</div><div className="mt-1 text-xl font-extrabold text-primary">{value}</div></div>)}</div>{personalProjects.map((project: any) => <div key={project.id} className="border-b border-slate-100 py-3 text-xs"><b>{project.name}</b><span className="ml-3 text-slate-500">{project.code || project.id}</span></div>)}{!personalProjects.length && <p className="text-xs text-slate-400">Chưa có dự án được gán.</p>}</>}
                  {personalTab === 'payroll' && <><h3 className="mb-3 text-base font-extrabold text-slate-800">Bảng lương cá nhân</h3><div className="mb-4 grid grid-cols-2 gap-3"><div className="rounded-md border border-slate-200 bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">Số kỳ lương</div><div className="mt-1 text-xl font-extrabold text-primary">{personalPayroll.length}</div></div><div className="rounded-md border border-slate-200 bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">Trạng thái</div><div className="mt-1 text-sm font-extrabold text-primary">{personalPayroll.length ? 'Có dữ liệu' : 'Chưa cập nhật'}</div></div></div>{personalPayroll.map((item: any, index) => <div key={item.id || index} className="grid grid-cols-3 gap-3 border-b border-slate-100 py-3 text-xs"><span>Tháng {item.month || '-'}/{item.year || '-'}</span><span>Thực lĩnh: {item.netSalary || item.net_salary || item.takeHomePay || '-'}</span><span>{item.status || item.signatureStatus || 'Chưa xác nhận'}</span></div>)}{!personalPayroll.length && <p className="text-xs text-slate-400">Chưa có bảng lương cá nhân trên local.</p>}</>}
                  {personalTab === 'journal' && <><h3 className="mb-3 text-base font-extrabold text-slate-800">Nhật ký cá nhân</h3><p className="text-xs text-slate-500">Các thao tác và dữ liệu cá nhân liên quan đến chấm công, nghỉ phép, công việc và bảng lương sẽ hiển thị tại đây.</p></>}
                </div>}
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
