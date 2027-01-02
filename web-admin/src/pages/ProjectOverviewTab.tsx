import { openExternalUrl } from '../utils/nativeFileUtils';
import React, { useMemo, useState } from 'react';
import { TelemetryRingGauge, BentoPanel } from '../components/dashboard/TelemetryRingGauge';
import { useParams, useNavigate } from 'react-router-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, hasPermission, isSystemAdmin, isCompanyAdmin, isDirector } from '../services/authStore';
import { isTechnicalAdminUser, getUserRankLevel } from '../utils/taskPermission';
import { isTaskSectionHeaderItem, isTaskActuallyDone, getTaskEffectiveProgress } from '../types';
import { calculateProjectFinancialPerformance } from '../utils/financialPerformanceUtils';
import { ResponsiveContainer, AreaChart, Area, CartesianGrid, XAxis, YAxis, Tooltip } from 'recharts';
import { useOverviewViews, OverviewView } from '../utils/overviewViewPrefs';
import { BarsView, ColumnsView, AltRow } from '../components/project/OverviewViews';

interface ChartBoxProps {
  title: string;
  total?: React.ReactNode;
  onAction?: () => void;
  actionText?: string;
  children: React.ReactNode;
  view?: OverviewView;
  altRows?: AltRow[];
  compact?: boolean;
}

const ChartBox: React.FC<ChartBoxProps> = ({ title, total, onAction, actionText, children, view, altRows, compact }) => {
  const alt = view && view !== 'default' && altRows
    ? (view === 'bars' ? <BarsView rows={altRows} /> : <ColumnsView rows={altRows} kind={view === 'line' ? 'line' : 'bar'} />)
    : null;
  return (
  <div className={`flex flex-col bg-white min-w-0 w-full overflow-hidden ${compact ? '' : 'min-h-[320px]'}`}>
    <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex items-center justify-between min-w-0 shrink-0">
      <span className="text-xs font-bold text-slate-700 uppercase truncate" title={title}>{title}</span>
      <div className="flex items-center gap-2 shrink-0">
        {total && <span className="text-[11px] font-bold text-slate-700 tabular-nums">{total}</span>}
        {onAction && actionText && (
          <button onClick={onAction} className="text-xs font-semibold text-[#002060] hover:underline">{actionText}</button>
        )}
      </div>
    </div>
    <div className="flex-1 w-full min-w-0 overflow-y-auto relative">
      {alt ?? children}
    </div>
  </div>
  );
};

