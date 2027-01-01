import React, { useMemo, useState } from 'react';
import { useRealtimeStore } from '../../services/realtimeStore';
import { useUIStore } from '../../services/uiStore';
import { formatCurrency } from '../documents/documentConstants';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';

interface ProjectCostOverviewTabProps {
  selectedProjectCode: string;
  onNavigateTab: (tabKey: string) => void;
}

type CostGroupKey = 'MATERIAL' | 'EXPENSE' | 'LABOR';

interface CostBreakdownItem {
  id: string;
  code: string;
  name: string;
  budget: number;
  spent: number;
  committed: number;
  remaining: number;
  progressPct: number;
  statusLabel: string;
  statusTone: 'emerald' | 'rose' | 'blue' | 'amber';
  targetTab: string;
}

interface CostBreakdownGroup {
  key: CostGroupKey;
  title: string;
  targetTab: string;
  budget: number;
  spent: number;
  committed: number;
  remaining: number;
  progressPct: number;
  statusLabel: string;
  statusTone: 'emerald' | 'rose' | 'blue' | 'amber';
  items: CostBreakdownItem[];
}

function getStatusDotAndText(tone: 'emerald' | 'rose' | 'blue' | 'amber'): { textClass: string; dotClass: string } {
  switch (tone) {
    case 'emerald':
      return { textClass: 'text-emerald-700', dotClass: 'bg-emerald-600' };
    case 'rose':
      return { textClass: 'text-rose-700', dotClass: 'bg-rose-600' };
    case 'amber':
      return { textClass: 'text-amber-700', dotClass: 'bg-amber-500' };
    default:
      return { textClass: 'text-blue-700', dotClass: 'bg-blue-600' };
  }
}

