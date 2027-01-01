import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastType } from '../../services/toastStore';

export interface ToastProps {
  show: boolean;
  message: string;
  type?: ToastType;
  onClose?: () => void;
}

export interface ToastCardProps {
  message: string;
  type?: ToastType;
  onClose?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

const renderToastIcon = (type: ToastType) => {
  switch (type) {
    case 'warning':
      return <AlertTriangle size={16} strokeWidth={2.2} className="shrink-0 text-[#F59E0B]" />;
    case 'error':
      return <XCircle size={16} strokeWidth={2.2} className="shrink-0 text-[#EF4444]" />;
    case 'info':
      return <Info size={16} strokeWidth={2.2} className="shrink-0 text-[#38BDF8]" />;
    case 'success':
    default:
      return <CheckCircle2 size={16} strokeWidth={2.2} className="shrink-0 text-[#22C55E]" />;
  }
};

export const ToastCard: React.FC<ToastCardProps> = ({
  message,
  type = 'success',
  onClose,
  onMouseEnter,
  onMouseLeave,
}) => (
  <div
    role="status"
    aria-live={type === 'error' ? 'assertive' : 'polite'}
    onMouseEnter={onMouseEnter}
    onMouseLeave={onMouseLeave}
    className="pointer-events-auto inline-flex items-center gap-2.5 px-3.5 py-2 min-h-[38px] max-w-[min(460px,calc(100vw-24px))] bg-[#18181B] text-[#FAFAFA] border border-zinc-700/80 rounded-lg animate-in fade-in slide-in-from-bottom-2 duration-150 box-border"
  >
    {renderToastIcon(type)}
    <span className="font-sans text-[13px] font-medium leading-snug text-[#FAFAFA] min-w-0 break-words">
      {message}
    </span>
    {onClose && (
      <button
        type="button"
        onClick={onClose}
        aria-label="Đóng thông báo"
        className="ml-1 p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
      >
        <X size={14} strokeWidth={2.2} className="block" />
      </button>
    )}
  </div>
);

export const Toast: React.FC<ToastProps> = ({ show, message, type = 'success', onClose }) => {
  if (!show) return null;

  const toastEl = (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+76px)] md:bottom-5 z-[11000] flex justify-center px-3">
      <ToastCard message={message} type={type} onClose={onClose} />
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(toastEl, document.body) : toastEl;
};
