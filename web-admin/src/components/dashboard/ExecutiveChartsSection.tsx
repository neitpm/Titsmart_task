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
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  AreaChart,
  Area,
  Treemap,
} from 'recharts';
import { isTaskActuallyDone, isTaskSectionHeaderItem } from '../../types';
import type { Task, Issue, ProjectExpense, LaborPayroll } from '../../types';
import { Modal } from '../common/Modal';
import { useUIStore } from '../../services/uiStore';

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
  'DT Dự toán'?: number;
  'Đã thu'?: number;
  'Giá vốn thực tế': number;
  'Lợi nhuận': number;
}

export interface PnLSummaryLike {
  totalRev: number;
  totalEstimatedRev?: number;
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
  visiblePanels?: Array<'PROGRESS' | 'RISK' | 'FINANCE' | 'COST_STRUCTURE' | 'WORKLOAD'>;
  docsCompletionPct?: number;
  materialsInStockPct?: number;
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
    <div className="bg-white border border-slate-300/80 rounded-none flex flex-col min-w-0 h-full overflow-hidden">
      <div className="px-3 py-2 border-b border-slate-200 border-l-4 border-l-[#002060] bg-slate-100/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-extrabold text-slate-900 uppercase tracking-tight truncate">
            {title}
          </div>
          {subtitle && (
            <div className="mt-0.5 text-[11px] text-slate-500 truncate">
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
      <div className="px-3 py-6 text-center text-xs text-slate-500">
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
              className={`text-[11px] font-bold tabular-nums ${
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
                  <div className="mt-0.5 h-1 w-full bg-slate-100 rounded-none overflow-hidden">
                    <div
                      className={`h-full ${hasDanger ? 'bg-rose-600' : 'bg-[#002060]'}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-semibold tabular-nums">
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
  visiblePanels,
  docsCompletionPct = 0,
  materialsInStockPct = 100,
}) => {
  const showPanel = (p: 'PROGRESS' | 'RISK' | 'FINANCE' | 'COST_STRUCTURE' | 'WORKLOAD') =>
    !visiblePanels || visiblePanels.includes(p);
  const isProgressFinancePair = Boolean(
    visiblePanels &&
      visiblePanels.length === 2 &&
      visiblePanels.includes('PROGRESS') &&
      visiblePanels.includes('FINANCE')
  );
  const isCostWorkloadPair = Boolean(
    visiblePanels &&
      visiblePanels.length === 2 &&
      visiblePanels.includes('COST_STRUCTURE') &&
      visiblePanels.includes('WORKLOAD')
  );
  const navigate = useNavigate();
  const appThemeMode = useUIStore((s) => s.appThemeMode);
  const isOpsErp = appThemeMode === 'ops_erp';
  const primaryColor = isOpsErp ? '#932616' : NAVY;
  const secondaryColor = isOpsErp ? '#2D4A6E' : '#0284C7';
  const successColor = isOpsErp ? '#15803D' : EMERALD;
  const warningColor = isOpsErp ? '#B45309' : AMBER;
  const dangerColor = isOpsErp ? '#BA1A1A' : ROSE;
  const [workloadDays, setWorkloadDays] = useState<7 | 14>(14);
  const [financeChartMode, setFinanceChartMode] = useState<'funnel' | 'waterfall' | 'profit'>('funnel');
  const [progressPanelMode, setProgressPanelMode] = useState<'radar' | 'bars'>('radar');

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
    const totalEstimatedRev =
      pnlSummary?.totalEstimatedRev !== undefined
        ? pnlSummary.totalEstimatedRev
        : rows.reduce((s, r) => s + Number(r['DT Dự toán'] ?? r['Doanh thu'] ?? 0), 0);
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
      totalEstimatedRev,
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
    type CostDetailItem = { date: string; projectCode: string; description: string; amount: number; source: string };
    const detailsByCat: Record<string, CostDetailItem[]> = {
      'Vật tư': [],
      'Nhân công': [],
      'Chi phí ngoài': [],
      'Quản lý': [],
    };

    purchasingPlans.forEach((pp) => {
      if (targetCodes.length > 0 && !targetCodes.includes(pp.projectCode)) return;
      const st = String(pp.orderStatus || '').toLowerCase();
      const paid = Number(pp.costPaidAmount || pp.prepayAmount || (st === 'đã thanh toán' ? pp.totalAmount : 0) || 0);
      materialsCost += paid;
      if (paid > 0) {
        detailsByCat['Vật tư'].push({
          date: String((pp as any).orderDate || (pp as any).createdAt || '').slice(0, 10) || '-',
          projectCode: pp.projectCode || '-',
          description: (pp as any).materialName || (pp as any).title || (pp as any).requestCode || 'Đơn mua hàng',
          amount: paid,
          source: 'Thu mua',
        });
      }
    });

    laborPayrolls.forEach((lp) => {
      if (targetCodes.length > 0 && !targetCodes.includes(lp.projectCode)) return;
      const amt = Number(lp.totalAmount || 0);
      laborCost += amt;
      if (amt > 0) {
        detailsByCat['Nhân công'].push({
          date: String((lp as any).date || (lp as any).workDate || (lp as any).createdAt || '').slice(0, 10) || '-',
          projectCode: lp.projectCode || '-',
          description: (lp as any).workerName || (lp as any).employeeName || (lp as any).content || 'Nhân công công nhật',
          amount: amt,
          source: 'Công nhật',
        });
      }
    });

    expenses.forEach((e) => {
      if (targetCodes.length > 0 && !targetCodes.includes(e.projectCode)) return;
      const content = (e.content || '').trim().toLowerCase();
      const desc = (e.description || '').toLowerCase();
      if (content === 'quỹ' || content.includes('chuyển quỹ') || desc.includes('chuyển quỹ')) return;
      const amt = Number(e.totalAmount || 0);
      if (amt <= 0) return;

      const text = `${content} ${desc}`;
      const item: CostDetailItem = {
        date: String(e.date || (e as any).createdAt || '').slice(0, 10) || '-',
        projectCode: e.projectCode || '-',
        description: e.description || e.content || 'Chi phí dự án',
        amount: amt,
        source: 'Sổ chi phí',
      };
      if (text.includes('vật tư') || text.includes('vật liệu') || text.includes('thiết bị')) {
        materialsCost += amt;
        detailsByCat['Vật tư'].push(item);
      } else if (text.includes('nhân công') || text.includes('lương') || text.includes('thợ')) {
        laborCost += amt;
        detailsByCat['Nhân công'].push(item);
      } else if (text.includes('quản lý') || text.includes('văn phòng') || text.includes('hành chính') || text.includes('tiếp khách')) {
        adminCost += amt;
        detailsByCat['Quản lý'].push(item);
      } else {
        externalCost += amt;
        detailsByCat['Chi phí ngoài'].push(item);
      }
    });

    Object.keys(detailsByCat).forEach((k) => {
      detailsByCat[k].sort((a, b) => b.amount - a.amount);
    });

    const items = [
      { name: 'Vật tư', value: materialsCost, color: primaryColor, tab: 'PURCHASING' },
      { name: 'Nhân công', value: laborCost, color: isOpsErp ? '#2D4A6E' : '#0284C7', tab: 'LABOR' },
      { name: 'Chi phí ngoài', value: externalCost, color: warningColor, tab: 'EXPENSE' },
      { name: 'Quản lý', value: adminCost, color: SLATE_LINE, tab: 'EXPENSE' },
    ].filter((d) => d.value > 0);

    const total = items.reduce((s, i) => s + i.value, 0);
    return { items, total, detailsByCat };
  }, [purchasingPlans, laborPayrolls, expenses, targetCodes]);

