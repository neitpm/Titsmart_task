import React from 'react';
import { createPortal } from 'react-dom';

interface ToastProps {
  show: boolean;
  message: string;
  type?: 'success' | 'info' | 'warning' | 'error';
  onClose?: () => void;
}

const TOAST_STYLE_MAP: Record<NonNullable<ToastProps['type']>, { border: string; iconColor: string; icon: string }> = {
  success: { border: 'border-l-[#15803D]', iconColor: 'text-[#15803D]', icon: 'check_circle' },
  warning: { border: 'border-l-[#B45309]', iconColor: 'text-[#B45309]', icon: 'warning' },
  error: { border: 'border-l-[#BA1A1A]', iconColor: 'text-[#BA1A1A]', icon: 'error' },
  info: { border: 'border-l-[#2D4A6E]', iconColor: 'text-[#2D4A6E]', icon: 'info' },
};

export const Toast: React.FC<ToastProps> = ({ show, message, type = 'success', onClose }) => {
  if (!show) return null;

  const variant = TOAST_STYLE_MAP[type] || TOAST_STYLE_MAP.success;

  const toastEl = (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-[calc(env(safe-area-inset-top,0px)+14px)] left-1/2 -translate-x-1/2 z-[11000] w-max max-w-[calc(100vw-24px)] flex items-center gap-2.5 px-3.5 py-2.5 bg-white border border-[#D4D4D8] border-l-4 ${variant.border} rounded-md shadow-sm text-[#18181B] animate-in fade-in slide-in-from-top-2 duration-200 box-border`}
    >
      <span className={`material-symbols-outlined text-[18px] sm:text-xl shrink-0 ${variant.iconColor}`}>
        {variant.icon}
      </span>
      <span className="font-sans text-xs sm:text-[13px] font-semibold text-[#18181B] leading-snug min-w-0 break-words">
        {message}
      </span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thông báo"
          className="ml-1 p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0 transition-colors"
        >
          <span className="material-symbols-outlined text-[16px] block">close</span>
        </button>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(toastEl, document.body) : toastEl;
};
