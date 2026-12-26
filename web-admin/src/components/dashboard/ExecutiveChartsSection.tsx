import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LabelList,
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

export interface ProjectPnLRowLike {
  id?: string;
  code?: string;
  name: string;
  fullName?: string;
  'Doanh thu': number;
  'Đã thu'?: number;
  'Giá vốn thực tế': number;
  'Lợi nhuận': number;
}

export interface PnLSummaryLike {
  totalRev: number;
  totalCollected?: number;
  totalCost: number;
  totalProfit: number;
  margin: number;
}

interface ExecutiveChartsSectionProps {
  projects: EnhancedProjectLike[];
  tasks: Task[];
  issues: Issue[];
  expenses: ProjectExpense[];
  laborPayrolls: LaborPayroll[];
  purchasingPlans: any[];
  targetCodes: string[];
  projectPnLData?: ProjectPnLRowLike[];
  pnlSummary?: PnLSummaryLike;
  isLoading?: boolean;
  loadError?: string | null;
  formatCurrency: (val: number) => string;
  hideRiskRanking?: boolean;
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
}) => {
  return (
    <div className="bg-white border border-slate-200 rounded-none flex flex-col min-w-0">
      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-slate-900 uppercase tracking-tight truncate">
            {title}
          </div>
          {subtitle && (
            <div className="mt-0.5 text-[10.5px] text-slate-500 truncate">
              {subtitle}
            </div>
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
};

export function computeProjectRiskRanking(
  projects: EnhancedProjectLike[],
  issues: Issue[]
) {
  const openIssueStatuses = new Set(['Mới', 'Đang xử lý', 'Chờ xử lý', 'OPEN', 'IN_PROGRESS', 'PENDING']);
  const nowMs = Date.now();
  return projects
    .map((p) => {
      const openIssues = issues.filter(
        (iss) =>
          (iss.projectCode === p.code || iss.projectName === p.name) &&
          (openIssueStatuses.has(iss.status) || !['Đã giải quyết', 'Đã đóng', 'Hoàn thành', 'RESOLVED', 'CLOSED'].includes(String(iss.status)))
      ).length;
      const s = toDayStr(p.startDate);
      const e = toDayStr(p.endDate);
      let isBehindSchedule = false;
      if (s && e) {
        const sMs = new Date(s).getTime();
        const eMs = new Date(e).getTime();
        if (eMs > sMs) {
          const planned = nowMs <= sMs ? 0 : nowMs >= eMs ? 100 : Math.round(((nowMs - sMs) / (eMs - sMs)) * 100);
          isBehindSchedule = planned - Math.round(p.progress || 0) >= 15;
        }
      }
      const riskScore = (p.overdueTasks ?? 0) * 3 + openIssues * 2 + (isBehindSchedule ? 2 : 0);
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
    .sort((a, b) => {
      if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
      if ((b.overdueTasks ?? 0) !== (a.overdueTasks ?? 0)) return (b.overdueTasks ?? 0) - (a.overdueTasks ?? 0);
      if (b.openIssues !== a.openIssues) return b.openIssues - a.openIssues;
      return (b.progress || 0) - (a.progress || 0);
    })
    .slice(0, 8);
}

export const ProjectRiskRankingPanel: React.FC<{
  projects: EnhancedProjectLike[];
  issues: Issue[];
  isLoading?: boolean;
  loadError?: string | null;
}> = ({ projects, issues, isLoading = false, loadError = null }) => {
  const navigate = useNavigate();
  const riskyProjects = useMemo(
    () =>
      computeProjectRiskRanking(projects, issues)
        .filter((r) => (r.overdueTasks ?? 0) > 0 || r.openIssues > 0 || r.riskScore > 0)
        .slice(0, 6),
    [projects, issues]
  );
  const highRiskCount = riskyProjects.filter(
    (r) => (r.overdueTasks ?? 0) >= 3 || r.openIssues >= 3 || r.riskScore >= 10
  ).length;

  return (
    <ExecutivePanel
      title="Dự án cần chú ý"
      subtitle="Chỉ hiển thị dự án có quá hạn, vấn đề mở hoặc chậm tiến độ"
      isLoading={isLoading}
      error={loadError}
      isEmpty={false}
      rightSlot={
        <div className="flex items-center gap-2">
          {riskyProjects.length > 0 && (
            <span
              className={`text-[10.5px] font-bold tabular-nums ${
                highRiskCount > 0 ? 'text-rose-700' : 'text-amber-700'
              }`}
            >
              {riskyProjects.length} dự án
            </span>
          )}
          <button
            type="button"
            onClick={() => navigate('/projects?status=active')}
            className="text-[11px] font-semibold text-[#002060] hover:underline cursor-pointer"
          >
            Xem tất cả →
          </button>
        </div>
      }
    >
      {riskyProjects.length === 0 ? (
        <div className="py-5 px-2 text-center space-y-1.5">
          <div className="text-xs font-medium text-emerald-700">
            Tất cả dự án đang kiểm soát tốt (0 quá hạn, 0 vấn đề mở)
          </div>
          <button
            type="button"
            onClick={() => navigate('/projects?status=active')}
            className="text-[11px] font-semibold text-[#002060] hover:underline cursor-pointer"
          >
            Xem tất cả dự án →
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 max-h-[240px] overflow-y-auto custom-scrollbar">
          {riskyProjects.map((row) => {
            const riskLevel =
              (row.overdueTasks ?? 0) >= 3 || row.openIssues >= 3 || row.riskScore >= 10
                ? { label: 'Cao', cls: 'text-rose-700' }
                : row.riskScore >= 3
                ? { label: 'TB', cls: 'text-amber-700' }
                : { label: 'Theo dõi', cls: 'text-slate-600' };
            const hasDanger = (row.overdueTasks ?? 0) > 0 || row.openIssues > 0;
            const barWidth = row.progress > 0 ? Math.min(100, row.progress) : 0;
            return (
              <button
                key={row.id || row.code}
                type="button"
                onClick={() => navigate(`/projects/${row.id}/overview`)}
                className="w-full text-left py-1.5 px-1 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 truncate">{row.name}</span>
                    <span className="text-[11px] font-bold text-[#002060] tabular-nums shrink-0">{row.progress}%</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full bg-slate-100 rounded-none overflow-hidden">
                    <div
                      className={`h-full ${hasDanger ? 'bg-rose-600' : 'bg-[#002060]'}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 text-[10px] font-semibold tabular-nums">
                  <span className={`font-bold ${riskLevel.cls}`}>{riskLevel.label}</span>
                  <span className={(row.overdueTasks ?? 0) > 0 ? 'text-rose-700 font-bold' : 'text-slate-500'}>
                    QH:{row.overdueTasks ?? 0}
                  </span>
                  <span className={row.openIssues > 0 ? 'text-amber-700 font-bold' : 'text-slate-500'}>
                    VĐ:{row.openIssues}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </ExecutivePanel>
  );
};

export const ExecutiveChartsSection: React.FC<ExecutiveChartsSectionProps> = ({
  projects,
  tasks,
  issues,
  expenses,
  laborPayrolls,
  purchasingPlans,
  targetCodes,
  projectPnLData = [],
  pnlSummary,
  isLoading = false,
  loadError = null,
  formatCurrency,
  hideRiskRanking = false,
}) => {
  const navigate = useNavigate();
  const [workloadDays, setWorkloadDays] = useState<7 | 14>(14);
  const [financeChartMode, setFinanceChartMode] = useState<'profit' | 'rev_cost'>('profit');

  const scopedTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          !isTaskSectionHeaderItem(t) &&
          (targetCodes.length === 0 || targetCodes.includes(t.projectCode))
      ),
    [tasks, targetCodes]
  );

  // 1. Tiến độ kế hoạch và thực tế (LineChart 6 tháng hoặc fallback BarChart theo dự án)
  const planVsActual = useMemo(() => {
    const scheduledProjects = projects.filter((p) => {
      const s = toDayStr(p.startDate);
      const e = toDayStr(p.endDate);
      return s && e && new Date(e).getTime() > new Date(s).getTime();
    });
    const tasksWithDates = scopedTasks.filter(
      (t) => toDayStr(t.dueDate) && (toDayStr((t as any).completedAt) || isTaskActuallyDone(t))
    );

    if (scheduledProjects.length > 0 && tasksWithDates.length >= 2) {
      const now = new Date();
      const points: { label: string; planned: number; actual: number }[] = [];
      for (let i = 5; i >= 0; i--) {
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59);
        const label = `T${endOfMonth.getMonth() + 1}/${String(endOfMonth.getFullYear()).slice(2)}`;
        const endMs = endOfMonth.getTime();

        const planSum = scheduledProjects.reduce((acc, p) => {
          const sMs = new Date(toDayStr(p.startDate)).getTime();
          const eMs = new Date(toDayStr(p.endDate)).getTime();
          if (endMs <= sMs) return acc;
          if (endMs >= eMs) return acc + 100;
          return acc + Math.round(((endMs - sMs) / (eMs - sMs)) * 100);
        }, 0);
        const planned = Math.round(planSum / scheduledProjects.length);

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
        mode: 'monthly' as const,
        hasData: true,
        series: points,
        projectBars: [] as { id: string; name: string; planned: number; actual: number; isDelayed: boolean }[],
        delayedCount: 0,
        variance: last ? last.actual - last.planned : 0,
      };
    }

    // Fallback thông minh: hiển thị tiến độ theo từng dự án đang triển khai
    const nowMs = Date.now();
    const fallbackProjects = projects
      .filter((p) => (p.progress || 0) > 0 || (toDayStr(p.startDate) && toDayStr(p.endDate)))
      .slice(0, 6);
    const activeFallback = (fallbackProjects.length > 0 ? fallbackProjects : projects.slice(0, 6)).map((p) => {
      const s = toDayStr(p.startDate);
      const e = toDayStr(p.endDate);
      let planned = 0;
      let hasPlan = false;
      if (s && e) {
        const sMs = new Date(s).getTime();
        const eMs = new Date(e).getTime();
        if (eMs > sMs) {
          hasPlan = true;
          planned = nowMs <= sMs ? 0 : nowMs >= eMs ? 100 : Math.round(((nowMs - sMs) / (eMs - sMs)) * 100);
        }
      }
      const actual = Math.max(0, Math.min(100, Math.round(p.progress || 0)));
      const isDelayed = hasPlan && planned - actual >= 15;
      const shortName = p.name.length > 20 ? `${p.name.slice(0, 19)}…` : p.name;
      return { id: p.id, name: shortName, fullName: p.name, planned, actual, isDelayed, hasPlan };
    });

    const hasPlannedDates = activeFallback.some((b) => b.hasPlan);
    const delayedCount = activeFallback.filter((b) => b.isDelayed).length;
    const avgActual =
      activeFallback.length > 0
        ? Math.round(activeFallback.reduce((s, b) => s + b.actual, 0) / activeFallback.length)
        : 0;
    const plannedItems = activeFallback.filter((b) => b.hasPlan);
    const avgVariance =
      plannedItems.length > 0
        ? Math.round(plannedItems.reduce((s, b) => s + (b.actual - b.planned), 0) / plannedItems.length)
        : 0;

    return {
      mode: 'project_bars' as const,
      hasData: projects.length > 0 && activeFallback.length > 0,
      hasPlannedDates,
      avgActual,
      series: [] as { label: string; planned: number; actual: number }[],
      projectBars: activeFallback,
      delayedCount,
      variance: avgVariance,
    };
  }, [projects, scopedTasks]);

  // 2. Xếp hạng rủi ro dự án (ưu tiên rủi ro thật; nếu chưa có rủi ro thì ưu tiên dự án đang triển khai)
  const riskRanking = useMemo(() => computeProjectRiskRanking(projects, issues), [projects, issues]);

  const costPlanBasePath =
    projects.length === 1 && projects[0]?.id
      ? `/projects/${projects[0].id}/cost-plan`
      : '/cost-plan';

  const projectBasePath =
    projects.length === 1 && projects[0]?.id
      ? `/projects/${projects[0].id}/overview`
      : '/projects?status=active';

  // 3. Tài chính & Lợi nhuận dự án (đồng bộ 100% từ bảng Tổng hợp Doanh thu & Lợi nhuận)
  const pnlChartState = useMemo(() => {
    const rows = projectPnLData || [];
    const totalRev = pnlSummary
      ? pnlSummary.totalRev
      : rows.reduce((s, r) => s + Number(r['Doanh thu'] || 0), 0);
    const totalCollected =
      pnlSummary?.totalCollected !== undefined
        ? pnlSummary.totalCollected
        : rows.reduce((s, r) => s + Number(r['Đã thu'] || 0), 0);
    const totalCost = pnlSummary
      ? pnlSummary.totalCost
      : rows.reduce((s, r) => s + Number(r['Giá vốn thực tế'] || 0), 0);
    const totalProfit = pnlSummary ? pnlSummary.totalProfit : totalRev - totalCost;
    const margin = pnlSummary
      ? pnlSummary.margin
      : totalRev > 0
      ? (totalProfit / totalRev) * 100
      : 0;

    const shortLabel = (name: string) => {
      const clean = (name || '').trim();
      return clean.length > 20 ? `${clean.slice(0, 19)}…` : clean;
    };

    const nonZeroRows = rows.filter(
      (r) =>
        Number(r['Doanh thu'] || 0) !== 0 ||
        Number(r['Giá vốn thực tế'] || 0) !== 0 ||
        Number(r['Lợi nhuận'] || 0) !== 0
    );

    const profitBars = [...nonZeroRows]
      .sort((a, b) => Math.abs(Number(b['Lợi nhuận'] || 0)) - Math.abs(Number(a['Lợi nhuận'] || 0)))
      .slice(0, 6)
      .sort((a, b) => Number(b['Lợi nhuận'] || 0) - Number(a['Lợi nhuận'] || 0))
      .map((r) => ({
        ...r,
        shortName: shortLabel(r.name),
      }));

    const revCostBars = [...nonZeroRows]
      .sort(
        (a, b) =>
          Math.max(Number(b['Doanh thu'] || 0), Number(b['Giá vốn thực tế'] || 0)) -
          Math.max(Number(a['Doanh thu'] || 0), Number(a['Giá vốn thực tế'] || 0))
      )
      .slice(0, 6)
      .map((r) => ({
        ...r,
        shortName: shortLabel(r.name),
      }));

    return {
      hasAnyData: nonZeroRows.length > 0 || totalRev !== 0 || totalCost !== 0,
      totalRev,
      totalCollected,
      totalCost,
      totalProfit,
      margin,
      profitBars,
      revCostBars,
    };
  }, [projectPnLData, pnlSummary]);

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
    const totalNew = days.reduce((s, d) => s + d['Việc mới'], 0);
    const totalDone = days.reduce((s, d) => s + d['Hoàn thành'], 0);
    const totalOverdue = days.reduce((s, d) => s + d['Quá hạn'], 0);
    return { hasAny, days, totalNew, totalDone, totalOverdue };
  }, [scopedTasks, workloadDays]);

  return (
    <section className={hideRiskRanking ? 'bg-transparent' : 'bg-white border border-slate-200 rounded-none'}>
      <div className={hideRiskRanking ? 'grid grid-cols-1 md:grid-cols-2 gap-4' : ''}>
      {/* Hàng 1: Tiến độ kế hoạch vs thực tế + Xếp hạng rủi ro dự án */}
      <div className={hideRiskRanking ? 'contents' : 'grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200'}>
        <div className={hideRiskRanking ? 'min-w-0' : 'lg:col-span-6'}>
          <ExecutivePanel
            title="1. Tiến độ kế hoạch và thực tế"
            subtitle={
              planVsActual.mode === 'project_bars'
                ? planVsActual.hasPlannedDates
                  ? 'So sánh tiến độ thực tế và thời gian kế hoạch từng dự án'
                  : 'Tiến độ thực tế các dự án đang triển khai'
                : 'So sánh % kế hoạch lũy kế với % thực tế lũy kế'
            }
            isLoading={isLoading}
            error={loadError}
            isEmpty={!planVsActual.hasData}
            emptyText="Chưa có dữ liệu dự án để hiển thị tiến độ"
            rightSlot={
              planVsActual.hasData ? (
                <button
                  type="button"
                  onClick={() => navigate('/projects?status=active')}
                  className={`text-[11px] font-bold tabular-nums cursor-pointer hover:underline ${
                    planVsActual.mode === 'project_bars' && !planVsActual.hasPlannedDates
                      ? 'text-[#002060]'
                      : planVsActual.mode === 'project_bars' && planVsActual.delayedCount > 0
                      ? 'text-rose-700'
                      : planVsActual.variance >= 0
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }`}
                >
                  {planVsActual.mode === 'project_bars'
                    ? !planVsActual.hasPlannedDates
                      ? `TB tiến độ: ${planVsActual.avgActual}%`
                      : planVsActual.delayedCount > 0
                      ? `${planVsActual.delayedCount} dự án chậm tiến độ`
                      : `Chênh lệch: ${planVsActual.variance >= 0 ? `+${planVsActual.variance}%` : `${planVsActual.variance}%`}`
                    : `Chênh lệch: ${planVsActual.variance >= 0 ? `+${planVsActual.variance}%` : `${planVsActual.variance}%`}`}
                </button>
              ) : null
            }
          >
            <div className="h-[220px] w-full cursor-pointer" onClick={() => navigate(projectBasePath)}>
              <ResponsiveContainer width="100%" height="100%">
                {planVsActual.mode === 'monthly' ? (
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
                ) : (
                  <BarChart data={planVsActual.projectBars} layout="vertical" margin={{ top: 4, right: 38, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="name" width={145} tick={{ fontSize: 10, fill: '#334155' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val: number, name: string) => [`${val}%`, name]}
                      contentStyle={{ borderRadius: '6px', border: '1px solid #e2e8f0', boxShadow: 'none', fontSize: '11px' }}
                    />
                    <Legend verticalAlign="top" align="right" height={22} iconSize={10} wrapperStyle={{ fontSize: '10px' }} />
                    {planVsActual.hasPlannedDates && (
                      <Bar isAnimationActive={false} dataKey="planned" name="Kế hoạch (%)" fill="#cbd5e1" radius={[0, 2, 2, 0]} barSize={8} />
                    )}
                    <Bar isAnimationActive={false} dataKey="actual" name="Thực tế (%)" radius={[0, 3, 3, 0]} barSize={planVsActual.hasPlannedDates ? 8 : 13}>
                      {planVsActual.projectBars.map((entry) => (
                        <Cell key={entry.id} fill={entry.isDelayed ? '#e11d48' : NAVY} />
                      ))}
                      <LabelList
                        dataKey="actual"
                        position="right"
                        formatter={(val: number) => `${val}%`}
                        style={{ fontSize: 10, fill: '#0f172a', fontWeight: 700 }}
                      />
                    </Bar>
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </ExecutivePanel>
        </div>

        {!hideRiskRanking && (
        <div className="lg:col-span-6">
          <ExecutivePanel
            title="2. Xếp hạng rủi ro dự án"
            subtitle="Ưu tiên dự án quá hạn, có vấn đề mở hoặc chậm tiến độ · Bấm để mở"
            isLoading={isLoading}
            error={loadError}
            isEmpty={riskRanking.length === 0}
            emptyText="Chưa có dữ liệu dự án để xếp hạng rủi ro"
            rightSlot={
              <div className="flex items-center gap-2">
                {(() => {
                  const highRiskCount = riskRanking.filter(
                    (r) => (r.overdueTasks ?? 0) >= 3 || r.openIssues >= 3 || r.riskScore >= 10
                  ).length;
                  return (
                    <span
                      className={`text-[10.5px] font-bold tabular-nums ${
                        highRiskCount > 0
                          ? 'text-rose-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {highRiskCount} dự án rủi ro cao
                    </span>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => navigate('/projects?status=active')}
                  className="text-[11px] font-semibold text-[#002060] hover:underline cursor-pointer"
                >
                  Tất cả dự án →
                </button>
              </div>
            }
          >
            <div className="divide-y divide-slate-100 max-h-[220px] overflow-y-auto custom-scrollbar">
              {riskRanking.map((row) => {
                const riskLevel =
                  (row.overdueTasks ?? 0) >= 3 || row.openIssues >= 3 || row.riskScore >= 10
                    ? { label: 'Cao', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
                    : row.riskScore >= 3
                    ? { label: 'Trung bình', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
                    : { label: 'Ổn định', cls: 'bg-slate-50 text-slate-600 border-slate-200' };
                const hasDanger = (row.overdueTasks ?? 0) > 0 || row.openIssues > 0;
                const barWidth = row.progress > 0 ? Math.min(100, row.progress) : 0;
                return (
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
                        className={`h-full ${hasDanger ? 'bg-rose-600' : 'bg-[#002060]'}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 text-[10px] font-semibold tabular-nums">
                    <span className={`px-1.5 py-0.5 rounded border font-bold ${riskLevel.cls}`}>
                      {riskLevel.label}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border ${(row.overdueTasks ?? 0) > 0 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-50 text-slate-500 border-slate-200'}`}>
                      QH: {row.overdueTasks ?? 0}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border ${row.openIssues > 0 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-500 border-slate-200'}`}>
                      VĐ: {row.openIssues}
                    </span>
                  </div>
                </button>
                );
              })}
            </div>
          </ExecutivePanel>
        </div>
        )}
      </div>

      {/* Hàng 2: Tài chính & Lợi nhuận dự án + Cơ cấu chi phí thực tế + Khối lượng công việc */}
      <div className={hideRiskRanking ? 'contents' : 'grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200'}>
        <div className={hideRiskRanking ? 'min-w-0' : 'lg:col-span-5'}>
          <ExecutivePanel
            title="3. Tài chính & Lợi nhuận dự án"
            subtitle="Đồng bộ 100% bảng Tổng hợp Doanh thu & Lợi nhuận · Bấm cột để mở dự án"
            isLoading={isLoading}
            error={loadError}
            isEmpty={!pnlChartState.hasAnyData}
            emptyText="Chưa có dữ liệu doanh thu / chi phí dự án"
            rightSlot={
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setFinanceChartMode('profit')}
                    className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer ${
                      financeChartMode === 'profit'
                        ? 'bg-white text-[#002060] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Lãi / Lỗ
                  </button>
                  <button
                    type="button"
                    onClick={() => setFinanceChartMode('rev_cost')}
                    className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer ${
                      financeChartMode === 'rev_cost'
                        ? 'bg-white text-[#002060] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Thu vs Chi
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    document
                      .getElementById('profit-summary-table')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="text-[11px] font-semibold text-[#002060] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Bảng ↓
                </button>
              </div>
            }
          >
            <div className="space-y-2.5 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border border-slate-200 rounded-none bg-slate-50/40 text-[11px]">
                <div className="min-w-0 px-3 py-1.5">
                  <div className="text-slate-500 text-[10px] font-medium">Doanh thu</div>
                  <div className="font-bold text-blue-700 tabular-nums truncate">
                    {formatCurrency(pnlChartState.totalRev)}
                  </div>
                  <div className="text-[9.5px] text-slate-500 tabular-nums truncate">
                    Đã thu: {formatCurrency(pnlChartState.totalCollected)}
                  </div>
                </div>
                <div className="min-w-0 px-3 py-1.5">
                  <div className="text-slate-500 text-[10px] font-medium truncate">Giá vốn thực tế</div>
                  <div className="font-bold text-rose-600 tabular-nums truncate">
                    {formatCurrency(pnlChartState.totalCost)}
                  </div>
                  <div className="text-[9.5px] text-slate-500 tabular-nums truncate">
                    Tỷ lệ GV:{' '}
                    {pnlChartState.totalRev > 0
                      ? Math.round((pnlChartState.totalCost / pnlChartState.totalRev) * 100)
                      : 0}
                    %
                  </div>
                </div>
                <div className="min-w-0 px-3 py-1.5">
                  <div className="text-slate-500 text-[10px] font-medium">Lợi nhuận ròng</div>
                  <div
                    className={`font-bold tabular-nums truncate ${
                      pnlChartState.totalProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {formatCurrency(pnlChartState.totalProfit)}
                  </div>
                  <div
                    className={`text-[9.5px] font-semibold tabular-nums truncate ${
                      pnlChartState.margin >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    Biên lãi: {pnlChartState.margin.toFixed(1)}%
                  </div>
                </div>
              </div>
              <div className="h-[210px] w-full min-w-0 overflow-hidden">
                <ResponsiveContainer width="100%" height="100%">
                  {financeChartMode === 'profit' ? (
                    <BarChart
                      data={pnlChartState.profitBars}
                      layout="vertical"
                      margin={{ top: 4, right: 44, left: 4, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        tickFormatter={formatCompactMillions}
                        axisLine={false}
                        tickLine={false}
                        padding={{ left: 32, right: 20 }}
                      />
                      <YAxis
                        type="category"
                        dataKey="shortName"
                        width={145}
                        tick={{ fontSize: 10, fill: '#334155' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ReferenceLine x={0} stroke="#64748b" strokeWidth={1.2} />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const row = payload[0]?.payload as ProjectPnLRowLike | undefined;
                          if (!row) return null;
                          const rev = Number(row['Doanh thu'] || 0);
                          const collected = Number(row['Đã thu'] || 0);
                          const cost = Number(row['Giá vốn thực tế'] || 0);
                          const profit = Number(row['Lợi nhuận'] || 0);
                          return (
                            <div className="bg-white border border-slate-200 rounded-none px-2.5 py-2 text-[11px] shadow-sm space-y-0.5 tabular-nums max-w-[260px]">
                              <div className="font-bold text-slate-800 border-b border-slate-100 pb-0.5 mb-1 truncate">
                                {row.fullName || row.name}
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-slate-500">Doanh thu:</span>
                                <b className="text-blue-700">{formatCurrency(rev)}</b>
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-slate-500">Đã thu:</span>
                                <b className="text-slate-700">{formatCurrency(collected)}</b>
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-slate-500">Giá vốn thực tế:</span>
                                <b className="text-rose-600">{formatCurrency(cost)}</b>
                              </div>
                              <div className="flex justify-between gap-4 border-t border-slate-100 pt-0.5">
                                <span className="text-slate-500">Lợi nhuận:</span>
                                <b className={profit >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                                  {profit > 0 ? '+' : ''}
                                  {formatCurrency(profit)}
                                </b>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar
                        isAnimationActive={false}
                        dataKey="Lợi nhuận"
                        barSize={14}
                        radius={[0, 2, 2, 0]}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const row = barData?.payload || barData;
                          if (row?.code || row?.name) {
                            navigate(
                              `/projects/${encodeURIComponent(row.code || row.name)}/cost-plan`
                            );
                          }
                        }}
                      >
                        {pnlChartState.profitBars.map((entry, idx) => (
                          <Cell
                            key={`profit-cell-${entry.code || entry.name}-${idx}`}
                            fill={Number(entry['Lợi nhuận'] || 0) >= 0 ? EMERALD : ROSE}
                          />
                        ))}
                        <LabelList
                          dataKey="Lợi nhuận"
                          content={(props: any) => {
                            const { x, y, width, height, value } = props;
                            const num = Number(value || 0);
                            if (num === 0) return null;
                            const isNeg = num < 0;
                            const lx = isNeg ? Number(x) - 4 : Number(x) + Number(width || 0) + 4;
                            const ly = Number(y) + Number(height || 0) / 2 + 3.5;
                            return (
                              <text
                                x={lx}
                                y={ly}
                                textAnchor={isNeg ? 'end' : 'start'}
                                fill={isNeg ? ROSE : EMERALD}
                                fontSize={9.5}
                                fontWeight={700}
                              >
                                {formatCompactMillions(num)}
                              </text>
                            );
                          }}
                        />
                      </Bar>
                    </BarChart>
                  ) : (
                    <BarChart
                      data={pnlChartState.revCostBars}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        tickFormatter={formatCompactMillions}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="shortName"
                        width={145}
                        tick={{ fontSize: 10, fill: '#334155' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const row = payload[0]?.payload as ProjectPnLRowLike | undefined;
                          if (!row) return null;
                          const rev = Number(row['Doanh thu'] || 0);
                          const collected = Number(row['Đã thu'] || 0);
                          const cost = Number(row['Giá vốn thực tế'] || 0);
                          const profit = Number(row['Lợi nhuận'] || 0);
                          return (
                            <div className="bg-white border border-slate-200 rounded-none px-2.5 py-2 text-[11px] shadow-sm space-y-0.5 tabular-nums max-w-[260px]">
                              <div className="font-bold text-slate-800 border-b border-slate-100 pb-0.5 mb-1 truncate">
                                {row.fullName || row.name}
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-slate-500">Doanh thu:</span>
                                <b className="text-blue-700">{formatCurrency(rev)}</b>
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-slate-500">Đã thu:</span>
                                <b className="text-slate-700">{formatCurrency(collected)}</b>
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-slate-500">Giá vốn thực tế:</span>
                                <b className="text-rose-600">{formatCurrency(cost)}</b>
                              </div>
                              <div className="flex justify-between gap-4 border-t border-slate-100 pt-0.5">
                                <span className="text-slate-500">Lợi nhuận:</span>
                                <b className={profit >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                                  {profit > 0 ? '+' : ''}
                                  {formatCurrency(profit)}
                                </b>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        height={20}
                        iconSize={9}
                        wrapperStyle={{ fontSize: '10px' }}
                      />
                      <Bar
                        isAnimationActive={false}
                        dataKey="Doanh thu"
                        fill="#1d4ed8"
                        radius={[0, 2, 2, 0]}
                        barSize={8}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const row = barData?.payload || barData;
                          if (row?.code || row?.name) {
                            navigate(
                              `/projects/${encodeURIComponent(row.code || row.name)}/cost-plan`
                            );
                          }
                        }}
                      />
                      <Bar
                        isAnimationActive={false}
                        dataKey="Giá vốn thực tế"
                        fill={ROSE}
                        radius={[0, 2, 2, 0]}
                        barSize={8}
                        className="cursor-pointer"
                        onClick={(barData: any) => {
                          const row = barData?.payload || barData;
                          if (row?.code || row?.name) {
                            navigate(
                              `/projects/${encodeURIComponent(row.code || row.name)}/cost-plan`
                            );
                          }
                        }}
                      />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>
          </ExecutivePanel>
        </div>

        <div className={hideRiskRanking ? 'min-w-0' : 'lg:col-span-3'}>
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
            <div className="flex flex-col sm:flex-row items-center gap-3 py-1">
              <div className="relative w-full sm:w-[42%] h-[168px] shrink-0 cursor-pointer" onClick={() => navigate(costPlanBasePath)}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={costStructure.items}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={66}
                      paddingAngle={2}
                      isAnimationActive={false}
                    >
                      {costStructure.items.map((item) => (
                        <Cell key={item.name} fill={item.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: number) => formatCurrency(val)}
                      contentStyle={{ borderRadius: '6px', border: '1px solid #e2e8f0', boxShadow: 'none', fontSize: '11px' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[9.5px] text-slate-400 font-semibold">Tổng chi</span>
                  <span className="text-xs font-extrabold text-[#002060] tabular-nums">
                    {formatCompactMillions(costStructure.total)}
                  </span>
                </div>
              </div>
              <div className="w-full sm:w-[58%] divide-y divide-slate-100">
                {costStructure.items.map((item) => {
                  const pct = Math.round((item.value / Math.max(1, costStructure.total)) * 100);
                  return (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => navigate(`${costPlanBasePath}?tab=${item.tab}`)}
                      className="w-full py-1.5 px-1 hover:bg-slate-50 cursor-pointer text-left space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11.5px] gap-1.5">
                        <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium truncate">
                          <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: item.color }} />
                          {item.name}
                        </span>
                        <span className="font-bold text-slate-800 tabular-nums shrink-0">
                          {formatCurrency(item.value)} <span className="text-[10px] text-slate-500 font-semibold">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: item.color }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </ExecutivePanel>
        </div>

        <div className={hideRiskRanking ? 'min-w-0' : 'lg:col-span-4'}>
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
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-semibold tabular-nums">
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[#002060]">
                  Việc mới: {workloadVolume.totalNew}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                  Hoàn thành: {workloadVolume.totalDone}
                </span>
                <span className={`px-2 py-0.5 rounded-full ${workloadVolume.totalOverdue > 0 ? 'bg-rose-50 text-rose-700 font-bold' : 'bg-slate-100 text-slate-500'}`}>
                  Quá hạn: {workloadVolume.totalOverdue}
                </span>
              </div>
              <div className="h-[192px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={workloadVolume.days}
                    margin={{ top: 16, right: 8, left: -18, bottom: 0 }}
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
                    <Bar isAnimationActive={false} dataKey="Việc mới" fill={NAVY} radius={[2, 2, 0, 0]} maxBarSize={16} className="cursor-pointer">
                      <LabelList dataKey="Việc mới" position="top" formatter={(v: number) => (v > 0 ? v : '')} style={{ fontSize: 9, fill: NAVY, fontWeight: 700 }} />
                    </Bar>
                    <Bar isAnimationActive={false} dataKey="Hoàn thành" fill={EMERALD} radius={[2, 2, 0, 0]} maxBarSize={16} className="cursor-pointer">
                      <LabelList dataKey="Hoàn thành" position="top" formatter={(v: number) => (v > 0 ? v : '')} style={{ fontSize: 9, fill: EMERALD, fontWeight: 700 }} />
                    </Bar>
                    <Bar isAnimationActive={false} dataKey="Quá hạn" fill={ROSE} radius={[2, 2, 0, 0]} maxBarSize={16} className="cursor-pointer">
                      <LabelList dataKey="Quá hạn" position="top" formatter={(v: number) => (v > 0 ? v : '')} style={{ fontSize: 9, fill: ROSE, fontWeight: 700 }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </ExecutivePanel>
        </div>
      </div>
      </div>
    </section>
  );
};
