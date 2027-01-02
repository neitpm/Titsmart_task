import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, hasPermission } from '../services/authStore';
import { CustomSelect } from '../components/common/CustomSelect';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useTableDisplay, TablePaginationFooter } from '../components/common/TablePagination';
import { isUserTaskAssignee, isUserTaskFollower, formatAssigneeDisplayName } from '../utils/taskPermission';
import type { Task } from '../types';

type TimeRangePreset = 'today' | '7d' | '30d' | 'custom';

function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDay(raw?: string): string {
  if (!raw) return '';
  return String(raw).slice(0, 10);
}

function isTaskCompleted(t: Task): boolean {
  return Boolean(t.isDone || t.status === 'Hoàn thành' || Number(t.progress) >= 100);
}

function isTaskOverdue(t: Task, todayStr: string): boolean {
  if (isTaskCompleted(t)) return false;
  const due = parseDay(t.dueDate);
  return Boolean(due && due < todayStr);
}

function isTaskDueToday(t: Task, todayStr: string): boolean {
  if (isTaskCompleted(t)) return false;
  const due = parseDay(t.dueDate);
  return Boolean(due && due === todayStr);
}

const STATUS_BADGE_MAP: Record<string, { textCls: string; dotCls: string }> = {
  'Hoàn thành': { textCls: 'text-emerald-700', dotCls: 'bg-emerald-600' },
  'Đang làm': { textCls: 'text-[#002060]', dotCls: 'bg-[#2563EB]' },
  'Chờ nhận việc': { textCls: 'text-amber-700', dotCls: 'bg-amber-500' },
  'Chờ nghiệm thu': { textCls: 'text-indigo-700', dotCls: 'bg-indigo-600' },
  'Có thắc mắc': { textCls: 'text-rose-700', dotCls: 'bg-rose-600' },
  'Chờ vật tư': { textCls: 'text-orange-700', dotCls: 'bg-orange-500' },
  'Chờ khách hàng': { textCls: 'text-slate-700', dotCls: 'bg-slate-500' },
  'Tạm dừng': { textCls: 'text-slate-500', dotCls: 'bg-slate-400' },
  'Chưa làm': { textCls: 'text-slate-600', dotCls: 'bg-slate-400' },
};

const PRIORITY_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  High: { label: 'Cao', cls: 'text-rose-700 font-semibold' },
  Medium: { label: 'Trung bình', cls: 'text-amber-700 font-semibold' },
  Low: { label: 'Thấp', cls: 'text-slate-500 font-medium' },
};

