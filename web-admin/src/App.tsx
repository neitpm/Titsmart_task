import React, { useEffect, useState, useRef } from 'react';
import { Routes, Route, Navigate, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useRealtimeStore, setupRealtimeSync } from './services/realtimeStore';
import { useAuthStore, isSystemAdmin } from './services/authStore';
import { useUIStore, useModuleEnabled, normalizeThemeMode } from './services/uiStore';
import { supabaseConfigError } from './lib/supabase';
import { Layout } from './components/layout/Layout';
import { LoginPage } from './pages/LoginPage';
import { LoginPageVariant } from './pages/LoginPageVariant';
import { DashboardPage } from './pages/DashboardPage';
import { ProjectManagementPage } from './pages/ProjectManagementPage';
import { ProjectDiagramTab } from './pages/ProjectDiagramTab';
import { TaskManagementPage } from './pages/TaskManagementPage';
import { MaterialTrackingPage } from './pages/MaterialTrackingPage';
import { IssueResolutionPage } from './pages/IssueResolutionPage';
import { PersonnelPage } from './pages/PersonnelPage';
import { AccountPage } from './pages/AccountPage';
import { SettingsPage } from './pages/SettingsPage';
import { EmailPage } from './pages/EmailPage';
import { DocumentTrackingPage } from './pages/DocumentTrackingPage';
import { ActivityLogPage } from './pages/ActivityLogPage';
import { FieldLogsPage } from './pages/FieldLogsPage';
import { ProjectCostPlanPage } from './pages/ProjectCostPlanPage';
import { OfficeCostsPage } from './pages/OfficeCostsPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { ProjectOverviewTab } from './pages/ProjectOverviewTab';
import { TaskAssignmentPage } from './pages/TaskAssignmentPage';
import { MyTasksPage } from './pages/MyTasksPage';
import { AttendancePage } from './pages/AttendancePage';
import { WorkPlanPage } from './pages/WorkPlanPage';
import { ProjectWorkPlanTab } from './pages/ProjectWorkPlanTab';
import { TaskOverviewPage } from './pages/TaskOverviewPage';
// Lazy load Company Admin Portal & System Admin Console
const CompanyAdminLoginPage = React.lazy(() => import('./pages/CompanyAdminLoginPage').then(m => ({ default: m.CompanyAdminLoginPage })));
const CompanyAdminPortalPage = React.lazy(() => import('./pages/CompanyAdminPortalPage').then(m => ({ default: m.CompanyAdminPortalPage })));
const AdminConsolePage = React.lazy(() => import('./pages/AdminConsolePage').then(m => ({ default: m.AdminConsolePage })));

import { App as CapApp } from '@capacitor/app';

import { UpdateNotifier } from './components/common/UpdateNotifier';
import { GlobalUploadModal } from './components/common/GlobalUploadModal';
import { GlobalNotificationToast } from './components/common/GlobalNotificationToast';
import { NotificationBell } from './components/common/NotificationBell';
import { ApprovalCenterButton } from './components/common/ApprovalCenterModal';
import { ChatWidget } from './components/common/ChatWidget';
import { LogoutBlockingModal } from './components/common/LogoutBlockingModal';
import { BrandingBlockingModal } from './components/common/BrandingBlockingModal';
import { SubscriptionPaymentModal } from './components/common/SubscriptionPaymentModal';
import { AppExitConfirmModal } from './components/common/AppExitConfirmModal';
import { requestSystemNotificationPermission } from './services/systemNotificationService';


const ProtectedLayout: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  const isSessionVerified = useAuthStore((state) => state.isSessionVerified);
  if (!user) return <Navigate to="/login" replace />;
  if (!isSessionVerified) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
          <span className="text-xs font-semibold text-slate-500">Đang xác thực phiên đăng nhập...</span>
        </div>
      </div>
    );
  }
  return (
    <Layout>
      <Outlet />
    </Layout>
  );
};