export const ProjectOverviewTab: React.FC = () => {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const projects = useRealtimeStore(s => s.projects);
  const tasks = useRealtimeStore(s => s.tasks);
  const expenses = useRealtimeStore(s => s.expenses);
  const engineers = useRealtimeStore(s => s.engineers);
  const materialPlans = useRealtimeStore(s => s.materialPlans);
  const purchasingPlans = useRealtimeStore(s => s.purchasingPlans);
  const laborPayrolls = useRealtimeStore(s => s.laborPayrolls);
  const materials = useRealtimeStore(s => s.materials);
  const documentTracks = useRealtimeStore(s => s.documentTracks);
  const fieldLogs = useRealtimeStore(s => s.fieldLogs);
  const issues = useRealtimeStore(s => s.issues);

  const user = useAuthStore(s => s.user);

  const isAdmin = isSystemAdmin(user) || isCompanyAdmin(user) || isDirector(user) || getUserRankLevel(user) <= 2;
  const canViewTasks = isAdmin || hasPermission(user, 'VIEW_TASKS');

  const project = useMemo(() => {
    if (!projectId) return undefined;
    const normKey = String(projectId).trim().toUpperCase();
    return projects.find(p => {
      const pCode = String(p.code || '').trim().toUpperCase();
      const pId = String(p.id || '').trim().toUpperCase();
      const pName = String(p.name || '').trim().toUpperCase();
      return pCode === normKey || pId === normKey || pName === normKey;
    });
  }, [projectId, projects]);

  const pCodeUpper = useMemo(() => String(project?.code || '').trim().toUpperCase(), [project?.code]);
  const pIdUpper = useMemo(() => String(project?.id || '').trim().toUpperCase(), [project?.id]);
  const pNameUpper = useMemo(() => String(project?.name || '').trim().toUpperCase(), [project?.name]);

  const isProjectMatch = React.useCallback((codeOrId?: string) => {
    if (!project) return false;
    const u = String(codeOrId || '').trim().toUpperCase();
    return Boolean(u && (u === pCodeUpper || u === pIdUpper || u === pNameUpper));
  }, [project, pCodeUpper, pIdUpper, pNameUpper]);

  // ==========================================
  // 1. TIẾN ĐỘ & CÔNG VIỆC
  // ==========================================
  const projTasks = useMemo(() => {
    return tasks.filter(t => isProjectMatch(t.projectCode) && !isTaskSectionHeaderItem(t));
  }, [tasks, isProjectMatch]);
  
  const isTaskCompleted = React.useCallback((t: typeof tasks[number]) => {
    return isTaskActuallyDone(t);
  }, []);

  const totalTasks = projTasks.length > 0 ? projTasks.length : (project?.totalTasks || 0);
  const completedTasks = projTasks.length > 0 ? projTasks.filter(isTaskCompleted).length : (project?.completedTasks || 0);

  const calculatedPercent = useMemo(() => {
    if (projTasks.length === 0) return project?.progressPercent || 0;
    const totalProgressSum = projTasks.reduce((sum, t) => sum + Math.round(getTaskEffectiveProgress(t) * 100), 0);
    return Math.round(totalProgressSum / projTasks.length);
  }, [projTasks, project?.progressPercent]);

  const progressPercent = Math.min(100, Math.max(0, calculatedPercent));

  // Biểu đồ cột ngang (Tiến độ theo phân mục / sectionName)
  const sectionProgressData = useMemo(() => {
    const map = new Map<string, { total: number; done: number; progSum: number }>();
    projTasks.forEach(t => {
      const sec = t.sectionName || 'Hạng mục chung';
      if (!map.has(sec)) map.set(sec, { total: 0, done: 0, progSum: 0 });
      const item = map.get(sec)!;
      item.total++;
      if (isTaskCompleted(t)) item.done++;
      item.progSum += Math.round(getTaskEffectiveProgress(t) * 100);
    });

    return Array.from(map.entries())
      .map(([name, val]) => ({
        name,
        fullName: name,
        progress: Math.round(val.progSum / val.total),
        completed: val.done,
        total: val.total
      }))
      .sort((a, b) => a.progress - b.progress);
  }, [projTasks, isTaskCompleted]);

  // ==========================================
  // 2. TÀI CHÍNH, GIÁ VỐN & LỢI NHUẬN (P&L)
  // ==========================================
  const financialMetrics = useMemo(() => {
    return calculateProjectFinancialPerformance(
      project || null,
      purchasingPlans,
      expenses,
      laborPayrolls,
      documentTracks,
      materialPlans
    );
  }, [project, purchasingPlans, expenses, laborPayrolls, documentTracks, materialPlans]);

  const contractVal = project?.contractValue || financialMetrics.totalApprovedRevenue || 0;
  const revenueAccepted = financialMetrics.acceptedRevenue || financialMetrics.totalApprovedRevenue || contractVal;
  const totalCost = financialMetrics.totalActualCost || 0;
  const grossProfit = financialMetrics.actualEstimatedProfit || (revenueAccepted - totalCost);
  const marginPct = financialMetrics.actualGrossMarginPercent || (revenueAccepted > 0 ? (grossProfit / revenueAccepted) * 100 : 0);

  // Biểu đồ xu hướng dòng tiền / chi phí theo tháng (Area Chart)
  const monthlyExpenseTrendData = useMemo(() => {
    const projExpenses = expenses.filter(e => isProjectMatch(e.projectCode));
    const map = new Map<string, number>();

    // Khởi tạo 6 tháng gần nhất
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `T${d.getMonth() + 1}/${d.getFullYear().toString().slice(2)}`;
      map.set(key, 0);
    }

    projExpenses.forEach(e => {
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
      'Chi phí thực chi': amount
    }));
  }, [expenses, isProjectMatch]);

  // ==========================================
  // 3. KHO DỰ ÁN & CUNG ỨNG VẬT TƯ
  // ==========================================
  const projWarehouseMaterials = useMemo(() => materials ? materials.filter(m => isProjectMatch(m.projectCode)) : [], [materials, isProjectMatch]);
  const totalStockCount = projWarehouseMaterials.length;
  const totalStockQty = useMemo(() => projWarehouseMaterials.reduce((sum, m) => sum + (m.currentStock ?? m.volume ?? 0), 0), [projWarehouseMaterials]);

  // ==========================================
  // 4. HỒ SƠ PHÁP LÝ & NGHIỆM THU
  // ==========================================
  const projDocs = useMemo(() => documentTracks ? documentTracks.filter(d => isProjectMatch(d.projectCode) || isProjectMatch(d.projectId)) : [], [documentTracks, isProjectMatch]);
  const totalDocs = projDocs.length;

  const isDocCompleted = React.useCallback((d: typeof documentTracks[number]) => {
    if (d.isCompleted) return true;
    const st = String(d.docStatus || '').toLowerCase();
    return st.includes('ký') || st.includes('đủ') || st.includes('hoàn thành') || st.includes('duyệt') || st.includes('đã nhận') || st === 'done' || st === 'approved';
  }, []);

  const completedDocs = useMemo(() => projDocs.filter(isDocCompleted).length, [projDocs, isDocCompleted]);
  const pendingDocs = totalDocs - completedDocs;
  const docPercent = totalDocs > 0 ? Math.round((completedDocs / totalDocs) * 100) : 0;

  // ==========================================
  // 5. HIỆN TRƯỜNG & SỰ CỐ
  // ==========================================
  const projLogs = useMemo(() => fieldLogs ? fieldLogs.filter(l => isProjectMatch(l.projectCode)) : [], [fieldLogs, isProjectMatch]);
  const projIssues = useMemo(() => issues ? issues.filter(i => isProjectMatch(i.projectCode)) : [], [issues, isProjectMatch]);
  const unresolvedIssues = useMemo(() => projIssues.filter(i => i.status !== 'RESOLVED'), [projIssues]);

  // ==========================================
  // 6. PHÂN CÔNG NHÂN SỰ & TẢI CÔNG VIỆC
  // ==========================================
  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const cleanStaffName = (raw?: string) => {
    if (!raw) return '';
    const cleaned = raw.split('|')[0].trim();
    return cleaned && !UUID_REGEX.test(cleaned) ? cleaned : '';
  };
  const assignedEngineers = useMemo(() => {
    if (!project) return [];

    const names = new Set<string>();
    engineers.forEach(eng => {
      if (isTechnicalAdminUser(eng)) return;
      const isMem = (Array.isArray(project.members) && project.members.includes(eng.id)) ||
                    (Array.isArray(project.memberIds) && project.memberIds.includes(eng.id)) ||
                    (Array.isArray(eng.projectCodes) && eng.projectCodes.some(c => isProjectMatch(c)));
      if (isMem) names.add(eng.name);
    });

    projTasks.forEach(t => {
      const rawName = String(t.assignedEngineerName || '').trim();
      if (rawName) {
        rawName.split(',').map(cleanStaffName).filter(Boolean).forEach(n => {
          if (n.toLowerCase() !== 'admin') names.add(n);
        });
      }
    });

    return Array.from(names);
  }, [engineers, project, projTasks, isProjectMatch]);

  // Nhóm trạng thái loại trừ nhau
  const taskBuckets = useMemo(() => {
    let done = 0, overdue = 0, inProgress = 0, pending = 0;
    const now = Date.now();
    projTasks.forEach(t => {
      if (isTaskCompleted(t)) { done++; return; }
      if (t.dueDate && new Date(t.dueDate).getTime() < now) { overdue++; return; }
      const st = String(t.status || '').trim().toLowerCase();
      if (st === 'chờ nghiệm thu' || st === 'review' || st === 'đang làm' || st === 'in_progress' || (t.progress && t.progress > 0)) inProgress++;
      else pending++;
    });
    if (projTasks.length === 0) done = completedTasks;
    return { done, overdue, inProgress, pending };
  }, [projTasks, isTaskCompleted, completedTasks]);

  const statusRows = [
    { label: 'Hoàn thành', count: taskBuckets.done, color: '#059669', filter: 'done' },
    { label: 'Đang làm', count: taskBuckets.inProgress, color: '#002060', filter: 'in_progress' },
    { label: 'Quá hạn', count: taskBuckets.overdue, color: '#DC2626', filter: 'overdue' },
    { label: 'Chưa làm', count: taskBuckets.pending, color: '#94A3B8', filter: 'pending' },
  ];

  const [isInfoExpanded, setIsInfoExpanded] = useState(true);
  const [isNotesExpanded, setIsNotesExpanded] = useState(true);
  const [selectedUserSheet, setSelectedUserSheet] = useState<any | null>(null);

  const projectEngineers = useMemo(() => {
    if (!project) return [];
    return engineers.filter(e => {
      if (isTechnicalAdminUser(e)) return false;
      const assignedProjects: string[] = (e as any).assignedProjects || (e as any).assigned_projects || [];
      return (
        (Array.isArray(project.members) && project.members.includes(e.id)) ||
        (Array.isArray(project.memberIds) && project.memberIds.includes(e.id)) ||
        (Array.isArray(e.projectCodes) && e.projectCodes.some(c => isProjectMatch(c))) ||
        (Array.isArray(assignedProjects) && assignedProjects.some(c => isProjectMatch(c))) ||
        e.id === project.managerId
      );
    });
  }, [engineers, project, isProjectMatch]);

  const financeRows = [
    { label: 'Hợp đồng gốc', val: contractVal, color: '#94A3B8' },
    { label: 'Đã nghiệm thu', val: revenueAccepted, color: '#002060' },
    { label: 'Chi phí thực tế', val: totalCost, color: '#D97706' },
    { label: 'Lợi nhuận gộp', val: grossProfit, color: '#059669' },
  ];

  const trendTotal = monthlyExpenseTrendData.reduce((s, m) => s + (m['Chi phí thực chi'] || 0), 0);

  const recentPendingDocs = useMemo(() =>
    projDocs.filter(d => !isDocCompleted(d))
      .sort((a, b) => new Date(b.sendDate || 0).getTime() - new Date(a.sendDate || 0).getTime())
      .slice(0, 5), [projDocs, isDocCompleted]);

  const staffLoadRows = useMemo(() => {
    const map = new Map<string, { inProgress: number; overdue: number; done: number; total: number }>();
    assignedEngineers.forEach(n => map.set(n, { inProgress: 0, overdue: 0, done: 0, total: 0 }));
    const now = Date.now();
    projTasks.forEach(t => {
      const raw = String(t.assignedEngineerName || '').trim();
      if (!raw) return;
      raw.split('|')[0].split(',').map(cleanStaffName).filter(Boolean).forEach(name => {
        if (name.toLowerCase() === 'admin') return;
        if (!map.has(name)) map.set(name, { inProgress: 0, overdue: 0, done: 0, total: 0 });
        const it = map.get(name)!;
        it.total++;
        if (isTaskCompleted(t)) it.done++;
        else if (t.dueDate && new Date(t.dueDate).getTime() < now) it.overdue++;
        else it.inProgress++;
      });
    });
    return Array.from(map.entries()).map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.overdue - a.overdue || b.inProgress - a.inProgress || a.name.localeCompare(b.name));
  }, [assignedEngineers, projTasks, isTaskCompleted]);

  const formatCurrency = (val: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val);
  const formatShortCurrency = (val: number) => {
    if (Math.abs(val) >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)} tỷ`;
    if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(1)} tr`;
    return val.toLocaleString('vi-VN') + ' đ';
  };

  const views = useOverviewViews();

  const procurement = useMemo(() => {
    const plans = (materialPlans || []).filter(p => isProjectMatch(p.projectCode) && !(p as any).isHeader && !(p as any).isCategory);
    const rows = [
      { label: 'Đã có hàng', match: ['đã có hàng'], color: '#059669', count: 0, vol: 0 },
      { label: 'Đang giao', match: ['đang giao'], color: '#002060', count: 0, vol: 0 },
      { label: 'Đã đặt hàng', match: ['đã đặt hàng'], color: '#002060', count: 0, vol: 0 },
      { label: 'Đang đặt hàng', match: ['đang đặt hàng'], color: '#D97706', count: 0, vol: 0 },
      { label: 'Chưa đặt hàng', match: ['chưa đặt hàng', ''], color: '#94A3B8', count: 0, vol: 0 },
    ];
    let totalVol = 0;
    plans.forEach(p => {
      const st = String((p as any).orderedStatus || '').trim().toLowerCase();
      const row = rows.find(r => r.match.includes(st)) || rows[4];
      const vol = Number((p as any).contractVolume ?? (p as any).volume ?? 0) || 0;
      row.count++; row.vol += vol; totalVol += vol;
    });
    return { rows, total: plans.length, totalVol };
  }, [materialPlans, isProjectMatch]);
  const procOrdered = procurement.rows.filter(r => r.label !== 'Chưa đặt hàng').reduce((s, r) => s + r.count, 0);

  const inventoryRows = useMemo(() => {
    const map = new Map<string, { codes: number; stock: number }>();
    projWarehouseMaterials.forEach(m => {
      const c = m.category || (m as any).systemGroup || 'Vật tư chính';
      const it = map.get(c) || { codes: 0, stock: 0 };
      it.codes++;
      it.stock += Number(m.currentStock ?? m.volume ?? 0) || 0;
      map.set(c, it);
    });
    return Array.from(map.entries()).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.stock - a.stock);
  }, [projWarehouseMaterials]);
  const outOfStock = projWarehouseMaterials.filter(m => (Number(m.currentStock ?? m.volume ?? 0) || 0) <= 0).length;

  const issueStatusRows = [
    { label: 'Mới / chưa xử lý', count: projIssues.filter(i => i.status === 'OPEN').length, color: '#DC2626' },
    { label: 'Đang xử lý', count: projIssues.filter(i => i.status === 'PROCESSING').length, color: '#D97706' },
    { label: 'Đã xử lý', count: projIssues.filter(i => i.status === 'RESOLVED').length, color: '#059669' },
  ];
  const recentOpenIssues = useMemo(() =>
    projIssues.filter(i => i.status !== 'RESOLVED')
      .sort((a, b) => new Date(b.reportedTime || 0).getTime() - new Date(a.reportedTime || 0).getTime())
      .slice(0, 5), [projIssues]);
  const priorityLabel: Record<string, string> = { CRITICAL: 'Khẩn cấp', WARNING: 'Cảnh báo', STANDARD: 'Thường' };

  const overdueTasksTop = useMemo(() => {
    const now = Date.now();
    return projTasks
      .filter(t => !isTaskCompleted(t) && t.dueDate && new Date(t.dueDate).getTime() < now)
      .map(t => ({ t, days: Math.floor((now - new Date(t.dueDate as string).getTime()) / 86400000) }))
      .sort((a, b) => b.days - a.days)
      .slice(0, 5);
  }, [projTasks, isTaskCompleted]);

  // Dữ liệu cho các kiểu hiển thị thay thế (chọn trong Cài đặt)
  const altStatus: AltRow[] = statusRows.map(r => ({ label: r.label, value: r.count, color: r.color }));
  const altSections: AltRow[] = sectionProgressData.map(s => ({ label: s.fullName, value: s.progress, color: s.progress < 30 ? '#DC2626' : s.progress <= 80 ? '#D97706' : '#059669', display: `${s.progress}%` }));
  const altFinance: AltRow[] = financeRows.map(r => ({ label: r.label, value: r.val, color: r.val < 0 ? '#DC2626' : r.color, display: formatShortCurrency(r.val) }));
  const altTrend: AltRow[] = monthlyExpenseTrendData.map(m => ({ label: m.month, value: m['Chi phí thực chi'] || 0, color: '#002060', display: formatShortCurrency(m['Chi phí thực chi'] || 0) }));
  const altDocs: AltRow[] = [{ label: 'Đã duyệt', value: completedDocs, color: '#059669' }, { label: 'Đang xử lý', value: pendingDocs, color: '#D97706' }];
  const altStaff: AltRow[] = staffLoadRows.map(s => ({ label: s.name, value: s.total, color: s.overdue > 0 ? '#DC2626' : '#002060' }));
  const altProc: AltRow[] = procurement.rows.map(r => ({ label: r.label, value: r.count, color: r.color }));
  const altInv: AltRow[] = inventoryRows.slice(0, 8).map(r => ({ label: r.name, value: r.stock, color: '#002060' }));
  const altIssues: AltRow[] = issueStatusRows.map(r => ({ label: r.label, value: r.count, color: r.color }));
  const altOverdue: AltRow[] = overdueTasksTop.map(o => ({ label: o.t.name, value: o.days, color: '#DC2626', display: `${o.days} ngày` }));

  if (!project) {
    return <div className="p-2 sm:p-3 text-center text-slate-500">Không tìm thấy thông tin dự án.</div>;
  }

  return (
    <div className="p-[2px] m-0 space-y-0 overflow-y-auto bg-slate-50 flex-1 pb-32 w-full">

      {/* MOBILE (No-Slop) */}
      <div className="md:hidden bg-white pb-24 divide-y divide-slate-200 border-b border-slate-200">

        {/* THÔNG TIN DỰ ÁN */}
        <div>
          <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex items-center justify-between cursor-pointer" onClick={() => setIsInfoExpanded(!isInfoExpanded)}>
            <span className="text-xs font-bold uppercase text-slate-700">Thông tin dự án</span>
            <span className="text-[11px] font-semibold text-[#002060]">{isInfoExpanded ? 'Thu gọn' : 'Mở rộng'}</span>
          </div>
          {isInfoExpanded && (
            <div className="divide-y divide-slate-200 text-xs">
              {[
                ['Mã dự án', project.code || 'DA'],
                ['Chủ đầu tư', project.client || 'Chưa cập nhật'],
                ['Thời gian', `${project.startDate ? project.startDate.split('-').reverse().join('/') : '—'}${project.endDate ? ` → ${project.endDate.split('-').reverse().join('/')}` : ''}`],
                ['Giá trị HĐ', formatCurrency(project.contractValue || 0)],
              ].map(([k, v]) => (
                <div key={k} className="grid grid-cols-[100px_1fr] px-3 py-1.5 min-w-0">
                  <span className="text-slate-500">{k}</span>
                  <span className="font-semibold text-slate-800 break-words tabular-nums">{v}</span>
                </div>
              ))}
              <div className="grid grid-cols-[100px_1fr] px-3 py-1.5 min-w-0">
                <span className="text-slate-500">Địa điểm</span>
                <button
                  type="button"
                  onClick={() => { void openExternalUrl(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(project.location || project.name)}`); }}
                  className="text-[#002060] font-semibold text-left hover:underline break-words"
                >
                  {project.location || 'Bấm để định vị Google Maps'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* MES TELEMETRY GAUGES (MOBILE) */}
        <div className="p-2 bg-[#F4F6F9]">
          <BentoPanel title="Chỉ số Điều hành Dự án (MES)" subtitle="4 trụ cột tiến độ – tài chính – hồ sơ – kho" bodyClassName="p-2">
            <div className="grid grid-cols-2 gap-[2px]">
              <TelemetryRingGauge
                label="Tiến độ công việc"
                valuePct={progressPercent}
                color="#0284C7"
                subLabel={`${completedTasks}/${totalTasks} việc`}
                onClick={() => canViewTasks && navigate(`/projects/${project.id}/tasks`)}
              />
              <TelemetryRingGauge
                label="Doanh thu NT"
                valuePct={contractVal > 0 ? Math.min(100, Math.round((revenueAccepted / contractVal) * 100)) : 0}
                color="#059669"
                subLabel={formatShortCurrency(revenueAccepted)}
                onClick={() => navigate(`/projects/${project.id}/cost-plan`)}
              />
              <TelemetryRingGauge
                label="Hồ sơ A-B"
                valuePct={docPercent}
                color="#002060"
                subLabel={`${completedDocs}/${totalDocs} bộ`}
                onClick={() => navigate(`/projects/${project.id}/documents`)}
              />
              <TelemetryRingGauge
                label="Mã vật tư tồn"
                valuePct={totalStockCount > 0 ? 100 : 0}
                centerText={String(totalStockCount)}
                color="#0284C7"
                subLabel={`${totalStockQty.toLocaleString('vi-VN')} đv`}
                onClick={() => navigate(`/projects/${project.id}/inventory`)}
              />
            </div>
          </BentoPanel>
        </div>

        {/* KPI 2x2 */}
        <div>
          <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 text-xs font-bold uppercase text-slate-700">Chỉ số hạng mục</div>
          <div className="grid grid-cols-2 divide-x divide-y divide-slate-200">
            {[
              { l: 'Tổng hạng mục', v: totalTasks, c: '#002060' },
              { l: 'Hoàn thành', v: completedTasks, c: '#059669' },
              { l: 'Đang thực hiện', v: taskBuckets.inProgress, c: '#002060' },
              { l: 'Trễ hạn', v: taskBuckets.overdue, c: '#DC2626' },
            ].map(k => (
              <div key={k.l} className="px-3 py-2">
                <div className="text-[11px] font-semibold text-slate-500">{k.l}</div>
                <div className="text-2xl font-bold tabular-nums" style={{ color: k.c }}>{k.v}</div>
              </div>
            ))}
          </div>
        </div>

        {/* TIẾN ĐỘ */}
        <div>
          <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-700">Tiến độ tổng thể</span>
            <span className="text-xs font-bold text-[#002060] tabular-nums">{progressPercent}%</span>
          </div>
          <div className="px-3 py-2 space-y-2">
            <div className="w-full h-3 bg-slate-100 flex">
              {statusRows.map(r => (
                <div key={r.label} className="h-full" style={{ width: `${totalTasks > 0 ? (r.count / totalTasks) * 100 : 0}%`, background: r.color }} />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600 tabular-nums">
              {statusRows.map(r => (
                <div key={r.label}><span className="inline-block w-2 h-2 mr-1.5" style={{ background: r.color }} />{r.label}: <b>{r.count}</b></div>
              ))}
            </div>
          </div>
        </div>

        {/* NHÂN SỰ */}
        <div>
          <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 text-xs font-bold uppercase text-slate-700">Nhân sự phụ trách ({projectEngineers.length})</div>
          <div className="divide-y divide-slate-200">
            {projectEngineers.map(eng => (
              <button key={eng.id} type="button" onClick={() => setSelectedUserSheet(eng)} className="w-full flex items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50">
                <span className="font-semibold text-slate-800 break-words min-w-0">{eng.name}</span>
                <span className="text-[11px] text-slate-500 shrink-0 ml-2">{eng.role || 'Kỹ sư'}</span>
              </button>
            ))}
            {projectEngineers.length === 0 && <div className="px-3 py-2 text-xs text-slate-500 tabular-nums">0 nhân sự</div>}
          </div>
        </div>

        {/* GHI CHÚ */}
        <div>
          <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex items-center justify-between cursor-pointer" onClick={() => setIsNotesExpanded(!isNotesExpanded)}>
            <span className="text-xs font-bold uppercase text-slate-700">Ghi chú dự án</span>
            <span className="text-[11px] font-semibold text-[#002060]">{isNotesExpanded ? 'Thu gọn' : 'Mở rộng'}</span>
          </div>
          {isNotesExpanded && (
            <p className="px-3 py-2 text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">{project.notes || 'Chưa có ghi chú nào cho dự án này.'}</p>
          )}
        </div>

        {/* CHI TIẾT NHÂN SỰ */}
        {selectedUserSheet && (
          <div className="fixed inset-0 z-50 flex flex-col justify-end">
            <div className="absolute inset-0 bg-slate-900/40" onClick={() => setSelectedUserSheet(null)} />
            <div className="relative bg-white z-10 border-t border-slate-200">
              <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-700 break-words min-w-0">{selectedUserSheet.name} • {selectedUserSheet.role || 'Kỹ sư công trình'}</span>
                <button type="button" onClick={() => setSelectedUserSheet(null)} className="text-xs font-semibold text-[#002060] shrink-0 ml-2">Đóng</button>
              </div>
              <div className="divide-y divide-slate-200 text-xs">
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-slate-500">Số điện thoại</span>
                  {selectedUserSheet.phone ? (
                    <a href={`tel:${selectedUserSheet.phone}`} className="text-[#002060] font-semibold hover:underline">{selectedUserSheet.phone}</a>
                  ) : <span className="text-slate-500">Chưa cập nhật</span>}
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-slate-500">Email</span>
                  <span className="font-semibold text-slate-800 break-all">{selectedUserSheet.email || 'Chưa cập nhật'}</span>
                </div>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* DESKTOP */}
      <div className="hidden md:block w-full bg-[#F4F6F9] p-[2px] space-y-[2px]">
        <BentoPanel title="Chỉ số Điều hành Dự án (MES)" subtitle="4 trụ cột tiến độ – tài chính – hồ sơ – kho" bodyClassName="p-2">
          <div className="grid grid-cols-4 gap-[2px]">
            <TelemetryRingGauge
              label="Tiến độ công việc"
              valuePct={progressPercent}
              color="#0284C7"
              subLabel={`${completedTasks}/${totalTasks} việc`}
              onClick={() => canViewTasks && navigate(`/projects/${project.id}/tasks`)}
            />
            <TelemetryRingGauge
              label="Doanh thu NT"
              valuePct={contractVal > 0 ? Math.min(100, Math.round((revenueAccepted / contractVal) * 100)) : 0}
              color="#059669"
              subLabel={formatShortCurrency(revenueAccepted)}
              onClick={() => navigate(`/projects/${project.id}/cost-plan`)}
            />
            <TelemetryRingGauge
              label="Hồ sơ A-B"
              valuePct={docPercent}
              color="#002060"
              subLabel={`${completedDocs}/${totalDocs} bộ`}
              onClick={() => navigate(`/projects/${project.id}/documents`)}
            />
            <TelemetryRingGauge
              label="Mã vật tư tồn"
              valuePct={totalStockCount > 0 ? 100 : 0}
              centerText={String(totalStockCount)}
              color="#0284C7"
              subLabel={`${totalStockQty.toLocaleString('vi-VN')} đv`}
              onClick={() => navigate(`/projects/${project.id}/inventory`)}
            />
          </div>
        </BentoPanel>

        <div className="bg-white border border-slate-300/80">
        {/* KPI 6 Ô */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y lg:divide-y-0 divide-slate-200 border-b border-slate-200">
          {[
            {
              key: 'k1', label: '1. Tiến độ việc', value: `${progressPercent}%`, sub: `${completedTasks}/${totalTasks} việc xong${taskBuckets.overdue > 0 ? ` • ${taskBuckets.overdue} trễ` : ''}`,
              color: '#002060', bar: progressPercent, go: () => canViewTasks && navigate(`/projects/${project.id}/tasks`),
            },
            {
              key: 'k2', label: '2. Doanh thu NT', value: formatShortCurrency(revenueAccepted), sub: `HĐ: ${formatShortCurrency(contractVal)}`,
              color: '#059669', bar: revenueAccepted > 0 && contractVal > 0 ? Math.min(100, Math.round((revenueAccepted / contractVal) * 100)) : null,
              go: () => navigate(`/projects/${project.id}/cost-plan`),
            },
            {
              key: 'k3', label: '3. Chi phí / Lãi P&L', value: formatShortCurrency(totalCost), sub: `Lãi gộp: ${formatShortCurrency(grossProfit)} (${marginPct.toFixed(1)}%)`,
              color: grossProfit >= 0 ? '#059669' : '#DC2626', bar: null, subRed: grossProfit < 0,
              go: () => navigate(`/projects/${project.id}/cost-plan`),
            },
            {
              key: 'k4', label: '4. Kho dự án', value: String(totalStockCount), sub: `mã • ${totalStockQty.toLocaleString('vi-VN')} đv tồn`,
              color: '#002060', bar: null, go: () => navigate(`/projects/${project.id}/inventory`),
            },
            {
              key: 'k5', label: '5. Hồ sơ A-B', value: `${docPercent}%`, sub: `${completedDocs}/${totalDocs} bộ • còn ${pendingDocs} chưa duyệt`,
              color: '#002060', bar: docPercent, go: () => navigate(`/projects/${project.id}/documents`),
            },
            {
              key: 'k6', label: '6. Hiện trường & Sự cố', value: String(projLogs.length), sub: `nhật ký • ${unresolvedIssues.length} sự cố • ${assignedEngineers.length} nhân sự`,
              color: '#002060', bar: null, subRed: unresolvedIssues.length > 0, go: () => navigate(`/projects/${project.id}/field-logs`),
            },
          ].map(k => (
            <div key={k.key} onClick={k.go} className="px-2.5 py-2 cursor-pointer hover:bg-slate-50 min-w-0 bg-white">
              <div className="text-[11px] font-semibold text-slate-500 truncate">{k.label}</div>
              <div className="text-2xl font-bold leading-tight tabular-nums truncate" style={{ color: k.color }} title={String(k.value)}>{k.value}</div>
              {k.bar !== null && (
                <div className="w-full h-1 bg-slate-100 my-0.5"><div className="h-full" style={{ width: `${k.bar}%`, background: k.color }} /></div>
              )}
              <div className={`text-[11px] truncate tabular-nums ${k.subRed ? 'text-[#DC2626] font-semibold' : 'text-slate-500'}`} title={k.sub}>{k.sub}</div>
            </div>
          ))}
        </div>

        {/* LƯỚI 3 x 2 */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-x divide-y divide-slate-200 border-b border-slate-200">

          {/* 1. Cơ cấu trạng thái */}
          <ChartBox view={views.status} altRows={altStatus} title="1. Cơ cấu trạng thái công việc" total={`${totalTasks} việc`} actionText="Chi tiết" onAction={() => navigate(`/projects/${project.id}/tasks`)}>
            <div className="p-3 text-xs tabular-nums">
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-bold text-[#002060]">{totalTasks}</span>
                <span className="text-[11px] text-slate-500">{progressPercent}% hoàn thành</span>
              </div>
              <div className="w-full h-3 bg-slate-100 flex my-2">
                {statusRows.map(r => (
                  <div key={r.label} className="h-full" style={{ width: `${totalTasks > 0 ? (r.count / totalTasks) * 100 : 0}%`, background: r.color }} />
                ))}
              </div>
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200">
                    <th className="text-left font-semibold py-1">Trạng thái</th>
                    <th className="text-right font-semibold py-1">Số việc</th>
                    <th className="text-right font-semibold py-1 w-12">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {statusRows.map(r => (
                    <tr key={r.label} onClick={() => navigate(`/projects/${project.id}/tasks?status=${r.filter}`)} className="hover:bg-slate-50 cursor-pointer">
                      <td className="py-1.5 text-slate-700 font-medium">
                        <span className="inline-block w-2 h-2 mr-1.5 align-middle" style={{ background: r.color }} />{r.label}
                      </td>
                      <td className="py-1.5 text-right font-semibold text-slate-800">{r.count}</td>
                      <td className="py-1.5 text-right text-slate-500">{totalTasks > 0 ? Math.round((r.count / totalTasks) * 100) : 0}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartBox>

          {/* 2. Tiến độ theo phân mục */}
          <ChartBox view={views.sections} altRows={altSections} title="2. Tiến độ theo phân mục chính" total={`${progressPercent}% tổng thể`} actionText="Xem việc" onAction={() => navigate(`/projects/${project.id}/tasks`)}>
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-[11px] text-slate-500 border-b border-slate-200">
                  <th className="text-left font-semibold px-2.5 py-1.5">Phân mục</th>
                  <th className="w-24 px-1 py-1.5" />
                  <th className="text-right font-semibold px-2.5 py-1.5 w-12">%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sectionProgressData.length === 0 && (
                  <tr>
                    <td className="px-2.5 py-1.5 text-slate-500">—</td>
                    <td className="px-1"><div className="h-1 bg-slate-100" /></td>
                    <td className="px-2.5 text-right font-semibold text-slate-500">0%</td>
                  </tr>
                )}
                {sectionProgressData.map((sec, idx) => {
                  const c = sec.progress < 30 ? '#DC2626' : sec.progress <= 80 ? '#D97706' : '#059669';
                  return (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="px-2.5 py-1.5 text-slate-700 font-medium leading-tight line-clamp-2 break-words" title={sec.fullName}>{sec.fullName}</td>
                      <td className="px-1 w-24">
                        <div className="w-full h-1 bg-slate-100"><div className="h-full" style={{ width: `${Math.min(100, Math.max(0, sec.progress))}%`, background: c }} /></div>
                      </td>
                      <td className="px-2.5 text-right font-semibold" style={{ color: c }}>{sec.progress}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ChartBox>

          {/* 3. Doanh thu - Chi phí - Lãi gộp */}
          <ChartBox view={views.finance} altRows={altFinance} title="3. So sánh doanh thu - chi phí - lãi gộp" total={`${marginPct.toFixed(1)}% lãi`} actionText="Bảng P&L" onAction={() => navigate(`/projects/${project.id}/cost-plan`)}>
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-[11px] text-slate-500 border-b border-slate-200">
                  <th className="text-left font-semibold px-2.5 py-1.5">Chỉ tiêu</th>
                  <th className="text-right font-semibold px-2 py-1.5">Giá trị</th>
                  <th className="w-20 px-1 py-1.5" />
                  <th className="text-right font-semibold px-2.5 py-1.5 w-12">%HĐ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {financeRows.map(r => {
                  const pct = contractVal > 0 ? Math.round((r.val / contractVal) * 100) : 0;
                  const neg = r.val < 0;
                  return (
                    <tr key={r.label} className="hover:bg-slate-50">
                      <td className="px-2.5 py-1.5 font-medium text-slate-700">{r.label}</td>
                      <td className={`px-2 py-1.5 text-right font-semibold whitespace-nowrap ${neg ? 'text-[#DC2626]' : 'text-slate-800'}`} title={formatCurrency(r.val)}>{formatShortCurrency(r.val)}</td>
                      <td className="px-1"><div className="w-full h-1 bg-slate-100"><div className="h-full" style={{ width: `${Math.min(100, Math.max(0, Math.abs(pct)))}%`, background: neg ? '#DC2626' : r.color }} /></div></td>
                      <td className={`px-2.5 text-right ${neg ? 'text-[#DC2626] font-semibold' : 'text-slate-500'}`}>{pct}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ChartBox>

          {/* 4. Xu hướng chi phí */}
          <ChartBox view={views.trend} altRows={altTrend} title="4. Xu hướng chi phí 6 tháng" total={formatShortCurrency(trendTotal)} actionText="Chi phí" onAction={() => navigate(`/projects/${project.id}/cost-plan?tab=EXPENSE`)}>
            <div className="flex flex-col h-full">
              <div className="flex-1 min-h-[190px] px-2 pt-3">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthlyExpenseTrendData} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748B' }} axisLine={{ stroke: '#E2E8F0' }} tickLine={false} interval={0} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748B' }} tickFormatter={formatShortCurrency} axisLine={false} tickLine={false} width={56} domain={[0, (max: number) => (max > 0 ? max : 1)]} />
                    <Tooltip formatter={(val: number) => formatCurrency(val)} contentStyle={{ borderRadius: '0px', border: '1px solid #cbd5e1', boxShadow: 'none', fontSize: '11px' }} />
                    <Area type="monotone" dataKey="Chi phí thực chi" stroke="#002060" fill="#002060" fillOpacity={0.14} strokeWidth={2} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 divide-x divide-slate-200 border-t border-slate-200 text-[11px] tabular-nums">
                <div className="px-3 py-1.5 text-slate-500">Tổng 6 tháng: <b className="text-slate-800">{formatShortCurrency(trendTotal)}</b></div>
                <div className="px-3 py-1.5 text-slate-500 text-right">TB/tháng: <b className="text-slate-800">{formatShortCurrency(Math.round(trendTotal / 6))}</b></div>
              </div>
            </div>
          </ChartBox>

          {/* 5. Hồ sơ A-B */}
          <ChartBox view={views.docs} altRows={altDocs} title="5. Hồ sơ A-B" total={`${completedDocs}/${totalDocs} bộ`} actionText="Quản lý" onAction={() => navigate(`/projects/${project.id}/documents`)}>
            <div className="text-xs tabular-nums">
              <div className="px-3 pt-2">
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-slate-600">Đã duyệt: <b className="text-[#059669]">{completedDocs}</b></span>
                  <span className="text-slate-600">Đang xử lý: <b className="text-[#D97706]">{pendingDocs}</b></span>
                </div>
                <div className="w-full h-3 bg-slate-100 flex">
                  <div className="h-full bg-[#059669]" style={{ width: `${totalDocs > 0 ? (completedDocs / totalDocs) * 100 : 0}%` }} />
                  <div className="h-full bg-[#D97706]" style={{ width: `${totalDocs > 0 ? (pendingDocs / totalDocs) * 100 : 0}%` }} />
                </div>
              </div>
              <table className="w-full text-[11px] mt-2">
                <thead>
                  <tr className="text-slate-500 border-y border-slate-200">
                    <th className="text-left font-semibold px-3 py-1">Tên</th>
                    <th className="text-left font-semibold px-1 py-1">Loại</th>
                    <th className="text-left font-semibold px-1 py-1">Trạng thái</th>
                    <th className="text-right font-semibold px-3 py-1">Ngày</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {recentPendingDocs.length === 0 && (
                    <tr><td className="px-3 py-1.5 text-slate-500" colSpan={4}>0 hồ sơ chưa duyệt</td></tr>
                  )}
                  {recentPendingDocs.map(d => (
                    <tr key={d.id} onClick={() => navigate(`/projects/${project.id}/documents`)} className="hover:bg-slate-50 cursor-pointer">
                      <td className="px-3 py-1.5 text-slate-700 font-medium break-words line-clamp-2" title={d.contractName}>{d.contractName || d.contractNo || '---'}</td>
                      <td className="px-1 text-slate-600 whitespace-nowrap">{d.docType || d.side || '---'}</td>
                      <td className="px-1 text-[#D97706] font-semibold">{d.docStatus || 'Chờ xử lý'}</td>
                      <td className="px-3 text-right text-slate-500 whitespace-nowrap">{d.sendDate ? new Date(d.sendDate).toLocaleDateString('vi-VN') : '---'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartBox>

          {/* 6. Tải công việc theo kỹ sư */}
          <ChartBox view={views.staff} altRows={altStaff} title="6. Tải công việc theo kỹ sư" total={`${staffLoadRows.length} nhân sự`} actionText="Phân công" onAction={() => navigate(`/task-assignment?tab=project_tasks&project=${encodeURIComponent(project.code)}`)}>
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-[11px] text-slate-500 border-b border-slate-200">
                  <th className="text-left font-semibold px-3 py-1">Họ tên</th>
                  <th className="text-right font-semibold px-1 py-1">Đang làm</th>
                  <th className="text-right font-semibold px-1 py-1">Quá hạn</th>
                  <th className="text-right font-semibold px-1 py-1">Hoàn thành</th>
                  <th className="text-right font-semibold px-3 py-1">Tổng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {staffLoadRows.length === 0 && (
                  <tr>
                    <td className="px-3 py-1.5 text-slate-500">—</td>
                    <td className="px-1 text-right">0</td><td className="px-1 text-right">0</td><td className="px-1 text-right">0</td><td className="px-3 text-right">0</td>
                  </tr>
                )}
                {staffLoadRows.map(s => (
                  <tr key={s.name} className="hover:bg-slate-50">
                    <td className="px-3 py-1.5 text-slate-800 font-medium break-words">
                      {s.name}
                      {s.total === 0 && <span className="ml-1.5 text-[11px] font-semibold text-slate-500">(Rảnh)</span>}
                    </td>
                    <td className="px-1 text-right text-[#002060]">{s.inProgress}</td>
                    <td className={`px-1 text-right ${s.overdue > 0 ? 'text-[#DC2626] font-semibold' : 'text-slate-500'}`}>{s.overdue}</td>
                    <td className="px-1 text-right text-[#059669]">{s.done}</td>
                    <td className="px-3 text-right font-semibold text-slate-800">{s.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ChartBox>

          {/* 7. Đặt hàng & mua sắm */}
          <ChartBox view={views.procurement} altRows={altProc} title="7. Đặt hàng & mua sắm" total={`${procOrdered}/${procurement.total} đầu mục`} actionText="Chi tiết" onAction={() => navigate(`/projects/${project.id}/cost-plan`)}>
            <div className="text-xs tabular-nums">
              <div className="px-3 pt-2">
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-slate-600">Đã xử lý: <b className="text-[#059669]">{procOrdered}</b></span>
                  <span className="text-slate-600">Chưa đặt: <b className="text-[#DC2626]">{procurement.total - procOrdered}</b></span>
                </div>
                <div className="w-full h-3 bg-slate-100 flex">
                  {procurement.rows.map(r => (
                    <div key={r.label} className="h-full" style={{ width: `${procurement.total > 0 ? (r.count / procurement.total) * 100 : 0}%`, background: r.color }} />
                  ))}
                </div>
              </div>
              <table className="w-full text-[11px] mt-2">
                <thead>
                  <tr className="text-slate-500 border-y border-slate-200">
                    <th className="text-left font-semibold px-3 py-1">Trạng thái</th>
                    <th className="text-right font-semibold px-1 py-1">Đầu mục</th>
                    <th className="text-right font-semibold px-1 py-1">Khối lượng</th>
                    <th className="text-right font-semibold px-3 py-1 w-12">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {procurement.rows.map(r => (
                    <tr key={r.label} className="hover:bg-slate-50">
                      <td className="px-3 py-1.5 text-slate-700 font-medium"><span className="inline-block w-2 h-2 mr-1.5 align-middle" style={{ background: r.color }} />{r.label}</td>
                      <td className="px-1 text-right font-semibold text-slate-800">{r.count}</td>
                      <td className="px-1 text-right text-slate-600">{Math.round(r.vol * 10) / 10}</td>
                      <td className="px-3 text-right text-slate-500">{procurement.total > 0 ? Math.round((r.count / procurement.total) * 100) : 0}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartBox>

          {/* 8. Kho vật tư */}
          <ChartBox view={views.inventory} altRows={altInv} title="8. Kho vật tư" total={`${totalStockCount} mã`} actionText="Mở kho" onAction={() => navigate(`/projects/${project.id}/inventory`)}>
            <div className="text-xs tabular-nums">
              <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200">
                <div className="px-3 py-2"><div className="text-[11px] text-slate-500">Mã vật tư</div><div className="text-lg font-bold text-[#002060]">{totalStockCount}</div></div>
                <div className="px-3 py-2"><div className="text-[11px] text-slate-500">Tổng tồn</div><div className="text-lg font-bold text-[#002060]">{totalStockQty.toLocaleString('vi-VN')}</div></div>
                <div className="px-3 py-2"><div className="text-[11px] text-slate-500">Hết hàng</div><div className={`text-lg font-bold ${outOfStock > 0 ? 'text-[#DC2626]' : 'text-slate-800'}`}>{outOfStock}</div></div>
              </div>
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200">
                    <th className="text-left font-semibold px-3 py-1">Nhóm vật tư</th>
                    <th className="text-right font-semibold px-1 py-1">Số mã</th>
                    <th className="text-right font-semibold px-3 py-1">Tồn kho</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {inventoryRows.length === 0 && (
                    <tr><td className="px-3 py-1.5 text-slate-500">—</td><td className="px-1 text-right">0</td><td className="px-3 text-right">0</td></tr>
                  )}
                  {inventoryRows.slice(0, 6).map(r => (
                    <tr key={r.name} onClick={() => navigate(`/projects/${project.id}/inventory`)} className="hover:bg-slate-50 cursor-pointer">
                      <td className="px-3 py-1.5 text-slate-700 font-medium break-words">{r.name}</td>
                      <td className="px-1 text-right text-slate-600">{r.codes}</td>
                      <td className="px-3 text-right font-semibold text-slate-800">{Math.round(r.stock * 10) / 10}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartBox>

          {/* 9. Sự cố hiện trường */}
          <ChartBox view={views.issues} altRows={altIssues} title="9. Sự cố hiện trường" total={`${unresolvedIssues.length}/${projIssues.length} chưa xử lý`} actionText="Hiện trường" onAction={() => navigate(`/projects/${project.id}/field-logs`)}>
            <div className="text-xs tabular-nums">
              <div className="px-3 pt-2">
                <div className="w-full h-3 bg-slate-100 flex">
                  {issueStatusRows.map(r => (
                    <div key={r.label} className="h-full" style={{ width: `${projIssues.length > 0 ? (r.count / projIssues.length) * 100 : 0}%`, background: r.color }} />
                  ))}
                </div>
                <div className="flex items-center justify-between text-[11px] mt-1 text-slate-600">
                  {issueStatusRows.map(r => (
                    <span key={r.label}><span className="inline-block w-2 h-2 mr-1 align-middle" style={{ background: r.color }} />{r.label}: <b>{r.count}</b></span>
                  ))}
                </div>
              </div>
              <table className="w-full text-[11px] mt-2">
                <thead>
                  <tr className="text-slate-500 border-y border-slate-200">
                    <th className="text-left font-semibold px-3 py-1">Sự cố</th>
                    <th className="text-left font-semibold px-1 py-1">Mức</th>
                    <th className="text-left font-semibold px-1 py-1">Trạng thái</th>
                    <th className="text-right font-semibold px-3 py-1">Ngày</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {recentOpenIssues.length === 0 && (
                    <tr><td className="px-3 py-1.5 text-slate-500" colSpan={4}>0 sự cố chưa xử lý</td></tr>
                  )}
                  {recentOpenIssues.map(i => (
                    <tr key={i.id} onClick={() => navigate(`/projects/${project.id}/field-logs`)} className="hover:bg-slate-50 cursor-pointer">
                      <td className="px-3 py-1.5 text-slate-700 font-medium break-words">{i.title || i.incidentCode}</td>
                      <td className={`px-1 whitespace-nowrap font-semibold ${i.priority === 'CRITICAL' ? 'text-[#DC2626]' : i.priority === 'WARNING' ? 'text-[#D97706]' : 'text-slate-600'}`}>{priorityLabel[i.priority] || i.priority}</td>
                      <td className="px-1 text-slate-600 whitespace-nowrap">{i.status === 'OPEN' ? 'Mới' : 'Đang xử lý'}</td>
                      <td className="px-3 text-right text-slate-500 whitespace-nowrap">{i.reportedTime ? new Date(i.reportedTime).toLocaleDateString('vi-VN') : '---'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartBox>

        </div>

        {/* CÔNG VIỆC TRỄ HẠN & NHẬT KÝ */}
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-x divide-slate-200">
          <ChartBox compact view={views.overdue} altRows={altOverdue} title="10. Công việc trễ hạn nhiều nhất" total={`${taskBuckets.overdue} việc trễ`} actionText="Xem tất cả" onAction={() => navigate(`/projects/${project.id}/tasks?status=overdue`)}>
            <table className="w-full text-[11px] tabular-nums">
              <thead>
                <tr className="text-slate-500 border-b border-slate-200">
                  <th className="text-left font-semibold px-3 py-1">Công việc</th>
                  <th className="text-left font-semibold px-1 py-1">Phụ trách</th>
                  <th className="text-right font-semibold px-1 py-1">Hạn</th>
                  <th className="text-right font-semibold px-3 py-1">Trễ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {overdueTasksTop.length === 0 && (
                  <tr><td className="px-3 py-1.5 text-slate-500">0 việc trễ hạn</td><td /><td /><td className="px-3 text-right text-slate-500">0</td></tr>
                )}
                {overdueTasksTop.map(({ t, days }) => (
                  <tr key={t.id} onClick={() => navigate(`/projects/${project.id}/tasks?status=overdue`)} className="hover:bg-slate-50 cursor-pointer">
                    <td className="px-3 py-1.5 text-slate-800 font-medium break-words">{t.name}</td>
                    <td className="px-1 text-slate-600 break-words">{cleanStaffName(t.assignedEngineerName) || 'Chưa giao'}</td>
                    <td className="px-1 text-right text-slate-600 whitespace-nowrap">{new Date(t.dueDate as string).toLocaleDateString('vi-VN')}</td>
                    <td className="px-3 text-right font-semibold text-[#DC2626] whitespace-nowrap">{days} ngày</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ChartBox>

          <div className="bg-white">
            <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-slate-700">Nhật ký & sự cố hiện trường mới nhất</span>
              <button onClick={() => navigate(`/projects/${project.id}/field-logs`)} className="text-xs font-semibold text-[#002060] hover:underline">Nhật ký ({projLogs.length})</button>
            </div>
            <div className="divide-y divide-slate-200">
              {projLogs.slice(0, 3).map(l => (
                <div key={l.id} onClick={() => navigate(`/projects/${project.id}/field-logs`)} className="px-3 py-1.5 hover:bg-slate-50 text-xs cursor-pointer">
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>{l.createdByName || 'Kỹ sư công trường'}</span>
                    <span className="tabular-nums">{new Date(l.timestamp).toLocaleDateString('vi-VN')}</span>
                  </div>
                  <p className="text-slate-700 font-medium break-words">{l.note || 'Không có mô tả'}</p>
                </div>
              ))}
              {projLogs.length === 0 && (
                <div className="px-3 py-1.5 text-xs text-slate-500 tabular-nums">0 nhật ký công trường</div>
              )}
            </div>
          </div>
        </div>
        </div>

      </div>

    </div>
  );
};