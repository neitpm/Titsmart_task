import React, { useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { supabase, isCloudSupabase } from '../lib/supabase';
import { useAuthStore, isDirector } from '../services/authStore';
import { api } from '../services/apiSupabase';
import { isUserMemberOfProject } from '../utils/projectMemberUtils';
import { isTaskSectionHeaderItem, isTaskActuallyDone, getTaskEffectiveProgress } from '../types';
import { PersonnelCostSummaryCard } from '../components/dashboard/PersonnelCostSummaryCard';
import { ExecutiveChartsSection } from '../components/dashboard/ExecutiveChartsSection';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { CustomSelect } from '../components/common/CustomSelect';
import {
  buildDashboardCacheKey,
  dashboardPerf,
  fetchDashboardChartsRpc,
  fetchDashboardOverview,
  getCachedDashboardOverview,
  invalidateDashboardCache,
  type DashboardOverviewData,
} from '../services/dashboardService';
import { useTableDisplay, TablePaginationFooter } from '../components/common/TablePagination';
import { calculateProjectFinancialPerformance } from '../utils/financialPerformanceUtils';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  LineChart,
  Line,
  AreaChart,
  Area,
  ComposedChart,
  CartesianGrid, 
  XAxis, 
  YAxis, 
  Cell, 
  Tooltip, 
  Legend, 
  LabelList, 
  PieChart, 
  Pie 
} from 'recharts';

interface ChartBoxProps {
  title: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
}

const ChartBox: React.FC<ChartBoxProps> = React.memo(({ title, badge, children }) => (
  <div 
    className="flex flex-col bg-white rounded-lg border border-slate-200 shadow-2xs h-[290px] min-w-0 w-full max-w-full overflow-hidden"
  >
    <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex items-center justify-between min-w-0 shrink-0">
      <span className="text-xs font-bold text-slate-800 uppercase tracking-tight truncate" title={title}>{title}</span>
      {badge}
    </div>
    <div className="flex-1 w-full h-[245px] min-w-0 max-w-full relative p-2 overflow-hidden">
      {children}
    </div>
  </div>
));

