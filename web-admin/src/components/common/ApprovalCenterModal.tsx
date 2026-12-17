import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './Modal';
import { pushToUsers } from '../../services/notificationDispatchService';
import { CustomSelect } from './CustomSelect';
import { PurchaseRequestListModal } from '../purchasing/PurchaseRequestListModal';
import { StandardFilterToolbar } from './StandardFilterToolbar';
import { api } from '../../services/apiSupabase';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../services/authStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { getUserRankLevel, isTechnicalAdminUser } from '../../utils/taskPermission';

export type ApprovalCategory = 'ALL' | 'PURCHASE' | 'FUND' | 'PAYMENT' | 'LEAVE' | 'ADJUSTMENT' | 'ASSET';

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
  initialFundRequest?: any | null;
  initialEngineers?: any[];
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
  initialFundRequest,
  initialEngineers = [],
}) => {
  const user = useAuthStore((s) => s.user);
  const projects = useRealtimeStore((s) => s.projects);
  const tasks = useRealtimeStore((s) => s.tasks);
  const updateTask = useRealtimeStore((s) => s.updateTask);

  const [activeTab, setActiveTab] = useState<'pending' | 'done'>('pending');
  const [category, setCategory] = useState<ApprovalCategory>('ALL');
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
  const accountingUsers = effectiveFundUsers.filter((u: any) => {
    const dept = String(u.department || u.departmentName || u.title || u.role || '').toLowerCase();
    const perms = Array.isArray(u.permissions) ? u.permissions : [];
    return dept.includes('kế toán') || dept.includes('ke toan') || dept.includes('accountant') || perms.includes('PROCESS_FUND_TRANSFER');
  });
  const accountantOptionsList = accountingUsers.length > 0 ? accountingUsers : effectiveFundUsers;
  const [fundFormError, setFundFormError] = useState('');
  const [standaloneFundOnly, setStandaloneFundOnly] = useState(false);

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
    const st = String(fr.status || 'PENDING_CHECK').toUpperCase();
    const perms = user?.permissions || [];
    const isHighest = user?.role === 'ADMIN' || user?.role === 'DIRECTOR' || (perms.includes('APPROVE_FUND_REQUEST' as any) && perms.includes('DELETE_PROJECTS' as any));
    const isCheck = (st === 'PENDING_CHECK' || st === 'PENDING') && (fr.checkerId ? (fr.checkerId === user?.id || isHighest) : isHighest);
    const isApprove = st === 'CHECKED_WAITING_APPROVAL' && (fr.approverId ? (fr.approverId === user?.id || isHighest) : (perms.includes('APPROVE_FUND_REQUEST' as any) || isHighest));
    const isTransfer = (st === 'APPROVED_WAITING_TRANSFER' || st === 'APPROVED_WAITING_ACCOUNTING' || st === 'ACCOUNTING_PROCESSING') && (fr.accountantId ? (fr.accountantId === user?.id || isHighest) : (perms.includes('PROCESS_FUND_TRANSFER' as any) || isHighest));
    const isConfirmReceipt = (st === 'TRANSFERRED_WAITING_CONFIRMATION' || st === 'TRANSFERRED') && (fr.creatorId === user?.id || fr.requesterId === user?.id || (fr.creatorName && (fr.creatorName === user?.name || fr.creatorName === user?.username)) || (fr.requesterName && (fr.requesterName === user?.name || fr.requesterName === user?.username)) || isHighest);
    const statusLabel =
      st === 'CHECKED_WAITING_APPROVAL' ? 'Chờ duyệt'
      : (st === 'APPROVED_WAITING_TRANSFER' || st === 'APPROVED_WAITING_ACCOUNTING' || st === 'ACCOUNTING_PROCESSING') ? 'Chờ chuyển khoản'
      : (st === 'TRANSFERRED' || st === 'TRANSFERRED_WAITING_CONFIRMATION') ? (isConfirmReceipt ? 'Chờ xác nhận nhận tiền' : 'Đã chuyển khoản')
      : (st === 'COMPLETED' || st === 'APPROVED') ? 'Đã hoàn tất'
      : (st === 'REJECTED' || st === 'REJECTED_BY_CHECKER') ? 'Từ chối'
      : 'Chờ kiểm tra';
    setStandaloneFundOnly(true);
    setFundActionType('APPROVE');
    setFundActionMenuOpen(false);
    setFundAccountantId(fr.accountantId || '');
    setFundTransferAmount(String(fr.amount || ''));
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
      code: fr.requestCode || fr.code || 'CQ',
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
      openFundRequestModal(initialFundRequest);
    }
  }, [isOpen, initialFundRequest]);

  useEffect(() => {
    const handler = () => {
      void loadAll();
    };
    window.addEventListener('titsmart-fund-requests-updated', handler);
    return () => window.removeEventListener('titsmart-fund-requests-updated', handler);
  }, []);

  useEffect(() => {
    const handler = (e: any) => {
      if (Array.isArray(e?.detail?.engineers) && e.detail.engineers.length > 0) {
        setFundUsers(e.detail.engineers);
      }
      openFundRequestModal(e?.detail?.fundRequest);
    };
    window.addEventListener('open-fund-request-review', handler);
    return () => window.removeEventListener('open-fund-request-review', handler);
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fund_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests' }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_adjustments' }, () => loadAll())
      .on('broadcast', { event: 'approval-updated' }, () => {
        loadAll();
        try { window.dispatchEvent(new CustomEvent('titsmart-fund-requests-updated')); } catch {}
      })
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

    // 3. Yêu cầu mua hàng
    purchaseRequests.forEach((pr) => {
      const isCheckPending = pr.status === 'PENDING_CHECK' && (pr.checkerId === user.id || isHighest);
      const isReviewPending = pr.status === 'CHECKED_WAITING_APPROVAL' && (pr.reviewerId === user.id || isHighest);
      const hasUnfinishedItems =
        pr.status !== 'RECEIVED' &&
        pr.status !== 'REJECTED' &&
        (pr.items || []).some((it: any) => !['Đã có hàng', 'Từ chối'].includes(it.currentStatus || ''));
      const isPurchaseRelated = pr.checkerId === user.id || pr.reviewerId === user.id || (pr as any).creatorId === user.id || isHighest;
      const isFinalPurchase = pr.status === 'RECEIVED' || pr.status === 'REJECTED' || ((pr.items || []).length > 0 && (pr.items || []).every((it: any) => ['Đã có hàng', 'Từ chối'].includes(it.currentStatus || '')));
      const isPending =
        isCheckPending ||
        isReviewPending ||
        (hasUnfinishedItems && isPurchaseRelated) ||
        (!isFinalPurchase && isPurchaseRelated);
      const isDone = !isPending && isFinalPurchase && isPurchaseRelated;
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
        statusLabel: isCheckPending || (hasUnfinishedItems && (pr.items || []).some((it: any) => !it.currentStatus || it.currentStatus === 'Chờ kiểm tra'))
          ? 'Chờ kiểm tra'
          : isReviewPending || (hasUnfinishedItems && (pr.items || []).some((it: any) => it.currentStatus === 'Chờ lãnh đạo duyệt'))
          ? 'Chờ lãnh đạo duyệt'
          : pr.status === 'REJECTED'
          ? 'Từ chối'
          : 'Đã duyệt',
        isPending,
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

    // 4. Yêu cầu cấp quỹ
    fundRequests.forEach((fr) => {
      const st = String(fr.status || '');
      const isCheck = (st === 'PENDING_CHECK' || st === 'PENDING') && (fr.checkerId ? (fr.checkerId === user.id || isHighest) : isHighest);
      const isApprove = st === 'CHECKED_WAITING_APPROVAL' && (fr.approverId ? (fr.approverId === user.id || isHighest) : (perms.includes('APPROVE_FUND_REQUEST' as any) || isHighest));
      const isTransfer = (st === 'APPROVED_WAITING_TRANSFER' || st === 'APPROVED_WAITING_ACCOUNTING' || st === 'ACCOUNTING_PROCESSING') && (fr.accountantId ? (fr.accountantId === user.id || isHighest) : (perms.includes('PROCESS_FUND_TRANSFER' as any) || isHighest));
      const isConfirmReceipt = (st === 'TRANSFERRED_WAITING_CONFIRMATION' || st === 'TRANSFERRED') && (fr.creatorId === user.id || fr.requesterId === user.id || (fr.creatorName && (fr.creatorName === user.name || fr.creatorName === user.username)) || (fr.requesterName && (fr.requesterName === user.name || fr.requesterName === user.username)) || isHighest);
      const isFundRelated = fr.checkerId === user.id || fr.approverId === user.id || fr.accountantId === user.id || fr.creatorId === user.id || fr.requesterId === user.id || (fr.creatorName && (fr.creatorName === user.name || fr.creatorName === user.username)) || (fr.requesterName && (fr.requesterName === user.name || fr.requesterName === user.username)) || perms.includes('CHECK_FUND_REQUEST' as any) || perms.includes('APPROVE_FUND_REQUEST' as any) || perms.includes('PROCESS_FUND_TRANSFER' as any) || isHighest;
      const isFinalFund = st === 'COMPLETED' || st === 'REJECTED' || st === 'REJECTED_BY_CHECKER';
      const isPending = (isCheck || isApprove || isTransfer || isConfirmReceipt) || (!isFinalFund && isFundRelated);
      const isDone = isFinalFund && isFundRelated;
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
        statusLabel: (st === 'PENDING_CHECK' || st === 'PENDING')
          ? 'Chờ kiểm tra'
          : st === 'CHECKED_WAITING_APPROVAL'
          ? 'Chờ duyệt'
          : (st === 'APPROVED_WAITING_ACCOUNTING' || st === 'APPROVED_WAITING_TRANSFER' || st === 'ACCOUNTING_PROCESSING')
          ? 'Chờ chuyển khoản'
          : (st === 'TRANSFERRED_WAITING_CONFIRMATION' || st === 'TRANSFERRED')
          ? 'Chờ xác nhận nhận tiền'
          : (st === 'REJECTED' || st === 'REJECTED_BY_CHECKER')
          ? 'Từ chối'
          : 'Đã hoàn tất',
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
  }, [baseItems, category, projectFilter, requesterFilter, statusFilter, fromDate, toDate, searchQuery]);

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
          : (st === 'PENDING_CHECK' || st === 'PENDING') && !isHighest
          ? 'CHECKED_WAITING_APPROVAL'
          : st === 'CHECKED_WAITING_APPROVAL'
          ? 'APPROVED_WAITING_ACCOUNTING'
          : (st === 'APPROVED_WAITING_ACCOUNTING' || st === 'APPROVED_WAITING_TRANSFER' || st === 'ACCOUNTING_PROCESSING')
          ? 'TRANSFERRED_WAITING_CONFIRMATION'
          : 'COMPLETED';
        const fn = (api as any).fundRequests?.review || (api as any).fundRequests?.update;
        if (fn) {
          const accUser = effectiveFundUsers.find((u: any) => u.id === fundAccountantId);
          await fn(fr.id, {
            status: nextStatus,
            reviewerId: user.id,
            reviewerName: actorName,
            notes: fundApproveNote || undefined,
            ...(nextStatus === 'APPROVED_WAITING_ACCOUNTING' && fundAccountantId
              ? { accountantId: fundAccountantId, accountantName: accUser?.name || accUser?.username || fr.accountantName || '' }
              : {}),
            ...(nextStatus === 'TRANSFERRED_WAITING_CONFIRMATION'
              ? {
                  transferAmount: Number(String(fundTransferAmount).replace(/\D/g, '')) || Number(fr.amount || 0),
                  transferDate: fundTransferDate || new Date().toISOString().split('T')[0],
                  ...(fundTransferDocUrl ? { transferDocUrl: fundTransferDocUrl } : {}),
                }
              : {}),
          });
        }
        try {
          window.dispatchEvent(new CustomEvent('titsmart-fund-requests-updated'));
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
      void loadAll();
    } catch (err) {
      console.error('ApprovalCenter action error:', err);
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
              <img src="/logo.png" alt="TITSMART" className="h-10 object-contain" />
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
            <div className="mb-4 p-3 bg-slate-50 border border-slate-200 rounded-lg">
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
                        : 'bg-white border-slate-200 text-slate-400'
                    }`}
                  >
                    <div className="font-bold text-[11px]">{s.label}</div>
                    <div className="text-[10px] truncate mt-0.5" title={s.actor}>{s.actor}</div>
                    <div className="text-[10px] font-semibold mt-0.5">
                      {s.done ? '✓ Đã xong' : s.active ? '● Đang xử lý' : isRejected ? '✕ Đã hủy' : '○ Chờ'}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Chứng từ UNC */}
            {uncList.length > 0 && (
              <div className="mb-4 p-3 bg-blue-50/60 border border-blue-200 rounded-lg">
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
                <div className="italic text-slate-400 text-[10px]">(Ký, họ tên)</div>
                {fr.creatorSignature && (
                  <img src={fr.creatorSignature} alt="Chữ ký người đề xuất" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.creatorSignature ? 'mt-1' : 'mt-4'} font-bold text-emerald-700`}>{fr.creatorName || fr.requesterName || detailFundItem.requester}</div>
              </div>
              <div>
                <div className="font-bold text-slate-800">Người kiểm tra</div>
                <div className="italic text-slate-400 text-[10px]">(Ký, họ tên)</div>
                {fr.checkerSignature && (
                  <img src={fr.checkerSignature} alt="Chữ ký người kiểm tra" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.checkerSignature ? 'mt-1' : 'mt-4'} font-bold ${stepIdx >= 2 && !isRejected ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {fr.checkerName || '-'}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-800">Giám đốc / Người duyệt</div>
                <div className="italic text-slate-400 text-[10px]">(Ký, họ tên)</div>
                {fr.reviewerSignature && (
                  <img src={fr.reviewerSignature} alt="Chữ ký người duyệt" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.reviewerSignature ? 'mt-1' : 'mt-4'} font-bold ${stepIdx >= 3 && !isRejected ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {fr.reviewerName || fr.approverName || '-'}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-800">Kế toán</div>
                <div className="italic text-slate-400 text-[10px]">(Ký, họ tên)</div>
                {fr.accountantSignature && (
                  <img src={fr.accountantSignature} alt="Chữ ký kế toán" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.accountantSignature ? 'mt-1' : 'mt-4'} font-bold ${stepIdx >= 4 && !isRejected ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {fr.accountantName || '-'}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-800">Người nhận tiền</div>
                <div className="italic text-slate-400 text-[10px]">(Ký, họ tên)</div>
                {fr.receiverSignature && (
                  <img src={fr.receiverSignature} alt="Chữ ký người nhận tiền" className="h-12 mx-auto object-contain my-1" />
                )}
                <div className={`${fr.receiverSignature ? 'mt-1' : 'mt-4'} font-bold ${stepIdx >= 5 && !isRejected ? 'text-emerald-700' : 'text-slate-400'}`}>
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
                      className="w-full flex items-center justify-between rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 hover:border-slate-400 focus:outline-none focus:border-[#002060] cursor-pointer"
                    >
                      <span className={fundAccountantId ? 'font-semibold text-slate-800' : 'text-slate-400'}>
                        {(() => {
                          const sel = accountantOptionsList.find((u: any) => u.id === fundAccountantId);
                          return sel ? `${sel.name || sel.username}${sel.title ? ` (${sel.title})` : ''}` : '-- Chọn kế toán --';
                        })()}
                      </span>
                      <span className="material-symbols-outlined text-[16px] text-slate-400">
                        {fundAccDropdownOpen ? 'expand_less' : 'expand_more'}
                      </span>
                    </button>
                    {fundAccDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-[10050] text-xs">
                        {accountantOptionsList.length === 0 ? (
                          <div className="px-3 py-2 text-slate-400 italic text-center">Trống</div>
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
                        value={fundTransferAmount}
                        onChange={(e) => setFundTransferAmount(e.target.value)}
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
                          onChange={async (e) => {
                            const files = Array.from(e.target.files || []);
                            if (files.length === 0) return;
                            setFundUploadingUnc(true);
                            try {
                              const added: { name: string; url: string }[] = [];
                              for (const file of files) {
                                const ext = file.name.split('.').pop() || 'png';
                                const path = `unc/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
                                let uploadedUrl = '';
                                for (const bucket of ['task-attachments', 'documents', 'avatars']) {
                                  const { error } = await supabase.storage.from(bucket).upload(path, file);
                                  if (!error) {
                                    const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
                                    if (pub?.publicUrl) {
                                      uploadedUrl = pub.publicUrl;
                                      break;
                                    }
                                  }
                                }
                                if (!uploadedUrl) {
                                  uploadedUrl = await new Promise<string>((resolve) => {
                                    const reader = new FileReader();
                                    reader.onload = () => resolve(String(reader.result || ''));
                                    reader.onerror = () => resolve('');
                                    reader.readAsDataURL(file);
                                  });
                                }
                                if (uploadedUrl) added.push({ name: file.name, url: uploadedUrl });
                              }
                              if (added.length > 0) {
                                const next = [...fundTransferDocs, ...added];
                                setFundTransferDocs(next);
                                setFundTransferDocUrl(next.map((d) => d.url).join(','));
                                if (fundFormError) setFundFormError('');
                              }
                            } catch {} finally {
                              setFundUploadingUnc(false);
                              e.target.value = '';
                            }
                          }}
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
                    disabled={processingId === detailFundItem.id}
                    onClick={async () => {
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
                        if (detailFundItem.statusLabel === 'Chờ chuyển khoản' && !fundTransferDocUrl) {
                          setFundFormError('Vui lòng tải lên chứng từ Ủy nhiệm chi (UNC) / Bill chuyển tiền.');
                          return;
                        }
                        const sigType =
                          detailFundItem.statusLabel === 'Chờ kiểm tra'
                            ? 'CHECK'
                            : detailFundItem.statusLabel === 'Chờ chuyển khoản'
                            ? 'TRANSFER'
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
                      ? 'Xác nhận cấp tiền (CK)'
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
                    <div className="absolute right-0 bottom-full mb-1 w-44 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-50 text-xs">
                      <button
                        type="button"
                        onClick={() => { setFundActionType('APPROVE'); setFundActionMenuOpen(false); }}
                        className={`w-full text-left px-3 py-1.5 hover:bg-slate-50 font-semibold ${fundActionType === 'APPROVE' ? 'text-[#002060] bg-blue-50/50' : 'text-slate-700'}`}
                      >
                        {detailFundItem.statusLabel === 'Chờ kiểm tra'
                          ? 'Xác nhận kiểm tra'
                          : detailFundItem.statusLabel === 'Chờ chuyển khoản'
                          ? 'Xác nhận cấp tiền (CK)'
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
                  <div className="absolute right-0 bottom-full mb-1 w-48 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-50">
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
                          <span>Xác nhận cấp tiền (CK)</span>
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
                    value={fundAccountantId || fr.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-[#002060]"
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
                    disabled={processingId === detailFundItem.id}
                    onClick={async () => {
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !fr.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      await handleAction(detailFundItem, true);
                      const targetId = detailFundItem?.raw?.id || detailFundItem?.id;
                      if (sigDataUrl && targetId) {
                        try {
                          const { data: latestRow } = await supabase.from('activity_logs').select('action').eq('id', targetId).single();
                          const latestObj = latestRow?.action ? (typeof latestRow.action === 'string' ? JSON.parse(latestRow.action) : latestRow.action) : (detailFundItem.raw || {});
                          if (fundSigAction === 'CHECK') latestObj.checkerSignature = sigDataUrl;
                          if (fundSigAction === 'APPROVE') latestObj.reviewerSignature = sigDataUrl;
                          if (fundSigAction === 'TRANSFER') latestObj.accountantSignature = sigDataUrl;
                          if (fundSigAction === 'RECEIVE') latestObj.receiverSignature = sigDataUrl;
                          await supabase.from('activity_logs').update({ action: JSON.stringify(latestObj) }).eq('id', targetId);
                          window.dispatchEvent(new CustomEvent('titsmart-fund-updated'));
                        } catch {}
                      }
                      setFundSigAction(null);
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
                    value={fundAccountantId || fr.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-[#002060]"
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
                    disabled={processingId === detailFundItem.id}
                    onClick={async () => {
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !fr.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      await handleAction(detailFundItem, true);
                      const targetId = detailFundItem?.raw?.id || detailFundItem?.id;
                      if (sigDataUrl && targetId) {
                        try {
                          const { data: latestRow } = await supabase.from('activity_logs').select('action').eq('id', targetId).single();
                          const latestObj = latestRow?.action ? (typeof latestRow.action === 'string' ? JSON.parse(latestRow.action) : latestRow.action) : (detailFundItem.raw || {});
                          if (fundSigAction === 'CHECK') latestObj.checkerSignature = sigDataUrl;
                          if (fundSigAction === 'APPROVE') latestObj.reviewerSignature = sigDataUrl;
                          if (fundSigAction === 'TRANSFER') latestObj.accountantSignature = sigDataUrl;
                          if (fundSigAction === 'RECEIVE') latestObj.receiverSignature = sigDataUrl;
                          await supabase.from('activity_logs').update({ action: JSON.stringify(latestObj) }).eq('id', targetId);
                          window.dispatchEvent(new CustomEvent('titsmart-fund-updated'));
                        } catch {}
                      }
                      setFundSigAction(null);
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
    );
  }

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
                <th className="px-2.5 py-2 w-24 text-center">Ngày</th>
                <th className="px-2.5 py-2 w-28 text-center">Trạng thái</th>
                {activeTab === 'pending' && <th className="px-2.5 py-2 w-36 text-center">Người cập nhật</th>}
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
                  <tr
                    key={item.id}
                    onClick={() => {
                      if (item.category === 'FUND') {
                        const fr = item.raw;
                        const st = String(fr.status || '');
                        const canActFund =
                          ((st === 'PENDING_CHECK' || st === 'PENDING') && (fr.checkerId ? (fr.checkerId === user?.id || isHighest) : isHighest)) ||
                          (st === 'CHECKED_WAITING_APPROVAL' && (fr.approverId ? (fr.approverId === user?.id || isHighest) : (perms.includes('APPROVE_FUND_REQUEST' as any) || isHighest))) ||
                          ((st === 'APPROVED_WAITING_TRANSFER' || st === 'APPROVED_WAITING_ACCOUNTING' || st === 'ACCOUNTING_PROCESSING') && (fr.accountantId ? (fr.accountantId === user?.id || isHighest) : (perms.includes('PROCESS_FUND_TRANSFER' as any) || isHighest))) ||
                          ((st === 'TRANSFERRED_WAITING_CONFIRMATION' || st === 'TRANSFERRED') && (fr.creatorId === user?.id || fr.requesterId === user?.id || (fr.creatorName && (fr.creatorName === user?.name || fr.creatorName === user?.username)) || (fr.requesterName && (fr.requesterName === user?.name || fr.requesterName === user?.username)) || isHighest));
                        setDetailFundItem({ ...item, canAct: canActFund } as any);
                        setStandaloneFundOnly(true);
                      } else if (item.category === 'PURCHASE') {
                        setDetailPurchaseReq(item.raw);
                      } else if (item.category === 'ADJUSTMENT') {
                        onClose();
                        window.location.hash = '#/attendance?tab=adjustment';
                      } else if (item.category === 'LEAVE') {
                        onClose();
                        window.location.hash = '#/attendance?tab=leave';
                      } else if (item.category === 'ASSET') {
                        onClose();
                        window.location.hash = '#/materials?tab=assets';
                      }
                    }}
                    className={`hover:bg-slate-50/70 ${(item.category === 'FUND' || item.category === 'PURCHASE' || item.category === 'ADJUSTMENT' || item.category === 'LEAVE' || item.category === 'ASSET') ? 'cursor-pointer' : ''}`}
                  >
                    <td className="px-2.5 py-2 text-center text-slate-500 whitespace-nowrap">{idx + 1}</td>
                    <td className="px-2.5 py-2 font-bold text-slate-700 whitespace-nowrap">{item.categoryLabel}</td>
                    <td className="px-2 py-2 text-slate-800 whitespace-nowrap max-w-[240px] truncate" title={item.title}>{item.title}</td>
                    <td className="px-2 py-2 text-slate-700 whitespace-nowrap max-w-[180px] truncate" title={item.project}>{item.project}</td>
                    <td className="px-2.5 py-2 text-slate-700 font-medium whitespace-nowrap">{item.requester}</td>
                    <td className="px-2.5 py-2 text-center text-slate-500 whitespace-nowrap">
                      {item.createdAt ? new Date(item.createdAt).toLocaleDateString('vi-VN') : '-'}
                    </td>
                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      <span className={`inline-block whitespace-nowrap px-2 py-0.5 rounded border text-[10px] font-bold ${
                        item.statusLabel === 'Chờ kiểm tra'
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : item.statusLabel === 'Chờ duyệt'
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : item.statusLabel === 'Chờ chuyển khoản'
                          ? 'bg-violet-50 text-violet-700 border-violet-200'
                          : item.statusLabel === 'Chờ xác nhận nhận tiền'
                          ? 'bg-cyan-50 text-cyan-700 border-cyan-200'
                          : item.statusLabel.includes('Từ chối')
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : item.isPending
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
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
                            const ts = last?.timestamp || item.raw?.updatedAt || item.raw?.createdAt || item.date;
                            const d = ts ? new Date(ts) : null;
                            const timeStr = d && !Number.isNaN(d.getTime())
                              ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
                              : (item.date || '-');
                            return (
                              <div className="flex flex-col items-center justify-center leading-tight">
                                <span className="text-[11px] font-bold text-slate-800">{actor}</span>
                                <span className="text-[10px] font-mono text-slate-500 tabular-nums">{timeStr}</span>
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
                                    } else if (item.category === 'FUND') {
                                      setDetailFundItem({ ...item, canAct: true } as any);
                                      setStandaloneFundOnly(true);
                                      setFundApproveNote('');
                                    } else if (item.category === 'ADJUSTMENT') {
                                      onClose();
                                      window.location.hash = '#/attendance?tab=adjustment';
                                    } else if (item.category === 'LEAVE') {
                                      onClose();
                                      window.location.hash = '#/attendance?tab=leave';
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
                    className="w-full flex items-center justify-between rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 hover:border-slate-400 focus:outline-none focus:border-[#002060] cursor-pointer"
                  >
                    <span className={fundAccountantId ? 'font-semibold text-slate-800' : 'text-slate-400'}>
                      {(() => {
                        const sel = accountantOptionsList.find((u: any) => u.id === fundAccountantId);
                        return sel ? `${sel.name || sel.username}${sel.title ? ` (${sel.title})` : ''}` : '-- Chọn kế toán --';
                      })()}
                    </span>
                    <span className="material-symbols-outlined text-[16px] text-slate-400">
                      {fundAccDropdownOpen ? 'expand_less' : 'expand_more'}
                    </span>
                  </button>
                  {fundAccDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-[10050] text-xs">
                      {accountantOptionsList.length === 0 ? (
                        <div className="px-3 py-2 text-slate-400 italic text-center">Trống</div>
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
                      value={fundTransferAmount}
                      onChange={(e) => setFundTransferAmount(e.target.value)}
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
                        onChange={async (e) => {
                          const files = Array.from(e.target.files || []);
                          if (files.length === 0) return;
                          setFundUploadingUnc(true);
                          try {
                            const added: { name: string; url: string }[] = [];
                            for (const file of files) {
                              const ext = file.name.split('.').pop() || 'png';
                              const path = `unc/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
                              let uploadedUrl = '';
                              for (const bucket of ['task-attachments', 'documents', 'avatars']) {
                                const { error } = await supabase.storage.from(bucket).upload(path, file);
                                if (!error) {
                                  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
                                  if (pub?.publicUrl) {
                                    uploadedUrl = pub.publicUrl;
                                    break;
                                  }
                                }
                              }
                              if (!uploadedUrl) {
                                uploadedUrl = await new Promise<string>((resolve) => {
                                  const reader = new FileReader();
                                  reader.onload = () => resolve(String(reader.result || ''));
                                  reader.onerror = () => resolve('');
                                  reader.readAsDataURL(file);
                                });
                              }
                              if (uploadedUrl) added.push({ name: file.name, url: uploadedUrl });
                            }
                            if (added.length > 0) {
                              const next = [...fundTransferDocs, ...added];
                              setFundTransferDocs(next);
                              setFundTransferDocUrl(next.map((d) => d.url).join(','));
                              if (fundFormError) setFundFormError('');
                            }
                          } catch {} finally {
                            setFundUploadingUnc(false);
                            e.target.value = '';
                          }
                        }}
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
                    value={fundAccountantId || fr.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-[#002060]"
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
                    disabled={processingId === detailFundItem.id}
                    onClick={async () => {
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !fr.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      await handleAction(detailFundItem, true);
                      const targetId = detailFundItem?.raw?.id || detailFundItem?.id;
                      if (sigDataUrl && targetId) {
                        try {
                          const { data: latestRow } = await supabase.from('activity_logs').select('action').eq('id', targetId).single();
                          const latestObj = latestRow?.action ? (typeof latestRow.action === 'string' ? JSON.parse(latestRow.action) : latestRow.action) : (detailFundItem.raw || {});
                          if (fundSigAction === 'CHECK') latestObj.checkerSignature = sigDataUrl;
                          if (fundSigAction === 'APPROVE') latestObj.reviewerSignature = sigDataUrl;
                          if (fundSigAction === 'TRANSFER') latestObj.accountantSignature = sigDataUrl;
                          if (fundSigAction === 'RECEIVE') latestObj.receiverSignature = sigDataUrl;
                          await supabase.from('activity_logs').update({ action: JSON.stringify(latestObj) }).eq('id', targetId);
                          window.dispatchEvent(new CustomEvent('titsmart-fund-updated'));
                        } catch {}
                      }
                      setFundSigAction(null);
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
                    className="w-full flex items-center justify-between rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 hover:border-slate-400 focus:outline-none focus:border-[#002060] cursor-pointer"
                  >
                    <span className={fundAccountantId ? 'font-semibold text-slate-800' : 'text-slate-400'}>
                      {(() => {
                        const sel = accountantOptionsList.find((u: any) => u.id === fundAccountantId);
                        return sel ? `${sel.name || sel.username}${sel.title ? ` (${sel.title})` : ''}` : '-- Chọn kế toán --';
                      })()}
                    </span>
                    <span className="material-symbols-outlined text-[16px] text-slate-400">
                      {fundAccDropdownOpen ? 'expand_less' : 'expand_more'}
                    </span>
                  </button>
                  {fundAccDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-[10050] text-xs">
                      {accountantOptionsList.length === 0 ? (
                        <div className="px-3 py-2 text-slate-400 italic text-center">Trống</div>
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
                      value={fundTransferAmount}
                      onChange={(e) => setFundTransferAmount(e.target.value)}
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
                        onChange={async (e) => {
                          const files = Array.from(e.target.files || []);
                          if (files.length === 0) return;
                          setFundUploadingUnc(true);
                          try {
                            const added: { name: string; url: string }[] = [];
                            for (const file of files) {
                              const ext = file.name.split('.').pop() || 'png';
                              const path = `unc/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
                              let uploadedUrl = '';
                              for (const bucket of ['task-attachments', 'documents', 'avatars']) {
                                const { error } = await supabase.storage.from(bucket).upload(path, file);
                                if (!error) {
                                  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
                                  if (pub?.publicUrl) {
                                    uploadedUrl = pub.publicUrl;
                                    break;
                                  }
                                }
                              }
                              if (!uploadedUrl) {
                                uploadedUrl = await new Promise<string>((resolve) => {
                                  const reader = new FileReader();
                                  reader.onload = () => resolve(String(reader.result || ''));
                                  reader.onerror = () => resolve('');
                                  reader.readAsDataURL(file);
                                });
                              }
                              if (uploadedUrl) added.push({ name: file.name, url: uploadedUrl });
                            }
                            if (added.length > 0) {
                              const next = [...fundTransferDocs, ...added];
                              setFundTransferDocs(next);
                              setFundTransferDocUrl(next.map((d) => d.url).join(','));
                              if (fundFormError) setFundFormError('');
                            }
                          } catch {} finally {
                            setFundUploadingUnc(false);
                            e.target.value = '';
                          }
                        }}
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
                    value={fundAccountantId || fr.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-[#002060]"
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
                    disabled={processingId === detailFundItem.id}
                    onClick={async () => {
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !fr.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      await handleAction(detailFundItem, true);
                      const targetId = detailFundItem?.raw?.id || detailFundItem?.id;
                      if (sigDataUrl && targetId) {
                        try {
                          const { data: latestRow } = await supabase.from('activity_logs').select('action').eq('id', targetId).single();
                          const latestObj = latestRow?.action ? (typeof latestRow.action === 'string' ? JSON.parse(latestRow.action) : latestRow.action) : (detailFundItem.raw || {});
                          if (fundSigAction === 'CHECK') latestObj.checkerSignature = sigDataUrl;
                          if (fundSigAction === 'APPROVE') latestObj.reviewerSignature = sigDataUrl;
                          if (fundSigAction === 'TRANSFER') latestObj.accountantSignature = sigDataUrl;
                          if (fundSigAction === 'RECEIVE') latestObj.receiverSignature = sigDataUrl;
                          await supabase.from('activity_logs').update({ action: JSON.stringify(latestObj) }).eq('id', targetId);
                          window.dispatchEvent(new CustomEvent('titsmart-fund-updated'));
                        } catch {}
                      }
                      setFundSigAction(null);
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
                    className="w-full flex items-center justify-between rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 hover:border-slate-400 focus:outline-none focus:border-[#002060] cursor-pointer"
                  >
                    <span className={fundAccountantId ? 'font-semibold text-slate-800' : 'text-slate-400'}>
                      {(() => {
                        const sel = accountantOptionsList.find((u: any) => u.id === fundAccountantId);
                        return sel ? `${sel.name || sel.username}${sel.title ? ` (${sel.title})` : ''}` : '-- Chọn kế toán --';
                      })()}
                    </span>
                    <span className="material-symbols-outlined text-[16px] text-slate-400">
                      {fundAccDropdownOpen ? 'expand_less' : 'expand_more'}
                    </span>
                  </button>
                  {fundAccDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-[10050] text-xs">
                      {accountantOptionsList.length === 0 ? (
                        <div className="px-3 py-2 text-slate-400 italic text-center">Trống</div>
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
                      value={fundTransferAmount}
                      onChange={(e) => setFundTransferAmount(e.target.value)}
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
                        onChange={async (e) => {
                          const files = Array.from(e.target.files || []);
                          if (files.length === 0) return;
                          setFundUploadingUnc(true);
                          try {
                            const added: { name: string; url: string }[] = [];
                            for (const file of files) {
                              const ext = file.name.split('.').pop() || 'png';
                              const path = `unc/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
                              let uploadedUrl = '';
                              for (const bucket of ['task-attachments', 'documents', 'avatars']) {
                                const { error } = await supabase.storage.from(bucket).upload(path, file);
                                if (!error) {
                                  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
                                  if (pub?.publicUrl) {
                                    uploadedUrl = pub.publicUrl;
                                    break;
                                  }
                                }
                              }
                              if (!uploadedUrl) {
                                uploadedUrl = await new Promise<string>((resolve) => {
                                  const reader = new FileReader();
                                  reader.onload = () => resolve(String(reader.result || ''));
                                  reader.onerror = () => resolve('');
                                  reader.readAsDataURL(file);
                                });
                              }
                              if (uploadedUrl) added.push({ name: file.name, url: uploadedUrl });
                            }
                            if (added.length > 0) {
                              const next = [...fundTransferDocs, ...added];
                              setFundTransferDocs(next);
                              setFundTransferDocUrl(next.map((d) => d.url).join(','));
                              if (fundFormError) setFundFormError('');
                            }
                          } catch {} finally {
                            setFundUploadingUnc(false);
                            e.target.value = '';
                          }
                        }}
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
                    value={fundAccountantId || fr.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-[#002060]"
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
                    disabled={processingId === detailFundItem.id}
                    onClick={async () => {
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !fr.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      await handleAction(detailFundItem, true);
                      const targetId = detailFundItem?.raw?.id || detailFundItem?.id;
                      if (sigDataUrl && targetId) {
                        try {
                          const { data: latestRow } = await supabase.from('activity_logs').select('action').eq('id', targetId).single();
                          const latestObj = latestRow?.action ? (typeof latestRow.action === 'string' ? JSON.parse(latestRow.action) : latestRow.action) : (detailFundItem.raw || {});
                          if (fundSigAction === 'CHECK') latestObj.checkerSignature = sigDataUrl;
                          if (fundSigAction === 'APPROVE') latestObj.reviewerSignature = sigDataUrl;
                          if (fundSigAction === 'TRANSFER') latestObj.accountantSignature = sigDataUrl;
                          if (fundSigAction === 'RECEIVE') latestObj.receiverSignature = sigDataUrl;
                          await supabase.from('activity_logs').update({ action: JSON.stringify(latestObj) }).eq('id', targetId);
                          window.dispatchEvent(new CustomEvent('titsmart-fund-updated'));
                        } catch {}
                      }
                      setFundSigAction(null);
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
                    value={fundAccountantId || fr.accountantId || ''}
                    onChange={(e) => setFundAccountantId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-[#002060]"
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
                    disabled={processingId === detailFundItem.id}
                    onClick={async () => {
                      if (fundSigAction === 'APPROVE' && !fundAccountantId && !fr.accountantId) {
                        alert('Vui lòng chọn Kế toán xử lý chuyển khoản trước khi ký duyệt.');
                        return;
                      }
                      const sigDataUrl = fundSigCanvasRef.current?.toDataURL('image/png') || '';
                      await handleAction(detailFundItem, true);
                      const targetId = detailFundItem?.raw?.id || detailFundItem?.id;
                      if (sigDataUrl && targetId) {
                        try {
                          const { data: latestRow } = await supabase.from('activity_logs').select('action').eq('id', targetId).single();
                          const latestObj = latestRow?.action ? (typeof latestRow.action === 'string' ? JSON.parse(latestRow.action) : latestRow.action) : (detailFundItem.raw || {});
                          if (fundSigAction === 'CHECK') latestObj.checkerSignature = sigDataUrl;
                          if (fundSigAction === 'APPROVE') latestObj.reviewerSignature = sigDataUrl;
                          if (fundSigAction === 'TRANSFER') latestObj.accountantSignature = sigDataUrl;
                          if (fundSigAction === 'RECEIVE') latestObj.receiverSignature = sigDataUrl;
                          await supabase.from('activity_logs').update({ action: JSON.stringify(latestObj) }).eq('id', targetId);
                          window.dispatchEvent(new CustomEvent('titsmart-fund-updated'));
                        } catch {}
                      }
                      setFundSigAction(null);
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
      {processingId &&
        createPortal(
          <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 p-6 max-w-xs w-full text-center space-y-3">
              <div className="w-11 h-11 mx-auto rounded-full bg-blue-50 flex items-center justify-center">
                <div className="w-6 h-6 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
              </div>
              <div className="text-sm font-bold text-slate-800">Đang xử lý xác nhận</div>
              <div className="text-xs text-slate-500">Vui lòng đợi trong giây lát, hệ thống đang lưu chữ ký và trạng thái...</div>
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
    window.addEventListener('open-fund-request-review', handler);
    return () => window.removeEventListener('open-fund-request-review', handler);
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
        className={`fixed z-[9989] w-11 h-11 sm:w-12 sm:h-12 rounded-full sm:rounded-xl bg-blue-900 text-white shadow-xl flex items-center justify-center hover:bg-blue-800 hover:scale-105 active:scale-95 transition-[background-color,transform] duration-200 cursor-grab active:cursor-grabbing select-none overflow-visible border-2 border-white/20 ${displayPos ? '' : 'bottom-[calc(env(safe-area-inset-bottom,0px)+193px)] sm:bottom-24 right-3 sm:right-5'}`}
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
