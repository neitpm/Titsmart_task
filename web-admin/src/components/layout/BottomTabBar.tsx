import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { PRIMARY_TABS, TabItem } from '../../utils/iconMapping';

interface BottomTabBarProps {
  onOpenDrawer: () => void;
}

export const BottomTabBar: React.FC<BottomTabBarProps> = ({ onOpenDrawer }) => {
  const navigate = useNavigate();
  const location = useLocation();

  const isTabActive = (item: TabItem) => {
    if (item.path === '/dashboard') return location.pathname === '/dashboard' || location.pathname === '/';
    return location.pathname.startsWith(item.path.split('?')[0]);
  };

  return (
    <div className="md:hidden fixed bottom-0 left-0 right-0 z-[9990] bg-white border-t border-slate-200 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] h-[56px] px-1 flex items-center justify-around no-drag-region electron-no-drag pb-[env(safe-area-inset-bottom,0px)]">
      {PRIMARY_TABS.map((tab) => {
        const active = isTabActive(tab);
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => navigate(tab.path)}
            className={`flex-1 flex flex-col items-center justify-center py-1 cursor-pointer transition-all active:scale-95 ${
              active ? 'text-[#002060] font-extrabold' : 'text-slate-400 font-semibold hover:text-slate-600'
            }`}
          >
            <span className={`material-symbols-outlined text-[20px] transition-transform ${active ? 'scale-110' : ''}`}>
              {tab.icon}
            </span>
            <span className="text-[10px] tracking-tight leading-tight mt-0.5 truncate max-w-[56px]">
              {tab.label}
            </span>
          </button>
        );
      })}

      {/* Hamburger Drawer Menu Trigger */}
      <button
        type="button"
        onClick={onOpenDrawer}
        className="flex-1 flex flex-col items-center justify-center py-1 text-slate-500 font-semibold hover:text-slate-900 cursor-pointer active:scale-95 transition-all"
        title="Mở menu danh sách tính năng"
      >
        <span className="material-symbols-outlined text-[20px]">menu</span>
        <span className="text-[10px] tracking-tight leading-tight mt-0.5 truncate">Menu</span>
      </button>
    </div>
  );
};
