import { supabase, isCloudSupabase } from '../lib/supabase';

export interface DashboardFilterParams {
  companyId?: string;
  userId?: string;
  role?: string;
  projectCodes: string[];
  dateFrom?: string;
  dateTo?: string;
}

export interface DashboardRiskAlert {
  kind: 'TASK' | 'DOC' | 'MATERIAL';
  id: string;
  title: string;
  project: string;
  ref_date: string;
  reason: string;
}

export interface DashboardOverviewData {
  projects: { total: number; active: number; completed: number; contractValue: number };
  tasks: { total: number; completed: number; inProgress: number; overdue: number };
  attendance: { todayCount: number };
  materials: { total: number; outOfStock: number };
  documents: { total: number; overdue: number };
  finance: { totalIncome: number; totalExpense: number; balance: number };
  riskAlerts: DashboardRiskAlert[];
}

export interface DashboardChartsRpcData {
  cashflowMonthly: { ym: string; label: string; income: number; expense: number }[];
  taskWorkloadDaily: { day_str: string; label: string; created_count: number; completed_count: number; overdue_count: number }[];
}

export interface DashboardPerfMetrics {
  overviewMs: number | null;
  chartsMs: number | null;
  tablesMs: number | null;
  requestCount: number;
  cacheHit: boolean;
  lastUpdatedAt: string | null;
}

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  stale: boolean;
}

const CACHE_TTL_MS = 60_000;
const overviewCache = new Map<string, CacheEntry<DashboardOverviewData>>();
const chartsCache = new Map<string, CacheEntry<DashboardChartsRpcData>>();

let overviewRpcAvailable = true;
let chartsRpcAvailable = true;
let overviewReqSeq = 0;
let chartsReqSeq = 0;

export const dashboardPerf: DashboardPerfMetrics = {
  overviewMs: null,
  chartsMs: null,
  tablesMs: null,
  requestCount: 0,
  cacheHit: false,
  lastUpdatedAt: null,
};

export function buildDashboardCacheKey(params: DashboardFilterParams): string {
  const codes = [...params.projectCodes].sort().join(',');
  return [
    getTodayStr(),
    params.companyId || 'default',
    params.userId || 'anon',
    params.role || 'user',
    codes || 'ALL',
    params.dateFrom || '',
    params.dateTo || '',
  ].join('|');
}

export function getCachedDashboardOverview(params: DashboardFilterParams): {
  data: DashboardOverviewData | null;
  isFresh: boolean;
} {
  const key = buildDashboardCacheKey(params);
  const entry = overviewCache.get(key);
  if (!entry) return { data: null, isFresh: false };
  const isExpired = Date.now() - entry.timestamp > CACHE_TTL_MS;
  return {
    data: entry.data,
    isFresh: !entry.stale && !isExpired,
  };
}

export function getCachedDashboardCharts(params: DashboardFilterParams): {
  data: DashboardChartsRpcData | null;
  isFresh: boolean;
} {
  const key = buildDashboardCacheKey(params);
  const entry = chartsCache.get(key);
  if (!entry) return { data: null, isFresh: false };
  const isExpired = Date.now() - entry.timestamp > CACHE_TTL_MS;
  return {
    data: entry.data,
    isFresh: !entry.stale && !isExpired,
  };
}

export function clearDashboardCaches() {
  overviewCache.clear();
  chartsCache.clear();
  overviewReqSeq += 1;
  chartsReqSeq += 1;
}

export function invalidateDashboardCache(
  scope: 'all' | 'tasks' | 'materials' | 'docs' | 'attendance' | 'finance' = 'all'
) {
  overviewCache.forEach((entry) => {
    entry.stale = true;
  });
  if (scope === 'all' || scope === 'tasks' || scope === 'finance') {
    chartsCache.forEach((entry) => {
      entry.stale = true;
    });
  }
}

function getTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function fetchOverviewFallback(
  params: DashboardFilterParams,
  signal?: AbortSignal
): Promise<DashboardOverviewData> {
  const todayStr = getTodayStr();
  const codes = params.projectCodes;
  const hasCodes = codes.length > 0;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const companyId = params.companyId && uuidRegex.test(params.companyId) ? params.companyId : undefined;

  let projQuery = supabase.from('projects').select('status, contract_value').limit(200);
  if (companyId) projQuery = projQuery.eq('company_id', companyId);
  if (hasCodes) projQuery = projQuery.in('code', codes);
  if (signal) projQuery = projQuery.abortSignal(signal);

  let taskTotalQ = supabase.from('tasks').select('*', { count: 'exact', head: true }).eq('is_section_header', false);
  let taskDoneQ = supabase.from('tasks').select('*', { count: 'exact', head: true }).eq('is_section_header', false).eq('is_done', true);
  let taskOverdueQ = supabase
    .from('tasks')
    .select('id, name, project_name, project_code, due_date')
    .eq('is_section_header', false)
    .eq('is_done', false)
    .lt('due_date', todayStr)
    .order('due_date', { ascending: true })
    .limit(4);

  if (companyId) {
    taskTotalQ = taskTotalQ.eq('company_id', companyId);
    taskDoneQ = taskDoneQ.eq('company_id', companyId);
    taskOverdueQ = taskOverdueQ.eq('company_id', companyId);
  }
  if (hasCodes) {
    taskTotalQ = taskTotalQ.in('project_code', codes);
    taskDoneQ = taskDoneQ.in('project_code', codes);
    taskOverdueQ = taskOverdueQ.in('project_code', codes);
  }
  if (signal) {
    taskTotalQ = taskTotalQ.abortSignal(signal);
    taskDoneQ = taskDoneQ.abortSignal(signal);
    taskOverdueQ = taskOverdueQ.abortSignal(signal);
  }

  let attTodayQ = supabase
    .from('attendance_logs')
    .select('user_id', { count: 'exact', head: true })
    .gte('check_in_time', `${todayStr}T00:00:00`)
    .lte('check_in_time', `${todayStr}T23:59:59`);
  if (companyId) attTodayQ = attTodayQ.eq('company_id', companyId);
  if (signal) attTodayQ = attTodayQ.abortSignal(signal);

  let docOverdueQ = supabase
    .from('document_tracks')
    .select('id, contract_no, company, project_code, due_date')
    .lt('due_date', todayStr)
    .order('due_date', { ascending: true })
    .limit(3);
  if (companyId) docOverdueQ = docOverdueQ.eq('company_id', companyId);
  if (hasCodes) docOverdueQ = docOverdueQ.in('project_code', codes);
  if (signal) docOverdueQ = docOverdueQ.abortSignal(signal);

  dashboardPerf.requestCount += 6;

  const [projRes, taskTotalRes, taskDoneRes, taskOverdueRes, attRes, docOverdueRes] = await Promise.all([
    projQuery,
    taskTotalQ,
    taskDoneQ,
    taskOverdueQ,
    attTodayQ,
    docOverdueQ,
  ]);

  const projRows = projRes.data || [];
  const totalProjects = projRows.length;
  const completedProjects = projRows.filter((p: any) =>
    ['completed', 'COMPLETED', 'DONE', 'Hoàn thành'].includes(String(p.status || ''))
  ).length;
  const activeProjects = projRows.filter(
    (p: any) => !['completed', 'COMPLETED', 'DONE', 'Hoàn thành', 'on_hold'].includes(String(p.status || ''))
  ).length;
  const contractValue = projRows.reduce((s: number, p: any) => s + Number(p.contract_value || 0), 0);

  const riskAlerts: DashboardRiskAlert[] = [
    ...(taskOverdueRes.data || []).map((t: any) => ({
      kind: 'TASK' as const,
      id: String(t.id),
      title: t.name || 'Công việc',
      project: t.project_name || t.project_code || '',
      ref_date: String(t.due_date || '').slice(0, 10),
      reason: 'Công việc quá hạn',
    })),
    ...(docOverdueRes.data || []).map((d: any) => ({
      kind: 'DOC' as const,
      id: String(d.id),
      title: d.contract_no || d.company || 'Hồ sơ',
      project: d.project_code || '',
      ref_date: String(d.due_date || '').slice(0, 10),
      reason: 'Hồ sơ quá hạn',
    })),
  ].slice(0, 10);

  return {
    projects: { total: totalProjects, active: activeProjects, completed: completedProjects, contractValue },
    tasks: {
      total: taskTotalRes.count || 0,
      completed: taskDoneRes.count || 0,
      inProgress: Math.max(0, (taskTotalRes.count || 0) - (taskDoneRes.count || 0)),
      overdue: (taskOverdueRes.data || []).length,
    },
    attendance: { todayCount: attRes.count || 0 },
    materials: { total: 0, outOfStock: 0 },
    documents: { total: 0, overdue: (docOverdueRes.data || []).length },
    finance: { totalIncome: 0, totalExpense: 0, balance: 0 },
    riskAlerts,
  };
}

