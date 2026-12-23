import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  SafeAreaView,
} from 'react-native';
import { api } from '../services/apiSupabase';
import { useAuthStore } from '../services/authStore';
import {
  AttendanceAdjustmentRequest,
  AttendanceLog,
  Department,
  Engineer,
  LeaveRequest,
  Project,
} from '../types';

type PeriodPreset = 'today' | '7d' | 'month';
type ActionFilter =
  | 'ALL'
  | 'PENDING_LEAVE'
  | 'PENDING_ADJ'
  | 'NO_CHECKOUT'
  | 'ABSENT'
  | 'GPS_ISSUE'
  | 'REJECTED';

const NAVY = '#002060';
const BLUE = '#2563eb';
const AMBER = '#d97706';
const RED = '#dc2626';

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

function isPendingStatus(status?: string): boolean {
  const s = String(status || '').toUpperCase();
  return s === 'PENDING' || s === 'PENDING_STEP1' || s === 'APPROVED_STEP1';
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

interface ActionQueueRow {
  key: string;
  category: ActionFilter;
  person: string;
  department: string;
  date: string;
  issueType: string;
  shift: string;
  status: string;
  statusColor: string;
  statusBg: string;
  owner: string;
  detailNote?: string;
}

const ACTION_CHIPS: { id: ActionFilter; label: string }[] = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'PENDING_LEAVE', label: 'Nghỉ chờ duyệt' },
  { id: 'PENDING_ADJ', label: 'Bù công chờ duyệt' },
  { id: 'NO_CHECKOUT', label: 'Chưa check-out' },
  { id: 'ABSENT', label: 'Vắng chưa đơn' },
  { id: 'GPS_ISSUE', label: 'Lỗi GPS' },
  { id: 'REJECTED', label: 'Bị từ chối' },
];

