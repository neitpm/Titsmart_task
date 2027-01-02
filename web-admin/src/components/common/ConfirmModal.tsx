import React from 'react';
import { Modal } from './Modal';

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string | React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  icon?: string;
  isDestructive?: boolean;
  zIndexClass?: string;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Xác nhận',
  cancelText = 'Hủy',
  icon = 'help_outline',
  isDestructive = true,
  zIndexClass,
}) => {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} icon={icon} size="md" requireConfirmOnClose={false} zIndexClass={zIndexClass}>
      <div className="py-1.5 text-slate-600 text-xs">{message}</div>
      <div className="mt-3 pt-2.5 border-t border-slate-200 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="h-8 px-3 border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
        >
          {cancelText}
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className={`h-8 px-3 text-xs font-semibold rounded-lg text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-opacity cursor-pointer ${
            isDestructive
              ? 'bg-rose-600 hover:bg-rose-700'
              : 'bg-primary hover:opacity-95'
          }`}
        >
          {confirmText}
        </button>
      </div>
    </Modal>
  );
};
