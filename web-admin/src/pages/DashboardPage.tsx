import React, { useMemo, useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { supabase, isCloudSupabase } from '../lib/supabase';
import { useAuthStore } from '../services/authStore';
import { useUIStore } from '../services/uiStore';
import { api } from '../services/apiSupabase';
import { isUserMemberOfProject } from '../utils/projectMemberUtils';
import { isTaskSectionHeaderItem, isTaskActuallyDone, getTaskEffectiveProgress } from '../types';
import { PersonnelCostSummaryCard } from '../components/dashboard/PersonnelCostSummaryCard';
import { ExecutiveChartsSection } from '../components/dashboard/ExecutiveChartsSection';
import { TelemetryRingGauge, BentoPanel } from '../components/dashboard/TelemetryRingGauge';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { CustomSelect } from '../components/common/CustomSelect';
import { Modal } from '../components/common/Modal';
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
import { isTechnicalAdminUser } from '../utils/taskPermission';

type DashboardPeriodPreset = 'ALL' | '7D' | 'MONTH' | 'QUARTER' | 'YEAR' | 'CUSTOM';

function formatTaskPriorityVi(raw?: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s === 'medium' || s === 'normal' || s === 'bình thường' || s === 'chuẩn') return 'Trung bình';
  if (s === 'urgent' || s === 'critical' || s.includes('khẩn')) return 'Khẩn cấp';
  if (s === 'high' || s.includes('cao')) return 'Cao';
  if (s === 'low' || s.includes('thấp')) return 'Thấp';
  return String(raw).trim();
}

function parseYmdLocal(raw?: string): Date | null {
  if (!raw) return null;
  const parts = String(raw).trim().slice(0, 10).split(/[-/]/).map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  if (parts[0] >= 1000) return new Date(parts[0], parts[1] - 1, parts[2]);
  if (parts[2] >= 1000) return new Date(parts[2], parts[1] - 1, parts[0]);
  return null;
}

