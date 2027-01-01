import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from 'recharts';
import { calculateYearLeaveAccrual } from '../../utils/leaveAccrualRules';
import { useTableDisplay, TablePaginationFooter } from '../common/TablePagination';
import { CustomSelect } from '../common/CustomSelect';
import type { AuthUser } from '../../services/authStore';
import type { ActivityLog, Engineer, Project, Task } from '../../types';

// Re-export helper formatActivityAction để dùng chung
export function formatPersonalActivityAction(rawAction?: string, project?: string): string {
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

function formatDateVN(raw?: string): string {
  if (!raw) return '-';
  const ymd = toDayStr(raw);
  const parts = ymd.split('-');
  if (parts.length !== 3) return raw;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatTimeVN(raw?: string): string {
  if (!raw) return '-';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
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

interface DataStateProps {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  children: React.ReactNode;
}

const PersonalDataWrapper: React.FC<DataStateProps> = ({ loading, error, onRetry, children }) => {
  if (loading) {
    return (
      <div className="bg-white border border-slate-200 px-3 py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
        <span className="w-4 h-4 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
        <span>Đang tải dữ liệu...</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="bg-white border border-slate-200 px-4 py-6 text-center space-y-2">
        <div className="text-xs text-rose-600 font-medium">{error}</div>
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1 border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    );
  }
  return <>{children}</>;
};

/* ==================== C. CHẤM CÔNG CÁ NHÂN ==================== */
interface PersonalAttendanceSubTabProps {
  logs: any[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

type AttPeriod = 'today' | 'week' | 'month' | 'custom';

const WORK_LOC_LABELS: Record<string, string> = {
  office: 'Văn phòng',
  field: 'Công trường',
  remote: 'Công tác',
};

export const PersonalAttendanceSubTab: React.FC<PersonalAttendanceSubTabProps> = ({
  logs,
  loading,
  error,
  onRetry,
}) => {
  const now = new Date();
  const todayStr = toDayStr(now.toISOString());
  const [period, setPeriod] = useState<AttPeriod>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const dateRange = useMemo(() => {
    if (period === 'today') return { from: todayStr, to: todayStr };
    if (period === 'week') {
      const d = new Date(now);
      const day = d.getDay() || 7;
      d.setDate(d.getDate() - (day - 1));
      return { from: toDayStr(d.toISOString()), to: todayStr };
    }
    if (period === 'custom') return { from: customFrom || todayStr, to: customTo || todayStr };
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: toDayStr(start.toISOString()), to: todayStr };
  }, [period, customFrom, customTo, todayStr]);

  const filteredLogs = useMemo(() => {
    return logs.filter((item) => {
      const day = toDayStr(item.checkInTime || item.check_in_time || item.date);
      if (!day) return false;
      return day >= dateRange.from && day <= dateRange.to;
    });
  }, [logs, dateRange]);

  const stats = useMemo(() => {
    const days = new Set<string>();
    let checkedOut = 0;
    let openCheckIn = 0;
    let lateOrEarly = 0;
    filteredLogs.forEach((l) => {
      const day = toDayStr(l.checkInTime || l.check_in_time || l.date);
      if (day) days.add(day);
      if (l.checkOutTime || l.check_out_time) checkedOut++;
      else openCheckIn++;
      if (l.shiftStatus === 'late' || l.shiftStatus === 'early' || (l.shiftLateMinutes && l.shiftLateMinutes > 0)) {
        lateOrEarly++;
      }
    });
    return {
      workDays: days.size,
      checkedOut,
      openCheckIn,
      lateOrEarly,
    };
  }, [filteredLogs]);

  const weeklyTrend = useMemo(() => {
    const map = new Map<string, { present: number; late: number; missingOut: number }>();
    filteredLogs.forEach((l) => {
      const day = toDayStr(l.checkInTime || l.check_in_time || l.date);
      if (!day) return;
      const entry = map.get(day) || { present: 0, late: 0, missingOut: 0 };
      entry.present++;
      if (l.shiftStatus === 'late' || (l.shiftLateMinutes && l.shiftLateMinutes > 0)) entry.late++;
      if (!(l.checkOutTime || l.check_out_time)) entry.missingOut++;
      map.set(day, entry);
    });
    const rows = Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14)
      .map(([d, v]) => ({
        label: d.slice(5).split('-').reverse().join('/'),
        ...v,
      }));
    return { rows, hasEnough: rows.length >= 2 };
  }, [filteredLogs]);

  const pagination = useTableDisplay(filteredLogs, `${period}|${dateRange.from}|${dateRange.to}`, 'settings-personal-attendance');

  return (
    <PersonalDataWrapper loading={loading} error={error} onRetry={onRetry}>
      <div className="bg-white border-b border-slate-200 divide-y divide-slate-200">
        {/* Filter kỳ */}
        <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center border-b border-slate-200 text-xs">
            {(
              [
                { id: 'today', label: 'Hôm nay' },
                { id: 'week', label: 'Tuần này' },
                { id: 'month', label: 'Tháng này' },
                { id: 'custom', label: 'Tùy chỉnh' },
              ] as { id: AttPeriod; label: string }[]
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`px-2.5 py-1.5 -mb-px border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                  period === p.id
                    ? 'border-[#002060] text-[#002060] font-bold'
                    : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {period === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="border border-slate-200 px-2 py-1 text-xs bg-white"
              />
              <span className="text-slate-500">–</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="border border-slate-200 px-2 py-1 text-xs bg-white"
              />
            </div>
          )}
        </div>

        {/* Tóm tắt */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">Số ngày công</div>
            <div className="text-lg font-bold text-[#002060] tabular-nums">{stats.workDays}</div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">Đã check-out</div>
            <div className="text-lg font-bold text-emerald-700 tabular-nums">{stats.checkedOut}</div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">Chưa check-out</div>
            <div className={`text-lg font-bold tabular-nums ${stats.openCheckIn > 0 ? 'text-amber-700' : 'text-slate-800'}`}>
              {stats.openCheckIn}
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">Đi muộn / Về sớm</div>
            <div className={`text-lg font-bold tabular-nums ${stats.lateOrEarly > 0 ? 'text-rose-600' : 'text-slate-800'}`}>
              {stats.lateOrEarly}
            </div>
          </div>
        </div>

        {/* Biểu đồ nhỏ nếu đủ dữ liệu */}
        {weeklyTrend.hasEnough && (
          <div className="p-3">
            <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider mb-2">
              Thống kê theo ngày trong kỳ
            </div>
            <div className="h-[160px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyTrend.rows} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: '4px', border: '1px solid #e2e8f0', boxShadow: 'none', fontSize: '11px' }} />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                  <Bar isAnimationActive={false} dataKey="present" name="Có mặt" fill="#002060" maxBarSize={20} />
                  <Bar isAnimationActive={false} dataKey="late" name="Đi muộn" fill="#d97706" maxBarSize={20} />
                  <Bar isAnimationActive={false} dataKey="missingOut" name="Thiếu check-out" fill="#dc2626" maxBarSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Bảng log */}
        {filteredLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">Chưa có dữ liệu chấm công trong kỳ đã chọn</div>
        ) : (
          <>
            <div onScroll={pagination.handleScroll} className="overflow-x-auto overflow-y-auto max-h-[380px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Ngày</th>
                    <th className="py-2 px-3">Check-in</th>
                    <th className="py-2 px-3">Check-out</th>
                    <th className="py-2 px-3">Ca</th>
                    <th className="py-2 px-3">Hình thức</th>
                    <th className="py-2 px-3">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagination.displayedItems.map((item, idx) => {
                    const ci = item.checkInTime || item.check_in_time;
                    const co = item.checkOutTime || item.check_out_time;
                    const locType = item.workLocationType || item.work_location_type;
                    const st =
                      !co
                        ? 'Thiếu check-out'
                        : item.shiftStatus === 'late'
                        ? 'Đi muộn'
                        : item.shiftStatus === 'early'
                        ? 'Về sớm'
                        : 'Hoàn tất';
                    return (
                      <tr key={item.id || idx} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-medium text-slate-800 tabular-nums whitespace-nowrap">
                          {formatDateVN(ci || item.date)}
                        </td>
                        <td className="py-2 px-3 tabular-nums text-slate-700 whitespace-nowrap">{formatTimeVN(ci)}</td>
                        <td className="py-2 px-3 tabular-nums text-slate-700 whitespace-nowrap">{co ? formatTimeVN(co) : '-'}</td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{item.shiftName || 'Theo giờ'}</td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                          {locType ? WORK_LOC_LABELS[locType] || locType : 'Chưa phân loại'}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              !co
                                ? 'text-amber-700'
                                : item.shiftStatus === 'late' || item.shiftStatus === 'early'
                                ? 'text-rose-600'
                                : 'text-emerald-700'
                            }`}
                          >
                            {st}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePaginationFooter pagination={pagination} unitLabel="lượt" />
          </>
        )}
      </div>
    </PersonalDataWrapper>
  );
};

/* ==================== D. NGHỈ PHÉP CÁ NHÂN ==================== */
interface PersonalLeaveSubTabProps {
  leaves: any[];
  currentEngineer?: Engineer;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

export const PersonalLeaveSubTab: React.FC<PersonalLeaveSubTabProps> = ({
  leaves,
  currentEngineer,
  loading,
  error,
  onRetry,
}) => {
  const [statusTab, setStatusTab] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    leaves.forEach((l) => {
      const s = String(l.status || '').toUpperCase();
      if (s === 'APPROVED') approved++;
      else if (s === 'REJECTED') rejected++;
      else pending++;
    });
    return { pending, approved, rejected, total: leaves.length };
  }, [leaves]);

  const leaveBalance = useMemo(() => {
    if (!currentEngineer?.joinDate) return null;
    try {
      return calculateYearLeaveAccrual(
        currentEngineer.id,
        new Date().getFullYear(),
        leaves,
        new Date().getMonth() + 1,
        [],
        currentEngineer.joinDate
      );
    } catch {
      return null;
    }
  }, [currentEngineer, leaves]);

  const filtered = useMemo(() => {
    if (statusTab === 'all') return leaves;
    return leaves.filter((l) => {
      const s = String(l.status || '').toUpperCase();
      if (statusTab === 'approved') return s === 'APPROVED';
      if (statusTab === 'rejected') return s === 'REJECTED';
      return s !== 'APPROVED' && s !== 'REJECTED';
    });
  }, [leaves, statusTab]);

  const pagination = useTableDisplay(filtered, statusTab, 'settings-personal-leave');

  return (
    <PersonalDataWrapper loading={loading} error={error} onRetry={onRetry}>
      <div className="bg-white border-b border-slate-200 divide-y divide-slate-200">
        {/* Tóm tắt */}
        <div className={`grid grid-cols-2 ${leaveBalance ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} divide-y sm:divide-y-0 sm:divide-x divide-slate-200`}>
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">Chờ duyệt</div>
            <div className="text-lg font-bold text-amber-700 tabular-nums">{counts.pending}</div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">Đã duyệt</div>
            <div className="text-lg font-bold text-emerald-700 tabular-nums">{counts.approved}</div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">Từ chối</div>
            <div className="text-lg font-bold text-rose-600 tabular-nums">{counts.rejected}</div>
          </div>
          {leaveBalance && (
            <div className="px-3 py-2">
              <div className="text-[11px] text-slate-500">Phép năm khả dụng</div>
              <div className="text-lg font-bold text-[#002060] tabular-nums">
                {leaveBalance.currentRemainingLeave} ngày
              </div>
            </div>
          )}
        </div>

        {/* Filter trạng thái */}
        <div className="px-3 flex items-center border-b border-slate-200 text-xs">
          {(
            [
              { id: 'all', label: `Tất cả (${counts.total})` },
              { id: 'pending', label: `Chờ duyệt (${counts.pending})` },
              { id: 'approved', label: `Đã duyệt (${counts.approved})` },
              { id: 'rejected', label: `Từ chối (${counts.rejected})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusTab(t.id)}
              className={`px-2.5 py-2 -mb-px border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                statusTab === t.id
                  ? 'border-[#002060] text-[#002060] font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">Chưa có đơn nghỉ phép phù hợp</div>
        ) : (
          <>
            <div onScroll={pagination.handleScroll} className="overflow-x-auto overflow-y-auto max-h-[380px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Loại nghỉ</th>
                    <th className="py-2 px-3">Từ ngày</th>
                    <th className="py-2 px-3">Đến ngày</th>
                    <th className="py-2 px-3 text-right">Số ngày</th>
                    <th className="py-2 px-3">Trạng thái</th>
                    <th className="py-2 px-3">Người duyệt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagination.displayedItems.map((item, idx) => {
                    const s = String(item.status || '').toUpperCase();
                    const stLabel =
                      s === 'APPROVED'
                        ? 'Đã duyệt'
                        : s === 'REJECTED'
                        ? 'Từ chối'
                        : s === 'APPROVED_STEP1'
                        ? 'Chờ duyệt Cấp 2'
                        : 'Chờ duyệt';
                    return (
                      <tr key={item.id || idx} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-semibold text-slate-800">{item.leaveType || item.type || 'Nghỉ phép'}</td>
                        <td className="py-2 px-3 tabular-nums text-slate-600">{formatDateVN(item.startDate || item.start_date)}</td>
                        <td className="py-2 px-3 tabular-nums text-slate-600">{formatDateVN(item.endDate || item.end_date)}</td>
                        <td className="py-2 px-3 text-right tabular-nums font-semibold">{item.totalDays ?? '-'}</td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              s === 'APPROVED'
                                ? 'text-emerald-700'
                                : s === 'REJECTED'
                                ? 'text-rose-600'
                                : 'text-amber-700'
                            }`}
                          >
                            {stLabel}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {item.step2ReviewerName || item.step1ReviewerName || item.reviewerName || '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePaginationFooter pagination={pagination} unitLabel="đơn" />
          </>
        )}
      </div>
    </PersonalDataWrapper>
  );
};

/* ==================== F. DỰ ÁN ĐANG THAM GIA ==================== */
interface PersonalProjectsSubTabProps {
  projects: Project[];
  tasks: Task[];
  user: AuthUser | null;
}

export const PersonalProjectsSubTab: React.FC<PersonalProjectsSubTabProps> = ({
  projects,
  tasks,
  user,
}) => {
  const navigate = useNavigate();
  const todayStr = toDayStr(new Date().toISOString());

  const rows = useMemo(() => {
    return projects.map((p) => {
      const pTasks = tasks.filter(
        (t) =>
          String(t.projectCode || '').toLowerCase() === String(p.code || '').toLowerCase() ||
          String(t.projectName || '').toLowerCase() === String(p.name || '').toLowerCase()
      );
      const done = pTasks.filter((t) => t.isDone || t.status === 'Hoàn thành' || Number(t.progress) >= 100).length;
      const overdue = pTasks.filter((t) => {
        if (t.isDone || t.status === 'Hoàn thành' || Number(t.progress) >= 100) return false;
        const due = toDayStr(t.dueDate);
        return Boolean(due && due < todayStr);
      }).length;
      const isManager =
        (user?.id && p.managerId && String(p.managerId) === String(user.id)) ||
        (user?.name && p.managerName && p.managerName.trim().toLowerCase() === user.name.trim().toLowerCase());
      return {
        project: p,
        roleLabel: isManager ? 'Quản lý dự án' : 'Thành viên',
        assignedCount: pTasks.length,
        doneCount: done,
        overdueCount: overdue,
        statusLabel:
          p.status === 'completed' ? 'Hoàn thành' : p.status === 'on_hold' ? 'Tạm dừng' : 'Đang triển khai',
      };
    });
  }, [projects, tasks, user, todayStr]);

  const pagination = useTableDisplay(rows, projects.length, 'settings-personal-projects');

  return (
    <div className="bg-white border border-slate-200 divide-y divide-slate-200">
      {rows.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500">Chưa có dự án nào được phân công cho tài khoản này</div>
      ) : (
        <>
          {/* Mobile Card List View */}
          <div className="md:hidden w-full bg-white divide-y divide-slate-200">
            {pagination.displayedItems.map((r) => (
              <div
                key={r.project.id}
                onClick={() => navigate(`/projects/${r.project.id}/tasks`)}
                className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-sans tabular-nums text-[11px] font-bold text-slate-500">{r.project.code || '—'}</span>
                  <span className={`px-1.5 py-0.5 rounded-sm text-[11px] font-bold border shrink-0 ${
                    r.project.status === 'completed'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : r.project.status === 'on_hold'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-blue-50 text-[#002060] border-blue-200'
                  }`}>
                    {r.statusLabel}
                  </span>
                </div>

                <div className="mt-1 text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                  {r.project.name}
                </div>

                <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-600 font-medium tabular-nums">
                  <span>Vai trò: <b className="text-slate-800 font-bold">{r.roleLabel}</b></span>
                  <div className="flex items-center gap-2">
                    <span>Giao: <b className="text-slate-900 font-bold">{r.assignedCount}</b></span>
                    <span>•</span>
                    <span>Xong: <b className="text-emerald-700 font-bold">{r.doneCount}</b></span>
                    {r.overdueCount > 0 && (
                      <>
                        <span>•</span>
                        <span>Quá hạn: <b className="text-rose-600 font-bold">{r.overdueCount}</b></span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table View */}
          <div onScroll={pagination.handleScroll} className="hidden md:block overflow-x-auto overflow-y-auto max-h-[400px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3">Dự án</th>
                  <th className="py-2 px-3">Vai trò</th>
                  <th className="py-2 px-3 text-right">Việc được giao</th>
                  <th className="py-2 px-3 text-right">Hoàn thành</th>
                  <th className="py-2 px-3 text-right">Quá hạn</th>
                  <th className="py-2 px-3">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagination.displayedItems.map((r) => (
                  <tr
                    key={r.project.id}
                    onClick={() => navigate(`/projects/${r.project.id}/tasks`)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-2 px-3 font-semibold text-[#002060]">{r.project.name}</td>
                    <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{r.roleLabel}</td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold">{r.assignedCount}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-emerald-700 font-semibold">{r.doneCount}</td>
                    <td
                      className={`py-2 px-3 text-right tabular-nums font-bold ${
                        r.overdueCount > 0 ? 'text-rose-600' : 'text-slate-500'
                      }`}
                    >
                      {r.overdueCount}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap text-slate-700">{r.statusLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePaginationFooter pagination={pagination} unitLabel="dự án" />
        </>
      )}
    </div>
  );
};

/* ==================== G. BẢNG LƯƠNG CÁ NHÂN ==================== */
interface PersonalPayrollSubTabProps {
  payrolls: any[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

export const PersonalPayrollSubTab: React.FC<PersonalPayrollSubTabProps> = ({
  payrolls,
  loading,
  error,
  onRetry,
}) => {
  const pagination = useTableDisplay(payrolls, payrolls.length, 'settings-personal-payroll');

  return (
    <PersonalDataWrapper loading={loading} error={error} onRetry={onRetry}>
      <div className="bg-white border-b border-slate-200 divide-y divide-slate-200">
        {payrolls.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Chưa có bảng lương cá nhân được lập cho kỳ hiện tại
          </div>
        ) : (
          <>
            <div onScroll={pagination.handleScroll} className="overflow-x-auto overflow-y-auto max-h-[380px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Kỳ lương</th>
                    <th className="py-2 px-3">Trạng thái</th>
                    <th className="py-2 px-3">Ngày chi</th>
                    <th className="py-2 px-3 text-right">Thực nhận</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagination.displayedItems.map((item, idx) => {
                    const st =
                      item.paymentStatus === 'paid'
                        ? 'Đã chi'
                        : item.isLocked
                        ? 'Đã khóa'
                        : item.signatureStatus === 'signed'
                        ? 'Đã xác nhận'
                        : item.signatureStatus === 'disputed'
                        ? 'Có thắc mắc'
                        : 'Chờ xác nhận';
                    return (
                      <tr key={item.id || idx} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-semibold text-slate-800">
                          Tháng {item.month || '-'}/{item.year || '-'}
                        </td>
                        <td className="py-2 px-3 text-slate-700 font-medium">{st}</td>
                        <td className="py-2 px-3 tabular-nums text-slate-600">
                          {item.paymentDate ? formatDateVN(item.paymentDate) : '-'}
                        </td>
                        <td className="py-2 px-3 text-right font-bold text-[#002060] tabular-nums">
                          {formatCurrency(Number(item.netSalary || item.net_salary || item.takeHomePay || 0))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePaginationFooter pagination={pagination} unitLabel="kỳ lương" />
          </>
        )}
      </div>
    </PersonalDataWrapper>
  );
};

/* ==================== H. NHẬT KÝ CÁ NHÂN ==================== */
interface PersonalJournalSubTabProps {
  logs: ActivityLog[];
  user: AuthUser | null;
}

type JournalTypeFilter = 'ALL' | 'ATTENDANCE' | 'LEAVE' | 'TASK' | 'SECURITY' | 'PAYROLL';

export const PersonalJournalSubTab: React.FC<PersonalJournalSubTabProps> = ({ logs, user }) => {
  const [typeFilter, setTypeFilter] = useState<JournalTypeFilter>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const myLogs = useMemo(() => {
    const uname = String(user?.name || '').trim().toLowerCase();
    const uusername = String(user?.username || '').trim().toLowerCase();
    return logs.filter((l) => {
      const lu = String(l.user || '').trim().toLowerCase();
      if (!(uname && lu === uname) && !(uusername && lu === uusername)) return false;

      const text = `${formatPersonalActivityAction(l.action, l.project)} ${l.project || ''}`.toLowerCase();
      if (typeFilter === 'ATTENDANCE' && !text.includes('chấm công') && !text.includes('check')) return false;
      if (typeFilter === 'LEAVE' && !text.includes('nghỉ phép') && !text.includes('bù công')) return false;
      if (typeFilter === 'TASK' && !text.includes('công việc') && !text.includes('task')) return false;
      if (typeFilter === 'SECURITY' && !text.includes('đăng nhập') && !text.includes('mật khẩu') && !text.includes('hồ sơ')) return false;
      if (typeFilter === 'PAYROLL' && !text.includes('bảng lương') && !text.includes('payroll')) return false;

      const day = toDayStr(l.timestamp);
      if (dateFrom && day && day < dateFrom) return false;
      if (dateTo && day && day > dateTo) return false;
      return true;
    });
  }, [logs, user, typeFilter, dateFrom, dateTo]);

  const pagination = useTableDisplay(myLogs, `${typeFilter}|${dateFrom}|${dateTo}`, 'settings-personal-journal');

  return (
    <div className="bg-white border border-slate-200 divide-y divide-slate-200">
      <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="w-48">
          <CustomSelect
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as JournalTypeFilter)}
            className="text-xs py-1.5 px-2.5 !rounded bg-white border border-slate-200"
          >
            <option value="ALL">Tất cả hoạt động</option>
            <option value="ATTENDANCE">Chấm công</option>
            <option value="LEAVE">Nghỉ phép & Bù công</option>
            <option value="TASK">Công việc</option>
            <option value="PAYROLL">Bảng lương</option>
            <option value="SECURITY">Hồ sơ & Bảo mật</option>
          </CustomSelect>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="border border-slate-200 px-2 py-1 text-xs bg-white"
          />
          <span className="text-slate-500">–</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="border border-slate-200 px-2 py-1 text-xs bg-white"
          />
        </div>
      </div>

      {myLogs.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500">
          Chưa có hoạt động cá nhân nào được ghi nhận trong khoảng thời gian này
        </div>
      ) : (
        <>
          <div onScroll={pagination.handleScroll} className="overflow-y-auto max-h-[420px] divide-y divide-slate-100">
            {pagination.displayedItems.map((log) => (
              <div key={log.id} className="px-3 py-2 flex items-start justify-between gap-3 text-xs hover:bg-slate-50">
                <div className="min-w-0">
                  <div className="font-medium text-slate-800">{formatPersonalActivityAction(log.action, log.project)}</div>
                  {log.project && <div className="text-[11px] text-slate-500 mt-0.5">{log.project}</div>}
                </div>
                <span className="text-[11px] text-slate-500 tabular-nums shrink-0">{formatDateTimeVN(log.timestamp)}</span>
              </div>
            ))}
          </div>
          <TablePaginationFooter pagination={pagination} unitLabel="hoạt động" />
        </>
      )}
    </div>
  );
};
