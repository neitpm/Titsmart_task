import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../services/authStore';
import { useUIStore } from '../services/uiStore';

export const LoginPageVariant: React.FC<{ onSwitchStyle?: () => void }> = ({ onSwitchStyle }) => {
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const companyName = useUIStore((state) => state.companyName) || 'TITSMART';
  const companySlogan = useUIStore((state) => state.companySlogan) || 'HỆ THỐNG QUẢN LÝ CÔNG VIỆC & DỰ ÁN';
  const companyLogo = useUIStore((state) => state.companyLogo) || './logo.png';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
      return;
    }
    setLoading(true);
    const result = await login(username, password);
    setLoading(false);
    if (result.ok) {
      navigate('/', { replace: true });
    } else {
      setError(result.error || 'Đăng nhập thất bại.');
    }
  };



  return (
    <div className="h-screen w-full flex items-center justify-center relative overflow-hidden bg-slate-50">
      <div className="absolute inset-0 bg-gradient-to-br from-blue-50 via-slate-50 to-blue-100/60"></div>
      <div className="absolute -top-28 -left-28 w-96 h-96 rounded-full bg-primary/5"></div>
      <div className="absolute -bottom-32 -right-24 w-[420px] h-[420px] rounded-full bg-blue-200/20"></div>
      <div className="absolute top-24 right-1/3 w-40 h-40 rounded-full border border-primary/5"></div>

      <div className="relative w-full max-w-[420px] px-6 py-8 overflow-y-auto max-h-full">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_8px_30px_rgba(15,23,42,0.08)] overflow-hidden">
          <div className="px-8 pt-8 pb-6 text-center border-b border-slate-100 bg-gradient-to-b from-blue-50/70 to-white">
            <div className="mx-auto w-16 h-16 rounded-2xl bg-white border border-slate-200 shadow-sm flex items-center justify-center overflow-hidden p-2">
              <img src={companyLogo} alt={companyName} className="w-full h-full object-contain" />
            </div>
            <h1 className="mt-3 text-lg font-extrabold text-primary leading-tight">{companyName}</h1>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">{companySlogan}</p>
          </div>

          <div className="px-8 py-7">
            <h2 className="text-base font-extrabold text-slate-900">Chào mừng trở lại</h2>
            <p className="text-xs text-slate-500 mt-0.5">Đăng nhập vào tài khoản của bạn để tiếp tục</p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="block text-[11px] font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">Tên đăng nhập</label>
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-lg">person</span>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin"
                    autoComplete="username"
                    className="w-full pl-9 pr-3 py-2.5 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary focus:outline-none bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">Mật khẩu</label>
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-lg">key</span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    className="w-full pl-9 pr-10 py-2.5 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary focus:outline-none bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-primary transition-colors"
                    title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  >
                    <span className="material-symbols-outlined text-lg">{showPassword ? 'visibility_off' : 'visibility'}</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary"
                  />
                  <span className="text-[13px] font-bold text-slate-600">Ghi nhớ đăng nhập</span>
                </label>
                <button
                  type="button"
                  onClick={() => alert('Vui lòng liên hệ quản trị viên để đặt lại mật khẩu.')}
                  className="text-[13px] font-bold text-primary hover:underline"
                >
                  Quên mật khẩu?
                </button>
              </div>

              {error && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-red-50 border border-red-100 text-red-600 text-[13px] font-bold">
                  <span className="material-symbols-outlined text-base flex-shrink-0">error</span>
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"></span>
                    Đang đăng nhập...
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-lg">login</span>
                    Đăng nhập
                  </>
                )}
              </button>
            </form>


          </div>

          <div className="px-8 py-4 border-t border-slate-100 bg-slate-50/60 text-center">
            <p className="text-[11px] text-slate-400">© {new Date().getFullYear()} {companyName} {companySlogan ? `- ${companySlogan}` : 'Project Manager'}</p>
          </div>
        </div>

        {onSwitchStyle && (
          <button
            type="button"
            onClick={onSwitchStyle}
            className="mx-auto mt-4 flex items-center gap-2.5 px-3 py-1.5 rounded-full border border-slate-200 bg-white text-[11px] font-bold text-slate-500 hover:bg-blue-50 hover:text-primary hover:border-blue-200 transition-colors"
          >
            <span className="material-symbols-outlined text-sm">style</span>
            Xem giao diện đăng nhập khác
          </button>
        )}
      </div>
    </div>
  );
};
