import React, { useState } from 'react';
import { useAuthStore } from '../../services/authStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { ApprovalCenterModal, useHasApprovalPermission } from './ApprovalCenterModal';

interface FloatingSpeedDialProps {
  onOpenChat?: () => void;
}

export const FloatingSpeedDial: React.FC<FloatingSpeedDialProps> = ({ onOpenChat }) => {
  const user = useAuthStore((s) => s.user);
  const hasApprovalPerm = useHasApprovalPermission();
  const unreadChatCount = useRealtimeStore((s) => (s as { unreadChatCount?: number }).unreadChatCount || 0);

  const [isExpanded, setIsExpanded] = useState(false);
  const [isApprovalOpen, setIsApprovalOpen] = useState(false);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);

  if (!user) return null;

  const totalBadge = unreadChatCount + (hasApprovalPerm ? pendingApprovalCount : 0);

  const triggerChat = () => {
    setIsExpanded(false);
    if (onOpenChat) {
      onOpenChat();
    } else {
      window.dispatchEvent(new CustomEvent('titsmart_open_chat'));
    }
  };

  const triggerApproval = () => {
    setIsExpanded(false);
    setIsApprovalOpen(true);
  };

  return (
    <>
      <div className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+16px)] right-4 z-[9990] flex flex-col items-end gap-2.5 no-drag-region electron-no-drag">
        {/* Expanded Speed Dial Options */}
        {isExpanded && (
          <div className="flex flex-col items-end gap-2.5 animate-in fade-in zoom-in-95 duration-150">
            {/* Option 1: Chat Nội Bộ */}
            <button
              type="button"
              onClick={triggerChat}
              className="flex items-center gap-2 px-3 py-2 rounded-none bg-white text-slate-800 shadow-xl border border-slate-200 font-bold text-xs hover:bg-slate-50 active:scale-95 transition-all cursor-pointer group"
            >
              <span className="text-slate-700 group-hover:text-primary transition-colors">Chat nội bộ</span>
              <div className="w-9 h-9 rounded-none bg-blue-600 text-white flex items-center justify-center relative shrink-0 shadow-sm">
                <span className="material-symbols-outlined text-[18px]">chat</span>
                {unreadChatCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center border-2 border-white">
                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                  </span>
                )}
              </div>
            </button>

            {/* Option 2: Trung tâm Phê duyệt (if has permission) */}
            {hasApprovalPerm && (
              <button
                type="button"
                onClick={triggerApproval}
                className="flex items-center gap-2 px-3 py-2 rounded-none bg-white text-slate-800 shadow-xl border border-slate-200 font-bold text-xs hover:bg-slate-50 active:scale-95 transition-all cursor-pointer group"
              >
                <span className="text-slate-700 group-hover:text-primary transition-colors">Trung tâm Phê duyệt</span>
                <div className="w-9 h-9 rounded-none bg-[#002060] text-white flex items-center justify-center relative shrink-0 shadow-sm">
                  <span className="material-symbols-outlined text-[18px]">fact_check</span>
                  {pendingApprovalCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center border-2 border-white">
                      {pendingApprovalCount > 9 ? '9+' : pendingApprovalCount}
                    </span>
                  )}
                </div>
              </button>
            )}
          </div>
        )}

        {/* Main Floating Trigger Button */}
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className={`w-12 h-12 rounded-none bg-[#002060] text-white shadow-xl flex items-center justify-center hover:bg-blue-900 active:scale-90 transition-all duration-200 cursor-pointer relative border-2 border-white/20 ${
            isExpanded ? 'rotate-45 bg-slate-800' : ''
          }`}
          title="Menu tiện ích thao tác nhanh"
        >
          <span className="material-symbols-outlined text-2xl transition-transform">
            {isExpanded ? 'close' : 'widgets'}
          </span>

          {!isExpanded && totalBadge > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center border-2 border-white shadow-sm">
              {totalBadge > 9 ? '9+' : totalBadge}
            </span>
          )}
        </button>
      </div>

      {/* Approval Modal */}
      {hasApprovalPerm && (
        <ApprovalCenterModal
          isOpen={isApprovalOpen}
          onClose={() => setIsApprovalOpen(false)}
          onCountChange={setPendingApprovalCount}
        />
      )}
    </>
  );
};
