import React, { useEffect, useMemo, useState } from 'react';
import { TelemetryRingGauge, BentoPanel } from '../../components/dashboard/TelemetryRingGauge';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from 'recharts';
import { DocumentTrack } from '@/types';
import { useRealtimeStore, getDocumentRollup } from '@/services/realtimeStore';
import { CustomSelect } from '@/components/common/CustomSelect';
import { useTableDisplay, TablePaginationFooter } from '@/components/common/TablePagination';
import { formatCurrency, calculateDocumentDueInfo, formatDateDisplay } from './documentConstants';

interface DocumentOverviewTabProps {
  inputDocs: DocumentTrack[];
  outputDocs: DocumentTrack[];
  isLockedProject?: boolean;
  lockedProjectCode?: string;
  externalSearchQuery?: string;
  onSelectTab: (tab: 'input' | 'output') => void;
  onViewDetail: (doc: DocumentTrack) => void;
}

type TimeRangePreset = '30d' | 'quarter' | '6m' | 'custom';
type FlowFilter = 'all' | 'input' | 'output';
type QuickMetricFilter = 'all' | 'pending' | 'overdue' | 'no_due' | 'has_remaining';
type SortField = 'remaining' | 'dueDate' | 'approved' | 'code';

const NAVY = '#002060';
const EMERALD = '#059669';
const ROSE = '#dc2626';
const AMBER = '#d97706';

function toDayStr(raw?: string | null): string {
  if (!raw) return '';
  return String(raw).slice(0, 10);
}

