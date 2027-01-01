import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AuthUser } from '../../services/authStore';
import { useDepartmentStore } from '../../services/departmentStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { useUIStore } from '../../services/uiStore';
import { getTaskEffectiveProgress } from '../../types';
import type { ActivityLog, Engineer, Project, Task } from '../../types';

interface PersonalOverviewTabProps {
  user: AuthUser | null;
  currentEngineer?: Engineer;
  personalAttendance: any[];
  personalLeaves: any[];
  personalAdjustments: any[];
  personalPayroll: any[];
  personalTasks: Task[];
  personalProjects: Project[];
  activityLogs: ActivityLog[];
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onSelectPersonalTab: (
    tab: 'overview' | 'profile' | 'attendance' | 'leave' | 'contract' | 'projects' | 'payroll' | 'journal'
  ) => void;
  onSelectSettingsTab: (tab: 'appearance' | 'notifications') => void;
  onEditProfile: () => void;
  onChangePassword: () => void;
  onLogout: () => void;
}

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

function formatDateTimeVN(raw?: string): string {
  if (!raw) return '-';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatCurrency(val: number): string {
  return `${Math.round(val).toLocaleString('vi-VN')} đ`;
}

function formatActivityAction(rawAction?: string, project?: string): string {
  const text = String(rawAction || '').trim();
  if (!text) return 'Thao tác hệ thống';
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        if (String(project || '').startsWith('PAYROLL_') || String(parsed.id || '').startsWith('payroll-')) {
          const month = parsed.month || '-';
          const year = parsed.year || '-';
          const signed = parsed.signatureStatus === 'signed' ? 'Ký xác nhận' : 'Cập nhật';
          return `${signed} bảng lương tháng ${month}/${year}`;
        }
        return (
          parsed.action ||
          parsed.message ||
          parsed.description ||
          parsed.title ||
          parsed.name ||
          'Cập nhật dữ liệu hệ thống'
        );
      }
    } catch {
      if (String(project || '').startsWith('PAYROLL_')) {
        return `Cập nhật dữ liệu bảng lương (${project})`;
      }
      return 'Cập nhật dữ liệu hệ thống';
    }
  }
  if (text.includes('data:image/') || text.includes('"signatureImage"')) {
    return String(project || '').startsWith('PAYROLL_')
      ? `Cập nhật dữ liệu bảng lương (${project})`
      : 'Cập nhật dữ liệu hệ thống';
  }
  return text;
}

const VIEW_MODE_LABELS: Record<string, string> = {
  grid: 'Lưới thẻ',
  compact_grid: 'Lưới gọn',
  table: 'Bảng chuẩn',
  table_detailed: 'Bảng chi tiết',
  kanban: 'Kanban',
};

