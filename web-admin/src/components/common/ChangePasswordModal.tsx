import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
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
            className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            form="change-password-form"
            disabled={loading || Boolean(successMessage)}
            className="h-9 px-3.5 rounded-lg bg-primary hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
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
        <div className="px-3.5 py-2 mb-3 rounded-lg bg-slate-50/80 border border-slate-200 flex items-center justify-between flex-wrap gap-2">
          <StatusTransitionPill fromLabel="Bảo mật" toLabel="Đổi mật khẩu" tone="blue" />
          <span className="text-[11px] font-sans tabular-nums text-slate-500">{user?.username || user?.email || 'Tài khoản'}</span>
        </div>
      ) : (
        <div className="text-[11px] text-slate-500 mb-3">
          Tài khoản: <strong className="text-slate-700">{user?.username || user?.email || 'Người dùng'}</strong>
        </div>
      )}
      <form id="change-password-form" onSubmit={handleSubmit} className="space-y-4">
          
          {/* Error message banner */}
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-2.5 text-xs text-rose-700 font-medium animate-in fade-in">
              <AlertCircle size={16} strokeWidth={2} className="text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}

          {/* Success message banner */}
          {successMessage && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2.5 text-xs text-emerald-700 font-semibold animate-in fade-in">
              <CheckCircle2 size={16} strokeWidth={2} className="text-emerald-600 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Field 1: Current Password */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Mật khẩu hiện tại <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showCurrentPassword ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Nhập mật khẩu đang sử dụng"
                disabled={loading || Boolean(successMessage)}
                className="w-full h-9 pl-3.5 pr-10 bg-white border border-slate-200 rounded-lg text-[13px] font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary transition-colors disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 rounded-md transition-colors cursor-pointer"
              >
                {showCurrentPassword ? <EyeOff size={16} strokeWidth={2} /> : <Eye size={16} strokeWidth={2} />}
              </button>
            </div>
          </div>

          {/* Field 2: New Password */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showNewPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
                disabled={loading || Boolean(successMessage)}
                className="w-full h-9 pl-3.5 pr-10 bg-white border border-slate-200 rounded-lg text-[13px] font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary transition-colors disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword(!showNewPassword)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 rounded-md transition-colors cursor-pointer"
              >
                {showNewPassword ? <EyeOff size={16} strokeWidth={2} /> : <Eye size={16} strokeWidth={2} />}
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
                  <div className="h-1 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div className={`h-full transition-all ${meta.bar}`} />
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Field 3: Confirm New Password */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Nhập lại mật khẩu mới"
                disabled={loading || Boolean(successMessage)}
                className="w-full h-9 pl-3.5 pr-10 bg-white border border-slate-200 rounded-lg text-[13px] font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary transition-colors disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 rounded-md transition-colors cursor-pointer"
              >
                {showConfirmPassword ? <EyeOff size={16} strokeWidth={2} /> : <Eye size={16} strokeWidth={2} />}
              </button>
            </div>
          </div>
        </form>
    </Modal>
  );
};
