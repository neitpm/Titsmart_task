import React, { useState, useRef, useEffect, useCallback } from 'react';
import ReactDOM from 'react-dom';
import { useUIStore } from '../../services/uiStore';

export const MODAL_Z_INDEX = {
  BASE: 'z-[10000]',     // Modal chính (cao hơn nút nổi z-[9990] & chuông z-[9999])
  NESTED: 'z-[10050]',   // Modal con mở từ bên trong modal khác
  CONFIRM: 'z-[10100]',  // Popup xác nhận / cảnh báo đè trên cùng
} as const;

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';
  icon?: string;
  defaultMaximized?: boolean;
  requireConfirmOnClose?: boolean;
  isDirty?: boolean;
  zIndexClass?: string;
  headerContent?: React.ReactNode;
  footer?: React.ReactNode;
  mobileSheet?: boolean;
  noPadding?: boolean;
}

const modalSizeClasses = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
  '2xl': 'max-w-7xl',
  full: 'max-w-[98vw] h-[95vh]',
};

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  size = 'md',
  icon = 'add_task',
  defaultMaximized = false,
  requireConfirmOnClose,
  isDirty,
  zIndexClass = MODAL_Z_INDEX.BASE,
  headerContent,
  footer,
  mobileSheet = false,
  noPadding = false,
}) => {
  const isOpsErp = useUIStore((s) => s.appThemeMode) === 'ops_erp';
  const [isMaximized, setIsMaximized] = useState<boolean>(defaultMaximized);
  const [showExitConfirm, setShowExitConfirm] = useState<boolean>(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const initialSnapshotRef = useRef<string | null>(null);
  const userInteractedRef = useRef<boolean>(false);

  // Helper hàm chụp trạng thái hiện tại của tất cả inputs/textareas/selects trong modal (bỏ qua input search nội bộ)
  const captureFormSnapshot = useCallback((): string => {
    if (!contentRef.current) return '';
    const elements = contentRef.current.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([data-ignore-dirty="true"]), textarea:not([data-ignore-dirty="true"]), select:not([data-ignore-dirty="true"])'
    );
    const parts: string[] = [];
    elements.forEach((el, index) => {
      // Bỏ qua các input tìm kiếm hoặc filter tạm thời
      const placeholder = (el.getAttribute('placeholder') || '').toLowerCase();
      if (placeholder.includes('tìm kiếm') || placeholder.includes('nhập để tìm')) return;

      const type = el.getAttribute('type') || el.tagName.toLowerCase();
      const name = el.getAttribute('name') || String(index);
      if (type === 'checkbox' || type === 'radio') {
        parts.push(`${name}:${(el as HTMLInputElement).checked}`);
      } else {
        parts.push(`${name}:${el.value}`);
      }
    });
    return parts.join('|||');
  }, []);

  // Lắng nghe sự kiện người dùng thực sự nhập liệu (input, change) vào form
  useEffect(() => {
    if (!isOpen) return;

    userInteractedRef.current = false;
    const handleInput = (e: Event) => {
      const target = e.target as HTMLElement;
      if (!target) return;
      const placeholder = (target.getAttribute('placeholder') || '').toLowerCase();
      if (placeholder.includes('tìm kiếm') || placeholder.includes('nhập để tìm')) return;
      if (target.getAttribute('data-ignore-dirty') === 'true') return;

      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        userInteractedRef.current = true;
      }
    };

    const container = contentRef.current;
    if (container) {
      container.addEventListener('input', handleInput);
      container.addEventListener('change', handleInput);
    }
    return () => {
      if (container) {
        container.removeEventListener('input', handleInput);
        container.removeEventListener('change', handleInput);
      }
    };
  }, [isOpen]);

  // Chụp snapshot ban đầu sau khi modal mở và các input đã render xong
  useEffect(() => {
    if (isOpen) {
      setShowExitConfirm(false);
      userInteractedRef.current = false;
      initialSnapshotRef.current = null;
      // Chờ form fill giá trị ban đầu vào input
      const timer = setTimeout(() => {
        initialSnapshotRef.current = captureFormSnapshot();
      }, 200);
      return () => clearTimeout(timer);
    } else {
      initialSnapshotRef.current = null;
      userInteractedRef.current = false;
      setShowExitConfirm(false);
    }
  }, [isOpen, captureFormSnapshot]);

  if (!isOpen) return null;

  // Kiểm tra người dùng có thực sự thay đổi dữ liệu hay không
  const checkHasUserChanges = (): boolean => {
    // Nếu component cha có truyền cờ isDirty rõ ràng
    if (typeof isDirty === 'boolean') {
      return isDirty;
    }
    // Nếu người dùng đã gõ hoặc thay đổi giá trị
    if (userInteractedRef.current) {
      const currentSnapshot = captureFormSnapshot();
      if (initialSnapshotRef.current !== null) {
        return currentSnapshot !== initialSnapshotRef.current;
      }
      return true;
    }
    // So sánh snapshot nếu có
    if (initialSnapshotRef.current !== null) {
      const currentSnapshot = captureFormSnapshot();
      return currentSnapshot !== initialSnapshotRef.current;
    }
    return false;
  };

  const handleCloseClick = () => {
    // Tự động xác định: Nếu requireConfirmOnClose được truyền false thì đóng ngay.
    // Nếu requireConfirmOnClose là undefined, tự động kiểm tra xem modal có chứa form/input không
    if (requireConfirmOnClose === false) {
      onClose();
      return;
    }

    // Nếu modal chỉ là modal xem (không có form/input nhập liệu nào) thì đóng luôn không cần hỏi
    const hasEditableInputs = Boolean(
      contentRef.current?.querySelector(
        'form, input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]), textarea'
      )
    );

    if (!hasEditableInputs) {
      onClose();
      return;
    }

    // Nếu có form và người dùng có thay đổi dữ liệu thực tế -> Hỏi xác nhận
    const hasChanges = checkHasUserChanges();
    if (hasChanges) {
      setShowExitConfirm(true);
    } else {
      onClose();
    }
  };

  const handleConfirmExit = () => {
    setShowExitConfirm(false);
    onClose();
  };

  const handleCancelExit = () => {
    setShowExitConfirm(false);
  };

  const sizeClass = isMaximized
    ? 'max-w-[99vw] h-[98dvh] my-auto'
    : size === 'full'
    ? 'max-w-[98vw] h-[95dvh]'
    : `${modalSizeClasses[size]} max-h-[92dvh] md:max-h-[94dvh]`;

  const modalNode = (
    <>
      <div
        data-modal-root="true"
        data-app-exit={zIndexClass.includes("999999") ? "true" : undefined}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className={`fixed inset-0 ${zIndexClass} flex justify-center bg-black/50 ${
          mobileSheet
            ? 'items-end sm:items-center p-0 sm:p-4 pt-6 sm:pt-4 pb-0 sm:pb-4'
            : 'items-center p-1.5 sm:p-4 pt-[calc(env(safe-area-inset-top,0px)+8px)] pb-[calc(env(safe-area-inset-bottom,0px)+8px)] md:pb-4'
        } animate-fadeIn`}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className={`bg-white ${
            isOpsErp
              ? `${mobileSheet ? 'rounded-t-xl sm:rounded-xl max-h-[92dvh]' : 'rounded-xl max-h-[90vh]'} border border-[#D4D4D8]`
              : `${mobileSheet ? 'rounded-t-xl sm:rounded-none max-h-[92dvh]' : 'rounded-none max-h-[90vh]'} border border-slate-300`
          } shadow-lg w-full ${sizeClass} overflow-hidden flex flex-col transition-colors duration-150`}
        >
          {/* Modal Header */}
          <div className={
            isOpsErp
              ? 'px-4 py-3 bg-white border-b border-[#D4D4D8] flex justify-between items-center select-none shrink-0'
              : 'px-4 py-2.5 bg-slate-100/90 border-b border-slate-200 border-l-4 border-l-[#002060] flex justify-between items-center select-none shrink-0'
          }>
            <h3 className={`${isOpsErp ? 'font-headline text-sm font-bold text-[#18181B]' : 'font-display text-xs sm:text-sm font-extrabold uppercase tracking-tight text-slate-900'} flex items-center gap-1.5 min-w-0 flex-1 truncate pr-2`}>
              {icon && <span className={`material-symbols-outlined text-[17px] ${isOpsErp ? 'text-[#932616]' : 'text-[#002060]'}`}>{icon}</span>}
              <span className="truncate">{title}</span>
            </h3>
            {headerContent}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleCloseClick}
                title="Đóng"
                className="p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
              >
                <span className="material-symbols-outlined text-[20px] block">close</span>
              </button>
            </div>
          </div>

          {/* Modal Content */}
          <div ref={contentRef} className={`${noPadding ? 'p-0' : size === 'full' ? 'p-1 sm:p-4' : 'p-3.5 sm:p-4'} overflow-y-auto custom-scrollbar flex-1 flex flex-col min-h-0`}>{children}</div>

          {/* Modal Footer */}
          {footer && (
            <div className={`px-4 py-2.5 ${
              isOpsErp
                ? 'bg-[#F9FAFB] border-t border-[#D4D4D8] [&>button:last-child]:bg-[#932616] [&>button:last-child]:hover:bg-[#7A1E11] [&>button:last-child]:text-white'
                : 'bg-slate-50/80 border-t border-slate-200'
            } flex items-center justify-end gap-2 shrink-0 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-2.5`}>
              {footer}
            </div>
          )}
        </div>
      </div>

      {/* Exit confirmation dialog overlay when clicking X */}
      {showExitConfirm && (
        <div data-app-exit="true" className="fixed inset-0 z-[10000000] flex items-center justify-center bg-black/60 p-4 animate-fadeIn">
          <div onClick={(e) => e.stopPropagation()} className={`bg-white ${isOpsErp ? 'rounded-xl border-[#D4D4D8]' : 'rounded-none border-slate-300'} p-5 shadow-lg max-w-sm w-full border text-center space-y-4`}>
            <span className="material-symbols-outlined text-2xl text-slate-500">help_outline</span>
            <div>
              <h4 className="font-bold text-base text-slate-900">Xác nhận thoát</h4>
              <p className="text-xs text-slate-500 mt-1">
                Bạn có chắc chắn muốn thoát? Dữ liệu đang nhập có thể bị mất.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={handleCancelExit}
                className={`h-9 px-4 ${isOpsErp ? 'rounded-lg border-[#D4D4D8]' : 'rounded-none border-slate-300'} text-xs font-semibold border text-slate-700 bg-white hover:bg-slate-50 transition-colors duration-150 flex-1 cursor-pointer`}
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmExit}
                className={`h-9 px-4 ${isOpsErp ? 'rounded-lg bg-[#932616] hover:bg-[#7A1E11]' : 'rounded-none bg-[#002060] hover:bg-[#00184A]'} text-xs font-semibold text-white transition-colors duration-150 flex-1 cursor-pointer`}
              >
                Đồng ý
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  return typeof document !== 'undefined' ? ReactDOM.createPortal(modalNode, document.body) : modalNode;
};