export const ProjectCostOverviewTab: React.FC<ProjectCostOverviewTabProps> = ({
  selectedProjectCode,
  onNavigateTab,
}) => {
  const costOverviewLayoutMode = useUIStore((s) => s.costOverviewLayoutMode);
  const projects = useRealtimeStore((s) => s.projects);
  const materialPlans = useRealtimeStore((s) => s.materialPlans);
  const purchasingPlans = useRealtimeStore((s) => s.purchasingPlans);
  const expenses = useRealtimeStore((s) => s.expenses);
  const laborPayrolls = useRealtimeStore((s) => s.laborPayrolls);

  const [searchQuery, setSearchQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<'ALL' | CostGroupKey>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'IN_BUDGET' | 'OVER' | 'PENDING'>('ALL');
  const [expandedGroups, setExpandedGroups] = useState<Record<CostGroupKey, boolean>>({
    MATERIAL: true,
    EXPENSE: true,
    LABOR: true,
  });

  const currentProject = useMemo(
    () => projects.find((p) => p.code === selectedProjectCode || p.id === selectedProjectCode),
    [projects, selectedProjectCode]
  );

  const currentMaterialPlans = useMemo(
    () => materialPlans.filter((p) => p.projectCode === selectedProjectCode),
    [materialPlans, selectedProjectCode]
  );

  const currentPurchasing = useMemo(
    () => purchasingPlans.filter((p) => p.projectCode === selectedProjectCode),
    [purchasingPlans, selectedProjectCode]
  );

  const currentExpenses = useMemo(
    () =>
      expenses.filter(
        (e) =>
          (e.projectCode === selectedProjectCode || (e as any).project_code === selectedProjectCode) &&
          Number(e.totalAmount || 0) > 0
      ),
    [expenses, selectedProjectCode]
  );

  const currentLabor = useMemo(
    () =>
      laborPayrolls.filter(
        (l) => l.projectCode === selectedProjectCode || (l as any).project_code === selectedProjectCode
      ),
    [laborPayrolls, selectedProjectCode]
  );

  // Build breakdown groups from real project data
  const breakdownGroups: CostBreakdownGroup[] = useMemo(() => {
    // 1. Material & Purchasing
    const materialItems: CostBreakdownItem[] =
      currentPurchasing.length > 0
        ? currentPurchasing.map((p, idx) => {
            const budget = Number(p.totalAmount || 0) || Number(p.volumeContract || 0) * Number(p.unitPrice || 0);
            const spent = Number(p.costPaidAmount ?? p.prepayAmount ?? 0);
            const committed = Math.max(0, Number(p.totalAmount || 0) - spent);
            const remaining = budget - spent - committed;
            const progressPct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 1000) / 10) : spent > 0 ? 100 : 0;
            const overPct = budget > 0 && spent + committed > budget ? Math.round(((spent + committed - budget) / budget) * 100) : 0;
            const isPaid = spent >= budget && budget > 0;
            return {
              id: p.id || `mat-${idx}`,
              code: p.stt || `VT-${String(idx + 1).padStart(2, '0')}`,
              name: p.content || 'Vật tư / Thiết bị',
              budget,
              spent,
              committed,
              remaining,
              progressPct,
              statusLabel:
                overPct > 0
                  ? `Vượt ${overPct}%`
                  : isPaid
                    ? 'Hoàn thành'
                    : committed > 0
                      ? 'Đang đối soát'
                      : 'Trong ngân sách',
              statusTone: overPct > 0 ? 'rose' : isPaid ? 'emerald' : committed > 0 ? 'amber' : 'blue',
              targetTab: 'TECH',
            };
          })
        : currentMaterialPlans.map((m, idx) => {
            const budget = Number(m.beforeTaxAmount || 0) || Number(m.contractVolume || 0) * Number(m.unitPrice || 0);
            const st = (m.progressStatus || '').toLowerCase();
            const ord = (m.orderedStatus || '').toLowerCase();
            const isDone = st.includes('hoàn thành') || ord.includes('nhận đủ') || ord.includes('đã có hàng');
            const isOrdered = ord.includes('đã đặt') || Number(m.orderedVolume || 0) > 0;
            const spent = isDone ? budget : 0;
            const committed = !isDone && isOrdered ? budget : 0;
            const remaining = Math.max(0, budget - spent - committed);
            const progressPct = budget > 0 ? Math.round((spent / budget) * 1000) / 10 : 0;
            return {
              id: m.id || `mp-${idx}`,
              code: m.stt || `VT-${String(idx + 1).padStart(2, '0')}`,
              name: m.jobContent || m.content || 'Hạng mục vật tư',
              budget,
              spent,
              committed,
              remaining,
              progressPct,
              statusLabel: isDone ? 'Đúng hạn' : isOrdered ? 'Chờ giao / TT' : 'Trong ngân sách',
              statusTone: isDone ? 'emerald' : isOrdered ? 'amber' : 'blue',
              targetTab: 'TECH',
            };
          });

    const matBudget = materialItems.reduce((s, i) => s + i.budget, 0);
    const matSpent = materialItems.reduce((s, i) => s + i.spent, 0);
    const matCommitted = materialItems.reduce((s, i) => s + i.committed, 0);
    const matRemaining = matBudget - matSpent - matCommitted;
    const matProgress = matBudget > 0 ? Math.min(100, Math.round((matSpent / matBudget) * 1000) / 10) : 0;

    // 2. Site Expenses
    const expenseItems: CostBreakdownItem[] = currentExpenses.map((e, idx) => {
      const amount = Number(e.totalAmount || 0);
      return {
        id: e.id || `exp-${idx}`,
        code: e.stt || `CP-${String(idx + 1).padStart(2, '0')}`,
        name: e.description || e.content || 'Chi phí công trình',
        budget: amount,
        spent: amount,
        committed: 0,
        remaining: 0,
        progressPct: 100,
        statusLabel: 'Đã giải ngân',
        statusTone: 'emerald',
        targetTab: 'EXPENSE',
      };
    });

    const expBudget = expenseItems.reduce((s, i) => s + i.budget, 0);
    const expSpent = expenseItems.reduce((s, i) => s + i.spent, 0);

    // 3. Labor Payrolls
    const laborItems: CostBreakdownItem[] = currentLabor.map((l, idx) => {
      const amount = Number(l.totalNetPay || (l as any).net_pay || l.totalAmount || 0);
      const st = String(l.paymentStatus || '').toLowerCase();
      const isPaid = st.includes('đã') || st.includes('hoàn');
      const spent = isPaid ? amount : 0;
      const committed = isPaid ? 0 : amount;
      return {
        id: l.id || `lab-${idx}`,
        code: l.stt || `NC-${String(idx + 1).padStart(2, '0')}`,
        name: l.workerName ? `${l.workerName} — ${l.description || l.content}` : l.description || l.content || 'Nhân công',
        budget: amount,
        spent,
        committed,
        remaining: 0,
        progressPct: isPaid ? 100 : 0,
        statusLabel: isPaid ? 'Đã chi lương' : 'Chờ chi lương',
        statusTone: isPaid ? 'emerald' : 'amber',
        targetTab: 'EXPENSE',
      };
    });

    const labBudget = laborItems.reduce((s, i) => s + i.budget, 0);
    const labSpent = laborItems.reduce((s, i) => s + i.spent, 0);
    const labCommitted = laborItems.reduce((s, i) => s + i.committed, 0);
    const labProgress = labBudget > 0 ? Math.min(100, Math.round((labSpent / labBudget) * 1000) / 10) : 0;

    return [
      {
        key: 'MATERIAL',
        title: 'Giai đoạn 1: Mua sắm Vật tư & Thiết bị',
        targetTab: 'TECH',
        budget: matBudget,
        spent: matSpent,
        committed: matCommitted,
        remaining: matRemaining,
        progressPct: matProgress,
        statusLabel: matRemaining < 0 ? 'Vượt dự toán' : 'Đúng hạn',
        statusTone: matRemaining < 0 ? 'rose' : 'emerald',
        items: materialItems,
      },
      {
        key: 'EXPENSE',
        title: 'Giai đoạn 2: Chi phí Công trình & Hiện trường',
        targetTab: 'EXPENSE',
        budget: expBudget,
        spent: expSpent,
        committed: 0,
        remaining: 0,
        progressPct: expBudget > 0 ? 100 : 0,
        statusLabel: expBudget > 0 ? 'Trong ngân sách' : 'Chưa phát sinh',
        statusTone: expBudget > 0 ? 'emerald' : 'blue',
        items: expenseItems,
      },
      {
        key: 'LABOR',
        title: 'Giai đoạn 3: Chi phí Nhân công & Lương',
        targetTab: 'EXPENSE',
        budget: labBudget,
        spent: labSpent,
        committed: labCommitted,
        remaining: 0,
        progressPct: labProgress,
        statusLabel: labCommitted > 0 ? 'Đang đối soát' : labSpent > 0 ? 'Hoàn thành' : 'Chưa phát sinh',
        statusTone: labCommitted > 0 ? 'amber' : labSpent > 0 ? 'emerald' : 'blue',
        items: laborItems,
      },
    ];
  }, [currentPurchasing, currentMaterialPlans, currentExpenses, currentLabor]);

  // Top KPI Aggregates
  const totalCostPlanSum = breakdownGroups.reduce((s, g) => s + g.budget, 0);
  const totalSpent = breakdownGroups.reduce((s, g) => s + g.spent, 0);
  const totalCommitted = breakdownGroups.reduce((s, g) => s + g.committed, 0);
  const approvedBudget =
    Number(currentProject?.contractValue || 0) > 0
      ? Number(currentProject?.contractValue || 0)
      : totalCostPlanSum > 0
        ? totalCostPlanSum
        : totalSpent + totalCommitted;
  const remainingBudget = approvedBudget - totalSpent - totalCommitted;

  const spentPct = approvedBudget > 0 ? Math.min(100, (totalSpent / approvedBudget) * 100) : 0;
  const committedPct = approvedBudget > 0 ? Math.min(100 - spentPct, (totalCommitted / approvedBudget) * 100) : 0;
  const remainingPct = Math.max(0, 100 - spentPct - committedPct);

  // CO / CQ / PCCC warning counts
  const missingCO = currentMaterialPlans.filter((p) => !p.docCo && (p.coStatus === 'Thiếu' || p.coStatus === 'Chưa có' || !p.coStatus)).length;
  const missingCQ = currentMaterialPlans.filter((p) => !p.docCq && (p.cqStatus === 'Thiếu' || p.cqStatus === 'Chưa có' || !p.cqStatus)).length;
  const missingPCCC = currentMaterialPlans.filter(
    (p) => !p.docFireInspection && (p.pcccStatus === 'Thiếu' || p.pcccStatus === 'Chưa có' || !p.pcccStatus)
  ).length;

  // Filtered breakdown groups
  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return breakdownGroups
      .filter((g) => groupFilter === 'ALL' || g.key === groupFilter)
      .map((g) => {
        const items = g.items.filter((item) => {
          const matchesQuery =
            !q || item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
          const matchesStatus =
            statusFilter === 'ALL' ||
            (statusFilter === 'OVER' && item.statusTone === 'rose') ||
            (statusFilter === 'PENDING' && item.statusTone === 'amber') ||
            (statusFilter === 'IN_BUDGET' && (item.statusTone === 'emerald' || item.statusTone === 'blue'));
          return matchesQuery && matchesStatus;
        });
        return { ...g, items };
      })
      .filter((g) => g.items.length > 0 || (!q && statusFilter === 'ALL'));
  }, [breakdownGroups, groupFilter, searchQuery, statusFilter]);

  const toggleGroup = (key: CostGroupKey) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Classic layout metrics
  const classicMaterialCost = useMemo(
    () => currentMaterialPlans.reduce((sum, p) => sum + (p.beforeTaxAmount || 0), 0),
    [currentMaterialPlans]
  );
  const classicExpenseCost = useMemo(
    () => currentExpenses.reduce((sum, e) => sum + (Number(e.totalAmount) || 0), 0),
    [currentExpenses]
  );
  const classicLaborCost = useMemo(
    () => currentLabor.reduce((sum, l) => sum + (Number(l.totalNetPay) || Number((l as any).net_pay) || 0), 0),
    [currentLabor]
  );
  const classicActualCost = classicMaterialCost + classicExpenseCost + classicLaborCost;
  const totalMaterials = currentMaterialPlans.length;
  const completedMaterials = currentMaterialPlans.filter((p) => {
    const st = (p.progressStatus || '').toLowerCase();
    const ord = (p.orderedStatus || '').toLowerCase();
    return st.includes('hoàn thành') || ord.includes('đã có hàng') || ord.includes('nhận đủ');
  }).length;
  const classicChartData = [
    { name: 'Mua sắm vật tư', value: classicMaterialCost || 1, color: '#2563EB' },
    { name: 'Chi phí công trình', value: classicExpenseCost || 1, color: '#F59E0B' },
    { name: 'Chi phí nhân công', value: classicLaborCost || 1, color: '#10B981' },
  ];

  if (costOverviewLayoutMode !== 'modern') {
    return (
      <div className="p-3 space-y-4 overflow-y-auto bg-slate-50 flex-1 pb-16 custom-scrollbar">
        <div className="grid grid-cols-2 gap-2.5">
          <div
            onClick={() => onNavigateTab('EXPENSE')}
            className="bg-white border border-slate-200 rounded-none p-3.5 shadow-2xs flex flex-col justify-between h-[110px] cursor-pointer active:scale-98 transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-slate-600">Thực tế</span>
              <span className="material-symbols-outlined text-[16px] text-slate-500">account_balance_wallet</span>
            </div>
            <div>
              <div className="font-display text-base font-extrabold text-slate-900 tabular-nums truncate" title={formatCurrency(classicActualCost)}>
                {formatCurrency(classicActualCost)}
              </div>
              <div className="text-[11px] font-medium text-slate-600 mt-0.5 truncate">Tổng chi phí thực tế</div>
            </div>
          </div>

          <div
            onClick={() => onNavigateTab('TECH')}
            className="bg-white border border-slate-200 rounded-none p-3.5 shadow-2xs flex flex-col justify-between h-[110px] cursor-pointer active:scale-98 transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-[#002060]">Vật tư</span>
              <span className="material-symbols-outlined text-[16px] text-slate-500">shopping_cart</span>
            </div>
            <div>
              <div className="font-display text-base font-extrabold text-slate-900 tabular-nums truncate" title={formatCurrency(classicMaterialCost)}>
                {formatCurrency(classicMaterialCost)}
              </div>
              <div className="text-[11px] font-medium text-slate-600 mt-0.5 truncate">HĐ Mua sắm vật tư</div>
            </div>
          </div>

          <div
            onClick={() => onNavigateTab('EXPENSE')}
            className="bg-white border border-slate-200 rounded-none p-3.5 shadow-2xs flex flex-col justify-between h-[110px] cursor-pointer active:scale-98 transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-amber-700">Sổ CP</span>
              <span className="material-symbols-outlined text-[16px] text-slate-500">receipt_long</span>
            </div>
            <div>
              <div className="font-display text-base font-extrabold text-slate-900 tabular-nums truncate" title={formatCurrency(classicExpenseCost + classicLaborCost)}>
                {formatCurrency(classicExpenseCost + classicLaborCost)}
              </div>
              <div className="text-[11px] font-medium text-slate-600 mt-0.5 truncate">Lương &amp; Chi phí khác</div>
            </div>
          </div>

          <div
            onClick={() => onNavigateTab('TECH')}
            className="bg-white border border-slate-200 rounded-none p-3.5 shadow-2xs flex flex-col justify-between h-[110px] cursor-pointer active:scale-98 transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-emerald-700">Tiến độ</span>
              <span className="material-symbols-outlined text-[16px] text-slate-500">inventory_2</span>
            </div>
            <div>
              <div className="font-display text-base font-extrabold text-slate-900 tabular-nums truncate">
                {completedMaterials} / {totalMaterials}
              </div>
              <div className="text-[11px] font-medium text-slate-600 mt-0.5 truncate">Hạng mục đã có hàng</div>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-none p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">Cơ cấu chi phí dự án</h3>
            <span className="text-[11px] font-sans tabular-nums font-bold text-primary">{formatCurrency(classicActualCost)}</span>
          </div>
          <div className="h-44 w-full relative flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={classicChartData} innerRadius={50} outerRadius={75} paddingAngle={4} dataKey="value">
                  {classicChartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: any) => formatCurrency(Number(value))} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[11px] font-bold text-slate-500 uppercase">Tổng chi</span>
              <span className="text-xs font-black text-slate-900">{formatCurrency(classicActualCost)}</span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1 pt-1 text-[11px] font-semibold text-slate-600 border-t border-slate-100">
            <div className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB] shrink-0" />
              <span className="truncate">Mua sắm</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] shrink-0" />
              <span className="truncate">Chi phí</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#10B981] shrink-0" />
              <span className="truncate">Lương</span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-none p-3.5 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">Chứng từ kỹ thuật &amp; CO/CQ</h3>
            <button onClick={() => onNavigateTab('DOCS')} className="text-xs font-bold text-primary hover:underline cursor-pointer">
              Chi tiết →
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div onClick={() => onNavigateTab('DOCS')} className="p-2.5 rounded-none bg-rose-50 border border-rose-200 text-center cursor-pointer active:scale-95 transition-all">
              <span className="text-[11px] font-bold text-rose-700 block uppercase">Thiếu CO</span>
              <span className="text-lg font-black text-rose-700 font-sans tabular-nums">{missingCO}</span>
            </div>
            <div onClick={() => onNavigateTab('DOCS')} className="p-2.5 rounded-none bg-amber-50 border border-amber-200 text-center cursor-pointer active:scale-95 transition-all">
              <span className="text-[11px] font-bold text-amber-700 block uppercase">Thiếu CQ</span>
              <span className="text-lg font-black text-amber-700 font-sans tabular-nums">{missingCQ}</span>
            </div>
            <div onClick={() => onNavigateTab('DOCS')} className="p-2.5 rounded-none bg-blue-50 border border-blue-200 text-center cursor-pointer active:scale-95 transition-all">
              <span className="text-[11px] font-bold text-primary block uppercase">Thiếu PCCC</span>
              <span className="text-lg font-black text-primary font-sans tabular-nums">{missingPCCC}</span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-none p-3.5 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">Bảng tổng hợp chi phí</h3>
          </div>
          <div className="overflow-x-auto custom-scrollbar border border-slate-200 rounded-none">
            <table className="w-full text-left border-collapse text-xs min-w-[340px]">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-[11px] uppercase">
                <tr>
                  <th className="p-2 border-r border-slate-200">Hạng mục</th>
                  <th className="p-2 text-right border-r border-slate-200">Kế hoạch</th>
                  <th className="p-2 text-right border-r border-slate-200">Thực tế</th>
                  <th className="p-2 text-right">Chênh lệch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans tabular-nums text-[11px]">
                <tr>
                  <td className="p-2 font-sans font-semibold text-slate-800">Mua sắm vật tư</td>
                  <td className="p-2 text-right text-slate-600">{formatCurrency(currentProject?.contractValue || 0)}</td>
                  <td className="p-2 text-right font-bold text-slate-900">{formatCurrency(classicMaterialCost)}</td>
                  <td className="p-2 text-right text-emerald-700 font-bold">{formatCurrency((currentProject?.contractValue || 0) - classicMaterialCost)}</td>
                </tr>
                <tr>
                  <td className="p-2 font-sans font-semibold text-slate-800">Chi phí công trình</td>
                  <td className="p-2 text-right text-slate-600">—</td>
                  <td className="p-2 text-right font-bold text-slate-900">{formatCurrency(classicExpenseCost)}</td>
                  <td className="p-2 text-right text-rose-600 font-bold">-{formatCurrency(classicExpenseCost)}</td>
                </tr>
                <tr>
                  <td className="p-2 font-sans font-semibold text-slate-800">Chi phí nhân công</td>
                  <td className="p-2 text-right text-slate-600">—</td>
                  <td className="p-2 text-right font-bold text-slate-900">{formatCurrency(classicLaborCost)}</td>
                  <td className="p-2 text-right text-rose-600 font-bold">-{formatCurrency(classicLaborCost)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-2 sm:p-3 space-y-2.5 overflow-y-auto bg-[#F8FAFC] flex-1 pb-16 custom-scrollbar">
      {/* QUICK NAVIGATION PILLS & DOC WARNINGS */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2 shadow-2xs">
        <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar pb-1 lg:pb-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#002060] text-white text-xs font-bold whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-300" />
            Tổng quan chi phí
          </span>
          {[
            { key: 'TECH', label: 'Đặt hàng & Vật tư', icon: 'shopping_cart' },
            { key: 'DOCS', label: 'Hóa đơn & Chứng từ', icon: 'description' },
            { key: 'FINANCE', label: 'Thanh toán', icon: 'payments' },
            { key: 'EXPENSE', label: 'Sổ chi phí & Lương', icon: 'receipt_long' },
            { key: 'PROFIT', label: 'Hiệu quả tài chính', icon: 'analytics' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => onNavigateTab(tab.key)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-[#002060] hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </div>

        {(missingCO > 0 || missingCQ > 0 || missingPCCC > 0) && (
          <button
            type="button"
            onClick={() => onNavigateTab('DOCS')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 hover:underline transition-colors self-start lg:self-auto cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px] text-amber-600">warning</span>
            <span>
              Thiếu chứng từ: CO ({missingCO}) · CQ ({missingCQ}) · PCCC ({missingPCCC})
            </span>
          </button>
        )}
      </div>

      {/* ROW 1: 4 KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
        {/* Card 1: Tổng ngân sách phê duyệt */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs flex flex-col justify-between min-h-[112px]">
          <div className="text-xs font-semibold text-slate-500">Tổng ngân sách phê duyệt (HĐ / Dự toán)</div>
          <div className="font-display text-xl md:text-2xl font-extrabold text-slate-900 tabular-nums mt-1 truncate" title={formatCurrency(approvedBudget)}>
            {formatCurrency(approvedBudget)}
          </div>
          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500 font-medium">
                {currentProject?.code ? `Mã DA: ${currentProject.code}` : 'Ngân sách chuẩn'}
              </span>
              <span className="font-sans tabular-nums font-bold text-slate-700">100%</span>
            </div>
            <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-slate-400 rounded-full w-full" />
            </div>
          </div>
        </div>

        {/* Card 2: Thực tế đã chi */}
        <div
          onClick={() => onNavigateTab('EXPENSE')}
          className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs flex flex-col justify-between min-h-[112px] cursor-pointer hover:border-blue-300 transition-colors"
        >
          <div className="text-xs font-semibold text-slate-500">Thực tế đã chi (Spent to Date)</div>
          <div className="font-display text-xl md:text-2xl font-extrabold text-slate-900 tabular-nums mt-1 truncate" title={formatCurrency(totalSpent)}>
            {formatCurrency(totalSpent)}
          </div>
          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-blue-700">
                {spentPct.toFixed(1)}% đã giải ngân
              </span>
              <span className="font-sans tabular-nums text-[11px] font-bold text-slate-700">{spentPct.toFixed(1)}%</span>
            </div>
            <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-blue-600 rounded-full transition-all" style={{ width: `${Math.min(100, spentPct)}%` }} />
            </div>
          </div>
        </div>

        {/* Card 3: Cam kết / Sắp chi */}
        <div
          onClick={() => onNavigateTab('FINANCE')}
          className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs flex flex-col justify-between min-h-[112px] cursor-pointer hover:border-amber-300 transition-colors"
        >
          <div className="text-xs font-semibold text-slate-500">Cam kết / Sắp chi (Committed)</div>
          <div className="font-display text-xl md:text-2xl font-extrabold text-slate-900 tabular-nums mt-1 truncate" title={formatCurrency(totalCommitted)}>
            {formatCurrency(totalCommitted)}
          </div>
          <div className="mt-2">
            <span className="text-[11px] font-semibold text-amber-700">
              {committedPct.toFixed(1)}% đang đối soát / chờ chi
            </span>
          </div>
        </div>

        {/* Card 4: Ngân sách còn lại */}
        <div
          onClick={() => onNavigateTab('PROFIT')}
          className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs flex flex-col justify-between min-h-[112px] cursor-pointer hover:border-emerald-300 transition-colors"
        >
          <div className="text-xs font-semibold text-slate-500">Ngân sách còn lại (Remaining)</div>
          <div
            className={`font-display text-xl md:text-2xl font-extrabold tabular-nums mt-1 truncate ${
              remainingBudget < 0 ? 'text-rose-600' : 'text-slate-900'
            }`}
            title={formatCurrency(remainingBudget)}
          >
            {formatCurrency(remainingBudget)}
          </div>
          <div className="mt-2">
            <span
              className={`text-[11px] font-semibold ${
                remainingBudget < 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {remainingBudget < 0 ? 'Vượt ngân sách' : `${remainingPct.toFixed(1)}% khả dụng`}
            </span>
          </div>
        </div>
      </div>

      {/* ROW 2: TIẾN ĐỘ GIẢI NGÂN THEO GIAI ĐOẠN */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Tiến độ giải ngân theo giai đoạn (Disbursement Progress)</h3>
          <span className="text-xs font-sans tabular-nums text-slate-500">
            Tổng: <strong className="text-slate-800">{formatCurrency(approvedBudget)}</strong>
          </span>
        </div>

        <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden flex">
          {spentPct > 0 && (
            <div
              className="h-full bg-blue-600 transition-all"
              style={{ width: `${spentPct}%` }}
              title={`Đã giải ngân: ${formatCurrency(totalSpent)} (${spentPct.toFixed(1)}%)`}
            />
          )}
          {committedPct > 0 && (
            <div
              className="h-full bg-amber-400 transition-all"
              style={{ width: `${committedPct}%` }}
              title={`Cam kết / Chờ chi: ${formatCurrency(totalCommitted)} (${committedPct.toFixed(1)}%)`}
            />
          )}
          {remainingPct > 0 && (
            <div
              className="h-full bg-emerald-500 transition-all"
              style={{ width: `${remainingPct}%` }}
              title={`Còn lại: ${formatCurrency(Math.max(0, remainingBudget))} (${remainingPct.toFixed(1)}%)`}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 shrink-0" />
            <span>Đã giải ngân ({spentPct.toFixed(1)}%)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-400 shrink-0" />
            <span>Cam kết / Chờ chi ({committedPct.toFixed(1)}%)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 shrink-0" />
            <span>Còn lại ({remainingPct.toFixed(1)}%)</span>
          </div>
        </div>
      </div>

      {/* ROW 3: BẢNG CHI TIẾT CHI PHÍ THEO HẠNG MỤC */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
        {/* Table Toolbar */}
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">Bảng chi tiết chi phí theo hạng mục (Detailed Cost Breakdown)</h3>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 md:flex-initial">
              <span className="material-symbols-outlined text-[16px] text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm hạng mục..."
                className="w-full md:w-48 pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value as 'ALL' | CostGroupKey)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">Giai đoạn: Tất cả</option>
              <option value="MATERIAL">Mua sắm vật tư</option>
              <option value="EXPENSE">Chi phí công trình</option>
              <option value="LABOR">Nhân công & Lương</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'IN_BUDGET' | 'OVER' | 'PENDING')}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">Trạng thái: Tất cả</option>
              <option value="IN_BUDGET">Trong ngân sách / Hoàn thành</option>
              <option value="PENDING">Đang đối soát / Chờ chi</option>
              <option value="OVER">Vượt ngân sách</option>
            </select>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2 px-3">Hạng mục (Item / Phase)</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Mã CP</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">Ngân sách</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">Thực tế chi</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">Cam kết</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">Còn lại</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Tiến độ chi</th>
                <th className="py-2 px-2.5 text-center whitespace-nowrap">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredGroups.map((group) => {
                const isExpanded = expandedGroups[group.key];
                return (
                  <React.Fragment key={group.key}>
                    {/* Phase Group Header Row */}
                    <tr
                      onClick={() => toggleGroup(group.key)}
                      className="bg-slate-50/70 hover:bg-slate-100/80 cursor-pointer transition-colors"
                    >
                      <td className="py-1.5 px-3 font-bold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[16px] text-slate-500">
                            {isExpanded ? 'arrow_drop_down' : 'arrow_right'}
                          </span>
                          <span>{group.title}</span>
                          <span className="text-[11px] font-normal text-slate-400">({group.items.length})</span>
                        </div>
                      </td>
                      <td className="py-1.5 px-2.5 text-slate-400 font-sans tabular-nums">—</td>
                      <td className="py-1.5 px-2.5 text-right font-sans font-bold text-slate-900 tabular-nums">
                        {formatCurrency(group.budget)}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-sans font-bold text-slate-900 tabular-nums">
                        {formatCurrency(group.spent)}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-sans font-bold text-slate-900 tabular-nums">
                        {formatCurrency(group.committed)}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-sans font-bold text-slate-900 tabular-nums">
                        {formatCurrency(group.remaining)}
                      </td>
                      <td className="py-1.5 px-2.5">
                        <div className="flex items-center gap-2 min-w-[100px]">
                          <div className="flex-1 h-1 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-600 rounded-full"
                              style={{ width: `${Math.min(100, group.progressPct)}%` }}
                            />
                          </div>
                          <span className="font-sans font-semibold text-slate-700 w-10 text-right tabular-nums">
                            {group.progressPct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-1.5 px-2.5 text-center">
                        <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${getStatusDotAndText(group.statusTone).textClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotAndText(group.statusTone).dotClass}`} />
                          {group.statusLabel}
                        </span>
                      </td>
                    </tr>

                    {/* Child Rows */}
                    {isExpanded &&
                      group.items.map((item) => (
                        <tr
                          key={item.id}
                          onClick={() => onNavigateTab(item.targetTab)}
                          className="hover:bg-blue-50/30 cursor-pointer transition-colors"
                        >
                          <td className="py-1.5 pl-8 pr-3 text-slate-700 font-medium max-w-[280px] truncate" title={item.name}>
                            {item.name}
                          </td>
                          <td className="py-1.5 px-2.5 font-sans tabular-nums text-slate-500 whitespace-nowrap">{item.code}</td>
                          <td className="py-1.5 px-2.5 text-right font-sans text-slate-700 tabular-nums">
                            {formatCurrency(item.budget)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-sans text-slate-700 tabular-nums">
                            {formatCurrency(item.spent)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-sans text-slate-700 tabular-nums">
                            {formatCurrency(item.committed)}
                          </td>
                          <td
                            className={`py-1.5 px-2.5 text-right font-sans tabular-nums ${
                              item.remaining < 0 ? 'text-rose-600 font-semibold' : 'text-slate-700'
                            }`}
                          >
                            {formatCurrency(item.remaining)}
                          </td>
                          <td className="py-1.5 px-2.5">
                            <div className="flex items-center gap-2 min-w-[100px]">
                              <div className="flex-1 h-1 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    item.statusTone === 'rose' ? 'bg-rose-500' : 'bg-blue-600'
                                  }`}
                                  style={{ width: `${Math.min(100, item.progressPct)}%` }}
                                />
                              </div>
                              <span className="font-sans text-slate-600 w-10 text-right tabular-nums">
                                {item.progressPct}%
                              </span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2.5 text-center">
                            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${getStatusDotAndText(item.statusTone).textClass}`}>
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotAndText(item.statusTone).dotClass}`} />
                              {item.statusLabel}
                            </span>
                          </td>
                        </tr>
                      ))}
                  </React.Fragment>
                );
              })}

              {filteredGroups.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Không có hạng mục chi phí phù hợp với bộ lọc.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900">
              <tr>
                <td className="py-2 px-3 uppercase tracking-wide">TỔNG CỘNG</td>
                <td className="py-2 px-2.5" />
                <td className="py-2 px-2.5 text-right font-sans tabular-nums">{formatCurrency(approvedBudget)}</td>
                <td className="py-2 px-2.5 text-right font-sans tabular-nums">{formatCurrency(totalSpent)}</td>
                <td className="py-2 px-2.5 text-right font-sans tabular-nums">{formatCurrency(totalCommitted)}</td>
                <td
                  className={`py-2 px-2.5 text-right font-sans tabular-nums ${
                    remainingBudget < 0 ? 'text-rose-600' : 'text-slate-900'
                  }`}
                >
                  {formatCurrency(remainingBudget)}
                </td>
                <td className="py-2 px-2.5">
                  <div className="flex items-center gap-2 min-w-[100px]">
                    <div className="flex-1 h-1 bg-slate-200 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full" style={{ width: `${Math.min(100, spentPct)}%` }} />
                    </div>
                    <span className="font-sans text-slate-800 w-10 text-right tabular-nums">
                      {spentPct.toFixed(1)}%
                    </span>
                  </div>
                </td>
                <td className="py-2 px-2.5" />
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Mobile Cards View */}
        <div className="md:hidden divide-y divide-slate-200">
          {filteredGroups.map((group) => {
            const isExpanded = expandedGroups[group.key];
            return (
              <div key={group.key} className="bg-white">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="w-full px-3.5 py-3 bg-slate-50/80 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-xs font-bold text-slate-900 truncate">
                      <span className="material-symbols-outlined text-[16px] text-slate-500 shrink-0">
                        {isExpanded ? 'arrow_drop_down' : 'arrow_right'}
                      </span>
                      <span className="truncate">{group.title}</span>
                    </div>
                    <div className="text-[11px] font-sans tabular-nums text-slate-600 pl-5 mt-0.5">
                      Đã chi: <strong className="text-slate-900">{formatCurrency(group.spent)}</strong> / {formatCurrency(group.budget)}
                    </div>
                  </div>
                  <span className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 whitespace-nowrap ${getStatusDotAndText(group.statusTone).textClass}`}>
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotAndText(group.statusTone).dotClass}`} />
                    {group.progressPct}%
                  </span>
                </button>

                {isExpanded && (
                  <div className="divide-y divide-slate-100">
                    {group.items.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => onNavigateTab(item.targetTab)}
                        className="px-4 py-2.5 space-y-1.5 active:bg-slate-50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-semibold text-slate-800 line-clamp-2">{item.name}</div>
                          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 whitespace-nowrap ${getStatusDotAndText(item.statusTone).textClass}`}>
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotAndText(item.statusTone).dotClass}`} />
                            {item.statusLabel}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-sans tabular-nums text-slate-600">
                          <span>{item.code}</span>
                          <span>
                            Chi: <strong className="text-slate-900">{formatCurrency(item.spent)}</strong>
                            {item.committed > 0 ? ` · Chờ: ${formatCurrency(item.committed)}` : ''}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
