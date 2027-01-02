import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../services/authStore';
import { useRealtimeStore } from '../services/realtimeStore';
import { useUIStore } from '../services/uiStore';
import { User, Lock, Eye, EyeOff, AlertCircle, CheckCircle2, ArrowRight } from 'lucide-react';

const LAST_USERNAME_KEY = 'titsmart_last_username';

const getInitialRememberMe = (): boolean => {
  try {
    return localStorage.getItem('titsmart_remember_me') !== 'false';
  } catch {
    return true;
  }
};

export const LoginPage: React.FC<{ onSwitchStyle?: () => void }> = () => {
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const companyName = useUIStore((state) => state.companyName) || 'TITSMART';
  const companySlogan = useUIStore((state) => state.companySlogan) || 'Project Manager';
  const companyLogo = useUIStore((state) => state.companyLogo) || './logo.png';
  const [rememberMe, setRememberMe] = useState<boolean>(getInitialRememberMe);
  const [username, setUsername] = useState<string>(() => {
    try {
      if (getInitialRememberMe()) {
        return localStorage.getItem(LAST_USERNAME_KEY) || '';
      }
    } catch {}
    return '';
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    useAuthStore.getState().setIsLoggingOut(false);
    useUIStore.getState().fetchBrandingFromCloud();

    // Kiểm tra lý do chuyển hướng hoặc thông báo phiên làm việc
    try {
      const notice = sessionStorage.getItem('titsmart_login_notice');
      if (notice) {
        setError(notice);
        sessionStorage.removeItem('titsmart_login_notice');
      } else {
        const params = new URLSearchParams(window.location.search);
        const reason = params.get('reason');
        if (reason === 'session_expired' || reason === 'token_refresh_failed') {
          setError('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.');
        }
      }
    } catch (_) {}
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
      return;
    }
    setLoading(true);
    setTimeout(async () => {
      const result = await login(username, password, { rememberMe });
      setLoading(false);
      if (result.ok) {
        try {
          localStorage.setItem('titsmart_remember_me', rememberMe ? 'true' : 'false');
          if (rememberMe) {
            localStorage.setItem(LAST_USERNAME_KEY, username.trim());
          } else {
            localStorage.removeItem(LAST_USERNAME_KEY);
          }
        } catch {}
        setIsSuccess(true);
        useRealtimeStore.getState().logActivity('Đăng nhập vào hệ thống', 'Hệ thống');
        setTimeout(() => {
          navigate('/', { replace: true });
        }, 500);
      } else {
        setError(result.error || 'Đăng nhập thất bại.');
      }
    }, 300);
  };

  const copyrightText = `© ${new Date().getFullYear()} ${companyName}${companySlogan ? ` — ${companySlogan}` : ' — Project Manager'}.`;

  const loginForm = (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-[13px] font-semibold text-slate-700 mb-1.5">
          Tên đăng nhập
        </label>
        <div className="relative">
          <User
            size={18}
            strokeWidth={2}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Nhập tên đăng nhập"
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

      <label className="inline-flex items-center gap-2 cursor-pointer select-none pt-0.5">
        <input
          type="checkbox"
          checked={rememberMe}
          onChange={(e) => {
            const checked = e.target.checked;
            setRememberMe(checked);
            try {
              localStorage.setItem('titsmart_remember_me', checked ? 'true' : 'false');
              if (!checked) localStorage.removeItem(LAST_USERNAME_KEY);
            } catch {}
          }}
          className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary/20 cursor-pointer"
        />
        <span className="text-[13px] font-medium text-slate-600">Ghi nhớ đăng nhập</span>
      </label>

      {error && (
        <div role="alert" className="flex items-start gap-2 text-xs font-medium text-rose-600 py-0.5">
          <AlertCircle size={15} strokeWidth={2} className="shrink-0 mt-0.5 text-rose-600" />
          <span className="leading-snug">{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={loading || isSuccess}
        className="w-full h-11 rounded-lg bg-primary hover:opacity-95 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer mt-1"
      >
        {loading ? (
          <>
            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            <span>Đang kết nối...</span>
          </>
        ) : isSuccess ? (
          <>
            <CheckCircle2 size={18} strokeWidth={2.2} />
            <span>Đăng nhập thành công!</span>
          </>
        ) : (
          <>
            <span>Đăng nhập hệ thống</span>
            <ArrowRight size={17} strokeWidth={2.2} />
          </>
        )}
      </button>
    </form>
  );

  return (
    <div
      className="h-[100dvh] w-full overflow-y-auto bg-[#F4F6F8] font-sans text-slate-900"
      style={{
        backgroundImage: 'radial-gradient(rgba(203, 213, 225, 0.55) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      {/* MOBILE LOGIN SCREEN */}
      <div className="md:hidden w-full min-h-full flex flex-col justify-between px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-col items-center text-center pt-4 pb-6">
          <img src={companyLogo} alt={companyName} className="w-11 h-11 object-contain mb-3" />
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">{companyName}</h1>
          <p className="text-xs font-medium text-slate-500 mt-0.5">{companySlogan}</p>
        </div>

        <div className="w-full max-w-md mx-auto bg-white rounded-xl border border-slate-200 p-6 space-y-5 my-auto">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Đăng nhập hệ thống</h2>
            <p className="text-[13px] text-slate-500 mt-1">
              Nhập thông tin tài khoản để tiếp tục làm việc.
            </p>
          </div>
          {loginForm}
        </div>

        <div className="mt-6 text-center space-y-1">
          <p className="text-xs text-slate-500">
            Liên hệ quản trị viên để cấp tài khoản hoặc hỗ trợ kỹ thuật.
          </p>
          <p className="text-xs text-slate-400">{copyrightText}</p>
        </div>
      </div>

      {/* DESKTOP LOGIN SCREEN */}
      <div className="hidden md:flex w-full min-h-full flex-col items-center justify-center px-6 py-10">
        <div className="w-full max-w-[860px] bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Left Column: Branding */}
            <div className="md:col-span-5 p-8 md:p-10 bg-slate-50/70 border-b md:border-b-0 md:border-r border-slate-200/80 flex flex-col justify-between">
              <div>
                <img src={companyLogo} alt={companyName} className="w-11 h-11 object-contain mb-4" />
                <h1 className="text-xl font-bold text-slate-900 tracking-tight">{companyName}</h1>
                <p className="text-xs font-medium text-slate-500 mt-0.5">{companySlogan}</p>

                <h2 className="text-lg font-bold text-slate-900 mt-6">Đăng nhập hệ thống</h2>
                <p className="text-sm text-slate-500 mt-1.5 leading-relaxed">
                  Chào mừng bạn quay lại! Vui lòng nhập thông tin tài khoản để tiếp tục.
                </p>
              </div>

              <p className="text-xs font-medium text-slate-400 pt-8">
                Hệ thống quản lý công việc &amp; chi phí dự án
              </p>
            </div>

            {/* Right Column: Login Form */}
            <div className="md:col-span-7 p-8 md:p-10 flex flex-col justify-center">
              {loginForm}
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-slate-500">{copyrightText}</p>
      </div>
    </div>
  );
};
