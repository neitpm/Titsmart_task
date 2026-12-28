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
      <div className="py-2 text-slate-600 text-sm">{message}</div>
      <div className="mt-6 pt-4 border-t border-slate-200 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="h-9 px-4 border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 text-xs font-semibold rounded-none transition-colors cursor-pointer"
        >
          {cancelText}
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className={`h-9 px-4 text-xs font-semibold rounded-none text-white transition-colors cursor-pointer ${
            isDestructive
              ? 'bg-[#DC2626] hover:bg-red-700'
              : 'bg-[#002060] hover:bg-[#00184A]'
          }`}
        >
          {confirmText}
        </button>
      </div>
    </Modal>
  );
};
