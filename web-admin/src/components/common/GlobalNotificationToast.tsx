import React from 'react';
import { createPortal } from 'react-dom';
import { useToastStore } from '../../services/toastStore';
import { ToastCard } from './Toast';

export const GlobalNotificationToast: React.FC = () => {
  const toasts = useToastStore((state) => state.toasts);
  const removeToast = useToastStore((state) => state.removeToast);
  const pauseToast = useToastStore((state) => state.pauseToast);
  const resumeToast = useToastStore((state) => state.resumeToast);

  if (toasts.length === 0) return null;

  const content = (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+76px)] md:bottom-5 z-[11000] flex flex-col-reverse items-center gap-2 px-3">
      {toasts.map((item) => (
        <ToastCard
          key={item.id}
          message={item.message}
          type={item.type}
          onClose={() => removeToast(item.id)}
          onMouseEnter={() => pauseToast(item.id)}
          onMouseLeave={() => resumeToast(item.id)}
        />
      ))}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
