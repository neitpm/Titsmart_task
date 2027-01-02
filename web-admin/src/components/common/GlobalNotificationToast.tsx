import React from 'react';
import { createPortal } from 'react-dom';
import { useToastStore } from '../../services/toastStore';
import { ToastCard } from './Toast';

export const GlobalNotificationToast: React.FC = () => {
  const toasts = useToastStore((state) => state.toasts);

  if (toasts.length === 0) return null;

  const content = (
    <div className="pointer-events-none fixed z-[11000] top-[calc(env(safe-area-inset-top,0px)+12px)] right-3 sm:right-4 flex flex-col items-end gap-1.5">
      {toasts.map((item) => (
        <ToastCard
          key={item.id}
          message={item.message}
          type={item.type}
        />
      ))}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
