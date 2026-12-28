import React, { useState } from 'react';
import { useAuthStore } from '../../services/authStore';
import { useUIStore } from '../../services/uiStore';
import { StatusTransitionPill } from './EnterpriseModalBlocks';
import { Modal, MODAL_Z_INDEX } from './Modal';

interface ChangePasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { user, changePassword } = useAuthStore();
  const modalLayoutMode = useUIStore((s) => s.modalLayoutMode);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  if (!isOpen) return null;

  const handleResetForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setErrorMessage('');
    setSuccessMessage('');
  };

  const handleClose = () => {
    handleResetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!currentPassword) {
      setErrorMessage('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }

    if (!newPassword) {
      setErrorMessage('Vui lòng nhập mật khẩu mới.');
      return;
    }

    if (newPassword.length < 6) {
      setErrorMessage('Mật khẩu mới phải có độ dài tối thiểu từ 6 ký tự trở lên.');
      return;
    }

    if (newPassword === currentPassword) {
      setErrorMessage('Mật khẩu mới không được trùng với mật khẩu hiện tại.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('Mật khẩu xác nhận không khớp với mật khẩu mới.');
      return;
    }

    setLoading(true);
    try {
      const res = await changePassword(currentPassword, newPassword);
      if (!res.ok) {
        setErrorMessage(res.error || 'Đổi mật khẩu thất bại. Vui lòng kiểm tra lại mật khẩu hiện tại.');
      } else {
        setSuccessMessage('Đổi mật khẩu thành công!');
        setTimeout(() => {
          handleClose();
          if (onSuccess) onSuccess();
        }, 1200);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Có lỗi xảy ra khi kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Đổi mật khẩu"
      icon="lock"
      size="sm"
      zIndexClass={MODAL_Z_INDEX.NESTED}
      mobileSheet
      footer={
        <>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            className="px-3.5 py-2 rounded-none border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            form="change-password-form"
            disabled={loading || Boolean(successMessage)}
            className="px-4 py-2 rounded-none bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {loading && (
              <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
            )}
            <span>{loading ? 'Đang lưu...' : 'Lưu mật khẩu'}</span>
          </button>
        </>
      }
    >
      {modalLayoutMode === 'enterprise' ? (
        <div className="px-3 py-2 mb-3 bg-slate-50/80 border border-slate-200 flex items-center justify-between flex-wrap gap-2">
          <StatusTransitionPill fromLabel="Bảo mật" toLabel="Đổi mật khẩu" tone="blue" />
          <span className="text-[11px] font-mono text-slate-500">{user?.username || user?.email || 'Tài khoản'}</span>
        </div>
      ) : (
        <div className="text-[11px] text-slate-500 mb-3">
          Tài khoản: <strong className="text-slate-700">{user?.username || user?.email || 'Người dùng'}</strong>
        </div>
      )}
      <form id="change-password-form" onSubmit={handleSubmit} className="space-y-4">
          
          {/* Error message banner */}
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200/80 rounded-none flex items-start gap-2.5 text-xs text-rose-700 font-medium animate-in fade-in">
              <span className="material-symbols-outlined text-rose-500 text-base shrink-0 mt-0.5">error</span>
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}

          {/* Success message banner */}
          {successMessage && (
            <div className="p-3 bg-emerald-50 border border-emerald-200/80 rounded-none flex items-center gap-2.5 text-xs text-emerald-700 font-bold animate-in fade-in">
              <span className="material-symbols-outlined text-emerald-600 text-lg shrink-0">check_circle</span>
              <span>{successMessage}</span>
            </div>
          )}

          {/* Field 1: Current Password */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Mật khẩu hiện tại <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showCurrentPassword ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Nhập mật khẩu đang sử dụng"
                disabled={loading || Boolean(successMessage)}
                className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-none text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 p-1 rounded transition-colors"
              >
                <span className="material-symbols-outlined text-lg block">
                  {showCurrentPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          {/* Field 2: New Password */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showNewPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
                disabled={loading || Boolean(successMessage)}
                className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-none text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword(!showNewPassword)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 p-1 rounded transition-colors"
              >
                <span className="material-symbols-outlined text-lg block">
                  {showNewPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
            {modalLayoutMode === 'enterprise' && newPassword.length > 0 && (() => {
              const score =
                (newPassword.length >= 6 ? 1 : 0) +
                (newPassword.length >= 10 ? 1 : 0) +
                (/[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) ? 1 : 0) +
                (/[0-9]/.test(newPassword) || /[^A-Za-z0-9]/.test(newPassword) ? 1 : 0);
              const meta =
                score <= 1
                  ? { label: 'Yếu', color: 'text-rose-600', bar: 'bg-rose-500 w-1/4' }
                  : score === 2
                  ? { label: 'Trung bình', color: 'text-amber-600', bar: 'bg-amber-500 w-2/4' }
                  : score === 3
                  ? { label: 'Mạnh', color: 'text-blue-600', bar: 'bg-blue-600 w-3/4' }
                  : { label: 'Rất mạnh', color: 'text-emerald-600', bar: 'bg-emerald-500 w-full' };
              return (
                <div className="mt-1.5 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Độ mạnh: <span className={`font-bold ${meta.color}`}>{meta.label}</span>
                  </div>
                  <div className="h-1 w-full bg-slate-200 overflow-hidden">
                    <div className={`h-full transition-all ${meta.bar}`} />
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Field 3: Confirm New Password */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Nhập lại mật khẩu mới"
                disabled={loading || Boolean(successMessage)}
                className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-none text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 p-1 rounded transition-colors"
              >
                <span className="material-symbols-outlined text-lg block">
                  {showConfirmPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>
        </form>
    </Modal>
  );
};