function formatCompactMoney(v: number): string {
  if (Math.abs(v) >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(1)}B`;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(0)}M`;
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}K`;
  return String(v);
}

function getDocAmounts(d: DocumentTrack, allTracks?: DocumentTrack[]) {
  if (allTracks && !d.parentId) {
    const rollup = getDocumentRollup(d, allTracks);
    if (rollup.childCount > 0) {
      return {
        proposed: rollup.contractAmount,
        approved: rollup.contractAmount,
        paid: rollup.paid,
        actualRevenue: rollup.actualRevenue,
        remaining: rollup.remaining,
      };
    }
  }
  const proposed = Number(d.initialProposedAmount ?? d.totalAmount ?? d.contractValue ?? 0);
  const approved = Number(d.approvedAmount ?? proposed);
  const paid = Number(d.paidAmount ?? d.prepayAmount ?? 0);
  const actualRevenue = d.isSettled
    ? Number(d.actualRevenue ?? paid)
    : d.actualRevenue != null
    ? Number(d.actualRevenue)
    : d.acceptedAmount && d.acceptedAmount > 0
    ? Number(d.acceptedAmount)
    : paid;
  const remaining = d.isSettled ? 0 : Math.max(0, approved - paid);
  return { proposed, approved, paid, actualRevenue, remaining };
}

function isMissingChecklist(d: DocumentTrack): boolean {
  if (d.docStatus === 'Hủy' || d.docStatus === 'Nháp') return false;
  if (Array.isArray(d.checklist) && d.checklist.length > 0) {
    return d.checklist.some((c) => c.isRequired && c.status !== 'HOP_LE');
  }
  return !d.fileUrls || d.fileUrls.length === 0;
}

function isMissingPaymentProofOrSign(d: DocumentTrack): boolean {
  const { paid } = getDocAmounts(d);
  if (paid <= 0) return false;
  const installments = Array.isArray(d.installments) ? d.installments : [];
  if (installments.length > 0) {
    return installments.some(
      (inst) =>
        !inst.proofFileUrls ||
        inst.proofFileUrls.length === 0 ||
        inst.confirmationStatus !== 'DA_XAC_NHAN'
    );
  }
  return d.signatureStatus !== 'DA_KY' && (!d.fileUrls || d.fileUrls.length === 0);
}

function hasPostApprovalVersionChange(d: DocumentTrack): boolean {
  const versions = Array.isArray(d.versions) ? d.versions : [];
  if (versions.length < 2) return false;
  const approvedIdx = versions.findIndex((v) =>
    String(v.snapshot?.docStatus || '').toLowerCase().includes('duyệt')
  );
  return approvedIdx >= 0 && approvedIdx < versions.length - 1;
}

export const DocumentOverviewTab: React.FC<DocumentOverviewTabProps> = ({
  inputDocs,
  outputDocs,
  isLockedProject = false,
  lockedProjectCode = '',
  externalSearchQuery,
  onSelectTab,
  onViewDetail,
}) => {
  const projects = useRealtimeStore((s) => s.projects || []);
  const isInitialLoading = useRealtimeStore((s) => (s as any).isLoading);

  const [scopeProject, setScopeProject] = useState<string>(() =>
    isLockedProject && lockedProjectCode ? lockedProjectCode : 'ALL'
  );

  useEffect(() => {
    if (isLockedProject && lockedProjectCode) {
      setScopeProject(lockedProjectCode);
    }
  }, [isLockedProject, lockedProjectCode]);
  const [timePreset, setTimePreset] = useState<TimeRangePreset>('6m');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [flowFilter, setFlowFilter] = useState<FlowFilter>('all');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (externalSearchQuery !== undefined) {
      setSearchQuery(externalSearchQuery);
    }
  }, [externalSearchQuery]);
  const [quickFilter, setQuickFilter] = useState<QuickMetricFilter>('all');

  const [agingFlow, setAgingFlow] = useState<'input' | 'output'>('input');
  const [debtStructureGroup, setDebtStructureGroup] = useState<'project' | 'partner'>('project');
  const [sortField, setSortField] = useState<SortField>('remaining');
  const [sortAsc, setSortAsc] = useState(false);

  const projectNameMap = useMemo(() => {
    const m = new Map<string, string>();
    projects.forEach((p: any) => {
      if (p.code) m.set(String(p.code), p.name || p.code);
      if (p.id) m.set(String(p.id), p.name || p.code);
    });
    return m;
  }, [projects]);

  const dateRange = useMemo(() => {
    const now = new Date();
    const toStr = toDayStr(now.toISOString());
    if (timePreset === 'custom') {
      return { from: customFrom, to: customTo };
    }
    const start = new Date(now);
    if (timePreset === '30d') {
      start.setDate(now.getDate() - 30);
    } else if (timePreset === 'quarter') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      start.setMonth(qMonth, 1);
    } else {
      start.setMonth(now.getMonth() - 6);
    }
    return { from: toDayStr(start.toISOString()), to: toStr };
  }, [timePreset, customFrom, customTo]);

  const allDocs = useMemo(() => {
    const taggedInput = inputDocs.map((d) => ({ ...d, flowType: 'input' as const }));
    const taggedOutput = outputDocs.map((d) => ({ ...d, flowType: 'output' as const }));
    return [...taggedInput, ...taggedOutput];
  }, [inputDocs, outputDocs]);

  const availableStatuses = useMemo(() => {
    const set = new Set<string>();
    allDocs.forEach((d) => {
      if (d.docStatus) set.add(d.docStatus);
    });
    return Array.from(set);
  }, [allDocs]);

  const allDocIdSet = useMemo(() => new Set(allDocs.map((d) => d.id)), [allDocs]);

  const filteredAllDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allDocs.filter((d) => {
      if (scopeProject !== 'ALL') {
        const matchProj = d.projectCode === scopeProject || d.projectId === scopeProject;
        if (!matchProj) return false;
      }
      if (flowFilter !== 'all' && d.flowType !== flowFilter) return false;
      if (statusFilter !== 'ALL' && d.docStatus !== statusFilter) return false;

      const refDate = toDayStr(d.createdAt || d.sendDate || d.receiveDate || d.dueDate);
      if (dateRange.from && refDate && refDate < dateRange.from) return false;
      if (dateRange.to && refDate && refDate > dateRange.to) return false;

      if (q) {
        const pName = projectNameMap.get(String(d.projectCode || d.projectId || '')) || '';
        const hay = `${d.contractNo || ''} ${d.contractName || ''} ${d.company || ''} ${pName} ${d.projectCode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allDocs, scopeProject, flowFilter, statusFilter, dateRange, searchQuery, projectNameMap]);

  // Chỉ giữ hồ sơ chính (top-level) để cộng tổng không bị cộng trùng đợt con
  const filteredBaseDocs = useMemo(
    () => filteredAllDocs.filter((d) => !d.parentId || !allDocIdSet.has(d.parentId)),
    [filteredAllDocs, allDocIdSet]
  );

  const filteredInputDocs = useMemo(
    () => filteredBaseDocs.filter((d) => d.flowType === 'input'),
    [filteredBaseDocs]
  );
  const filteredOutputDocs = useMemo(
    () => filteredBaseDocs.filter((d) => d.flowType === 'output'),
    [filteredBaseDocs]
  );

  // 2. Hàng tổng quan công nợ
  const inputStats = useMemo(() => {
    let totalMustPay = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let pendingCount = 0;
    let overdueCount = 0;
    let noDueCount = 0;

    filteredInputDocs.forEach((d) => {
      const { approved, paid, remaining } = getDocAmounts(d, allDocs);
      totalMustPay += approved;
      totalPaid += paid;
      totalRemaining += remaining;

      if (d.docStatus === 'Chờ duyệt' || d.docStatus === 'Chờ thanh toán') {
        pendingCount += 1;
      }
      const rollup = getDocumentRollup(d, allDocs);
      const due = calculateDocumentDueInfo(rollup.effectiveDueDate ? { ...d, dueDate: rollup.effectiveDueDate } : d);
      if (due.status === 'overdue') overdueCount += 1;
      if (due.status === 'none') noDueCount += 1;
    });

    return { totalMustPay, totalPaid, totalRemaining, pendingCount, overdueCount, noDueCount };
  }, [filteredInputDocs, allDocs]);

  const outputStats = useMemo(() => {
    let totalMustCollect = 0;
    let totalActualRevenue = 0;
    let totalCollected = 0;
    let totalRemaining = 0;
    let pendingCount = 0;
    let overdueCount = 0;
    let noDueCount = 0;

    filteredOutputDocs.forEach((d) => {
      const { approved, paid, actualRevenue, remaining } = getDocAmounts(d, allDocs);
      totalMustCollect += approved;
      totalActualRevenue += actualRevenue;
      totalCollected += paid;
      totalRemaining += remaining;

      if (d.docStatus === 'Chờ gửi' || d.docStatus === 'Chờ khách hàng xác nhận') {
        pendingCount += 1;
      }
      const rollup = getDocumentRollup(d, allDocs);
      const due = calculateDocumentDueInfo(rollup.effectiveDueDate ? { ...d, dueDate: rollup.effectiveDueDate } : d);
      if (due.status === 'overdue') overdueCount += 1;
      if (due.status === 'none') noDueCount += 1;
    });

    return { totalMustCollect, totalActualRevenue, totalCollected, totalRemaining, pendingCount, overdueCount, noDueCount };
  }, [filteredOutputDocs, allDocs]);

  // 3. Khu Ưu tiên xử lý (cảnh báo theo từng đợt nếu hồ sơ chính có đợt con)
  const priorityQueue = useMemo(() => {
    const parentIdsWithChildren = new Set<string>();
    allDocs.forEach((x) => {
      if (x.parentId) parentIdsWithChildren.add(x.parentId);
    });

    return filteredAllDocs
      .map((d) => {
        if (d.docStatus === 'Hủy') return null;
        if (!d.parentId && parentIdsWithChildren.has(d.id)) return null;
        const parentRef = d.parentId ? allDocs.find((p) => p.id === d.parentId) : null;
        const displayDoc = parentRef
          ? { ...d, contractName: `Đợt ${d.batchNo ?? ''} – ${parentRef.contractName || d.contractName}` }
          : d;
        const { paid, remaining } = getDocAmounts(d);
        const due = calculateDocumentDueInfo(d);
        const reasons: string[] = [];
        let riskScore = 0;

        if (due.status === 'overdue') {
          reasons.push(`Quá hạn (${due.text})`);
          riskScore += 100;
        } else if (due.status === 'due_today' || (due.status === 'warning' && (due.daysLeft ?? 99) <= 7)) {
          reasons.push(`Đến hạn ≤7 ngày (${due.text})`);
          riskScore += 70;
        } else if (due.status === 'none' && remaining > 0) {
          reasons.push('Chưa ấn định hạn');
          riskScore += 35;
        }

        if (isMissingChecklist(d)) {
          reasons.push('Thiếu chứng từ checklist');
          riskScore += 50;
        }
        if (isMissingPaymentProofOrSign(d)) {
          reasons.push('Thiếu UNC/phiếu chi hoặc ký nhận');
          riskScore += 45;
        }
        if (paid > 0 && remaining > 0) {
          reasons.push('Thanh toán/thu 1 phần còn dư');
          riskScore += 25;
        }
        if (hasPostApprovalVersionChange(d)) {
          reasons.push('Đổi phiên bản sau duyệt');
          riskScore += 30;
        }

        if (reasons.length === 0) return null;
        return { doc: displayDoc, remaining, due, reasons, riskScore };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.riskScore - a.riskScore || b.remaining - a.remaining)
      .slice(0, 15);
  }, [filteredAllDocs, allDocs]);

  // 4A. Công nợ đến hạn (dùng số tiền còn lại thực tế)
  const agingData = useMemo(() => {
    const source = agingFlow === 'input' ? filteredInputDocs : filteredOutputDocs;
    let overdue = 0;
    let d0_7 = 0;
    let d8_30 = 0;
    let noDue = 0;

    source.forEach((d) => {
      if (d.docStatus === 'Hủy') return;
      const { remaining } = getDocAmounts(d, allDocs);
      if (remaining <= 0) return;

      const rollup = getDocumentRollup(d, allDocs);
      const due = calculateDocumentDueInfo(rollup.effectiveDueDate ? { ...d, dueDate: rollup.effectiveDueDate } : d);
      if (due.status === 'overdue') overdue += remaining;
      else if (due.status === 'due_today' || (due.daysLeft !== null && due.daysLeft <= 7)) d0_7 += remaining;
      else if (due.daysLeft !== null && due.daysLeft <= 30) d8_30 += remaining;
      else if (due.status === 'none') noDue += remaining;
      else d8_30 += remaining;
    });

    const rows = [
      { group: 'Quá hạn', amount: overdue },
      { group: '0–7 ngày', amount: d0_7 },
      { group: '8–30 ngày', amount: d8_30 },
      { group: 'Chưa ấn định', amount: noDue },
    ];
    const hasData = rows.some((r) => r.amount > 0);
    return { hasData, rows };
  }, [agingFlow, filteredInputDocs, filteredOutputDocs, allDocs]);

  // 4B. Thu hoặc chi thực tế theo thời gian (CHỈ giao dịch đã xác nhận)
  const confirmedCashFlow = useMemo(() => {
    const monthMap = new Map<string, { sortKey: number; paidOut: number; collectedIn: number }>();

    const addTx = (dateStr: string | undefined | null, flow: 'input' | 'output', amount: number) => {
      if (!dateStr || amount <= 0) return;
      const dt = new Date(dateStr);
      if (Number.isNaN(dt.getTime())) return;
      const key = `T${dt.getMonth() + 1}/${String(dt.getFullYear()).slice(2)}`;
      const sortKey = dt.getFullYear() * 100 + (dt.getMonth() + 1);
      const cur = monthMap.get(key) || { sortKey, paidOut: 0, collectedIn: 0 };
      if (flow === 'input') cur.paidOut += amount;
      else cur.collectedIn += amount;
      monthMap.set(key, cur);
    };

    filteredBaseDocs.forEach((d) => {
      const flow = d.flowType === 'output' ? 'output' : 'input';
      const installments = Array.isArray(d.installments) ? d.installments : [];
      if (installments.length > 0) {
        installments.forEach((inst) => {
          if (inst.confirmationStatus === 'DA_XAC_NHAN' && Number(inst.amount || 0) > 0) {
            addTx(inst.paymentDate || inst.confirmedAt, flow, Number(inst.amount || 0));
          }
        });
      } else if (
        d.actualPaymentDate &&
        Number(d.paidAmount || 0) > 0 &&
        (d.signatureStatus === 'DA_KY' || d.paymentStatus === 'Đã thanh toán' || d.paymentStatus === 'Đã thu đủ')
      ) {
        addTx(d.actualPaymentDate, flow, Number(d.paidAmount || 0));
      }
    });

    const rows = Array.from(monthMap.entries())
      .sort((a, b) => a[1].sortKey - b[1].sortKey)
      .slice(-6)
      .map(([month, v]) => ({
        month,
        'Đã chi thực tế (VND)': v.paidOut,
        'Đã thu thực tế (VND)': v.collectedIn,
      }));

    return { hasData: rows.length > 0, periodCount: rows.length, rows };
  }, [filteredBaseDocs]);

  // 4C. Cơ cấu công nợ (Dự án hoặc Đối tác, chỉ lấy còn lại > 0)
  const debtStructure = useMemo(() => {
    const map = new Map<string, { label: string; amount: number; count: number }>();

    filteredBaseDocs.forEach((d) => {
      if (d.docStatus === 'Hủy') return;
      const { remaining } = getDocAmounts(d, allDocs);
      if (remaining <= 0) return;

      const rawLabel =
        debtStructureGroup === 'project'
          ? projectNameMap.get(String(d.projectCode || d.projectId || '')) || d.projectCode || 'Chưa gắn dự án'
          : (String(d.company || 'Chưa rõ đối tác').replace(/^\|+\s*/, '').trim() || 'Chưa rõ đối tác');

      const key = debtStructureGroup === 'project' ? rawLabel : rawLabel.toLowerCase();
      const cur = map.get(key) || { label: rawLabel, amount: 0, count: 0 };
      cur.amount += remaining;
      cur.count += 1;
      map.set(key, cur);
    });

    const rows = Array.from(map.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);
    const total = rows.reduce((s, r) => s + r.amount, 0);
    return { rows, total };
  }, [filteredBaseDocs, debtStructureGroup, projectNameMap, allDocs]);

  // 5. Bảng theo dõi trọng yếu
  const keyTrackingDocs = useMemo(() => {
    let list = filteredBaseDocs.filter((d) => {
      if (quickFilter === 'pending') {
        return d.docStatus === 'Chờ duyệt' || d.docStatus === 'Chờ thanh toán' || d.docStatus === 'Chờ gửi' || d.docStatus === 'Chờ khách hàng xác nhận';
      }
      if (quickFilter === 'overdue') {
        return calculateDocumentDueInfo(d).status === 'overdue';
      }
      if (quickFilter === 'no_due') {
        return calculateDocumentDueInfo(d).status === 'none';
      }
      if (quickFilter === 'has_remaining') {
        return getDocAmounts(d, allDocs).remaining > 0;
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      const amtA = getDocAmounts(a, allDocs);
      const amtB = getDocAmounts(b, allDocs);
      let cmp = 0;
      if (sortField === 'remaining') cmp = amtA.remaining - amtB.remaining;
      else if (sortField === 'approved') cmp = amtA.approved - amtB.approved;
      else if (sortField === 'dueDate') cmp = String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31'));
      else cmp = String(a.contractNo || '').localeCompare(String(b.contractNo || ''));
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }, [filteredBaseDocs, quickFilter, sortField, sortAsc]);

  const priorityPagination = useTableDisplay(priorityQueue, `${flowFilter}|${timePreset}|${scopeProject}`, 'doc-overview-priority');
  const trackingPagination = useTableDisplay(keyTrackingDocs, `${flowFilter}|${timePreset}|${scopeProject}|${quickFilter}|${sortField}|${sortAsc}`, 'doc-overview-tracking');

  const applyMetricFilter = (flow: 'input' | 'output', filter: QuickMetricFilter) => {
    setFlowFilter(flow);
    setQuickFilter(filter);
    setTimeout(() => {
      document.getElementById('doc-key-tracking-table')?.scrollIntoView({ behavior: 'smooth' });
    }, 30);
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  return (
    <div className="p-[2px] bg-white text-slate-800 divide-y divide-slate-200">
      {/* 1. Mobile Filter Section (3 Compact Tiers) */}
      <section className="md:hidden w-full bg-white select-none">
        {/* Tier 1: Scope & Status */}
        <div className="grid grid-cols-2 gap-2 w-full px-3 py-2 bg-white border-b border-slate-200 text-xs">
          <CustomSelect
            variant="toolbar"
            value={scopeProject}
            onChange={(e) => {
              if (!isLockedProject) setScopeProject(e.target.value);
            }}
            disabled={isLockedProject}
            className="w-full"
          >
            {!isLockedProject && <option value="ALL">Toàn công ty</option>}
            {projects.map((p: any) => (
              <option key={p.id} value={p.code || p.id}>
                {p.name}
              </option>
            ))}
          </CustomSelect>

          <CustomSelect
            variant="toolbar"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full"
          >
            <option value="ALL">Tất cả trạng thái</option>
            {availableStatuses.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </CustomSelect>
        </div>

        {/* Tier 2: Time Presets */}
        <div className="grid grid-cols-4 w-full bg-white border-b border-slate-200 text-xs">
          {([
            { id: '30d', label: '30 ngày' },
            { id: 'quarter', label: 'Quý này' },
            { id: '6m', label: '6 tháng' },
            { id: 'custom', label: 'Tùy chỉnh' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTimePreset(opt.id)}
              className={`py-2 px-1 text-[11px] text-center border-b-2 transition-colors cursor-pointer ${
                timePreset === opt.id
                  ? 'border-[#002060] text-[#002060] font-bold bg-blue-50/30'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {timePreset === 'custom' && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-xs">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="flex-1 px-2 py-1 border border-slate-200 rounded bg-white text-xs"
            />
            <span className="text-slate-500">→</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="flex-1 px-2 py-1 border border-slate-200 rounded bg-white text-xs"
            />
          </div>
        )}

        {/* Tier 3: Search & Flow Chips */}
        <div className="w-full px-3 py-2 bg-white border-b border-slate-200 space-y-2">
          <div className="relative w-full">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[16px]">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã hồ sơ, dự án, đối tác..."
              className="w-full pl-8 pr-2.5 h-9 bg-slate-50 border border-slate-200 rounded-md text-xs focus:outline-none focus:border-[#002060] focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-3 w-full border-t border-slate-200 text-center text-xs">
            {([
              { id: 'all', label: 'Tất cả' },
              { id: 'input', label: 'Đầu vào' },
              { id: 'output', label: 'Đầu ra' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFlowFilter(opt.id)}
                className={`py-2 px-1 text-[11px] text-center border-b-2 transition-colors cursor-pointer ${
                  flowFilter === opt.id
                    ? 'border-[#002060] text-[#002060] font-bold bg-blue-50/30'
                    : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 1. Header & Filter dùng chung (Desktop Only) */}
      <section className="hidden md:flex px-3 py-2 bg-white flex-wrap items-center gap-2">
        <CustomSelect
          variant="toolbar"
          value={scopeProject}
          onChange={(e) => {
            if (!isLockedProject) setScopeProject(e.target.value);
          }}
          disabled={isLockedProject}
          searchable={!isLockedProject}
          className="max-w-[210px]"
        >
          {!isLockedProject && <option value="ALL">Phạm vi: Toàn công ty</option>}
          {projects.map((p: any) => (
            <option key={p.id} value={p.code || p.id}>
              {p.name}
            </option>
          ))}
        </CustomSelect>

        <div className="inline-flex items-center border-b border-slate-200 text-xs">
          {([
            { id: '30d', label: '30 ngày' },
            { id: 'quarter', label: 'Quý này' },
            { id: '6m', label: '6 tháng' },
            { id: 'custom', label: 'Tùy chỉnh' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTimePreset(opt.id)}
              className={`px-2.5 py-1.5 -mb-px border-b-2 transition-colors cursor-pointer ${
                timePreset === opt.id
                  ? 'border-[#002060] text-[#002060] font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {timePreset === 'custom' && (
          <div className="inline-flex items-center gap-1 text-xs">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
            />
            <span className="text-slate-500">→</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
            />
          </div>
        )}

        <div className="inline-flex items-center border-b border-slate-200 text-xs">
          {([
            { id: 'all', label: 'Tất cả' },
            { id: 'input', label: 'Hồ sơ đầu vào' },
            { id: 'output', label: 'Hồ sơ đầu ra' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFlowFilter(opt.id)}
              className={`px-2.5 py-1.5 -mb-px border-b-2 transition-colors cursor-pointer ${
                flowFilter === opt.id
                  ? 'border-[#002060] text-[#002060] font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <CustomSelect
          variant="toolbar"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="max-w-[180px]"
        >
          <option value="ALL">Tất cả trạng thái</option>
          {availableStatuses.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </CustomSelect>

        <div className="relative flex-1 min-w-[180px] max-w-xs ml-auto">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[16px]">
            search
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm mã hồ sơ, dự án, đối tác..."
            className="w-full pl-8 pr-2.5 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:border-[#002060]"
          />
        </div>
      </section>

      {isInitialLoading && allDocs.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">Đang tải dữ liệu hồ sơ và công nợ...</div>
      ) : (
        <>
          <div className="p-2 bg-[#F4F6F9]">
            <BentoPanel title="Chỉ số Điều hành Hồ sơ (MES)" subtitle="Thu – Chi – Đúng hạn – Chờ duyệt" bodyClassName="p-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-[2px]">
                <TelemetryRingGauge
                  label="Đầu ra đã thu"
                  valuePct={outputStats?.totalMustCollect > 0 ? Math.min(100, Math.round((outputStats.totalCollected / outputStats.totalMustCollect) * 100)) : 0}
                  color="#059669"
                  subLabel={formatCurrency(outputStats?.totalCollected || 0)}
                  onClick={() => onSelectTab('output')}
                />
                <TelemetryRingGauge
                  label="Đầu vào đã trả"
                  valuePct={inputStats.totalMustPay > 0 ? Math.min(100, Math.round((inputStats.totalPaid / inputStats.totalMustPay) * 100)) : 0}
                  color="#0284C7"
                  accentColor="#EA580C"
                  subLabel={formatCurrency(inputStats.totalPaid)}
                  onClick={() => onSelectTab('input')}
                />
                <TelemetryRingGauge
                  label="Hồ sơ đúng hạn"
                  valuePct={allDocs.length > 0 ? Math.max(0, Math.min(100, Math.round(((allDocs.length - (inputStats.overdueCount + (outputStats?.overdueCount || 0))) / allDocs.length) * 100))) : 100}
                  color="#002060"
                  subLabel={`${allDocs.length} hồ sơ`}
                />
                <TelemetryRingGauge
                  label="Chờ duyệt / Chi"
                  valuePct={allDocs.length > 0 ? Math.min(100, Math.round((inputStats.pendingCount / allDocs.length) * 100)) : 0}
                  centerText={String(inputStats.pendingCount)}
                  color="#EA580C"
                  subLabel="Hồ sơ đầu vào"
                  onClick={() => applyMetricFilter('input', 'pending')}
                />
              </div>
            </BentoPanel>
          </div>
          {/* 2. Hàng tổng quan công nợ */}
          <section className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 w-full min-w-0 max-w-full overflow-x-hidden">
            {/* Hồ sơ đầu vào — Công ty phải trả */}
            <div className="w-full min-w-0 max-w-full overflow-x-hidden">
              <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 min-w-0">
                <span className="text-xs font-bold text-[#002060] uppercase tracking-wider truncate min-w-0 flex-1">
                  Hồ sơ đầu vào — Công ty phải trả
                </span>
                <button
                  type="button"
                  onClick={() => onSelectTab('input')}
                  className="text-[11px] font-semibold text-[#002060] hover:underline cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Mở tab Đầu vào →
                </button>
              </div>
              <div className="grid grid-cols-3 divide-x divide-y divide-slate-200">
                <button type="button" onClick={() => applyMetricFilter('input', 'all')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Tổng phải trả</div>
                  <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums truncate block" title={formatCurrency(inputStats.totalMustPay)}>{formatCurrency(inputStats.totalMustPay)}</div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('input', 'all')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Đã chi thực tế</div>
                  <div className="text-xs sm:text-sm font-bold text-emerald-700 tabular-nums truncate block" title={formatCurrency(inputStats.totalPaid)}>{formatCurrency(inputStats.totalPaid)}</div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('input', 'has_remaining')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Còn phải trả</div>
                  <div className="text-xs sm:text-sm font-bold text-[#002060] tabular-nums truncate block" title={formatCurrency(inputStats.totalRemaining)}>{formatCurrency(inputStats.totalRemaining)}</div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('input', 'pending')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Chờ duyệt / chi</div>
                  <div className="text-xs sm:text-sm font-bold text-amber-700 tabular-nums truncate block">{inputStats.pendingCount} hồ sơ</div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('input', 'overdue')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Quá hạn chi</div>
                  <div className={`text-xs sm:text-sm font-bold tabular-nums truncate block ${inputStats.overdueCount > 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                    {inputStats.overdueCount} hồ sơ
                  </div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('input', 'no_due')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] font-semibold text-slate-500 truncate">Chưa định hạn</div>
                  <div className="text-xs sm:text-sm font-bold text-slate-700 tabular-nums truncate block">{inputStats.noDueCount} hồ sơ</div>
                </button>
              </div>
            </div>

            {/* Hồ sơ đầu ra — Bên khác phải trả công ty */}
            <div className="w-full min-w-0 max-w-full overflow-x-hidden">
              <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 min-w-0">
                <span className="text-xs font-bold text-[#002060] uppercase tracking-wider truncate min-w-0 flex-1">
                  Hồ sơ đầu ra — Bên khác phải trả công ty
                </span>
                <button
                  type="button"
                  onClick={() => onSelectTab('output')}
                  className="text-[11px] font-semibold text-[#002060] hover:underline cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Mở tab Đầu ra →
                </button>
              </div>
              <div className="grid grid-cols-3 divide-x divide-y divide-slate-200">
                <button type="button" onClick={() => applyMetricFilter('output', 'all')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">DT Dự toán / Thực tế</div>
                  <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums truncate block" title={formatCurrency(outputStats.totalMustCollect)}>{formatCurrency(outputStats.totalMustCollect)}</div>
                  <div className="text-[11px] font-bold text-blue-700 tabular-nums truncate">
                    TT: {formatCurrency(outputStats.totalActualRevenue)}{' '}
                    {outputStats.totalMustCollect > 0 ? `(${Math.round((outputStats.totalActualRevenue / outputStats.totalMustCollect) * 100)}%)` : ''}
                  </div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('output', 'all')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Đã thu thực tế</div>
                  <div className="text-xs sm:text-sm font-bold text-emerald-700 tabular-nums truncate block" title={formatCurrency(outputStats.totalCollected)}>{formatCurrency(outputStats.totalCollected)}</div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('output', 'has_remaining')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Còn phải thu</div>
                  <div className="text-xs sm:text-sm font-bold text-[#002060] tabular-nums truncate block" title={formatCurrency(outputStats.totalRemaining)}>{formatCurrency(outputStats.totalRemaining)}</div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('output', 'pending')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Chờ duyệt / thu</div>
                  <div className="text-xs sm:text-sm font-bold text-amber-700 tabular-nums truncate block">{outputStats.pendingCount} hồ sơ</div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('output', 'overdue')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] text-slate-500 truncate">Quá hạn thu</div>
                  <div className={`text-xs sm:text-sm font-bold tabular-nums truncate block ${outputStats.overdueCount > 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                    {outputStats.overdueCount} hồ sơ
                  </div>
                </button>
                <button type="button" onClick={() => applyMetricFilter('output', 'no_due')} className="p-2 text-left hover:bg-slate-50 cursor-pointer min-w-0">
                  <div className="text-[11px] font-semibold text-slate-500 truncate">Chưa định hạn</div>
                  <div className="text-xs sm:text-sm font-bold text-slate-700 tabular-nums truncate block">{outputStats.noDueCount} hồ sơ</div>
                </button>
              </div>
            </div>
          </section>

          {/* 3. Khu “Ưu tiên xử lý” */}
          <section className="bg-white">
            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                Ưu tiên xử lý ({priorityQueue.length})
              </h2>
              <span className="hidden sm:inline text-[11px] text-slate-500">Sắp xếp theo mức độ rủi ro công nợ & chứng từ</span>
            </div>
            {priorityQueue.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">Không có hồ sơ nào cần ưu tiên xử lý trong phạm vi lọc</div>
            ) : (
              <>
              {/* Mobile Priority List */}
              <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
                {priorityQueue.map(({ doc, remaining, due, reasons }) => (
                  <div
                    key={doc.id}
                    onClick={() => onViewDetail(doc)}
                    className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer"
                  >
                    {/* Row 1: Name (Full Width) + Badges */}
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2 flex-1 min-w-0 pr-1">
                        {doc.contractName || doc.title || doc.contractNo || 'Hồ sơ chứng từ'}
                      </h4>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-[11px] font-semibold whitespace-nowrap ${
                          doc.flowType === 'output' ? 'text-[#002060]' : 'text-emerald-700'
                        }`}>
                          {doc.flowType === 'output' ? 'Đầu ra' : 'Đầu vào'}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap ${
                          due.status === 'overdue' ? 'text-rose-700' : 'text-slate-700'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${due.status === 'overdue' ? 'bg-rose-600' : 'bg-slate-400'}`} />
                          {doc.docStatus || 'Chờ xử lý'}
                        </span>
                      </div>
                    </div>

                    {/* Row 2: Code + Project + Company */}
                    <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-600">
                      {doc.contractNo && (
                        <span className="inline-flex items-center gap-1 shrink-0 font-sans tabular-nums text-[#002060] font-bold">
                          <span>Mã: {doc.contractNo}</span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">folder</span>
                        <span className="truncate">{projectNameMap.get(String(doc.projectCode || doc.projectId || '')) || doc.projectCode || 'Chưa gán dự án'}</span>
                      </span>
                      {doc.company && (
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">business</span>
                          <span className="truncate max-w-[150px]">{doc.company}</span>
                        </span>
                      )}
                    </div>

                    {/* Row 3: Remaining amount + Due + Warning reason */}
                    <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-slate-100 text-[11px]">
                      <span className="font-bold text-[#002060] tabular-nums">
                        {formatCurrency(remaining)}
                      </span>
                      <span className={`inline-flex items-center gap-1 shrink-0 ${due.status === 'overdue' ? 'text-rose-600 font-bold' : 'text-slate-500'}`}>
                        <span className="material-symbols-outlined text-[13px] text-slate-500">calendar_today</span>
                        <span>{doc.dueDate ? formatDateDisplay(doc.dueDate) : 'Chưa định hạn'}</span>
                      </span>
                    </div>

                    {reasons.length > 0 && (
                      <div className="mt-1 text-[11px] font-semibold text-rose-700 truncate">
                        • {reasons.join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div onScroll={priorityPagination.handleScroll} className="hidden md:block overflow-x-auto overflow-y-auto max-h-[380px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2.5">Mã hồ sơ</th>
                      <th className="py-2 px-2">Loại</th>
                      <th className="py-2 px-2.5">Dự án</th>
                      <th className="py-2 px-2.5">Đối tác</th>
                      <th className="py-2 px-2.5 text-right">Còn phải trả/thu</th>
                      <th className="py-2 px-2">Hạn</th>
                      <th className="py-2 px-2">Trạng thái</th>
                      <th className="py-2 px-2.5">Lý do cảnh báo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {priorityPagination.displayedItems.map(({ doc, remaining, due, reasons }) => (
                      <tr
                        key={doc.id}
                        onClick={() => onViewDetail(doc)}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="py-1.5 px-2.5 font-bold text-[#002060] whitespace-nowrap">{doc.contractNo || '-'}</td>
                        <td className="py-1.5 px-2 whitespace-nowrap">{doc.flowType === 'output' ? 'Đầu ra' : 'Đầu vào'}</td>
                        <td className="py-1.5 px-2.5 max-w-[160px] truncate">{projectNameMap.get(String(doc.projectCode || doc.projectId || '')) || doc.projectCode || '-'}</td>
                        <td className="py-1.5 px-2.5 max-w-[160px] truncate">{doc.company || '-'}</td>
                        <td className="py-1.5 px-2.5 text-right font-bold tabular-nums whitespace-nowrap">{formatCurrency(remaining)}</td>
                        <td className={`py-1.5 px-2 whitespace-nowrap ${due.status === 'overdue' ? 'text-rose-600 font-semibold' : 'text-slate-600'}`}>
                          {doc.dueDate ? formatDateDisplay(doc.dueDate) : 'Chưa ấn định'}
                        </td>
                        <td className="py-1.5 px-2 whitespace-nowrap text-slate-700">{doc.docStatus || '-'}</td>
                        <td className="py-1.5 px-2.5 text-rose-700 font-medium">{reasons.join(' · ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePaginationFooter pagination={priorityPagination} unitLabel="hồ sơ" />
              </>
            )}
          </section>

          {/* 4. Biểu đồ chỉ dùng dữ liệu hợp lệ */}
          <section className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            {/* A. Công nợ đến hạn */}
            <div className="p-3 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div>
                  <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">A. Công nợ đến hạn</div>
                  <div className="text-[11px] text-slate-500">Số tiền còn lại thực tế (VND)</div>
                </div>
                <div className="inline-flex border-b border-slate-200 text-[11px]">
                  {(['input', 'output'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setAgingFlow(f)}
                      className={`px-2 py-1 -mb-px border-b-2 transition-colors cursor-pointer ${
                        agingFlow === f
                          ? 'border-[#002060] text-[#002060] font-bold'
                          : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                      }`}
                    >
                      {f === 'input' ? 'Đầu vào' : 'Đầu ra'}
                    </button>
                  ))}
                </div>
              </div>
              {!agingData.hasData ? (
                <div className="py-6 text-center text-xs text-slate-500">Chưa có công nợ còn lại</div>
              ) : (
                <div className="h-[190px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={agingData.rows} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="group" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={formatCompactMoney} axisLine={false} tickLine={false} />
                      <Tooltip
                        formatter={(val: number) => [formatCurrency(val), 'Công nợ còn lại (VND)']}
                        contentStyle={{ borderRadius: '4px', border: '1px solid #e2e8f0', boxShadow: 'none', fontSize: '11px' }}
                      />
                      <Bar isAnimationActive={false} dataKey="amount" fill={NAVY} maxBarSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* B. Thu hoặc chi thực tế theo thời gian */}
            <div className="p-2.5 flex flex-col">
              <div className="mb-1.5 border-l-[3px] border-l-[#002060] pl-2">
                <div className="text-[11px] font-bold text-slate-900 uppercase tracking-tight">B. Thu / chi theo tháng</div>
              </div>
              {!confirmedCashFlow.hasData ? (
                <div className="py-6 text-center text-xs text-slate-500">Chưa có giao dịch thu/chi</div>
              ) : (
                <div className="space-y-1.5">
                  <div className="h-[185px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={confirmedCashFlow.rows} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={formatCompactMoney} axisLine={false} tickLine={false} />
                        <Tooltip
                          formatter={(val: number, name: string) => [formatCurrency(val), name]}
                          contentStyle={{ borderRadius: '0px', border: '1px solid #cbd5e1', boxShadow: 'none', fontSize: '11px' }}
                        />
                        <Legend verticalAlign="top" align="right" height={20} iconSize={9} wrapperStyle={{ fontSize: '10px' }} />
                        <Area isAnimationActive={false} type="monotone" dataKey="Đã thu thực tế (VND)" stroke={EMERALD} fill={EMERALD} fillOpacity={0.14} strokeWidth={2} />
                        <Area isAnimationActive={false} type="monotone" dataKey="Đã chi thực tế (VND)" stroke={ROSE} fill={ROSE} fillOpacity={0.12} strokeWidth={2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>

            {/* C. Cơ cấu công nợ */}
            <div className="p-3 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div>
                  <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">C. Cơ cấu công nợ</div>
                  <div className="text-[11px] text-slate-500">Giá trị còn phải trả/thu cao nhất</div>
                </div>
                <div className="inline-flex border-b border-slate-200 text-[11px]">
                  {(['project', 'partner'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setDebtStructureGroup(g)}
                      className={`px-2 py-1 -mb-px border-b-2 transition-colors cursor-pointer ${
                        debtStructureGroup === g
                          ? 'border-[#002060] text-[#002060] font-bold'
                          : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                      }`}
                    >
                      {g === 'project' ? 'Dự án' : 'Đối tác'}
                    </button>
                  ))}
                </div>
              </div>
              {debtStructure.rows.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">Chưa có công nợ còn lại</div>
              ) : (
                <div className="space-y-2">
                  {debtStructure.rows.map((r) => {
                    const pct = Math.round((r.amount / Math.max(1, debtStructure.total)) * 100);
                    return (
                      <div key={r.label} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[11px] gap-2">
                          <span className="font-medium text-slate-700 truncate">{r.label}</span>
                          <span className="font-bold text-slate-900 tabular-nums shrink-0">{formatCurrency(r.amount)}</span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 overflow-hidden">
                          <div className="h-full bg-[#002060]" style={{ width: `${Math.max(4, pct)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 5. Bảng theo dõi trọng yếu */}
          <section id="doc-key-tracking-table" className="bg-white w-full max-w-full min-w-0 overflow-x-hidden pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-0">
            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                  Bảng theo dõi trọng yếu ({keyTrackingDocs.length})
                </h2>
                {quickFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setQuickFilter('all')}
                    className="text-[11px] text-rose-600 font-semibold hover:underline cursor-pointer"
                  >
                    Bỏ lọc nhanh ✕
                  </button>
                )}
              </div>
              <span className="text-[11px] text-slate-500">Bấm tiêu đề cột để sắp xếp · Bấm dòng để mở chi tiết hồ sơ</span>
            </div>
            {keyTrackingDocs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">Chưa có hồ sơ phù hợp với bộ lọc</div>
            ) : (
              <>
              {/* Mobile Card List View (Flush Edge-to-Edge, NO Horizontal Scroll) */}
              <div className="md:hidden w-full bg-white divide-y divide-slate-200">
                {trackingPagination.displayedItems.map((d) => {
                  const { proposed, approved, paid, remaining } = getDocAmounts(d, allDocs);
                  const due = calculateDocumentDueInfo(d);

                  return (
                    <div
                      key={d.id}
                      onClick={() => onViewDetail(d)}
                      className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
                    >
                      {/* Row 1: Code + Flow Badge + Status Badge */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="font-sans tabular-nums text-xs font-bold text-[#002060] shrink-0">{d.contractNo || 'HS'}</span>
                          <span className="text-slate-300">·</span>
                          <span className={`text-[11px] font-semibold whitespace-nowrap ${
                            d.flowType === 'output' ? 'text-[#002060]' : 'text-amber-700'
                          }`}>
                            {d.flowType === 'output' ? 'Đầu ra' : 'Đầu vào'}
                          </span>
                        </div>
                        <span className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                          due.status === 'overdue' ? 'text-rose-700' : 'text-emerald-700'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${due.status === 'overdue' ? 'bg-rose-600' : 'bg-emerald-600'}`} />
                          {d.docStatus || (due.status === 'overdue' ? 'Quá hạn' : 'Đang xử lý')}
                        </span>
                      </div>

                      {/* Row 2: Title & Project & Partner */}
                      <div className="mt-1 text-xs font-bold text-slate-900 truncate">
                        {d.contractName || d.title || d.notes || 'Hồ sơ công trình'}
                      </div>
                      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1 text-[11px] text-slate-500">
                        <span className="truncate max-w-[160px]">📌 {projectNameMap.get(String(d.projectCode || d.projectId || '')) || d.projectCode || 'Chưa gán dự án'}</span>
                        {d.company && <span className="truncate max-w-[140px]">👤 {d.company}</span>}
                      </div>

                      {/* Row 3: Financial Metrics Grid */}
                      <div className="grid grid-cols-3 gap-1 mt-2 text-[11px] font-sans bg-slate-50 p-2 rounded-none border border-slate-100 tabular-nums">
                        <div>
                          <span className="text-slate-500 text-[11px] block">{d.flowType === 'output' ? 'Phải thu' : 'Phải trả'}</span>
                          <b className="text-slate-800 font-bold">{formatCurrency(approved)}</b>
                        </div>
                        <div>
                          <span className="text-slate-500 text-[11px] block">{d.flowType === 'output' ? 'Đã thu' : 'Đã chi'}</span>
                          <b className="text-emerald-700 font-bold">{formatCurrency(paid)}</b>
                        </div>
                        <div>
                          <span className="text-slate-500 text-[11px] block">Còn tồn</span>
                          <b className={remaining > 0 ? 'text-[#002060] font-bold' : 'text-slate-600 font-bold'}>
                            {formatCurrency(remaining)}
                          </b>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div onScroll={trackingPagination.handleScroll} className="hidden md:block w-full max-w-full min-w-0 overflow-x-auto overflow-y-auto max-h-[420px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 font-bold text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2.5 cursor-pointer" onClick={() => toggleSort('code')}>Mã hồ sơ</th>
                      <th className="py-2 px-2">Loại</th>
                      <th className="py-2 px-2.5">Dự án</th>
                      <th className="py-2 px-2.5">Đối tác</th>
                      <th className="py-2 px-2.5 text-right">Đề nghị ban đầu</th>
                      <th className="py-2 px-2.5 text-right cursor-pointer" onClick={() => toggleSort('approved')}>Đã duyệt</th>
                      <th className="py-2 px-2.5 text-right">Đã chi/thu</th>
                      <th className="py-2 px-2.5 text-right cursor-pointer" onClick={() => toggleSort('remaining')}>Còn lại</th>
                      <th className="py-2 px-2 cursor-pointer" onClick={() => toggleSort('dueDate')}>Hạn</th>
                      <th className="py-2 px-2">Trạng thái</th>
                      <th className="py-2 px-2.5">Người phụ trách</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trackingPagination.displayedItems.map((d) => {
                      const { proposed, approved, paid, remaining } = getDocAmounts(d, allDocs);
                      const due = calculateDocumentDueInfo(d);
                      return (
                        <tr key={d.id} onClick={() => onViewDetail(d)} className="hover:bg-slate-50 cursor-pointer">
                          <td className="py-1.5 px-2.5 font-bold text-[#002060] whitespace-nowrap">{d.contractNo || '-'}</td>
                          <td className="py-1.5 px-2 whitespace-nowrap">{d.flowType === 'output' ? 'Đầu ra' : 'Đầu vào'}</td>
                          <td className="py-1.5 px-2.5 max-w-[150px] truncate">{projectNameMap.get(String(d.projectCode || d.projectId || '')) || d.projectCode || '-'}</td>
                          <td className="py-1.5 px-2.5 max-w-[150px] truncate">{d.company || '-'}</td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap">{formatCurrency(proposed)}</td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap">{formatCurrency(approved)}</td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums text-emerald-700 font-semibold whitespace-nowrap">{formatCurrency(paid)}</td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums text-[#002060] font-bold whitespace-nowrap">{formatCurrency(remaining)}</td>
                          <td className={`py-1.5 px-2 whitespace-nowrap ${due.status === 'overdue' ? 'text-rose-600 font-semibold' : 'text-slate-600'}`}>
                            {d.dueDate ? formatDateDisplay(d.dueDate) : 'Chưa ấn định'}
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap">{d.docStatus || '-'}</td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap text-slate-600">{d.receiverName || d.createdByName || d.updatedBy || '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <TablePaginationFooter pagination={trackingPagination} unitLabel="hồ sơ" />
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
};
