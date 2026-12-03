import React from 'react';
import { useUIStore } from '../../services/uiStore';

export const MobileMenuTrigger: React.FC<{ className?: string }> = ({ className = '' }) => {
  const setIsMobileDrawerOpen = useUIStore(state => state.setIsMobileDrawerOpen);

  return (
    <button
      type="button"
      onClick={() => setIsMobileDrawerOpen(true)}
      className={`md:hidden p-1 mr-1.5 rounded-lg text-primary hover:bg-slate-100 flex items-center justify-center shrink-0 active:scale-95 cursor-pointer ${className}`}
      title="Mở menu hệ thống"
    >
      <span className="material-symbols-outlined text-2xl font-bold">menu</span>
    </button>
  );
};
