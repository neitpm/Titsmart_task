import { supabase } from '../lib/supabase';
import { getFundStatusMeta } from './fundRequestService';
import type { Project, Task, ProjectExpense, InventoryTransaction } from '../types';

export type PersonnelProfileTabKey =
  | 'overview'
  | 'attendance_payroll'
  | 'projects_plan'
  | 'tasks_issues'
  | 'field_logs'
  | 'funds'
  | 'materials'
  | 'profile_bank'
  | 'permissions';

export interface EmployeeIdentity {
  id: string;
  username?: string;
  code?: string;
  name?: string;
  companyId?: string;
}

export interface PersonnelProjectRow {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  progress: number;
  openTasks: number;
  overdueTasks: number;
  joinedAt?: string;
  raw: Project;
}

export interface PersonnelTaskRow {
  id: string;
  title: string;
  projectCode: string;
  projectName: string;
  priority: string;
  dueDate?: string;
  progress: number;
  status: string;
  updatedAt?: string;
  createdAt?: string;
  completedAt?: string;
  isOverdue: boolean;
  raw: Task;
}

export interface PersonnelFundRow {
  id: string;
  date: string;
  projectCode: string;
  projectName: string;
  type: 'FUND_REQUEST' | 'EXPENSE';
  typeLabel: string;
  amount: number;
  hasVoucher: boolean;
  status: string;
  statusLabel: string;
  isOverdueOrMissingDoc: boolean;
  raw: any;
}

export interface PersonnelMaterialRow {
  id: string;
  code: string;
  name: string;
  category: string;
  specOrSerial: string;
  location: string;
  quantity: number;
  unit: string;
  handedOverAt?: string;
  condition: string;
  dueDate?: string;
  isAsset: boolean;
  isAbnormalOrUnconfirmed: boolean;
  history: Array<{ date: string; action: string; quantity: number; note?: string }>;
  raw: any;
}

export interface PersonnelPlanRow {
  id: string;
  title: string;
  projectCode: string;
  projectName: string;
  startDate?: string;
  dueDate?: string;
  status: string;
  isOverdue: boolean;
  isDueSoon: boolean;
  source: 'TASK' | 'PROJECT_PLAN';
  raw: any;
}

export interface PersonnelActivityRow {
  id: string;
  time: string;
  type: 'TASK' | 'FUND' | 'MATERIAL' | 'LOG';
  title: string;
  detail: string;
  projectCode?: string;
}

export interface PersonnelProfileData {
  employeeId: string;
  fetchedAt: number;
  projects: PersonnelProjectRow[];
  tasks: PersonnelTaskRow[];
  funds: PersonnelFundRow[];
  materials: PersonnelMaterialRow[];
  plans: PersonnelPlanRow[];
  activities: PersonnelActivityRow[];
  fundSummary: {
    holdingBalance: number;
    totalAllocated: number;
    totalSpent: number;
    pendingReconcile: number;
    overdueOrMissingDocCount: number;
  };
  weeklyWorkload: Array<{ week: string; completed: number; inProgress: number; overdue: number; fieldLogs: number }>;
  progressTrend8w: Array<{ week: string; avgProgress: number; attendanceRate: number; count: number }>;
  monthlyCashflow: Array<{ month: string; allocated: number; spent: number; balance: number }>;
  attendanceMonthCount: number;
  attendanceTodayStatus: string;
  fieldLogsCount: number;
  leaveAndAdjustmentRequests: Array<{ id: string; date: string; type: string; status: string }>;
  attendanceLogs: Array<{ id: string; date: string; time: string; detail: string; projectCode?: string }>;
  fieldLogs: Array<{ id: string; date: string; projectCode: string; content: string }>;
}

const CACHE_TTL_MS = 60_000;
const profileCache = new Map<string, PersonnelProfileData>();

export function invalidatePersonnelProfileCache(employeeId?: string) {
  if (!employeeId) {
    profileCache.clear();
    return;
  }
  profileCache.delete(employeeId);
}

