import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AuthUser } from '../../services/authStore';
import { useDepartmentStore } from '../../services/departmentStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { useUIStore } from '../../services/uiStore';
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
                <span className="font-mono text-slate-700">@{user?.username || '-'}</span>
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
          <div className="text-[10px] text-[#002060] mt-0.5">Mở chấm công cá nhân →</div>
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
          <div className="text-[10px] text-slate-400">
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
          <div className="text-[10px] text-rose-600">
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
          <div className="text-[10px] text-[#002060] mt-0.5">Cài đặt thông báo →</div>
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
              <div className="text-xs text-slate-400">Chưa được gán vào dự án nào</div>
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
            <div className="text-xs text-slate-400">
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
              <div className="text-xs text-slate-400">Chưa có kỳ lương cá nhân được lập trong tháng này</div>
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
                <div className="absolute right-0 z-30 mt-1 w-48 border border-slate-200 bg-white p-1 shadow-md">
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
          <div className="py-4 text-center text-xs text-slate-400">
            Chưa có hoạt động cá nhân nào được ghi nhận gần đây
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto custom-scrollbar">
            {personalActivityLogs.map((log) => (
              <div key={log.id} className="py-1.5 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <span className="text-slate-800 font-medium">{formatActivityAction(log.action, log.project)}</span>
                  {log.project && <span className="ml-2 text-[11px] text-slate-400">({log.project})</span>}
                </div>
                <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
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
