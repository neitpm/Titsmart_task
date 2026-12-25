import React, { useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { supabase, isCloudSupabase } from '../lib/supabase';
import { useAuthStore } from '../services/authStore';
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
  const fetchAccounting = useRealtimeStore(s => s.fetchAccounting);
  const fetchMaterials = useRealtimeStore(s => s.fetchMaterials);
  const fetchProjects = useRealtimeStore(s => s.fetchProjects);
  const fetchTasks = useRealtimeStore(s => s.fetchTasks);
  const fetchEngineers = useRealtimeStore(s => s.fetchEngineers);
  const fetchIssues = useRealtimeStore(s => s.fetchIssues);
  const fetchFieldLogs = useRealtimeStore(s => s.fetchFieldLogs);

  const user = useAuthStore(s => s.user);
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [projectSearchQuery, setProjectSearchQuery] = useState('');
  const [isMobileProjectSheetOpen, setIsMobileProjectSheetOpen] = useState(false);
  const [mobileProjectSearch, setMobileProjectSearch] = useState('');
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
  const [alertFilter, setAlertFilter] = useState<'ALL' | 'TASK' | 'DOC' | 'MATERIAL'>('ALL');
  const [pnlFilter, setPnlFilter] = useState<'ALL' | 'HAS_REV' | 'NO_REV_SPENDING'>('ALL');
  const [pnlSort, setPnlSort] = useState<{ key: 'rev' | 'cost' | 'profit'; dir: 'desc' | 'asc' }>({ key: 'rev', dir: 'desc' });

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
      if (fieldLogs.length === 0) void fetchFieldLogs();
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
        status: progress >= 100 ? 'completed' : project.status,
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
          id: proj.id,
          code: proj.code,
          name: proj.name,
          fullName: proj.name,
          "Doanh thu": m.totalApprovedRevenue,
          "Đã thu": m.revenueCollected,
          "Giá vốn thực tế": m.totalActualCost,
          "Lợi nhuận": m.totalApprovedRevenue - m.totalActualCost
        };
      })
      .filter(d => d["Doanh thu"] > 0 || d["Giá vốn thực tế"] > 0);
  }, [displayEnhancedProjects, purchasingPlans, expenses, laborPayrolls, documentTracks, materialPlans]);

  const pnlSummary = useMemo(() => {
    const totalRev = projectPnLData.reduce((s, r) => s + Number(r['Doanh thu'] || 0), 0);
    const totalCost = projectPnLData.reduce((s, r) => s + Number(r['Giá vốn thực tế'] || 0), 0);
    const totalProfit = totalRev - totalCost;
    const margin = totalRev > 0 ? Math.round((totalProfit / totalRev) * 100) : 0;
    return { totalRev, totalCost, totalProfit, margin };
  }, [projectPnLData]);

  const filteredSortedPnLData = useMemo(() => {
    const filtered = projectPnLData.filter((r) => {
      const rev = Number(r['Doanh thu'] || 0);
      const cost = Number(r['Giá vốn thực tế'] || 0);
      if (pnlFilter === 'HAS_REV') return rev > 0;
      if (pnlFilter === 'NO_REV_SPENDING') return rev === 0 && cost > 0;
      return true;
    });
    return [...filtered].sort((a, b) => {
      const keyMap = {
        rev: 'Doanh thu',
        cost: 'Giá vốn thực tế',
        profit: 'Lợi nhuận',
      } as const;
      const k = keyMap[pnlSort.key];
      const va = Number(a[k] || 0);
      const vb = Number(b[k] || 0);
      return pnlSort.dir === 'desc' ? vb - va : va - vb;
    });
  }, [projectPnLData, pnlFilter, pnlSort]);

  const pnlPagination = useTableDisplay(filteredSortedPnLData, `${selectedProjects.join(',')}-${pnlFilter}-${pnlSort.key}-${pnlSort.dir}`, 'dashboard-pnl');

  return (
    <div className="flex flex-col flex-1 h-full w-full min-w-0 max-w-full bg-slate-50 overflow-hidden text-slate-800">
      
      {/* HEADER BAR */}
      <section className="sticky top-0 z-40 border-b border-slate-200 bg-white shadow-sm px-3 md:pr-20 h-12 flex flex-row items-center justify-between gap-2 md:gap-4 shrink-0 relative no-drag-region electron-no-drag" style={{ WebkitAppRegion: 'no-drag' } as any}>
        <div className="flex items-center gap-1.5 shrink-0">
          <MobileMenuTrigger />
          <h1 className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 font-['Inter'] whitespace-nowrap shrink-0">Tổng quan chung</h1>
        </div>
        
        <div className="hidden md:block relative z-50 no-drag-region electron-no-drag w-auto ml-auto" ref={filterRef} style={{ WebkitAppRegion: 'no-drag' } as any}>
            <button 
              onClick={() => setIsFilterOpen(!isFilterOpen)} 
              style={{ WebkitAppRegion: 'no-drag' } as any}
              className="flex items-center justify-between w-72 h-[34px] px-3 bg-white border border-slate-200 rounded-lg shadow-xs text-xs font-bold text-slate-700 hover:bg-slate-50 hover:border-slate-300 focus:outline-none focus:ring-1 focus:ring-primary/20 transition-all cursor-pointer select-none no-drag-region electron-no-drag"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[18px] text-slate-400 shrink-0">filter_list</span>
                <span className="truncate">{selectedProjects.length === 0 ? 'So sánh tất cả dự án' : `Đang so sánh ${selectedProjects.length} dự án`}</span>
              </div>
              <span className="material-symbols-outlined text-[20px] text-slate-400 shrink-0">{isFilterOpen ? 'expand_less' : 'expand_more'}</span>
            </button>
            
            {isFilterOpen && (
              <div className="absolute top-full right-0 mt-1.5 w-80 max-w-[calc(100vw-24px)] bg-white border border-slate-200 shadow-xl rounded-lg z-50 overflow-hidden flex flex-col">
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

        {/* MOBILE DASHBOARD SCREEN (Master Spec Redesign) */}
        <div className="md:hidden w-full overflow-x-hidden bg-white text-[#1E293B] font-sans pb-[calc(7rem+env(safe-area-inset-bottom,0px))] divide-y divide-slate-200">

          {/* BLOCK 1: FILTER PILL & BOTTOM SHEET */}
          <div className="bg-white">
            <button
              type="button"
              onClick={() => setIsMobileProjectSheetOpen(true)}
              className="w-full border-b border-slate-200 px-3 py-2.5 flex items-center justify-between cursor-pointer active:bg-slate-50 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-slate-500 text-sm shrink-0">layers</span>
                <span className="text-xs font-bold text-slate-800 truncate">
                  {selectedProjects.length === 0
                    ? `Toàn bộ dự án (${enhancedProjects.length})`
                    : selectedProjects.length === 1
                      ? (enhancedProjects.find(p => p.code === selectedProjects[0])?.name || selectedProjects[0])
                      : `Đang so sánh ${selectedProjects.length} dự án`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#002060] border border-blue-100">
                  {topMetrics.activeProjects} đang làm
                </span>
                <span className="material-symbols-outlined text-slate-400 text-base">expand_more</span>
              </div>
            </button>

            {/* Mobile Project Bottom Sheet Modal */}
            {isMobileProjectSheetOpen && (
              <div className="fixed inset-0 z-50 flex flex-col justify-end">
                <div
                  className="absolute inset-0 bg-slate-900/40 transition-opacity"
                  onClick={() => setIsMobileProjectSheetOpen(false)}
                />
                <div className="relative bg-white rounded-t-2xl max-h-[85vh] flex flex-col shadow-2xl z-10 animate-in slide-in-from-bottom duration-200">
                  <div className="p-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50 rounded-t-2xl">
                    <span className="font-bold text-xs text-slate-800 uppercase tracking-wider">Chọn dự án so sánh</span>
                    <button
                      type="button"
                      onClick={() => setSelectedProjects([])}
                      className="text-xs text-[#002060] hover:underline font-semibold cursor-pointer"
                    >
                      Bỏ chọn tất cả
                    </button>
                  </div>

                  <div className="p-2.5 border-b border-slate-200 bg-white">
                    <div className="relative">
                      <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm">search</span>
                      <input
                        type="text"
                        placeholder="Tìm kiếm dự án theo tên hoặc mã..."
                        value={mobileProjectSearch}
                        onChange={(e) => setMobileProjectSearch(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:border-[#002060]"
                      />
                    </div>
                  </div>

                  <div className="max-h-72 overflow-y-auto p-2 divide-y divide-slate-100">
                    {enhancedProjects.filter(p => p.name.toLowerCase().includes(mobileProjectSearch.toLowerCase()) || p.code.toLowerCase().includes(mobileProjectSearch.toLowerCase())).length === 0 ? (
                      <div className="p-4 text-center text-slate-400 text-xs">Không tìm thấy dự án</div>
                    ) : (
                      enhancedProjects.filter(p => p.name.toLowerCase().includes(mobileProjectSearch.toLowerCase()) || p.code.toLowerCase().includes(mobileProjectSearch.toLowerCase())).map(proj => (
                        <label key={proj.code} className="flex items-center gap-3 p-2.5 hover:bg-slate-50 rounded-lg cursor-pointer">
                          <input
                            type="checkbox"
                            className="w-4 h-4 rounded border-slate-300 accent-[#002060] cursor-pointer"
                            checked={selectedProjects.includes(proj.code)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedProjects([...selectedProjects, proj.code]);
                              } else {
                                setSelectedProjects(selectedProjects.filter(c => c !== proj.code));
                              }
                            }}
                          />
                          <div className="min-w-0 flex-1 text-xs">
                            <span className="font-bold text-slate-800 truncate block">{proj.name}</span>
                            <span className="text-[10px] text-slate-400 font-mono">Mã: {proj.code}</span>
                          </div>
                        </label>
                      ))
                    )}
                  </div>

                  <div className="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsMobileProjectSheetOpen(false)}
                      className="w-full py-2 bg-[#002060] text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer active:opacity-90"
                    >
                      Áp dụng ({selectedProjects.length === 0 ? 'Tất cả' : selectedProjects.length})
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* BLOCK 2: SEGMENTED PILL TABS & KPI CARDS GRID */}
          <div className="space-y-3">
            {/* 5-Tab Grid 5 Columns (NO HORIZONTAL SCROLL) */}
            <div className="grid grid-cols-5 border-b border-slate-200 bg-white select-none">
              {[
                { key: 'overview', label: 'Tổng quan', icon: 'analytics' },
                { key: 'tasks', label: 'Công việc', icon: 'fact_check' },
                { key: 'finance', label: 'Chi phí', icon: 'account_balance_wallet' },
                { key: 'attendance', label: 'Công lương', icon: 'fingerprint' },
                { key: 'documents', label: 'Hồ sơ', icon: 'file_present' },
              ].map((mTab) => (
                <button
                  key={mTab.key}
                  type="button"
                  onClick={() => setMobileKpiTab(mTab.key as any)}
                  className={`flex flex-col items-center justify-center py-2 px-1 gap-0.5 text-[10.5px] leading-tight text-center border-b-2 transition-colors cursor-pointer ${
                    mobileKpiTab === mTab.key
                      ? 'border-[#002060] text-[#002060] font-bold bg-blue-50/30'
                      : 'border-transparent text-slate-500 font-semibold hover:text-slate-800'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px] shrink-0">{mTab.icon}</span>
                  <span className="truncate w-full">{mTab.label}</span>
                </button>
              ))}
            </div>

            {/* KPI Cards Content */}
            {mobileKpiTab === 'overview' && (
              <div className="grid grid-cols-2 gap-2.5">
                {/* 1. Tổng dự án */}
                <div onClick={() => navigate('/projects')} className="bg-white border border-slate-200 border-l-3 border-l-[#2563EB] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Tổng dự án</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">{topMetrics.totalProjects}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-slate-800 font-bold">{topMetrics.activeProjects}</span> đang làm • <span className="text-emerald-700 font-bold">{topMetrics.completedProjects}</span> xong
                  </div>
                </div>

                {/* 2. Tổng doanh thu */}
                <div onClick={() => navigate('/cost-plan')} className="bg-white border border-slate-200 border-l-3 border-l-[#6366F1] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Tổng doanh thu</div>
                  <div className="text-base font-extrabold tabular-nums text-slate-900 leading-none truncate">{formatMoneyMobile(financialOverview.totalApprovedRev)}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    Nghiệm thu: <span className="text-blue-700 font-bold">{formatMoneyMobile(financialOverview.totalAcceptedRev)}</span>
                  </div>
                </div>

                {/* 3. Lợi nhuận tạm tính */}
                <div onClick={() => navigate('/cost-plan')} className="bg-white border border-slate-200 border-l-3 border-l-[#10B981] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Lợi nhuận tạm tính</div>
                  <div className={`text-base font-extrabold tabular-nums leading-none truncate ${financialOverview.totalEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatMoneyMobile(financialOverview.totalEstimatedProfit)}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    Biên lãi: <span className="font-bold text-slate-800">{financialOverview.profitMargin}%</span>
                  </div>
                </div>

                {/* 4. Đã chi / Tồn quỹ */}
                <div onClick={() => navigate('/cost-plan?tab=EXPENSE')} className="bg-white border border-slate-200 border-l-3 border-l-[#F59E0B] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Đã chi / Tồn quỹ</div>
                  <div className="text-base font-extrabold tabular-nums text-slate-900 leading-none truncate">{formatMoneyMobile(topMetrics.totalExpenseSpent)}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    Tồn: <span className={`font-bold ${topMetrics.totalExpenseBalance >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatMoneyMobile(topMetrics.totalExpenseBalance)}</span>
                  </div>
                </div>

                {/* 5. Chấm công hôm nay */}
                <div onClick={() => navigate('/attendance')} className="bg-white border border-slate-200 border-l-3 border-l-[#0EA5E9] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Chấm công hôm nay</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">
                    {topMetrics.attendanceTodayCount} <span className="text-xs font-semibold text-slate-400">/ {topMetrics.activeEngineers}</span>
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-slate-800 font-bold">{topMetrics.activeEngineers > 0 ? Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100) : 0}%</span> điểm danh
                  </div>
                </div>

                {/* 6. Hồ sơ pháp lý */}
                <div onClick={() => navigate('/document-tracking')} className="bg-white border border-slate-200 border-l-3 border-l-[#F43F5E] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Hồ sơ pháp lý</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">{topMetrics.totalDocs}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-emerald-700 font-bold">{topMetrics.completedDocs}</span> đã hoàn thành
                  </div>
                </div>

                {/* 7. Kho & Vật tư */}
                <div onClick={() => navigate('/materials')} className="bg-white border border-slate-200 border-l-3 border-l-[#8B5CF6] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Kho & Vật tư</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">{materials.length}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-slate-800 font-bold">{purchasingPlans.length}</span> đơn thu mua
                  </div>
                </div>

                {/* 8. Nhân sự */}
                <div onClick={() => navigate('/personnel')} className="bg-white border border-slate-200 border-l-3 border-l-[#14B8A6] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Nhân sự</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">{engineers.length}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-slate-800 font-bold">{topMetrics.activeEngineers}</span> đang hoạt động
                  </div>
                </div>
              </div>
            )}

            {mobileKpiTab === 'tasks' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div onClick={() => navigate('/my-tasks')} className="bg-white border border-slate-200 border-l-3 border-l-[#2563EB] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">TỔNG VIỆC</div>
                  <div className="text-2xl font-extrabold tabular-nums text-slate-900 leading-none">{myTaskStats.total}</div>
                </div>
                <div onClick={() => navigate('/my-tasks?tab=in_progress')} className="bg-white border border-slate-200 border-l-3 border-l-[#002060] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">ĐANG LÀM</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#002060] leading-none">{myTaskStats.inProgress}</div>
                </div>
                <div onClick={() => navigate('/my-tasks?tab=completed')} className="bg-white border border-slate-200 border-l-3 border-l-[#059669] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">HOÀN THÀNH</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#059669] leading-none">{myTaskStats.completed}</div>
                </div>
                <div onClick={() => navigate('/my-tasks?tab=overdue')} className="bg-white border border-slate-200 border-l-3 border-l-[#DC2626] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">TRỄ HẠN</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#DC2626] leading-none">{myTaskStats.overdue}</div>
                </div>
              </div>
            )}

            {mobileKpiTab === 'finance' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div onClick={() => navigate('/cost-plan?tab=EXPENSE')} className="bg-white border border-slate-200 border-l-3 border-l-[#10B981] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">ĐÃ CHI TIÊU</div>
                  <div className="text-base font-extrabold tabular-nums text-slate-900 leading-none truncate">{formatMoneyMobile(financialOverview.totalActualCosts || topMetrics.totalExpenseSpent)}</div>
                </div>
                <div onClick={() => navigate('/cost-plan?tab=FINANCE')} className="bg-white border border-slate-200 border-l-3 border-l-[#002060] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">QUỸ DỰ KIẾN</div>
                  <div className="text-base font-extrabold tabular-nums text-[#002060] leading-none truncate">{formatMoneyMobile(financialOverview.totalApprovedRev || topMetrics.totalExpenseFund)}</div>
                </div>
                <div onClick={() => navigate('/cost-plan?tab=PROFIT')} className="bg-white border border-slate-200 border-l-3 border-l-[#059669] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">LN DỰ KIẾN</div>
                  <div className="text-base font-extrabold tabular-nums text-[#059669] leading-none truncate">{formatMoneyMobile(financialOverview.totalEstimatedProfit)}</div>
                </div>
                <div onClick={() => navigate('/cost-plan?tab=PAYMENT_REQUEST')} className="bg-white border border-slate-200 border-l-3 border-l-[#D97706] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">THỰC THU QUỸ</div>
                  <div className="text-base font-extrabold tabular-nums text-[#D97706] leading-none truncate">{formatMoneyMobile(financialOverview.totalCashInflow)}</div>
                </div>
              </div>
            )}

            {mobileKpiTab === 'attendance' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div onClick={() => navigate('/attendance?tab=attendance')} className="bg-white border border-slate-200 border-l-3 border-l-[#0284C7] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">ĐÃ ĐIỂM DANH</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#002060] leading-none">{topMetrics.attendanceTodayCount} <span className="text-xs font-semibold text-slate-400">/{topMetrics.activeEngineers}</span></div>
                </div>
                <div onClick={() => navigate('/attendance?tab=attendance')} className="bg-white border border-slate-200 border-l-3 border-l-[#059669] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">TỶ LỆ CÓ MẶT</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#059669] leading-none">{topMetrics.activeEngineers > 0 ? Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100) : 0}%</div>
                </div>
                <div onClick={() => navigate('/attendance?tab=leave')} className="bg-white border border-slate-200 border-l-3 border-l-[#D97706] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">DỰ ÁN ĐANG LÀM</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#D97706] leading-none">{topMetrics.activeProjects}</div>
                </div>
                <div onClick={() => navigate('/attendance?tab=adjustment')} className="bg-white border border-slate-200 border-l-3 border-l-[#8B5CF6] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">NHÂN SỰ TỔNG</div>
                  <div className="text-2xl font-extrabold tabular-nums text-slate-900 leading-none">{topMetrics.activeEngineers}</div>
                </div>
              </div>
            )}

            {mobileKpiTab === 'documents' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div onClick={() => navigate('/document-tracking')} className="bg-white border border-slate-200 border-l-3 border-l-[#F43F5E] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">HỒ SƠ DỰ ÁN</div>
                  <div className="text-2xl font-extrabold tabular-nums text-slate-900 leading-none">{topMetrics.totalDocs}</div>
                </div>
                <div onClick={() => navigate('/activity-log')} className="bg-white border border-slate-200 border-l-3 border-l-[#059669] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">NHẬT KÝ HIỆN TRƯỜNG</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#059669] leading-none">{fieldLogs?.length || 0}</div>
                </div>
                <div onClick={() => navigate('/material-tracking')} className="bg-white border border-slate-200 border-l-3 border-l-[#8B5CF6] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">MÃ KHO VẬT TƯ</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#002060] leading-none">{materials?.length || 0}</div>
                </div>
                <div onClick={() => navigate('/projects')} className="bg-white border border-slate-200 border-l-3 border-l-[#2563EB] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">DỰ ÁN ĐANG THI CÔNG</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#002060] leading-none">{topMetrics.activeProjects}</div>
                </div>
              </div>
            )}
          </div>

          {/* BLOCK 3: "VIỆC CỦA TÔI HÔM NAY" */}
          <div className="bg-white">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="border-l-3 border-[#002060] pl-2 text-xs font-extrabold uppercase text-slate-800">VIỆC CỦA TÔI HÔM NAY</span>
              <span className="w-4 h-4 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center">
                {myTasksToday.length}
              </span>
            </div>

            {myTasksToday.length === 0 ? (
              <div className="py-5 px-3 text-center text-xs font-medium text-slate-500">
                Hôm nay bạn không có việc tồn đọng.
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-200">
                  {myTasksToday.slice(0, 5).map((t) => (
                    <div
                      key={t.id}
                      onClick={() => navigate(`/my-tasks?taskId=${encodeURIComponent(t.id)}`)}
                      className="px-3 py-2.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer min-h-[44px]"
                    >
                      <div className="min-w-0 flex-1 pr-2">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                          <span className="font-bold text-[#002060]">{t.projectCode || 'PROJ'}</span>
                          <span>•</span>
                          <span className="truncate">
                            {String(t.assignedEngineerName || '')
                              .split(',')
                              .map((s) => s.split('|')[0].trim())
                              .filter((s) => s && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s))
                              .join(', ') || 'Chưa giao'}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-slate-900 truncate leading-snug mt-0.5">{t.name}</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                        t.status === 'Hoàn thành'
                          ? 'bg-emerald-50 text-[#059669] border-emerald-200'
                          : 'bg-blue-50 text-[#002060] border-blue-200'
                      }`}>
                        {t.status || 'Đang làm'}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="p-2.5 px-3 border-t border-slate-200 bg-slate-50/50">
                  <button
                    type="button"
                    onClick={() => navigate('/my-tasks')}
                    className="text-xs font-bold text-[#002060] hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <span>Xem tất cả ({myTasksToday.length} việc)</span>
                    <span className="material-symbols-outlined text-xs">arrow_forward</span>
                  </button>
                </div>
              </>
            )}
          </div>
          {/* BLOCK 4: "TIẾN ĐỘ DỰ ÁN" */}
          <div className="bg-white">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="border-l-3 border-[#002060] pl-2 text-xs font-extrabold uppercase text-slate-800">TIẾN ĐỘ DỰ ÁN</span>
            </div>

            <div className="divide-y divide-slate-200">
              {displayEnhancedProjects.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  onClick={() => navigate(`/projects/${encodeURIComponent(p.code || p.id)}`)}
                  className="px-3 py-2.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors cursor-pointer min-h-[44px]"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${
                      p.progress === 100 ? 'bg-[#059669]' : p.progress > 0 ? 'bg-[#002060]' : 'bg-[#DC2626]'
                    }`} />
                    <span className="text-xs font-bold text-slate-900 truncate">{p.name}</span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 pr-2">
                    <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                      <div className="h-full bg-[#002060] rounded-full transition-all" style={{ width: `${p.progress}%` }} />
                    </div>
                    <span className="text-xs font-bold tabular-nums text-slate-900 w-9 text-right">{p.progress}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* BLOCK 5: "HOẠT ĐỘNG GẦN ĐÂY" */}
          <div className="bg-white">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="border-l-3 border-[#002060] pl-2 text-xs font-extrabold uppercase text-slate-800">HOẠT ĐỘNG GẦN ĐÂY</span>
            </div>

            {fieldLogs.length === 0 ? (
              <div className="py-5 px-3 text-center text-xs font-medium text-slate-500">
                Chưa có nhật ký hoạt động gần đây.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {fieldLogs.slice(0, 5).map((log: any, lIdx) => (
                  <div key={log.id || lIdx} className="px-3 py-2.5 flex items-center justify-between gap-2 min-h-[44px]">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-6 h-6 rounded bg-slate-100 text-slate-700 font-bold text-[10px] flex items-center justify-center shrink-0 uppercase border border-slate-200">
                        {log.authorName ? log.authorName.charAt(0) : 'K'}
                      </div>
                      <div className="text-xs font-medium text-slate-800 truncate">
                        <b className="font-bold">{log.authorName || 'Kỹ sư'}</b>: {log.workDone || log.note || 'Cập nhật nhật ký công trình'}
                      </div>
                    </div>
                    <span className="text-[11px] tabular-nums text-slate-500 shrink-0">{log.date || 'Gần đây'}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="p-2.5 px-3 border-t border-slate-200 bg-slate-50/50">
              <button
                type="button"
                onClick={() => navigate('/activity-log')}
                className="text-xs font-bold text-[#002060] hover:underline cursor-pointer flex items-center gap-1"
              >
                <span>Xem nhật ký</span>
                <span className="material-symbols-outlined text-xs">arrow_forward</span>
              </button>
            </div>
          </div>

        </div>

        {/* TOP SUMMARY KPI CARDS (Desktop Only) */}
        <div className="hidden md:grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2 p-2.5 bg-slate-100/70 border-b border-slate-200 w-full min-w-0">
          
          {/* Card 1: Tổng dự án */}
          <div onClick={() => navigate('/projects')} className="bg-white rounded-lg p-2.5 border border-slate-200 border-t-2 border-t-[#002060] shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="w-6 h-6 rounded-md bg-blue-50 text-[#002060] flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[15px]">folder</span>
              </span>
              <h3 className="text-[11px] font-bold uppercase tracking-tight text-slate-700 truncate">Tổng dự án</h3>
            </div>
            <div className="text-base xl:text-lg font-extrabold text-[#002060] tabular-nums truncate">{topMetrics.totalProjects}</div>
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
            className="bg-white rounded-lg p-2.5 border border-slate-200 border-t-2 border-t-blue-600 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all duration-150 cursor-pointer flex flex-col justify-between min-w-0 group"
          >
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="w-6 h-6 rounded-md bg-sky-50 text-blue-700 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[15px]">contract</span>
              </span>
              <h3 className="text-[11px] font-bold uppercase tracking-tight text-slate-700 truncate">Tổng doanh thu</h3>
            </div>
            <div className="text-base xl:text-lg font-extrabold text-blue-700 tabular-nums truncate" title={formatCurrency(financialOverview.totalApprovedRev)}>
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
            className={`bg-white rounded-lg p-2.5 border border-slate-200 border-t-2 ${financialOverview.totalEstimatedProfit >= 0 ? 'border-t-emerald-600' : 'border-t-rose-600'} shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all duration-150 cursor-pointer flex flex-col justify-between min-w-0 group`}
          >
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${financialOverview.totalEstimatedProfit >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                <span className="material-symbols-outlined text-[15px]">trending_up</span>
              </span>
              <h3 className="text-[11px] font-bold uppercase tracking-tight text-slate-700 leading-tight truncate">Lợi nhuận tạm tính</h3>
            </div>
            <div className={`text-base xl:text-lg font-extrabold tabular-nums truncate ${financialOverview.totalEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`} title={formatCurrency(financialOverview.totalEstimatedProfit)}>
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
            className="bg-white rounded-lg p-2.5 border border-slate-200 border-t-2 border-t-amber-500 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all duration-150 cursor-pointer flex flex-col justify-between min-w-0 group"
          >
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="w-6 h-6 rounded-md bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[15px]">account_balance_wallet</span>
              </span>
              <h3 className="text-[11px] font-bold uppercase tracking-tight text-slate-700 truncate">Đã chi / Tồn quỹ</h3>
            </div>
            <div className="text-base xl:text-lg font-extrabold text-slate-900 tabular-nums truncate" title={formatCurrency(topMetrics.totalExpenseSpent)}>
              {formatCurrency(topMetrics.totalExpenseSpent)}
            </div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate" title={`Tồn quỹ: ${formatCurrency(topMetrics.totalExpenseBalance)}`}>
              Tồn: <span className={`font-semibold ${topMetrics.totalExpenseBalance >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatCurrency(topMetrics.totalExpenseBalance)}</span>
            </div>
          </div>

          {/* Card 5: Chấm công hôm nay */}
          <div onClick={() => navigate('/attendance')} className="bg-white rounded-lg p-2.5 border border-slate-200 border-t-2 border-t-indigo-600 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="w-6 h-6 rounded-md bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[15px]">how_to_reg</span>
              </span>
              <h3 className="text-[11px] font-bold uppercase tracking-tight text-slate-700 truncate">Chấm công hôm nay</h3>
            </div>
            <div className="text-base xl:text-lg font-extrabold text-indigo-700 tabular-nums truncate">
              {topMetrics.attendanceTodayCount} <span className="text-xs font-medium text-slate-500">/ {topMetrics.activeEngineers}</span>
            </div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              <span className="text-slate-800 font-semibold">
                {topMetrics.activeEngineers > 0 ? Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100) : 0}%
              </span> nhân sự đã điểm danh
            </div>
          </div>

          {/* Card 6: Hồ sơ dự án */}
          <div onClick={() => navigate('/document-tracking')} className="bg-white rounded-lg p-2.5 border border-slate-200 border-t-2 border-t-teal-600 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="w-6 h-6 rounded-md bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[15px]">description</span>
              </span>
              <h3 className="text-[11px] font-bold uppercase tracking-tight text-slate-700 truncate">Hồ sơ pháp lý</h3>
            </div>
            <div className="text-base xl:text-lg font-extrabold text-teal-700 tabular-nums truncate">{topMetrics.totalDocs}</div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              <span className="text-emerald-700 font-semibold">{topMetrics.completedDocs}</span> đã hoàn thành/gửi
            </div>
          </div>

          {/* Card 7: Kho & Vật tư */}
          <div onClick={() => navigate('/materials')} className="bg-white rounded-lg p-2.5 border border-slate-200 border-t-2 border-t-orange-500 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="w-6 h-6 rounded-md bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[15px]">inventory_2</span>
              </span>
              <h3 className="text-[11px] font-bold uppercase tracking-tight text-slate-700 truncate">Kho & Vật tư</h3>
            </div>
            <div className="text-base xl:text-lg font-extrabold text-slate-900 tabular-nums truncate">{materials.length}</div>
            <div className="mt-1 text-[11px] font-medium text-slate-500 truncate">
              <span className="text-slate-800 font-semibold">{purchasingPlans.length}</span> đơn thu mua
            </div>
          </div>

          {/* Card 8: Nhân sự */}
          <div 
            onClick={() => navigate('/personnel')} 
            className="bg-white rounded-lg p-2.5 border border-slate-200 border-t-2 border-t-cyan-600 shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all duration-150 flex flex-col justify-between min-w-0 group cursor-pointer"
          >
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="w-6 h-6 rounded-md bg-cyan-50 text-cyan-700 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[15px]">groups</span>
              </span>
              <h3 className="text-[11px] font-bold uppercase tracking-tight text-slate-700 truncate">Nhân sự</h3>
            </div>
            <div className="text-base xl:text-lg font-extrabold text-cyan-800 tabular-nums truncate">{engineers.length}</div>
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
          <div className="space-y-0 pb-24 w-full min-w-0">

            {/* CẢNH BÁO RỦI RO CẦN XỬ LÝ (Tối đa 10 dòng, tải ngay ở Ưu tiên 1) */}
            {(overviewLoading || overviewError || (overviewData?.riskAlerts && overviewData.riskAlerts.length > 0)) && (() => {
              const allAlerts = overviewData?.riskAlerts || [];
              const counts = {
                ALL: allAlerts.length,
                TASK: allAlerts.filter((a) => a.kind === 'TASK').length,
                DOC: allAlerts.filter((a) => a.kind === 'DOC').length,
                MATERIAL: allAlerts.filter((a) => a.kind !== 'TASK' && a.kind !== 'DOC').length,
              };
              const visibleAlerts = allAlerts
                .filter((a) => {
                  if (alertFilter === 'ALL') return true;
                  if (alertFilter === 'TASK') return a.kind === 'TASK';
                  if (alertFilter === 'DOC') return a.kind === 'DOC';
                  return a.kind !== 'TASK' && a.kind !== 'DOC';
                })
                .slice(0, 10);

              const getAlertMeta = (alert: any) => {
                const isTask = alert.kind === 'TASK';
                const isDoc = alert.kind === 'DOC';
                const typeLabel = isTask ? 'Công việc' : isDoc ? 'Hồ sơ' : 'Kho vật tư';
                const typeBadgeCls = isTask
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : isDoc
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200';

                let overdueDays = 0;
                if (alert.ref_date && (isTask || isDoc)) {
                  const refMs = new Date(String(alert.ref_date).slice(0, 10)).getTime();
                  const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();
                  if (Number.isFinite(refMs) && refMs < todayMs) {
                    overdueDays = Math.floor((todayMs - refMs) / 86400000);
                  }
                }
                const isMaterial = !isTask && !isDoc;
                const borderLeftCls = isMaterial
                  ? 'border-l-2 border-l-amber-500'
                  : overdueDays > 0
                  ? 'border-l-2 border-l-rose-500'
                  : 'border-l-2 border-l-slate-200';

                const navigateTarget = () => {
                  if (isTask) navigate('/tasks-overview');
                  else if (isDoc) navigate('/document-tracking');
                  else navigate('/materials?tab=overview');
                };

                return { typeLabel, typeBadgeCls, overdueDays, isMaterial, borderLeftCls, navigateTarget };
              };

              return (
              <div className="bg-white border-b border-slate-200">
                <div className="px-3 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                      Cảnh báo rủi ro cần xử lý ({visibleAlerts.length}/{allAlerts.length})
                    </h2>
                    {overviewLoading && (
                      <span className="text-[11px] text-slate-400">Đang cập nhật...</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {([
                      { key: 'ALL', label: 'Tất cả', count: counts.ALL },
                      { key: 'TASK', label: 'Công việc', count: counts.TASK },
                      { key: 'DOC', label: 'Hồ sơ', count: counts.DOC },
                      { key: 'MATERIAL', label: 'Kho vật tư', count: counts.MATERIAL },
                    ] as const).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setAlertFilter(tab.key)}
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold border transition-colors cursor-pointer ${
                          alertFilter === tab.key
                            ? 'bg-[#002060] text-white border-[#002060]'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {tab.label} ({tab.count})
                      </button>
                    ))}
                  </div>
                </div>
                {overviewError ? (
                  <div className="px-3 py-3 text-xs text-rose-600">{overviewError}</div>
                ) : visibleAlerts.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-slate-400">Không có cảnh báo thuộc nhóm này</div>
                ) : (
                  <>
                    {/* Mobile Card View */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {visibleAlerts.map((alert) => {
                        const meta = getAlertMeta(alert);
                        return (
                          <div
                            key={`${alert.kind}-${alert.id}`}
                            onClick={meta.navigateTarget}
                            className={`px-3 py-2.5 active:bg-slate-50 cursor-pointer space-y-1 ${meta.borderLeftCls}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${meta.typeBadgeCls}`}>
                                  {meta.typeLabel}
                                </span>
                                <span className="text-xs font-bold text-slate-900 truncate">{alert.title}</span>
                              </div>
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                                meta.isMaterial
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : meta.overdueDays > 0
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}>
                                {meta.overdueDays > 0 ? `Quá ${meta.overdueDays} ngày` : alert.reason}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span className="truncate">{alert.project || '-'}</span>
                              <span className="tabular-nums shrink-0 font-medium text-rose-600">{alert.ref_date || '-'}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Table View */}
                    <div className="hidden md:block overflow-x-auto">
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
                          {visibleAlerts.map((alert) => {
                            const meta = getAlertMeta(alert);
                            return (
                              <tr
                                key={`${alert.kind}-${alert.id}`}
                                onClick={meta.navigateTarget}
                                className={`hover:bg-slate-50 cursor-pointer ${meta.borderLeftCls}`}
                              >
                                <td className="py-1.5 px-3 whitespace-nowrap">
                                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${meta.typeBadgeCls}`}>
                                    {meta.typeLabel}
                                  </span>
                                </td>
                                <td className="py-1.5 px-3 font-medium text-slate-800 max-w-[260px] truncate">{alert.title}</td>
                                <td className="py-1.5 px-3 text-slate-600 max-w-[180px] truncate">{alert.project || '-'}</td>
                                <td className="py-1.5 px-3 tabular-nums text-rose-600 whitespace-nowrap">{alert.ref_date || '-'}</td>
                                <td className="py-1.5 px-3 whitespace-nowrap">
                                  {meta.overdueDays > 0 ? (
                                    <span className="text-[11px] text-rose-700 font-bold">
                                      Quá {meta.overdueDays} ngày
                                    </span>
                                  ) : meta.isMaterial ? (
                                    <span className="text-[11px] text-amber-800 font-semibold">
                                      {alert.reason}
                                    </span>
                                  ) : (
                                    <span className="text-rose-700 font-medium">{alert.reason}</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
              );
            })()}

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
                projectPnLData={projectPnLData}
                pnlSummary={pnlSummary}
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
                className="flex items-center justify-between border-y border-slate-200 border-l-[3px] border-l-slate-800 bg-slate-50/60 px-3.5 py-2 cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-slate-500 text-lg">
                    {showProfitTable ? 'keyboard_arrow_down' : 'keyboard_arrow_right'}
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 border border-slate-200 text-slate-700">
                    <span className="material-symbols-outlined text-base">table_chart</span>
                  </span>
                  <h2 className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                    Bảng Tổng Hợp Doanh Thu & Lợi Nhuận Theo Dự Án
                  </h2>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 text-[11px] font-semibold">
                  {projectPnLData.length} dự án có phát sinh
                </span>
              </div>
              {showProfitTable && (
                <>
                {/* Thanh Summary 4 ô & Bộ lọc nhanh */}
                <div className="px-3 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
                    <div className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Tổng Doanh thu</span>
                      <span className="text-xs font-extrabold text-blue-700 tabular-nums">{formatCurrency(pnlSummary.totalRev)}</span>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Tổng Giá vốn / CP</span>
                      <span className="text-xs font-extrabold text-rose-600 tabular-nums">{formatCurrency(pnlSummary.totalCost)}</span>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Lợi nhuận tạm tính</span>
                      <span className={`text-xs font-extrabold tabular-nums ${pnlSummary.totalProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {formatCurrency(pnlSummary.totalProfit)}
                      </span>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Biên lãi chung</span>
                      <span className={`text-xs font-extrabold tabular-nums ${pnlSummary.totalRev === 0 && pnlSummary.totalCost > 0 ? 'text-amber-700' : pnlSummary.margin >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {pnlSummary.totalRev === 0 && pnlSummary.totalCost > 0 ? 'Chưa có DT' : pnlSummary.totalRev === 0 ? '-' : `${pnlSummary.margin}%`}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                    {([
                      { key: 'ALL', label: 'Tất cả' },
                      { key: 'HAS_REV', label: 'Có doanh thu' },
                      { key: 'NO_REV_SPENDING', label: 'Đang chi (chưa có DT)' },
                    ] as const).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setPnlFilter(f.key)}
                        className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition-colors cursor-pointer ${
                          pnlFilter === f.key
                            ? 'bg-[#002060] text-white border-[#002060]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mobile List View (Flush Zero-Margin, NO Horizontal Scroll) */}
                <div className="md:hidden w-full bg-white divide-y divide-slate-200">
                  {filteredSortedPnLData.length === 0 ? (
                    <div className="py-6 px-3 text-center text-slate-400 text-xs italic">
                      Chưa có dữ liệu doanh thu / chi phí
                    </div>
                  ) : (
                    pnlPagination.displayedItems.map((row: any, idx: number) => {
                      const rowNumber = pnlPagination.mode === 'pagination'
                        ? (pnlPagination.page - 1) * pnlPagination.pageSize + idx + 1
                        : idx + 1;
                      const rev = Number(row['Doanh thu'] || 0);
                      const cost = Number(row['Giá vốn thực tế'] || 0);
                      const profit = rev - cost;
                      const margin = rev > 0 ? Math.round((profit / rev) * 100) : 0;
                      const marginBadge =
                        rev === 0 && cost > 0
                          ? { text: 'Chưa có DT', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
                          : rev === 0
                          ? { text: '-', cls: 'bg-slate-50 text-slate-500 border-slate-200' }
                          : margin >= 0
                          ? { text: `Lãi ${margin}%`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                          : { text: `Lỗ ${margin}%`, cls: 'bg-rose-50 text-rose-700 border-rose-200' };

                      return (
                        <div
                          key={row.id || row.name || idx}
                          onClick={() => navigate(`/projects/${encodeURIComponent(row.code || row.name)}/cost-plan`)}
                          className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer"
                        >
                          {/* Row 1: STT + Name + Margin Badge */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-500 font-bold text-[10px] flex items-center justify-center shrink-0">
                                {rowNumber}
                              </span>
                              <h4 className="text-[13.5px] font-bold text-slate-900 truncate">
                                {row.fullName || row.name}
                              </h4>
                            </div>
                            <span className={`px-1.5 py-0.5 rounded-sm text-[10.5px] font-bold border shrink-0 ${marginBadge.cls}`}>
                              {marginBadge.text}
                            </span>
                          </div>

                          {/* Row 2: Financial Metrics Grid */}
                          <div className="grid grid-cols-3 gap-1 mt-2 text-[11px] font-mono bg-slate-50 p-2 rounded-lg border border-slate-100 tabular-nums">
                            <div>
                              <span className="text-slate-400 text-[10px] block">Doanh thu</span>
                              <b className="text-blue-700 font-bold">{formatMoneyMobile(rev)}</b>
                              {Number(row['Đã thu'] || 0) > 0 && (
                                <span className="block text-[9.5px] text-slate-400 font-normal">
                                  Đã thu: {formatMoneyMobile(Number(row['Đã thu']))}
                                </span>
                              )}
                            </div>
                            <div>
                              <span className="text-slate-400 text-[10px] block">Chi phí</span>
                              <b className="text-rose-600 font-bold">{formatMoneyMobile(cost)}</b>
                            </div>
                            <div>
                              <span className="text-slate-400 text-[10px] block">Lợi nhuận</span>
                              <b className={profit >= 0 ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}>
                                {formatMoneyMobile(profit)}
                              </b>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Desktop Table View */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3 text-center w-10">STT</th>
                        <th className="py-2 px-3">Dự án</th>
                        {([
                          { key: 'rev', label: 'Doanh thu (VNĐ)' },
                          { key: 'cost', label: 'Giá vốn / Chi phí (VNĐ)' },
                          { key: 'profit', label: 'Lợi nhuận tạm tính (VNĐ)' },
                        ] as const).map((col) => (
                          <th
                            key={col.key}
                            onClick={() =>
                              setPnlSort((prev) =>
                                prev.key === col.key
                                  ? { key: col.key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
                                  : { key: col.key, dir: 'desc' }
                              )
                            }
                            className="py-2 px-3 text-right cursor-pointer select-none hover:text-[#002060]"
                          >
                            <span className="inline-flex items-center justify-end gap-1">
                              <span>{col.label}</span>
                              {pnlSort.key === col.key && (
                                <span className="text-[10px] text-[#002060]">{pnlSort.dir === 'desc' ? '↓' : '↑'}</span>
                              )}
                            </span>
                          </th>
                        ))}
                        <th className="py-2 px-3 pr-14 md:pr-20 text-right">Biên lãi (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSortedPnLData.length === 0 ? (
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
                            <tr
                              key={row.id || row.name || idx}
                              onClick={() => navigate(`/projects/${encodeURIComponent(row.code || row.name)}/cost-plan`)}
                              className="hover:bg-slate-50/80 cursor-pointer"
                            >
                              <td className="py-2 px-3 text-center text-slate-400 tabular-nums">{rowNumber}</td>
                              <td className="py-2 px-3 font-bold text-slate-800">{row.fullName || row.name}</td>
                              <td className="py-2 px-3 text-right tabular-nums text-blue-700 font-semibold">
                                <div>{formatCurrency(rev)}</div>
                                {Number(row['Đã thu'] || 0) > 0 && (
                                  <div className="text-[10px] text-slate-400 font-normal">
                                    Đã thu: {formatCurrency(Number(row['Đã thu']))}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right tabular-nums text-rose-600 font-semibold">{formatCurrency(cost)}</td>
                              <td className={`py-2 px-3 text-right tabular-nums font-bold ${profit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                {formatCurrency(profit)}
                              </td>
                              <td className="py-2 px-3 pr-14 md:pr-20 text-right tabular-nums font-bold">
                                {rev === 0 && cost > 0 ? (
                                  <span className="text-[11px] text-amber-700 font-bold">
                                    Chưa có DT
                                  </span>
                                ) : rev === 0 ? (
                                  <span className="text-slate-400">-</span>
                                ) : (
                                  <span className={`font-bold ${
                                    margin >= 0
                                      ? 'text-emerald-700'
                                      : 'text-rose-700'
                                  }`}>
                                    {margin}%
                                  </span>
                                )}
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
