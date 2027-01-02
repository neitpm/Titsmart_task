import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore, isCompanyAdmin, isDirector } from '../../services/authStore';
import { useRoleLevelStore } from '../../services/roleLevelStore';
import { isHighestLevelPerson } from '../../utils/taskPermission';
import { DirectFundTransferTab } from './DirectFundTransferTab';
import { StatusDot } from '@/components/common/StatusDot';
import { useRealtimeStore } from '../../services/realtimeStore';
import { useUIStore } from '../../services/uiStore';
import { Modal } from '../../components/common/Modal';
import { CustomSelect } from '@/components/common/CustomSelect';
import { ProjectExpense, LaborPayroll } from '../../types';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { AlertTriangle, Check } from 'lucide-react';

interface CostPlanSummaryTableProps {
  expenses: ProjectExpense[];
  labors: LaborPayroll[];
  projects?: { code: string; name: string }[];
  currentProjectCode?: string;
  selectedSpender?: string;
  onSelectSpender?: (spender: string) => void;
  onAllocateFund?: (spenderName: string, amount?: number, date?: string) => void;
  onTransferFund?: (params: {
    fromSpender: string;
    toProjectCode: string;
    toSpender: string;
    amount: number;
    date: string;
    notes?: string;
  }) => Promise<void> | void;
  fundRequests?: any[];
  onOpenFundRequestModal?: () => void;
  viewMode?: 'cards' | 'grid';
  onViewModeChange?: (mode: 'cards' | 'grid') => void;
  onReviewFundRequest?: (fr: any) => void;
}

const money = (value: number) => value.toLocaleString('vi-VN');

