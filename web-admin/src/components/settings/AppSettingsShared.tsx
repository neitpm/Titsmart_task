import React from 'react';
import { Lock } from 'lucide-react';

export const SettingsSectionHeader: React.FC<{
  title: string;
  description: string;
  right?: React.ReactNode;
}> = ({ title, description, right }) => (
  <div className="bg-white border-b border-[#E4E4E7] px-4 py-3 flex flex-wrap items-center justify-between gap-3 font-sans">
    <div>
      <h1 className="text-sm font-extrabold text-[#18181B]">{title}</h1>
      <p className="settings-section-desc text-xs text-[#52525B] mt-0.5">{description}</p>
    </div>
    {right && <div className="flex items-center gap-2">{right}</div>}
  </div>
);

export const SettingsGroupTitle: React.FC<{
  title: string;
  right?: React.ReactNode;
}> = ({ title, right }) => (
  <div className="bg-[#F9FAFB] border-y border-[#E4E4E7] px-4 py-2 flex items-center justify-between font-sans">
    <span className="text-[11px] font-bold uppercase tracking-wider text-[#52525B]">{title}</span>
    {right}
  </div>
);

export const FlatSettingRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  control: React.ReactNode;
}> = ({ icon, title, description, control }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4 px-4 py-3 bg-white hover:bg-[#F9FAFB] transition-colors font-sans">
    <div className="flex items-start gap-3 min-w-0">
      {typeof icon === 'string' ? (
        <span className="material-symbols-outlined text-[18px] text-slate-500 mt-0.5 shrink-0">{icon}</span>
      ) : (
        <span className="text-slate-500 mt-0.5 shrink-0 inline-flex items-center justify-center">{icon}</span>
      )}
      <div className="min-w-0">
        <div className="text-[13px] font-semibold text-slate-900">{title}</div>
        <div className="text-xs text-slate-500 mt-0.5 break-words">{description}</div>
      </div>
    </div>
    <div className="shrink-0 flex flex-wrap items-center gap-2 pl-7 sm:pl-0">{control}</div>
  </div>
);

export const FlatToggle: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
}> = ({ checked, disabled, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed ${
      checked ? 'bg-primary' : 'bg-[#D4D4D8]'
    }`}
  >
    <span
      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white transition duration-150 ${
        checked ? 'translate-x-4' : 'translate-x-0'
      }`}
    />
  </button>
);

export const DevelopingBadge: React.FC<{ label?: string }> = ({ label = 'Đang phát triển' }) => (
  <span className="inline-flex items-center gap-1.5 text-[#B45309] text-[11px] font-semibold">
    <span className="w-1.5 h-1.5 rounded-full bg-[#B45309]" />
    {label}
  </span>
);

export const AccessDeniedPanel: React.FC<{ title?: string; message?: string }> = ({
  title = 'Quyền bị từ chối',
  message = 'Tài khoản của bạn không có quyền truy cập hoặc thay đổi cấu hình trong mục này.',
}) => (
  <div className="bg-white border-b border-[#E4E4E7] px-4 py-8 text-center font-sans">
    <Lock size={28} strokeWidth={2} className="mx-auto text-primary" />
    <div className="text-sm font-bold text-[#18181B] mt-2">{title}</div>
    <p className="text-xs text-[#52525B] mt-1">{message}</p>
  </div>
);

export const SyncStatusBadge: React.FC<{ saving?: boolean; syncedAt?: string; error?: string | null }> = ({
  saving,
  syncedAt,
  error,
}) => {
  if (saving) {
    return <span className="text-[11px] font-semibold text-primary">Đang đồng bộ Cloud...</span>;
  }
  if (error) {
    return <span className="text-[11px] font-semibold text-[#991B1B]">{error}</span>;
  }
  if (syncedAt) {
    const d = new Date(syncedAt);
    const formatted = Number.isNaN(d.getTime())
      ? syncedAt
      : d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    return <span className="text-[11px] text-[#52525B]">Đã đồng bộ Cloud lúc {formatted}</span>;
  }
  return null;
};
