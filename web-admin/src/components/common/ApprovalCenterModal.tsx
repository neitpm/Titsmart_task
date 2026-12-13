import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './Modal';
import { PurchaseRequestListModal } from '../purchasing/PurchaseRequestListModal';
import { StandardFilterToolbar } from './StandardFilterToolbar';
import { api } from '../../services/apiSupabase';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../services/authStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { getUserRankLevel, isTechnicalAdminUser } from '../../utils/taskPermission';

export type ApprovalCategory = 'ALL' | 'PURCHASE' | 'FUND' | 'PAYMENT' | 'LEAVE' | 'ADJUSTMENT';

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
  const projects = useRealtimeStore((s) => s.projects);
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
      perms.includes('PROCESS_FUND_TRANSFER' as any)
    );
  }, [user]);
};

export const ApprovalCenterModal: React.FC<ApprovalCenterModalProps> = ({
  isOpen,
  onClose,
  onCountChange,
}) => {
  const user = useAuthStore((s) => s.user);
  const projects = useRealtimeStore((s) => s.projects);
  const tasks = useRealtimeStore((s) => s.tasks);
  const updateTask = useRealtimeStore((s) => s.updateTask);

  const [activeTab, setActiveTab] = useState<'pending' | 'done'>('pending');
  const [category, setCategory] = useState<ApprovalCategory>('ALL');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [requesterFilter, setRequesterFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [openActionRowId, setOpenActionRowId] = useState<string | null>(null);
  const [actionMenuPos, setActionMenuPos] = useState<{ top: number; left: number; openUp?: boolean } | null>(null);
  const [questionModalItem, setQuestionModalItem] = useState<ApprovalItem | null>(null);
  const [questionNote, setQuestionNote] = useState('');
  const [rejectModalItem, setRejectModalItem] = useState<ApprovalItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [detailPurchaseReq, setDetailPurchaseReq] = useState<any | null>(null);

  const [leaves, setLeaves] = useState<any[]>([]);
  const [adjustments, setAdjustments] = useState<any[]>([]);
  const [purchaseRequests, setPurchaseRequests] = useState<any[]>([]);
  const [fundRequests, setFundRequests] = useState<any[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<any[]>([]);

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

  const loadAll = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const leavesApi = (api as any).leaves;
      const adjApi = (api as any).adjustments;
      const fundApi = (api as any).fundRequests;
      const payApi = (api as any).paymentRequests;
      const [lv, adj, pr, fr, py] = await Promise.all([
        (canApproveLeave1 || canApproveLeave2) && leavesApi?.getAll ? leavesApi.getAll().catch(() => []) : Promise.resolve([]),
        canApproveAdj && adjApi?.getAll ? adjApi.getAll().catch(() => []) : Promise.resolve([]),
        (api.purchaseRequests.getAll as any)(1, 200).catch(() => []),
        fundApi?.getAll ? fundApi.getAll(1, 200).catch(() => []) : Promise.resolve([]),
        payApi?.getAll ? payApi.getAll(1, 200).catch(() => []) : Promise.resolve([]),
      ]);
      setLeaves(Array.isArray(lv) ? lv : []);
      setAdjustments(Array.isArray(adj) ? adj : []);
      setPurchaseRequests(Array.isArray(pr) ? pr : []);
      setFundRequests(Array.isArray(fr) ? fr : []);
      setPaymentRequests(Array.isArray(py) ? py : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadAll();
    }
  }, [isOpen]);

  // Realtime đồng bộ tự động khi có thay đổi từ các bảng phê duyệt
  useEffect(() => {
    if (!user) return;
    loadAll();
    const channel = supabase
      .channel(`approval-center-rt-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fund_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_adjustments' }, () => loadAll())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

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
      const hasUnfinishedItems =
        pr.status !== 'RECEIVED' &&
        pr.status !== 'REJECTED' &&
        (pr.items || []).some((it: any) => !['Đã có hàng', 'Từ chối'].includes(it.currentStatus || ''));
      const isPending =
        isCheckPending ||
        isReviewPending ||
        (hasUnfinishedItems && (pr.checkerId === user.id || pr.reviewerId === user.id || isHighest));
      const isDone =
        !isPending &&
        (pr.status === 'APPROVED' || pr.status === 'ORDERED' || pr.status === 'RECEIVED' || pr.status === 'REJECTED') &&
        (pr.checkerId === user.id || pr.reviewerId === user.id || isHighest);
      if (!isPending && !isDone) return;
      const projObj = projects.find((p) => p.code === pr.projectCode);
      const projDisplayName = projObj?.name || (pr.projectName && pr.projectName !== pr.projectCode ? pr.projectName : pr.projectCode) || '-';
      list.push({
        id: `pr-${pr.id}`,
        category: 'PURCHASE',
        categoryLabel: 'Mua hàng',
        code: pr.code || 'YCMH',
        title: `${(pr.items || []).length} mục vật tư — ${pr.reason || ''}`,
        project: projDisplayName,
        requester: pr.creatorName || '-',
        createdAt: pr.createdAt || '',
        statusLabel: isCheckPending ? 'Chờ kiểm tra' : isReviewPending ? 'Chờ lãnh đạo duyệt' : pr.status === 'REJECTED' ? 'Từ chối' : 'Đã duyệt',
        isPending,
        raw: pr,
      });
    });

    // 4. Yêu cầu cấp quỹ
    fundRequests.forEach((fr) => {
      const st = String(fr.status || '');
      const isCheck = (st === 'PENDING_CHECK' || st === 'PENDING') && (fr.checkerId === user.id || perms.includes('CHECK_FUND_REQUEST' as any) || isHighest);
      const isApprove = st === 'CHECKED_WAITING_APPROVAL' && (fr.approverId === user.id || perms.includes('APPROVE_FUND_REQUEST' as any) || isHighest);
      const isTransfer = (st === 'APPROVED_WAITING_TRANSFER' || st === 'APPROVED_WAITING_ACCOUNTING' || st === 'ACCOUNTING_PROCESSING') && (fr.accountantId === user.id || perms.includes('PROCESS_FUND_TRANSFER' as any) || isHighest);
      const isPending = isCheck || isApprove || isTransfer;
      const isDone = (st === 'COMPLETED' || st === 'TRANSFERRED' || st === 'TRANSFERRED_WAITING_CONFIRMATION' || st === 'REJECTED' || st === 'REJECTED_BY_CHECKER') &&
        (fr.checkerId === user.id || fr.approverId === user.id || fr.accountantId === user.id || perms.includes('CHECK_FUND_REQUEST' as any) || perms.includes('APPROVE_FUND_REQUEST' as any) || perms.includes('PROCESS_FUND_TRANSFER' as any) || isHighest);
      if (!isPending && !isDone) return;
      const projObj = projects.find((p) => p.code === fr.projectCode);
      const projDisplayName = projObj?.name || fr.projectName || fr.projectCode || '-';
      list.push({
        id: `fund-${fr.id}`,
        category: 'FUND',
        categoryLabel: 'Cấp quỹ',
        code: fr.code || 'CQ',
        title: `${Number(fr.amount || 0).toLocaleString('vi-VN')} đ — ${fr.purpose || fr.note || 'Yêu cầu cấp quỹ'}`,
        project: projDisplayName,
        requester: fr.requesterName || fr.creatorName || '-',
        createdAt: fr.createdAt || fr.neededDate || '',
        statusLabel: isCheck ? 'Chờ kiểm tra' : isApprove ? 'Chờ duyệt' : isTransfer ? 'Chờ chuyển khoản' : st === 'REJECTED' ? 'Từ chối' : 'Đã hoàn tất',
        isPending,
        raw: fr,
      });
    });

    // 5. Yêu cầu thanh toán
    paymentRequests.forEach((py) => {
      const st = String(py.status || '');
      const isAccPending = st === 'PENDING_ACCOUNTANT_APPROVAL' && (isHighest || perms.includes('APPROVE_PAYMENT_REQUEST' as any) || String((user as any).department || '').toLowerCase().includes('kế toán'));
      const isDelPending = st === 'PENDING_DELEGATE_APPROVAL' && (isHighest || perms.includes('APPROVE_PAYMENT_REQUEST' as any));
      const isPending = (isAccPending || isDelPending) && py.creatorId !== user.id;
      const isDone = st === 'APPROVED' || st === 'PAID' || st === 'COMPLETED' || st === 'REJECTED';
      if (!isPending && !isDone) return;
      const projObj = projects.find((p) => p.code === py.projectCode);
      const projDisplayName = projObj?.name || py.projectName || py.projectCode || '-';
      const totalAmt = Number(py.totalAmount || py.amount || 0);
      list.push({
        id: `payment-${py.id}`,
        category: 'PAYMENT',
        categoryLabel: 'Thanh toán',
        code: py.code || 'YCTT',
        title: `${totalAmt.toLocaleString('vi-VN')} đ — ${py.recipientName || py.title || py.description || 'Yêu cầu thanh toán'}`,
        project: projDisplayName,
        requester: py.creatorName || py.requesterName || '-',
        createdAt: py.createdAt || '',
        statusLabel: st === 'PENDING_DELEGATE_APPROVAL' ? 'Chờ duyệt thay' : isPending ? 'Chờ duyệt' : st === 'REJECTED' ? 'Từ chối' : st === 'PAID' || st === 'COMPLETED' ? 'Đã chi' : 'Đã duyệt',
        isPending,
        raw: py,
      });
    });

    return list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [user, projects, leaves, adjustments, purchaseRequests, fundRequests, paymentRequests, canApproveLeave1, canApproveLeave2, canApproveAdj, isHighest, perms]);

  const pendingItems = useMemo(() => items.filter((i) => i.isPending), [items]);
  const doneItems = useMemo(() => items.filter((i) => !i.isPending), [items]);

  useEffect(() => {
    onCountChange?.(pendingItems.length);
  }, [pendingItems.length, onCountChange]);

  const baseItems = useMemo(
    () => (activeTab === 'pending' ? pendingItems : doneItems),
    [activeTab, pendingItems, doneItems]
  );

  const projectOptions = useMemo(() => {
    const unique = Array.from(new Set(baseItems.map((i) => i.project).filter(Boolean))).sort();
    return [{ value: 'ALL', label: 'Tất cả' }, ...unique.map((p) => ({ value: p, label: p }))];
  }, [baseItems]);

  const requesterOptions = useMemo(() => {
    const unique = Array.from(new Set(baseItems.map((i) => i.requester).filter(Boolean))).sort();
    return [{ value: 'ALL', label: 'Tất cả' }, ...unique.map((r) => ({ value: r, label: r }))];
  }, [baseItems]);

  const statusOptions = useMemo(() => {
    const unique = Array.from(new Set(baseItems.map((i) => i.statusLabel).filter(Boolean))).sort();
    return [{ value: 'ALL', label: 'Tất cả' }, ...unique.map((s) => ({ value: s, label: s }))];
  }, [baseItems]);

  const displayedItems = useMemo(() => {
    let filtered = category === 'ALL' ? baseItems : baseItems.filter((i) => i.category === category);
    if (projectFilter !== 'ALL') filtered = filtered.filter((i) => i.project === projectFilter);
    if (requesterFilter !== 'ALL') filtered = filtered.filter((i) => i.requester === requesterFilter);
    if (statusFilter !== 'ALL') filtered = filtered.filter((i) => i.statusLabel === statusFilter);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return filtered;
    return filtered.filter(
      (i) =>
        i.code.toLowerCase().includes(q) ||
        i.title.toLowerCase().includes(q) ||
        i.project.toLowerCase().includes(q) ||
        i.requester.toLowerCase().includes(q) ||
        i.categoryLabel.toLowerCase().includes(q) ||
        i.statusLabel.toLowerCase().includes(q)
    );
  }, [baseItems, category, projectFilter, requesterFilter, statusFilter, searchQuery]);

  const handleAction = async (item: ApprovalItem, approve: boolean, reason?: string) => {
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
        await (api as any).leaves?.review?.(l.id, {
          status: nextStatus,
          reviewerId: user.id,
          reviewerName: actorName,
        });
      } else if (item.category === 'ADJUSTMENT') {
        const a = item.raw;
        await (api as any).adjustments?.review?.(a.id, {
          status: approve ? 'APPROVED' : 'REJECTED',
          reviewerId: user.id,
          reviewerName: actorName,
        });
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
        try {
          window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
          supabase.channel(`purchasing-rt-${pr.projectCode || 'all'}`).send({
            type: 'broadcast',
            event: 'purchasing_updated',
            payload: { project: pr.projectCode, ts: Date.now() },
          });
          supabase.channel('purchasing-rt-all').send({
            type: 'broadcast',
            event: 'purchasing_updated',
            payload: { project: pr.projectCode, ts: Date.now() },
          });
        } catch {}
      } else if (item.category === 'FUND') {
        const fr = item.raw;
        const st = String(fr.status || '');
        const nextStatus = !approve
          ? 'REJECTED'
          : st === 'PENDING_CHECK' && !isHighest
          ? 'CHECKED_WAITING_APPROVAL'
          : st === 'CHECKED_WAITING_APPROVAL'
          ? 'APPROVED_WAITING_TRANSFER'
          : 'COMPLETED';
        await (api as any).fundRequests?.update?.(fr.id, { status: nextStatus });
      } else if (item.category === 'PAYMENT') {
        const py = item.raw;
        const isDelegate = String(py.status || '') === 'PENDING_DELEGATE_APPROVAL';
        await (api as any).paymentRequests?.update?.(
          py.id,
          approve
            ? {
                status: 'APPROVED',
                approverId: user.id,
                approverName: actorName,
                approverTitle: (user as any).title || user.role,
                approvedAt: nowIso,
                ...(isDelegate ? { delegateApproverId: user.id, delegateApproverName: actorName, delegateApprovedAt: nowIso } : {}),
              }
            : {
                status: 'REJECTED',
                rejectReason: 'Từ chối từ Trung tâm Phê duyệt',
                rejectedBy: actorName,
                rejectedAt: nowIso,
              },
          {
            action: approve ? (isDelegate ? 'Cấp trên duyệt thay' : 'Duyệt yêu cầu thanh toán') : 'Từ chối yêu cầu thanh toán',
            actorId: user.id,
            actorName,
            actorRole: (user as any).title || user.role || 'Người duyệt',
            timestamp: nowIso,
          }
        );
      }
      await loadAll();
    } catch (err) {
      console.error('ApprovalCenter action error:', err);
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Trung tâm Phê duyệt"
      size="2xl"
      noPadding
      headerContent={
        <div className="flex items-center justify-between gap-2 flex-1 min-w-0 ml-4">
          <div className="flex items-center gap-1 text-xs shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`px-2.5 py-1.5 font-bold cursor-pointer transition-colors border-b-2 ${
                activeTab === 'pending'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Cần duyệt ({pendingItems.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('done')}
              className={`px-2.5 py-1.5 font-bold cursor-pointer transition-colors border-b-2 ${
                activeTab === 'done'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Đã xử lý ({doneItems.length})
            </button>
          </div>
          <div className="hidden md:flex items-center gap-1.5 ml-auto">
            <StandardFilterToolbar
              popoverAlign="right"
              className="!p-0 !border-0 !shadow-none !bg-transparent"
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder="Tìm mã, nội dung, dự án..."
              selectFilters={[
                {
                  id: 'category',
                  label: 'Loại yêu cầu',
                  value: category,
                  onChange: (val) => setCategory(val as any),
                  options: [
                    { value: 'ALL', label: 'Tất cả' },
                    { value: 'PURCHASE', label: 'Mua hàng' },
                    { value: 'FUND', label: 'Cấp quỹ' },
                    { value: 'PAYMENT', label: 'Thanh toán' },
                    { value: 'LEAVE', label: 'Nghỉ phép' },
                    { value: 'ADJUSTMENT', label: 'Bù công' },
                  ],
                },
                {
                  id: 'project',
                  label: 'Dự án / Bộ phận',
                  value: projectFilter,
                  onChange: setProjectFilter,
                  options: projectOptions,
                },
                {
                  id: 'requester',
                  label: 'Người gửi',
                  value: requesterFilter,
                  onChange: setRequesterFilter,
                  options: requesterOptions,
                },
                {
                  id: 'status',
                  label: 'Trạng thái',
                  value: statusFilter,
                  onChange: setStatusFilter,
                  options: statusOptions,
                },
              ]}
              onResetFilters={() => {
                setSearchQuery('');
                setCategory('ALL');
                setProjectFilter('ALL');
                setRequesterFilter('ALL');
                setStatusFilter('ALL');
              }}
            />
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="h-8 px-2 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center cursor-pointer shrink-0"
              title="Làm mới"
            >
              <span className={`material-symbols-outlined text-[15px] ${loading ? 'animate-spin' : ''}`}>refresh</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-0">
        {/* BẢNG DANH SÁCH (DESKTOP) */}
        <div className="hidden md:block border-b border-slate-200 overflow-x-auto max-h-[65vh] min-h-[360px]">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 sticky top-0">
              <tr>
                <th className="px-2.5 py-2 w-10 text-center">STT</th>
                <th className="px-2.5 py-2 w-24">Loại</th>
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
                  <td colSpan={7} className="p-8 text-center text-slate-400">Đang tải danh sách cần duyệt...</td>
                </tr>
              ) : displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400 italic">
                    {activeTab === 'pending' ? 'Không có yêu cầu nào đang chờ bạn duyệt.' : 'Chưa có lịch sử xử lý.'}
                  </td>
                </tr>
              ) : (
                displayedItems.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-2.5 py-2 text-center text-slate-500">{idx + 1}</td>
                    <td className="px-2.5 py-2 font-bold text-slate-700">{item.categoryLabel}</td>
                    <td className="px-2.5 py-2 text-slate-800 whitespace-normal break-words">{item.title}</td>
                    <td className="px-2.5 py-2 text-slate-700 whitespace-normal break-words">{item.project}</td>
                    <td className="px-2.5 py-2 text-slate-700 font-medium">{item.requester}</td>
                    <td className="px-2.5 py-2 text-center">
                      <span className={`inline-block whitespace-nowrap px-2 py-0.5 rounded border text-[10px] font-bold ${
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
                        <div className="relative flex items-center justify-center">
                          <button
                            type="button"
                            disabled={processingId === item.id}
                            onClick={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              const openUp = rect.bottom + 140 > window.innerHeight;
                              setActionMenuPos({
                                top: openUp ? rect.top - 4 : rect.bottom + 4,
                                left: Math.max(8, rect.right - 160),
                                openUp,
                              });
                              setOpenActionRowId((prev) => (prev === item.id ? null : item.id));
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#002060] hover:bg-blue-900 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <span>Thao tác</span>
                            <span className="material-symbols-outlined text-[14px]">expand_more</span>
                          </button>

                          {openActionRowId === item.id && actionMenuPos && createPortal(
                            <>
                              <div
                                className="fixed inset-0 z-[9998]"
                                onClick={() => setOpenActionRowId(null)}
                              />
                              <div
                                style={{
                                  position: 'fixed',
                                  top: actionMenuPos.top,
                                  left: actionMenuPos.left,
                                  transform: actionMenuPos.openUp ? 'translateY(-100%)' : undefined,
                                }}
                                className="w-40 bg-white rounded-md shadow-lg border border-slate-200 py-1 z-[9999] text-left"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionRowId(null);
                                    if (item.category === 'PURCHASE') {
                                      setDetailPurchaseReq(item.raw);
                                    } else {
                                      handleAction(item, true);
                                    }
                                  }}
                                  className="w-full px-3 py-1.5 text-[11px] font-semibold text-[#002060] hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">check</span>
                                  <span>
                                    {item.category === 'PURCHASE'
                                      ? 'Kiểm tra chi tiết'
                                      : item.statusLabel === 'Chờ kiểm tra'
                                      ? 'Xác nhận kiểm tra'
                                      : item.statusLabel === 'Chờ chuyển khoản'
                                      ? 'Xác nhận CK'
                                      : 'Duyệt'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionRowId(null);
                                    setQuestionModalItem(item);
                                    setQuestionNote('');
                                  }}
                                  className="w-full px-3 py-1.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-50 flex items-center gap-2 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">help_outline</span>
                                  <span>Thắc mắc</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionRowId(null);
                                    setRejectModalItem(item);
                                    setRejectReason('');
                                  }}
                                  className="w-full px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">close</span>
                                  <span>Từ chối</span>
                                </button>
                              </div>
                            </>,
                            document.body
                          )}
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
                      {item.statusLabel === 'Chờ kiểm tra'
                        ? 'Xác nhận KT'
                        : item.statusLabel === 'Chờ chuyển khoản'
                        ? 'Xác nhận CK'
                        : 'Duyệt ngay'}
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

      {questionModalItem && (
        <Modal
          isOpen={!!questionModalItem}
          onClose={() => setQuestionModalItem(null)}
          title={`Thắc mắc: ${questionModalItem.code || questionModalItem.categoryLabel}`}
          size="sm"
          zIndexClass="z-[10000]"
          icon="help_outline"
        >
          <div className="space-y-3">
            <textarea
              value={questionNote}
              onChange={(e) => setQuestionNote(e.target.value)}
              rows={3}
              placeholder="Nhập nội dung thắc mắc gửi người đề nghị..."
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#002060]"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuestionModalItem(null)}
                className="px-3 py-1.5 rounded border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!questionNote.trim()}
                onClick={() => {
                  setQuestionModalItem(null);
                  setQuestionNote('');
                }}
                className="px-3 py-1.5 rounded bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Gửi thắc mắc
              </button>
            </div>
          </div>
          {detailPurchaseReq && (
        <PurchaseRequestListModal
          isOpen={!!detailPurchaseReq}
          onClose={() => setDetailPurchaseReq(null)}
          requests={purchaseRequests.filter((r) => r.projectCode === detailPurchaseReq.projectCode)}
          currentUser={user}
          initialDetailReq={detailPurchaseReq}
          onRefresh={loadAll}
        />
      )}
    </Modal>
      )}
      {rejectModalItem && (
        <Modal
          isOpen={!!rejectModalItem}
          onClose={() => setRejectModalItem(null)}
          title="Lý do từ chối"
          size="sm"
          zIndexClass="z-[10000]"
          icon="cancel"
        >
          <div className="space-y-3">
            <div className="text-xs text-slate-600">
              Yêu cầu: <span className="font-semibold text-slate-800">{rejectModalItem.title}</span>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">
                Nhập lý do từ chối <span className="text-rose-500">*</span>
              </label>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={3}
                placeholder="VD: Không đúng chủng loại, vượt dự toán..."
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#002060]"
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRejectModalItem(null)}
                className="px-3 py-1.5 rounded border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!rejectReason.trim() || processingId === rejectModalItem.id}
                onClick={async () => {
                  const target = rejectModalItem;
                  const reasonText = rejectReason.trim();
                  setRejectModalItem(null);
                  setRejectReason('');
                  await handleAction(target, false, reasonText);
                }}
                className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Xác nhận từ chối
              </button>
            </div>
          </div>
          {detailPurchaseReq && (
        <PurchaseRequestListModal
          isOpen={!!detailPurchaseReq}
          onClose={() => setDetailPurchaseReq(null)}
          requests={purchaseRequests.filter((r) => r.projectCode === detailPurchaseReq.projectCode)}
          currentUser={user}
          initialDetailReq={detailPurchaseReq}
          onRefresh={loadAll}
        />
      )}
    </Modal>
      )}
      {detailPurchaseReq && (
        <PurchaseRequestListModal
          isOpen={!!detailPurchaseReq}
          onClose={() => setDetailPurchaseReq(null)}
          requests={purchaseRequests.filter((r) => r.projectCode === detailPurchaseReq.projectCode)}
          currentUser={user}
          initialDetailReq={detailPurchaseReq}
          onRefresh={loadAll}
        />
      )}
    </Modal>
  );
};

export const ApprovalCenterButton: React.FC = () => {
  const hasPermission = useHasApprovalPermission();
  const [isOpen, setIsOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = localStorage.getItem('titsmart_approval_btn_pos');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const dragRef = React.useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const [winSize, setWinSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1200,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    const onResize = () => {
      setWinSize({ w: window.innerWidth, h: window.innerHeight });
      setPos(null);
      try { localStorage.removeItem('titsmart_approval_btn_pos'); } catch {}
    };
    window.addEventListener('resize', onResize);

    // Nếu vị trí lưu cũ bị trùng đè vào vị trí nút Chat, tự động reset về vị trí mặc định
    if (pos && typeof window !== 'undefined') {
      const chatX = window.innerWidth - 65;
      const chatY = window.innerHeight - 110;
      if (Math.abs(pos.x - chatX) < 55 && Math.abs(pos.y - chatY) < 55) {
        setPos(null);
        try { localStorage.removeItem('titsmart_approval_btn_pos'); } catch {}
      }
    }

    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!hasPermission) return null;

  const displayPos = pos
    ? {
        x: Math.max(8, Math.min(Math.max(8, winSize.w - 56), pos.x)),
        y: Math.max(8, Math.min(Math.max(8, winSize.h - 56), pos.y)),
      }
    : null;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      moved: false,
    };
    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const dx = ev.clientX - dragRef.current.startX;
      const dy = ev.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragRef.current.moved = true;
      if (dragRef.current.moved) {
        const nextX = Math.max(8, Math.min(window.innerWidth - 56, dragRef.current.origX + dx));
        const nextY = Math.max(8, Math.min(window.innerHeight - 56, dragRef.current.origY + dy));
        setPos({ x: nextX, y: nextY });
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (dragRef.current?.moved) {
        setPos((cur) => {
          if (cur) {
            try { localStorage.setItem('titsmart_approval_btn_pos', JSON.stringify(cur)); } catch {}
          }
          return cur;
        });
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const rect = e.currentTarget.getBoundingClientRect();

    dragRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      origX: rect.left,
      origY: rect.top,
      moved: false,
    };

    const handleTouchMove = (ev: TouchEvent) => {
      if (!dragRef.current || ev.touches.length !== 1) return;
      const t = ev.touches[0];
      const dx = t.clientX - dragRef.current.startX;
      const dy = t.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragRef.current.moved = true;
        if (ev.cancelable) ev.preventDefault();
      }
      if (dragRef.current.moved) {
        const nextX = Math.max(8, Math.min(window.innerWidth - 56, dragRef.current.origX + dx));
        const nextY = Math.max(8, Math.min(window.innerHeight - 56, dragRef.current.origY + dy));
        setPos({ x: nextX, y: nextY });
      }
    };

    const handleTouchEnd = () => {
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
      if (dragRef.current?.moved) {
        setPos((cur) => {
          if (cur) {
            try { localStorage.setItem('titsmart_approval_btn_pos', JSON.stringify(cur)); } catch {}
          }
          return cur;
        });
      }
    };

    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('touchcancel', handleTouchEnd);
  };

  return (
    <>
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onTouchStart={handleTouchStart}
        onClick={(e) => {
          e.stopPropagation();
          if (dragRef.current?.moved) return;
          setIsOpen(true);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setPos(null);
          try { localStorage.removeItem('titsmart_approval_btn_pos'); } catch {}
        }}
        style={displayPos ? { position: 'fixed', left: `${displayPos.x}px`, top: `${displayPos.y}px` } : undefined}
        className={`fixed z-[9989] w-11 h-11 sm:w-12 sm:h-12 rounded-full sm:rounded-xl bg-blue-900 text-white shadow-xl flex items-center justify-center hover:bg-blue-800 hover:scale-105 active:scale-95 transition-[background-color,transform] duration-200 cursor-grab active:cursor-grabbing select-none overflow-visible border-2 border-white/20 ${displayPos ? '' : 'bottom-[calc(env(safe-area-inset-bottom,0px)+145px)] sm:bottom-24 right-3 sm:right-5'}`}
        title="Trung tâm Phê duyệt (Chạm & vuốt để kéo vị trí, nhấp đúp để đặt lại vị trí)"
      >
        <span className="material-symbols-outlined text-[20px] sm:text-[22px] pointer-events-none">fact_check</span>
        {pendingCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] sm:min-w-[20px] sm:h-[20px] px-1 rounded-full bg-red-500 text-white text-[9px] sm:text-[10px] font-bold leading-none flex items-center justify-center border-2 border-white pointer-events-none z-20 shadow-md">
            {pendingCount > 9 ? '9+' : pendingCount}
          </span>
        )}
      </button>
      {typeof document !== 'undefined'
        ? createPortal(
            <ApprovalCenterModal
              isOpen={isOpen}
              onClose={() => setIsOpen(false)}
              onCountChange={setPendingCount}
            />,
            document.body
          )
        : null}
    </>
  );
};
