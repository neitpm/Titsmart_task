import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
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
}

const renderToastIcon = (type: ToastType) => {
  switch (type) {
    case 'warning':
      return <AlertTriangle size={14} strokeWidth={2} className="shrink-0 text-amber-600" />;
    case 'error':
      return <XCircle size={14} strokeWidth={2} className="shrink-0 text-rose-600" />;
    case 'info':
      return <Info size={14} strokeWidth={2} className="shrink-0 text-primary" />;
    case 'success':
    default:
      return <CheckCircle2 size={14} strokeWidth={2} className="shrink-0 text-emerald-600" />;
  }
};

export const ToastCard: React.FC<ToastCardProps> = ({
  message,
  type = 'success',
}) => (
  <div
    role="status"
    aria-live={type === 'error' ? 'assertive' : 'polite'}
    className="pointer-events-none inline-flex items-center gap-2 min-h-[32px] px-3 py-1.5 max-w-[min(380px,calc(100vw-24px))] bg-white text-slate-800 border border-slate-200 rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.06)] animate-in fade-in slide-in-from-top-1 duration-150 box-border"
  >
    {renderToastIcon(type)}
    <span className="font-sans text-xs font-medium text-slate-800 leading-snug min-w-0 break-words">
      {message}
    </span>
  </div>
);

export const Toast: React.FC<ToastProps> = ({ show, message, type = 'success', onClose }) => {
  if (!show) return null;

  const toastEl = (
    <div className="pointer-events-none fixed z-[11000] top-[calc(env(safe-area-inset-top,0px)+12px)] right-3 sm:right-4 flex flex-col items-end gap-1.5">
      <ToastCard message={message} type={type} onClose={onClose} />
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(toastEl, document.body) : toastEl;
};