  const [selectedCostCategory, setSelectedCostCategory] = useState<string | null>(null);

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

  const radarHealthSeries = useMemo(() => {
    const progressScore =
      projects.length > 0
        ? Math.max(0, Math.min(100, Math.round(projects.reduce((s, p) => s + Math.min(100, Math.max(0, p.progress || 0)), 0) / projects.length)))
        : 0;
    const rows = projectPnLData || [];
    const totalRev = pnlSummary?.totalRev ?? rows.reduce((s, r) => s + Number(r['Doanh thu'] || 0), 0);
    const totalCollected =
      pnlSummary?.totalCollected ?? rows.reduce((s, r) => s + Number(r['Đã thu'] || 0), 0);
    const totalCost = pnlSummary?.totalCost ?? rows.reduce((s, r) => s + Number(r['Giá vốn thực tế'] || 0), 0);
    const collectionScore = totalRev > 0 ? Math.max(0, Math.min(100, Math.round((totalCollected / totalRev) * 100))) : 0;
    const costControlScore =
      totalRev > 0
        ? Math.max(0, Math.min(100, Math.round((totalRev / Math.max(totalRev, totalCost)) * 100)))
        : totalCost > 0
        ? 20
        : 100;
    const docsScore = Math.max(0, Math.min(100, Math.round(docsCompletionPct)));
    const stockScore = Math.max(0, Math.min(100, Math.round(materialsInStockPct)));

    return [
      { axis: 'Tiến độ', actual: progressScore, target: 80 },
      { axis: 'Thu tiền CĐT', actual: collectionScore, target: 80 },
      { axis: 'Kiểm soát chi phí', actual: costControlScore, target: 80 },
      { axis: 'Hồ sơ pháp lý', actual: docsScore, target: 80 },
      { axis: 'Kho & Vật tư', actual: stockScore, target: 80 },
    ];
  }, [projects, projectPnLData, pnlSummary, docsCompletionPct, materialsInStockPct]);