let dashboardInitialLoaded = false;
let dashboardSummaryRpcMissing = false;

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const projects = useRealtimeStore(s => s.projects);
  const engineers = useRealtimeStore(s => s.engineers);
  const tasks = useRealtimeStore(s => s.tasks);
  const materialPlans = useRealtimeStore(s => s.materialPlans);
  const purchasingPlans = useRealtimeStore(s => s.purchasingPlans);
  const expenses = useRealtimeStore(s => s.expenses);
  const laborPayrolls = useRealtimeStore(s => s.laborPayrolls);
  const issues = useRealtimeStore(s => s.issues);
  const documentTracks = useRealtimeStore(s => s.documentTracks);
  const fieldLogs = useRealtimeStore(s => s.fieldLogs);
  const materials = useRealtimeStore(s => s.materials);
  const inventoryTransactions = useRealtimeStore(s => s.inventoryTransactions);
  const fetchAccounting = useRealtimeStore(s => s.fetchAccounting);
  const fetchMaterials = useRealtimeStore(s => s.fetchMaterials);
  const fetchProjects = useRealtimeStore(s => s.fetchProjects);
  const fetchTasks = useRealtimeStore(s => s.fetchTasks);
  const fetchEngineers = useRealtimeStore(s => s.fetchEngineers);
  const fetchIssues = useRealtimeStore(s => s.fetchIssues);
  const fetchFieldLogs = useRealtimeStore(s => s.fetchFieldLogs);

  const user = useAuthStore(s => s.user);
  const isDirectorUser = isDirector(user);
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [projectSearchQuery, setProjectSearchQuery] = useState('');
  const [mobileKpiTab, setMobileKpiTab] = useState<'overview' | 'tasks' | 'finance' | 'attendance' | 'documents'>('overview');
  const [attendanceTodayLogs, setAttendanceTodayLogs] = useState<any[]>([]);
  const [overviewData, setOverviewData] = useState<DashboardOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [chartsLoading, setChartsLoading] = useState(false);
  const [chartsError, setChartsError] = useState<string | null>(null);
  const [tablesLoading, setTablesLoading] = useState(false);
  const [chartsInView, setChartsInView] = useState(false);
  const [tablesInView, setTablesInView] = useState(false);
  const [perfTick, setPerfTick] = useState(0);

  const filterRef = React.useRef<HTMLDivElement>(null);
  const chartsSectionRef = React.useRef<HTMLDivElement>(null);
  const tablesSectionRef = React.useRef<HTMLDivElement>(null);
  const chartsLoadedKeyRef = React.useRef<string>('');
  const tablesLoadedRef = React.useRef<boolean>(false);

  const dashboardFilterParams = useMemo(
    () => ({
      companyId: (user as any)?.companyId || 'default',
      userId: user?.id,
      role: user?.role,
      projectCodes: selectedProjects,
    }),
    [user, selectedProjects]
  );
  const filterCacheKey = useMemo(() => buildDashboardCacheKey(dashboardFilterParams), [dashboardFilterParams]);

  // ƯU TIÊN 1: Chỉ tải danh sách dự án tối giản + KPI/Cảnh báo tổng hợp (dùng Cache + AbortController)
  useEffect(() => {
    if (projects.length === 0) {
      void fetchProjects();
    }
    if (engineers.length === 0) {
      void fetchEngineers();
    }

    const controller = new AbortController();
    const cached = getCachedDashboardOverview(dashboardFilterParams);
    if (cached.data) {
      setOverviewData(cached.data);
      dashboardPerf.cacheHit = true;
      setPerfTick((v) => v + 1);
      if (cached.isFresh) {
        setOverviewLoading(false);
        return () => controller.abort();
      }
    } else {
      dashboardPerf.cacheHit = false;
      setOverviewLoading(true);
    }

    setOverviewError(null);
    fetchDashboardOverview(dashboardFilterParams, controller.signal)
      .then(({ data, staleRequest }) => {
        if (staleRequest || controller.signal.aborted) return;
        if (data) setOverviewData(data);
        setPerfTick((v) => v + 1);
      })
      .catch((err: any) => {
        if (controller.signal.aborted) return;
        setOverviewError(err?.message || 'Không thể tải dữ liệu tổng quan');
      })
      .finally(() => {
        if (!controller.signal.aborted) setOverviewLoading(false);
      });

    return () => controller.abort();
  }, [filterCacheKey]);

  // Tải nền dữ liệu tài chính/thu mua/công việc/vật tư ngay sau Ưu tiên 1
  // (trên Mobile các section charts/tables Desktop bị ẩn nên IntersectionObserver không kích hoạt)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (expenses.length === 0 || purchasingPlans.length === 0 || laborPayrolls.length === 0) {
        const t0 = performance.now();
        void fetchAccounting().finally(() => {
          dashboardPerf.tablesMs = dashboardPerf.tablesMs ?? Math.round(performance.now() - t0);
          setPerfTick((v) => v + 1);
        });
      }
      if (tasks.length === 0) void fetchTasks();
      if (materials.length === 0) void fetchMaterials();
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  // Chỉ tải chấm công hôm nay (không tải toàn bộ lịch sử attendance)
  useEffect(() => {
    let isMounted = true;
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const startIso = new Date(`${todayStr}T00:00:00`).toISOString();
    const endIso = new Date(`${todayStr}T23:59:59.999`).toISOString();
    const refreshAttendanceToday = async () => {
      try {
        if (isCloudSupabase) {
          const { data } = await supabase
            .from('attendance_logs')
            .select('*')
            .not('check_in_time', 'is', null)
            .order('check_in_time', { ascending: false })
            .limit(200);
          if (isMounted && Array.isArray(data) && data.length > 0) {
            setAttendanceTodayLogs(
              data.map((r: any) => ({
                id: r.id,
                userId: r.user_id,
                userName: r.user_name,
                projectCode: r.project_code,
                projectName: r.project_name,
                checkInTime: r.check_in_time,
              }))
            );
            return;
          }
        }
        const allLogs = await api.attendance.getAll();
        if (isMounted && Array.isArray(allLogs)) {
          setAttendanceTodayLogs(allLogs);
        }
      } catch (err) {
        console.warn('Dashboard fetch today attendance err:', err);
      }
    };

    refreshAttendanceToday();
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const onAttendanceChanged = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        invalidateDashboardCache('attendance');
        void refreshAttendanceToday();
        void fetchDashboardOverview(dashboardFilterParams).then(({ data }) => {
          if (isMounted && data) setOverviewData(data);
        });
      }, 800);
    };
    window.addEventListener('titsmart_attendance_updated', onAttendanceChanged);
    return () => {
      isMounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener('titsmart_attendance_updated', onAttendanceChanged);
    };
  }, [filterCacheKey]);

  // ƯU TIÊN 2: Chỉ tải khu Biểu đồ khi xuất hiện trong viewport
  useEffect(() => {
    const node = chartsSectionRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setChartsInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setChartsInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [projects.length]);

  useEffect(() => {
    if (!chartsInView) return;
    if (chartsLoadedKeyRef.current === filterCacheKey) return;
    chartsLoadedKeyRef.current = filterCacheKey;

    const controller = new AbortController();
    setChartsLoading(true);
    setChartsError(null);

    void Promise.all([
      fetchDashboardChartsRpc(dashboardFilterParams, controller.signal),
      tasks.length === 0 ? fetchTasks() : Promise.resolve(),
      issues.length === 0 ? fetchIssues() : Promise.resolve(),
      expenses.length === 0 ? fetchAccounting() : Promise.resolve(),
    ])
      .then(() => {
        if (!controller.signal.aborted) setPerfTick((v) => v + 1);
      })
      .catch((err: any) => {
        if (!controller.signal.aborted) {
          setChartsError(err?.message || 'Không thể tải dữ liệu biểu đồ');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setChartsLoading(false);
      });

    return () => controller.abort();
  }, [chartsInView, filterCacheKey]);

  // ƯU TIÊN 3: Chỉ tải dữ liệu bảng chi tiết khi người dùng cuộn tới khu bảng
  useEffect(() => {
    const node = tablesSectionRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setTablesInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setTablesInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [projects.length]);

  useEffect(() => {
    if (!tablesInView || tablesLoadedRef.current) return;
    tablesLoadedRef.current = true;
    if (expenses.length > 0) {
      dashboardPerf.tablesMs = dashboardPerf.tablesMs ?? 0;
      setPerfTick((v) => v + 1);
      return;
    }

    const t0 = performance.now();
    setTablesLoading(true);
    void fetchAccounting()
      .finally(() => {
        dashboardPerf.tablesMs = Math.round(performance.now() - t0);
        setTablesLoading(false);
        setPerfTick((v) => v + 1);
      });
  }, [tablesInView, expenses.length, fetchAccounting]);

  // Debounce realtime invalidation khi có thay đổi cục bộ trong store
  useEffect(() => {
    const timer = setTimeout(() => {
      invalidateDashboardCache('all');
    }, 800);
    return () => clearTimeout(timer);
  }, [tasks.length, expenses.length, materials.length, documentTracks.length]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) {
        setIsFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const currentUser = useAuthStore(state => state.user);

  const cleanStaffName = (raw?: string) => {
    if (!raw) return '';
    return raw.split('|')[0].trim();
  };

  const [showModule1, setShowModule1] = useState(true);
  const [showModule3, setShowModule3] = useState(true);
  const [showModule4, setShowModule4] = useState(true);
  const [showModule6, setShowModule6] = useState(true);
  const [showModule2, setShowModule2] = useState(true);
  const [showProfitTable, setShowProfitTable] = useState(true);

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val);
  };

  // Tiền hiển thị trên mobile: dùng "đ" thay cho ký hiệu ₫ (bị gạch chân trên một số font)
  const formatMoneyMobile = (val: number) => `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Math.round(val || 0))} đ`;

  // 1. DỮ LIỆU DỰ ÁN
  const enhancedProjects = useMemo(() => {
    const visibleProjects = projects
      .filter(p => (p.code || '').trim().toUpperCase() !== 'COMPANY')
      .filter(p => isUserMemberOfProject(currentUser, p, engineers));
    return visibleProjects.map((project) => {
      const pCodeUpper = (project.code || '').trim().toUpperCase();
      const pIdUpper = (project.id || '').trim().toUpperCase();
      const pNameUpper = (project.name || '').trim().toUpperCase();
      const isProjectTask = (task: any) => {
        const u = (task.projectCode || task.projectId || '').trim().toUpperCase();
        const n = (task.projectName || '').trim().toUpperCase();
        return (u && (u === pCodeUpper || u === pIdUpper)) || (n && pNameUpper && n === pNameUpper);
      };

      const projectTasks = tasks.filter((task) => isProjectTask(task) && !isTaskSectionHeaderItem(task));
      
      let progress = project.progressPercent || 0;
      if (projectTasks.length > 0) {
        const totalProgress = projectTasks.reduce((sum, task) => sum + getTaskEffectiveProgress(task), 0);
        progress = Math.round((totalProgress / projectTasks.length) * 100);
      }

      const projMaterialPlans = materialPlans.filter((plan) => plan.projectCode === project.code);
      const totalMaterials = projMaterialPlans.length;
      const completedMaterials = projMaterialPlans.filter((plan) => {
        const status = (plan.progressStatus || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const ordered = (plan.orderedStatus || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return status.includes('hoan thanh') || ordered.includes('nhan du') || status.includes('da co hang') || status.includes('da giao');
      }).length;
      const materialProgress = totalMaterials > 0 ? Math.round((completedMaterials / totalMaterials) * 100) : 0;

      const totalPaidPurchasing = purchasingPlans
        .filter((item) => item.projectCode === project.code)
        .reduce((sum, item) => sum + (item.costPaidAmount || item.prepayAmount || (item.orderStatus === 'Đã thanh toán' ? item.totalAmount : 0) || 0), 0);
      const totalExp = expenses
        .filter((item) => {
          if (item.projectCode !== project.code) return false;
          const isFundRow = (item.content || '').trim().toLowerCase() === 'quỹ';
          const isTransfer = (item.content || '').toLowerCase().includes('chuyển quỹ') || (item.description || '').toLowerCase().includes('chuyển quỹ');
          return !isFundRow && !isTransfer;
        })
        .reduce((sum, item) => sum + (item.totalAmount || 0), 0);
      const totalLab = laborPayrolls
        .filter((item) => item.projectCode === project.code)
        .reduce((sum, item) => sum + (item.totalAmount || 0), 0);
      const totalCost = totalPaidPurchasing + totalExp + totalLab;

      return {
        ...project,
        progress,
        materialProgress,
        totalCost,
      };
    });
  }, [projects, tasks, materialPlans, purchasingPlans, expenses, laborPayrolls]);

  const displayEnhancedProjects = useMemo(() => {
    if (selectedProjects.length === 0) return enhancedProjects;
    return enhancedProjects.filter(p => selectedProjects.includes(p.code));
  }, [enhancedProjects, selectedProjects]);

  const targetCodes = useMemo(() => displayEnhancedProjects.map(p => p.code), [displayEnhancedProjects]);

  // TOP SUMMARY METRICS (Ưu tiên lấy từ overviewData đã aggregate để hiển thị tức thì)
  const topMetrics = useMemo(() => {
    const totalProjects = displayEnhancedProjects.length || overviewData?.projects.total || 0;
    const activeProjects = displayEnhancedProjects.length > 0
      ? displayEnhancedProjects.filter(p => p.status !== 'completed' && p.status !== 'on_hold').length
      : (overviewData?.projects.active || 0);
    const completedProjects = displayEnhancedProjects.length > 0
      ? displayEnhancedProjects.filter(p => p.status === 'completed').length
      : (overviewData?.projects.completed || 0);
    const totalContractValue = displayEnhancedProjects.length > 0
      ? displayEnhancedProjects.reduce((sum, p) => sum + (p.contractValue || 0), 0)
      : (overviewData?.projects.contractValue || 0);
    const totalActualCost = displayEnhancedProjects.reduce((sum, p) => sum + (p.totalCost || 0), 0);
    const costPercent = totalContractValue > 0 ? Math.round((totalActualCost / totalContractValue) * 100) : 0;

    // Chi phí và Quỹ từ bảng Phiếu chi / Quỹ (Expense Dashboard)
    const targetExpenses = expenses.filter(exp => {
      const pCode = (exp.projectCode || (exp as any).project_code || '').trim();
      return targetCodes.length === 0 || targetCodes.includes(pCode);
    });
    let totalExpenseFund = 0;
    let totalExpenseSpent = 0;
    if (targetExpenses.length === 0 && overviewData) {
      totalExpenseFund = Number(overviewData.finance.totalIncome || 0);
      totalExpenseSpent = Number(overviewData.finance.totalExpense || 0);
    } else {
      targetExpenses.forEach(exp => {
        const isFundRow = (exp.content || '').trim().toLowerCase() === 'quỹ';
        const spent = isFundRow ? 0 : Number(exp.totalAmount || 0);
        const fund = Number(exp.incomeAmount || 0);
        totalExpenseSpent += spent;
        totalExpenseFund += fund;
      });
    }
    const totalExpenseBalance = totalExpenseFund - totalExpenseSpent;

    const allTasks = tasks.filter(t => !isTaskSectionHeaderItem(t) && targetCodes.includes(t.projectCode));
    const totalTasksCount = allTasks.length > 0 ? allTasks.length : (overviewData?.tasks.total || 0);
    const completedTasksCount = allTasks.length > 0
      ? allTasks.filter(t => isTaskActuallyDone(t)).length
      : (overviewData?.tasks.completed || 0);
    const taskPercent = totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0;

    const allDocs = documentTracks ? documentTracks.filter(d => targetCodes.includes(d.projectCode || (d as any).projectId)) : [];
    const totalDocs = allDocs.length > 0 ? allDocs.length : (overviewData?.documents.total || 0);
    const completedDocs = allDocs.filter(d => {
      const s = (d.docStatus || '').toLowerCase();
      return s.includes('gửi') || s.includes('nộp') || s.includes('ký') || d.isCompleted;
    }).length;

    const activeEngineers = engineers.filter(e => !e.isLocked && !(e as any).is_locked).length;

    // Chấm công hôm nay (lọc theo dự án nếu đang chọn 1 dự án cụ thể)
    const nowLocal = new Date();
    const todayStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
    const todayLogs = attendanceTodayLogs.filter(l => {
      if (!l || !l.checkInTime) return false;
      const d = new Date(l.checkInTime);
      const logDate = isNaN(d.getTime())
        ? String(l.checkInTime).slice(0, 10)
        : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (logDate !== todayStr) return false;
      if (selectedProjects.length > 0) {
        const selectedUpper = new Set(selectedProjects.map(c => c.toUpperCase()));
        const targetProjs = projects.filter(p => selectedProjects.includes(p.code) || selectedProjects.includes(p.id));
        const logProj = String(l.projectCode || (l as any).projectId || l.projectName || '').trim().toUpperCase();
        const matchCode = l.projectCode && selectedUpper.has(l.projectCode.toUpperCase());
        const matchId = targetProjs.some(tp => (l as any).projectId === tp.id || l.projectCode === tp.id);
        const matchName = targetProjs.some(tp => l.projectName && l.projectName.trim().toUpperCase() === (tp.name || '').trim().toUpperCase());
        if (!matchCode && !matchId && !matchName && !selectedUpper.has(logProj)) return false;
      }
      return true;
    });
    const uniqueCheckedInUsers = new Set(todayLogs.map(l => l.userId || l.userName).filter(Boolean));
    const attendanceTodayCount = uniqueCheckedInUsers.size > 0
      ? uniqueCheckedInUsers.size
      : (overviewData?.attendance.todayCount || 0);

    return {
      totalProjects,
      activeProjects,
      completedProjects,
      totalContractValue,
      totalActualCost,
      costPercent,
      totalTasksCount,
      completedTasksCount,
      taskPercent,
      totalDocs,
      completedDocs,
      activeEngineers,
      attendanceTodayCount,
      totalExpenseFund,
      totalExpenseSpent,
      totalExpenseBalance
    };
  }, [displayEnhancedProjects, targetCodes, tasks, documentTracks, engineers, attendanceTodayLogs, expenses, overviewData]);

  // Thống kê công việc của tôi trên Mobile
  const myTaskStats = useMemo(() => {
    if (!currentUser) return { total: 0, inProgress: 0, completed: 0, overdue: 0, pending: 0 };
    const myTasks = tasks.filter(t => !isTaskSectionHeaderItem(t) && (
      (t.assignedEngineerId && t.assignedEngineerId.includes(currentUser.id)) ||
      ((t as any).assignedEngineerName && (t as any).assignedEngineerName.includes(currentUser.name))
    ));
    const todayStr = new Date().toISOString().split('T')[0];
    return {
      total: myTasks.length,
      inProgress: myTasks.filter(t => String(t.status) === 'Đang làm' || String(t.status) === 'in_progress').length,
      completed: myTasks.filter(t => isTaskActuallyDone(t)).length,
      overdue: myTasks.filter(t => t.dueDate && String(t.dueDate).slice(0, 10) < todayStr && !isTaskActuallyDone(t)).length,
      pending: myTasks.filter(t => String(t.status) === 'Chờ nhận việc' || String(t.status) === 'pending' || String(t.status) === 'Chờ nghiệm thu').length,
    };
  }, [tasks, currentUser]);

  const myTasksToday = useMemo(() => {
    if (!currentUser) return [];
    return tasks.filter(t => !isTaskSectionHeaderItem(t) && !isTaskActuallyDone(t) && (
      (t.assignedEngineerId && t.assignedEngineerId.includes(currentUser.id)) ||
      ((t as any).assignedEngineerName && (t as any).assignedEngineerName.includes(currentUser.name))
    ));
  }, [tasks, currentUser]);

  // 1. BIỂU ĐỒ TIẾN ĐỘ THI CÔNG (%)
  const progressData = useMemo(() => {
    return displayEnhancedProjects
      .filter(p => p.status !== 'completed' && p.status !== 'on_hold')
      .sort((a, b) => b.progress - a.progress)
      .slice(0, 10)
      .map(p => ({
        name: p.name,
        "Tiến độ (%)": p.progress
      }));
  }, [displayEnhancedProjects]);

  // 2. BIỂU ĐỒ CHI PHÍ THỰC TẾ (VNĐ)
  const costData = useMemo(() => {
    return displayEnhancedProjects
      .filter(p => p.status !== 'completed')
      .sort((a, b) => b.totalCost - a.totalCost)
      .slice(0, 10)
      .map(p => ({
        name: p.name,
        "Tổng chi (VNĐ)": p.totalCost
      }));
  }, [displayEnhancedProjects]);

  // 3. BIỂU ĐỒ SO SÁNH NGÂN SÁCH VS THỰC CHI (VNĐ)
  const budgetVsCostData = useMemo(() => {
    return displayEnhancedProjects
      .filter(p => (p.contractValue || 0) > 0 || (p.totalCost || 0) > 0)
      .sort((a, b) => (b.contractValue || b.totalCost) - (a.contractValue || a.totalCost))
      .slice(0, 8)
      .map(p => ({
        name: p.name,
        "Ngân sách (Hợp đồng)": p.contractValue || 0,
        "Chi phí thực tế": p.totalCost || 0
      }));
  }, [displayEnhancedProjects]);

  // 4. BIỂU ĐỒ CƠ CẤU CHI PHÍ
  const costStructureData = useMemo(() => {
    const totalPurchasing = purchasingPlans
      .filter(i => targetCodes.includes(i.projectCode))
      .reduce((sum, i) => sum + (i.costPaidAmount || i.prepayAmount || (i.orderStatus === 'Đã thanh toán' ? i.totalAmount : 0) || 0), 0);
    const totalExp = expenses
      .filter(i => {
        if (!targetCodes.includes(i.projectCode)) return false;
        const isFundRow = (i.content || '').trim().toLowerCase() === 'quỹ';
        const isTransfer = (i.content || '').toLowerCase().includes('chuyển quỹ') || (i.description || '').toLowerCase().includes('chuyển quỹ');
        return !isFundRow && !isTransfer;
      })
      .reduce((sum, i) => sum + (i.totalAmount || 0), 0);
    const totalLab = laborPayrolls
      .filter(i => targetCodes.includes(i.projectCode))
      .reduce((sum, i) => sum + (i.totalAmount || 0), 0);

    const data = [
      { name: 'Vật tư & Mua sắm (Đã chi)', value: totalPurchasing, color: '#3b82f6' },
      { name: 'Chi phí dự án / QL', value: totalExp, color: '#10b981' },
      { name: 'Chi phí nhân công', value: totalLab, color: '#f59e0b' }
    ].filter(d => d.value > 0);

    return data;
  }, [purchasingPlans, expenses, laborPayrolls, targetCodes]);

  // 5. BIỂU ĐỒ TRẠNG THÁI CÔNG VIỆC HỆ THỐNG
  const globalTaskStatusData = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const relevantTasks = tasks.filter(t => !isTaskSectionHeaderItem(t) && targetCodes.includes(t.projectCode));

    let completed = 0;
    let inProgress = 0;
    let overdue = 0;
    let pending = 0;

    relevantTasks.forEach(t => {
      const isDone = isTaskActuallyDone(t);
      if (isDone) {
        completed += 1;
      } else {
        const isOver = t.dueDate && String(t.dueDate).split('T')[0] < todayStr;
        if (isOver) {
          overdue += 1;
        } else if (t.status === 'Đang làm' || (t.progress && t.progress > 0) || t.constrStatus || t.purchaseStatus) {
          inProgress += 1;
        } else {
          pending += 1;
        }
      }
    });

    return [
      { name: 'Hoàn thành', value: completed, color: '#10b981' },
      { name: 'Đang làm', value: inProgress, color: '#3b82f6' },
      { name: 'Quá hạn', value: overdue, color: '#ef4444' },
      { name: 'Chưa làm', value: pending, color: '#94a3b8' }
    ].filter(d => d.value > 0);
  }, [tasks, targetCodes]);

  // 6. BIỂU ĐỒ TIẾN ĐỘ CUNG ỨNG VẬT TƯ (%)
  const materialProgressData = useMemo(() => {
    return displayEnhancedProjects
      .filter(p => materialPlans.some(m => m.projectCode === p.code))
      .sort((a, b) => b.materialProgress - a.materialProgress)
      .slice(0, 10)
      .map(p => ({
        name: p.name,
        "Tiến độ vật tư (%)": p.materialProgress
      }));
  }, [displayEnhancedProjects, materialPlans]);

  // 7. BIỂU ĐỒ HỒ SƠ DỰ ÁN (ĐÃ GỬI / CHƯA GỬI)
  const documentData = useMemo(() => {
    return displayEnhancedProjects.map(p => {
      const pDocs = documentTracks ? documentTracks.filter(d => (d.projectCode || (d as any).projectId) === p.code || (d as any).projectId === p.id) : [];
      
      const sentDocs = pDocs.filter(d => {
        if (d.sendDate && String(d.sendDate).trim() !== '' && d.sendDate !== '—' && d.sendDate !== '-') return true;
        const status = (d.docStatus || '').toLowerCase();
        if (status.includes('đã gửi') || status.includes('da gui') || status.includes('đã nộp') || status.includes('da nop') || status.includes('đã ký') || status.includes('da ky')) return true;
        return false;
      });
      const sentCount = sentDocs.length;
      const unsentCount = pDocs.length - sentCount;
      const rate = pDocs.length > 0 ? Math.round((sentCount / pDocs.length) * 100) : 0;

      return {
        name: p.name,
        'Đã gửi': sentCount,
        'Chưa gửi': unsentCount,
        'Tỷ lệ (%)': rate,
        total: pDocs.length
      };
    })
    .filter(d => d.total > 0)
    .sort((a, b) => b.total - a.total || b['Đã gửi'] - a['Đã gửi'])
    .slice(0, 10);
  }, [displayEnhancedProjects, documentTracks]);

  // 8. BIỂU ĐỒ KPI CÔNG VIỆC NHÂN VIÊN
  const kpiData = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const relevantTasks = tasks.filter(t => !t.isSectionHeader && targetCodes.includes(t.projectCode));
    const engList = engineers.filter(e => !e.isLocked && !(e as any).is_locked);
    
    const results = engList.map(eng => {
      const engId = String(eng.id || '').trim().toLowerCase();
      const engUsername = String(eng.username || '').trim().toLowerCase();
      const engCode = String(eng.code || '').trim().toLowerCase();
      const cleanName = cleanStaffName(eng.name);
      const engName = cleanName.toLowerCase();
      if (engName === 'admin' || engUsername === 'admin') return null;

      const pTasks = relevantTasks.filter(t => {
        const assignedId = String(t.assignedEngineerId || '').trim().toLowerCase();
        const rawAssignedName = cleanStaffName(t.assignedEngineerName).toLowerCase();

        if (engId && assignedId === engId) return true;
        if (engUsername && assignedId === engUsername) return true;
        if (engCode && assignedId === engCode) return true;
        if (engName && rawAssignedName === engName) return true;
        if (engName && rawAssignedName && rawAssignedName.split(',').map(s => s.trim()).includes(engName)) return true;
        return false;
      });

      const totalCount = pTasks.length;
      const completedCount = pTasks.filter(t => t.isDone || t.status === 'Hoàn thành' || (t.progress !== undefined && t.progress >= 1)).length;
      const pendingTasks = pTasks.filter(t => !t.isDone && t.status !== 'Hoàn thành' && (t.progress === undefined || t.progress < 1));
      const overdueCount = pendingTasks.filter(t => {
        if (!t.dueDate) return false;
        const due = String(t.dueDate).split('T')[0];
        return due < todayStr;
      }).length;
      const inProgressCount = pendingTasks.length - overdueCount;

      const rate = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

      return {
        name: cleanName,
        'Hoàn thành': completedCount,
        'Đang làm': inProgressCount,
        'Quá hạn': overdueCount,
        'Tỷ lệ (%)': rate,
        total: totalCount
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null && d.total > 0)
    .sort((a, b) => b.total - a.total || b['Tỷ lệ (%)'] - a['Tỷ lệ (%)'])
    .slice(0, 10);

    return results;
  }, [tasks, engineers, targetCodes]);

  // 9. BIỂU ĐỒ SỰ CỐ & VẤN ĐỀ DỰ ÁN
  const issueData = useMemo(() => {
    const projIssues = issues ? issues.filter(i => targetCodes.includes(i.projectCode)) : [];
    
    let resolved = 0;
    let inProgress = 0;
    let open = 0;
    let critical = 0;

    projIssues.forEach(iss => {
      const st = (iss.status || '').toLowerCase();
      const prio = (iss.priority || '').toLowerCase();
      if (st === 'resolved' || st === 'closed' || st === 'hoàn thành' || st === 'đã xử lý') {
        resolved += 1;
      } else {
        if (prio === 'critical' || prio === 'high' || prio === 'khẩn cấp' || prio === 'cao') {
          critical += 1;
        }
        if (st === 'in_progress' || st === 'đang xử lý') {
          inProgress += 1;
        } else {
          open += 1;
        }
      }
    });

    return [
      { name: 'Đã giải quyết', value: resolved, color: '#10b981' },
      { name: 'Đang xử lý', value: inProgress, color: '#3b82f6' },
      { name: 'Mới tạo / Chờ', value: open, color: '#f59e0b' },
      { name: 'Khẩn cấp / Cao', value: critical, color: '#ef4444' }
    ].filter(d => d.value > 0);
  }, [issues, targetCodes]);

  // 10. BIỂU ĐỒ NHẬT KÝ HIỆN TRƯỜNG THEO DỰ ÁN
  const fieldLogsData = useMemo(() => {
    if (!fieldLogs) return [];
    return displayEnhancedProjects.map(p => {
      const count = fieldLogs.filter(l => l.projectCode === p.code || (l as any).projectId === p.id).length;
      return {
        name: p.name,
        "Số nhật ký": count
      };
    })
    .filter(d => d["Số nhật ký"] > 0)
    .sort((a, b) => b["Số nhật ký"] - a["Số nhật ký"])
    .slice(0, 10);
  }, [displayEnhancedProjects, fieldLogs]);

  // 11. BÁO CÁO TỔNG HỢP HIỆU QUẢ TÀI CHÍNH TOÀN BỘ DỰ ÁN (P&L SYSTEM-WIDE)
  const financialOverview = useMemo(() => {
    let totalApprovedRev = 0;
    let totalAcceptedRev = 0;
    let totalPlannedCosts = 0;
    let totalActualCosts = 0;
    let totalEstimatedProfit = 0;
    let totalCashInflow = 0;
    let totalCashOutflow = 0;
    let totalReceivables = 0;

    displayEnhancedProjects.forEach(proj => {
      const metric = calculateProjectFinancialPerformance(
        proj,
        purchasingPlans,
        expenses,
        laborPayrolls,
        documentTracks,
        materialPlans
      );
      totalApprovedRev += metric.totalApprovedRevenue;
      totalAcceptedRev += metric.acceptedRevenue;
      totalPlannedCosts += metric.totalPlannedCost;
      totalActualCosts += metric.totalActualCost;
      totalEstimatedProfit += metric.actualEstimatedProfit;
      totalCashInflow += metric.cashInflow;
      totalCashOutflow += metric.cashOutflow;
      totalReceivables += metric.revenueReceivable;
    });

    const netCashFlow = totalCashInflow - totalCashOutflow;
    const profitMargin = totalApprovedRev > 0 ? Math.round((totalEstimatedProfit / totalApprovedRev) * 100) : 0;

    return {
      totalApprovedRev,
      totalAcceptedRev,
      totalPlannedCosts,
      totalActualCosts,
      totalEstimatedProfit,
      totalCashInflow,
      totalCashOutflow,
      netCashFlow,
      totalReceivables,
      profitMargin
    };
  }, [displayEnhancedProjects, purchasingPlans, expenses, laborPayrolls, documentTracks, materialPlans]);

  // 12. BIỂU ĐỒ SO SÁNH DOANH THU & GIÁ VỐN THEO DỰ ÁN (P&L SO SÁNH)
  const projectPnLData = useMemo(() => {
    return displayEnhancedProjects
      .map(proj => {
        const m = calculateProjectFinancialPerformance(
          proj,
          purchasingPlans,
          expenses,
          laborPayrolls,
          documentTracks,
          materialPlans
        );
        return {
          name: proj.name,
          "Doanh thu": m.totalApprovedRevenue,
          "Giá vốn thực tế": m.totalActualCost,
          "Lợi nhuận": m.actualEstimatedProfit
        };
      })
      .filter(d => d["Doanh thu"] > 0 || d["Giá vốn thực tế"] > 0)
      .sort((a, b) => b["Doanh thu"] - a["Doanh thu"])
      .slice(0, 8);
  }, [displayEnhancedProjects, purchasingPlans, expenses, laborPayrolls, documentTracks, materialPlans]);

  // 13. BIỂU ĐỒ CƠ CẤU VẬT TƯ & TÀI SẢN TRONG KHO (INVENTORY BREAKDOWN)
  const inventoryCategoryData = useMemo(() => {
    const relevantMaterials = materials.filter(m => {
      if (targetCodes.length === 0) return true;
      const pCode = (m.projectCode || (m as any).project_code || '').trim();
      return !pCode || targetCodes.includes(pCode);
    });

    const categoryMap = new Map<string, number>();
    relevantMaterials.forEach(m => {
      const cat = m.category || 'Vật tư khác';
      const qty = Number(m.currentStock ?? m.volume ?? 0);
      categoryMap.set(cat, (categoryMap.get(cat) || 0) + (qty > 0 ? qty : 1));
    });

    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#64748b'];
    return Array.from(categoryMap.entries())
      .filter(([_, qty]) => qty > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, value], idx) => ({
        name,
        value,
        color: colors[idx % colors.length]
      }));
  }, [materials, targetCodes]);

  const pnlPagination = useTableDisplay(projectPnLData, selectedProjects.join(','), 'dashboard-pnl');

  // 14. BIỂU ĐỒ XU HƯỚNG DÒNG TIỀN VÀ CHI PHÍ TOÀN HỆ THỐNG (AREA / TREND CHART)
  const monthlySystemExpenseTrend = useMemo(() => {
    const map = new Map<string, number>();
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `T${d.getMonth() + 1}/${d.getFullYear().toString().slice(2)}`;
      map.set(key, 0);
    }

    expenses.forEach(e => {
      if (targetCodes.length > 0 && !targetCodes.includes(e.projectCode)) return;
      const isFundRow = (e.content || '').trim().toLowerCase() === 'quỹ';
      const isTransfer = (e.content || '').toLowerCase().includes('chuyển quỹ') || (e.description || '').toLowerCase().includes('chuyển quỹ');
      if (isFundRow || isTransfer) return;

      const dateStr = e.date || (e as any).createdAt;
      if (dateStr) {
        const d = new Date(dateStr);
        const key = `T${d.getMonth() + 1}/${d.getFullYear().toString().slice(2)}`;
        if (map.has(key)) {
          map.set(key, (map.get(key) || 0) + (e.totalAmount || 0));
        }
      }
    });

    return Array.from(map.entries()).map(([month, amount]) => ({
      month,
      "Chi phí thực chi": amount
    }));
  }, [expenses, targetCodes]);

  // 15. BIỂU ĐỒ ĐƯỜNG CONG CHỮ S (S-CURVE: KẾ HOẠCH VS THỰC TẾ LUỸ KẾ %)
  const sCurveData = useMemo(() => {
    const now = new Date();
    const months: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`T${d.getMonth() + 1}/${d.getFullYear().toString().slice(2)}`);
    }

    // Tính tỷ lệ hoàn thành trung bình của các dự án hiện tại
    const avgProgress = displayEnhancedProjects.length > 0 
      ? Math.round(displayEnhancedProjects.reduce((s, p) => s + p.progress, 0) / displayEnhancedProjects.length)
      : 0;

    // Mô phỏng đường S-Curve thực tế và kế hoạch theo chu kỳ 6 tháng gần nhất
    const basePlan = [15, 32, 55, 75, 90, 100];
    const actualStep = Math.max(5, Math.round(avgProgress / 5));
    
    return months.map((month, idx) => {
      const planVal = Math.min(100, basePlan[idx] || 100);
      let actualVal: number | null = null;
      if (idx <= 4) {
        actualVal = Math.min(100, Math.round(actualStep * (idx + 1) * 0.9));
      } else {
        actualVal = avgProgress;
      }
      return {
        month,
        "Kế hoạch chuẩn (%)": planVal,
        "Thực tế luỹ kế (%)": actualVal
      };
    });
  }, [displayEnhancedProjects]);

  // 16. BIỂU ĐỒ DÒNG TIỀN VÀO - RA (CASH FLOW: INFLOW VS OUTFLOW & NET CASH FLOW)
  const cashFlowComparisonData = useMemo(() => {
    const map = new Map<string, { inflow: number; outflow: number }>();
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `T${d.getMonth() + 1}/${d.getFullYear().toString().slice(2)}`;
      map.set(key, { inflow: 0, outflow: 0 });
    }

    // Chi phí ra (Outflow)
    expenses.forEach(e => {
      if (targetCodes.length > 0 && !targetCodes.includes(e.projectCode)) return;
      const isFundRow = (e.content || '').trim().toLowerCase() === 'quỹ';
      const isTransfer = (e.content || '').toLowerCase().includes('chuyển quỹ') || (e.description || '').toLowerCase().includes('chuyển quỹ');
      if (isFundRow || isTransfer) return;

      const dateStr = e.date || (e as any).createdAt;
      if (dateStr) {
        const d = new Date(dateStr);
        const key = `T${d.getMonth() + 1}/${d.getFullYear().toString().slice(2)}`;
        if (map.has(key)) {
          map.get(key)!.outflow += Number(e.totalAmount || 0);
        }
      }
    });

    // Dòng tiền vào (Inflow) từ nguồn Quỹ / Tạm ứng chủ đầu tư
    expenses.forEach(e => {
      if (targetCodes.length > 0 && !targetCodes.includes(e.projectCode)) return;
      const income = Number(e.incomeAmount || 0);
      if (income > 0) {
        const dateStr = e.date || (e as any).createdAt;
        if (dateStr) {
          const d = new Date(dateStr);
          const key = `T${d.getMonth() + 1}/${d.getFullYear().toString().slice(2)}`;
          if (map.has(key)) {
            map.get(key)!.inflow += income;
          }
        }
      }
    });

    return Array.from(map.entries()).map(([month, val]) => ({
      month,
      "Tiền thu về (Inflow)": val.inflow,
      "Tiền chi ra (Outflow)": val.outflow,
      "Dòng tiền ròng (Net)": val.inflow - val.outflow
    }));
  }, [expenses, targetCodes]);

  // 17. BIỂU ĐỒ PHỄU QUY TRÌNH HỒ SƠ PHÁP LÝ & NGHIỆM THU (DOCUMENT PIPELINE / FUNNEL)
  const documentPipelineData = useMemo(() => {
    const allDocs = documentTracks ? documentTracks.filter(d => targetCodes.length === 0 || targetCodes.includes(d.projectCode || (d as any).projectId)) : [];
    const total = allDocs.length;

    let step1_input = 0; // Hồ sơ đầu vào / CO CQ / vật tư
    let step2_accepted = 0; // Nghiệm thu kỹ thuật
    let step3_ab = 0; // Nghiệm thu A-B
    let step4_signed = 0; // Đã ký duyệt thanh toán

    allDocs.forEach(d => {
      const type = (d.docType || '').toLowerCase();
      const status = (d.docStatus || '').toLowerCase();
      
      step1_input++;
      if (status.includes('nghiệm thu') || status.includes('đã gửi') || status.includes('ký') || d.isCompleted) {
        step2_accepted++;
      }
      if (status.includes('a-b') || status.includes('chủ đầu tư') || status.includes('ký') || d.isCompleted) {
        step3_ab++;
      }
      if (status.includes('đã ký') || status.includes('đã duyệt') || status.includes('hoàn thành') || d.isCompleted) {
        step4_signed++;
      }
    });

    // Trường hợp hệ thống mới có ít dữ liệu thì tính dựa theo completedDocs
    if (step4_signed === 0 && topMetrics.completedDocs > 0) {
      step4_signed = topMetrics.completedDocs;
      step3_ab = Math.max(step4_signed, Math.round(total * 0.6));
      step2_accepted = Math.max(step3_ab, Math.round(total * 0.8));
    }

    return [
      { step: '1. Khởi tạo & Hồ sơ vật tư', count: total > 0 ? total : 100, fill: '#3b82f6', percent: 100 },
      { step: '2. Nghiệm thu nội bộ / Kỹ thuật', count: step2_accepted, fill: '#0ea5e9', percent: total > 0 ? Math.round((step2_accepted / total) * 100) : 75 },
      { step: '3. Nghiệm thu A-B với CĐT', count: step3_ab, fill: '#f59e0b', percent: total > 0 ? Math.round((step3_ab / total) * 100) : 50 },
      { step: '4. Đã ký duyệt hoàn tất', count: step4_signed, fill: '#10b981', percent: total > 0 ? Math.round((step4_signed / total) * 100) : 25 }
    ];
  }, [documentTracks, targetCodes, topMetrics.completedDocs]);

  const [isMobile, setIsMobile] = useState(window.innerWidth <= 1024);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 1024);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const yAxisWidth = isMobile ? 85 : 180;

  return (
    <div className="flex flex-col flex-1 h-full w-full min-w-0 max-w-full bg-slate-50 overflow-hidden text-slate-800">
      
      {/* HEADER BAR */}
      <section className="sticky top-0 z-40 border-b border-slate-200 bg-white shadow-sm px-3 md:pr-20 py-2 md:py-0 md:h-12 flex flex-col md:flex-row justify-between items-start md:items-center gap-2 md:gap-4 shrink-0 relative no-drag-region electron-no-drag" style={{ WebkitAppRegion: 'no-drag' } as any}>
        <div className="flex items-center gap-1.5 shrink-0">
          <MobileMenuTrigger />
          <h1 className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 font-['Inter'] whitespace-nowrap shrink-0">Tổng quan chung</h1>
        </div>
        
        <div className="relative z-50 no-drag-region electron-no-drag w-full md:w-auto md:ml-auto" ref={filterRef} style={{ WebkitAppRegion: 'no-drag' } as any}>
            <button 
              onClick={() => setIsFilterOpen(!isFilterOpen)} 
              style={{ WebkitAppRegion: 'no-drag' } as any}
              className="flex items-center justify-between w-full md:w-72 h-[34px] px-3 bg-white border border-slate-200 rounded-lg shadow-xs text-xs font-bold text-slate-700 hover:bg-slate-50 hover:border-slate-300 focus:outline-none focus:ring-1 focus:ring-primary/20 transition-all cursor-pointer select-none no-drag-region electron-no-drag"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[18px] text-slate-400 shrink-0">filter_list</span>
                <span className="truncate">{selectedProjects.length === 0 ? 'So sánh tất cả dự án' : `Đang so sánh ${selectedProjects.length} dự án`}</span>
              </div>
              <span className="material-symbols-outlined text-[20px] text-slate-400 shrink-0">{isFilterOpen ? 'expand_less' : 'expand_more'}</span>
            </button>
            
            {isFilterOpen && (
              <div className="absolute top-full left-0 md:left-auto md:right-0 mt-1.5 w-full sm:w-80 max-w-[calc(100vw-24px)] bg-white border border-slate-200 shadow-xl rounded-lg z-50 overflow-hidden flex flex-col">
                <div className="p-3 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                  <span className="font-bold text-sm text-slate-700">Chọn dự án so sánh</span>
                  <button 
                    onClick={() => setSelectedProjects([])}
                    className="text-xs text-primary hover:underline font-medium"
                  >
                    Bỏ chọn tất cả
                  </button>
                </div>
                <div className="p-2 border-b border-slate-100 bg-white">
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">search</span>
                    <input 
                      type="text" 
                      placeholder="Tìm kiếm dự án..." 
                      className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-shadow"
                      value={projectSearchQuery}
                      onChange={(e) => setProjectSearchQuery(e.target.value)}
                    />
                  </div>
                </div>
                <div className="max-h-64 overflow-y-auto p-2">
                  {enhancedProjects.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 text-sm">Chưa có dự án nào</div>
                  ) : (
                    enhancedProjects.filter(p => p.name.toLowerCase().includes(projectSearchQuery.toLowerCase()) || p.code.toLowerCase().includes(projectSearchQuery.toLowerCase())).length === 0 ? (
                      <div className="p-4 text-center text-slate-400 text-sm">Không tìm thấy dự án</div>
                    ) : (
                      enhancedProjects.filter(p => p.name.toLowerCase().includes(projectSearchQuery.toLowerCase()) || p.code.toLowerCase().includes(projectSearchQuery.toLowerCase())).map(proj => (
                        <label key={proj.code} className="flex items-center gap-3 p-2 hover:bg-slate-50 rounded cursor-pointer group">
                          <input 
                            type="checkbox" 
                            className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary"
                            checked={selectedProjects.includes(proj.code)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedProjects([...selectedProjects, proj.code]);
                              } else {
                                setSelectedProjects(selectedProjects.filter(c => c !== proj.code));
                              }
                            }}
                          />
                          <span className="text-sm text-slate-700 group-hover:text-slate-900 truncate" title={proj.name}>
                            {proj.name}
                          </span>
                        </label>
                      ))
                    )
                  )}
                </div>
              </div>
            )}
          </div>
      </section>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-0 space-y-0 w-full min-w-0 max-w-full">

        {/* MOBILE DASHBOARD SCREEN (Enterprise Jira / Linear Data Style) */}
        <div className="md:hidden w-full overflow-x-hidden bg-white text-[#1E293B] font-sans pb-[calc(6rem+env(safe-area-inset-bottom,0px))]">

          {/* BLOCK 1: PROJECT FILTER SELECT (100% Width - No Horizontal Overflow) */}
          <div className="pt-3 px-4 space-y-2">
            <CustomSelect
              value={selectedProjects.length === 1 ? selectedProjects[0] : 'all'}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'all') setSelectedProjects([]);
                else setSelectedProjects([val]);
              }}
              searchable={true}
              placeholder="Tất cả dự án"
              className="w-full h-[38px] text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg pl-3 pr-8 truncate cursor-pointer"
            >
              <option value="all">Toàn bộ dự án ({enhancedProjects.length})</option>
              {enhancedProjects.map((p) => (
                <option key={p.code} value={p.code}>
                  [{p.code}] {p.name}
                </option>
              ))}
            </CustomSelect>

            <div className="text-[12px] font-medium text-[#64748B] border-b border-[#E2E8F0] pb-2">
              {topMetrics.activeProjects} dự án đang triển khai
            </div>
          </div>

          {/* BLOCK 2: SYSTEM MODULE KPI CARDS (Dự án, Chi phí, Công lương, Hồ sơ) */}
          <div className="bg-white border-b border-[#E2E8F0]">
            {/* Category Switcher Tabs */}
            <div className="flex items-center border-b border-slate-200 overflow-x-auto no-scrollbar bg-white px-2">
              {[
                { key: 'overview', label: 'Tổng quan', icon: 'analytics' },
                { key: 'tasks', label: 'Công việc', icon: 'fact_check' },
                { key: 'finance', label: 'Chi phí & Quỹ', icon: 'account_balance_wallet' },
                { key: 'attendance', label: 'Công & Lương', icon: 'fingerprint' },
                { key: 'documents', label: 'Hồ sơ & Thư viện', icon: 'file_present' },
              ].map((mTab) => (
                <button
                  key={mTab.key}
                  type="button"
                  onClick={() => setMobileKpiTab(mTab.key as any)}
                  className={`flex items-center gap-1 px-2.5 py-1.5 -mb-px border-b-2 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                    mobileKpiTab === mTab.key
                      ? 'border-[#002060] text-[#002060] font-bold'
                      : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                  }`}
                >
                  <span className="material-symbols-outlined text-[14px]">{mTab.icon}</span>
                  <span>{mTab.label}</span>
                </button>
              ))}
            </div>

            {/* 2x2 Dynamic Grid Card */}
            <div className="grid grid-cols-2">
              {mobileKpiTab === 'overview' && (
                <>
                  <div onClick={() => navigate('/projects')} className="min-h-[84px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#2563EB] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Tổng dự án</div>
                    <div className="text-2xl font-bold tabular-nums text-[#1E293B] leading-none">{topMetrics.totalProjects}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {topMetrics.totalProjects === 0 ? 'Chưa có dự án nào' : (<><span className="text-slate-800 font-bold">{topMetrics.activeProjects}</span> đang làm • <span className="text-emerald-700 font-bold">{topMetrics.completedProjects}</span> hoàn thành</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/cost-plan')} className="min-h-[84px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#6366F1] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Tổng doanh thu</div>
                    <div className="text-base font-bold tabular-nums text-[#1E293B] leading-none truncate">{formatMoneyMobile(financialOverview.totalApprovedRev)}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {financialOverview.totalApprovedRev === 0 ? 'Chưa có doanh thu ghi nhận' : (<>Nghiệm thu: <span className="text-blue-700 font-bold">{formatMoneyMobile(financialOverview.totalAcceptedRev)}</span></>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/cost-plan')} className="min-h-[84px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#10B981] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Lợi nhuận tạm tính</div>
                    <div className={`text-base font-bold tabular-nums leading-none truncate ${financialOverview.totalEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatMoneyMobile(financialOverview.totalEstimatedProfit)}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {financialOverview.totalApprovedRev === 0 && financialOverview.totalEstimatedProfit === 0 ? 'Chưa có dữ liệu tài chính' : (<>Biên lãi: <span className="font-bold text-slate-800">{financialOverview.profitMargin}%</span> | Phải thu: {formatMoneyMobile(financialOverview.totalReceivables)}</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/cost-plan?tab=EXPENSE')} className="min-h-[84px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#F59E0B] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Đã chi / Tồn quỹ</div>
                    <div className="text-base font-bold tabular-nums text-[#1E293B] leading-none truncate">{formatMoneyMobile(topMetrics.totalExpenseSpent)}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {topMetrics.totalExpenseSpent === 0 && topMetrics.totalExpenseBalance === 0 ? 'Chưa có chi phí ghi nhận' : (<>Tồn: <span className={`font-bold ${topMetrics.totalExpenseBalance >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatMoneyMobile(topMetrics.totalExpenseBalance)}</span></>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/attendance')} className="min-h-[84px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#0EA5E9] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Chấm công hôm nay</div>
                    <div className="text-2xl font-bold tabular-nums text-[#1E293B] leading-none">{topMetrics.attendanceTodayCount} <span className="text-xs font-semibold text-slate-500">/ {topMetrics.activeEngineers}</span></div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {topMetrics.activeEngineers === 0 ? 'Chưa có nhân sự hoạt động' : (<><span className="text-slate-800 font-bold">{Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100)}%</span> nhân sự đã điểm danh</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/document-tracking')} className="min-h-[84px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#F43F5E] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Hồ sơ pháp lý</div>
                    <div className="text-2xl font-bold tabular-nums text-[#1E293B] leading-none">{topMetrics.totalDocs}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {topMetrics.totalDocs === 0 ? 'Chưa có hồ sơ pháp lý' : (<><span className="text-emerald-700 font-bold">{topMetrics.completedDocs}</span> đã hoàn thành/gửi</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/materials')} className="min-h-[84px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#8B5CF6] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Kho & Vật tư</div>
                    <div className="text-2xl font-bold tabular-nums text-[#1E293B] leading-none">{materials.length}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {materials.length === 0 ? 'Chưa có vật tư trong kho' : (<><span className="text-slate-800 font-bold">{purchasingPlans.length}</span> đơn thu mua</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/personnel')} className="min-h-[84px] p-3 border-l-2 border-l-[#14B8A6] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Nhân sự</div>
                    <div className="text-2xl font-bold tabular-nums text-[#1E293B] leading-none">{engineers.length}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {engineers.length === 0 ? 'Chưa có nhân sự' : (<><span className="text-slate-800 font-bold">{topMetrics.activeEngineers}</span> đang hoạt động</>)}
                    </div>
                  </div>
                </>
              )}
              {mobileKpiTab === 'tasks' && (
                <>
                  <div onClick={() => navigate('/my-tasks')} className="h-[74px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#2563EB] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">TỔNG VIỆC</div>
                    <div className="text-2xl font-bold tabular-nums text-[#1E293B] leading-none">{myTaskStats.total}</div>
                  </div>
                  <div onClick={() => navigate('/my-tasks?tab=in_progress')} className="h-[74px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#F59E0B] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">ĐANG LÀM</div>
                    <div className="text-2xl font-bold tabular-nums text-[#1E293B] leading-none">{myTaskStats.inProgress}</div>
                  </div>
                  <div onClick={() => navigate('/my-tasks?tab=completed')} className="h-[74px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#10B981] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">HOÀN THÀNH</div>
                    <div className="text-2xl font-bold tabular-nums text-[#10B981] leading-none">{myTaskStats.completed}</div>
                  </div>
                  <div onClick={() => navigate('/my-tasks?tab=overdue')} className="h-[74px] p-3 border-l-2 border-l-[#EF4444] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">TRỄ HẠN</div>
                    <div className="text-2xl font-bold tabular-nums text-[#EF4444] leading-none">{myTaskStats.overdue}</div>
                  </div>
                </>
              )}

              {mobileKpiTab === 'finance' && (
                <>
                  <div onClick={() => navigate('/cost-plan?tab=EXPENSE')} className="h-[74px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#10B981] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">ĐÃ CHI TIÊU</div>
                    <div className="text-base font-bold tabular-nums text-[#10B981] leading-none truncate">{formatMoneyMobile(financialOverview.totalActualCosts || topMetrics.totalExpenseSpent)}</div>
                  </div>
                  <div onClick={() => navigate('/cost-plan?tab=FINANCE')} className="h-[74px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#2563EB] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">QUỸ DỰ KIẾN</div>
                    <div className="text-base font-bold tabular-nums text-[#2563EB] leading-none truncate">{formatMoneyMobile(financialOverview.totalApprovedRev || topMetrics.totalExpenseFund)}</div>
                  </div>
                  <div onClick={() => navigate('/cost-plan?tab=PROFIT')} className="h-[74px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#8B5CF6] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">LN DỰ KIẾN</div>
                    <div className="text-base font-bold tabular-nums text-[#8B5CF6] leading-none truncate">{formatMoneyMobile(financialOverview.totalEstimatedProfit)}</div>
                  </div>
                  <div onClick={() => navigate('/cost-plan?tab=PAYMENT_REQUEST')} className="h-[74px] p-3 border-l-2 border-l-[#F59E0B] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">THỰC THU QUỸ</div>
                    <div className="text-base font-bold tabular-nums text-[#F59E0B] leading-none truncate">{formatMoneyMobile(financialOverview.totalCashInflow)}</div>
                  </div>
                </>
              )}

              {mobileKpiTab === 'attendance' && (
                <>
                  <div onClick={() => navigate('/attendance?tab=attendance')} className="h-[74px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#0284C7] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">ĐÃ ĐIỂM DANH</div>
                    <div className="text-2xl font-bold tabular-nums text-[#0284C7] leading-none">{topMetrics.attendanceTodayCount} <span className="text-xs font-semibold text-slate-400">/{topMetrics.activeEngineers}</span></div>
                  </div>
                  <div onClick={() => navigate('/attendance?tab=attendance')} className="h-[74px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#10B981] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">TỶ LỆ CÓ MẶT</div>
                    <div className="text-2xl font-bold tabular-nums text-[#10B981] leading-none">{topMetrics.activeEngineers > 0 ? Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100) : 0}%</div>
                  </div>
                  <div onClick={() => navigate('/attendance?tab=leave')} className="h-[74px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#F59E0B] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">DỰ ÁN ĐANG LÀM</div>
                    <div className="text-2xl font-bold tabular-nums text-[#F59E0B] leading-none">{topMetrics.activeProjects}</div>
                  </div>
                  <div onClick={() => navigate('/attendance?tab=adjustment')} className="h-[74px] p-3 border-l-2 border-l-[#8B5CF6] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">NHÂN SỰ TỔNG</div>
                    <div className="text-2xl font-bold tabular-nums text-[#8B5CF6] leading-none">{topMetrics.activeEngineers}</div>
                  </div>
                </>
              )}

              {mobileKpiTab === 'documents' && (
                <>
                  <div onClick={() => navigate('/document-tracking')} className="h-[74px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#9333EA] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">HỒ SƠ DỰ ÁN</div>
                    <div className="text-2xl font-bold tabular-nums text-[#9333EA] leading-none">{topMetrics.totalDocs}</div>
                  </div>
                  <div onClick={() => navigate('/activity-log')} className="h-[74px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#059669] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">NHẬT KÝ HIỆN TRƯỜNG</div>
                    <div className="text-2xl font-bold tabular-nums text-[#059669] leading-none">{fieldLogs?.length || 0}</div>
                  </div>
                  <div onClick={() => navigate('/material-tracking')} className="h-[74px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#0D9488] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">MÃ KHO VẬT TƯ</div>
                    <div className="text-2xl font-bold tabular-nums text-[#0D9488] leading-none">{materials?.length || 0}</div>
                  </div>
                  <div onClick={() => navigate('/projects')} className="h-[74px] p-3 border-l-2 border-l-[#2563EB] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">DỰ ÁN ĐANG THI CÔNG</div>
                    <div className="text-2xl font-bold tabular-nums text-[#2563EB] leading-none">{topMetrics.activeProjects}</div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* SECTION SEPARATOR */}
          <div className="h-2 bg-[#F1F5F9] w-full" />

          {/* BLOCK 3: "VIỆC CỦA TÔI HÔM NAY" */}
          <div>
            <div className="h-8 px-4 flex items-center justify-between border-b border-[#E2E8F0]">
              <span className="text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">VIỆC CỦA TÔI HÔM NAY</span>
              <span className="w-4 h-4 rounded-full bg-[#EF4444] text-white text-[10px] font-bold flex items-center justify-center">
                {myTasksToday.length}
              </span>
            </div>

            {myTasksToday.length === 0 ? (
              <div className="py-6 px-4 text-center text-[12px] text-[#64748B] font-medium border-b border-[#E2E8F0]">
                Không có công việc tồn đọng hôm nay.
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0] border-b border-[#E2E8F0]">
                {myTasksToday.slice(0, 5).map((t) => (
                  <div
                    key={t.id}
                    onClick={() => navigate(`/my-tasks?taskId=${encodeURIComponent(t.id)}`)}
                    className="h-[56px] px-4 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] tabular-nums">
                        <span className="font-bold text-[#2563EB]">{t.projectCode || 'PROJ'}</span>
                        <span>•</span>
                        <span className="truncate">
                          {String(t.assignedEngineerName || '')
                            .split(',')
                            .map((s) => s.split('|')[0].trim())
                            .filter((s) => s && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s))
                            .join(', ') || 'Chưa giao'}
                        </span>
                      </div>
                      <div className="text-[13px] font-bold text-[#1E293B] truncate leading-tight mt-0.5">{t.name}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-[4px] text-[10.5px] font-bold border shrink-0 ${
                      t.status === 'Hoàn thành'
                        ? 'bg-[#ECFDF5] text-[#10B981] border-[#A7F3D0]'
                        : 'bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]'
                    }`}>
                      {t.status || 'Đang làm'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="p-3 px-4 border-b border-[#E2E8F0]">
              <button
                onClick={() => navigate('/my-tasks')}
                className="text-[13px] font-bold text-[#2563EB] hover:underline cursor-pointer"
              >
                Xem thêm {myTasksToday.length} việc →
              </button>
            </div>
          </div>

          {/* SECTION SEPARATOR */}
          <div className="h-2 bg-[#F1F5F9] w-full" />

          {/* BLOCK 4: "TIẾN ĐỘ DỰ ÁN" */}
          <div>
            <div className="h-8 px-4 flex items-center border-b border-[#E2E8F0]">
              <span className="text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">TIẾN ĐỘ DỰ ÁN</span>
            </div>

            <div className="divide-y divide-[#E2E8F0] border-b border-[#E2E8F0]">
              {displayEnhancedProjects.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  onClick={() => navigate(`/projects/${encodeURIComponent(p.code || p.id)}`)}
                  className="h-[56px] px-4 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${
                      p.progress === 100 ? 'bg-[#10B981]' : p.progress > 0 ? 'bg-[#2563EB]' : 'bg-[#EF4444]'
                    }`} />
                    <span className="text-[13px] font-bold text-[#1E293B] truncate">{p.name}</span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="w-[60px] h-[4px] bg-[#E2E8F0] rounded-full overflow-hidden">
                      <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${p.progress}%` }} />
                    </div>
                    <span className="text-[12px] font-bold tabular-nums text-[#1E293B] w-9 text-right">{p.progress}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* SECTION SEPARATOR */}
          <div className="h-2 bg-[#F1F5F9] w-full" />

          {/* BLOCK 5: "HOẠT ĐỘNG GẦN ĐÂY" */}
          <div>
            <div className="h-8 px-4 flex items-center justify-between border-b border-[#E2E8F0]">
              <span className="text-[11px] font-extrabold text-[#64748B] uppercase tracking-wider">HOẠT ĐỘNG GẦN ĐÂY</span>
            </div>

            <div className="divide-y divide-[#E2E8F0] border-b border-[#E2E8F0]">
              {fieldLogs.slice(0, 5).map((log, lIdx) => (
                <div key={log.id || lIdx} className="h-[48px] px-4 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="w-7 h-7 rounded-[4px] bg-[#F1F5F9] text-[#1E293B] font-bold text-[11px] flex items-center justify-center shrink-0 uppercase border border-[#CBD5E1]">
                      {log.authorName ? log.authorName.charAt(0) : 'K'}
                    </div>
                    <div className="text-[12.5px] font-medium text-[#1E293B] truncate">
                      <b className="font-bold">{log.authorName || 'Kỹ sư'}</b>: {log.workDone || log.note || 'Cập nhật nhật ký công trình'}
                    </div>
                  </div>
                  <span className="text-[11px] tabular-nums text-[#64748B] shrink-0">{log.date || 'Gần đây'}</span>
                </div>
              ))}
            </div>

            <div className="p-3 px-4">
              <button
                onClick={() => navigate('/activity-log')}
                className="text-[13px] font-bold text-[#2563EB] hover:underline cursor-pointer"
              >
                Xem nhật ký →
              </button>
            </div>
          </div>

        </div>

        {/* TOP SUMMARY KPI CARDS (Desktop Only) */}
        <div className="hidden md:grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-0 w-full min-w-0">
          
          {/* Card 1: Tổng dự án */}
          <div onClick={() => navigate('/projects')} className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="material-symbols-outlined text-base text-slate-400 group-hover:text-slate-700 shrink-0">folder</span>
              <h3 className="text-xs font-semibold text-slate-600 truncate">Tổng dự án</h3>
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums truncate">{topMetrics.totalProjects}</div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              <span className="text-slate-800 font-semibold">{topMetrics.activeProjects}</span> đang làm, <span className="text-emerald-700 font-semibold">{topMetrics.completedProjects}</span> hoàn thành
            </div>
          </div>

          {/* Card 2: Doanh thu & Hợp đồng */}
          <div
            onClick={() => {
              setShowProfitTable(true);
              setTimeout(() => {
                document.getElementById('profit-summary-table')?.scrollIntoView({ behavior: 'smooth' });
              }, 30);
            }}
            className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 cursor-pointer flex flex-col justify-between min-w-0 group"
          >
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="material-symbols-outlined text-base text-slate-400 group-hover:text-slate-700 shrink-0">contract</span>
              <h3 className="text-xs font-semibold text-slate-600 truncate">Tổng doanh thu</h3>
            </div>
            <div className="text-base sm:text-lg font-bold text-slate-900 tabular-nums truncate" title={formatCurrency(financialOverview.totalApprovedRev)}>
              {formatCurrency(financialOverview.totalApprovedRev)}
            </div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              Nghiệm thu: <span className="text-blue-700 font-semibold">{formatCurrency(financialOverview.totalAcceptedRev)}</span>
            </div>
          </div>

          {/* Card 3: Lợi nhuận P&L tạm tính */}
          <div
            onClick={() => {
              setShowProfitTable(true);
              setTimeout(() => {
                document.getElementById('profit-summary-table')?.scrollIntoView({ behavior: 'smooth' });
              }, 30);
            }}
            className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 cursor-pointer flex flex-col justify-between min-w-0 group"
          >
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="material-symbols-outlined text-base text-slate-400 group-hover:text-slate-700 shrink-0">trending_up</span>
              <h3 className="text-xs font-semibold text-slate-600 leading-tight truncate">Lợi nhuận tạm tính</h3>
            </div>
            <div className={`text-sm sm:text-base font-bold tabular-nums break-words ${financialOverview.totalEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`} title={formatCurrency(financialOverview.totalEstimatedProfit)}>
              {formatCurrency(financialOverview.totalEstimatedProfit)}
            </div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              Biên lãi: <span className="font-semibold text-slate-800">{financialOverview.profitMargin}%</span> · Phải thu: {formatCurrency(financialOverview.totalReceivables)}
            </div>
          </div>

          {/* Card 4: Đã chi thực tế & Tồn quỹ */}
          <div 
            onClick={() => {
              const el = document.getElementById('personnel-cost-summary');
              if (el) {
                el.scrollIntoView({ behavior: 'smooth' });
              }
            }} 
            className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 cursor-pointer flex flex-col justify-between min-w-0 group"
          >
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="material-symbols-outlined text-base text-slate-400 group-hover:text-slate-700 shrink-0">account_balance_wallet</span>
              <h3 className="text-xs font-semibold text-slate-600 truncate">Đã chi / Tồn quỹ</h3>
            </div>
            <div className="text-base sm:text-lg font-bold text-slate-900 tabular-nums truncate" title={formatCurrency(topMetrics.totalExpenseSpent)}>
              {formatCurrency(topMetrics.totalExpenseSpent)}
            </div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate" title={`Tồn quỹ: ${formatCurrency(topMetrics.totalExpenseBalance)}`}>
              Tồn: <span className={`font-semibold ${topMetrics.totalExpenseBalance >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatCurrency(topMetrics.totalExpenseBalance)}</span>
            </div>
          </div>

          {/* Card 5: Chấm công hôm nay */}
          <div onClick={() => navigate('/attendance')} className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="material-symbols-outlined text-base text-slate-400 group-hover:text-slate-700 shrink-0">how_to_reg</span>
              <h3 className="text-xs font-semibold text-slate-600 truncate">Chấm công hôm nay</h3>
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums truncate">
              {topMetrics.attendanceTodayCount} <span className="text-xs font-medium text-slate-500">/ {topMetrics.activeEngineers}</span>
            </div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              <span className="text-slate-800 font-semibold">
                {topMetrics.activeEngineers > 0 ? Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100) : 0}%
              </span> nhân sự đã điểm danh
            </div>
          </div>

          {/* Card 6: Hồ sơ dự án */}
          <div onClick={() => navigate('/document-tracking')} className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="material-symbols-outlined text-base text-slate-400 group-hover:text-slate-700 shrink-0">description</span>
              <h3 className="text-xs font-semibold text-slate-600 truncate">Hồ sơ pháp lý</h3>
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums truncate">{topMetrics.totalDocs}</div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              <span className="text-emerald-700 font-semibold">{topMetrics.completedDocs}</span> đã hoàn thành/gửi
            </div>
          </div>

          {/* Card 7: Kho & Vật tư */}
          <div onClick={() => navigate('/materials')} className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="material-symbols-outlined text-base text-slate-400 group-hover:text-slate-700 shrink-0">inventory_2</span>
              <h3 className="text-xs font-semibold text-slate-600 truncate">Kho & Vật tư</h3>
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums truncate">{materials.length}</div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              <span className="text-slate-800 font-semibold">{purchasingPlans.length}</span> đơn thu mua
            </div>
          </div>

          {/* Card 8: Nhân sự */}
          <div 
            onClick={() => navigate('/personnel')} 
            className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 flex flex-col justify-between min-w-0 group cursor-pointer"
          >
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="material-symbols-outlined text-base text-slate-400 group-hover:text-slate-700 shrink-0">groups</span>
              <h3 className="text-xs font-semibold text-slate-600 truncate">Nhân sự</h3>
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums truncate">{engineers.length}</div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              <span className="text-slate-800 font-semibold">{topMetrics.activeEngineers}</span> đang hoạt động
            </div>
          </div>
        </div>

        {displayEnhancedProjects.length === 0 ? (
          <div className="text-center py-16 bg-white border-b border-slate-200">
            <span className="material-symbols-outlined text-5xl text-slate-300">folder_open</span>
            <h3 className="mt-3 font-bold text-slate-700">Chưa có dự án nào</h3>
          </div>
        ) : (
          <div className="space-y-0 pb-6 w-full min-w-0">

            {/* CẢNH BÁO RỦI RO CẦN XỬ LÝ (Tối đa 10 dòng, tải ngay ở Ưu tiên 1) */}
            {(overviewLoading || overviewError || (overviewData?.riskAlerts && overviewData.riskAlerts.length > 0)) && (
              <div className="bg-white border-b border-slate-200">
                <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
                  <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                    Cảnh báo rủi ro cần xử lý ({overviewData?.riskAlerts?.length || 0}/10)
                  </h2>
                  {overviewLoading && (
                    <span className="text-[11px] text-slate-400">Đang cập nhật...</span>
                  )}
                </div>
                {overviewError ? (
                  <div className="px-3 py-3 text-xs text-rose-600">{overviewError}</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                        <tr>
                          <th className="py-1.5 px-3">Loại</th>
                          <th className="py-1.5 px-3">Nội dung / Đối tượng</th>
                          <th className="py-1.5 px-3">Dự án</th>
                          <th className="py-1.5 px-3">Ngày hạn</th>
                          <th className="py-1.5 px-3">Cảnh báo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(overviewData?.riskAlerts || []).slice(0, 10).map((alert) => (
                          <tr
                            key={`${alert.kind}-${alert.id}`}
                            onClick={() => {
                              if (alert.kind === 'TASK') navigate('/tasks-overview');
                              else if (alert.kind === 'DOC') navigate('/document-tracking');
                              else navigate('/materials?tab=overview');
                            }}
                            className="hover:bg-slate-50 cursor-pointer"
                          >
                            <td className="py-1.5 px-3 font-semibold text-[#002060] whitespace-nowrap">
                              {alert.kind === 'TASK' ? 'Công việc' : alert.kind === 'DOC' ? 'Hồ sơ' : 'Kho vật tư'}
                            </td>
                            <td className="py-1.5 px-3 font-medium text-slate-800 max-w-[260px] truncate">{alert.title}</td>
                            <td className="py-1.5 px-3 text-slate-600 max-w-[180px] truncate">{alert.project || '-'}</td>
                            <td className="py-1.5 px-3 tabular-nums text-rose-600 whitespace-nowrap">{alert.ref_date || '-'}</td>
                            <td className="py-1.5 px-3 text-rose-700 font-medium whitespace-nowrap">{alert.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ======================================================== */}
            {/* KHU BIỂU ĐỒ ĐIỀU HÀNH (Lazy load khi vào viewport) */}
            {/* ======================================================== */}
            <div ref={chartsSectionRef}>
              <ExecutiveChartsSection
                projects={displayEnhancedProjects}
                tasks={tasks}
                issues={issues}
                expenses={expenses}
                laborPayrolls={laborPayrolls}
                purchasingPlans={purchasingPlans}
                targetCodes={targetCodes}
                isLoading={chartsLoading}
                loadError={chartsError}
                formatCurrency={formatCurrency}
              />
            </div>

            {/* BẢNG TỔNG HỢP DOANH THU & LỢI NHUẬN THEO DỰ ÁN (Lazy load khi vào viewport) */}
            <div ref={tablesSectionRef} id="profit-summary-table" className="bg-white border-b border-slate-200 rounded-none p-0 space-y-0">
              {tablesLoading && (
                <div className="px-3 py-2 flex items-center gap-2 text-xs text-slate-500 border-b border-slate-100">
                  <span className="w-3.5 h-3.5 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
                  <span>Đang tải dữ liệu bảng tổng hợp...</span>
                </div>
              )}
              <div
                onClick={() => setShowProfitTable(v => !v)}
                className="flex items-center justify-between border-b border-slate-100 px-3 py-2 cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-slate-500 text-lg">
                    {showProfitTable ? 'keyboard_arrow_down' : 'keyboard_arrow_right'}
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-50 text-blue-700">
                    <span className="material-symbols-outlined text-base">table_chart</span>
                  </span>
                  <h2 className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                    Bảng Tổng Hợp Doanh Thu & Lợi Nhuận Theo Dự Án
                  </h2>
                </div>
                <span className="text-xs text-slate-500 font-semibold">
                  {projectPnLData.length} dự án có phát sinh
                </span>
              </div>
              {showProfitTable && (
                <>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3 text-center w-10">STT</th>
                        <th className="py-2 px-3">Dự án</th>
                        <th className="py-2 px-3 text-right">Doanh thu (VNĐ)</th>
                        <th className="py-2 px-3 text-right">Giá vốn / Chi phí (VNĐ)</th>
                        <th className="py-2 px-3 text-right">Lợi nhuận tạm tính (VNĐ)</th>
                        <th className="py-2 px-3 text-right">Biên lãi (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {projectPnLData.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-400">Chưa có dữ liệu doanh thu / chi phí</td>
                        </tr>
                      ) : (
                        pnlPagination.displayedItems.map((row: any, idx: number) => {
                          const rowNumber = pnlPagination.mode === 'pagination'
                            ? (pnlPagination.page - 1) * pnlPagination.pageSize + idx + 1
                            : idx + 1;
                          const rev = Number(row['Doanh thu'] || 0);
                          const cost = Number(row['Giá vốn thực tế'] || 0);
                          const profit = rev - cost;
                          const margin = rev > 0 ? Math.round((profit / rev) * 100) : 0;
                          return (
                            <tr key={row.name || idx} className="hover:bg-slate-50/80">
                              <td className="py-2 px-3 text-center text-slate-400 tabular-nums">{rowNumber}</td>
                              <td className="py-2 px-3 font-bold text-slate-800">{row.fullName || row.name}</td>
                              <td className="py-2 px-3 text-right tabular-nums text-blue-700 font-semibold">{formatCurrency(rev)}</td>
                              <td className="py-2 px-3 text-right tabular-nums text-rose-600 font-semibold">{formatCurrency(cost)}</td>
                              <td className={`py-2 px-3 text-right tabular-nums font-bold ${profit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                {formatCurrency(profit)}
                              </td>
                              <td className={`py-2 px-3 text-right tabular-nums font-bold ${margin >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                {margin}%
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter pagination={pnlPagination} unitLabel="dự án" />
                </>
              )}
            </div>

            {/* BẢNG DASHBOARD THEO DÕI TỒN QUỸ & CHI PHÍ THEO NHÂN SỰ */}
            <div id="personnel-cost-summary">
              <PersonnelCostSummaryCard
                expenses={expenses}
                projects={projects}
                selectedProjectCodes={selectedProjects.length > 0 ? selectedProjects : undefined}
              />
            </div>

            {/* Thanh đo hiệu năng tải trang gọn */}
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
              <span>
                Hiệu năng Tổng quan: KPI {dashboardPerf.overviewMs ?? '-'}ms · Biểu đồ {dashboardPerf.chartsMs ?? '-'}ms · Bảng {dashboardPerf.tablesMs ?? '-'}ms
              </span>
              <span data-perf-tick={perfTick}>
                Request: {dashboardPerf.requestCount} · Nguồn: {dashboardPerf.cacheHit ? 'Cache + Nền' : 'Server'}
                {dashboardPerf.lastUpdatedAt ? ` · Cập nhật ${dashboardPerf.lastUpdatedAt}` : ''}
              </span>
            </div>

          </div>
        )}

      </div>
    </div>
  );
};
