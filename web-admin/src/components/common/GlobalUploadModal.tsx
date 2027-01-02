import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom';
import { resetUploadLock, useUploadLock } from '../../utils/uploadLockStore';

/**
 * Modal khóa thao tác toàn cục khi hệ thống đang tải tệp/ảnh lên Storage hoặc xử lý OCR.
 * Chặn click nền và cảnh báo nếu người dùng đóng/reload trang giữa chừng.
 */
export const GlobalUploadModal: React.FC = () => {
  const { activeCount, totalCount, completedCount, currentFileName } = useUploadLock();
  const [showForceClose, setShowForceClose] = useState(false);

  useEffect(() => {
    if (activeCount <= 0) {
      setShowForceClose(false);
      return;
    }

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    const timer = window.setTimeout(() => {
      setShowForceClose(true);
    }, 20000);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.clearTimeout(timer);
    };
  }, [activeCount > 0]);

  if (activeCount <= 0 || typeof document === 'undefined') {
    return null;
  }

  const currentIndex = totalCount > 0 ? Math.min(completedCount + 1, totalCount) : 1;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[20000] bg-slate-900/45 flex items-center justify-center p-4 pointer-events-auto select-none font-sans"
      role="dialog"
      aria-modal="true"
      aria-label="Đang tải tệp lên hệ thống"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-lg w-full max-w-sm p-5 flex flex-col items-center text-center gap-3">
        <div className="flex items-center justify-center gap-2.5 w-full min-w-0">
          <svg
            className="w-5 h-5 text-primary animate-spin shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle
              className="opacity-20"
              cx="12"
              cy="12"
              r="9.5"
              stroke="currentColor"
              strokeWidth="2.5"
            />
            <path
              d="M12 2.5a9.5 9.5 0 0 1 9.5 9.5"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
          <div className="text-sm font-bold text-primary">
            Đang tải tệp lên hệ thống...
          </div>
        </div>

        <div className="space-y-1 w-full min-w-0">

          {totalCount > 1 ? (
            <div className="text-xs font-semibold text-slate-700">
              Đang xử lý {currentIndex} / {totalCount} tệp
            </div>
          ) : null}

          {currentFileName ? (
            <div
              className="text-xs text-slate-600 font-sans tabular-nums truncate px-2"
              title={currentFileName}
            >
              {currentFileName}
            </div>
          ) : null}

          <p className="text-[11px] text-slate-500 pt-1">
            Vui lòng đợi tải hoàn tất trước khi lưu phiếu hoặc chuyển trang.
          </p>
        </div>

        {showForceClose && (
          <button
            type="button"
            onClick={() => resetUploadLock()}
            className="mt-1 h-9 px-3.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
          >
            Đóng chờ (nếu mạng treo)
          </button>
        )}
      </div>
    </div>,
    document.body
  );
};
