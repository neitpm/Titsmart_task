import React, { useState, useEffect, useMemo } from 'react';
import { Modal } from './Modal';
import { api } from '../../services/apiSupabase';
import { useAuthStore } from '../../services/authStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { getUserRankLevel, isTechnicalAdminUser } from '../../utils/taskPermission';

export type ApprovalCategory = 'ALL' | 'PURCHASE' | 'LEAVE' | 'ADJUSTMENT' | 'TASK';

interface ApprovalItem {
  id: string;
  category: Exclude<ApprovalCategory, 'ALL'>;
  categoryLabel: string;
  code: string;
  title: string;
  project: string;
  requester: string;
  createdAt: string;
  statusLabel: string;
  isPending: boolean;
  raw: any;
}

interface ApprovalCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCountChange?: (count: number) => void;
}

export const useHasApprovalPermission = () => {
  const user = useAuthStore((s) => s.user);
  return useMemo(() => {
    if (!user) return false;
    const perms = Array.isArray(user.permissions) ? user.permissions : [];
    const roleStr = String(user.role || '').toLowerCase();
    const isHighest =
      user.role === 'admin' ||
      roleStr === 'admin' ||
      getUserRankLevel(user) === 1 ||
      isTechnicalAdminUser(user);
    return (
      isHighest ||
      perms.includes('APPROVE_LEAVE_STEP1' as any) ||
      perms.includes('APPROVE_LEAVE_FINAL' as any) ||
      perms.includes('APPROVE_ATTENDANCE_ADJUSTMENT' as any) ||
      perms.includes('CHECK_FUND_REQUEST' as any) ||
      perms.includes('APPROVE_FUND_REQUEST' as any) ||
      perms.includes('PROCESS_FUND_TRANSFER' as any) ||
      perms.includes('APPROVE_TASKS' as any)
    );
  }, [user]);
};

