import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Modal } from './Modal';
import { pushToUsers } from '../../services/notificationDispatchService';
import { CustomSelect } from './CustomSelect';
import { PurchaseRequestListModal } from '../purchasing/PurchaseRequestListModal';
import { FundRequestDetailModal } from '../fund/FundRequestDetailModal';
import {
  FundRequest,
  getFundActionQueueType,
  getFundStatusMeta,
  isFundRelatedToUser,
  isFundTerminal,
  mergeFundRequestIfNewer,
  subscribeFundRequestUpdated,
} from '../../services/fundRequestService';
import { StandardFilterToolbar } from './StandardFilterToolbar';
import { api } from '../../services/apiSupabase';
import { supabase } from '../../lib/supabase';
import { useAuthStore, hasPermission, isCompanyAdmin } from '../../services/authStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { getUserRankLevel, isTechnicalAdminUser } from '../../utils/taskPermission';
import { uploadAttachment } from '../../utils/fileUploadHelper';
import { numberToVietnameseWords } from '../../utils/currencyToWords';
import {
  canReceivePurchase,
  emitPurchaseRequestUpdated,
  getPurchaseActionQueueType,
  getPurchaseStatusMeta,
  isPurchaseRelatedToUser,
  isPurchaseTerminal,
  subscribePurchaseRequestUpdated,
  mergePurchaseRequestIfNewer,
} from '../../services/purchaseRequestService';

export type ApprovalCategory = 'ALL' | 'PURCHASE' | 'FUND' | 'PAYMENT' | 'LEAVE' | 'ADJUSTMENT' | 'ASSET';
export type ApprovalQueueGroup = 'ALL' | 'check' | 'approve' | 'order' | 'receive' | 'reconcile';

interface ApprovalItem {
  id: string;
  category: Exclude<ApprovalCategory, 'ALL'>;
  categoryLabel: string;
  sourceBadge?: string;
  code: string;
  title: string;
  project: string;
  requester: string;
  createdAt: string;
  neededDate?: string;
  statusLabel: string;
  isPending: boolean;
  queueGroup?: Exclude<ApprovalQueueGroup, 'ALL'> | 'tracking';
  isOverdueOrError?: boolean;
  isUrgent?: boolean;
  raw: any;
}

interface ApprovalCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCountChange?: (count: number) => void;
  initialFundRequest?: any | null;
  initialEngineers?: any[];
}

export const useHasApprovalPermission = () => {
  const user = useAuthStore((s) => s.user);
  return useMemo(() => Boolean(user), [user]);
};

function getApprovalStatusBadgeClass(statusLabel: string, isPending?: boolean): string {
  const s = String(statusLabel || '').toLowerCase();

  // 1. Từ chối / Hủy -> Đỏ hồng
  if (s.includes('từ chối') || s.includes('hủy')) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  // 2. Hoàn tất / Đã nhận đủ / Đã thanh toán / Đã duyệt -> Xanh lá
  if (
    s.includes('hoàn tất') ||
    s.includes('đã nhận đủ') ||
    s.includes('đã chi') ||
    s.includes('đã thanh toán') ||
    s.includes('đã tự tt') ||
    s.includes('đã duyệt')
  ) {
    return 'bg-white text-emerald-700 border-emerald-300';
  }
  // 3. Chờ Kế toán thanh toán / chi tiền / chuyển khoản
  if (
    s.includes('kế toán') ||
    s.includes('kt thanh toán') ||
    s.includes('kt chi') ||
    s.includes('chuyển khoản')
  ) {
    return 'bg-slate-50 text-slate-800 border-slate-200';
  }
  // 4. Đã đặt hàng / Đang giao / Chờ nhận hàng / Chờ xác nhận nhận tiền
  if (
    s.includes('đã đặt hàng') ||
    s.includes('chờ giao') ||
    s.includes('đang giao') ||
    s.includes('nhận một phần') ||
    s.includes('xác nhận nhận tiền')
  ) {
    return 'bg-slate-50 text-slate-800 border-slate-200';
  }
  // 5. Chờ duyệt / Chờ duyệt bước 1 / Duyệt thay
  if (s.includes('chờ duyệt') || s.includes('duyệt thay')) {
    return 'bg-slate-50 text-blue-700 border-slate-200';
  }
  // 6. Chờ kiểm tra / Chờ xử lý còn lại
  if (s.includes('kiểm tra') || isPending) {
    return 'bg-slate-50 text-amber-700 border-slate-200';
  }
  return 'bg-white text-emerald-700 border-emerald-300';
}

