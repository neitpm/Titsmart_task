import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, User } from 'lucide-react';
import { platformAuthClient } from '../services/platformAuthClient';
import { useAuthStore } from '../services/authStore';

export const CompanyAdminLoginPage: React.FC = () => {
  const navigate = useNavigate();
  const loginProduct = useAuthStore((state) => state.login);
  const [email, setEmail] = useState('admin@daiphuc.vn');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }
    setLoading(true);
    const { error: authError } = await platformAuthClient.auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (!authError) {
      navigate('/company-admin', { replace: true });
      return;
    }
    const productResult = await loginProduct(email.trim(), password);
    if (productResult.ok) navigate('/', { replace: true });
    else setError('Email hoặc mật khẩu không đúng.');
  };

  return (
    <div
      className="h-[100dvh] w-full overflow-y-auto bg-[#F4F6F8] font-sans text-slate-900"
      style={{
        backgroundImage: 'radial-gradient(rgba(203, 213, 225, 0.55) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      <div className="w-full min-h-full flex flex-col items-center justify-center px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-[860px] bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Left Column: Branding */}
            <div className="md:col-span-5 p-6 sm:p-8 md:p-10 bg-slate-50/70 border-b md:border-b-0 md:border-r border-slate-200/80 flex flex-col justify-between">
              <div>
                <img src="./logo.png" alt="WorkCore" className="w-11 h-11 object-contain mb-4" />
                <h1 className="text-xl font-bold text-slate-900 tracking-tight">WORKCORE</h1>
                <p className="text-xs font-medium text-slate-500 mt-0.5">Company App</p>

                <h2 className="text-lg font-bold text-slate-900 mt-6">Đăng nhập hệ thống</h2>
                <p className="text-sm text-slate-500 mt-1.5 leading-relaxed">
                  Đăng nhập để sử dụng ứng dụng hoặc cấu hình công ty.
                </p>
              </div>

              <p className="hidden md:block text-xs font-medium text-slate-400 pt-8">
                Quản trị vận hành &amp; phân quyền doanh nghiệp
              </p>
            </div>

            {/* Right Column: Form */}
            <div className="md:col-span-7 p-6 sm:p-8 md:p-10 flex flex-col justify-center">
              <form onSubmit={submit} className="space-y-4">
                <div>
                  <label className="block text-[13px] font-semibold text-slate-700 mb-1.5">
                    Email đăng nhập
                  </label>
                  <div className="relative">
                    <User
                      size={18}
                      strokeWidth={2}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Nhập email đăng nhập"
                      className="w-full h-11 rounded-lg border border-slate-200 bg-white pl-10 pr-4 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[13px] font-semibold text-slate-700 mb-1.5">
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <Lock
                      size={18}
                      strokeWidth={2}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Nhập mật khẩu"
                      className="w-full h-11 rounded-lg border border-slate-200 bg-white pl-10 pr-11 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={18} strokeWidth={2} /> : <Eye size={18} strokeWidth={2} />}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-[13px] font-medium text-rose-700 flex items-start gap-2.5"
                  >
                    <AlertCircle size={17} strokeWidth={2} className="shrink-0 mt-0.5 text-rose-600" />
                    <span className="leading-snug">{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-lg bg-primary hover:opacity-95 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer mt-1"
                >
                  {loading ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Đang đăng nhập...</span>
                    </>
                  ) : (
                    <>
                      <span>Đăng nhập vào hệ thống</span>
                      <ArrowRight size={17} strokeWidth={2.2} />
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-slate-500">
          © {new Date().getFullYear()} WORKCORE — Company App.
        </p>
      </div>
    </div>
  );
};