const ModuleGuard: React.FC<{ moduleKey: string; subTabKey?: string; children: React.ReactElement }> = ({
  moduleKey,
  subTabKey,
  children,
}) => {
  const user = useAuthStore((state) => state.user);
  const enabled = useModuleEnabled(moduleKey, subTabKey);
  const dashEnabled = useModuleEnabled('dashboard');
  if (isSystemAdmin(user)) {
    return <Navigate to="/admin" replace />;
  }
  if (!enabled) {
    return <Navigate to={moduleKey !== 'dashboard' && dashEnabled ? '/dashboard' : '/settings?tab=account'} replace />;
  }
  return children;
};

const SystemAdminGuard: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const user = useAuthStore((state) => state.user);
  const dashEnabled = useModuleEnabled('dashboard');
  if (!isSystemAdmin(user)) {
    return <Navigate to={dashEnabled ? '/dashboard' : '/settings?tab=account'} replace />;
  }
  return children;
};

const ConfigMissingScreen: React.FC<{ message: string }> = ({ message }) => (
  <div className="min-h-screen flex items-center justify-center bg-[#F3F4F6] p-6">
    <div className="max-w-lg w-full bg-white border border-[#D4D4D8] p-6 space-y-4">
      <div className="space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#932616]">Lỗi cấu hình môi trường</p>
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
          className="h-9 px-4 bg-[#002060] text-white text-xs font-semibold hover:opacity-95 cursor-pointer"
        >
          Tải lại trang
        </button>
      </div>
    </div>
  </div>
);

