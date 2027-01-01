import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { RefreshCw, AlertCircle, Search, ChevronLeft, ChevronRight, History } from 'lucide-react';
import { CustomSelect } from '../common/CustomSelect';
import type {
  PersonnelProfileData,
  PersonnelProfileTabKey,
  PersonnelMaterialRow,
} from '../../services/personnelProfileService';

interface TabsProps {
  activeTab: PersonnelProfileTabKey;
  person?: any;
  data: PersonnelProfileData | null;
  loading: boolean;
  error: string | null;
  canViewFunds: boolean;
  canViewAdmin?: boolean;
  onRetry: () => void;
  onNavigateTab: (tab: PersonnelProfileTabKey) => void;
  onOpenProject?: (projectCode: string) => void;
  onOpenTask?: (taskId: string) => void;
}

const fmtCurrency = (n: number) =>
  new Intl.NumberFormat('vi-VN').format(Math.round(n || 0)) + ' đ';

const fmtDate = (s?: string) => {
  if (!s) return '—';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('vi-VN');
};

function TabStateWrapper({
  loading,
  error,
  onRetry,
  children,
}: {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  children: React.ReactNode;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-xs text-slate-500">
        <RefreshCw className="w-4 h-4 animate-spin mr-2 text-[#002060]" />
        Đang tải dữ liệu hồ sơ nhân sự...
      </div>
    );
  }
  if (error) {
    return (
      <div className="border border-rose-200 bg-rose-50 p-4 flex items-center justify-between text-xs text-rose-700">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="px-2.5 py-1 border border-rose-300 bg-white text-rose-700 hover:bg-rose-100 font-medium"
        >
          Tải lại
        </button>
      </div>
    );
  }
  return <>{children}</>;
}

function EmptyBlock({ text }: { text: string }) {
  return (
    <div className="py-5 px-4 text-center text-xs text-slate-500 italic">
      {text}
    </div>
  );
}

