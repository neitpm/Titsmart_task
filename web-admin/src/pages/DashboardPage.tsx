import React, { useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { supabase } from '../lib/supabase';
import { useAuthStore, isDirector } from '../services/authStore';
import { api } from '../services/apiSupabase';
import { isUserMemberOfProject } from '../utils/projectMemberUtils';
import { isTaskSectionHeaderItem, isTaskActuallyDone, getTaskEffectiveProgress } from '../types';
import { PersonnelCostSummaryCard } from '../components/dashboard/PersonnelCostSummaryCard';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';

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

// Màu chữ chú thích trạng thái công việc (đậm hơn màu biểu đồ để đọc được trên nền nhạt)
const TASK_STATUS_TEXT: Record<string, string> = {
  'Hoàn thành': '#047857',
  'Đang làm': '#1d4ed8',
  'Quá hạn': '#b91c1c',
  'Chưa làm': '#475569',
};

// Nhãn % nằm giữa từng cung của biểu đồ tròn; cung dưới 5% bỏ nhãn để khỏi chồng chữ
const renderDonutPercent = ({ cx, cy, midAngle, innerRadius, outerRadius, percent }: any) => {
  if (!percent || percent < 0.05) return null;
  const RAD = Math.PI / 180;
  const r = innerRadius + (outerRadius - innerRadius) * 0.5;
  const x = cx + r * Math.cos(-midAngle * RAD);
  const y = cy + r * Math.sin(-midAngle * RAD);
  return (
    <text x={x} y={y} fill="#ffffff" textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={700}>
      {`${Math.round(percent * 100)}%`}
    </text>
  );
};

// Nhãn % trong đoạn thanh chồng; đoạn dưới 8% bỏ nhãn
const pctInsideBar = (v: any) => (Number(v) >= 8 ? `${Math.round(Number(v))}%` : '');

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

// Ngày hôm nay theo giờ địa phương. toISOString() dùng UTC nên trước 7h sáng (giờ VN) bị lùi 1 ngày.
const localDateKey = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Rút gọn số tiền cho trục biểu đồ: 800000 -> 800k, 1500000 -> 1.5tr, 2000000000 -> 2tỷ
const formatAxisMoney = (v: number): string => {
  const abs = Math.abs(v);
  const short = (n: number) => n.toFixed(1).replace(/\.0$/, '');
  if (abs >= 1_000_000_000) return `${short(v / 1_000_000_000)}tỷ`;
  if (abs >= 1_000_000) return `${short(v / 1_000_000)}tr`;
  if (abs >= 1_000) return `${Math.round(v / 1_000)}k`;
  return `${Math.round(v)}`;
};

// Tooltip biểu đồ tròn: giá trị kèm tỷ trọng (%) của phần đang rê chuột
const withShare = (data: { value: number }[], format: (v: number) => string) =>
  (val: number, name: string): [string, string] => {
    const total = data.reduce((s, d) => s + d.value, 0) || 1;
    return [`${format(val)} · ${Math.round((val / total) * 100)}%`, name];
  };

// Chú thích thang màu tiến độ (biểu đồ xếp hạng tiến độ thi công)
const PROGRESS_LEGEND = [
  { value: '100%', type: 'square' as const, color: '#10b981' },
  { value: '60–99%', type: 'square' as const, color: '#3b82f6' },
  { value: '30–59%', type: 'square' as const, color: '#f59e0b' },
  { value: '<30%', type: 'square' as const, color: '#94a3b8' },
];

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
  const filterRef = React.useRef<HTMLDivElement>(null);

  // Chỉ tải dữ liệu 1 lần khi vào tab Tổng quan chung, các lần sau dùng cache từ Store + Realtime tự cập nhật
  useEffect(() => {
    if (dashboardInitialLoaded) return;
    dashboardInitialLoaded = true;
    void fetchProjects();
    void fetchEngineers();
    const timer = setTimeout(() => {
      void Promise.all([
        fetchTasks(),
        fetchIssues(),
        fetchFieldLogs(),
        fetchAccounting(),
        fetchMaterials(),
      ]);
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchProjects, fetchTasks, fetchEngineers, fetchIssues, fetchFieldLogs, fetchAccounting, fetchMaterials]);

  useEffect(() => {
    let isMounted = true;
    const refreshAttendance = () => api.attendance.getAll().then(logs => {
      if (isMounted && Array.isArray(logs)) {
        setAttendanceTodayLogs(logs);
      }
    }).catch(err => {
      console.warn('Dashboard fetch attendance logs err:', err);
    });
    refreshAttendance();
    window.addEventListener('titsmart_attendance_updated', refreshAttendance);
    return () => {
      isMounted = false;
      window.removeEventListener('titsmart_attendance_updated', refreshAttendance);
    };
  }, []);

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

  // TOP SUMMARY METRICS
  const [rpcSummary, setRpcSummary] = useState<any>(null);
  useEffect(() => {
    supabase.rpc('get_dashboard_summary').then(({ data }) => {
      if (data) setRpcSummary(data);
    });
  }, []);

  const topMetrics = useMemo(() => {
    const totalProjects = displayEnhancedProjects.length;
    const activeProjects = displayEnhancedProjects.filter(p => p.status !== 'completed' && p.status !== 'on_hold').length;
    const completedProjects = displayEnhancedProjects.filter(p => p.status === 'completed').length;
    const totalContractValue = displayEnhancedProjects.reduce((sum, p) => sum + (p.contractValue || 0), 0);
    const totalActualCost = displayEnhancedProjects.reduce((sum, p) => sum + (p.totalCost || 0), 0);
    const costPercent = totalContractValue > 0 ? Math.round((totalActualCost / totalContractValue) * 100) : 0;

    // Chi phí và Quỹ từ bảng Phiếu chi / Quỹ (Expense Dashboard)
    const targetExpenses = expenses.filter(exp => {
      const pCode = (exp.projectCode || (exp as any).project_code || '').trim();
      return targetCodes.length === 0 || targetCodes.includes(pCode);
    });
    let totalExpenseFund = 0;
    let totalExpenseSpent = 0;
    if (targetExpenses.length === 0 && rpcSummary) {
      totalExpenseFund = Number(rpcSummary.totalIncome || 0);
      totalExpenseSpent = Number(rpcSummary.totalExpense || 0);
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
    const totalTasksCount = allTasks.length;
    const completedTasksCount = allTasks.filter(t => isTaskActuallyDone(t)).length;
    const taskPercent = totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0;

    const allDocs = documentTracks ? documentTracks.filter(d => targetCodes.includes(d.projectCode || (d as any).projectId)) : [];
    const totalDocs = allDocs.length;
    const completedDocs = allDocs.filter(d => {
      const s = (d.docStatus || '').toLowerCase();
      return s.includes('gửi') || s.includes('nộp') || s.includes('ký') || d.isCompleted;
    }).length;

    const activeEngineers = engineers.filter(e => !e.isLocked && !(e as any).is_locked).length;

    // Chấm công hôm nay (lọc theo dự án nếu đang chọn 1 dự án cụ thể)
    const todayStr = localDateKey();
    const todayLogs = attendanceTodayLogs.filter(l => {
      if (!l || !l.checkInTime) return false;
      const logDate = String(l.checkInTime).slice(0, 10);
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
    const attendanceTodayCount = uniqueCheckedInUsers.size;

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
  }, [displayEnhancedProjects, targetCodes, tasks, documentTracks, engineers, attendanceTodayLogs, expenses]);

  // Thống kê công việc của tôi trên Mobile
  const myTaskStats = useMemo(() => {
    if (!currentUser) return { total: 0, inProgress: 0, completed: 0, overdue: 0, pending: 0 };
    const myTasks = tasks.filter(t => !isTaskSectionHeaderItem(t) && (
      (t.assignedEngineerId && t.assignedEngineerId.includes(currentUser.id)) ||
      ((t as any).assignedEngineerName && (t as any).assignedEngineerName.includes(currentUser.name))
    ));
    const todayStr = localDateKey();
    return {
      total: myTasks.length,
      inProgress: myTasks.filter(t => t.status === 'Đang làm' || t.status === 'in_progress').length,
      completed: myTasks.filter(t => isTaskActuallyDone(t)).length,
      overdue: myTasks.filter(t => t.dueDate && String(t.dueDate).slice(0, 10) < todayStr && !isTaskActuallyDone(t)).length,
      pending: myTasks.filter(t => t.status === 'Chờ nhận việc' || t.status === 'pending' || t.status === 'Chờ nghiệm thu').length,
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
    const todayStr = localDateKey();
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

  // Tổng số công việc để hiển thị ở giữa donut và tính % chú thích
  const globalTaskStatusTotal = useMemo(() => globalTaskStatusData.reduce((s, d) => s + d.value, 0), [globalTaskStatusData]);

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
    const todayStr = localDateKey();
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

  // 8b. Tỷ lệ % theo trạng thái cho thanh ngang chồng: mỗi nhân viên tương ứng 100% việc của họ
  const kpiPercentData = useMemo(() => kpiData.map(d => {
    const t = d.total > 0 ? d.total : 1;
    return {
      name: d.name,
      'Hoàn thành': (d['Hoàn thành'] / t) * 100,
      'Đang làm': (d['Đang làm'] / t) * 100,
      'Quá hạn': (d['Quá hạn'] / t) * 100,
      'Tỷ lệ (%)': d['Tỷ lệ (%)'],
    };
  }), [kpiData]);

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

  // 15. BIỂU ĐỒ S-CURVE: KẾ HOẠCH TÍNH TỪ NGÀY BẮT ĐẦU / HẠN CỦA CÔNG VIỆC VS TIẾN ĐỘ HIỆN TẠI (KHÔNG MÔ PHỎNG)
  const sCurveData = useMemo(() => {
    const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
    const dated = tasks
      .filter(t => !isTaskSectionHeaderItem(t) && targetCodes.includes(t.projectCode))
      .map(t => ({
        start: String(t.startDate || t.dueDate || '').split('T')[0],
        due: String(t.dueDate || t.startDate || '').split('T')[0],
        progress: getTaskEffectiveProgress(t),
      }))
      .filter(x => DATE_RE.test(x.start) && DATE_RE.test(x.due));
    if (dated.length === 0) return [];

    const toTime = (key: string) => new Date(`${key}T00:00:00`).getTime();
    const now = new Date();
    const firstStart = new Date(Math.min(...dated.map(x => toTime(x.start))));
    const lastDue = new Date(Math.max(...dated.map(x => toTime(x.due)), now.getTime()));
    const firstMonth = new Date(firstStart.getFullYear(), firstStart.getMonth(), 1);
    const endMonth = new Date(lastDue.getFullYear(), lastDue.getMonth(), 1);
    // Giới hạn 24 tháng gần nhất để nhãn trục còn đọc được
    const floorMonth = new Date(endMonth.getFullYear(), endMonth.getMonth() - 23, 1);
    const fromMonth = firstMonth.getTime() > floorMonth.getTime() ? firstMonth : floorMonth;

    const actualNow = Math.round((dated.reduce((s, x) => s + x.progress, 0) / dated.length) * 100);
    const rows: { month: string; monthEnd: number; isCurrent: boolean }[] = [];
    for (let d = fromMonth; d.getTime() <= endMonth.getTime(); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      rows.push({
        month: `T${d.getMonth() + 1}/${d.getFullYear().toString().slice(2)}`,
        monthEnd: new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59).getTime(),
        isCurrent: d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth(),
      });
    }

    return rows.map(({ month, monthEnd, isCurrent }) => {
      // Kế hoạch: mỗi công việc tiến đều từ ngày bắt đầu đến hạn, rồi lấy trung bình các công việc
      const planned = dated.reduce((sum, x) => {
        const s = toTime(x.start);
        const e = toTime(x.due);
        if (e <= s) return sum + (monthEnd >= e ? 1 : 0);
        return sum + Math.min(1, Math.max(0, (monthEnd - s) / (e - s)));
      }, 0) / dated.length;
      return {
        month,
        "Kế hoạch chuẩn (%)": Math.round(planned * 100),
        // Hệ thống chưa lưu lịch sử tiến độ nên thực tế chỉ có điểm của tháng hiện tại
        "Thực tế lũy kế (%)": isCurrent ? actualNow : null,
      };
    });
  }, [tasks, targetCodes]);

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
        <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4 w-full md:w-auto">
          <div className="flex items-center gap-1.5 shrink-0">
            <MobileMenuTrigger />
            <h1 className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 font-['Inter'] whitespace-nowrap shrink-0">Tổng quan chung</h1>
          </div>
          
          <div className="relative z-50 no-drag-region electron-no-drag w-full md:w-auto" ref={filterRef} style={{ WebkitAppRegion: 'no-drag' } as any}>
            <button 
              onClick={() => setIsFilterOpen(!isFilterOpen)} 
              style={{ WebkitAppRegion: 'no-drag' } as any}
              className="flex items-center justify-between w-full md:w-72 h-[34px] px-3 bg-white border border-slate-200 rounded-lg shadow-xs text-xs font-bold text-slate-700 hover:bg-slate-50 hover:border-slate-300 focus:outline-none focus:ring-1 focus:ring-primary/20 transition-all cursor-pointer select-none no-drag-region electron-no-drag"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[18px] text-slate-400 shrink-0">filter_list</span>
                <span className="truncate">{selectedProjects.length === 0 ? `Tất cả dự án (${enhancedProjects.length})` : `Đang chọn ${selectedProjects.length}/${enhancedProjects.length} dự án`}</span>
              </div>
              <span className="material-symbols-outlined text-[20px] text-slate-400 shrink-0">{isFilterOpen ? 'expand_less' : 'expand_more'}</span>
            </button>
            
            {isFilterOpen && (
              <div className="absolute top-full left-0 mt-1.5 w-full sm:w-80 max-w-[calc(100vw-24px)] bg-white border border-slate-200 shadow-xl rounded-lg z-50 overflow-hidden flex flex-col">
                <div className="p-3 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                  <span className="font-bold text-sm text-slate-700">Lọc theo dự án</span>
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
        </div>
      </section>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-0 space-y-0 w-full min-w-0 max-w-full">

        {/* MOBILE DASHBOARD SCREEN (Enterprise Jira / Linear Data Style) */}
        <div className="md:hidden w-full bg-white text-[#1E293B] font-sans pb-12">

          {/* BLOCK 1: số dự án đang triển khai (bộ lọc dự án nằm trên thanh tiêu đề) */}
          <div className="pt-2 px-4 space-y-2">
<div className="text-[12px] font-medium text-[#64748B] border-b border-[#E2E8F0] pb-2">
              {topMetrics.activeProjects} dự án đang triển khai
            </div>
          </div>

          {/* BLOCK 2: SYSTEM MODULE KPI CARDS (Dự án, Chi phí, Công lương, Hồ sơ) */}
          <div className="bg-white border-b border-[#E2E8F0]">
            {/* Category Switcher Tabs */}
            <div className="overflow-hidden bg-slate-100/80 border-b border-[#E2E8F0]">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar px-3 py-1.5 -mb-3">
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
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    mobileKpiTab === mTab.key
                      ? 'bg-[#002060] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 bg-white border border-slate-200/80'
                  }`}
                >
                  <span className="material-symbols-outlined text-[14px]">{mTab.icon}</span>
                  <span>{mTab.label}</span>
                </button>
              ))}
              </div>
            </div>

            {/* 2x2 Dynamic Grid Card */}
            <div className="grid grid-cols-2">
              {mobileKpiTab === 'overview' && (
                <>
                  <div onClick={() => navigate('/projects')} className="min-h-[84px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#2563EB] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Tổng dự án</div>
                    <div className="text-2xl font-bold font-mono text-[#1E293B] leading-none">{topMetrics.totalProjects}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {topMetrics.totalProjects === 0 ? 'Chưa có dự án nào' : (<><span className="text-slate-800 font-bold">{topMetrics.activeProjects}</span> đang làm • <span className="text-emerald-700 font-bold">{topMetrics.completedProjects}</span> hoàn thành</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/projects')} className="min-h-[84px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#6366F1] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Tổng doanh thu</div>
                    <div className="text-base font-bold font-mono text-[#1E293B] leading-none truncate">{formatMoneyMobile(financialOverview.totalApprovedRev)}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {financialOverview.totalApprovedRev === 0 ? 'Chưa có doanh thu ghi nhận' : (<>Nghiệm thu: <span className="text-blue-700 font-bold">{formatMoneyMobile(financialOverview.totalAcceptedRev)}</span></>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/projects')} className="min-h-[84px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#10B981] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Lợi nhuận tạm tính</div>
                    <div className={`text-base font-bold font-mono leading-none truncate ${financialOverview.totalEstimatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatMoneyMobile(financialOverview.totalEstimatedProfit)}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {financialOverview.totalApprovedRev === 0 && financialOverview.totalEstimatedProfit === 0 ? 'Chưa có dữ liệu tài chính' : (<>Biên lãi: <span className="font-bold text-slate-800">{financialOverview.profitMargin}%</span> | Phải thu: {formatMoneyMobile(financialOverview.totalReceivables)}</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/cost-plan?tab=EXPENSE')} className="min-h-[84px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#F59E0B] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Đã chi / Tồn quỹ</div>
                    <div className="text-base font-bold font-mono text-[#1E293B] leading-none truncate">{formatMoneyMobile(topMetrics.totalExpenseSpent)}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {topMetrics.totalExpenseSpent === 0 && topMetrics.totalExpenseBalance === 0 ? 'Chưa có chi phí ghi nhận' : (<>Tồn: <span className={`font-bold ${topMetrics.totalExpenseBalance >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatMoneyMobile(topMetrics.totalExpenseBalance)}</span></>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/attendance')} className="min-h-[84px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#0EA5E9] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Chấm công hôm nay</div>
                    <div className="text-2xl font-bold font-mono text-[#1E293B] leading-none">{topMetrics.attendanceTodayCount} <span className="text-xs font-semibold text-slate-500">/ {topMetrics.activeEngineers}</span></div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {topMetrics.activeEngineers === 0 ? 'Chưa có nhân sự hoạt động' : (<><span className="text-slate-800 font-bold">{Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100)}%</span> nhân sự đã điểm danh</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/document-tracking')} className="min-h-[84px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#F43F5E] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Hồ sơ pháp lý</div>
                    <div className="text-2xl font-bold font-mono text-[#1E293B] leading-none">{topMetrics.totalDocs}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {topMetrics.totalDocs === 0 ? 'Chưa có hồ sơ pháp lý' : (<><span className="text-emerald-700 font-bold">{topMetrics.completedDocs}</span> đã hoàn thành/gửi</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/materials')} className="min-h-[84px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#8B5CF6] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Kho & Vật tư</div>
                    <div className="text-2xl font-bold font-mono text-[#1E293B] leading-none">{materials.length}</div>
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      {materials.length === 0 ? 'Chưa có vật tư trong kho' : (<><span className="text-slate-800 font-bold">{purchasingPlans.length}</span> đơn thu mua</>)}
                    </div>
                  </div>
                  <div onClick={() => navigate('/personnel')} className="min-h-[84px] p-3 border-l-2 border-l-[#14B8A6] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider truncate">Nhân sự</div>
                    <div className="text-2xl font-bold font-mono text-[#1E293B] leading-none">{engineers.length}</div>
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
                    <div className="text-2xl font-bold font-mono text-[#1E293B] leading-none">{myTaskStats.total}</div>
                  </div>
                  <div onClick={() => navigate('/my-tasks?tab=in_progress')} className="h-[74px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#F59E0B] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">ĐANG LÀM</div>
                    <div className="text-2xl font-bold font-mono text-[#1E293B] leading-none">{myTaskStats.inProgress}</div>
                  </div>
                  <div onClick={() => navigate('/my-tasks?tab=completed')} className="h-[74px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#10B981] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">HOÀN THÀNH</div>
                    <div className="text-2xl font-bold font-mono text-[#10B981] leading-none">{myTaskStats.completed}</div>
                  </div>
                  <div onClick={() => navigate('/my-tasks?tab=overdue')} className="h-[74px] p-3 border-l-2 border-l-[#EF4444] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">TRỄ HẠN</div>
                    <div className="text-2xl font-bold font-mono text-[#EF4444] leading-none">{myTaskStats.overdue}</div>
                  </div>
                </>
              )}

              {mobileKpiTab === 'finance' && (
                <>
                  <div onClick={() => navigate('/cost-plan?tab=EXPENSE')} className="h-[74px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#10B981] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">ĐÃ CHI TIÊU</div>
                    <div className="text-base font-bold font-mono text-[#10B981] leading-none truncate">{formatMoneyMobile(financialOverview.totalActualCosts || topMetrics.totalExpenseSpent)}</div>
                  </div>
                  <div onClick={() => navigate('/cost-plan?tab=FINANCE')} className="h-[74px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#2563EB] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">QUỸ DỰ KIẾN</div>
                    <div className="text-base font-bold font-mono text-[#2563EB] leading-none truncate">{formatMoneyMobile(financialOverview.totalApprovedRev || topMetrics.totalExpenseFund)}</div>
                  </div>
                  <div onClick={() => navigate('/cost-plan?tab=PROFIT')} className="h-[74px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#8B5CF6] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">LN DỰ KIẾN</div>
                    <div className="text-base font-bold font-mono text-[#8B5CF6] leading-none truncate">{formatMoneyMobile(financialOverview.totalEstimatedProfit)}</div>
                  </div>
                  <div onClick={() => navigate('/cost-plan?tab=PAYMENT_REQUEST')} className="h-[74px] p-3 border-l-2 border-l-[#F59E0B] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">THỰC THU QUỸ</div>
                    <div className="text-base font-bold font-mono text-[#F59E0B] leading-none truncate">{formatMoneyMobile(financialOverview.totalCashInflow)}</div>
                  </div>
                </>
              )}

              {mobileKpiTab === 'attendance' && (
                <>
                  <div onClick={() => navigate('/attendance?tab=attendance')} className="h-[74px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#0284C7] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">ĐÃ ĐIỂM DANH</div>
                    <div className="text-2xl font-bold font-mono text-[#0284C7] leading-none">{topMetrics.attendanceTodayCount} <span className="text-xs font-semibold text-slate-400">/{topMetrics.activeEngineers}</span></div>
                  </div>
                  <div onClick={() => navigate('/attendance?tab=attendance')} className="h-[74px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#10B981] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">TỶ LỆ CÓ MẶT</div>
                    <div className="text-2xl font-bold font-mono text-[#10B981] leading-none">{topMetrics.activeEngineers > 0 ? Math.round((topMetrics.attendanceTodayCount / topMetrics.activeEngineers) * 100) : 0}%</div>
                  </div>
                  <div onClick={() => navigate('/attendance?tab=leave')} className="h-[74px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#F59E0B] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">DỰ ÁN ĐANG LÀM</div>
                    <div className="text-2xl font-bold font-mono text-[#F59E0B] leading-none">{topMetrics.activeProjects}</div>
                  </div>
                  <div onClick={() => navigate('/attendance?tab=adjustment')} className="h-[74px] p-3 border-l-2 border-l-[#8B5CF6] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">NHÂN SỰ TỔNG</div>
                    <div className="text-2xl font-bold font-mono text-[#8B5CF6] leading-none">{topMetrics.activeEngineers}</div>
                  </div>
                </>
              )}

              {mobileKpiTab === 'documents' && (
                <>
                  <div onClick={() => navigate('/document-tracking')} className="h-[74px] p-3 border-r border-b border-[#E2E8F0] border-l-2 border-l-[#9333EA] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">HỒ SƠ DỰ ÁN</div>
                    <div className="text-2xl font-bold font-mono text-[#9333EA] leading-none">{topMetrics.totalDocuments}</div>
                  </div>
                  <div onClick={() => navigate('/activity-log')} className="h-[74px] p-3 border-b border-[#E2E8F0] border-l-2 border-l-[#059669] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">NHẬT KÝ HIỆN TRƯỜNG</div>
                    <div className="text-2xl font-bold font-mono text-[#059669] leading-none">{fieldLogs?.length || 0}</div>
                  </div>
                  <div onClick={() => navigate('/material-tracking')} className="h-[74px] p-3 border-r border-[#E2E8F0] border-l-2 border-l-[#0D9488] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">MÃ KHO VẬT TƯ</div>
                    <div className="text-2xl font-bold font-mono text-[#0D9488] leading-none">{materials?.length || 0}</div>
                  </div>
                  <div onClick={() => navigate('/projects')} className="h-[74px] p-3 border-l-2 border-l-[#2563EB] bg-white flex flex-col justify-between cursor-pointer active:bg-slate-50 transition-colors">
                    <div className="text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">DỰ ÁN ĐANG THI CÔNG</div>
                    <div className="text-2xl font-bold font-mono text-[#2563EB] leading-none">{topMetrics.activeProjects}</div>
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
                      <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] font-mono">
                        <span className="font-bold text-[#2563EB]">{t.projectCode || 'PROJ'}</span>
                        <span>•</span>
                        <span className="truncate">{t.assignedEngineerName || 'Chưa giao'}</span>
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
                    <span className="text-[12px] font-bold font-mono text-[#1E293B] w-9 text-right">{p.progress}%</span>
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
                  <span className="text-[11px] font-mono text-[#64748B] shrink-0">{log.date || 'Gần đây'}</span>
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
          <div onClick={() => navigate('/projects')} className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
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
          <div onClick={() => navigate('/projects')} className="bg-white rounded-lg p-3 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 cursor-pointer flex flex-col justify-between min-w-0 group">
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
          <div className="text-center py-16 bg-white border border-dashed border-slate-300 rounded-xl">
            <span className="material-symbols-outlined text-5xl text-slate-300">folder_open</span>
            <h3 className="mt-3 font-bold text-slate-700">Chưa có dự án nào</h3>
          </div>
        ) : (
          <div className="space-y-0 pb-6 w-full min-w-0">

            {/* ======================================================== */}
            {/* MODULE 1: DỰ ÁN & TIẾN ĐỘ THI CÔNG (Tab: Tất cả dự án) */}
            {/* ======================================================== */}
            <div className="bg-white border-b border-slate-200 rounded-none p-0 space-y-0">
              <div
                onClick={() => setShowModule1(v => !v)}
                className="flex items-center justify-between border-b border-slate-100 px-3 py-2 cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-slate-500 text-lg">
                    {showModule1 ? 'keyboard_arrow_down' : 'keyboard_arrow_right'}
                  </span>
                  <span className="material-symbols-outlined text-base text-slate-500">cell_tower</span>
                  <h2 className="text-xs font-bold text-slate-900">
                    1. Khối Dự Án & Tiến Độ Thi Công (Tất cả dự án)
                  </h2>
                </div>
                <div className="flex items-center gap-3">
                  <button onClick={() => navigate('/projects?status=active')} className="text-xs font-semibold text-blue-600 hover:underline">
                    Đang triển khai ({displayEnhancedProjects.filter(p => p.status === 'active').length})
                  </button>
                  <button onClick={() => navigate('/projects?status=completed')} className="text-xs font-semibold text-slate-500 hover:underline">
                    Hoàn thành ({displayEnhancedProjects.filter(p => p.status === 'completed').length})
                  </button>
                  <button onClick={() => navigate('/projects?status=all')} className="text-xs font-bold text-primary hover:underline">
                    Xem tất cả →
                  </button>
                </div>
              </div>

              {showModule1 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                {/* 1.1 Tiến độ thi công: kế hoạch chuẩn (theo hạn) vs thực tế lũy kế */}
                <ChartBox
                  title="1. Tiến độ thi công (S-curve)"
                  badge={<span className="text-[10px] font-semibold text-slate-500 shrink-0" title="Hệ thống chưa lưu lịch sử tiến độ nên thực tế chỉ có điểm hiện tại">Thực tế: điểm hiện tại</span>}
                >
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    {sCurveData.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-1.5">
                        <span className="material-symbols-outlined text-3xl text-slate-300">show_chart</span>
                        <span className="text-xs font-medium">Chưa có công việc có ngày bắt đầu / hạn hoàn thành</span>
                      </div>
                    ) : (
                      <LineChart data={sCurveData} margin={{ top: 12, right: 20, left: -10, bottom: 5 }}>
                        <CartesianGrid vertical={false} stroke="#cbd5e1" strokeDasharray="3 3" />
                        <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fontSize: 10, fill: '#64748b' }} unit="%" axisLine={false} tickLine={false} />
                        <Tooltip formatter={(val: any, name: any) => [`${val}%`, name]} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '11px' }} />
                        <Line isAnimationActive={false} type="monotone" dataKey="Kế hoạch chuẩn (%)" stroke="#94a3b8" strokeWidth={2} strokeDasharray="6 4" dot={{ r: 3, fill: '#94a3b8', strokeWidth: 0 }} />
                        <Line isAnimationActive={false} type="monotone" dataKey="Thực tế lũy kế (%)" stroke="#10b981" strokeWidth={2.5} dot={{ r: 4, fill: '#10b981', strokeWidth: 0 }}>
                          <LabelList dataKey="Thực tế lũy kế (%)" position="top" formatter={(v: number | null) => (v == null ? '' : `${v}%`)} style={{ fontSize: 11, fill: '#0f172a', fontWeight: 700 }} />
                        </Line>
                      </LineChart>
                    )}
                  </ResponsiveContainer>
                  {sCurveData.length > 0 && (
                    <div className="absolute top-2 left-12 z-10 flex flex-col gap-1 text-[10px] font-semibold text-slate-600 pointer-events-none">
                      <span className="flex items-center gap-1.5"><svg width="18" height="6" aria-hidden="true"><line x1="0" y1="3" x2="18" y2="3" stroke="#94a3b8" strokeWidth="2" strokeDasharray="4 3" /></svg>Kế hoạch chuẩn (%)</span>
                      <span className="flex items-center gap-1.5"><svg width="18" height="6" aria-hidden="true"><line x1="0" y1="3" x2="18" y2="3" stroke="#10b981" strokeWidth="2.5" /></svg>Thực tế lũy kế (%)</span>
                    </div>
                  )}
                </ChartBox>

{/* 1.2 Xếp hạng tiến độ thi công */}
                <ChartBox title="Xếp hạng tiến độ thi công thực tế (%)">
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    <BarChart data={progressData} margin={{ top: 10, right: 35, left: 0, bottom: 0 }} layout="vertical">
                      <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                      <XAxis type="number" domain={[0, 100]} hide />
                      <YAxis dataKey="name" type="category" tick={{ fontSize: isMobile ? 10 : 11, fill: '#475569' }} tickLine={false} axisLine={false} width={yAxisWidth} />
                      <Legend verticalAlign="bottom" height={22} iconSize={8} wrapperStyle={{ fontSize: '10px' }} payload={PROGRESS_LEGEND} />
                      <Tooltip cursor={{ fill: '#f8fafc' }} formatter={(val: number) => [`${val}%`, 'Tiến độ']} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                      <Bar dataKey="Tiến độ (%)" radius={[0, 4, 4, 0]} maxBarSize={18}>
                        <LabelList dataKey="Tiến độ (%)" position="right" formatter={(val: number) => `${val}%`} style={{ fontSize: isMobile ? 10 : 11, fill: '#475569', fontWeight: 600 }} />
                        {progressData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry["Tiến độ (%)"] >= 100 ? '#10b981' : entry["Tiến độ (%)"] >= 60 ? '#3b82f6' : entry["Tiến độ (%)"] >= 30 ? '#f59e0b' : '#94a3b8'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </ChartBox>
              </div>
              )}
            </div>

            {/* ======================================================== */}
            {/* MODULE 2: TÀI CHÍNH & DÒNG TIỀN DOANH NGHIỆP */}
            {/* ======================================================== */}
            <div className="bg-white border-b border-slate-200 rounded-none p-0 space-y-0">
              <div
                onClick={() => setShowModule2(v => !v)}
                className="flex items-center justify-between border-b border-slate-100 px-3 py-2 cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-slate-500 text-lg">
                    {showModule2 ? 'keyboard_arrow_down' : 'keyboard_arrow_right'}
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600">
                    <span className="material-symbols-outlined text-base">payments</span>
                  </span>
                  <h2 className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                    2. Hiệu Quả Tài Chính, Lợi Nhuận & Dòng Tiền (P&L - Cash Flow)
                  </h2>
                </div>
                <div className="text-xs text-slate-500 font-semibold">
                  Tồn quỹ hiện tại: <strong className={topMetrics.totalExpenseBalance >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{formatCurrency(topMetrics.totalExpenseBalance)}</strong>
                </div>
              </div>

              {showModule2 && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-0 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                {/* 2.1 Doanh thu vs giá vốn theo dự án: thanh ngang nhóm */}
                <ChartBox title="Doanh thu vs giá vốn theo dự án">
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    {projectPnLData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">Chưa có dữ liệu doanh thu / giá vốn</div>
                    ) : (
                      <BarChart data={projectPnLData} layout="vertical" margin={{ top: 8, right: 24, left: 4, bottom: 4 }} barCategoryGap="20%">
                        <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                        <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={formatAxisMoney} />
                        <YAxis dataKey="name" type="category" width={isMobile ? 104 : 150} tick={{ fontSize: isMobile ? 10 : 11, fill: '#475569' }} axisLine={false} tickLine={false} tickFormatter={(s: string) => (s.length > 24 ? `${s.slice(0, 23)}…` : s)} />
                        <Tooltip cursor={{ fill: '#f8fafc' }} formatter={(val: number) => formatCurrency(val)} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '11px' }} />
                        <Legend verticalAlign="bottom" height={22} iconSize={8} wrapperStyle={{ fontSize: '10px' }} />
                        <Bar isAnimationActive={false} dataKey="Doanh thu" fill="#3b82f6" radius={[0, 3, 3, 0]} maxBarSize={10} />
                        <Bar isAnimationActive={false} dataKey="Giá vốn thực tế" fill="#f43f5e" radius={[0, 3, 3, 0]} maxBarSize={10} />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </ChartBox>

                {/* 2.2 Dòng tiền vào - ra & tiền ròng: cột nhóm + đường */}
                <ChartBox title="Dòng tiền vào - ra & tiền ròng (Cash Flow)">
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    <ComposedChart data={cashFlowComparisonData} margin={{ top: 12, right: 15, left: 0, bottom: 4 }}>
                      <CartesianGrid vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={formatAxisMoney} />
                      <Tooltip formatter={(val: number) => formatCurrency(val)} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '11px' }} />
                      <Legend verticalAlign="bottom" height={22} iconSize={8} wrapperStyle={{ fontSize: '10px' }} />
                      <Bar isAnimationActive={false} dataKey="Tiền thu về (Inflow)" fill="#3b82f6" radius={[3, 3, 0, 0]} maxBarSize={16} />
                      <Bar isAnimationActive={false} dataKey="Tiền chi ra (Outflow)" fill="#f43f5e" radius={[3, 3, 0, 0]} maxBarSize={16} />
                      <Line isAnimationActive={false} type="monotone" dataKey="Dòng tiền ròng (Net)" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3.5, fill: '#10b981' }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </ChartBox>

{/* 2.3 Cơ cấu chi phí */}
                <ChartBox title="Cơ cấu chi phí (Vật tư - Nhân công - Quản lý)">
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    {costStructureData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">Chưa có dữ liệu chi phí</div>
                    ) : (
                      <PieChart>
                        <Pie 
                          data={costStructureData} 
                          cx="50%" 
                          cy="48%" 
                          innerRadius="45%" 
                          outerRadius="75%" 
                          dataKey="value" 
                          stroke="none"
                        >
                          {costStructureData.map((e, i) => <Cell key={i} fill={e.color} />)}
                        </Pie>
                        <Tooltip formatter={withShare(costStructureData, formatCurrency)} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '11px' }} />
                        <Legend verticalAlign="bottom" height={32} iconSize={9} wrapperStyle={{ fontSize: '10px' }} />
                      </PieChart>
                    )}
                  </ResponsiveContainer>
                </ChartBox>
              </div>
              )}
            </div>

            {/* BẢNG TỔNG HỢP DOANH THU & LỢI NHUẬN THEO DỰ ÁN */}
            <div className="bg-white border-b border-slate-200 rounded-none p-0 space-y-0">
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
                        projectPnLData.map((row: any, idx: number) => {
                          const rev = Number(row['Doanh thu'] || 0);
                          const cost = Number(row['Giá vốn thực tế'] || 0);
                          const profit = rev - cost;
                          const margin = rev > 0 ? Math.round((profit / rev) * 100) : 0;
                          return (
                            <tr key={row.name || idx} className="hover:bg-slate-50/80">
                              <td className="py-2 px-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                              <td className="py-2 px-3 font-bold text-slate-800">{row.fullName || row.name}</td>
                              <td className="py-2 px-3 text-right font-mono text-blue-700 font-semibold">{formatCurrency(rev)}</td>
                              <td className="py-2 px-3 text-right font-mono text-rose-600 font-semibold">{formatCurrency(cost)}</td>
                              <td className={`py-2 px-3 text-right font-mono font-bold ${profit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                {formatCurrency(profit)}
                              </td>
                              <td className={`py-2 px-3 text-right font-mono font-bold ${margin >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                {margin}%
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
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

            {/* ======================================================== */}
            {/* MODULE 3: CÔNG VIỆC (Dự án, Phát sinh, Việc của tôi, Kế hoạch) */}
            {/* ======================================================== */}
            <div className="bg-white border-b border-slate-200 rounded-none p-0 space-y-0">
              <div
                onClick={() => setShowModule3(v => !v)}
                className="flex items-center justify-between border-b border-slate-100 px-3 py-2 cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-slate-500 text-lg">
                    {showModule3 ? 'keyboard_arrow_down' : 'keyboard_arrow_right'}
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
                    <span className="material-symbols-outlined text-base">checklist</span>
                  </span>
                  <h2 className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                    3. Khối Công Việc (Dự án, Phát sinh, Kế hoạch)
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => navigate('/task-assignment?tab=project_tasks')} className="text-xs font-semibold text-primary hover:underline">
                    Việc dự án
                  </button>
                  <span className="text-slate-300">•</span>
                  <button onClick={() => navigate('/task-assignment?tab=direct')} className="text-xs font-semibold text-slate-600 hover:underline">
                    Việc phát sinh
                  </button>
                  <span className="text-slate-300">•</span>
                  <button onClick={() => navigate('/work-plan')} className="text-xs font-semibold text-slate-600 hover:underline">
                    Kế hoạch tuần/tháng →
                  </button>
                </div>
              </div>

              <div className={showModule3 ? 'grid grid-cols-1 md:grid-cols-2 gap-0 divide-y md:divide-y-0 md:divide-x divide-slate-200' : 'hidden'}>
                {/* 3.1 Trạng thái công việc toàn hệ thống: donut có tổng ở giữa, chú thích dạng nhãn bên dưới */}
                <ChartBox title="Trạng thái công việc toàn hệ thống">
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    {globalTaskStatusData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-sm text-slate-400">Chưa có dữ liệu công việc</div>
                    ) : (
                      <PieChart>
                        <Pie
                          data={globalTaskStatusData}
                          cx="50%"
                          cy="44%"
                          innerRadius="56%"
                          outerRadius="80%"
                          dataKey="value"
                          stroke="#ffffff"
                          strokeWidth={2}
                          labelLine={false}
                          label={renderDonutPercent}
                        >
                          {globalTaskStatusData.map((e, i) => <Cell key={i} fill={e.color} />)}
                        </Pie>
                        <Tooltip formatter={withShare(globalTaskStatusData, (v) => `${v} công việc`)} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '11px' }} />
                      </PieChart>
                    )}
                  </ResponsiveContainer>
                  {globalTaskStatusData.length > 0 && (
                    <>
                      <div className="absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2 text-center pointer-events-none">
                        <div className="text-2xl font-extrabold text-slate-900 leading-none">{globalTaskStatusTotal}</div>
                        <div className="text-xs font-semibold text-slate-500 mt-0.5">việc</div>
                      </div>
                      <div className="absolute bottom-1 inset-x-2 flex flex-wrap justify-center gap-1.5 pointer-events-none">
                        {globalTaskStatusData.map(d => (
                          <span
                            key={d.name}
                            className="inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap"
                            style={{ color: TASK_STATUS_TEXT[d.name] ?? '#475569', borderColor: `${d.color}66`, backgroundColor: `${d.color}14` }}
                          >
                            {d.name} ({Math.round((d.value / globalTaskStatusTotal) * 100)}%)
                          </span>
                        ))}
                      </div>
                    </>
                  )}
                </ChartBox>

                {/* 3.2 KPI nhân viên: thanh ngang chồng; mỗi đoạn là tỷ lệ việc theo trạng thái, số bên phải là tỷ lệ hoàn thành */}
                <ChartBox title="KPI & khối lượng công việc nhân viên">
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    {kpiData.length === 0 ? (
                      <div className="flex flex-col items-center justify-center h-full text-slate-400 gap-1.5">
                        <span className="material-symbols-outlined text-3xl text-slate-300">assignment_turned_in</span>
                        <span className="text-xs font-medium">Chưa có dữ liệu công việc nhân viên</span>
                      </div>
                    ) : (
                      <BarChart data={kpiPercentData} margin={{ top: 8, right: isMobile ? 44 : 52, left: 0, bottom: 0 }} layout="vertical" barCategoryGap="24%">
                        <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                        <XAxis type="number" domain={[0, 100]} hide />
                        <YAxis dataKey="name" type="category" tick={{ fontSize: isMobile ? 10 : 11, fill: '#475569' }} tickLine={false} axisLine={false} width={isMobile ? 100 : 140} />
                        <Tooltip formatter={(v: any, name: any) => [`${Math.round(Number(v))}%`, name]} cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '12px' }} />
                        <Legend verticalAlign="bottom" align="center" iconSize={10} wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                        <Bar isAnimationActive={false} dataKey="Hoàn thành" stackId="a" fill="#10b981" barSize={18}>
                          <LabelList dataKey="Hoàn thành" position="center" formatter={pctInsideBar} style={{ fontSize: 10, fill: '#ffffff', fontWeight: 600 }} />
                        </Bar>
                        <Bar isAnimationActive={false} dataKey="Đang làm" stackId="a" fill="#3b82f6" barSize={18}>
                          <LabelList dataKey="Đang làm" position="center" formatter={pctInsideBar} style={{ fontSize: 10, fill: '#ffffff', fontWeight: 600 }} />
                        </Bar>
                        <Bar isAnimationActive={false} dataKey="Quá hạn" stackId="a" fill="#ef4444" barSize={18} radius={[0, 4, 4, 0]}>
                          <LabelList dataKey="Quá hạn" position="center" formatter={pctInsideBar} style={{ fontSize: 10, fill: '#ffffff', fontWeight: 600 }} />
                          <LabelList dataKey="Tỷ lệ (%)" position="right" formatter={(val: number) => `${val}%`} style={{ fontSize: isMobile ? 10 : 11, fill: '#0f172a', fontWeight: 700 }} />
                        </Bar>
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </ChartBox>
              </div>
            </div>

            {/* ======================================================== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
              
              {/* QUẢN LÝ HỒ SƠ (Chưa phân loại, Đầu vào, Đầu ra) */}
              <div className="bg-white border-b border-slate-200 rounded-none p-0 space-y-0">
                <div
                  onClick={() => setShowModule4(v => !v)}
                  className="flex items-center justify-between border-b border-slate-200 px-3 h-[42px] cursor-pointer select-none"
                >
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-slate-500 text-lg">
                      {showModule4 ? 'keyboard_arrow_down' : 'keyboard_arrow_right'}
                    </span>
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-rose-50 text-rose-600">
                      <span className="material-symbols-outlined text-base">folder_managed</span>
                    </span>
                    <h2 className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                      4. Quản Lý Hồ Sơ (Đầu vào - Đầu ra - Nghiệm thu)
                    </h2>
                  </div>
                  <button onClick={() => navigate('/document-tracking')} className="text-xs font-semibold text-rose-600 hover:underline">
                    Quản lý hồ sơ →
                  </button>
                </div>

                <div className={showModule4 ? 'h-[270px] w-full' : 'hidden'}>
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    <BarChart data={documentPipelineData} layout="vertical" margin={{ top: 10, right: 40, left: 10, bottom: 5 }}>
                      <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                      <XAxis type="number" domain={[0, 100]} hide />
                      <YAxis dataKey="step" type="category" tick={{ fontSize: 10, fill: '#475569' }} tickLine={false} axisLine={false} width={135} />
                      <Tooltip formatter={(val: number) => [`${val}%`, 'Tỷ lệ hoàn tất']} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '11px' }} />
                      <Bar dataKey="percent" radius={[0, 4, 4, 0]} maxBarSize={18}>
                        <LabelList dataKey="percent" position="right" formatter={(v: number) => `${v}%`} style={{ fontSize: 10, fill: '#0f172a', fontWeight: 700 }} />
                        {documentPipelineData.map((entry, index) => (
                          <Cell key={`funnel-cell-${index}`} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* TỔNG KHO VẬT TƯ (Tồn kho, Nhập kho, Xuất kho, Cấp phát tài sản) */}
              <div className="bg-white border-b border-slate-200 rounded-none p-0 space-y-0">
                <div className="flex items-center justify-between border-b border-slate-200 px-3 h-[42px]">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-50 text-amber-600">
                      <span className="material-symbols-outlined text-base">warehouse</span>
                    </span>
                    <h2 className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                      5. Tổng Kho & Tài Sản (Nhập - Xuất - Tồn kho)
                    </h2>
                  </div>
                  <button onClick={() => navigate('/materials')} className="text-xs font-semibold text-amber-600 hover:underline">
                    Xem tổng kho ({materials.length} mã) →
                  </button>
                </div>

                <div className={showModule4 ? 'h-[270px] w-full' : 'hidden'}>
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    {inventoryCategoryData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">Chưa có danh mục kho</div>
                    ) : (
                      <PieChart>
                        <Pie 
                          data={inventoryCategoryData} 
                          cx="50%" 
                          cy="48%" 
                          innerRadius="45%" 
                          outerRadius="75%" 
                          dataKey="value" 
                          stroke="none"
                        >
                          {inventoryCategoryData.map((e, i) => <Cell key={i} fill={e.color} />)}
                        </Pie>
                        <Tooltip formatter={withShare(inventoryCategoryData, (v) => `${v} đơn vị`)} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '11px' }} />
                        <Legend verticalAlign="bottom" height={32} iconSize={9} wrapperStyle={{ fontSize: '10px' }} />
                      </PieChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>

            </div>

            {/* ======================================================== */}
            {/* MODULE 6: CÔNG & LƯƠNG, NHÂN SỰ VÀ SỰ CỐ HIỆN TRƯỜNG */}
            {/* ======================================================== */}
            <div className="bg-white border-b border-slate-200 rounded-none p-0 space-y-0">
              <div
                onClick={() => setShowModule6(v => !v)}
                className="flex items-center justify-between border-b border-slate-100 px-3 py-2 cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-slate-500 text-lg">
                    {showModule6 ? 'keyboard_arrow_down' : 'keyboard_arrow_right'}
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-teal-50 text-teal-600">
                    <span className="material-symbols-outlined text-base">groups</span>
                  </span>
                  <h2 className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                    6. Công & Lương, Nhân Sự và Phản Hồi Hiện Trường
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => navigate('/attendance')} className="text-xs font-semibold text-teal-600 hover:underline">
                    Chấm công hôm nay ({topMetrics.attendanceTodayCount}/{topMetrics.activeEngineers})
                  </button>
                  <span className="text-slate-300">•</span>
                  <button onClick={() => navigate('/personnel')} className="text-xs font-semibold text-slate-600 hover:underline">
                    Phòng ban ({engineers.length} nhân sự) →
                  </button>
                </div>
              </div>

              <div className={showModule6 ? 'grid grid-cols-1 md:grid-cols-2 gap-0 divide-y md:divide-y-0 md:divide-x divide-slate-200' : 'hidden'}>
                {/* 6.1 Sự cố công trường */}
                <ChartBox title="Sự cố & Vấn đề hiện trường (Đã giải quyết vs Chờ xử lý)">
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    {issueData.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-1.5">
                        <span className="material-symbols-outlined text-3xl text-slate-300">verified</span>
                        <span className="text-xs font-medium">Không có sự cố nào ghi nhận</span>
                      </div>
                    ) : (
                      <PieChart>
                        <Pie 
                          data={issueData} 
                          cx="50%" 
                          cy="50%" 
                          innerRadius="50%" 
                          outerRadius="80%" 
                          dataKey="value" 
                          stroke="none"
                        >
                          {issueData.map((e, i) => <Cell key={i} fill={e.color} />)}
                        </Pie>
                        <Tooltip formatter={withShare(issueData, (v) => `${v} sự cố`)} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '11px' }} />
                        <Legend verticalAlign="bottom" height={36} iconSize={10} wrapperStyle={{ fontSize: '11px' }} />
                      </PieChart>
                    )}
                  </ResponsiveContainer>
                </ChartBox>

                {/* 6.2 Báo cáo nhật ký công trường */}
                <ChartBox title="Tần suất báo cáo nhật ký hiện trường theo dự án">
                  <ResponsiveContainer width="100%" height="100%" debounce={100}>
                    {fieldLogsData.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-1.5">
                        <span className="material-symbols-outlined text-3xl text-slate-300">add_a_photo</span>
                        <span className="text-xs font-medium">Chưa có nhật ký hiện trường</span>
                      </div>
                    ) : (
                      <BarChart data={fieldLogsData} margin={{ top: 10, right: 35, left: 0, bottom: 0 }} layout="vertical">
                        <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                        <XAxis type="number" hide />
                        <YAxis dataKey="name" type="category" tick={{ fontSize: isMobile ? 10 : 11, fill: '#475569' }} tickLine={false} axisLine={false} width={yAxisWidth} />
                        <Tooltip cursor={{ fill: '#f8fafc' }} formatter={(val: number) => [`${val} nhật ký`, 'Số lượng']} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                        <Bar dataKey="Số nhật ký" fill="#8b5cf6" radius={[0, 4, 4, 0]} maxBarSize={18}>
                          <LabelList dataKey="Số nhật ký" position="right" formatter={(val: number) => `${val} bài`} style={{ fontSize: isMobile ? 10 : 11, fill: '#8b5cf6', fontWeight: 600 }} />
                        </Bar>
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </ChartBox>
              </div>
            </div>

          </div>
        )}

      </div>
    </div>
  );
};
