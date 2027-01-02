import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUIStore, isModuleAndEntitlementEnabled } from '../../services/uiStore';
import { useAuthStore, hasPermission, isSystemAdmin } from '../../services/authStore';
import { useRealtimeStore } from '../../services/realtimeStore';

interface SubMenuItem {
  label: string;
  to: string;
  icon: string;
  req?: string;
}

interface NavGroup {
  id: string;
  label: string;
  to: string;
  icon: string;
  match: (p: string) => boolean;
  items: SubMenuItem[];
}

export const Header: React.FC = () => {
  const appThemeMode = useUIStore((s) => s.appThemeMode);
  const companyName = useUIStore((s) => s.companyName) || 'TITSMART';
  const companySlogan = useUIStore((s) => s.companySlogan) || 'PROJECT MANAGER';
  const companyLogo = useUIStore((s) => s.companyLogo);
  const navigationConfig = useUIStore((s) => s.navigationConfig);
  const platformEntitlements = useUIStore((s) => s.platformEntitlements);
  const platformEntitlementMap = useUIStore((s) => s.platformEntitlementMap);
  const activeCompanyLogo = companyLogo || './logo.png';
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const engineers = useRealtimeStore((s) => s.engineers);
  const location = useLocation();
  const navigate = useNavigate();
  const [quickQuery, setQuickQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const currentEngineer = engineers.find(
    (e) =>
      (user?.id && e.id === user.id) ||
      (user?.username && e.username === user.username)
  );
  const userAvatarUrl =
    (user as any)?.avatar ||
    (user as any)?.avatarUrl ||
    (currentEngineer as any)?.avatar ||
    (currentEngineer as any)?.avatarUrl ||
    null;

  useEffect(() => {
    setAvatarError(false);
  }, [userAvatarUrl]);

  useEffect(() => {
    setOpenMenuId(null);
    setIsUserMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (appThemeMode !== 'ops_erp') {
    return <header className="w-full h-16 bg-white border-b border-slate-200 sticky top-0 z-[60]" />;
  }

  const isSysAdmin = isSystemAdmin(user);
  const modOn = (mKey: string, subKey?: string) =>
    isModuleAndEntitlementEnabled(navigationConfig, platformEntitlements, platformEntitlementMap, mKey, subKey);

  const navGroups: NavGroup[] = isSysAdmin
    ? [
        {
          id: 'admin',
          label: 'Admin Console',
          to: '/admin',
          icon: 'admin_panel_settings',
          match: (p: string) => p.startsWith('/admin') || p.startsWith('/settings') || p.startsWith('/activity-log'),
          items: [
            { label: 'Tổng quan thiết lập', to: '/admin', icon: 'admin_panel_settings' },
            { label: 'Bật/Tắt Module', to: '/admin?tab=modules', icon: 'view_module' },
            { label: 'Tài khoản Người dùng', to: '/admin?tab=users', icon: 'manage_accounts' },
            { label: 'Ma trận Phân quyền', to: '/admin?tab=roles', icon: 'verified_user' },
            { label: 'Nhật ký Audit', to: '/admin?tab=app_audit', icon: 'history' },
          ],
        },
      ]
    : [
        ...(modOn('dashboard') || modOn('tasks', 'tasks-overview')
          ? [
              {
                id: 'ops',
                label: 'Điều hành',
                to: '/dashboard',
                icon: 'space_dashboard',
                match: (p: string) =>
                  p === '/' || p.startsWith('/dashboard') || p.startsWith('/tasks-overview') || p.startsWith('/activity-log'),
                items: [
                  ...(modOn('dashboard') ? [{ label: 'Tổng quan chung', to: '/dashboard', icon: 'dashboard' }] : []),
                  ...(modOn('tasks', 'tasks-overview') ? [{ label: 'Tổng quan công việc', to: '/tasks-overview', icon: 'monitoring', req: 'VIEW_TASKS' }] : []),
                  { label: 'Nhật ký hoạt động', to: '/activity-log', icon: 'history' },
                ],
              },
            ]
          : []),
        ...(modOn('projects') || modOn('tasks')
          ? [
              {
                id: 'projects',
                label: 'Dự án',
                to: '/projects',
                icon: 'engineering',
                match: (p: string) =>
                  p.startsWith('/projects') ||
                  p.startsWith('/tasks') ||
                  p.startsWith('/task-assignment') ||
                  p.startsWith('/my-tasks') ||
                  p.startsWith('/work-plan') ||
                  p.startsWith('/field-logs') ||
                  p.startsWith('/issues'),
                items: [
                  ...(modOn('projects') ? [{ label: 'Danh sách dự án', to: '/projects', icon: 'account_tree' }] : []),
                  ...(modOn('tasks', 'my-tasks') ? [{ label: 'Việc của tôi', to: '/my-tasks', icon: 'task_alt' }] : []),
                  ...(modOn('tasks', 'task-assignment') ? [{ label: 'Giao việc', to: '/task-assignment', icon: 'assignment_ind', req: 'ASSIGN_TASKS' }] : []),
                  ...(modOn('tasks') ? [{ label: 'Tiến độ công việc', to: '/tasks', icon: 'fact_check', req: 'VIEW_TASKS' }] : []),
                  ...(modOn('tasks', 'work-plan') ? [{ label: 'Kế hoạch công việc', to: '/work-plan', icon: 'calendar_month', req: 'VIEW_TASKS' }] : []),
                  ...(modOn('projects', 'field-logs') ? [{ label: 'Nhật ký hiện trường', to: '/field-logs', icon: 'add_a_photo' }] : []),
                  ...(modOn('tasks', 'issues') ? [{ label: 'Giải quyết sự cố', to: '/issues', icon: 'report_problem' }] : []),
                ],
              },
            ]
          : []),
        ...(modOn('documents') || modOn('finance')
          ? [
              {
                id: 'finance',
                label: 'Tài chính',
                to: '/document-tracking',
                icon: 'receipt_long',
                match: (p: string) => p.startsWith('/document-tracking') || p.startsWith('/cost-plan') || p.startsWith('/office-costs'),
                items: [
                  ...(modOn('documents') ? [{ label: 'Quản lý Hồ sơ', to: '/document-tracking', icon: 'file_present', req: 'VIEW_DOCUMENTS' }] : []),
                  ...(modOn('finance') ? [{ label: 'Chi phí & Mua hàng', to: '/cost-plan', icon: 'shopping_cart' }] : []),
                  ...(modOn('finance', 'EXPENSE') ? [{ label: 'Chi phí & Xuất quỹ', to: '/cost-plan?tab=EXPENSE', icon: 'account_balance_wallet' }] : []),
                  ...(modOn('finance', 'EXPENSE') ? [{ label: 'Chi phí', to: '/office-costs?tab=overview', icon: 'account_balance_wallet' }] : []),
                ],
              },
            ]
          : []),
        ...(modOn('materials')
          ? [
              {
                id: 'materials',
                label: 'Kho VT',
                to: '/materials',
                icon: 'inventory_2',
                match: (p: string) => p.startsWith('/materials'),
                items: [
                  ...(modOn('materials', 'OVERVIEW') ? [{ label: 'Tổng quan Kho', to: '/materials?tab=OVERVIEW', icon: 'analytics', req: 'VIEW_MATERIALS' }] : []),
                  ...(modOn('materials', 'STOCK') ? [{ label: 'Tồn kho hiện tại', to: '/materials?tab=STOCK', icon: 'inventory_2', req: 'VIEW_MATERIALS' }] : []),
                  ...(modOn('materials', 'TRANSACTIONS') ? [{ label: 'Nhật ký nhập / xuất', to: '/materials?tab=TRANSACTIONS', icon: 'swap_horiz', req: 'VIEW_MATERIALS' }] : []),
                  ...(modOn('materials', 'ASSETS') ? [{ label: 'Cấp phát tài sản', to: '/materials?tab=ASSETS', icon: 'handyman', req: 'VIEW_MATERIALS' }] : []),
                ],
              },
            ]
          : []),
        ...(modOn('hr') || modOn('collaboration', 'email')
          ? [
              {
                id: 'hr',
                label: 'Nhân sự',
                to: modOn('hr', 'personnel') ? '/personnel' : modOn('hr') ? '/attendance' : '/email',
                icon: 'group',
                match: (p: string) =>
                  p.startsWith('/personnel') ||
                  p.startsWith('/attendance') ||
                  p.startsWith('/email'),
                items: [
                  ...(modOn('hr', 'personnel') ? [
                    { label: 'Tổng quan Tổ chức', to: '/personnel', icon: 'dashboard', req: 'VIEW_USERS' },
                    { label: 'Phòng ban', to: '/personnel?tab=department', icon: 'corporate_fare', req: 'VIEW_USERS' },
                    { label: 'Danh sách nhân sự', to: '/personnel?tab=list', icon: 'groups', req: 'VIEW_USERS' },
                  ] : []),
                  ...(modOn('hr', 'attendance_gps') || modOn('hr', 'payroll') ? [{ label: 'Chấm công & Bảng lương', to: '/attendance', icon: 'fingerprint' }] : []),
                  ...(modOn('collaboration', 'email') ? [{ label: 'Email nội bộ', to: '/email', icon: 'mail' }] : []),
                ],
              },
            ]
          : []),
      ];

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
    navigate(`/projects?q=${encodeURIComponent(q)}`);
  };

  const userInitial = (user?.name || user?.username || 'U').trim().charAt(0).toUpperCase();

  return (
    <header className="hidden md:flex w-full h-16 bg-white border-b border-[#D4D4D8] sticky top-0 z-[60] shrink-0 px-3 lg:px-4 pr-16 items-center justify-between gap-3">
      <div className="flex items-center gap-4 min-w-0">
        {/* Brand */}
        <button
          type="button"
          onClick={() => navigate(isSysAdmin ? '/admin' : '/dashboard')}
          className="flex items-center gap-2.5 shrink-0 cursor-pointer text-left"
        >
          {activeCompanyLogo ? (
            <div className="w-9 h-9 rounded-[6px] bg-white border border-[#D4D4D8] p-1 flex items-center justify-center shrink-0">
              <img
                src={activeCompanyLogo}
                alt={companyName}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-9 h-9 rounded-[6px] bg-[#932616] text-white flex items-center justify-center shadow-xs shrink-0">
              <span className="material-symbols-outlined text-[20px]">domain</span>
            </div>
          )}
          <div className="leading-tight min-w-0 max-w-[200px] overflow-hidden text-left">
            <div className="font-headline font-bold text-sm text-[#18181B] tracking-tight truncate whitespace-nowrap" title={companyName}>
              {companyName}
            </div>
            <div className="text-[10px] font-sans tabular-nums font-semibold text-[#932616] tracking-wide uppercase truncate whitespace-nowrap" title={companySlogan}>
              {companySlogan}
            </div>
          </div>
        </button>

        {/* 5 Enterprise Underline Nav Tabs with Submenu Dropdowns */}
        <nav ref={navRef} className="flex items-center h-16 shrink-0">
          {navGroups.map((group) => {
            const visibleItems = group.items.filter((sub) => !sub.req || hasPermission(user, sub.req as any));
            if (visibleItems.length === 0) return null;
            const active = group.match(location.pathname);
            const isOpen = openMenuId === group.id;

            return (
              <div
                key={group.id}
                className="relative h-16 flex items-center"
                onMouseEnter={() => setOpenMenuId(group.id)}
                onMouseLeave={() => setOpenMenuId((prev) => (prev === group.id ? null : prev))}
              >
                <button
                  type="button"
                  onClick={() => setOpenMenuId((prev) => (prev === group.id ? null : group.id))}
                  className={`h-16 inline-flex items-center gap-1.5 px-2.5 lg:px-3 text-xs whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#932616] text-[#18181B] font-bold bg-[#F9FAFB]'
                      : 'border-transparent text-[#52525B] hover:text-[#18181B] hover:bg-[#F3F4F6] font-semibold'
                  }`}
                >
                  <span className={`material-symbols-outlined text-[16px] ${active ? 'text-[#932616]' : 'text-[#52525B]'}`}>
                    {group.icon}
                  </span>
                  <span>{group.label}</span>
                  <span className="material-symbols-outlined text-[14px] text-[#52525B]">expand_more</span>
                </button>

                {isOpen && (
                  <div className="absolute left-0 top-full w-56 bg-white border border-[#D4D4D8] rounded-b-xl shadow-lg py-1.5 z-50">
                    {visibleItems.map((sub) => {
                      const [subPath, subQuery] = sub.to.split('?');
                      const isSubActive = subQuery
                        ? location.pathname === subPath && location.search.includes(subQuery)
                        : location.pathname === subPath && !location.search.includes('tab=EXPENSE');
                      return (
                        <button
                          key={sub.to}
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            navigate(sub.to);
                          }}
                          className={`w-full px-3 py-2 text-left text-xs flex items-center gap-2 transition-colors cursor-pointer ${
                            isSubActive
                              ? 'bg-[#F3F4F6] text-[#932616] font-bold'
                              : 'text-[#18181B] hover:bg-[#F3F4F6] font-medium'
                          }`}
                        >
                          <span className={`material-symbols-outlined text-[16px] ${isSubActive ? 'text-[#932616]' : 'text-[#52525B]'}`}>
                            {sub.icon}
                          </span>
                          <span className="truncate">{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Right Utilities */}
      <div className="flex items-center gap-2 shrink-0">
        <form onSubmit={handleSearchSubmit} className="relative block">
          <span className="material-symbols-outlined text-[16px] text-[#52525B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
            search
          </span>
          <input
            type="text"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder="Tìm mã DA, YCMH, PO..."
            className="w-40 lg:w-48 xl:w-56 h-8 pl-8 pr-3 rounded-lg bg-[#F9FAFB] border border-[#D4D4D8] text-xs text-[#18181B] placeholder:text-[#52525B] focus:outline-none focus:border-[#932616] focus:bg-white transition-colors"
          />
        </form>

        {/* Combobox gộp Tài khoản & Cài đặt */}
        <div className="relative" ref={userMenuRef}>
          <button
            type="button"
            onClick={() => setIsUserMenuOpen((prev) => !prev)}
            className="h-8 flex items-center gap-2 pl-1.5 pr-2 rounded-lg border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] cursor-pointer transition-colors"
            title="Tài khoản & Cài đặt"
          >
            {userAvatarUrl && !avatarError ? (
              <img
                src={userAvatarUrl}
                alt={user?.name || user?.username || 'Avatar'}
                onError={() => setAvatarError(true)}
                // allow-badge-border
                className="w-6 h-6 rounded-full object-cover border border-[#D4D4D8] shrink-0"
              />
            ) : (
              <div className="w-6 h-6 rounded-full bg-[#932616] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                {userInitial}
              </div>
            )}
            <div className="hidden xl:block text-left leading-tight">
              <div className="text-[11px] font-bold text-[#18181B] max-w-[110px] truncate">
                {user?.name || user?.username || 'Người dùng'}
              </div>
              <div className="text-[11px] text-[#52525B] max-w-[110px] truncate">
                {user?.title || user?.role || 'Nhân sự'}
              </div>
            </div>
            <span className={`material-symbols-outlined text-[16px] text-[#52525B] transition-transform ${isUserMenuOpen ? 'rotate-180' : ''}`}>
              expand_more
            </span>
          </button>

          {isUserMenuOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-56 bg-white border border-[#D4D4D8] rounded-lg shadow-lg py-1 z-50">
              <div className="px-3 py-2 border-b border-[#E4E4E7] flex items-center gap-2.5">
                {userAvatarUrl && !avatarError ? (
                  <img
                    src={userAvatarUrl}
                    alt={user?.name || user?.username || 'Avatar'}
                    onError={() => setAvatarError(true)}
                    // allow-badge-border
                  className="w-8 h-8 rounded-full object-cover border border-[#D4D4D8] shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#932616] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {userInitial}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#18181B] truncate">
                    {user?.name || user?.username || 'Người dùng'}
                  </div>
                  <div className="text-[11px] text-[#52525B] truncate">
                    {user?.title || user?.role || 'Nhân sự'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsUserMenuOpen(false);
                  navigate('/settings?tab=account');
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-[#18181B] hover:bg-[#F3F4F6] flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-[#2D4A6E]">person</span>
                <span>Tài khoản cá nhân</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsUserMenuOpen(false);
                  navigate('/settings?tab=app_display');
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-[#18181B] hover:bg-[#F3F4F6] flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-[#932616]">palette</span>
                <span>Giao diện &amp; hiển thị</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsUserMenuOpen(false);
                  navigate('/settings');
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-[#18181B] hover:bg-[#F3F4F6] flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-[#2D4A6E]">tune</span>
                <span>Cài đặt hệ thống</span>
              </button>
              <div className="my-1 border-t border-[#E4E4E7]" />
              <button
                type="button"
                onClick={() => {
                  setIsUserMenuOpen(false);
                  logout();
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-[#BA1A1A] hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">logout</span>
                <span>Đăng xuất</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
