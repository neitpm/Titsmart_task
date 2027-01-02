import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { PaymentRequest, PaymentRequestStatus, PaymentRequestType, Project, Engineer } from '../../types';
import { api } from '../../services/apiSupabase';
import { TabOverview, TabOverviewKpi, TabOverviewActionItem } from '../../components/common/TabOverview';
import { CustomSelect } from '../../components/common/CustomSelect';
import { Modal, MODAL_Z_INDEX } from '../../components/common/Modal';
import { uploadAttachment } from '../../utils/fileUploadHelper';
import { Toast } from '../../components/common/Toast';
import { hasPermission, isSystemAdmin, isDirector } from '../../services/authStore';
import { isHighestLevelPerson } from '../../utils/taskPermission';
import { useTableColumnResize } from '../../services/useTableColumnResize';
import { ColumnResizeHandle } from '../../components/common/ColumnResizeHandle';
import { StandardFilterToolbar } from '../../components/common/StandardFilterToolbar';
import { RowActionMenu } from '../../components/common/RowActionMenu';

// ─── Hạn mức thanh toán mặc định (cấu hình, không hard-code trong logic nghiệp vụ) ───
const DEFAULT_THRESHOLD = 5_000_000; // 5 triệu VNĐ
function getThreshold(): number {
  try {
    const v = localStorage.getItem('payment_threshold');
    if (v) return Number(v) || DEFAULT_THRESHOLD;
  } catch {}
  return DEFAULT_THRESHOLD;
}

interface PaymentRequestTabProps {
  user: any;
  projects: Project[];
  engineers: Engineer[];
  selectedProjectCode?: string;
  onSelectProjectCode?: (code: string) => void;
  onRequestCreatedOrUpdated?: () => void;
  onCreateExpenseFromPayment?: (payment: PaymentRequest) => void;
  onOpenFundRequestModal?: () => void;
  autoOpenCreateModal?: boolean;
  onCloseCreateModal?: () => void;
}

// ─── Nhận diện vai trò ───────────────────────────────────────────────────────
function checkIsAccountant(user: any): boolean {
  if (!user) return false;
  const r = (user.role || '').toLowerCase();
  const t = (user.title || '').toLowerCase();
  return r === 'accountant' || t.includes('kế toán');
}
function checkIsFundHolder(user: any, engineers: Engineer[]): boolean {
  if (!user) return false;
  const eng = engineers.find(e => e.id === user.id || (e as any).userId === user.id);
  if (!eng) return false;
  const r = (eng.role || '').toLowerCase();
  const t = (eng.title || '').toLowerCase();
  return r.includes('cầm quỹ') || t.includes('cầm quỹ') || r.includes('fund_holder') || t.includes('thủ quỹ');
}

// Kiểm tra kế toán hiện tại có đang nghỉ / vắng không
// Dựa trên leave records trong engineers (trường leaveStatus hoặc tương tự)
function isAccountantAbsent(engineers: Engineer[]): boolean {
  const today = new Date().toISOString().split('T')[0];
  const accountants = engineers.filter(e => {
    const r = (e.role || '').toLowerCase();
    const t = (e.title || '').toLowerCase();
    return r === 'accountant' || t.includes('kế toán');
  });
  if (accountants.length === 0) return false;
  // Nếu tất cả kế toán đều có leave record approved bao gồm hôm nay → vắng
  return accountants.every(acc => {
    const leaveEnd = (acc as any).leaveEndDate || (acc as any).leave_end_date;
    const leaveStart = (acc as any).leaveStartDate || (acc as any).leave_start_date;
    if (leaveStart && leaveEnd) {
      return today >= leaveStart && today <= leaveEnd;
    }
    return false;
  });
}

