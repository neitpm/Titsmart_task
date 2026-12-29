import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Lock, Mail, ShieldCheck, ArrowRight } from 'lucide-react';
import { usePlatformAuthStore } from '../services/authStore';

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const admin = usePlatformAuthStore((s) => s.admin);
  const signIn = usePlatformAuthStore((s) => s.signIn);
  const loading = usePlatformAuthStore((s) => s.loading);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (admin) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await signIn(email, password);
    if (res.ok) {
      navigate('/dashboard', { replace: true });
    } else {
      setError(res.error || 'Đăng nhập thất bại.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-[#002060] px-6 py-6 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center border border-white/20">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight">TITSMART PLATFORM</h1>
              <p className="text-xs text-blue-100">Cổng Quản Trị Super Admin Multi-Tenant SaaS</p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Email Super Admin</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="superadmin@titsmart.vn"
                className="w-full h-10 pl-9 pr-3 border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#002060]/20 focus:border-[#002060]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Mật khẩu</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-10 pl-9 pr-3 border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#002060]/20 focus:border-[#002060]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
          >
            <span>{loading ? 'Đang xác thực...' : 'Đăng nhập Portal Super Admin'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <p className="text-[11px] text-slate-500 text-center pt-1">
            Chỉ tài khoản được kích hoạt trong bảng <span className="font-mono">platform_admins</span> mới được phép truy cập.
          </p>
        </form>
      </div>
    </div>
  );
};
