import React, { useMemo, useState } from 'react';
import { TelemetryRingGauge, BentoPanel } from '../dashboard/TelemetryRingGauge';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';
import { useRealtimeStore } from '../../services/realtimeStore';
import { CustomSelect } from '../common/CustomSelect';
import { useTableDisplay, TablePaginationFooter } from '../common/TablePagination';
import { isTechnicalAdminUser } from '../../utils/taskPermission';
import { RowActionMenu } from '../common/RowActionMenu';
import type { Department, Engineer } from '../../types';

interface PersonnelOverviewTabProps {
  engineers: Engineer[];
  departments: Department[];
  isLoading?: boolean;
  onOpenProfile: (person: Engineer) => void;
  onNavigateList: (filters?: {
    departmentId?: string;
    status?: 'all' | 'active' | 'locked';
    role?: string;
  }) => void;
  onNavigateDepartments: () => void;
}

type StatusFilter = 'all' | 'active' | 'inactive';
type IssueFilter = 'all' | 'unassigned_dept' | 'missing_title' | 'missing_info' | 'inactive_assigned';

function isEmployeeInactive(e: Engineer): boolean {
  return Boolean(e.isLocked || e.isActive === false);
}

function isUnassignedDeptId(dept?: Department, emp?: Engineer): boolean {
  if (dept) {
    return (
      dept.id === 'dept-unassigned' ||
      dept.code?.toUpperCase() === 'PB-UNASSIGNED' ||
      dept.name.trim().toLowerCase() === 'chưa phân phòng'
    );
  }
  if (emp) {
    const id = String(emp.departmentId || '').trim().toLowerCase();
    const code = String(emp.departmentCode || '').trim().toUpperCase();
    const name = String(emp.departmentName || (emp as any).department || '').trim().toLowerCase();
    return (!id && !code && !name) || id === 'dept-unassigned' || code === 'PB-UNASSIGNED' || name === 'chưa phân phòng';
  }
  return false;
}

function normalizeId(val?: string): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/^user-/, '')
    .replace(/^eng-/, '');
}

const NAVY = '#002060';