function isDateInPeriod(
  rawDate: any,
  period: DashboardPeriodPreset,
  customFrom?: string,
  customTo?: string
): boolean {
  if (period === 'ALL') return true;
  if (period === 'CUSTOM' && !customFrom && !customTo) return true;
  if (!rawDate) return false;
  let d = parseYmdLocal(String(rawDate));
  if (!d || Number.isNaN(d.getTime())) {
    const parsed = new Date(String(rawDate));
    if (Number.isNaN(parsed.getTime())) return false;
    d = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === 'CUSTOM') {
    const fromD = parseYmdLocal(customFrom);
    const toD = parseYmdLocal(customTo);
    if (fromD && d < fromD) return false;
    if (toD && d > toD) return false;
    return true;
  }
  if (period === '7D') {
    const start = new Date(today);
    start.setDate(today.getDate() - 6);
    return d >= start && d <= today;
  }
  if (period === 'MONTH') {
    return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth();
  }
  if (period === 'QUARTER') {
    const q = Math.floor(today.getMonth() / 3);
    return d.getFullYear() === today.getFullYear() && Math.floor(d.getMonth() / 3) === q;
  }
  if (period === 'YEAR') {
    return d.getFullYear() === today.getFullYear();
  }
  return true;
}

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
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
  const dashboardLayoutMode = useUIStore(s => s.dashboardLayoutMode);
  const appThemeMode = useUIStore(s => s.appThemeMode);
  const isOpsErp = appThemeMode === 'ops_erp';
  const [selectedProjects, setSelectedProjects] = useState<string[]>(() => {
    const raw = searchParams.get('projects');
    return raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : [];
  });
  const [selectedPm, setSelectedPm] = useState<string>(() => searchParams.get('pm') || 'ALL');
  const [periodPreset, setPeriodPreset] = useState<DashboardPeriodPreset>(() => {
    const p = String(searchParams.get('period') || 'ALL').toUpperCase();
    return (['ALL', '7D', 'MONTH', 'QUARTER', 'YEAR', 'CUSTOM'].includes(p) ? p : 'ALL') as DashboardPeriodPreset;
  });
  const [customFromDate, setCustomFromDate] = useState<string>(() => searchParams.get('from') || '');
  const [customToDate, setCustomToDate] = useState<string>(() => searchParams.get('to') || '');
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [projectSearchQuery, setProjectSearchQuery] = useState('');
  const [isMobileProjectSheetOpen, setIsMobileProjectSheetOpen] = useState(false);
  const [mobileProjectSearch, setMobileProjectSearch] = useState('');
  const [mobileKpiTab, setMobileKpiTab] = useState<'overview' | 'tasks' | 'finance' | 'attendance' | 'documents'>('overview');
  const [mobileTaskFilter, setMobileTaskFilter] = useState<'ALL' | 'IN_PROGRESS' | 'DONE' | 'OVERDUE'>('ALL');
  const [attendanceTodayLogs, setAttendanceTodayLogs] = useState<any[]>([]);
  const [overviewData, setOverviewData] = useState<DashboardOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [chartsLoading, setChartsLoading] = useState(false);
  const [chartsError, setChartsError] = useState<string | null>(null);
  const [tablesLoading, setTablesLoading] = useState(false);
  const [chartsInView, setChartsInView] = useState(true);
  const [tablesInView, setTablesInView] = useState(true);
  const [perfTick, setPerfTick] = useState(0);
  const [alertFilter, setAlertFilter] = useState<'ALL' | 'FINANCE' | 'APPROVAL' | 'TASK' | 'DOC' | 'MATERIAL'>('ALL');
  const [pendingApprovalsData, setPendingApprovalsData] = useState<{
    fundRequests: any[];
    paymentRequests: any[];
    purchaseRequests: any[];
    leaves: any[];
  }>({ fundRequests: [], paymentRequests: [], purchaseRequests: [], leaves: [] });
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [isAttendanceModalOpen, setIsAttendanceModalOpen] = useState(false);
  const [bottomDetailTab, setBottomDetailTab] = useState<'PERSONNEL' | 'CHARTS'>('PERSONNEL');
  const [healthSearch, setHealthSearch] = useState('');
  const [healthFilter, setHealthFilter] = useState<'ALL' | 'RISK' | 'HAS_REV' | 'NO_REV_SPENDING' | 'LOSS'>('ALL');
  const [healthSort, setHealthSort] = useState<{ key: 'progress' | 'risk' | 'rev' | 'cost' | 'profit'; dir: 'desc' | 'asc' }>({ key: 'rev', dir: 'desc' });
  const [pnlFilter, setPnlFilter] = useState<'ALL' | 'HAS_REV' | 'NO_REV_SPENDING'>('ALL');
  const [pnlSort, setPnlSort] = useState<{ key: 'rev' | 'cost' | 'profit'; dir: 'desc' | 'asc' }>({ key: 'rev', dir: 'desc' });

  const filterRef = React.useRef<HTMLDivElement>(null);
  const chartsSectionRef = React.useRef<HTMLDivElement>(null);
  const tablesSectionRef = React.useRef<HTMLDivElement>(null);
  const chartsLoadedKeyRef = React.useRef<string>('');
  const tablesLoadedRef = React.useRef<boolean>(false);

  const dashboardFilterParams = useMemo(
    () => ({
      companyId: (user as any)?.companyId || undefined,
      userId: user?.id,
      role: user?.role,
      projectCodes: selectedProjects,
    }),
    [user, selectedProjects]
  );
  const filterCacheKey = useMemo(() => buildDashboardCacheKey(dashboardFilterParams), [dashboardFilterParams]);

  // Đồng bộ bộ lọc lên URL (?projects=...&pm=...&period=...)
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (selectedProjects.length > 0) next.set('projects', selectedProjects.join(','));
    else next.delete('projects');
    if (selectedPm !== 'ALL') next.set('pm', selectedPm);
    else next.delete('pm');
    if (periodPreset !== 'ALL') next.set('period', periodPreset);
    else next.delete('period');
    if (periodPreset === 'CUSTOM' && customFromDate) next.set('from', customFromDate);
    else next.delete('from');
    if (periodPreset === 'CUSTOM' && customToDate) next.set('to', customToDate);
    else next.delete('to');
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [selectedProjects, selectedPm, periodPreset, customFromDate, customToDate, searchParams, setSearchParams]);

  const periodExpenses = useMemo(
    () =>
      periodPreset === 'ALL'
        ? expenses
        : expenses.filter((e: any) => isDateInPeriod(e.date || e.createdAt, periodPreset, customFromDate, customToDate)),
    [expenses, periodPreset, customFromDate, customToDate]
  );

  const periodLaborPayrolls = useMemo(
    () =>
      periodPreset === 'ALL'
        ? laborPayrolls
        : laborPayrolls.filter((l: any) => isDateInPeriod(l.date || l.workDate || l.createdAt, periodPreset, customFromDate, customToDate)),
    [laborPayrolls, periodPreset, customFromDate, customToDate]
  );

  const periodPurchasingPlans = useMemo(
    () =>
      periodPreset === 'ALL'
        ? purchasingPlans
        : purchasingPlans.filter((p: any) => isDateInPeriod(p.orderDate || p.createdAt || p.updatedAt, periodPreset, customFromDate, customToDate)),
    [purchasingPlans, periodPreset, customFromDate, customToDate]
  );

  const periodDocumentTracks = useMemo(
    () =>
      periodPreset === 'ALL'
        ? documentTracks
        : documentTracks.filter((d: any) => isDateInPeriod(d.signDate || d.dueDate || d.createdAt, periodPreset, customFromDate, customToDate)),
    [documentTracks, periodPreset, customFromDate, customToDate]
  );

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

      // Tải nền nhẹ danh sách phiếu chờ duyệt (Quỹ, YCTT, Mua hàng, Nghỉ phép) cho cảnh báo treo >= 48h & dự báo dòng tiền
      void Promise.allSettled([
        (api as any).fundRequests?.getAll?.(1, 100) ?? Promise.resolve([]),
        (api as any).paymentRequests?.getAll?.(1, 100) ?? Promise.resolve([]),
        (api.purchaseRequests.getAll as any)(1, 100),
        (api as any).leaves?.getAll?.() ?? Promise.resolve([]),
      ]).then(([fundRes, payRes, purRes, leaveRes]) => {
        const unwrap = (r: PromiseSettledResult<any>) => {
          if (r.status !== 'fulfilled' || !r.value) return [];
          if (Array.isArray(r.value)) return r.value;
          if (Array.isArray(r.value.items)) return r.value.items;
          if (Array.isArray(r.value.data)) return r.value.data;
          return [];
        };
        setPendingApprovalsData({
          fundRequests: unwrap(fundRes),
          paymentRequests: unwrap(payRes),
          purchaseRequests: unwrap(purRes),
          leaves: unwrap(leaveRes),
        });
      });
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

  const pmOptions = useMemo(() => {
    const map = new Map<string, string>();
    enhancedProjects.forEach((p) => {
      const name = String(p.managerName || '').trim();
      const key = String(p.managerId || name).trim();
      if (key && name && !map.has(key)) map.set(key, name);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [enhancedProjects]);

  const displayEnhancedProjects = useMemo(() => {
    let list = enhancedProjects;
    if (selectedPm !== 'ALL') {
      list = list.filter(
        (p) => String(p.managerId || '').trim() === selectedPm || String(p.managerName || '').trim() === selectedPm
      );
    }
    if (selectedProjects.length > 0) {
      list = list.filter((p) => selectedProjects.includes(p.code));
    }
    return list;
  }, [enhancedProjects, selectedPm, selectedProjects]);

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
    const targetExpenses = periodExpenses.filter(exp => {
      const pCode = (exp.projectCode || (exp as any).project_code || '').trim();
      return targetCodes.length === 0 || targetCodes.includes(pCode);
    });
    let totalExpenseFund = 0;
    let totalExpenseSpent = 0;
    if (targetExpenses.length === 0 && overviewData && periodPreset === 'ALL') {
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

    const allDocs = periodDocumentTracks ? periodDocumentTracks.filter(d => targetCodes.includes(d.projectCode || (d as any).projectId)) : [];
    const totalDocs = allDocs.length > 0 ? allDocs.length : (periodPreset === 'ALL' ? (overviewData?.documents.total || 0) : 0);
    const completedDocs = allDocs.filter(d => {
      const s = (d.docStatus || '').toLowerCase();
      return s.includes('gửi') || s.includes('nộp') || s.includes('ký') || d.isCompleted;
    }).length;

    const activeEngineers = engineers.filter(e => !isTechnicalAdminUser(e) && !e.isLocked && !(e as any).is_locked).length;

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
  }, [displayEnhancedProjects, targetCodes, tasks, periodDocumentTracks, engineers, attendanceTodayLogs, periodExpenses, overviewData, periodPreset]);

  const attendanceDrilldown = useMemo(() => {
    const activeList = engineers.filter(e => !isTechnicalAdminUser(e) && !e.isLocked && !(e as any).is_locked);
    const nowLocal = new Date();
    const todayStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
    const selectedUpper = new Set(selectedProjects.map(c => c.toUpperCase()));
    const targetProjs = projects.filter(p => selectedProjects.includes(p.code) || selectedProjects.includes(p.id));
    const logByUser = new Map<string, any>();

    attendanceTodayLogs.forEach(l => {
      if (!l || !l.checkInTime) return;
      const d = new Date(l.checkInTime);
      const logDate = isNaN(d.getTime())
        ? String(l.checkInTime).slice(0, 10)
        : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (logDate !== todayStr) return;
      if (selectedProjects.length > 0) {
        const logProj = String(l.projectCode || (l as any).projectId || l.projectName || '').trim().toUpperCase();
        const matchCode = l.projectCode && selectedUpper.has(l.projectCode.toUpperCase());
        const matchId = targetProjs.some(tp => (l as any).projectId === tp.id || l.projectCode === tp.id);
        const matchName = targetProjs.some(tp => l.projectName && l.projectName.trim().toUpperCase() === (tp.name || '').trim().toUpperCase());
        if (!matchCode && !matchId && !matchName && !selectedUpper.has(logProj)) return;
      }
      const key = String(l.userId || l.userName || '').trim().toLowerCase();
      if (key && !logByUser.has(key)) logByUser.set(key, l);
    });

    const checkedInList: { id: string; name: string; department: string; checkInTime: string; projectName: string }[] = [];
    const absentList: { id: string; name: string; department: string; role: string }[] = [];

    activeList.forEach(eng => {
      const uid = String(eng.id || '').trim().toLowerCase();
      const uname = String(eng.name || (eng as any).fullName || '').trim().toLowerCase();
      const matched = (uid && logByUser.get(uid)) || (uname && logByUser.get(uname));
      const displayName = eng.name || (eng as any).fullName || 'Nhân sự';
      if (matched) {
        checkedInList.push({
          id: eng.id,
          name: displayName,
          department: (eng as any).department || (eng as any).position || '-',
          checkInTime: matched.checkInTime ? new Date(matched.checkInTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '-',
          projectName: matched.projectName || matched.projectCode || '-',
        });
      } else {
        absentList.push({
          id: eng.id,
          name: displayName,
          department: (eng as any).department || (eng as any).position || '-',
          role: (eng as any).title || eng.role || '',
        });
      }
    });

    return { checkedInList, absentList };
  }, [engineers, attendanceTodayLogs, selectedProjects, projects]);

  const docsCompletionPct = useMemo(() => {
    if (topMetrics.totalDocs <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((topMetrics.completedDocs / topMetrics.totalDocs) * 100)));
  }, [topMetrics.totalDocs, topMetrics.completedDocs]);

  const materialsInStockPct = useMemo(() => {
    const scopedMats = materials.filter((m: any) => {
      const pCode = String(m.projectCode || m.project_code || '').trim();
      return targetCodes.length === 0 || !pCode || targetCodes.includes(pCode);
    });
    if (scopedMats.length === 0) return 100;
    const inStock = scopedMats.filter((m: any) => Number(m.stock ?? m.quantity ?? 0) > 0).length;
    return Math.max(0, Math.min(100, Math.round((inStock / scopedMats.length) * 100)));
  }, [materials, targetCodes]);

  const scopedInventoryCounts = useMemo(() => {
    if (selectedProjects.length === 0) {
      return { materialsCount: materials.length, purchasingCount: periodPurchasingPlans.length };
    }
    const codeSet = new Set(selectedProjects.map((c) => c.trim()));
    const materialsCount = materials.filter((m: any) => {
      const pCode = String(m.projectCode || m.project_code || '').trim();
      return codeSet.has(pCode);
    }).length;
    const purchasingCount = periodPurchasingPlans.filter((p: any) => {
      const pCode = String(p.projectCode || p.project_code || '').trim();
      return codeSet.has(pCode);
    }).length;
    return { materialsCount, purchasingCount };
  }, [materials, periodPurchasingPlans, selectedProjects]);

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
    let totalEstimatedRev = 0;
    let totalActualRev = 0;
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
        periodPurchasingPlans,
        periodExpenses,
        periodLaborPayrolls,
        periodDocumentTracks,
        materialPlans
      );
      totalEstimatedRev += metric.estimatedRevenue;
      totalActualRev += metric.actualRevenue;
      totalAcceptedRev += metric.acceptedRevenue;
      totalPlannedCosts += metric.totalPlannedCost;
      totalActualCosts += metric.totalActualCost;
      totalEstimatedProfit += metric.actualEstimatedProfit;
      totalCashInflow += metric.cashInflow;
      totalCashOutflow += metric.cashOutflow;
      totalReceivables += metric.revenueReceivable;
    });

    const netCashFlow = totalCashInflow - totalCashOutflow;
    const profitMargin = totalActualRev > 0 ? Math.round((totalEstimatedProfit / totalActualRev) * 100) : 0;

    return {
      totalApprovedRev: totalActualRev,
      totalEstimatedRev,
      totalActualRev,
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
  }, [displayEnhancedProjects, periodPurchasingPlans, periodExpenses, periodLaborPayrolls, periodDocumentTracks, materialPlans]);

  // 12. BIỂU ĐỒ SO SÁNH DOANH THU & GIÁ VỐN THEO DỰ ÁN (P&L SO SÁNH)
  const projectPnLData = useMemo(() => {
    return displayEnhancedProjects
      .map(proj => {
        const m = calculateProjectFinancialPerformance(
          proj,
          periodPurchasingPlans,
          periodExpenses,
          periodLaborPayrolls,
          periodDocumentTracks,
          materialPlans
        );
        return {
          id: proj.id,
          code: proj.code,
          name: proj.name,
          fullName: proj.name,
          "Doanh thu": m.actualRevenue,
          "DT Dự toán": m.estimatedRevenue,
          "Đã thu": m.revenueCollected,
          "Giá vốn thực tế": m.totalActualCost,
          "Lợi nhuận": m.actualRevenue - m.totalActualCost
        };
      })
      .filter(d => d["Doanh thu"] > 0 || d["DT Dự toán"] > 0 || d["Giá vốn thực tế"] > 0);
  }, [displayEnhancedProjects, periodPurchasingPlans, periodExpenses, periodLaborPayrolls, periodDocumentTracks, materialPlans]);

  const pnlSummary = useMemo(() => {
    const totalRev = projectPnLData.reduce((s, r) => s + Number(r['Doanh thu'] || 0), 0);
    const totalEstimatedRev = projectPnLData.reduce((s, r) => s + Number(r['DT Dự toán'] || 0), 0);
    const totalCollected = projectPnLData.reduce((s, r) => s + Number(r['Đã thu'] || 0), 0);
    const totalCost = projectPnLData.reduce((s, r) => s + Number(r['Giá vốn thực tế'] || 0), 0);
    const totalProfit = totalRev - totalCost;
    const margin = totalRev > 0 ? Math.round((totalProfit / totalRev) * 100) : 0;
    return { totalRev, totalEstimatedRev, totalCollected, totalCost, totalProfit, margin };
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

  const projectHealthRows = useMemo(() => {
    const closedIssueStatuses = new Set(['Đã giải quyết', 'Đã đóng', 'Hoàn thành', 'RESOLVED', 'CLOSED']);
    const todayStr = new Date().toISOString().slice(0, 10);
    const pnlByKey = new Map<string, any>();
    projectPnLData.forEach((r: any) => {
      if (r.id) pnlByKey.set(String(r.id), r);
      if (r.code) pnlByKey.set(String(r.code), r);
      if (r.name) pnlByKey.set(String(r.name), r);
    });

    return displayEnhancedProjects.map((proj) => {
      const pnl = pnlByKey.get(String(proj.id)) || pnlByKey.get(String(proj.code)) || pnlByKey.get(String(proj.name));
      const openIssues = issues.filter(
        (iss) =>
          (iss.projectCode === proj.code || iss.projectName === proj.name) &&
          !closedIssueStatuses.has(String(iss.status))
      ).length;
      const overdueTasksFromTasks = tasks.filter(
        (t) =>
          !isTaskSectionHeaderItem(t) &&
          t.projectCode === proj.code &&
          !isTaskActuallyDone(t) &&
          Boolean(t.dueDate) &&
          String(t.dueDate).slice(0, 10) < todayStr
      ).length;
      const overdueTasks = Number((proj as any).overdueTasks ?? overdueTasksFromTasks);
      const revenue = Number(pnl?.['Doanh thu'] || 0);
      const estimatedRevenue = Number(pnl?.['DT Dự toán'] || 0);
      const collected = Number(pnl?.['Đã thu'] || 0);
      const cost = Number(pnl?.['Giá vốn thực tế'] || 0);
      const profit = revenue - cost;
      const margin = revenue > 0 ? Math.round((profit / revenue) * 100) : 0;
      return {
        id: proj.id,
        code: proj.code,
        name: proj.name,
        status: proj.status,
        progress: Math.max(0, Math.min(100, Math.round(proj.progress || 0))),
        overdueTasks,
        openIssues,
        riskScore: overdueTasks * 3 + openIssues * 2,
        revenue,
        estimatedRevenue,
        collected,
        cost,
        profit,
        margin,
      };
    });
  }, [displayEnhancedProjects, projectPnLData, issues]);

  const filteredSortedHealthRows = useMemo(() => {
    const q = healthSearch.trim().toLowerCase();
    const filtered = projectHealthRows.filter((r) => {
      if (q && !r.name.toLowerCase().includes(q) && !r.code.toLowerCase().includes(q)) return false;
      if (healthFilter === 'RISK') return r.overdueTasks > 0 || r.openIssues > 0;
      if (healthFilter === 'HAS_REV') return r.revenue > 0;
      if (healthFilter === 'NO_REV_SPENDING') return r.revenue === 0 && r.cost > 0;
      if (healthFilter === 'LOSS') return r.revenue > 0 && r.profit < 0;
      return true;
    });
    return [...filtered].sort((a, b) => {
      const keyMap = {
        progress: 'progress',
        risk: 'riskScore',
        rev: 'revenue',
        cost: 'cost',
        profit: 'profit',
      } as const;
      const k = keyMap[healthSort.key];
      const va = Number(a[k] || 0);
      const vb = Number(b[k] || 0);
      return healthSort.dir === 'desc' ? vb - va : va - vb;
    });
  }, [projectHealthRows, healthSearch, healthFilter, healthSort]);

  const healthSummary = useMemo(() => {
    const totalRev = filteredSortedHealthRows.reduce((s, r) => s + r.revenue, 0);
    const totalCost = filteredSortedHealthRows.reduce((s, r) => s + r.cost, 0);
    const totalProfit = totalRev - totalCost;
    return { totalRev, totalCost, totalProfit };
  }, [filteredSortedHealthRows]);

  const financialRiskAlerts = useMemo(() => {
    const fmtCompact = (val: number) => {
      const abs = Math.abs(val);
      const sign = val < 0 ? '-' : '';
      if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '')} tỷ`;
      if (abs >= 1_000_000) return `${sign}${Math.round(abs / 1_000_000)} tr`;
      if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
      return `${sign}${abs} đ`;
    };
    const alerts: any[] = [];
    // 1. Dự án âm lợi nhuận (có doanh thu nhưng giá vốn vượt doanh thu)
    projectHealthRows
      .filter((r) => r.revenue > 0 && r.profit < 0)
      .sort((a, b) => a.profit - b.profit)
      .forEach((r) => {
        alerts.push({
          id: `loss-${r.code || r.id}`,
          kind: 'FINANCE',
          subKind: 'LOSS',
          title: r.name,
          project: `Chi ${fmtCompact(r.cost)} · DT ${fmtCompact(r.revenue)}`,
          ref_date: `Biên ${r.margin}%`,
          reason: fmtCompact(r.profit),
          projectCode: r.code || r.id,
        });
      });

    // 2. Nhân sự âm quỹ (đã chi vượt quỹ nhận >= 1.000.000đ)
    const staffMap = new Map<string, { fund: number; spent: number }>();
    const codeSet = selectedProjects.length > 0 ? new Set(selectedProjects) : null;
    periodExpenses.forEach((exp: any) => {
      const pCode = String(exp.projectCode || exp.project_code || '').trim();
      if (codeSet && !codeSet.has(pCode)) return;
      const actor = String(exp.spenderName || exp.requester || '').trim();
      if (!actor) return;
      const cur = staffMap.get(actor) || { fund: 0, spent: 0 };
      const isFund = String(exp.content || '').trim().toLowerCase() === 'quỹ';
      cur.fund += Number(exp.incomeAmount || 0);
      if (!isFund) cur.spent += Number(exp.totalAmount || 0);
      staffMap.set(actor, cur);
    });
    Array.from(staffMap.entries())
      .map(([name, val]) => ({ name, ...val, balance: val.fund - val.spent }))
      .filter((s) => s.balance <= -1_000_000)
      .sort((a, b) => a.balance - b.balance)
      .slice(0, 10)
      .forEach((s) => {
        alerts.push({
          id: `fund-${s.name}`,
          kind: 'FINANCE',
          subKind: 'FUND',
          title: s.name,
          project: `Quỹ ${fmtCompact(s.fund)} · Chi ${fmtCompact(s.spent)}`,
          ref_date: '',
          reason: fmtCompact(s.balance),
        });
      });

    return alerts;
  }, [projectHealthRows, periodExpenses, selectedProjects]);

  const approval48hAlerts = useMemo(() => {
    const nowMs = Date.now();
    const thresholdMs = 48 * 3600 * 1000;
    const hasFilter = selectedPm !== 'ALL' || selectedProjects.length > 0;
    const targetSet = new Set(targetCodes.map((c) => String(c || '').trim()));
    const alerts: any[] = [];

    const fmtAge = (ageMs: number) => {
      const days = Math.floor(ageMs / 86400000);
      return days >= 1 ? `Treo ${days} ngày` : `Treo ${Math.floor(ageMs / 3600000)}h`;
    };

    const matchProject = (pCode?: string) => {
      if (!hasFilter) return true;
      const code = String(pCode || '').trim();
      return Boolean(code && targetSet.has(code));
    };

    (pendingApprovalsData.fundRequests || []).forEach((fr: any) => {
      if (!['PENDING_CHECK', 'CHECKED_WAITING_APPROVAL', 'APPROVED_WAITING_ACCOUNTING', 'ACCOUNTING_PROCESSING'].includes(fr.status)) return;
      if (!matchProject(fr.projectCode)) return;
      const ts = new Date(fr.updatedAt || fr.createdAt || '').getTime();
      if (!Number.isFinite(ts)) return;
      const ageMs = nowMs - ts;
      if (ageMs < thresholdMs) return;
      alerts.push({
        id: `appr-fund-${fr.id}`,
        kind: 'APPROVAL',
        subKind: 'FUND',
        projectCode: fr.projectCode || '',
        title: `Cấp quỹ ${fr.code || ''} (${fr.creatorName || fr.purpose || 'Chưa rõ'})`.trim(),
        project: fr.projectName || fr.projectCode || 'Cấp quỹ',
        ref_date: fr.status === 'PENDING_CHECK' ? 'Chờ KT' : fr.status === 'CHECKED_WAITING_APPROVAL' ? 'Chờ duyệt' : 'Chờ KT chi',
        reason: fmtAge(ageMs),
        ageMs,
      });
    });

    (pendingApprovalsData.paymentRequests || []).forEach((py: any) => {
      if (!['PENDING_ACCOUNTANT_APPROVAL', 'PENDING_DELEGATE_APPROVAL', 'PENDING_APPROVAL'].includes(py.status)) return;
      if (!matchProject(py.projectCode)) return;
      const ts = new Date(py.updatedAt || py.createdAt || '').getTime();
      if (!Number.isFinite(ts)) return;
      const ageMs = nowMs - ts;
      if (ageMs < thresholdMs) return;
      alerts.push({
        id: `appr-pay-${py.id}`,
        kind: 'APPROVAL',
        subKind: 'PAYMENT',
        projectCode: py.projectCode || '',
        title: `YCTT ${py.code || ''} (${py.creatorName || py.content || 'Thanh toán'})`.trim(),
        project: py.projectName || py.projectCode || 'Công ty',
        ref_date: py.status === 'PENDING_ACCOUNTANT_APPROVAL' ? 'Chờ KT duyệt' : 'Chờ duyệt',
        reason: fmtAge(ageMs),
        ageMs,
      });
    });

    (pendingApprovalsData.purchaseRequests || []).forEach((pr: any) => {
      const isWaiting =
        ['PENDING_TECH_CHECK', 'PENDING_APPROVAL'].includes(pr.status) ||
        pr.paymentStatus === 'PENDING_ACCOUNTANT';
      if (!isWaiting) return;
      if (!matchProject(pr.projectCode)) return;
      const ts = new Date(pr.updatedAt || pr.createdAt || '').getTime();
      if (!Number.isFinite(ts)) return;
      const ageMs = nowMs - ts;
      if (ageMs < thresholdMs) return;
      alerts.push({
        id: `appr-pur-${pr.id}`,
        kind: 'APPROVAL',
        subKind: 'PURCHASE',
        projectCode: pr.projectCode || '',
        title: `Mua hàng ${pr.code || ''} (${pr.creatorName || pr.title || 'YCMH'})`.trim(),
        project: pr.projectName || pr.projectCode || 'Dự án',
        ref_date: pr.paymentStatus === 'PENDING_ACCOUNTANT' ? 'Chờ KT TT' : pr.status === 'PENDING_TECH_CHECK' ? 'Chờ KT' : 'Chờ duyệt',
        reason: fmtAge(ageMs),
        ageMs,
      });
    });

    (pendingApprovalsData.leaves || []).forEach((lv: any) => {
      if (!['PENDING', 'PENDING_STEP_1', 'PENDING_STEP_2'].includes(lv.status)) return;
      if (hasFilter && lv.projectCode && !matchProject(lv.projectCode)) return;
      const ts = new Date(lv.updatedAt || lv.createdAt || '').getTime();
      if (!Number.isFinite(ts)) return;
      const ageMs = nowMs - ts;
      if (ageMs < thresholdMs) return;
      alerts.push({
        id: `appr-leave-${lv.id}`,
        kind: 'APPROVAL',
        subKind: 'LEAVE',
        projectCode: lv.projectCode || '',
        title: `Nghỉ phép (${lv.employeeName || lv.userName || 'Nhân sự'})`.trim(),
        project: lv.reason || 'Đơn xin nghỉ phép',
        ref_date: 'Chờ duyệt phép',
        reason: fmtAge(ageMs),
        ageMs,
      });
    });

    return alerts.sort((a, b) => (b.ageMs || 0) - (a.ageMs || 0));
  }, [pendingApprovalsData, targetCodes, selectedPm, selectedProjects]);

  const combinedRiskAlerts = useMemo(
    () => [...financialRiskAlerts, ...approval48hAlerts, ...(overviewData?.riskAlerts || [])],
    [financialRiskAlerts, approval48hAlerts, overviewData?.riskAlerts]
  );

  const cashflowForecast30d = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const end30d = todayStart + 30 * 86400000;
    const hasFilter = selectedPm !== 'ALL' || selectedProjects.length > 0;
    const targetSet = new Set(targetCodes.map((c) => String(c || '').trim()));
    const matchProject = (pCode?: string) => {
      if (!hasFilter) return true;
      const code = String(pCode || '').trim();
      return Boolean(code && targetSet.has(code));
    };

    const weeks = [
      { key: 'W1', label: 'Tuần 1 (1–7 ngày tới)', minDay: 0, maxDay: 7, inflow: 0, outflow: 0 },
      { key: 'W2', label: 'Tuần 2 (8–14 ngày tới)', minDay: 8, maxDay: 14, inflow: 0, outflow: 0 },
      { key: 'W3', label: 'Tuần 3 (15–21 ngày tới)', minDay: 15, maxDay: 21, inflow: 0, outflow: 0 },
      { key: 'W4', label: 'Tuần 4 (22–30 ngày tới)', minDay: 22, maxDay: 30, inflow: 0, outflow: 0 },
    ];

    const resolveWeekIdx = (dateStr?: string | null): number => {
      if (!dateStr) return -1;
      const clean = String(dateStr).slice(0, 10);
      const ms = new Date(`${clean}T00:00:00`).getTime();
      if (!Number.isFinite(ms) || ms < todayStart || ms > end30d) return -1;
      const diffDays = Math.floor((ms - todayStart) / 86400000);
      return weeks.findIndex((w) => diffDays >= w.minDay && diffDays <= w.maxDay);
    };

    (documentTracks || []).forEach((d: any) => {
      if (d.isSettled) return;
      const pCode = d.projectCode || d.projectId;
      if (!matchProject(pCode)) return;
      const idx = resolveWeekIdx(d.dueDate);
      if (idx < 0) return;
      const remaining = Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0));
      if (remaining <= 0) return;
      if (d.flowType === 'output') weeks[idx].inflow += remaining;
      else if (d.flowType === 'input') weeks[idx].outflow += remaining;
    });

    (pendingApprovalsData.paymentRequests || []).forEach((py: any) => {
      const st = String(py.status || '').toUpperCase();
      if (['PAID', 'REJECTED', 'CANCELLED'].includes(st)) return;
      if (!matchProject(py.projectCode)) return;
      const idx = resolveWeekIdx(py.dueDate);
      if (idx < 0) return;
      const amt = Math.max(0, Number(py.totalAmount || py.amount || 0));
      if (amt > 0) weeks[idx].outflow += amt;
    });

    const totalInflow30d = weeks.reduce((s, w) => s + w.inflow, 0);
    const totalOutflow30d = weeks.reduce((s, w) => s + w.outflow, 0);
    const netForecast30d = totalInflow30d - totalOutflow30d;
    return { weeks, totalInflow30d, totalOutflow30d, netForecast30d };
  }, [documentTracks, pendingApprovalsData.paymentRequests, targetCodes, selectedPm, selectedProjects]);

  const healthPagination = useTableDisplay(
    filteredSortedHealthRows,
    `${selectedProjects.join(',')}-${healthSearch}-${healthFilter}-${healthSort.key}-${healthSort.dir}`,
    'dashboard-health'
  );

  const avgProjectProgress = useMemo(() => {
    if (displayEnhancedProjects.length === 0) return 0;
    return Math.round(
      displayEnhancedProjects.reduce((s, p) => s + Math.max(0, Math.min(100, Math.round(p.progress || 0))), 0) /
        displayEnhancedProjects.length
    );
  }, [displayEnhancedProjects]);

  const handleExportDashboardExcel = async () => {
    if (isExportingExcel) return;
    setIsExportingExcel(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = 'TITSMART';
      wb.created = new Date();

      const periodLabels: Record<DashboardPeriodPreset, string> = {
        ALL: 'Tất cả thời gian',
        '7D': '7 ngày gần đây',
        MONTH: 'Tháng này',
        QUARTER: 'Quý này',
        YEAR: 'Năm nay',
        CUSTOM:
          customFromDate || customToDate
            ? `Từ ${customFromDate || '...'} đến ${customToDate || '...'}`
            : 'Tùy chọn ngày',
      };
      const scopeLabel =
        selectedProjects.length === 0
          ? `Tất cả dự án (${enhancedProjects.length})`
          : selectedProjects.length === 1
          ? (enhancedProjects.find((p) => p.code === selectedProjects[0])?.name || selectedProjects[0])
          : `${selectedProjects.length} dự án đang chọn`;

      // Sheet 1: Tổng hợp KPI
      const wsKpi = wb.addWorksheet('Tổng hợp KPI');
      wsKpi.columns = [
        { header: 'Chỉ tiêu', key: 'label', width: 34 },
        { header: 'Giá trị', key: 'value', width: 26 },
        { header: 'Ghi chú', key: 'note', width: 40 },
      ];
      wsKpi.getRow(1).font = { bold: true };
      wsKpi.addRows([
        { label: 'Phạm vi dự án', value: scopeLabel, note: '' },
        { label: 'Kỳ thời gian', value: periodLabels[periodPreset], note: '' },
        { label: 'Tổng doanh thu thực tế (VNĐ)', value: financialOverview.totalActualRev, note: `Dự toán: ${formatCurrency(financialOverview.totalEstimatedRev)} · Đã thu: ${formatCurrency(financialOverview.totalCashInflow)}` },
        { label: 'Lợi nhuận tạm tính (VNĐ)', value: financialOverview.totalEstimatedProfit, note: `Biên lãi: ${financialOverview.profitMargin}%` },
        { label: 'Tổng đã chi (VNĐ)', value: topMetrics.totalExpenseSpent, note: `Tồn quỹ: ${formatCurrency(topMetrics.totalExpenseBalance)}` },
        { label: 'Dự án đang triển khai / Tổng số', value: `${topMetrics.activeProjects} / ${topMetrics.totalProjects}`, note: `TB tiến độ: ${avgProjectProgress}%` },
        { label: 'Chấm công hôm nay', value: `${topMetrics.attendanceTodayCount} / ${topMetrics.activeEngineers}`, note: '' },
        { label: 'Hồ sơ pháp lý', value: topMetrics.totalDocs, note: `Hoàn thành: ${topMetrics.completedDocs}` },
        { label: 'Kho & Vật tư', value: scopedInventoryCounts.materialsCount, note: `Đơn thu mua: ${scopedInventoryCounts.purchasingCount}` },
      ]);

      // Sheet 2: Doanh thu & Lợi nhuận dự án
      const wsHealth = wb.addWorksheet('Doanh thu & Lợi nhuận');
      wsHealth.columns = [
        { header: 'STT', key: 'stt', width: 6 },
        { header: 'Mã dự án', key: 'code', width: 18 },
        { header: 'Tên dự án', key: 'name', width: 38 },
        { header: 'Tiến độ (%)', key: 'progress', width: 12 },
        { header: 'Quá hạn', key: 'overdue', width: 10 },
        { header: 'Vấn đề', key: 'issues', width: 10 },
        { header: 'DT Dự toán (VNĐ)', key: 'estRev', width: 20 },
        { header: 'DT Thực tế (VNĐ)', key: 'rev', width: 20 },
        { header: 'Đã thu (VNĐ)', key: 'collected', width: 20 },
        { header: 'Chi phí (VNĐ)', key: 'cost', width: 20 },
        { header: 'Lợi nhuận (VNĐ)', key: 'profit', width: 20 },
        { header: 'Biên lãi (%)', key: 'margin', width: 14 },
      ];
      wsHealth.getRow(1).font = { bold: true };
      filteredSortedHealthRows.forEach((r, idx) => {
        wsHealth.addRow({
          stt: idx + 1,
          code: r.code,
          name: r.name,
          progress: r.progress,
          overdue: r.overdueTasks,
          issues: r.openIssues,
          estRev: r.estimatedRevenue,
          rev: r.revenue,
          collected: r.collected,
          cost: r.cost,
          profit: r.profit,
          margin: r.revenue === 0 && r.cost > 0 ? 'Chưa có DT' : `${r.margin}%`,
        });
      });

      // Sheet 3: Tồn quỹ nhân sự
      const wsStaff = wb.addWorksheet('Tồn quỹ nhân sự');
      wsStaff.columns = [
        { header: 'STT', key: 'stt', width: 6 },
        { header: 'Nhân sự', key: 'name', width: 28 },
        { header: 'Tổng quỹ nhận (VNĐ)', key: 'fund', width: 22 },
        { header: 'Tổng đã chi (VNĐ)', key: 'spent', width: 22 },
        { header: 'Tồn quỹ (VNĐ)', key: 'balance', width: 22 },
      ];
      wsStaff.getRow(1).font = { bold: true };
      const staffMap = new Map<string, { fund: number; spent: number }>();
      const codeSet = selectedProjects.length > 0 ? new Set(selectedProjects) : null;
      periodExpenses.forEach((exp: any) => {
        const pCode = String(exp.projectCode || exp.project_code || '').trim();
        if (codeSet && !codeSet.has(pCode)) return;
        const actor = String(exp.spenderName || exp.requester || 'Chưa phân bổ').trim() || 'Chưa phân bổ';
        const cur = staffMap.get(actor) || { fund: 0, spent: 0 };
        const isFund = String(exp.content || '').trim().toLowerCase() === 'quỹ';
        cur.fund += Number(exp.incomeAmount || 0);
        if (!isFund) cur.spent += Number(exp.totalAmount || 0);
        staffMap.set(actor, cur);
      });
      Array.from(staffMap.entries()).forEach(([name, val], idx) => {
        wsStaff.addRow({
          stt: idx + 1,
          name,
          fund: val.fund,
          spent: val.spent,
          balance: val.fund - val.spent,
        });
      });

      // Sheet 4: Cảnh báo rủi ro
      const wsRisk = wb.addWorksheet('Cảnh báo rủi ro');
      wsRisk.columns = [
        { header: 'Loại', key: 'kind', width: 14 },
        { header: 'Nội dung', key: 'title', width: 42 },
        { header: 'Dự án / Kho', key: 'project', width: 28 },
        { header: 'Ngày hạn', key: 'refDate', width: 14 },
        { header: 'Cảnh báo', key: 'reason', width: 26 },
      ];
      wsRisk.getRow(1).font = { bold: true };
      combinedRiskAlerts.forEach((a: any) => {
        wsRisk.addRow({
          kind: a.kind === 'TASK' ? 'Công việc' : a.kind === 'DOC' ? 'Hồ sơ' : a.kind === 'FINANCE' ? 'Tài chính' : a.kind === 'APPROVAL' ? 'Duyệt treo' : 'Kho vật tư',
          title: a.title,
          project: a.project || '-',
          refDate: a.ref_date || '-',
          reason: a.reason || '',
        });
      });

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Bao_Cao_Tong_Quan_TITSMART_${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('[Dashboard] Export Excel failed:', err);
    } finally {
      setIsExportingExcel(false);
    }
  };

  return (
    <div className={`flex flex-col flex-1 h-full w-full min-w-0 max-w-full ${isOpsErp ? 'bg-transparent text-[#18181B]' : 'bg-[#f4f6f9] text-slate-800'} overflow-hidden`}>
      
      {/* HEADER BAR */}
      <section className={`sticky top-0 z-40 ${isOpsErp ? 'border-b border-[#D4D4D8] bg-white px-3 pr-20 md:px-4 md:pr-4 min-h-12 h-auto py-1.5 flex-wrap' : 'border-b border-slate-200 bg-white shadow-sm px-3 md:pr-20 h-12'} flex flex-row items-center justify-between gap-2 md:gap-3 shrink-0 relative no-drag-region electron-no-drag`} style={{ WebkitAppRegion: 'no-drag' } as any}>
        <div className={`flex items-center gap-2 ${isOpsErp ? 'min-w-0 flex-1' : 'shrink-0 min-w-0'}`}>
          <MobileMenuTrigger />
          {isOpsErp ? (
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="page-title font-headline text-sm md:text-base font-bold text-[#18181B] whitespace-nowrap truncate">
                <span className="md:hidden">Điều hành Dự án</span>
                <span className="hidden md:inline">Trung tâm Điều hành Dự án</span>
              </h1>
              <span className="hidden xl:inline-flex items-center gap-1.5 text-xs font-semibold text-[#52525B] whitespace-nowrap shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#932616]" />
                {topMetrics.activeProjects} công trình đang chạy
              </span>
            </div>
          ) : (
            <h1 className="page-title font-display text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 whitespace-nowrap shrink-0">Tổng quan chung</h1>
          )}
        </div>
        
        <div className="hidden md:flex items-center gap-1.5 relative z-50 no-drag-region electron-no-drag w-auto ml-auto" ref={filterRef} style={{ WebkitAppRegion: 'no-drag' } as any}>
            <CustomSelect
              value={periodPreset}
              onChange={(e) => {
                const nextPeriod = e.target.value as DashboardPeriodPreset;
                setPeriodPreset(nextPeriod);
                if (nextPeriod === 'CUSTOM' && !customFromDate && !customToDate) {
                  const now = new Date();
                  const y = now.getFullYear();
                  const m = String(now.getMonth() + 1).padStart(2, '0');
                  const d = String(now.getDate()).padStart(2, '0');
                  setCustomFromDate(`${y}-${m}-01`);
                  setCustomToDate(`${y}-${m}-${d}`);
                }
              }}
              aria-label="Chọn kỳ thời gian"
              className="w-40 !h-[32px] !py-0 !px-2.5 !bg-white !border-slate-300 !rounded-none !text-xs !font-bold !text-slate-700"
            >
              <option value="ALL">Tất cả thời gian</option>
              <option value="7D">7 ngày qua</option>
              <option value="MONTH">Tháng này</option>
              <option value="QUARTER">Quý này</option>
              <option value="YEAR">Năm nay</option>
              <option value="CUSTOM">Từ ngày - Đến ngày</option>
            </CustomSelect>
            {periodPreset === 'CUSTOM' && (
              <div className="flex items-center gap-1">
                <input
                  type="date"
                  value={customFromDate}
                  max={customToDate || undefined}
                  onChange={(e) => setCustomFromDate(e.target.value)}
                  aria-label="Từ ngày"
                  title="Từ ngày"
                  className="h-[32px] px-2 bg-white border border-slate-300 rounded-none text-xs font-medium text-slate-700 focus:outline-none focus:border-[#002060]"
                />
                <span className="text-slate-500 text-xs">→</span>
                <input
                  type="date"
                  value={customToDate}
                  min={customFromDate || undefined}
                  onChange={(e) => setCustomToDate(e.target.value)}
                  aria-label="Đến ngày"
                  title="Đến ngày"
                  className="h-[32px] px-2 bg-white border border-slate-300 rounded-none text-xs font-medium text-slate-700 focus:outline-none focus:border-[#002060]"
                />
              </div>
            )}
            <CustomSelect
              value={selectedPm}
              onChange={(e) => setSelectedPm(String(e.target.value || 'ALL'))}
              className="h-[32px] min-w-[140px] max-w-[185px] px-2.5 bg-white border border-slate-300 rounded-none text-xs font-bold text-slate-700"
            >
              <option value="ALL">Tất cả PM</option>
              {pmOptions.map((pm) => (
                <option key={pm.id} value={pm.id}>{pm.name}</option>
              ))}
            </CustomSelect>
            <div className="flex items-center gap-1">
              <button 
                type="button"
                onClick={() => setIsFilterOpen(!isFilterOpen)} 
                style={{ WebkitAppRegion: 'no-drag' } as any}
                className={`flex items-center justify-between w-72 h-[32px] px-3 bg-white border rounded-none text-xs font-bold transition-colors cursor-pointer select-none no-drag-region electron-no-drag ${
                  selectedProjects.length > 0
                    ? 'border-[#002060] text-[#002060] bg-blue-50/30'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="material-symbols-outlined text-[16px] text-slate-500 shrink-0">filter_list</span>
                  <span className="truncate">
                    {selectedProjects.length === 0
                      ? `Tất cả dự án (${enhancedProjects.length})`
                      : selectedProjects.length === 1
                      ? (enhancedProjects.find((p) => p.code === selectedProjects[0])?.name || selectedProjects[0])
                      : `Đang lọc ${selectedProjects.length} dự án`}
                  </span>
                </div>
                <span className="material-symbols-outlined text-[18px] text-slate-500 shrink-0">{isFilterOpen ? 'expand_less' : 'expand_more'}</span>
              </button>
              {selectedProjects.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedProjects([])}
                  title="Bỏ lọc, xem tất cả dự án"
                  className="h-[32px] px-2 bg-white border border-slate-300 rounded-none text-slate-500 hover:text-rose-600 hover:border-rose-300 cursor-pointer flex items-center justify-center"
                >
                  <span className="material-symbols-outlined text-[15px]">close</span>
                </button>
              )}
            </div>
            
            {isFilterOpen && (
              <div className="absolute top-full right-0 mt-1 w-88 max-w-[calc(100vw-24px)] bg-white border border-slate-300 shadow-xl rounded-none z-50 overflow-hidden flex flex-col">
                <div className="px-3 py-2 border-b border-slate-200 flex justify-between items-center bg-slate-100/80">
                  <span className="font-bold text-xs uppercase tracking-tight text-slate-900">Chọn dự án hiển thị</span>
                  <div className="flex items-center gap-2 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setSelectedProjects([])}
                      className={`cursor-pointer hover:underline ${selectedProjects.length === 0 ? 'text-[#002060] font-bold' : 'text-slate-600'}`}
                    >
                      Tất cả
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedProjects(
                          enhancedProjects
                            .filter((p) => p.status !== 'completed' && p.status !== 'on_hold')
                            .map((p) => p.code)
                        )
                      }
                      className="text-[#002060] hover:underline cursor-pointer"
                    >
                      Đang làm
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedProjects(
                          enhancedProjects.filter((p) => p.status === 'completed').map((p) => p.code)
                        )
                      }
                      className="text-emerald-700 hover:underline cursor-pointer"
                    >
                      Hoàn thành
                    </button>
                  </div>
                </div>
                <div className="p-2 border-b border-slate-200 bg-white">
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[16px]">search</span>
                    <input 
                      type="text" 
                      placeholder="Tìm theo tên hoặc mã dự án..." 
                      className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-none text-xs focus:outline-none focus:border-[#002060]"
                      value={projectSearchQuery}
                      onChange={(e) => setProjectSearchQuery(e.target.value)}
                    />
                  </div>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {enhancedProjects.length === 0 ? (
                    <div className="p-4 text-center text-slate-500 text-xs">Chưa có dự án nào</div>
                  ) : (
                    (() => {
                      const q = projectSearchQuery.trim().toLowerCase();
                      const filteredList = enhancedProjects.filter(
                        (p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
                      );
                      if (filteredList.length === 0) {
                        return <div className="p-4 text-center text-slate-500 text-xs">Không tìm thấy dự án</div>;
                      }
                      return filteredList.map((proj) => {
                        const checked = selectedProjects.includes(proj.code);
                        return (
                          <div key={proj.code} className={`flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 ${checked ? 'bg-blue-50/40' : ''}`}>
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <input 
                                type="checkbox" 
                                className="w-3.5 h-3.5 rounded-none border-slate-300 text-[#002060] focus:ring-[#002060] shrink-0 cursor-pointer"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedProjects([...selectedProjects, proj.code]);
                                  } else {
                                    setSelectedProjects(selectedProjects.filter((c) => c !== proj.code));
                                  }
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedProjects([proj.code]);
                                  setIsFilterOpen(false);
                                }}
                                className="text-left text-xs font-medium text-slate-800 hover:text-[#002060] hover:underline truncate cursor-pointer flex-1"
                                title={`Bấm để xem riêng dự án: ${proj.name}`}
                              >
                                {proj.name}
                              </button>
                            </div>
                            <span className="text-[10.5px] font-bold text-slate-500 tabular-nums shrink-0">
                              {Math.round(proj.progress || 0)}%
                            </span>
                          </div>
                        );
                      });
                    })()
                  )}
                </div>
                <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 font-medium">
                    Đang chọn: <b className="text-slate-900">{selectedProjects.length === 0 ? `Tất cả (${enhancedProjects.length})` : `${selectedProjects.length} dự án`}</b>
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsFilterOpen(false)}
                    className="px-3 py-1 bg-[#002060] text-white font-bold text-[11px] rounded-none cursor-pointer hover:bg-blue-900"
                  >
                    Xong
                  </button>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={handleExportDashboardExcel}
              disabled={isExportingExcel}
              className="h-[32px] px-3 bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold rounded-none inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
              title="Xuất báo cáo tổng hợp Excel (.xlsx)"
            >
              <span className="material-symbols-outlined text-[15px]">download</span>
              <span>{isExportingExcel ? 'Đang xuất...' : 'Xuất Excel'}</span>
            </button>
          </div>
      </section>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-0 md:p-2 md:bg-[#f1f5f9] space-y-0 md:space-y-2 w-full min-w-0 max-w-full">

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
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#002060]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" />
                  {topMetrics.activeProjects} đang làm
                </span>
                <span className="material-symbols-outlined text-slate-500 text-base">expand_more</span>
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
                      <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-sm">search</span>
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
                      <div className="p-4 text-center text-slate-500 text-xs">Không tìm thấy dự án</div>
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
                            <span className="text-[10px] text-slate-500 font-mono">Mã: {proj.code}</span>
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
                      ? isOpsErp
                        ? 'border-[#932616] text-[#932616] font-bold bg-[#F3F4F6]'
                        : 'border-[#002060] text-[#002060] font-bold bg-blue-50/30'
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
              dashboardLayoutMode === 'operational' ? (
              <div className="space-y-3">
                {/* 3 Compact KPI Cards (Mockup style) */}
                <div className="grid grid-cols-3 gap-2">
                  <div onClick={() => navigate('/projects')} className="bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col justify-between cursor-pointer active:scale-98 transition-all">
                    <div className="text-[10px] font-semibold text-slate-600 truncate">Tiến độ tổng</div>
                    <div className="font-display text-lg font-extrabold tabular-nums text-slate-900 mt-1">{avgProjectProgress}%</div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                      <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${avgProjectProgress}%` }} />
                    </div>
                  </div>
                  <div onClick={() => navigate('/my-tasks')} className="bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col justify-between cursor-pointer active:scale-98 transition-all">
                    <div className="text-[10px] font-semibold text-slate-600 truncate">Công việc</div>
                    <div className="font-display text-lg font-extrabold tabular-nums text-slate-900 mt-1">
                      {topMetrics.completedTasksCount}/{topMetrics.totalTasksCount}
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                      <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${topMetrics.taskPercent}%` }} />
                    </div>
                  </div>
                  <div onClick={() => navigate('/cost-plan?tab=EXPENSE')} className="bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col justify-between cursor-pointer active:scale-98 transition-all">
                    <div className="text-[10px] font-semibold text-slate-600 truncate">Chi phí</div>
                    <div className="font-display text-base font-extrabold tabular-nums text-slate-900 mt-1 truncate">
                      {(() => {
                      const v = Number(topMetrics.totalActualCost || 0);
                      const abs = Math.abs(v);
                      if (abs >= 1e9) return `${(v / 1e9).toFixed(2)} tỷ`;
                      if (abs >= 1e6) return `${(v / 1e6).toFixed(1)} tr`;
                      return formatMoneyMobile(v);
                    })()}
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                      <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${Math.min(100, topMetrics.costPercent || 0)}%` }} />
                    </div>
                  </div>
                </div>

                {/* Nhiệm vụ ưu tiên */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-xs font-extrabold text-slate-900">Nhiệm vụ ưu tiên</h3>
                    <button type="button" onClick={() => navigate('/my-tasks')} className="text-[11px] font-semibold text-[#2563EB]">
                      Xem tất cả →
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {tasks
                      .filter((t) => !isTaskSectionHeaderItem(t) && (targetCodes.length === 0 || targetCodes.includes(t.projectCode)))
                      .slice(0, 4)
                      .map((t) => {
                        const done = isTaskActuallyDone(t);
                        const prog = getTaskEffectiveProgress(t);
                        const statusText = done ? 'Hoàn thành' : prog > 0 ? 'Đang làm' : 'Chờ xử lý';
                        const statusTextCls = done
                          ? 'text-emerald-700'
                          : prog > 0
                          ? 'text-[#2563EB]'
                          : 'text-amber-700';
                        const statusDotCls = done
                          ? 'bg-emerald-600'
                          : prog > 0
                          ? 'bg-[#2563EB]'
                          : 'bg-amber-500';
                        return (
                          <div
                            key={t.id}
                            onClick={() => navigate(`/projects/${encodeURIComponent(t.projectCode)}/tasks`)}
                            className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-900 truncate">{t.name}</div>
                              <span className={`inline-flex items-center gap-1.5 mt-0.5 text-[11px] font-semibold ${statusTextCls}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${statusDotCls}`} />
                                {statusText}
                              </span>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[10.5px] font-medium text-slate-600 tabular-nums">
                                {t.dueDate ? String(t.dueDate).slice(0, 10) : '—'}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate max-w-[90px]">
                                {String(t.assignedEngineerName || '').split('|')[0] || 'Chưa giao'}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    {tasks.filter((t) => !isTaskSectionHeaderItem(t) && (targetCodes.length === 0 || targetCodes.includes(t.projectCode))).length === 0 && (
                      <div className="py-3 text-center text-xs text-slate-500">Chưa có nhiệm vụ ưu tiên</div>
                    )}
                  </div>
                </div>

                {/* Báo cáo tiến độ nhanh */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="font-display text-xs font-extrabold text-slate-900">Báo cáo tiến độ nhanh</div>
                  <button
                    type="button"
                    onClick={() => navigate('/field-logs')}
                    className="w-full py-2 px-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg flex items-center justify-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] text-[#2563EB]">photo_camera</span>
                    <span>Camera &amp; GPS status check-in</span>
                  </button>
                </div>
              </div>
              ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div onClick={() => navigate('/projects')} className="bg-white border border-slate-200 border-l-3 border-l-[#2563EB] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Tổng dự án</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">{topMetrics.totalProjects}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-slate-800 font-bold">{topMetrics.activeProjects}</span> đang làm • <span className="text-emerald-700 font-bold">{topMetrics.completedProjects}</span> xong
                  </div>
                </div>
                <div onClick={() => navigate('/cost-plan')} className="bg-white border border-slate-200 border-l-3 border-l-[#6366F1] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Doanh thu thực tế</div>
                  <div className="text-base font-extrabold tabular-nums text-slate-900 leading-none truncate">{formatMoneyMobile(financialOverview.totalActualRev)}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    Dự toán: <span className="text-slate-700 font-bold">{formatMoneyMobile(financialOverview.totalEstimatedRev)}</span>
                  </div>
                </div>
                <div onClick={() => navigate('/cost-plan')} className="bg-white border border-slate-200 border-l-3 border-l-[#10B981] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Lợi nhuận tạm tính</div>
                  <div className={`text-base font-extrabold tabular-nums leading-none truncate ${financialOverview.totalEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatMoneyMobile(financialOverview.totalEstimatedProfit)}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    Biên lãi: <span className="font-bold text-slate-800">{financialOverview.profitMargin}%</span>
                  </div>
                </div>
                <div onClick={() => navigate('/cost-plan?tab=EXPENSE')} className="bg-white border border-slate-200 border-l-3 border-l-[#F59E0B] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Đã chi / Tồn quỹ</div>
                  <div className="text-base font-extrabold tabular-nums text-slate-900 leading-none truncate">{formatMoneyMobile(topMetrics.totalExpenseSpent)}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    Tồn: <span className={`font-bold ${topMetrics.totalExpenseBalance >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatMoneyMobile(topMetrics.totalExpenseBalance)}</span>
                  </div>
                </div>
                <div onClick={() => setIsAttendanceModalOpen(true)} className="bg-white border border-slate-200 border-l-3 border-l-[#0EA5E9] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Chấm công hôm nay</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">
                    {topMetrics.attendanceTodayCount} <span className="text-xs font-semibold text-slate-500">/ {topMetrics.activeEngineers}</span>
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-slate-800 font-bold">{topMetrics.activeEngineers > 0 ? Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100) : 0}%</span> điểm danh
                  </div>
                </div>
                <div onClick={() => navigate('/document-tracking')} className="bg-white border border-slate-200 border-l-3 border-l-[#F43F5E] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Hồ sơ pháp lý</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">{topMetrics.totalDocs}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-emerald-700 font-bold">{topMetrics.completedDocs}</span> đã hoàn thành
                  </div>
                </div>
                <div onClick={() => navigate('/materials')} className="bg-white border border-slate-200 border-l-3 border-l-[#8B5CF6] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Kho & Vật tư</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">{scopedInventoryCounts.materialsCount}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-slate-800 font-bold">{scopedInventoryCounts.purchasingCount}</span> đơn thu mua
                  </div>
                </div>
                <div onClick={() => navigate('/personnel')} className="bg-white border border-slate-200 border-l-3 border-l-[#14B8A6] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[82px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider truncate">Nhân sự</div>
                  <div className="text-xl font-extrabold tabular-nums text-slate-900 leading-none">{engineers.length}</div>
                  <div className="text-[10px] font-semibold text-slate-500 truncate mt-1">
                    <span className="text-slate-800 font-bold">{topMetrics.activeEngineers}</span> đang hoạt động
                  </div>
                </div>
              </div>
              )
            )}

            {mobileKpiTab === 'tasks' && (
              dashboardLayoutMode === 'operational' ? (
                <div className="space-y-3">
                  {/* Filter pills */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scrollbar">
                    {[
                      { key: 'ALL', label: `Tất cả (${myTaskStats.total})` },
                      { key: 'IN_PROGRESS', label: `Đang làm (${myTaskStats.inProgress})` },
                      { key: 'DONE', label: `Đã xong (${myTaskStats.completed})` },
                      { key: 'OVERDUE', label: `Trễ hạn (${myTaskStats.overdue})` },
                    ].map((pill) => (
                      <button
                        key={pill.key}
                        type="button"
                        onClick={() => setMobileTaskFilter(pill.key as any)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap border transition-colors ${
                          mobileTaskFilter === pill.key
                            ? 'bg-[#002060] text-white border-[#002060]'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>

                  {/* Task cards list */}
                  <div className="space-y-2">
                    {(() => {
                      const todayStr = new Date().toISOString().slice(0, 10);
                      const filtered = tasks
                        .filter((t) => !t.isSectionHeader)
                        .filter((t) => {
                          const pct = Math.min(100, Math.round(getTaskEffectiveProgress(t) * 100));
                          const isDone = t.isDone || t.status === 'Hoàn thành' || pct >= 100;
                          const isOverdue = !isDone && t.dueDate && String(t.dueDate).slice(0, 10) < todayStr;
                          if (mobileTaskFilter === 'DONE') return isDone;
                          if (mobileTaskFilter === 'OVERDUE') return isOverdue;
                          if (mobileTaskFilter === 'IN_PROGRESS') return !isDone;
                          return true;
                        })
                        .slice(0, 5);
                      if (filtered.length === 0) {
                        return (
                          <div className="bg-white border border-slate-200 rounded-xl p-4 text-center text-xs text-slate-400">
                            Không có công việc phù hợp.
                          </div>
                        );
                      }
                      return filtered.map((t) => {
                        const pct = Math.min(100, Math.round(getTaskEffectiveProgress(t) * 100));
                        const isDone = t.isDone || t.status === 'Hoàn thành' || pct >= 100;
                        return (
                          <div
                            key={t.id}
                            onClick={() => navigate(`/projects/${t.projectCode || ''}/tasks`)}
                            className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 active:bg-slate-50 cursor-pointer"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 line-clamp-1">{t.name}</div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {projects.find(p => p.code === t.projectCode || p.id === t.projectCode)?.name || t.projectCode || 'Dự án'}
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 border ${
                                  isDone
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}
                              >
                                {isDone ? 'Đã hoàn thành' : t.status || 'Đang làm'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] font-bold text-slate-700 w-9">{pct}%</span>
                              <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${isDone ? 'bg-emerald-500' : 'bg-blue-600'}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="text-[10px] font-semibold text-slate-500">{formatTaskPriorityVi(t.priority)}</span>
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('/my-tasks')}
                    className="w-full py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 active:bg-slate-50"
                  >
                    <span className="material-symbols-outlined text-[16px]">add</span>
                    Xem tất cả / Tạo công việc
                  </button>
                </div>
              ) : (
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
              )
            )}

            {mobileKpiTab === 'finance' && (
              dashboardLayoutMode === 'operational' ? (
                <div className="space-y-3">
                  {/* 3 Stacked Summary Cards */}
                  <div className="space-y-2">
                    <div
                      onClick={() => navigate('/cost-plan?tab=EXPENSE')}
                      className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between active:bg-slate-50"
                    >
                      <span className="text-xs font-medium text-slate-500">Tổng đã chi</span>
                      <span className="text-base font-extrabold font-mono text-slate-900 tabular-nums">
                        {formatMoneyMobile(financialOverview.totalActualCosts || topMetrics.totalExpenseSpent)}
                      </span>
                    </div>
                    <div
                      onClick={() => navigate('/cost-plan?tab=FINANCE')}
                      className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between active:bg-slate-50"
                    >
                      <span className="text-xs font-medium text-slate-500">Quỹ dự kiến / Thu</span>
                      <span className="text-base font-extrabold font-mono text-[#002060] tabular-nums">
                        {formatMoneyMobile(financialOverview.totalApprovedRev || topMetrics.totalExpenseFund)}
                      </span>
                    </div>
                    <div
                      onClick={() => navigate('/cost-plan?tab=PROFIT')}
                      className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between active:bg-slate-50"
                    >
                      <span className="text-xs font-medium text-slate-500">Thực thu quỹ</span>
                      <span className="text-base font-extrabold font-mono text-emerald-700 tabular-nums">
                        {formatMoneyMobile(financialOverview.totalCashInflow)}
                      </span>
                    </div>
                  </div>

                  {/* Recent Expenses */}
                  <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="text-xs font-bold text-slate-900">Chi phí phát sinh gần đây</div>
                    {expenses.slice(0, 3).length === 0 ? (
                      <div className="text-xs text-slate-400 py-2">Chưa có khoản chi nào.</div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {expenses.slice(0, 3).map((e: any, idx: number) => (
                          <div
                            key={e.id || idx}
                            onClick={() => navigate('/cost-plan?tab=EXPENSE')}
                            className="py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-800 truncate">{e.description || e.content || 'Chi phí'}</div>
                              <div className="text-[11px] font-mono text-slate-700 font-bold">
                                {formatMoneyMobile(Number(e.totalAmount || 0))}
                              </div>
                            </div>
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                              Đã chi
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('/cost-plan?tab=PAYMENT_REQUEST')}
                    className="w-full py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 active:bg-slate-50"
                  >
                    <span className="material-symbols-outlined text-[16px]">add</span>
                    Tạo đề xuất chi / tạm ứng
                  </button>
                </div>
              ) : (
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
              )
            )}

            {mobileKpiTab === 'attendance' && (
              dashboardLayoutMode === 'operational' ? (
                <div className="space-y-3">
                  {/* Monthly Attendance & Engineers Card */}
                  <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                      <span>Điểm danh hôm nay</span>
                      <span className="text-slate-500 font-normal">{user?.name || ''}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div>
                        <div className="text-[11px] text-slate-500">Đã điểm danh</div>
                        <div className="text-base font-extrabold font-mono text-slate-900">
                          {topMetrics.attendanceTodayCount}/{topMetrics.activeEngineers}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Tỷ lệ có mặt</div>
                        <div className="text-base font-extrabold font-mono text-emerald-700">
                          {topMetrics.activeEngineers > 0 ? Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100) : 0}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Dự án</div>
                        <div className="text-base font-extrabold font-mono text-[#002060]">{topMetrics.activeProjects}</div>
                      </div>
                    </div>
                  </div>

                  {/* Quick Payroll & Attendance Actions */}
                  <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                    <div className="text-xs font-bold text-slate-900">Bảng công &amp; Phiếu lương</div>
                    <button
                      type="button"
                      onClick={() => navigate('/settings?tab=personal&sub=payroll')}
                      className="w-full py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 active:bg-slate-100"
                    >
                      Xem chi tiết phiếu lương
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('/attendance?tab=adjustment')}
                      className="py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 active:bg-slate-50"
                    >
                      Giải trình chấm công
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/attendance?tab=attendance')}
                      className="py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 active:bg-slate-50"
                    >
                      Chấm công / OT
                    </button>
                  </div>
                </div>
              ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div onClick={() => navigate('/attendance?tab=attendance')} className="bg-white border border-slate-200 border-l-3 border-l-[#0284C7] rounded-lg p-3 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-98 transition-all min-h-[80px]">
                  <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">ĐÃ ĐIỂM DANH</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#002060] leading-none">{topMetrics.attendanceTodayCount} <span className="text-xs font-semibold text-slate-500">/{topMetrics.activeEngineers}</span></div>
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
              )
            )}

            {mobileKpiTab === 'documents' && (
              dashboardLayoutMode === 'operational' ? (
                <div className="space-y-3">
                  {/* Profile Card */}
                  <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-blue-50 text-[#002060] font-bold flex items-center justify-center border border-slate-200 shrink-0">
                      {(user?.name || user?.username || 'U').charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">{user?.name || user?.username || '-'}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {user?.title || user?.role || 'Nhân sự'} · {topMetrics.totalDocs} hồ sơ · {materials?.length || 0} mã VT
                      </div>
                    </div>
                  </div>

                  {/* Quick Links */}
                  <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {[
                      { icon: 'folder_open', label: `Hồ sơ dự án (${topMetrics.totalDocs})`, path: '/document-tracking' },
                      { icon: 'event_busy', label: 'Đăng ký xin nghỉ phép', path: '/settings?tab=personal&sub=leave' },
                      { icon: 'inventory_2', label: `Kho & Vật tư (${materials?.length || 0})`, path: '/material-tracking' },
                      { icon: 'badge', label: 'Cập nhật thông tin cá nhân', path: '/settings?tab=personal' },
                    ].map((row) => (
                      <button
                        key={row.label}
                        type="button"
                        onClick={() => navigate(row.path)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-800 active:bg-slate-50"
                      >
                        <span className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[16px] text-slate-500">{row.icon}</span>
                          {row.label}
                        </span>
                        <span className="material-symbols-outlined text-[16px] text-slate-400">chevron_right</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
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
              )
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
                          <span className="font-bold text-[#002060] truncate max-w-[160px]">
                            {projects.find(p => p.code === t.projectCode || p.id === t.projectCode)?.name || t.projectCode || 'Dự án'}
                          </span>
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
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 ${
                        t.status === 'Hoàn thành'
                          ? 'text-emerald-700'
                          : 'text-[#002060]'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${
                          t.status === 'Hoàn thành' ? 'bg-emerald-600' : 'bg-[#2563EB]'
                        }`} />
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

        {/* TOP FIXED DESKTOP AREA: 4 Core KPIs + 4-Item Operational Bar */}
        <div className="hidden md:block space-y-2 w-full min-w-0">
          {/* Hàng 1: 4 Khối KPI cốt lõi */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 w-full min-w-0">
            {/* Khối 1: Doanh thu thực tế */}
            <div
              onClick={() => {
                setHealthFilter('HAS_REV');
                document.getElementById('project-health-table')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="bg-white border border-slate-300/80 border-l-[3px] border-l-[#002060] rounded-none p-4 hover:border-slate-400 transition-colors cursor-pointer flex flex-col justify-between min-w-0"
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 truncate">Doanh thu thực tế</h3>
                <span className="material-symbols-outlined text-[16px] text-slate-500 shrink-0">contract</span>
              </div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums truncate" title={formatCurrency(financialOverview.totalActualRev)}>
                {formatCurrency(financialOverview.totalActualRev)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 truncate">
                Dự toán: <span className="font-semibold text-slate-700 tabular-nums">{formatCurrency(financialOverview.totalEstimatedRev)}</span> · Đã thu: <span className="font-bold text-slate-800 tabular-nums">{formatCurrency(financialOverview.totalCashInflow)}</span>
              </div>
            </div>

            {/* Khối 2: Lợi nhuận tạm tính */}
            <div
              onClick={() => {
                if (financialOverview.totalEstimatedProfit < 0) {
                  setHealthFilter('LOSS');
                  setHealthSort({ key: 'profit', dir: 'asc' });
                } else {
                  setHealthFilter('ALL');
                  setHealthSort({ key: 'profit', dir: 'desc' });
                }
                document.getElementById('project-health-table')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className={`bg-white border border-slate-300/80 border-l-[3px] ${financialOverview.totalEstimatedProfit >= 0 ? 'border-l-emerald-600' : 'border-l-rose-600'} rounded-none p-4 hover:border-slate-400 transition-colors cursor-pointer flex flex-col justify-between min-w-0`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 truncate">Lợi nhuận tạm tính</h3>
                <span className="material-symbols-outlined text-[16px] text-slate-500 shrink-0">trending_up</span>
              </div>
              <div className={`text-2xl font-extrabold tabular-nums truncate ${financialOverview.totalEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`} title={formatCurrency(financialOverview.totalEstimatedProfit)}>
                {formatCurrency(financialOverview.totalEstimatedProfit)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 truncate">
                Biên lãi: <span className="font-bold text-slate-800 tabular-nums">{financialOverview.profitMargin}%</span> · Phải thu: <span className="tabular-nums">{formatCurrency(financialOverview.totalReceivables)}</span>
              </div>
            </div>

            {/* Khối 3: Đã chi / Tồn quỹ */}
            <div
              onClick={() => {
                document.getElementById('personnel-cost-summary')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className={`bg-white border border-slate-300/80 border-l-[3px] ${topMetrics.totalExpenseBalance >= 0 ? 'border-l-[#002060]' : 'border-l-rose-600'} rounded-none p-4 hover:border-slate-400 transition-colors cursor-pointer flex flex-col justify-between min-w-0`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 truncate">Đã chi / Tồn quỹ</h3>
                <span className="material-symbols-outlined text-[16px] text-slate-500 shrink-0">account_balance_wallet</span>
              </div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums truncate" title={formatCurrency(topMetrics.totalExpenseSpent)}>
                {formatCurrency(topMetrics.totalExpenseSpent)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 truncate" title={`Tồn quỹ: ${formatCurrency(topMetrics.totalExpenseBalance)}`}>
                Tồn quỹ: <span className={`font-bold tabular-nums ${topMetrics.totalExpenseBalance >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatCurrency(topMetrics.totalExpenseBalance)}</span>
              </div>
            </div>

            {/* Khối 4: Dự án đang triển khai */}
            <div
              onClick={() => {
                setHealthFilter('ALL');
                document.getElementById('project-health-table')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="bg-white border border-slate-300/80 border-l-[3px] border-l-[#002060] rounded-none p-4 hover:border-slate-400 transition-colors cursor-pointer flex flex-col justify-between min-w-0"
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 truncate">Dự án đang triển khai</h3>
                <span className="material-symbols-outlined text-[16px] text-slate-500 shrink-0">monitoring</span>
              </div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums truncate">
                {topMetrics.activeProjects} <span className="text-base font-bold text-slate-500">/ {topMetrics.totalProjects}</span>
              </div>
              <div className="mt-1.5 text-xs text-slate-500 truncate">
                TB tiến độ: <span className="font-bold text-slate-800 tabular-nums">{avgProjectProgress}%</span> · <span className="text-emerald-700 font-semibold">{topMetrics.completedProjects}</span> hoàn thành
              </div>
            </div>
          </div>

          {/* Hàng 2: Thanh 4 chỉ số vận hành */}
          <div className="grid grid-cols-4 bg-white border border-slate-300/80 rounded-none divide-x divide-slate-200">
            <button
              type="button"
              onClick={() => setIsAttendanceModalOpen(true)}
              className="py-2 px-4 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer text-left text-xs min-w-0"
            >
              <span className="text-slate-500 font-medium truncate">Chấm công hôm nay</span>
              <span className="font-bold text-slate-900 tabular-nums shrink-0">
                {topMetrics.attendanceTodayCount}/{topMetrics.activeEngineers}{' '}
                <span className="text-slate-500 font-semibold">
                  ({topMetrics.activeEngineers > 0 ? Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100) : 0}%)
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/document-tracking')}
              className="py-2 px-4 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer text-left text-xs min-w-0"
            >
              <span className="text-slate-500 font-medium truncate">Hồ sơ pháp lý</span>
              <span className="font-bold text-slate-900 tabular-nums shrink-0">
                {topMetrics.totalDocs}{' '}
                <span className="text-slate-500 font-semibold">({topMetrics.completedDocs} xong)</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/materials')}
              className="py-2 px-4 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer text-left text-xs min-w-0"
            >
              <span className="text-slate-500 font-medium truncate">Kho & Vật tư</span>
              <span className="font-bold text-slate-900 tabular-nums shrink-0">
                {scopedInventoryCounts.materialsCount}{' '}
                <span className="text-slate-500 font-semibold">({scopedInventoryCounts.purchasingCount.toLocaleString('vi-VN')} đơn)</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/personnel')}
              className="py-2 px-4 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer text-left text-xs min-w-0"
            >
              <span className="text-slate-500 font-medium truncate">Nhân sự</span>
              <span className="font-bold text-slate-900 tabular-nums shrink-0">
                {topMetrics.activeEngineers} <span className="text-slate-500 font-semibold">hoạt động</span>
              </span>
            </button>
          </div>
        </div>

        {displayEnhancedProjects.length === 0 ? (
          <div className="text-center py-16 bg-white border border-slate-200 rounded-none">
            <span className="material-symbols-outlined text-5xl text-slate-300">folder_open</span>
            <h3 className="mt-3 font-bold text-slate-700">Chưa có dự án nào</h3>
          </div>
        ) : (() => {
          const allAlerts = combinedRiskAlerts;
          const counts = {
            ALL: allAlerts.length,
            FINANCE: allAlerts.filter((a) => a.kind === 'FINANCE').length,
            APPROVAL: allAlerts.filter((a) => a.kind === 'APPROVAL').length,
            TASK: allAlerts.filter((a) => a.kind === 'TASK').length,
            DOC: allAlerts.filter((a) => a.kind === 'DOC').length,
            MATERIAL: allAlerts.filter((a) => a.kind !== 'TASK' && a.kind !== 'DOC' && a.kind !== 'FINANCE' && a.kind !== 'APPROVAL').length,
          };
          const filteredAlerts = (() => {
            if (alertFilter === 'ALL') {
              // Cân đối tab Tất cả: lấy tối đa 3 cảnh báo Tài chính + tối đa 3 Duyệt treo + toàn bộ Việc/Hồ sơ/Kho
              const topFinance = allAlerts.filter((a) => a.kind === 'FINANCE').slice(0, 3);
              const topApproval = allAlerts.filter((a) => a.kind === 'APPROVAL').slice(0, 3);
              const others = allAlerts.filter((a) => a.kind !== 'FINANCE' && a.kind !== 'APPROVAL');
              return [...topFinance, ...topApproval, ...others];
            }
            if (alertFilter === 'FINANCE') return allAlerts.filter((a) => a.kind === 'FINANCE');
            if (alertFilter === 'APPROVAL') return allAlerts.filter((a) => a.kind === 'APPROVAL');
            if (alertFilter === 'TASK') return allAlerts.filter((a) => a.kind === 'TASK');
            if (alertFilter === 'DOC') return allAlerts.filter((a) => a.kind === 'DOC');
            return allAlerts.filter((a) => a.kind !== 'TASK' && a.kind !== 'DOC' && a.kind !== 'FINANCE' && a.kind !== 'APPROVAL');
          })();
          const visibleAlerts = showAllAlerts ? filteredAlerts : filteredAlerts.slice(0, 10);

          const getAlertMeta = (alert: any) => {
            const isFinance = alert.kind === 'FINANCE';
            const isApproval = alert.kind === 'APPROVAL';
            const isTask = alert.kind === 'TASK';
            const isDoc = alert.kind === 'DOC';
            const typeLabel = isFinance
              ? alert.subKind === 'FUND' ? 'Âm quỹ' : 'Âm lãi'
              : isApproval
              ? 'Duyệt treo'
              : isTask ? 'Công việc' : isDoc ? 'Hồ sơ' : 'Kho VT';
            const typeBadgeCls = isFinance
              ? 'text-rose-700'
              : isApproval
              ? 'text-amber-700'
              : isTask
              ? 'text-indigo-700'
              : isDoc
              ? 'text-blue-700'
              : 'text-amber-700';

            let overdueDays = 0;
            if (alert.ref_date && (isTask || isDoc)) {
              const refMs = new Date(String(alert.ref_date).slice(0, 10)).getTime();
              const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();
              if (Number.isFinite(refMs) && refMs < todayMs) {
                overdueDays = Math.floor((todayMs - refMs) / 86400000);
              }
            }
            const isMaterial = !isTask && !isDoc && !isFinance && !isApproval;
            const borderLeftCls = isFinance
              ? 'border-l-2 border-l-rose-600'
              : isApproval
              ? 'border-l-2 border-l-amber-600'
              : isMaterial
              ? 'border-l-2 border-l-amber-500'
              : overdueDays > 0
              ? 'border-l-2 border-l-rose-500'
              : 'border-l-2 border-l-slate-200';

            const navigateTarget = () => {
              if (isFinance) {
                if (alert.subKind === 'LOSS' && alert.projectCode) {
                  navigate(`/projects/${encodeURIComponent(alert.projectCode)}/cost-plan?tab=PROFIT`);
                } else {
                  document.getElementById('personnel-cost-summary')?.scrollIntoView({ behavior: 'smooth' });
                }
              } else if (isApproval) {
                if (alert.subKind === 'LEAVE') navigate('/attendance?tab=leave');
                else if (alert.projectCode) navigate(`/projects/${encodeURIComponent(alert.projectCode)}/cost-plan?tab=PAYMENT_REQUEST`);
                else navigate('/projects');
              } else if (isTask) navigate('/tasks-overview');
              else if (isDoc) navigate('/document-tracking');
              else navigate('/materials?tab=overview');
            };

            return { typeLabel, typeBadgeCls, overdueDays, isMaterial, isFinance, isApproval, borderLeftCls, navigateTarget };
          };

          const riskAlertsCard = (
            <div className="bg-white border border-slate-300/80 rounded-none flex flex-col min-w-0 h-full">
              <div className="px-4 py-2.5 border-b border-slate-200 border-l-4 border-l-[#002060] bg-slate-100/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-xs font-extrabold text-slate-900 uppercase tracking-tight truncate">
                    5. Cảnh báo rủi ro cần xử lý ({counts.ALL})
                  </h2>
                  {overviewLoading && (
                    <span className="text-[10.5px] text-slate-500">Đang tải...</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {([
                    { key: 'ALL', label: 'Tất cả', count: counts.ALL },
                    { key: 'FINANCE', label: 'Tài chính', count: counts.FINANCE },
                    { key: 'APPROVAL', label: 'Duyệt treo', count: counts.APPROVAL },
                    { key: 'TASK', label: 'Việc', count: counts.TASK },
                    { key: 'DOC', label: 'Hồ sơ', count: counts.DOC },
                    { key: 'MATERIAL', label: 'Kho', count: counts.MATERIAL },
                  ] as const).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => { setAlertFilter(tab.key); setShowAllAlerts(false); }}
                      className={`pb-0.5 text-[11px] border-b-2 transition-colors cursor-pointer ${
                        alertFilter === tab.key
                          ? 'border-[#002060] text-[#002060] font-bold'
                          : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  ))}
                </div>
              </div>
              {overviewError ? (
                <div className="px-4 py-3 text-xs text-rose-600">{overviewError}</div>
              ) : visibleAlerts.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500">Không có cảnh báo rủi ro</div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto custom-scrollbar">
                  {visibleAlerts.map((alert) => {
                    const meta = getAlertMeta(alert);
                    return (
                      <div
                        key={`${alert.kind}-${alert.id}`}
                        onClick={meta.navigateTarget}
                        className={`px-4 py-2 hover:bg-slate-50 cursor-pointer space-y-0.5 ${meta.borderLeftCls}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className={`text-[10.5px] font-bold shrink-0 ${meta.typeBadgeCls}`}>
                              {meta.typeLabel}
                            </span>
                            <span className="text-xs font-semibold text-slate-800 truncate">{alert.title}</span>
                          </div>
                          <span className={`text-[10.5px] font-bold shrink-0 tabular-nums ${
                            meta.isMaterial
                              ? 'text-amber-800'
                              : meta.overdueDays > 0 || meta.isFinance
                              ? 'text-rose-700'
                              : 'text-slate-600'
                          }`}>
                            {meta.overdueDays > 0 ? `Quá ${meta.overdueDays} ngày` : alert.reason}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="truncate">{alert.project || '-'}</span>
                          {alert.ref_date ? (
                            <span className={`tabular-nums shrink-0 font-medium ${meta.isFinance ? 'text-slate-500' : 'text-rose-600'}`}>
                              {alert.ref_date}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                  {filteredAlerts.length > 10 && (
                    <button
                      type="button"
                      onClick={() => setShowAllAlerts((v) => !v)}
                      className="w-full py-2 text-[11px] font-bold text-[#002060] hover:bg-slate-50 cursor-pointer"
                    >
                      {showAllAlerts ? 'Thu gọn' : `Xem thêm (${filteredAlerts.length - 10})`}
                    </button>
                  )}
                </div>
              )}
            </div>
          );

          const cashflowForecastCard = (
            <div className="bg-white border border-slate-300/80 rounded-none flex flex-col min-w-0">
              <div className="px-4 py-2.5 border-b border-slate-200 border-l-4 border-l-[#002060] bg-slate-100/90 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-extrabold text-slate-900 uppercase tracking-tight">
                  Dự báo Dòng tiền 30 ngày tới
                </h2>
                <span className="text-[11px] font-medium text-slate-500">
                  Hồ sơ đầu ra/vào + YCTT đến hạn
                </span>
              </div>
              {cashflowForecast30d.totalInflow30d === 0 && cashflowForecast30d.totalOutflow30d === 0 ? (
                <div className="px-4 py-5 text-center text-xs text-slate-500">
                  Chưa có khoản thu/chi đến hạn trong 30 ngày tới
                </div>
              ) : (
                <div className="p-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="border border-slate-200 bg-slate-50/70 px-3 py-2 rounded-none">
                      <div className="text-[10.5px] font-bold uppercase text-slate-500">Thu dự kiến 30N</div>
                      <div className="text-sm font-extrabold text-emerald-700 tabular-nums mt-0.5">
                        {formatCurrency(cashflowForecast30d.totalInflow30d)}
                      </div>
                    </div>
                    <div className="border border-slate-200 bg-slate-50/70 px-3 py-2 rounded-none">
                      <div className="text-[10.5px] font-bold uppercase text-slate-500">Chi dự kiến 30N</div>
                      <div className="text-sm font-extrabold text-rose-600 tabular-nums mt-0.5">
                        {formatCurrency(cashflowForecast30d.totalOutflow30d)}
                      </div>
                    </div>
                    <div className="border border-slate-200 bg-slate-50/70 px-3 py-2 rounded-none">
                      <div className="text-[10.5px] font-bold uppercase text-slate-500">Cân đối ròng</div>
                      <div className={`text-sm font-extrabold tabular-nums mt-0.5 ${cashflowForecast30d.netForecast30d >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {formatCurrency(cashflowForecast30d.netForecast30d)}
                      </div>
                    </div>
                  </div>
                  <div className="overflow-x-auto border border-slate-200">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 text-[10.5px] uppercase font-bold text-slate-600">
                          <th className="py-1.5 px-3 text-left">Kỳ dự báo</th>
                          <th className="py-1.5 px-3 text-right">Thu dự kiến</th>
                          <th className="py-1.5 px-3 text-right">Chi dự kiến</th>
                          <th className="py-1.5 px-3 text-right">Chênh lệch</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {cashflowForecast30d.weeks.map((w) => {
                          const net = w.inflow - w.outflow;
                          const isDeficit = w.outflow > w.inflow;
                          return (
                            <tr key={w.key} className={isDeficit ? 'bg-rose-50/40' : 'hover:bg-slate-50'}>
                              <td className="py-1.5 px-3 font-semibold text-slate-800 whitespace-nowrap">{w.label}</td>
                              <td className="py-1.5 px-3 text-right tabular-nums font-medium text-emerald-700 whitespace-nowrap">
                                {formatCurrency(w.inflow)}
                              </td>
                              <td className="py-1.5 px-3 text-right tabular-nums font-medium text-rose-600 whitespace-nowrap">
                                {formatCurrency(w.outflow)}
                              </td>
                              <td className={`py-1.5 px-3 text-right tabular-nums font-bold whitespace-nowrap ${net >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                {formatCurrency(net)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          );

          const pnlTableCard = (
            <div ref={tablesSectionRef} id="profit-summary-table" className="bg-white border border-slate-200 rounded-none p-0 space-y-0">
              {tablesLoading && (
                <div className="px-4 py-2 flex items-center gap-2 text-xs text-slate-500 border-b border-slate-100">
                  <span className="w-3.5 h-3.5 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
                  <span>Đang tải dữ liệu bảng tổng hợp...</span>
                </div>
              )}
              <div
                onClick={() => setShowProfitTable((v) => !v)}
                className="flex items-center justify-between border-b border-slate-200 bg-slate-50/60 px-4 py-2.5 cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-slate-500 text-lg leading-none">
                    {showProfitTable ? 'keyboard_arrow_down' : 'keyboard_arrow_right'}
                  </span>
                  <h2 className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                    Bảng Tổng Hợp Doanh Thu & Lợi Nhuận Theo Dự Án
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                  {projectPnLData.length} dự án có phát sinh
                </span>
              </div>
              {showProfitTable && (
                <>
                {/* Thanh Summary 4 ô & Bộ lọc nhanh */}
                <div className="px-3 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
                    <div className="bg-white border border-slate-200 rounded-none px-2.5 py-1.5">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">Tổng Doanh thu</span>
                      <span className="text-xs font-extrabold text-blue-700 tabular-nums">{formatCurrency(pnlSummary.totalRev)}</span>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-none px-2.5 py-1.5">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">Tổng Giá vốn / CP</span>
                      <span className="text-xs font-extrabold text-rose-600 tabular-nums">{formatCurrency(pnlSummary.totalCost)}</span>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-none px-2.5 py-1.5">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">Lợi nhuận tạm tính</span>
                      <span className={`text-xs font-extrabold tabular-nums ${pnlSummary.totalProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {formatCurrency(pnlSummary.totalProfit)}
                      </span>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-none px-2.5 py-1.5">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">Biên lãi chung</span>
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
                        className={`px-2.5 py-1 rounded-none text-[10.5px] font-bold border transition-colors cursor-pointer ${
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
                    <div className="py-6 px-3 text-center text-slate-500 text-xs italic">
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
                          ? { text: 'Chưa có DT', cls: 'text-amber-700' }
                          : rev === 0
                          ? { text: '-', cls: 'text-slate-500' }
                          : margin >= 0
                          ? { text: `Lãi ${margin}%`, cls: 'text-emerald-700' }
                          : { text: `Lỗ ${margin}%`, cls: 'text-rose-700' };

                      return (
                        <div
                          key={row.id || row.name || idx}
                          onClick={() => navigate(`/projects/${encodeURIComponent(row.code || row.name)}/cost-plan`)}
                          className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer"
                        >
                          {/* Row 1: STT + Name + Margin Badge */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span className="text-[11px] font-bold text-slate-400 tabular-nums shrink-0">
                                {rowNumber}.
                              </span>
                              <h4 className="text-[13.5px] font-bold text-slate-900 truncate">
                                {row.fullName || row.name}
                              </h4>
                            </div>
                            <span className={`text-[11px] font-bold tabular-nums shrink-0 ${marginBadge.cls}`}>
                              {marginBadge.text}
                            </span>
                          </div>

                          {/* Row 2: Financial Metrics Grid */}
                          <div className="grid grid-cols-3 gap-1 mt-2 text-[11px] font-mono bg-slate-50 p-2 rounded-lg border border-slate-100 tabular-nums">
                            <div>
                              <span className="text-slate-500 text-[10px] block">Doanh thu</span>
                              <b className="text-blue-700 font-bold">{formatMoneyMobile(rev)}</b>
                              {Number(row['Đã thu'] || 0) > 0 && (
                                <span className="block text-[9.5px] text-slate-500 font-normal">
                                  Đã thu: {formatMoneyMobile(Number(row['Đã thu']))}
                                </span>
                              )}
                            </div>
                            <div>
                              <span className="text-slate-500 text-[10px] block">Chi phí</span>
                              <b className="text-rose-600 font-bold">{formatMoneyMobile(cost)}</b>
                            </div>
                            <div>
                              <span className="text-slate-500 text-[10px] block">Lợi nhuận</span>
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
                          <td colSpan={6} className="py-6 text-center text-slate-500">Chưa có dữ liệu doanh thu / chi phí</td>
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
                              <td className="py-2 px-3 text-center text-slate-500 tabular-nums">{rowNumber}</td>
                              <td className="py-2 px-3 font-bold text-slate-800">{row.fullName || row.name}</td>
                              <td className="py-2 px-3 text-right tabular-nums text-blue-700 font-semibold">
                                <div>{formatCurrency(rev)}</div>
                                {Number(row['Đã thu'] || 0) > 0 && (
                                  <div className="text-[10px] text-slate-500 font-normal">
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
                                  <span className="text-slate-500">-</span>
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
          );

          const mesTelemetryStrip = (
            <BentoPanel
              title="Chỉ số Điều hành MES (5 Trụ cột)"
              subtitle="Bấm vào từng đồng hồ để xem chi tiết"
              bodyClassName="p-2"
            >
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                <TelemetryRingGauge
                  label="Tiến độ chung"
                  valuePct={avgProjectProgress}
                  color="#0284C7"
                  subLabel={`${displayEnhancedProjects.length} dự án`}
                  onClick={() => document.getElementById('project-health-table')?.scrollIntoView({ behavior: 'smooth' })}
                />
                <TelemetryRingGauge
                  label="Thu tiền CĐT"
                  valuePct={pnlSummary.totalRev > 0 ? Math.min(100, Math.round((pnlSummary.totalCollected / pnlSummary.totalRev) * 100)) : 0}
                  color="#059669"
                  subLabel={formatCurrency(pnlSummary.totalCollected)}
                  onClick={() => document.getElementById('profit-summary-table')?.scrollIntoView({ behavior: 'smooth' })}
                />
                <TelemetryRingGauge
                  label="Kiểm soát chi phí"
                  valuePct={pnlSummary.totalRev > 0 ? Math.max(0, Math.min(100, Math.round((1 - pnlSummary.totalCost / pnlSummary.totalRev) * 100))) : 0}
                  color="#0284C7"
                  accentColor="#EA580C"
                  subLabel={`Biên ${pnlSummary.margin}%`}
                  onClick={() => document.getElementById('profit-summary-table')?.scrollIntoView({ behavior: 'smooth' })}
                />
                <TelemetryRingGauge
                  label="Hồ sơ xong"
                  valuePct={docsCompletionPct}
                  color="#002060"
                  subLabel="Đầu ra & Đầu vào"
                  onClick={() => navigate('/document-tracking')}
                />
                <TelemetryRingGauge
                  label="Chấm công hôm nay"
                  valuePct={topMetrics.activeEngineers > 0 ? Math.min(100, Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100)) : 0}
                  color="#0284C7"
                  subLabel={`${topMetrics.attendanceTodayCount || 0}/${topMetrics.activeEngineers || 0} NS`}
                  onClick={() => navigate('/attendance')}
                />
              </div>
            </BentoPanel>
          );

          const operationalTasks = tasks
            .filter((t) => !isTaskSectionHeaderItem(t) && (targetCodes.length === 0 || targetCodes.includes(t.projectCode)))
            .slice(0, 10);

          const pendingApprovalPreview = [
            ...(pendingApprovalsData.fundRequests || []).filter((f: any) => ['PENDING_CHECK', 'CHECKED_WAITING_APPROVAL', 'APPROVED_WAITING_ACCOUNTING', 'ACCOUNTING_PROCESSING'].includes(f.status)).map((f: any) => ({
              id: `f-${f.id}`,
              title: `Yêu cầu cấp quỹ ${f.code || ''}`.trim(),
              sub: `${f.creatorName || 'Nhân sự'} · ${formatCurrency(Number(f.amount || 0))}`,
            })),
            ...(pendingApprovalsData.paymentRequests || []).filter((p: any) => ['PENDING_ACCOUNTANT_APPROVAL', 'PENDING_DELEGATE_APPROVAL', 'PENDING_APPROVAL'].includes(p.status)).map((p: any) => ({
              id: `p-${p.id}`,
              title: `Yêu cầu thanh toán ${p.code || ''}`.trim(),
              sub: `${p.creatorName || 'Nhân sự'} · ${formatCurrency(Number(p.totalAmount || p.amount || 0))}`,
            })),
            ...(pendingApprovalsData.purchaseRequests || []).filter((pr: any) => ['PENDING_TECH_CHECK', 'PENDING_APPROVAL'].includes(pr.status)).map((pr: any) => ({
              id: `pr-${pr.id}`,
              title: `Yêu cầu mua hàng ${pr.code || ''}`.trim(),
              sub: pr.projectName || pr.projectCode || 'Dự án',
            })),
          ].slice(0, 4);

          const operationalHeroDesktop = (
            <div className="space-y-3">
              {/* Row 1: 4 Clean KPI Cards (Mockup style) */}
              <div className="grid grid-cols-4 gap-3">
                <div onClick={() => navigate('/projects')} className={`bg-white border ${isOpsErp ? 'border-[#D4D4D8] hover:border-[#932616]/40' : 'border-slate-200 hover:border-slate-300'} rounded-xl p-4 flex flex-col justify-between cursor-pointer transition-colors`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">Tổng ngân sách (HĐ)</span>
                    <span className={`material-symbols-outlined text-[18px] ${isOpsErp ? 'text-[#932616]' : 'text-slate-500'}`}>monetization_on</span>
                  </div>
                  <div className={`${isOpsErp ? 'font-headline' : 'font-display'} text-2xl font-extrabold text-slate-900 tabular-nums mt-2 truncate`}>
                    {formatCurrency(
                      pnlSummary.totalEstimatedRev > 0
                        ? pnlSummary.totalEstimatedRev
                        : (topMetrics.totalContractValue || pnlSummary.totalRev)
                    )}
                  </div>
                  <div className="text-[11px] font-medium text-emerald-700 mt-1.5">
                    {topMetrics.activeProjects}/{topMetrics.totalProjects} dự án đang triển khai
                  </div>
                </div>

                <div onClick={() => document.getElementById('project-health-table')?.scrollIntoView({ behavior: 'smooth' })} className={`bg-white border ${isOpsErp ? 'border-[#D4D4D8] hover:border-[#932616]/40' : 'border-slate-200 hover:border-slate-300'} rounded-xl p-4 flex flex-col justify-between cursor-pointer transition-colors`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">Tiến độ dự án</span>
                    <span className={`material-symbols-outlined text-[18px] ${isOpsErp ? 'text-[#2D4A6E]' : 'text-slate-500'}`}>bar_chart</span>
                  </div>
                  <div className={`${isOpsErp ? 'font-headline' : 'font-display'} text-2xl font-extrabold text-slate-900 tabular-nums mt-2`}>
                    {avgProjectProgress}%
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-2">
                    <div className={`h-full rounded-full ${isOpsErp ? 'bg-[#15803D]' : 'bg-[#2563EB]'}`} style={{ width: `${avgProjectProgress}%` }} />
                  </div>
                  <div className="text-[11px] font-medium text-slate-600 mt-1 tabular-nums">
                    {topMetrics.completedTasksCount}/{topMetrics.totalTasksCount} công việc hoàn thành
                  </div>
                </div>

                <div onClick={() => setIsAttendanceModalOpen(true)} className={`bg-white border ${isOpsErp ? 'border-[#D4D4D8] hover:border-[#932616]/40' : 'border-slate-200 hover:border-slate-300'} rounded-xl p-4 flex flex-col justify-between cursor-pointer transition-colors`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">Nhân sự hiện trường</span>
                    <span className={`material-symbols-outlined text-[18px] ${isOpsErp ? 'text-[#00566A]' : 'text-slate-500'}`}>group</span>
                  </div>
                  <div className={`${isOpsErp ? 'font-headline' : 'font-display'} text-2xl font-extrabold text-slate-900 tabular-nums mt-2`}>
                    {topMetrics.attendanceTodayCount} / {topMetrics.activeEngineers}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600 mt-1.5">
                    Đang hoạt động hôm nay
                  </div>
                </div>

                <div onClick={() => document.getElementById('profit-summary-table')?.scrollIntoView({ behavior: 'smooth' })} className={`bg-white border ${isOpsErp ? 'border-[#D4D4D8] hover:border-[#932616]/40' : 'border-slate-200 hover:border-slate-300'} rounded-xl p-4 flex flex-col justify-between cursor-pointer transition-colors`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">Chi phí đã chi</span>
                    <span className={`material-symbols-outlined text-[18px] ${isOpsErp ? 'text-[#B45309]' : 'text-slate-500'}`}>account_balance_wallet</span>
                  </div>
                  <div className={`${isOpsErp ? 'font-headline' : 'font-display'} text-2xl font-extrabold text-slate-900 tabular-nums mt-2 truncate`}>
                    {formatCurrency(topMetrics.totalActualCost)}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600 mt-1.5 tabular-nums">
                    {topMetrics.costPercent}% ngân sách đã sử dụng
                  </div>
                </div>
              </div>

              {/* Row 2: Task Tree / List View (Left 8 cols) + Cost Breakdown & Notifications (Right 4 cols) */}
              <div className="grid grid-cols-12 gap-3 items-start">
                <div className="col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-sm font-bold text-slate-900">Tiến độ công việc &amp; Hạng mục</h2>
                      <div className="text-[11px] text-slate-500">Task Tree / List view</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/tasks-overview')}
                      className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[14px]">view_list</span>
                      <span>Xem tất cả</span>
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                          <th className="py-2 px-3 text-left">Công việc</th>
                          <th className="py-2 px-2 text-left">Trạng thái</th>
                          <th className="py-2 px-2 text-left">Ưu tiên</th>
                          <th className="py-2 px-2 text-left">Tiến độ</th>
                          <th className="py-2 px-2 text-left">Phụ trách</th>
                          <th className="py-2 px-3 text-right">Ngày hạn</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {operationalTasks.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-slate-500">Chưa có công việc trong phạm vi lọc</td>
                          </tr>
                        ) : (
                          operationalTasks.map((t) => {
                            const done = isTaskActuallyDone(t);
                            const prog = Math.max(0, Math.min(100, Math.round(getTaskEffectiveProgress(t) * 100)));
                            const statusText = done ? 'Hoàn thành' : prog > 0 ? 'Đang làm' : 'Chờ duyệt';
                            const statusTextCls = done
                              ? 'text-emerald-700'
                              : prog > 0
                              ? 'text-slate-800'
                              : 'text-amber-700';
                            const dotCls = done ? 'bg-emerald-600' : prog > 0 ? 'bg-[#2563EB]' : 'bg-amber-500';
                            const rawPrio = String((t as any).priority || '').trim();
                            const prio = formatTaskPriorityVi(rawPrio || 'Medium');
                            const rawLower = rawPrio.toLowerCase();
                            const isHighPrio =
                              rawLower.includes('high') ||
                              rawLower.includes('urgent') ||
                              rawLower.includes('critical') ||
                              rawLower.includes('cao') ||
                              rawLower.includes('khẩn');
                            const prioCls = isHighPrio
                              ? 'text-[11.5px] font-semibold text-rose-700'
                              : 'text-[11.5px] font-medium text-slate-600';
                            const assignee = String(t.assignedEngineerName || '').split('|')[0].trim() || 'Chưa giao';
                            return (
                              <tr
                                key={t.id}
                                onClick={() => navigate(`/projects/${encodeURIComponent(t.projectCode)}/tasks`)}
                                className="hover:bg-slate-50 cursor-pointer"
                              >
                                <td className="py-2 px-3 font-medium text-slate-900 max-w-[240px] truncate">{t.name}</td>
                                <td className="py-2 px-2 whitespace-nowrap">
                                  <span className={`inline-flex items-center gap-1.5 text-[11.5px] font-semibold ${statusTextCls}`}>
                                    <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
                                    {statusText}
                                  </span>
                                </td>
                                <td className="py-2 px-2 whitespace-nowrap">
                                  <span className={prioCls}>{prio}</span>
                                </td>
                                <td className="py-2 px-2 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                      <div className={`h-full rounded-full ${done ? 'bg-emerald-600' : prog > 0 ? 'bg-[#2563EB]' : 'bg-amber-500'}`} style={{ width: `${prog}%` }} />
                                    </div>
                                    <span className="text-[11px] font-mono text-slate-600 tabular-nums">{prog}%</span>
                                  </div>
                                </td>
                                <td className="py-2 px-2 text-slate-700 max-w-[120px] truncate">{assignee}</td>
                                <td className="py-2 px-3 text-right font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                                  {t.dueDate ? String(t.dueDate).slice(0, 10) : '—'}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="col-span-4 space-y-3">
                  {/* Phân bổ chi phí dự án */}
                  <div className={`bg-white border ${isOpsErp ? 'border-[#D4D4D8]' : 'border-slate-200'} rounded-xl p-4 pr-14 space-y-3`}>
                    <div className={`${isOpsErp ? 'font-headline' : 'font-display'} text-sm font-bold text-slate-900`}>Phân bổ chi phí dự án</div>
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2 text-slate-600"><span className={`w-2 h-2 rounded-full ${isOpsErp ? 'bg-[#2D4A6E]' : 'bg-[#2563EB]'}`} />Doanh thu thực tế</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">{formatCurrency(pnlSummary.totalRev)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2 text-slate-600"><span className="w-2 h-2 rounded-full bg-slate-500" />Nhân sự hiện trường</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">{topMetrics.attendanceTodayCount} / {topMetrics.activeEngineers}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2 text-slate-600"><span className="w-2 h-2 rounded-full bg-amber-500" />Chi phí đã chi</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">{formatCurrency(pnlSummary.totalCost)}</span>
                      </div>
                      <div className="pt-2 border-t border-slate-200 flex items-center justify-between font-bold">
                        <span className="text-slate-900">Lợi nhuận ròng</span>
                        <span className={`font-mono tabular-nums ${pnlSummary.totalProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {formatCurrency(pnlSummary.totalProfit)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Thông báo & Phê duyệt */}
                  <div className={`bg-white border ${isOpsErp ? 'border-[#D4D4D8]' : 'border-slate-200'} rounded-xl p-4 pr-14 space-y-2.5`}>
                    <div className="flex items-center justify-between">
                      <div className={`${isOpsErp ? 'font-headline' : 'font-display'} text-sm font-bold text-slate-900`}>Thông báo &amp; Phê duyệt</div>
                      <button
                        type="button"
                        onClick={() => window.dispatchEvent(new CustomEvent('open-approval-center'))}
                        className={`text-[11px] font-semibold ${isOpsErp ? 'text-[#932616]' : 'text-[#2563EB]'} hover:underline cursor-pointer`}
                      >
                        Mở trung tâm
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {pendingApprovalPreview.length === 0 ? (
                        <div className="py-4 text-center text-xs text-slate-500">Không có phiếu đang chờ phê duyệt</div>
                      ) : (
                        pendingApprovalPreview.map((item) => (
                          <div key={item.id} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-900 truncate">{item.title}</div>
                              <div className="text-[11px] text-slate-500 truncate">{item.sub}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => window.dispatchEvent(new CustomEvent('open-approval-center'))}
                              className={`text-[11.5px] font-bold hover:underline shrink-0 cursor-pointer ${
                                isOpsErp ? 'text-[#932616]' : 'text-[#002060]'
                              }`}
                            >
                              Phê duyệt →
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );

          return (
          <div className="space-y-0 md:space-y-4 pb-24 w-full min-w-0">

            {/* ======================================================== */}
            {/* DESKTOP VIEW (Gom hết lại — Nổi bật — Không màu AI) */}
            {/* ======================================================== */}
            <div className="hidden md:block space-y-3">
              {dashboardLayoutMode === 'operational' && operationalHeroDesktop}
              {mesTelemetryStrip}
              {/* Tầng 2A: Hàng biểu đồ chính 6/6 (Tiến độ & Tài chính Lãi/Lỗ) */}
              <div ref={chartsSectionRef}>
                <ExecutiveChartsSection
                  projects={displayEnhancedProjects}
                  tasks={tasks}
                  issues={issues}
                  expenses={periodExpenses}
                  laborPayrolls={periodLaborPayrolls}
                  purchasingPlans={periodPurchasingPlans}
                  targetCodes={targetCodes}
                  projectPnLData={projectPnLData}
                  pnlSummary={pnlSummary}
                  docsCompletionPct={docsCompletionPct}
                  materialsInStockPct={materialsInStockPct}
                  isLoading={chartsLoading}
                  loadError={chartsError}
                  formatCurrency={formatCurrency}
                  visiblePanels={['PROGRESS', 'FINANCE']}
                />
              </div>

              {/* Tầng 2B: Hàng 3 cột 4/4/4 (Cơ cấu chi phí + Khối lượng việc + Cảnh báo rủi ro) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-2 items-stretch">
                <ExecutiveChartsSection
                  projects={displayEnhancedProjects}
                  tasks={tasks}
                  issues={issues}
                  expenses={periodExpenses}
                  laborPayrolls={periodLaborPayrolls}
                  purchasingPlans={periodPurchasingPlans}
                  targetCodes={targetCodes}
                  projectPnLData={projectPnLData}
                  pnlSummary={pnlSummary}
                  isLoading={chartsLoading}
                  loadError={chartsError}
                  formatCurrency={formatCurrency}
                  visiblePanels={['COST_STRUCTURE', 'WORKLOAD']}
                />
                <div className="xl:col-span-4 min-w-0">
                  {riskAlertsCard}
                </div>
              </div>

              {cashflowForecastCard}

              {/* Tầng 3: BẢNG TỔNG HỢP DỰ ÁN (Toàn chiều rộng, header dính, lọc gạch chân) */}
              <div id="project-health-table" ref={tablesSectionRef} className="bg-white border border-slate-300/80 rounded-none">
                {/* Header bảng */}
                <div className="px-4 py-2.5 border-b border-slate-200 border-l-4 border-l-[#002060] bg-slate-100/90 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h2 className="text-xs font-extrabold text-slate-900 uppercase tracking-tight">
                      Bảng Tổng Hợp Dự Án ({filteredSortedHealthRows.length})
                    </h2>
                    <div className="relative">
                      <span className="material-symbols-outlined absolute left-2 top-1/2 -translate-y-1/2 text-slate-500 text-[15px]">search</span>
                      <input
                        type="text"
                        value={healthSearch}
                        onChange={(e) => setHealthSearch(e.target.value)}
                        placeholder="Tìm tên hoặc mã dự án..."
                        className="h-7 w-56 border border-slate-300 rounded-none bg-white pl-7 pr-2.5 text-xs focus:outline-none focus:border-[#002060]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    {([
                      { key: 'ALL', label: 'Tất cả' },
                      { key: 'RISK', label: 'Có rủi ro / Quá hạn' },
                      { key: 'LOSS', label: 'Đang lỗ' },
                      { key: 'HAS_REV', label: 'Có doanh thu' },
                      { key: 'NO_REV_SPENDING', label: 'Đang chi (chưa DT)' },
                    ] as const).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setHealthFilter(f.key)}
                        className={`pb-0.5 text-[11px] border-b-2 transition-colors cursor-pointer ${
                          healthFilter === f.key
                            ? 'border-[#002060] text-[#002060] font-bold'
                            : 'border-transparent text-slate-500 hover:text-slate-900 font-semibold'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Thanh Summary 3 số */}
                <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70 text-xs">
                  <div className="px-4 py-2">
                    <span className="text-[10.5px] font-bold uppercase text-slate-500 block">Tổng Doanh thu</span>
                    <span className="text-sm font-extrabold text-slate-900 tabular-nums">{formatCurrency(healthSummary.totalRev)}</span>
                  </div>
                  <div className="px-4 py-2">
                    <span className="text-[10.5px] font-bold uppercase text-slate-500 block">Tổng Chi phí</span>
                    <span className="text-sm font-extrabold text-rose-600 tabular-nums">{formatCurrency(healthSummary.totalCost)}</span>
                  </div>
                  <div className="px-4 py-2">
                    <span className="text-[10.5px] font-bold uppercase text-slate-500 block">Tổng Lợi nhuận tạm tính</span>
                    <span className={`text-sm font-extrabold tabular-nums ${healthSummary.totalProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {formatCurrency(healthSummary.totalProfit)}
                    </span>
                  </div>
                </div>

                {tablesLoading && (
                  <div className="px-4 py-2 flex items-center gap-2 text-xs text-slate-500 border-b border-slate-100">
                    <span className="w-3.5 h-3.5 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
                    <span>Đang tải dữ liệu tài chính...</span>
                  </div>
                )}

                {/* Bảng Sức khỏe Dự án (Header dính khi cuộn) */}
                <div className="overflow-auto max-h-[460px] custom-scrollbar">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700 font-bold uppercase text-[10px] border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3 text-center w-10">STT</th>
                          <th className="py-2 px-3">Dự án</th>
                          <th
                            onClick={() => setHealthSort((prev) => prev.key === 'progress' ? { key: 'progress', dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key: 'progress', dir: 'desc' })}
                            className="py-2 px-3 cursor-pointer select-none hover:text-[#002060] w-28"
                          >
                            <span className="inline-flex items-center gap-1">
                              <span>Tiến độ</span>
                              {healthSort.key === 'progress' && <span className="text-[10px] text-[#002060]">{healthSort.dir === 'desc' ? '↓' : '↑'}</span>}
                            </span>
                          </th>
                          <th
                            onClick={() => setHealthSort((prev) => prev.key === 'risk' ? { key: 'risk', dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key: 'risk', dir: 'desc' })}
                            className="py-2 px-3 cursor-pointer select-none hover:text-[#002060] whitespace-nowrap"
                          >
                            <span className="inline-flex items-center gap-1">
                              <span>Quá hạn / Vấn đề</span>
                              {healthSort.key === 'risk' && <span className="text-[10px] text-[#002060]">{healthSort.dir === 'desc' ? '↓' : '↑'}</span>}
                            </span>
                          </th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">
                            DT Dự toán (VNĐ)
                          </th>
                          <th
                            onClick={() => setHealthSort((prev) => prev.key === 'rev' ? { key: 'rev', dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key: 'rev', dir: 'desc' })}
                            className="py-2 px-3 text-right cursor-pointer select-none hover:text-[#002060]"
                          >
                            <span className="inline-flex items-center justify-end gap-1">
                              <span>DT Thực tế (VNĐ)</span>
                              {healthSort.key === 'rev' && <span className="text-[10px] text-[#002060]">{healthSort.dir === 'desc' ? '↓' : '↑'}</span>}
                            </span>
                          </th>
                          <th
                            onClick={() => setHealthSort((prev) => prev.key === 'cost' ? { key: 'cost', dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key: 'cost', dir: 'desc' })}
                            className="py-2 px-3 text-right cursor-pointer select-none hover:text-[#002060]"
                          >
                            <span className="inline-flex items-center justify-end gap-1">
                              <span>Chi phí (VNĐ)</span>
                              {healthSort.key === 'cost' && <span className="text-[10px] text-[#002060]">{healthSort.dir === 'desc' ? '↓' : '↑'}</span>}
                            </span>
                          </th>
                          <th
                            onClick={() => setHealthSort((prev) => prev.key === 'profit' ? { key: 'profit', dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key: 'profit', dir: 'desc' })}
                            className="py-2 px-3 text-right cursor-pointer select-none hover:text-[#002060]"
                          >
                            <span className="inline-flex items-center justify-end gap-1">
                              <span>Lợi nhuận / Biên %</span>
                              {healthSort.key === 'profit' && <span className="text-[10px] text-[#002060]">{healthSort.dir === 'desc' ? '↓' : '↑'}</span>}
                            </span>
                          </th>
                          <th className="py-2 px-3 pr-14 text-right whitespace-nowrap">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredSortedHealthRows.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="py-8 text-center text-slate-500">
                              Không có dự án phù hợp với bộ lọc
                            </td>
                          </tr>
                        ) : (
                          healthPagination.displayedItems.map((row, idx) => {
                            const rowNumber = healthPagination.mode === 'pagination'
                              ? (healthPagination.page - 1) * healthPagination.pageSize + idx + 1
                              : idx + 1;
                            return (
                              <tr
                                key={row.id || row.code || idx}
                                onClick={() => navigate(`/projects/${encodeURIComponent(row.code || row.id)}/overview`)}
                                className="hover:bg-slate-50/80 cursor-pointer"
                              >
                                <td className="py-2 px-3 text-center text-slate-500 tabular-nums">{rowNumber}</td>
                                <td className="py-2 px-3 min-w-[180px] max-w-[240px]">
                                  <div className="font-bold text-slate-900 truncate" title={row.name}>{row.name}</div>
                                  <div className="text-[10.5px] text-slate-500 font-mono truncate">{row.code}</div>
                                </td>
                                <td className="py-2 px-3">
                                  <div className="flex items-center gap-2">
                                    <div className="flex-1 h-1.5 bg-slate-100 rounded-none overflow-hidden min-w-[48px]">
                                      <div
                                        className={`h-full ${row.overdueTasks > 0 ? 'bg-rose-600' : 'bg-[#002060]'}`}
                                        style={{ width: `${row.progress}%` }}
                                      />
                                    </div>
                                    <span className="text-[11px] font-bold text-slate-800 tabular-nums w-8 text-right">{row.progress}%</span>
                                  </div>
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap tabular-nums">
                                  {row.overdueTasks === 0 && row.openIssues === 0 ? (
                                    <span className="text-slate-500">-</span>
                                  ) : (
                                    <div className="flex items-center gap-1.5 text-[11px] font-bold">
                                      {row.overdueTasks > 0 && <span className="text-rose-600">QH: {row.overdueTasks}</span>}
                                      {row.openIssues > 0 && <span className="text-amber-700">VĐ: {row.openIssues}</span>}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-slate-600 font-medium">
                                  {formatCurrency(row.estimatedRevenue)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                                  <div className="font-semibold text-slate-900">{formatCurrency(row.revenue)}</div>
                                  {row.collected > 0 && (
                                    <div className="text-[10px] text-slate-500">Đã thu: {formatCurrency(row.collected)}</div>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums font-medium text-rose-600 whitespace-nowrap">
                                  {formatCurrency(row.cost)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                                  <div className={`font-bold ${row.profit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                    {formatCurrency(row.profit)}
                                  </div>
                                  <div className="mt-0.5">
                                    {row.revenue === 0 && row.cost > 0 ? (
                                      <span className="text-[10px] font-bold text-amber-700">Chưa có DT</span>
                                    ) : row.revenue === 0 ? (
                                      <span className="text-[10px] text-slate-500">-</span>
                                    ) : (
                                      <span className={`text-[10px] font-bold ${row.margin >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                        {row.margin}%
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2 px-3 pr-14 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                  <div className="inline-flex items-center gap-2 text-[11px] font-semibold">
                                    <button
                                      type="button"
                                      onClick={() => navigate(`/projects/${encodeURIComponent(row.code || row.id)}/overview`)}
                                      className="text-[#002060] hover:underline cursor-pointer"
                                    >
                                      Tổng quan
                                    </button>
                                    <span className="text-slate-300">|</span>
                                    <button
                                      type="button"
                                      onClick={() => navigate(`/projects/${encodeURIComponent(row.code || row.name)}/cost-plan`)}
                                      className="text-slate-700 hover:text-[#002060] hover:underline cursor-pointer"
                                    >
                                      Tài chính
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                <TablePaginationFooter pagination={healthPagination} unitLabel="dự án" />
              </div>

              {/* Tầng 4: CHI PHÍ & TỒN QUỸ THEO NHÂN SỰ */}
              <div id="personnel-cost-summary">
                <PersonnelCostSummaryCard
                  expenses={periodExpenses}
                  projects={projects}
                  selectedProjectCodes={selectedProjects.length > 0 ? selectedProjects : undefined}
                />
              </div>
            </div>

            {/* ======================================================== */}
            {/* MOBILE VIEW (Giữ nguyên đầy đủ nội dung cuộn dưới 5 sub-tab) */}
            {/* ======================================================== */}
            <div className="md:hidden space-y-3">
              {mesTelemetryStrip}
              {riskAlertsCard}
              {cashflowForecastCard}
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
                docsCompletionPct={docsCompletionPct}
                materialsInStockPct={materialsInStockPct}
                isLoading={chartsLoading}
                loadError={chartsError}
                formatCurrency={formatCurrency}
              />
              {pnlTableCard}
              <PersonnelCostSummaryCard
                expenses={expenses}
                projects={projects}
                selectedProjectCodes={selectedProjects.length > 0 ? selectedProjects : undefined}
              />
            </div>

            {/* Thanh đo hiệu năng ẩn khỏi UI người dùng thường (chỉ giữ marker nhẹ nếu cần debug) */}

          </div>
          );
        })()}

      </div>

      {/* Modal Drill-down: Chi tiết Chấm công hôm nay */}
      <Modal
        isOpen={isAttendanceModalOpen}
        onClose={() => setIsAttendanceModalOpen(false)}
        title={`Chi tiết chấm công hôm nay (${topMetrics.attendanceTodayCount}/${topMetrics.activeEngineers})`}
        icon="how_to_reg"
        size="lg"
        mobileSheet
        footer={
          <div className="flex items-center justify-between w-full gap-2">
            <button
              type="button"
              onClick={() => setIsAttendanceModalOpen(false)}
              className="px-3 py-1.5 border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={() => {
                setIsAttendanceModalOpen(false);
                navigate('/attendance');
              }}
              className="px-3 py-1.5 bg-[#002060] text-white text-xs font-bold hover:bg-[#00184a] cursor-pointer"
            >
              Mở trang Chấm công →
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="border border-slate-200 bg-white">
            <div className="px-3 py-2 bg-rose-50/70 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-extrabold text-rose-700 uppercase">Chưa điểm danh ({attendanceDrilldown.absentList.length})</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto custom-scrollbar">
              {attendanceDrilldown.absentList.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-emerald-700 font-semibold">100% nhân sự đã điểm danh</div>
              ) : (
                attendanceDrilldown.absentList.map((e) => (
                  <div key={e.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 truncate">{e.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">{e.department}</div>
                    </div>
                    <span className="text-[10.5px] font-bold text-rose-600 shrink-0">Chưa chấm</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="border border-slate-200 bg-white">
            <div className="px-3 py-2 bg-emerald-50/70 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-extrabold text-emerald-700 uppercase">Đã điểm danh ({attendanceDrilldown.checkedInList.length})</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto custom-scrollbar">
              {attendanceDrilldown.checkedInList.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-500">Chưa có dữ liệu điểm danh hôm nay</div>
              ) : (
                attendanceDrilldown.checkedInList.map((e) => (
                  <div key={e.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 truncate">{e.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">{e.projectName}</div>
                    </div>
                    <span className="text-[11px] font-bold text-emerald-700 tabular-nums shrink-0">{e.checkInTime}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