export const ApprovalCenterModal: React.FC<ApprovalCenterModalProps> = ({
  isOpen,
  onClose,
  onCountChange,
  initialFundRequest,
  initialEngineers = [],
}) => {
  const user = useAuthStore((s) => s.user);
  const projects = useRealtimeStore((s) => s.projects);
  const tasks = useRealtimeStore((s) => s.tasks);
  const updateTask = useRealtimeStore((s) => s.updateTask);

  const navigate = useNavigate();
  const navigateToAttendanceItem = (item: ApprovalItem) => {
    onClose();
    if (item.category === 'ADJUSTMENT') {
      const targetId = item.raw?.id ? `&highlight=${encodeURIComponent(String(item.raw.id))}` : '';
      navigate(`/attendance?tab=adjustment&view=all${targetId}`);
    } else if (item.category === 'LEAVE') {
      const targetId = item.raw?.id ? `&leaveId=${encodeURIComponent(String(item.raw.id))}` : '';
      navigate(`/attendance?tab=leave&view=all${targetId}`);
    }
  };
  const [activeTab, setActiveTab] = useState<'pending' | 'done'>('pending');
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [category, setCategory] = useState<ApprovalCategory>('ALL');
  const [queueFilter, setQueueFilter] = useState<ApprovalQueueGroup>('ALL');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [fundSigAction, setFundSigAction] = useState<'CHECK' | 'APPROVE' | 'TRANSFER' | 'RECEIVE' | null>(null);
  const fundSigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fundSigDrawingRef = useRef(false);
  const [requesterFilter, setRequesterFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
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
  const [detailPaymentItem, setDetailPaymentItem] = useState<ApprovalItem | null>(null);
  const [isUploadingPaymentSuppUnc, setIsUploadingPaymentSuppUnc] = useState(false);
  const [sharedFundReq, setSharedFundReq] = useState<FundRequest | null>(null);
  const [detailFundItem, setDetailFundItem] = useState<ApprovalItem | null>(null);
  const [fundApproveNote, setFundApproveNote] = useState('');
  const [fundActionType, setFundActionType] = useState<'APPROVE' | 'QUESTION' | 'REJECT'>('APPROVE');
  const [fundActionMenuOpen, setFundActionMenuOpen] = useState(false);
  const [fundExportMenuOpen, setFundExportMenuOpen] = useState(false);
  const [fundAccDropdownOpen, setFundAccDropdownOpen] = useState(false);
  const [fundTransferAmount, setFundTransferAmount] = useState('');
  const [fundTransferDate, setFundTransferDate] = useState(new Date().toISOString().split('T')[0]);
  const [fundTransferDocUrl, setFundTransferDocUrl] = useState('');
  const [fundTransferDocs, setFundTransferDocs] = useState<{ name: string; url: string }[]>([]);
  const [previewUncDoc, setPreviewUncDoc] = useState<{ name: string; url: string } | null>(null);
  const [fundUploadingUnc, setFundUploadingUnc] = useState(false);
  const [fundAccountantId, setFundAccountantId] = useState('');
  const [fundUsers, setFundUsers] = useState<any[]>([]);
  const storeEngineers = useRealtimeStore((s: any) => s.engineers || []);
  const effectiveFundUsers = fundUsers.length > 0 ? fundUsers : (initialEngineers.length > 0 ? initialEngineers : storeEngineers);
  const permTransferUsers = effectiveFundUsers.filter((u: any) => {
    const perms = Array.isArray(u.permissions) ? u.permissions : [];
    return perms.includes('PROCESS_FUND_TRANSFER');
  });
  const accountingUsers = permTransferUsers.length > 0
    ? permTransferUsers
    : effectiveFundUsers.filter((u: any) => {
        const dept = String(u.department || u.departmentName || u.title || u.role || '').toLowerCase();
        return dept.includes('kế toán') || dept.includes('ke toan') || dept.includes('accountant');
      });
  const accountantOptionsList = accountingUsers.length > 0 ? accountingUsers : effectiveFundUsers;
  const [fundFormError, setFundFormError] = useState('');
  const [standaloneFundOnly, setStandaloneFundOnly] = useState(false);

  const formatTransferAmountInput = (val: string | number) => {
    const digits = String(val ?? '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };

  const handleUploadUncFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setFundUploadingUnc(true);
    try {
      const results = await Promise.all(
        files.map(async (file) => {
          try {
            const res = await uploadAttachment(file, 'unc');
            return res?.url ? { name: file.name, url: res.url } : null;
          } catch {
            return null;
          }
        })
      );
      const added = results.filter((r): r is { name: string; url: string } => r !== null);
      if (added.length > 0) {
        const next = [...fundTransferDocs, ...added];
        setFundTransferDocs(next);
        setFundTransferDocUrl(next.map((d) => d.url).join(','));
        if (fundFormError) setFundFormError('');
      }
    } finally {
      setFundUploadingUnc(false);
      e.target.value = '';
    }
  };

  useEffect(() => {
    if ((isOpen || detailFundItem) && fundUsers.length === 0) {
      (async () => {
        try {
          const { data, error } = await supabase.from('engineers').select('*');
          if (Array.isArray(data) && data.length > 0) {
            setFundUsers(data);
            return;
          }
          if (error) console.warn('[ApprovalCenterModal] engineers query error:', error.message);
          const cached = JSON.parse(localStorage.getItem('titsmart_engineers') || '[]');
          if (Array.isArray(cached) && cached.length > 0) setFundUsers(cached);
        } catch {}
      })();
    }
  }, [isOpen, detailFundItem]);

  const openFundRequestModal = (fr: any) => {
    if (!fr) return;
    const currentUser = useAuthStore.getState().user || user;
    const st = String(fr.status || 'PENDING_CHECK').toUpperCase();
    const perms = Array.isArray(currentUser?.permissions) ? currentUser.permissions : [];
    const isHighest = Boolean(
      currentUser && (
        isCompanyAdmin(currentUser) ||
        getUserRankLevel(currentUser) === 1 ||
        isTechnicalAdminUser(currentUser)
      )
    );
    const uid = String(currentUser?.id || '').trim().toLowerCase();
    const cId = String(fr.creatorId || '').trim().toLowerCase();
    const rId = String(fr.requesterId || '').trim().toLowerCase();
    const uName = String(currentUser?.name || '').trim().toLowerCase();
    const cName = String(fr.creatorName || fr.requesterName || '').trim().toLowerCase();
    const isSelf = Boolean((uid && ((cId && cId === uid) || (rId && rId === uid))) || (uName && cName && uName === cName));
    const isCheck = (!isSelf || isHighest) && (st === 'PENDING_CHECK' || st === 'PENDING') && (fr.checkerId ? (fr.checkerId === currentUser?.id || isHighest) : isHighest);
    const isApprove = (!isSelf || isHighest) && st === 'CHECKED_WAITING_APPROVAL' && (fr.approverId ? (fr.approverId === currentUser?.id || isHighest) : (perms.includes('APPROVE_FUND_REQUEST' as any) || isHighest));
    const isTransfer =
      (st === 'APPROVED_WAITING_TRANSFER' || st === 'APPROVED_WAITING_ACCOUNTING' || st === 'ACCOUNTING_PROCESSING') &&
      (isHighest || (hasPermission(currentUser, 'PROCESS_FUND_TRANSFER') && (!fr.accountantId || fr.accountantId === currentUser?.id)));
    const isConfirmReceipt = (st === 'TRANSFERRED_WAITING_CONFIRMATION' || st === 'TRANSFERRED') && (fr.creatorId === currentUser?.id || fr.requesterId === currentUser?.id || (fr.creatorName && (fr.creatorName === currentUser?.name || fr.creatorName === currentUser?.username)) || (fr.requesterName && (fr.requesterName === currentUser?.name || fr.requesterName === currentUser?.username)));
    const statusLabel = getFundStatusMeta(st).label;
    setStandaloneFundOnly(true);
    setFundActionType('APPROVE');
    setFundActionMenuOpen(false);
    setFundAccountantId(fr.accountantId || '');
    setFundTransferAmount(formatTransferAmountInput(fr.amount || ''));
    setFundTransferDate(new Date().toISOString().split('T')[0]);
    setFundTransferDocUrl('');
    setFundTransferDocs([]);
    if (st === 'CHECKED_WAITING_APPROVAL') {
      api.engineers
        .getAll()
        .then((list: any[]) => setFundUsers(list || []))
        .catch(() => {});
    }
    setDetailFundItem({
      id: fr.id,
      category: 'FUND',
      categoryLabel: 'Cấp quỹ',
      code: fr.requestCode || fr.code || `YCQ-${String(fr.id || '').slice(0, 6).toUpperCase()}`,
      raw: fr,
      project: fr.projectName || fr.projectCode || '-',
      requester: fr.creatorName || fr.requesterName || fr.senderName || '-',
      title: `${(Number(fr.amount) || 0).toLocaleString('vi-VN')} đ — ${fr.purpose || ''}`,
      createdAt: fr.createdAt || '',
      statusLabel,
      isPending: isCheck || isApprove || isTransfer || isConfirmReceipt,
      canAct: isCheck || isApprove || isTransfer || isConfirmReceipt,
    } as any);
  };

  useEffect(() => {
    if (isOpen && initialFundRequest) {
      setSharedFundReq(initialFundRequest);
    }
  }, [isOpen, initialFundRequest]);

  useEffect(() => {
    const unsubFund = subscribeFundRequestUpdated(async (detail) => {
      if (!detail.requestId) return;
      try {
        const fresh = await api.fundRequests.getById(detail.requestId);
        if (fresh) {
          setFundRequests((prev) => mergeFundRequestIfNewer(prev, fresh));
          setSharedFundReq((cur) => (cur && cur.id === fresh.id && Number(fresh.version ?? 0) >= Number(cur.version ?? 0) ? fresh : cur));
        }
      } catch {}
    });
    return () => {
      unsubFund();
    };
  }, []);

  useEffect(() => {
    const handler = (e: any) => {
      if (Array.isArray(e?.detail?.engineers) && e.detail.engineers.length > 0) {
        setFundUsers(e.detail.engineers);
      }
      openFundRequestModal(e?.detail?.fundRequest);
    };
    window.addEventListener('open-fund-request-review', handler);
    return () => {
      window.removeEventListener('open-fund-request-review', handler);
    };
  }, []);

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
      .channel('approval-center-rt-global')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_adjustments' }, () => loadAll())
      .on('broadcast', { event: 'approval-updated' }, () => {
        loadAll();
      })
      .subscribe();
    const unsubCanonicalPurchase = subscribePurchaseRequestUpdated(async (detail) => {
      if (!detail.requestId) return;
      try {
        const fresh = await api.purchaseRequests.getById(detail.requestId);
        if (fresh) {
          setPurchaseRequests((prev) => mergePurchaseRequestIfNewer(prev, fresh));
          setDetailPurchaseReq((cur: any) => (cur && cur.id === fresh.id && Number(fresh.version ?? 0) >= Number(cur.version ?? 0) ? fresh : cur));
        }
      } catch {}
    });
    return () => {
      unsubCanonicalPurchase();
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
      const isLeaveRelated = isHighest || canApproveLeave1 || canApproveLeave2 || l.step1ReviewerId === user.id || l.step2ReviewerId === user.id || l.userId === user.id;
      const isDone = (st === 'APPROVED' || st === 'REJECTED' || st === 'ĐÃ DUYỆT' || st === 'TỪ CHỐI') && isLeaveRelated;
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
      const isDone = (st === 'APPROVED' || st === 'REJECTED' || st === 'ĐÃ DUYỆT' || st === 'TỪ CHỐI') && canApproveAdj;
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

    // 3. Yêu cầu mua hàng (Single source of truth từ purchaseRequestService)
    purchaseRequests.forEach((pr) => {
      const itemsList = Array.isArray(pr.items) ? pr.items : [];
      const isFinalPurchase = isPurchaseTerminal(pr.status);
      const isPurchaseRelated = isPurchaseRelatedToUser(pr, user);
      const queueType = getPurchaseActionQueueType(pr, user);
      const isPending = !isFinalPurchase && (queueType !== null || isPurchaseRelated);
      const isDone = isFinalPurchase && isPurchaseRelated;
      if (!isPending && !isDone) return;
      const projObj = projects.find((p) => p.code === pr.projectCode);
      const projDisplayName = projObj?.name || (pr.projectName && pr.projectName !== pr.projectCode ? pr.projectName : pr.projectCode) || '-';
      const statusMeta = getPurchaseStatusMeta(pr.status);
      const isAwaitingPaymentBeforeReceive =
        ['ORDERED', 'PARTIAL_RECEIVED'].includes(pr.status) && !canReceivePurchase(pr, user);
      const effectiveStatusLabel = isAwaitingPaymentBeforeReceive
        ? pr.paymentStatus === 'PENDING_ACCOUNTANT'
          ? 'Chờ KT chi tiền'
          : 'Chờ thanh toán'
        : statusMeta.label;
      const todayStart = new Date().setHours(0, 0, 0, 0);
      const isOverdueOrError =
        pr.status === 'WAREHOUSE_SYNC_ERROR' ||
        (!isFinalPurchase && Boolean(pr.neededDate) && new Date(pr.neededDate).getTime() < todayStart);
      const prEstimatedTotal = itemsList.reduce((sum: number, it: any) => {
        const directTotal = Number(it.totalAmount || 0);
        if (directTotal > 0) return sum + directTotal;
        const qty = Number(it.actualVolume ?? it.orderedQuantity ?? it.quantity ?? 0);
        const up = Number(it.unitPrice || 0);
        const vat = Number(it.vatPercent ?? it.vatRate ?? 0);
        if (up > 0) return sum + Math.round(qty * up * (1 + vat / 100));
        return sum;
      }, 0);
      list.push({
        id: `pr-${pr.id}`,
        category: 'PURCHASE',
        categoryLabel: 'Mua hàng',
        code: pr.code || 'YCMH',
        title: `${itemsList.length} mục vật tư${prEstimatedTotal > 0 ? ` · ${prEstimatedTotal.toLocaleString('vi-VN')} đ` : ''}${pr.reason ? ` — ${pr.reason}` : ''}`,
        project: projDisplayName,
        requester: pr.creatorName || '-',
        createdAt: pr.createdAt || '',
        neededDate: pr.neededDate || '',
        statusLabel: effectiveStatusLabel,
        isPending,
        queueGroup: isAwaitingPaymentBeforeReceive ? 'tracking' : queueType || 'tracking',
        isOverdueOrError,
        isUrgent: pr.priority === 'urgent',
        raw: pr,
      });
    });

    // 6. Yêu cầu cấp phát tài sản
    try {
      const rawAssetReqs = localStorage.getItem('titsmart_asset_requests');
      const assetReqs: any[] = rawAssetReqs ? JSON.parse(rawAssetReqs) : [];
      assetReqs.forEach((req) => {
        const isCheckPending = (req.status === 'PENDING_CHECK' || req.status === 'PENDING') && (req.checkerId === user.id || isHighest);
        const isApprovePending = req.status === 'CHECKED_WAITING_APPROVAL' && (req.approverId === user.id || isHighest);
        const isPending = isCheckPending || isApprovePending;
        const isRelated = isHighest || req.checkerId === user.id || req.approverId === user.id || req.creatorId === user.id;
        const isDone = (req.status === 'APPROVED' || req.status === 'REJECTED') && isRelated;
        if (!isPending && !isDone) return;
        list.push({
          id: `asset-${req.id}`,
          category: 'ASSET',
          categoryLabel: 'Cấp phát tài sản',
          code: req.materialCode || 'CPTS',
          title: `${req.materialName || 'Thiết bị'} (SL: ${req.quantity || 1})`,
          project: req.project || 'Kho Tổng',
          requester: req.creatorName || req.receiverName || '-',
          createdAt: req.createdAt || '',
          statusLabel: isCheckPending ? 'Chờ kiểm tra' : isApprovePending ? 'Chờ duyệt' : req.status === 'REJECTED' ? 'Từ chối' : 'Đã cấp phát',
          isPending,
          raw: req,
        });
      });
    } catch {}

    // 4. Yêu cầu cấp quỹ (Single source of truth từ fundRequestService)
    fundRequests.forEach((fr) => {
      const isFinalFund = isFundTerminal(fr.status);
      const isFundRelated = isFundRelatedToUser(fr, user);
      const queueType = getFundActionQueueType(fr, user);
      const isPending = !isFinalFund && (queueType !== null || isFundRelated);
      const isDone = isFinalFund && isFundRelated;
      if (!isPending && !isDone) return;
      const projObj = projects.find((p) => p.code === fr.projectCode);
      const sourceBadge =
        fr.sourceType === 'PAYROLL'
          ? 'Lương tháng'
          : fr.sourceType === 'OFFICE'
          ? 'Văn phòng'
          : undefined;
      const projDisplayName =
        fr.sourceType === 'PAYROLL'
          ? 'Bảng lương Công ty'
          : fr.sourceType === 'OFFICE'
          ? 'Chi phí Văn phòng'
          : projObj?.name || fr.projectName || fr.projectCode || '-';
      const statusMeta = getFundStatusMeta(fr.status);
      const todayStart = new Date().setHours(0, 0, 0, 0);
      const isOverdue = !isFinalFund && Boolean(fr.neededDate) && new Date(fr.neededDate).getTime() < todayStart;
      list.push({
        id: `fund-${fr.id}`,
        category: 'FUND',
        categoryLabel: 'Cấp quỹ',
        sourceBadge,
        code: fr.code || fr.requestCode || `CQ-${String(fr.id || '').slice(0, 6).toUpperCase()}`,
        title: `${Number(fr.amount || 0).toLocaleString('vi-VN')} đ — ${fr.purpose || fr.reason || 'Yêu cầu cấp quỹ'}`,
        project: projDisplayName,
        requester: fr.creatorName || fr.requesterName || '-',
        createdAt: fr.createdAt || fr.neededDate || '',
        neededDate: fr.neededDate || '',
        statusLabel: statusMeta.label,
        isPending,
        queueGroup: queueType || 'tracking',
        isOverdueOrError: isOverdue,
        raw: fr,
      });
    });

    // 5. Yêu cầu thanh toán
    const isAcctUser =
      String((user as any).department || '').toLowerCase().includes('kế toán') ||
      String((user as any).title || '').toLowerCase().includes('kế toán') ||
      String((user as any).role || '').toLowerCase().includes('accountant') ||
      perms.includes('PROCESS_FUND_TRANSFER' as any);
    paymentRequests.forEach((py) => {
      const st = String(py.status || '');
      const isSelfUnder5M = py.flowType === 'SELF_UNDER_5M' && (st === 'PAID' || st === 'COMPLETED');
      const isAccPending = !isSelfUnder5M && st === 'PENDING_ACCOUNTANT_APPROVAL' && (isHighest || perms.includes('APPROVE_PAYMENT_REQUEST' as any) || isAcctUser);
      const isDelPending = !isSelfUnder5M && st === 'PENDING_DELEGATE_APPROVAL' && (isHighest || perms.includes('APPROVE_PAYMENT_REQUEST' as any));
      const isPending = (isAccPending || isDelPending) && (isHighest || py.creatorId !== user.id);
      const isPaymentAuthorized =
        isHighest ||
        perms.includes('APPROVE_PAYMENT_REQUEST' as any) ||
        isAcctUser ||
        py.creatorId === user.id;
      const isDone = (st === 'APPROVED' || st === 'PAID' || st === 'COMPLETED' || st === 'REJECTED') && isPaymentAuthorized;
      if (!isPending && !isDone) return;
      const projObj = projects.find((p) => p.code === py.projectCode);
      const projDisplayName = projObj?.name || py.projectName || py.projectCode || '-';
      const totalAmt = Number(py.totalAmount || py.amount || 0);
      const isOver5MFlow = py.flowType === 'ACCOUNTANT_OVER_5M' || totalAmt >= 5_000_000;
      const prCodeTag = py.purchaseRequestCode ? `[${py.purchaseRequestCode}] ` : '';
      const itemNameTag = py.itemName ? ` (${py.itemName})` : '';
      const flowHint = isOver5MFlow ? ' (≥ 5 triệu • Kế toán duyệt chi)' : '';
      list.push({
        id: `payment-${py.id}`,
        category: 'PAYMENT',
        categoryLabel: 'Thanh toán',
        code: py.code || 'YCTT',
        title: `${totalAmt.toLocaleString('vi-VN')} đ — ${prCodeTag}${py.recipientName || py.title || py.description || 'Yêu cầu thanh toán'}${itemNameTag}${flowHint}`,
        project: projDisplayName,
        requester: py.creatorName || py.requesterName || '-',
        createdAt: py.createdAt || '',
        statusLabel: st === 'PENDING_DELEGATE_APPROVAL'
          ? 'Chờ duyệt thay'
          : isPending
          ? isOver5MFlow
            ? 'Chờ KT thanh toán (≥ 5tr)'
            : 'Chờ duyệt'
          : st === 'REJECTED'
          ? 'Từ chối'
          : isSelfUnder5M
          ? 'Đã tự TT (< 5tr)'
          : st === 'PAID' || st === 'COMPLETED'
          ? isOver5MFlow
            ? 'Đã chi (Kế toán)'
            : 'Đã chi'
          : 'Đã duyệt',
        isPending,
        queueGroup: isPending ? 'approve' : 'tracking',
        raw: py,
      });
    });

    return list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [user, projects, leaves, adjustments, purchaseRequests, fundRequests, paymentRequests, canApproveLeave1, canApproveLeave2, canApproveAdj, isHighest, perms]);

  const pendingItems = useMemo(() => items.filter((i) => i.isPending), [items]);
  const doneItems = useMemo(() => items.filter((i) => !i.isPending), [items]);
  const actionablePendingCount = useMemo(
    () => pendingItems.filter((i) => i.queueGroup !== 'tracking').length,
    [pendingItems]
  );

  useEffect(() => {
    onCountChange?.(actionablePendingCount);
  }, [actionablePendingCount, onCountChange]);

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

  const queueCounts = useMemo(() => {
    const counts = { check: 0, approve: 0, order: 0, receive: 0, reconcile: 0 };
    pendingItems.forEach((it) => {
      if (it.queueGroup) {
        if (it.queueGroup in counts) {
          counts[it.queueGroup as keyof typeof counts] += 1;
        }
        return;
      }
      if (it.statusLabel === 'Chờ kiểm tra' || it.statusLabel === 'Chờ kiểm tra kỹ thuật') {
        counts.check += 1;
      } else if (it.statusLabel.includes('Chờ duyệt') || it.statusLabel.includes('Chờ phê duyệt')) {
        counts.approve += 1;
      }
    });
    return counts;
  }, [pendingItems]);

  const displayedItems = useMemo(() => {
    let filtered = category === 'ALL' ? baseItems : baseItems.filter((i) => i.category === category);
    if (activeTab === 'pending' && queueFilter !== 'ALL') {
      filtered = filtered.filter((i) => {
        if (i.queueGroup) return i.queueGroup === queueFilter;
        if (queueFilter === 'check') return i.statusLabel === 'Chờ kiểm tra' || i.statusLabel === 'Chờ kiểm tra kỹ thuật';
        if (queueFilter === 'approve') return i.statusLabel.includes('Chờ duyệt') || i.statusLabel.includes('Chờ phê duyệt');
        return false;
      });
    }
    if (projectFilter !== 'ALL') filtered = filtered.filter((i) => i.project === projectFilter);
    if (requesterFilter !== 'ALL') filtered = filtered.filter((i) => i.requester === requesterFilter);
    if (statusFilter !== 'ALL') filtered = filtered.filter((i) => i.statusLabel === statusFilter);
    if (fromDate || toDate) {
      filtered = filtered.filter((i) => {
        const d = (i.createdAt || '').slice(0, 10);
        if (!d) return false;
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        return true;
      });
    }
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
  }, [baseItems, activeTab, category, queueFilter, projectFilter, requesterFilter, statusFilter, fromDate, toDate, searchQuery]);

  const handleAction = async (
    item: ApprovalItem,
    approve: boolean,
    reason?: string,
    sigOverride?: { action: 'CHECK' | 'APPROVE' | 'TRANSFER' | 'RECEIVE'; dataUrl: string }
  ) => {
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
        const st = String(pr.status || '');
        const nextStatus = !approve
          ? 'REJECTED'
          : st === 'PENDING_CHECK' || st === 'PENDING' || !st
          ? 'CHECKED_WAITING_APPROVAL'
          : 'APPROVED';
        const nextItemStatus =
          nextStatus === 'REJECTED'
            ? 'Từ chối'
            : nextStatus === 'CHECKED_WAITING_APPROVAL'
            ? 'Chờ duyệt'
            : 'Đang đặt hàng';
        const nextItems = (Array.isArray(pr.items) ? pr.items : []).map((it: any) => {
          const cur = String(it.currentStatus || '');
          if (cur === 'Đã có hàng' || cur === 'Từ chối') return it;
          if (nextStatus === 'CHECKED_WAITING_APPROVAL' && cur && !['Chưa đặt hàng', 'Chờ kiểm tra'].includes(cur)) return it;
          return {
            ...it,
            currentStatus: nextItemStatus,
            updatedBy: actorName,
            updatedAt: nowIso,
          };
        });
        await api.purchaseRequests.update(
          pr.id,
          { status: nextStatus, items: nextItems },
          {
            action: !approve
              ? 'Từ chối từ Trung tâm Phê duyệt'
              : nextStatus === 'CHECKED_WAITING_APPROVAL'
              ? 'Xác nhận kiểm tra từ Trung tâm Phê duyệt'
              : 'Phê duyệt từ Trung tâm Phê duyệt',
            actorId: user.id,
            actorName,
            actorRole: (user as any).title || user.role || 'Người duyệt',
            timestamp: nowIso,
            note: !approve ? 'Từ chối' : nextStatus === 'CHECKED_WAITING_APPROVAL' ? 'Đã kiểm tra' : 'Đã duyệt mua',
          }
        );
        setPurchaseRequests((prev) =>
          prev.map((x) =>
            x.id === pr.id ? { ...x, status: nextStatus, items: nextItems, updatedAt: nowIso } : x
          )
        );
        try {
          window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
          supabase.channel('approval-center-rt-global').send({ type: 'broadcast', event: 'approval-updated', payload: {} });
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
          : (st === 'PENDING_CHECK' || st === 'PENDING')
          ? 'CHECKED_WAITING_APPROVAL'
          : st === 'CHECKED_WAITING_APPROVAL'
          ? 'APPROVED_WAITING_ACCOUNTING'
          : (st === 'APPROVED_WAITING_ACCOUNTING' || st === 'APPROVED_WAITING_TRANSFER' || st === 'ACCOUNTING_PROCESSING')
          ? 'TRANSFERRED_WAITING_CONFIRMATION'
          : 'COMPLETED';
        const fn = (api as any).fundRequests?.review || (api as any).fundRequests?.update;
        const accUser = effectiveFundUsers.find((u: any) => u.id === fundAccountantId);
        if (fn) {
          await fn(fr.id, {
            status: nextStatus,
            expectedVersion: fr.version,
            reviewerId: user.id,
            reviewerName: actorName,
            notes: fundApproveNote || undefined,
            ...(sigOverride?.dataUrl ? { signature: sigOverride.dataUrl } : {}),
            ...(nextStatus === 'APPROVED_WAITING_ACCOUNTING' && fundAccountantId
              ? { accountantId: fundAccountantId, accountantName: accUser?.name || accUser?.username || fr.accountantName || '' }
              : {}),
            ...(nextStatus === 'TRANSFERRED_WAITING_CONFIRMATION'
              ? {
                  transferAmount: Number(String(fundTransferAmount).replace(/\D/g, '')) || Number(fr.amount || 0),
                  transferDate: fundTransferDate || new Date().toISOString().split('T')[0],
                  ...(fundTransferDocUrl ? { transferDocUrl: fundTransferDocUrl } : {}),
                  ...(fundApproveNote ? { transferNote: fundApproveNote } : {}),
                }
              : {}),
            ...(nextStatus === 'COMPLETED'
              ? {
                  receivedAmount: Number(fr.transferAmount || fr.amount || 0),
                }
              : {}),
          });
        }
        setFundRequests((prev) =>
          prev.map((x) =>
            x.id === fr.id
              ? {
                  ...x,
                  status: nextStatus,
                  reviewerId: user.id,
                  reviewerName: actorName,
                  updatedAt: nowIso,
                  ...(nextStatus === 'APPROVED_WAITING_ACCOUNTING' && fundAccountantId
                    ? { accountantId: fundAccountantId, accountantName: accUser?.name || accUser?.username || x.accountantName || '' }
                    : {}),
                }
              : x
          )
        );
        try {
          supabase.channel('approval-center-rt-global').send({ type: 'broadcast', event: 'approval-updated', payload: {} });
        } catch {}

        const amtStr = `${Number(fr.amount || 0).toLocaleString('vi-VN')} đ`;
        const projLabel = fr.projectName || fr.projectCode || 'Dự án';
        const creatorId = fr.creatorId || fr.requesterId;
        const notifyUser = async (uid: string | undefined, title: string, message: string) => {
          if (!uid || uid === user.id) return;
          try {
            await api.notifications.create({
              userId: uid,
              title,
              message,
              type: approve ? 'info' : 'warning',
              link: `/projects/${fr.projectCode || 'all'}/cost-plan?tab=EXPENSE&openFundId=${fr.id}`,
              projectCode: fr.projectCode,
            } as any);
            pushToUsers([uid], title, message, {
              link: `/projects/${fr.projectCode || 'all'}/cost-plan?tab=EXPENSE&openFundId=${fr.id}`,
            });
          } catch {}
        };

        if (!approve) {
          await notifyUser(creatorId, 'Từ chối yêu cầu cấp quỹ', `${actorName} đã từ chối yêu cầu cấp quỹ ${amtStr} (${projLabel}).`);
        } else if (nextStatus === 'CHECKED_WAITING_APPROVAL') {
          await notifyUser(fr.approverId || fr.reviewerId, 'Yêu cầu cấp quỹ chờ duyệt', `${actorName} đã kiểm tra yêu cầu cấp quỹ ${amtStr} (${projLabel}). Vui lòng xem xét duyệt.`);
          await notifyUser(creatorId, 'Đã kiểm tra yêu cầu cấp quỹ', `${actorName} đã kiểm tra yêu cầu cấp quỹ ${amtStr} (${projLabel}) và chuyển lên lãnh đạo duyệt.`);
        } else if (nextStatus === 'APPROVED_WAITING_ACCOUNTING') {
          await notifyUser(fr.accountantId, 'Yêu cầu cấp quỹ chờ cấp tiền', `${actorName} đã duyệt yêu cầu cấp quỹ ${amtStr} (${projLabel}). Vui lòng thực hiện chuyển khoản.`);
          await notifyUser(creatorId, 'Đã duyệt yêu cầu cấp quỹ', `${actorName} đã duyệt yêu cầu cấp quỹ ${amtStr} (${projLabel}) và chuyển kế toán cấp tiền.`);
        } else if (nextStatus === 'TRANSFERRED_WAITING_CONFIRMATION') {
          await notifyUser(creatorId, 'Kế toán đã chuyển khoản cấp quỹ', `${actorName} đã chuyển khoản ${amtStr} (${projLabel}). Vui lòng xác nhận đã nhận tiền.`);
        } else if (nextStatus === 'COMPLETED') {
          await notifyUser(creatorId, 'Đã cấp tiền yêu cầu cấp quỹ', `${actorName} đã xác nhận chuyển khoản/cấp tiền ${amtStr} (${projLabel}).`);
          try {
            const store = useRealtimeStore.getState();
            const alreadyHas = (store.expenses || []).some((e: any) => String(e.notes || '').includes(`[FUND_ID:${fr.id}]`));
            if (!alreadyHas) {
              const targetAmt = Number(fr.transferAmount || fr.amount || 0);
              const spender = fr.creatorName || fr.requesterName || actorName;
              const addExp = (store as any).addExpense;
              if (addExp) {
                const projObj = (projects || []).find(
                  (p: any) => p.code === fr.projectCode || p.id === fr.projectCode || p.name === fr.projectName || p.name === fr.project
                );
                const resolvedProjectCode = projObj?.code || fr.projectCode || fr.project || '';
                console.log('[FundComplete] addExpense:', { resolvedProjectCode, targetAmt, spender, frId: fr.id });
                await addExp({
                  projectCode: resolvedProjectCode,
                  date: new Date().toISOString().split('T')[0],
                  expenseDate: new Date().toISOString().split('T')[0],
                  content: 'Cấp quỹ',
                  description: `Cấp quỹ theo yêu cầu: ${fr.purpose || ''}`.trim(),
                  unit: 'đợt',
                  quantity: 1,
                  unitPrice: 0,
                  amount: 0,
                  taxAmount: 0,
                  totalAmount: 0,
                  incomeAmount: targetAmt,
                  spenderName: spender,
                  notes: `[FUND_ID:${fr.id}] Xác nhận đã nhận tiền bởi ${actorName}`,
                  updatedBy: actorName,
                });
              }
            }
            useRealtimeStore.setState({ lastMutationTime: Date.now() });
            void store.fetchAccounting(true);
          } catch {}
        }
      } else if (item.category === 'PAYMENT') {
        const py = item.raw;
        const isDelegate = String(py.status || '') === 'PENDING_DELEGATE_APPROVAL';
        const isPurchaseLinked = Boolean(py.purchaseRequestId || py.flowType === 'ACCOUNTANT_OVER_5M');
        let alreadyPaidInDb = false;
        if (approve && py.id) {
          try {
            const { data: existingLog } = await supabase
              .from('activity_logs')
              .select('id, action')
              .eq('id', py.id)
              .maybeSingle();
            if (existingLog?.action) {
              const parsed = typeof existingLog.action === 'string' ? JSON.parse(existingLog.action) : existingLog.action;
              if (String(parsed?.status || '').toUpperCase() === 'PAID') {
                alreadyPaidInDb = true;
              }
            }
          } catch {}
        }
        if (alreadyPaidInDb) {
          await loadAll();
          return;
        }
        await (api as any).paymentRequests?.update?.(
          py.id,
          approve
            ? {
                status: isPurchaseLinked ? 'PAID' : 'APPROVED',
                approverId: user.id,
                approverName: actorName,
                approverTitle: (user as any).title || user.role,
                approvedAt: nowIso,
                ...(isPurchaseLinked ? { accountantId: user.id, accountantName: actorName, paidAt: nowIso } : {}),
                ...(isDelegate ? { delegateApproverId: user.id, delegateApproverName: actorName, delegateApprovedAt: nowIso } : {}),
              }
            : {
                status: 'REJECTED',
                rejectReason: 'Từ chối từ Trung tâm Phê duyệt',
                rejectedBy: actorName,
                rejectedAt: nowIso,
              },
          {
            action: approve
              ? isPurchaseLinked
                ? 'Kế toán xác nhận đã thanh toán (≥ 5 triệu)'
                : isDelegate
                ? 'Cấp trên duyệt thay'
                : 'Duyệt yêu cầu thanh toán'
              : 'Từ chối yêu cầu thanh toán',
            actorId: user.id,
            actorName,
            actorRole: (user as any).title || user.role || 'Kế toán',
            timestamp: nowIso,
          }
        );
        if (approve && py.purchaseRequestId) {
          const { completeAccountantPaymentForPurchase } = await import('../../services/purchaseRequestService');
          await completeAccountantPaymentForPurchase({
            paymentRequest: py,
            actor: user,
            skipPaidIdempotencyCheck: true,
          });
        }
      }
      if (sigOverride?.dataUrl) {
        const targetId = item?.raw?.id || item?.id;
        if (targetId) {
          try {
            const { data: latestRow } = await supabase.from('activity_logs').select('action').eq('id', targetId).single();
            const latestObj = latestRow?.action ? (typeof latestRow.action === 'string' ? JSON.parse(latestRow.action) : latestRow.action) : (item.raw || {});
            if (sigOverride.action === 'CHECK') latestObj.checkerSignature = sigOverride.dataUrl;
            if (sigOverride.action === 'APPROVE') latestObj.reviewerSignature = sigOverride.dataUrl;
            if (sigOverride.action === 'TRANSFER') latestObj.accountantSignature = sigOverride.dataUrl;
            if (sigOverride.action === 'RECEIVE') latestObj.receiverSignature = sigOverride.dataUrl;
            await supabase.from('activity_logs').update({ action: JSON.stringify(latestObj) }).eq('id', targetId);
            window.dispatchEvent(new CustomEvent('titsmart-fund-updated'));
          } catch {}
        }
      }
      void loadAll();
    } catch (err: any) {
      console.error('ApprovalCenter action error:', err);
      const errMsg = err?.message || 'Thao tác thất bại, vui lòng thử lại.';
      setFundFormError(errMsg);
      if (!detailFundItem) {
        alert(errMsg);
      }
      throw err;
    } finally {
      setProcessingId(null);
    }
  };

  if (standaloneFundOnly && detailFundItem) {
    const fr = detailFundItem.raw || {};
    const st = String(fr.status || 'PENDING_CHECK').toUpperCase();
    const createdDate = fr.createdAt ? new Date(fr.createdAt) : new Date();
    const dateStr = `Ngày ${String(createdDate.getDate()).padStart(2, '0')} tháng ${String(createdDate.getMonth() + 1).padStart(2, '0')} năm ${createdDate.getFullYear()}`;
    const slipCode = fr.requestCode || fr.code || detailFundItem.code || `YCQ-${String(fr.id || '').slice(0, 6).toUpperCase()}`;
    const rawDocUrl = fr.transferDocUrl || fr.transfer_doc_url || '';
    const uncList: { name: string; url: string }[] = (() => {
      if (!rawDocUrl) return [];
      try {
        const parsed = JSON.parse(rawDocUrl);
        if (Array.isArray(parsed)) {
          return parsed.map((item: any, idx: number) =>
            typeof item === 'string'
              ? { name: `Chứng từ UNC #${idx + 1}`, url: item }
              : { name: item.name || `Chứng từ UNC #${idx + 1}`, url: item.url || '' }
          ).filter((x) => x.url);
        }
      } catch {
        // not JSON
      }
      const trimmed = String(rawDocUrl).trim();
      if (trimmed.startsWith('data:')) {
        return [{ name: 'Chứng từ UNC #1', url: trimmed }];
      }
      return trimmed
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean)
        .map((url, idx) => ({ name: `Chứng từ UNC #${idx + 1}`, url }));
    })();

    const stepIdx =
      st === 'COMPLETED' || st === 'APPROVED' ? 5
      : st === 'TRANSFERRED' || st === 'TRANSFERRED_WAITING_CONFIRMATION' ? 4
      : st === 'APPROVED_WAITING_TRANSFER' || st === 'APPROVED_WAITING_ACCOUNTING' || st === 'ACCOUNTING_PROCESSING' ? 3
      : st === 'CHECKED_WAITING_APPROVAL' ? 2
      : 1;
    const isRejected = st === 'REJECTED' || st === 'REJECTED_BY_CHECKER';

    const steps = [
      { label: '1. Đề xuất', actor: fr.creatorName || fr.requesterName || detailFundItem.requester || '-', done: true },
      { label: '2. Kiểm tra', actor: fr.checkerName || '-', done: !isRejected && stepIdx >= 2, active: !isRejected && stepIdx === 1 },
      { label: '3. Phê duyệt', actor: fr.reviewerName || fr.approverName || '-', done: !isRejected && stepIdx >= 3, active: !isRejected && stepIdx === 2 },
      { label: '4. Chuyển khoản', actor: fr.accountantName || '-', done: !isRejected && stepIdx >= 4, active: !isRejected && stepIdx === 3 },
      { label: '5. Nhận tiền', actor: fr.creatorName || fr.requesterName || detailFundItem.requester || '-', done: !isRejected && stepIdx >= 5, active: !isRejected && stepIdx === 4 },
    ];

    return (
      <Modal
        isOpen={!!detailFundItem}
        onClose={() => {
          setDetailFundItem(null);
          setStandaloneFundOnly(false);
          if (initialFundRequest) onClose();
        }}
        title={`Xem trước Phiếu Yêu Cầu Cấp Quỹ [${slipCode}]`}
        size="2xl"
        zIndexClass="z-[10000]"
        icon="account_balance_wallet"
      >
        <div className="space-y-3 text-xs">
          {/* Formal Document Sheet (giống Phiếu Xuất Kho) */}
          <div id="fund-request-print-sheet" className="bg-white" style={{ fontFamily: '"Times New Roman", Times, serif' }}>
            <div className="flex items-start justify-between border-b border-slate-200 pb-3 mb-4">
              <div className="space-y-0.5 text-[11px] text-slate-600">
                <div className="font-bold text-[#002060] text-xs uppercase">ĐƠN VỊ: CÔNG TY TNHH TITSMART</div>
                <div>Địa chỉ: 175/87/23 Đường số 2, Tổ 9, Kp1, phường Tăng Nhơn Phú, Tp. HCM</div>
                <div>Bộ phận: Phòng Tài chính - Kế toán & Quản lý Dự án</div>
              </div>
              <img src="./logo.png" alt="TITSMART" className="h-10 object-contain" />
            </div>

            <div className="text-center mb-4">
              <h2 className="text-base font-extrabold text-[#002060] uppercase tracking-wide">PHIẾU YÊU CẦU CẤP QUỸ</h2>
              <div className="text-[11px] italic text-slate-500 mt-0.5">{dateStr}</div>
              <div className="text-xs font-bold text-rose-600 mt-0.5">Số phiếu: {slipCode}</div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 mb-4 text-xs">
              <div>
                <span className="text-slate-500">Họ và tên người đề xuất: </span>
                <span className="font-bold text-slate-800">{fr.creatorName || fr.requesterName || detailFundItem.requester}</span>
              </div>
              <div>
                <span className="text-slate-500">Trạng thái hiện tại: </span>
                <span className={`font-bold ${isRejected ? 'text-rose-600' : stepIdx === 5 ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {detailFundItem.statusLabel}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Tên dự án / Công trình: </span>
                <span className="font-bold text-slate-800">{fr.projectName || detailFundItem.project}</span>
              </div>
              <div>
                <span className="text-slate-500">Mã dự án: </span>
                <span className="font-bold text-slate-800">{fr.projectCode || '-'}</span>
              </div>
            </div>

            <div className="overflow-x-auto mb-4">
              <table className="w-full border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-[#002060] text-white">
                    <th className="border border-slate-300 px-2.5 py-2 text-center w-12">STT</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left">Mục đích sử dụng / Nội dung cấp quỹ</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-right w-36">Số tiền yêu cầu</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-right w-36">Số tiền thực chuyển</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-center w-32">Ngày chuyển</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-slate-300 px-2.5 py-2 text-center">1</td>
                    <td className="border border-slate-300 px-2.5 py-2 font-medium text-slate-800">
                      {fr.purpose || fr.note || detailFundItem.title}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right font-bold text-slate-900">
                      {(Number(fr.amount) || 0).toLocaleString('vi-VN')} đ
                    </td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right font-bold text-emerald-700">
                      {fr.transferAmount || fr.transfer_amount
                        ? `${Number(fr.transferAmount || fr.transfer_amount).toLocaleString('vi-VN')} đ`
                        : stepIdx >= 4
                        ? `${(Number(fr.amount) || 0).toLocaleString('vi-VN')} đ`
                        : '-'}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-2 text-center text-slate-700">
                      {fr.transferDate || fr.transfer_date
                        ? new Date(fr.transferDate || fr.transfer_date).toLocaleDateString('vi-VN')
                        : '-'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Quy trình phê duyệt */}
            <div className="mb-4 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="font-bold text-[#002060] mb-2 uppercase text-[11px]">Quy trình phê duyệt cấp quỹ</div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {steps.map((s, i) => (
                  <div
                    key={i}
                    className={`p-2 rounded border text-center ${
                      s.done
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : s.active
                        ? 'bg-amber-50 border-amber-300 text-amber-800'
                        : 'bg-white border-slate-200 text-slate-500'
                    }`}
                  >
                    <div className="font-bold text-[11px]">{s.label}</div>
                    <div className="text-[11px] truncate mt-0.5" title={s.actor}>{s.actor}</div>
                    <div className="text-[11px] font-semibold mt-0.5">
                      {s.done ? '✓ Đã xong' : s.active ? '● Đang xử lý' : isRejected ? '✕ Đã hủy' : '○ Chờ'}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Chứng từ UNC */}
            {uncList.length > 0 && (
              <div className="mb-4 p-3.5 bg-blue-50/60 border border-blue-200 rounded-lg">
                <div className="font-bold text-[#002060] mb-1.5 text-[11px] uppercase">
                  Chứng từ Ủy nhiệm chi (UNC) / Bill chuyển tiền ({uncList.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  {uncList.map((doc, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setPreviewUncDoc(doc)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-blue-300 rounded text-blue-700 hover:bg-blue-50 font-semibold text-xs cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[15px]">description</span>
                      <span>{doc.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Signature blocks */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-2 text-center text-[11px]">
              <div>
                <div className="font-bold text-slate-800">Người đề xuất</div>
                <div className="italic text-slate-500 text-[11px]">(Ký, họ tên)</div>
                {fr.creatorSignature && (
                  <img src={fr.creatorSignature} alt="Chữ ký người đề xuất" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.creatorSignature ? 'mt-1' : 'mt-4'} font-bold text-emerald-700`}>{fr.creatorName || fr.requesterName || detailFundItem.requester}</div>
              </div>
              <div>
                <div className="font-bold text-slate-800">Người kiểm tra</div>
                <div className="italic text-slate-500 text-[11px]">(Ký, họ tên)</div>
                {fr.checkerSignature && (
                  <img src={fr.checkerSignature} alt="Chữ ký người kiểm tra" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.checkerSignature ? 'mt-1' : 'mt-4'} font-bold ${stepIdx >= 2 && !isRejected ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {fr.checkerName || '-'}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-800">Giám đốc / Người duyệt</div>
                <div className="italic text-slate-500 text-[11px]">(Ký, họ tên)</div>
                {fr.reviewerSignature && (
                  <img src={fr.reviewerSignature} alt="Chữ ký người duyệt" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.reviewerSignature ? 'mt-1' : 'mt-4'} font-bold ${stepIdx >= 3 && !isRejected ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {fr.reviewerName || fr.approverName || '-'}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-800">Kế toán</div>
                <div className="italic text-slate-500 text-[11px]">(Ký, họ tên)</div>
                {fr.accountantSignature && (
                  <img src={fr.accountantSignature} alt="Chữ ký kế toán" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.accountantSignature ? 'mt-1' : 'mt-4'} font-bold ${stepIdx >= 4 && !isRejected ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {fr.accountantName || '-'}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-800">Người nhận tiền</div>
                <div className="italic text-slate-500 text-[11px]">(Ký, họ tên)</div>
                {fr.receiverSignature && (
                  <img src={fr.receiverSignature} alt="Chữ ký người nhận tiền" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.receiverSignature ? 'mt-1' : 'mt-4'} font-bold ${stepIdx >= 5 && !isRejected ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {stepIdx >= 5 ? (fr.creatorName || fr.requesterName || detailFundItem.requester || '-') : '-'}
                </div>
              </div>
            </div>
          </div>
          {(detailFundItem as any).canAct ? (
            <>
              {detailFundItem.statusLabel === 'Chờ duyệt' && fundActionType === 'APPROVE' && (
                <div>
                  <label className="block text-slate-700 font-bold mb-1">
                    Chọn Kế toán xử lý chuyển khoản <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setFundAccDropdownOpen((v) => !v)}
                      className="w-full h-9 flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 hover:border-slate-300 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 cursor-pointer"
                    >
                      <span className={fundAccountantId ? 'font-semibold text-slate-800' : 'text-slate-500'}>
                        {(() => {
                          const sel = accountantOptionsList.find((u: any) => u.id === fundAccountantId);
                          return sel ? `${sel.name || sel.username}${sel.title ? ` (${sel.title})` : ''}` : '-- Chọn kế toán --';
                        })()}
                      </span>
                      <span className="material-symbols-outlined text-[16px] text-slate-500">
                        {fundAccDropdownOpen ? 'expand_less' : 'expand_more'}
                      </span>
                    </button>
                    {fundAccDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 shadow-md bg-white py-1 z-[10050] text-xs">
                        {accountantOptionsList.length === 0 ? (
                          <div className="px-3 py-2 text-slate-500 italic text-center">Trống</div>
                        ) : (
                          accountantOptionsList.map((u: any) => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => {
                                setFundAccountantId(u.id);
                                setFundAccDropdownOpen(false);
                                if (fundFormError) setFundFormError('');
                              }}
                              className={`w-full text-left px-3 py-2 hover:bg-blue-50/70 transition-colors cursor-pointer ${
                                fundAccountantId === u.id ? 'bg-blue-50 text-[#002060] font-bold' : 'text-slate-700'
                              }`}
                            >
                              {u.name || u.username}{u.title ? ` (${u.title})` : ''}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
              {detailFundItem.statusLabel === 'Chờ chuyển khoản' && fundActionType === 'APPROVE' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">Số tiền chuyển khoản (đ)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatTransferAmountInput(fundTransferAmount)}
                        onChange={(e) => setFundTransferAmount(formatTransferAmountInput(e.target.value))}
                        placeholder="Nhập số tiền..."
                        className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#002060]"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">Ngày chuyển khoản</label>
                      <input
                        type="date"
                        value={fundTransferDate}
                        onChange={(e) => setFundTransferDate(e.target.value)}
                        className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-[#002060]"
                      />
                    </div>
                    {Number(String(fundTransferAmount).replace(/\D/g, '')) > 0 && (
                      <div className="col-span-2 text-[11px] text-slate-500 italic">
                        Bằng chữ:{' '}
                        <span className="font-medium text-slate-700">
                          {numberToVietnameseWords(fundTransferAmount)}
                        </span>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Đính kèm Ủy nhiệm chi (UNC)</label>
                    <div className="space-y-1.5">
                      <label className="px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer inline-flex items-center gap-1">
                        <span className="material-symbols-outlined text-[15px]">upload_file</span>
                        <span>{fundUploadingUnc ? 'Đang tải lên...' : 'Chọn ảnh / PDF UNC (nhiều file)'}</span>
                        <input
                          type="file"
                          multiple
                          accept="image/*,.pdf"
                          className="hidden"
                          disabled={fundUploadingUnc}
                          onChange={handleUploadUncFiles}
                        />
                      </label>
                      {fundTransferDocs.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {fundTransferDocs.map((doc, idx) => (
                            <div key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-700 font-semibold">
                              <button
                                type="button"
                                onClick={() => setPreviewUncDoc(doc)}
                                className="hover:underline truncate max-w-[160px] cursor-pointer"
                                title="Nhấn để xem file"
                              >
                                {doc.name}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = fundTransferDocs.filter((_, i) => i !== idx);
                                  setFundTransferDocs(next);
                                  setFundTransferDocUrl(next.map((d) => d.url).join(','));
                                }}
                                className="text-emerald-600 hover:text-rose-600 cursor-pointer"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Ghi chú / Lý do (bắt buộc nếu Từ chối hoặc Thắc mắc)</label>
                <textarea
                  value={fundApproveNote}
                  onChange={(e) => { setFundApproveNote(e.target.value); if (fundFormError) setFundFormError(''); }}
                  rows={2}
                  placeholder="Nhập ghi chú, thắc mắc hoặc lý do từ chối..."
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#002060]"
                />
              </div>
              {fundFormError && (
                <div className="px-2.5 py-1.5 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[14px]">error</span>
                  <span>{fundFormError}</span>
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setDetailFundItem(null);
                    setFundApproveNote('');
                    setFundActionMenuOpen(false);
                    setStandaloneFundOnly(false);
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Đóng
                </button>
                <div className="relative inline-flex rounded shadow-xs">
                  <button
                    type="button"
                    disabled={processingId === detailFundItem?.id}
                    onClick={async () => {
                      if (!detailFundItem) return;
                      if (fundActionType === 'QUESTION') {
                        if (!fundApproveNote.trim()) {
                          setFundFormError('Vui lòng nhập nội dung thắc mắc vào ô Ghi chú / Lý do.');
                          return;
                        }
                        const fr = detailFundItem.raw;
                        const creatorId = fr?.creatorId || fr?.requesterId;
                        if (creatorId) {
                          try {
                            await api.notifications.create({
                              userId: creatorId,
                              title: 'Thắc mắc yêu cầu cấp quỹ',
                              message: `${user?.name || user?.username || 'Người duyệt'} có thắc mắc về yêu cầu cấp quỹ ${Number(fr?.amount || 0).toLocaleString('vi-VN')} đ: ${fundApproveNote.trim()}`,
                              type: 'warning',
                              link: `/projects/${fr?.projectCode || 'all'}/cost-plan?tab=EXPENSE`,
                              projectCode: fr?.projectCode,
                            } as any);
                          } catch {}
                        }
                      } else if (fundActionType === 'REJECT') {
                        if (!fundApproveNote.trim()) {
                          setFundFormError('Vui lòng nhập lý do từ chối vào ô Ghi chú / Lý do.');
                          return;
                        }
                        await handleAction(detailFundItem, false);
                      } else {
                        if (detailFundItem.statusLabel === 'Chờ duyệt' && !fundAccountantId) {
                          setFundFormError('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi phê duyệt.');
                          return;
                        }
                        if (detailFundItem.statusLabel === 'Chờ chuyển khoản') {
                          if (!fundTransferDocUrl) {
                            setFundFormError('Vui lòng tải lên chứng từ Ủy nhiệm chi (UNC) / Bill chuyển tiền.');
                            return;
                          }
                          await handleAction(detailFundItem, true);
                          setDetailFundItem(null);
                          setFundApproveNote('');
                          setFundActionMenuOpen(false);
                          setStandaloneFundOnly(false);
                          onClose();
                          return;
                        }
                        const sigType =
                          detailFundItem.statusLabel === 'Chờ kiểm tra'
                            ? 'CHECK'
                            : detailFundItem.statusLabel === 'Chờ xác nhận nhận tiền'
                            ? 'RECEIVE'
                            : 'APPROVE';
                        setFundSigAction(sigType);
                        return;
                      }
                      setDetailFundItem(null);
                      setFundApproveNote('');
                      setFundActionMenuOpen(false);
                      setStandaloneFundOnly(false);
                      onClose();
                    }}
                    className={`px-3 py-1.5 rounded-l text-white text-xs font-bold disabled:opacity-50 cursor-pointer ${
                      fundActionType === 'REJECT'
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : fundActionType === 'QUESTION'
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-[#002060] hover:bg-blue-900'
                    }`}
                  >
                    {fundActionType === 'QUESTION'
                      ? 'Thắc mắc'
                      : fundActionType === 'REJECT'
                      ? 'Từ chối'
                      : detailFundItem.statusLabel === 'Chờ kiểm tra'
                      ? 'Xác nhận kiểm tra'
                      : detailFundItem.statusLabel === 'Chờ chuyển khoản'
                      ? 'Xác nhận cấp tiền'
                      : detailFundItem.statusLabel === 'Chờ xác nhận nhận tiền'
                      ? 'Xác nhận đã nhận tiền'
                      : 'Xác nhận duyệt'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFundActionMenuOpen((v) => !v)}
                    className={`px-1.5 py-1.5 rounded-r border-l border-white/25 text-white flex items-center justify-center cursor-pointer ${
                      fundActionType === 'REJECT'
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : fundActionType === 'QUESTION'
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-[#002060] hover:bg-blue-900'
                    }`}
                    title="Chọn hành động khác"
                  >
                    <span className="material-symbols-outlined text-[15px]">expand_more</span>
                  </button>
                  {fundActionMenuOpen && (
                    <div className="absolute right-0 bottom-full mb-1 w-44 rounded-lg border border-slate-200 shadow-md bg-white py-1 z-50 text-xs">
                      <button
                        type="button"
                        onClick={() => { setFundActionType('APPROVE'); setFundActionMenuOpen(false); }}
                        className={`w-full text-left px-3 py-1.5 hover:bg-slate-50 font-semibold ${fundActionType === 'APPROVE' ? 'text-[#002060] bg-blue-50/50' : 'text-slate-700'}`}
                      >
                        {detailFundItem.statusLabel === 'Chờ kiểm tra'
                          ? 'Xác nhận kiểm tra'
                          : detailFundItem.statusLabel === 'Chờ chuyển khoản'
                          ? 'Xác nhận cấp tiền'
                          : 'Xác nhận duyệt'}
                      </button>
                      <button
                        type="button"
                        onClick={() => { setFundActionType('QUESTION'); setFundActionMenuOpen(false); }}
                        className={`w-full text-left px-3 py-1.5 hover:bg-amber-50 font-semibold ${fundActionType === 'QUESTION' ? 'text-amber-700 bg-amber-50/50' : 'text-slate-700'}`}
                      >
                        Thắc mắc
                      </button>
                      <button
                        type="button"
                        onClick={() => { setFundActionType('REJECT'); setFundActionMenuOpen(false); }}
                        className={`w-full text-left px-3 py-1.5 hover:bg-rose-50 font-semibold ${fundActionType === 'REJECT' ? 'text-rose-700 bg-rose-50/50' : 'text-slate-700'}`}
                      >
                        Từ chối
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex justify-end items-center gap-2 pt-2">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setFundExportMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#002060] hover:bg-[#00184a] text-white text-xs font-semibold cursor-pointer"
                >
                  <span>Thao tác</span>
                  <span className="material-symbols-outlined text-[15px]">expand_more</span>
                </button>
                {fundExportMenuOpen && (
                  <div className="absolute right-0 bottom-full mb-1 w-48 bg-white border border-slate-200 rounded-lg shadow-md py-1 z-50">
                    {fr.status === 'PENDING_CHECK' && user?.id && fr.checkerId === user.id && (
                      <>
                        <button
                          type="button"
                          disabled={processingId === detailFundItem.id}
                          onClick={() => { setFundExportMenuOpen(false); setFundSigAction('CHECK'); }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[16px]">check_circle</span>
                          <span>Xác nhận kiểm tra</span>
                        </button>
                        <button
                          type="button"
                          disabled={processingId === detailFundItem.id}
                          onClick={async () => {
                            setFundExportMenuOpen(false);
                            await handleAction(detailFundItem, false, fundApproveNote);
                            setDetailFundItem(null);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[16px]">cancel</span>
                          <span>Từ chối</span>
                        </button>
                        <div className="my-1 border-t border-slate-100" />
                      </>
                    )}
                    {fr.status === 'CHECKED_WAITING_APPROVAL' && user?.id && (fr.approverId || fr.reviewerId) === user.id && (
                      <>
                        <button
                          type="button"
                          disabled={processingId === detailFundItem.id}
                          onClick={() => {
                            setFundExportMenuOpen(false);
                            setFundSigAction('APPROVE');
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 cursor-pointer disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[16px]">verified</span>
                          <span>Duyệt cấp quỹ</span>
                        </button>
                        <button
                          type="button"
                          disabled={processingId === detailFundItem.id}
                          onClick={async () => {
                            setFundExportMenuOpen(false);
                            await handleAction(detailFundItem, false, fundApproveNote);
                            setDetailFundItem(null);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[16px]">cancel</span>
                          <span>Từ chối</span>
                        </button>
                        <div className="my-1 border-t border-slate-100" />
                      </>
                    )}
                    {(fr.status === 'APPROVED_WAITING_ACCOUNTING' || fr.status === 'APPROVED_WAITING_TRANSFER' || fr.status === 'ACCOUNTING_PROCESSING') && user?.id && fr.accountantId === user.id && (
                      <>
                        <button
                          type="button"
                          disabled={processingId === detailFundItem.id}
                          onClick={() => { setFundExportMenuOpen(false); setFundSigAction('TRANSFER'); }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-[#002060] hover:bg-blue-50 cursor-pointer disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[16px]">payments</span>
                          <span>Xác nhận cấp tiền</span>
                        </button>
                        <button
                          type="button"
                          disabled={processingId === detailFundItem.id}
                          onClick={async () => {
                            setFundExportMenuOpen(false);
                            await handleAction(detailFundItem, false, fundApproveNote);
                            setDetailFundItem(null);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[16px]">cancel</span>
                          <span>Từ chối</span>
                        </button>
                        <div className="my-1 border-t border-slate-100" />
                      </>
                    )}
                    {fr.status === 'TRANSFERRED_WAITING_CONFIRMATION' && user?.id && (fr.creatorId || fr.requesterId) === user.id && (
                      <>
                        <button
                          type="button"
                          disabled={processingId === detailFundItem.id}
                          onClick={() => { setFundExportMenuOpen(false); setFundSigAction('RECEIVE'); }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 cursor-pointer disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[16px]">task_alt</span>
                          <span>Xác nhận đã nhận tiền</span>
                        </button>
                        <div className="my-1 border-t border-slate-100" />
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setFundExportMenuOpen(false);
                        const el = document.getElementById('fund-request-print-sheet');
                        if (!el) return;
                        const iframe = document.createElement('iframe');
                        iframe.style.position = 'fixed';
                        iframe.style.right = '0';
                        iframe.style.bottom = '0';
                        iframe.style.width = '0';
                        iframe.style.height = '0';
                        iframe.style.border = '0';
                        document.body.appendChild(iframe);
                        const doc = iframe.contentWindow?.document;
                        if (doc) {
                          doc.open();
                          doc.write(`<html><head><title>Phiếu Yêu Cầu Cấp Quỹ - ${slipCode}</title><style>body{font-family:"Times New Roman",Times,serif;padding:24px;color:#0f172a}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:6px 10px;font-size:12px}th{background:#002060;color:#fff}img{max-height:48px}</style></head><body>${el.innerHTML}</body></html>`);
                          doc.close();
                          setTimeout(() => {
                            iframe.contentWindow?.focus();
                            iframe.contentWindow?.print();
                            setTimeout(() => document.body.removeChild(iframe), 1000);
                          }, 250);
                        }
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px] text-rose-600">picture_as_pdf</span>
                      <span>Xuất PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFundExportMenuOpen(false);
                        const rows = [
                          ['PHIẾU YÊU CẦU CẤP QUỸ', slipCode],
                          ['Ngày lập', dateStr],
                          ['Người đề xuất', fr.creatorName || fr.requesterName || detailFundItem.requester],
                          ['Dự án', fr.projectName || detailFundItem.project],
                          ['Mã dự án', fr.projectCode || '-'],
                          ['Mục đích sử dụng', fr.purpose || fr.note || detailFundItem.title],
                          ['Số tiền yêu cầu', String(Number(fr.amount) || 0)],
                          ['Số tiền thực chuyển', String(Number(fr.transferAmount || fr.transfer_amount || (stepIdx >= 4 ? fr.amount : 0)) || 0)],
                          ['Trạng thái', detailFundItem.statusLabel],
                        ];
                        const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
                        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `PhieuCapQuy_${slipCode}.csv`;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px] text-emerald-600">table_view</span>
                      <span>Xuất Excel</span>
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailFundItem(null);
                  setFundApproveNote('');
                  setStandaloneFundOnly(false);
                  onClose();
                }}
                className="px-3 py-1.5 rounded border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Đóng
              </button>
            </div>
          )}
        </div>
        {previewUncDoc && (
          <Modal
            isOpen={!!previewUncDoc}
            onClose={() => setPreviewUncDoc(null)}
            title={previewUncDoc.name || 'Xem chứng từ UNC'}
            size="xl"
            zIndexClass="z-[10060]"
            icon="description"
          >
            <div className="w-full max-h-[75vh] overflow-auto flex items-center justify-center bg-slate-100 rounded border border-slate-200 p-2">
              {previewUncDoc.url.toLowerCase().includes('.pdf') || previewUncDoc.url.startsWith('data:application/pdf') ? (
                <iframe src={previewUncDoc.url} className="w-full h-[70vh] rounded bg-white" title={previewUncDoc.name} />
              ) : (
                <img src={previewUncDoc.url} alt={previewUncDoc.name} className="max-w-full max-h-[70vh] object-contain rounded" />
              )}
            </div>
      </Modal>
        )}
        {fundSigAction && (
          <Modal
            isOpen={!!fundSigAction}
            onClose={() => setFundSigAction(null)}
            title={
              fundSigAction === 'CHECK'
                ? 'Ký xác nhận - Người kiểm tra'
                : fundSigAction === 'APPROVE'
                ? 'Ký xác nhận - Giám đốc / Người duyệt'
                : fundSigAction === 'TRANSFER'
                ? 'Ký xác nhận - Kế toán'
                : 'Ký xác nhận - Người nhận tiền'
            }
            size="sm"
            zIndexClass="z-[10070]"
          >
            <div className="space-y-3">
              {fundSigAction === 'APPROVE' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kế toán xử lý chuyển khoản <span className="text-rose-600">*</span>
                  </label>
                  <CustomSelect
                    value={fundAccountantId || detailFundItem?.raw?.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-[13px] font-medium text-slate-900 bg-white focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                  >
                    <option value="">-- Chọn kế toán --</option>
                    {(initialEngineers.length > 0 ? initialEngineers : (useRealtimeStore.getState().engineers || []))
                      .filter((eng: any) => {
                        const dept = String(eng.department || eng.departmentName || '').toLowerCase();
                        const role = String(eng.role || '').toLowerCase();
                        const title = String(eng.title || '').toLowerCase();
                        return dept.includes('kế toán') || role.includes('kế toán') || title.includes('kế toán') || role === 'accountant';
                      })
                      .map((eng: any) => (
                        <option key={eng.id} value={eng.id}>
                          {eng.name} ({eng.title || eng.role || 'Kế toán'})
                        </option>
                      ))}
                  </CustomSelect>
                </div>
              )}
              <div className="text-xs text-slate-500">Dùng chuột hoặc ngón tay vẽ chữ ký vào khung bên dưới:</div>
              <canvas
                ref={fundSigCanvasRef}
                width={380}
                height={160}
                className="w-full h-40 border border-dashed border-slate-300 rounded bg-white cursor-crosshair touch-none"
                onPointerDown={(e) => {
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.strokeStyle = '#002060';
                  ctx.lineWidth = 2.2;
                  ctx.lineCap = 'round';
                  ctx.beginPath();
                  ctx.moveTo(x, y);
                  fundSigDrawingRef.current = true;
                }}
                onPointerMove={(e) => {
                  if (!fundSigDrawingRef.current) return;
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.lineTo(x, y);
                  ctx.stroke();
                }}
                onPointerUp={() => { fundSigDrawingRef.current = false; }}
                onPointerLeave={() => { fundSigDrawingRef.current = false; }}
              />
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const canvas = fundSigCanvasRef.current;
                    if (!canvas) return;
                    const ctx = canvas.getContext('2d');
                    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                  }}
                  className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Vẽ lại
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFundSigAction(null)}
                    className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={processingId === detailFundItem?.id}
                    onClick={async () => {
                      if (!detailFundItem) return;
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !detailFundItem?.raw?.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      const curAction = fundSigAction;
                      setFundSigAction(null);
                      await handleAction(detailFundItem, true, undefined, curAction ? { action: curAction, dataUrl: sigDataUrl } : undefined);
                      setDetailFundItem(null);
                    }}
                    className="px-4 py-1.5 rounded bg-[#002060] hover:bg-[#00184a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Xác nhận ký
                  </button>
                </div>
              </div>
            </div>
          </Modal>
        )}
        {(processingId || fundUploadingUnc) &&
          createPortal(
            <div className="fixed inset-0 z-[99999] bg-slate-900/45 flex items-center justify-center p-4">
              <div className="bg-white rounded-xl shadow-lg border border-slate-200 p-6 max-w-xs w-full text-center space-y-3">
                <div className="w-11 h-11 mx-auto rounded-full bg-blue-50 flex items-center justify-center">
                  <div className="w-6 h-6 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
                </div>
                <div className="text-sm font-bold text-slate-800">
                  {fundUploadingUnc ? 'Đang tải lên tệp đính kèm' : 'Đang xử lý xác nhận'}
                </div>
                <div className="text-xs text-slate-500">
                  {fundUploadingUnc
                    ? 'Vui lòng đợi trong giây lát, hệ thống đang nén và tải lên Ủy nhiệm chi...'
                    : 'Vui lòng đợi trong giây lát, hệ thống đang lưu chữ ký và trạng thái...'}
                </div>
              </div>
            </div>,
            document.body
          )}
      </Modal>
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Trung tâm Phê duyệt"
      size="2xl"
      noPadding
      mobileSheet
      zIndexClass="z-[10050]"
      headerContent={
        <div className="hidden md:flex items-center justify-between gap-2 flex-1 min-w-0 ml-4">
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
                    { value: 'ASSET', label: 'Cấp phát tài sản' },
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
              dateRange={{
                label: 'Khoảng ngày',
                fromDate,
                toDate,
                onFromChange: setFromDate,
                onToChange: setToDate,
              }}
              onResetFilters={() => {
                setSearchQuery('');
                setCategory('ALL');
                setProjectFilter('ALL');
                setRequesterFilter('ALL');
                setStatusFilter('ALL');
                setFromDate('');
                setToDate('');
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
        {/* Mobile: Tab chuyển Cần duyệt / Đã xử lý */}
        <div className="md:hidden px-3 pt-2 bg-white border-b border-slate-200 grid grid-cols-2 gap-1.5 pb-2">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`h-8 rounded-md text-xs font-bold border transition-colors ${
              activeTab === 'pending'
                ? 'bg-[#002060] text-white border-[#002060]'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            Cần duyệt ({pendingItems.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('done')}
            className={`h-8 rounded-md text-xs font-bold border transition-colors ${
              activeTab === 'done'
                ? 'bg-[#002060] text-white border-[#002060]'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            Đã xử lý ({doneItems.length})
          </button>
        </div>
        {activeTab === 'pending' && (queueCounts.check > 0 || queueCounts.approve > 0 || queueCounts.order > 0 || queueCounts.receive > 0 || queueCounts.reconcile > 0) && (
          <>
          {/* Mobile: CustomSelect chọn hàng đợi (0 cuộn ngang) */}
          <div className="md:hidden px-3 py-2 bg-white border-b border-slate-200">
            <CustomSelect
              value={queueFilter}
              onChange={(e) => setQueueFilter(e.target.value as any)}
              className="w-full text-xs font-bold text-[#002060]"
            >
              <option value="ALL">Tất cả ({pendingItems.length})</option>
              {([
                ['check', 'Kiểm tra', queueCounts.check],
                ['approve', 'Phê duyệt', queueCounts.approve],
                ['order', 'Đặt hàng', queueCounts.order],
                ['receive', 'Nhận hàng', queueCounts.receive],
                ['reconcile', 'Đối soát', queueCounts.reconcile],
              ] as const)
                .filter(([, , cnt]) => cnt > 0)
                .map(([key, label, cnt]) => (
                  <option key={key} value={key}>
                    {label} ({cnt})
                  </option>
                ))}
            </CustomSelect>
          </div>

          {/* Desktop: Tab bar phẳng (0 cuộn ngang) */}
          <div className="hidden md:flex px-3 bg-white border-b border-slate-200 flex-wrap items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => setQueueFilter('ALL')}
              className={`py-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                queueFilter === 'ALL'
                  ? 'border-[#002060] text-[#002060] font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
              }`}
            >
              Tất cả ({pendingItems.length})
            </button>
            {([
              ['check', 'Kiểm tra', queueCounts.check],
              ['approve', 'Phê duyệt', queueCounts.approve],
              ['order', 'Đặt hàng', queueCounts.order],
              ['receive', 'Nhận hàng', queueCounts.receive],
              ['reconcile', 'Đối soát', queueCounts.reconcile],
            ] as const)
              .filter(([, , cnt]) => cnt > 0)
              .map(([key, label, cnt]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQueueFilter(key)}
                  className={`py-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    queueFilter === key
                      ? 'border-[#002060] text-[#002060] font-bold'
                      : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
                  }`}
                >
                  {label} ({cnt})
                </button>
              ))}
          </div>
          </>
        )}
        {/* BẢNG DANH SÁCH (DESKTOP) */}
        <div className="hidden md:block border-b border-slate-200 overflow-x-auto max-h-[65vh] min-h-[360px]">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 sticky top-0">
              <tr>
                <th className="px-2.5 py-2 w-10 text-center">STT</th>
                <th className="px-2.5 py-2 w-24">Mã phiếu</th>
                <th className="px-2.5 py-2 w-20">Loại</th>
                <th className="px-2.5 py-2">Nội dung</th>
                <th className="px-2.5 py-2 w-36">Dự án / Bộ phận</th>
                <th className="px-2.5 py-2 w-28">Người tạo</th>
                <th className="px-2.5 py-2 w-24 text-center">Hạn / Ngày</th>
                <th className="px-2.5 py-2 w-32 text-center">Trạng thái</th>
                {activeTab === 'pending' && <th className="px-2.5 py-2 w-32 text-center">Người cập nhật</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading && displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-500">Đang tải danh sách cần duyệt...</td>
                </tr>
              ) : displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-500 italic">
                    {activeTab === 'pending' ? 'Không có yêu cầu nào đang chờ bạn duyệt.' : 'Chưa có lịch sử xử lý.'}
                  </td>
                </tr>
              ) : (
                displayedItems.map((item, idx) => (
                  <tr
                    key={item.id}
                    onClick={() => {
                      if (item.category === 'FUND') {
                        setSharedFundReq(item.raw);
                      } else if (item.category === 'PAYMENT') {
                        setDetailPaymentItem(item);
                      } else if (item.category === 'PURCHASE') {
                        setDetailPurchaseReq(item.raw);
                      } else if (item.category === 'ADJUSTMENT' || item.category === 'LEAVE') {
                        navigateToAttendanceItem(item);
                      } else if (item.category === 'ASSET') {
                        onClose();
                        window.location.hash = '#/materials?tab=assets';
                      }
                    }}
                    className={`hover:bg-slate-50/70 border-l-[3px] ${
                      item.isOverdueOrError
                        ? 'border-l-rose-600'
                        : item.isUrgent
                        ? 'border-l-amber-500'
                        : 'border-l-transparent'
                    } ${(item.category === 'FUND' || item.category === 'PAYMENT' || item.category === 'PURCHASE' || item.category === 'ADJUSTMENT' || item.category === 'LEAVE' || item.category === 'ASSET') ? 'cursor-pointer' : ''}`}
                  >
                    <td className="px-2.5 py-2 text-center text-slate-500 whitespace-nowrap">{idx + 1}</td>
                    <td className="px-2.5 py-2 font-sans tabular-nums font-bold text-[#002060] whitespace-nowrap">{item.code}</td>
                    <td className="px-2.5 py-2 font-semibold text-slate-700 whitespace-nowrap">
                      <span>{item.categoryLabel}</span>
                      {item.sourceBadge && (
                        <span className="ml-1.5 text-[11px] font-semibold text-slate-500">
                          · {item.sourceBadge}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-slate-800 whitespace-nowrap max-w-[230px] truncate" title={item.title}>{item.title}</td>
                    <td className="px-2 py-2 text-slate-700 whitespace-nowrap max-w-[160px] truncate" title={item.project}>{item.project}</td>
                    <td className="px-2.5 py-2 text-slate-700 font-medium whitespace-nowrap">{item.requester}</td>
                    <td className="px-2.5 py-2 text-center text-slate-500 whitespace-nowrap">
                      {(item.neededDate || item.createdAt) ? new Date(item.neededDate || item.createdAt).toLocaleDateString('vi-VN') : '-'}
                    </td>
                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      <span className={`inline-block whitespace-nowrap px-2 py-0.5 rounded border text-[11px] font-bold ${getApprovalStatusBadgeClass(item.statusLabel, item.isPending)}`}>
                        {item.statusLabel}
                      </span>
                    </td>
                    {activeTab === 'pending' && (
                      <td className="px-2.5 py-2">
                        <div className="relative flex items-center justify-center">
                          {(() => {
                            const hist = Array.isArray(item.raw?.history) ? item.raw.history : [];
                            const last = hist.length > 0 ? hist[hist.length - 1] : null;
                            const actor = last?.actorName || item.raw?.updatedBy || item.requester || '-';
                            const ts = last?.timestamp || item.raw?.updatedAt || item.raw?.createdAt || item.createdAt;
                            const d = ts ? new Date(ts) : null;
                            const timeStr = d && !Number.isNaN(d.getTime())
                              ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
                              : (item.createdAt || '-');
                            return (
                              <div className="flex flex-col items-center justify-center leading-tight">
                                <span className="text-[11px] font-bold text-slate-800">{actor}</span>
                                <span className="text-[11px] font-sans text-slate-500 tabular-nums">{timeStr}</span>
                              </div>
                            );
                          })()}
                          {false && openActionRowId === item.id && actionMenuPos && createPortal(
                            <>
                              <div
                                className="fixed inset-0 z-[9998]"
                                onClick={() => setOpenActionRowId(null)}
                              />
                              <div
                                style={{
                                  position: 'fixed',
                                  top: actionMenuPos?.top,
                                  left: actionMenuPos?.left,
                                  transform: actionMenuPos?.openUp ? 'translateY(-100%)' : undefined,
                                }}
                                className="w-40 bg-white rounded-md border border-slate-200 py-1 z-[9999] text-left"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionRowId(null);
                                    if (item.category === 'PURCHASE') {
                                      setDetailPurchaseReq(item.raw);
                                    } else if (item.category === 'FUND') {
                                      setDetailFundItem({ ...item, canAct: true } as any);
                                      setStandaloneFundOnly(true);
                                      setFundApproveNote('');
                                    } else if (item.category === 'ADJUSTMENT' || item.category === 'LEAVE') {
                                      navigateToAttendanceItem(item);
                                    } else if (item.category === 'ASSET') {
                                      onClose();
                                      window.location.hash = '#/materials?tab=assets';
                                    } else {
                                      handleAction(item, true);
                                    }
                                  }}
                                  className="w-full px-3 py-1.5 text-[11px] font-semibold text-[#002060] hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">{(item.category === 'ADJUSTMENT' || item.category === 'LEAVE' || item.category === 'ASSET') ? 'open_in_new' : 'check'}</span>
                                  <span>
                                    {item.category === 'PURCHASE'
                                      ? 'Kiểm tra chi tiết'
                                      : item.category === 'ADJUSTMENT'
                                      ? 'Đi tới tab Bù công'
                                      : item.category === 'LEAVE'
                                      ? 'Đi tới tab Xin nghỉ'
                                      : item.category === 'ASSET'
                                      ? 'Đi tới Cấp phát tài sản'
                                      : item.statusLabel === 'Chờ kiểm tra'
                                      ? 'Xác nhận kiểm tra'
                                      : item.statusLabel === 'Chờ chuyển khoản'
                                      ? 'Xác nhận CK'
                                      : item.statusLabel === 'Chờ xác nhận nhận tiền'
                                      ? 'Xác nhận đã nhận tiền'
                                      : 'Duyệt'}
                                  </span>
                                </button>
                                {item.category !== 'ADJUSTMENT' && item.category !== 'LEAVE' && item.category !== 'ASSET' && (
                                  <>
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
                                  </>
                                )}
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

        {/* DANH SÁCH THẺ DI ĐỘNG (MOBILE CARDS - 3 tầng chuẩn ERP) */}
        <div className="md:hidden flex-1 overflow-y-auto w-full bg-white divide-y divide-slate-200 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] custom-scrollbar">
          {loading && displayedItems.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-xs">Đang tải danh sách cần duyệt...</div>
          ) : displayedItems.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-500 text-xs bg-white border-b border-slate-200">
              <span className="material-symbols-outlined text-4xl text-slate-300 block mb-1">verified_user</span>
              <span>{activeTab === 'pending' ? 'Không có yêu cầu nào đang chờ bạn duyệt.' : 'Chưa có lịch sử xử lý.'}</span>
            </div>
          ) : (
            displayedItems.map((item) => {
              const rawAmt = Number((item as any).amount ?? item.raw?.amount ?? item.raw?.totalAmount ?? 0);
              return (
              <div key={item.id} className="w-full px-3.5 py-3 bg-white active:bg-slate-50 transition-colors relative">
                {/* Dòng 1: [Mã phiếu] [Loại] · Số tiền đậm bên phải */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span className="font-sans tabular-nums text-xs font-bold text-[#002060] shrink-0">{item.code}</span>
                    <span className="text-[11px] font-semibold text-slate-600 shrink-0">
                      · {item.categoryLabel}
                    </span>
                    {item.sourceBadge && (
                      <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                        · {item.sourceBadge}
                      </span>
                    )}
                  </div>
                  {rawAmt > 0 ? (
                    <span className="font-sans text-xs font-extrabold text-slate-900 tabular-nums shrink-0">
                      {rawAmt.toLocaleString('vi-VN')} đ
                    </span>
                  ) : (
                    <span className={`px-1.5 py-0.5 rounded-sm text-[11px] font-bold border shrink-0 ${getApprovalStatusBadgeClass(item.statusLabel, item.isPending)}`}>
                      {item.statusLabel}
                    </span>
                  )}
                </div>

                {/* Dòng 2: Nội dung ngắn gọn + Badge trạng thái */}
                <div className="flex items-start justify-between gap-2 mt-1.5">
                  <h4 className="text-[13px] font-bold text-slate-900 leading-snug line-clamp-2 flex-1">
                    {item.title}
                  </h4>
                  {rawAmt > 0 && (
                    <span className={`px-1.5 py-0.5 rounded-sm text-[11px] font-bold border shrink-0 mt-0.5 ${getApprovalStatusBadgeClass(item.statusLabel, item.isPending)}`}>
                      {item.statusLabel}
                    </span>
                  )}
                </div>

                {/* Dòng 3: Dự án · Người gửi · Ngày (1 dòng gọn) */}
                <div className="mt-1.5 text-[11px] text-slate-600 truncate">
                  <span>{item.project}</span>
                  <span> · {item.requester}</span>
                  {item.neededDate && <span className="font-sans tabular-nums text-[11px] text-slate-500"> · {item.neededDate}</span>}
                </div>

                {/* Cụm nút hành động 2x2 cân đối (không rớt nút lẻ) */}
                {(() => {
                  const detailBtn = (
                    <button
                      type="button"
                      onClick={() => {
                        if (item.category === 'PURCHASE') {
                          const matchReq = purchaseRequests.find((r) => r.id === item.raw?.id || r.code === item.code);
                          if (matchReq) setDetailPurchaseReq(matchReq);
                        } else if (item.category === 'FUND') {
                          const matchFund = fundRequests.find((r) => r.id === item.raw?.id || r.code === item.code);
                          if (matchFund) setSharedFundReq(matchFund);
                        } else if (item.category === 'PAYMENT') {
                          setDetailPaymentItem(item);
                        } else if (item.category === 'LEAVE' || item.category === 'ADJUSTMENT') {
                          navigateToAttendanceItem(item);
                        } else if (item.category === 'ASSET') {
                          onClose();
                          navigate('/settings?tab=domain&domainTab=assets');
                        }
                      }}
                      className="h-9 w-full px-3 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                    >
                      <span className="material-symbols-outlined text-sm">
                        {(item.category === 'ADJUSTMENT' || item.category === 'LEAVE' || item.category === 'ASSET') ? 'open_in_new' : 'visibility'}
                      </span>
                      <span>
                        {(item.category === 'ADJUSTMENT' || item.category === 'LEAVE' || item.category === 'ASSET') ? 'Đi tới mục' : 'Chi tiết'}
                      </span>
                    </button>
                  );

                  const isPendingAction = activeTab === 'pending' && item.category !== 'ADJUSTMENT' && item.category !== 'LEAVE' && item.category !== 'ASSET';
                  if (!isPendingAction) {
                    return <div className="mt-2.5">{detailBtn}</div>;
                  }

                  if (item.category === 'PURCHASE') {
                    const pr = item.raw;
                    const st = String(pr?.status || '');
                    let primaryLabel = 'Kiểm tra';
                    let primaryCls = 'bg-emerald-600 hover:bg-emerald-700';
                    let primaryIcon = 'fact_check';
                    if (st === 'APPROVED') {
                      primaryLabel = 'Đặt hàng';
                      primaryCls = 'bg-indigo-600 hover:bg-indigo-700';
                      primaryIcon = 'shopping_cart';
                    } else if (st === 'ORDERED' || st === 'PARTIAL_RECEIVED') {
                      const readyToReceive = canReceivePurchase(pr, user);
                      primaryLabel = readyToReceive
                        ? 'Nhận hàng'
                        : pr.paymentStatus === 'PENDING_ACCOUNTANT'
                        ? 'Chờ KT chi tiền'
                        : 'Thanh toán';
                      primaryCls = readyToReceive ? 'bg-teal-600 hover:bg-teal-700' : 'bg-emerald-600 hover:bg-emerald-700';
                      primaryIcon = readyToReceive ? 'inventory' : 'payments';
                    } else if (
                      st === 'RECEIVED' ||
                      st === 'COMPLETED' ||
                      String(item.statusLabel || '').toLowerCase().includes('đã nhận đủ') ||
                      String(item.statusLabel || '').toLowerCase().includes('đối soát')
                    ) {
                      primaryLabel = 'Đối soát';
                      primaryCls = 'bg-blue-600 hover:bg-blue-700';
                      primaryIcon = 'fact_check';
                    }
                    return (
                      <div className="grid grid-cols-2 gap-2 mt-2.5">
                        {detailBtn}
                        <button
                          type="button"
                          onClick={() => setDetailPurchaseReq(pr)}
                          className={`h-9 w-full px-3 rounded-md text-white text-xs font-bold inline-flex items-center justify-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs ${primaryCls}`}
                        >
                          <span className="material-symbols-outlined text-sm">{primaryIcon}</span>
                          <span>{primaryLabel}</span>
                        </button>
                      </div>
                    );
                  }

                  const stLower = String(item.statusLabel || '').toLowerCase();
                  const actionLabel =
                    stLower.includes('kiểm tra')
                      ? 'Xác nhận KT'
                      : stLower.includes('chuyển khoản')
                        ? 'Xác nhận CK'
                        : stLower.includes('nhận tiền')
                          ? 'Đã nhận tiền'
                          : stLower.includes('nhận hàng')
                            ? 'Nhận hàng'
                            : stLower.includes('đối soát')
                              ? 'Đối soát'
                              : 'Phê duyệt';

                  return (
                    <div className="space-y-1.5 mt-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        {detailBtn}
                        <button
                          type="button"
                          disabled={processingId === item.id}
                          onClick={() => handleAction(item, true)}
                          className="h-9 w-full px-3 rounded-md bg-[#002060] text-white text-xs font-bold inline-flex items-center justify-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-sm">check</span>
                          <span>{actionLabel}</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setQuestionModalItem(item);
                            setQuestionNote('');
                          }}
                          className="h-9 w-full px-2.5 rounded-md border border-amber-200 bg-amber-50 text-amber-800 text-xs font-semibold inline-flex items-center justify-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">help_outline</span>
                          <span>Thắc mắc</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectModalItem(item);
                            setRejectReason('');
                          }}
                          className="h-9 w-full px-2.5 rounded-md border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">close</span>
                          <span>Từ chối</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
              );
            })
          )}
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
      {sharedFundReq && (
        <FundRequestDetailModal
          isOpen={!!sharedFundReq}
          onClose={() => setSharedFundReq(null)}
          request={sharedFundReq}
          currentUser={user}
          accountantOptions={effectiveFundUsers.map((u: any) => ({ id: u.id, name: u.name || u.username, title: u.title || u.role }))}
          onUpdated={(updated) => {
            setFundRequests((prev) => mergeFundRequestIfNewer(prev, updated));
            setSharedFundReq(updated);
          }}
          onOpenProject={(projCode) => {
            const srcType = sharedFundReq?.sourceType;
            setSharedFundReq(null);
            onClose();
            if (srcType === 'PAYROLL') {
              window.location.hash = '#/attendance?tab=payroll';
            } else if (srcType === 'OFFICE' || projCode === 'OFFICE' || projCode === 'COMPANY') {
              window.location.hash = '#/office-costs?tab=requests';
            } else {
              window.location.hash = `#/projects/${projCode}/cost-plan?tab=EXPENSE`;
            }
          }}
        />
      )}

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
      {detailFundItem && (
        <Modal
          isOpen={!!detailFundItem}
          onClose={() => {
            setDetailFundItem(null);
            if (standaloneFundOnly) {
              setStandaloneFundOnly(false);
              onClose();
            }
          }}
          title={
            detailFundItem.statusLabel === 'Chờ kiểm tra'
              ? 'Xác nhận kiểm tra cấp quỹ'
              : detailFundItem.statusLabel === 'Chờ chuyển khoản'
              ? 'Xác nhận chuyển khoản cấp quỹ'
              : 'Duyệt yêu cầu cấp quỹ'
          }
          size="sm"
          zIndexClass="z-[10000]"
          icon="account_balance_wallet"
        >
          <div className="space-y-3 text-xs">
            <div className="bg-slate-50 p-3 rounded border border-slate-200 space-y-1.5">
              <div>
                <span className="text-slate-500">Dự án / Bộ phận: </span>
                <span className="font-bold text-slate-800">{detailFundItem.project}</span>
              </div>
              <div>
                <span className="text-slate-500">Người gửi: </span>
                <span className="font-bold text-slate-800">{detailFundItem.requester}</span>
              </div>
              <div>
                <span className="text-slate-500">Nội dung: </span>
                <span className="font-semibold text-slate-800">{detailFundItem.title}</span>
              </div>
              <div>
                <span className="text-slate-500">Trạng thái: </span>
                <span className="font-bold text-amber-700">{detailFundItem.statusLabel}</span>
              </div>
            </div>
            {detailFundItem.statusLabel === 'Chờ duyệt' && (
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Chọn Kế toán xử lý chuyển khoản <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setFundAccDropdownOpen((v) => !v)}
                    className="w-full h-9 flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 hover:border-slate-300 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 cursor-pointer"
                  >
                    <span className={fundAccountantId ? 'font-semibold text-slate-800' : 'text-slate-500'}>
                      {(() => {
                        const sel = accountantOptionsList.find((u: any) => u.id === fundAccountantId);
                        return sel ? `${sel.name || sel.username}${sel.title ? ` (${sel.title})` : ''}` : '-- Chọn kế toán --';
                      })()}
                    </span>
                    <span className="material-symbols-outlined text-[16px] text-slate-500">
                      {fundAccDropdownOpen ? 'expand_less' : 'expand_more'}
                    </span>
                  </button>
                  {fundAccDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 shadow-md bg-white py-1 z-[10050] text-xs">
                      {accountantOptionsList.length === 0 ? (
                        <div className="px-3 py-2 text-slate-500 italic text-center">Trống</div>
                      ) : (
                        accountantOptionsList.map((u: any) => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setFundAccountantId(u.id);
                              setFundAccDropdownOpen(false);
                              if (fundFormError) setFundFormError('');
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-blue-50/70 transition-colors cursor-pointer ${
                              fundAccountantId === u.id ? 'bg-blue-50 text-[#002060] font-bold' : 'text-slate-700'
                            }`}
                          >
                            {u.name || u.username}{u.title ? ` (${u.title})` : ''}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            {detailFundItem.statusLabel === 'Chờ chuyển khoản' && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Số tiền chuyển khoản (đ)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatTransferAmountInput(fundTransferAmount)}
                      onChange={(e) => setFundTransferAmount(formatTransferAmountInput(e.target.value))}
                      placeholder="Nhập số tiền..."
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#002060]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Ngày chuyển khoản</label>
                    <input
                      type="date"
                      value={fundTransferDate}
                      onChange={(e) => setFundTransferDate(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-[#002060]"
                    />
                  </div>
                  {Number(String(fundTransferAmount).replace(/\D/g, '')) > 0 && (
                    <div className="col-span-2 text-[11px] text-slate-500 italic">
                      Bằng chữ:{' '}
                      <span className="font-medium text-slate-700">
                        {numberToVietnameseWords(fundTransferAmount)}
                      </span>
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Đính kèm Ủy nhiệm chi (UNC)</label>
                  <div className="space-y-1.5">
                    <label className="px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer inline-flex items-center gap-1">
                      <span className="material-symbols-outlined text-[15px]">upload_file</span>
                      <span>{fundUploadingUnc ? 'Đang tải lên...' : 'Chọn ảnh / PDF UNC (nhiều file)'}</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*,.pdf"
                        className="hidden"
                        disabled={fundUploadingUnc}
                        onChange={handleUploadUncFiles}
                      />
                    </label>
                    {fundTransferDocs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {fundTransferDocs.map((doc, idx) => (
                          <div key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-700 font-semibold">
                            <button
                              type="button"
                              onClick={() => setPreviewUncDoc(doc)}
                              className="hover:underline truncate max-w-[160px] cursor-pointer"
                              title="Nhấn để xem file"
                            >
                              {doc.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = fundTransferDocs.filter((_, i) => i !== idx);
                                setFundTransferDocs(next);
                                setFundTransferDocUrl(next.map((d) => d.url).join(','));
                              }}
                              className="text-emerald-600 hover:text-rose-600 cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">Ghi chú duyệt (không bắt buộc)</label>
              <textarea
                value={fundApproveNote}
                onChange={(e) => setFundApproveNote(e.target.value)}
                rows={2}
                placeholder="Nhập ghi chú nếu có..."
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDetailFundItem(null)}
                className="px-3 py-1.5 rounded border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={processingId === detailFundItem.id}
                onClick={async () => {
                  const target = detailFundItem;
                  setDetailFundItem(null);
                  setFundApproveNote('');
                  await handleAction(target, true);
                }}
                className="px-3 py-1.5 rounded bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {detailFundItem.statusLabel === 'Chờ kiểm tra'
                  ? 'Xác nhận kiểm tra'
                  : detailFundItem.statusLabel === 'Chờ chuyển khoản'
                  ? 'Xác nhận CK'
                  : 'Xác nhận duyệt'}
              </button>
            </div>
          </div>
          {fundSigAction && (
          <Modal
            isOpen={!!fundSigAction}
            onClose={() => setFundSigAction(null)}
            title={
              fundSigAction === 'CHECK'
                ? 'Ký xác nhận - Người kiểm tra'
                : fundSigAction === 'APPROVE'
                ? 'Ký xác nhận - Giám đốc / Người duyệt'
                : fundSigAction === 'TRANSFER'
                ? 'Ký xác nhận - Kế toán'
                : 'Ký xác nhận - Người nhận tiền'
            }
            size="sm"
            zIndexClass="z-[10070]"
          >
            <div className="space-y-3">
              {fundSigAction === 'APPROVE' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kế toán xử lý chuyển khoản <span className="text-rose-600">*</span>
                  </label>
                  <CustomSelect
                    value={fundAccountantId || detailFundItem?.raw?.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-[13px] font-medium text-slate-900 bg-white focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                  >
                    <option value="">-- Chọn kế toán --</option>
                    {(initialEngineers.length > 0 ? initialEngineers : (useRealtimeStore.getState().engineers || []))
                      .filter((eng: any) => {
                        const dept = String(eng.department || eng.departmentName || '').toLowerCase();
                        const role = String(eng.role || '').toLowerCase();
                        const title = String(eng.title || '').toLowerCase();
                        return dept.includes('kế toán') || role.includes('kế toán') || title.includes('kế toán') || role === 'accountant';
                      })
                      .map((eng: any) => (
                        <option key={eng.id} value={eng.id}>
                          {eng.name} ({eng.title || eng.role || 'Kế toán'})
                        </option>
                      ))}
                  </CustomSelect>
                </div>
              )}
              <div className="text-xs text-slate-500">Dùng chuột hoặc ngón tay vẽ chữ ký vào khung bên dưới:</div>
              <canvas
                ref={fundSigCanvasRef}
                width={380}
                height={160}
                className="w-full h-40 border border-dashed border-slate-300 rounded bg-white cursor-crosshair touch-none"
                onPointerDown={(e) => {
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.strokeStyle = '#002060';
                  ctx.lineWidth = 2.2;
                  ctx.lineCap = 'round';
                  ctx.beginPath();
                  ctx.moveTo(x, y);
                  fundSigDrawingRef.current = true;
                }}
                onPointerMove={(e) => {
                  if (!fundSigDrawingRef.current) return;
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.lineTo(x, y);
                  ctx.stroke();
                }}
                onPointerUp={() => { fundSigDrawingRef.current = false; }}
                onPointerLeave={() => { fundSigDrawingRef.current = false; }}
              />
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const canvas = fundSigCanvasRef.current;
                    if (!canvas) return;
                    const ctx = canvas.getContext('2d');
                    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                  }}
                  className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Vẽ lại
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFundSigAction(null)}
                    className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={processingId === detailFundItem?.id}
                    onClick={async () => {
                      if (!detailFundItem) return;
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !detailFundItem?.raw?.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      const curAction = fundSigAction;
                      setFundSigAction(null);
                      await handleAction(detailFundItem, true, undefined, curAction ? { action: curAction, dataUrl: sigDataUrl } : undefined);
                      setDetailFundItem(null);
                    }}
                    className="px-4 py-1.5 rounded bg-[#002060] hover:bg-[#00184a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Xác nhận ký
                  </button>
                </div>
              </div>
            </div>
          </Modal>
        )}
      </Modal>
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
      {sharedFundReq && (
        <FundRequestDetailModal
          isOpen={!!sharedFundReq}
          onClose={() => setSharedFundReq(null)}
          request={sharedFundReq}
          currentUser={user}
          accountantOptions={effectiveFundUsers.map((u: any) => ({ id: u.id, name: u.name || u.username, title: u.title || u.role }))}
          onUpdated={(updated) => {
            setFundRequests((prev) => mergeFundRequestIfNewer(prev, updated));
            setSharedFundReq(updated);
          }}
          onOpenProject={(projCode) => {
            const srcType = sharedFundReq?.sourceType;
            setSharedFundReq(null);
            onClose();
            if (srcType === 'PAYROLL') {
              window.location.hash = '#/attendance?tab=payroll';
            } else if (srcType === 'OFFICE' || projCode === 'OFFICE' || projCode === 'COMPANY') {
              window.location.hash = '#/office-costs?tab=requests';
            } else {
              window.location.hash = `#/projects/${projCode}/cost-plan?tab=EXPENSE`;
            }
          }}
        />
      )}
      {detailFundItem && (
        <Modal
          isOpen={!!detailFundItem}
          onClose={() => {
            setDetailFundItem(null);
            if (standaloneFundOnly) {
              setStandaloneFundOnly(false);
              onClose();
            }
          }}
          title={
            detailFundItem.statusLabel === 'Chờ kiểm tra'
              ? 'Xác nhận kiểm tra cấp quỹ'
              : detailFundItem.statusLabel === 'Chờ chuyển khoản'
              ? 'Xác nhận chuyển khoản cấp quỹ'
              : 'Duyệt yêu cầu cấp quỹ'
          }
          size="sm"
          zIndexClass="z-[10000]"
          icon="account_balance_wallet"
        >
          <div className="space-y-3 text-xs">
            <div className="bg-slate-50 p-3 rounded border border-slate-200 space-y-1.5">
              <div>
                <span className="text-slate-500">Dự án / Bộ phận: </span>
                <span className="font-bold text-slate-800">{detailFundItem.project}</span>
              </div>
              <div>
                <span className="text-slate-500">Người gửi: </span>
                <span className="font-bold text-slate-800">{detailFundItem.requester}</span>
              </div>
              <div>
                <span className="text-slate-500">Nội dung: </span>
                <span className="font-semibold text-slate-800">{detailFundItem.title}</span>
              </div>
              <div>
                <span className="text-slate-500">Trạng thái: </span>
                <span className="font-bold text-amber-700">{detailFundItem.statusLabel}</span>
              </div>
            </div>
            {detailFundItem.statusLabel === 'Chờ duyệt' && (
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Chọn Kế toán xử lý chuyển khoản <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setFundAccDropdownOpen((v) => !v)}
                    className="w-full h-9 flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 hover:border-slate-300 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 cursor-pointer"
                  >
                    <span className={fundAccountantId ? 'font-semibold text-slate-800' : 'text-slate-500'}>
                      {(() => {
                        const sel = accountantOptionsList.find((u: any) => u.id === fundAccountantId);
                        return sel ? `${sel.name || sel.username}${sel.title ? ` (${sel.title})` : ''}` : '-- Chọn kế toán --';
                      })()}
                    </span>
                    <span className="material-symbols-outlined text-[16px] text-slate-500">
                      {fundAccDropdownOpen ? 'expand_less' : 'expand_more'}
                    </span>
                  </button>
                  {fundAccDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 shadow-md bg-white py-1 z-[10050] text-xs">
                      {accountantOptionsList.length === 0 ? (
                        <div className="px-3 py-2 text-slate-500 italic text-center">Trống</div>
                      ) : (
                        accountantOptionsList.map((u: any) => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setFundAccountantId(u.id);
                              setFundAccDropdownOpen(false);
                              if (fundFormError) setFundFormError('');
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-blue-50/70 transition-colors cursor-pointer ${
                              fundAccountantId === u.id ? 'bg-blue-50 text-[#002060] font-bold' : 'text-slate-700'
                            }`}
                          >
                            {u.name || u.username}{u.title ? ` (${u.title})` : ''}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            {detailFundItem.statusLabel === 'Chờ chuyển khoản' && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Số tiền chuyển khoản (đ)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatTransferAmountInput(fundTransferAmount)}
                      onChange={(e) => setFundTransferAmount(formatTransferAmountInput(e.target.value))}
                      placeholder="Nhập số tiền..."
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#002060]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Ngày chuyển khoản</label>
                    <input
                      type="date"
                      value={fundTransferDate}
                      onChange={(e) => setFundTransferDate(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-[#002060]"
                    />
                  </div>
                  {Number(String(fundTransferAmount).replace(/\D/g, '')) > 0 && (
                    <div className="col-span-2 text-[11px] text-slate-500 italic">
                      Bằng chữ:{' '}
                      <span className="font-medium text-slate-700">
                        {numberToVietnameseWords(fundTransferAmount)}
                      </span>
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Đính kèm Ủy nhiệm chi (UNC)</label>
                  <div className="space-y-1.5">
                    <label className="px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer inline-flex items-center gap-1">
                      <span className="material-symbols-outlined text-[15px]">upload_file</span>
                      <span>{fundUploadingUnc ? 'Đang tải lên...' : 'Chọn ảnh / PDF UNC (nhiều file)'}</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*,.pdf"
                        className="hidden"
                        disabled={fundUploadingUnc}
                        onChange={handleUploadUncFiles}
                      />
                    </label>
                    {fundTransferDocs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {fundTransferDocs.map((doc, idx) => (
                          <div key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-700 font-semibold">
                            <button
                              type="button"
                              onClick={() => setPreviewUncDoc(doc)}
                              className="hover:underline truncate max-w-[160px] cursor-pointer"
                              title="Nhấn để xem file"
                            >
                              {doc.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = fundTransferDocs.filter((_, i) => i !== idx);
                                setFundTransferDocs(next);
                                setFundTransferDocUrl(next.map((d) => d.url).join(','));
                              }}
                              className="text-emerald-600 hover:text-rose-600 cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">Ghi chú duyệt (không bắt buộc)</label>
              <textarea
                value={fundApproveNote}
                onChange={(e) => setFundApproveNote(e.target.value)}
                rows={2}
                placeholder="Nhập ghi chú nếu có..."
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDetailFundItem(null)}
                className="px-3 py-1.5 rounded border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={processingId === detailFundItem.id}
                onClick={async () => {
                  const target = detailFundItem;
                  setDetailFundItem(null);
                  setFundApproveNote('');
                  await handleAction(target, true);
                }}
                className="px-3 py-1.5 rounded bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {detailFundItem.statusLabel === 'Chờ kiểm tra'
                  ? 'Xác nhận kiểm tra'
                  : detailFundItem.statusLabel === 'Chờ chuyển khoản'
                  ? 'Xác nhận CK'
                  : 'Xác nhận duyệt'}
              </button>
            </div>
          </div>
          {fundSigAction && (
          <Modal
            isOpen={!!fundSigAction}
            onClose={() => setFundSigAction(null)}
            title={
              fundSigAction === 'CHECK'
                ? 'Ký xác nhận - Người kiểm tra'
                : fundSigAction === 'APPROVE'
                ? 'Ký xác nhận - Giám đốc / Người duyệt'
                : fundSigAction === 'TRANSFER'
                ? 'Ký xác nhận - Kế toán'
                : 'Ký xác nhận - Người nhận tiền'
            }
            size="sm"
            zIndexClass="z-[10070]"
          >
            <div className="space-y-3">
              {fundSigAction === 'APPROVE' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kế toán xử lý chuyển khoản <span className="text-rose-600">*</span>
                  </label>
                  <CustomSelect
                    value={fundAccountantId || detailFundItem?.raw?.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-[13px] font-medium text-slate-900 bg-white focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                  >
                    <option value="">-- Chọn kế toán --</option>
                    {(initialEngineers.length > 0 ? initialEngineers : (useRealtimeStore.getState().engineers || []))
                      .filter((eng: any) => {
                        const dept = String(eng.department || eng.departmentName || '').toLowerCase();
                        const role = String(eng.role || '').toLowerCase();
                        const title = String(eng.title || '').toLowerCase();
                        return dept.includes('kế toán') || role.includes('kế toán') || title.includes('kế toán') || role === 'accountant';
                      })
                      .map((eng: any) => (
                        <option key={eng.id} value={eng.id}>
                          {eng.name} ({eng.title || eng.role || 'Kế toán'})
                        </option>
                      ))}
                  </CustomSelect>
                </div>
              )}
              <div className="text-xs text-slate-500">Dùng chuột hoặc ngón tay vẽ chữ ký vào khung bên dưới:</div>
              <canvas
                ref={fundSigCanvasRef}
                width={380}
                height={160}
                className="w-full h-40 border border-dashed border-slate-300 rounded bg-white cursor-crosshair touch-none"
                onPointerDown={(e) => {
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.strokeStyle = '#002060';
                  ctx.lineWidth = 2.2;
                  ctx.lineCap = 'round';
                  ctx.beginPath();
                  ctx.moveTo(x, y);
                  fundSigDrawingRef.current = true;
                }}
                onPointerMove={(e) => {
                  if (!fundSigDrawingRef.current) return;
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.lineTo(x, y);
                  ctx.stroke();
                }}
                onPointerUp={() => { fundSigDrawingRef.current = false; }}
                onPointerLeave={() => { fundSigDrawingRef.current = false; }}
              />
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const canvas = fundSigCanvasRef.current;
                    if (!canvas) return;
                    const ctx = canvas.getContext('2d');
                    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                  }}
                  className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Vẽ lại
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFundSigAction(null)}
                    className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={processingId === detailFundItem?.id}
                    onClick={async () => {
                      if (!detailFundItem) return;
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !detailFundItem?.raw?.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      const curAction = fundSigAction;
                      setFundSigAction(null);
                      await handleAction(detailFundItem, true, undefined, curAction ? { action: curAction, dataUrl: sigDataUrl } : undefined);
                      setDetailFundItem(null);
                    }}
                    className="px-4 py-1.5 rounded bg-[#002060] hover:bg-[#00184a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Xác nhận ký
                  </button>
                </div>
              </div>
            </div>
          </Modal>
        )}
      </Modal>
      )}
    </Modal>
      )}
      {detailPaymentItem && (
        <div
          className="fixed inset-0 z-[100020] bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setDetailPaymentItem(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-md overflow-hidden font-sans"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  PHÊ DUYỆT THANH TOÁN
                </div>
                <div className="text-sm font-bold text-primary truncate">
                  {detailPaymentItem.code}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailPaymentItem(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="p-4 sm:p-5 space-y-2.5 text-xs text-slate-700">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 font-semibold text-slate-900">
                {detailPaymentItem.title}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500 block text-[11px]">Dự án / Bộ phận</span>
                  <strong className="text-slate-800">{detailPaymentItem.project}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Người lập</span>
                  <strong className="text-slate-800">{detailPaymentItem.requester}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Trạng thái</span>
                  <strong className="text-amber-700">{detailPaymentItem.statusLabel}</strong>
                </div>
                {detailPaymentItem.raw?.purchaseRequestCode && (
                  <div>
                    <span className="text-slate-500 block text-[11px]">Phiếu mua hàng</span>
                    <strong className="font-sans tabular-nums text-[#002060]">
                      {detailPaymentItem.raw.purchaseRequestCode}
                    </strong>
                  </div>
                )}
              </div>
              {(() => {
                const rawUrl =
                  detailPaymentItem.raw?.paymentDocUrl ||
                  detailPaymentItem.raw?.fundDocUrl ||
                  detailPaymentItem.raw?.attachmentUrl ||
                  detailPaymentItem.raw?.docUrl;
                const linkedReq = detailPaymentItem.raw?.purchaseRequestId
                  ? purchaseRequests.find((r) => r.id === detailPaymentItem.raw.purchaseRequestId)
                  : undefined;
                const historyUrls = (linkedReq?.history || [])
                  .filter((h: any) => h.attachmentUrl)
                  .map((h: any) => ({ url: h.attachmentUrl as string, label: h.note || 'Chứng từ UNC' }));
                const allDocs = [
                  ...(rawUrl ? [{ url: String(rawUrl), label: 'Chứng từ thanh toán / UNC' }] : []),
                  ...historyUrls,
                ].filter((doc, i, arr) => arr.findIndex((x) => x.url === doc.url) === i);
                if (allDocs.length === 0) return null;
                return (
                  <div className="pt-1 border-t border-slate-200/80 space-y-1">
                    <span className="text-slate-500 block text-[11px]">Chứng từ UNC đã tải lên</span>
                    <div className="flex flex-wrap gap-1.5">
                      {allDocs.map((doc, i) => (
                        <a
                          key={i}
                          href={doc.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-50 border border-blue-200 text-[#002060] hover:bg-blue-100 text-[11px] font-semibold"
                        >
                          <span className="material-symbols-outlined text-[13px]">open_in_new</span>
                          <span className="truncate max-w-[220px]">{doc.label}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
            <div className="bg-slate-50/70 border-t border-slate-200 px-5 py-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDetailPaymentItem(null)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
              >
                Đóng
              </button>
              {!detailPaymentItem.isPending &&
                (detailPaymentItem.raw?.status === 'PAID' ||
                  detailPaymentItem.raw?.paymentStatus === 'PAID_BY_ACCOUNTANT' ||
                  String(detailPaymentItem.statusLabel || '').toLowerCase().includes('đã chi')) &&
                (isHighest || hasPermission(user, 'PROCESS_FUND_TRANSFER')) &&
                detailPaymentItem.raw?.id && (
                  <label className="h-9 px-3.5 rounded-lg border border-primary bg-white hover:bg-slate-50 text-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer">
                    <span className="material-symbols-outlined text-[14px]">upload_file</span>
                    <span>{isUploadingPaymentSuppUnc ? 'Đang tải...' : 'Bổ sung UNC'}</span>
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      disabled={isUploadingPaymentSuppUnc}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || !detailPaymentItem?.raw?.id) return;
                        setIsUploadingPaymentSuppUnc(true);
                        try {
                          const res = await uploadAttachment(file, detailPaymentItem.raw?.purchaseRequestId ? 'purchase_unc' : 'payment_requests');
                          const nowIso = new Date().toISOString();
                          if (detailPaymentItem.raw?.purchaseRequestId) {
                            await supabase.from('purchase_request_history').insert({
                              purchase_request_id: detailPaymentItem.raw.purchaseRequestId,
                              action: 'PAYMENT_SYNC',
                              actor_id: user?.id || '',
                              actor_name: user?.name || user?.username || 'Kế toán',
                              actor_role: user?.title || user?.role || 'Kế toán',
                              reason: `Bổ sung chứng từ UNC (${detailPaymentItem.code}): ${file.name}`,
                              attachment_url: res.url,
                            });
                          } else {
                            const existingAtts = Array.isArray(detailPaymentItem.raw.attachments) ? detailPaymentItem.raw.attachments : [];
                            const nextAtts = [...existingAtts, { name: file.name, url: res.url, size: file.size }];
                            await api.paymentRequests.update(
                              detailPaymentItem.raw.id,
                              {
                                fundDocUrl: detailPaymentItem.raw.fundDocUrl || res.url,
                                fundDocName: detailPaymentItem.raw.fundDocName || file.name,
                                paymentDocUrl: detailPaymentItem.raw.paymentDocUrl || res.url,
                                paymentDocName: detailPaymentItem.raw.paymentDocName || file.name,
                                attachments: nextAtts,
                              },
                              {
                                action: 'Bổ sung chứng từ UNC sau chi',
                                actorId: user?.id || '',
                                actorName: user?.name || user?.username || 'Kế toán',
                                actorRole: user?.title || user?.role || 'Kế toán',
                                timestamp: nowIso,
                                attachmentUrl: res.url,
                                note: `Tải bổ sung chứng từ: ${file.name}`,
                              }
                            );
                          }
                          await loadAll();
                          setDetailPaymentItem(null);
                        } catch (err) {
                          console.error('Lỗi bổ sung UNC YCTT:', err);
                        } finally {
                          setIsUploadingPaymentSuppUnc(false);
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              {detailPaymentItem.isPending && (
                <>
                  <button
                    type="button"
                    disabled={processingId === detailPaymentItem.id}
                    onClick={async () => {
                      const target = detailPaymentItem;
                      await handleAction(target, false);
                      setDetailPaymentItem(null);
                    }}
                    className="h-9 px-3.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap disabled:opacity-50 cursor-pointer"
                  >
                    Từ chối
                  </button>
                  <button
                    type="button"
                    disabled={processingId === detailPaymentItem.id}
                    onClick={async () => {
                      const target = detailPaymentItem;
                      await handleAction(target, true);
                      setDetailPaymentItem(null);
                    }}
                    className="h-9 px-3.5 rounded-lg bg-primary hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap disabled:opacity-50 cursor-pointer"
                  >
                    {processingId === detailPaymentItem.id ? 'Đang xử lý...' : 'Xác nhận đã chi'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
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
      {detailFundItem && (
        <Modal
          isOpen={!!detailFundItem}
          onClose={() => {
            setDetailFundItem(null);
            if (standaloneFundOnly) {
              setStandaloneFundOnly(false);
              onClose();
            }
          }}
          title={
            detailFundItem.statusLabel === 'Chờ kiểm tra'
              ? 'Xác nhận kiểm tra cấp quỹ'
              : detailFundItem.statusLabel === 'Chờ chuyển khoản'
              ? 'Xác nhận chuyển khoản cấp quỹ'
              : 'Duyệt yêu cầu cấp quỹ'
          }
          size="sm"
          zIndexClass="z-[10000]"
          icon="account_balance_wallet"
        >
          <div className="space-y-3 text-xs">
            <div className="bg-slate-50 p-3 rounded border border-slate-200 space-y-1.5">
              <div>
                <span className="text-slate-500">Dự án / Bộ phận: </span>
                <span className="font-bold text-slate-800">{detailFundItem.project}</span>
              </div>
              <div>
                <span className="text-slate-500">Người gửi: </span>
                <span className="font-bold text-slate-800">{detailFundItem.requester}</span>
              </div>
              <div>
                <span className="text-slate-500">Nội dung: </span>
                <span className="font-semibold text-slate-800">{detailFundItem.title}</span>
              </div>
              <div>
                <span className="text-slate-500">Trạng thái: </span>
                <span className="font-bold text-amber-700">{detailFundItem.statusLabel}</span>
              </div>
            </div>
            {detailFundItem.statusLabel === 'Chờ duyệt' && (
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Chọn Kế toán xử lý chuyển khoản <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setFundAccDropdownOpen((v) => !v)}
                    className="w-full h-9 flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 hover:border-slate-300 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 cursor-pointer"
                  >
                    <span className={fundAccountantId ? 'font-semibold text-slate-800' : 'text-slate-500'}>
                      {(() => {
                        const sel = accountantOptionsList.find((u: any) => u.id === fundAccountantId);
                        return sel ? `${sel.name || sel.username}${sel.title ? ` (${sel.title})` : ''}` : '-- Chọn kế toán --';
                      })()}
                    </span>
                    <span className="material-symbols-outlined text-[16px] text-slate-500">
                      {fundAccDropdownOpen ? 'expand_less' : 'expand_more'}
                    </span>
                  </button>
                  {fundAccDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 shadow-md bg-white py-1 z-[10050] text-xs">
                      {accountantOptionsList.length === 0 ? (
                        <div className="px-3 py-2 text-slate-500 italic text-center">Trống</div>
                      ) : (
                        accountantOptionsList.map((u: any) => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setFundAccountantId(u.id);
                              setFundAccDropdownOpen(false);
                              if (fundFormError) setFundFormError('');
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-blue-50/70 transition-colors cursor-pointer ${
                              fundAccountantId === u.id ? 'bg-blue-50 text-[#002060] font-bold' : 'text-slate-700'
                            }`}
                          >
                            {u.name || u.username}{u.title ? ` (${u.title})` : ''}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            {detailFundItem.statusLabel === 'Chờ chuyển khoản' && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Số tiền chuyển khoản (đ)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatTransferAmountInput(fundTransferAmount)}
                      onChange={(e) => setFundTransferAmount(formatTransferAmountInput(e.target.value))}
                      placeholder="Nhập số tiền..."
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#002060]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Ngày chuyển khoản</label>
                    <input
                      type="date"
                      value={fundTransferDate}
                      onChange={(e) => setFundTransferDate(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-[#002060]"
                    />
                  </div>
                  {Number(String(fundTransferAmount).replace(/\D/g, '')) > 0 && (
                    <div className="col-span-2 text-[11px] text-slate-500 italic">
                      Bằng chữ:{' '}
                      <span className="font-medium text-slate-700">
                        {numberToVietnameseWords(fundTransferAmount)}
                      </span>
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Đính kèm Ủy nhiệm chi (UNC)</label>
                  <div className="space-y-1.5">
                    <label className="px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer inline-flex items-center gap-1">
                      <span className="material-symbols-outlined text-[15px]">upload_file</span>
                      <span>{fundUploadingUnc ? 'Đang tải lên...' : 'Chọn ảnh / PDF UNC (nhiều file)'}</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*,.pdf"
                        className="hidden"
                        disabled={fundUploadingUnc}
                        onChange={handleUploadUncFiles}
                      />
                    </label>
                    {fundTransferDocs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {fundTransferDocs.map((doc, idx) => (
                          <div key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-700 font-semibold">
                            <button
                              type="button"
                              onClick={() => setPreviewUncDoc(doc)}
                              className="hover:underline truncate max-w-[160px] cursor-pointer"
                              title="Nhấn để xem file"
                            >
                              {doc.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = fundTransferDocs.filter((_, i) => i !== idx);
                                setFundTransferDocs(next);
                                setFundTransferDocUrl(next.map((d) => d.url).join(','));
                              }}
                              className="text-emerald-600 hover:text-rose-600 cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">Ghi chú duyệt (không bắt buộc)</label>
              <textarea
                value={fundApproveNote}
                onChange={(e) => setFundApproveNote(e.target.value)}
                rows={2}
                placeholder="Nhập ghi chú nếu có..."
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDetailFundItem(null)}
                className="px-3 py-1.5 rounded border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={processingId === detailFundItem.id}
                onClick={async () => {
                  const target = detailFundItem;
                  setDetailFundItem(null);
                  setFundApproveNote('');
                  await handleAction(target, true);
                }}
                className="px-3 py-1.5 rounded bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {detailFundItem.statusLabel === 'Chờ kiểm tra'
                  ? 'Xác nhận kiểm tra'
                  : detailFundItem.statusLabel === 'Chờ chuyển khoản'
                  ? 'Xác nhận CK'
                  : 'Xác nhận duyệt'}
              </button>
            </div>
          </div>
          {fundSigAction && (
          <Modal
            isOpen={!!fundSigAction}
            onClose={() => setFundSigAction(null)}
            title={
              fundSigAction === 'CHECK'
                ? 'Ký xác nhận - Người kiểm tra'
                : fundSigAction === 'APPROVE'
                ? 'Ký xác nhận - Giám đốc / Người duyệt'
                : fundSigAction === 'TRANSFER'
                ? 'Ký xác nhận - Kế toán'
                : 'Ký xác nhận - Người nhận tiền'
            }
            size="sm"
            zIndexClass="z-[10070]"
          >
            <div className="space-y-3">
              {fundSigAction === 'APPROVE' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kế toán xử lý chuyển khoản <span className="text-rose-600">*</span>
                  </label>
                  <CustomSelect
                    value={fundAccountantId || detailFundItem?.raw?.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-[13px] font-medium text-slate-900 bg-white focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                  >
                    <option value="">-- Chọn kế toán --</option>
                    {(initialEngineers.length > 0 ? initialEngineers : (useRealtimeStore.getState().engineers || []))
                      .filter((eng: any) => {
                        const dept = String(eng.department || eng.departmentName || '').toLowerCase();
                        const role = String(eng.role || '').toLowerCase();
                        const title = String(eng.title || '').toLowerCase();
                        return dept.includes('kế toán') || role.includes('kế toán') || title.includes('kế toán') || role === 'accountant';
                      })
                      .map((eng: any) => (
                        <option key={eng.id} value={eng.id}>
                          {eng.name} ({eng.title || eng.role || 'Kế toán'})
                        </option>
                      ))}
                  </CustomSelect>
                </div>
              )}
              <div className="text-xs text-slate-500">Dùng chuột hoặc ngón tay vẽ chữ ký vào khung bên dưới:</div>
              <canvas
                ref={fundSigCanvasRef}
                width={380}
                height={160}
                className="w-full h-40 border border-dashed border-slate-300 rounded bg-white cursor-crosshair touch-none"
                onPointerDown={(e) => {
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.strokeStyle = '#002060';
                  ctx.lineWidth = 2.2;
                  ctx.lineCap = 'round';
                  ctx.beginPath();
                  ctx.moveTo(x, y);
                  fundSigDrawingRef.current = true;
                }}
                onPointerMove={(e) => {
                  if (!fundSigDrawingRef.current) return;
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.lineTo(x, y);
                  ctx.stroke();
                }}
                onPointerUp={() => { fundSigDrawingRef.current = false; }}
                onPointerLeave={() => { fundSigDrawingRef.current = false; }}
              />
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const canvas = fundSigCanvasRef.current;
                    if (!canvas) return;
                    const ctx = canvas.getContext('2d');
                    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                  }}
                  className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Vẽ lại
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFundSigAction(null)}
                    className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={processingId === detailFundItem?.id}
                    onClick={async () => {
                      if (!detailFundItem) return;
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !detailFundItem?.raw?.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      const curAction = fundSigAction;
                      setFundSigAction(null);
                      await handleAction(detailFundItem, true, undefined, curAction ? { action: curAction, dataUrl: sigDataUrl } : undefined);
                      setDetailFundItem(null);
                    }}
                    className="px-4 py-1.5 rounded bg-[#002060] hover:bg-[#00184a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Xác nhận ký
                  </button>
                </div>
              </div>
            </div>
          </Modal>
        )}
      </Modal>
      )}
      {previewUncDoc && (
        <Modal
          isOpen={!!previewUncDoc}
          onClose={() => setPreviewUncDoc(null)}
          title={previewUncDoc.name || 'Xem chứng từ UNC'}
          size="xl"
          zIndexClass="z-[10060]"
          icon="description"
        >
          <div className="w-full max-h-[75vh] overflow-auto flex items-center justify-center bg-slate-100 rounded border border-slate-200 p-2">
            {previewUncDoc.url.toLowerCase().includes('.pdf') || previewUncDoc.url.startsWith('data:application/pdf') ? (
              <iframe src={previewUncDoc.url} className="w-full h-[70vh] rounded bg-white" title={previewUncDoc.name} />
            ) : (
              <img src={previewUncDoc.url} alt={previewUncDoc.name} className="max-w-full max-h-[70vh] object-contain rounded" />
            )}
          </div>
          {fundSigAction && (
          <Modal
            isOpen={!!fundSigAction}
            onClose={() => setFundSigAction(null)}
            title={
              fundSigAction === 'CHECK'
                ? 'Ký xác nhận - Người kiểm tra'
                : fundSigAction === 'APPROVE'
                ? 'Ký xác nhận - Giám đốc / Người duyệt'
                : fundSigAction === 'TRANSFER'
                ? 'Ký xác nhận - Kế toán'
                : 'Ký xác nhận - Người nhận tiền'
            }
            size="sm"
            zIndexClass="z-[10070]"
          >
            <div className="space-y-3">
              {fundSigAction === 'APPROVE' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kế toán xử lý chuyển khoản <span className="text-rose-600">*</span>
                  </label>
                  <CustomSelect
                    value={fundAccountantId || detailFundItem?.raw?.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-[13px] font-medium text-slate-900 bg-white focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                  >
                    <option value="">-- Chọn kế toán --</option>
                    {(initialEngineers.length > 0 ? initialEngineers : (useRealtimeStore.getState().engineers || []))
                      .filter((eng: any) => {
                        const dept = String(eng.department || eng.departmentName || '').toLowerCase();
                        const role = String(eng.role || '').toLowerCase();
                        const title = String(eng.title || '').toLowerCase();
                        return dept.includes('kế toán') || role.includes('kế toán') || title.includes('kế toán') || role === 'accountant';
                      })
                      .map((eng: any) => (
                        <option key={eng.id} value={eng.id}>
                          {eng.name} ({eng.title || eng.role || 'Kế toán'})
                        </option>
                      ))}
                  </CustomSelect>
                </div>
              )}
              <div className="text-xs text-slate-500">Dùng chuột hoặc ngón tay vẽ chữ ký vào khung bên dưới:</div>
              <canvas
                ref={fundSigCanvasRef}
                width={380}
                height={160}
                className="w-full h-40 border border-dashed border-slate-300 rounded bg-white cursor-crosshair touch-none"
                onPointerDown={(e) => {
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.strokeStyle = '#002060';
                  ctx.lineWidth = 2.2;
                  ctx.lineCap = 'round';
                  ctx.beginPath();
                  ctx.moveTo(x, y);
                  fundSigDrawingRef.current = true;
                }}
                onPointerMove={(e) => {
                  if (!fundSigDrawingRef.current) return;
                  const canvas = fundSigCanvasRef.current;
                  if (!canvas) return;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                  ctx.lineTo(x, y);
                  ctx.stroke();
                }}
                onPointerUp={() => { fundSigDrawingRef.current = false; }}
                onPointerLeave={() => { fundSigDrawingRef.current = false; }}
              />
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const canvas = fundSigCanvasRef.current;
                    if (!canvas) return;
                    const ctx = canvas.getContext('2d');
                    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                  }}
                  className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Vẽ lại
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFundSigAction(null)}
                    className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={processingId === detailFundItem?.id}
                    onClick={async () => {
                      if (!detailFundItem) return;
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !detailFundItem?.raw?.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      const curAction = fundSigAction;
                      setFundSigAction(null);
                      await handleAction(detailFundItem, true, undefined, curAction ? { action: curAction, dataUrl: sigDataUrl } : undefined);
                      setDetailFundItem(null);
                    }}
                    className="px-4 py-1.5 rounded bg-[#002060] hover:bg-[#00184a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Xác nhận ký
                  </button>
                </div>
              </div>
            </div>
          </Modal>
        )}
      </Modal>
      )}
      {(processingId || fundUploadingUnc) &&
        createPortal(
          <div className="fixed inset-0 z-[99999] bg-slate-900/45 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl shadow-lg border border-slate-200 p-6 max-w-xs w-full text-center space-y-3">
              <div className="w-11 h-11 mx-auto rounded-full bg-blue-50 flex items-center justify-center">
                <div className="w-6 h-6 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
              </div>
              <div className="text-sm font-bold text-slate-800">
                {fundUploadingUnc ? 'Đang tải lên tệp đính kèm' : 'Đang xử lý xác nhận'}
              </div>
              <div className="text-xs text-slate-500">
                {fundUploadingUnc
                  ? 'Vui lòng đợi trong giây lát, hệ thống đang nén và tải lên Ủy nhiệm chi...'
                  : 'Vui lòng đợi trong giây lát, hệ thống đang lưu chữ ký và trạng thái...'}
              </div>
            </div>
          </div>,
          document.body
        )}
    </Modal>
  );
};

export const ApprovalCenterButton: React.FC = () => {
  const hasPermission = useHasApprovalPermission();
  const [isOpen, setIsOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [standaloneFundReq, setStandaloneFundReq] = useState<any | null>(null);
  const [standaloneEngineers, setStandaloneEngineers] = useState<any[]>([]);

  useEffect(() => {
    const handler = (e: any) => {
      setStandaloneFundReq(e?.detail?.fundRequest || null);
      if (Array.isArray(e?.detail?.engineers)) {
        setStandaloneEngineers(e.detail.engineers);
      }
      setIsOpen(true);
    };
    const openCenter = () => {
      setStandaloneFundReq(null);
      setIsOpen(true);
    };
    window.addEventListener('open-fund-request-review', handler);
    window.addEventListener('open-approval-center', openCenter);
    return () => {
      window.removeEventListener('open-fund-request-review', handler);
      window.removeEventListener('open-approval-center', openCenter);
    };
  }, []);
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
        className={`fixed z-[9990] w-9 h-9 sm:w-12 sm:h-12 rounded-full bg-[#002060] text-white shadow-xs flex items-center justify-center hover:bg-blue-800 hover:scale-105 active:scale-95 transition-all duration-200 cursor-grab active:cursor-grabbing select-none overflow-visible ${
          displayPos ? '' : 'top-[calc(env(safe-area-inset-top,0px)+8px)] right-[60px] sm:top-auto sm:left-auto sm:bottom-24 sm:right-5'
        }`}
        title="Trung tâm Phê duyệt (Chạm & vuốt để kéo vị trí, nhấp đúp để đặt lại vị trí)"
      >
        <span className="material-symbols-outlined text-[20px] sm:text-[22px] pointer-events-none">fact_check</span>
        {pendingCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] sm:min-w-[20px] sm:h-[20px] px-1 rounded-full bg-red-500 text-white text-[11px] sm:text-[11px] font-bold leading-none flex items-center justify-center border-2 border-white pointer-events-none z-20">
            {pendingCount > 9 ? '9+' : pendingCount}
          </span>
        )}
      </button>
      {typeof document !== 'undefined'
        ? createPortal(
            <ApprovalCenterModal
              isOpen={isOpen}
              onClose={() => {
                setIsOpen(false);
                setStandaloneFundReq(null);
              }}
              onCountChange={setPendingCount}
              initialFundRequest={standaloneFundReq}
              initialEngineers={standaloneEngineers}
            />,
            document.body
          )
        : null}
    </>
  );
};