export const PersonnelOverviewTab: React.FC<PersonnelOverviewTabProps> = ({
  engineers,
  departments,
  isLoading = false,
  onOpenProfile,
  onNavigateList,
  onNavigateDepartments,
}) => {
  const tasks = useRealtimeStore((s) => s.tasks || []);
  const projects = useRealtimeStore((s) => s.projects || []);

  const [filterDept, setFilterDept] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [issueFilter, setIssueFilter] = useState<IssueFilter>('all');
  const [expandedDeptIds, setExpandedDeptIds] = useState<Record<string, boolean>>({});

  const resolveDepartment = (emp: Engineer): Department | undefined => {
    return departments.find(
      (d) =>
        (emp.departmentId && d.id === emp.departmentId) ||
        (emp.departmentCode && d.code.toUpperCase() === emp.departmentCode.toUpperCase()) ||
        (emp.departmentName && d.name.trim().toLowerCase() === emp.departmentName.trim().toLowerCase()) ||
        ((emp as any).department && d.name.trim().toLowerCase() === String((emp as any).department).trim().toLowerCase())
    );
  };

  const getDepartmentLabel = (emp: Engineer): string => {
    const dept = resolveDepartment(emp);
    if (dept && !isUnassignedDeptId(dept)) return dept.name;
    if (isUnassignedDeptId(dept, emp)) return 'Chưa phân phòng';
    return emp.departmentName || (emp as any).department || 'Chưa phân phòng';
  };

  // Nhân sự ngừng hoạt động nhưng vẫn được gán dự án/công việc chưa xong
  const inactiveAssignedSet = useMemo(() => {
    const set = new Set<string>();
    const activeTasksByUser = new Set<string>();
    const activeTaskNamesByUser = new Set<string>();
    tasks.forEach((t) => {
      if (t.isDone || t.status === 'Hoàn thành' || Number(t.progress) >= 100) return;
      if (t.assignedEngineerId) activeTasksByUser.add(normalizeId(t.assignedEngineerId));
      if (t.assignedEngineerName) activeTaskNamesByUser.add(t.assignedEngineerName.trim().toLowerCase());
    });

    const activeProjectManagers = new Set<string>();
    projects.forEach((p) => {
      if (p.status === 'completed') return;
      if (p.managerId) activeProjectManagers.add(normalizeId(p.managerId));
      if (p.managerName) activeProjectManagers.add(p.managerName.trim().toLowerCase());
    });

    engineers.forEach((e) => {
      if (!isEmployeeInactive(e)) return;
      const eid = normalizeId(e.id);
      const ename = String(e.name || '').trim().toLowerCase();
      const hasTask = (eid && activeTasksByUser.has(eid)) || (ename && activeTaskNamesByUser.has(ename));
      const hasProject =
        (eid && activeProjectManagers.has(eid)) ||
        (ename && activeProjectManagers.has(ename)) ||
        (e.managedProjects && e.managedProjects.length > 0) ||
        (e.memberProjects && e.memberProjects.length > 0);
      if (hasTask || hasProject) set.add(e.id);
    });
    return set;
  }, [engineers, tasks, projects]);

  const filteredEngineers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return engineers.filter((e) => {
      if (isTechnicalAdminUser(e)) return false;
      const inactive = isEmployeeInactive(e);
      if (statusFilter === 'active' && inactive) return false;
      if (statusFilter === 'inactive' && !inactive) return false;

      const dept = resolveDepartment(e);
      const unassigned = isUnassignedDeptId(dept, e);
      if (filterDept === 'UNASSIGNED' && !unassigned) return false;
      if (filterDept !== 'ALL' && filterDept !== 'UNASSIGNED') {
        if (!dept || dept.id !== filterDept) return false;
      }

      if (q) {
        const deptName = getDepartmentLabel(e);
        const hay = `${e.name || ''} ${e.code || ''} ${e.title || ''} ${e.role || ''} ${deptName} ${e.email || ''} ${e.phone || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [engineers, departments, statusFilter, filterDept, searchQuery]);

  // Phân tích mức độ hoàn thiện hồ sơ của từng nhân sự
  interface IncompleteRow {
    emp: Engineer;
    departmentLabel: string;
    titleLabel: string;
    inactive: boolean;
    unassignedDept: boolean;
    missingTitle: boolean;
    missingInfo: boolean;
    inactiveAssigned: boolean;
    missingFields: string[];
    priority: number;
  }

  const analyzedEmployees = useMemo(() => {
    return filteredEngineers.map((emp): IncompleteRow => {
      const dept = resolveDepartment(emp);
      const unassignedDept = isUnassignedDeptId(dept, emp);
      const titleLabel = (emp.title || '').trim();
      const missingTitle = !titleLabel && !(emp.role || '').trim();
      const inactive = isEmployeeInactive(emp);
      const inactiveAssigned = inactiveAssignedSet.has(emp.id);

      const missingFields: string[] = [];
      if (unassignedDept) missingFields.push('Chưa phân phòng');
      if (missingTitle) missingFields.push('Chưa có chức danh');
      if (!String(emp.email || '').trim()) missingFields.push('Email');
      if (!String(emp.phone || '').trim()) missingFields.push('Số ĐT');
      if (!String(emp.joinDate || '').trim()) missingFields.push('Ngày vào CT');
      if (!String(emp.emergencyPhone || '').trim() && !String(emp.emergencyContactName || '').trim()) {
        missingFields.push('LH khẩn cấp');
      }
      if (inactiveAssigned) missingFields.push('Ngừng HĐ vẫn gán việc/dự án');

      const missingInfo =
        !String(emp.email || '').trim() ||
        !String(emp.phone || '').trim() ||
        !String(emp.joinDate || '').trim() ||
        (!String(emp.emergencyPhone || '').trim() && !String(emp.emergencyContactName || '').trim());

      const priority = unassignedDept
        ? 1
        : missingTitle
        ? 2
        : inactiveAssigned
        ? 3
        : missingInfo
        ? 4
        : 99;

      return {
        emp,
        departmentLabel: getDepartmentLabel(emp),
        titleLabel: titleLabel || emp.role || 'Chưa cập nhật',
        inactive,
        unassignedDept,
        missingTitle,
        missingInfo,
        inactiveAssigned,
        missingFields,
        priority,
      };
    });
  }, [filteredEngineers, departments, inactiveAssignedSet]);

  const activeDepartments = useMemo(
    () => departments.filter((d) => d.status === 'ACTIVE' && !isUnassignedDeptId(d)),
    [departments]
  );

  const departmentsWithoutManager = useMemo(
    () => activeDepartments.filter((d) => !String(d.managerName || '').trim() && !String(d.managerId || '').trim()),
    [activeDepartments]
  );

  // 2. Hàng "Tình hình tổ chức"
  const kpis = useMemo(() => {
    const total = analyzedEmployees.length;
    const active = analyzedEmployees.filter((r) => !r.inactive).length;
    const unassigned = analyzedEmployees.filter((r) => r.unassignedDept).length;
    const missingTitle = analyzedEmployees.filter((r) => r.missingTitle).length;
    const missingInfo = analyzedEmployees.filter((r) => r.missingInfo).length;
    return {
      total,
      active,
      deptCount: activeDepartments.length,
      unassigned,
      missingTitle,
      missingInfo,
    };
  }, [analyzedEmployees, activeDepartments]);

  // 3. Khu "Cần hoàn thiện"
  const incompleteList = useMemo(() => {
    return analyzedEmployees
      .filter((r) => {
        if (issueFilter === 'unassigned_dept') return r.unassignedDept;
        if (issueFilter === 'missing_title') return r.missingTitle;
        if (issueFilter === 'missing_info') return r.missingInfo;
        if (issueFilter === 'inactive_assigned') return r.inactiveAssigned;
        return r.missingFields.length > 0;
      })
      .sort((a, b) => a.priority - b.priority || b.missingFields.length - a.missingFields.length);
  }, [analyzedEmployees, issueFilter]);

  const incompletePagination = useTableDisplay(
    incompleteList,
    `${filterDept}|${statusFilter}|${searchQuery}|${issueFilter}`,
    'personnel-overview-incomplete'
  );

  // 4. Cơ cấu tổ chức (Phòng ban + nhân sự mở rộng)
  const orgStructureRows = useMemo(() => {
    const rows = activeDepartments.map((dept) => {
      const members = analyzedEmployees.filter((r) => {
        const d = resolveDepartment(r.emp);
        return d?.id === dept.id;
      });
      return {
        id: dept.id,
        name: dept.name,
        code: dept.code,
        managerName: dept.managerName || '',
        total: members.length,
        activeCount: members.filter((m) => !m.inactive).length,
        incompleteCount: members.filter((m) => m.missingFields.length > 0).length,
        members,
        isUnassigned: false,
      };
    });

    const unassignedMembers = analyzedEmployees.filter((r) => r.unassignedDept);
    if (unassignedMembers.length > 0 || filterDept === 'UNASSIGNED') {
      rows.unshift({
        id: 'dept-unassigned',
        name: 'Chưa phân phòng',
        code: 'PB-UNASSIGNED',
        managerName: '',
        total: unassignedMembers.length,
        activeCount: unassignedMembers.filter((m) => !m.inactive).length,
        incompleteCount: unassignedMembers.length,
        members: unassignedMembers,
        isUnassigned: true,
      });
    }

    return rows.sort((a, b) => {
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? -1 : 1;
      return b.total - a.total;
    });
  }, [activeDepartments, analyzedEmployees, filterDept]);

  const orgPagination = useTableDisplay(
    orgStructureRows,
    `${filterDept}|${statusFilter}|${searchQuery}`,
    'personnel-overview-org'
  );

  // 5A. Phân bổ theo phòng ban
  const deptDistribution = useMemo(() => {
    const total = analyzedEmployees.length || 1;
    return orgStructureRows
      .filter((r) => r.total > 0)
      .map((r) => ({
        id: r.id,
        name: r.name,
        count: r.total,
        pct: Math.round((r.total / total) * 100),
        isUnassigned: r.isUnassigned,
      }));
  }, [orgStructureRows, analyzedEmployees.length]);

  // 5B. Phân bổ theo vai trò / chức danh
  const roleDistribution = useMemo(() => {
    const map = new Map<string, number>();
    analyzedEmployees.forEach((r) => {
      const label = (r.emp.title || r.emp.role || '').trim();
      if (!label) return;
      map.set(label, (map.get(label) || 0) + 1);
    });
    const list = Array.from(map.entries())
      .map(([role, count]) => ({ role, count }))
      .sort((a, b) => b.count - a.count);
    const maxCount = list.reduce((m, r) => Math.max(m, r.count), 0);
    return { list, maxCount };
  }, [analyzedEmployees]);

  // 5C. Biến động nhân sự theo tháng (dựa vào joinDate thật)
  const joinTrend = useMemo(() => {
    const monthMap = new Map<string, number>();
    analyzedEmployees.forEach((r) => {
      const raw = String(r.emp.joinDate || '').trim();
      if (!raw || raw.length < 7) return;
      const ym = raw.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(ym)) return;
      monthMap.set(ym, (monthMap.get(ym) || 0) + 1);
    });
    const rows = Array.from(monthMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([ym, count]) => ({
        ym,
        label: `${ym.slice(5, 7)}/${ym.slice(2, 4)}`,
        joined: count,
      }));
    return {
      rows,
      hasEnoughData: rows.length >= 2,
    };
  }, [analyzedEmployees]);

  return (
    <div className="flex-1 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden bg-white text-slate-800 divide-y divide-slate-200 custom-scrollbar pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:pb-0">
      {/* 1. Header & Bộ lọc */}
      <section className="px-3 py-2 bg-white flex flex-wrap items-center justify-between gap-2 select-none">
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <span className="px-2 py-1 border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 shrink-0">
            Phạm vi: Toàn công ty
          </span>

          <CustomSelect
            variant="toolbar"
            value={filterDept}
            onChange={(e) => setFilterDept(e.target.value)}
            searchable={false}
            className="flex-1 md:flex-initial max-w-[210px]"
          >
            <option value="ALL">Tất cả phòng ban</option>
            <option value="UNASSIGNED">Chưa phân phòng</option>
            {activeDepartments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </CustomSelect>

          <div className="grid grid-cols-3 md:inline-flex w-full md:w-auto border-b border-slate-200 text-xs text-center">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'active', label: 'Đang hoạt động' },
                { id: 'inactive', label: 'Ngừng hoạt động' },
              ] as { id: StatusFilter; label: string }[]
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`py-2 px-1 md:py-1.5 md:px-2.5 -mb-px border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === s.id
                    ? 'border-[#002060] text-[#002060] font-bold bg-blue-50/30 md:bg-transparent'
                    : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full sm:w-64">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[15px]">
            search
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm nhân sự, chức danh, phòng ban..."
            className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 bg-white focus:outline-none focus:border-[#002060]"
          />
        </div>
      </section>

      {isLoading ? (
        <div className="px-3 py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
          <span className="w-4 h-4 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
          <span>Đang tải dữ liệu...</span>
        </div>
      ) : (
        <>
          <div className="p-2 bg-[#F4F6F9]">
            <BentoPanel title="Chỉ số Điều hành Nhân sự (MES)" subtitle="Hoạt động – Phụ trách – Phòng ban – Tổng NS" bodyClassName="p-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <TelemetryRingGauge
                  label="Đang hoạt động"
                  valuePct={kpis.total > 0 ? Math.min(100, Math.round((kpis.active / kpis.total) * 100)) : 0}
                  color="#059669"
                  subLabel={`${kpis.active}/${kpis.total} NS`}
                  onClick={() => onNavigateList({ departmentId: filterDept === 'ALL' ? 'all' : filterDept, status: 'active' })}
                />
                <TelemetryRingGauge
                  label="Phòng đủ phụ trách"
                  valuePct={kpis.deptCount > 0 ? Math.max(0, Math.min(100, Math.round(((kpis.deptCount - departmentsWithoutManager.length) / kpis.deptCount) * 100))) : 100}
                  color="#0284C7"
                  subLabel={`${kpis.deptCount} phòng`}
                  onClick={onNavigateDepartments}
                />
                <TelemetryRingGauge
                  label="Số phòng ban"
                  valuePct={100}
                  centerText={String(kpis.deptCount)}
                  color="#002060"
                  onClick={onNavigateDepartments}
                />
                <TelemetryRingGauge
                  label="Tổng nhân sự"
                  valuePct={100}
                  centerText={String(kpis.total)}
                  color="#0284C7"
                  onClick={() => onNavigateList({ departmentId: filterDept === 'ALL' ? 'all' : filterDept, status: 'all' })}
                />
              </div>
            </BentoPanel>
          </div>
          {/* 2. Hàng "Tình hình tổ chức" */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
            <button
              type="button"
              onClick={() => onNavigateList({ departmentId: filterDept === 'ALL' ? 'all' : filterDept, status: 'all' })}
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Tổng nhân sự</div>
              <div className="text-lg font-bold text-[#002060] tabular-nums leading-tight mt-0.5">{kpis.total}</div>
              <div className="text-[11px] text-slate-500">theo bộ lọc hiện tại</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateList({ departmentId: filterDept === 'ALL' ? 'all' : filterDept, status: 'active' })}
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Đang hoạt động</div>
              <div className="text-lg font-bold text-emerald-700 tabular-nums leading-tight mt-0.5">{kpis.active}</div>
              <div className="text-[11px] text-slate-500">tài khoản đang mở</div>
            </button>

            <button
              type="button"
              onClick={onNavigateDepartments}
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Số phòng ban</div>
              <div className="text-lg font-bold text-slate-800 tabular-nums leading-tight mt-0.5">{kpis.deptCount}</div>
              <div className="text-[11px] text-slate-500">
                {departmentsWithoutManager.length > 0
                  ? `${departmentsWithoutManager.length} phòng chưa có phụ trách`
                  : 'đủ người phụ trách'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setIssueFilter((prev) => (prev === 'unassigned_dept' ? 'all' : 'unassigned_dept'))}
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Chưa phân phòng</div>
              <div
                className={`text-lg font-bold tabular-nums leading-tight mt-0.5 ${
                  kpis.unassigned > 0 ? 'text-rose-600' : 'text-slate-800'
                }`}
              >
                {kpis.unassigned}
              </div>
              <div className="text-[11px] text-slate-500">
                {kpis.unassigned > 0 ? 'Cần phân bổ phòng ban' : 'Đã phân phòng đủ'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setIssueFilter((prev) => (prev === 'missing_title' ? 'all' : 'missing_title'))}
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Chưa có chức danh</div>
              <div
                className={`text-lg font-bold tabular-nums leading-tight mt-0.5 ${
                  kpis.missingTitle > 0 ? 'text-amber-700' : 'text-slate-800'
                }`}
              >
                {kpis.missingTitle}
              </div>
              <div className="text-[11px] text-slate-500">chức danh / cấp bậc</div>
            </button>

            <button
              type="button"
              onClick={() => setIssueFilter((prev) => (prev === 'missing_info' ? 'all' : 'missing_info'))}
              className="px-3 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500">Hồ sơ thiếu thông tin</div>
              <div
                className={`text-lg font-bold tabular-nums leading-tight mt-0.5 ${
                  kpis.missingInfo > 0 ? 'text-amber-700' : 'text-slate-800'
                }`}
              >
                {kpis.missingInfo}
              </div>
              <div className="text-[11px] text-slate-500">email, SĐT, ngày vào, LH khẩn cấp</div>
            </button>
          </section>

          {/* Cảnh báo phòng ban chưa có người phụ trách */}
          {departmentsWithoutManager.length > 0 && (
            <section className="px-3 py-2 bg-amber-50/50 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-800">
                <span className="material-symbols-outlined text-[16px]">warning</span>
                <span>
                  Có <span className="font-bold">{departmentsWithoutManager.length} phòng ban</span> chưa gán người phụ trách:{' '}
                  <span className="font-semibold">{departmentsWithoutManager.map((d) => d.name).join(', ')}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={onNavigateDepartments}
                className="text-[#002060] font-semibold hover:underline cursor-pointer"
              >
                Cập nhật phòng ban →
              </button>
            </section>
          )}

          {/* 3. Khu "Cần hoàn thiện" */}
          <section className="bg-white">
            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                  Cần hoàn thiện ({incompleteList.length})
                </h2>
                {issueFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setIssueFilter('all')}
                    className="text-[11px] text-rose-600 font-semibold hover:underline cursor-pointer"
                  >
                    Bỏ lọc nhanh ✕
                  </button>
                )}
              </div>

              <div className="inline-flex items-center border-b border-slate-200 flex-wrap text-xs">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'unassigned_dept', label: 'Chưa phân phòng' },
                    { id: 'missing_title', label: 'Thiếu chức danh' },
                    { id: 'missing_info', label: 'Thiếu liên hệ / ngày vào' },
                    { id: 'inactive_assigned', label: 'Ngừng HĐ còn việc' },
                  ] as { id: IssueFilter; label: string }[]
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setIssueFilter(f.id)}
                    className={`px-2.5 py-1 -mb-px border-b-2 text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                      issueFilter === f.id
                        ? 'border-[#002060] text-[#002060] font-bold'
                        : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {incompleteList.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                Không có hồ sơ nhân sự cần hoàn thiện trong phạm vi lọc
              </div>
            ) : (
              <>
                {/* Mobile Incomplete Personnel List (Flush Zero-Margin) */}
                <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
                  {incompletePagination.displayedItems.map((row) => (
                    <div
                      key={row.emp.id}
                      onClick={() => onOpenProfile(row.emp)}
                      className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer"
                    >
                      {/* Row 1: Name + Dept + Status */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="font-bold text-slate-900 text-sm truncate">
                            {row.emp.name}
                          </span>
                          <span className="text-[11px] text-slate-500 truncate">
                            {row.departmentLabel}
                          </span>
                        </div>
                        <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-sm border shrink-0 ${
                          row.inactive ? 'bg-slate-100 text-slate-600 border-slate-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}>
                          {row.inactive ? 'Ngừng' : 'Hoạt động'}
                        </span>
                      </div>

                      {/* Row 2: Missing Fields Full Width */}
                      <div className="w-full mt-1.5 text-xs text-rose-600 font-semibold text-[11px] truncate">
                        Thiếu: {row.missingFields.join(' · ')}
                      </div>

                      {/* Row 3: Action Button Left-Aligned */}
                      <div className="mt-2 flex items-center justify-start">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenProfile(row.emp);
                          }}
                          className="h-7 px-2.5 rounded-md border border-slate-200 bg-white text-[#002060] text-xs font-bold inline-flex items-center gap-1 cursor-pointer active:opacity-90 shadow-2xs"
                        >
                          <span>Mở hồ sơ</span>
                          <span className="material-symbols-outlined text-sm">chevron_right</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table View */}
                <div
                  onScroll={incompletePagination.handleScroll}
                  className="hidden md:block overflow-x-auto overflow-y-auto max-h-[380px]"
                >
                  <table className="hidden md:table w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Nhân sự</th>
                        <th className="py-2 px-3">Phòng ban</th>
                        <th className="py-2 px-3">Chức danh</th>
                        <th className="py-2 px-3">Trạng thái hoạt động</th>
                        <th className="py-2 px-3">Thiếu thông tin</th>
                        <th className="py-2 px-2 text-center w-[56px]">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {incompletePagination.displayedItems.map((row) => (
                        <tr
                          key={row.emp.id}
                          onClick={() => onOpenProfile(row.emp)}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">
                            {row.emp.name}
                          </td>
                          <td
                            className={`py-2 px-3 whitespace-nowrap ${
                              row.unassignedDept ? 'text-rose-600 font-semibold' : 'text-slate-600'
                            }`}
                          >
                            {row.departmentLabel}
                          </td>
                          <td
                            className={`py-2 px-3 whitespace-nowrap ${
                              row.missingTitle ? 'text-amber-700 font-medium' : 'text-slate-600'
                            }`}
                          >
                            {row.titleLabel}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                row.inactive ? 'text-slate-500' : 'text-emerald-700'
                              }`}
                            >
                              {row.inactive ? 'Ngừng hoạt động' : 'Đang hoạt động'}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-rose-700 font-medium">
                            {row.missingFields.join(' · ')}
                          </td>
                          <td className="py-2 px-2 text-center w-[56px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <RowActionMenu
                              items={[
                                {
                                  key: 'open_profile',
                                  label: 'Mở hồ sơ nhân sự',
                                  icon: 'person',
                                  onClick: () => onOpenProfile(row.emp),
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter pagination={incompletePagination} unitLabel="nhân sự" />
              </>
            )}
          </section>

          {/* 4. Cơ cấu tổ chức (Danh sách phân cấp gọn) */}
          <section className="bg-white">
            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                Cơ cấu tổ chức theo phòng ban ({orgStructureRows.length})
              </h2>
              <span className="hidden md:inline text-[11px] text-slate-500">
                Bấm mũi tên để mở rộng nhân sự · Bấm tên phòng để lọc danh sách
              </span>
            </div>

            {orgStructureRows.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">Chưa có dữ liệu phòng ban</div>
            ) : (
              <>
                {/* Mobile Organization List View */}
                <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
                  {orgPagination.displayedItems.map((dept) => {
                    const isExpanded = Boolean(expandedDeptIds[dept.id]);
                    return (
                      <div key={dept.id} className="w-full bg-white">
                        <div className="px-3 py-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDeptIds((prev) => ({ ...prev, [dept.id]: !prev[dept.id] }))
                              }
                              className="w-6 h-6 inline-flex items-center justify-center rounded bg-slate-100 text-slate-600 active:bg-slate-200 cursor-pointer shrink-0"
                            >
                              <span className="material-symbols-outlined text-base">
                                {isExpanded ? 'expand_more' : 'chevron_right'}
                              </span>
                            </button>
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigateList({
                                    departmentId: dept.isUnassigned ? 'dept-unassigned' : dept.id,
                                  })
                                }
                                className={`text-sm font-bold text-left truncate block ${
                                  dept.isUnassigned ? 'text-rose-600' : 'text-slate-900'
                                }`}
                              >
                                {dept.name}
                              </button>
                              <div className="text-[11px] text-slate-500 truncate">
                                Phụ trách: <span className="font-semibold text-slate-700">{dept.managerName || 'Chưa bổ nhiệm'}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 text-right">
                            <span className="text-xs font-bold tabular-nums text-slate-900">
                              {dept.total} NV
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateList({
                                  departmentId: dept.isUnassigned ? 'dept-unassigned' : dept.id,
                                })
                              }
                              className="h-7 px-2 rounded-md border border-slate-200 bg-white text-[#002060] text-xs font-bold inline-flex items-center cursor-pointer shadow-2xs"
                            >
                              Xem DS
                            </button>
                          </div>
                        </div>

                        {/* Expanded Members List */}
                        {isExpanded && (
                          <div className="bg-slate-50/80 px-4 py-2 border-t border-slate-100 divide-y divide-slate-200/60">
                            {dept.members.length === 0 ? (
                              <div className="text-[11px] text-slate-500 py-1.5 italic">Chưa có nhân sự trong phòng này</div>
                            ) : (
                              dept.members.map((m) => (
                                <div
                                  key={m.emp.id}
                                  onClick={() => onOpenProfile(m.emp)}
                                  className="py-2 flex items-center justify-between gap-2 text-xs cursor-pointer active:bg-slate-100"
                                >
                                  <div className="min-w-0 flex-1">
                                    <span className="font-bold text-slate-900 text-xs">{m.emp.name}</span>
                                    <span className="text-[11px] text-slate-500 block truncate">{m.titleLabel}</span>
                                  </div>
                                  <span className="text-[#002060] font-bold text-xs shrink-0 flex items-center gap-0.5">
                                    <span>Hồ sơ</span>
                                    <span className="material-symbols-outlined text-sm">chevron_right</span>
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table View */}
                <div
                  onScroll={orgPagination.handleScroll}
                  className="hidden md:block overflow-x-auto overflow-y-auto max-h-[420px]"
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Phòng ban</th>
                        <th className="py-2 px-3">Người phụ trách</th>
                        <th className="py-2 px-3 text-right">Số nhân sự</th>
                        <th className="py-2 px-3 text-right">Đang hoạt động</th>
                        <th className="py-2 px-3 text-right">Chưa hoàn thiện</th>
                        <th className="py-2 px-2 text-center w-[56px]">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orgPagination.displayedItems.map((dept) => {
                        const isExpanded = Boolean(expandedDeptIds[dept.id]);
                        return (
                          <React.Fragment key={dept.id}>
                            <tr className="hover:bg-slate-50">
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedDeptIds((prev) => ({ ...prev, [dept.id]: !prev[dept.id] }))
                                    }
                                    className="w-5 h-5 inline-flex items-center justify-center text-slate-500 hover:text-[#002060] cursor-pointer"
                                    title={isExpanded ? 'Thu gọn' : 'Mở rộng xem nhân sự'}
                                  >
                                    <span className="material-symbols-outlined text-[16px]">
                                      {isExpanded ? 'expand_more' : 'chevron_right'}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onNavigateList({
                                        departmentId: dept.isUnassigned ? 'dept-unassigned' : dept.id,
                                      })
                                    }
                                    className={`font-semibold hover:underline text-left cursor-pointer ${
                                      dept.isUnassigned ? 'text-rose-600' : 'text-[#002060]'
                                    }`}
                                  >
                                    {dept.name}
                                  </button>
                                </div>
                              </td>
                              <td className="py-2 px-3 text-slate-600">
                                {dept.managerName || (
                                  <span className="text-amber-700">Chưa gán phụ trách</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-bold tabular-nums">{dept.total}</td>
                              <td className="py-2 px-3 text-right tabular-nums text-emerald-700 font-semibold">
                                {dept.activeCount}
                              </td>
                              <td
                                className={`py-2 px-3 text-right tabular-nums font-bold ${
                                  dept.incompleteCount > 0 ? 'text-amber-700' : 'text-slate-500'
                                }`}
                              >
                                {dept.incompleteCount}
                              </td>
                              <td className="py-2 px-2 text-center w-[56px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                <RowActionMenu
                                  items={[
                                    {
                                      key: 'view_list',
                                      label: 'Xem danh sách nhân sự',
                                      icon: 'groups',
                                      onClick: () =>
                                        onNavigateList({
                                          departmentId: dept.isUnassigned ? 'dept-unassigned' : dept.id,
                                        }),
                                    },
                                  ]}
                                />
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr>
                                <td colSpan={6} className="bg-slate-50/60 px-8 py-2 border-t border-slate-100">
                                  {dept.members.length === 0 ? (
                                    <div className="text-[11px] text-slate-500 py-1">Không có nhân sự trong phòng ban này</div>
                                  ) : (
                                    <div className="divide-y divide-slate-200/70">
                                      {dept.members.map((m) => (
                                        <div
                                          key={m.emp.id}
                                          onClick={() => onOpenProfile(m.emp)}
                                          className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] hover:bg-white px-2 cursor-pointer"
                                        >
                                          <div className="flex items-center gap-3 min-w-0">
                                            <span className="font-semibold text-slate-800">{m.emp.name}</span>
                                            <span className="text-slate-500">{m.titleLabel}</span>
                                            {m.missingFields.length > 0 && (
                                              <span className="text-rose-600">Thiếu: {m.missingFields.join(', ')}</span>
                                            )}
                                          </div>
                                          <span className={m.inactive ? 'text-slate-500' : 'text-emerald-700 font-semibold'}>
                                            {m.inactive ? 'Ngừng hoạt động' : 'Đang hoạt động'}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter pagination={orgPagination} unitLabel="phòng ban" />
              </>
            )}
          </section>

          {/* 5. Biểu đồ dùng dữ liệu thật */}
          <section className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-white">
            {/* A. Phân bổ theo phòng ban (Thanh ngang) */}
            <div className="p-3 flex flex-col">
              <div className="mb-2">
                <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">
                  A. Phân bổ theo phòng ban
                </div>
                <div className="text-[11px] text-slate-500">Số nhân sự theo phòng ban</div>
              </div>
              {deptDistribution.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">Chưa có dữ liệu nhân sự</div>
              ) : (
                <div className="space-y-2 mt-1">
                  {deptDistribution.map((d) => (
                    <div
                      key={d.id}
                      onClick={() =>
                        onNavigateList({
                          departmentId: d.isUnassigned ? 'dept-unassigned' : d.id,
                        })
                      }
                      className="space-y-1 cursor-pointer hover:bg-slate-50 p-0.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className={`font-medium truncate pr-2 ${d.isUnassigned ? 'text-rose-600 font-semibold' : 'text-slate-700'}`}>
                          {d.name}
                        </span>
                        <span className="tabular-nums font-bold text-slate-800 whitespace-nowrap">
                          {d.count} ({d.pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.max(4, d.pct)}%`,
                            backgroundColor: d.isUnassigned ? '#dc2626' : NAVY,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* B. Phân bổ theo vai trò / chức danh */}
            <div className="p-3 flex flex-col">
              <div className="mb-2">
                <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">
                  B. Phân bổ theo chức danh / vai trò
                </div>
                <div className="text-[11px] text-slate-500">Chỉ hiển thị nhóm có dữ liệu thật</div>
              </div>
              {roleDistribution.list.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">Chưa có dữ liệu chức danh</div>
              ) : (
                <div className="space-y-2 mt-1 max-h-[260px] overflow-y-auto pr-1">
                  {roleDistribution.list.map((r) => {
                    const widthPct =
                      roleDistribution.maxCount > 0
                        ? Math.max(4, Math.round((r.count / roleDistribution.maxCount) * 100))
                        : 0;
                    return (
                      <div
                        key={r.role}
                        onClick={() => onNavigateList({ role: r.role })}
                        className="space-y-1 cursor-pointer hover:bg-slate-50 p-0.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700 truncate pr-2">{r.role}</span>
                          <span className="tabular-nums font-bold text-[#002060] whitespace-nowrap">{r.count}</span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 overflow-hidden">
                          <div className="h-full bg-[#002060]" style={{ width: `${widthPct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* C. Biến động nhân sự */}
            <div className="p-2.5 flex flex-col">
              <div className="mb-1.5 border-l-[3px] border-l-[#002060] pl-2">
                <div className="text-[11px] font-bold text-slate-900 uppercase tracking-tight">
                  C. Biến động nhân sự (Gia nhập)
                </div>
              </div>
              {!joinTrend.hasEnoughData ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Chưa đủ dữ liệu lịch sử nhân sự
                </div>
              ) : (
                <div className="h-[190px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={joinTrend.rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        formatter={(val: number) => [val, 'Nhân sự vào']}
                        contentStyle={{
                          borderRadius: '0px',
                          border: '1px solid #cbd5e1',
                          boxShadow: 'none',
                          fontSize: '11px',
                        }}
                      />
                      <Area isAnimationActive={false} type="monotone" dataKey="joined" name="Nhân sự vào" stroke={NAVY} fill={NAVY} fillOpacity={0.14} strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
