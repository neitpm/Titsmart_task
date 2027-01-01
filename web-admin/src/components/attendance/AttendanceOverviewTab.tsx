import React, { useEffect, useMemo, useState } from 'react';
import { TelemetryRingGauge, BentoPanel } from '../dashboard/TelemetryRingGauge';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from 'recharts';
import { api } from '../../services/apiSupabase';
import { useAuthStore, hasPermission } from '../../services/authStore';
import { useDepartmentStore } from '../../services/departmentStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { isHighestLevelPerson } from '../../utils/taskPermission';
import { CustomSelect } from '../common/CustomSelect';
import { RowActionMenu } from '../common/RowActionMenu';
import { useTableDisplay, TablePaginationFooter } from '../common/TablePagination';
import type {
  AttendanceAdjustmentRequest,
  Engineer,
  LeaveRequest,
  MonthlyPayrollItem,
  Project,
  WorkLocationType,
} from '../../types';

export interface OverviewAttendanceLog {
  id: string;
  userId: string;
  userName: string;
  projectId?: string;
  projectName?: string;
  checkInTime: string;
  checkOutTime?: string;
  notes?: string;
  createdAt?: string;
  attendanceType?: 'time' | 'shift';
  workLocationType?: WorkLocationType;
  shiftId?: string;
  shiftName?: string;
  shiftStatus?: 'on_time' | 'late' | 'early' | 'normal';
  shiftLateMinutes?: number;
  checkInLat?: number;
  checkInLng?: number;
  checkInLocationName?: string;
  checkInDistanceMeters?: number;
  checkInWithinRadius?: boolean;
  checkOutLat?: number;
  checkOutLng?: number;
  checkOutLocationName?: string;
  checkOutDistanceMeters?: number;
  checkOutWithinRadius?: boolean;
}

interface AttendanceOverviewTabProps {
  logs: OverviewAttendanceLog[];
  leaves: LeaveRequest[];
  adjustments: AttendanceAdjustmentRequest[];
  engineers: Engineer[];
  projects: Project[];
  loading: boolean;
  canViewAll: boolean;
  isAdmin: boolean;
  onNavigateTab: (
    tab: 'attendance' | 'leave' | 'adjustment' | 'payroll',
    options?: {
      subTab?: 'logs' | 'timesheet';
      dateFrom?: string;
      dateTo?: string;
      userId?: string;
    }
  ) => void;
}

type PeriodPreset = 'today' | '7d' | 'month' | 'custom';

function toDayStr(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime()) && raw.includes('T')) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return String(raw).slice(0, 10);
}

function formatDateVN(ymd?: string): string {
  if (!ymd) return '-';
  const parts = ymd.slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatCurrency(val: number): string {
  return `${Math.round(val).toLocaleString('vi-VN')} đ`;
}

function isPendingStatus(status?: string): boolean {
  const s = String(status || '').toUpperCase();
  return s === 'PENDING' || s === 'PENDING_STEP1' || s === 'APPROVED_STEP1';
}

function isApprovedStatus(status?: string): boolean {
  return String(status || '').toUpperCase() === 'APPROVED';
}

function isRejectedStatus(status?: string): boolean {
  return String(status || '').toUpperCase() === 'REJECTED';
}

function normalizeId(val?: string): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/^user-/, '')
    .replace(/^eng-/, '');
}

const NAVY = '#002060';

