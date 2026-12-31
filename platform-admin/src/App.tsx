import React, { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { usePlatformAuthStore } from './services/authStore';
import { supabaseConfigError } from './lib/supabase';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { CompaniesPage } from './pages/CompaniesPage';
import { CompanyDetailPage } from './pages/CompanyDetailPage';
import { BillingPage } from './pages/BillingPage';
import { AuditPage } from './pages/AuditPage';

const RequireSuperAdmin: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const admin = usePlatformAuthStore((s) => s.admin);
  const initialized = usePlatformAuthStore((s) => s.initialized);

  if (!initialized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs font-semibold text-slate-500">
        Đang kiểm tra phiên đăng nhập Super Admin...
      </div>
    );
  }

  if (!admin) {
    return <Navigate to="/login" replace />;
  }

  return children;
};

const ConfigMissingScreen: React.FC<{ message: string }> = ({ message }) => (
  <div className="min-h-screen flex items-center justify-center bg-[#F3F4F6] p-6">
    <div className="max-w-lg w-full bg-white border border-[#D4D4D8] p-6 space-y-4">
      <div className="space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#932616]">XD SAAs — Lỗi cấu hình</p>
        <h1 className="text-lg font-bold text-[#18181B]">Chưa cấu hình kết nối máy chủ Supabase</h1>
      </div>
      <p className="text-xs leading-relaxed text-[#52525B]">{message}</p>
      <div className="bg-[#F9FAFB] border border-[#E4E4E7] p-3.5 text-xs text-[#18181B] space-y-1.5">
        <div className="font-semibold">Hướng dẫn khắc phục trên Netlify / Hosting:</div>
        <ul className="list-disc pl-4 space-y-1 text-[#52525B]">
          <li>Mở <strong>Site configuration → Environment variables</strong>.</li>
          <li>Thêm 2 biến bắt buộc: <code className="font-mono text-[#18181B]">VITE_SUPABASE_URL</code> và <code className="font-mono text-[#18181B]">VITE_SUPABASE_ANON_KEY</code>.</li>
          <li>Chạy <strong>Trigger deploy → Clear cache and deploy site</strong> để build lại ứng dụng.</li>
        </ul>
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="h-9 px-4 bg-[#932616] text-white text-xs font-semibold hover:opacity-95 cursor-pointer"
        >
          Tải lại trang
        </button>
      </div>
    </div>
  </div>
);

const AppShell: React.FC = () => {
  const initSession = usePlatformAuthStore((s) => s.initSession);

  useEffect(() => {
    void initSession();
  }, [initSession]);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireSuperAdmin>
            <Layout />
          </RequireSuperAdmin>
        }
      >
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/companies" element={<CompaniesPage />} />
        <Route path="/companies/:id" element={<CompanyDetailPage />} />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="/audit" element={<AuditPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
};

export const App: React.FC = () => {
  if (supabaseConfigError) {
    return <ConfigMissingScreen message={supabaseConfigError} />;
  }
  return <AppShell />;
};

export default App;