export const PersonnelProfileTabs: React.FC<TabsProps> = ({
  activeTab,
  person,
  data,
  loading,
  error,
  canViewFunds,
  canViewAdmin = false,
  onRetry,
  onNavigateTab,
  onOpenProject,
  onOpenTask,
}) => {
  // Filters & pagination states
  const [projSearch, setProjSearch] = useState('');
  const [projStatus, setProjStatus] = useState('ALL');
  const [projRole, setProjRole] = useState('ALL');

  const [taskSearch, setTaskSearch] = useState('');
  const [taskProject, setTaskProject] = useState('ALL');
  const [taskStatus, setTaskStatus] = useState('ALL');
  const [taskPage, setTaskPage] = useState(1);

  const [matProject, setMatProject] = useState('ALL');
  const [matCategory, setMatCategory] = useState('ALL');
  const [selectedMatHistory, setSelectedMatHistory] = useState<PersonnelMaterialRow | null>(null);

  const [planMode, setPlanMode] = useState<'LIST' | 'WEEK' | 'MONTH'>('LIST');
  const [planProject, setPlanProject] = useState('ALL');

  const PAGE_SIZE = 15;

  const filteredProjects = useMemo(() => {
    if (!data) return [];
    return data.projects.filter((p) => {
      if (projStatus !== 'ALL' && p.status !== projStatus) return false;
      if (projRole !== 'ALL' && p.role !== projRole) return false;
      if (projSearch) {
        const q = projSearch.toLowerCase();
        if (!p.name.toLowerCase().includes(q) && !p.code.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [data, projSearch, projStatus, projRole]);

  const filteredTasks = useMemo(() => {
    if (!data) return [];
    return data.tasks.filter((t) => {
      if (taskProject !== 'ALL' && t.projectCode !== taskProject) return false;
      if (taskStatus === 'OVERDUE' && !t.isOverdue) return false;
      else if (taskStatus !== 'ALL' && taskStatus !== 'OVERDUE' && t.status !== taskStatus) return false;
      if (taskSearch && !t.title.toLowerCase().includes(taskSearch.toLowerCase())) return false;
      return true;
    });
  }, [data, taskSearch, taskProject, taskStatus]);

  const pagedTasks = useMemo(() => {
    const start = (taskPage - 1) * PAGE_SIZE;
    return filteredTasks.slice(start, start + PAGE_SIZE);
  }, [filteredTasks, taskPage]);

  const filteredMaterials = useMemo(() => {
    if (!data) return [];
    return data.materials.filter((m) => {
      if (matProject !== 'ALL' && m.location !== matProject) return false;
      if (matCategory !== 'ALL' && m.category !== matCategory) return false;
      return true;
    });
  }, [data, matProject, matCategory]);

  const filteredPlans = useMemo(() => {
    if (!data) return [];
    return data.plans.filter((p) => planProject === 'ALL' || p.projectCode === planProject);
  }, [data, planProject]);

  if (!data && !loading && !error) {
    return <EmptyBlock text="Chưa có dữ liệu hồ sơ nhân sự." />;
  }

  return (
    <TabStateWrapper loading={loading} error={error} onRetry={onRetry}>
      {data && activeTab === 'overview' && (
        <div className="divide-y divide-slate-200 bg-white tabular-nums">
          {/* Tầng 1: KPI Strip 6 cột bằng nhau */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <button type="button" onClick={() => onNavigateTab('projects_plan')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Dự án</div>
              <div className="text-lg font-bold text-[#0F172A] leading-tight">{data.projects.length}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Đang tham gia</div>
            </button>
            <button type="button" onClick={() => onNavigateTab('tasks_issues')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Việc được giao</div>
              <div className="text-lg font-bold text-[#0F172A] leading-tight">{data.tasks.length}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Đã xong: {data.tasks.filter((t) => t.progress >= 100).length}
              </div>
            </button>
            <button type="button" onClick={() => onNavigateTab('tasks_issues')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Quá hạn / Tồn đọng</div>
              <div className={`text-lg font-bold leading-tight ${data.tasks.some((t) => t.isOverdue) ? 'text-[#DC2626]' : 'text-[#0F172A]'}`}>
                {data.tasks.filter((t) => t.isOverdue).length} / {data.tasks.filter((t) => t.progress < 100).length}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Quá hạn / Chưa xong</div>
            </button>
            <div className="p-2.5 text-left">
              <div className="text-[11px] text-slate-500">Chấm công tháng</div>
              <div className="text-lg font-bold text-[#0F172A] leading-tight">{data.attendanceMonthCount} / 26</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Ngày công thực tế</div>
            </div>
            <div className="p-2.5 text-left">
              <div className="text-[11px] text-slate-500">Nhật ký hiện trường</div>
              <div className="text-lg font-bold text-[#0F172A] leading-tight">{data.fieldLogsCount}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Báo cáo đã gửi</div>
            </div>
            <button type="button" onClick={() => onNavigateTab('materials')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Vật tư & Đồ nghề</div>
              <div className="text-lg font-bold text-[#0F172A] leading-tight">{data.materials.length}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Đang cấp phát / giữ</div>
            </button>
          </div>

          {/* Tầng 2: 2 Biểu đồ thuần dữ liệu 50/50 (8 tuần) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="bg-white p-2.5">
              <div className="text-xs font-semibold text-[#002060] mb-1.5">Khối lượng công việc & Hiện trường (8 tuần)</div>
              <div className="h-36">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.weeklyWorkload} margin={{ top: 2, right: 4, left: -22, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="week" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Bar dataKey="completed" name="Hoàn thành" fill="#002060" />
                    <Bar dataKey="overdue" name="Quá hạn" fill="#DC2626" />
                    <Bar dataKey="fieldLogs" name="Hiện trường" fill="#64748b" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white p-2.5">
              <div className="text-xs font-semibold text-[#002060] mb-1.5">Xu hướng tiến độ & Chuyên cần (8 tuần)</div>
              <div className="h-36">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.progressTrend8w} margin={{ top: 4, right: 4, left: -22, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="week" tick={{ fontSize: 10 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(v: any, name: any) => [`${v}%`, name]} />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Line type="monotone" dataKey="avgProgress" name="Tiến độ %" stroke="#002060" strokeWidth={1.5} dot={{ r: 2.5 }} />
                    <Line type="monotone" dataKey="attendanceRate" name="Chuyên cần %" stroke="#10b981" strokeWidth={1.5} dot={{ r: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Tầng 3: Hành động (60%) & Chấm công/Đơn từ (40%) */}
          <div className="grid grid-cols-1 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="bg-white lg:col-span-3">
              <div className="px-2.5 py-1.5 border-b border-slate-200 text-xs font-semibold text-[#002060] flex justify-between">
                <span>Công việc cần xử lý ngay</span>
                <button type="button" onClick={() => onNavigateTab('tasks_issues')} className="text-[11px] font-normal text-slate-500 hover:text-[#002060]">
                  Xem tất cả
                </button>
              </div>
              {data.tasks.filter((t) => t.progress < 100).length === 0 ? (
                <EmptyBlock text="Không có công việc tồn đọng." />
              ) : (
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="text-left px-2 py-1 font-semibold">Tên công việc</th>
                      <th className="text-left px-2 py-1 font-semibold">Dự án</th>
                      <th className="text-left px-2 py-1 font-semibold">Hạn chót</th>
                      <th className="text-left px-2 py-1 font-semibold">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.tasks
                      .filter((t) => t.progress < 100)
                      .slice(0, 6)
                      .map((t) => (
                        <tr
                          key={t.id}
                          onClick={() => onOpenTask?.(t.id)}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="px-2 py-1 font-medium text-slate-800 truncate">{t.title}</td>
                          <td className="px-2 py-1 text-slate-600">{t.projectCode}</td>
                          <td className={`px-2 py-1 ${t.isOverdue ? 'text-[#DC2626] font-semibold' : 'text-slate-600'}`}>
                            {fmtDate(t.dueDate)}
                          </td>
                          <td className="px-2 py-1">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px]">{t.status}</span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="bg-white lg:col-span-2">
              <div className="px-2.5 py-1.5 border-b border-slate-200 text-xs font-semibold text-[#002060] flex items-center justify-between">
                <span>Chấm công & Đơn từ</span>
                <span className={`text-[11px] px-1.5 py-0.5 rounded ${data.attendanceTodayStatus.includes('Đã') ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                  {data.attendanceTodayStatus}
                </span>
              </div>
              {data.leaveAndAdjustmentRequests.length === 0 ? (
                <EmptyBlock text="Chưa có đơn xin nghỉ / bù công gần đây." />
              ) : (
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-2 py-1 font-semibold">Ngày</th>
                      <th className="text-left px-2 py-1 font-semibold">Loại đơn</th>
                      <th className="text-left px-2 py-1 font-semibold">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.leaveAndAdjustmentRequests.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-2 py-1 text-slate-600">{fmtDate(r.date)}</td>
                        <td className="px-2 py-1 font-medium text-slate-800">{r.type}</td>
                        <td className="px-2 py-1 text-slate-600">{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Tầng 4: Hoạt động gần đây - Full width */}
          <div className="bg-white">
            <div className="px-2.5 py-1.5 border-b border-slate-200 text-xs font-semibold text-[#002060]">
              Hoạt động gần đây
            </div>
            {data.activities.length === 0 ? (
              <EmptyBlock text="Chưa có hoạt động gần đây." />
            ) : (
              <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto">
                {data.activities.slice(0, 8).map((a) => (
                  <div key={a.id} className="px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-slate-800 shrink-0">{a.title}</span>
                      <span className="text-slate-500 truncate">{a.detail}</span>
                    </div>
                    <span className="text-[11px] text-slate-500 shrink-0 whitespace-nowrap">{fmtDate(a.time)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {data && activeTab === 'projects_plan' && (
        <div className="bg-white">
          <div className="flex flex-wrap items-center gap-2 p-2 border-b border-slate-200 bg-slate-50/50">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
              <input
                value={projSearch}
                onChange={(e) => setProjSearch(e.target.value)}
                placeholder="Tìm mã hoặc tên dự án..."
                className="w-full h-8 pl-8 pr-2.5 text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div className="w-44 shrink-0">
              <CustomSelect
                value={projStatus}
                onChange={(e) => setProjStatus(e.target.value)}
                className="h-8 px-2.5 text-xs border border-slate-200 bg-white rounded"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="IN_PROGRESS">Đang thực hiện</option>
                <option value="COMPLETED">Hoàn thành</option>
                <option value="PAUSED">Tạm dừng</option>
              </CustomSelect>
            </div>
            <div className="w-44 shrink-0">
              <CustomSelect
                value={projRole}
                onChange={(e) => setProjRole(e.target.value)}
                className="h-8 px-2.5 text-xs border border-slate-200 bg-white rounded"
              >
                <option value="ALL">Tất cả vai trò</option>
                <option value="Quản lý dự án">Quản lý dự án</option>
                <option value="Thành viên">Thành viên</option>
                <option value="Phụ trách việc">Phụ trách việc</option>
              </CustomSelect>
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <EmptyBlock text="Nhân sự chưa tham gia dự án nào phù hợp bộ lọc." />
          ) : (
            <div className="border border-slate-200 bg-white overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Mã dự án</th>
                    <th className="text-left px-3 py-2 font-medium">Tên dự án</th>
                    <th className="text-left px-3 py-2 font-medium">Vai trò</th>
                    <th className="text-left px-3 py-2 font-medium">Trạng thái</th>
                    <th className="text-right px-3 py-2 font-medium">Tiến độ</th>
                    <th className="text-right px-3 py-2 font-medium">Việc mở</th>
                    <th className="text-right px-3 py-2 font-medium">Quá hạn</th>
                    <th className="text-left px-3 py-2 font-medium">Ngày tham gia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProjects.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => onOpenProject?.(p.code)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="px-3 py-2 font-sans tabular-nums text-[#002060] font-medium">{p.code}</td>
                      <td className="px-3 py-2 font-medium text-slate-800">{p.name}</td>
                      <td className="px-3 py-2 text-slate-600">{p.role}</td>
                      <td className="px-3 py-2 text-slate-600">{p.status}</td>
                      <td className="px-3 py-2 text-right font-medium">{p.progress}%</td>
                      <td className="px-3 py-2 text-right">{p.openTasks}</td>
                      <td className={`px-3 py-2 text-right ${p.overdueTasks > 0 ? 'text-rose-600 font-semibold' : ''}`}>
                        {p.overdueTasks}
                      </td>
                      <td className="px-3 py-2 text-slate-500">{fmtDate(p.joinedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {data && activeTab === 'tasks_issues' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-5 border border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Tổng được giao</div>
              <div className="text-base font-semibold text-[#002060]">{data.tasks.length}</div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Hoàn thành</div>
              <div className="text-base font-semibold text-emerald-700">
                {data.tasks.filter((t) => t.progress >= 100).length}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Đang làm</div>
              <div className="text-base font-semibold text-slate-800">
                {data.tasks.filter((t) => t.progress > 0 && t.progress < 100).length}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Quá hạn</div>
              <div className="text-base font-semibold text-rose-600">
                {data.tasks.filter((t) => t.isOverdue).length}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Chưa bắt đầu</div>
              <div className="text-base font-semibold text-slate-600">
                {data.tasks.filter((t) => t.progress === 0).length}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 p-2 border-b border-slate-200 bg-slate-50/50">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
              <input
                value={taskSearch}
                onChange={(e) => { setTaskSearch(e.target.value); setTaskPage(1); }}
                placeholder="Tìm tên công việc..."
                className="w-full h-8 pl-8 pr-2.5 text-xs border border-slate-200 rounded bg-white"
              />
            </div>
            <div className="w-52 shrink-0">
              <CustomSelect
                value={taskProject}
                onChange={(e) => { setTaskProject(e.target.value); setTaskPage(1); }}
                className="h-8 px-2.5 text-xs border border-slate-200 bg-white rounded"
              >
                <option value="ALL">Tất cả dự án</option>
                {(data?.projects || []).map((p) => (
                  <option key={p.code} value={p.code}>{p.code} - {p.name}</option>
                ))}
              </CustomSelect>
            </div>
            <div className="w-44 shrink-0">
              <CustomSelect
                value={taskStatus}
                onChange={(e) => { setTaskStatus(e.target.value); setTaskPage(1); }}
                className="h-8 px-2.5 text-xs border border-slate-200 bg-white rounded"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="OVERDUE">Quá hạn</option>
                <option value="TODO">Chưa bắt đầu</option>
                <option value="IN_PROGRESS">Đang làm</option>
                <option value="COMPLETED">Hoàn thành</option>
              </CustomSelect>
            </div>
          </div>

          {pagedTasks.length === 0 ? (
            <EmptyBlock text="Không có công việc phù hợp bộ lọc." />
          ) : (
            <div className="border border-slate-200 bg-white overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Tên việc</th>
                    <th className="text-left px-3 py-2 font-medium">Dự án</th>
                    <th className="text-left px-3 py-2 font-medium">Ưu tiên</th>
                    <th className="text-left px-3 py-2 font-medium">Hạn</th>
                    <th className="text-right px-3 py-2 font-medium">Tiến độ</th>
                    <th className="text-left px-3 py-2 font-medium">Trạng thái</th>
                    <th className="text-left px-3 py-2 font-medium">Cập nhật</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedTasks.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => onOpenTask?.(t.id)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="px-3 py-2 font-medium text-slate-800">{t.title}</td>
                      <td className="px-3 py-2 text-slate-600">{t.projectCode}</td>
                      <td className="px-3 py-2 text-slate-600">{t.priority}</td>
                      <td className={`px-3 py-2 ${t.isOverdue ? 'text-rose-600 font-semibold' : 'text-slate-600'}`}>
                        {fmtDate(t.dueDate)}
                      </td>
                      <td className="px-3 py-2 text-right font-medium">{t.progress}%</td>
                      <td className="px-3 py-2 text-slate-600">{t.status}</td>
                      <td className="px-3 py-2 text-slate-500">{fmtDate(t.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredTasks.length > PAGE_SIZE && (
                <div className="px-3 py-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                  <span>Trang {taskPage} / {Math.ceil(filteredTasks.length / PAGE_SIZE)}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      disabled={taskPage <= 1}
                      onClick={() => setTaskPage((p) => p - 1)}
                      className="p-1 border border-slate-200 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={taskPage >= Math.ceil(filteredTasks.length / PAGE_SIZE)}
                      onClick={() => setTaskPage((p) => p + 1)}
                      className="p-1 border border-slate-200 disabled:opacity-40"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {data && activeTab === 'funds' && (
        !canViewFunds ? (
          <EmptyBlock text="Bạn chưa được cấp quyền xem thông tin Quỹ & Chi phí của nhân sự này." />
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 border border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
              <div className="p-2.5">
                <div className="text-[11px] text-slate-500">Quỹ đang giữ</div>
                <div className="text-base font-semibold text-[#002060]">{fmtCurrency(data.fundSummary.holdingBalance)}</div>
              </div>
              <div className="p-2.5">
                <div className="text-[11px] text-slate-500">Tổng đã cấp</div>
                <div className="text-base font-semibold text-slate-800">{fmtCurrency(data.fundSummary.totalAllocated)}</div>
              </div>
              <div className="p-2.5">
                <div className="text-[11px] text-slate-500">Tổng đã chi</div>
                <div className="text-base font-semibold text-slate-800">{fmtCurrency(data.fundSummary.totalSpent)}</div>
              </div>
              <div className="p-2.5">
                <div className="text-[11px] text-slate-500">Chờ đối soát</div>
                <div className="text-base font-semibold text-amber-700">{fmtCurrency(data.fundSummary.pendingReconcile)}</div>
              </div>
              <div className="p-2.5">
                <div className="text-[11px] text-slate-500">Thiếu chứng từ / quá hạn</div>
                <div className={`text-base font-semibold ${data.fundSummary.overdueOrMissingDocCount > 0 ? 'text-rose-600' : 'text-slate-800'}`}>
                  {data.fundSummary.overdueOrMissingDocCount}
                </div>
              </div>
            </div>

            {data.monthlyCashflow.length > 0 && (
              <div className="border border-slate-200 bg-white p-3">
                <div className="text-xs font-semibold text-[#002060] mb-2">Dòng quỹ theo tháng (Đã cấp / Đã chi)</div>
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.monthlyCashflow} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => fmtCurrency(Number(v))} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="allocated" name="Đã cấp" fill="#002060" />
                      <Bar dataKey="spent" name="Đã chi" fill="#64748b" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {data.funds.length === 0 ? (
              <EmptyBlock text="Chưa có giao dịch quỹ hoặc chi phí nào." />
            ) : (
              <div className="border border-slate-200 bg-white overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">Ngày</th>
                      <th className="text-left px-3 py-2 font-medium">Dự án</th>
                      <th className="text-left px-3 py-2 font-medium">Loại</th>
                      <th className="text-right px-3 py-2 font-medium">Số tiền</th>
                      <th className="text-left px-3 py-2 font-medium">Chứng từ</th>
                      <th className="text-left px-3 py-2 font-medium">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.funds.map((f) => (
                      <tr key={f.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 text-slate-600">{fmtDate(f.date)}</td>
                        <td className="px-3 py-2 text-slate-800">{f.projectName}</td>
                        <td className="px-3 py-2 text-slate-600">{f.typeLabel}</td>
                        <td className="px-3 py-2 text-right font-medium text-[#002060]">{fmtCurrency(f.amount)}</td>
                        <td className={`px-3 py-2 ${f.hasVoucher ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {f.hasVoucher ? 'Đã có' : 'Thiếu chứng từ'}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{f.statusLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )
      )}

      {data && activeTab === 'materials' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Tổng mục đang giữ</div>
              <div className="text-base font-semibold text-[#002060]">{data.materials.length}</div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Đang mượn / cấp phát</div>
              <div className="text-base font-semibold text-slate-800">
                {data.materials.filter((m) => m.quantity > 0).length}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Sắp đến hạn trả</div>
              <div className="text-base font-semibold text-amber-700">
                {data.materials.filter((m) => Boolean(m.dueDate)).length}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Bất thường / Chờ xác nhận</div>
              <div className="text-base font-semibold text-rose-600">
                {data.materials.filter((m) => m.isAbnormalOrUnconfirmed).length}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 p-2 border-b border-slate-200 bg-slate-50/50">
            <div className="w-48 shrink-0">
              <CustomSelect
                value={matProject}
                onChange={(e) => setMatProject(e.target.value)}
                className="h-8 px-2.5 text-xs border border-slate-200 bg-white rounded"
              >
                <option value="ALL">Tất cả kho / dự án</option>
                {Array.from(new Set(data.materials.map((m) => m.location))).map((loc) => (
                  <option key={loc} value={loc}>{loc}</option>
                ))}
              </CustomSelect>
            </div>
            <div className="w-44 shrink-0">
              <CustomSelect
                value={matCategory}
                onChange={(e) => setMatCategory(e.target.value)}
                className="h-8 px-2.5 text-xs border border-slate-200 bg-white rounded"
              >
                <option value="ALL">Tất cả loại</option>
                {Array.from(new Set(data.materials.map((m) => m.category))).map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </CustomSelect>
            </div>
          </div>

          {filteredMaterials.length === 0 ? (
            <EmptyBlock text="Chưa có vật tư hoặc đồ nghề nào được bàn giao." />
          ) : (
            <div className="border border-slate-200 bg-white overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Mã</th>
                    <th className="text-left px-3 py-2 font-medium">Tên vật tư / đồ nghề</th>
                    <th className="text-left px-3 py-2 font-medium">Loại</th>
                    <th className="text-left px-3 py-2 font-medium">Serial / Quy cách</th>
                    <th className="text-left px-3 py-2 font-medium">Dự án / Kho</th>
                    <th className="text-right px-3 py-2 font-medium">SL giữ</th>
                    <th className="text-left px-3 py-2 font-medium">Ngày bàn giao</th>
                    <th className="text-left px-3 py-2 font-medium">Tình trạng</th>
                    <th className="text-center px-3 py-2 font-medium">Lịch sử</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMaterials.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-sans tabular-nums text-[#002060]">{m.code}</td>
                      <td className="px-3 py-2 font-medium text-slate-800">{m.name}</td>
                      <td className="px-3 py-2 text-slate-600">{m.category}</td>
                      <td className="px-3 py-2 text-slate-600">{m.specOrSerial}</td>
                      <td className="px-3 py-2 text-slate-600">{m.location}</td>
                      <td className="px-3 py-2 text-right font-medium">{m.quantity} {m.unit}</td>
                      <td className="px-3 py-2 text-slate-500">{fmtDate(m.handedOverAt)}</td>
                      <td className="px-3 py-2 text-slate-600">{m.condition}</td>
                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => setSelectedMatHistory(m)}
                          className="inline-flex items-center gap-1 text-[#002060] hover:underline"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>{m.history.length}</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {selectedMatHistory && (
            <div className="border border-slate-300 bg-slate-50 p-3 text-xs space-y-2">
              <div className="flex items-center justify-between font-semibold text-[#002060]">
                <span>Lịch sử bàn giao / thu hồi: {selectedMatHistory.name}</span>
                <button type="button" onClick={() => setSelectedMatHistory(null)} className="text-slate-500 hover:text-slate-800">
                  Đóng
                </button>
              </div>
              <div className="divide-y divide-slate-200 bg-white border border-slate-200">
                {selectedMatHistory.history.map((h, idx) => (
                  <div key={idx} className="px-3 py-1.5 flex justify-between">
                    <span>{h.action} ({h.quantity}) {h.note ? `- ${h.note}` : ''}</span>
                    <span className="text-slate-500">{fmtDate(h.date)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {data && activeTab === 'attendance_payroll' && (
        <div className="divide-y divide-slate-200 bg-white tabular-nums">
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Công thực tế tháng</div>
              <div className="text-base font-semibold text-[#002060]">{data.attendanceMonthCount} / 26</div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Điểm danh hôm nay</div>
              <div className="text-xs font-semibold text-slate-800 mt-1">{data.attendanceTodayStatus}</div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Đơn nghỉ / bù công</div>
              <div className="text-base font-semibold text-slate-800">{data.leaveAndAdjustmentRequests.length}</div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">Bảng lương</div>
              <div className="text-xs font-semibold text-slate-600 mt-1">{canViewFunds ? 'Theo kỳ lương hệ thống' : 'Không có quyền xem'}</div>
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div>
              <div className="px-3 py-1.5 border-b border-slate-200 text-xs font-semibold text-[#002060] bg-slate-50">
                Nhật ký chấm công gần đây
              </div>
              {data.attendanceLogs.length === 0 ? (
                <EmptyBlock text="Chưa có dữ liệu chấm công." />
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-medium">Ngày</th>
                      <th className="text-left px-3 py-1.5 font-medium">Vị trí / Công trình</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.attendanceLogs.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="px-3 py-1.5 text-slate-700">{fmtDate(l.time)}</td>
                        <td className="px-3 py-1.5 text-slate-600">{l.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div>
              <div className="px-3 py-1.5 border-b border-slate-200 text-xs font-semibold text-[#002060] bg-slate-50">
                Đơn Xin nghỉ / Bù công
              </div>
              {data.leaveAndAdjustmentRequests.length === 0 ? (
                <EmptyBlock text="Chưa có đơn từ nào." />
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-medium">Ngày</th>
                      <th className="text-left px-3 py-1.5 font-medium">Loại đơn</th>
                      <th className="text-left px-3 py-1.5 font-medium">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.leaveAndAdjustmentRequests.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-3 py-1.5 text-slate-700">{fmtDate(r.date)}</td>
                        <td className="px-3 py-1.5 font-medium text-slate-800">{r.type}</td>
                        <td className="px-3 py-1.5 text-slate-600">{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {data && activeTab === 'field_logs' && (
        <div className="bg-white">
          {data.fieldLogs.length === 0 ? (
            <EmptyBlock text="Nhân sự chưa gửi nhật ký hiện trường nào." />
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Ngày</th>
                  <th className="text-left px-3 py-2 font-medium">Dự án</th>
                  <th className="text-left px-3 py-2 font-medium">Nội dung báo cáo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.fieldLogs.map((fl) => (
                  <tr key={fl.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 text-slate-600">{fmtDate(fl.date)}</td>
                    <td className="px-3 py-2 font-sans tabular-nums text-[#002060]">{fl.projectCode}</td>
                    <td className="px-3 py-2 text-slate-800">{fl.content}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {data && activeTab === 'profile_bank' && (
        <div className="bg-white divide-y divide-slate-200 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-3 space-y-1.5">
              <div className="font-semibold text-[#002060] mb-1">Thông tin hồ sơ cá nhân</div>
              <div><span className="text-slate-500">Họ tên:</span> <span className="font-medium text-slate-800">{person?.fullName || person?.name || '—'}</span></div>
              <div><span className="text-slate-500">CCCD:</span> <span className="text-slate-800">{person?.cccd || person?.idCard || 'Chưa cập nhật'}</span></div>
              <div><span className="text-slate-500">Điện thoại:</span> <span className="text-slate-800">{person?.phone || 'Chưa cập nhật'}</span></div>
              <div><span className="text-slate-500">Email:</span> <span className="text-slate-800">{person?.email || 'Chưa cập nhật'}</span></div>
              <div><span className="text-slate-500">Địa chỉ:</span> <span className="text-slate-800">{person?.address || 'Chưa cập nhật'}</span></div>
            </div>
            <div className="p-3 space-y-1.5">
              <div className="font-semibold text-[#002060] mb-1">Tài khoản ngân hàng & Liên hệ khẩn cấp</div>
              <div><span className="text-slate-500">Ngân hàng:</span> <span className="text-slate-800">{person?.bankName || 'Chưa cập nhật'}</span></div>
              <div><span className="text-slate-500">Số tài khoản:</span> <span className="font-sans tabular-nums text-slate-800">{person?.bankAccount || 'Chưa cập nhật'}</span></div>
              <div><span className="text-slate-500">Chủ tài khoản:</span> <span className="text-slate-800">{person?.bankAccountName || person?.name || 'Chưa cập nhật'}</span></div>
              <div><span className="text-slate-500">Liên hệ khẩn cấp:</span> <span className="text-slate-800">{person?.emergencyContact || 'Chưa cập nhật'}</span></div>
            </div>
          </div>
        </div>
      )}

      {data && activeTab === 'permissions' && (
        !canViewAdmin ? (
          <EmptyBlock text="Bạn không có quyền xem thông tin phân quyền." />
        ) : (
          <div className="bg-white p-3 text-xs space-y-2">
            <div className="font-semibold text-[#002060]">Vai trò & Quyền hệ thống</div>
            <div className="text-slate-700">Vai trò: <span className="font-semibold">{person?.role || 'Nhân viên'}</span></div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {Array.isArray(person?.permissions) && person.permissions.length > 0 ? (
                person.permissions.map((perm: string) => (
                  <span key={perm} className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-sans tabular-nums text-slate-700">
                    {perm}
                  </span>
                ))
              ) : (
                <span className="text-slate-500 italic">Chưa gán quyền chi tiết.</span>
              )}
            </div>
          </div>
        )
      )}

      {data && false && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 p-2 border-b border-slate-200 bg-slate-50/50">
            <div className="flex items-center border border-slate-200 rounded overflow-hidden bg-white">
              {(['LIST', 'WEEK', 'MONTH'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPlanMode(m)}
                  className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    planMode === m ? 'bg-[#002060] text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {m === 'LIST' ? 'Danh sách' : m === 'WEEK' ? 'Tuần' : 'Tháng'}
                </button>
              ))}
            </div>
            <div className="w-52 shrink-0">
              <CustomSelect
                value={planProject}
                onChange={(e) => setPlanProject(e.target.value)}
                className="h-8 px-2.5 text-xs border border-slate-200 bg-white rounded"
              >
                <option value="ALL">Tất cả dự án</option>
                {(data?.projects || []).map((p) => (
                  <option key={p.code} value={p.code}>{p.code} - {p.name}</option>
                ))}
              </CustomSelect>
            </div>
          </div>

          {(filteredPlans.some((p) => p.isOverdue) || filteredPlans.some((p) => p.isDueSoon)) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredPlans.some((p) => p.isOverdue) && (
                <div className="border border-rose-200 bg-rose-50/50 p-2.5">
                  <div className="text-xs font-semibold text-rose-700 mb-1.5">
                    Quá hạn ({filteredPlans.filter((p) => p.isOverdue).length})
                  </div>
                  <div className="space-y-1">
                    {filteredPlans.filter((p) => p.isOverdue).slice(0, 5).map((p) => (
                      <div
                        key={p.id}
                        onClick={() => onOpenTask?.(p.id)}
                        className="text-xs flex justify-between cursor-pointer hover:underline"
                      >
                        <span className="truncate">{p.title}</span>
                        <span className="text-rose-600 shrink-0 ml-2">{fmtDate(p.dueDate)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {filteredPlans.some((p) => p.isDueSoon) && (
                <div className="border border-amber-200 bg-amber-50/50 p-2.5">
                  <div className="text-xs font-semibold text-amber-800 mb-1.5">
                    Sắp đến hạn ({filteredPlans.filter((p) => p.isDueSoon).length})
                  </div>
                  <div className="space-y-1">
                    {filteredPlans.filter((p) => p.isDueSoon).slice(0, 5).map((p) => (
                      <div
                        key={p.id}
                        onClick={() => onOpenTask?.(p.id)}
                        className="text-xs flex justify-between cursor-pointer hover:underline"
                      >
                        <span className="truncate">{p.title}</span>
                        <span className="text-amber-700 shrink-0 ml-2">{fmtDate(p.dueDate)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {filteredPlans.length === 0 ? (
            <EmptyBlock text="Chưa có kế hoạch hoặc lịch công việc nào." />
          ) : (
            <div className="border border-slate-200 bg-white overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Tên kế hoạch / Công việc</th>
                    <th className="text-left px-3 py-2 font-medium">Dự án</th>
                    <th className="text-left px-3 py-2 font-medium">Thời hạn</th>
                    <th className="text-left px-3 py-2 font-medium">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPlans.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => onOpenTask?.(p.id)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="px-3 py-2 font-medium text-slate-800">{p.title}</td>
                      <td className="px-3 py-2 text-slate-600">{p.projectName}</td>
                      <td className={`px-3 py-2 ${p.isOverdue ? 'text-rose-600 font-medium' : 'text-slate-600'}`}>
                        {fmtDate(p.dueDate)}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{p.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </TabStateWrapper>
  );
};