export const AttendanceOverviewTab: React.FC<AttendanceOverviewTabProps> = ({
  logs,
  leaves,
  adjustments,
  engineers,
  projects,
  loading,
  canViewAll,
  isAdmin,
  onNavigateTab,
}) => {
  const user = useAuthStore((s) => s.user);
  const { departments, fetchDepartments } = useDepartmentStore();
  const tasks = useRealtimeStore((s) => s.tasks || []);

  useEffect(() => {
    if (departments.length === 0) {
      fetchDepartments().catch(() => {});
    }
  }, [departments.length, fetchDepartments]);

  const now = new Date();
  const todayStr = toDayStr(now.toISOString());

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [filterDepartment, setFilterDepartment] = useState<string>('ALL');
  const [filterProject, setFilterProject] = useState<string>('ALL');
  const [filterEmployee, setFilterEmployee] = useState<string>('ALL');
  const [actionFilter, setActionFilter] = useState<
    'ALL' | 'PENDING_LEAVE' | 'PENDING_ADJ' | 'NO_CHECKOUT' | 'ABSENT' | 'GPS_ISSUE' | 'REJECTED'
  >('ALL');

  const isLeaderOrAccountant = useMemo(() => {
    if (!user) return false;
    const roleLower = String(user.role || '').toLowerCase();
    const titleLower = String(user.title || '').toLowerCase();
    return (
      isHighestLevelPerson(user) ||
      isAdmin ||
      roleLower === 'accountant' ||
      titleLower.includes('kế toán') ||
      titleLower.includes('giám đốc') ||
      hasPermission(user, 'MANAGE_PAYROLL') ||
      hasPermission(user, 'VIEW_FINANCE')
    );
  }, [user, isAdmin]);

  const canFilterByScope = canViewAll || isLeaderOrAccountant;

  // Các dự án user quản lý (nếu là quản lý dự án nhưng không xem toàn bộ)
  const managedProjectIds = useMemo(() => {
    if (!user) return new Set<string>();
    const set = new Set<string>();
    const uid = normalizeId(user.id);
    const uname = String(user.name || '').trim().toLowerCase();
    projects.forEach((p) => {
      if (
        normalizeId(p.managerId) === uid ||
        (uname && String(p.managerName || '').trim().toLowerCase() === uname)
      ) {
        if (p.id) set.add(String(p.id));
        if (p.code) set.add(String(p.code));
      }
    });
    return set;
  }, [projects, user]);

  // Bản đồ phòng ban từ departmentStore
  const departmentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    departments.forEach((d) => {
      if (d.id) {
        map.set(String(d.id), d.name);
        map.set(String(d.id).toLowerCase(), d.name);
      }
      if (d.code) {
        map.set(String(d.code), d.name);
        map.set(String(d.code).toLowerCase(), d.name);
      }
    });
    return map;
  }, [departments]);

  const getEngineerDepartment = (eng?: Engineer): string => {
    if (!eng) return '';
    const deptId = String(eng.departmentId || '').trim();
    const mapped =
      (deptId && (departmentNameMap.get(deptId) || departmentNameMap.get(deptId.toLowerCase()))) ||
      String((eng as any).departmentName || (eng as any).department || '').trim();
    if (mapped && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mapped)) {
      return mapped;
    }
    return '';
  };

  // Danh sách nhân sự trong phạm vi quyền
  const scopedEngineers = useMemo(() => {
    const active = engineers.filter((e) => e.isActive !== false);
    if (canFilterByScope) return active;
    const uid = normalizeId(user?.id);
    const uname = String(user?.name || '').trim().toLowerCase();
    if (managedProjectIds.size > 0) {
      const memberNames = new Set<string>();
      const memberIds = new Set<string>();
      if (uid) memberIds.add(uid);
      if (uname) memberNames.add(uname);
      tasks.forEach((t) => {
        if (managedProjectIds.has(String(t.projectCode || ''))) {
          if (t.assignedEngineerId) memberIds.add(normalizeId(t.assignedEngineerId));
          if (t.assignedEngineerName) memberNames.add(String(t.assignedEngineerName).trim().toLowerCase());
        }
      });
      return active.filter(
        (e) =>
          memberIds.has(normalizeId(e.id)) ||
          (e.name && memberNames.has(e.name.trim().toLowerCase()))
      );
    }
    return active.filter(
      (e) =>
        normalizeId(e.id) === uid ||
        (uname && e.name && e.name.trim().toLowerCase() === uname)
    );
  }, [engineers, canFilterByScope, user, managedProjectIds, tasks]);

  const departmentOptions = useMemo(() => {
    const set = new Set<string>();
    departments.forEach((d) => {
      if (d.name) set.add(d.name);
    });
    scopedEngineers.forEach((e) => {
      const dName = getEngineerDepartment(e);
      if (dName) set.add(dName);
    });
    return Array.from(set).sort();
  }, [departments, scopedEngineers, departmentNameMap]);

  const engineerByIdOrName = useMemo(() => {
    const byId = new Map<string, Engineer>();
    const byName = new Map<string, Engineer>();
    engineers.forEach((e) => {
      if (e.id) byId.set(normalizeId(e.id), e);
      if ((e as any).userId) byId.set(normalizeId((e as any).userId), e);
      if (e.name) byName.set(e.name.trim().toLowerCase(), e);
    });
    return { byId, byName };
  }, [engineers]);

  const resolveEngineer = (userId?: string, userName?: string): Engineer | undefined => {
    if (userId) {
      const found = engineerByIdOrName.byId.get(normalizeId(userId));
      if (found) return found;
    }
    if (userName) {
      return engineerByIdOrName.byName.get(userName.trim().toLowerCase());
    }
    return undefined;
  };

  const dateRange = useMemo(() => {
    if (periodPreset === 'today') return { from: todayStr, to: todayStr };
    if (periodPreset === '7d') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      return { from: toDayStr(d.toISOString()), to: todayStr };
    }
    if (periodPreset === 'custom') {
      return { from: customFrom || todayStr, to: customTo || todayStr };
    }
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: toDayStr(start.toISOString()), to: todayStr };
  }, [periodPreset, customFrom, customTo, todayStr]);

  const matchesEmployeeScope = (userId?: string, userName?: string, projectId?: string): boolean => {
    const eng = resolveEngineer(userId, userName);
    const dept = getEngineerDepartment(eng);

    if (!canFilterByScope) {
      const inScoped = scopedEngineers.some(
        (e) =>
          (userId && normalizeId(e.id) === normalizeId(userId)) ||
          (userName && e.name && e.name.trim().toLowerCase() === userName.trim().toLowerCase())
      );
      if (!inScoped) return false;
    }

    if (filterDepartment !== 'ALL' && dept !== filterDepartment) return false;
    if (filterProject !== 'ALL') {
      const proj = projects.find((p) => String(p.id) === filterProject || String(p.code) === filterProject);
      const matchesProj =
        String(projectId || '') === filterProject ||
        (proj && (String(projectId || '') === String(proj.id) || String(projectId || '') === String(proj.code)));
      if (!matchesProj) return false;
    }
    if (filterEmployee !== 'ALL') {
      const target = scopedEngineers.find((e) => String(e.id) === filterEmployee);
      const matchId = normalizeId(userId) === normalizeId(filterEmployee);
      const matchName = target?.name && userName && target.name.trim().toLowerCase() === userName.trim().toLowerCase();
      if (!matchId && !matchName) return false;
    }
    return true;
  };

  // Danh sách nhân sự khớp bộ lọc (dùng cho đối soát vắng mặt)
  const targetEmployees = useMemo(() => {
    return scopedEngineers.filter((e) => {
      if (filterDepartment !== 'ALL' && getEngineerDepartment(e) !== filterDepartment) return false;
      if (filterEmployee !== 'ALL' && String(e.id) !== filterEmployee) return false;
      return true;
    });
  }, [scopedEngineers, filterDepartment, filterEmployee]);

  const periodLogs = useMemo(() => {
    return logs.filter((l) => {
      const day = toDayStr(l.checkInTime || l.createdAt);
      if (!day || day < dateRange.from || day > dateRange.to) return false;
      return matchesEmployeeScope(l.userId, l.userName, l.projectId);
    });
  }, [logs, dateRange, filterDepartment, filterProject, filterEmployee, canFilterByScope, scopedEngineers]);

  const periodLeaves = useMemo(() => {
    return leaves.filter((l) => {
      const start = toDayStr(l.startDate || l.createdAt);
      const end = toDayStr(l.endDate || l.startDate || l.createdAt);
      if (!start) return false;
      if (end < dateRange.from || start > dateRange.to) return false;
      return matchesEmployeeScope(l.userId, l.userName);
    });
  }, [leaves, dateRange, filterDepartment, filterProject, filterEmployee, canFilterByScope, scopedEngineers]);

  const periodAdjustments = useMemo(() => {
    return adjustments.filter((a) => {
      const day = toDayStr(a.adjustmentDate || a.createdAt);
      if (!day || day < dateRange.from || day > dateRange.to) return false;
      return matchesEmployeeScope(a.userId, a.userName, a.projectId);
    });
  }, [adjustments, dateRange, filterDepartment, filterProject, filterEmployee, canFilterByScope, scopedEngineers]);

  // Các ngày làm việc (T2-T7) trong kỳ từ dateRange.from -> min(dateRange.to, todayStr)
  const workingDaysInPeriod = useMemo(() => {
    const endCap = dateRange.to > todayStr ? todayStr : dateRange.to;
    if (!dateRange.from || !endCap || dateRange.from > endCap) return [];
    const list: string[] = [];
    const cur = new Date(`${dateRange.from}T00:00:00`);
    const end = new Date(`${endCap}T00:00:00`);
    let safety = 0;
    while (cur <= end && safety < 62) {
      if (cur.getDay() !== 0) {
        list.push(toDayStr(cur.toISOString()));
      }
      cur.setDate(cur.getDate() + 1);
      safety++;
    }
    return list;
  }, [dateRange, todayStr]);

  // Tính danh sách (nhân sự, ngày) vắng chưa có đơn hợp lệ
  const absentWithoutLeaveRows = useMemo(() => {
    if (filterProject !== 'ALL') return [];
    const rows: { emp: Engineer; date: string }[] = [];
    workingDaysInPeriod.forEach((day) => {
      targetEmployees.forEach((emp) => {
        const empIdNorm = normalizeId(emp.id);
        const empNameNorm = String(emp.name || '').trim().toLowerCase();

        const hasLog = logs.some((l) => {
          const lDay = toDayStr(l.checkInTime || l.createdAt);
          if (lDay !== day) return false;
          return (
            normalizeId(l.userId) === empIdNorm ||
            (empNameNorm && String(l.userName || '').trim().toLowerCase() === empNameNorm)
          );
        });
        if (hasLog) return;

        const hasValidLeave = leaves.some((lv) => {
          if (isRejectedStatus(lv.status)) return false;
          const s = toDayStr(lv.startDate);
          const e = toDayStr(lv.endDate || lv.startDate);
          if (!s || day < s || day > e) return false;
          return (
            normalizeId(lv.userId) === empIdNorm ||
            (empNameNorm && String(lv.userName || '').trim().toLowerCase() === empNameNorm)
          );
        });
        if (hasValidLeave) return;

        const hasAdj = adjustments.some((adj) => {
          if (isRejectedStatus(adj.status)) return false;
          const aDay = toDayStr(adj.adjustmentDate);
          if (aDay !== day) return false;
          return (
            normalizeId(adj.userId) === empIdNorm ||
            (empNameNorm && String(adj.userName || '').trim().toLowerCase() === empNameNorm)
          );
        });
        if (hasAdj) return;

        rows.push({ emp, date: day });
      });
    });
    return rows;
  }, [workingDaysInPeriod, targetEmployees, logs, leaves, adjustments, filterProject]);

  // 2. Chỉ số "Tình hình chấm công"
  const attendanceMetrics = useMemo(() => {
    const presentUserKeys = new Set<string>();
    let lateCount = 0;
    let noCheckoutCount = 0;
    let officeCount = 0;
    let fieldCount = 0;
    let remoteCount = 0;
    let classifiedCount = 0;

    periodLogs.forEach((l) => {
      const key = normalizeId(l.userId) || String(l.userName || '').trim().toLowerCase();
      if (key) presentUserKeys.add(key);

      if (l.shiftStatus === 'late' || (l.shiftLateMinutes && l.shiftLateMinutes > 0)) {
        lateCount++;
      }
      if (l.checkInTime && !l.checkOutTime) {
        noCheckoutCount++;
      }
      if (l.workLocationType === 'office') {
        officeCount++;
        classifiedCount++;
      } else if (l.workLocationType === 'field') {
        fieldCount++;
        classifiedCount++;
      } else if (l.workLocationType === 'remote') {
        remoteCount++;
        classifiedCount++;
      }
    });

    const pendingAdjustmentsCount = periodAdjustments.filter((a) => isPendingStatus(a.status)).length;

    return {
      presentEmployees: presentUserKeys.size,
      totalLogEntries: periodLogs.length,
      lateCount,
      noCheckoutCount,
      absentCount: absentWithoutLeaveRows.length,
      officeCount,
      fieldCount,
      remoteCount,
      hasLocationClassification: classifiedCount > 0,
      pendingAdjustmentsCount,
    };
  }, [periodLogs, periodAdjustments, absentWithoutLeaveRows]);

  // 3. Khu "Cần xử lý"
  interface ActionQueueItem {
    key: string;
    priority: number;
    category: 'PENDING_LEAVE' | 'PENDING_ADJ' | 'NO_CHECKOUT' | 'ABSENT' | 'GPS_ISSUE' | 'REJECTED';
    employeeName: string;
    employeeId?: string;
    department: string;
    date: string;
    issueType: string;
    shiftName: string;
    statusLabel: string;
    statusTone: 'amber' | 'rose' | 'blue' | 'slate';
    assigneeName: string;
    onOpen: () => void;
  }

  const actionQueue = useMemo(() => {
    const list: ActionQueueItem[] = [];

    // 1. Nghỉ phép chờ duyệt
    periodLeaves.forEach((lv) => {
      if (!isPendingStatus(lv.status)) return;
      const eng = resolveEngineer(lv.userId, lv.userName);
      list.push({
        key: `lv-pend-${lv.id}`,
        priority: 1,
        category: 'PENDING_LEAVE',
        employeeName: lv.userName || eng?.name || '-',
        employeeId: lv.userId,
        department: getEngineerDepartment(eng) || '-',
        date: toDayStr(lv.startDate || lv.createdAt),
        issueType: `Nghỉ phép chờ duyệt (${lv.leaveType})`,
        shiftName: lv.session === 'MORNING' ? 'Ca sáng' : lv.session === 'AFTERNOON' ? 'Ca chiều' : 'Cả ngày',
        statusLabel: lv.status === 'PENDING_STEP1' ? 'Chờ duyệt Cấp 1' : lv.status === 'APPROVED_STEP1' ? 'Chờ duyệt Cấp 2' : 'Chờ duyệt',
        statusTone: 'amber',
        assigneeName: lv.step1ReviewerName || lv.step2ReviewerName || lv.reviewerName || 'Quản lý',
        onOpen: () => onNavigateTab('leave'),
      });
    });

    // 2. Chấm công bù chờ duyệt
    periodAdjustments.forEach((adj) => {
      if (!isPendingStatus(adj.status)) return;
      const eng = resolveEngineer(adj.userId, adj.userName);
      list.push({
        key: `adj-pend-${adj.id}`,
        priority: 2,
        category: 'PENDING_ADJ',
        employeeName: adj.userName || eng?.name || '-',
        employeeId: adj.userId,
        department: getEngineerDepartment(eng) || '-',
        date: toDayStr(adj.adjustmentDate || adj.createdAt),
        issueType: `Chấm công bù chờ duyệt (${adj.adjustmentType})`,
        shiftName: adj.adjustmentType,
        statusLabel: adj.status === 'PENDING_STEP1' ? 'Chờ duyệt Cấp 1' : adj.status === 'APPROVED_STEP1' ? 'Chờ duyệt Cấp 2' : 'Chờ duyệt',
        statusTone: 'blue',
        assigneeName: adj.step1ReviewerName || adj.step2ReviewerName || 'Quản lý',
        onOpen: () => onNavigateTab('adjustment'),
      });
    });

    // 3. Check-in nhưng chưa check-out
    periodLogs.forEach((l) => {
      if (l.checkInTime && !l.checkOutTime) {
        const eng = resolveEngineer(l.userId, l.userName);
        list.push({
          key: `noco-${l.id}`,
          priority: 3,
          category: 'NO_CHECKOUT',
          employeeName: l.userName || eng?.name || '-',
          employeeId: l.userId,
          department: getEngineerDepartment(eng) || '-',
          date: toDayStr(l.checkInTime),
          issueType: 'Check-in chưa check-out',
          shiftName: l.shiftName || 'Theo giờ',
          statusLabel: 'Thiếu check-out',
          statusTone: 'amber',
          assigneeName: l.userName || '-',
          onOpen: () =>
            onNavigateTab('attendance', {
              subTab: 'logs',
              dateFrom: toDayStr(l.checkInTime),
              dateTo: toDayStr(l.checkInTime),
              userId: l.userId,
            }),
        });
      }

      // 5. Log GPS / vị trí không hợp lệ hoặc chưa lấy được vị trí
      const hasInvalidRadius = l.checkInWithinRadius === false || l.checkOutWithinRadius === false;
      const missingGps = l.checkInLat === undefined && l.checkInLng === undefined && !l.checkInLocationName;
      if (hasInvalidRadius || missingGps) {
        const eng = resolveEngineer(l.userId, l.userName);
        list.push({
          key: `gps-${l.id}`,
          priority: 5,
          category: 'GPS_ISSUE',
          employeeName: l.userName || eng?.name || '-',
          employeeId: l.userId,
          department: getEngineerDepartment(eng) || '-',
          date: toDayStr(l.checkInTime),
          issueType: hasInvalidRadius ? 'GPS ngoài phạm vi cho phép' : 'Chưa lấy được vị trí GPS',
          shiftName: l.shiftName || 'Theo giờ',
          statusLabel: hasInvalidRadius ? 'Sai vị trí' : 'Thiếu GPS',
          statusTone: 'rose',
          assigneeName: l.userName || '-',
          onOpen: () =>
            onNavigateTab('attendance', {
              subTab: 'logs',
              dateFrom: toDayStr(l.checkInTime),
              dateTo: toDayStr(l.checkInTime),
              userId: l.userId,
            }),
        });
      }
    });

    // 4. Vắng chưa có đơn hợp lệ
    absentWithoutLeaveRows.forEach(({ emp, date }) => {
      list.push({
        key: `abs-${emp.id}-${date}`,
        priority: 4,
        category: 'ABSENT',
        employeeName: emp.name,
        employeeId: emp.id,
        department: getEngineerDepartment(emp) || '-',
        date,
        issueType: 'Vắng chưa có đơn hợp lệ',
        shiftName: '-',
        statusLabel: 'Chưa có công / đơn',
        statusTone: 'rose',
        assigneeName: emp.name,
        onOpen: () => onNavigateTab('leave'),
      });
    });

    // 6. Đơn bị từ chối
    periodLeaves.forEach((lv) => {
      if (!isRejectedStatus(lv.status)) return;
      const eng = resolveEngineer(lv.userId, lv.userName);
      list.push({
        key: `lv-rej-${lv.id}`,
        priority: 6,
        category: 'REJECTED',
        employeeName: lv.userName || eng?.name || '-',
        employeeId: lv.userId,
        department: getEngineerDepartment(eng) || '-',
        date: toDayStr(lv.startDate || lv.createdAt),
        issueType: `Đơn nghỉ bị từ chối (${lv.leaveType})`,
        shiftName: 'Cả ngày',
        statusLabel: 'Từ chối',
        statusTone: 'slate',
        assigneeName: lv.userName || '-',
        onOpen: () => onNavigateTab('leave'),
      });
    });

    periodAdjustments.forEach((adj) => {
      if (!isRejectedStatus(adj.status)) return;
      const eng = resolveEngineer(adj.userId, adj.userName);
      list.push({
        key: `adj-rej-${adj.id}`,
        priority: 6,
        category: 'REJECTED',
        employeeName: adj.userName || eng?.name || '-',
        employeeId: adj.userId,
        department: getEngineerDepartment(eng) || '-',
        date: toDayStr(adj.adjustmentDate || adj.createdAt),
        issueType: `Bù công bị từ chối (${adj.adjustmentType})`,
        shiftName: adj.adjustmentType,
        statusLabel: 'Từ chối',
        statusTone: 'slate',
        assigneeName: adj.userName || '-',
        onOpen: () => onNavigateTab('adjustment'),
      });
    });

    return list.sort((a, b) => a.priority - b.priority || b.date.localeCompare(a.date));
  }, [periodLeaves, periodAdjustments, periodLogs, absentWithoutLeaveRows, onNavigateTab]);

  const filteredActionQueue = useMemo(() => {
    if (actionFilter === 'ALL') return actionQueue;
    return actionQueue.filter((item) => item.category === actionFilter);
  }, [actionQueue, actionFilter]);

  const actionPagination = useTableDisplay(
    filteredActionQueue,
    `${dateRange.from}|${dateRange.to}|${filterDepartment}|${filterProject}|${filterEmployee}|${actionFilter}`,
    'attendance-overview-action'
  );

  // 4A. Biểu đồ Có mặt - Vắng - Đi muộn theo ngày
  const dailyTrendChart = useMemo(() => {
    const dayMap = new Map<string, { presentSet: Set<string>; late: number; absent: number }>();
    workingDaysInPeriod.forEach((day) => {
      dayMap.set(day, { presentSet: new Set(), late: 0, absent: 0 });
    });

    periodLogs.forEach((l) => {
      const day = toDayStr(l.checkInTime);
      const entry = dayMap.get(day);
      if (!entry) return;
      const key = normalizeId(l.userId) || String(l.userName || '').trim().toLowerCase();
      if (key) entry.presentSet.add(key);
      if (l.shiftStatus === 'late' || (l.shiftLateMinutes && l.shiftLateMinutes > 0)) {
        entry.late++;
      }
    });

    absentWithoutLeaveRows.forEach(({ date }) => {
      const entry = dayMap.get(date);
      if (entry) entry.absent++;
    });

    const rows = Array.from(dayMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, v]) => ({
        date,
        label: date.slice(5).split('-').reverse().join('/'),
        present: v.presentSet.size,
        late: v.late,
        absent: v.absent,
      }));

    const activeDaysCount = rows.filter((r) => r.present > 0 || r.late > 0 || r.absent > 0).length;
    return {
      rows,
      hasEnoughHistory: periodLogs.length > 0 && activeDaysCount >= 2,
    };
  }, [workingDaysInPeriod, periodLogs, absentWithoutLeaveRows]);

  // 4B. Hình thức làm việc
  const workLocationBreakdown = useMemo(() => {
    if (periodLogs.length === 0) return [];
    let office = 0;
    let field = 0;
    let remote = 0;
    let unknown = 0;
    periodLogs.forEach((l) => {
      if (l.workLocationType === 'office') office++;
      else if (l.workLocationType === 'field') field++;
      else if (l.workLocationType === 'remote') remote++;
      else unknown++;
    });
    const total = periodLogs.length;
    return [
      { key: 'office', label: 'Văn phòng', count: office },
      { key: 'field', label: 'Công trường', count: field },
      { key: 'remote', label: 'Công tác', count: remote },
      { key: 'unknown', label: 'Chưa xác định', count: unknown },
    ]
      .filter((r) => r.count > 0)
      .map((r) => ({ ...r, pct: Math.round((r.count / total) * 100) }));
  }, [periodLogs]);

  // 4C. Nghỉ phép theo loại (tính theo số ngày nghỉ)
  const leaveByTypeBreakdown = useMemo(() => {
    const map = new Map<string, { days: number; count: number }>();
    periodLeaves.forEach((lv) => {
      if (isRejectedStatus(lv.status)) return;
      const typeName = lv.leaveType || 'Khác';
      let days = Number(lv.totalDays || 0);
      if (!days && lv.startDate) {
        const s = new Date(`${toDayStr(lv.startDate)}T00:00:00`);
        const e = new Date(`${toDayStr(lv.endDate || lv.startDate)}T00:00:00`);
        if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime()) && e >= s) {
          days = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
        }
      }
      const prev = map.get(typeName) || { days: 0, count: 0 };
      prev.days += days;
      prev.count += 1;
      map.set(typeName, prev);
    });
    const rows = Array.from(map.entries())
      .map(([type, v]) => ({ type, days: v.days, count: v.count }))
      .sort((a, b) => b.days - a.days);
    const maxDays = rows.reduce((m, r) => Math.max(m, r.days), 0);
    return { rows, maxDays };
  }, [periodLeaves]);

  // 5. Dữ liệu kỳ lương thực tế theo phân quyền
  const payrollTargetMonthYear = useMemo(() => {
    const refDate = dateRange.to ? new Date(`${dateRange.to}T00:00:00`) : now;
    return {
      month: refDate.getMonth() + 1,
      year: refDate.getFullYear(),
    };
  }, [dateRange.to]);

  const [payrolls, setPayrolls] = useState<MonthlyPayrollItem[]>([]);
  const [payrollLoading, setPayrollLoading] = useState(false);
  const [payrollError, setPayrollError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timeoutId = window.setTimeout(() => {
      if (!cancelled) setPayrollLoading(false);
    }, 12000);
    const loadPayrolls = async () => {
      setPayrollLoading(true);
      setPayrollError(null);
      try {
        const data = await api.payroll.getAll(payrollTargetMonthYear.month, payrollTargetMonthYear.year);
        if (!cancelled) {
          setPayrolls(Array.isArray(data) ? data : []);
        }
      } catch (err: any) {
        if (!cancelled) {
          setPayrollError(err?.message || 'Không tải được dữ liệu kỳ lương');
          setPayrolls([]);
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (!cancelled) setPayrollLoading(false);
      }
    };
    loadPayrolls();
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [payrollTargetMonthYear.month, payrollTargetMonthYear.year]);

  const scopedPayrolls = useMemo(() => {
    return payrolls.filter((item) => matchesEmployeeScope(item.userId, item.userName));
  }, [payrolls, filterDepartment, filterProject, filterEmployee, canFilterByScope, scopedEngineers]);

  const payrollSummary = useMemo(() => {
    let draft = 0;
    let pendingApproval = 0;
    let locked = 0;
    let paid = 0;
    let totalNet = 0;

    scopedPayrolls.forEach((p) => {
      totalNet += Number(p.netSalary || 0);
      if (p.paymentStatus === 'paid') {
        paid++;
      } else if (p.isLocked) {
        locked++;
      } else if (p.signatureStatus === 'signed' || p.signatureStatus === 'disputed') {
        pendingApproval++;
      } else {
        draft++;
      }
    });

    return { draft, pendingApproval, locked, paid, totalNet, count: scopedPayrolls.length };
  }, [scopedPayrolls]);

  const payrollPagination = useTableDisplay(
    scopedPayrolls,
    `${payrollTargetMonthYear.month}-${payrollTargetMonthYear.year}|${filterDepartment}|${filterEmployee}`,
    'attendance-overview-payroll'
  );

  const selectedProjectObj = projects.find((p) => String(p.id) === filterProject || String(p.code) === filterProject);

  return (
    <div className="flex-1 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden bg-white text-slate-800 divide-y divide-slate-200 custom-scrollbar pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:pb-0">
      {/* MOBILE COMPACT FILTERS (3 Clean Tiers) */}
      <div className="md:hidden w-full bg-white select-none">
        {/* Tier 1: Period Underline Tabs */}
        <div className="grid grid-cols-4 w-full bg-white border-b border-slate-200 text-center text-xs">
          {(
            [
              { id: 'today', label: 'Hôm nay' },
              { id: '7d', label: '7 ngày' },
              { id: 'month', label: 'Tháng này' },
              { id: 'custom', label: 'Kỳ tùy chỉnh' },
            ] as { id: PeriodPreset; label: string }[]
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriodPreset(p.id)}
              className={`py-2 px-1 text-[11px] text-center border-b-2 transition-colors cursor-pointer ${
                periodPreset === p.id
                  ? 'border-[#002060] text-[#002060] font-bold bg-blue-50/30'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {periodPreset === 'custom' && (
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

        {/* Tier 2: Single Row with 3 Dropdowns (Phòng ban, Dự án, Nhân sự) */}
        <div className="grid grid-cols-3 gap-1.5 w-full px-3 py-1.5 bg-white border-b border-slate-200">
          <CustomSelect
            variant="toolbar"
            value={filterDepartment}
            onChange={(e) => setFilterDepartment(e.target.value)}
            disabled={!canFilterByScope}
            searchable={false}
            className="w-full px-1.5 text-[11px]"
          >
            <option value="ALL">Tất cả phòng ban</option>
            {departmentOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </CustomSelect>

          <CustomSelect
            variant="toolbar"
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            searchable={false}
            className="w-full px-1.5 text-[11px]"
          >
            <option value="ALL">Tất cả dự án</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </CustomSelect>

          <CustomSelect
            variant="toolbar"
            value={filterEmployee}
            onChange={(e) => setFilterEmployee(e.target.value)}
            searchable={false}
            className="w-full px-1.5 text-[11px]"
          >
            <option value="ALL">Tất cả nhân sự</option>
            {scopedEngineers.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </CustomSelect>
        </div>

        {/* Tier 3: Period display strip */}
        <div className="px-3 py-1.5 text-[11px] bg-slate-50 border-b border-slate-200 text-slate-600">
          Kỳ: <span className="font-semibold text-slate-800">{formatDateVN(dateRange.from)}</span> –{' '}
          <span className="font-semibold text-slate-800">{formatDateVN(dateRange.to)}</span>
          {selectedProjectObj ? ` · ${selectedProjectObj.name}` : ''}
        </div>
      </div>

      {/* DESKTOP HEADER FILTERS */}
      <section className="hidden md:flex px-3 py-2 bg-white flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center border-b border-slate-200 text-xs">
            {(
              [
                { id: 'today', label: 'Hôm nay' },
                { id: '7d', label: '7 ngày' },
                { id: 'month', label: 'Tháng này' },
                { id: 'custom', label: 'Kỳ tùy chỉnh' },
              ] as { id: PeriodPreset; label: string }[]
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodPreset(p.id)}
                className={`px-2.5 py-1.5 -mb-px border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  periodPreset === p.id
                    ? 'border-[#002060] text-[#002060]'
                    : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {periodPreset === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="border border-slate-200 rounded px-2 py-1 text-xs bg-white"
              />
              <span className="text-slate-500">–</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="border border-slate-200 rounded px-2 py-1 text-xs bg-white"
              />
            </div>
          )}

          {canFilterByScope && (
            <CustomSelect
              variant="toolbar"
              value={filterDepartment}
              onChange={(e) => setFilterDepartment(e.target.value)}
              searchable
              className="max-w-[180px]"
            >
              <option value="ALL">Tất cả phòng ban</option>
              {departmentOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </CustomSelect>
          )}

          <CustomSelect
            variant="toolbar"
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            searchable
            className="max-w-[200px]"
          >
            <option value="ALL">Tất cả dự án</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </CustomSelect>

          {scopedEngineers.length > 1 && (
            <CustomSelect
              variant="toolbar"
              value={filterEmployee}
              onChange={(e) => setFilterEmployee(e.target.value)}
              searchable
              className="max-w-[190px]"
            >
              <option value="ALL">Tất cả nhân sự</option>
              {scopedEngineers.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </CustomSelect>
          )}
        </div>

        <div className="text-[11px] text-slate-500">
          Kỳ: <span className="font-semibold text-slate-700">{formatDateVN(dateRange.from)}</span> –{' '}
          <span className="font-semibold text-slate-700">{formatDateVN(dateRange.to)}</span>
          {selectedProjectObj ? ` · ${selectedProjectObj.name}` : ''}
        </div>
      </section>

      {loading ? (
        <div className="px-3 py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
          <span className="w-4 h-4 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
          <span>Đang tải dữ liệu...</span>
        </div>
      ) : (
        <>
          <div className="p-2 bg-[#F4F6F9]">
            <BentoPanel title="Chỉ số Điều hành Công & Lương (MES)" subtitle="Có mặt – Đúng giờ – Đi muộn – Tổng lượt" bodyClassName="p-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <TelemetryRingGauge
                  label="Tỷ lệ có mặt"
                  valuePct={engineers.length > 0 ? Math.min(100, Math.round((attendanceMetrics.presentEmployees / engineers.length) * 100)) : 0}
                  color="#0284C7"
                  subLabel={`${attendanceMetrics.presentEmployees} nhân sự`}
                />
                <TelemetryRingGauge
                  label="Đúng giờ"
                  valuePct={attendanceMetrics.totalLogEntries > 0 ? Math.max(0, Math.min(100, Math.round(((attendanceMetrics.totalLogEntries - attendanceMetrics.lateCount) / attendanceMetrics.totalLogEntries) * 100))) : 100}
                  color="#059669"
                  subLabel={`${Math.max(0, attendanceMetrics.totalLogEntries - attendanceMetrics.lateCount)} lượt`}
                />
                <TelemetryRingGauge
                  label="Đi muộn"
                  valuePct={attendanceMetrics.totalLogEntries > 0 ? Math.min(100, Math.round((attendanceMetrics.lateCount / attendanceMetrics.totalLogEntries) * 100)) : 0}
                  centerText={String(attendanceMetrics.lateCount)}
                  color="#EA580C"
                  subLabel="lượt trễ ca"
                />
                <TelemetryRingGauge
                  label="Tổng lượt công"
                  valuePct={100}
                  centerText={String(attendanceMetrics.totalLogEntries)}
                  color="#002060"
                  subLabel="trong kỳ lọc"
                />
              </div>
            </BentoPanel>
          </div>
          {/* 2. Hàng "Tình hình chấm công" */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
            <button
              type="button"
              onClick={() =>
                onNavigateTab('attendance', {
                  subTab: 'logs',
                  dateFrom: dateRange.from,
                  dateTo: dateRange.to,
                })
              }
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Có mặt (nhân sự)</div>
              <div className="text-lg font-bold text-[#002060] tabular-nums leading-tight mt-0.5">
                {attendanceMetrics.presentEmployees}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {attendanceMetrics.totalLogEntries} lượt chấm công
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                onNavigateTab('attendance', {
                  subTab: 'logs',
                  dateFrom: dateRange.from,
                  dateTo: dateRange.to,
                })
              }
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Đi muộn</div>
              <div
                className={`text-lg font-bold tabular-nums leading-tight mt-0.5 ${
                  attendanceMetrics.lateCount > 0 ? 'text-amber-700' : 'text-slate-800'
                }`}
              >
                {attendanceMetrics.lateCount}
              </div>
              <div className="text-[11px] text-slate-500">lượt trễ ca</div>
            </button>

            <button
              type="button"
              onClick={() => setActionFilter((prev) => (prev === 'NO_CHECKOUT' ? 'ALL' : 'NO_CHECKOUT'))}
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Chưa check-out</div>
              <div
                className={`text-lg font-bold tabular-nums leading-tight mt-0.5 ${
                  attendanceMetrics.noCheckoutCount > 0 ? 'text-amber-700' : 'text-slate-800'
                }`}
              >
                {attendanceMetrics.noCheckoutCount}
              </div>
              <div className="text-[11px] text-slate-500">lượt thiếu giờ ra</div>
            </button>

            <button
              type="button"
              onClick={() => setActionFilter((prev) => (prev === 'ABSENT' ? 'ALL' : 'ABSENT'))}
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Vắng chưa có đơn</div>
              <div
                className={`text-lg font-bold tabular-nums leading-tight mt-0.5 ${
                  attendanceMetrics.absentCount > 0 ? 'text-rose-600' : 'text-slate-800'
                }`}
              >
                {attendanceMetrics.absentCount}
              </div>
              <div className="text-[11px] text-slate-500">
                {filterProject !== 'ALL' ? 'Không áp dụng lọc dự án' : 'ngày công chưa đơn'}
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                onNavigateTab('attendance', {
                  subTab: 'logs',
                  dateFrom: dateRange.from,
                  dateTo: dateRange.to,
                })
              }
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">VP / Công trường / Công tác</div>
              {attendanceMetrics.hasLocationClassification ? (
                <>
                  <div className="text-sm font-bold text-slate-800 tabular-nums leading-tight mt-1">
                    {attendanceMetrics.officeCount} / {attendanceMetrics.fieldCount} / {attendanceMetrics.remoteCount}
                  </div>
                  <div className="text-[11px] text-slate-500">theo lượt check-in</div>
                </>
              ) : (
                <div className="text-xs font-medium text-slate-500 mt-1.5">Chưa có dữ liệu phân loại</div>
              )}
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('adjustment')}
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Chấm công bù chờ duyệt</div>
              <div
                className={`text-lg font-bold tabular-nums leading-tight mt-0.5 ${
                  attendanceMetrics.pendingAdjustmentsCount > 0 ? 'text-[#002060]' : 'text-slate-800'
                }`}
              >
                {attendanceMetrics.pendingAdjustmentsCount}
              </div>
              <div className="text-[11px] text-slate-500">yêu cầu chờ xử lý</div>
            </button>
          </section>

          {/* 3. Khu "Cần xử lý" */}
          <section className="bg-white">
            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                  Cần xử lý ({filteredActionQueue.length})
                </h2>
                {actionFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setActionFilter('ALL')}
                    className="text-[11px] text-rose-600 font-semibold hover:underline cursor-pointer"
                  >
                    Bỏ lọc nhanh ✕
                  </button>
                )}
              </div>
              <div className="inline-flex items-center border-b border-slate-200 flex-wrap text-xs">
                {(
                  [
                    { id: 'ALL', label: 'Tất cả' },
                    { id: 'PENDING_LEAVE', label: 'Nghỉ chờ duyệt' },
                    { id: 'PENDING_ADJ', label: 'Bù công chờ duyệt' },
                    { id: 'NO_CHECKOUT', label: 'Chưa check-out' },
                    { id: 'ABSENT', label: 'Vắng chưa đơn' },
                    { id: 'GPS_ISSUE', label: 'Lỗi GPS' },
                    { id: 'REJECTED', label: 'Bị từ chối' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActionFilter(f.id)}
                    className={`px-2.5 py-1 -mb-px border-b-2 text-[11px] whitespace-nowrap cursor-pointer transition-colors ${
                      actionFilter === f.id
                        ? 'border-[#002060] text-[#002060] font-bold'
                        : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredActionQueue.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                Không có vấn đề chấm công hoặc đơn từ cần xử lý trong kỳ
              </div>
            ) : (
              <>
                {/* Mobile CẦN XỬ LÝ Cards List (Flush Zero-Margin) */}
                <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
                  {actionPagination.displayedItems.map((row) => (
                    <div
                      key={row.key}
                      onClick={row.onOpen}
                      className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer"
                    >
                      {/* Row 1: Employee Name + Department + Date */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="font-bold text-slate-900 text-sm truncate">
                            {row.employeeName}
                          </span>
                          <span className="text-[11px] text-slate-500 truncate">
                            {row.department}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500 tabular-nums shrink-0 font-medium">
                          {formatDateVN(row.date)}
                        </span>
                      </div>

                      {/* Row 2: Issue Type + Shift + Action Button */}
                      <div className="flex items-center justify-between gap-2 mt-1.5 text-xs">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className={`font-semibold text-xs ${
                            row.statusTone === 'rose'
                              ? 'text-rose-600'
                              : row.statusTone === 'amber'
                              ? 'text-amber-700'
                              : row.statusTone === 'blue'
                              ? 'text-[#002060]'
                              : 'text-slate-600'
                          }`}>
                            {row.issueType}
                          </span>
                          <span className="text-[11px] text-slate-500 shrink-0">• {row.shiftName}</span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            row.onOpen();
                          }}
                          className="text-[#002060] font-bold text-xs hover:underline shrink-0 flex items-center gap-0.5"
                        >
                          <span>Xử lý</span>
                          <span className="material-symbols-outlined text-sm">chevron_right</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table View */}
                <div
                  onScroll={actionPagination.handleScroll}
                  className="hidden md:block overflow-x-auto overflow-y-auto max-h-[380px]"
                >
                  <table className="hidden md:table w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Nhân sự</th>
                        <th className="py-2 px-3">Phòng ban</th>
                        <th className="py-2 px-3 whitespace-nowrap">Ngày</th>
                        <th className="py-2 px-3">Loại vấn đề</th>
                        <th className="py-2 px-3">Ca làm</th>
                        <th className="py-2 px-3">Trạng thái</th>
                        <th className="py-2 px-3">Người phụ trách</th>
                        <th className="py-2 px-2 text-center w-[56px]">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {actionPagination.displayedItems.map((row) => (
                        <tr
                          key={row.key}
                          onClick={row.onOpen}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">
                            {row.employeeName}
                          </td>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{row.department}</td>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap tabular-nums">
                            {formatDateVN(row.date)}
                          </td>
                          <td className="py-2 px-3 text-slate-800">{row.issueType}</td>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{row.shiftName}</td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                row.statusTone === 'rose'
                                  ? 'text-rose-600'
                                  : row.statusTone === 'amber'
                                  ? 'text-amber-700'
                                  : row.statusTone === 'blue'
                                  ? 'text-[#002060]'
                                  : 'text-slate-500'
                              }`}
                            >
                              {row.statusLabel}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{row.assigneeName}</td>
                          <td className="py-2 px-2 text-center w-[56px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <RowActionMenu
                              items={[
                                {
                                  key: 'open_detail',
                                  label: 'Xem chi tiết / Xử lý',
                                  icon: 'visibility',
                                  onClick: () => row.onOpen(),
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter pagination={actionPagination} unitLabel="mục" />
              </>
            )}
          </section>

          {/* 4. Biểu đồ dữ liệu thật */}
          <section className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-white">
            {/* A. Có mặt - Vắng - Đi muộn */}
            <div className="p-2.5 flex flex-col">
              <div className="mb-1.5 border-l-[3px] border-l-[#002060] pl-2">
                <div className="text-[11px] font-bold text-slate-900 uppercase tracking-tight">
                  A. Có mặt – Vắng – Đi muộn
                </div>
              </div>
              {!dailyTrendChart.hasEnoughHistory ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Chưa đủ dữ liệu lịch sử chấm công
                </div>
              ) : (
                <div className="h-[190px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dailyTrendChart.rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '0px',
                          border: '1px solid #cbd5e1',
                          boxShadow: 'none',
                          fontSize: '11px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '10px' }} />
                      <Area isAnimationActive={false} type="monotone" dataKey="present" name="Có mặt" stroke={NAVY} fill={NAVY} fillOpacity={0.12} strokeWidth={2} />
                      <Area isAnimationActive={false} type="monotone" dataKey="late" name="Đi muộn" stroke="#d97706" fill="#d97706" fillOpacity={0.12} strokeWidth={2} />
                      <Area isAnimationActive={false} type="monotone" dataKey="absent" name="Vắng chưa đơn" stroke="#dc2626" fill="#dc2626" fillOpacity={0.12} strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* B. Hình thức làm việc */}
            <div className="p-3 flex flex-col">
              <div className="mb-2">
                <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">
                  B. Hình thức làm việc
                </div>
                <div className="text-[11px] text-slate-500">Theo trường hình thức của log chấm công</div>
              </div>
              {workLocationBreakdown.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Chưa có dữ liệu chấm công trong kỳ
                </div>
              ) : (
                <div className="space-y-2.5 mt-1">
                  {workLocationBreakdown.map((item) => (
                    <div key={item.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">{item.label}</span>
                        <span className="tabular-nums font-bold text-slate-800">
                          {item.count} lượt ({item.pct}%)
                        </span>
                      </div>
                      <div className="w-full h-1 bg-slate-100 overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${item.pct}%`,
                            backgroundColor:
                              item.key === 'office'
                                ? NAVY
                                : item.key === 'field'
                                ? '#2563eb'
                                : item.key === 'remote'
                                ? '#0f766e'
                                : '#94a3b8',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* C. Nghỉ phép theo loại */}
            <div className="p-3 flex flex-col">
              <div className="mb-2">
                <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">
                  C. Nghỉ phép theo loại
                </div>
                <div className="text-[11px] text-slate-500">Tổng hợp theo số ngày nghỉ phát sinh trong kỳ</div>
              </div>
              {leaveByTypeBreakdown.rows.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Chưa có phát sinh nghỉ phép trong kỳ
                </div>
              ) : (
                <div className="space-y-2.5 mt-1">
                  {leaveByTypeBreakdown.rows.map((item) => {
                    const widthPct =
                      leaveByTypeBreakdown.maxDays > 0
                        ? Math.max(4, Math.round((item.days / leaveByTypeBreakdown.maxDays) * 100))
                        : 0;
                    return (
                      <div
                        key={item.type}
                        onClick={() => onNavigateTab('leave')}
                        className="space-y-1 cursor-pointer hover:bg-slate-50/70 p-0.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700 truncate pr-2">{item.type}</span>
                          <span className="tabular-nums font-bold text-[#002060] whitespace-nowrap">
                            {item.days} ngày ({item.count} đơn)
                          </span>
                        </div>
                        <div className="w-full h-1 bg-slate-100 overflow-hidden">
                          <div className="h-full bg-[#002060]" style={{ width: `${widthPct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 5. Phần lương theo phân quyền */}
          <section className="bg-white">
            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                  Kỳ lương tháng {payrollTargetMonthYear.month}/{payrollTargetMonthYear.year}
                </h2>
                <div className="text-[11px] text-slate-500">
                  {isLeaderOrAccountant
                    ? 'Tóm tắt trạng thái bảng lương toàn công ty theo bộ lọc'
                    : canFilterByScope || managedProjectIds.size > 0
                    ? 'Dữ liệu kỳ lương trong phạm vi phân quyền'
                    : 'Kỳ lương cá nhân của bạn'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('payroll')}
                className="text-xs font-semibold text-[#002060] hover:underline cursor-pointer"
              >
                Mở Bảng lương →
              </button>
            </div>

            {payrollLoading ? (
              <div className="px-3 py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                <span className="w-4 h-4 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
                <span>Đang tải kỳ lương...</span>
              </div>
            ) : payrollError ? (
              <div className="p-5 text-center text-xs text-rose-600">{payrollError}</div>
            ) : scopedPayrolls.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                Chưa có bảng lương hoặc kỳ lương được lập cho tháng {payrollTargetMonthYear.month}/{payrollTargetMonthYear.year}
              </div>
            ) : (
              <>
                {isLeaderOrAccountant && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200">
                    <div className="px-3 py-2">
                      <div className="text-[11px] text-slate-500">Nháp</div>
                      <div className="text-base font-bold text-slate-700 tabular-nums">{payrollSummary.draft}</div>
                    </div>
                    <div className="px-3 py-2">
                      <div className="text-[11px] text-slate-500">Chờ duyệt / Ký</div>
                      <div className="text-base font-bold text-amber-700 tabular-nums">{payrollSummary.pendingApproval}</div>
                    </div>
                    <div className="px-3 py-2">
                      <div className="text-[11px] text-slate-500">Đã khóa</div>
                      <div className="text-base font-bold text-[#002060] tabular-nums">{payrollSummary.locked}</div>
                    </div>
                    <div className="px-3 py-2">
                      <div className="text-[11px] text-slate-500">Đã chi</div>
                      <div className="text-base font-bold text-emerald-700 tabular-nums">{payrollSummary.paid}</div>
                    </div>
                    <div className="px-3 py-2 col-span-2 sm:col-span-1">
                      <div className="text-[11px] text-slate-500">Tổng thực lĩnh</div>
                      <div className="text-sm font-bold text-[#002060] tabular-nums mt-0.5">
                        {formatCurrency(payrollSummary.totalNet)}
                      </div>
                    </div>
                  </div>
                )}

                <div
                  onScroll={payrollPagination.handleScroll}
                  className="overflow-x-auto overflow-y-auto max-h-[360px]"
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Nhân sự</th>
                        <th className="py-2 px-3">Phòng ban</th>
                        <th className="py-2 px-3 text-right">Công thực tế</th>
                        <th className="py-2 px-3 text-right">Tổng công quy đổi</th>
                        <th className="py-2 px-3 text-right">Thực lĩnh</th>
                        <th className="py-2 px-3">Xác nhận NV</th>
                        <th className="py-2 px-3">Trạng thái kỳ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payrollPagination.displayedItems.map((p) => {
                        const periodState =
                          p.paymentStatus === 'paid'
                            ? 'Đã chi'
                            : p.isLocked
                            ? 'Đã khóa'
                            : p.signatureStatus === 'signed' || p.signatureStatus === 'disputed'
                            ? 'Chờ duyệt'
                            : 'Nháp';
                        const signLabel =
                          p.signatureStatus === 'signed'
                            ? 'Đã ký'
                            : p.signatureStatus === 'disputed'
                            ? 'Có thắc mắc'
                            : 'Chưa ký';
                        return (
                          <tr
                            key={p.id}
                            onClick={() => onNavigateTab('payroll')}
                            className="hover:bg-slate-50 cursor-pointer"
                          >
                            <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">{p.userName}</td>
                            <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{p.department || '-'}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{p.actualWorkingDays}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{p.totalEquivalentDays}</td>
                            <td className="py-2 px-3 text-right font-bold text-[#002060] tabular-nums whitespace-nowrap">
                              {formatCurrency(p.netSalary)}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <span
                                className={`font-semibold ${
                                  p.signatureStatus === 'signed'
                                    ? 'text-emerald-700'
                                    : p.signatureStatus === 'disputed'
                                    ? 'text-rose-600'
                                    : 'text-slate-500'
                                }`}
                              >
                                {signLabel}
                              </span>
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap font-semibold text-slate-700">{periodState}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter pagination={payrollPagination} unitLabel="nhân sự" />
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
};
