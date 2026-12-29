import React, { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { usePlatformAuthStore } from './services/authStore';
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

export const App: React.FC = () => {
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

export default App;
