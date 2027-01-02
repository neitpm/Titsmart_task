import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  AppWindow,
  Bell,
  BellRing,
  Building2,
  Check,
  Hash,
  KeyRound,
  ListFilter,
  LogOut,
  MessageSquare,
  PanelLeft,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { MAX_COMPANY_NAME_LEN, MAX_COMPANY_SLOGAN_LEN, useUIStore } from '../../services/uiStore';
import { useAuthStore, isSystemAdmin, isCompanyAdmin, hasPermission } from '../../services/authStore';
import { broadcastRealtimeSync } from '../../services/realtimeStore';
import { deleteStorageFiles, uploadAttachment } from '../../utils/fileUploadHelper';
import { Modal } from './Modal';
import { StatusTransitionPill } from './EnterpriseModalBlocks';
import { ChangePasswordModal } from './ChangePasswordModal';
import { RoleLevelConfigModal } from './RoleLevelConfigModal';
import { FlatToggle } from '../settings/AppSettingsShared';
import { showToast } from '../../services/toastStore';
import { registerWebDeviceToken } from '../../services/notificationDispatchService';
import { requestSystemNotificationPermission, sendSystemNotification } from '../../services/systemNotificationService';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const logout = useAuthStore(state => state.logout);
  const user = useAuthStore(state => state.user);
  const isAdmin = isSystemAdmin(user) || isCompanyAdmin(user) || hasPermission(user, 'MANAGE_SETTINGS' as any);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isRoleConfigOpen, setIsRoleConfigOpen] = useState(false);
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' | 'error' = 'success') => {
    showToast(message, type);
  };

  const {
    modalLayoutMode,
    sidebarHoverToExpand,
    sidebarShowToggleButton,
    showNotificationBell,
    autoShowNotificationPopup,
    showChatWidget,
    companyName,
    companySlogan,
    companyLogo,
    tablePaginationMode,
    tablePageSize,
    setTablePaginationMode,
    setTablePageSize,
    setSidebarHoverToExpand,
    setSidebarShowToggleButton,
    setShowNotificationBell,
    setAutoShowNotificationPopup,
    setShowChatWidget,
    setCompanyName,
    setCompanySlogan,
    setCompanyLogo,
    setIsApplyingBranding,
    saveBrandingToCloud,
  } = useUIStore();

  const [inputCompanyName, setInputCompanyName] = useState(companyName || 'TITSMART');
  const [inputCompanySlogan, setInputCompanySlogan] = useState(companySlogan || 'Project Manager');
  const [inputCompanyLogo, setInputCompanyLogo] = useState<string | null>(companyLogo || null);
  const [isPushRegistered, setIsPushRegistered] = useState<boolean>(() => {
    try {
      return localStorage.getItem('titsmart_push_enabled') === 'true' || (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted');
    } catch {
      return false;
    }
  });
  const [isRegisteringPush, setIsRegisteringPush] = useState(false);

  const handleTogglePushNotifications = async (enable: boolean) => {
    if (!enable) {
      setIsPushRegistered(false);
      localStorage.setItem('titsmart_push_enabled', 'false');
      triggerToast('Đã tắt nhận chuông điện thoại khi tắt app trên thiết bị này.', 'info');
      return;
    }

    setIsRegisteringPush(true);
    try {
      await requestSystemNotificationPermission();
      const ok = await registerWebDeviceToken(user?.id, user?.username);
      if (ok) {
        setIsPushRegistered(true);
        localStorage.setItem('titsmart_push_enabled', 'true');
        sendSystemNotification({
          title: 'Đã kích hoạt thông báo đẩy!',
          body: 'Điện thoại của bạn giờ đây sẽ nhận được chuông và thông báo ngay cả khi tắt ứng dụng.',
        });
        triggerToast('Đã lưu cấu hình! Điện thoại sẽ đổ chuông khi tắt app.', 'success');
      } else {
        triggerToast('Vui lòng cấp quyền thông báo trong Cài đặt của máy!', 'warning');
      }
    } catch (err) {
      console.error(err);
      triggerToast('Lỗi khi kích hoạt thông báo đẩy!', 'error');
    } finally {
      setIsRegisteringPush(false);
    }
  };
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Sync state when modal opens or store changes
  React.useEffect(() => {
    if (isOpen) {
      setInputCompanyName(companyName || 'TITSMART');
      setInputCompanySlogan(companySlogan || 'Project Manager');
      setInputCompanyLogo(companyLogo || null);
      setIsSaving(false);
    }
  }, [isOpen, companyName, companySlogan, companyLogo]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) {
      triggerToast('Chỉ Quản trị viên (Admin) mới có quyền thay đổi logo công ty!', 'warning');
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      triggerToast('Ảnh logo không được vượt quá 5MB!', 'warning');
      return;
    }

    try {
      // Tải logo lên Supabase Storage bucket 'titsmart-images' để tạo public URL dùng cho toàn bộ người dùng
      const uploadRes = await uploadAttachment(file, 'company_branding');
      if (uploadRes && uploadRes.url) {
        setInputCompanyLogo(uploadRes.url);
        triggerToast('Tải ảnh logo lên đám mây thành công!', 'info');
      }
    } catch (err) {
      console.warn('Lỗi tải logo lên storage, dùng fallback local:', err);
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        if (base64) {
          setInputCompanyLogo(base64);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveBranding = async () => {
    if (!isAdmin) {
      triggerToast('Chỉ Quản trị viên (Admin) mới có quyền thay đổi thông tin thương hiệu!', 'warning');
      return;
    }
    if (isSaving) return;
    setIsSaving(true);
    setIsApplyingBranding(true);

    const finalName = (inputCompanyName.trim() || 'TITSMART').slice(0, MAX_COMPANY_NAME_LEN);
    const finalSlogan = (inputCompanySlogan.trim() || 'Project Manager').slice(0, MAX_COMPANY_SLOGAN_LEN);
    const finalLogo = inputCompanyLogo;

    // Đóng Modal ngay lập tức để toàn bộ ứng dụng hiển thị loading blocking
    onClose();

    try {
      // 1. Lưu đồng bộ lên Supabase Cloud
      await saveBrandingToCloud({
        companyName: finalName,
        companySlogan: finalSlogan,
        companyLogo: finalLogo,
        updatedBy: user?.name || user?.username || 'Admin',
      });

      // 2. Phát tín hiệu realtime broadcast để tất cả người dùng khác đang mở app tự động cập nhật ngay lập tức
      broadcastRealtimeSync('branding');

      // Giữ loading blocking 0.5s cho trải nghiệm mượt mà
      await new Promise((res) => setTimeout(res, 500));

      triggerToast('Đã lưu và đồng bộ thương hiệu cho toàn bộ người dùng!', 'success');
    } catch (err: any) {
      console.error('Lỗi lưu branding lên cloud:', err);
      // Fallback lưu local store
      setCompanyName(finalName);
      setCompanySlogan(finalSlogan);
      setCompanyLogo(finalLogo);
      triggerToast('Đã lưu thương hiệu vào thiết bị!', 'info');
    } finally {
      setIsSaving(false);
      setIsApplyingBranding(false);
    }
  };

  const handleResetBranding = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setIsApplyingBranding(true);

    onClose();

    try {
      await saveBrandingToCloud({
        companyName: 'TITSMART',
        companySlogan: 'Project Manager',
        companyLogo: null,
        updatedBy: user?.name || user?.username || 'Admin',
      });

      broadcastRealtimeSync('branding');
      await new Promise((res) => setTimeout(res, 500));

      setInputCompanyName('TITSMART');
      setInputCompanySlogan('Project Manager');
      setInputCompanyLogo(null);

      triggerToast('Đã khôi phục thương hiệu mặc định TITSMART cho tất cả mọi người!', 'info');
    } catch (err) {
      console.error('Lỗi reset branding:', err);
      setInputCompanyName('TITSMART');
      setInputCompanySlogan('Project Manager');
      setInputCompanyLogo(null);
      setCompanyName('TITSMART');
      setCompanySlogan('Project Manager');
      setCompanyLogo(null);
    } finally {
      setIsSaving(false);
      setIsApplyingBranding(false);
    }
  };

  const [isConfirmLogoutOpen, setIsConfirmLogoutOpen] = useState(false);

  const handleLogout = async () => {
    setIsConfirmLogoutOpen(false);
    onClose();
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={() => {
          if (!isSaving) onClose();
        }}
        title="Cài đặt hệ thống"
        icon="settings"
        size="md"
        requireConfirmOnClose={false}
      >
        <div className="p-4 sm:p-5 space-y-4 relative font-sans">
          {modalLayoutMode === 'enterprise' && (
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-50/80 border border-slate-200 flex items-center justify-between flex-wrap gap-2">
              <StatusTransitionPill fromLabel="Hệ thống" toLabel={isAdmin ? 'Cấu hình Admin' : 'Cài đặt cá nhân'} tone="blue" />
              <span className="text-[11px] font-sans tabular-nums text-slate-500">{user?.name || user?.username || ''}</span>
            </div>
          )}

          {/* Blocking Overlay khi đang lưu cài đặt */}
          {isSaving && (
            <div className="absolute inset-0 bg-white/85 rounded-xl z-50 flex flex-col items-center justify-center gap-3 animate-in fade-in duration-200 select-none">
              <div className="w-9 h-9 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
              <div className="text-center">
                <p className="text-xs font-bold text-slate-800">Đang lưu cài đặt...</p>
                <p className="text-[11px] text-slate-500">Vui lòng chờ trong giây lát</p>
              </div>
            </div>
          )}

          {/* Section: Nhận diện thương hiệu (Tên công ty & Slogan) - CHỈ ADMIN MỚI NHÌN THẤY */}
          {isAdmin && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 size={16} strokeWidth={2} className="text-primary shrink-0" />
                  <span className="text-[13px] font-semibold text-slate-900">Thương hiệu &amp; Tên công ty</span>
                </div>
                {(inputCompanyName !== 'TITSMART' || inputCompanySlogan !== 'Project Manager') && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleResetBranding}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-rose-600 transition-colors cursor-pointer disabled:opacity-50"
                    title="Khôi phục mặc định TITSMART"
                  >
                    <RotateCcw size={13} strokeWidth={2} />
                    <span>Mặc định</span>
                  </button>
                )}
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Tên công ty / Ứng dụng
                    </label>
                    <span className={`text-[11px] font-medium tabular-nums ${inputCompanyName.length >= MAX_COMPANY_NAME_LEN ? 'text-amber-600' : 'text-slate-400'}`}>
                      {inputCompanyName.length}/{MAX_COMPANY_NAME_LEN}
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={MAX_COMPANY_NAME_LEN}
                    disabled={isSaving}
                    value={inputCompanyName}
                    onChange={(e) => setInputCompanyName(e.target.value.slice(0, MAX_COMPANY_NAME_LEN))}
                    placeholder="Ví dụ: TITSMART..."
                    className="h-9 w-full px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-colors disabled:bg-slate-50 disabled:cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Logo công ty
                  </label>
                  <div className="flex items-center gap-3 flex-wrap">
                    <img
                      src={inputCompanyLogo || './logo.png'}
                      alt="Logo Preview"
                      className="w-10 h-10 object-contain shrink-0"
                    />
                    <div className="flex items-center gap-2 flex-wrap">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        disabled={isSaving}
                        onChange={handleLogoUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => fileInputRef.current?.click()}
                        className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Upload size={14} strokeWidth={2} className="text-primary" />
                        <span>{inputCompanyLogo ? 'Thay đổi logo' : 'Tải lên logo'}</span>
                      </button>
                      {inputCompanyLogo && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => {
                            if (inputCompanyLogo) deleteStorageFiles([inputCompanyLogo]);
                            setInputCompanyLogo(null);
                          }}
                          className="h-9 px-3.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50"
                          title="Dùng lại logo mặc định"
                        >
                          <Trash2 size={14} strokeWidth={2} />
                          <span>Xóa logo</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Slogan / Dòng phụ đề
                    </label>
                    <span className={`text-[11px] font-medium tabular-nums ${inputCompanySlogan.length >= MAX_COMPANY_SLOGAN_LEN ? 'text-amber-600' : 'text-slate-400'}`}>
                      {inputCompanySlogan.length}/{MAX_COMPANY_SLOGAN_LEN}
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={MAX_COMPANY_SLOGAN_LEN}
                    disabled={isSaving}
                    value={inputCompanySlogan}
                    onChange={(e) => setInputCompanySlogan(e.target.value.slice(0, MAX_COMPANY_SLOGAN_LEN))}
                    placeholder="Ví dụ: Project Manager..."
                    className="h-9 w-full px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-colors disabled:bg-slate-50 disabled:cursor-not-allowed"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  {/* Live Preview mô phỏng ô đầu Sidebar */}
                  <div className="w-[220px] h-12 px-2 flex items-center border border-slate-200 rounded-lg bg-white overflow-hidden">
                    <img src={inputCompanyLogo || './logo.png'} alt="Logo" className="w-6 h-6 object-contain rounded-md shrink-0" />
                    <div className="min-w-0 flex-1 ml-2.5 overflow-hidden">
                      <span
                        className={`font-extrabold text-primary block leading-tight truncate whitespace-nowrap ${
                          inputCompanyName.length > 18 ? 'text-xs' : 'text-[13px]'
                        }`}
                      >
                        {inputCompanyName.trim() || 'TITSMART'}
                      </span>
                      <span className="text-slate-500 font-semibold text-[10px] uppercase tracking-wide block truncate whitespace-nowrap leading-tight mt-0.5">
                        {inputCompanySlogan.trim() || 'Project Manager'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSaveBranding}
                    className="h-9 px-3.5 rounded-lg bg-primary hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSaving ? (
                      <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Check size={14} strokeWidth={2.4} />
                    )}
                    <span>{isSaving ? 'Đang lưu...' : 'Áp dụng'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Unified Settings List Container */}
          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {/* Kiểu hiển thị danh sách */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-4 py-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <ListFilter size={16} strokeWidth={2} className="text-slate-500 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <span className="text-[13px] font-semibold text-slate-900 block">Kiểu hiển thị danh sách</span>
                  <span className="text-xs text-slate-500 block">Tiến độ công việc &amp; các bảng biểu</span>
                </div>
              </div>
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 border border-slate-200 shrink-0 self-start sm:self-center">
                <button
                  type="button"
                  onClick={() => {
                    setTablePaginationMode('infinite');
                    triggerToast('Đã bật Cuộn tải thêm', 'success');
                  }}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    tablePaginationMode === 'infinite'
                      ? 'bg-white text-primary border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Vuốt hoặc cuộn chuột xuống đáy tự động nạp thêm dữ liệu"
                >
                  Cuộn tải thêm
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTablePaginationMode('pagination');
                    triggerToast('Đã bật Phân trang', 'success');
                  }}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    tablePaginationMode === 'pagination'
                      ? 'bg-white text-primary border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Chia trang truyền thống: Đầu, Trước, Sau, Cuối"
                >
                  Phân trang
                </button>
              </div>
            </div>

            {/* Số dòng nạp mỗi lần */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-4 py-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Hash size={16} strokeWidth={2} className="text-slate-500 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <span className="text-[13px] font-semibold text-slate-900 block">Số dòng nạp mỗi lần</span>
                  <span className="text-xs text-slate-500 block">Số bản ghi hiển thị hoặc tải thêm</span>
                </div>
              </div>
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 border border-slate-200 shrink-0 self-start sm:self-center">
                {[25, 50, 100].map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => {
                      setTablePageSize(size);
                      triggerToast(`Đã đổi số dòng tải mỗi lần thành ${size}`, 'success');
                    }}
                    className={`h-7 px-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      tablePageSize === size
                        ? 'bg-white text-primary border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {size} dòng
                  </button>
                ))}
              </div>
            </div>

            {/* Sidebar Mode (Desktop Only) */}
            <div className="hidden sm:flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <PanelLeft size={16} strokeWidth={2} className="text-slate-500 shrink-0" />
                <span className="text-[13px] font-semibold text-slate-900">Thanh điều hướng</span>
              </div>
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 border border-slate-200 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSidebarShowToggleButton(true);
                    setSidebarHoverToExpand(false);
                    triggerToast('Đã chuyển thanh điều hướng sang chế độ Ghim cố định', 'success');
                  }}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    sidebarShowToggleButton
                      ? 'bg-white text-primary border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ghim
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarHoverToExpand(true);
                    setSidebarShowToggleButton(false);
                    triggerToast('Đã chuyển thanh điều hướng sang chế độ Rê chuột', 'success');
                  }}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    sidebarHoverToExpand
                      ? 'bg-white text-primary border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Rê chuột
                </button>
              </div>
            </div>

            {/* Mobile Push Notification */}
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing size={16} strokeWidth={2} className="text-slate-500 shrink-0" />
                <span className="text-[13px] font-semibold text-slate-900">Chuông điện thoại khi tắt app</span>
              </div>
              <FlatToggle
                checked={isPushRegistered}
                disabled={isRegisteringPush}
                ariaLabel="Chuông điện thoại khi tắt app"
                onChange={(next) => handleTogglePushNotifications(next)}
              />
            </div>

            {/* Notification Bell */}
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Bell size={16} strokeWidth={2} className="text-slate-500 shrink-0" />
                <span className="text-[13px] font-semibold text-slate-900">Nút chuông thông báo</span>
              </div>
              <FlatToggle
                checked={showNotificationBell}
                ariaLabel="Nút chuông thông báo"
                onChange={(next) => {
                  setShowNotificationBell(next);
                  triggerToast(next ? 'Đã bật chuông thông báo' : 'Đã tắt chuông thông báo', 'info');
                }}
              />
            </div>

            {/* Auto Notification Popup on startup */}
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <AppWindow size={16} strokeWidth={2} className="text-slate-500 shrink-0" />
                <span className="text-[13px] font-semibold text-slate-900">Thông báo khi mở app</span>
              </div>
              <FlatToggle
                checked={autoShowNotificationPopup}
                ariaLabel="Thông báo khi mở app"
                onChange={(next) => {
                  setAutoShowNotificationPopup(next);
                  triggerToast(next ? 'Đã bật popup nhắc việc khi mở app' : 'Đã tắt popup khi mở app', 'info');
                }}
              />
            </div>

            {/* Chat Widget Button Toggle */}
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <MessageSquare size={16} strokeWidth={2} className="text-slate-500 shrink-0" />
                <span className="text-[13px] font-semibold text-slate-900">Nút Chat nội bộ</span>
              </div>
              <FlatToggle
                checked={showChatWidget}
                ariaLabel="Nút Chat nội bộ"
                onChange={(next) => {
                  setShowChatWidget(next);
                  triggerToast(next ? 'Đã bật Chat nội bộ' : 'Đã ẩn Chat nội bộ', 'info');
                }}
              />
            </div>
          </div>

          {/* Account & Security Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsChangePasswordOpen(true)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <KeyRound size={14} strokeWidth={2} className="text-slate-500" />
                <span>Đổi mật khẩu</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setIsRoleConfigOpen(true)}
                  className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <ShieldCheck size={14} strokeWidth={2} className="text-primary" />
                  <span>Phân quyền</span>
                </button>
              )}
            </div>

            {user && (
              <button
                type="button"
                onClick={() => setIsConfirmLogoutOpen(true)}
                className="h-9 px-3.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <LogOut size={14} strokeWidth={2} />
                <span>Đăng xuất</span>
              </button>
            )}
          </div>

          {/* Version info */}
          <div className="text-center pt-1">
            <span className="text-[11px] font-sans tabular-nums text-slate-400 font-medium">
              Phiên bản v{import.meta.env.VITE_APP_VERSION || '1.0.0'}
            </span>
          </div>
        </div>
      </Modal>

      {/* Confirm Logout Modal */}
      <Modal
        isOpen={isConfirmLogoutOpen}
        onClose={() => setIsConfirmLogoutOpen(false)}
        title="Xác nhận đăng xuất"
        icon="logout"
        size="md"
      >
        <div className="p-5 space-y-4 font-sans">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <AlertTriangle size={20} strokeWidth={2} />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">Bạn có chắc chắn muốn đăng xuất?</p>
              <p className="text-xs text-slate-500 mt-0.5">Phiên làm việc hiện tại của bạn sẽ kết thúc.</p>
            </div>
          </div>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsConfirmLogoutOpen(false)}
              className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              <LogOut size={14} strokeWidth={2} />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Role Level Config Modal */}
      <RoleLevelConfigModal
        isOpen={isRoleConfigOpen}
        onClose={() => setIsRoleConfigOpen(false)}
      />

      {/* Change Password Modal */}
      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        onClose={() => setIsChangePasswordOpen(false)}
        onSuccess={() => triggerToast('Đổi mật khẩu tài khoản thành công!', 'success')}
      />
    </>
  );
};
