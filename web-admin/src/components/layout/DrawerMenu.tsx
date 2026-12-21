import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { PRIMARY_TABS, SECONDARY_TABS, TabItem } from '../../utils/iconMapping';
import { useAuthStore, isDirector } from '../../services/authStore';
import { useUIStore } from '../../services/uiStore';

interface DrawerMenuProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DrawerMenu: React.FC<DrawerMenuProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const companyName = useUIStore((s) => s.companyName) || 'TITSMART';
  const companyLogo = useUIStore((s) => s.companyLogo) || './logo.png';
  const [isTasksOpen, setIsTasksOpen] = useState(
    ['/tasks-overview', '/work-plan', '/task-assignment', '/my-tasks'].some((p) => location.pathname.startsWith(p))
  );

  if (!isOpen) return null;

  const isAdminOrManager =
    isDirector(user) || ['admin', 'manager', 'pm'].includes(String(user?.role || '').toLowerCase());

  const taskSubTabs = [
    { label: 'Tổng quan', path: '/tasks-overview', icon: 'dashboard' },
    { label: 'Kế hoạch', path: '/work-plan', icon: 'calendar_month' },
    {
      label: 'Dự án',
      path: isAdminOrManager ? '/task-assignment?tab=project_tasks' : '/my-tasks?category=project',
      icon: 'folder_open',
    },
    {
      label: 'Phát sinh',
      path: isAdminOrManager ? '/task-assignment?tab=direct' : '/my-tasks?category=direct',
      icon: 'bolt',
    },
    { label: 'Việc của tôi', path: '/my-tasks?scope=assigned', icon: 'person' },
    { label: 'Việc liên quan', path: '/my-tasks?scope=following', icon: 'visibility' },
  ];

  const handleNav = (path: string) => {
    onClose();
    navigate(path);
  };

  const handleLogout = async () => {
    onClose();
    try {
      await logout();
    } finally {
      navigate('/login', { replace: true });
    }
  };

  const isTabActive = (item: TabItem) => {
    if (item.path === '/dashboard') return location.pathname === '/dashboard' || location.pathname === '/';
    return location.pathname.startsWith(item.path.split('?')[0]);
  };

  return (
    <div className="fixed inset-0 z-[99999] md:hidden flex no-drag-region electron-no-drag">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
        onClick={onClose}
      />

      {/* Drawer Content */}
      <div className="relative w-72 max-w-[80vw] h-full bg-white shadow-2xl flex flex-col z-10 animate-in slide-in-from-left duration-250 border-r border-slate-200">
        {/* Drawer Header */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-[#002060] text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src={companyLogo} alt={companyName} className="w-8 h-8 object-contain rounded-md bg-white p-0.5 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm truncate">{companyName}</h3>
              <p className="text-[10px] text-blue-200 truncate">{user?.name || user?.username || 'Tài khoản'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </div>

        {/* Drawer List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4 custom-scrollbar">
          {/* Section 1: CHÍNH */}
          <div>
            <div className="px-2 pb-1.5 text-[10.5px] font-extrabold text-slate-400 uppercase tracking-wider">
              Phân Hệ Chính
            </div>
            <div className="space-y-1">
              {PRIMARY_TABS.map((item) => {
                const isTasksParent = item.id === 'tasks' || item.label === 'Công việc';
                const active = isTasksParent
                  ? ['/tasks-overview', '/work-plan', '/task-assignment', '/my-tasks'].some((p) => location.pathname.startsWith(p))
                  : isTabActive(item);
                return (
                  <div key={item.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (isTasksParent) {
                          setIsTasksOpen((prev) => !prev);
                          return;
                        }
                        handleNav(item.path);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        active
                          ? 'bg-[#002060] text-white shadow-sm'
                          : 'text-slate-700 hover:bg-slate-100 active:bg-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-base">{item.emoji}</span>
                        <span>{item.label}</span>
                      </div>
                      <span className={`material-symbols-outlined text-base opacity-60 transition-transform ${isTasksParent && isTasksOpen ? 'rotate-90' : ''}`}>
                        chevron_right
                      </span>
                    </button>
                    {isTasksParent && isTasksOpen && (
                      <div className="pl-4 ml-3 border-l-2 border-blue-200 space-y-0.5 py-0.5">
                        {taskSubTabs.map((sub) => {
                          const [subPath, subQuery] = sub.path.split('?');
                          const subActive =
                            location.pathname === subPath &&
                            (!subQuery || location.search.includes(subQuery));
                          return (
                            <button
                              key={sub.path}
                              type="button"
                              onClick={() => handleNav(sub.path)}
                              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                                subActive
                                  ? 'bg-blue-50 text-[#002060] font-bold'
                                  : 'text-slate-600 hover:bg-slate-100 font-medium'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[15px]">{sub.icon}</span>
                              <span>{sub.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 2: KHÁC / MỞ RỘNG */}
          <div>
            <div className="px-2 pb-1.5 text-[10.5px] font-extrabold text-slate-400 uppercase tracking-wider">
              Tính Năng Mở Rộng
            </div>
            <div className="space-y-1">
              {SECONDARY_TABS.map((item) => {
                const active = isTabActive(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.path)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      active
                        ? 'bg-[#002060] text-white shadow-sm'
                        : 'text-slate-700 hover:bg-slate-100 active:bg-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-base">{item.emoji}</span>
                      <span>{item.label}</span>
                    </div>
                    <span className="material-symbols-outlined text-base opacity-60">chevron_right</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Drawer Footer */}
        <div className="p-3 border-t border-slate-100 bg-slate-50 space-y-1">
          <button
            type="button"
            onClick={() => handleNav('/settings')}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-base text-slate-500">settings</span>
            <span>Cài đặt hệ thống</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-base text-rose-500">logout</span>
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>
    </div>
  );
};
