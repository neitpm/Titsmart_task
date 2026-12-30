import { supabase } from '../lib/supabase';
import { TaskStatus } from '../types';
import { useRealtimeStore } from './realtimeStore';
import { callEdgeService, isEdgeProjectTaskEnabled, shouldFallbackEdgeService } from './serviceClient';

export interface TaskProgressReportRow {
  id: string;
  taskId: string;
  projectCode: string;
  reportDate: string;
  reportedVolume: number;
  cumulativeVolume: number;
  progressPercent: number;
  isOverVolume: boolean;
  extraVolume: number;
  note?: string;
  images: string[];
  reporterId?: string;
  reporterName?: string;
  createdAt: string;
}

export interface SubmitTaskProgressParams {
  taskId: string;
  reportedVolume: number;
  reportDate?: string;
  note?: string;
  images?: string[];
  reporterId?: string;
  reporterName?: string;
  markPendingAcceptance?: boolean;
}

export interface SubmitTaskProgressResult {
  reportId: string;
  taskId: string;
  reportedVolume: number;
  cumulativeVolume: number;
  totalVolume: number;
  progressRatio: number;
  progressPercent: number;
  isOverVolume: boolean;
  extraVolume: number;
  status: TaskStatus;
}

/**
 * Submits a daily volume progress report via atomic RPC and syncs local task state.
 */
export const submitTaskProgressReport = async (
  params: SubmitTaskProgressParams
): Promise<SubmitTaskProgressResult> => {
  let res: SubmitTaskProgressResult | null = null;

  if (isEdgeProjectTaskEnabled()) {
    try {
      res = await callEdgeService<SubmitTaskProgressResult>(
        'project-task-service',
        `/tasks/${encodeURIComponent(params.taskId)}/progress`,
        {
          method: 'POST',
          body: JSON.stringify({
            reportedVolume: params.reportedVolume,
            reportDate: params.reportDate || new Date().toISOString().slice(0, 10),
            note: params.note ?? null,
            images: params.images ?? [],
            reporterId: params.reporterId ?? null,
            reporterName: params.reporterName ?? null,
            markPendingAcceptance: params.markPendingAcceptance ?? true,
          }),
        }
      );
    } catch (edgeErr: any) {
      if (!shouldFallbackEdgeService(edgeErr)) {
        throw edgeErr;
      }
      console.warn('[TaskProgress] project-task-service chưa khả dụng, fallback RPC:', edgeErr.message);
    }
  }

  if (!res) {
    const { data, error } = await supabase.rpc('submit_task_progress_report', {
      p_task_id: params.taskId,
      p_reported_volume: params.reportedVolume,
      p_report_date: params.reportDate || new Date().toISOString().slice(0, 10),
      p_note: params.note ?? null,
      p_images: params.images ?? [],
      p_reporter_id: params.reporterId ?? null,
      p_reporter_name: params.reporterName ?? null,
      p_mark_pending_acceptance: params.markPendingAcceptance ?? true,
    });

    if (error) {
      throw new Error(error.message || 'Không thể lưu báo cáo sản lượng');
    }
    res = data as SubmitTaskProgressResult;
  }

  const store = useRealtimeStore.getState();
  const nextTasks = (store.tasks || []).map((t) =>
    t.id === params.taskId
      ? {
          ...t,
          completedVolume: res.cumulativeVolume,
          extraVolume: res.extraVolume,
          progress: res.progressRatio,
          status: res.status,
          constrStatus: res.status,
          isDone: res.status === 'Hoàn thành',
          updatedAt: new Date().toISOString(),
        }
      : t
  );
  useRealtimeStore.setState({ tasks: nextTasks });

  return res;
};

/**
 * Fetches daily progress report history for a given task.
 */
export const fetchTaskProgressReports = async (
  taskId: string
): Promise<TaskProgressReportRow[]> => {
  const { data, error } = await supabase
    .from('task_progress_reports')
    .select('*')
    .eq('task_id', taskId)
    .order('report_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Không thể tải lịch sử sản lượng');
  }

  const rows: TaskProgressReportRow[] = (data || []).map((r: any) => ({
    id: r.id,
    taskId: r.task_id,
    projectCode: r.project_code,
    reportDate: r.report_date,
    reportedVolume: Number(r.reported_volume || 0),
    cumulativeVolume: Number(r.cumulative_volume || 0),
    progressPercent: Number(r.progress_percent || 0),
    isOverVolume: Boolean(r.is_over_volume),
    extraVolume: Number(r.extra_volume || 0),
    note: r.note || undefined,
    images: Array.isArray(r.images) ? r.images : [],
    reporterId: r.reporter_id || undefined,
    reporterName: r.reporter_name || undefined,
    createdAt: r.created_at,
  }));

  if (rows.length > 0) return rows;

  // Fallback: merge legacy field_logs linked to this task_id if task_progress_reports is empty
  const { data: legacyLogs } = await supabase
    .from('field_logs')
    .select('*')
    .eq('task_id', taskId)
    .order('date', { ascending: false })
    .order('created_at', { ascending: false });

  return (legacyLogs || []).map((l: any) => ({
    id: `fl-${l.id}`,
    taskId: l.task_id || taskId,
    projectCode: l.project_code || '',
    reportDate: String(l.date || l.created_at || '').slice(0, 10),
    reportedVolume: Number(l.completed_volume || l.volume || 0),
    cumulativeVolume: Number(l.cumulative_volume || l.completed_volume || 0),
    progressPercent: Number(l.progress_percent || l.progress || 0),
    isOverVolume: false,
    extraVolume: 0,
    note: l.work_done || l.note || undefined,
    images: Array.isArray(l.images) ? l.images : [],
    reporterId: l.author_id || undefined,
    reporterName: l.author_name || undefined,
    createdAt: l.created_at || '',
  }));
};
