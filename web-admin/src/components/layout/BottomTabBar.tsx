import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useUIStore } from '../../services/uiStore';

type BottomTabKey = 'dashboard' | 'projects' | 'tasks' | 'attendance' | 'menu';

interface BottomTab {
  key: BottomTabKey;
  label: string;
  icon: string;
  path?: string;
}

const BOTTOM_TABS: BottomTab[] = [
  { key: 'dashboard', label: 'Tổng quan', icon: 'analytics', path: '/dashboard' },
  { key: 'projects', label: 'Dự án', icon: 'cell_tower', path: '/projects' },
  { key: 'tasks', label: 'Công việc', icon: 'checklist', path: '/my-tasks' },
  { key: 'attendance', label: 'Chấm công', icon: 'fingerprint', path: '/attendance' },
  { key: 'menu', label: 'Menu', icon: 'menu' },
];

// Các đường dẫn coi là đang ở đúng mục đó
const ACTIVE_PATHS: Record<string, string[]> = {
  dashboard: ['/dashboard', '/'],
  projects: ['/projects'],
  tasks: ['/my-tasks', '/task-assignment'],
  attendance: ['/attendance'],
};

export const BottomTabBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const setIsMobileDrawerOpen = useUIStore((s) => s.setIsMobileDrawerOpen);

  const isActive = (key: BottomTabKey) => {
    const paths = ACTIVE_PATHS[key] || [];
    return paths.some((p) => (p === '/' ? location.pathname === '/' : location.pathname.startsWith(p)));
  };

  return (
    <nav
      aria-label="Điều hướng chính"
      className="md:hidden shrink-0 relative z-40 min-h-[56px] bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom,0px)] flex items-stretch justify-around px-1"
    >
      {BOTTOM_TABS.map((tab) => {
        const active = tab.path ? isActive(tab.key) : false;
        const content = (
          <>
            <span className={`material-symbols-outlined text-[22px] leading-none ${active ? 'font-bold' : ''}`}>{tab.icon}</span>
            <span className={`text-[11px] leading-tight truncate max-w-full mt-0.5 ${active ? 'font-extrabold' : 'font-semibold'}`}>{tab.label}</span>
          </>
        );
        const className = `flex-1 min-w-0 flex flex-col items-center justify-center cursor-pointer select-none active:scale-95 transition-all ${
          active ? 'text-[#002060]' : 'text-slate-500 hover:text-slate-700'
        }`;

        if (tab.key === 'menu') {
          return (
            <button key={tab.key} type="button" onClick={() => setIsMobileDrawerOpen(true)} className={className} aria-label="Mở menu">
              {content}
            </button>
          );
        }

        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => tab.path && navigate(tab.path)}
            className={className}
            aria-current={active ? 'page' : undefined}
          >
            {content}
          </button>
        );
      })}
    </nav>
  );
};
