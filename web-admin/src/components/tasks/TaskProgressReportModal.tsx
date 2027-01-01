import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Task } from '../../types';
import { Modal } from '../common/Modal';
import { StatusTransitionPill } from '../common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
import { useAuthStore } from '../../services/authStore';
import {
  fetchTaskProgressReports,
  submitTaskProgressReport,
  TaskProgressReportRow,
} from '../../services/taskProgressService';
import { evaluateTaskPace, previewVolumeReport, TaskPaceStatus } from '../../utils/taskScheduleUtils';
import { uploadFileToStorage } from '../../utils/fileUploadHelper';

interface TaskProgressReportModalProps {
  isOpen: boolean;
  task: (Task & { completedVolume?: number }) | null;
  onClose: () => void;
  onSubmitted?: (message: string) => void;
}

const PACE_BADGE_STYLE: Record<TaskPaceStatus, { label: string; cls: string }> = {
  completed: { label: 'Hoàn thành', cls: 'text-emerald-700' },
  on_track: { label: 'Đúng tiến độ', cls: 'text-emerald-700' },
  at_risk: { label: 'Nguy cơ trễ', cls: 'text-amber-700' },
  behind: { label: 'Chậm tiến độ', cls: 'text-rose-700' },
  overdue: { label: 'Quá hạn', cls: 'text-rose-700' },
  no_schedule: { label: 'Chưa có hạn', cls: 'text-slate-600' },
};

const COUNT_UNITS = new Set(['công việc', 'việc', 'lần', 'gói', 'hạng mục']);

const round2 = (n: number): number => Math.round(n * 100) / 100;

export const TaskPaceBadge: React.FC<{ task: Partial<Task> & { completedVolume?: number } }> = ({ task }) => {
  const pace = useMemo(() => evaluateTaskPace(task), [task]);
  if (pace.paceStatus === 'no_schedule') return null;
  const meta = PACE_BADGE_STYLE[pace.paceStatus];
  return (
    <span
      className={`inline-flex items-center text-[11px] font-bold whitespace-nowrap ${meta.cls}`}
      title={pace.warningMessage || meta.label}
    >
      {meta.label}
    </span>
  );
};

