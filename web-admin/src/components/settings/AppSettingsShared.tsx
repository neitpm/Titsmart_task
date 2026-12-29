import React from 'react';

export const SettingsSectionHeader: React.FC<{
  title: string;
  description: string;
  right?: React.ReactNode;
}> = ({ title, description, right }) => (
  <div className="bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 className="text-sm font-extrabold text-slate-900">{title}</h1>
      <p className="text-xs text-slate-500 mt-0.5">{description}</p>
    </div>
    {right && <div className="flex items-center gap-2">{right}</div>}
  </div>
);

export const SettingsGroupTitle: React.FC<{
  title: string;
  right?: React.ReactNode;
}> = ({ title, right }) => (
  <div className="bg-slate-50 border-y border-slate-200 px-4 py-2 flex items-center justify-between">
    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">{title}</span>
    {right}
  </div>
);

export const FlatSettingRow: React.FC<{
  icon: string;
  title: string;
  description: string;
  control: React.ReactNode;
}> = ({ icon, title, description, control }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4 px-4 py-3 bg-white hover:bg-slate-50/60 transition-colors">
    <div className="flex items-start gap-3 min-w-0">
      <span className="material-symbols-outlined text-[18px] text-slate-500 mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0">
        <div className="text-xs font-bold text-slate-800">{title}</div>
        <div className="text-[11px] text-slate-500 mt-0.5 break-words">{description}</div>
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
      checked ? 'bg-[#002060]' : 'bg-slate-300'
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
  <span className="inline-flex items-center px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold">
    {label}
  </span>
);

export const AccessDeniedPanel: React.FC<{ title?: string; message?: string }> = ({
  title = 'Quyền bị từ chối',
  message = 'Tài khoản của bạn không có quyền truy cập hoặc thay đổi cấu hình trong mục này.',
}) => (
  <div className="bg-white border-b border-slate-200 px-4 py-8 text-center">
    <span className="material-symbols-outlined text-3xl text-rose-500">lock</span>
    <div className="text-sm font-bold text-slate-800 mt-2">{title}</div>
    <p className="text-xs text-slate-500 mt-1">{message}</p>
  </div>
);

export const SyncStatusBadge: React.FC<{ saving?: boolean; syncedAt?: string; error?: string | null }> = ({
  saving,
  syncedAt,
  error,
}) => {
  if (saving) {
    return <span className="text-[11px] font-semibold text-[#002060]">Đang đồng bộ Cloud...</span>;
  }
  if (error) {
    return <span className="text-[11px] font-semibold text-rose-600">{error}</span>;
  }
  if (syncedAt) {
    const d = new Date(syncedAt);
    const formatted = Number.isNaN(d.getTime())
      ? syncedAt
      : d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    return <span className="text-[11px] text-slate-500">Đã đồng bộ Cloud lúc {formatted}</span>;
  }
  return null;
};