  return (
    <section className={hideRiskRanking || visiblePanels ? (isCostWorkloadPair ? 'contents' : 'bg-transparent') : 'bg-white border border-slate-300/80 rounded-none'}>
      <div
        className={
          isProgressFinancePair
            ? 'grid grid-cols-1 xl:grid-cols-12 gap-2 items-stretch'
            : isCostWorkloadPair
            ? 'contents'
            : hideRiskRanking
            ? 'grid grid-cols-1 md:grid-cols-2 gap-2'
            : ''
        }
      >
      {/* Hàng 1: Tiến độ kế hoạch vs thực tế + Xếp hạng rủi ro dự án */}
      <div className={hideRiskRanking || visiblePanels ? 'contents' : 'grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200'}>
        {showPanel('PROGRESS') && (
        <div className={isProgressFinancePair ? 'xl:col-span-6 min-w-0' : hideRiskRanking || visiblePanels ? 'min-w-0' : 'lg:col-span-6'}>
          <ExecutivePanel
            title={progressPanelMode === 'radar' ? '1. Sức khỏe đa chiều' : '1. Tiến độ dự án'}
            isLoading={isLoading}
            error={loadError}
            isEmpty={progressPanelMode === 'bars' && !planVsActual.hasData}
            emptyText="Chưa có dữ liệu dự án để hiển thị tiến độ"
            rightSlot={
              <div className="inline-flex flex-wrap border border-slate-300 bg-slate-100 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setProgressPanelMode('radar')}
                  className={`px-2 py-0.5 font-bold cursor-pointer transition-colors ${
                    progressPanelMode === 'radar'
                      ? 'bg-[#002060] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Radar 5 trục
                </button>
                <button
                  type="button"
                  onClick={() => setProgressPanelMode('bars')}
                  className={`px-2 py-0.5 font-bold cursor-pointer transition-colors ${
                    progressPanelMode === 'bars'
                      ? 'bg-[#002060] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tiến độ dự án
                </button>
              </div>
            }
          >
            {progressPanelMode === 'radar' ? (
              <div className="h-[240px] sm:h-[260px] w-full min-w-0 flex flex-col overflow-hidden">
                <div className="flex-1 min-h-0 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radarHealthSeries} cx="50%" cy="52%" outerRadius="60%">
                      <PolarGrid stroke="#cbd5e1" />
                      <PolarAngleAxis
                        dataKey="axis"
                        tick={{ fontSize: 10, fill: '#1e293b', fontWeight: 600 }}
                      />
                      <PolarRadiusAxis
                        angle={90}
                        domain={[0, 100]}
                        tick={{ fontSize: 9, fill: '#64748b' }}
                        tickCount={5}
                        axisLine={false}
                      />
                      <Tooltip
                        formatter={(val: number, name: string) => [`${val}%`, name]}
                        contentStyle={{ borderRadius: '0px', border: '1px solid #cbd5e1', boxShadow: 'none', fontSize: '11px' }}
                      />
                      <Radar
                        isAnimationActive={false}
                        name="Mục tiêu (80%)"
                        dataKey="target"
                        stroke="#64748b"
                        strokeWidth={1.5}
                        strokeDasharray="4 4"
                        fill="#94a3b8"
                        fillOpacity={0.08}
                      />
                      <Radar
                        isAnimationActive={false}
                        name="Thực tế hiện tại"
                        dataKey="actual"
                        stroke={primaryColor}
                        strokeWidth={2.2}
                        fill={primaryColor}
                        fillOpacity={0.22}
                      />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
                <div className="pt-1 border-t border-slate-100 flex items-center justify-center gap-5 text-[11px] font-semibold text-slate-700 shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 bg-[#002060]/25 border-2 border-[#002060] inline-block" />
                    Thực tế hiện tại
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 border-t-2 border-dashed border-slate-500 inline-block" />
                    Mục tiêu (80%)
                  </span>
                </div>
              </div>
            ) : (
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
                    <Line isAnimationActive={false} type="monotone" dataKey="actual" name="Thực tế (%)" stroke={primaryColor} strokeWidth={2.5} dot={{ r: 3, fill: primaryColor }} />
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
                        <Cell key={entry.id} fill={entry.isDelayed ? '#e11d48' : primaryColor} />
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
            )}
          </ExecutivePanel>
        </div>
        )}

        {!hideRiskRanking && showPanel('RISK') && (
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
                      className={`text-[11px] font-bold tabular-nums ${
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
                    ? { label: 'Cao', textCls: 'text-rose-700', dotCls: 'bg-rose-600' }
                    : row.riskScore >= 3
                    ? { label: 'Trung bình', textCls: 'text-amber-700', dotCls: 'bg-amber-500' }
                    : { label: 'Ổn định', textCls: 'text-slate-600', dotCls: 'bg-slate-400' };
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
                    <div className="mt-0.5 h-1 w-full bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className={`h-full ${hasDanger ? 'bg-rose-600' : 'bg-[#002060]'}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-semibold tabular-nums">
                    <span className={`inline-flex items-center gap-1 font-bold ${riskLevel.textCls}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${riskLevel.dotCls}`} />
                      {riskLevel.label}
                    </span>
                    <span className={(row.overdueTasks ?? 0) > 0 ? 'text-rose-700 font-bold' : 'text-slate-500'}>
                      QH: {row.overdueTasks ?? 0}
                    </span>
                    <span className={row.openIssues > 0 ? 'text-amber-700 font-bold' : 'text-slate-500'}>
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
      <div className={hideRiskRanking || visiblePanels ? 'contents' : 'grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200'}>
        {showPanel('FINANCE') && (
        <div className={isProgressFinancePair ? 'xl:col-span-6 min-w-0' : hideRiskRanking || visiblePanels ? 'min-w-0' : 'lg:col-span-5'}>
          <ExecutivePanel
            title={
              financeChartMode === 'funnel'
                ? '2. Phễu dòng tiền hợp đồng'
                : financeChartMode === 'waterfall'
                ? '2. Thác nước Doanh thu & Lợi nhuận'
                : '2. Lãi / Lỗ theo dự án'
            }
            isLoading={isLoading}
            error={loadError}
            isEmpty={!pnlChartState.hasAnyData && costStructure.total <= 0}
            emptyText="Chưa có dữ liệu tài chính"
            rightSlot={
              <div className="flex items-center gap-2">
                <div className="inline-flex border border-slate-300 bg-slate-100 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setFinanceChartMode('funnel')}
                    className={`px-2 py-0.5 font-bold cursor-pointer transition-colors ${
                      financeChartMode === 'funnel'
                        ? 'bg-[#002060] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Phễu tiền
                  </button>
                  <button
                    type="button"
                    onClick={() => setFinanceChartMode('waterfall')}
                    className={`px-2 py-0.5 font-bold cursor-pointer transition-colors ${
                      financeChartMode === 'waterfall'
                        ? 'bg-[#002060] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Thác nước
                  </button>
                  <button
                    type="button"
                    onClick={() => setFinanceChartMode('profit')}
                    className={`px-2 py-0.5 font-bold cursor-pointer transition-colors ${
                      financeChartMode === 'profit'
                        ? 'bg-[#002060] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Theo dự án
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    document
                      .getElementById('project-health-table')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="text-[11px] font-bold text-[#002060] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Bảng ↓
                </button>
              </div>
            }
          >
            <div className="space-y-2.5 min-w-0">
              <div className="grid grid-cols-3 divide-x divide-slate-200 border border-slate-200 rounded-none bg-slate-50/40 text-[11px]">
                <div className="min-w-0 px-3 py-1.5">
                  <div className="text-slate-500 text-[11px] font-medium">Doanh thu</div>
                  <div className="font-bold text-[#002060] tabular-nums truncate">
                    {formatCurrency(pnlChartState.totalRev)}
                  </div>
                </div>
                <div className="min-w-0 px-3 py-1.5">
                  <div className="text-slate-500 text-[11px] font-medium truncate">Chi phí / GV</div>
                  <div className="font-bold text-rose-600 tabular-nums truncate">
                    {formatCurrency(pnlChartState.totalCost)}
                  </div>
                </div>
                <div className="min-w-0 px-3 py-1.5">
                  <div className="text-slate-500 text-[11px] font-medium">Lợi nhuận</div>
                  <div
                    className={`font-bold tabular-nums truncate ${
                      pnlChartState.totalProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {formatCurrency(pnlChartState.totalProfit)}
                  </div>
                </div>
              </div>
              {financeChartMode === 'funnel' ? (() => {
                const estRev = Math.max(0, pnlChartState.totalEstimatedRev);
                const rev = Math.max(0, pnlChartState.totalRev);
                const collected = Math.max(0, pnlChartState.totalCollected);
                const cost = Math.max(0, pnlChartState.totalCost);
                const netAfterCost = rev - cost;
                const base = Math.max(estRev, rev, cost, 1);
                const steps = [
                  { label: 'DT Dự toán', val: estRev, pct: estRev > 0 ? 100 : 0, color: '#64748b' },
                  { label: 'DT Thực tế', val: rev, pct: estRev > 0 ? Math.round((rev / estRev) * 100) : (rev > 0 ? 100 : 0), color: primaryColor },
                  { label: 'Đã thu CĐT', val: collected, pct: rev > 0 ? Math.round((collected / rev) * 100) : 0, color: '#059669' },
                  { label: 'Tồn sau chi', val: netAfterCost, pct: rev > 0 ? Math.round((netAfterCost / rev) * 100) : 0, color: netAfterCost >= 0 ? '#0284c7' : '#dc2626' },
                ];
                return (
                  <div className="h-[210px] flex flex-col justify-center space-y-3 py-1">
                    {steps.map((st) => {
                      const barW = st.val > 0 ? Math.max(4, Math.min(100, Math.round((st.val / base) * 100))) : 0;
                      return (
                        <div key={st.label} className="space-y-1">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span className="font-semibold text-slate-800">{st.label}</span>
                            <span className="font-bold text-slate-900 tabular-nums">
                              {formatCurrency(st.val)}{' '}
                              <span className="text-[11px] font-semibold text-slate-500">({st.pct}%)</span>
                            </span>
                          </div>
                          <div className="h-3.5 w-full bg-slate-100 border border-slate-200">
                            <div className="h-full" style={{ width: `${barW}%`, backgroundColor: st.color }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })() : financeChartMode === 'waterfall' ? (() => {
                const rev = pnlChartState.totalRev;
                const costItems = costStructure.items;
                let running = rev;
                const wfData: Array<{ name: string; base: number; value: number; raw: number; fill: string }> = [
                  { name: 'Doanh thu', base: 0, value: Math.max(0, rev), raw: rev, fill: primaryColor },
                ];
                costItems.forEach((it) => {
                  const next = running - it.value;
                  wfData.push({
                    name: it.name,
                    base: Math.min(running, next),
                    value: it.value,
                    raw: -it.value,
                    fill: ROSE,
                  });
                  running = next;
                });
                wfData.push({
                  name: 'Lợi nhuận',
                  base: running >= 0 ? 0 : running,
                  value: Math.abs(running),
                  raw: running,
                  fill: running >= 0 ? EMERALD : ROSE,
                });
                return (
                  <div className="h-[210px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={wfData} margin={{ top: 18, right: 8, left: -8, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155', fontWeight: 600 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={formatCompactMillions} axisLine={false} tickLine={false} />
                        <ReferenceLine y={0} stroke="#64748b" />
                        <Tooltip
                          formatter={(_v: any, _n: any, item: any) => [formatCurrency(item?.payload?.raw || 0), item?.payload?.name || '']}
                          contentStyle={{ borderRadius: '0px', border: '1px solid #cbd5e1', boxShadow: 'none', fontSize: '11px' }}
                        />
                        <Bar isAnimationActive={false} dataKey="base" stackId="wf" fill="transparent" />
                        <Bar isAnimationActive={false} dataKey="value" stackId="wf" maxBarSize={36}>
                          {wfData.map((entry) => (
                            <Cell key={entry.name} fill={entry.fill} />
                          ))}
                          <LabelList
                            dataKey="raw"
                            position="top"
                            formatter={(v: number) => formatCompactMillions(v)}
                            style={{ fontSize: 10, fill: '#0f172a', fontWeight: 700 }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                );
              })() : (
              <div className="h-[210px] w-full min-w-0 overflow-hidden">
                <ResponsiveContainer width="100%" height="100%">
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
                </ResponsiveContainer>
              </div>
              )}
            </div>
          </ExecutivePanel>
        </div>
        )}

        {showPanel('COST_STRUCTURE') && (
        <div className={isCostWorkloadPair ? 'xl:col-span-4 min-w-0' : hideRiskRanking || visiblePanels ? 'min-w-0' : 'lg:col-span-3'}>
          <ExecutivePanel
            title="3. Cơ cấu chi phí thực tế"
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
            <div className="space-y-2.5">
              <div className="h-[168px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <Treemap
                    data={costStructure.items.map((item) => ({
                      name: item.name,
                      size: item.value,
                      color: item.color,
                      pct: Math.round((item.value / Math.max(1, costStructure.total)) * 100),
                    }))}
                    dataKey="size"
                    stroke="#ffffff"
                    isAnimationActive={false}
                    content={((props: any) => {
                      const { x, y, width, height, name, pct, size, color } = props;
                      if (!width || !height || width < 4 || height < 4) return <g />;
                      return (
                        <g
                          onClick={() => name && setSelectedCostCategory(String(name))}
                          className="cursor-pointer hover:opacity-90 transition-opacity"
                        >
                          <rect x={x} y={y} width={width} height={height} fill={color || NAVY} stroke="#ffffff" strokeWidth={2} />
                          {width > 64 && height > 38 && (
                            <>
                              <text x={x + 8} y={y + 18} fill="#ffffff" stroke="none" fontSize={11.5} fontWeight={700}>
                                {name} {pct}%
                              </text>
                              {height > 54 && (
                                <text x={x + 8} y={y + 35} fill="#f1f5f9" stroke="none" fontSize={10.5} fontWeight={600}>
                                  {formatCompactMillions(Number(size || 0))}
                                </text>
                              )}
                            </>
                          )}
                        </g>
                      );
                    }) as any}
                  >
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const p = payload[0]?.payload;
                        if (!p) return null;
                        return (
                          <div className="bg-white border border-slate-300 px-2.5 py-1.5 text-[11px] tabular-nums shadow-sm">
                            <div className="font-bold text-slate-900">{p.name} ({p.pct}%)</div>
                            <div className="font-semibold text-[#002060]">{formatCurrency(Number(p.size || 0))}</div>
                          </div>
                        );
                      }}
                    />
                  </Treemap>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1 border-t border-slate-100">
                {costStructure.items.map((item) => {
                  const pct = Math.round((item.value / Math.max(1, costStructure.total)) * 100);
                  return (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => navigate(`${costPlanBasePath}?tab=${item.tab}`)}
                      className="flex items-center justify-between text-[11px] hover:bg-slate-50 py-0.5 cursor-pointer text-left gap-1 min-w-0"
                    >
                      <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium truncate">
                        <span className="w-2.5 h-2.5 shrink-0" style={{ backgroundColor: item.color }} />
                        {item.name}
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums shrink-0">
                        {formatCompactMillions(item.value)} <span className="text-slate-500 font-semibold">({pct}%)</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </ExecutivePanel>
        </div>
        )}

        {showPanel('WORKLOAD') && (
        <div className={isCostWorkloadPair ? 'xl:col-span-4 min-w-0' : hideRiskRanking || visiblePanels ? 'min-w-0' : 'lg:col-span-4'}>
          <ExecutivePanel
            title="4. Khối lượng công việc"
            isLoading={isLoading}
            error={loadError}
            isEmpty={!workloadVolume.hasAny}
            emptyText="Chưa có dữ liệu khối lượng công việc"
            rightSlot={
              <div className="inline-flex border border-slate-300 bg-slate-100 p-0.5 text-[11px]">
                {([7, 14] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setWorkloadDays(d)}
                    className={`px-2 py-0.5 font-bold transition-colors cursor-pointer ${
                      workloadDays === d
                        ? 'bg-[#002060] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {d} ngày
                  </button>
                ))}
              </div>
            }
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-[#002060]">
                  <span className="w-2 h-2 rounded-full bg-[#002060]" />
                  Mới: {workloadVolume.totalNew}
                </span>
                <span className="inline-flex items-center gap-1.5 text-emerald-700">
                  <span className="w-2 h-2 rounded-full bg-emerald-600" />
                  Xong: {workloadVolume.totalDone}
                </span>
                <span className={`inline-flex items-center gap-1.5 ${workloadVolume.totalOverdue > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                  <span className={`w-2 h-2 rounded-full ${workloadVolume.totalOverdue > 0 ? 'bg-rose-600' : 'bg-slate-400'}`} />
                  Quá hạn: {workloadVolume.totalOverdue}
                </span>
              </div>
              <div className="h-[192px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={workloadVolume.days}
                    margin={{ top: 10, right: 8, left: -18, bottom: 0 }}
                    onClick={(state: any) => {
                      const day = state?.activePayload?.[0]?.payload?.dateStr;
                      if (day) navigate(`/task-assignment?tab=project_tasks&day=${day}`);
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{ borderRadius: '0px', border: '1px solid #cbd5e1', boxShadow: 'none', fontSize: '11px' }}
                    />
                    <Legend verticalAlign="top" align="right" height={22} iconSize={9} wrapperStyle={{ fontSize: '10px' }} />
                    <Area isAnimationActive={false} type="monotone" dataKey="Việc mới" stroke={secondaryColor} fill={secondaryColor} fillOpacity={0.1} strokeWidth={2} />
                    <Area isAnimationActive={false} type="monotone" dataKey="Hoàn thành" stroke={successColor} fill={successColor} fillOpacity={0.14} strokeWidth={2} />
                    <Area isAnimationActive={false} type="monotone" dataKey="Quá hạn" stroke={dangerColor} fill={dangerColor} fillOpacity={0.12} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </ExecutivePanel>
        </div>
        )}
      </div>
      </div>

      {/* Modal Drill-down: Top khoản chi theo nhóm cơ cấu chi phí */}
      <Modal
        isOpen={Boolean(selectedCostCategory)}
        onClose={() => setSelectedCostCategory(null)}
        title={`Chi tiết nhóm chi phí: ${selectedCostCategory || ''}`}
        icon="account_balance"
        size="lg"
        mobileSheet
        footer={
          <div className="flex items-center justify-between w-full gap-2">
            <button
              type="button"
              onClick={() => setSelectedCostCategory(null)}
              className="px-3 py-1.5 border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={() => {
                const matchedItem = costStructure.items.find((i) => i.name === selectedCostCategory);
                const tab = matchedItem?.tab || 'EXPENSE';
                setSelectedCostCategory(null);
                navigate(`${costPlanBasePath}?tab=${tab}`);
              }}
              className="px-3 py-1.5 bg-[#002060] text-white text-xs font-bold hover:bg-[#00184a] cursor-pointer"
            >
              Mở trang Chi phí chi tiết →
            </button>
          </div>
        }
      >
        {selectedCostCategory && (() => {
          const rows = costStructure.detailsByCat[selectedCostCategory] || [];
          const catTotal = rows.reduce((s, r) => s + r.amount, 0);
          return (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 text-xs">
                <span className="font-semibold text-slate-600">
                  Hiển thị Top {Math.min(20, rows.length)} / {rows.length} khoản phát sinh lớn nhất
                </span>
                <span className="font-extrabold text-[#002060] tabular-nums">
                  Tổng: {formatCurrency(catTotal)}
                </span>
              </div>
              {rows.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">Không có khoản chi nào</div>
              ) : (
                <div className="border border-slate-200 overflow-x-auto max-h-[380px] overflow-y-auto custom-scrollbar">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 border-b border-slate-200 sticky top-0 text-[11px] uppercase text-slate-600">
                      <tr>
                        <th className="py-2 px-2 font-bold">Ngày</th>
                        <th className="py-2 px-2 font-bold">Dự án</th>
                        <th className="py-2 px-2 font-bold">Nội dung chi</th>
                        <th className="py-2 px-2 font-bold">Nguồn</th>
                        <th className="py-2 px-2 font-bold text-right">Số tiền</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.slice(0, 20).map((r, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="py-1.5 px-2 tabular-nums text-slate-500 whitespace-nowrap">{r.date}</td>
                          <td className="py-1.5 px-2 font-semibold text-slate-700 max-w-[120px] truncate" title={r.projectCode}>{r.projectCode}</td>
                          <td className="py-1.5 px-2 text-slate-800 max-w-[200px] truncate" title={r.description}>{r.description}</td>
                          <td className="py-1.5 px-2 text-slate-500 whitespace-nowrap">{r.source}</td>
                          <td className="py-1.5 px-2 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatCurrency(r.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
    </section>
  );
};