export const AttendanceOverviewScreen = () => {
  const user = useAuthStore((s) => s.user);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [adjustments, setAdjustments] = useState<AttendanceAdjustmentRequest[]>([]);
  const [engineers, setEngineers] = useState<Engineer[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(false);

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('month');
  const [filterProject, setFilterProject] = useState<string>('ALL');
  const [actionFilter, setActionFilter] = useState<ActionFilter>('ALL');
  const [showAllActions, setShowAllActions] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [selectedAction, setSelectedAction] = useState<ActionQueueRow | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [logRes, leaveRes, adjRes, engRes, projRes, deptRes] = await Promise.all([
        api.attendance.getAll().catch(() => []),
        api.leaves.getAll().catch(() => []),
        api.adjustments.getAll().catch(() => []),
        api.engineers.getAll().catch(() => []),
        api.projects.getAll().catch(() => []),
        api.departments.getAll().catch(() => []),
      ]);
      setLogs((logRes || []) as AttendanceLog[]);
      setLeaves((leaveRes || []) as LeaveRequest[]);
      setAdjustments((adjRes || []) as AttendanceAdjustmentRequest[]);
      setEngineers((engRes || []) as Engineer[]);
      setProjects((projRes || []) as Project[]);
      setDepartments((deptRes || []) as Department[]);
    } catch (e) {
      console.error('Failed to fetch attendance overview:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const now = useMemo(() => new Date(), []);
  const todayStr = toDayStr(now.toISOString());

  const dateRange = useMemo(() => {
    if (periodPreset === 'today') return { from: todayStr, to: todayStr };
    if (periodPreset === '7d') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      return { from: toDayStr(d.toISOString()), to: todayStr };
    }
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: toDayStr(start.toISOString()), to: todayStr };
  }, [periodPreset, now, todayStr]);

  const canViewAll = useMemo(() => {
    if (!user) return false;
    const role = String(user.role || '').toLowerCase();
    const title = String(user.title || '').toLowerCase();
    return (
      role === 'admin' ||
      role === 'pm' ||
      role === 'accountant' ||
      title.includes('giám đốc') ||
      title.includes('kế toán') ||
      (user.permissions || []).includes('MANAGE_PAYROLL')
    );
  }, [user]);

  const departmentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    departments.forEach((d) => {
      if (d.id) map.set(String(d.id), d.name);
      if (d.code) map.set(String(d.code), d.name);
    });
    return map;
  }, [departments]);

  const engineerLookup = useMemo(() => {
    const byId = new Map<string, Engineer>();
    const byName = new Map<string, Engineer>();
    engineers.forEach((e) => {
      if (e.id) byId.set(normalizeId(e.id), e);
      if (e.name) byName.set(e.name.trim().toLowerCase(), e);
    });
    return { byId, byName };
  }, [engineers]);

  const resolveEngineer = useCallback(
    (userId?: string, userName?: string) => {
      if (userId) {
        const hit = engineerLookup.byId.get(normalizeId(userId));
        if (hit) return hit;
      }
      if (userName) return engineerLookup.byName.get(userName.trim().toLowerCase());
      return undefined;
    },
    [engineerLookup]
  );

  const getDeptLabel = useCallback(
    (userId?: string, userName?: string) => {
      const eng = resolveEngineer(userId, userName);
      if (!eng?.departmentId) return '—';
      return departmentNameMap.get(String(eng.departmentId)) || String(eng.departmentId);
    },
    [resolveEngineer, departmentNameMap]
  );

  const scopedEngineers = useMemo(() => {
    const active = engineers.filter((e) => e.isActive !== false);
    if (canViewAll) return active;
    const uid = normalizeId(user?.id);
    const uname = String(user?.name || '').trim().toLowerCase();
    return active.filter(
      (e) =>
        normalizeId(e.id) === uid ||
        (uname && e.name && e.name.trim().toLowerCase() === uname)
    );
  }, [engineers, canViewAll, user]);

  const matchesScope = useCallback(
    (userId?: string, userName?: string, projectId?: string) => {
      if (!canViewAll) {
        const uid = normalizeId(user?.id);
        const uname = String(user?.name || '').trim().toLowerCase();
        const matchUser =
          (userId && normalizeId(userId) === uid) ||
          (userName && uname && userName.trim().toLowerCase() === uname);
        if (!matchUser) return false;
      }
      if (filterProject !== 'ALL') {
        const proj = projects.find((p) => String(p.id) === filterProject || String(p.code) === filterProject);
        const matchesProj =
          String(projectId || '') === filterProject ||
          (proj && (String(projectId || '') === String(proj.id) || String(projectId || '') === String(proj.code)));
        if (!matchesProj) return false;
      }
      return true;
    },
    [canViewAll, user, filterProject, projects]
  );

  const periodLogs = useMemo(
    () =>
      logs.filter((l) => {
        const day = toDayStr(l.checkInTime);
        if (!day || day < dateRange.from || day > dateRange.to) return false;
        return matchesScope(l.userId, l.userName, l.projectId);
      }),
    [logs, dateRange, matchesScope]
  );

  const periodLeaves = useMemo(
    () =>
      leaves.filter((l) => {
        const start = toDayStr(l.startDate || l.createdAt);
        const end = toDayStr(l.endDate || l.startDate || l.createdAt);
        if (!start) return false;
        if (end < dateRange.from || start > dateRange.to) return false;
        return matchesScope(l.userId, l.userName);
      }),
    [leaves, dateRange, matchesScope]
  );

  const periodAdjustments = useMemo(
    () =>
      adjustments.filter((a) => {
        const day = toDayStr(a.adjustmentDate || a.createdAt);
        if (!day || day < dateRange.from || day > dateRange.to) return false;
        return matchesScope(a.userId, a.userName, a.projectId);
      }),
    [adjustments, dateRange, matchesScope]
  );

  const workingDaysInPeriod = useMemo(() => {
    const endCap = dateRange.to > todayStr ? todayStr : dateRange.to;
    if (!dateRange.from || !endCap || dateRange.from > endCap) return [];
    const list: string[] = [];
    const cur = new Date(`${dateRange.from}T00:00:00`);
    const end = new Date(`${endCap}T00:00:00`);
    let safety = 0;
    while (cur <= end && safety < 62) {
      if (cur.getDay() !== 0) list.push(toDayStr(cur.toISOString()));
      cur.setDate(cur.getDate() + 1);
      safety++;
    }
    return list;
  }, [dateRange, todayStr]);

  const absentWithoutLeaveRows = useMemo(() => {
    if (filterProject !== 'ALL') return [];
    const rows: { emp: Engineer; date: string }[] = [];
    workingDaysInPeriod.forEach((day) => {
      scopedEngineers.forEach((emp) => {
        const empId = normalizeId(emp.id);
        const empName = String(emp.name || '').trim().toLowerCase();

        const hasLog = logs.some((l) => {
          if (toDayStr(l.checkInTime) !== day) return false;
          return (
            normalizeId(l.userId) === empId ||
            (empName && String(l.userName || '').trim().toLowerCase() === empName)
          );
        });
        if (hasLog) return;

        const hasLeave = leaves.some((lv) => {
          if (isRejectedStatus(lv.status)) return false;
          const s = toDayStr(lv.startDate);
          const e = toDayStr(lv.endDate || lv.startDate);
          if (!s || day < s || day > e) return false;
          return (
            normalizeId(lv.userId) === empId ||
            (empName && String(lv.userName || '').trim().toLowerCase() === empName)
          );
        });
        if (hasLeave) return;

        const hasAdj = adjustments.some((adj) => {
          if (isRejectedStatus(adj.status)) return false;
          if (toDayStr(adj.adjustmentDate) !== day) return false;
          return (
            normalizeId(adj.userId) === empId ||
            (empName && String(adj.userName || '').trim().toLowerCase() === empName)
          );
        });
        if (hasAdj) return;

        rows.push({ emp, date: day });
      });
    });
    return rows;
  }, [workingDaysInPeriod, scopedEngineers, logs, leaves, adjustments, filterProject]);

  // Metrics
  const metrics = useMemo(() => {
    const presentUsers = new Set<string>();
    let lateCount = 0;
    let noCheckoutCount = 0;
    let officeCount = 0;
    let fieldCount = 0;
    let remoteCount = 0;

    periodLogs.forEach((l) => {
      const key = normalizeId(l.userId) || String(l.userName || '').trim().toLowerCase();
      if (key) presentUsers.add(key);
      if (l.shiftStatus === 'late' || (l.shiftLateMinutes && l.shiftLateMinutes > 0)) lateCount++;
      if (l.checkInTime && !l.checkOutTime) noCheckoutCount++;
      if (l.workLocationType === 'office') officeCount++;
      else if (l.workLocationType === 'field') fieldCount++;
      else if (l.workLocationType === 'remote') remoteCount++;
    });

    const pendingAdjustments = periodAdjustments.filter((a) => isPendingStatus(a.status)).length;
    return {
      presentCount: presentUsers.size,
      totalLogs: periodLogs.length,
      lateCount,
      noCheckoutCount,
      absentCount: absentWithoutLeaveRows.length,
      officeCount,
      fieldCount,
      remoteCount,
      pendingAdjustments,
    };
  }, [periodLogs, periodAdjustments, absentWithoutLeaveRows]);

  // Action Queue
  const allActionRows: ActionQueueRow[] = useMemo(() => {
    const rows: ActionQueueRow[] = [];

    periodLeaves.forEach((lv) => {
      if (isPendingStatus(lv.status)) {
        rows.push({
          key: `lv-pend-${lv.id}`,
          category: 'PENDING_LEAVE',
          person: lv.userName,
          department: getDeptLabel(lv.userId, lv.userName),
          date: toDayStr(lv.startDate),
          issueType: `Xin nghỉ: ${lv.leaveType}`,
          shift: `${lv.totalDays} ngày`,
          status: 'Chờ duyệt',
          statusColor: '#b45309',
          statusBg: '#fef3c7',
          owner: lv.reviewerName || 'Quản lý',
          detailNote: lv.reason,
        });
      } else if (isRejectedStatus(lv.status)) {
        rows.push({
          key: `lv-rej-${lv.id}`,
          category: 'REJECTED',
          person: lv.userName,
          department: getDeptLabel(lv.userId, lv.userName),
          date: toDayStr(lv.startDate),
          issueType: `Đơn nghỉ: ${lv.leaveType}`,
          shift: `${lv.totalDays} ngày`,
          status: 'Bị từ chối',
          statusColor: '#b91c1c',
          statusBg: '#fee2e2',
          owner: lv.reviewerName || 'Quản lý',
          detailNote: lv.reviewNote || lv.reason,
        });
      }
    });

    periodAdjustments.forEach((adj) => {
      if (isPendingStatus(adj.status)) {
        rows.push({
          key: `adj-pend-${adj.id}`,
          category: 'PENDING_ADJ',
          person: adj.userName,
          department: getDeptLabel(adj.userId, adj.userName),
          date: toDayStr(adj.adjustmentDate),
          issueType: `Bù công: ${adj.adjustmentType}`,
          shift: 'Bổ sung',
          status: 'Chờ duyệt',
          statusColor: '#b45309',
          statusBg: '#fef3c7',
          owner: adj.reviewerName || 'Quản lý',
          detailNote: adj.reason,
        });
      } else if (isRejectedStatus(adj.status)) {
        rows.push({
          key: `adj-rej-${adj.id}`,
          category: 'REJECTED',
          person: adj.userName,
          department: getDeptLabel(adj.userId, adj.userName),
          date: toDayStr(adj.adjustmentDate),
          issueType: `Bù công: ${adj.adjustmentType}`,
          shift: 'Bổ sung',
          status: 'Bị từ chối',
          statusColor: '#b91c1c',
          statusBg: '#fee2e2',
          owner: adj.reviewerName || 'Quản lý',
          detailNote: adj.reviewNote || adj.reason,
        });
      }
    });

    periodLogs.forEach((l) => {
      const day = toDayStr(l.checkInTime);
      if (l.checkInTime && !l.checkOutTime) {
        rows.push({
          key: `nco-${l.id}`,
          category: 'NO_CHECKOUT',
          person: l.userName,
          department: getDeptLabel(l.userId, l.userName),
          date: day,
          issueType: 'Check-in chưa check-out',
          shift: l.attendanceType === 'shift' ? l.shiftName || 'Theo ca' : 'Theo giờ',
          status: 'Thiếu check-out',
          statusColor: '#b45309',
          statusBg: '#fef3c7',
          owner: l.userName,
          detailNote: l.notes || (l.projectName ? `Dự án: ${l.projectName}` : 'Chưa ghi nhận giờ ra.'),
        });
      }
      if (l.checkInWithinRadius === false) {
        rows.push({
          key: `gps-${l.id}`,
          category: 'GPS_ISSUE',
          person: l.userName,
          department: getDeptLabel(l.userId, l.userName),
          date: day,
          issueType: 'Check-in ngoài bán kính GPS',
          shift: l.attendanceType === 'shift' ? l.shiftName || 'Theo ca' : 'Theo giờ',
          status: 'Lỗi GPS',
          statusColor: '#b91c1c',
          statusBg: '#fee2e2',
          owner: l.userName,
          detailNote: l.checkInLocationName || 'Vị trí chấm công ngoài phạm vi cho phép.',
        });
      }
    });

    absentWithoutLeaveRows.forEach((item) => {
      rows.push({
        key: `abs-${item.emp.id}-${item.date}`,
        category: 'ABSENT',
        person: item.emp.name,
        department: getDeptLabel(item.emp.id, item.emp.name),
        date: item.date,
        issueType: 'Vắng chưa có đơn hợp lệ',
        shift: '-',
        status: 'Chưa có công / đơn',
        statusColor: '#b91c1c',
        statusBg: '#ffe4e6',
        owner: item.emp.name,
        detailNote: 'Không tìm thấy lượt check-in, đơn nghỉ phép hoặc yêu cầu bù công trong ngày này.',
      });
    });

    const priority: Record<ActionFilter, number> = {
      PENDING_LEAVE: 1,
      PENDING_ADJ: 2,
      GPS_ISSUE: 3,
      NO_CHECKOUT: 4,
      ABSENT: 5,
      REJECTED: 6,
      ALL: 99,
    };

    return rows.sort((a, b) => {
      const pDiff = priority[a.category] - priority[b.category];
      if (pDiff !== 0) return pDiff;
      return b.date.localeCompare(a.date);
    });
  }, [periodLeaves, periodAdjustments, periodLogs, absentWithoutLeaveRows, getDeptLabel]);

  const filteredActions = useMemo(
    () =>
      actionFilter === 'ALL'
        ? allActionRows
        : allActionRows.filter((r) => r.category === actionFilter),
    [allActionRows, actionFilter]
  );

  const visibleActions = showAllActions ? filteredActions : filteredActions.slice(0, 6);

  // Chart A: Present - Absent - Late by working day
  const dailySeries = useMemo(() => {
    const days = workingDaysInPeriod.slice(-14);
    const rows = days.map((day) => {
      const dayLogs = periodLogs.filter((l) => toDayStr(l.checkInTime) === day);
      const present = new Set(
        dayLogs.map((l) => normalizeId(l.userId) || String(l.userName || '').trim().toLowerCase())
      ).size;
      const late = dayLogs.filter(
        (l) => l.shiftStatus === 'late' || (l.shiftLateMinutes && l.shiftLateMinutes > 0)
      ).length;
      const absent = absentWithoutLeaveRows.filter((r) => r.date === day).length;
      return {
        day,
        label: `${day.slice(8, 10)}/${day.slice(5, 7)}`,
        present,
        late,
        absent,
        total: present + late + absent,
      };
    });
    const maxTotal = Math.max(1, ...rows.map((r) => r.total));
    return { rows, maxTotal };
  }, [workingDaysInPeriod, periodLogs, absentWithoutLeaveRows]);

  // Chart B: Work location types
  const workLocationRows = useMemo(() => {
    const total = metrics.officeCount + metrics.fieldCount + metrics.remoteCount;
    const rows = [
      { label: 'Văn phòng', count: metrics.officeCount, color: NAVY },
      { label: 'Công trường', count: metrics.fieldCount, color: BLUE },
      { label: 'Công tác', count: metrics.remoteCount, color: AMBER },
    ].filter((r) => r.count > 0);
    return { rows, total };
  }, [metrics]);

  // Chart C: Leave by type
  const leaveByTypeRows = useMemo(() => {
    const map = new Map<string, number>();
    periodLeaves.forEach((lv) => {
      if (isRejectedStatus(lv.status)) return;
      const t = String(lv.leaveType || 'Khác');
      map.set(t, (map.get(t) || 0) + Number(lv.totalDays || 1));
    });
    const rows = Array.from(map.entries())
      .map(([label, days]) => ({ label, days }))
      .sort((a, b) => b.days - a.days);
    const maxDays = Math.max(1, ...rows.map((r) => r.days));
    return { rows, maxDays };
  }, [periodLeaves]);

  const selectedProjectLabel =
    filterProject === 'ALL'
      ? 'Tất cả dự án'
      : projects.find((p) => String(p.id) === filterProject || String(p.code) === filterProject)?.name ||
        filterProject;

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.breadcrumbRow}>
          <View style={styles.titleAccentBar} />
          <Text style={styles.headerTitle}>CÔNG VÀ LƯƠNG</Text>
          <Text style={styles.headerSub}>› Tổng quan</Text>
        </View>
        <Text style={styles.periodText}>
          Kỳ: {formatDateVN(dateRange.from)} – {formatDateVN(dateRange.to)}
        </Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchAll} colors={[NAVY]} />}
      >
        {/* Filters */}
        <View style={styles.sectionCard}>
          <View style={styles.presetRow}>
            {([
              { id: 'today', label: 'Hôm nay' },
              { id: '7d', label: '7 ngày' },
              { id: 'month', label: 'Tháng này' },
            ] as { id: PeriodPreset; label: string }[]).map((p) => (
              <TouchableOpacity
                key={p.id}
                style={[styles.presetChip, periodPreset === p.id && styles.presetChipActive]}
                onPress={() => setPeriodPreset(p.id)}
              >
                <Text style={[styles.presetChipText, periodPreset === p.id && styles.presetChipTextActive]}>
                  {p.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity style={styles.dropdownBtn} onPress={() => setProjectPickerOpen(true)}>
            <Text style={styles.dropdownText} numberOfLines={1}>{selectedProjectLabel}</Text>
            <Text style={styles.dropdownArrow}>▾</Text>
          </TouchableOpacity>
        </View>

        {/* KPI Grid (2x3) */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Có mặt (nhân sự)</Text>
            <Text style={styles.kpiValue}>{metrics.presentCount}</Text>
            <Text style={styles.kpiSub}>{metrics.totalLogs} lượt chấm công</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Đi muộn</Text>
            <Text style={styles.kpiValue}>{metrics.lateCount}</Text>
            <Text style={styles.kpiSub}>Lượt trễ ca</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Chưa check-out</Text>
            <Text style={[styles.kpiValue, metrics.noCheckoutCount > 0 && { color: AMBER }]}>
              {metrics.noCheckoutCount}
            </Text>
            <Text style={styles.kpiSub}>Lượt thiếu giờ ra</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Vắng chưa có đơn</Text>
            <Text style={[styles.kpiValue, metrics.absentCount > 0 && { color: RED }]}>
              {metrics.absentCount}
            </Text>
            <Text style={styles.kpiSub}>ngày công chưa đơn</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>VP / Công trường / Công tác</Text>
            <Text style={[styles.kpiValue, { fontSize: 17 }]}>
              {metrics.officeCount} / {metrics.fieldCount} / {metrics.remoteCount}
            </Text>
            <Text style={styles.kpiSub}>theo lượt check-in</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Chấm công bù chờ duyệt</Text>
            <Text style={styles.kpiValue}>{metrics.pendingAdjustments}</Text>
            <Text style={styles.kpiSub}>yêu cầu chờ xử lý</Text>
          </View>
        </View>

        {/* CẦN XỬ LÝ */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>CẦN XỬ LÝ ({filteredActions.length})</Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipScroll}
          >
            {ACTION_CHIPS.map((c) => (
              <TouchableOpacity
                key={c.id}
                style={[styles.filterChip, actionFilter === c.id && styles.filterChipActive]}
                onPress={() => {
                  setActionFilter(c.id);
                  setShowAllActions(false);
                }}
              >
                <Text
                  style={[styles.filterChipText, actionFilter === c.id && styles.filterChipTextActive]}
                >
                  {c.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {filteredActions.length === 0 ? (
            <Text style={styles.emptyText}>Không có mục nào cần xử lý trong kỳ này.</Text>
          ) : (
            <>
              {visibleActions.map((row) => (
                <TouchableOpacity
                  key={row.key}
                  style={styles.actionItem}
                  activeOpacity={0.7}
                  onPress={() => setSelectedAction(row)}
                >
                  <View style={styles.rowBetween}>
                    <Text style={styles.personText} numberOfLines={1}>{row.person}</Text>
                    <View style={[styles.badge, { backgroundColor: row.statusBg }]}>
                      <Text style={[styles.badgeText, { color: row.statusColor }]}>{row.status}</Text>
                    </View>
                  </View>
                  <Text style={styles.issueText}>{row.issueType}</Text>
                  <View style={styles.actionMetaRow}>
                    <Text style={styles.metaText} numberOfLines={1}>
                      {row.department} • {formatDateVN(row.date)}
                    </Text>
                    <Text style={styles.detailLink}>Chi tiết →</Text>
                  </View>
                </TouchableOpacity>
              ))}

              {filteredActions.length > 6 && (
                <TouchableOpacity
                  style={styles.showMoreBtn}
                  onPress={() => setShowAllActions((v) => !v)}
                >
                  <Text style={styles.showMoreText}>
                    {showAllActions ? 'Thu gọn' : `Xem tất cả (${filteredActions.length})`}
                  </Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </View>

        {/* A. Có mặt – Vắng – Đi muộn */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>A. CÓ MẶT – VẮNG – ĐI MUỘN</Text>
          <Text style={styles.sectionHint}>Số nhân sự/lượt theo ngày làm việc trong kỳ</Text>

          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: NAVY }]} />
              <Text style={styles.legendLabel}>Có mặt</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: RED }]} />
              <Text style={styles.legendLabel}>Vắng</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: AMBER }]} />
              <Text style={styles.legendLabel}>Đi muộn</Text>
            </View>
          </View>

          {dailySeries.rows.length === 0 ? (
            <Text style={styles.emptyText}>Chưa có dữ liệu chấm công trong kỳ</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.barChartWrap}>
                {dailySeries.rows.map((r) => {
                  const pH = r.present > 0 ? Math.max(6, Math.round((r.present / dailySeries.maxTotal) * 96)) : 0;
                  const lH = r.late > 0 ? Math.max(6, Math.round((r.late / dailySeries.maxTotal) * 96)) : 0;
                  const aH = r.absent > 0 ? Math.max(6, Math.round((r.absent / dailySeries.maxTotal) * 96)) : 0;
                  return (
                    <View key={r.day} style={styles.barCol}>
                      <View style={styles.stackedBar}>
                        {aH > 0 && <View style={[styles.barSeg, { height: aH, backgroundColor: RED }]} />}
                        {lH > 0 && <View style={[styles.barSeg, { height: lH, backgroundColor: AMBER }]} />}
                        {pH > 0 && <View style={[styles.barSeg, { height: pH, backgroundColor: NAVY }]} />}
                      </View>
                      <Text style={styles.barLabel}>{r.label}</Text>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          )}
        </View>

        {/* B. Hình thức làm việc */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>B. HÌNH THỨC LÀM VIỆC</Text>
          <Text style={styles.sectionHint}>Theo trường hình thức của log chấm công</Text>
          {workLocationRows.total === 0 ? (
            <Text style={styles.emptyText}>Chưa có dữ liệu phân loại hình thức làm việc</Text>
          ) : (
            workLocationRows.rows.map((r) => {
              const pct = Math.round((r.count / workLocationRows.total) * 100);
              return (
                <View key={r.label} style={styles.progressItem}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.progressLabel}>{r.label}</Text>
                    <Text style={styles.progressValue}>{r.count} lượt ({pct}%)</Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: r.color }]} />
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* C. Nghỉ phép theo loại */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>C. NGHỈ PHÉP THEO LOẠI</Text>
          <Text style={styles.sectionHint}>Tổng hợp theo số ngày nghỉ phát sinh trong kỳ</Text>
          {leaveByTypeRows.rows.length === 0 ? (
            <Text style={styles.emptyText}>Chưa có phát sinh nghỉ phép trong kỳ</Text>
          ) : (
            leaveByTypeRows.rows.map((r) => {
              const pct = Math.max(4, Math.round((r.days / leaveByTypeRows.maxDays) * 100));
              return (
                <View key={r.label} style={styles.progressItem}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.progressLabel}>{r.label}</Text>
                    <Text style={styles.progressValue}>{r.days} ngày</Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: BLUE }]} />
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* Project Picker */}
      <Modal
        visible={projectPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setProjectPickerOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setProjectPickerOpen(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Chọn dự án</Text>
              <TouchableOpacity onPress={() => setProjectPickerOpen(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 360 }}>
              <TouchableOpacity
                style={[styles.pickerOption, filterProject === 'ALL' && styles.pickerOptionActive]}
                onPress={() => {
                  setFilterProject('ALL');
                  setProjectPickerOpen(false);
                }}
              >
                <Text
                  style={[
                    styles.pickerOptionText,
                    filterProject === 'ALL' && styles.pickerOptionTextActive,
                  ]}
                >
                  Tất cả dự án
                </Text>
                {filterProject === 'ALL' && <Text style={{ color: NAVY, fontWeight: '700' }}>✓</Text>}
              </TouchableOpacity>
              {projects.map((p) => (
                <TouchableOpacity
                  key={p.id}
                  style={[
                    styles.pickerOption,
                    filterProject === p.code && styles.pickerOptionActive,
                  ]}
                  onPress={() => {
                    setFilterProject(p.code);
                    setProjectPickerOpen(false);
                  }}
                >
                  <Text
                    style={[
                      styles.pickerOptionText,
                      filterProject === p.code && styles.pickerOptionTextActive,
                    ]}
                  >
                    {p.name || p.code}
                  </Text>
                  {filterProject === p.code && (
                    <Text style={{ color: NAVY, fontWeight: '700' }}>✓</Text>
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Action Detail Modal */}
      <Modal
        visible={!!selectedAction}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedAction(null)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setSelectedAction(null)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.modalSheet}>
            {selectedAction && (
              <>
                <View style={styles.rowBetween}>
                  <View style={[styles.badge, { backgroundColor: selectedAction.statusBg }]}>
                    <Text style={[styles.badgeText, { color: selectedAction.statusColor }]}>
                      {selectedAction.status}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setSelectedAction(null)}>
                    <Text style={styles.modalClose}>✕</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.modalTitle}>{selectedAction.issueType}</Text>
                <DetailRow label="Nhân sự" value={selectedAction.person} />
                <DetailRow label="Phòng ban" value={selectedAction.department} />
                <DetailRow label="Ngày" value={formatDateVN(selectedAction.date)} />
                <DetailRow label="Ca làm / Số ngày" value={selectedAction.shift} />
                <DetailRow label="Người phụ trách" value={selectedAction.owner} />
                <DetailRow label="Chi tiết" value={selectedAction.detailNote || '-'} />
              </>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

const DetailRow = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.detailRow}>
    <Text style={styles.detailLabel}>{label}</Text>
    <Text style={styles.detailValue}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  header: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  breadcrumbRow: { flexDirection: 'row', alignItems: 'center' },
  titleAccentBar: { width: 3, height: 18, backgroundColor: NAVY, borderRadius: 2, marginRight: 8 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: NAVY, letterSpacing: 0.3 },
  headerSub: { fontSize: 14, color: '#64748b', marginLeft: 6 },
  periodText: { fontSize: 11, color: '#64748b', marginTop: 4 },

  scroll: { flex: 1 },
  scrollContent: { padding: 12, paddingBottom: 88, gap: 10 },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  presetRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
  },
  presetChipActive: { backgroundColor: NAVY },
  presetChipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  presetChipTextActive: { color: '#ffffff' },
  dropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  dropdownText: { flex: 1, fontSize: 13, color: '#1e293b', fontWeight: '500' },
  dropdownArrow: { fontSize: 12, color: '#64748b', marginLeft: 6 },

  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiCard: {
    width: '48.6%',
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  kpiLabel: { fontSize: 11, color: '#64748b', marginBottom: 3 },
  kpiValue: { fontSize: 22, fontWeight: '800', color: '#0f172a' },
  kpiSub: { fontSize: 10, color: '#94a3b8', marginTop: 2 },

  sectionTitle: { fontSize: 13, fontWeight: '800', color: NAVY },
  sectionHint: { fontSize: 11, color: '#94a3b8', marginTop: 2 },

  chipScroll: { gap: 6, paddingVertical: 8 },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
  },
  filterChipActive: { backgroundColor: NAVY },
  filterChipText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  filterChipTextActive: { color: '#ffffff' },

  actionItem: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingVertical: 10,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  personText: { fontSize: 13, fontWeight: '700', color: '#0f172a', flexShrink: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  badgeText: { fontSize: 10, fontWeight: '700' },
  issueText: { fontSize: 12, color: '#334155', marginTop: 4 },
  actionMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    gap: 8,
  },
  metaText: { fontSize: 11, color: '#64748b', flex: 1 },
  detailLink: { fontSize: 11, fontWeight: '700', color: NAVY },

  showMoreBtn: {
    marginTop: 6,
    paddingVertical: 8,
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  showMoreText: { fontSize: 12, fontWeight: '700', color: NAVY },

  legendRow: { flexDirection: 'row', gap: 14, marginTop: 8, marginBottom: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 10, height: 10, borderRadius: 2 },
  legendLabel: { fontSize: 11, color: '#475569', fontWeight: '600' },
  barChartWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 126,
    paddingTop: 10,
    paddingHorizontal: 4,
    gap: 10,
  },
  barCol: { alignItems: 'center', minWidth: 26 },
  stackedBar: {
    width: 14,
    height: 96,
    justifyContent: 'flex-end',
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    overflow: 'hidden',
  },
  barSeg: { width: '100%' },
  barLabel: { fontSize: 9, color: '#64748b', marginTop: 4 },

  progressItem: { marginTop: 10 },
  progressLabel: { fontSize: 12, fontWeight: '600', color: '#1e293b', flex: 1 },
  progressValue: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  progressTrack: {
    height: 8,
    backgroundColor: '#e2e8f0',
    borderRadius: 4,
    marginTop: 4,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 4 },

  emptyText: { textAlign: 'center', paddingVertical: 20, color: '#94a3b8', fontSize: 12 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalSheet: { backgroundColor: '#ffffff', borderRadius: 14, padding: 16 },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginTop: 6, marginBottom: 10 },
  modalClose: { fontSize: 18, color: '#64748b', paddingHorizontal: 4 },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    gap: 12,
  },
  detailLabel: { fontSize: 13, color: '#64748b' },
  detailValue: { fontSize: 13, fontWeight: '600', color: '#0f172a', textAlign: 'right', flexShrink: 1 },
  pickerOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  pickerOptionActive: { backgroundColor: '#eff6ff' },
  pickerOptionText: { fontSize: 14, color: '#334155', flex: 1 },
  pickerOptionTextActive: { color: NAVY, fontWeight: '700' },
});
