import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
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
    <div className="min-h-screen xd-grid-bg flex items-center justify-center p-4 text-[#18181B]">
      <div className="w-full max-w-md bg-white rounded-lg border border-[#D4D4D8] overflow-hidden">
        <div className="px-6 py-5 border-b border-[#D4D4D8] bg-[#F9FAFB]">
          <div className="flex items-center gap-2.5">
            <span className="px-2 py-1 rounded bg-[#932616] text-white font-mono text-xs font-semibold tracking-wider">
              XD
            </span>
            <div>
              <h1 className="font-headline text-lg font-bold tracking-tight text-[#18181B]">
                XD SAAs
              </h1>
              <p className="font-mono text-[11px] text-[#52525B]">
                Control Center · Multi-Tenant Super Admin
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-white border border-[#D4D4D8] border-l-4 border-l-[#BA1A1A] text-xs font-semibold text-[#BA1A1A]">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1.5">
              Email Super Admin
            </label>
            <div className="relative">
              <span className="material-symbols-outlined text-[18px] text-[#52525B] absolute left-3 top-1/2 -translate-y-1/2">
                mail
              </span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="superadmin@titsmart.vn"
                className="w-full h-10 pl-9 pr-3 border border-[#D4D4D8] rounded-md text-sm text-[#18181B] bg-white outline-none focus:border-[#932616] focus:ring-1 focus:ring-[#932616]/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1.5">Mật khẩu</label>
            <div className="relative">
              <span className="material-symbols-outlined text-[18px] text-[#52525B] absolute left-3 top-1/2 -translate-y-1/2">
                lock
              </span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-10 pl-9 pr-3 border border-[#D4D4D8] rounded-md text-sm text-[#18181B] bg-white outline-none focus:border-[#932616] focus:ring-1 focus:ring-[#932616]/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
          >
            <span>{loading ? 'Đang xác thực...' : 'Đăng nhập Portal XD SAAs'}</span>
            <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
          </button>

          <p className="text-[11px] text-[#52525B] text-center pt-1">
            Chỉ tài khoản đang hoạt động trong{' '}
            <span className="font-mono font-semibold text-[#2D4A6E]">platform_admins</span> mới được
            phép truy cập.
          </p>
        </form>
      </div>
    </div>
  );
};
