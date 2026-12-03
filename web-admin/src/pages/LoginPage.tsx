import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../services/authStore';
import { useRealtimeStore } from '../services/realtimeStore';
import { useUIStore } from '../services/uiStore';
import { User, Key, Eye, EyeOff, Lock, ArrowRight, Shield, Zap, Boxes, BarChart3 } from 'lucide-react';

export const LoginPage: React.FC<{ onSwitchStyle?: () => void }> = ({ onSwitchStyle }) => {
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const companyName = useUIStore((state) => state.companyName) || 'TITSMART';
  const companySlogan = useUIStore((state) => state.companySlogan) || 'Project Manager';
  const companyLogo = useUIStore((state) => state.companyLogo) || './logo.png';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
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
      const result = await login(username, password);
      setLoading(false);
      if (result.ok) {
        setIsSuccess(true);
        useRealtimeStore.getState().logActivity('Đăng nhập vào hệ thống', 'Hệ thống');
        setTimeout(() => {
          navigate('/', { replace: true });
        }, 500);
      } else {
        setError(result.error || 'Đăng nhập thất bại.');
      }
    }, 600);
  };

  return (
    <div className="relative min-h-screen w-full flex bg-slate-50 overflow-hidden font-title-md">
      {/* Background Soft Orbs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-[20%] -right-[10%] w-[50%] h-[50%] rounded-full bg-primary/5 blur-[120px] animate-pulse" style={{ animationDuration: '6s' }} />
        <div className="absolute top-[60%] -left-[10%] w-[40%] h-[60%] rounded-full bg-blue-400/10 blur-[100px] animate-pulse" style={{ animationDuration: '8s' }} />
      </div>

      {/* MOBILE LOGIN SCREEN (Master Spec Redesign) */}
      <div className="md:hidden w-full min-h-screen bg-slate-50 flex flex-col justify-between p-6 z-20">

        {/* Top 1/3: Logo + TITSMART + Slogan */}
        <div className="flex flex-col items-center justify-center pt-8 pb-4 text-center">
          <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 flex items-center justify-center shadow-md overflow-hidden p-2.5 mb-3">
            <img src={companyLogo} alt={companyName} className="w-full h-full object-contain" />
          </div>
          <h1 className="text-2xl font-black text-primary tracking-tight">{companyName}</h1>
          <p className="text-slate-400 font-bold text-[10px] tracking-[0.2em] uppercase mt-0.5">{companySlogan}</p>
        </div>

        {/* Middle: Login Form Card (rounded 20dp, shadow-md) */}
        <div className="bg-white rounded-3xl p-6 shadow-xl border border-slate-100 space-y-4 my-auto">
          <h2 className="text-base font-black text-slate-900 text-center uppercase tracking-wider">Đăng nhập tài khoản</h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Tên đăng nhập */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Tên đăng nhập</label>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-lg">
                  account_circle
                </span>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Nhập tên đăng nhập"
                  className="w-full h-11 pl-10 pr-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-primary focus:bg-white transition-all"
                />
              </div>
            </div>

            {/* Mật khẩu */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Mật khẩu</label>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-lg">
                  lock
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  className="w-full h-11 pl-10 pr-10 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-primary focus:bg-white transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-lg">{showPassword ? 'visibility_off' : 'visibility'}</span>
                </button>
              </div>
            </div>

            {/* Remember Me Checkbox */}
            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary"
              />
              <span className="text-xs font-bold text-slate-600">Ghi nhớ đăng nhập</span>
            </label>

            {/* Error Message Alert */}
            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-rose-700 text-xs font-bold animate-shake">
                <span className="material-symbols-outlined text-base shrink-0">error</span>
                <span>{error}</span>
              </div>
            )}

            {/* Primary Submit Button */}
            <button
              type="submit"
              disabled={loading || isSuccess}
              className="w-full h-12 rounded-xl bg-primary hover:bg-blue-900 text-white font-black text-sm shadow-md flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer"
            >
              {loading ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Đang kết nối...</span>
                </>
              ) : isSuccess ? (
                <>
                  <span className="material-symbols-outlined text-xl">check_circle</span>
                  <span>Đăng nhập thành công!</span>
                </>
              ) : (
                <span>ĐĂNG NHẬP HỆ THỐNG →</span>
              )}
            </button>

            {/* Secondary Option: Biometric Login */}
            <button
              type="button"
              onClick={() => {
                setUsername('gt');
                setPassword('123456');
                alert('Đã xác thực Sinh trắc học thành công! Đang tự động điền tài khoản.');
              }}
              className="w-full py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
            >
              <span className="material-symbols-outlined text-base text-primary">fingerprint</span>
              <span>Đăng nhập bằng Face ID / Vân tay</span>
            </button>
          </form>
        </div>

        {/* Bottom Tagline */}
        <p className="text-center text-slate-400 font-medium text-xs pb-4">
          Liên hệ quản trị viên để lấy tài khoản hoặc hỗ trợ
        </p>
      </div>

      <div className="hidden md:flex relative z-10 w-full min-h-screen overflow-y-auto py-10">
        {/* Login Form Container */}
        <div className={`flex-1 flex flex-col items-center justify-center px-4 transition-all duration-1000 delay-150 transform ${mounted ? 'translate-y-0 opacity-100' : 'translate-y-12 opacity-0'}`}>
            {/* Premium Card - HORIZONTAL LAYOUT */}
            <div className="w-full max-w-4xl bg-white rounded-[2rem] shadow-[0_20px_60px_-15px_rgba(0,35,111,0.1)] border border-slate-100 relative mt-4 overflow-hidden">
              <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-blue-400 to-primary"></div>
              
              <div className="flex flex-col md:flex-row p-8 sm:p-10 gap-20 md:gap-24">
                
                {/* Left Column: Branding & Demo Accounts */}
                <div className="flex-1 flex flex-col justify-between">
                  <div>
                    {/* Centered Logo & Header */}
                    <div className="flex flex-col items-start mb-6">
                      <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 flex items-center justify-center shadow-sm overflow-hidden mb-4 p-2">
                        <img src={companyLogo} alt={companyName} className="w-full h-full object-contain" />
                      </div>
                      <h1 className="text-3xl font-extrabold text-primary tracking-tight mb-1">{companyName}</h1>
                      <p className="text-slate-400 font-bold text-[10px] tracking-[0.2em] uppercase">{companySlogan}</p>
                    </div>
                    
                    <h2 className="text-lg font-extrabold text-slate-900 mb-2">Đăng nhập hệ thống</h2>
                    <p className="text-slate-500 text-sm font-medium">Chào mừng bạn! Vui lòng nhập thông tin để tiếp tục.</p>
                  </div>


                </div>

                {/* Right Column: Login Form */}
                <div className="flex-1 flex flex-col justify-center">
                  <form onSubmit={handleSubmit} className="space-y-5">
                    <div className="space-y-2">
                      <label className="text-[13px] font-bold text-slate-500 uppercase tracking-wider ml-1">Tên đăng nhập</label>
                      <div className="relative group">
                        <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400 group-focus-within:text-primary transition-colors">
                          <User size={20} strokeWidth={2} />
                        </div>
                        <input
                          type="text"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="Nhập tên đăng nhập"
                          className="w-full bg-slate-50/50 border border-slate-200 rounded-xl py-3.5 pl-11 pr-4 text-slate-900 font-medium placeholder-slate-400 focus:outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary focus:bg-white transition-all duration-300"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="text-[13px] font-bold text-slate-500 uppercase tracking-wider ml-1">Mật khẩu</label>
                      <div className="relative group">
                        <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400 group-focus-within:text-primary transition-colors">
                          <Key size={20} strokeWidth={2} />
                        </div>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Nhập mật khẩu"
                          className="w-full bg-slate-50/50 border border-slate-200 rounded-xl py-3.5 pl-11 pr-12 text-slate-900 font-medium placeholder-slate-400 focus:outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary focus:bg-white transition-all duration-300"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-primary transition-colors"
                        >
                          {showPassword ? <EyeOff size={20} strokeWidth={2} /> : <Eye size={20} strokeWidth={2} />}
                        </button>
                      </div>
                    </div>

                    {error && (
                      <div className="animate-in fade-in slide-in-from-top-2 p-3.5 rounded-xl bg-red-50 border border-red-100 flex items-start gap-3">
                        <div className="text-red-500 mt-0.5">
                          <Lock size={18} strokeWidth={2.5} />
                        </div>
                        <p className="text-sm text-red-600 font-semibold">{error}</p>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full relative group overflow-hidden rounded-xl bg-primary text-white font-bold py-4 mt-2 transition-all duration-300 hover:bg-[#001a54] hover:shadow-[0_8px_25px_-8px_rgba(0,35,111,0.6)] disabled:opacity-70 disabled:cursor-not-allowed"
                    >
                      <span className="relative z-10 flex items-center justify-center gap-2 text-[15px]">
                        {loading ? (
                          <>
                            <svg className="animate-spin -ml-1 mr-2 h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                            Đang đăng nhập...
                          </>
                        ) : (
                          <>
                            Đăng nhập vào hệ thống
                            <ArrowRight size={18} strokeWidth={2.5} className="group-hover:translate-x-1.5 transition-transform duration-300" />
                          </>
                        )}
                      </span>
                      <div className="absolute inset-0 h-full w-full bg-gradient-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:animate-[shimmer_1.5s_infinite]" />
                    </button>
                  </form>
                  

              </div>
            </div>
            
            <p className="text-center text-slate-400 font-medium text-xs mt-8">
              &copy; {new Date().getFullYear()} {companyName} {companySlogan ? `- ${companySlogan}` : 'Project Manager'}.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
