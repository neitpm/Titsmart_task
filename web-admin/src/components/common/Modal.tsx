import React, { useState, useRef, useEffect, useCallback } from 'react';
import ReactDOM from 'react-dom';
import {
  AlertTriangle,
  Bell,
  CheckSquare,
  FileText,
  HelpCircle,
  Layers,
  Package,
  Pencil,
  Receipt,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';

const renderModalIcon = (iconName: string) => {
  const key = iconName.trim().toLowerCase();
  const baseCls = 'shrink-0';
  if (key === 'warning' || key === 'report_problem') {
    return <AlertTriangle size={17} strokeWidth={1.85} className={`text-amber-600 ${baseCls}`} />;
  }
  if (key === 'error') {
    return <AlertTriangle size={17} strokeWidth={1.85} className={`text-rose-600 ${baseCls}`} />;
  }
  if (key === 'help_outline' || key === 'help') {
    return <HelpCircle size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
  }
  if (key === 'add_task' || key === 'fact_check' || key === 'task_alt') {
    return <CheckSquare size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
  }
  if (key === 'payments' || key === 'account_balance_wallet') {
    return <Wallet size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
  }
  if (key === 'receipt_long') {
    return <Receipt size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
  }
  if (key === 'description' || key === 'upload_file' || key === 'download_for_offline') {
    return <FileText size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
  }
  if (key === 'edit') {
    return <Pencil size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
  }
  if (key === 'notifications') {
    return <Bell size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
  }
  if (key === 'verified' || key === 'verified_user') {
    return <ShieldCheck size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
  }
  if (key === 'shopping_cart' || key === 'inventory_2') {
    return <Package size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
  }
  return <Layers size={17} strokeWidth={1.85} className={`text-primary ${baseCls}`} />;
};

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
        className={`fixed inset-0 ${zIndexClass} flex justify-center bg-slate-900/45 ${
          mobileSheet
            ? 'items-end sm:items-center p-0 sm:p-4 pt-6 sm:pt-4 pb-0 sm:pb-4'
            : 'items-center p-1.5 sm:p-4 pt-[calc(env(safe-area-inset-top,0px)+8px)] pb-[calc(env(safe-area-inset-bottom,0px)+8px)] md:pb-4'
        } animate-fadeIn`}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className={`bg-white ${
            mobileSheet ? 'rounded-t-xl sm:rounded-xl max-h-[92dvh]' : 'rounded-xl max-h-[90vh]'
          } border border-slate-200 shadow-lg w-full ${sizeClass} overflow-hidden flex flex-col transition-colors duration-150 font-sans`}
        >
          {/* Modal Header */}
          <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex justify-between items-center gap-3 select-none shrink-0">
            <h3 className="font-sans text-[15px] font-bold text-slate-900 tracking-normal flex items-center gap-2 min-w-0 flex-1 truncate pr-2">
              {icon && renderModalIcon(icon)}
              <span className="truncate">{title}</span>
            </h3>
            {headerContent}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleCloseClick}
                title="Đóng"
                aria-label="Đóng"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>
          </div>

          {/* Modal Content */}
          <div ref={contentRef} className={`${noPadding ? 'p-0' : size === 'full' ? 'p-2 sm:p-5' : 'p-4 sm:p-5'} overflow-y-auto custom-scrollbar flex-1 flex flex-col min-h-0`}>{children}</div>

          {/* Modal Footer */}
          {footer && (
            <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-3 [&>button:last-child]:bg-primary [&>button:last-child]:hover:opacity-95 [&>button:last-child]:text-white">
              {footer}
            </div>
          )}
        </div>
      </div>

      {/* Exit confirmation dialog overlay when clicking X */}
      {showExitConfirm && (
        <div data-app-exit="true" className="fixed inset-0 z-[10000000] flex items-center justify-center bg-slate-900/45 p-4 animate-fadeIn">
          <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-xl border border-slate-200 shadow-lg p-5 max-w-sm w-full text-center space-y-4 font-sans">
            <HelpCircle size={26} strokeWidth={2} className="mx-auto text-slate-500" />
            <div>
              <h4 className="font-bold text-base text-slate-900">Xác nhận thoát</h4>
              <p className="text-xs text-slate-500 mt-1">
                Bạn có chắc chắn muốn thoát? Dữ liệu đang nhập có thể bị mất.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleCancelExit}
                className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 transition-colors duration-150 flex-1 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmExit}
                className="h-9 px-4 rounded-lg bg-primary hover:opacity-95 text-xs font-semibold text-white transition-opacity duration-150 flex-1 cursor-pointer"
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