export const TaskOverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const tasks = useRealtimeStore((s) => s.tasks);
  const projects = useRealtimeStore((s) => s.projects);
  const engineers = useRealtimeStore((s) => s.engineers);
  const isInitialLoading = useRealtimeStore((s) => (s as any).isLoading);
  const loadError = useRealtimeStore((s) => (s as any).error);

  const [timePreset, setTimePreset] = useState<TimeRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [filterProject, setFilterProject] = useState('');
  const [filterAssignee, setFilterAssignee] = useState('');

  const today = useMemo(() => new Date(), []);
  const todayStr = useMemo(() => toDateStr(today), [today]);

  // Role & permission scope
  const isAdminOrDirector = useMemo(() => {
    if (!user) return false;
    return (
      user.role === 'ADMIN' ||
      user.role === 'DIRECTOR' ||
      (user as any).roleLevel === 1 ||
      hasPermission(user, 'VIEW_ALL_TASKS' as any)
    );
  }, [user]);

  const canAssignTasks = useMemo(() => {
    if (!user) return false;
    return isAdminOrDirector || hasPermission(user, 'ASSIGN_TASKS' as any) || user.role === 'MANAGER' || user.role === 'PROJECT_MANAGER';
  }, [user, isAdminOrDirector]);

  const isManagerOrAbove = canAssignTasks;

  // Date range bounds
  const { rangeStart, rangeEnd } = useMemo(() => {
    const end = new Date(today);
    const start = new Date(today);
    if (timePreset === 'today') {
      return { rangeStart: todayStr, rangeEnd: todayStr };
    }
    if (timePreset === '7d') {
      start.setDate(start.getDate() - 6);
      return { rangeStart: toDateStr(start), rangeEnd: toDateStr(end) };
    }
    if (timePreset === '30d') {
      start.setDate(start.getDate() - 29);
      return { rangeStart: toDateStr(start), rangeEnd: toDateStr(end) };
    }
    return { rangeStart: customFrom || '', rangeEnd: customTo || '' };
  }, [timePreset, today, todayStr, customFrom, customTo]);

  // Real non-header tasks scoped strictly by user permissions
  const scopedTasks = useMemo(() => {
    if (!user) return [];
    const uid = user.id;

    return (tasks || []).filter((t) => {
      if (t.isSectionHeader) return false;
      if (isAdminOrDirector) return true;

      const isMine = isUserTaskAssignee(user, t, engineers);
      const isRelated =
        isUserTaskFollower(user, t, engineers) ||
        t.reviewerId === uid ||
        t.assignerId === uid;
      if (isMine || isRelated) return true;

      if (isManagerOrAbove) {
        const proj = projects.find((p) => p.code === t.projectCode);
        if (proj && ((proj as any).managerId === uid || (proj as any).leaderId === uid || (proj as any).createdBy === uid)) {
          return true;
        }
      }
      return false;
    });
  }, [tasks, projects, engineers, user, isAdminOrDirector, isManagerOrAbove]);

  // Scoped projects for dropdown & project progress table
  const scopedProjects = useMemo(() => {
    if (isAdminOrDirector) return projects || [];
    const codes = new Set(scopedTasks.map((t) => t.projectCode).filter(Boolean));
    return (projects || []).filter((p) => codes.has(p.code));
  }, [projects, scopedTasks, isAdminOrDirector]);

  // Apply header filters (project, assignee, time range)
  const filteredTasks = useMemo(() => {
    return scopedTasks.filter((t) => {
      if (filterProject && t.projectCode !== filterProject) return false;
      if (filterAssignee) {
        if (filterAssignee === '__UNASSIGNED__') {
          if (t.assignedEngineerId || t.assignedEngineerName) return false;
        } else if (t.assignedEngineerId !== filterAssignee) {
          return false;
        }
      }
      if (rangeStart || rangeEnd) {
        const refDay = parseDay(t.dueDate) || parseDay(t.startDate) || parseDay(t.createdAt);
        if (refDay) {
          if (rangeStart && refDay < rangeStart) return false;
          if (rangeEnd && refDay > rangeEnd) return false;
        }
      }
      return true;
    });
  }, [scopedTasks, filterProject, filterAssignee, rangeStart, rangeEnd]);

  // B. "Cần xử lý ngay" metrics (computed on scopedTasks + project/assignee filter, without hiding overdue by timePreset)
  const baseTasksForAction = useMemo(() => {
    return scopedTasks.filter((t) => {
      if (filterProject && t.projectCode !== filterProject) return false;
      if (filterAssignee) {
        if (filterAssignee === '__UNASSIGNED__') {
          if (t.assignedEngineerId || t.assignedEngineerName) return false;
        } else if (t.assignedEngineerId !== filterAssignee) {
          return false;
        }
      }
      return true;
    });
  }, [scopedTasks, filterProject, filterAssignee]);

  const actionCounts = useMemo(() => {
    let overdue = 0;
    let dueToday = 0;
    let waitingAccept = 0;
    let waitingReview = 0;
    let hasIssue = 0;
    let unassigned = 0;

    for (const t of baseTasksForAction) {
      if (isTaskCompleted(t)) continue;
      if (isTaskOverdue(t, todayStr)) overdue += 1;
      if (isTaskDueToday(t, todayStr)) dueToday += 1;
      if (t.status === 'Chờ nhận việc') waitingAccept += 1;
      if (t.status === 'Chờ nghiệm thu' || t.constrStatus === 'Chờ nghiệm thu') waitingReview += 1;
      if (t.status === 'Có thắc mắc' || (t.issue && t.issue.trim() && t.issueStatus !== 'Đã giải quyết')) hasIssue += 1;
      if (!t.assignedEngineerId && !t.assignedEngineerName) unassigned += 1;
    }

    return { overdue, dueToday, waitingAccept, waitingReview, hasIssue, unassigned };
  }, [baseTasksForAction, todayStr]);

  // C. "Việc cần tôi xử lý"
  const myActionTasks = useMemo(() => {
    if (!user) return [];

    const mine = scopedTasks.filter((t) => {
      if (isTaskCompleted(t)) return false;
      if (filterProject && t.projectCode !== filterProject) return false;
      return isUserTaskAssignee(user, t, engineers);
    });

    const rank = (t: Task) => {
      if (t.status === 'Chờ nhận việc') return 1;
      if (t.status === 'Có thắc mắc' || (t.issue && t.issueStatus !== 'Đã giải quyết')) return 2;
      if (isTaskDueToday(t, todayStr)) return 3;
      if (isTaskOverdue(t, todayStr)) return 4;
      if (t.priority === 'High') return 5;
      return 6;
    };

    return mine.sort((a, b) => rank(a) - rank(b)).slice(0, 8);
  }, [scopedTasks, user, filterProject, todayStr]);

  // D. "Tiến độ theo dự án"
  const projectProgressRows = useMemo(() => {
    return scopedProjects
      .filter((p) => !filterProject || p.code === filterProject)
      .map((p) => {
        const pTasks = baseTasksForAction.filter((t) => t.projectCode === p.code);
        const total = pTasks.length;
        const done = pTasks.filter(isTaskCompleted).length;
        const inProgress = pTasks.filter((t) => !isTaskCompleted(t) && t.status === 'Đang làm').length;
        const overdue = pTasks.filter((t) => isTaskOverdue(t, todayStr)).length;
        const waitingReview = pTasks.filter((t) => !isTaskCompleted(t) && (t.status === 'Chờ nghiệm thu' || t.constrStatus === 'Chờ nghiệm thu')).length;
        const avgProgress = total > 0
          ? Math.round(
              pTasks.reduce((s, t) => {
                const raw = Number(t.progress ?? 0);
                const pct = isTaskCompleted(t) ? 100 : (raw > 0 && raw <= 1 ? raw * 100 : raw);
                return s + pct;
              }, 0) / total
            )
          : 0;
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          total,
          inProgress,
          overdue,
          waitingReview,
          done,
          progress: avgProgress,
        };
      })
      .filter((r) => r.total > 0)
      .sort((a, b) => b.overdue - a.overdue || b.total - a.total);
  }, [scopedProjects, baseTasksForAction, filterProject, todayStr]);

  const myActionPagination = useTableDisplay(myActionTasks, `${filterProject}|${filterAssignee}|${timePreset}`, 'task-overview-my-action');
  const projectProgressPagination = useTableDisplay(projectProgressRows, `${filterProject}|${filterAssignee}|${timePreset}`, 'task-overview-project-progress');

  // E. "Kế hoạch 7 ngày tới"
  const next7DaysPlan = useMemo(() => {
    const days: { dateStr: string; label: string; items: Task[] }[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() + i);
      const ds = toDateStr(d);
      const weekday = i === 0 ? 'Hôm nay' : i === 1 ? 'Ngày mai' : d.toLocaleDateString('vi-VN', { weekday: 'short' });
      const dateLabel = d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
      const items = baseTasksForAction.filter((t) => {
        if (isTaskCompleted(t)) return false;
        const due = parseDay(t.dueDate);
        const start = parseDay(t.startDate);
        return due === ds || (!due && start === ds);
      });
      if (items.length > 0) {
        days.push({ dateStr: ds, label: `${weekday} (${dateLabel})`, items });
      }
    }
    return days;
  }, [baseTasksForAction, today]);

  // F. "Rủi ro và phụ thuộc"
  const risks = useMemo(() => {
    const missingTechOrMaterial = baseTasksForAction.filter(
      (t) => !isTaskCompleted(t) && (t.techSpecStatus === 'Chưa đáp ứng' || t.status === 'Chờ vật tư')
    );
    const issueTasks = baseTasksForAction.filter(
      (t) => !isTaskCompleted(t) && (t.status === 'Có thắc mắc' || (t.issue && t.issue.trim() && t.issueStatus !== 'Đã giải quyết'))
    );
    const overdueUnassigned = baseTasksForAction.filter(
      (t) => isTaskOverdue(t, todayStr) && !t.assignedEngineerId && !t.assignedEngineerName
    );
    const delayedByOrder = baseTasksForAction.filter(
      (t) => !isTaskCompleted(t) && ['Chưa đặt hàng', 'Đang đặt hàng', 'Không có hàng'].includes(t.purchaseStatus || '')
    );

    const groups = [
      { key: 'tech_mat', title: 'Chưa đủ điều kiện vật tư / kỹ thuật', items: missingTechOrMaterial, link: isManagerOrAbove ? '/task-assignment?tab=project_tasks' : '/my-tasks?status=Chờ vật tư' },
      { key: 'issue', title: 'Công việc có thắc mắc / vướng mắc', items: issueTasks, link: isManagerOrAbove ? '/task-assignment?tab=project_tasks' : '/my-tasks?status=Có thắc mắc' },
      ...(isManagerOrAbove ? [{ key: 'overdue_unassigned', title: 'Quá hạn chưa có người nhận', items: overdueUnassigned, link: '/task-assignment?tab=unassigned' }] : []),
      { key: 'order_delay', title: 'Chậm do đặt hàng / chưa có hàng', items: delayedByOrder, link: '/purchasing' },
    ].filter((g) => g.items.length > 0);

    return groups;
  }, [baseTasksForAction, todayStr, isManagerOrAbove]);

  // 5. Chart vs Status Distribution Bar
  const trend14Days = useMemo(() => {
    const days: { dateStr: string; short: string; created: number; completed: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const ds = toDateStr(d);
      days.push({
        dateStr: ds,
        short: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`,
        created: 0,
        completed: 0,
      });
    }
    const dayMap = new Map(days.map((d) => [d.dateStr, d]));
    let meaningfulPoints = 0;

    for (const t of baseTasksForAction) {
      const cDay = parseDay(t.createdAt);
      if (cDay && dayMap.has(cDay)) {
        dayMap.get(cDay)!.created += 1;
        meaningfulPoints += 1;
      }
      const doneDay = parseDay(t.completedAt) || (isTaskCompleted(t) ? parseDay(t.updatedAt) : '');
      if (doneDay && dayMap.has(doneDay)) {
        dayMap.get(doneDay)!.completed += 1;
        meaningfulPoints += 1;
      }
    }

    return { days, hasMeaningfulData: meaningfulPoints >= 3 };
  }, [baseTasksForAction, today]);

  const statusDistribution = useMemo(() => {
    const total = filteredTasks.length;
    const counts = {
      done: filteredTasks.filter(isTaskCompleted).length,
      inProgress: filteredTasks.filter((t) => !isTaskCompleted(t) && t.status === 'Đang làm').length,
      waiting: filteredTasks.filter((t) => !isTaskCompleted(t) && ['Chờ nhận việc', 'Chờ nghiệm thu', 'Chờ vật tư', 'Chờ khách hàng'].includes(t.status)).length,
      blocked: filteredTasks.filter((t) => !isTaskCompleted(t) && (t.status === 'Có thắc mắc' || t.status === 'Tạm dừng')).length,
      todo: 0,
    };
    counts.todo = Math.max(0, total - counts.done - counts.inProgress - counts.waiting - counts.blocked);
    return { total, ...counts };
  }, [filteredTasks]);

  const openTaskFilter = (path: string) => {
    navigate(path);
  };

  if (loadError) {
    return (
      <div className="p-6">
        <div className="bg-white border border-rose-200 rounded-lg p-6 text-center space-y-2">
          <span className="material-symbols-outlined text-rose-600 text-2xl">error_outline</span>
          <div className="text-sm font-bold text-slate-800">Không thể tải dữ liệu công việc</div>
          <div className="text-xs text-slate-500">{String(loadError)}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 h-full w-full max-w-full min-w-0 bg-slate-50 overflow-x-hidden select-none">
      {/* A. Thanh đầu trang */}
      <header className="border-b border-slate-200 bg-white shadow-xs px-3 md:pr-20 min-h-[44px] md:min-h-[48px] py-1 md:py-0 flex flex-wrap justify-between items-center gap-2 relative z-50 shrink-0 no-drag-region electron-no-drag" style={{ WebkitAppRegion: 'no-drag' } as any}>
        <div className="flex items-center gap-1.5 shrink-0 min-w-0">
          <MobileMenuTrigger />
          <span className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 shrink-0">
            Công việc
          </span>
          <span className="hidden md:inline material-symbols-outlined text-slate-500 text-[13px] shrink-0 select-none">
            arrow_forward_ios
          </span>
          <h1 className="hidden md:inline text-sm md:text-base font-bold text-slate-700 shrink-0">
            Tổng quan
          </h1>
        </div>

        {/* Desktop Filter Toolbar */}
        <div className="hidden md:flex flex-wrap items-center gap-1.5 ml-auto min-w-0 max-w-full">
          {/* Bộ lọc thời gian */}
          <div className="inline-flex items-center border-b border-slate-200 text-xs overflow-x-auto no-scrollbar">
            {([
              { id: 'today', label: 'Hôm nay' },
              { id: '7d', label: '7 ngày' },
              { id: '30d', label: '30 ngày' },
              { id: 'custom', label: 'Tùy chọn' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTimePreset(opt.id)}
                className={`ui-tab-btn h-8 px-3 -mb-px transition-colors ${
                  timePreset === opt.id
                    ? 'border-[#002060] text-[#002060] font-bold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {timePreset === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs">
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

          {/* Bộ lọc dự án */}
          <CustomSelect
            variant="toolbar"
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            searchable
            className="max-w-[160px]"
          >
            <option value="">Tất cả dự án</option>
            {scopedProjects.map((p) => (
              <option key={p.id} value={p.code}>
                {p.name}
              </option>
            ))}
          </CustomSelect>

          {/* Bộ lọc người phụ trách (Quản lý/Admin) */}
          {isManagerOrAbove && (
            <CustomSelect
              variant="toolbar"
              value={filterAssignee}
              onChange={(e) => setFilterAssignee(e.target.value)}
              searchable
              className="max-w-[155px]"
            >
              <option value="">Tất cả nhân sự</option>
              <option value="__UNASSIGNED__">Chưa phân công</option>
              {(engineers || []).map((eng: any) => (
                <option key={eng.id} value={eng.id}>
                  {eng.name || eng.fullName}
                </option>
              ))}
            </CustomSelect>
          )}

          {canAssignTasks && (
            <button
              type="button"
              onClick={() => navigate('/task-assignment?tab=project_tasks')}
              className="ui-btn-toolbar rounded-md bg-[#002060] hover:bg-[#00184a] text-white font-bold cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">assignment_add</span>
              <span>Giao việc</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Filter Toolbar (Zero-Margin Flat) */}
      <div className="md:hidden w-full bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-2 shrink-0 relative z-10">
        <CustomSelect
          variant="toolbar"
          value={timePreset}
          onChange={(e) => setTimePreset(e.target.value as any)}
          className="flex-1"
        >
          <option value="today">Hôm nay</option>
          <option value="7d">7 ngày qua</option>
          <option value="30d">30 ngày qua</option>
        </CustomSelect>

        <CustomSelect
          variant="toolbar"
          value={filterProject}
          onChange={(e) => setFilterProject(e.target.value)}
          searchable
          className="flex-1"
        >
          <option value="">Tất cả dự án</option>
          {scopedProjects.map((p) => (
            <option key={p.id} value={p.code}>
              {p.name}
            </option>
          ))}
        </CustomSelect>
      </div>

      <div className="flex-1 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden p-[2px] space-y-0 divide-y divide-slate-200 bg-white custom-scrollbar pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-0">
        {isInitialLoading && scopedTasks.length === 0 ? (
          <div className="bg-white p-4 text-center space-y-2">
            <div /* allow-badge-border */ className="w-6 h-6 mx-auto border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
            <div className="text-xs text-slate-500">Đang tải dữ liệu công việc...</div>
          </div>
        ) : (
          <>
            {/* B. Cần xử lý ngay */}
            <section className="bg-white w-full max-w-full min-w-0 overflow-x-hidden">
              <div className="px-3.5 py-2 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Cần xử lý ngay
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-0 divide-x divide-y lg:divide-y-0 divide-slate-200">
                {[
                  {
                    label: 'Quá hạn',
                    count: actionCounts.overdue,
                    tone: actionCounts.overdue > 0 ? 'text-rose-700 bg-rose-50/40' : 'text-slate-700 bg-white',
                    path: isManagerOrAbove ? '/task-assignment?tab=project_tasks&status=overdue' : '/my-tasks?scope=assigned&tab=overdue',
                  },
                  {
                    label: 'Đến hạn hôm nay',
                    count: actionCounts.dueToday,
                    tone: actionCounts.dueToday > 0 ? 'text-amber-700 bg-amber-50/40' : 'text-slate-700 bg-white',
                    path: isManagerOrAbove ? '/task-assignment?tab=project_tasks' : '/my-tasks?scope=assigned',
                  },
                  {
                    label: 'Chờ nhận việc',
                    count: actionCounts.waitingAccept,
                    tone: actionCounts.waitingAccept > 0 ? 'text-amber-700 bg-amber-50/40' : 'text-slate-700 bg-white',
                    path: '/my-tasks?scope=assigned',
                  },
                  {
                    label: 'Chờ nghiệm thu',
                    count: actionCounts.waitingReview,
                    tone: actionCounts.waitingReview > 0 ? 'text-[#002060] bg-blue-50/40' : 'text-slate-700 bg-white',
                    path: isManagerOrAbove ? '/task-assignment?tab=project_tasks' : '/my-tasks?scope=following',
                  },
                  {
                    label: 'Có thắc mắc / vướng',
                    count: actionCounts.hasIssue,
                    tone: actionCounts.hasIssue > 0 ? 'text-rose-700 bg-rose-50/40' : 'text-slate-700 bg-white',
                    path: isManagerOrAbove ? '/task-assignment?tab=project_tasks' : '/my-tasks?scope=assigned',
                  },
                  ...(isManagerOrAbove
                    ? [
                        {
                          label: 'Chưa phân công',
                          count: actionCounts.unassigned,
                          tone: actionCounts.unassigned > 0 ? 'text-[#002060] bg-blue-50/40' : 'text-slate-700 bg-white',
                          path: '/task-assignment?tab=unassigned',
                        },
                      ]
                    : []),
                ].map((m) => (
                  <button
                    key={m.label}
                    type="button"
                    onClick={() => openTaskFilter(m.path)}
                    className={`text-left px-3 py-2 transition-colors hover:bg-slate-50 cursor-pointer ${m.tone}`}
                  >
                    <div className="text-[11px] font-semibold opacity-80 truncate">{m.label}</div>
                    <div className="text-lg font-bold tabular-nums leading-tight">{m.count}</div>
                  </button>
                ))}
              </div>
            </section>

            {/* C & E: Việc cần tôi xử lý + Kế hoạch 7 ngày tới */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 w-full min-w-0 max-w-full overflow-x-hidden">
              {/* C. Việc cần tôi xử lý */}
              <section className="lg:col-span-7 bg-white flex flex-col w-full min-w-0 max-w-full overflow-x-hidden">
                <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                    Việc cần tôi xử lý ({myActionTasks.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigate('/my-tasks?scope=assigned')}
                    className="text-xs font-semibold text-[#002060] hover:underline cursor-pointer"
                  >
                    Xem tất cả →
                  </button>
                </div>
                {myActionTasks.length === 0 ? (
                  <div className="p-3 text-center text-xs text-slate-500">Chưa có dữ liệu phù hợp</div>
                ) : (
                  <>
                  {/* Mobile Flat List */}
                  <div className="md:hidden divide-y divide-slate-200">
                    {myActionTasks.map((t) => {
                      const due = parseDay(t.dueDate);
                      const overdue = isTaskOverdue(t, todayStr);
                      const stStyle = STATUS_BADGE_MAP[t.status] || { textCls: 'text-slate-600', dotCls: 'bg-slate-400' };
                      const isDirect = t.sectionName === 'Giao việc trực tiếp' || t.projectCode === 'COMPANY' || t.code?.startsWith('TASK-DIRECT');
                      return (
                        <div
                          key={t.id}
                          onClick={() => navigate(`/my-tasks?scope=assigned&taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}&category=${isDirect ? 'direct' : 'project'}`)}
                          className="px-3 py-2.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 flex-1 pr-2">
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-sans tabular-nums min-w-0 truncate">
                              <span className="font-bold text-[#002060] truncate">{t.projectName || t.projectCode || 'PROJ'}</span>
                              {due && (
                                <>
                                  <span className="shrink-0">•</span>
                                  <span className={`shrink-0 ${overdue ? 'text-rose-600 font-bold' : ''}`}>Hạn: {new Date(due).toLocaleDateString('vi-VN')}</span>
                                </>
                              )}
                            </div>
                            <div className="text-xs font-bold text-slate-900 truncate leading-snug mt-0.5">{t.name}</div>
                          </div>

                          <span className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 ${stStyle.textCls}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${stStyle.dotCls}`} />
                            {t.status}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Table */}
                  <div onScroll={myActionPagination.handleScroll} className="hidden md:block overflow-x-auto overflow-y-auto max-h-[380px]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3">Công việc</th>
                          <th className="py-2 px-2.5">Dự án</th>
                          <th className="py-2 px-2.5 whitespace-nowrap">Hạn</th>
                          <th className="py-2 px-2 text-center whitespace-nowrap">Ưu tiên</th>
                          <th className="py-2 px-2.5 text-center whitespace-nowrap">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {myActionPagination.displayedItems.map((t) => {
                          const due = parseDay(t.dueDate);
                          const overdue = isTaskOverdue(t, todayStr);
                          const prio = PRIORITY_BADGE_MAP[t.priority || 'Medium'] || PRIORITY_BADGE_MAP.Medium;
                          const stStyle = STATUS_BADGE_MAP[t.status] || { textCls: 'text-slate-600', dotCls: 'bg-slate-400' };
                          const isDirect = t.sectionName === 'Giao việc trực tiếp' || t.projectCode === 'COMPANY' || t.code?.startsWith('TASK-DIRECT');
                          return (
                            <tr
                              key={t.id}
                              onClick={() => navigate(`/my-tasks?scope=assigned&taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}&category=${isDirect ? 'direct' : 'project'}`)}
                              className="hover:bg-slate-50 cursor-pointer"
                            >
                              <td className="py-1.5 px-3 font-semibold text-slate-800 max-w-[240px] truncate" title={t.name}>
                                {t.name}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-600 max-w-[160px] truncate" title={t.projectName || t.projectCode}>
                                {t.projectName || t.projectCode || '-'}
                              </td>
                              <td className={`py-1.5 px-2.5 whitespace-nowrap tabular-nums ${overdue ? 'text-rose-600 font-bold' : 'text-slate-600'}`}>
                                {due ? new Date(due).toLocaleDateString('vi-VN') : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                <span className={`text-xs ${prio.cls}`}>
                                  {prio.label}
                                </span>
                              </td>
                              <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${stStyle.textCls}`}>
                                  <span className={`w-1.5 h-1.5 rounded-full ${stStyle.dotCls}`} />
                                  {t.status}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="hidden md:block">
                    <TablePaginationFooter pagination={myActionPagination} unitLabel="việc" />
                  </div>
                  </>
                )}
              </section>

              {/* E. Kế hoạch 7 ngày tới */}
              <section className="lg:col-span-5 bg-white flex flex-col w-full min-w-0 max-w-full overflow-x-hidden">
                <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                    Kế hoạch 7 ngày tới
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigate('/work-plan')}
                    className="text-xs font-semibold text-[#002060] hover:underline cursor-pointer"
                  >
                    Mở tab Kế hoạch →
                  </button>
                </div>
                {next7DaysPlan.length === 0 ? (
                  <div className="p-3 text-center text-xs text-slate-500">Chưa có dữ liệu phù hợp</div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto custom-scrollbar">
                    {next7DaysPlan.map((day) => (
                      <div key={day.dateStr} className="px-3 py-2 space-y-1.5">
                        <div className="text-[11px] font-bold text-[#002060] flex items-center justify-between">
                          <span>{day.label}</span>
                          <span className="text-slate-500 font-semibold">{day.items.length} việc</span>
                        </div>
                        <div className="space-y-1">
                          {day.items.slice(0, 4).map((t) => (
                            <div
                              key={t.id}
                              onClick={() => navigate('/work-plan')}
                              className="flex items-center justify-between gap-2 text-xs py-1 px-2 rounded bg-slate-50 hover:bg-blue-50/50 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-800 truncate">{t.name}</div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {t.projectName || t.projectCode} · {formatAssigneeDisplayName(t.assignedEngineerName, 'Chưa phân công')}
                                </div>
                              </div>
                              {t.priority === 'High' && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 shrink-0">
                                  <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                                  Ưu tiên
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* D. Tiến độ theo dự án */}
            <section className="bg-white w-full max-w-full min-w-0 overflow-x-hidden">
              <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                  Tiến độ theo dự án ({projectProgressRows.length})
                </h2>
              </div>
              {projectProgressRows.length === 0 ? (
                <div className="p-3 text-center text-xs text-slate-500">Chưa có dữ liệu phù hợp</div>
              ) : (
                <>
                {/* Mobile Flat List View */}
                <div className="md:hidden divide-y divide-slate-200">
                  {projectProgressRows.map((row) => (
                    <div
                      key={row.id || row.code}
                      onClick={() => navigate(`/projects/${row.id}/tasks`)}
                      className="px-3 py-2.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${
                          row.progress === 100 ? 'bg-[#059669]' : row.progress > 0 ? 'bg-[#002060]' : 'bg-[#DC2626]'
                        }`} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-slate-900 truncate">{row.name}</div>
                          <div className="text-[11px] text-slate-500 font-sans tabular-nums mt-0.5">
                            <span className="font-bold text-slate-700">{row.total}</span> việc · <span className="text-[#002060] font-bold">{row.inProgress}</span> đang làm · <span className="text-emerald-700 font-bold">{row.done}</span> xong
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div /* allow-badge-border */ className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                          <div className="h-full bg-[#002060] rounded-full transition-all" style={{ width: `${row.progress}%` }} />
                        </div>
                        <span className="text-xs font-bold tabular-nums text-slate-900 w-9 text-right">{row.progress}%</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div onScroll={projectProgressPagination.handleScroll} className="hidden md:block w-full max-w-full min-w-0 overflow-x-auto overflow-y-auto max-h-[380px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Dự án</th>
                        <th className="py-2 px-2 text-right">Tổng việc</th>
                        <th className="py-2 px-2 text-right">Đang làm</th>
                        <th className="py-2 px-2 text-right">Quá hạn</th>
                        <th className="py-2 px-2 text-right">Chờ nghiệm thu</th>
                        <th className="py-2 px-2 text-right">Hoàn thành</th>
                        <th className="py-2 px-2.5 w-36">Tiến độ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {projectProgressPagination.displayedItems.map((row) => (
                        <tr
                          key={row.id || row.code}
                          onClick={() => navigate(`/projects/${row.id}/tasks`)}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-1.5 px-3 font-semibold text-slate-800">{row.name}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums font-semibold">{row.total}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-[#002060]">{row.inProgress}</td>
                          <td className={`py-1.5 px-2 text-right tabular-nums font-bold ${row.overdue > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                            {row.overdue}
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-indigo-700">{row.waitingReview}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-emerald-700 font-semibold">{row.done}</td>
                          <td className="py-1.5 px-2.5">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1 bg-slate-100 rounded-full overflow-hidden">
                                <div className="h-full bg-[#002060]" style={{ width: `${row.progress}%` }} />
                              </div>
                              <span className="text-[11px] font-bold text-slate-700 tabular-nums w-8 text-right">
                                {row.progress}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="hidden md:block">
                  <TablePaginationFooter pagination={projectProgressPagination} unitLabel="dự án" />
                </div>
                </>
              )}
            </section>

            {/* 5. Xu hướng 14 ngày (chỉ vẽ khi có dữ liệu thực) hoặc Thanh phân bố trạng thái */}
            <section className="bg-white w-full max-w-full min-w-0 overflow-x-hidden p-3">
              {trend14Days.hasMeaningfulData ? (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                      Việc phát sinh và hoàn thành trong 14 ngày
                    </h2>
                    <div className="flex items-center gap-3 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-0.5 bg-[#002060] inline-block" /> Phát sinh
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-0.5 bg-emerald-600 inline-block" /> Hoàn thành
                      </span>
                    </div>
                  </div>
                  {(() => {
                    const maxVal = Math.max(1, ...trend14Days.days.map((d) => Math.max(d.created, d.completed)));
                    const w = 640;
                    const h = 110;
                    const pad = 24;
                    const stepX = (w - pad * 2) / Math.max(1, trend14Days.days.length - 1);
                    const toPts = (key: 'created' | 'completed') =>
                      trend14Days.days
                        .map((d, idx) => `${pad + idx * stepX},${h - pad - (d[key] / maxVal) * (h - pad * 2)}`)
                        .join(' ');
                    return (
                      <div className="w-full max-w-full min-w-0 overflow-x-auto custom-scrollbar">
                        <svg viewBox={`0 0 ${w} ${h + 20}`} className="w-full h-32 min-w-[540px]">
                          <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="#e2e8f0" strokeWidth="1" />
                          <polyline fill="none" stroke="#002060" strokeWidth="2" points={toPts('created')} />
                          <polyline fill="none" stroke="#059669" strokeWidth="2" points={toPts('completed')} />
                          {trend14Days.days.map((d, idx) =>
                            idx % 2 === 0 || idx === trend14Days.days.length - 1 ? (
                              <text key={d.dateStr} x={pad + idx * stepX} y={h + 4} textAnchor="middle" fontSize="9" fill="#64748b">
                                {d.short}
                              </text>
                            ) : null
                          )}
                        </svg>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                      Phân bố trạng thái công việc ({statusDistribution.total})
                    </h2>
                  </div>
                  {statusDistribution.total === 0 ? (
                    <div className="text-xs text-slate-500 py-2">Chưa có dữ liệu phù hợp</div>
                  ) : (
                    <div className="space-y-2">
                      <div className="h-2.5 w-full bg-slate-100 rounded overflow-hidden flex">
                        <div className="bg-emerald-600" style={{ width: `${(statusDistribution.done / statusDistribution.total) * 100}%` }} />
                        <div className="bg-[#002060]" style={{ width: `${(statusDistribution.inProgress / statusDistribution.total) * 100}%` }} />
                        <div className="bg-amber-500" style={{ width: `${(statusDistribution.waiting / statusDistribution.total) * 100}%` }} />
                        <div className="bg-rose-500" style={{ width: `${(statusDistribution.blocked / statusDistribution.total) * 100}%` }} />
                        <div className="bg-slate-300" style={{ width: `${(statusDistribution.todo / statusDistribution.total) * 100}%` }} />
                      </div>
                      <div className="flex flex-wrap gap-2.5 text-[11px] text-slate-600">
                        <span>Hoàn thành: <b>{statusDistribution.done}</b></span>
                        <span>Đang làm: <b>{statusDistribution.inProgress}</b></span>
                        <span>Chờ xử lý: <b>{statusDistribution.waiting}</b></span>
                        <span>Vướng / Tạm dừng: <b>{statusDistribution.blocked}</b></span>
                        <span>Chưa làm: <b>{statusDistribution.todo}</b></span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* F. Rủi ro và phụ thuộc (chỉ hiển thị nếu có dữ liệu thực) */}
            {risks.length > 0 && (
              <section className="bg-white w-full max-w-full min-w-0 overflow-x-hidden p-3">
                <h2 className="text-xs font-bold text-rose-700 uppercase tracking-wider mb-2.5">
                  Rủi ro và phụ thuộc
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-[2px]">
                  {risks.map((g) => (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => navigate(g.link)}
                      className="text-left p-2.5 rounded border border-slate-200 hover:border-[#002060] bg-slate-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                        <span>{g.title}</span>
                        <span className="inline-flex items-center gap-1.5 font-sans tabular-nums font-bold text-rose-700 text-xs shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                          {g.items.length}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500 truncate">
                        {g.items.slice(0, 2).map((x) => x.name).join(' · ')}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default TaskOverviewPage;
