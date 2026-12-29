import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore, isSystemAdmin } from '../services/authStore';
import { useRealtimeStore } from '../services/realtimeStore';
import { useUIStore } from '../services/uiStore';
import { useRoleLevelStore } from '../services/roleLevelStore';
import { useDepartmentStore } from '../services/departmentStore';
import { isTechnicalAdminUser } from '../utils/taskPermission';
import {
  ALL_PERMISSION_GROUPS,
  CATALOG_TYPE_LABELS,
  DEFAULT_INTERNAL_CATALOGS,
  SYSTEM_MODULE_TREE,
} from '../utils/permissionCatalog';
import {
  CompanyAppSettings,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_PROJECT_TYPES,
  fetchCompanyAppSettingsFromCloud,
  saveCompanyAppSettingsToCloud,
} from '../services/appSettingsService';
import { deleteStorageFiles, uploadAttachment } from '../utils/fileUploadHelper';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import { useTableDisplay } from '../components/common/TablePagination';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { Toast } from '../components/common/Toast';
import { SubscriptionPaymentModal } from '../components/common/SubscriptionPaymentModal';
import { AdminModulesPanel } from '../components/admin/AdminModulesPanel';
import { AdminUsersPanel } from '../components/admin/AdminUsersPanel';
import { AdminRoleMatrixPanel } from '../components/admin/AdminRoleMatrixPanel';
import { AppSettingsCompanyTabs } from '../components/settings/AppSettingsCompanyTabs';
import { AppSettingsDomainTabs } from '../components/settings/AppSettingsDomainTabs';
import { AppSettingsSystemTabs } from '../components/settings/AppSettingsSystemTabs';
import { Permission } from '../types';

export type AdminConsoleTab =
  | 'overview'
  | 'modules'
  | 'users'
  | 'roles'
  | 'catalog'
  | 'app_company'
  | 'app_org_roles'
  | 'app_approvals'
  | 'app_attendance'
  | 'app_finance'
  | 'app_inventory'
  | 'app_documents'
  | 'app_projects'
  | 'app_audit'
  | 'app_backup'
  | 'app_sync'
  | 'app_integrations';

const ADMIN_TAB_ITEMS: {
  key: AdminConsoleTab;
  label: string;
  icon: string;
  group: 'core' | 'config' | 'system';
}[] = [
  { key: 'overview', label: 'Tổng quan Thiết lập', icon: 'admin_panel_settings', group: 'core' },
  { key: 'modules', label: 'Bật/Tắt Module & Tab', icon: 'view_module', group: 'core' },
  { key: 'users', label: 'Tài khoản Người dùng', icon: 'manage_accounts', group: 'core' },
  { key: 'roles', label: 'Ma trận Phân quyền', icon: 'verified_user', group: 'core' },
  { key: 'app_company', label: 'Công ty & Thương hiệu', icon: 'domain', group: 'config' },
  { key: 'app_org_roles', label: 'Phòng ban & Cấp bậc', icon: 'groups', group: 'config' },
  { key: 'catalog', label: 'Danh mục dùng chung', icon: 'category', group: 'config' },
  { key: 'app_approvals', label: 'Quy trình phê duyệt', icon: 'approval', group: 'config' },
  { key: 'app_attendance', label: 'Thông số Chấm công', icon: 'fingerprint', group: 'config' },
  { key: 'app_finance', label: 'Thông số Tài chính', icon: 'account_balance_wallet', group: 'config' },
  { key: 'app_inventory', label: 'Thông số Kho VT', icon: 'inventory_2', group: 'config' },
  { key: 'app_documents', label: 'Thông số Hồ sơ', icon: 'folder_open', group: 'config' },
  { key: 'app_projects', label: 'Thông số Dự án', icon: 'assignment', group: 'config' },
  { key: 'app_audit', label: 'Nhật ký Audit Log', icon: 'history', group: 'system' },
  { key: 'app_backup', label: 'Sao lưu / Xuất dữ liệu', icon: 'download', group: 'system' },
  { key: 'app_sync', label: 'Đồng bộ dữ liệu', icon: 'cloud_sync', group: 'system' },
  { key: 'app_integrations', label: 'Tích hợp & Email', icon: 'extension', group: 'system' },
];