const AppShell: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isSessionVerified, refreshUser, logout } = useAuthStore();
  const companyName = useUIStore((s) => s.companyName) || 'TITSMART';
  const companySlogan = useUIStore((s) => s.companySlogan) || 'Project Manager';
  const fetchBrandingFromCloud = useUIStore((s) => s.fetchBrandingFromCloud);
  const fetchNavigationConfigFromCloud = useUIStore((s) => s.fetchNavigationConfigFromCloud);
  const fetchPlatformEntitlementsFromCloud = useUIStore((s) => s.fetchPlatformEntitlementsFromCloud);
  const clearPlatformEntitlements = useUIStore((s) => s.clearPlatformEntitlements);
  const isCompanyBlocked = useUIStore((s) => s.isCompanyBlocked);
  const companyBlockReason = useUIStore((s) => s.companyBlockReason);
  const companyBlockInfo = useUIStore((s) => s.companyBlockInfo);
  const platformEntitlements = useUIStore((s) => s.platformEntitlements);
  const [isRenewalModalOpen, setIsRenewalModalOpen] = useState(false);
  const isChatEnabled = useModuleEnabled('collaboration', 'chat');
  const isNotifEnabled = useModuleEnabled('collaboration', 'notifications');
  const isApprovalEnabled = useModuleEnabled('collaboration', 'approval_center');
  const isDashEnabled = useModuleEnabled('dashboard');
  const isAdminUser = isSystemAdmin(user);
  const showTableHorizontalScrollbar = useUIStore((s) => s.showTableHorizontalScrollbar);
  const appThemeMode = useUIStore((s) => s.appThemeMode);

  useEffect(() => {
    document.documentElement.setAttribute('data-ui-theme', normalizeThemeMode(appThemeMode));
  }, [appThemeMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-horizontal-scrollbar', showTableHorizontalScrollbar ? 'always' : 'auto');
  }, [showTableHorizontalScrollbar]);

  // Kéo chuột trái để cuộn ngang cho toàn bộ bảng/vùng cuộn ngang trong ứng dụng
  useEffect(() => {
    let activeContainer: HTMLElement | null = null;
    let startX = 0;
    let startScrollLeft = 0;
    let hasMoved = false;
    let suppressNextClick = false;

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('input, textarea, select, button, a, [contenteditable="true"], [data-col-resize], .cursor-col-resize')) return;

      let el: HTMLElement | null = target;
      while (el && el !== document.body) {
        const style = window.getComputedStyle(el);
        const canScrollX = (style.overflowX === 'auto' || style.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2;
        if (canScrollX) {
          activeContainer = el;
          startX = e.pageX;
          startScrollLeft = el.scrollLeft;
          hasMoved = false;
          suppressNextClick = false;
          break;
        }
        el = el.parentElement;
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!activeContainer) return;
      const dx = e.pageX - startX;
      if (!hasMoved && Math.abs(dx) < 5) return;
      hasMoved = true;
      suppressNextClick = true;
      document.body.style.userSelect = 'none';
      window.getSelection()?.removeAllRanges();
      activeContainer.scrollLeft = startScrollLeft - dx;
    };

    const onMouseUp = () => {
      activeContainer = null;
      hasMoved = false;
      document.body.style.userSelect = '';
      if (suppressNextClick) {
        setTimeout(() => {
          suppressNextClick = false;
        }, 50);
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (!suppressNextClick) return;
      suppressNextClick = false;
      e.stopPropagation();
      e.preventDefault();
    };

    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    document.addEventListener('click', onClickCapture, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('click', onClickCapture, true);
    };
  }, []);
  const [loginStyle, setLoginStyle] = useState<'default' | 'variant'>(() => (localStorage.getItem('titsmart_login_style') as 'default' | 'variant') || 'default');
  const fetchProjects = useRealtimeStore(s => s.fetchProjects);
  const fetchTasks = useRealtimeStore(s => s.fetchTasks);
  const fetchMaterials = useRealtimeStore(s => s.fetchMaterials);
  const fetchIssues = useRealtimeStore(s => s.fetchIssues);
  const fetchEngineers = useRealtimeStore(s => s.fetchEngineers);
  const fetchActivityLogs = useRealtimeStore(s => s.fetchActivityLogs);
  const fetchAccounting = useRealtimeStore(s => s.fetchAccounting);
  const fetchFieldLogs = useRealtimeStore(s => s.fetchFieldLogs);
  const fetchNotifications = useRealtimeStore(s => s.fetchNotifications);
  const fetchDirectMessages = useRealtimeStore(s => s.fetchDirectMessages);

  useEffect(() => {
    if (user?.id && isSessionVerified) {
      fetchBrandingFromCloud();
      void fetchNavigationConfigFromCloud();
      void fetchPlatformEntitlementsFromCloud(user.companyId, user.email);
    } else if (!user?.id) {
      clearPlatformEntitlements();
    }
  }, [
    fetchBrandingFromCloud,
    fetchNavigationConfigFromCloud,
    fetchPlatformEntitlementsFromCloud,
    clearPlatformEntitlements,
    user?.id,
    user?.companyId,
    user?.email,
    isSessionVerified,
  ]);

  useEffect(() => {
    document.title = `${companyName} - ${companySlogan}`;
  }, [companyName, companySlogan]);

  const switchLoginStyle = (style: 'default' | 'variant') => {
    localStorage.setItem('titsmart_login_style', style);
    setLoginStyle(style);
  };

  const renderLogin = () =>
    loginStyle === 'variant' ? (
      <LoginPageVariant onSwitchStyle={() => switchLoginStyle('default')} />
    ) : (
      <LoginPage onSwitchStyle={() => switchLoginStyle('variant')} />
    );

  const [isExitConfirmOpen, setIsExitConfirmOpen] = useState(false);
  const lastBackTimeRef = useRef<number>(0);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const locationRef = useRef(location);
  locationRef.current = location;

  const handleConfirmExit = () => {
    setIsExitConfirmOpen(false);
    // Khi bam Thoat: Tren Desktop mac dinh an chay ngam xuong Khay he thong de tiep tuc nhan thong bao
    if (window.electronAPI?.minimizeToTray) {
      window.electronAPI.minimizeToTray();
    } else if (window.electronAPI?.confirmQuit) {
      window.electronAPI.confirmQuit();
    } else {
      try {
        CapApp.exitApp();
      } catch (_) {
        window.close();
      }
    }
  };

  const handleGlobalBack = (): boolean => {
    // 1. Ưu tiên đóng Modal/Dialog/Popup đang mở nếu có
    // Nếu modal xác nhận thoát ứng dụng đang mở -> đóng modal này trước
    if (isExitConfirmOpen) {
      setIsExitConfirmOpen(false);
      return true;
    }

    // Tìm tất cả các nút đóng modal trên màn hình (ngoại trừ modal thoát ứng dụng)
    const modalCloseButtons = Array.from(
      document.querySelectorAll(
        '.fixed.inset-0:not([data-app-exit]) button[title="Đóng"], .fixed.inset-0:not([data-app-exit]) button[aria-label="Đóng"], .fixed.inset-0:not([data-app-exit]) button[aria-label="Close"], .fixed.inset-0:not([data-app-exit]) button.close-btn'
      )
    ) as HTMLButtonElement[];

    if (modalCloseButtons.length > 0) {
      const topModalBtn = modalCloseButtons[modalCloseButtons.length - 1];
      if (topModalBtn) {
        topModalBtn.click();
        return true;
      }
    }

    // Bổ sung tìm các nút đóng modal thông dụng chứa icon close/arrow_back
    const anyCloseBtn = Array.from(
      document.querySelectorAll(
        '.fixed.inset-0:not([data-app-exit]) button:has(span.material-symbols-outlined)'
      )
    ) as HTMLButtonElement[];

    const matchingCloseBtn = anyCloseBtn.reverse().find((btn) => {
      const text = btn.textContent || '';
      return text.includes('close') || text.includes('arrow_back') || text.includes('cancel') || btn.title === 'Đóng';
    });

    if (matchingCloseBtn) {
      matchingCloseBtn.click();
      return true;
    }

    // Kiểm tra xem có bất kỳ modal / overlay nào khác đang hiển thị không
    const hasOpenModal = document.querySelector('.fixed.inset-0:not([data-app-exit]):not(.pointer-events-none)');
    if (hasOpenModal) {
      // Đang có modal khác mở nhưng không có nút đóng tiêu chuẩn -> Không mở thoát ứng dụng
      return true;
    }

    // 2. Lấy đường dẫn hiện tại
    const currentPath = locationRef.current.pathname;

    // Nếu đang ở trong một dự án cụ thể (/projects/:projectId/...) → Quay lại danh sách tất cả dự án
    if (currentPath.startsWith('/projects/') && currentPath !== '/projects') {
      navigateRef.current('/projects');
      return true; // đã xử lý quay lại
    }

    const isRootScreen =
      currentPath === '' ||
      currentPath === '/' ||
      currentPath === '/projects' ||
      currentPath === '/dashboard' ||
      currentPath === '/login';

    if (!isRootScreen) {
      // Đang ở trang phụ khác (/attendance, /account, /materials, /cost-plan...) → Quay lại /projects
      navigateRef.current('/projects');
      return true; // đã xử lý quay lại
    }

    // 3. Đang ở màn hình chính (Root) → Mở modal xác nhận thoát ứng dụng
    setIsExitConfirmOpen(true);
    return true; // đã xử lý chặn thoát để hiển thị modal xác nhận
  };

  useEffect(() => {
    refreshUser();

    // Thiết lập guard history để bắt sự kiện nút Back trên trình duyệt di động / PWA
    try {
      window.history.pushState({ titsmartApp: true }, '', window.location.href);
    } catch (_) {}

    const onPopState = () => {
      const consumed = handleGlobalBack();
      if (consumed) {
        try {
          window.history.pushState({ titsmartApp: true }, '', window.location.href);
        } catch (_) {}
      }
    };

    window.addEventListener('popstate', onPopState);

    // Xử lý nút back phần cứng trên Android qua plugin @capacitor/app chính thức
    let capListener: any = null;
    try {
      CapApp.addListener('backButton', () => {
        handleGlobalBack();
      })
        .then((handle) => {
          capListener = handle;
        })
        .catch((err) => {
          console.warn('Capacitor backButton listener failed:', err);
        });
    } catch (e) {
      console.warn('CapApp not available:', e);
    }

    // Bắt sự kiện người dùng bấm nút tắt app (dấu X) trên Electron Desktop
    let unsubscribeClose: (() => void) | undefined = undefined;
    if (window.electronAPI?.onRequestClose) {
      unsubscribeClose = window.electronAPI.onRequestClose(() => {
        setIsExitConfirmOpen(true);
      });
    }

    // Lắng nghe mở URL từ Windows Notification click
    if (window.electronAPI?.on) {
      window.electronAPI.on('navigate:url', (targetUrl: string) => {
        if (targetUrl) {
          navigateRef.current(targetUrl);
        }
      });
    }

    return () => {
      window.removeEventListener('popstate', onPopState);
      if (capListener && typeof capListener.remove === 'function') {
        capListener.remove();
      }
      if (unsubscribeClose) {
        unsubscribeClose();
      }
    };
  }, [refreshUser]);

  useEffect(() => {
    if (!user || !isSessionVerified) return;
    requestSystemNotificationPermission().then(() => {
      // Tự động đăng ký Device Token cho điện thoại (Android / iOS)
      import('./services/notificationDispatchService').then(m => {
        m.registerWebDeviceToken(user.id, user.username).catch(() => {});
      });
    });
    fetchProjects();
    fetchTasks();
    fetchMaterials();
    fetchIssues();
    fetchEngineers();
    fetchActivityLogs();
    fetchNotifications();
    fetchDirectMessages();
    
    // Bật đồng bộ Realtime tối ưu giữa các thiết bị
    const cleanup = setupRealtimeSync();

    return () => {
      if (cleanup) cleanup();
    };
  }, [user?.id, isSessionVerified]);

  // Khi người dùng bấm vào thông báo hoặc vào màn hình chứa nội dung tạo nên thông báo (highlight, taskId, fundId)
  // Tự động nhận diện thông báo tương ứng của dự án đó đã đọc và trừ ngay 1 trên badge
  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(location.search);
    const highlight = params.get('highlight');
    const taskId = params.get('taskId');
    const fundId = params.get('fundId');
    if (!highlight && !taskId && !fundId) return;

    const notifs = useRealtimeStore.getState().notifications || [];
    const readStorageKey = `buildcore_read_notifs_${user?.id || user?.username || 'guest'}`;
    let localReadIds = new Set<string>();
    try {
      const raw = localStorage.getItem(readStorageKey);
      if (raw) localReadIds = new Set(JSON.parse(raw));
    } catch {}

    const decodedHighlight = highlight ? decodeURIComponent(highlight).trim().toLowerCase() : '';

    notifs.forEach((n) => {
      if (n.read || localReadIds.has(n.id)) return;
      const text = `${n.title || ''} ${n.message || ''} ${n.link || ''}`.toLowerCase();
      let isMatch = false;
      if (decodedHighlight && decodedHighlight.length >= 3 && text.includes(decodedHighlight)) isMatch = true;
      if (taskId && text.includes(taskId.toLowerCase())) isMatch = true;
      if (fundId && text.includes(fundId.toLowerCase())) isMatch = true;

      if (isMatch) {
        localReadIds.add(n.id);
        try {
          localStorage.setItem(readStorageKey, JSON.stringify(Array.from(localReadIds).slice(-500)));
        } catch {}
        useRealtimeStore.getState().markNotificationRead(n.id);
      }
    });
  }, [location.pathname, location.search, user?.id]);

  return (
    <>
      {user && isCompanyBlocked && (
        <div className="fixed inset-0 z-[10500] bg-slate-900/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            <div className="bg-rose-700 px-6 py-5 text-white flex items-center gap-3">
              <span className="material-symbols-outlined text-3xl">
                {companyBlockReason === 'expired' ? 'event_busy' : 'lock'}
              </span>
              <div>
                <h2 className="text-base font-extrabold">
                  {companyBlockReason === 'expired'
                    ? 'Tạm ngưng dịch vụ — Gói thuê bao đã hết hạn'
                    : 'Tạm ngưng dịch vụ — Tài khoản doanh nghiệp đang bị khóa'}
                </h2>
                <p className="text-xs text-rose-100 mt-0.5">
                  {companyBlockInfo?.companyName || companyName}
                  {companyBlockInfo?.companyCode ? ` (${companyBlockInfo.companyCode})` : ''}
                </p>
              </div>
            </div>
            <div className="p-6 space-y-4 text-xs text-slate-700">
              <p className="leading-relaxed">
                {companyBlockReason === 'expired'
                  ? `Gói thuê bao của doanh nghiệp bạn đã hết hạn${
                      companyBlockInfo?.expiryDate
                        ? ` vào ngày ${new Date(companyBlockInfo.expiryDate).toLocaleDateString('vi-VN')}`
                        : ''
                    }. Hệ thống tạm thời hạn chế truy cập dữ liệu cho đến khi hoàn tất gia hạn.`
                  : 'Tài khoản doanh nghiệp hiện đang tạm khóa bởi Quản trị nền tảng (Super Admin).'}
              </p>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-slate-900">Hướng dẫn xử lý</div>
                <p className="text-slate-600">
                  {companyBlockReason === 'expired' && isAdminUser
                    ? 'Bạn đang đăng nhập với quyền Quản trị viên công ty. Bấm nút bên dưới để lấy mã VietQR gia hạn và hệ thống sẽ tự mở khóa ngay sau khi chuyển khoản.'
                    : 'Vui lòng liên hệ Quản trị viên công ty hoặc bộ phận hỗ trợ TITSMART để gia hạn gói dịch vụ và kích hoạt lại hệ thống.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {companyBlockReason === 'expired' && isAdminUser && (
                  <button
                    type="button"
                    onClick={() => setIsRenewalModalOpen(true)}
                    className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">qr_code_2</span>
                    <span>Thanh toán gia hạn ngay qua VietQR</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void logout().then(() => navigate('/login', { replace: true }))}
                  className="h-9 px-4 rounded-lg bg-[#002060] hover:bg-[#001644] text-white font-bold cursor-pointer"
                >
                  Đăng xuất
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <SubscriptionPaymentModal
        isOpen={isRenewalModalOpen}
        onClose={() => setIsRenewalModalOpen(false)}
        initialInvoice={platformEntitlements?.pendingInvoice}
        companyName={companyBlockInfo?.companyName || companyName}
        expiryDate={companyBlockInfo?.expiryDate}
        onPaymentSuccess={async () => {
          await fetchPlatformEntitlementsFromCloud(user?.companyId, user?.email);
          setIsRenewalModalOpen(false);
        }}
      />
      <UpdateNotifier />
      <GlobalUploadModal />
      <GlobalNotificationToast />
      <LogoutBlockingModal />
      <BrandingBlockingModal />
      <AppExitConfirmModal
        isOpen={isExitConfirmOpen}
        onClose={() => setIsExitConfirmOpen(false)}
        onConfirm={handleConfirmExit}
      />
      {/* Floating widgets rendered at root level to avoid z-index stacking context and overflow issues from Layout */}
      {user && isSessionVerified && !isAdminUser && isNotifEnabled && <NotificationBell />}
      {user && isSessionVerified && !isAdminUser && isApprovalEnabled && <ApprovalCenterButton />}
      {user && isSessionVerified && !isAdminUser && isChatEnabled && <ChatWidget />}

      <React.Suspense
        fallback={
          <div className="flex h-screen w-full items-center justify-center bg-slate-50">
            <div className="flex flex-col items-center gap-3">
              <div className="h-9 w-9 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
              <span className="text-xs font-semibold text-slate-500">Đang tải ứng dụng...</span>
            </div>
          </div>
        }
      >
        <Routes>
        <Route path="/login" element={user && isSessionVerified ? <Navigate to={isAdminUser ? '/admin' : (isDashEnabled ? '/dashboard' : '/settings?tab=account')} replace /> : renderLogin()} />
        <Route
          path="/company-admin/login"
          element={
            <React.Suspense fallback={<div className="flex h-screen w-full items-center justify-center bg-slate-50 text-xs font-semibold text-slate-500">Đang tải trang...</div>}>
              <CompanyAdminLoginPage />
            </React.Suspense>
          }
        />
        <Route
          path="/company-admin"
          element={
            <React.Suspense fallback={<div className="flex h-screen w-full items-center justify-center bg-slate-50 text-xs font-semibold text-slate-500">Đang tải trang...</div>}>
              <CompanyAdminPortalPage />
            </React.Suspense>
          }
        />
        <Route element={<ProtectedLayout />}>
          <Route path="/" element={<Navigate to={isAdminUser ? '/admin' : (isDashEnabled ? '/dashboard' : '/settings?tab=account')} replace />} />
          <Route path="/admin" element={<SystemAdminGuard><AdminConsolePage /></SystemAdminGuard>} />
          <Route path="/admin/*" element={<SystemAdminGuard><AdminConsolePage /></SystemAdminGuard>} />
          <Route path="/dashboard" element={<ModuleGuard moduleKey="dashboard"><DashboardPage /></ModuleGuard>} />
          <Route path="/tasks-overview" element={<ModuleGuard moduleKey="tasks" subTabKey="tasks-overview"><TaskOverviewPage /></ModuleGuard>} />
          <Route path="/task-assignment" element={<ModuleGuard moduleKey="tasks" subTabKey="task-assignment"><TaskAssignmentPage /></ModuleGuard>} />
          <Route path="/my-tasks" element={<ModuleGuard moduleKey="tasks" subTabKey="my-tasks"><MyTasksPage /></ModuleGuard>} />
          <Route path="/projects" element={<ModuleGuard moduleKey="projects"><ProjectManagementPage /></ModuleGuard>} />
          <Route path="/projects/:projectId" element={<ModuleGuard moduleKey="projects"><ProjectDetailPage /></ModuleGuard>}>
            <Route index element={<ModuleGuard moduleKey="projects" subTabKey="overview"><ProjectOverviewTab /></ModuleGuard>} />
            <Route path="overview" element={<ModuleGuard moduleKey="projects" subTabKey="overview"><ProjectOverviewTab /></ModuleGuard>} />
            <Route path="plan" element={<ModuleGuard moduleKey="projects" subTabKey="plan"><ProjectWorkPlanTab /></ModuleGuard>} />
            <Route path="tasks" element={<ModuleGuard moduleKey="projects" subTabKey="tasks"><TaskManagementPage /></ModuleGuard>} />
            <Route path="field-logs" element={<ModuleGuard moduleKey="projects" subTabKey="field-logs"><FieldLogsPage /></ModuleGuard>} />
            <Route path="cost-plan" element={<ModuleGuard moduleKey="projects" subTabKey="cost-plan"><ProjectCostPlanPage /></ModuleGuard>} />
            <Route path="inventory" element={<ModuleGuard moduleKey="projects" subTabKey="inventory"><MaterialTrackingPage /></ModuleGuard>} />
            <Route path="documents" element={<ModuleGuard moduleKey="projects" subTabKey="documents"><DocumentTrackingPage /></ModuleGuard>} />
            <Route path="diagram" element={<ModuleGuard moduleKey="projects" subTabKey="diagram"><ProjectDiagramTab /></ModuleGuard>} />
          </Route>
          <Route path="/tasks" element={<ModuleGuard moduleKey="tasks"><TaskManagementPage /></ModuleGuard>} />
          <Route path="/work-plan" element={<ModuleGuard moduleKey="tasks" subTabKey="work-plan"><WorkPlanPage /></ModuleGuard>} />
          <Route path="/schedule" element={<Navigate to="/work-plan" replace />} />
          <Route path="/document-tracking" element={<ModuleGuard moduleKey="documents"><DocumentTrackingPage /></ModuleGuard>} />
          <Route path="/field-logs" element={<ModuleGuard moduleKey="projects" subTabKey="field-logs"><FieldLogsPage /></ModuleGuard>} />
          <Route path="/materials" element={<ModuleGuard moduleKey="materials"><MaterialTrackingPage /></ModuleGuard>} />
          <Route path="/cost-plan" element={<ModuleGuard moduleKey="finance"><ProjectCostPlanPage /></ModuleGuard>} />
          <Route path="/office-costs" element={<ModuleGuard moduleKey="finance" subTabKey="EXPENSE"><OfficeCostsPage /></ModuleGuard>} />
          <Route path="/issues" element={<ModuleGuard moduleKey="tasks" subTabKey="issues"><IssueResolutionPage /></ModuleGuard>} />
          <Route path="/personnel" element={<ModuleGuard moduleKey="hr" subTabKey="personnel"><PersonnelPage /></ModuleGuard>} />
          <Route path="/activity-log" element={isAdminUser ? <AdminConsolePage /> : <ActivityLogPage />} />
          <Route path="/attendance" element={<ModuleGuard moduleKey="hr"><AttendancePage /></ModuleGuard>} />
          <Route path="/account" element={isAdminUser ? <Navigate to="/admin" replace /> : <AccountPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/email" element={<ModuleGuard moduleKey="collaboration" subTabKey="email"><EmailPage /></ModuleGuard>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </React.Suspense>
    </>
  );
};

export const App: React.FC = () => {
  if (supabaseConfigError) {
    return <ConfigMissingScreen message={supabaseConfigError} />;
  }
  return <AppShell />;
};

export default App;
