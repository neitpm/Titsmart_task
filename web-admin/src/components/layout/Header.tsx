import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useUIStore } from '../../services/uiStore';
import { useAuthStore } from '../../services/authStore';

export const Header: React.FC = () => {
  const appThemeMode = useUIStore((s) => s.appThemeMode);
  const companyName = useUIStore((s) => s.companyName) || 'TITSMART';
  const companySlogan = useUIStore((s) => s.companySlogan) || 'PROJECT MANAGER';
  const companyLogo = useUIStore((s) => s.companyLogo);
  const activeCompanyLogo = companyLogo || './logo.png';
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  const navigate = useNavigate();
  const [quickQuery, setQuickQuery] = useState('');

  if (appThemeMode !== 'ops_erp') {
    return <header className="w-full h-16 bg-white border-b border-slate-200 sticky top-0 z-30" />;
  }

  const navGroups = [
    {
      label: 'Điều hành',
      to: '/dashboard',
      icon: 'space_dashboard',
      match: (p: string) => p === '/' || p.startsWith('/dashboard'),
    },
    {
      label: 'Dự án & Hiện trường',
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
    },
    {
      label: 'Tài chính & Mua hàng',
      to: '/document-tracking',
      icon: 'receipt_long',
      match: (p: string) => p.startsWith('/document-tracking') || p.startsWith('/cost-plan'),
    },
    {
      label: 'Kho vật tư',
      to: '/materials',
      icon: 'inventory_2',
      match: (p: string) => p.startsWith('/materials'),
    },
    {
      label: 'Nhân sự & Cài đặt',
      to: '/personnel',
      icon: 'group',
      match: (p: string) =>
        p.startsWith('/personnel') ||
        p.startsWith('/attendance') ||
        p.startsWith('/settings') ||
        p.startsWith('/account') ||
        p.startsWith('/email') ||
        p.startsWith('/activity-log'),
    },
  ];

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
    navigate(`/projects?q=${encodeURIComponent(q)}`);
  };

  const userInitial = (user?.name || user?.username || 'U').trim().charAt(0).toUpperCase();

  return (
    <header className="hidden md:flex w-full h-16 bg-white border-b border-[#D4D4D8] sticky top-0 z-30 shrink-0 px-3 lg:px-4 pr-16 items-center justify-between gap-4">
      <div className="flex items-center gap-5 min-w-0">
        {/* Brand */}
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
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
          <div className="leading-tight">
            <div className="font-headline font-bold text-sm text-[#18181B] tracking-tight">
              {companyName}
            </div>
            <div className="text-[10px] font-mono font-semibold text-[#932616] tracking-wider uppercase">
              {companySlogan}
            </div>
          </div>
        </button>

        {/* 5 Module Switcher Tabs */}
        <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {navGroups.map((item) => {
            const active = item.match(location.pathname);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#FFEDE9] text-[#660700] font-bold border border-[#932616]/25'
                    : 'text-[#52525B] hover:text-[#18181B] hover:bg-[#F3F4F6] font-semibold border border-transparent'
                }`}
              >
                <span className={`material-symbols-outlined text-[16px] ${active ? 'text-[#932616]' : 'text-[#52525B]'}`}>
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </NavLink>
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

        <button
          type="button"
          onClick={() => navigate('/settings?tab=app_display')}
          className="h-8 px-2.5 rounded-lg border border-[#D4D4D8] bg-[#F9FAFB] hover:bg-[#ECEEF2] text-[#18181B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          title="Cài đặt giao diện & hệ thống"
        >
          <span className="material-symbols-outlined text-[16px] text-[#2D4A6E]">tune</span>
          <span className="hidden xl:inline">Cài đặt</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/settings?tab=account')}
          className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-lg border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] cursor-pointer transition-colors"
          title="Tài khoản cá nhân"
        >
          <div className="w-6 h-6 rounded-full bg-[#932616] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
            {userInitial}
          </div>
          <div className="hidden xl:block text-left leading-tight">
            <div className="text-[11px] font-bold text-[#18181B] max-w-[110px] truncate">
              {user?.name || user?.username || 'Người dùng'}
            </div>
            <div className="text-[10px] text-[#52525B] max-w-[110px] truncate">
              {user?.title || user?.role || 'Nhân sự'}
            </div>
          </div>
        </button>
      </div>
    </header>
  );
};