// ─── Nhãn trạng thái ─────────────────────────────────────────────────────────
const STATUS_LABELS: Record<PaymentRequestStatus, { label: string; badgeClass: string; icon: string }> = {
  DRAFT:                       { label: 'Nháp',                           badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',   icon: 'draft' },
  PENDING_FUND_PAYMENT:        { label: 'Chờ quỹ chi (≤ hạn mức)',        badgeClass: 'bg-slate-50 text-slate-800 border-slate-200',    icon: 'account_balance_wallet' },
  PENDING_ACCOUNTANT_APPROVAL: { label: 'Chờ kế toán duyệt',              badgeClass: 'bg-slate-50 text-slate-800 border-slate-200',    icon: 'pending_actions' },
  PENDING_DELEGATE_APPROVAL:   { label: 'KT vắng – Chờ duyệt thay',       badgeClass: 'bg-slate-50 text-amber-700 border-slate-200',    icon: 'swap_horiz' },
  PENDING_APPROVAL:            { label: 'Chờ duyệt',                      badgeClass: 'bg-slate-50 text-blue-700 border-slate-200',     icon: 'pending_actions' },
  NEED_MORE_INFO:              { label: 'Yêu cầu bổ sung',                badgeClass: 'bg-slate-50 text-amber-700 border-slate-200',    icon: 'info' },
  APPROVED:                    { label: 'Đã duyệt – Chờ chi quỹ',         badgeClass: 'bg-slate-50 text-blue-700 border-slate-200',     icon: 'check_circle' },
  PENDING_PAYMENT:             { label: 'Chờ chi quỹ',                    badgeClass: 'bg-slate-50 text-slate-800 border-slate-200',    icon: 'payments' },
  PAID:                        { label: 'Đã thanh toán',                  badgeClass: 'text-emerald-700',   icon: 'task_alt' },
  REJECTED:                    { label: 'Từ chối',                        badgeClass: 'text-rose-700',      icon: 'cancel' },
  CANCELLED:                   { label: 'Đã hủy',                         badgeClass: 'text-slate-500',     icon: 'block' },
};

const PAYMENT_TYPE_LABELS: Record<PaymentRequestType, string> = {
  supplier: 'Nhà cung cấp',
  advance_refund: 'Hoàn ứng nhân viên',
  subcontractor: 'Thuê ngoài / Nhà thầu phụ',
  other: 'Chi phí khác'
};

// ─── Approval Timeline Component ─────────────────────────────────────────────
const ApprovalTimeline: React.FC<{ req: PaymentRequest; threshold: number }> = ({ req, threshold }) => {
  const isSmall = req.totalAmount <= threshold;
  const steps = isSmall
    ? [
        { label: 'Người đề nghị tạo', status: 'done', icon: 'person', detail: req.creatorName },
        {
          label: 'Người cầm quỹ chi tiền',
          icon: 'account_balance_wallet',
          status: req.status === 'PAID' ? 'done' : req.status === 'PENDING_FUND_PAYMENT' ? 'active' : 'done',
          detail: req.fundHolderName || (req.status === 'PAID' ? 'Đã chi' : 'Đang chờ')
        },
        { label: 'Hoàn tất', icon: 'task_alt', status: req.status === 'PAID' ? 'done' : 'pending', detail: req.fundConfirmedAt ? req.fundConfirmedAt.slice(0, 10) : '' }
      ]
    : [
        { label: 'Người đề nghị tạo', icon: 'person', status: 'done', detail: req.creatorName },
        {
          label: req.status === 'PENDING_DELEGATE_APPROVAL' ? 'Cấp trên KT duyệt thay' : 'Kế toán duyệt',
          icon: req.status === 'PENDING_DELEGATE_APPROVAL' ? 'swap_horiz' : 'fact_check',
          status: ['APPROVED', 'PENDING_PAYMENT', 'PAID'].includes(req.status) ? 'done'
            : ['PENDING_ACCOUNTANT_APPROVAL', 'PENDING_DELEGATE_APPROVAL'].includes(req.status) ? 'active' : 'pending',
          detail: req.delegateApproverName || req.approverName || ''
        },
        {
          label: 'Người cầm quỹ chi tiền',
          icon: 'account_balance_wallet',
          status: req.status === 'PAID' ? 'done' : ['APPROVED', 'PENDING_PAYMENT'].includes(req.status) ? 'active' : 'pending',
          detail: req.fundHolderName || ''
        },
        { label: 'Hoàn tất', icon: 'task_alt', status: req.status === 'PAID' ? 'done' : 'pending', detail: req.fundConfirmedAt ? req.fundConfirmedAt.slice(0, 10) : '' }
      ];

  if (['REJECTED', 'CANCELLED'].includes(req.status)) {
    return (
      <div /* allow-badge-border */ className="flex items-center gap-2 p-2 bg-rose-50 rounded-lg border border-rose-200 text-xs text-rose-700 font-semibold">
        <span className="material-symbols-outlined text-[16px]">cancel</span>
        {req.status === 'REJECTED' ? `Đã từ chối${req.rejectReason ? `: ${req.rejectReason}` : ''}` : 'Đã hủy'}
      </div>
    );
  }

  return (
    <div className="flex items-start gap-0">
      {steps.map((step, i) => (
        <div key={i} className="flex-1 flex flex-col items-center">
          <div className="flex items-center w-full">
            <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
              step.status === 'done' ? 'bg-emerald-500 text-white' :
              step.status === 'active' ? 'bg-blue-500 text-white animate-pulse' :
              'bg-slate-200 text-slate-500'
            }`}>
              <span className="material-symbols-outlined text-[13px]">{step.status === 'done' ? 'check' : step.icon}</span>
            </div>
            {i < steps.length - 1 && (
              <div className={`flex-1 h-0.5 ${step.status === 'done' ? 'bg-emerald-400' : 'bg-slate-200'}`} />
            )}
          </div>
          <div className="mt-1 text-center">
            <div className={`text-[11px] font-bold ${step.status === 'active' ? 'text-blue-600' : step.status === 'done' ? 'text-emerald-600' : 'text-slate-500'}`}>
              {step.label}
            </div>
            {step.detail && <div className="text-[11px] text-slate-500 mt-0.5">{step.detail}</div>}
          </div>
        </div>
      ))}
    </div>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────
export const PaymentRequestTab: React.FC<PaymentRequestTabProps> = ({
  user,
  projects,
  engineers,
  selectedProjectCode = '',
  onSelectProjectCode,
  onRequestCreatedOrUpdated,
  onCreateExpenseFromPayment,
  onOpenFundRequestModal,
  autoOpenCreateModal = false,
  onCloseCreateModal
}) => {
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'warning' } | null>(null);
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' | 'error' = 'success') => {
    setToast({ message, type: type === 'error' ? 'warning' : type });
  };

  const [isCreateTypeSheetOpen, setIsCreateTypeSheetOpen] = useState(false);
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const createMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target as Node)) {
        setShowCreateMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [requests, setRequests] = useState<PaymentRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Hạn mức cấu hình
  const [threshold, setThreshold] = useState<number>(getThreshold());

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterProject, setFilterProject] = useState(selectedProjectCode || 'all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  // Tabs: "all" | "mine" | "need_action"
  const [activeTab, setActiveTab] = useState<'all' | 'mine' | 'need_action'>('all');

  const defaultColWidths = useMemo(() => ({
    col_code: 96,
    col_due_date: 88,
    col_project: 132,
    col_recipient: 155,
    col_content: 210,
    col_amount: 118,
    col_status: 120,
    col_requester: 105,
    col_action: 48,
  }), []);

  const { widths: colWidths, startResize: startColResize, resetWidths: resetColWidths } = useTableColumnResize({
    tableId: 'table_payment_requests_v2',
    defaultWidths: defaultColWidths,
  });

  // Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(autoOpenCreateModal);
  useEffect(() => {
    if (autoOpenCreateModal) setIsCreateModalOpen(true);
  }, [autoOpenCreateModal]);

  const [detailModalRequest, setDetailModalRequest] = useState<PaymentRequest | null>(null);
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);
  const [isUploadingSupplementUnc, setIsUploadingSupplementUnc] = useState(false);
  const [actionReasonModal, setActionReasonModal] = useState<{
    isOpen: boolean;
    type: 'REJECT' | 'NEED_MORE_INFO';
    requestId: string;
    reason: string;
  }>({ isOpen: false, type: 'REJECT', requestId: '', reason: '' });

  // Fund Payment Confirmation Modal
  const [fundModal, setFundModal] = useState<{
    isOpen: boolean;
    request: PaymentRequest | null;
    docUrl: string;
    docName: string;
    note: string;
    isUploading: boolean;
  }>({ isOpen: false, request: null, docUrl: '', docName: '', note: '', isUploading: false });

  // Form state
  const [formData, setFormData] = useState<{
    projectCode: string;
    paymentType: PaymentRequestType;
    recipientName: string;
    content: string;
    amount: number;
    vatAmount: number;
    paymentMethod: 'bank_transfer' | 'cash';
    bankName: string;
    bankAccountNumber: string;
    bankAccountHolder: string;
    dueDate: string;
    note: string;
    linkedFundRequestId: string;
    linkedContractNumber: string;
    attachments: { name: string; url: string; size?: number }[];
  }>({
    projectCode: selectedProjectCode || 'COMPANY',
    paymentType: 'supplier',
    recipientName: '',
    content: '',
    amount: 0,
    vatAmount: 0,
    paymentMethod: 'bank_transfer',
    bankName: '',
    bankAccountNumber: '',
    bankAccountHolder: '',
    dueDate: new Date().toISOString().split('T')[0],
    note: '',
    linkedFundRequestId: '',
    linkedContractNumber: '',
    attachments: []
  });

  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (selectedProjectCode) {
      setFilterProject(selectedProjectCode);
      setFormData(prev => ({ ...prev, projectCode: selectedProjectCode }));
    }
  }, [selectedProjectCode]);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.paymentRequests.getAll();
      setRequests(data);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải danh sách yêu cầu thanh toán');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchRequests(); }, [fetchRequests]);

  // ─── Vai trò hiện tại ───────────────────────────────────────────────────────
  const isSysAdmin   = isSystemAdmin(user);
  const isDir        = isDirector(user);
  const isAccountant = checkIsAccountant(user);
  const isFundHolder = checkIsFundHolder(user, engineers);
  const accountantAbsent = isAccountantAbsent(engineers);

  // Cấp trên kế toán: Director hoặc SysAdmin (khi kế toán vắng mặt)
  const isAccountantSuperior = (isSysAdmin || isDir) && !isAccountant;

  // ─── Logic phân luồng ────────────────────────────────────────────────────────
  // Khi gửi yêu cầu: quyết định trạng thái ban đầu dựa trên hạn mức
  const getInitialStatus = (totalAmount: number): PaymentRequestStatus => {
    if (totalAmount <= threshold) return 'PENDING_FUND_PAYMENT';
    if (accountantAbsent) return 'PENDING_DELEGATE_APPROVAL';
    return 'PENDING_ACCOUNTANT_APPROVAL';
  };

  // ─── Quyền hành động ────────────────────────────────────────────────────────
  // Kế toán duyệt yêu cầu > hạn mức
  const canAccountantApprove = (req: PaymentRequest) =>
    (isSysAdmin || isAccountant) && req.status === 'PENDING_ACCOUNTANT_APPROVAL' && req.creatorId !== user?.id;

  // Cấp trên duyệt thay khi kế toán vắng
  const canDelegateApprove = (req: PaymentRequest) =>
    (isSysAdmin || isAccountantSuperior) && req.status === 'PENDING_DELEGATE_APPROVAL' && req.creatorId !== user?.id;

  // Người cầm quỹ xác nhận chi tiền
  const canFundHolderPay = (req: PaymentRequest) =>
    (isSysAdmin || isFundHolder) &&
    ['PENDING_FUND_PAYMENT', 'APPROVED', 'PENDING_PAYMENT'].includes(req.status);

  // Quyền từ chối / bổ sung: kế toán hoặc cấp trên (khi có thể duyệt)
  const canRejectOrNeedInfo = (req: PaymentRequest) =>
    canAccountantApprove(req) || canDelegateApprove(req) || (isSysAdmin || isDir);

  // ─── Filtered list ───────────────────────────────────────────────────────────
  const filteredRequests = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    return requests.filter(req => {
      // Tab filter
      if (activeTab === 'mine' && req.creatorId !== user?.id) return false;
      if (activeTab === 'need_action') {
        const myAction =
          canAccountantApprove(req) || canDelegateApprove(req) || canFundHolderPay(req) ||
          (req.status === 'NEED_MORE_INFO' && req.creatorId === user?.id);
        if (!myAction) return false;
      }

      // Visibility: nhân viên thường chỉ thấy đơn của mình
      if (!isSysAdmin && !isDir && !isAccountant && !isFundHolder && activeTab === 'all') {
        if (req.creatorId !== user?.id) return false;
      }

      if (filterProject !== 'all' && req.projectCode !== filterProject) return false;

      if (filterStatus !== 'all') {
        if (filterStatus === 'OVERDUE') {
          if (['PAID', 'REJECTED', 'CANCELLED'].includes(req.status)) return false;
          if (!req.dueDate || req.dueDate >= today) return false;
        } else if (req.status !== filterStatus) return false;
      }

      if (filterType !== 'all' && req.paymentType !== filterType) return false;
      if (filterDateFrom && req.dueDate < filterDateFrom) return false;
      if (filterDateTo && req.dueDate > filterDateTo) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        if (
          !req.code?.toLowerCase().includes(q) &&
          !req.recipientName?.toLowerCase().includes(q) &&
          !req.content?.toLowerCase().includes(q) &&
          !req.creatorName?.toLowerCase().includes(q)
        ) return false;
      }
      return true;
    });
  }, [requests, user, isSysAdmin, isDir, isAccountant, isFundHolder, filterProject, filterStatus, filterType, filterDateFrom, filterDateTo, searchQuery, activeTab]);

  // ─── KPIs ───────────────────────────────────────────────────────────────────
  const kpis = useMemo<TabOverviewKpi[]>(() => {
    const today = new Date().toISOString().split('T')[0];
    const cm = today.slice(0, 7);

    let waitFund = 0, waitFundAmt = 0;
    let waitAccountant = 0, waitAccountantAmt = 0;
    let waitDelegate = 0, waitDelegateAmt = 0;
    let overdue = 0, overdueAmt = 0;
    let paidMonth = 0, paidMonthAmt = 0;

    requests.forEach(r => {
      const tot = Number(r.totalAmount) || 0;
      if (['PENDING_FUND_PAYMENT', 'PENDING_PAYMENT', 'APPROVED'].includes(r.status)) { waitFund++; waitFundAmt += tot; }
      if (r.status === 'PENDING_ACCOUNTANT_APPROVAL') { waitAccountant++; waitAccountantAmt += tot; }
      if (r.status === 'PENDING_DELEGATE_APPROVAL') { waitDelegate++; waitDelegateAmt += tot; }
      if (!['PAID', 'REJECTED', 'CANCELLED'].includes(r.status) && r.dueDate && r.dueDate < today) { overdue++; overdueAmt += tot; }
      if (r.status === 'PAID' && (r.fundConfirmedAt || r.paidAt || '').slice(0, 7) === cm) { paidMonth++; paidMonthAmt += tot; }
    });

    return [
      { id: 'PENDING_FUND', label: 'Chờ quỹ chi', value: `${waitFundAmt.toLocaleString('vi-VN')} đ`, subValue: `${waitFund} yêu cầu`, tone: 'info', active: filterStatus === 'PENDING_FUND_PAYMENT', onClick: () => setFilterStatus(p => p === 'PENDING_FUND_PAYMENT' ? 'all' : 'PENDING_FUND_PAYMENT') },
      { id: 'PENDING_ACCOUNTANT_APPROVAL', label: 'Chờ kế toán duyệt', value: `${waitAccountantAmt.toLocaleString('vi-VN')} đ`, subValue: `${waitAccountant} yêu cầu`, tone: 'warning', active: filterStatus === 'PENDING_ACCOUNTANT_APPROVAL', onClick: () => setFilterStatus(p => p === 'PENDING_ACCOUNTANT_APPROVAL' ? 'all' : 'PENDING_ACCOUNTANT_APPROVAL') },
      { id: 'PENDING_DELEGATE', label: 'KT vắng – Chờ duyệt thay', value: `${waitDelegateAmt.toLocaleString('vi-VN')} đ`, subValue: `${waitDelegate} yêu cầu`, tone: 'warning', active: filterStatus === 'PENDING_DELEGATE_APPROVAL', onClick: () => setFilterStatus(p => p === 'PENDING_DELEGATE_APPROVAL' ? 'all' : 'PENDING_DELEGATE_APPROVAL') },
      { id: 'OVERDUE', label: 'Quá hạn thanh toán', value: `${overdueAmt.toLocaleString('vi-VN')} đ`, subValue: `${overdue} yêu cầu`, tone: 'danger', active: filterStatus === 'OVERDUE', onClick: () => setFilterStatus(p => p === 'OVERDUE' ? 'all' : 'OVERDUE') },
      { id: 'PAID', label: `Đã TT tháng ${cm.slice(5)}`, value: `${paidMonthAmt.toLocaleString('vi-VN')} đ`, subValue: `${paidMonth} yêu cầu`, tone: 'success', active: filterStatus === 'PAID', onClick: () => setFilterStatus(p => p === 'PAID' ? 'all' : 'PAID') },
    ];
  }, [requests, filterStatus]);

  // ─── Action Items ────────────────────────────────────────────────────────────
  const actionItems = useMemo<TabOverviewActionItem[]>(() => {
    const today = new Date().toISOString().split('T')[0];
    const items: TabOverviewActionItem[] = [];
    requests.forEach(r => {
      const tot = Number(r.totalAmount) || 0;
      if (r.status === 'NEED_MORE_INFO' && r.creatorId === user?.id) {
        items.push({ id: r.id, title: `${r.code}: Cần bổ sung hồ sơ`, subtitle: `Lý do: ${r.moreInfoReason || 'Thiếu chứng từ'} • ${tot.toLocaleString('vi-VN')} đ`, badge: 'Bổ sung TT', badgeTone: 'warning', onClick: () => setDetailModalRequest(r) });
      } else if (canAccountantApprove(r) || canDelegateApprove(r)) {
        items.push({ id: r.id, title: `${r.code}: Cần duyệt`, subtitle: `${r.recipientName} • ${tot.toLocaleString('vi-VN')} đ`, badge: r.status === 'PENDING_DELEGATE_APPROVAL' ? 'Duyệt thay' : 'Duyệt', badgeTone: 'warning', onClick: () => setDetailModalRequest(r) });
      } else if (canFundHolderPay(r)) {
        items.push({ id: r.id, title: `${r.code}: Cần chi quỹ`, subtitle: `${r.recipientName} • ${tot.toLocaleString('vi-VN')} đ`, badge: 'Chi quỹ', badgeTone: 'info', onClick: () => setDetailModalRequest(r) });
      } else if (!['PAID', 'REJECTED', 'CANCELLED'].includes(r.status) && r.dueDate && r.dueDate < today) {
        items.push({ id: r.id, title: `${r.code}: Quá hạn thanh toán`, subtitle: `Hạn: ${r.dueDate} • ${tot.toLocaleString('vi-VN')} đ`, badge: 'Quá hạn', badgeTone: 'danger', onClick: () => setDetailModalRequest(r) });
      }
    });
    return items.slice(0, 6);
  }, [requests, user]);

  // ─── Chart ───────────────────────────────────────────────────────────────────
  const chartData = useMemo(() => {
    const monthMap: Record<string, { month: string; requested: number; paid: number }> = {};
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthMap[mStr] = { month: `T${d.getMonth() + 1}`, requested: 0, paid: 0 };
    }
    requests.forEach(r => {
      const tot = Number(r.totalAmount) || 0;
      const cMonth = (r.createdAt || '').slice(0, 7);
      if (monthMap[cMonth]) monthMap[cMonth].requested += tot;
      if (r.status === 'PAID') {
        const pMonth = (r.fundConfirmedAt || r.paidAt || r.dueDate || '').slice(0, 7);
        if (monthMap[pMonth]) monthMap[pMonth].paid += tot;
      }
    });
    return Object.values(monthMap);
  }, [requests]);

  // ─── Attachment Upload ────────────────────────────────────────────────────────
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploadingAttachment(true);
    try {
      const newAttachments = [...formData.attachments];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const res = await uploadAttachment(file, 'payment_requests');
        newAttachments.push({ name: file.name, url: res.url, size: file.size });
      }
      setFormData(prev => ({ ...prev, attachments: newAttachments }));
      triggerToast('Tải lên chứng từ thành công', 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Lỗi khi tải file chứng từ', 'error');
    } finally {
      setIsUploadingAttachment(false);
      e.target.value = '';
    }
  };

  // ─── Create ───────────────────────────────────────────────────────────────────
  const handleSubmitCreate = async (asDraft: boolean) => {
    if (!formData.recipientName.trim()) { triggerToast('Vui lòng nhập Nhà cung cấp hoặc người nhận tiền', 'error'); return; }
    if (!formData.content.trim()) { triggerToast('Vui lòng nhập Nội dung thanh toán', 'error'); return; }
    if (formData.amount <= 0) { triggerToast('Vui lòng nhập Số tiền đề nghị thanh toán lớn hơn 0', 'error'); return; }

    setSubmitting(true);
    try {
      const totalAmount = formData.amount + formData.vatAmount;
      const selectedProj = projects.find(p => p.code === formData.projectCode || p.id === formData.projectCode);

      if (editingRequestId) {
        await api.paymentRequests.update(
          editingRequestId,
          {
            ...formData,
            projectName: selectedProj?.name || (formData.projectCode === 'COMPANY' ? 'Chi phí công ty' : formData.projectCode),
            amountThreshold: threshold,
          },
          {
            action: 'Chỉnh sửa nội dung phiếu yêu cầu thanh toán',
            actorId: user?.id || '',
            actorName: user?.name || user?.username || 'Nhân sự',
            actorRole: user?.title || user?.role || 'Nhân viên',
            timestamp: new Date().toISOString(),
          }
        );
        triggerToast('Đã cập nhật phiếu yêu cầu thanh toán!', 'success');
        setEditingRequestId(null);
        setIsCreateModalOpen(false);
        setFormData({ projectCode: selectedProjectCode || 'COMPANY', paymentType: 'supplier', recipientName: '', content: '', amount: 0, vatAmount: 0, paymentMethod: 'bank_transfer', bankName: '', bankAccountNumber: '', bankAccountHolder: '', dueDate: new Date().toISOString().split('T')[0], note: '', linkedFundRequestId: '', linkedContractNumber: '', attachments: [] });
        fetchRequests();
        onRequestCreatedOrUpdated?.();
        return;
      }

      const initialStatus: PaymentRequestStatus = asDraft ? 'DRAFT' : getInitialStatus(totalAmount);

      await api.paymentRequests.create({
        ...formData,
        projectName: selectedProj?.name || (formData.projectCode === 'COMPANY' ? 'Chi phí công ty' : formData.projectCode),
        status: initialStatus,
        amountThreshold: threshold,
        creatorId: user?.id || '',
        creatorName: user?.name || user?.username || 'Nhân sự',
        creatorTitle: user?.title || user?.role || 'Nhân viên'
      });

      let msg = asDraft ? 'Đã lưu bản nháp' : 'Đã gửi yêu cầu thanh toán';
      if (!asDraft) {
        if (initialStatus === 'PENDING_FUND_PAYMENT') msg += ' → Chờ người cầm quỹ chi';
        else if (initialStatus === 'PENDING_ACCOUNTANT_APPROVAL') msg += ' → Chờ kế toán duyệt';
        else if (initialStatus === 'PENDING_DELEGATE_APPROVAL') msg += ' → Kế toán vắng, chờ cấp trên duyệt thay';
      }
      triggerToast(msg, 'success');
      setIsCreateModalOpen(false);
      setFormData({ projectCode: selectedProjectCode || 'COMPANY', paymentType: 'supplier', recipientName: '', content: '', amount: 0, vatAmount: 0, paymentMethod: 'bank_transfer', bankName: '', bankAccountNumber: '', bankAccountHolder: '', dueDate: new Date().toISOString().split('T')[0], note: '', linkedFundRequestId: '', linkedContractNumber: '', attachments: [] });
      fetchRequests();
      onRequestCreatedOrUpdated?.();
    } catch (err: any) {
      triggerToast(err?.message || 'Lỗi khi tạo yêu cầu thanh toán', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Kế toán / Cấp trên duyệt ────────────────────────────────────────────────
  const handleApproveByAccountant = async (req: PaymentRequest, isDelegate = false) => {
    const nowIso = new Date().toISOString();
    try {
      await api.paymentRequests.update(req.id, {
        status: 'APPROVED',
        approverId: user?.id,
        approverName: user?.name || user?.username,
        approverTitle: user?.title || user?.role,
        approvedAt: nowIso,
        ...(isDelegate ? { delegateApproverId: user?.id, delegateApproverName: user?.name || user?.username, delegateApprovedAt: nowIso } : {})
      }, {
        action: isDelegate ? 'Cấp trên duyệt thay (kế toán vắng)' : 'Kế toán duyệt yêu cầu thanh toán',
        actorId: user?.id || '',
        actorName: user?.name || user?.username || 'Người duyệt',
        actorRole: isDelegate ? 'Cấp trên Kế toán' : 'Kế toán',
        timestamp: nowIso
      });
      triggerToast('Đã duyệt. Chuyển sang Chờ người cầm quỹ chi tiền.', 'success');
      fetchRequests();
      setDetailModalRequest(null);
    } catch (err: any) {
      triggerToast(err?.message || 'Lỗi khi duyệt yêu cầu', 'error');
    }
  };

  // ─── Từ chối / Yêu cầu bổ sung ───────────────────────────────────────────────
  const handleRejectOrNeedInfo = async () => {
    if (!actionReasonModal.reason.trim()) { triggerToast('Vui lòng nhập lý do cụ thể', 'error'); return; }
    const nowIso = new Date().toISOString();
    const isReject = actionReasonModal.type === 'REJECT';
    try {
      await api.paymentRequests.update(actionReasonModal.requestId, {
        status: isReject ? 'REJECTED' : 'NEED_MORE_INFO',
        ...(isReject ? { rejectReason: actionReasonModal.reason, rejectedBy: user?.name || user?.username, rejectedAt: nowIso }
                     : { moreInfoReason: actionReasonModal.reason, moreInfoRequestedBy: user?.name || user?.username, moreInfoRequestedAt: nowIso })
      }, {
        action: isReject ? 'Từ chối yêu cầu thanh toán' : 'Yêu cầu bổ sung hồ sơ chứng từ',
        actorId: user?.id || '',
        actorName: user?.name || user?.username || 'Người duyệt',
        actorRole: user?.title || 'Người xử lý',
        timestamp: nowIso,
        note: actionReasonModal.reason
      });
      triggerToast(isReject ? 'Đã từ chối yêu cầu thanh toán' : 'Đã gửi yêu cầu bổ sung thông tin', 'success');
      setActionReasonModal({ isOpen: false, type: 'REJECT', requestId: '', reason: '' });
      fetchRequests();
      setDetailModalRequest(null);
    } catch (err: any) {
      triggerToast(err?.message || 'Lỗi khi xử lý thao tác', 'error');
    }
  };

  // ─── Người cầm quỹ xác nhận đã chi ──────────────────────────────────────────
  const handleConfirmFundPaid = async () => {
    if (!fundModal.request) return;
    const req = fundModal.request;
    const nowIso = new Date().toISOString();
    try {
      await api.paymentRequests.update(req.id, {
        status: 'PAID',
        fundHolderId: user?.id,
        fundHolderName: user?.name || user?.username,
        fundConfirmedAt: nowIso,
        fundConfirmedNote: fundModal.note,
        fundDocUrl: fundModal.docUrl,
        fundDocName: fundModal.docName,
        // Tương thích backward
        paidAt: nowIso,
        paymentDocUrl: fundModal.docUrl,
        paymentDocName: fundModal.docName,
        paymentNote: fundModal.note
      }, {
        action: 'Người cầm quỹ xác nhận đã chi tiền',
        actorId: user?.id || '',
        actorName: user?.name || user?.username || 'Người cầm quỹ',
        actorRole: 'Người cầm quỹ',
        timestamp: nowIso,
        note: fundModal.note,
        attachmentUrl: fundModal.docUrl
      });
      triggerToast(`Đã xác nhận chi ${req.totalAmount.toLocaleString('vi-VN')} đ cho ${req.recipientName}`, 'success');
      setFundModal({ isOpen: false, request: null, docUrl: '', docName: '', note: '', isUploading: false });
      fetchRequests();
      setDetailModalRequest(null);
      if (onCreateExpenseFromPayment) onCreateExpenseFromPayment({ ...req, status: 'PAID', paidAt: nowIso });
    } catch (err: any) {
      triggerToast(err?.message || 'Lỗi khi xác nhận thanh toán', 'error');
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────────
  const needActionCount = useMemo(() => requests.filter(r =>
    canAccountantApprove(r) || canDelegateApprove(r) || canFundHolderPay(r) ||
    (r.status === 'NEED_MORE_INFO' && r.creatorId === user?.id)
  ).length, [requests, user]);

  return (
    <div className="flex flex-col flex-1 h-full w-full bg-slate-50 overflow-hidden">

      {/* ── 1. OVERVIEW ── */}
      <TabOverview
        kpis={kpis}
        loading={loading}
        error={error}
        onRetry={fetchRequests}
        chartTitle="TỔNG GIÁ TRỊ ĐỀ NGHỊ & THỰC CHI (6 THÁNG GẦN NHẤT)"
        hasChartData={chartData.length > 0}
        chartContent={
          <div className="h-44 w-full flex items-end gap-3 pt-6 pb-2 px-4">
            {chartData.map((item, idx) => {
              const maxVal = Math.max(...chartData.map(d => Math.max(d.requested, d.paid)), 1000000);
              const reqH = Math.min(100, Math.max(5, (item.requested / maxVal) * 100));
              const paidH = Math.min(100, Math.max(5, (item.paid / maxVal) * 100));
              return (
                <div key={idx} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                  <div className="w-full flex items-end justify-center gap-1.5 h-32">
                    <div style={{ height: `${reqH}%` }} className="w-1/2 max-w-[24px] bg-amber-400 rounded-t transition-all hover:opacity-80 relative group">
                      <div className="absolute -top-7 left-1/2 -translate-x-1/2 hidden group-hover:block bg-slate-800 text-white text-[11px] py-0.5 px-1.5 rounded whitespace-nowrap z-20">Đề nghị: {item.requested.toLocaleString('vi-VN')} đ</div>
                    </div>
                    <div style={{ height: `${paidH}%` }} className="w-1/2 max-w-[24px] bg-emerald-500 rounded-t transition-all hover:opacity-80 relative group">
                      <div className="absolute -top-7 left-1/2 -translate-x-1/2 hidden group-hover:block bg-slate-800 text-white text-[11px] py-0.5 px-1.5 rounded whitespace-nowrap z-20">Thực chi: {item.paid.toLocaleString('vi-VN')} đ</div>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500">{item.month}</span>
                </div>
              );
            })}
          </div>
        }
        actionTitle="YÊU CẦU CẦN XỬ LÝ NGAY"
        actionItems={actionItems}
        emptyActionText="Không có yêu cầu nào cần xử lý gấp."
      />

      {/* ── 2. TOOLBAR ── */}
      <StandardFilterToolbar
        totalCount={filteredRequests.length}
        totalCountLabel="yêu cầu"
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Tìm mã, NCC, nội dung..."
        onResetColumnWidths={resetColWidths}
        selectFilters={[
          ...(!selectedProjectCode ? [{
            id: 'project',
            label: 'Dự án',
            value: filterProject,
            onChange: (val: string) => {
              setFilterProject(val);
              if (onSelectProjectCode && val !== 'all') onSelectProjectCode(val);
            },
            options: [
              { value: 'all', label: 'Tất cả dự án' },
              { value: 'COMPANY', label: 'Chi phí công ty' },
              ...projects.map(p => ({ value: p.code, label: p.name || p.code })),
            ],
            minWidth: 'min-w-[100px]',
            maxWidth: 'max-w-[150px]',
          }] : []),
          {
            id: 'type',
            label: 'Loại',
            value: filterType,
            onChange: setFilterType,
            options: [
              { value: 'all', label: 'Tất cả loại' },
              ...Object.entries(PAYMENT_TYPE_LABELS).map(([k, v]) => ({ value: k, label: v })),
            ],
            minWidth: 'min-w-[80px]',
            maxWidth: 'max-w-[120px]',
          },
          {
            id: 'status',
            label: 'Trạng thái',
            value: filterStatus,
            onChange: setFilterStatus,
            options: [
              { value: 'all', label: 'Tất cả trạng thái' },
              { value: 'OVERDUE', label: 'Quá hạn' },
              ...Object.entries(STATUS_LABELS).map(([k, v]) => ({ value: k, label: v.label })),
            ],
            minWidth: 'min-w-[90px]',
            maxWidth: 'max-w-[140px]',
          },
        ]}
        dateRange={{
          label: 'Hạn TT',
          fromDate: filterDateFrom,
          toDate: filterDateTo,
          onFromChange: setFilterDateFrom,
          onToChange: setFilterDateTo,
        }}
        onResetFilters={() => {
          setSearchQuery('');
          setFilterProject('all');
          setFilterStatus('all');
          setFilterType('all');
          setFilterDateFrom('');
          setFilterDateTo('');
        }}
        actionButtons={
          <div className="relative shrink-0 no-drag-region electron-no-drag" ref={createMenuRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowCreateMenu(v => !v);
              }}
              className="flex items-center gap-1.5 bg-[#002060] hover:bg-blue-900 text-white font-bold px-3 py-1.5 rounded-lg text-xs transition-all shadow-2xs cursor-pointer h-8 shrink-0 active:scale-95"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              <span className="hidden sm:inline">Tạo yêu cầu</span>
              <span className="sm:hidden">Yêu cầu</span>
              <span className="material-symbols-outlined text-[14px]">expand_more</span>
            </button>
            {showCreateMenu && (
              <div
                onMouseDown={(e) => e.stopPropagation()}
                className="absolute right-0 top-full mt-1.5 z-[99999] w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-md animate-in fade-in zoom-in duration-100 no-drag-region electron-no-drag"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowCreateMenu(false);
                    if (onOpenFundRequestModal) {
                      onOpenFundRequestModal();
                    } else {
                      triggerToast('Đang mở form Yêu cầu Cấp quỹ...', 'info');
                    }
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold text-blue-700 hover:bg-blue-50 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px] text-blue-600">account_balance_wallet</span>
                  <span>Yêu cầu Cấp quỹ</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowCreateMenu(false);
                    setIsCreateModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold text-indigo-700 hover:bg-indigo-50 cursor-pointer transition-colors border-t border-slate-100 mt-1 pt-1.5"
                >
                  <span className="material-symbols-outlined text-[18px] text-indigo-600">payments</span>
                  <span>Yêu cầu Thanh toán / Chi NCC</span>
                </button>
              </div>
            )}
          </div>
        }
      >
        {/* Sub-tabs phân loại yêu cầu */}
        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg shrink-0">
          {(['all', 'mine', 'need_action'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-2.5 py-1 rounded-md font-semibold text-xs transition-all ${activeTab === tab ? 'bg-white shadow-2xs text-primary font-bold' : 'text-slate-500 hover:text-slate-700'}`}
            >
              {tab === 'all' ? 'Tất cả' : tab === 'mine' ? 'Của tôi' : `Cần xử lý${needActionCount > 0 ? ` (${needActionCount})` : ''}`}
            </button>
          ))}
        </div>
      </StandardFilterToolbar>

      {/* MOBILE PAYMENT REQUEST LIST (Master Spec Redesign) */}
      <div className="md:hidden flex-1 overflow-y-auto bg-slate-50 p-2 space-y-2.5 pb-20 custom-scrollbar">
        {/* Section Header Banner (Amber bg for pending count) */}
        {(() => {
          const pendingCount = filteredRequests.filter(r => r.status.includes('PENDING')).length;
          return (
            <div /* allow-badge-border */ className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between text-xs font-bold text-amber-900 shadow-2xs">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-amber-600 text-lg">pending_actions</span>
                <span>{pendingCount} yêu cầu chi đang chờ duyệt</span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 font-sans tabular-nums text-[11px] font-black">
                {pendingCount}
              </span>
            </div>
          );
        })()}

        {filteredRequests.length === 0 ? (
          <div className="py-12 text-center text-slate-500 bg-white rounded-lg border border-slate-200 shadow-2xs">
            <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
              payments
            </span>
            <span className="text-xs font-medium">Không tìm thấy yêu cầu thanh toán nào.</span>
          </div>
        ) : (
          filteredRequests.map((req) => {
            const statusMeta = STATUS_LABELS[req.status] || STATUS_LABELS.DRAFT;
            const canApprove = canAccountantApprove(req) || canDelegateApprove(req);
            const canPay = canFundHolderPay(req);

            return (
              <div
                key={req.id}
                onClick={() => setDetailModalRequest(req)}
                className="bg-white border border-slate-200 rounded-lg p-3.5 shadow-2xs space-y-2 active:scale-98 transition-all cursor-pointer relative"
              >
                {/* Row 1: Code & Recipient / Subject */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <span className="font-sans tabular-nums font-bold text-xs text-primary shrink-0">
                      {req.code}
                    </span>
                    <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                      {req.content || req.recipientName}
                    </h4>
                  </div>
                  <span className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 whitespace-nowrap ${
                    req.status === 'PAID' ? 'text-emerald-700' : req.status === 'REJECTED' ? 'text-rose-700' : 'text-slate-700'
                  }`}>
                    {req.status === 'REJECTED' && <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0" />}
                    {statusMeta.label}
                  </span>
                </div>

                {/* Row 2: Amount & Project */}
                <div className="flex items-center justify-between text-xs bg-slate-50 p-2 rounded-lg border border-slate-100 font-sans tabular-nums">
                  <div className="flex items-center gap-1 text-slate-800">
                    <span className="material-symbols-outlined text-sm text-primary">payments</span>
                    <span>Yêu cầu: <b className="text-slate-900 font-black">{(req.totalAmount || 0).toLocaleString('vi-VN')} đ</b></span>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500 font-sans truncate max-w-[100px]">
                    {req.projectCode === 'COMPANY' ? 'Công ty' : req.projectCode}
                  </span>
                </div>

                {/* Row 3: Requester & Due Date */}
                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                  <span className="truncate max-w-[140px]">👤 Người đề nghị: <b>{req.creatorName}</b></span>
                  <span className="font-sans tabular-nums text-[11px]">📅 {req.dueDate || req.createdAt?.slice(0, 10)}</span>
                </div>

                {/* Row 4: Action Buttons (Approve / Reject / Pay) */}
                {(canApprove || canPay) && (
                  <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                    {canApprove && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleApproveByAccountant(req, false)}
                          // allow-badge-border
                          className="flex-1 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-[11px] hover:bg-emerald-100 transition-colors flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                        >
                          <span className="material-symbols-outlined text-sm">check_circle</span>
                          <span>Duyệt</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActionReasonModal({ isOpen: true, type: 'REJECT', requestId: req.id, reason: '' })}
                          // allow-badge-border
                          className="flex-1 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold text-[11px] hover:bg-rose-100 transition-colors flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                        >
                          <span className="material-symbols-outlined text-sm">cancel</span>
                          <span>Từ chối</span>
                        </button>
                      </>
                    )}

                    {canPay && (
                      <button
                        type="button"
                        onClick={() => setFundModal({ isOpen: true, request: req, docUrl: '', docName: '', note: '', isUploading: false })}
                        // allow-badge-border
                        className="w-full py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-primary font-bold text-[11px] hover:bg-blue-100 transition-colors flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                      >
                        <span className="material-symbols-outlined text-sm">account_balance_wallet</span>
                        <span>Xác nhận đã chi tiền</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* FAB FOR MOBILE (Tạo yêu cầu chi / cấp quỹ) */}
      <div className="md:hidden fixed bottom-[calc(env(safe-area-inset-bottom,0px)+64px)] right-4 z-40">
        <button
          type="button"
          onClick={() => setIsCreateTypeSheetOpen(true)}
          className="w-12 h-12 rounded-xl bg-[#002060] text-white shadow-xl flex items-center justify-center cursor-pointer active:scale-90 transition-transform"
          title="Tạo yêu cầu mới"
        >
          <span className="material-symbols-outlined text-2xl">add</span>
        </button>
      </div>

      {/* ── 3. DESKTOP LIST TABLE ── */}
      <div className="hidden md:block flex-1 overflow-auto bg-white table-scrollbar custom-scrollbar min-h-0">
        <table className="w-full text-left border-collapse text-xs table-fixed min-w-[1300px]">
          <colgroup>
            <col style={{ width: colWidths.col_code }} />
            <col style={{ width: colWidths.col_due_date }} />
            <col style={{ width: colWidths.col_project }} />
            <col style={{ width: colWidths.col_recipient }} />
            <col style={{ width: colWidths.col_content }} />
            <col style={{ width: colWidths.col_amount }} />
            <col style={{ width: colWidths.col_status }} />
            <col style={{ width: colWidths.col_requester }} />
            <col style={{ width: colWidths.col_action }} />
          </colgroup>
          <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 sticky top-0 z-10 select-none">
            <tr>
              <th className="py-2 px-2.5 relative group/th">
                <span>Mã YC</span>
                <ColumnResizeHandle colKey="col_code" onResizeStart={startColResize} />
              </th>
              <th className="py-2 px-2.5 relative group/th">
                <span>Hạn TT</span>
                <ColumnResizeHandle colKey="col_due_date" onResizeStart={startColResize} />
              </th>
              <th className="py-2 px-2.5 relative group/th">
                <span>Dự án</span>
                <ColumnResizeHandle colKey="col_project" onResizeStart={startColResize} />
              </th>
              <th className="py-2 px-2.5 relative group/th">
                <span>Người nhận / NCC</span>
                <ColumnResizeHandle colKey="col_recipient" onResizeStart={startColResize} />
              </th>
              <th className="py-2 px-3 relative group/th">
                <span>Nội dung</span>
                <ColumnResizeHandle colKey="col_content" onResizeStart={startColResize} />
              </th>
              <th className="py-2 px-2.5 text-right relative group/th">
                <span>Tổng tiền</span>
                <ColumnResizeHandle colKey="col_amount" onResizeStart={startColResize} />
              </th>
              <th className="py-2 px-2.5 text-center relative group/th">
                <span>Trạng thái</span>
                <ColumnResizeHandle colKey="col_status" onResizeStart={startColResize} />
              </th>
              <th className="py-2 px-2.5 relative group/th">
                <span>Người đề nghị</span>
                <ColumnResizeHandle colKey="col_requester" onResizeStart={startColResize} />
              </th>
              <th className="py-2 px-1.5 text-center w-[48px]">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredRequests.length === 0 ? (
              <tr><td colSpan={9} className="py-10 text-center text-slate-500 font-medium">{loading ? 'Đang nạp danh sách...' : 'Không tìm thấy yêu cầu thanh toán nào.'}</td></tr>
            ) : filteredRequests.map(req => {
              const today = new Date().toISOString().split('T')[0];
              const isOverdue = !['PAID', 'REJECTED', 'CANCELLED'].includes(req.status) && req.dueDate && req.dueDate < today;
              const statusMeta = STATUS_LABELS[req.status] || STATUS_LABELS.DRAFT;
              const myAction = canAccountantApprove(req) || canDelegateApprove(req) || canFundHolderPay(req);

              return (
                <tr key={req.id} onClick={() => setDetailModalRequest(req)} className={`hover:bg-slate-50 cursor-pointer transition-colors ${isOverdue ? 'bg-rose-50/20' : ''} ${myAction ? 'border-l-2 border-l-blue-400' : ''}`}>
                  <td className="py-1.5 px-2.5 font-sans tabular-nums font-bold text-slate-800">{req.code}</td>
                  <td className="py-1.5 px-2.5">
                    <div className={`font-semibold leading-tight ${isOverdue ? 'text-rose-600 font-bold' : 'text-slate-700'}`}>{req.dueDate}</div>
                    {isOverdue && <span className="text-[11px] text-rose-500 font-bold leading-tight">Quá hạn</span>}
                  </td>
                  <td className="py-1.5 px-2.5 font-medium text-slate-700 truncate max-w-[132px]" title={req.projectName || req.projectCode}>
                    {req.projectCode === 'COMPANY' ? '🏢 Công ty' : (req.projectName || req.projectCode)}
                  </td>
                  <td className="py-1.5 px-2.5 font-bold text-slate-800">
                    <div className="truncate max-w-[150px] leading-tight" title={req.recipientName}>{req.recipientName}</div>
                    <span className="text-[11px] text-slate-500 font-normal leading-tight">{PAYMENT_TYPE_LABELS[req.paymentType] || req.paymentType}</span>
                  </td>
                  <td className="py-1.5 px-3 text-slate-600">
                    <div className="line-clamp-2 leading-tight" title={req.content}>{req.content}</div>
                    {req.attachments?.length > 0 && <div className="flex items-center gap-1 text-[11px] text-primary leading-tight"><span className="material-symbols-outlined text-[12px]">attach_file</span><span>{req.attachments.length} đính kèm</span></div>}
                  </td>
                  <td className="py-1.5 px-2.5 text-right">
                    <div className="font-extrabold text-slate-900 leading-tight">{(req.totalAmount || 0).toLocaleString('vi-VN')} đ</div>
                    {(req.vatAmount || 0) > 0 && <span className="text-[11px] text-slate-500 leading-tight">VAT: {req.vatAmount.toLocaleString('vi-VN')} đ</span>}
                    {(req.totalAmount || 0) <= threshold && req.status !== 'DRAFT' && <div className="text-[11px] text-teal-600 font-semibold leading-tight">≤ Hạn mức quỹ</div>}
                  </td>
                  <td className="py-1.5 px-2.5 text-center">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                      req.status === 'PAID' ? 'text-emerald-700' : req.status === 'REJECTED' ? 'text-rose-700' : 'text-slate-700'
                    }`}>
                      {req.status === 'REJECTED' ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0" />
                      ) : (
                        <span className="material-symbols-outlined text-[13px]">{statusMeta.icon}</span>
                      )}
                      {statusMeta.label}
                    </span>
                  </td>
                  <td className="py-1.5 px-2.5 text-slate-600">
                    <div className="font-semibold text-slate-800 truncate leading-tight">{req.creatorName}</div>
                    <span className="text-[11px] text-slate-500 leading-tight">{req.createdAt?.slice(0, 10)}</span>
                  </td>
                  <td className="py-1.5 px-1.5 text-center w-[48px]" onClick={e => e.stopPropagation()}>
                    <RowActionMenu
                      items={[
                        {
                          key: 'approve_acc',
                          label: 'Kế toán duyệt',
                          icon: 'fact_check',
                          hidden: !canAccountantApprove(req),
                          onClick: () => handleApproveByAccountant(req, false),
                        },
                        {
                          key: 'approve_delegate',
                          label: 'Duyệt thay (KT vắng)',
                          icon: 'swap_horiz',
                          hidden: !canDelegateApprove(req),
                          onClick: () => handleApproveByAccountant(req, true),
                        },
                        {
                          key: 'fund_pay',
                          label: 'Xác nhận đã chi',
                          icon: 'payments',
                          hidden: !canFundHolderPay(req),
                          onClick: () => setFundModal({ isOpen: true, request: req, docUrl: '', docName: '', note: '', isUploading: false }),
                        },
                        {
                          key: 'edit',
                          label: 'Sửa phiếu',
                          icon: 'edit',
                          hidden: !(!['PAID', 'REJECTED', 'CANCELLED'].includes(req.status) && !req.fundDocUrl && !req.paymentDocUrl && (isSystemAdmin(user) || isDirector(user) || isHighestLevelPerson(user) || req.creatorId === user?.id)),
                          onClick: () => {
                            setEditingRequestId(req.id);
                            setFormData({
                              projectCode: req.projectCode || 'COMPANY',
                              paymentType: req.paymentType,
                              recipientName: req.recipientName || '',
                              content: req.content || '',
                              amount: Number(req.amount) || 0,
                              vatAmount: Number(req.vatAmount) || 0,
                              paymentMethod: req.paymentMethod || 'bank_transfer',
                              bankName: req.bankName || '',
                              bankAccountNumber: req.bankAccountNumber || '',
                              bankAccountHolder: req.bankAccountHolder || '',
                              dueDate: req.dueDate ? String(req.dueDate).slice(0, 10) : new Date().toISOString().split('T')[0],
                              note: req.note || '',
                              linkedFundRequestId: req.linkedFundRequestId || '',
                              linkedContractNumber: req.linkedContractNumber || '',
                              attachments: req.attachments || [],
                            });
                            setIsCreateModalOpen(true);
                          },
                        },
                        {
                          key: 'detail',
                          label: 'Xem chi tiết',
                          icon: 'visibility',
                          onClick: () => setDetailModalRequest(req),
                        },
                      ]}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ── 4. MODAL TẠO / SỬA YÊU CẦU ── */}
      <Modal isOpen={isCreateModalOpen} onClose={() => { setIsCreateModalOpen(false); setEditingRequestId(null); if (onCloseCreateModal) onCloseCreateModal(); }} title={editingRequestId ? 'Cập nhật Yêu cầu Thanh toán' : 'Tạo Yêu cầu Thanh toán'} icon="payments" size="2xl">
        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Dự án / Chi phí công ty <span className="text-rose-500">*</span></label>
              <CustomSelect value={formData.projectCode} onChange={e => setFormData(prev => ({ ...prev, projectCode: e.target.value }))} className="w-full border border-slate-200 rounded px-2.5 py-1.5 bg-white text-xs">
                <option value="COMPANY">🏢 Chi phí công ty</option>
                {projects.map(p => <option key={p.id} value={p.code}>{p.name || p.code}</option>)}
              </CustomSelect>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Loại thanh toán <span className="text-rose-500">*</span></label>
              <CustomSelect value={formData.paymentType} onChange={e => setFormData(prev => ({ ...prev, paymentType: e.target.value as PaymentRequestType }))} className="w-full border border-slate-200 rounded px-2.5 py-1.5 bg-white text-xs">
                {Object.entries(PAYMENT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </CustomSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nhà cung cấp / Người nhận tiền <span className="text-rose-500">*</span></label>
              <input type="text" placeholder="VD: Công ty TNHH ABC / Nguyễn Văn A" value={formData.recipientName} onChange={e => setFormData(prev => ({ ...prev, recipientName: e.target.value }))} className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-xs focus:ring-1 focus:ring-primary outline-none" />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Hạn thanh toán <span className="text-rose-500">*</span></label>
              <input type="date" value={formData.dueDate} onChange={e => setFormData(prev => ({ ...prev, dueDate: e.target.value }))} className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-xs focus:ring-1 focus:ring-primary outline-none" />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Nội dung thanh toán <span className="text-rose-500">*</span></label>
            <textarea rows={2} placeholder="VD: Thanh toán đợt 2 vật tư thiết bị điện..." value={formData.content} onChange={e => setFormData(prev => ({ ...prev, content: e.target.value }))} className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-xs focus:ring-1 focus:ring-primary outline-none resize-none" />
          </div>

          {/* Số tiền */}
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Số tiền đề nghị (trước VAT) <span className="text-rose-500">*</span></label>
              <input type="number" min="0" value={formData.amount || ''} onChange={e => setFormData(prev => ({ ...prev, amount: Number(e.target.value) || 0 }))} className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:ring-1 focus:ring-primary outline-none bg-white" placeholder="0" />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tiền VAT / Thuế (nếu có)</label>
              <input type="number" min="0" value={formData.vatAmount || ''} onChange={e => setFormData(prev => ({ ...prev, vatAmount: Number(e.target.value) || 0 }))} className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:ring-1 focus:ring-primary outline-none bg-white" placeholder="0" />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tổng thanh toán</label>
              <div /* allow-badge-border */ className="h-8 flex items-center px-2.5 font-extrabold text-sm text-primary bg-blue-50 border border-blue-200 rounded">
                {(formData.amount + formData.vatAmount).toLocaleString('vi-VN')} đ
              </div>
              {(formData.amount + formData.vatAmount) <= threshold && (formData.amount + formData.vatAmount) > 0 && (
                <div className="text-[11px] text-teal-600 font-semibold mt-1">✓ ≤ Hạn mức quỹ ({threshold.toLocaleString('vi-VN')} đ) → Người cầm quỹ chi trực tiếp</div>
              )}
              {(formData.amount + formData.vatAmount) > threshold && (
                <div className="text-[11px] text-amber-600 font-semibold mt-1">! Vượt hạn mức → {accountantAbsent ? 'Kế toán vắng, chờ cấp trên duyệt thay' : 'Chờ kế toán duyệt'}</div>
              )}
            </div>
          </div>

          {/* Phương thức */}
          <div className="space-y-2">
            <div className="flex items-center gap-4">
              <span className="font-bold text-slate-700">Phương thức thanh toán:</span>
              {(['bank_transfer', 'cash'] as const).map(m => (
                <label key={m} className="flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="paymentMethod" value={m} checked={formData.paymentMethod === m} onChange={() => setFormData(prev => ({ ...prev, paymentMethod: m }))} />
                  <span>{m === 'bank_transfer' ? 'Chuyển khoản' : 'Tiền mặt'}</span>
                </label>
              ))}
            </div>
            {formData.paymentMethod === 'bank_transfer' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div><label className="block text-[11px] font-semibold text-slate-600 mb-1">Ngân hàng</label><input type="text" placeholder="VD: Vietcombank" value={formData.bankName} onChange={e => setFormData(prev => ({ ...prev, bankName: e.target.value }))} className="w-full border border-slate-200 rounded px-2 py-1 text-xs bg-white" /></div>
                <div><label className="block text-[11px] font-semibold text-slate-600 mb-1">Số tài khoản</label><input type="text" placeholder="VD: 0123456789" value={formData.bankAccountNumber} onChange={e => setFormData(prev => ({ ...prev, bankAccountNumber: e.target.value }))} className="w-full border border-slate-200 rounded px-2 py-1 text-xs bg-white font-sans tabular-nums" /></div>
                <div><label className="block text-[11px] font-semibold text-slate-600 mb-1">Chủ tài khoản</label><input type="text" placeholder="VD: NGUYEN VAN A" value={formData.bankAccountHolder} onChange={e => setFormData(prev => ({ ...prev, bankAccountHolder: e.target.value }))} className="w-full border border-slate-200 rounded px-2 py-1 text-xs bg-white uppercase" /></div>
              </div>
            )}
          </div>

          {/* Hồ sơ đính kèm */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-bold text-slate-700">Hồ sơ đính kèm (báo giá, hợp đồng, biên bản, hóa đơn...)</label>
              <label className={`cursor-pointer text-primary hover:underline flex items-center gap-1 font-bold ${isUploadingAttachment ? 'opacity-50 pointer-events-none' : ''}`}>
                <span className="material-symbols-outlined text-[16px]">upload_file</span>
                <span>{isUploadingAttachment ? 'Đang tải lên...' : 'Thêm tệp'}</span>
                <input type="file" multiple onChange={handleFileUpload} className="hidden" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx" />
              </label>
            </div>
            {formData.attachments.length === 0
              ? <div className="p-3 border border-dashed border-slate-200 rounded-lg text-center text-slate-500">Chưa có chứng từ. Vui lòng tải lên báo giá / hóa đơn để người duyệt kiểm tra.</div>
              : <div className="space-y-1.5">
                  {formData.attachments.map((file, idx) => (
                    <div key={idx} className="flex items-center justify-between p-2 bg-slate-50 rounded border border-slate-200">
                      <div className="flex items-center gap-2 truncate flex-1">
                        <span className="material-symbols-outlined text-slate-500 text-[16px]">description</span>
                        <a href={file.url} target="_blank" rel="noreferrer" className="text-primary hover:underline font-medium truncate">{file.name}</a>
                      </div>
                      <button type="button" onClick={() => setFormData(prev => ({ ...prev, attachments: prev.attachments.filter((_, i) => i !== idx) }))} className="text-slate-500 hover:text-rose-500 p-1"><span className="material-symbols-outlined text-[16px]">close</span></button>
                    </div>
                  ))}
                </div>
            }
          </div>

          {/* Ghi chú */}
          <div>
            <label className="block font-bold text-slate-700 mb-1">Ghi chú bổ sung</label>
            <input type="text" placeholder="Thông tin thêm (nếu có)..." value={formData.note} onChange={e => setFormData(prev => ({ ...prev, note: e.target.value }))} className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-xs focus:ring-1 focus:ring-primary outline-none" />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setIsCreateModalOpen(false)} className="px-3 py-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 font-semibold">Hủy bỏ</button>
            <button type="button" disabled={submitting} onClick={() => handleSubmitCreate(true)} className="px-3 py-1.5 rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold disabled:opacity-50">Lưu bản nháp</button>
            <button type="button" disabled={submitting} onClick={() => handleSubmitCreate(false)} className="px-4 py-1.5 rounded-md bg-primary hover:bg-primary/90 text-white font-bold disabled:opacity-50 shadow-2xs">
              {submitting ? 'Đang gửi...' : 'Gửi yêu cầu thanh toán'}
            </button>
          </div>
        </div>
      </Modal>

      {/* ── 5. MODAL CHI TIẾT ── */}
      {detailModalRequest && (
        <Modal isOpen={!!detailModalRequest} onClose={() => setDetailModalRequest(null)} title={`Chi tiết: ${detailModalRequest.code}`} icon="receipt_long" size="2xl">
          <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider block">Trạng thái</span>
                <span className={`inline-flex items-center gap-1.5 mt-0.5 text-xs font-bold whitespace-nowrap ${
                  detailModalRequest.status === 'PAID'
                    ? 'text-emerald-700'
                    : detailModalRequest.status === 'REJECTED'
                    ? 'text-rose-700'
                    : 'text-slate-700'
                }`}>
                  {detailModalRequest.status === 'REJECTED' ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0" />
                  ) : (
                    <span className="material-symbols-outlined text-[14px]">{STATUS_LABELS[detailModalRequest.status]?.icon}</span>
                  )}
                  {STATUS_LABELS[detailModalRequest.status]?.label}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider block">Tổng thanh toán</span>
                <span className="text-lg font-black text-primary block">{(detailModalRequest.totalAmount || 0).toLocaleString('vi-VN')} đ</span>
                {(detailModalRequest.totalAmount || 0) <= threshold
                  ? <span className="text-[11px] text-teal-600 font-semibold">≤ Hạn mức quỹ — Chi trực tiếp</span>
                  : <span className="text-[11px] text-amber-600 font-semibold">Vượt hạn mức — Cần duyệt</span>
                }
              </div>
            </div>

            {/* Approval Timeline */}
            <div>
              <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider block mb-2">Luồng phê duyệt</span>
              <ApprovalTimeline req={detailModalRequest} threshold={threshold} />
            </div>

            {/* Info Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-100">
              <div><span className="text-slate-500 block font-semibold text-[11px]">Dự án:</span><span className="font-bold text-slate-800">{detailModalRequest.projectName || detailModalRequest.projectCode}</span></div>
              <div><span className="text-slate-500 block font-semibold text-[11px]">Người nhận / NCC:</span><span className="font-bold text-slate-800">{detailModalRequest.recipientName}</span></div>
              <div><span className="text-slate-500 block font-semibold text-[11px]">Loại thanh toán:</span><span className="font-bold text-slate-800">{PAYMENT_TYPE_LABELS[detailModalRequest.paymentType]}</span></div>
              <div><span className="text-slate-500 block font-semibold text-[11px]">Hạn thanh toán:</span><span className="font-bold text-slate-800">{detailModalRequest.dueDate}</span></div>
              <div><span className="text-slate-500 block font-semibold text-[11px]">Phương thức:</span><span className="font-bold text-slate-800">{detailModalRequest.paymentMethod === 'bank_transfer' ? 'Chuyển khoản' : 'Tiền mặt'}</span></div>
              <div><span className="text-slate-500 block font-semibold text-[11px]">Người đề nghị:</span><span className="font-bold text-slate-800">{detailModalRequest.creatorName}</span></div>
            </div>

            {/* Bank Info */}
            {detailModalRequest.paymentMethod === 'bank_transfer' && detailModalRequest.bankAccountNumber && (
              <div /* allow-badge-border */ className="p-3 bg-blue-50/50 rounded-lg border border-blue-100">
                <span className="text-[11px] font-bold text-blue-600 uppercase">Thông tin chuyển khoản</span>
                <div className="font-sans tabular-nums font-bold text-slate-800 text-sm mt-0.5">{detailModalRequest.bankName}: {detailModalRequest.bankAccountNumber}</div>
                <div className="text-slate-600 font-semibold uppercase">{detailModalRequest.bankAccountHolder}</div>
              </div>
            )}

            {/* Content */}
            <div>
              <span className="text-slate-500 block font-semibold text-[11px] mb-1">Nội dung thanh toán:</span>
              <div className="p-3 bg-slate-50 rounded border border-slate-200 text-slate-700 leading-relaxed">{detailModalRequest.content}</div>
            </div>

            {/* Reject / More Info */}
            {detailModalRequest.status === 'REJECTED' && detailModalRequest.rejectReason && (
              <div /* allow-badge-border */ className="p-3 bg-rose-50 rounded-lg border border-rose-200">
                <span className="text-[11px] font-bold text-rose-700 uppercase block mb-1">Lý do từ chối</span>
                <div className="text-rose-800 font-semibold">{detailModalRequest.rejectReason}</div>
                {detailModalRequest.rejectedBy && <div className="text-[11px] text-rose-500 mt-0.5">Bởi {detailModalRequest.rejectedBy} lúc {detailModalRequest.rejectedAt?.slice(0, 16).replace('T', ' ')}</div>}
              </div>
            )}
            {detailModalRequest.status === 'NEED_MORE_INFO' && detailModalRequest.moreInfoReason && (
              <div /* allow-badge-border */ className="p-3 bg-amber-50 rounded-lg border border-amber-200">
                <span className="text-[11px] font-bold text-amber-700 uppercase block mb-1">Thông tin cần bổ sung</span>
                <div className="text-amber-800 font-semibold">{detailModalRequest.moreInfoReason}</div>
              </div>
            )}

            {/* Delegate info */}
            {detailModalRequest.delegateApproverName && (
              <div /* allow-badge-border */ className="p-3 bg-orange-50 rounded-lg border border-orange-200">
                <span className="text-[11px] font-bold text-orange-700 uppercase block mb-1">Duyệt thay (Kế toán vắng)</span>
                <div className="text-orange-800 font-semibold">Duyệt bởi: {detailModalRequest.delegateApproverName}</div>
                {detailModalRequest.delegateApprovedAt && <div className="text-[11px] text-orange-500 mt-0.5">Lúc {detailModalRequest.delegateApprovedAt.slice(0, 16).replace('T', ' ')}</div>}
              </div>
            )}

            {/* Fund paid info + Bổ sung UNC sau chi */}
            {detailModalRequest.status === 'PAID' && (
              <div /* allow-badge-border */ className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-emerald-700 uppercase">Xác nhận chi quỹ</span>
                  {(isSystemAdmin(user) || isDirector(user) || isHighestLevelPerson(user) || hasPermission(user, 'PROCESS_FUND_TRANSFER')) && (
                    <label className="px-2.5 py-1 rounded border border-[#002060] bg-white hover:bg-blue-50 text-[11px] font-bold text-[#002060] inline-flex items-center gap-1 cursor-pointer">
                      <span className="material-symbols-outlined text-[14px]">upload_file</span>
                      <span>{isUploadingSupplementUnc ? 'Đang tải...' : 'Bổ sung UNC'}</span>
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        disabled={isUploadingSupplementUnc}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file || !detailModalRequest) return;
                          setIsUploadingSupplementUnc(true);
                          try {
                            const res = await uploadAttachment(file, 'payment_requests');
                            const nowIso = new Date().toISOString();
                            const nextAttachments = [...(detailModalRequest.attachments || []), { name: file.name, url: res.url, size: file.size }];
                            await api.paymentRequests.update(
                              detailModalRequest.id,
                              {
                                fundDocUrl: detailModalRequest.fundDocUrl || res.url,
                                fundDocName: detailModalRequest.fundDocName || file.name,
                                paymentDocUrl: detailModalRequest.paymentDocUrl || res.url,
                                paymentDocName: detailModalRequest.paymentDocName || file.name,
                                attachments: nextAttachments,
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
                            triggerToast('Đã bổ sung chứng từ UNC thành công!', 'success');
                            setDetailModalRequest((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    fundDocUrl: prev.fundDocUrl || res.url,
                                    fundDocName: prev.fundDocName || file.name,
                                    attachments: nextAttachments,
                                    history: [
                                      ...(prev.history || []),
                                      {
                                        action: 'Bổ sung chứng từ UNC sau chi',
                                        actorId: user?.id || '',
                                        actorName: user?.name || user?.username || 'Kế toán',
                                        actorRole: user?.title || user?.role || 'Kế toán',
                                        timestamp: nowIso,
                                        attachmentUrl: res.url,
                                        note: `Tải bổ sung chứng từ: ${file.name}`,
                                      },
                                    ],
                                  }
                                : prev
                            );
                            fetchRequests();
                          } catch (err: any) {
                            triggerToast(err?.message || 'Lỗi tải lên chứng từ UNC', 'error');
                          } finally {
                            setIsUploadingSupplementUnc(false);
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
                {detailModalRequest.fundHolderName && (
                  <div className="text-emerald-800 font-semibold">Người chi: {detailModalRequest.fundHolderName}</div>
                )}
                {detailModalRequest.fundConfirmedAt && <div className="text-[11px] text-emerald-500">Lúc {detailModalRequest.fundConfirmedAt.slice(0, 16).replace('T', ' ')}</div>}
                {detailModalRequest.fundConfirmedNote && <div className="text-emerald-700 italic">"{detailModalRequest.fundConfirmedNote}"</div>}
                {detailModalRequest.fundDocUrl && <a href={detailModalRequest.fundDocUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline flex items-center gap-1"><span className="material-symbols-outlined text-[13px]">attachment</span>{detailModalRequest.fundDocName || 'Chứng từ chi'}</a>}
              </div>
            )}

            {/* Attachments */}
            <div>
              <span className="text-slate-500 block font-semibold text-[11px] mb-1">Hồ sơ đính kèm ({detailModalRequest.attachments?.length || 0}):</span>
              {!detailModalRequest.attachments?.length
                ? <div className="text-slate-500 italic">Không có tài liệu đính kèm.</div>
                : <div className="space-y-1.5">
                    {detailModalRequest.attachments.map((att, i) => (
                      <div key={i} className="flex items-center justify-between p-2 bg-slate-50 rounded border border-slate-200">
                        <div className="flex items-center gap-2 truncate">
                          <span className="material-symbols-outlined text-slate-500 text-[16px]">attachment</span>
                          <a href={att.url} target="_blank" rel="noreferrer" className="text-primary hover:underline font-bold truncate">{att.name}</a>
                        </div>
                        <a href={att.url} target="_blank" rel="noreferrer" className="text-slate-500 hover:text-primary"><span className="material-symbols-outlined text-[16px]">download</span></a>
                      </div>
                    ))}
                  </div>
              }
            </div>

            {/* History Timeline */}
            {detailModalRequest.history && detailModalRequest.history.length > 0 && (
              <div>
                <span className="text-slate-500 block font-semibold text-[11px] mb-1">Lịch sử phê duyệt & xử lý:</span>
                <div className="space-y-2 border-l-2 border-slate-200 pl-3 ml-2">
                  {detailModalRequest.history.map((h, i) => (
                    <div key={i} className="text-[11px]">
                      <div className="font-bold text-slate-800">{h.action}</div>
                      <div className="text-slate-500">Bởi <strong>{h.actorName}</strong> ({h.actorRole || 'Nhân sự'}) lúc {h.timestamp?.slice(0, 16).replace('T', ' ')}</div>
                      {h.note && <div className="text-slate-600 bg-slate-50 p-1.5 rounded mt-1 italic">"{h.note}"</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="pt-4 border-t border-slate-200 flex items-center justify-between flex-wrap gap-2">
              <button type="button" onClick={() => setDetailModalRequest(null)} className="px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 font-semibold">Đóng</button>
              <div className="flex items-center gap-2 flex-wrap">
                {!['PAID', 'REJECTED', 'CANCELLED'].includes(detailModalRequest.status) && (isSystemAdmin(user) || isDirector(user) || isHighestLevelPerson(user) || detailModalRequest.creatorId === user?.id) && (
                  <button
                    type="button"
                    onClick={() => {
                      const req = detailModalRequest;
                      setDetailModalRequest(null);
                      setEditingRequestId(req.id);
                      setFormData({
                        projectCode: req.projectCode || 'COMPANY',
                        paymentType: req.paymentType,
                        recipientName: req.recipientName || '',
                        content: req.content || '',
                        amount: Number(req.amount) || 0,
                        vatAmount: Number(req.vatAmount) || 0,
                        paymentMethod: req.paymentMethod || 'bank_transfer',
                        bankName: req.bankName || '',
                        bankAccountNumber: req.bankAccountNumber || '',
                        bankAccountHolder: req.bankAccountHolder || '',
                        dueDate: req.dueDate ? String(req.dueDate).slice(0, 10) : new Date().toISOString().split('T')[0],
                        note: req.note || '',
                        linkedFundRequestId: req.linkedFundRequestId || '',
                        linkedContractNumber: req.linkedContractNumber || '',
                        attachments: req.attachments || [],
                      });
                      setIsCreateModalOpen(true);
                    }}
                    className="px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-bold"
                  >
                    Sửa phiếu
                  </button>
                )}
                {/* Từ chối / Bổ sung */}
                {canRejectOrNeedInfo(detailModalRequest) && ['PENDING_ACCOUNTANT_APPROVAL', 'PENDING_DELEGATE_APPROVAL', 'PENDING_APPROVAL'].includes(detailModalRequest.status) && (
                  <>
                    <button /* allow-badge-border */ type="button" onClick={() => setActionReasonModal({ isOpen: true, type: 'NEED_MORE_INFO', requestId: detailModalRequest.id, reason: '' })} className="px-3 py-1.5 rounded border border-amber-300 text-amber-700 hover:bg-amber-50 font-bold">Yêu cầu bổ sung</button>
                    <button type="button" onClick={() => setActionReasonModal({ isOpen: true, type: 'REJECT', requestId: detailModalRequest.id, reason: '' })} className="px-3 py-1.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 font-bold">Từ chối</button>
                  </>
                )}

                {/* Kế toán duyệt */}
                {canAccountantApprove(detailModalRequest) && (
                  <button type="button" onClick={() => handleApproveByAccountant(detailModalRequest, false)} className="px-4 py-1.5 rounded bg-primary hover:bg-primary/90 text-white font-bold shadow-2xs">
                    Kế toán duyệt
                  </button>
                )}

                {/* Cấp trên duyệt thay */}
                {canDelegateApprove(detailModalRequest) && (
                  <button type="button" onClick={() => handleApproveByAccountant(detailModalRequest, true)} className="px-4 py-1.5 rounded bg-orange-600 hover:bg-orange-700 text-white font-bold shadow-2xs">
                    Duyệt thay (KT vắng)
                  </button>
                )}

                {/* Người cầm quỹ chi */}
                {canFundHolderPay(detailModalRequest) && (
                  <button type="button" onClick={() => setFundModal({ isOpen: true, request: detailModalRequest, docUrl: '', docName: '', note: '', isUploading: false })} className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-2xs">
                    Xác nhận đã chi tiền
                  </button>
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* ── 6. MODAL TỪ CHỐI / BỔ SUNG ── */}
      <Modal isOpen={actionReasonModal.isOpen} onClose={() => setActionReasonModal({ isOpen: false, type: 'REJECT', requestId: '', reason: '' })} title={actionReasonModal.type === 'REJECT' ? 'Từ chối Yêu cầu Thanh toán' : 'Yêu cầu Bổ sung Hồ sơ'} icon={actionReasonModal.type === 'REJECT' ? 'cancel' : 'help'} size="md">
        <div className="p-4 space-y-3 text-xs">
          <p className="text-slate-600">{actionReasonModal.type === 'REJECT' ? 'Vui lòng nêu rõ lý do từ chối:' : 'Vui lòng ghi rõ các chứng từ / thông tin cần bổ sung:'}</p>
          <textarea rows={3} value={actionReasonModal.reason} onChange={e => setActionReasonModal(prev => ({ ...prev, reason: e.target.value }))} placeholder="Nhập lý do chi tiết..." className="w-full border border-slate-200 rounded p-2 text-xs focus:ring-1 focus:ring-primary outline-none resize-none" />
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setActionReasonModal({ isOpen: false, type: 'REJECT', requestId: '', reason: '' })} className="px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold">Hủy</button>
            <button type="button" onClick={handleRejectOrNeedInfo} className={`px-4 py-1.5 rounded text-white font-bold shadow-2xs ${actionReasonModal.type === 'REJECT' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'}`}>Xác nhận</button>
          </div>
        </div>
      </Modal>

      {/* ── 7. MODAL XÁC NHẬN CHI QUỸ ── */}
      <Modal isOpen={fundModal.isOpen} onClose={() => setFundModal({ isOpen: false, request: null, docUrl: '', docName: '', note: '', isUploading: false })} title="Xác nhận Đã Chi Tiền" icon="task_alt" size="md">
        <div className="p-4 space-y-3 text-xs">
          {fundModal.request && (
            <div /* allow-badge-border */ className="p-3 bg-emerald-50/60 rounded-lg border border-emerald-200">
              <div className="text-[11px] text-emerald-800 font-bold">Chi: {(fundModal.request.totalAmount || 0).toLocaleString('vi-VN')} đ</div>
              <div className="text-slate-600 text-[11px] mt-0.5">Người nhận: <strong>{fundModal.request.recipientName}</strong> • {fundModal.request.content}</div>
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1">Phiếu chi / UNC / Biên lai xác nhận</label>
            <div className="flex items-center gap-2">
              <input type="file" id="fundDocInput" className="hidden" accept=".pdf,.png,.jpg,.jpeg" onChange={async e => {
                const file = e.target.files?.[0];
                if (!file) return;
                setFundModal(prev => ({ ...prev, isUploading: true }));
                try {
                  const res = await uploadAttachment(file, 'fund_docs');
                  setFundModal(prev => ({ ...prev, docUrl: res.url, docName: file.name }));
                  triggerToast('Tải lên chứng từ thành công', 'success');
                } catch (err: any) {
                  triggerToast(err?.message || 'Lỗi khi tải file', 'error');
                } finally {
                  setFundModal(prev => ({ ...prev, isUploading: false }));
                }
              }} />
              <label htmlFor="fundDocInput" className={`cursor-pointer px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 flex items-center gap-1.5 ${fundModal.isUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                <span className="material-symbols-outlined text-[16px]">upload_file</span>
                <span>{fundModal.isUploading ? 'Đang tải...' : 'Tải phiếu chi'}</span>
              </label>
              {fundModal.docName && <span className="text-emerald-700 font-semibold truncate max-w-[200px]" title={fundModal.docName}>✓ {fundModal.docName}</span>}
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Ghi chú chi tiền</label>
            <input type="text" placeholder="VD: Đã chi tiền mặt lúc 10:30..." value={fundModal.note} onChange={e => setFundModal(prev => ({ ...prev, note: e.target.value }))} className="w-full border border-slate-200 rounded p-2 text-xs focus:ring-1 focus:ring-primary outline-none" />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setFundModal({ isOpen: false, request: null, docUrl: '', docName: '', note: '', isUploading: false })} className="px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold">Hủy</button>
            <button type="button" onClick={handleConfirmFundPaid} className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-2xs">Xác nhận hoàn tất</button>
          </div>
        </div>
      </Modal>

      {/* ── 8. BOTTOM SHEET CHỌN LOẠI YÊU CẦU CHI / CẤP QUỸ ── */}
      <Modal
        isOpen={isCreateTypeSheetOpen}
        onClose={() => setIsCreateTypeSheetOpen(false)}
        title="Tạo Yêu Cầu Mới"
        icon="post_add"
        size="sm"
        zIndexClass={MODAL_Z_INDEX.BASE}
        mobileSheet
        footer={
          <button
            type="button"
            onClick={() => setIsCreateTypeSheetOpen(false)}
            className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            Hủy bỏ
          </button>
        }
      >
        <div className="space-y-2">
          {/* Option 1: Tạo Yêu Cầu Cấp Quỹ */}
          <div
            onClick={() => {
              setIsCreateTypeSheetOpen(false);
              if (onOpenFundRequestModal) {
                onOpenFundRequestModal();
              } else {
                triggerToast('Đang mở form Yêu cầu Cấp quỹ...', 'info');
              }
            }}
            // allow-badge-border
            className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/60 hover:bg-blue-100/70 transition-all cursor-pointer flex items-center gap-3 group active:scale-98"
          >
            <div className="w-10 h-10 rounded-lg bg-[#002060] text-white flex items-center justify-center shrink-0 shadow-xs">
              <span className="material-symbols-outlined text-xl">account_balance_wallet</span>
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="text-xs font-bold text-blue-900 group-hover:text-primary">
                1. Yêu cầu Cấp quỹ Dự án / Công trình
              </h4>
              <p className="text-[11px] text-slate-500 font-medium leading-tight mt-0.5">
                Xin cấp quỹ tạm ứng/hoạt động cho Chỉ huy trưởng, Quản lý công trình
              </p>
            </div>
            <span className="material-symbols-outlined text-blue-400 text-lg">chevron_right</span>
          </div>

          {/* Option 2: Tạo Yêu Cầu Thanh Toán */}
          <div
            onClick={() => {
              setIsCreateTypeSheetOpen(false);
              setIsCreateModalOpen(true);
            }}
            className="p-3.5 rounded-lg border border-indigo-200 bg-indigo-50/60 hover:bg-indigo-100/70 transition-all cursor-pointer flex items-center gap-3 group active:scale-98"
          >
            <div className="w-10 h-10 rounded-lg bg-indigo-700 text-white flex items-center justify-center shrink-0 shadow-xs">
              <span className="material-symbols-outlined text-xl">payments</span>
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="text-xs font-bold text-indigo-900 group-hover:text-indigo-950">
                2. Yêu cầu Thanh toán / Chi tiền NCC
              </h4>
              <p className="text-[11px] text-slate-500 font-medium leading-tight mt-0.5">
                Thanh toán hóa đơn Nhà cung cấp, Thợ phụ, Hoàn ứng nhân viên
              </p>
            </div>
            <span className="material-symbols-outlined text-indigo-400 text-lg">chevron_right</span>
          </div>
        </div>
      </Modal>

      {/* Toast */}
      {toast && <Toast show={true} message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
};