function norm(val: unknown): string {
  return String(val ?? '').trim().toLowerCase();
}

export function matchesEmployee(candidate: unknown, identity: EmployeeIdentity): boolean {
  const c = norm(candidate);
  if (!c) return false;
  return Boolean(
    (identity.id && c === norm(identity.id)) ||
    (identity.username && c === norm(identity.username)) ||
    (identity.code && c === norm(identity.code)) ||
    (identity.name && c === norm(identity.name))
  );
}

function isTaskCompleted(status: string): boolean {
  const s = norm(status);
  return s === 'completed' || s === 'done' || s === 'hoàn thành' || s === 'đã hoàn thành';
}

function isTaskOverdue(dueDate?: string, status?: string): boolean {
  if (!dueDate || isTaskCompleted(status || '')) return false;
  const d = new Date(dueDate);
  if (Number.isNaN(d.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return d < today;
}

function getWeekKey(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.getDay() || 7;
  const monday = new Date(d);
  monday.setDate(d.getDate() - day + 1);
  return `${String(monday.getDate()).padStart(2, '0')}/${String(monday.getMonth() + 1).padStart(2, '0')}`;
}

export async function loadPersonnelProfileData(
  identity: EmployeeIdentity,
  sources: {
    projects: Project[];
    tasks: Task[];
    expenses: ProjectExpense[];
    inventoryTransactions: InventoryTransaction[];
    fundRequests: any[];
    forceRefresh?: boolean;
  }
): Promise<PersonnelProfileData> {
  const cached = profileCache.get(identity.id);
  if (!sources.forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached;
  }

  const projectMap = new Map<string, Project>();
  sources.projects.forEach((p) => {
    if (p.code) projectMap.set(p.code, p);
  });

  // 1. Tasks assigned to employee
  const employeeTasks: PersonnelTaskRow[] = sources.tasks
    .filter((t: any) =>
      matchesEmployee(t.pic, identity) ||
      matchesEmployee(t.assigneeId, identity) ||
      matchesEmployee(t.assignee, identity) ||
      matchesEmployee(t.assignedTo, identity) ||
      (Array.isArray(t.assignees) &&
        t.assignees.some((a: any) => matchesEmployee(a?.id || a?.username || a?.name || a, identity)))
    )
    .map((t: any) => {
      const proj = projectMap.get(t.projectCode || '');
      const overdue = isTaskOverdue(t.dueDate, t.status);
      return {
        id: t.id,
        title: t.title || t.name || 'Không có tiêu đề',
        projectCode: t.projectCode || 'COMPANY',
        projectName: proj?.name || (t.projectCode === 'COMPANY' ? 'Việc công ty' : t.projectCode || '—'),
        priority: t.priority || 'MEDIUM',
        dueDate: t.dueDate,
        progress: Number(t.progress ?? (isTaskCompleted(t.status) ? 100 : 0)),
        status: t.status || 'TODO',
        updatedAt: t.updatedAt,
        createdAt: t.createdAt,
        completedAt: t.completedAt,
        isOverdue: overdue,
        raw: t,
      };
    });

  // 2. Projects involving employee
  const projectRowsMap = new Map<string, PersonnelProjectRow>();
  sources.projects.forEach((p: any) => {
    const isManager = matchesEmployee(p.manager, identity) || matchesEmployee(p.managerId, identity);
    const memberLists = [p.team, p.members, p.teamMembers, p.engineers].filter(Array.isArray);
    const isMember = memberLists.some((list: any[]) =>
      list.some((m: any) => matchesEmployee(m?.id || m?.username || m?.name || m, identity))
    );
    const inEngineerIds =
      Array.isArray(p.engineerIds) && p.engineerIds.some((eid: any) => matchesEmployee(eid, identity));
    const hasTasks = employeeTasks.some((t) => t.projectCode === p.code);
    if (!isManager && !isMember && !inEngineerIds && !hasTasks) return;

    const pTasks = employeeTasks.filter((t) => t.projectCode === p.code);
    const openTasks = pTasks.filter((t) => !isTaskCompleted(t.status)).length;
    const overdueTasks = pTasks.filter((t) => t.isOverdue).length;

    projectRowsMap.set(p.code, {
      id: p.id || p.code,
      code: p.code,
      name: p.name,
      role: isManager ? 'Quản lý dự án' : isMember ? 'Thành viên' : 'Phụ trách việc',
      status: p.status || 'IN_PROGRESS',
      progress: Number(p.progress ?? 0),
      openTasks,
      overdueTasks,
      joinedAt: p.startDate,
      raw: p,
    });
  });

  // 3. Funds & Expenses scoped to employee
  const fundRows: PersonnelFundRow[] = [];
  let totalAllocated = 0;
  let totalSpent = 0;
  let pendingReconcile = 0;
  let overdueOrMissingDocCount = 0;

  (sources.fundRequests || []).forEach((fr: any) => {
    const isMine =
      matchesEmployee(fr.creator_id || fr.creatorId, identity) ||
      matchesEmployee(fr.creator_name || fr.creatorName, identity) ||
      matchesEmployee(fr.requester_id || fr.requesterId, identity) ||
      matchesEmployee(fr.requester_name || fr.requesterName, identity) ||
      matchesEmployee(fr.receiver_id || fr.receiverId, identity);
    if (!isMine) return;

    const amount = Number(fr.transferred_amount ?? fr.approved_amount ?? fr.amount ?? 0);
    const status = String(fr.status || '');
    const isCompleted = status === 'COMPLETED' || status === 'TRANSFERRED_WAITING_CONFIRMATION';
    if (isCompleted) totalAllocated += amount;
    if (status === 'TRANSFERRED_WAITING_CONFIRMATION' || status === 'APPROVED_WAITING_ACCOUNTING' || status === 'ACCOUNTING_PROCESSING') {
      pendingReconcile += amount;
    }
    const hasVoucher = Boolean(fr.unc_url || fr.voucher_url || (Array.isArray(fr.attachments) && fr.attachments.length > 0));
    const missingDoc = isCompleted && !hasVoucher;
    if (missingDoc) overdueOrMissingDocCount += 1;

    const pCode = fr.project_code || fr.projectCode || '';
    fundRows.push({
      id: fr.id,
      date: fr.updated_at || fr.created_at || '',
      projectCode: pCode,
      projectName: projectMap.get(pCode)?.name || pCode || 'Quỹ chung',
      type: 'FUND_REQUEST',
      typeLabel: 'Cấp quỹ',
      amount,
      hasVoucher,
      status,
      statusLabel: getFundStatusMeta(status).label,
      isOverdueOrMissingDoc: missingDoc,
      raw: fr,
    });
  });

  sources.expenses.forEach((ex: any) => {
    const isMine =
      matchesEmployee(ex.createdBy, identity) ||
      matchesEmployee(ex.paidBy, identity) ||
      matchesEmployee(ex.requester, identity);
    if (!isMine) return;

    const amount = Number(ex.amount ?? ex.totalAmount ?? 0);
    totalSpent += amount;
    const hasVoucher = Boolean(ex.attachmentUrl || (Array.isArray(ex.attachments) && ex.attachments.length > 0));
    if (!hasVoucher) overdueOrMissingDocCount += 1;

    fundRows.push({
      id: ex.id,
      date: ex.date || ex.createdAt || '',
      projectCode: ex.projectCode || '',
      projectName: projectMap.get(ex.projectCode || '')?.name || ex.projectCode || 'Chi phí',
      type: 'EXPENSE',
      typeLabel: 'Chi phí',
      amount,
      hasVoucher,
      status: ex.status || 'RECORDED',
      statusLabel: ex.status || 'Đã ghi nhận',
      isOverdueOrMissingDoc: !hasVoucher,
      raw: ex,
    });
  });

  // 4. Materials & Tools scoped to employee (deduplicated by material code/serial)
  const materialMap = new Map<string, PersonnelMaterialRow>();
  sources.inventoryTransactions.forEach((tx: any) => {
    const isMine =
      matchesEmployee(tx.receiverId, identity) ||
      matchesEmployee(tx.receiverName, identity) ||
      matchesEmployee(tx.custodianId, identity) ||
      matchesEmployee(tx.custodianName, identity);
    if (!isMine) return;

    const key = String(tx.materialId || tx.materialCode || tx.serialNumber || tx.id);
    const qty = Number(tx.quantity || 0);
    const isReturn = tx.type === 'RETURN' || tx.type === 'IMPORT';
    const existing = materialMap.get(key);
    const delta = isReturn ? -qty : qty;

    if (!existing) {
      materialMap.set(key, {
        id: key,
        code: tx.materialCode || tx.code || '—',
        name: tx.materialName || tx.name || 'Vật tư / Thiết bị',
        category: tx.category || (tx.isAsset ? 'Tài sản / Đồ nghề' : 'Vật tư'),
        specOrSerial: tx.serialNumber || tx.spec || '—',
        location: tx.projectCode ? projectMap.get(tx.projectCode)?.name || tx.projectCode : 'Kho chung',
        quantity: Math.max(0, delta),
        unit: tx.unit || 'Cái',
        handedOverAt: tx.date || tx.createdAt,
        condition: tx.condition || (tx.custodyStatus === 'PENDING' ? 'Chờ xác nhận' : 'Đang giữ'),
        dueDate: tx.returnDate,
        isAsset: Boolean(tx.isAsset),
        isAbnormalOrUnconfirmed: tx.custodyStatus === 'PENDING' || delta < 0,
        history: [{ date: tx.date || tx.createdAt || '', action: isReturn ? 'Hoàn trả' : 'Bàn giao', quantity: qty, note: tx.note }],
        raw: tx,
      });
    } else {
      existing.quantity = Math.max(0, existing.quantity + delta);
      existing.history.push({ date: tx.date || tx.createdAt || '', action: isReturn ? 'Hoàn trả' : 'Bàn giao', quantity: qty, note: tx.note });
    }
  });

  // 5. Plans (from employee tasks with dueDate/startDate)
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const soonLimit = new Date(today);
  soonLimit.setDate(today.getDate() + 7);

  const plans: PersonnelPlanRow[] = employeeTasks
    .filter((t) => Boolean(t.dueDate || t.createdAt))
    .map((t) => {
      const d = t.dueDate ? new Date(t.dueDate) : null;
      const validD = d && !Number.isNaN(d.getTime()) ? d : null;
      if (validD) validD.setHours(0, 0, 0, 0);
      const isDueSoon = Boolean(validD && !isTaskCompleted(t.status) && validD >= today && validD <= soonLimit);
      return {
        id: t.id,
        title: t.title,
        projectCode: t.projectCode,
        projectName: t.projectName,
        startDate: t.createdAt,
        dueDate: t.dueDate,
        status: t.status,
        isOverdue: t.isOverdue,
        isDueSoon,
        source: 'TASK',
        raw: t.raw,
      };
    });

  // 6. Weekly workload (always 8 recent weeks)
  const recent8Weeks: string[] = [];
  for (let i = 7; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i * 7);
    const wk = getWeekKey(d.toISOString());
    if (wk && !recent8Weeks.includes(wk)) recent8Weeks.push(wk);
  }
  const weekMap = new Map<string, { week: string; completed: number; inProgress: number; overdue: number; fieldLogs: number }>();
  recent8Weeks.forEach((wk) => weekMap.set(wk, { week: wk, completed: 0, inProgress: 0, overdue: 0, fieldLogs: 0 }));
  employeeTasks.forEach((t) => {
    const refDate = t.dueDate || t.updatedAt || t.createdAt;
    if (!refDate) return;
    const wk = getWeekKey(refDate);
    const entry = weekMap.get(wk);
    if (!entry) return;
    if (isTaskCompleted(t.status)) entry.completed += 1;
    else if (t.isOverdue) entry.overdue += 1;
    else entry.inProgress += 1;
  });

  // 7. 8-week progress trend (always 8 recent weeks)
  const trendMap = new Map<string, { sum: number; count: number }>();
  recent8Weeks.forEach((wk) => trendMap.set(wk, { sum: 0, count: 0 }));
  employeeTasks.forEach((t) => {
    const refDate = t.updatedAt || t.createdAt;
    if (!refDate) return;
    const wk = getWeekKey(refDate);
    const cur = trendMap.get(wk);
    if (!cur) return;
    cur.sum += t.progress;
    cur.count += 1;
  });
  const progressTrend8w = recent8Weeks.map((week) => {
    const v = trendMap.get(week)!;
    const wkEntry = weekMap.get(week);
    const attDays = wkEntry ? Math.min(6, wkEntry.fieldLogs) : 0;
    return {
      week,
      avgProgress: v.count > 0 ? Math.round(v.sum / v.count) : 0,
      attendanceRate: Math.round((attDays / 6) * 100),
      count: v.count,
    };
  });

  // 8. Monthly cashflow
  const monthMap = new Map<string, { month: string; allocated: number; spent: number; balance: number }>();
  fundRows.forEach((f) => {
    if (!f.date) return;
    const d = new Date(f.date);
    if (Number.isNaN(d.getTime())) return;
    const mKey = `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const cur = monthMap.get(mKey) || { month: mKey, allocated: 0, spent: 0, balance: 0 };
    if (f.type === 'FUND_REQUEST') cur.allocated += f.amount;
    else cur.spent += f.amount;
    cur.balance = cur.allocated - cur.spent;
    monthMap.set(mKey, cur);
  });

  // 9. Recent activities, attendance & field logs (scoped to employee)
  const activities: PersonnelActivityRow[] = [];
  let attendanceMonthCount = 0;
  let attendanceTodayStatus = 'Chưa điểm danh hôm nay';
  let fieldLogsCount = 0;
  const leaveAndAdjustmentRequests: Array<{ id: string; date: string; type: string; status: string }> = [];
  const attendanceLogs: Array<{ id: string; date: string; time: string; detail: string; projectCode?: string }> = [];
  const fieldLogs: Array<{ id: string; date: string; projectCode: string; content: string }> = [];
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const monthPrefix = todayStr.slice(0, 7);
  const attendedDays = new Set<string>();

  try {
    const { data: attRows } = await supabase
      .from('attendance_logs')
      .select('*')
      .eq('user_id', identity.id)
      .order('check_in_time', { ascending: false })
      .limit(60);

    if (Array.isArray(attRows)) {
      attRows.forEach((r: any) => {
        const ts = String(r.check_in_time || '');
        if (!ts) return;
        const d = new Date(ts);
        const dayStr = isNaN(d.getTime())
          ? ts.slice(0, 10)
          : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (dayStr.startsWith(monthPrefix)) attendedDays.add(dayStr);
        if (dayStr === todayStr) attendanceTodayStatus = 'Đã điểm danh hôm nay';
        attendanceLogs.push({
          id: r.id,
          date: dayStr,
          time: ts,
          detail: r.project_name || (r.project_code ? `Công trình ${r.project_code}` : 'Văn phòng / Hệ thống'),
          projectCode: r.project_code,
        });
      });
    }
  } catch {}

  try {
    const logs = identity.name && identity.name.trim()
      ? (await supabase
          .from('activity_logs')
          .select('id, timestamp, action, user')
          .eq('user', identity.name.trim())
          .order('timestamp', { ascending: false })
          .limit(40)).data
      : [];
    if (Array.isArray(logs)) {
      logs.forEach((l: any) => {
        const ts = String(l.timestamp || '');
        const actStr = typeof l.action === 'string' ? l.action : JSON.stringify(l.action || '');
        const actUpper = actStr.toUpperCase();
        const dayStr = ts.slice(0, 10);

        if (actUpper.includes('ATTENDANCE')) {
          if (dayStr.startsWith(monthPrefix)) attendedDays.add(dayStr);
          if (dayStr === todayStr) attendanceTodayStatus = 'Đã điểm danh hôm nay';
          attendanceLogs.push({
            id: l.id,
            date: dayStr,
            time: ts,
            detail: l.project_code ? `Công trình ${l.project_code}` : 'Văn phòng / Hệ thống',
            projectCode: l.project_code,
          });
        }
        if (actUpper.includes('FIELD_LOG') || actUpper.includes('HIỆN TRƯỜNG')) {
          fieldLogsCount += 1;
          fieldLogs.push({
            id: l.id,
            date: ts,
            projectCode: l.project_code || '—',
            content: typeof l.action === 'string' ? l.action : 'Báo cáo hiện trường',
          });
          const wk = getWeekKey(ts);
          const entry = weekMap.get(wk);
          if (entry) entry.fieldLogs += 1;
        }
        if (actUpper.includes('LEAVE_REQUEST') || actUpper.includes('ADJUSTMENT_REQUEST')) {
          leaveAndAdjustmentRequests.push({
            id: l.id,
            date: ts,
            type: actUpper.includes('LEAVE_REQUEST') ? 'Xin nghỉ' : 'Bù công',
            status: actUpper.includes('APPROVED') ? 'Đã duyệt' : actUpper.includes('REJECTED') ? 'Từ chối' : 'Chờ duyệt',
          });
        }
        if (activities.length < 12) {
          activities.push({
            id: l.id,
            time: ts,
            type: 'LOG',
            title: actUpper.includes('ATTENDANCE')
              ? 'Chấm công'
              : actUpper.includes('FIELD_LOG')
              ? 'Nhật ký hiện trường'
              : actUpper.includes('LEAVE_REQUEST')
              ? 'Đơn xin nghỉ'
              : actUpper.includes('ADJUSTMENT_REQUEST')
              ? 'Đơn bù công'
              : l.action || 'Hoạt động',
            detail: l.project_code || 'Hệ thống',
            projectCode: l.project_code,
          });
        }
      });
    }
    attendanceMonthCount = attendedDays.size;
  } catch {
    // Fallback to derived activities from tasks/funds/materials if query fails
  }

  if (activities.length === 0) {
    employeeTasks.slice(0, 6).forEach((t) => {
      activities.push({
        id: `task-${t.id}`,
        time: t.updatedAt || t.createdAt || '',
        type: 'TASK',
        title: isTaskCompleted(t.status) ? 'Hoàn thành công việc' : 'Cập nhật công việc',
        detail: `${t.title} (${t.projectCode})`,
        projectCode: t.projectCode,
      });
    });
  }

  const result: PersonnelProfileData = {
    employeeId: identity.id,
    fetchedAt: Date.now(),
    projects: Array.from(projectRowsMap.values()),
    tasks: employeeTasks,
    funds: fundRows.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    materials: Array.from(materialMap.values()).filter((m) => m.quantity > 0 || m.history.length > 0),
    plans,
    activities,
    fundSummary: {
      holdingBalance: totalAllocated - totalSpent,
      totalAllocated,
      totalSpent,
      pendingReconcile,
      overdueOrMissingDocCount,
    },
    weeklyWorkload: Array.from(weekMap.values()).slice(-8),
    progressTrend8w,
    monthlyCashflow: Array.from(monthMap.values()).slice(-6),
    attendanceMonthCount,
    attendanceTodayStatus,
    fieldLogsCount,
    leaveAndAdjustmentRequests: leaveAndAdjustmentRequests.slice(0, 6),
    attendanceLogs: attendanceLogs.slice(0, 20),
    fieldLogs: fieldLogs.slice(0, 30),
  };

  profileCache.set(identity.id, result);
  return result;
}