export const ApprovalCenterModal: React.FC<ApprovalCenterModalProps> = ({
  isOpen,
  onClose,
  onCountChange,
}) => {
  const user = useAuthStore((s) => s.user);
  const tasks = useRealtimeStore((s) => s.tasks);
  const updateTask = useRealtimeStore((s) => s.updateTask);

  const [activeTab, setActiveTab] = useState<'pending' | 'done'>('pending');
  const [category, setCategory] = useState<ApprovalCategory>('ALL');
  const [loading, setLoading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const [leaves, setLeaves] = useState<any[]>([]);
  const [adjustments, setAdjustments] = useState<any[]>([]);
  const [purchaseRequests, setPurchaseRequests] = useState<any[]>([]);

  const perms = useMemo(() => (Array.isArray(user?.permissions) ? user!.permissions : []), [user]);
  const isHighest = useMemo(() => {
    if (!user) return false;
    return (
      user.role === 'admin' ||
      String(user.role || '').toLowerCase() === 'admin' ||
      getUserRankLevel(user) === 1 ||
      isTechnicalAdminUser(user)
    );
  }, [user]);

  const canApproveLeave1 = isHighest || perms.includes('APPROVE_LEAVE_STEP1' as any);
  const canApproveLeave2 = isHighest || perms.includes('APPROVE_LEAVE_FINAL' as any);
  const canApproveAdj = isHighest || perms.includes('APPROVE_ATTENDANCE_ADJUSTMENT' as any) || canApproveLeave1 || canApproveLeave2;
  const canApproveTasks = isHighest || perms.includes('APPROVE_TASKS' as any);

  const loadAll = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const attApi = api.attendance as any;
      const [lv, adj, pr] = await Promise.all([
        (canApproveLeave1 || canApproveLeave2) && attApi.getLeaveRequests ? attApi.getLeaveRequests().catch(() => []) : Promise.resolve([]),
        canApproveAdj && attApi.getAdjustments ? attApi.getAdjustments().catch(() => []) : Promise.resolve([]),
        (api.purchaseRequests.getAll as any)(1, 200).catch(() => []),
      ]);
      setLeaves(Array.isArray(lv) ? lv : []);
      setAdjustments(Array.isArray(adj) ? adj : []);
      setPurchaseRequests(Array.isArray(pr) ? pr : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadAll();
    }
  }, [isOpen]);

  const items: ApprovalItem[] = useMemo(() => {
    if (!user) return [];
    const list: ApprovalItem[] = [];

    // 1. Nghỉ phép
    leaves.forEach((l) => {
      const st = String(l.status || '').toUpperCase();
      const isStep1Pending = (st === 'PENDING' || st === 'CHỜ DUYỆT') && (canApproveLeave1 || l.step1ReviewerId === user.id);
      const isStep2Pending = (st === 'STEP1_APPROVED' || st === 'CHỜ BAN GĐ') && (canApproveLeave2 || l.step2ReviewerId === user.id);
      const isPending = isStep1Pending || isStep2Pending;
      const isDone = st === 'APPROVED' || st === 'REJECTED' || st === 'ĐÃ DUYỆT' || st === 'TỪ CHỐI';
      if (!isPending && !isDone) return;
      list.push({
        id: `leave-${l.id}`,
        category: 'LEAVE',
        categoryLabel: 'Nghỉ phép',
        code: l.leaveType || 'Đơn nghỉ',
        title: `${l.startDate || ''} → ${l.endDate || ''} (${l.reason || 'Không có lý do'})`,
        project: 'Nhân sự',
        requester: l.userName || 'Nhân viên',
        createdAt: l.createdAt || l.startDate || '',
        statusLabel: isPending ? (isStep2Pending ? 'Chờ duyệt cuối' : 'Chờ duyệt bước 1') : (st === 'REJECTED' || st === 'TỪ CHỐI' ? 'Từ chối' : 'Đã duyệt'),
        isPending,
        raw: l,
      });
    });

    // 2. Bù công
    adjustments.forEach((a) => {
      const st = String(a.status || '').toUpperCase();
      const isPending = (st === 'PENDING' || st === 'STEP1_APPROVED' || st === 'CHỜ DUYỆT') && canApproveAdj;
      const isDone = st === 'APPROVED' || st === 'REJECTED' || st === 'ĐÃ DUYỆT' || st === 'TỪ CHỐI';
      if (!isPending && !isDone) return;
      list.push({
        id: `adj-${a.id}`,
        category: 'ADJUSTMENT',
        categoryLabel: 'Bù công',
        code: a.adjustmentType || 'Bù công',
        title: `Ngày ${a.adjustmentDate || ''} (${a.reason || 'Giải trình công'})`,
        project: 'Chấm công',
        requester: a.userName || 'Nhân viên',
        createdAt: a.createdAt || a.adjustmentDate || '',
        statusLabel: isPending ? 'Chờ duyệt' : (st === 'REJECTED' || st === 'TỪ CHỐI' ? 'Từ chối' : 'Đã duyệt'),
        isPending,
        raw: a,
      });
    });

    // 3. Yêu cầu mua hàng
    purchaseRequests.forEach((pr) => {
      const isCheckPending = pr.status === 'PENDING_CHECK' && (pr.checkerId === user.id || isHighest);
      const isReviewPending = pr.status === 'CHECKED_WAITING_APPROVAL' && (pr.reviewerId === user.id || isHighest);
      const isPending = isCheckPending || isReviewPending;
      const isDone = (pr.status === 'APPROVED' || pr.status === 'ORDERED' || pr.status === 'RECEIVED' || pr.status === 'REJECTED') &&
        (pr.checkerId === user.id || pr.reviewerId === user.id || isHighest);
      if (!isPending && !isDone) return;
      list.push({
        id: `pr-${pr.id}`,
        category: 'PURCHASE',
        categoryLabel: 'Mua hàng',
        code: pr.code || 'YCMH',
        title: `${(pr.items || []).length} mục vật tư — ${pr.reason || ''}`,
        project: pr.projectName || pr.projectCode || '-',
        requester: pr.creatorName || '-',
        createdAt: pr.createdAt || '',
        statusLabel: isCheckPending ? 'Chờ kiểm tra' : isReviewPending ? 'Chờ lãnh đạo duyệt' : pr.status === 'REJECTED' ? 'Từ chối' : 'Đã duyệt',
        isPending,
        raw: pr,
      });
    });

    // 4. Nghiệm thu công việc
    if (canApproveTasks) {
      tasks.forEach((t) => {
        if (t.status === 'Chờ nghiệm thu') {
          list.push({
            id: `task-${t.id}`,
            category: 'TASK',
            categoryLabel: 'Nghiệm thu',
            code: t.stt || t.code || 'CV',
            title: t.name || 'Công việc',
            project: t.projectCode || '-',
            requester: (t as any).assigneeName || (t as any).assignee || '-',
            createdAt: (t as any).updatedAt || (t as any).createdAt || '',
            statusLabel: 'Chờ nghiệm thu',
            isPending: true,
            raw: t,
          });
        }
      });
    }

    return list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [user, leaves, adjustments, purchaseRequests, tasks, canApproveLeave1, canApproveLeave2, canApproveAdj, canApproveTasks, isHighest]);

  const pendingItems = useMemo(() => items.filter((i) => i.isPending), [items]);
  const doneItems = useMemo(() => items.filter((i) => !i.isPending), [items]);

  useEffect(() => {
    onCountChange?.(pendingItems.length);
  }, [pendingItems.length, onCountChange]);

  const displayedItems = useMemo(() => {
    const base = activeTab === 'pending' ? pendingItems : doneItems;
    if (category === 'ALL') return base;
    return base.filter((i) => i.category === category);
  }, [activeTab, pendingItems, doneItems, category]);

  const handleAction = async (item: ApprovalItem, approve: boolean) => {
    if (!user) return;
    setProcessingId(item.id);
    try {
      const actorName = user.name || user.username || 'Người duyệt';
      const nowIso = new Date().toISOString();

      if (item.category === 'LEAVE') {
        const l = item.raw;
        const st = String(l.status || '').toUpperCase();
        const nextStatus = !approve
          ? 'REJECTED'
          : (st === 'PENDING' || st === 'CHỜ DUYỆT') && !canApproveLeave2
          ? 'STEP1_APPROVED'
          : 'APPROVED';
        await (api.attendance as any).updateLeaveRequest?.(l.id, { status: nextStatus, reviewedBy: actorName, reviewedAt: nowIso });
      } else if (item.category === 'ADJUSTMENT') {
        const a = item.raw;
        await (api.attendance as any).updateAdjustment?.(a.id, { status: approve ? 'APPROVED' : 'REJECTED', reviewedBy: actorName, reviewedAt: nowIso });
      } else if (item.category === 'PURCHASE') {
        const pr = item.raw;
        const nextStatus = !approve
          ? 'REJECTED'
          : pr.status === 'PENDING_CHECK' && !isHighest
          ? 'CHECKED_WAITING_APPROVAL'
          : 'APPROVED';
        await api.purchaseRequests.update(
          pr.id,
          { status: nextStatus },
          {
            action: approve ? 'Phê duyệt từ Trung tâm Phê duyệt' : 'Từ chối từ Trung tâm Phê duyệt',
            actorId: user.id,
            actorName,
            actorRole: (user as any).title || user.role || 'Người duyệt',
            timestamp: nowIso,
            note: approve ? 'Đã duyệt' : 'Từ chối',
          }
        );
      } else if (item.category === 'TASK') {
        await updateTask(item.raw.id, { status: approve ? 'Hoàn thành' : 'Đang làm' });
      }
      await loadAll();
    } catch (err) {
      console.error('ApprovalCenter action error:', err);
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Trung tâm Phê duyệt" size="2xl">
      <div className="space-y-3">
        {/* Tabs chính + Bộ lọc loại */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`px-3 py-1 rounded font-bold cursor-pointer transition-colors ${
                activeTab === 'pending' ? 'bg-[#002060] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cần duyệt ({pendingItems.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('done')}
              className={`px-3 py-1 rounded font-bold cursor-pointer transition-colors ${
                activeTab === 'done' ? 'bg-[#002060] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đã xử lý ({doneItems.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            {(
              [
                { key: 'ALL', label: 'Tất cả' },
                { key: 'PURCHASE', label: 'Mua hàng' },
                { key: 'LEAVE', label: 'Nghỉ phép' },
                { key: 'ADJUSTMENT', label: 'Bù công' },
                { key: 'TASK', label: 'Nghiệm thu' },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setCategory(f.key)}
                className={`px-2.5 py-1 rounded border font-semibold cursor-pointer transition-colors ${
                  category === f.key
                    ? 'bg-blue-50 text-[#002060] border-blue-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center gap-1 cursor-pointer"
              title="Làm mới"
            >
              <span className={`material-symbols-outlined text-[15px] ${loading ? 'animate-spin' : ''}`}>refresh</span>
            </button>
          </div>
        </div>

        {/* BẢNG DANH SÁCH (DESKTOP) */}
        <div className="hidden md:block border border-slate-200 rounded overflow-x-auto max-h-[60vh]">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 sticky top-0">
              <tr>
                <th className="px-2.5 py-2 w-10 text-center">STT</th>
                <th className="px-2.5 py-2 w-24">Loại</th>
                <th className="px-2.5 py-2 w-28">Mã</th>
                <th className="px-2.5 py-2">Nội dung</th>
                <th className="px-2.5 py-2 w-36">Dự án / Bộ phận</th>
                <th className="px-2.5 py-2 w-32">Người gửi</th>
                <th className="px-2.5 py-2 w-28 text-center">Trạng thái</th>
                {activeTab === 'pending' && <th className="px-2.5 py-2 w-32 text-center">Thao tác</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading && displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">Đang tải danh sách cần duyệt...</td>
                </tr>
              ) : displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400 italic">
                    {activeTab === 'pending' ? 'Không có yêu cầu nào đang chờ bạn duyệt.' : 'Chưa có lịch sử xử lý.'}
                  </td>
                </tr>
              ) : (
                displayedItems.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-2.5 py-2 text-center text-slate-500">{idx + 1}</td>
                    <td className="px-2.5 py-2 font-bold text-slate-700">{item.categoryLabel}</td>
                    <td className="px-2.5 py-2 font-mono font-bold text-[#002060]">{item.code}</td>
                    <td className="px-2.5 py-2 text-slate-800 max-w-xs truncate" title={item.title}>{item.title}</td>
                    <td className="px-2.5 py-2 text-slate-600 truncate max-w-[140px]" title={item.project}>{item.project}</td>
                    <td className="px-2.5 py-2 text-slate-700 font-medium">{item.requester}</td>
                    <td className="px-2.5 py-2 text-center">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                        item.isPending
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : item.statusLabel === 'Từ chối'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {item.statusLabel}
                      </span>
                    </td>
                    {activeTab === 'pending' && (
                      <td className="px-2.5 py-2">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            disabled={processingId === item.id}
                            onClick={() => handleAction(item, true)}
                            className="px-2 py-1 rounded bg-[#002060] hover:bg-blue-900 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            Duyệt
                          </button>
                          <button
                            type="button"
                            disabled={processingId === item.id}
                            onClick={() => handleAction(item, false)}
                            className="px-2 py-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            Từ chối
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* DANH SÁCH THẺ DI ĐỘNG (MOBILE CARDS) */}
        <div className="md:hidden space-y-2.5 max-h-[60vh] overflow-y-auto p-1 custom-scrollbar">
          {loading && displayedItems.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs">Đang tải danh sách cần duyệt...</div>
          ) : displayedItems.length === 0 ? (
            <div className="p-8 text-center text-slate-400 italic text-xs bg-slate-50 rounded-xl border border-slate-200">
              <span className="material-symbols-outlined text-3xl text-slate-300 block mb-1">verified_user</span>
              <span>{activeTab === 'pending' ? 'Không có yêu cầu nào đang chờ bạn duyệt.' : 'Chưa có lịch sử xử lý.'}</span>
            </div>
          ) : (
            displayedItems.map((item) => (
              <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs space-y-2 relative">
                {/* Row 1: Category Badge + Status Badge */}
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-[#002060] border border-blue-200">
                    {item.categoryLabel}
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                    item.isPending
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : item.statusLabel === 'Từ chối'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}>
                    {item.statusLabel}
                  </span>
                </div>

                {/* Row 2: Title & Code */}
                <div>
                  <div className="text-[11px] font-mono font-bold text-slate-400">{item.code}</div>
                  <h4 className="text-xs font-bold text-slate-900 leading-snug mt-0.5">{item.title}</h4>
                </div>

                {/* Row 3: Meta Info */}
                <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100 font-medium">
                  <div>📌 <strong>Dự án:</strong> {item.project}</div>
                  <div>👤 <strong>Gửi bởi:</strong> {item.requester}</div>
                </div>

                {/* Row 4: Mobile Action Buttons */}
                {activeTab === 'pending' && (
                  <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={processingId === item.id}
                      onClick={() => handleAction(item, true)}
                      className="flex-1 py-1.5 rounded-lg bg-[#002060] text-white font-bold text-xs shadow-2xs active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      Duyệt ngay
                    </button>
                    <button
                      type="button"
                      disabled={processingId === item.id}
                      onClick={() => handleAction(item, false)}
                      className="flex-1 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-bold text-xs active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      Từ chối
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
};

export const ApprovalCenterButton: React.FC = () => {
  const hasPermission = useHasApprovalPermission();
  const [isOpen, setIsOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  if (!hasPermission) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="fixed top-2.5 right-14 z-40 h-8 px-2.5 rounded-lg bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
        title="Trung tâm Phê duyệt"
      >
        <span className="material-symbols-outlined text-[16px]">fact_check</span>
        <span className="hidden sm:inline">Phê duyệt</span>
        {pendingCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold">
            {pendingCount}
          </span>
        )}
      </button>
      <ApprovalCenterModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onCountChange={setPendingCount}
      />
    </>
  );
};
