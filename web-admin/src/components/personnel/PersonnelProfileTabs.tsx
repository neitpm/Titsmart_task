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
import type {
  PersonnelProfileData,
  PersonnelProfileTabKey,
  PersonnelMaterialRow,
} from '../../services/personnelProfileService';

interface TabsProps {
  activeTab: PersonnelProfileTabKey;
  data: PersonnelProfileData | null;
  loading: boolean;
  error: string | null;
  canViewFunds: boolean;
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
    <div className="border border-slate-200 bg-slate-50/50 py-6 px-4 text-center text-xs text-slate-500">
      {text}
    </div>
  );
}

export const PersonnelProfileTabs: React.FC<TabsProps> = ({
  activeTab,
  data,
  loading,
  error,
  canViewFunds,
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
        <div className="space-y-3">
          {/* Strip KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
            <button type="button" onClick={() => onNavigateTab('projects')} className="p-2.5 text-left hover:bg-slate-50">
              <div className="text-[11px] text-slate-500">Dự án tham gia</div>
              <div className="text-base font-semibold text-[#002060]">{data.projects.length}</div>
            </button>
            <button type="button" onClick={() => onNavigateTab('tasks')} className="p-2.5 text-left hover:bg-slate-50">
              <div className="text-[11px] text-slate-500">Việc đang thực hiện</div>
              <div className="text-base font-semibold text-slate-800">
                {data.tasks.filter((t) => t.progress < 100).length}
              </div>
            </button>
            <button type="button" onClick={() => onNavigateTab('tasks')} className="p-2.5 text-left hover:bg-slate-50">
              <div className="text-[11px] text-slate-500">Việc quá hạn</div>
              <div className={`text-base font-semibold ${data.tasks.some((t) => t.isOverdue) ? 'text-rose-600' : 'text-slate-800'}`}>
                {data.tasks.filter((t) => t.isOverdue).length}
              </div>
            </button>
            <div className="p-2.5 text-left">
              <div className="text-[11px] text-slate-500">Tiến độ bình quân</div>
              <div className="text-base font-semibold text-slate-800">
                {data.tasks.length > 0
                  ? `${Math.round(data.tasks.reduce((s, t) => s + t.progress, 0) / data.tasks.length)}%`
                  : '0%'}
              </div>
            </div>
            <button type="button" onClick={() => onNavigateTab('funds')} className="p-2.5 text-left hover:bg-slate-50">
              <div className="text-[11px] text-slate-500">Số dư quỹ đang nắm</div>
              <div className="text-base font-semibold text-[#002060]">
                {canViewFunds ? fmtCurrency(data.fundSummary.holdingBalance) : '—'}
              </div>
            </button>
            <button type="button" onClick={() => onNavigateTab('materials')} className="p-2.5 text-left hover:bg-slate-50">
              <div className="text-[11px] text-slate-500">Vật tư / đồ nghề</div>
              <div className="text-base font-semibold text-slate-800">{data.materials.length}</div>
            </button>
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="border border-slate-200 bg-white p-3">
              <div className="text-xs font-semibold text-[#002060] mb-2">Khối lượng công việc theo tuần</div>
              {data.weeklyWorkload.length === 0 ? (
                <EmptyBlock text="Chưa có dữ liệu công việc theo tuần." />
              ) : (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.weeklyWorkload} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="completed" name="Hoàn thành" stackId="a" fill="#002060" />
                      <Bar dataKey="inProgress" name="Đang làm" stackId="a" fill="#64748b" />
                      <Bar dataKey="overdue" name="Quá hạn" stackId="a" fill="#e11d48" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="border border-slate-200 bg-white p-3">
              <div className="text-xs font-semibold text-[#002060] mb-2">Xu hướng tiến độ 8 tuần</div>
              {data.progressTrend8w.length < 2 ? (
                <EmptyBlock text="Chưa đủ dữ liệu lịch sử để hiển thị xu hướng tiến độ." />
              ) : (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.progressTrend8w} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => [`${v}%`, 'Tiến độ TB']} />
                      <Line type="monotone" dataKey="avgProgress" stroke="#002060" strokeWidth={2} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* 2 Bottom Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="border border-slate-200 bg-white">
              <div className="px-3 py-2 border-b border-slate-200 text-xs font-semibold text-[#002060] flex justify-between">
                <span>Công việc cần xử lý ngay</span>
                <button type="button" onClick={() => onNavigateTab('tasks')} className="text-[11px] font-normal text-slate-500 hover:text-[#002060]">
                  Xem tất cả
                </button>
              </div>
              {data.tasks.filter((t) => t.progress < 100).length === 0 ? (
                <EmptyBlock text="Không có công việc tồn đọng." />
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-medium">Tên việc</th>
                      <th className="text-left px-2 py-1.5 font-medium">Dự án</th>
                      <th className="text-left px-2 py-1.5 font-medium">Hạn</th>
                      <th className="text-left px-2 py-1.5 font-medium">Ưu tiên</th>
                      <th className="text-left px-2 py-1.5 font-medium">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.tasks
                      .filter((t) => t.progress < 100)
                      .slice(0, 8)
                      .map((t) => (
                        <tr
                          key={t.id}
                          onClick={() => onOpenTask?.(t.id)}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="px-3 py-1.5 font-medium text-slate-800 truncate max-w-[180px]">{t.title}</td>
                          <td className="px-2 py-1.5 text-slate-600">{t.projectCode}</td>
                          <td className={`px-2 py-1.5 ${t.isOverdue ? 'text-rose-600 font-medium' : 'text-slate-600'}`}>
                            {fmtDate(t.dueDate)}
                          </td>
                          <td className="px-2 py-1.5 text-slate-600">{t.priority}</td>
                          <td className="px-2 py-1.5 text-slate-600">{t.status}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="border border-slate-200 bg-white">
              <div className="px-3 py-2 border-b border-slate-200 text-xs font-semibold text-[#002060]">
                Hoạt động gần đây
              </div>
              {data.activities.length === 0 ? (
                <EmptyBlock text="Chưa có hoạt động gần đây." />
              ) : (
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {data.activities.map((a) => (
                    <div key={a.id} className="px-3 py-2 text-xs flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium text-slate-800">{a.title}</div>
                        <div className="text-[11px] text-slate-500">{a.detail}</div>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">{fmtDate(a.time)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {data && activeTab === 'projects' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={projSearch}
                onChange={(e) => setProjSearch(e.target.value)}
                placeholder="Tìm mã hoặc tên dự án..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 bg-white focus:outline-none focus:border-[#002060]"
              />
            </div>
            <select
              value={projStatus}
              onChange={(e) => setProjStatus(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 bg-white"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="IN_PROGRESS">Đang thực hiện</option>
              <option value="COMPLETED">Hoàn thành</option>
              <option value="PAUSED">Tạm dừng</option>
            </select>
            <select
              value={projRole}
              onChange={(e) => setProjRole(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 bg-white"
            >
              <option value="ALL">Tất cả vai trò</option>
              <option value="Quản lý dự án">Quản lý dự án</option>
              <option value="Thành viên">Thành viên</option>
              <option value="Phụ trách việc">Phụ trách việc</option>
            </select>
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
                      <td className="px-3 py-2 font-mono text-[#002060] font-medium">{p.code}</td>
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

      {data && activeTab === 'tasks' && (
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

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={taskSearch}
                onChange={(e) => { setTaskSearch(e.target.value); setTaskPage(1); }}
                placeholder="Tìm tên công việc..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 bg-white"
              />
            </div>
            <select
              value={taskProject}
              onChange={(e) => { setTaskProject(e.target.value); setTaskPage(1); }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 bg-white"
            >
              <option value="ALL">Tất cả dự án</option>
              {data.projects.map((p) => (
                <option key={p.code} value={p.code}>{p.code} - {p.name}</option>
              ))}
            </select>
            <select
              value={taskStatus}
              onChange={(e) => { setTaskStatus(e.target.value); setTaskPage(1); }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 bg-white"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="OVERDUE">Quá hạn</option>
              <option value="TODO">Chưa bắt đầu</option>
              <option value="IN_PROGRESS">Đang làm</option>
              <option value="COMPLETED">Hoàn thành</option>
            </select>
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

          <div className="flex flex-wrap gap-2">
            <select
              value={matProject}
              onChange={(e) => setMatProject(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 bg-white"
            >
              <option value="ALL">Tất cả kho / dự án</option>
              {Array.from(new Set(data.materials.map((m) => m.location))).map((loc) => (
                <option key={loc} value={loc}>{loc}</option>
              ))}
            </select>
            <select
              value={matCategory}
              onChange={(e) => setMatCategory(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 bg-white"
            >
              <option value="ALL">Tất cả loại</option>
              {Array.from(new Set(data.materials.map((m) => m.category))).map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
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
                      <td className="px-3 py-2 font-mono text-[#002060]">{m.code}</td>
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

      {data && activeTab === 'plan' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center border border-slate-200 bg-white">
              {(['LIST', 'WEEK', 'MONTH'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPlanMode(m)}
                  className={`px-3 py-1.5 text-xs font-medium ${
                    planMode === m ? 'bg-[#002060] text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {m === 'LIST' ? 'Danh sách' : m === 'WEEK' ? 'Tuần' : 'Tháng'}
                </button>
              ))}
            </div>
            <select
              value={planProject}
              onChange={(e) => setPlanProject(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 bg-white"
            >
              <option value="ALL">Tất cả dự án</option>
              {data.projects.map((p) => (
                <option key={p.code} value={p.code}>{p.code} - {p.name}</option>
              ))}
            </select>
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