export const PersonalOverviewTab: React.FC<PersonalOverviewTabProps> = ({
  user,
  currentEngineer,
  personalAttendance,
  personalLeaves,
  personalAdjustments,
  personalPayroll,
  personalTasks,
  personalProjects,
  activityLogs,
  isLoading = false,
  error = null,
  onRetry,
  onSelectPersonalTab,
  onSelectSettingsTab,
  onEditProfile,
  onChangePassword,
  onLogout,
}) => {
  const navigate = useNavigate();
  const { departments, fetchDepartments } = useDepartmentStore();
  const notifications = useRealtimeStore((s) => s.notifications || []);

  const sidebarHoverToExpand = useUIStore((s) => s.sidebarHoverToExpand);
  const personalOverviewLayoutMode = useUIStore((s) => s.personalOverviewLayoutMode);
  const appViewMode = useUIStore((s) => s.appViewMode);
  const tablePaginationMode = useUIStore((s) => s.tablePaginationMode);
  const tablePageSize = useUIStore((s) => s.tablePageSize);
  const showNotificationBell = useUIStore((s) => s.showNotificationBell);
  const autoShowNotificationPopup = useUIStore((s) => s.autoShowNotificationPopup);

  const [isAccountActionOpen, setIsAccountActionOpen] = useState(false);

  useEffect(() => {
    if (departments.length === 0) {
      fetchDepartments().catch(() => {});
    }
  }, [departments.length, fetchDepartments]);

  const departmentLabel = useMemo(() => {
    if (!currentEngineer) return 'Chưa cập nhật';
    const dept = departments.find(
      (d) =>
        (currentEngineer.departmentId && d.id === currentEngineer.departmentId) ||
        (currentEngineer.departmentCode && d.code.toUpperCase() === currentEngineer.departmentCode.toUpperCase())
    );
    return dept?.name || currentEngineer.departmentName || 'Chưa phân phòng';
  }, [currentEngineer, departments]);

  // 1. Checklist hồ sơ
  const profileItems = useMemo(
    () => [
      { label: 'Email', value: user?.email || currentEngineer?.email || '' },
      { label: 'Số điện thoại', value: user?.phone || currentEngineer?.phone || '' },
      { label: 'Ngày vào công ty', value: currentEngineer?.joinDate || '' },
      { label: 'Địa chỉ', value: currentEngineer?.address || '' },
      { label: 'Số CCCD', value: currentEngineer?.identityNumber || '' },
      { label: 'Liên hệ khẩn cấp', value: currentEngineer?.emergencyContactName || '' },
      { label: 'SĐT khẩn cấp', value: currentEngineer?.emergencyPhone || '' },
    ],
    [user, currentEngineer]
  );

  const completedProfileCount = profileItems.filter((i) => Boolean(String(i.value || '').trim())).length;

  // 2. Việc cần tôi xử lý
  const todayStr = toDayStr(new Date().toISOString());
  const todayAttendanceStatus = useMemo(() => {
    const todayLogs = personalAttendance.filter((item: any) => {
      const d = toDayStr(item.checkInTime || item.check_in_time || item.date);
      return d === todayStr;
    });
    if (todayLogs.length === 0) {
      return { label: 'Chưa chấm công', tone: 'slate' as const };
    }
    const hasOpenCheckIn = todayLogs.some((item: any) => !(item.checkOutTime || item.check_out_time));
    if (hasOpenCheckIn) {
      return { label: 'Đã check-in (chưa check-out)', tone: 'amber' as const };
    }
    return { label: 'Đã hoàn tất hôm nay', tone: 'emerald' as const };
  }, [personalAttendance, todayStr]);

  const pendingLeavesCount = useMemo(
    () =>
      personalLeaves.filter((l: any) => {
        const s = String(l.status || '').toUpperCase();
        return s === 'PENDING' || s === 'PENDING_STEP1' || s === 'APPROVED_STEP1';
      }).length,
    [personalLeaves]
  );

  const pendingAdjustmentsCount = useMemo(
    () =>
      personalAdjustments.filter((a: any) => {
        const s = String(a.status || '').toUpperCase();
        return s === 'PENDING' || s === 'PENDING_STEP1' || s === 'APPROVED_STEP1';
      }).length,
    [personalAdjustments]
  );

  const personalTaskSummary = useMemo(() => {
    const soonDate = new Date();
    soonDate.setDate(soonDate.getDate() + 3);
    const soonStr = toDayStr(soonDate.toISOString());

    let openCount = 0;
    let urgentCount = 0;
    personalTasks.forEach((t) => {
      if (t.isDone || t.status === 'Hoàn thành' || Number(t.progress) >= 100) return;
      openCount++;
      const due = toDayStr(t.dueDate);
      if (due && due <= soonStr) urgentCount++;
    });
    return { openCount, urgentCount };
  }, [personalTasks]);

  const unreadNotificationsCount = useMemo(() => {
    const uid = String(user?.id || '').toLowerCase();
    return notifications.filter((n) => {
      if (n.read) return false;
      const targetId = (n as any).targetUserId || (n as any).recipientId;
      if (!targetId) return true;
      return String(targetId).toLowerCase() === uid;
    }).length;
  }, [notifications, user?.id]);

  // 4. Lần đăng nhập gần nhất từ activityLogs (nếu có)
  const personalActivityLogs = useMemo(() => {
    const uname = String(user?.name || '').trim().toLowerCase();
    const uusername = String(user?.username || '').trim().toLowerCase();
    return activityLogs
      .filter((log) => {
        const logUser = String(log.user || '').trim().toLowerCase();
        return (uname && logUser === uname) || (uusername && logUser === uusername);
      })
      .slice(0, 15);
  }, [activityLogs, user?.name, user?.username]);

  const lastLoginLog = useMemo(() => {
    return personalActivityLogs.find((l) => String(l.action || '').toLowerCase().includes('đăng nhập'));
  }, [personalActivityLogs]);

  const securityMissing = useMemo(() => {
    const missing: string[] = [];
    if (!String(user?.email || currentEngineer?.email || '').trim()) missing.push('Email');
    if (!String(user?.phone || currentEngineer?.phone || '').trim()) missing.push('Số điện thoại');
    if (!String(currentEngineer?.emergencyPhone || '').trim()) missing.push('SĐT khẩn cấp');
    if (currentEngineer?.mustChangePassword) missing.push('Cần đổi mật khẩu mặc định');
    return missing;
  }, [user, currentEngineer]);

  const isInactive = Boolean(currentEngineer?.isLocked || currentEngineer?.isActive === false);

  // Modern layout metrics
  const monthlyAttendanceDays = useMemo(() => {
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const days = new Set<string>();
    personalAttendance.forEach((item: any) => {
      const d = toDayStr(item.checkInTime || item.check_in_time || item.date);
      if (d && d.startsWith(ym)) days.add(d);
    });
    return days.size;
  }, [personalAttendance]);

  const remainingLeaveDays = useMemo(() => {
    const totalAnnual = Number((currentEngineer as any)?.annualLeaveDays ?? 12);
    const nowYear = String(new Date().getFullYear());
    const used = personalLeaves.reduce((sum: number, l: any) => {
      const st = String(l.status || '').toUpperCase();
      const start = toDayStr(l.startDate || l.start_date || l.date);
      if ((st === 'APPROVED' || st === 'COMPLETED') && (!start || start.startsWith(nowYear))) {
        return sum + Number(l.days || l.totalDays || 1);
      }
      return sum;
    }, 0);
    return Math.max(0, totalAnnual - used);
  }, [currentEngineer, personalLeaves]);

  const latestPayroll = useMemo(() => {
    if (!personalPayroll || personalPayroll.length === 0) return null;
    return [...personalPayroll].sort((a: any, b: any) => {
      const ya = Number(a.year || 0) * 100 + Number(a.month || 0);
      const yb = Number(b.year || 0) * 100 + Number(b.month || 0);
      return yb - ya;
    })[0];
  }, [personalPayroll]);

  const combinedRequests = useMemo(() => {
    const leaves = personalLeaves.map((l: any, idx: number) => ({
      id: l.id || `leave-${idx}`,
      title: `Xin nghỉ phép (${Number(l.days || l.totalDays || 1)} ngày)`,
      sub: toDayStr(l.startDate || l.start_date || l.createdAt || l.created_at),
      status: String(l.status || 'PENDING').toUpperCase(),
      targetTab: 'leave' as const,
    }));
    const adjs = personalAdjustments.map((a: any, idx: number) => ({
      id: a.id || `adj-${idx}`,
      title: a.reason || a.type || 'Giải trình chấm công',
      sub: toDayStr(a.date || a.workDate || a.createdAt || a.created_at),
      status: String(a.status || 'PENDING').toUpperCase(),
      targetTab: 'attendance' as const,
    }));
    return [...leaves, ...adjs].slice(0, 6);
  }, [personalLeaves, personalAdjustments]);

  if (personalOverviewLayoutMode === 'modern') {
    const empCode = (currentEngineer as any)?.employeeCode || user?.username || 'NV';
    const empTitle = user?.title || currentEngineer?.title || user?.role || 'Nhân sự';
    const empEmail = user?.email || currentEngineer?.email || 'Chưa cập nhật email';
    const empPhone = user?.phone || currentEngineer?.phone || 'Chưa cập nhật SĐT';
    const monthlyTargetDays = 26;
    const attendancePct = Math.min(100, Math.round((monthlyAttendanceDays / monthlyTargetDays) * 100));
    const latestNetPay = Number(latestPayroll?.totalNetPay || latestPayroll?.netPay || latestPayroll?.net_pay || 0);
    const latestPeriod = latestPayroll ? `Tháng ${latestPayroll.month || '-'}/${latestPayroll.year || '-'}` : 'Chưa có kỳ lương';

    return (
      <div className="p-3 md:p-5 space-y-4 bg-[#F8FAFC] text-slate-800 min-w-0 overflow-x-hidden">
        {/* TOP ACTION BAR + HERO CARD */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 md:p-5 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div>
              <h2 className="text-base md:text-lg font-extrabold text-slate-900">Cài đặt cá nhân</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Quản lý thông tin, chấm công, hợp đồng và gửi yêu cầu hành chính
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectPersonalTab('leave')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#002060] hover:bg-[#00184a] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px]">add</span>
                Gửi yêu cầu mới
              </button>
              <button
                type="button"
                onClick={onChangePassword}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                Đổi mật khẩu
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-14 h-14 rounded-full bg-blue-50 text-[#002060] flex items-center justify-center font-bold text-xl border border-slate-200 overflow-hidden shrink-0">
                {currentEngineer?.avatar ? (
                  <img src={currentEngineer.avatar} alt={user?.name || 'Avatar'} className="w-full h-full object-cover" />
                ) : (
                  (user?.name || user?.username || 'U').charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-base font-bold text-slate-900 truncate">{user?.name || user?.username || '-'}</span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                      isInactive ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${isInactive ? 'bg-rose-600' : 'bg-emerald-600'}`} />
                    {isInactive ? 'Đang khóa' : 'Đang hoạt động'}
                  </span>
                </div>
                <div className="text-xs text-slate-500 truncate">
                  Mã NV: <span className="font-sans tabular-nums text-slate-700">{empCode}</span> · {empTitle} · {departmentLabel}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <span className="material-symbols-outlined text-[14px] text-slate-400">mail</span>
                    {empEmail}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="material-symbols-outlined text-[14px] text-slate-400">call</span>
                    {empPhone}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 sm:gap-6 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
              <div
                onClick={() => onSelectPersonalTab('attendance')}
                className="cursor-pointer hover:opacity-80"
              >
                <div className="text-[11px] text-slate-500">Công trong tháng</div>
                <div className="text-base md:text-lg font-extrabold text-slate-900 font-sans tabular-nums mt-0.5">
                  {monthlyAttendanceDays} ngày
                </div>
              </div>
              <div
                onClick={() => onSelectPersonalTab('leave')}
                className="cursor-pointer hover:opacity-80"
              >
                <div className="text-[11px] text-slate-500">Phép năm còn lại</div>
                <div className="text-base md:text-lg font-extrabold text-slate-900 font-sans tabular-nums mt-0.5">
                  {remainingLeaveDays} ngày
                </div>
              </div>
              <div
                onClick={() => onSelectPersonalTab('projects')}
                className="cursor-pointer hover:opacity-80"
              >
                <div className="text-[11px] text-slate-500">Dự án phụ trách</div>
                <div className="text-base md:text-lg font-extrabold text-slate-900 font-sans tabular-nums mt-0.5">
                  {personalProjects.length}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* MAIN 2-COLUMN WORKSPACE */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
          {/* LEFT COLUMN (8/12) */}
          <div className="lg:col-span-8 min-w-0 space-y-4">
            {/* 1. Tóm tắt công việc & Dự án */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3 min-w-0 overflow-hidden">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 truncate">Tóm tắt công việc &amp; Dự án</h3>
                <button
                  type="button"
                  onClick={() => onSelectPersonalTab('projects')}
                  className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer shrink-0"
                >
                  Xem tất cả ({personalTasks.length})
                </button>
              </div>

              {personalTasks.length === 0 && personalProjects.length === 0 ? (
                <div className="text-xs text-slate-400 py-4 text-center">Chưa có công việc hoặc dự án được phân công.</div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Công việc / Dự án</th>
                          <th className="py-2 px-2 font-medium whitespace-nowrap">Trạng thái</th>
                          <th className="py-2 px-2 font-medium whitespace-nowrap">Tiến độ</th>
                          <th className="py-2 pl-2 text-right font-medium whitespace-nowrap">Hạn hoàn thành</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {personalTasks.slice(0, 5).map((task) => {
                          const pct = Math.min(100, Math.max(0, Math.round(getTaskEffectiveProgress(task) * 100)));
                          const isDone = task.isDone || task.status === 'Hoàn thành' || pct >= 100;
                          return (
                            <tr
                              key={task.id}
                              onClick={() => navigate(`/projects/${task.projectCode || ''}/tasks`)}
                              className="hover:bg-slate-50 cursor-pointer transition-colors"
                            >
                              <td className="py-1.5 pr-3 font-semibold text-slate-800 max-w-[240px] truncate" title={task.name}>
                                {task.name}
                              </td>
                              <td className="py-1.5 px-2 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                    isDone ? 'bg-white text-emerald-700 border-slate-200' : 'bg-slate-50 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  {isDone ? 'Hoàn thành' : task.status || 'Đang làm'}
                                </span>
                              </td>
                              <td className="py-1.5 px-2">
                                <div className="flex items-center gap-2 min-w-[90px]">
                                  <div className="flex-1 h-1 bg-slate-100 rounded-full overflow-hidden">
                                    <div className="h-full bg-blue-600 rounded-full" style={{ width: `${pct}%` }} />
                                  </div>
                                  <span className="font-sans tabular-nums text-[11px] text-slate-600 w-8 text-right">{pct}%</span>
                                </div>
                              </td>
                              <td className="py-1.5 pl-2 text-right font-sans tabular-nums text-slate-500 whitespace-nowrap">
                                {toDayStr(task.dueDate) || '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Cards */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {personalTasks.slice(0, 5).map((task) => {
                      const pct = Math.min(100, Math.max(0, Math.round(getTaskEffectiveProgress(task) * 100)));
                      const isDone = task.isDone || task.status === 'Hoàn thành' || pct >= 100;
                      return (
                        <div
                          key={task.id}
                          onClick={() => navigate(`/projects/${task.projectCode || ''}/tasks`)}
                          className="py-2.5 space-y-1.5 active:bg-slate-50"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-800 line-clamp-2">{task.name}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 border ${
                                isDone ? 'bg-white text-emerald-700 border-slate-200' : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              {isDone ? 'Hoàn thành' : task.status || 'Đang làm'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-blue-600 rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="font-sans tabular-nums font-semibold text-slate-700">{pct}%</span>
                            <span className="font-sans tabular-nums">{toDayStr(task.dueDate) || '—'}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* 2. Chấm công & Phép năm */}
            <div
              onClick={() => onSelectPersonalTab('attendance')}
              className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3 cursor-pointer hover:border-blue-300 transition-colors"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Chấm công &amp; Phép năm (Tháng này)</h3>
                <span className="text-xs font-semibold text-slate-500">{todayAttendanceStatus.label}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <div className="sm:col-span-3">
                  <div className="text-[11px] text-slate-500">Công trong tháng</div>
                  <div className="text-base font-extrabold text-slate-900 font-sans tabular-nums">{monthlyAttendanceDays} ngày</div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[11px] text-slate-500">Phép còn lại</div>
                  <div className="text-base font-extrabold text-slate-900 font-sans tabular-nums">{remainingLeaveDays} ngày</div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[11px] text-slate-500">Chờ duyệt</div>
                  <div className="text-base font-extrabold text-slate-900 font-sans tabular-nums">
                    {pendingLeavesCount + pendingAdjustmentsCount}
                  </div>
                </div>
                <div className="sm:col-span-5 space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Tiến độ ngày công tháng</span>
                    <span className="font-sans tabular-nums font-bold text-slate-700">{attendancePct}%</span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-blue-600 rounded-full transition-all" style={{ width: `${attendancePct}%` }} />
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Thông tin hợp đồng & Phiếu lương mới nhất */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Thông tin hợp đồng &amp; Phiếu lương mới nhất</h3>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1">
                  <div>
                    <div className="text-[11px] text-slate-500">Hợp đồng</div>
                    <div className="text-xs font-bold text-slate-900 mt-0.5 font-sans tabular-nums">
                      {(currentEngineer as any)?.contractCode || 'HĐLĐ'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Ngày vào làm</div>
                    <div className="text-xs font-bold text-slate-900 mt-0.5 font-sans tabular-nums">
                      {toDayStr(currentEngineer?.joinDate) || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Phiếu lương mới nhất</div>
                    <div className="text-xs font-bold text-slate-900 mt-0.5">{latestPeriod}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Thực nhận (Net)</div>
                    <div className="text-xs font-extrabold text-emerald-700 mt-0.5 font-sans tabular-nums">
                      {latestNetPay > 0 ? formatCurrency(latestNetPay) : '—'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectPersonalTab('payroll')}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 self-start sm:self-center cursor-pointer"
                >
                  Xem thêm
                </button>
              </div>
            </div>

            {/* 4. Nhật ký hoạt động gần đây */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Nhật ký hoạt động gần đây</h3>
                <button
                  type="button"
                  onClick={() => onSelectPersonalTab('journal')}
                  className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  Xem nhật ký
                </button>
              </div>
              {personalActivityLogs.length === 0 ? (
                <div className="text-xs text-slate-400 py-3">Chưa có hoạt động nào được ghi nhận gần đây.</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {personalActivityLogs.slice(0, 4).map((log, idx) => (
                    <div key={log.id || idx} className="py-2 flex items-start gap-3 text-xs">
                      <span className="font-sans tabular-nums text-[11px] text-slate-400 whitespace-nowrap">
                        {formatDateTimeVN(log.timestamp)}
                      </span>
                      <span className="text-slate-700 font-medium line-clamp-1">
                        {formatActivityAction(log.action, log.project)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN (4/12): YÊU CẦU & THỦ TỤC */}
          <div className="lg:col-span-4 min-w-0 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-4 min-w-0 overflow-hidden">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">YÊU CẦU &amp; THỦ TỤC</div>

              {/* Tạo yêu cầu nhanh */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800">Tạo yêu cầu nhanh</div>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectPersonalTab('leave')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/30 flex items-center justify-between text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[16px] text-slate-500">event_busy</span>
                      Đăng ký xin nghỉ phép
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">
                      Còn {remainingLeaveDays} ngày
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectPersonalTab('attendance')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/30 flex items-center gap-2 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] text-slate-500">schedule</span>
                    Đăng ký làm thêm giờ (OT)
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectPersonalTab('attendance')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/30 flex items-center gap-2 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] text-slate-500">fact_check</span>
                    Giải trình chấm công / Quên quẹt thẻ
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/cost-plan?tab=PAYMENT_REQUEST')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/30 flex items-center gap-2 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] text-slate-500">payments</span>
                    Yêu cầu tạm ứng / Thanh toán
                  </button>

                  <button
                    type="button"
                    onClick={onEditProfile}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/30 flex items-center gap-2 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] text-slate-500">badge</span>
                    Cập nhật thay đổi thông tin hồ sơ
                  </button>
                </div>
              </div>

              {/* Danh sách yêu cầu đang chờ duyệt */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-xs font-bold text-slate-800">Danh sách yêu cầu gần đây</div>
                {combinedRequests.length === 0 ? (
                  <div className="text-xs text-slate-400 py-2">Không có yêu cầu nào đang chờ duyệt.</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {combinedRequests.map((req) => {
                      const isApproved = req.status === 'APPROVED' || req.status === 'COMPLETED';
                      const isRejected = req.status === 'REJECTED';
                      return (
                        <div
                          key={req.id}
                          onClick={() => onSelectPersonalTab(req.targetTab)}
                          className="py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 px-1 rounded"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-800 truncate">{req.title}</div>
                            {req.sub && <div className="text-[11px] font-sans tabular-nums text-slate-400">{req.sub}</div>}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 border ${
                              isApproved
                                ? 'bg-white text-emerald-700 border-slate-200'
                                : isRejected
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                          >
                            {isApproved ? 'Đã duyệt' : isRejected ? 'Từ chối' : 'Chờ duyệt'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border-b border-slate-200 divide-y divide-slate-200 text-slate-800">
      {/* 1. Hồ sơ hiện tại */}
      <section className="p-3.5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded bg-slate-100 text-[#002060] flex items-center justify-center font-bold text-lg border border-slate-200 overflow-hidden shrink-0">
              {currentEngineer?.avatar ? (
                <img src={currentEngineer.avatar} alt={user?.name || 'Avatar'} className="w-full h-full object-cover" />
              ) : (
                (user?.name || user?.username || 'U').charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-slate-900 truncate">{user?.name || user?.username || '-'}</h2>
                <span
                  className={`text-[11px] font-semibold ${
                    isInactive ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {isInactive ? '· Đang khóa' : '· Đang hoạt động'}
                </span>
              </div>
              <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-sans tabular-nums text-slate-700">@{user?.username || '-'}</span>
                <span>·</span>
                <span>{user?.title || currentEngineer?.title || user?.role || 'Nhân viên'}</span>
                <span>·</span>
                <span>{departmentLabel}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onEditProfile}
            className="px-3 py-1.5 border border-[#002060] bg-[#002060] text-white text-xs font-semibold hover:opacity-90 cursor-pointer shrink-0"
          >
            Chỉnh sửa thông tin
          </button>
        </div>

        {/* Checklist hoàn thiện hồ sơ */}
        <div className="border-t border-slate-100 pt-2.5">
          <div className="flex items-center justify-between text-[11px] mb-2">
            <span className="font-bold text-[#002060] uppercase tracking-wider">
              Hoàn thiện hồ sơ ({completedProfileCount}/{profileItems.length})
            </span>
            <span className="text-slate-500">
              {completedProfileCount === profileItems.length ? 'Đầy đủ thông tin' : 'Cần bổ sung các mục chưa cập nhật'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-1.5 text-xs">
            {profileItems.map((item) => {
              const hasValue = Boolean(String(item.value || '').trim());
              return (
                <div key={item.label} className="flex items-start gap-1.5 min-w-0 py-0.5">
                  <span
                    className={`material-symbols-outlined text-[14px] mt-0.5 shrink-0 ${
                      hasValue ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  >
                    {hasValue ? 'check_circle' : 'radio_button_unchecked'}
                  </span>
                  <div className="min-w-0">
                    <span className="text-slate-500">{item.label}: </span>
                    <span className={hasValue ? 'font-medium text-slate-800 break-words' : 'text-amber-700 font-medium'}>
                      {hasValue ? item.value : 'Chưa cập nhật'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Việc cần tôi xử lý */}
      {isLoading ? (
        <section className="px-3 py-5 flex items-center justify-center gap-2 text-xs text-slate-500">
          <span className="w-4 h-4 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
          <span>Đang tải dữ liệu...</span>
        </section>
      ) : error ? (
        <section className="px-3 py-4 text-center space-y-1.5">
          <div className="text-xs text-rose-600">{error}</div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-2.5 py-1 border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Thử lại
            </button>
          )}
        </section>
      ) : (
      <section className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
        <button
          type="button"
          onClick={() => onSelectPersonalTab('attendance')}
          className="px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <div className="text-[11px] text-slate-500">Chấm công hôm nay</div>
          <div
            className={`text-xs font-bold mt-1 ${
              todayAttendanceStatus.tone === 'emerald'
                ? 'text-emerald-700'
                : todayAttendanceStatus.tone === 'amber'
                ? 'text-amber-700'
                : 'text-slate-700'
            }`}
          >
            {todayAttendanceStatus.label}
          </div>
          <div className="text-[11px] text-[#002060] mt-0.5">Mở chấm công cá nhân →</div>
        </button>

        <button
          type="button"
          onClick={() => onSelectPersonalTab('leave')}
          className="px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <div className="text-[11px] text-slate-500">Đơn nghỉ & bù công chờ duyệt</div>
          <div
            className={`text-base font-bold tabular-nums mt-0.5 ${
              pendingLeavesCount + pendingAdjustmentsCount > 0 ? 'text-amber-700' : 'text-slate-800'
            }`}
          >
            {pendingLeavesCount + pendingAdjustmentsCount}
          </div>
          <div className="text-[11px] text-slate-500">
            {pendingLeavesCount} nghỉ phép · {pendingAdjustmentsCount} bù công
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/my-tasks?scope=assigned')}
          className="px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <div className="text-[11px] text-slate-500">Công việc đang giao</div>
          <div className="text-base font-bold text-[#002060] tabular-nums mt-0.5">{personalTaskSummary.openCount}</div>
          <div className="text-[11px] text-rose-600">
            {personalTaskSummary.urgentCount > 0
              ? `${personalTaskSummary.urgentCount} việc quá hạn / đến hạn 3 ngày`
              : 'Không có việc gấp'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSelectSettingsTab('notifications')}
          className="px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <div className="text-[11px] text-slate-500">Thông báo chưa đọc</div>
          <div
            className={`text-base font-bold tabular-nums mt-0.5 ${
              unreadNotificationsCount > 0 ? 'text-rose-600' : 'text-slate-800'
            }`}
          >
            {unreadNotificationsCount}
          </div>
          <div className="text-[11px] text-[#002060] mt-0.5">Cài đặt thông báo →</div>
        </button>
      </section>
      )}

      {/* 3. Thông tin cá nhân liên quan công việc */}
      <section className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-3.5 flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">Dự án tham gia</span>
              <button
                type="button"
                onClick={() => onSelectPersonalTab('projects')}
                className="text-[11px] text-[#002060] font-semibold hover:underline cursor-pointer"
              >
                Xem ({personalProjects.length}) →
              </button>
            </div>
            {personalProjects.length === 0 ? (
              <div className="text-xs text-slate-500">Chưa được gán vào dự án nào</div>
            ) : (
              <div className="space-y-1">
                {personalProjects.slice(0, 4).map((p) => (
                  <div
                    key={p.id}
                    onClick={() => navigate(`/projects/${p.id}/overview`)}
                    className="text-xs text-slate-700 hover:text-[#002060] truncate cursor-pointer"
                  >
                    · {p.name}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="p-3.5 flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">Hợp đồng lao động</span>
              <button
                type="button"
                onClick={() => onSelectPersonalTab('contract')}
                className="text-[11px] text-[#002060] font-semibold hover:underline cursor-pointer"
              >
                Chi tiết →
              </button>
            </div>
            <div className="text-xs text-slate-500">
              Hệ thống hiện chưa có dữ liệu hợp đồng lao động cho tài khoản này
            </div>
          </div>
        </div>

        <div className="p-3.5 flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">Kỳ lương cá nhân</span>
              <button
                type="button"
                onClick={() => onSelectPersonalTab('payroll')}
                className="text-[11px] text-[#002060] font-semibold hover:underline cursor-pointer"
              >
                Bảng lương →
              </button>
            </div>
            {personalPayroll.length === 0 ? (
              <div className="text-xs text-slate-500">Chưa có kỳ lương cá nhân được lập trong tháng này</div>
            ) : (
              <div className="space-y-1 text-xs">
                {personalPayroll.slice(0, 2).map((item: any, idx: number) => (
                  <div key={item.id || idx} className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">
                      Tháng {item.month || '-'}/{item.year || '-'}
                    </span>
                    <span className="font-bold text-[#002060] tabular-nums">
                      {formatCurrency(Number(item.netSalary || item.net_salary || item.takeHomePay || 0))}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 4. Bảo mật & Tài khoản + 5. Cài đặt đang áp dụng */}
      <section className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        {/* 4. Bảo mật & Tài khoản */}
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">Bảo mật và tài khoản</h3>
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsAccountActionOpen((v) => !v)}
                className="flex items-center gap-1.5 border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <span>Thao tác tài khoản</span>
                <span className="material-symbols-outlined text-[15px] text-slate-500">
                  {isAccountActionOpen ? 'expand_less' : 'expand_more'}
                </span>
              </button>
              {isAccountActionOpen && (
                <div className="absolute right-0 z-30 mt-1 w-48 border border-slate-200 bg-white p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAccountActionOpen(false);
                      onEditProfile();
                    }}
                    className="block w-full px-2.5 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Chỉnh sửa thông tin
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAccountActionOpen(false);
                      onChangePassword();
                    }}
                    className="block w-full px-2.5 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Đổi mật khẩu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAccountActionOpen(false);
                      onLogout();
                    }}
                    className="block w-full px-2.5 py-1.5 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    Đăng xuất
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500">Phiên đăng nhập hiện tại</span>
              <span className="font-semibold text-emerald-700">Đang hoạt động ({user?.username || '-'})</span>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500">Lần đăng nhập gần nhất</span>
              <span className="text-slate-700 tabular-nums">
                {lastLoginLog ? formatDateTimeVN(lastLoginLog.timestamp) : 'Chưa có dữ liệu lịch sử đăng nhập'}
              </span>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500">Thông tin bảo mật cần bổ sung</span>
              <span className={securityMissing.length > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                {securityMissing.length > 0 ? securityMissing.join(', ') : 'Đã đầy đủ'}
              </span>
            </div>
          </div>
        </div>

        {/* 5. Cài đặt đang áp dụng */}
        <div className="p-3.5 space-y-2.5">
          <h3 className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">Cài đặt đang áp dụng</h3>
          <div className="divide-y divide-slate-100 text-xs">
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-600">
                Sidebar: <strong className="text-slate-800">{sidebarHoverToExpand ? 'Tự mở khi di chuột' : 'Cố định / Nút bấm'}</strong>
              </span>
              <button
                type="button"
                onClick={() => onSelectSettingsTab('appearance')}
                className="text-[#002060] hover:underline font-semibold cursor-pointer shrink-0"
              >
                Điều chỉnh →
              </button>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-600">
                Hiển thị mặc định: <strong className="text-slate-800">{VIEW_MODE_LABELS[appViewMode] || appViewMode}</strong>
              </span>
              <button
                type="button"
                onClick={() => onSelectSettingsTab('appearance')}
                className="text-[#002060] hover:underline font-semibold cursor-pointer shrink-0"
              >
                Điều chỉnh →
              </button>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-600">
                Danh sách & bảng:{' '}
                <strong className="text-slate-800">
                  {tablePaginationMode === 'infinite' ? 'Cuộn tải thêm' : 'Phân trang'} ({tablePageSize || 25} dòng)
                </strong>
              </span>
              <button
                type="button"
                onClick={() => onSelectSettingsTab('appearance')}
                className="text-[#002060] hover:underline font-semibold cursor-pointer shrink-0"
              >
                Điều chỉnh →
              </button>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-600">
                Thông báo:{' '}
                <strong className="text-slate-800">
                  {showNotificationBell ? 'Hiện chuông' : 'Ẩn chuông'} · {autoShowNotificationPopup ? 'Tự bật popup' : 'Tắt popup'}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => onSelectSettingsTab('notifications')}
                className="text-[#002060] hover:underline font-semibold cursor-pointer shrink-0"
              >
                Điều chỉnh →
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Nhật ký cá nhân gần đây */}
      <section className="p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">
            Nhật ký cá nhân gần đây ({personalActivityLogs.length})
          </h3>
          <button
            type="button"
            onClick={() => onSelectPersonalTab('journal')}
            className="text-[11px] text-[#002060] font-semibold hover:underline cursor-pointer"
          >
            Xem nhật ký cá nhân →
          </button>
        </div>

        {personalActivityLogs.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-500">
            Chưa có hoạt động cá nhân nào được ghi nhận gần đây
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto custom-scrollbar">
            {personalActivityLogs.map((log) => (
              <div key={log.id} className="py-1.5 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <span className="text-slate-800 font-medium">{formatActivityAction(log.action, log.project)}</span>
                  {log.project && <span className="ml-2 text-[11px] text-slate-500">({log.project})</span>}
                </div>
                <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                  {formatDateTimeVN(log.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
