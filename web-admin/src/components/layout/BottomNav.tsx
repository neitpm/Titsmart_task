import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuthStore, isSystemAdmin, isDirector, hasPermission } from '../../services/authStore';
import { useUIStore, isModuleAndEntitlementEnabled } from '../../services/uiStore';

export const BottomNav: React.FC = () => {
  const appThemeMode = useUIStore((s) => s.appThemeMode);
  const navigationConfig = useUIStore((s) => s.navigationConfig);
  const platformEntitlements = useUIStore((s) => s.platformEntitlements);
  const platformEntitlementMap = useUIStore((s) => s.platformEntitlementMap);
  const isOpsErp = appThemeMode === 'ops_erp';
  const isModern = appThemeMode === 'modern';
  const location = useLocation();
  const user = useAuthStore(state => state.user);
  const isSystemAdminUser = isSystemAdmin(user);
  const isDirectorUser = isDirector(user);
  const isAdmin = isDirectorUser || isSystemAdminUser || user?.role === 'pm' || hasPermission(user, 'ASSIGN_TASKS');

  const defaultTaskPath = isAdmin ? '/tasks-overview' : '/my-tasks';

  const modOn = (mKey: string, subKey?: string) =>
    isModuleAndEntitlementEnabled(navigationConfig, platformEntitlements, platformEntitlementMap, mKey, subKey);

  const navItems = isSystemAdminUser
    ? [
        { label: 'Admin', path: '/admin', icon: 'admin_panel_settings', tabKey: 'overview' },
        { label: 'Module', path: '/admin?tab=modules', icon: 'view_module', tabKey: 'modules' },
        { label: 'Tài khoản', path: '/admin?tab=users', icon: 'manage_accounts', tabKey: 'users' },
        { label: 'Phân quyền', path: '/admin?tab=roles', icon: 'verified_user', tabKey: 'roles' },
      ]
    : [
        ...(modOn('dashboard') ? [{ label: 'Trang chủ', path: '/', icon: 'dashboard', exact: true }] : []),
        ...(modOn('projects') ? [{ label: 'Dự án', path: '/projects', icon: 'account_tree', exact: false }] : []),
        ...(modOn('tasks') ? [{ label: 'Công việc', path: defaultTaskPath, icon: 'task', exact: false }] : []),
        ...(modOn('hr') && (modOn('hr', 'attendance_gps') || modOn('hr', 'payroll'))
          ? [{ label: 'Chấm công', path: '/attendance', icon: 'fingerprint', exact: false }]
          : []),
        { label: 'Cá nhân', path: '/settings?tab=account', icon: 'person', exact: false }
      ];

  const searchTab = new URLSearchParams(location.search).get('tab');

  return (
    <div className={`md:hidden fixed bottom-0 left-0 right-0 bg-white border-t ${isSystemAdminUser || isOpsErp ? 'border-[#D4D4D8]' : 'border-slate-200'} z-50 flex justify-around items-center px-1 pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-4px_12px_rgba(0,0,0,0.05)] h-[calc(64px+env(safe-area-inset-bottom,0px))]`}>
      {navItems.map((item: any) => {
        const isActive = item.tabKey
          ? location.pathname === '/admin' && (item.tabKey === 'overview' ? (!searchTab || searchTab === 'overview') : searchTab === item.tabKey)
          : item.exact
            ? location.pathname === item.path
            : location.pathname.startsWith(item.path.split('?')[0]);

        const useAdminErpColor = isSystemAdminUser || isOpsErp;

        return (
          <NavLink
            key={item.label}
            to={item.path}
            className={`flex flex-col items-center justify-center flex-1 min-h-[44px] h-full select-none transition-colors ${
              isActive ? (useAdminErpColor ? 'text-[#932616]' : isModern ? 'text-[#0D9488]' : 'text-[#002060]') : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <div
              className={`flex items-center justify-center w-9 h-7 mb-0.5 transition-colors ${
                useAdminErpColor
                  ? isActive
                    ? 'rounded-lg bg-[#F9FAFB] text-[#932616]'
                    : 'rounded-lg bg-transparent'
                  : isModern
                    ? isActive
                      ? 'rounded-lg bg-teal-50 text-[#0D9488]'
                      : 'rounded-lg bg-transparent'
                    : isActive
                      ? 'rounded-none bg-blue-50 border-t-2 border-[#002060]'
                      : 'rounded-none bg-transparent'
              }`}
            >
              <span className={`material-symbols-outlined text-[22px] ${isActive ? 'font-bold' : ''}`}>
                {item.icon}
              </span>
            </div>
            <span className={`text-[10px] font-medium leading-none ${isActive ? (useAdminErpColor ? 'font-bold text-[#932616]' : isModern ? 'font-bold text-[#0D9488]' : 'font-bold text-[#002060]') : 'text-slate-500'}`}>
              {item.label}
            </span>
          </NavLink>
        );
      })}
    </div>
  );
};