export const CostPlanSummaryTable: React.FC<CostPlanSummaryTableProps> = ({ 
  expenses, 
  labors, 
  projects = [],
  currentProjectCode = '',
  selectedSpender = 'all',
  onSelectSpender,
  onAllocateFund,
  onTransferFund,
  fundRequests = [],
  onOpenFundRequestModal,
  viewMode: controlledViewMode,
  onViewModeChange,
  onReviewFundRequest
}) => {
  const navigate = useNavigate();
  const isOpsErp = useUIStore((s) => s.appThemeMode) === 'ops_erp';
  const primaryTextCls = isOpsErp ? 'text-[#932616]' : 'text-[#002060]';
  const fundTotalTextCls = isOpsErp ? 'text-[#2D4A6E]' : 'text-blue-900';
  const activeTabTextCls = isOpsErp ? 'bg-white text-[#932616] shadow-xs' : 'bg-white text-[#002060] shadow-xs';
  const expandBtnCls = isOpsErp
    ? 'border-[#D4D4D8] bg-white text-[#932616] hover:bg-[#F9FAFB]'
    // allow-badge-border
    : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100';
  const [showAddFundModal, setShowAddFundModal] = useState(false);
  const [fundAmountInput, setFundAmountInput] = useState('');
  const [fundDateInput, setFundDateInput] = useState(new Date().toISOString().split('T')[0]);
  const [showPersonalModal, setShowPersonalModal] = useState(false);
  const [internalViewMode, setInternalViewMode] = useState<'cards' | 'grid' | 'direct'>('grid'); // 'grid': Bảng dashboard nhân sự; 'cards': Danh sách phiếu chi; 'direct': Cấp quỹ trực tiếp
  const [fundSearch, setFundSearch] = useState('');
  const [fundStatusFilter, setFundStatusFilter] = useState('ALL');
  const [mobileSpenderExpanded, setMobileSpenderExpanded] = useState(false);
  const viewMode = controlledViewMode ?? internalViewMode;
  const setViewMode = (mode: 'cards' | 'grid') => {
    if (onViewModeChange) onViewModeChange(mode);
    else setInternalViewMode(mode);
  };

  const [showTransferFundModal, setShowTransferFundModal] = useState(false);
  const [transferFromSpender, setTransferFromSpender] = useState('DỰ ÁN');
  const [transferToProject, setTransferToProject] = useState('');
  const [transferToSpender, setTransferToSpender] = useState('');
  const [transferAmountInput, setTransferAmountInput] = useState('');
  const [transferDateInput, setTransferDateInput] = useState(new Date().toISOString().split('T')[0]);
  const [transferNotesInput, setTransferNotesInput] = useState('');
  const [transferSubmitting, setTransferSubmitting] = useState(false);

  const handleSaveFundModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (onAllocateFund && fundAmountInput.trim() !== '') {
      const addedVal = Number(fundAmountInput.replace(/[,.]/g, ''));
      if (!isNaN(addedVal) && addedVal > 0) {
        const newTotalFund = summary.totalProjectFund + addedVal;
        onAllocateFund('__PROJECT__', newTotalFund, fundDateInput);
      }
    }
    setShowAddFundModal(false);
    setFundAmountInput('');
  };

  const handleSaveTransferModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(transferAmountInput.replace(/[,.]/g, ''));
    if (!amount || isNaN(amount) || amount <= 0) return;
    if (!transferToProject) return;

    setTransferSubmitting(true);
    try {
      if (onTransferFund) {
        await onTransferFund({
          fromSpender: transferFromSpender || 'DỰ ÁN',
          toProjectCode: transferToProject,
          toSpender: transferToSpender.trim() || transferFromSpender || 'DỰ ÁN',
          amount,
          date: transferDateInput,
          notes: transferNotesInput.trim()
        });
      }
      setShowTransferFundModal(false);
      setTransferAmountInput('');
      setTransferNotesInput('');
    } finally {
      setTransferSubmitting(false);
    }
  };

  const openTransferModal = (fromPerson?: string) => {
    setTransferFromSpender(fromPerson || 'DỰ ÁN');
    setTransferToSpender(fromPerson && fromPerson !== 'DỰ ÁN' ? fromPerson : '');
    setTransferToProject('');
    setTransferAmountInput('');
    setTransferDateInput(new Date().toISOString().split('T')[0]);
    setTransferNotesInput('');
    setShowTransferFundModal(true);
  };

  const summary = useMemo(() => {
    const bySpender: Record<string, { chi: number; quy: number; count: number; transferredOut: number; realSpent: number }> = {};
    let totalProjectExpense = 0;
    let totalProjectFund = 0;

    expenses.forEach((exp) => {
      const name = (exp.spenderName || '').trim() || 'KHÁC';
      if (!bySpender[name]) {
        bySpender[name] = { chi: 0, quy: 0, count: 0, transferredOut: 0, realSpent: 0 };
      }
      
      const isFundRow = (exp.content || '').trim().toLowerCase() === 'quỹ';
      const chi = isFundRow ? 0 : Number(exp.totalAmount || 0);
      const quy = Number(exp.incomeAmount || 0);
      const isTransfer = chi > 0 && quy === 0 && ((exp.content || '').toLowerCase().includes('chuyển quỹ') || (exp.description || '').toLowerCase().includes('chuyển quỹ'));
      
      if (!bySpender[name].transferredOut) bySpender[name].transferredOut = 0;
      if (!bySpender[name].realSpent) bySpender[name].realSpent = 0;

      if (isTransfer) {
        bySpender[name].transferredOut += chi;
      } else {
        bySpender[name].realSpent += chi;
      }

      bySpender[name].chi += chi;
      bySpender[name].quy += quy;
      if (chi > 0) bySpender[name].count += 1;
      
      totalProjectExpense += chi;
      totalProjectFund += quy;
    });

    const totalChi = totalProjectExpense;
    const tonCuoiKy = totalProjectFund - totalProjectExpense;
    const totalLabor = labors.reduce((acc, curr) => acc + (curr.totalAmount || 0), 0);

    return {
      bySpender,
      totalProjectExpense,
      totalProjectFund,
      totalChi,
      tonCuoiKy,
      totalLabor
    };
  }, [expenses, labors]);

  const spenderNames = useMemo(() => {
    return Object.keys(summary.bySpender)
      .filter(n => n !== 'KHÁC' || summary.bySpender[n].chi > 0 || summary.bySpender[n].quy > 0)
      .sort((a, b) => {
        if (a === 'DỰ ÁN') return -1;
        if (b === 'DỰ ÁN') return 1;
        return summary.bySpender[b].chi - summary.bySpender[a].chi;
      });
  }, [summary.bySpender]);

  // Dữ liệu khi lọc một cá nhân cụ thể
  const isPersonalFiltered = selectedSpender && selectedSpender !== 'all';
  const currentSpenderData = isPersonalFiltered ? (summary.bySpender[selectedSpender] || { chi: 0, quy: 0, count: 0 }) : null;
  const currentFund = isPersonalFiltered ? (currentSpenderData?.quy || 0) : summary.totalProjectFund;
  const currentChi = isPersonalFiltered ? (currentSpenderData?.chi || 0) : summary.totalChi;
  const currentTon = isPersonalFiltered ? ((currentSpenderData?.quy || 0) - (currentSpenderData?.chi || 0)) : summary.tonCuoiKy;

  const totalTransferredOut = useMemo(
    () => Object.values(summary.bySpender).reduce((s, d) => s + (d.transferredOut || 0), 0),
    [summary.bySpender]
  );
  const netProjectFund = summary.totalProjectFund - totalTransferredOut;
  const netProjectChi = summary.totalChi - totalTransferredOut;

  return (
    <div className="w-full max-w-full bg-slate-50/80 border-b border-slate-200 overflow-x-hidden">
      {/* 1. THANH CHỈ SỐ TỒN QUỸ DỰ ÁN & TIỆN ÍCH */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 px-2.5 py-2">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 font-bold text-slate-800 text-xs md:text-sm min-w-0">
            <span className="material-symbols-outlined text-primary text-[18px] shrink-0">monitoring</span>
            <span className="truncate">DASHBOARD CHI PHÍ & TỒN QUỸ</span>
          </div>
          {isPersonalFiltered && (
            <span className={`inline-flex items-center gap-1 text-[11px] font-bold shrink-0 max-w-[160px] ${primaryTextCls}`}>
              <span className="truncate">Lọc: {selectedSpender}</span>
              <button 
                onClick={() => onSelectSpender && onSelectSpender('all')}
                className="hover:text-red-600 ml-0.5 text-xs font-bold leading-none cursor-pointer shrink-0"
                title="Bỏ lọc nhân sự"
              >
                ×
              </button>
            </span>
          )}
        </div>

        {/* NÚT ĐIỀU HƯỚNG / CHUYỂN CHẾ ĐỘ XEM */}
        <div className="flex items-center justify-between gap-1.5 text-xs w-full md:w-auto min-w-0">
          <div className="flex items-center rounded-lg border border-slate-200/90 bg-slate-100/80 p-0.5 gap-0.5 overflow-x-auto flex-nowrap no-scrollbar min-w-0 flex-1 md:flex-initial">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`whitespace-nowrap shrink-0 px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 sm:gap-1.5 transition-all cursor-pointer ${
                viewMode === 'grid'
                  ? activeTabTextCls
                  : 'text-slate-500 hover:text-slate-800 hover:bg-white/50'
              }`}
              title="Xem danh sách bảng dashboard chi tiết từng người"
            >
              <span className="material-symbols-outlined text-[14px]">table_rows</span>
              <span className="sm:hidden">Nhân sự</span>
              <span className="hidden sm:inline">Bảng nhân sự</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`whitespace-nowrap shrink-0 px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 sm:gap-1.5 transition-all cursor-pointer ${
                viewMode === 'cards'
                  ? activeTabTextCls
                  : 'text-slate-500 hover:text-slate-800 hover:bg-white/50'
              }`}
              title="Xem danh sách phiếu chi / yêu cầu xuất quỹ"
            >
              <span className="material-symbols-outlined text-[14px]">receipt_long</span>
              <span className="sm:hidden">Yêu cầu</span>
              <span className="hidden sm:inline">Danh sách yêu cầu</span>
              {(() => {
                const pendingCount = (fundRequests || []).filter((fr: any) => {
                  if (currentProjectCode && fr.projectCode !== currentProjectCode) return false;
                  const st = String(fr.status || 'PENDING_CHECK').toUpperCase();
                  return (
                    st === 'PENDING_CHECK' ||
                    st === 'PENDING' ||
                    st === 'CHECKED_WAITING_APPROVAL' ||
                    st === 'APPROVED_WAITING_ACCOUNTING' ||
                    st === 'APPROVED_WAITING_TRANSFER' ||
                    st === 'ACCOUNTING_PROCESSING'
                  );
                }).length;
                return pendingCount > 0 ? (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[11px] font-bold leading-tight">
                    {pendingCount}
                  </span>
                ) : null;
              })()}
            </button>
            {(() => {
              const u = useAuthStore.getState().user as any;
              const levels = useRoleLevelStore.getState().levels || [];
              const minLvl = levels.length > 0 ? Math.min(...levels.map((l: any) => Number(l.level || 99))) : 1;
              const matchedLevel = levels.find((l: any) => l.id === u?.roleLevelId || l.name === u?.role || l.name === u?.title);
              const userLvl = Number(u?.roleLevel ?? (u as any)?.level ?? (matchedLevel as { level?: number } | undefined)?.level ?? 99);
              const isHighest =
                isHighestLevelPerson(u) ||
                isCompanyAdmin(u) ||
                isDirector(u) ||
                (minLvl < 99 && userLvl <= minLvl);
              if (!isHighest) return null;
              return (
                <button
                  type="button"
                  onClick={() => setViewMode('direct' as 'grid' | 'cards')}
                  className={`whitespace-nowrap shrink-0 px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 sm:gap-1.5 transition-colors duration-150 cursor-pointer ${
                    viewMode === 'direct'
                      ? activeTabTextCls
                      : 'text-slate-500 hover:text-slate-800 hover:bg-white/50'
                  }`}
                  title="Cấp quỹ & điều chuyển trực tiếp (chỉ dành cho cấp cao nhất)"
                >
                  <span className="material-symbols-outlined text-[14px]">account_balance_wallet</span>
                  <span className="sm:hidden">Cấp quỹ</span>
                  <span className="hidden sm:inline">Cấp quỹ trực tiếp</span>
                </button>
              );
            })()}
          </div>

          <button
            type="button"
            onClick={() => setShowPersonalModal(true)}
            className={`shrink-0 px-2 sm:px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 shadow-2xs cursor-pointer transition-all ${expandBtnCls}`}
            title="Mở toàn màn hình bảng tổng hợp theo nhân sự"
          >
            <span className="material-symbols-outlined text-[14px]">open_in_full</span>
            <span className="hidden sm:inline">Xem toàn màn hình</span>
          </button>
        </div>
      </div>

      {/* THANH TỔNG CỘNG TOÀN DỰ ÁN (MOBILE) */}
      <div className="md:hidden grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-200 bg-slate-50">
        <div className="px-2 py-2 min-w-0">
          <div className="text-[11px] font-semibold text-slate-500 uppercase truncate">Quỹ nhận</div>
          <div className={`text-xs font-bold font-sans tabular-nums ${fundTotalTextCls} truncate mt-0.5`}>
            {money(netProjectFund)} đ
          </div>
        </div>
        <div className="px-2 py-2 min-w-0">
          <div className="text-[11px] font-semibold text-slate-500 uppercase truncate">Đã chi</div>
          <div className="text-xs font-bold font-sans tabular-nums text-slate-900 truncate mt-0.5">
            {money(netProjectChi)} đ
          </div>
        </div>
        <div className="px-2 py-2 min-w-0">
          <div className="text-[11px] font-semibold text-slate-500 uppercase truncate">Còn tồn quỹ</div>
          <div className={`text-xs font-bold font-sans tabular-nums truncate mt-0.5 ${summary.tonCuoiKy < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
            {money(summary.tonCuoiKy)} đ
          </div>
        </div>
      </div>

      {/* 2. DANH SÁCH PHIẾU CHI */}
      {viewMode === 'direct' && (
        <DirectFundTransferTab
          user={useAuthStore.getState().user}
          projects={useRealtimeStore.getState().projects || []}
          engineers={useRealtimeStore.getState().engineers || []}
          selectedProjectCode={currentProjectCode || ''}
        />
      )}
      {viewMode === 'cards' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-2xs">
          <div className="px-2.5 sm:px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className={`text-xs font-bold ${primaryTextCls} flex items-center gap-1.5`}>
              <span className="material-symbols-outlined text-[15px]">receipt_long</span>
              <span>Danh sách yêu cầu</span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap w-full sm:w-auto">
              <CustomSelect
                variant="toolbar"
                value={fundStatusFilter}
                onChange={(e) => setFundStatusFilter(e.target.value)}
                className="h-8 text-xs font-semibold"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="Chờ kiểm tra">Chờ kiểm tra</option>
                <option value="Chờ duyệt">Chờ duyệt</option>
                <option value="Chờ chuyển khoản">Chờ chuyển khoản</option>
                <option value="Đã chuyển khoản">Đã chuyển khoản</option>
                <option value="Đã hoàn tất">Đã hoàn tất</option>
                <option value="Từ chối">Từ chối</option>
                <option value="Đã chi">Đã chi</option>
              </CustomSelect>
              <div className="relative flex-1 min-w-[120px] sm:flex-initial">
                <span className="material-symbols-outlined text-[14px] text-slate-500 absolute left-2 top-1/2 -translate-y-1/2">search</span>
                <input
                  type="text"
                  value={fundSearch}
                  onChange={(e) => setFundSearch(e.target.value)}
                  placeholder="Tìm mã, nội dung, người gửi..."
                  className="pl-7 pr-2.5 py-1 w-full sm:w-48 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700 focus:outline-none focus:border-[#002060]"
                />
              </div>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('fund-request-updated', { detail: { requestId: '' } }))}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[14px]">refresh</span>
                <span className="hidden sm:inline">Làm mới</span>
              </button>
            </div>
          </div>
          {(() => {
            const reqItems = (fundRequests || [])
              .filter((fr: any) => !currentProjectCode || fr.projectCode === currentProjectCode)
              .map((fr: any) => {
                const st = String(fr.status || 'PENDING_CHECK').toUpperCase();
                const stLabel =
                  st === 'COMPLETED' || st === 'APPROVED' ? 'Đã hoàn tất'
                  : st === 'TRANSFERRED' || st === 'TRANSFERRED_WAITING_CONFIRMATION' ? 'Đã chuyển khoản'
                  : st === 'APPROVED_WAITING_TRANSFER' || st === 'APPROVED_WAITING_ACCOUNTING' || st === 'ACCOUNTING_PROCESSING' ? 'Chờ chuyển khoản'
                  : st === 'CHECKED_WAITING_APPROVAL' ? 'Chờ duyệt'
                  : st === 'REJECTED' || st === 'REJECTED_BY_CHECKER' ? 'Từ chối'
                  : 'Chờ kiểm tra';
                const stBadge =
                  st === 'COMPLETED' || st === 'APPROVED' ? 'bg-white text-emerald-700 border-emerald-300'
                  // allow-badge-border
                  : st === 'REJECTED' || st === 'REJECTED_BY_CHECKER' ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-slate-50 text-slate-800 border-slate-200';
                return {
                  id: `fr-${fr.id}`,
                  raw: fr,
                  statusUpper: st,
                  sortTime: fr.createdAt ? new Date(fr.createdAt).getTime() : 0,
                  code: fr.requestCode || fr.code || (fr.id ? `YCQ-${String(fr.id).slice(0, 6).toUpperCase()}` : '-'),
                  dateStr: fr.createdAt ? new Date(fr.createdAt).toLocaleDateString('vi-VN') : '-',
                  amount: Number(fr.amount) || 0,
                  typeLabel: fr.fundType || 'Yêu cầu cấp quỹ',
                  isRequest: true,
                  purpose: fr.purpose || '-',
                  creator: fr.creatorName || '-',
                  approverInfo: `KT: ${fr.checkerName || '-'} • Duyệt: ${fr.reviewerName || '-'}`,
                  stLabel,
                  stBadge,
                };
              });

            const expItems = (expenses || [])
              .filter((ex: any) => {
                if (String(ex.notes || '').includes('[FUND_ID:') || String(ex.description || '').startsWith('Cấp quỹ hoàn tất:')) {
                  return false;
                }
                return (Number(ex.amount) || 0) > 0 || (Number(ex.incomeAmount) || 0) > 0;
              })
              .map((ex: any) => {
                const isIncome = (Number(ex.incomeAmount) || 0) > 0 && (Number(ex.amount) || 0) === 0;
                const amt = isIncome ? (Number(ex.incomeAmount) || 0) : (Number(ex.amount) || 0);
                const d = ex.expenseDate || ex.date || ex.createdAt;
                return {
                  id: `ex-${ex.id}`,
                  raw: ex,
                  statusUpper: '',
                  sortTime: d ? new Date(d).getTime() : 0,
                  code: ex.stt ? `#${ex.stt}` : '-',
                  dateStr: d ? new Date(d).toLocaleDateString('vi-VN') : '-',
                  amount: amt,
                  typeLabel: isIncome ? 'Cấp quỹ' : 'Phiếu chi',
                  isRequest: false,
                  purpose: [ex.content, ex.description].filter(Boolean).join(' — ') || '-',
                  creator: ex.requester || ex.spenderName || '-',
                  approverInfo: ex.spenderName ? `PT: ${ex.spenderName}` : '-',
                  stLabel: isIncome ? 'Đã cấp quỹ' : 'Đã chi',
                  stBadge: isIncome ? 'bg-slate-50 text-slate-800 border-slate-200' : 'bg-slate-50 text-slate-700 border-slate-200',
                };
              });

            const q = fundSearch.trim().toLowerCase();
            const list = [...reqItems, ...expItems]
              .filter((item) => {
                if (fundStatusFilter !== 'ALL' && item.stLabel !== fundStatusFilter) return false;
                if (q) {
                  const hay = `${item.code} ${item.purpose} ${item.creator} ${item.approverInfo}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              })
              .sort((a, b) => b.sortTime - a.sortTime);

            return (
              <>
                {/* Mobile Card List (Danh sách yêu cầu) */}
                <div className="md:hidden divide-y divide-slate-200 bg-white">
                  {list.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-slate-500 italic">
                      Chưa có phiếu chi hoặc yêu cầu cấp quỹ nào cho dự án này.
                    </div>
                  ) : (
                    list.map((item, idx) => (
                      <div
                        key={item.id || idx}
                        onClick={() => item.isRequest && onReviewFundRequest?.(item.raw)}
                        className={`p-2.5 space-y-1.5 ${item.isRequest ? 'active:bg-slate-50 cursor-pointer' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-sans tabular-nums text-[11px] font-bold text-slate-700 shrink-0">{item.code}</span>
                            <span className="text-[11px] font-semibold text-slate-500 truncate">
                              · {item.typeLabel}
                            </span>
                          </div>
                          <span className="font-sans font-bold text-xs tabular-nums text-slate-900 shrink-0">
                            {item.amount.toLocaleString('vi-VN')} đ
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-800 line-clamp-2 min-w-0 flex-1">
                            {item.purpose}
                          </p>
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold shrink-0 text-slate-700">
                            <span className={`w-1.5 h-1.5 rounded-full ${item.statusUpper === 'COMPLETED' || item.statusUpper === 'APPROVED' ? 'bg-emerald-600' : item.statusUpper === 'REJECTED' || item.statusUpper === 'REJECTED_BY_CHECKER' ? 'bg-rose-600' : 'bg-amber-500'}`} />
                            {item.stLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {item.dateStr} · {item.creator}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop Table (Danh sách yêu cầu) */}
                <div className="hidden md:block overflow-x-auto max-h-[calc(100vh-220px)] custom-scrollbar">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2 w-12 text-center">STT</th>
                        <th className="px-3 py-2 w-28">Mã phiếu</th>
                        <th className="px-3 py-2 w-28">Ngày lập</th>
                        <th className="px-3 py-2 w-32 text-right">Số tiền</th>
                        <th className="px-3 py-2 w-28">Loại quỹ</th>
                        <th className="px-3 py-2">Mục đích sử dụng</th>
                        <th className="px-3 py-2 w-32">Người lập</th>
                        <th className="px-3 py-2 w-36">KT / Duyệt</th>
                        <th className="px-3 py-2 w-32 text-center">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-3 py-2 text-center text-slate-500 italic">
                            Chưa có phiếu chi hoặc yêu cầu cấp quỹ nào cho dự án này.
                          </td>
                        </tr>
                      ) : (
                        list.map((item, idx) => {
                          const canOpen = item.isRequest;
                          return (
                            <tr
                              key={item.id || idx}
                              onClick={() => canOpen && onReviewFundRequest?.(item.raw)}
                              className={canOpen ? 'hover:bg-blue-50/60 cursor-pointer transition-colors' : 'hover:bg-slate-50/80'}
                              title={canOpen ? 'Nhấn để xem chi tiết / xử lý phiếu cấp quỹ' : undefined}
                            >
                              <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                              <td className="px-3 py-2 font-sans tabular-nums font-semibold text-slate-700">{item.code}</td>
                              <td className="px-3 py-2 text-slate-600">{item.dateStr}</td>
                              <td className="px-3 py-2 text-right font-bold text-slate-900">{item.amount.toLocaleString('vi-VN')} đ</td>
                              <td className="px-3 py-2">
                                <span className={`text-xs font-semibold ${item.isRequest ? 'text-indigo-700' : 'text-slate-700'}`}>
                                  {item.typeLabel}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-slate-800">{item.purpose}</td>
                              <td className="px-3 py-2 text-slate-700">{item.creator}</td>
                              <td className="px-3 py-2 text-[11px] text-slate-600">{item.approverInfo}</td>
                              <td className="px-3 py-2 text-center">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                                  <span className={`w-1.5 h-1.5 rounded-full ${item.statusUpper === 'COMPLETED' || item.statusUpper === 'APPROVED' ? 'bg-emerald-600' : item.statusUpper === 'REJECTED' || item.statusUpper === 'REJECTED_BY_CHECKER' ? 'bg-rose-600' : 'bg-amber-500'}`} />
                                  {item.stLabel}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* 3. CHẾ ĐỘ BẢNG DASHBOARD TỔNG THỂ TỪNG NHÂN SỰ (HIỂN THỊ TRỰC TIẾP KHÔNG CẦN BẤM MODAL) */}
      {viewMode === 'grid' && (
        <div className="border-t md:border border-slate-200/90 rounded-lg overflow-hidden bg-white shadow-2xs">
          {/* Mobile Staff Summary List */}
          <div className="md:hidden divide-y divide-slate-200 bg-white">
            {spenderNames.length === 0 ? (
              <div className="py-4 px-3 text-center text-xs text-slate-500 italic">
                Chưa có giao dịch chi phí của nhân sự nào.
              </div>
            ) : (
              <>
                {(mobileSpenderExpanded ? spenderNames : spenderNames.slice(0, 4)).map((name) => {
                  const data = summary.bySpender[name];
                  const ton = data.quy - data.chi;
                  const isOver = ton < 0;
                  const isSelected = selectedSpender === name;
                  const quyNhan = data.quy - (data.transferredOut || 0);
                  const daChi = data.realSpent || 0;

                  return (
                    <div
                      key={name}
                      onClick={() => onSelectSpender && onSelectSpender(isSelected ? 'all' : name)}
                      className={`p-2.5 space-y-1.5 cursor-pointer transition-colors ${
                        isSelected ? (isOpsErp ? 'bg-[#F9FAFB]' : 'bg-blue-50/70') : 'active:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span className="material-symbols-outlined text-[15px] text-slate-500 shrink-0">
                            {name === 'DỰ ÁN' ? 'apartment' : 'person'}
                          </span>
                          <span className="font-bold text-xs text-slate-900 truncate">{name}</span>
                          {isSelected && (
                            <span className={`text-[11px] font-bold shrink-0 ${primaryTextCls}`}>
                              · Đang lọc
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className={`font-sans font-bold text-xs tabular-nums ${isOver ? 'text-rose-600' : 'text-emerald-700'}`}>
                            {money(ton)} đ
                          </span>
                          <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                            isOver
                              ? 'text-rose-700'
                              : ton === 0
                                ? 'text-slate-500'
                                : 'text-emerald-700'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${isOver ? 'bg-rose-600' : ton === 0 ? 'bg-slate-400' : 'bg-emerald-600'}`} />
                            {isOver ? 'Âm quỹ' : ton === 0 ? 'Hết quỹ' : 'Còn giữ quỹ'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[11px] font-sans tabular-nums text-slate-600 truncate min-w-0">
                          Quỹ: {money(quyNhan)} · Đã chi: {money(daChi)}
                        </div>
                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {onSelectSpender && (
                            <button
                              type="button"
                              onClick={() => onSelectSpender(isSelected ? 'all' : name)}
                              className={`p-1 rounded text-xs cursor-pointer ${
                                isSelected ? 'bg-blue-600 text-white' : 'text-primary bg-slate-100'
                              }`}
                              title={isSelected ? 'Hủy lọc' : `Lọc theo ${name}`}
                            >
                              <span className="material-symbols-outlined text-[14px]">filter_alt</span>
                            </button>
                          )}
                          {onAllocateFund && (
                            <button
                              type="button"
                              onClick={() => onAllocateFund(name)}
                              className="p-1 text-emerald-700 bg-emerald-50 rounded text-xs cursor-pointer"
                              title={`Cấp quỹ cho ${name}`}
                            >
                              <span className="material-symbols-outlined text-[14px]">add_circle</span>
                            </button>
                          )}
                          {onTransferFund && (
                            <button
                              type="button"
                              onClick={() => openTransferModal(name)}
                              className="p-1 text-amber-700 bg-amber-50 rounded text-xs cursor-pointer"
                              title={`Chuyển quỹ từ ${name}`}
                            >
                              <span className="material-symbols-outlined text-[14px]">swap_horiz</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {spenderNames.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setMobileSpenderExpanded((prev) => !prev)}
                    className={`w-full py-2 text-[11px] font-bold ${primaryTextCls} bg-slate-50 hover:bg-slate-100 flex items-center justify-center gap-1 cursor-pointer`}
                  >
                    <span className="material-symbols-outlined text-[15px]">
                      {mobileSpenderExpanded ? 'expand_less' : 'expand_more'}
                    </span>
                    <span>
                      {mobileSpenderExpanded
                        ? 'Thu gọn danh sách nhân sự'
                        : `Xem thêm ${spenderNames.length - 4} nhân sự`}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>

          <div className="hidden md:block overflow-x-auto table-scrollbar custom-scrollbar">
            <table className="w-full text-left border-collapse min-w-[700px] text-xs">
              <thead>
                <tr className="bg-slate-100/90 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-tight">
                  <th className="py-2 px-3 text-center w-10">STT</th>
                  <th className="py-2 px-3 min-w-[140px]">Nhân sự / Người phụ trách</th>
                  <th className="py-2 px-3 text-right min-w-[110px]">Quỹ nhận (đ)</th>
                  <th className="py-2 px-3 text-right min-w-[110px]">Đã chi (đ)</th>
                  <th className="py-2 px-3 text-right min-w-[110px]">Còn tồn quỹ (đ)</th>
                  <th className="py-2 px-3 text-center min-w-[100px]">Trạng thái</th>
                  <th className="py-2 px-2 text-center w-[56px]">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {spenderNames.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-2 text-center text-slate-500 italic">Chưa có giao dịch chi phí của nhân sự nào.</td>
                  </tr>
                ) : (
                  spenderNames.map((name, idx) => {
                    const data = summary.bySpender[name];
                    const ton = data.quy - data.chi;
                    const isOver = ton < 0;
                    const isSelected = selectedSpender === name;

                    return (
                      <tr 
                        key={name}
                        onClick={() => onSelectSpender && onSelectSpender(isSelected ? 'all' : name)}
                        className={`hover:bg-blue-50/50 transition-colors cursor-pointer ${
                          isSelected ? 'bg-blue-50/80 font-semibold' : (idx % 2 === 1 ? 'bg-slate-50/30' : '')
                        }`}
                        title={isSelected ? 'Bấm để hủy lọc' : `Bấm để lọc xem phiếu chi của ${name}`}
                      >
                        <td className="py-2 px-3 text-center text-slate-500 text-[11px]">{idx + 1}</td>
                        <td className="py-2 px-3 font-bold text-slate-900">
                          <div className="flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-[15px] text-slate-500">
                              {name === 'DỰ ÁN' ? 'apartment' : 'person'}
                            </span>
                            <span>{name}</span>
                            {isSelected && (
                              <span className="text-[11px] px-1.5 py-0.2 bg-blue-100 text-blue-700 rounded-full font-bold">Đang lọc</span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-semibold text-slate-800">
                          {money(data.quy - (data.transferredOut || 0))}
                        </td>
                        <td className="py-2 px-3 text-right font-semibold text-slate-800">
                          {money(data.realSpent || 0)}
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${isOver ? 'text-red-600' : 'text-emerald-700'}`}>
                          {money(ton)}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <div className="flex flex-col items-center gap-0.5">
                            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              isOver 
                                ? 'text-rose-700' 
                                : ton === 0 
                                  ? 'text-slate-500' 
                                  : 'text-emerald-700'
                            }`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${isOver ? 'bg-rose-600' : ton === 0 ? 'bg-slate-400' : 'bg-emerald-600'}`} />
                              {isOver ? 'Âm quỹ' : ton === 0 ? 'Hết quỹ' : 'Còn giữ quỹ'}
                            </span>
                            {isOver && data.transferredOut > 0 && (
                              <span className="text-[11px] text-slate-600 font-semibold" title={`Nhân sự này đã chuyển ${money(data.transferredOut)} đ sang dự án khác`}>
                                Đã chuyển DA khác {money(data.transferredOut)} đ
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-center w-[56px]" onClick={(e) => e.stopPropagation()}>
                          <RowActionMenu
                            items={[
                              {
                                key: 'filter',
                                label: isSelected ? 'Hủy lọc phiếu chi' : `Lọc phiếu chi (${name})`,
                                icon: 'filter_alt',
                                hidden: !onSelectSpender,
                                onClick: () => onSelectSpender?.(isSelected ? 'all' : name),
                              },
                              {
                                key: 'allocate',
                                label: 'Cấp / Nạp thêm quỹ',
                                icon: 'add_circle',
                                hidden: !onAllocateFund,
                                onClick: () => onAllocateFund?.(name),
                              },
                              {
                                key: 'transfer',
                                label: 'Chuyển quỹ sang DA khác',
                                icon: 'swap_horiz',
                                hidden: !onTransferFund,
                                onClick: () => openTransferModal(name),
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-black border-t-2 border-slate-300 text-slate-900 text-xs">
                  <td colSpan={2} className="py-1.5 px-2.5 text-right uppercase text-[11px] text-slate-700">
                    Tổng cộng toàn dự án:
                  </td>
                  <td className={`py-1.5 px-2.5 text-right ${fundTotalTextCls} font-bold`}>
                    {money(summary.totalProjectFund - Object.values(summary.bySpender).reduce((s, d) => s + (d.transferredOut || 0), 0))} đ
                  </td>
                  <td className="py-1.5 px-2.5 text-right text-indigo-900 font-bold">
                    {money(summary.totalChi - Object.values(summary.bySpender).reduce((s, d) => s + (d.transferredOut || 0), 0))} đ
                  </td>
                  <td className={`py-1.5 px-2.5 text-right font-black ${summary.tonCuoiKy < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                    {money(summary.tonCuoiKy)} đ
                  </td>
                  <td colSpan={2} className="py-1.5 px-2.5 text-center text-[11px] font-semibold text-slate-600">
                    {summary.tonCuoiKy < 0 ? (
                      <span className="inline-flex items-center justify-center gap-1 text-rose-600">
                        <AlertTriangle size={14} strokeWidth={2} className="shrink-0" />
                        <span>Toàn DA đang âm quỹ</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center justify-center gap-1 text-emerald-700">
                        <Check size={14} strokeWidth={2} className="shrink-0" />
                        <span>Toàn DA còn tồn quỹ</span>
                      </span>
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* MODAL TỔNG HỢP CHI TIẾT TẤT CẢ NHÂN SỰ (FULL DIALOG KHI CẦN XEM TOÀN MÀN HÌNH) */}
      <Modal isOpen={showPersonalModal} onClose={() => setShowPersonalModal(false)} title="DASHBOARD CHI PHÍ & TỒN QUỸ THEO TỪNG NHÂN SỰ" size="xl">
        <div className="space-y-4 p-1 md:p-3 max-h-[75vh] overflow-y-auto custom-scrollbar">
          <div /* allow-badge-border */ className="flex flex-wrap items-center justify-between gap-2 bg-blue-50/60 p-3 rounded-lg border border-blue-100 text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-blue-600 text-base">info</span>
              <span>Bảng tổng hợp phản ánh số tiền được cấp (Quỹ nhận), số tiền đã chi tiêu và số dư tồn quỹ của từng nhân sự phụ trách.</span>
            </div>
            <div className="text-slate-500 text-[11px]">
              Dự án: <strong className="text-slate-800">{currentProjectCode || 'Hiện tại'}</strong>
            </div>
          </div>

          {spenderNames.length === 0 ? (
            <div className="text-slate-500 italic py-8 text-center">Chưa có dữ liệu giao dịch chi phí của nhân sự nào.</div>
          ) : (
            <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-xs">
              <table className="w-full text-left border-collapse min-w-[650px] text-xs">
                <thead>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-tight">
                    <th className="py-2 px-2 text-center w-10">STT</th>
                    <th className="py-2 px-2.5 min-w-[140px]">Người phụ trách / Nhân sự</th>
                    <th className="py-2 px-2.5 text-right min-w-[105px]">Quỹ nhận (đ)</th>
                    <th className="py-2 px-2.5 text-right min-w-[105px]">Đã chi (đ)</th>
                    <th className="py-2 px-2.5 text-right min-w-[105px]">Tồn quỹ (đ)</th>
                    <th className="py-2 px-2 text-center w-24">Trạng thái</th>
                    <th className="py-2 px-1.5 text-center w-[48px]">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {spenderNames.map((name, idx) => {
                    const data = summary.bySpender[name];
                    const ton = data.quy - data.chi;
                    const isOver = ton < 0;
                    const isSelected = selectedSpender === name;

                    return (
                      <tr 
                        key={name}
                        className={`hover:bg-blue-50/40 transition-colors ${isSelected ? 'bg-blue-50/70 font-semibold' : ''}`}
                      >
                        <td className="py-1.5 px-2 text-center text-slate-500 text-[11px]">{idx + 1}</td>
                        <td className="py-1.5 px-2.5 font-bold text-slate-900">
                          <div className="flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-[15px] text-slate-500">
                              {name === 'DỰ ÁN' ? 'apartment' : 'person'}
                            </span>
                            <span>{name}</span>
                            {isSelected && (
                              <span className="text-[11px] px-1 py-0.2 bg-blue-100 text-blue-700 rounded">Đang lọc</span>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-semibold text-slate-800">
                          {money(data.quy)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-semibold text-slate-800">
                          {money(data.chi)}
                        </td>
                        <td className={`py-1.5 px-2.5 text-right font-bold ${isOver ? 'text-red-600' : 'text-emerald-700'}`}>
                          {money(ton)}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <StatusDot
                            status={isOver ? 'Âm quỹ' : ton === 0 ? 'Đã hết quỹ' : 'Còn giữ quỹ'}
                            tone={isOver ? 'danger' : ton === 0 ? 'neutral' : 'success'}
                          />
                        </td>
                        <td className="py-1.5 px-1.5 text-center w-[48px]" onClick={(e) => e.stopPropagation()}>
                          <RowActionMenu
                            items={[
                              {
                                key: 'filter',
                                label: isSelected ? 'Hủy lọc phiếu chi' : 'Lọc xem phiếu chi',
                                icon: 'filter_alt',
                                hidden: !onSelectSpender,
                                onClick: () => {
                                  onSelectSpender?.(isSelected ? 'all' : name);
                                  setShowPersonalModal(false);
                                },
                              },
                              {
                                key: 'allocate',
                                label: 'Cấp / Nạp thêm quỹ',
                                icon: 'add_circle',
                                hidden: !onAllocateFund,
                                onClick: () => {
                                  setShowPersonalModal(false);
                                  onAllocateFund?.(name);
                                },
                              },
                              {
                                key: 'transfer',
                                label: 'Chuyển quỹ sang DA khác',
                                icon: 'swap_horiz',
                                hidden: !onTransferFund,
                                onClick: () => {
                                  setShowPersonalModal(false);
                                  openTransferModal(name);
                                },
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100/90 font-black border-t-2 border-slate-300 text-slate-900">
                    <td colSpan={2} className="py-1.5 px-2.5 text-right uppercase text-[11px]">
                      Tổng cộng toàn dự án:
                    </td>
                    <td className="py-1.5 px-2.5 text-right text-blue-900">
                      {money(summary.totalProjectFund)}
                    </td>
                    <td className="py-1.5 px-2.5 text-right text-indigo-900">
                      {money(summary.totalChi)}
                    </td>
                    <td className={`py-1.5 px-2.5 text-right ${summary.tonCuoiKy < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {money(summary.tonCuoiKy)}
                    </td>
                    <td colSpan={2} className="py-1.5 px-2.5 text-center text-slate-500 font-normal text-[11px]">
                      {summary.tonCuoiKy < 0 ? 'Dự án đang âm quỹ' : 'Dự án còn tồn quỹ'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </Modal>

      {/* MODAL THÊM / NẠP QUỸ CÔNG TRÌNH */}
      <Modal isOpen={showAddFundModal} onClose={() => setShowAddFundModal(false)} title="THÊM / NẠP QUỸ CÔNG TRÌNH" size="md">
        <form onSubmit={handleSaveFundModal} className="p-4 space-y-4">
          <div /* allow-badge-border */ className="bg-blue-50/60 p-3.5 rounded-lg border border-blue-100 space-y-2 text-xs">
            <div className="flex justify-between items-center text-slate-600">
              <span className="font-medium">Quỹ ban đầu / hiện tại:</span>
              <span className="font-bold text-slate-800 text-sm">{money(summary.totalProjectFund)} VNĐ</span>
            </div>
            
            {fundAmountInput.trim() !== '' && !isNaN(Number(fundAmountInput.replace(/[,.]/g, ''))) && Number(fundAmountInput.replace(/[,.]/g, '')) > 0 && (
              <>
                <div className="flex justify-between items-center text-emerald-600 border-t border-blue-100 pt-2">
                  <span className="font-medium">Nạp thêm:</span>
                  <span className="font-bold text-emerald-700 text-sm">
                    + {money(Number(fundAmountInput.replace(/[,.]/g, '')))} VNĐ
                  </span>
                </div>
                <div className="flex justify-between items-center text-blue-900 border-t border-blue-200/60 pt-2 font-bold">
                  <span>Tổng quỹ sau khi nạp:</span>
                  <span className="text-base text-blue-700">
                    {money(summary.totalProjectFund + Number(fundAmountInput.replace(/[,.]/g, '')))} VNĐ
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Ngày nạp *
              </label>
              <input
                type="date"
                required
                value={fundDateInput}
                onChange={(e) => setFundDateInput(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nhập số tiền nạp thêm (VNĐ)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={fundAmountInput}
                onChange={(e) => setFundAmountInput(e.target.value)}
                placeholder="Ví dụ: 5000000"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
                autoFocus
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowAddFundModal(false)}
              className="px-4 py-1.5 border border-slate-200 rounded-lg font-semibold text-slate-600 hover:bg-slate-100 text-xs transition-colors"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-5 py-1.5 bg-primary text-white rounded-lg font-bold text-xs hover:opacity-90 transition-opacity shadow-xs"
            >
              Lưu Quỹ
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL CHUYỂN QUỸ */}
      <Modal isOpen={showTransferFundModal} onClose={() => setShowTransferFundModal(false)} title="CHUYỂN QUỸ DỰ ÁN" size="md">
        <form onSubmit={handleSaveTransferModal} className="p-4 space-y-4">
          <div /* allow-badge-border */ className="bg-amber-50/70 p-3.5 rounded-lg border border-amber-200 space-y-1.5 text-xs text-amber-900">
            <div className="flex justify-between items-center font-bold">
              <span>Dự án nguồn:</span>
              <span className="text-primary font-black">{currentProjectCode || 'Dự án hiện tại'}</span>
            </div>
            <div className="flex justify-between items-center">
              <span>Người chuyển / Nguồn quỹ:</span>
              <span className="font-bold">{transferFromSpender === 'DỰ ÁN' ? 'Quỹ Tổng Dự Án' : transferFromSpender}</span>
            </div>
            {transferFromSpender && transferFromSpender !== 'DỰ ÁN' && summary.bySpender[transferFromSpender] && (
              <div className="flex justify-between items-center border-t border-amber-200/60 pt-1 text-slate-700">
                <span>Tồn quỹ hiện tại:</span>
                <span className="font-bold text-emerald-700">
                  {money(summary.bySpender[transferFromSpender].quy - summary.bySpender[transferFromSpender].chi)} VNĐ
                </span>
              </div>
            )}
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Dự án nhận quỹ *</label>
              <CustomSelect
                required
                value={transferToProject}
                onChange={(e) => setTransferToProject(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold focus:ring-2 focus:ring-primary focus:outline-none bg-white"
              >
                <option value="">-- Chọn dự án đích --</option>
                {projects.filter(p => p.code !== currentProjectCode).map(p => (
                  <option key={p.code} value={p.code}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </CustomSelect>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Người nhận quỹ ở DA đích</label>
                <CustomSelect
                  value={transferToSpender}
                  onChange={(e) => setTransferToSpender(e.target.value)}
                  searchable
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
                >
                  <option value="">{transferFromSpender === 'DỰ ÁN' ? '-- Mặc định: DỰ ÁN --' : `-- Mặc định: ${transferFromSpender} --`}</option>
                  <option value="DỰ ÁN">DỰ ÁN</option>
                  {(useRealtimeStore.getState().engineers || []).map((eng: any) => {
                    const nm = eng.name || eng.fullName || eng.username;
                    return nm ? (
                      <option key={eng.id} value={nm}>
                        {nm}
                      </option>
                    ) : null;
                  })}
                </CustomSelect>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Ngày chuyển *</label>
                <input
                  type="date"
                  required
                  value={transferDateInput}
                  onChange={(e) => setTransferDateInput(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold focus:ring-2 focus:ring-primary focus:outline-none bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Số tiền chuyển (VNĐ) *</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={transferAmountInput}
                onChange={(e) => setTransferAmountInput(e.target.value)}
                placeholder="Ví dụ: 5000000"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-amber-700 focus:ring-2 focus:ring-primary focus:outline-none bg-white"
                autoFocus
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Ghi chú chuyển quỹ</label>
              <input
                type="text"
                value={transferNotesInput}
                onChange={(e) => setTransferNotesInput(e.target.value)}
                placeholder="Ví dụ: Tạm ứng quỹ thi công..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-primary focus:outline-none bg-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowTransferFundModal(false)}
              className="px-4 py-1.5 border border-slate-200 rounded-lg font-semibold text-slate-600 hover:bg-slate-100 text-xs transition-colors"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={transferSubmitting}
              className="px-5 py-1.5 bg-amber-600 text-white rounded-lg font-bold text-xs hover:bg-amber-700 transition-colors shadow-xs flex items-center gap-1 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[16px]">swap_horiz</span>
              {transferSubmitting ? 'Đang chuyển...' : 'Thực hiện chuyển quỹ'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