export const TaskProgressReportModal: React.FC<TaskProgressReportModalProps> = ({
  isOpen,
  task,
  onClose,
  onSubmitted,
}) => {
  const user = useAuthStore((s) => s.user);
  const [activeTab, setActiveTab] = useState<'report' | 'history'>('report');
  const [inputMode, setInputMode] = useState<'percent' | 'volume'>('volume');
  const [percentInput, setPercentInput] = useState<number>(0);
  const [volumeInput, setVolumeInput] = useState<string>('');
  const [reportDate, setReportDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState<string>('');
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [confirmOverVolume, setConfirmOverVolume] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<TaskProgressReportRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const isPercentPreferred = useMemo(() => {
    if (!task) return false;
    const vol = Math.max(0, Number(task.volume || 0));
    const unitNorm = (task.unit || '').trim().toLowerCase();
    return vol <= 1 || COUNT_UNITS.has(unitNorm);
  }, [task?.id, task?.volume, task?.unit]);

  useEffect(() => {
    if (!isOpen || !task) return;
    setActiveTab('report');
    setInputMode(isPercentPreferred ? 'percent' : 'volume');
    setPercentInput(0);
    setVolumeInput('');
    setReportDate(new Date().toISOString().slice(0, 10));
    setNote('');
    setImages([]);
    setConfirmOverVolume(false);
    setErrorMsg(null);
  }, [isOpen, task?.id, isPercentPreferred]);

  useEffect(() => {
    if (!isOpen || !task) return;
    let cancelled = false;
    setLoadingHistory(true);
    fetchTaskProgressReports(task.id)
      .then((rows) => {
        if (!cancelled) setHistory(rows);
      })
      .catch((err) => {
        if (!cancelled && activeTab === 'history') {
          setErrorMsg(err?.message || 'Không thể tải lịch sử');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, task?.id, activeTab]);

  const totalVolume = Math.max(0, Number(task?.volume || 0));
  const effectiveTotal = Math.max(1, totalVolume);

  const numericReported = useMemo(() => {
    if (inputMode === 'percent') {
      return round2((Math.max(0, percentInput) / 100) * effectiveTotal);
    }
    return Math.max(0, Number(volumeInput) || 0);
  }, [inputMode, percentInput, volumeInput, effectiveTotal]);

  const preview = useMemo(
    () => (task ? previewVolumeReport(task, numericReported, reportDate) : null),
    [task, numericReported, reportDate]
  );

  if (!isOpen || !task || !preview) return null;

  const unitLabel = task.unit || 'đv';
  const paceMeta = PACE_BADGE_STYLE[preview.paceAfterReport.paceStatus];
  const previousPct = totalVolume > 0
    ? Math.min(100, Math.round((preview.previousVolume / totalVolume) * 100))
    : Math.min(100, Math.round(Number(task.progress || 0)));
  const newPct = Math.min(100, Math.round(preview.newProgressPercent));
  const addedPct = Math.max(0, newPct - previousPct);
  const remainingVolume = Math.max(0, round2(totalVolume - preview.previousVolume));
  const expectedPct = Math.min(100, Math.max(0, Math.round(preview.paceAfterReport.expectedProgress || 0)));
  const hasExpectedMarker = Boolean(task.startDate && task.dueDate && expectedPct > 0);

  const dynamicQuickVolumes = (() => {
    if (totalVolume <= 0) return [];
    const candidates = [
      { label: `+${round2(totalVolume * 0.1)} ${unitLabel}`, value: round2(totalVolume * 0.1) },
      { label: `+${round2(totalVolume * 0.2)} ${unitLabel}`, value: round2(totalVolume * 0.2) },
      { label: `+${round2(totalVolume * 0.5)} ${unitLabel}`, value: round2(totalVolume * 0.5) },
    ];
    const seen = new Set<number>();
    return candidates.filter((c) => {
      if (c.value <= 0 || seen.has(c.value)) return false;
      seen.add(c.value);
      return true;
    });
  })();

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setErrorMsg(null);
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files)) {
        const url = await uploadFileToStorage(file, 'task-reports');
        if (url) uploaded.push(url);
      }
      setImages((prev) => [...prev, ...uploaded]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi tải ảnh hiện trường');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async () => {
    if (submitting || uploading) return;
    if (numericReported <= 0) {
      setErrorMsg(
        inputMode === 'percent'
          ? 'Vui lòng chọn hoặc kéo phần trăm tiến độ lớn hơn 0%.'
          : 'Vui lòng nhập khối lượng thực hiện lớn hơn 0.'
      );
      return;
    }
    if (preview.isOverVolume && !confirmOverVolume) {
      setConfirmOverVolume(true);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await submitTaskProgressReport({
        taskId: task.id,
        reportedVolume: numericReported,
        reportDate,
        note: note.trim() || undefined,
        images,
        reporterId: user?.id,
        reporterName: user?.name || user?.username || 'Kỹ sư',
      });
      onSubmitted?.(
        `Đã báo cáo +${res.reportedVolume} ${unitLabel} (Lũy kế ${res.cumulativeVolume}/${res.totalVolume} ${unitLabel} · ${res.progressPercent}%)`
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Không thể gửi báo cáo. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  // 7-day bar chart data for Tab 2
  const chartDays = (() => {
    if (history.length === 0) return [];
    const byDate = new Map<string, number>();
    for (const row of history) {
      const d = String(row.reportDate || '').slice(0, 10);
      if (!d) continue;
      const val = isPercentPreferred
        ? Math.round((row.reportedVolume / effectiveTotal) * 100)
        : row.reportedVolume;
      byDate.set(d, round2((byDate.get(d) || 0) + val));
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7)
      .map(([date, value]) => ({
        date,
        label: date.length >= 10 ? `${date.slice(8, 10)}/${date.slice(5, 7)}` : date,
        value,
      }));
  })();

  const plannedDaily = isPercentPreferred
    ? (preview.paceAfterReport.plannedDailyVolume > 0
        ? Math.round((preview.paceAfterReport.plannedDailyVolume / effectiveTotal) * 100)
        : 0)
    : preview.paceAfterReport.plannedDailyVolume;

  const chartMax = Math.max(
    1,
    plannedDaily,
    ...chartDays.map((d) => d.value)
  );

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={`Báo cáo tiến độ — ${task.name}`}
      icon="trending_up"
      size="md"
      noPadding
      mobileSheet={useUIStore.getState().modalLayoutMode === 'enterprise'}
      zIndexClass="z-[100000]"
    >
      <div className="flex flex-col max-h-[80dvh]">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && (
          <div className="px-4 py-2 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <StatusTransitionPill
              fromLabel={task.status || 'Đang thực hiện'}
              toLabel={`${newPct}%`}
              tone="blue"
            />
            <span className="text-[11px] font-sans tabular-nums text-slate-500 truncate max-w-[160px]">
              {String(task.assignedEngineerName || '').split('|')[0].trim() || task.projectCode || ''}
            </span>
          </div>
        )}
        {/* Thanh Tab căn trái gọn */}
        <div className="px-4 border-b border-slate-200 bg-white flex items-center gap-5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('report')}
            className={`py-2 text-xs font-bold flex items-center gap-1.5 border-b-2 -mb-px transition-colors cursor-pointer ${
              activeTab === 'report'
                ? 'border-[#002060] text-[#002060]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">edit_note</span>
            <span>Nhập báo cáo</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`py-2 text-xs font-bold flex items-center gap-1.5 border-b-2 -mb-px transition-colors cursor-pointer ${
              activeTab === 'history'
                ? 'border-[#002060] text-[#002060]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">bar_chart</span>
            <span>Lịch sử{history.length > 0 ? ` (${history.length})` : ''}</span>
          </button>
        </div>

        {/* Nội dung cuộn */}
        <div className="flex-1 overflow-y-auto">
          {activeTab === 'report' ? (
            <div className="p-4 space-y-3.5">
              {/* Khối tóm tắt 3 ô + thanh tiến độ mảnh */}
              <div className="space-y-2">
                <div className="grid grid-cols-3 divide-x divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/70 text-xs">
                  <div className="px-2.5 py-2 min-w-0">
                    <div className="text-[11px] text-slate-500 font-medium">Đã thực hiện</div>
                    <div className="font-bold text-slate-800 tabular-nums truncate mt-0.5">
                      {preview.newCumulativeVolume} / {totalVolume} {unitLabel}{' '}
                      <span className="text-primary font-bold">({newPct}%)</span>
                    </div>
                  </div>
                  <div className="px-2.5 py-2 min-w-0">
                    <div className="text-[11px] text-slate-500 font-medium">Còn lại</div>
                    <div className="font-bold text-slate-800 tabular-nums truncate mt-0.5">
                      {remainingVolume} {unitLabel}
                    </div>
                  </div>
                  <div className="px-2.5 py-2 min-w-0">
                    <div className="text-[11px] text-slate-500 font-medium">Kế hoạch / Trạng thái</div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                      <span className={`px-1.5 py-0.5 rounded border text-[11px] font-bold whitespace-nowrap ${paceMeta.cls}`}>
                        {paceMeta.label}
                      </span>
                      {hasExpectedMarker && (
                        <span className="text-[11px] text-slate-600 tabular-nums">
                          KH: <strong>{expectedPct}%</strong>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Thanh tiến độ mảnh h-1.5 */}
                <div className="relative h-1.5 w-full rounded-full bg-slate-200 overflow-visible">
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-blue-300 transition-all duration-150"
                    style={{ width: `${previousPct}%` }}
                  />
                  <div
                    className="absolute inset-y-0 rounded-r-full bg-[#002060] transition-all duration-150"
                    style={{
                      left: `${previousPct}%`,
                      width: `${addedPct}%`,
                      borderTopLeftRadius: previousPct === 0 ? '9999px' : undefined,
                      borderBottomLeftRadius: previousPct === 0 ? '9999px' : undefined,
                    }}
                  />
                  {hasExpectedMarker && (
                    <div
                      className="absolute -top-0.5 w-0.5 h-2.5 bg-amber-600 rounded-full z-10"
                      style={{ left: `calc(${expectedPct}% - 1px)` }}
                      title={`Kế hoạch hôm nay: ${expectedPct}%`}
                    />
                  )}
                </div>

                {preview.paceAfterReport.warningMessage && (
                  <div
                    className={`py-1 text-xs font-semibold flex items-center gap-1.5 ${
                      preview.paceAfterReport.paceStatus === 'behind' || preview.paceAfterReport.paceStatus === 'overdue'
                        ? 'text-rose-700'
                        : 'text-amber-700'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px] shrink-0">warning</span>
                    <span className="truncate">{preview.paceAfterReport.warningMessage}</span>
                  </div>
                )}
              </div>

              {/* Ô nhập tiến độ + chuyển chế độ gọn */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Tiến độ cộng thêm hôm nay
                  </label>
                  <div className="inline-flex bg-slate-100 p-0.5 rounded-md border border-slate-200 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setInputMode('percent');
                        setConfirmOverVolume(false);
                        setErrorMsg(null);
                      }}
                      className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                        inputMode === 'percent'
                          ? 'bg-white text-[#002060] font-bold shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900 font-semibold'
                      }`}
                    >
                      Theo %
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInputMode('volume');
                        setConfirmOverVolume(false);
                        setErrorMsg(null);
                      }}
                      className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                        inputMode === 'volume'
                          ? 'bg-white text-[#002060] font-bold shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900 font-semibold'
                      }`}
                    >
                      Theo khối lượng
                    </button>
                  </div>
                </div>

                {inputMode === 'percent' ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100}
                        step={1}
                        placeholder="Nhập % tăng thêm (VD: 25)"
                        value={percentInput === 0 ? '' : percentInput}
                        onChange={(e) => {
                          const raw = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                          setPercentInput(raw);
                          setConfirmOverVolume(false);
                          setErrorMsg(null);
                        }}
                        className="flex-1 h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold text-primary tabular-nums focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                      />
                      <span className="h-9 px-3 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 flex items-center shrink-0">
                        %
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {[10, 25, 50].map((step) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() => {
                            setPercentInput((p) => Math.min(100, p + step));
                            setConfirmOverVolume(false);
                            setErrorMsg(null);
                          }}
                          className="px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors tabular-nums cursor-pointer"
                        >
                          +{step}%
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setPercentInput(Math.max(0, 100 - previousPct));
                          setConfirmOverVolume(false);
                          setErrorMsg(null);
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs border transition-colors tabular-nums cursor-pointer ${
                          percentInput >= Math.max(0, 100 - previousPct) && percentInput > 0
                            ? 'bg-blue-50 border-[#002060] text-[#002060] font-bold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold'
                        }`}
                      >
                        Hoàn thành (100%)
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        placeholder={`Ví dụ: ${Math.max(1, Math.round(totalVolume * 0.1))}`}
                        value={volumeInput}
                        onChange={(e) => {
                          setVolumeInput(e.target.value);
                          setConfirmOverVolume(false);
                          setErrorMsg(null);
                        }}
                        className="flex-1 h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold text-primary tabular-nums focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                      />
                      <span className="h-9 px-3 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 flex items-center shrink-0">
                        {unitLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {dynamicQuickVolumes.map((btn) => (
                        <button
                          key={btn.value}
                          type="button"
                          onClick={() => {
                            setVolumeInput(String(round2(numericReported + btn.value)));
                            setConfirmOverVolume(false);
                            setErrorMsg(null);
                          }}
                          className="px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors tabular-nums cursor-pointer"
                        >
                          {btn.label}
                        </button>
                      ))}
                      {remainingVolume > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setVolumeInput(String(remainingVolume));
                            setConfirmOverVolume(false);
                            setErrorMsg(null);
                          }}
                          className={`px-2.5 py-1 rounded-md text-xs border transition-colors tabular-nums cursor-pointer ${
                            numericReported === remainingVolume
                              ? 'bg-blue-50 border-[#002060] text-[#002060] font-bold'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold'
                          }`}
                        >
                          Còn lại ({remainingVolume} {unitLabel})
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {preview.isOverVolume && (
                  <div className="px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 tabular-nums">
                    Vượt định mức +{preview.extraVolume} {unitLabel} ({preview.newCumulativeVolume}/{totalVolume} {unitLabel}).
                    {confirmOverVolume ? ' Bấm nút bên dưới để xác nhận gửi.' : ''}
                  </div>
                )}
              </div>

              {/* Ngày báo cáo & Ảnh hiện trường */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ngày báo cáo
                  </label>
                  <input
                    type="date"
                    value={reportDate}
                    onChange={(e) => setReportDate(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ảnh hiện trường
                  </label>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    className="hidden"
                    onChange={(e) => handleUploadFiles(e.target.files)}
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 text-xs font-semibold text-primary flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px]">photo_camera</span>
                    <span>{uploading ? 'Đang tải...' : `Chụp / Chọn ảnh (${images.length})`}</span>
                  </button>
                </div>
              </div>

              {images.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                  {images.map((url, idx) => (
                    <div key={idx} className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-200 shrink-0">
                      <img src={url} alt="Hiện trường" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-900/75 text-white text-[11px] flex items-center justify-center cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Ô Ghi chú */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nội dung thực hiện / Ghi chú
                </label>
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ghi chú tiến độ / vướng mắc..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/10"
                />
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {errorMsg}
                </div>
              )}
            </div>
          ) : (
            <div>
              {loadingHistory ? (
                <div className="py-10 text-center text-xs text-slate-500">Đang tải lịch sử sản lượng...</div>
              ) : history.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Chưa có báo cáo sản lượng nào cho đầu mục này.
                </div>
              ) : (
                <>
                  {/* 3.2 Biểu đồ cột 7 ngày gần nhất */}
                  {chartDays.length > 0 && (
                    <div className="border-b border-slate-200 px-3.5 py-3 bg-slate-50/70 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-600">
                        <span>SẢN LƯỢNG THEO NGÀY ({isPercentPreferred ? '%' : unitLabel})</span>
                        {plannedDaily > 0 && (
                          <span className="text-amber-700 tabular-nums">
                            Định mức: {plannedDaily} {isPercentPreferred ? '%' : unitLabel}/ngày
                          </span>
                        )}
                      </div>
                      <div className="relative h-28 flex items-end gap-2 pt-5 pb-1">
                        {plannedDaily > 0 && (
                          <div
                            className="absolute inset-x-0 border-t border-dashed border-amber-500 pointer-events-none"
                            style={{ bottom: `${Math.min(100, (plannedDaily / chartMax) * 80) + 18}px` }}
                          />
                        )}
                        {chartDays.map((d) => {
                          const barH = Math.max(4, Math.round((d.value / chartMax) * 76));
                          const metTarget = plannedDaily <= 0 || d.value >= plannedDaily;
                          return (
                            <div key={d.date} className="flex-1 flex flex-col items-center justify-end h-full min-w-0">
                              <span className="text-[11px] font-bold text-slate-700 tabular-nums leading-none mb-1">
                                +{d.value}
                              </span>
                              <div
                                className={`w-full max-w-[28px] rounded-t transition-all ${
                                  metTarget ? 'bg-[#002060]' : 'bg-amber-500'
                                }`}
                                style={{ height: `${barH}px` }}
                              />
                              <span className="text-[11px] font-medium text-slate-500 tabular-nums mt-1">
                                {d.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 3.3 Danh sách phẳng lịch sử */}
                  <div className="divide-y divide-slate-200">
                    {history.map((row) => (
                      <div key={row.id} className="px-3.5 py-2.5 bg-white space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#002060] tabular-nums">
                            {row.reportDate} · +{row.reportedVolume} {unitLabel}
                          </span>
                          <span className="text-xs font-bold text-slate-700 tabular-nums">
                            Lũy kế: {row.cumulativeVolume} / {totalVolume} ({row.progressPercent}%)
                          </span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {row.reporterName || '—'}
                          {row.note ? <span className="text-slate-700"> · {row.note}</span> : null}
                        </div>
                        {row.images.length > 0 && (
                          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
                            {row.images.map((u, i) => (
                              <a
                                key={i}
                                href={u}
                                target="_blank"
                                rel="noreferrer"
                                className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 shrink-0 block"
                              >
                                <img src={u} alt="Ảnh" className="w-full h-full object-cover" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer chuẩn Modal */}
        {activeTab === 'report' && (
          <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={submitting || uploading}
              onClick={handleSubmit}
              className="h-9 px-4 rounded-lg bg-primary hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? 'Đang gửi báo cáo...'
                : preview.isOverVolume
                  ? `Xác nhận gửi (vượt +${preview.extraVolume} ${unitLabel})`
                  : 'Gửi báo cáo'}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
};
