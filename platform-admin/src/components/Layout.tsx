import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { usePlatformAuthStore } from '../services/authStore';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard Sàn', icon: 'space_dashboard' },
  { to: '/companies', label: 'Quản lý Công ty', icon: 'domain' },
  { to: '/billing', label: 'Gói cước & Thanh toán', icon: 'payments' },
  { to: '/audit', label: 'Nhật ký Platform', icon: 'receipt_long' },
];

export const Layout: React.FC = () => {
  const navigate = useNavigate();
  const admin = usePlatformAuthStore((s) => s.admin);
  const signOut = usePlatformAuthStore((s) => s.signOut);
  const [mobileOpen, setMobileOpen] = useState(false);

  const displayAdminName =
    String(admin?.name || '').trim().replace(/^TITSMART\s+Super\s+Admin$/i, 'XD Super Admin') ||
    'XD Super Admin';

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen flex flex-col xd-grid-bg text-[#18181B]">
      {/* Top Operational Header */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#D4D4D8] px-4 lg:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            aria-label="Mở menu điều hướng"
            onClick={() => setMobileOpen(true)}
            className="lg:hidden h-9 w-9 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-[#18181B] flex items-center justify-center cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">menu</span>
          </button>

          <NavLink to="/dashboard" className="flex items-center gap-2.5 min-w-0">
            <span className="px-2 py-1 rounded bg-[#932616] text-white font-mono text-xs font-semibold tracking-wider shrink-0">
              XD
            </span>
            <div className="min-w-0 flex items-baseline gap-2">
              <span className="font-headline text-base font-bold tracking-tight text-[#18181B] truncate">
                XD SAAs
              </span>
              <span className="hidden xl:inline font-mono text-[11px] text-[#52525B] truncate">
                Control Center · Multi-Tenant
              </span>
            </div>
          </NavLink>
        </div>

        {/* Center Top Navigation */}
        <nav className="hidden lg:flex items-center h-14 gap-1">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `h-14 px-3.5 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                  isActive
                    ? 'border-[#932616] bg-[#FFEDE9]/70 text-[#660700]'
                    : 'border-transparent text-[#52525B] hover:text-[#18181B] hover:bg-[#F9FAFB]'
                }`
              }
            >
              <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        {/* Right Admin Info & Logout */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden md:block text-right leading-tight">
            <div className="text-xs font-semibold text-[#18181B] truncate max-w-[160px]">
              {displayAdminName}
            </div>
            <div className="text-[11px] font-mono text-[#52525B] truncate max-w-[180px]">
              {admin?.email || 'superadmin@titsmart.vn'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="h-8 px-3 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#FFEDE9] hover:border-[#932616] hover:text-[#932616] text-xs font-semibold text-[#18181B] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">logout</span>
            <span className="hidden sm:inline">Đăng xuất</span>
          </button>
        </div>
      </header>

      {/* Mobile Light Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/35"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white text-[#18181B] border-r border-[#D4D4D8] flex flex-col h-full z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#D4D4D8]">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-[#932616] text-white font-mono text-xs font-semibold">
                  XD
                </span>
                <div>
                  <div className="font-headline text-sm font-bold text-[#18181B]">XD SAAs</div>
                  <div className="font-mono text-[10px] text-[#52525B]">Control Center · Multi-Tenant</div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng menu"
                onClick={() => setMobileOpen(false)}
                className="h-8 w-8 rounded-md border border-[#D4D4D8] text-[#52525B] hover:text-[#18181B] flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-3 py-2.5 rounded-md text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#FFEDE9] text-[#660700] border border-[#932616]/25'
                        : 'text-[#52525B] hover:bg-[#F9FAFB] hover:text-[#18181B]'
                    }`
                  }
                >
                  <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>

            <div className="p-4 border-t border-[#E4E4E7] bg-[#F9FAFB] space-y-3">
              <div>
                <div className="text-xs font-semibold text-[#18181B] truncate">
                  {displayAdminName}
                </div>
                <div className="text-[11px] font-mono text-[#52525B] truncate">
                  {admin?.email}
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full h-9 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#FFEDE9] hover:border-[#932616] hover:text-[#932616] text-xs font-semibold text-[#18181B] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">logout</span>
                <span>Đăng xuất</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-6 py-6">
        <Outlet />
      </main>
    </div>
  );
};