export async function fetchDashboardOverview(
  params: DashboardFilterParams,
  signal?: AbortSignal
): Promise<{ data: DashboardOverviewData | null; staleRequest: boolean }> {
  const reqId = ++overviewReqSeq;
  const key = buildDashboardCacheKey(params);
  const t0 = performance.now();

  if (!isCloudSupabase) {
    return { data: null, staleRequest: false };
  }

  let result: DashboardOverviewData | null = null;
  if (overviewRpcAvailable) {
    dashboardPerf.requestCount += 1;
    let query = supabase.rpc('get_dashboard_overview', {
      p_company_id: params.companyId || null,
      p_project_codes: params.projectCodes.length > 0 ? params.projectCodes : null,
      p_date_from: params.dateFrom || null,
      p_date_to: params.dateTo || null,
    });
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query;
    if (signal?.aborted || reqId !== overviewReqSeq) {
      return { data: null, staleRequest: true };
    }
    if (error) {
      if (error.code === 'PGRST202' || String(error.message || '').includes('404')) {
        overviewRpcAvailable = false;
      }
      result = await fetchOverviewFallback(params, signal);
    } else if (data) {
      result = data as DashboardOverviewData;
    }
  } else {
    result = await fetchOverviewFallback(params, signal);
  }

  if (signal?.aborted || reqId !== overviewReqSeq) {
    return { data: null, staleRequest: true };
  }

  if (result) {
    overviewCache.set(key, {
      data: result,
      timestamp: Date.now(),
      stale: false,
    });
  }

  dashboardPerf.overviewMs = Math.round(performance.now() - t0);
  dashboardPerf.lastUpdatedAt = new Date().toLocaleTimeString('vi-VN');
  return { data: result, staleRequest: false };
}

export async function fetchDashboardChartsRpc(
  params: DashboardFilterParams,
  signal?: AbortSignal
): Promise<{ data: DashboardChartsRpcData | null; staleRequest: boolean }> {
  const reqId = ++chartsReqSeq;
  const key = buildDashboardCacheKey(params);
  const t0 = performance.now();

  if (!isCloudSupabase || !chartsRpcAvailable) {
    return { data: null, staleRequest: false };
  }

  dashboardPerf.requestCount += 1;
  let query = supabase.rpc('get_dashboard_charts', {
    p_company_id: params.companyId || null,
    p_project_codes: params.projectCodes.length > 0 ? params.projectCodes : null,
    p_date_from: params.dateFrom || null,
    p_date_to: params.dateTo || null,
  });
  if (signal) query = query.abortSignal(signal);

  const { data, error } = await query;
  if (signal?.aborted || reqId !== chartsReqSeq) {
    return { data: null, staleRequest: true };
  }

  if (error) {
    if (error.code === 'PGRST202' || String(error.message || '').includes('404')) {
      chartsRpcAvailable = false;
    }
    return { data: null, staleRequest: false };
  }

  const parsed = (data || null) as DashboardChartsRpcData | null;
  if (parsed) {
    chartsCache.set(key, {
      data: parsed,
      timestamp: Date.now(),
      stale: false,
    });
  }
  dashboardPerf.chartsMs = Math.round(performance.now() - t0);
  return { data: parsed, staleRequest: false };
}
