import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  ComposedChart,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  ReferenceLine,
  Tooltip,
  Legend,
} from 'recharts';
import { isTaskActuallyDone, isTaskSectionHeaderItem } from '../../types';
import type { Task, Issue, ProjectExpense, LaborPayroll } from '../../types';

interface EnhancedProjectLike {
  id: string;
  code: string;
  name: string;
  status: string;
  progress: number;
  overdueTasks?: number;
  startDate?: string;
  endDate?: string;
}

interface ExecutiveChartsSectionProps {
  projects: EnhancedProjectLike[];
  tasks: Task[];
  issues: Issue[];
  expenses: ProjectExpense[];
  laborPayrolls: LaborPayroll[];
  purchasingPlans: any[];
  targetCodes: string[];
  isLoading?: boolean;
  loadError?: string | null;
  formatCurrency: (val: number) => string;
}

const NAVY = '#002060';
const SLATE_LINE = '#64748b';
const EMERALD = '#059669';
const ROSE = '#dc2626';
const AMBER = '#d97706';

function toDayStr(raw?: string): string {
  if (!raw) return '';
  return String(raw).slice(0, 10);
}

function parseDateSafe(raw?: string): { year: number; month: number; day: number } | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;

  const datePart = s.split(/[T\s]/)[0];
  const parts = datePart.split(/[-/]/).map((p) => Number(p));

  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    const [p0, p1, p2] = parts;
    let year: number | null = null;
    let month: number | null = null;
    let day: number | null = null;

    if (p0 >= 1000) {
      // YYYY-MM-DD
      year = p0;
      month = p1;
      day = p2;
    } else if (p2 > 1000) {
      // DD/MM/YYYY or DD-MM-YYYY
      day = p0;
      month = p1;
      year = p2;
    } else if (p0 >= 20 && p0 <= 35) {
      // YY-MM-DD
      year = 2000 + p0;
      month = p1;
      day = p2;
    }

    if (year !== null && month !== null && day !== null && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

function formatCompactMillions(v: number): string {
  if (Math.abs(v) >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(1)}B`;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(0)}M`;
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}K`;
  return String(v);
}

interface PanelProps {
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  isLoading?: boolean;
  error?: string | null;
  isEmpty?: boolean;
  emptyText?: string;
  children: React.ReactNode;
}

const ExecutivePanel: React.FC<PanelProps> = ({
  title,
  subtitle,
  rightSlot,
  isLoading,
  error,
  isEmpty,
  emptyText,
  children,
}) => (
  <div className="bg-white flex flex-col min-w-0">
    <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider truncate">
          {title}
        </div>
        {subtitle && (
          <div className="text-[10px] text-slate-500 truncate">{subtitle}</div>
        )}
      </div>
      {rightSlot && <div className="shrink-0">{rightSlot}</div>}
    </div>
    {error ? (
      <div className="px-3 py-5 text-center text-xs text-rose-600 font-medium">
        Lỗi tải dữ liệu: {error}
      </div>
    ) : isLoading ? (
      <div className="px-3 py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
        <span className="w-4 h-4 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
        <span>Đang tải dữ liệu...</span>
      </div>
    ) : isEmpty ? (
      <div className="px-3 py-6 text-center text-xs text-slate-400">
        {emptyText || 'Chưa có dữ liệu phù hợp'}
      </div>
    ) : (
      <div className="p-2.5">{children}</div>
    )}
  </div>
);

export const ExecutiveChartsSection: React.FC<ExecutiveChartsSectionProps> = ({
  projects,
  tasks,
  issues,
  expenses,
  laborPayrolls,
  purchasingPlans,
  targetCodes,
  isLoading = false,
  loadError = null,
  formatCurrency,
}) => {
  const navigate = useNavigate();
  const [workloadDays, setWorkloadDays] = useState<7 | 14>(14);

  const scopedTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          !isTaskSectionHeaderItem(t) &&
          (targetCodes.length === 0 || targetCodes.includes(t.projectCode))
      ),
    [tasks, targetCodes]
  );

  // 1. Tiến độ kế hoạch và thực tế (chỉ vẽ khi có dữ liệu ngày kế hoạch & ngày thực tế thực)
  const planVsActual = useMemo(() => {
    const scheduledProjects = projects.filter((p) => {
      const s = toDayStr(p.startDate);
      const e = toDayStr(p.endDate);
      return s && e && new Date(e).getTime() > new Date(s).getTime();
    });
    const tasksWithDates = scopedTasks.filter(
      (t) => toDayStr(t.dueDate) && (toDayStr((t as any).completedAt) || isTaskActuallyDone(t))
    );

    if (scheduledProjects.length === 0 || tasksWithDates.length < 2) {
      return {
        hasData: false,
        series: [] as { label: string; planned: number; actual: number }[],
        variance: 0,
      };
    }

    const now = new Date();
    const points: { label: string; planned: number; actual: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const endOfMonth = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59);
      const label = `T${endOfMonth.getMonth() + 1}/${String(endOfMonth.getFullYear()).slice(2)}`;
      const endMs = endOfMonth.getTime();

      // Kế hoạch lũy kế (%): trung bình tỷ lệ thời gian đã qua theo [startDate, endDate] của các dự án có lịch
      const planSum = scheduledProjects.reduce((acc, p) => {
        const sMs = new Date(toDayStr(p.startDate)).getTime();
        const eMs = new Date(toDayStr(p.endDate)).getTime();
        if (endMs <= sMs) return acc;
        if (endMs >= eMs) return acc + 100;
        return acc + Math.round(((endMs - sMs) / (eMs - sMs)) * 100);
      }, 0);
      const planned = Math.round(planSum / scheduledProjects.length);

      // Thực tế lũy kế (%): tỷ lệ công việc hoàn thành có completedAt <= mốc tháng
      const totalWithDue = scopedTasks.length;
      const doneUpTo = scopedTasks.filter((t) => {
        if (!isTaskActuallyDone(t)) return false;
        const cStr = toDayStr((t as any).completedAt || t.updatedAt);
        if (!cStr) return i === 0;
        return new Date(cStr).getTime() <= endMs;
      }).length;
      const actual = totalWithDue > 0 ? Math.round((doneUpTo / totalWithDue) * 100) : 0;

      points.push({ label, planned, actual });
    }

    const last = points[points.length - 1];
    return {
      hasData: true,
      series: points,
      variance: last ? last.actual - last.planned : 0,
    };
  }, [projects, scopedTasks]);

  // 2. Xếp hạng rủi ro dự án (rủi ro cao -> thấp)
  const riskRanking = useMemo(() => {
    const openIssueStatuses = new Set(['Mới', 'Đang xử lý', 'Chờ xử lý', 'OPEN', 'IN_PROGRESS', 'PENDING']);
    return projects
      .map((p) => {
        const openIssues = issues.filter(
          (iss) =>
            (iss.projectCode === p.code || iss.projectName === p.name) &&
            (openIssueStatuses.has(iss.status) || !['Đã giải quyết', 'Đã đóng', 'Hoàn thành', 'RESOLVED', 'CLOSED'].includes(String(iss.status)))
        ).length;
        const riskScore = (p.overdueTasks ?? 0) * 3 + openIssues * 2 + (p.progress < 30 ? 1 : 0);
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          progress: p.progress,
          overdueTasks: p.overdueTasks,
          openIssues,
          riskScore,
        };
      })
      .sort((a, b) => b.riskScore - a.riskScore || (b.overdueTasks ?? 0) - (a.overdueTasks ?? 0) || a.progress - b.progress)
      .slice(0, 8);
  }, [projects, issues]);

  const costPlanBasePath =
    projects.length === 1 && projects[0]?.id
      ? `/projects/${projects[0].id}/cost-plan`
      : '/cost-plan';

  const projectBasePath =
    projects.length === 1 && projects[0]?.id
      ? `/projects/${projects[0].id}/overview`
      : '/projects?status=active';

  // 3. Dòng tiền thực tế (đồng bộ 100% với số Tổng quỹ / Tổng đã chi / Tồn quỹ từ expenses)
  const realCashFlow = useMemo(() => {
    const map = new Map<string, { sortKey: number; inflow: number; outflow: number }>();
    let totalInflow = 0;
    let totalOutflow = 0;

    expenses.forEach((e) => {
      const pCode = (e.projectCode || (e as any).project_code || '').trim();
      if (targetCodes.length > 0 && !targetCodes.includes(pCode)) return;

      const contentLower = (e.content || '').trim().toLowerCase();
      const descLower = (e.description || '').toLowerCase();
      const isFundRow = contentLower === 'quỹ';
      const spent = isFundRow ? 0 : Number(e.totalAmount || 0);
      const fund = Number(e.incomeAmount || 0);
      const isTransfer =
        spent > 0 &&
        fund === 0 &&
        (contentLower.includes('chuyển quỹ') || descLower.includes('chuyển quỹ'));

      const netIn = isTransfer ? -spent : fund;
      const netOut = isTransfer ? 0 : spent;

      if (netIn === 0 && netOut === 0) return;

      totalInflow += netIn;
      totalOutflow += netOut;

      const dateStr = e.date || e.updatedAt || (e as any).createdAt;
      const parsed = parseDateSafe(dateStr);
      if (!parsed) return;

      const key = `T${parsed.month}/${String(parsed.year).slice(2)}`;
      const sortKey = parsed.year * 100 + parsed.month;
      const cur = map.get(key) || { sortKey, inflow: 0, outflow: 0 };
      cur.inflow += netIn;
      cur.outflow += netOut;
      map.set(key, cur);
    });

    laborPayrolls.forEach((lp) => {
      const pCode = (lp.projectCode || (lp as any).project_code || '').trim();
      if (targetCodes.length > 0 && !targetCodes.includes(pCode)) return;
      const amt = Number(lp.totalAmount || 0);
      if (amt === 0) return;

      totalOutflow += amt;

      const dateStr = lp.date || (lp as any).updatedAt || (lp as any).createdAt;
      const parsed = parseDateSafe(dateStr);
      if (!parsed) return;

      const key = `T${parsed.month}/${String(parsed.year).slice(2)}`;
      const sortKey = parsed.year * 100 + parsed.month;
      const cur = map.get(key) || { sortKey, inflow: 0, outflow: 0 };
      cur.outflow += amt;
      map.set(key, cur);
    });

    let runningBalance = 0;
    const series = Array.from(map.entries())
      .sort((a, b) => a[1].sortKey - b[1].sortKey)
      .map(([month, val]) => {
        const posInflow = Math.max(0, val.inflow);
        const posOutflow = Math.max(0, val.outflow) + (val.inflow < 0 ? Math.abs(val.inflow) : 0);
        runningBalance += posInflow - posOutflow;
        return {
          month,
          'Thu thực tế': posInflow,
          'Chi thực tế': posOutflow,
          'Tồn lũy kế': runningBalance,
        };
      })
      .slice(-6);

    const hasAnyTx = totalInflow !== 0 || totalOutflow !== 0;
    return {
      hasAnyTx,
      series,
      totalInflow,
      totalOutflow,
      totalNet: totalInflow - totalOutflow,
    };
  }, [expenses, laborPayrolls, targetCodes]);

  // 4. Cơ cấu chi phí thực tế: Vật tư, Nhân công, Chi phí ngoài, Quản lý
  const costStructure = useMemo(() => {
    let materialsCost = 0;
    let laborCost = 0;
    let adminCost = 0;
    let externalCost = 0;

    purchasingPlans.forEach((pp) => {
      if (targetCodes.length > 0 && !targetCodes.includes(pp.projectCode)) return;
      const st = String(pp.orderStatus || '').toLowerCase();
      const paid = Number(pp.costPaidAmount || pp.prepayAmount || (st === 'đã thanh toán' ? pp.totalAmount : 0) || 0);
      materialsCost += paid;
    });

    laborPayrolls.forEach((lp) => {
      if (targetCodes.length > 0 && !targetCodes.includes(lp.projectCode)) return;
      laborCost += Number(lp.totalAmount || 0);
    });

    expenses.forEach((e) => {
      if (targetCodes.length > 0 && !targetCodes.includes(e.projectCode)) return;
      const content = (e.content || '').trim().toLowerCase();
      const desc = (e.description || '').toLowerCase();
      if (content === 'quỹ' || content.includes('chuyển quỹ') || desc.includes('chuyển quỹ')) return;
      const amt = Number(e.totalAmount || 0);
      if (amt <= 0) return;

      const text = `${content} ${desc}`;
      if (text.includes('vật tư') || text.includes('vật liệu') || text.includes('thiết bị')) {
        materialsCost += amt;
      } else if (text.includes('nhân công') || text.includes('lương') || text.includes('thợ')) {
        laborCost += amt;
      } else if (text.includes('quản lý') || text.includes('văn phòng') || text.includes('hành chính') || text.includes('tiếp khách')) {
        adminCost += amt;
      } else {
        externalCost += amt;
      }
    });

    const items = [
      { name: 'Vật tư', value: materialsCost, color: NAVY, tab: 'PURCHASING' },
      { name: 'Nhân công', value: laborCost, color: '#0284c7', tab: 'LABOR' },
      { name: 'Chi phí ngoài', value: externalCost, color: AMBER, tab: 'EXPENSE' },
      { name: 'Quản lý', value: adminCost, color: SLATE_LINE, tab: 'EXPENSE' },
    ].filter((d) => d.value > 0);

    const total = items.reduce((s, i) => s + i.value, 0);
    return { items, total };
  }, [purchasingPlans, laborPayrolls, expenses, targetCodes]);

  // 5. Khối lượng công việc (7 hoặc 14 ngày theo createdAt, completedAt, dueDate)
  const workloadVolume = useMemo(() => {
    const today = new Date();
    const todayStr = toDayStr(today.toISOString());
    const days: { dateStr: string; label: string; 'Việc mới': number; 'Hoàn thành': number; 'Quá hạn': number }[] = [];

    for (let i = workloadDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateStr = toDayStr(d.toISOString());
      const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

      let created = 0;
      let completed = 0;
      let overdue = 0;

      scopedTasks.forEach((t) => {
        if (toDayStr((t as any).createdAt) === dateStr) created += 1;
        if (isTaskActuallyDone(t) && toDayStr((t as any).completedAt || t.updatedAt) === dateStr) completed += 1;
        if (!isTaskActuallyDone(t) && toDayStr(t.dueDate) === dateStr && dateStr < todayStr) overdue += 1;
      });

      days.push({
        dateStr,
        label,
        'Việc mới': created,
        'Hoàn thành': completed,
        'Quá hạn': overdue,
      });
    }

    const hasAny = days.some((d) => d['Việc mới'] > 0 || d['Hoàn thành'] > 0 || d['Quá hạn'] > 0);
    return { hasAny, days };
  }, [scopedTasks, workloadDays]);

  return (
    <section className="bg-white border-b border-slate-200">
      {/* Hàng 1: Tiến độ kế hoạch vs thực tế + Xếp hạng rủi ro dự án */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200">
        <div className="lg:col-span-6">
          <ExecutivePanel
            title="1. Tiến độ kế hoạch và thực tế"
            subtitle="So sánh % kế hoạch lũy kế với % thực tế lũy kế"
            isLoading={isLoading}
            error={loadError}
            isEmpty={!planVsActual.hasData}
            emptyText="Chưa đủ dữ liệu để so sánh tiến độ (cần projects.startDate, projects.endDate và tasks.dueDate, tasks.completedAt)"
            rightSlot={
              planVsActual.hasData ? (
                <button
                  type="button"
                  onClick={() => navigate('/projects?status=active')}
                  className={`px-2 py-0.5 rounded border text-[11px] font-bold tabular-nums cursor-pointer ${
                    planVsActual.variance >= 0
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  Chênh lệch: {planVsActual.variance >= 0 ? `+${planVsActual.variance}%` : `${planVsActual.variance}%`}
                </button>
              ) : null
            }
          >
            <div className="h-[220px] w-full cursor-pointer" onClick={() => navigate(projectBasePath)}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={planVsActual.series} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: number) => [`${val}%`]}
                    contentStyle={{ borderRadius: '6px', border: '1px solid #e2e8f0', boxShadow: 'none', fontSize: '11px' }}
                  />
                  <Legend verticalAlign="top" align="right" height={22} iconSize={10} wrapperStyle={{ fontSize: '10px' }} />
                  <Line isAnimationActive={false} type="monotone" dataKey="planned" name="Kế hoạch (%)" stroke={SLATE_LINE} strokeDasharray="4 4" strokeWidth={2} dot={{ r: 2.5 }} />
                  <Line isAnimationActive={false} type="monotone" dataKey="actual" name="Thực tế (%)" stroke={NAVY} strokeWidth={2.5} dot={{ r: 3, fill: NAVY }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </ExecutivePanel>
        </div>

        <div className="lg:col-span-6">
          <ExecutivePanel
            title="2. Xếp hạng rủi ro dự án"
            subtitle="Sắp xếp từ rủi ro cao xuống thấp · Bấm dòng để mở dự án"
            isLoading={isLoading}
            error={loadError}
            isEmpty={riskRanking.length === 0}
            emptyText="Chưa có dữ liệu dự án để xếp hạng rủi ro"
            rightSlot={
              <button
                type="button"
                onClick={() => navigate('/projects?status=active')}
                className="text-[11px] font-semibold text-[#002060] hover:underline cursor-pointer"
              >
                Tất cả dự án →
              </button>
            }
          >
            <div className="divide-y divide-slate-100 max-h-[220px] overflow-y-auto custom-scrollbar">
              {riskRanking.map((row) => (
                <button
                  key={row.id || row.code}
                  type="button"
                  onClick={() => navigate(`/projects/${row.id}/overview`)}
                  className="w-full text-left py-1.5 px-1.5 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 truncate">{row.name}</span>
                      <span className="text-[11px] font-bold text-[#002060] tabular-nums shrink-0">{row.progress}%</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className={`h-full ${(row.overdueTasks ?? 0) > 0 || row.openIssues > 0 ? 'bg-rose-600' : 'bg-[#002060]'}`}
                        style={{ width: `${Math.max(4, Math.min(100, row.progress))}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-[10px] font-semibold tabular-nums">
                    <span className={`px-1.5 py-0.5 rounded border ${(row.overdueTasks ?? 0) > 0 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-50 text-slate-500 border-slate-200'}`}>
                      QH: {row.overdueTasks ?? 0}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border ${row.openIssues > 0 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-500 border-slate-200'}`}>
                      VĐ: {row.openIssues}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </ExecutivePanel>
        </div>
      </div>

      {/* Hàng 2: Dòng tiền thực tế + Cơ cấu chi phí thực tế + Khối lượng công việc */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="lg:col-span-5">
          <ExecutivePanel
            title="3. Dòng tiền thực tế"
            subtitle="Đồng bộ quỹ & chi phí đã xác nhận · Bấm để mở Chi phí & Tồn quỹ"
            isLoading={isLoading}
            error={loadError}
            isEmpty={!realCashFlow.hasAnyTx}
            emptyText="Chưa có giao dịch thu/chi đã xác nhận"
            rightSlot={
              <button
                type="button"
                onClick={() => navigate(`${costPlanBasePath}?tab=EXPENSE`)}
                className="text-[11px] font-semibold text-[#002060] hover:underline cursor-pointer"
              >
                Chi tiết quỹ →
              </button>
            }
          >
            <div className="space-y-2 cursor-pointer" onClick={() => navigate(`${costPlanBasePath}?tab=EXPENSE`)}>
              <div className="grid grid-cols-3 divide-x divide-slate-200 border border-slate-200 rounded bg-slate-50/70 text-[11px]">
                <div className="px-2 py-1">
                  <div className="text-slate-500">Tổng quỹ thu</div>
                  <div className="font-bold text-emerald-700 tabular-nums truncate">{formatCurrency(realCashFlow.totalInflow)}</div>
                </div>
                <div className="px-2 py-1">
                  <div className="text-slate-500">Tổng đã chi</div>
                  <div className="font-bold text-rose-600 tabular-nums truncate">{formatCurrency(realCashFlow.totalOutflow)}</div>
                </div>
                <div className="px-2 py-1">
                  <div className="text-slate-500">Tồn quỹ ròng</div>
                  <div className={`font-bold tabular-nums truncate ${realCashFlow.totalNet >= 0 ? 'text-[#002060]' : 'text-rose-600'}`}>
                    {formatCurrency(realCashFlow.totalNet)}
                  </div>
                </div>
              </div>
              <div className="h-[168px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={realCashFlow.series} margin={{ top: 6, right: 8, left: -6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis yAxisId="left" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={formatCompactMillions} axisLine={false} tickLine={false} />
                    <ReferenceLine yAxisId="left" y={0} stroke="#94a3b8" strokeDasharray="2 2" />
                    <Tooltip
                      formatter={(val: number) => formatCurrency(val)}
                      contentStyle={{ borderRadius: '6px', border: '1px solid #e2e8f0', boxShadow: 'none', fontSize: '11px' }}
                    />
                    <Legend verticalAlign="top" align="right" height={20} iconSize={9} wrapperStyle={{ fontSize: '10px' }} />
                    <Bar yAxisId="left" isAnimationActive={false} dataKey="Thu thực tế" fill={EMERALD} radius={[3, 3, 0, 0]} maxBarSize={20} />
                    <Bar yAxisId="left" isAnimationActive={false} dataKey="Chi thực tế" fill={ROSE} radius={[3, 3, 0, 0]} maxBarSize={20} />
                    <Line yAxisId="left" isAnimationActive={false} type="linear" dataKey="Tồn lũy kế" stroke={NAVY} strokeWidth={2.5} dot={{ r: 3.5, fill: NAVY }} activeDot={{ r: 5 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </ExecutivePanel>
        </div>

        <div className="lg:col-span-3">
          <ExecutivePanel
            title="4. Cơ cấu chi phí thực tế"
            subtitle="Chỉ hiển thị nhóm có phát sinh thực · Bấm để xem"
            isLoading={isLoading}
            error={loadError}
            isEmpty={costStructure.items.length === 0}
            emptyText="Chưa có dữ liệu chi phí thực tế"
            rightSlot={
              costStructure.total > 0 ? (
                <span className="text-[11px] font-bold text-[#002060] tabular-nums">
                  {formatCurrency(costStructure.total)}
                </span>
              ) : null
            }
          >
            <div className="space-y-2 py-1">
              <div
                className="h-3 w-full bg-slate-100 rounded-sm overflow-hidden flex cursor-pointer"
                onClick={() => navigate(costPlanBasePath)}
              >
                {costStructure.items.map((item) => (
                  <div
                    key={item.name}
                    style={{
                      width: `${(item.value / Math.max(1, costStructure.total)) * 100}%`,
                      backgroundColor: item.color,
                    }}
                    title={`${item.name}: ${formatCurrency(item.value)}`}
                  />
                ))}
              </div>
              <div className="divide-y divide-slate-100">
                {costStructure.items.map((item) => {
                  const pct = Math.round((item.value / Math.max(1, costStructure.total)) * 100);
                  return (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => navigate(`${costPlanBasePath}?tab=${item.tab}`)}
                      className="w-full py-1.5 px-1 hover:bg-slate-50 flex items-center justify-between text-xs gap-2 cursor-pointer text-left"
                    >
                      <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium truncate">
                        <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: item.color }} />
                        {item.name}
                      </span>
                      <span className="font-bold text-slate-800 tabular-nums shrink-0">
                        {formatCurrency(item.value)} <span className="text-[10px] text-slate-500 font-semibold">({pct}%)</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </ExecutivePanel>
        </div>

        <div className="lg:col-span-4">
          <ExecutivePanel
            title="5. Khối lượng công việc"
            subtitle="Bấm cột để mở danh sách công việc theo ngày"
            isLoading={isLoading}
            error={loadError}
            isEmpty={!workloadVolume.hasAny}
            emptyText="Chưa có dữ liệu khối lượng công việc trong kỳ (createdAt / completedAt / dueDate)"
            rightSlot={
              <div className="inline-flex items-center border-b border-slate-200 text-[11px]">
                {([7, 14] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setWorkloadDays(d)}
                    className={`px-2 py-0.5 -mb-px border-b-2 transition-colors cursor-pointer ${
                      workloadDays === d
                        ? 'border-[#002060] text-[#002060] font-bold'
                        : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                    }`}
                  >
                    {d} ngày
                  </button>
                ))}
              </div>
            }
          >
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={workloadVolume.days}
                  margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                  onClick={(state: any) => {
                    const day = state?.activePayload?.[0]?.payload?.dateStr;
                    if (day) navigate(`/task-assignment?tab=project_tasks&day=${day}`);
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{ borderRadius: '6px', border: '1px solid #e2e8f0', boxShadow: 'none', fontSize: '11px' }}
                  />
                  <Legend verticalAlign="top" align="right" height={22} iconSize={9} wrapperStyle={{ fontSize: '10px' }} />
                  <Bar isAnimationActive={false} dataKey="Việc mới" fill={NAVY} maxBarSize={12} className="cursor-pointer" />
                  <Bar isAnimationActive={false} dataKey="Hoàn thành" fill={EMERALD} maxBarSize={12} className="cursor-pointer" />
                  <Bar isAnimationActive={false} dataKey="Quá hạn" fill={ROSE} maxBarSize={12} className="cursor-pointer" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ExecutivePanel>
        </div>
      </div>
    </section>
  );
};
