import { getTaskEffectiveProgress, isTaskActuallyDone, Task } from '../types';

export type TaskPaceStatus =
  | 'completed'
  | 'on_track'
  | 'at_risk'
  | 'behind'
  | 'overdue'
  | 'no_schedule';

export interface TaskPaceEvaluation {
  totalVolume: number;
  actualVolume: number;
  remainingVolume: number;
  actualProgress: number; // 0..100
  expectedProgress: number; // 0..100
  expectedVolume: number;
  totalDays: number;
  elapsedDays: number;
  remainingDays: number;
  plannedDailyVolume: number;
  requiredDailyVolume: number;
  paceStatus: TaskPaceStatus;
  warningMessage: string | null;
}

export interface VolumeReportPreview {
  previousVolume: number;
  reportedVolume: number;
  newCumulativeVolume: number;
  remainingVolume: number;
  newProgressPercent: number;
  isOverVolume: boolean;
  extraVolume: number;
  paceAfterReport: TaskPaceEvaluation;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const parseDayUtc = (raw?: string | null): number | null => {
  if (!raw) return null;
  const s = String(raw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Evaluates a task's volume progress against its start/due schedule and returns pace alerts.
 */
export const evaluateTaskPace = (
  task: Partial<Task> & { completedVolume?: number },
  todayRaw?: string
): TaskPaceEvaluation => {
  const totalVolume = Math.max(0, Number(task.volume || 0));
  const ratio = Math.min(1, Math.max(0, getTaskEffectiveProgress(task)));
  const actualVolume =
    typeof task.completedVolume === 'number' && !Number.isNaN(task.completedVolume)
      ? Math.max(0, task.completedVolume)
      : round2(ratio * totalVolume);
  const actualProgress = round2(
    totalVolume > 0 ? Math.min(100, (actualVolume / totalVolume) * 100) : ratio * 100
  );
  const remainingVolume = Math.max(0, round2(totalVolume - actualVolume));

  const todayMs =
    parseDayUtc(todayRaw) ??
    parseDayUtc(new Date().toISOString().slice(0, 10))!;
  const startMs = parseDayUtc(task.startDate);
  const dueMs = parseDayUtc(task.dueDate);

  if (isTaskActuallyDone(task) || actualProgress >= 100) {
    return {
      totalVolume,
      actualVolume,
      remainingVolume: 0,
      actualProgress: 100,
      expectedProgress: 100,
      expectedVolume: totalVolume,
      totalDays: startMs && dueMs && dueMs >= startMs ? Math.floor((dueMs - startMs) / MS_PER_DAY) + 1 : 0,
      elapsedDays: 0,
      remainingDays: 0,
      plannedDailyVolume: 0,
      requiredDailyVolume: 0,
      paceStatus: 'completed',
      warningMessage: null,
    };
  }

  if (!dueMs) {
    return {
      totalVolume,
      actualVolume,
      remainingVolume,
      actualProgress,
      expectedProgress: 0,
      expectedVolume: 0,
      totalDays: 0,
      elapsedDays: 0,
      remainingDays: 0,
      plannedDailyVolume: 0,
      requiredDailyVolume: 0,
      paceStatus: 'no_schedule',
      warningMessage: null,
    };
  }

  if (todayMs > dueMs) {
    const overdueDays = Math.floor((todayMs - dueMs) / MS_PER_DAY);
    const unit = task.unit ? ` ${task.unit}` : '';
    return {
      totalVolume,
      actualVolume,
      remainingVolume,
      actualProgress,
      expectedProgress: 100,
      expectedVolume: totalVolume,
      totalDays: startMs && dueMs >= startMs ? Math.floor((dueMs - startMs) / MS_PER_DAY) + 1 : 1,
      elapsedDays: startMs && dueMs >= startMs ? Math.floor((todayMs - startMs) / MS_PER_DAY) + 1 : overdueDays,
      remainingDays: 0,
      plannedDailyVolume: 0,
      requiredDailyVolume: remainingVolume,
      paceStatus: 'overdue',
      warningMessage: `Quá hạn ${overdueDays} ngày${totalVolume > 0 ? `, còn thiếu ${remainingVolume}${unit}` : ''}.`,
    };
  }

  const effectiveStart = startMs && startMs <= dueMs ? startMs : dueMs;
  const totalDays = Math.max(1, Math.floor((dueMs - effectiveStart) / MS_PER_DAY) + 1);
  const elapsedDays =
    todayMs < effectiveStart ? 0 : Math.min(totalDays, Math.floor((todayMs - effectiveStart) / MS_PER_DAY) + 1);
  const remainingDays = Math.max(1, totalDays - elapsedDays + (todayMs < effectiveStart ? 0 : 0));
  const daysLeftInclusive = todayMs < effectiveStart ? totalDays : Math.max(1, Math.floor((dueMs - todayMs) / MS_PER_DAY) + 1);

  const expectedProgress = round2((elapsedDays / totalDays) * 100);
  const expectedVolume = round2((elapsedDays / totalDays) * totalVolume);
  const plannedDailyVolume = totalVolume > 0 ? round2(totalVolume / totalDays) : 0;
  const requiredDailyVolume = totalVolume > 0 ? round2(remainingVolume / daysLeftInclusive) : 0;

  const progressGap = expectedProgress - actualProgress;
  const paceSpikeRatio = plannedDailyVolume > 0 ? requiredDailyVolume / plannedDailyVolume : 1;
  const unit = task.unit ? ` ${task.unit}` : '';

  let paceStatus: TaskPaceStatus = 'on_track';
  let warningMessage: string | null = null;

  if (progressGap > 25) {
    paceStatus = 'behind';
    const deficitVol = round2(Math.max(0, expectedVolume - actualVolume));
    warningMessage =
      totalVolume > 0
        ? `Chậm ${deficitVol}${unit} so với kế hoạch. Còn ${daysLeftInclusive} ngày, cần đạt ${requiredDailyVolume}${unit}/ngày.`
        : `Chậm tiến độ ${round2(progressGap)}% so với kế hoạch.`;
  } else if (progressGap >= 10 || paceSpikeRatio > 1.25) {
    paceStatus = 'at_risk';
    warningMessage =
      totalVolume > 0
        ? `Nguy cơ trễ: còn ${daysLeftInclusive} ngày, cần tăng tốc lên ${requiredDailyVolume}${unit}/ngày (định mức ${plannedDailyVolume}${unit}/ngày).`
        : `Có nguy cơ trễ hạn (${daysLeftInclusive} ngày còn lại).`;
  }

  return {
    totalVolume,
    actualVolume,
    remainingVolume,
    actualProgress,
    expectedProgress,
    expectedVolume,
    totalDays,
    elapsedDays,
    remainingDays,
    plannedDailyVolume,
    requiredDailyVolume,
    paceStatus,
    warningMessage,
  };
};

/**
 * Previews cumulative volume, percentage, over-volume flag, and post-report pace before submission.
 */
export const previewVolumeReport = (
  task: Partial<Task> & { completedVolume?: number },
  reportedVolumeToday: number,
  todayRaw?: string
): VolumeReportPreview => {
  const safeReported = Math.max(0, Number(reportedVolumeToday || 0));
  const totalVolume = Math.max(0, Number(task.volume || 0));
  const baseEval = evaluateTaskPace(task, todayRaw);
  const previousVolume = baseEval.actualVolume;
  const newCumulativeVolume = round2(previousVolume + safeReported);
  const remainingVolume = Math.max(0, round2(totalVolume - newCumulativeVolume));
  const isOverVolume = totalVolume > 0 && newCumulativeVolume > totalVolume;
  const extraVolume = isOverVolume ? round2(newCumulativeVolume - totalVolume) : 0;
  const newProgressPercent =
    totalVolume > 0 ? round2(Math.min(100, (newCumulativeVolume / totalVolume) * 100)) : baseEval.actualProgress;

  const paceAfterReport = evaluateTaskPace(
    {
      ...task,
      completedVolume: newCumulativeVolume,
      progress: totalVolume > 0 ? Math.min(1, newCumulativeVolume / totalVolume) : task.progress,
    },
    todayRaw
  );

  return {
    previousVolume,
    reportedVolume: safeReported,
    newCumulativeVolume,
    remainingVolume,
    newProgressPercent,
    isOverVolume,
    extraVolume,
    paceAfterReport,
  };
};