export const AdminConsolePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const rawTab = searchParams.get('tab') as AdminConsoleTab | null;
  const activeTab: AdminConsoleTab =
    rawTab && ADMIN_TAB_ITEMS.some((t) => t.key === rawTab) ? rawTab : 'overview';

  const setActiveTab = (tab: AdminConsoleTab) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', tab);
      return next;
    });
    setIsMobileNavOpen(false);
  };

  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [toastState, setToastState] = useState({
    show: false,
    message: '',
    type: 'success' as 'success' | 'info' | 'warning' | 'error',
  });
  const triggerToast = (
    message: string,
    type: 'success' | 'info' | 'warning' | 'error' = 'success'
  ) => {
    setToastState({ show: true, message, type });
    window.setTimeout(() => setToastState((s) => ({ ...s, show: false })), 3000);
  };

  // Stores
  const engineers = useRealtimeStore((s) => s.engineers || []);
  const projects = useRealtimeStore((s) => s.projects || []);
  const tasks = useRealtimeStore((s) => s.tasks || []);
  const materials = useRealtimeStore((s) => s.materials || []);
  const inventoryTransactions = useRealtimeStore((s) => s.inventoryTransactions || []);
  const documents = useRealtimeStore((s) => s.documentTracks || []);
  const activityLogs = useRealtimeStore((s) => s.activityLogs || []);
  const fetchEngineers = useRealtimeStore((s) => s.fetchEngineers);
  const fetchProjects = useRealtimeStore((s) => s.fetchProjects);
  const fetchActivityLogs = useRealtimeStore((s) => s.fetchActivityLogs);
  const fetchDepartments = useDepartmentStore((s) => s.fetchDepartments);

  const {
    companyName,
    companySlogan,
    companyLogo,
    companyHotline,
    companyAddress,
    companyEmail,
    allowDirectFundApproval,
    allowDualCheckerReviewerRole,
    defaultAccountantId,
    defaultAccountantName,
    saveBrandingToCloud,
    navigationConfig,
    platformEntitlements,
    platformEntitlementMap,
    fetchNavigationConfigFromCloud,
    fetchPlatformEntitlementsFromCloud,
  } = useUIStore();
  const [isRenewalModalOpen, setIsRenewalModalOpen] = useState(false);

  const { levels, fetchLevelsFromCloud, addLevel, updateLevel, deleteLevel } = useRoleLevelStore();

  // Branding state
  const [inputCompanyName, setInputCompanyName] = useState(companyName || 'TITSMART');
  const [inputCompanySlogan, setInputCompanySlogan] = useState(companySlogan || 'Project Manager');
  const [inputCompanyLogo, setInputCompanyLogo] = useState<string | null>(companyLogo || null);
  const [inputCompanyHotline, setInputCompanyHotline] = useState(companyHotline || '');
  const [inputCompanyAddress, setInputCompanyAddress] = useState(companyAddress || '');
  const [inputCompanyEmail, setInputCompanyEmail] = useState(companyEmail || '');
  const [savingBranding, setSavingBranding] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Company App Settings
  const [companyAppSettings, setCompanyAppSettings] = useState<CompanyAppSettings>({
    allowDirectFundApproval: Boolean(allowDirectFundApproval),
    allowDualCheckerReviewerRole: Boolean(allowDualCheckerReviewerRole),
    blockSelfApproval: true,
    defaultAccountantId: defaultAccountantId || '',
    defaultAccountantName: defaultAccountantName || '',
    projectTypes: DEFAULT_PROJECT_TYPES,
    expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
    internalCatalogs: DEFAULT_INTERNAL_CATALOGS,
  });
  const [savingCompanySettings, setSavingCompanySettings] = useState(false);
  const [companySettingsError, setCompanySettingsError] = useState<string | null>(null);

  // Catalog state
  const [activeCatalogType, setActiveCatalogType] = useState<string>('project_type');
  const [newCatalogValue, setNewCatalogValue] = useState('');

  // Role level form state (for AppSettingsCompanyTabs org_roles)
  const [activeLevelId, setActiveLevelId] = useState('level1');
  const [isEditingLevel, setIsEditingLevel] = useState(false);
  const [isCreatingLevel, setIsCreatingLevel] = useState(false);
  const [formLevelName, setFormLevelName] = useState('');
  const [formLevelDesc, setFormLevelDesc] = useState('');
  const [formLevelRole, setFormLevelRole] = useState('');
  const [formLevelPerms, setFormLevelPerms] = useState<Permission[]>([]);
  const [savingLevel, setSavingLevel] = useState(false);

  // Audit log filters
  const [logSearchQuery, setLogSearchQuery] = useState('');
  const [logModuleFilter, setLogModuleFilter] = useState('all');
  const [logDateFrom, setLogDateFrom] = useState('');
  const [logDateTo, setLogDateTo] = useState('');

  useEffect(() => {
    void fetchEngineers();
    void fetchProjects();
    void fetchLevelsFromCloud();
    void fetchDepartments();
    void fetchActivityLogs();
    void fetchNavigationConfigFromCloud();
    fetchCompanyAppSettingsFromCloud()
      .then((res) => {
        if (res) {
          setCompanyAppSettings((prev) => ({
            ...prev,
            ...res,
            internalCatalogs: {
              ...DEFAULT_INTERNAL_CATALOGS,
              ...(res.internalCatalogs || {}),
            },
          }));
        }
      })
      .catch(() => {});
  }, []);

  const businessUsers = useMemo(
    () => engineers.filter((e) => !isTechnicalAdminUser(e)),
    [engineers]
  );

  const permissionGroupsForLegacyTabs = useMemo(
    () =>
      ALL_PERMISSION_GROUPS.map((g) => ({
        title: g.title,
        items: g.items.map((i) => ({ key: i.key, label: i.label })),
      })),
    []
  );

  if (!isSystemAdmin(user)) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm font-bold text-rose-700">Chỉ tài khoản Admin Hệ thống mới có quyền truy cập Admin Console.</p>
        <button
          type="button"
          onClick={() => navigate('/dashboard', { replace: true })}
          className="mt-3 px-4 py-1.5 bg-[#002060] text-white text-xs font-bold cursor-pointer"
        >
          Quay về trang làm việc
        </button>
      </div>
    );
  }

  const activeUsersCount = businessUsers.filter((e) => !e.isLocked && !(e as any).is_locked).length;
  const lockedUsersCount = businessUsers.length - activeUsersCount;
  const enabledModulesCount = SYSTEM_MODULE_TREE.filter((m) => {
    if (platformEntitlements && platformEntitlementMap[m.key] === false) return false;
    return navigationConfig?.[m.key] !== false;
  }).length;
  const isCompanyConfigured = Boolean(companyName && companyName.trim() !== '' && companyName !== 'TITSMART');
  const isWorkflowConfigured = Boolean(companyAppSettings.defaultAccountantId || companyAppSettings.defaultCheckerId || companyAppSettings.defaultApproverId);

  const handleUpdateCompanyAppSettings = async (
    patch: Partial<CompanyAppSettings>,
    auditMsg?: string
  ) => {
    setSavingCompanySettings(true);
    setCompanySettingsError(null);
    const next: CompanyAppSettings = { ...companyAppSettings, ...patch };
    try {
      const saved = await saveCompanyAppSettingsToCloud(next, user?.name || user?.username || 'Admin');
      setCompanyAppSettings(saved);
      triggerToast(auditMsg || 'Đã lưu cấu hình hệ thống lên Cloud.', 'success');
    } catch (err: any) {
      setCompanySettingsError(err?.message || 'Lỗi lưu cấu hình');
      triggerToast(err?.message || 'Không lưu được cấu hình!', 'error');
    } finally {
      setSavingCompanySettings(false);
    }
  };

  const handleSaveBranding = async () => {
    setSavingBranding(true);
    try {
      await saveBrandingToCloud({
        companyName: inputCompanyName,
        companySlogan: inputCompanySlogan,
        companyLogo: inputCompanyLogo,
        hotline: inputCompanyHotline,
        address: inputCompanyAddress,
        adminEmail: inputCompanyEmail,
        updatedBy: user?.name || user?.username || 'Admin',
      });
      triggerToast('Đã cập nhật thông tin & thương hiệu công ty.', 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Không lưu được thông tin công ty!', 'error');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await uploadAttachment(file, 'company-branding');
      if (res?.url) setInputCompanyLogo(res.url);
      triggerToast('Đã tải logo mới. Nhấn Lưu thay đổi để áp dụng.', 'info');
    } catch (err: any) {
      triggerToast(err?.message || 'Lỗi tải logo!', 'error');
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logSearchQuery.trim().toLowerCase();
    return activityLogs.filter((l: any) => {
      if (q) {
        const hay = `${l.user || ''} ${l.action || ''} ${l.project || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (logDateFrom || logDateTo) {
        const d = String(l.timestamp || '').slice(0, 10);
        if (logDateFrom && d < logDateFrom) return false;
        if (logDateTo && d > logDateTo) return false;
      }
      return true;
    });
  }, [activityLogs, logSearchQuery, logDateFrom, logDateTo]);

  const auditPagination = useTableDisplay(
    filteredLogs,
    `${logSearchQuery}|${logModuleFilter}|${logDateFrom}|${logDateTo}`,
    'admin-audit-logs'
  );

  const handleExportLogs = async () => {
    await exportToStyledExcel({
      fileName: `Audit_Log_${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'Audit Log',
      title: 'NHẬT KÝ HOẠT ĐỘNG & AUDIT HỆ THỐNG',
      columns: [
        { header: 'Thời gian', key: 'timestamp', width: 22 },
        { header: 'Người thực hiện', key: 'user', width: 24 },
        { header: 'Phân hệ / Dự án', key: 'project', width: 24 },
        { header: 'Nội dung', key: 'action', width: 60 },
      ],
      data: filteredLogs.map((l: any) => ({
        timestamp: l.timestamp || '',
        user: l.user || '',
        project: l.project || '',
        action: l.action || '',
      })),
    });
    triggerToast('Đã xuất file Excel Nhật ký hệ thống.', 'success');
  };

  const currentCatalogList = useMemo(() => {
    const map = companyAppSettings.internalCatalogs || DEFAULT_INTERNAL_CATALOGS;
    return map[activeCatalogType] || DEFAULT_INTERNAL_CATALOGS[activeCatalogType] || [];
  }, [companyAppSettings.internalCatalogs, activeCatalogType]);

  const handleAddCatalogItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = newCatalogValue.trim();
    if (!val || currentCatalogList.includes(val)) return;
    const nextCatalogs = {
      ...DEFAULT_INTERNAL_CATALOGS,
      ...(companyAppSettings.internalCatalogs || {}),
      [activeCatalogType]: [...currentCatalogList, val],
    };
    setNewCatalogValue('');
    await handleUpdateCompanyAppSettings(
      {
        internalCatalogs: nextCatalogs,
        ...(activeCatalogType === 'project_type' ? { projectTypes: nextCatalogs.project_type } : {}),
        ...(activeCatalogType === 'cost_type' ? { expenseCategories: nextCatalogs.cost_type } : {}),
      },
      `Đã thêm "${val}" vào danh mục.`
    );
  };

  const handleRemoveCatalogItem = async (val: string) => {
    const nextList = currentCatalogList.filter((item) => item !== val);
    const nextCatalogs = {
      ...DEFAULT_INTERNAL_CATALOGS,
      ...(companyAppSettings.internalCatalogs || {}),
      [activeCatalogType]: nextList,
    };
    await handleUpdateCompanyAppSettings(
      {
        internalCatalogs: nextCatalogs,
        ...(activeCatalogType === 'project_type' ? { projectTypes: nextCatalogs.project_type } : {}),
        ...(activeCatalogType === 'cost_type' ? { expenseCategories: nextCatalogs.cost_type } : {}),
      },
      `Đã xóa "${val}" khỏi danh mục.`
    );
  };

  const currentTabMeta = ADMIN_TAB_ITEMS.find((t) => t.key === activeTab);

  return (
    <div className="flex flex-col h-full bg-[#F4F6F9] overflow-hidden">
      <Toast
        show={toastState.show}
        message={toastState.message}
        type={toastState.type}
        onClose={() => setToastState((s) => ({ ...s, show: false }))}
      />

      {/* Top Header Bar */}
      <div className="bg-white border-b border-slate-200 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3 shrink-0 pr-24 md:pr-28">
        <div className="flex items-center gap-2.5 min-w-0">
          <MobileMenuTrigger />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 bg-[#002060] text-white text-[10px] font-bold uppercase tracking-wider shrink-0">
                ADMIN CONSOLE
              </span>
              <h1 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {currentTabMeta?.label || 'Thiết lập Hệ thống'}
              </h1>
            </div>
            <p className="text-[11px] text-slate-500 truncate hidden sm:block">
              Không gian cấu hình hệ thống dành riêng cho Quản trị viên — Tách bạch hoàn toàn với dữ liệu vận hành.
            </p>
          </div>
        </div>

        {/* Mobile quick tab switcher */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsMobileNavOpen((v) => !v)}
            className="md:hidden h-10 px-3 border border-slate-200 bg-white text-xs font-bold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">tune</span>
            <span>Mục cấu hình</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
            className="hidden sm:inline-flex h-8 px-3 border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-xs font-bold text-slate-700 items-center gap-1 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px]">logout</span>
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>

      {/* Mobile Drawer Nav */}
      {isMobileNavOpen && (
        <div className="md:hidden bg-white border-b border-slate-200 p-2 max-h-72 overflow-y-auto grid grid-cols-2 gap-1.5 shrink-0">
          {ADMIN_TAB_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveTab(item.key)}
              className={`min-h-[42px] px-2.5 py-2 border text-left text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                activeTab === item.key
                  ? 'border-[#002060] bg-[#002060] text-white'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <span className="material-symbols-outlined text-[15px] shrink-0">{item.icon}</span>
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Body with Sidebar */}
      <div className="flex flex-1 overflow-hidden">
        <aside className="hidden md:flex w-60 bg-white border-r border-slate-200 flex-col justify-between shrink-0 overflow-y-auto custom-scrollbar p-2.5">
          <div className="space-y-4">
            {([
              ['core', 'Thiết lập cốt lõi'],
              ['config', 'Cấu hình Doanh nghiệp'],
              ['system', 'Giám sát & Dữ liệu'],
            ] as const).map(([grpKey, grpTitle]) => (
              <div key={grpKey} className="space-y-1">
                <div className="px-2 text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                  {grpTitle}
                </div>
                {ADMIN_TAB_ITEMS.filter((i) => i.group === grpKey).map((item) => {
                  const active = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveTab(item.key)}
                      className={`w-full px-2.5 py-2 text-xs text-left flex items-center gap-2 border-l-[3px] transition-colors cursor-pointer ${
                        active
                          ? 'border-l-[#002060] bg-slate-100 text-[#002060] font-bold'
                          : 'border-l-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[17px] shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="mt-4 p-2.5 border border-slate-200 bg-slate-50 text-[11px] text-slate-600 space-y-0.5">
            <div className="font-bold text-slate-800 truncate">{user?.name || 'Quản trị viên'}</div>
            <div className="font-mono text-[10px] text-slate-500">System Admin · Chỉ thiết lập</div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 custom-scrollbar pb-20 md:pb-6">
          {/* Banner nhắc gia hạn gói thuê bao khi còn <= 7 ngày hoặc đang có hóa đơn pending */}
          {((typeof platformEntitlements?.daysRemaining === 'number' &&
            platformEntitlements.daysRemaining <= 7) ||
            platformEntitlements?.pendingInvoice) && (
            <div className="bg-amber-50 border border-amber-300 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-amber-700 text-xl mt-0.5">warning</span>
                <div className="text-xs">
                  <div className="font-extrabold text-amber-950">
                    {typeof platformEntitlements?.daysRemaining === 'number' &&
                    platformEntitlements.daysRemaining <= 0
                      ? 'Gói thuê bao của doanh nghiệp đã đến hạn hoặc quá hạn'
                      : `Gói thuê bao sắp hết hạn (còn ${platformEntitlements?.daysRemaining ?? '?'} ngày)`}
                  </div>
                  <div className="text-amber-800 mt-0.5">
                    {platformEntitlements?.company?.expiryDate
                      ? `Ngày hết hạn: ${new Date(platformEntitlements.company.expiryDate).toLocaleDateString('vi-VN')}. `
                      : ''}
                    {platformEntitlements?.pendingInvoice
                      ? `Có hóa đơn chờ thanh toán ${platformEntitlements.pendingInvoice.invoice_code} (${Math.round(
                          Number(platformEntitlements.pendingInvoice.amount_vnd || 0)
                        ).toLocaleString('vi-VN')} đ).`
                      : 'Vui lòng gia hạn sớm qua VietQR để tránh gián đoạn truy cập toàn công ty.'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRenewalModalOpen(true)}
                className="h-9 px-4 bg-[#002060] hover:bg-[#00184a] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[16px]">qr_code_2</span>
                <span>Thanh toán gia hạn (VietQR)</span>
              </button>
            </div>
          )}

          {/* Màn hình 1: Tổng quan Thiết lập */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Chào mừng đến Admin Console — {companyName || 'TITSMART'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Thiết lập sẵn các module, tài khoản nhân sự và bộ quyền để người dùng cuối đăng nhập sử dụng ngay.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('users')}
                  className="h-9 px-4 bg-[#002060] hover:bg-[#00184a] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]">person_add</span>
                  <span>Tạo tài khoản Người dùng</span>
                </button>
              </div>

              {/* 4 Status Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-500 uppercase">Thông tin công ty</span>
                      <span className={`px-1.5 py-0.5 border text-[10px] font-bold ${isCompanyConfigured ? 'bg-white border-emerald-300 text-emerald-700' : 'bg-white border-slate-200 text-amber-700'}`}>
                        {isCompanyConfigured ? 'Đã cấu hình' : 'Mặc định'}
                      </span>
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 mt-2 truncate">{companyName || 'TITSMART'}</div>
                    <div className="text-[11px] text-slate-500 truncate">{companySlogan || 'Chưa đặt slogan'}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('app_company')}
                    className="text-xs font-bold text-[#002060] hover:underline text-left cursor-pointer"
                  >
                    Cấu hình thương hiệu &amp; Logo →
                  </button>
                </div>

                <div className="bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-500 uppercase">Tài khoản người dùng</span>
                      <span className="px-1.5 py-0.5 border border-slate-200 bg-white text-[10px] font-mono font-bold text-slate-700">
                        {businessUsers.length} user
                      </span>
                    </div>
                    <div className="text-lg font-extrabold font-mono text-slate-900 mt-2">
                      {activeUsersCount} hoạt động
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {lockedUsersCount} tài khoản đang khóa (không tính Admin)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('users')}
                    className="text-xs font-bold text-[#002060] hover:underline text-left cursor-pointer"
                  >
                    Quản lý &amp; Tạo tài khoản →
                  </button>
                </div>

                <div className="bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-500 uppercase">Module đang bật</span>
                      <span className="px-1.5 py-0.5 border border-emerald-300 bg-white text-[10px] font-mono font-bold text-emerald-700">
                        {enabledModulesCount}/{SYSTEM_MODULE_TREE.length}
                      </span>
                    </div>
                    <div className="text-lg font-extrabold font-mono text-slate-900 mt-2">
                      {enabledModulesCount} phân hệ
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Bật/tắt chức năng &amp; tab con toàn công ty
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('modules')}
                    className="text-xs font-bold text-[#002060] hover:underline text-left cursor-pointer"
                  >
                    Mở Bật/Tắt Module →
                  </button>
                </div>

                <div className="bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-500 uppercase">Luồng phê duyệt</span>
                      <span className={`px-1.5 py-0.5 border text-[10px] font-bold ${isWorkflowConfigured ? 'bg-white border-emerald-300 text-emerald-700' : 'bg-white border-slate-200 text-amber-700'}`}>
                        {isWorkflowConfigured ? 'Đã gán mặc định' : 'Chưa gán'}
                      </span>
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 mt-2 truncate">
                      {companyAppSettings.defaultAccountantName || 'Chưa chọn Kế toán mặc định'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {levels.length} cấp bậc phê duyệt đang áp dụng
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('app_approvals')}
                    className="text-xs font-bold text-[#002060] hover:underline text-left cursor-pointer"
                  >
                    Thiết lập Quy trình duyệt →
                  </button>
                </div>
              </div>

              {/* Quick shortcuts grid */}
              <div className="bg-white border border-slate-200 p-4 space-y-3">
                <div className="text-xs font-extrabold text-slate-800 uppercase">Lối tắt Thiết lập Nhanh</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {([
                    { key: 'modules', title: '1. Bật/Tắt Module', desc: 'Điều chỉnh 10 nhóm chức năng & tab con', icon: 'view_module' },
                    { key: 'users', title: '2. Tài khoản Người dùng', desc: 'Tạo user, gán vai trò mẫu & phạm vi dự án', icon: 'person_add' },
                    { key: 'roles', title: '3. Ma trận Phân quyền', desc: 'Xem/Thêm/Sửa/Xóa/Duyệt/Ký số theo vai trò', icon: 'verified_user' },
                    { key: 'catalog', title: '4. Danh mục dùng chung', desc: 'Loại dự án, chi phí, vật tư, tài liệu', icon: 'category' },
                  ] as const).map((card) => (
                    <button
                      key={card.key}
                      type="button"
                      onClick={() => setActiveTab(card.key)}
                      className="p-3 border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-[#002060] text-left transition-colors cursor-pointer space-y-1"
                    >
                      <div className="flex items-center gap-2 text-xs font-bold text-[#002060]">
                        <span className="material-symbols-outlined text-[18px]">{card.icon}</span>
                        <span>{card.title}</span>
                      </div>
                      <p className="text-[11px] text-slate-500">{card.desc}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Màn hình 2: Bật/Tắt Module & Tab con */}
          {activeTab === 'modules' && <AdminModulesPanel onToast={triggerToast} />}

          {/* Màn hình 3: Quản lý Tài khoản Người dùng */}
          {activeTab === 'users' && <AdminUsersPanel onToast={triggerToast} />}

          {/* Màn hình 4: Ma trận Phân quyền Chi tiết */}
          {activeTab === 'roles' && <AdminRoleMatrixPanel onToast={triggerToast} />}

          {/* Danh mục dùng chung */}
          {activeTab === 'catalog' && (
            <div className="bg-white border border-slate-200 p-4 space-y-4">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 uppercase">Danh mục Dùng chung toàn Doanh nghiệp</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Quản lý các giá trị chuẩn cho Loại dự án, Loại chi phí, Loại vật tư, Loại tài liệu và Trạng thái công việc.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
                {CATALOG_TYPE_LABELS.map((ct) => (
                  <button
                    key={ct.key}
                    type="button"
                    onClick={() => setActiveCatalogType(ct.key)}
                    className={`px-3 py-1.5 border text-xs font-bold cursor-pointer ${
                      activeCatalogType === ct.key
                        ? 'bg-[#002060] text-white border-[#002060]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {ct.label}
                  </button>
                ))}
              </div>
              <form onSubmit={handleAddCatalogItem} className="flex gap-2">
                <input
                  type="text"
                  value={newCatalogValue}
                  onChange={(e) => setNewCatalogValue(e.target.value)}
                  placeholder="Nhập giá trị danh mục mới..."
                  className="flex-1 max-w-sm h-8 px-2.5 border border-slate-200 text-xs focus:outline-none focus:border-[#002060]"
                />
                <button
                  type="submit"
                  disabled={!newCatalogValue.trim() || savingCompanySettings}
                  className="h-8 px-3.5 bg-[#002060] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  + Thêm mục
                </button>
              </form>
              <div className="divide-y divide-slate-100 border border-slate-200">
                {currentCatalogList.map((val) => (
                  <div key={val} className="px-3 py-2 flex items-center justify-between text-xs bg-white">
                    <span className="font-semibold text-slate-800">{val}</span>
                    <button
                      type="button"
                      onClick={() => void handleRemoveCatalogItem(val)}
                      className="text-rose-600 hover:underline text-[11px] font-bold cursor-pointer"
                    >
                      Xóa
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Hidden logo input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleLogoUpload}
            className="hidden"
          />

          {/* Tabs cấu hình gom từ SettingsPage */}
          {(activeTab === 'app_company' || activeTab === 'app_org_roles' || activeTab === 'app_approvals') && (
            <div className="bg-white border border-slate-200">
              <AppSettingsCompanyTabs
                activeKey={activeTab}
                canEditCompany={true}
                canViewOrg={true}
                canManageRoles={true}
                canManageApprovals={true}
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
                engineers={businessUsers}
                levels={levels}
                activeLevelId={activeLevelId}
                setActiveLevelId={setActiveLevelId}
                isEditingLevel={isEditingLevel}
                isCreatingLevel={isCreatingLevel}
                onStartCreateLevel={() => {
                  setIsCreatingLevel(true);
                  setIsEditingLevel(false);
                  setFormLevelName('');
                  setFormLevelDesc('');
                  setFormLevelRole('');
                  setFormLevelPerms(['VIEW_PROJECTS', 'VIEW_TASKS']);
                }}
                onStartEditLevel={(lvl) => {
                  setIsCreatingLevel(false);
                  setIsEditingLevel(true);
                  setActiveLevelId(lvl.id);
                  setFormLevelName(lvl.name);
                  setFormLevelDesc(lvl.description || '');
                  setFormLevelRole(lvl.defaultRoleName || '');
                  setFormLevelPerms([...(lvl.permissions || [])]);
                }}
                onCancelEditLevel={() => {
                  setIsCreatingLevel(false);
                  setIsEditingLevel(false);
                }}
                onDeleteLevel={async (lvl) => {
                  await deleteLevel(lvl.id, user?.name || 'Admin');
                  triggerToast(`Đã xóa cấp bậc "${lvl.name}"`, 'info');
                }}
                formLevelName={formLevelName}
                setFormLevelName={setFormLevelName}
                formLevelDesc={formLevelDesc}
                setFormLevelDesc={setFormLevelDesc}
                formLevelRole={formLevelRole}
                setFormLevelRole={setFormLevelRole}
                formLevelPerms={formLevelPerms}
                setFormLevelPerms={setFormLevelPerms}
                savingLevel={savingLevel}
                onSaveRoleLevel={async (e) => {
                  e.preventDefault();
                  setSavingLevel(true);
                  try {
                    if (isCreatingLevel) {
                      await addLevel(
                        {
                          name: formLevelName.trim(),
                          description: formLevelDesc.trim(),
                          defaultRoleName: formLevelRole.trim(),
                          permissions: formLevelPerms,
                        },
                        user?.name || 'Admin'
                      );
                    } else {
                      await updateLevel(
                        activeLevelId,
                        {
                          name: formLevelName.trim(),
                          description: formLevelDesc.trim(),
                          defaultRoleName: formLevelRole.trim(),
                          permissions: formLevelPerms,
                        },
                        user?.name || 'Admin'
                      );
                    }
                    setIsCreatingLevel(false);
                    setIsEditingLevel(false);
                    triggerToast('Đã lưu cấp bậc.', 'success');
                  } finally {
                    setSavingLevel(false);
                  }
                }}
                permissionGroups={permissionGroupsForLegacyTabs}
                companySettings={companyAppSettings}
                savingCompanySettings={savingCompanySettings}
                companySettingsError={companySettingsError}
                onUpdateCompanySettings={handleUpdateCompanyAppSettings}
                activityLogs={activityLogs}
              />
            </div>
          )}

          {(activeTab === 'app_attendance' ||
            activeTab === 'app_finance' ||
            activeTab === 'app_inventory' ||
            activeTab === 'app_documents' ||
            activeTab === 'app_projects') && (
            <div className="bg-white border border-slate-200">
              <AppSettingsDomainTabs
                activeKey={activeTab}
                user={user}
                canAccessAttendance={true}
                canAccessFinance={true}
                canAccessInventory={true}
                canAccessDocuments={true}
                canAccessProjects={true}
                canEditCompanyConfig={true}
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
            </div>
          )}

          {(activeTab === 'app_sync' ||
            activeTab === 'app_integrations' ||
            activeTab === 'app_backup' ||
            activeTab === 'app_audit') && (
            <div className="bg-white border border-slate-200">
              <AppSettingsSystemTabs
                activeKey={activeTab}
                canAccessSystemAdmin={true}
                canExportData={true}
                canViewAudit={true}
                isPushRegistered={false}
                projects={projects}
                tasks={tasks}
                materials={materials}
                engineers={businessUsers}
                activityLogs={activityLogs}
                filteredLogs={filteredLogs}
                auditPagination={auditPagination}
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
            </div>
          )}
        </main>
      </div>
      <SubscriptionPaymentModal
        isOpen={isRenewalModalOpen}
        onClose={() => setIsRenewalModalOpen(false)}
        initialInvoice={platformEntitlements?.pendingInvoice}
        companyName={platformEntitlements?.company?.name || companyName}
        expiryDate={platformEntitlements?.company?.expiryDate}
        onPaymentSuccess={async () => {
          await fetchPlatformEntitlementsFromCloud(user?.companyId, user?.email);
          triggerToast('Gia hạn gói dịch vụ qua VietQR thành công!', 'success');
          window.setTimeout(() => setIsRenewalModalOpen(false), 1200);
        }}
      />
    </div>
  );
};
