import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Task } from '../../types';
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
  completed: { label: 'Hoàn thành', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  on_track: { label: 'Đúng tiến độ', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  at_risk: { label: 'Nguy cơ trễ', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  behind: { label: 'Chậm tiến độ', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  overdue: { label: 'Quá hạn', cls: 'bg-rose-100 text-rose-800 border-rose-300' },
  no_schedule: { label: 'Chưa có hạn', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const TaskPaceBadge: React.FC<{ task: Partial<Task> & { completedVolume?: number } }> = ({ task }) => {
  const pace = useMemo(() => evaluateTaskPace(task), [task]);
  if (pace.paceStatus === 'no_schedule') return null;
  const meta = PACE_BADGE_STYLE[pace.paceStatus];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold whitespace-nowrap ${meta.cls}`}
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

  useEffect(() => {
    if (!isOpen || !task) return;
    setActiveTab('report');
    setVolumeInput('');
    setReportDate(new Date().toISOString().slice(0, 10));
    setNote('');
    setImages([]);
    setConfirmOverVolume(false);
    setErrorMsg(null);
  }, [isOpen, task?.id]);

  useEffect(() => {
    if (!isOpen || !task || activeTab !== 'history') return;
    let cancelled = false;
    setLoadingHistory(true);
    fetchTaskProgressReports(task.id)
      .then((rows) => {
        if (!cancelled) setHistory(rows);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err?.message || 'Không thể tải lịch sử');
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, task?.id, activeTab]);

  const numericReported = Math.max(0, Number(volumeInput) || 0);
  const preview = useMemo(
    () => (task ? previewVolumeReport(task, numericReported, reportDate) : null),
    [task, numericReported, reportDate]
  );

  if (!isOpen || !task || !preview) return null;

  const totalVolume = Math.max(0, Number(task.volume || 0));
  const unitLabel = task.unit || 'đv';
  const paceMeta = PACE_BADGE_STYLE[preview.paceAfterReport.paceStatus];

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
      setErrorMsg('Vui lòng nhập khối lượng thực hiện lớn hơn 0.');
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

  const quickButtons = [10, 50, 100];

  return (
    <div
      className="fixed inset-0 z-[100000] bg-slate-900/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl shadow-2xl border border-slate-200 max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Navy chuẩn TITSMART */}
        <div className="bg-[#002060] text-white px-4 py-3 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-blue-200 font-semibold">
              Báo cáo sản lượng thi công
            </div>
            <h3 className="text-[15px] font-bold leading-snug line-clamp-2 mt-0.5">{task.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-11 h-11 rounded-lg bg-white/15 hover:bg-white/25 active:scale-95 flex items-center justify-center shrink-0 cursor-pointer transition-all"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Tabs Báo cáo / Lịch sử */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-3 pt-2 gap-2 shrink-0">
          {[
            { id: 'report' as const, label: 'Nhập báo cáo hôm nay', icon: 'add_chart' },
            { id: 'history' as const, label: 'Lịch sử sản lượng', icon: 'history' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] px-3 rounded-t-lg text-[13px] font-bold flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? 'border-[#002060] text-[#002060] bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Nội dung cuộn */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {activeTab === 'report' ? (
            <>
              {/* Thẻ tổng quan định mức */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">
                    Lũy kế hiện tại:{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {preview.previousVolume} / {totalVolume} {unitLabel}
                    </strong>
                  </span>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${paceMeta.cls}`}>
                    {paceMeta.label}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    Còn lại:{' '}
                    <strong className="text-[#002060] tabular-nums">
                      {Math.max(0, totalVolume - preview.previousVolume)} {unitLabel}
                    </strong>
                  </span>
                  {preview.paceAfterReport.plannedDailyVolume > 0 && (
                    <span className="tabular-nums">
                      Định mức:{' '}
                      <strong className="text-slate-800">
                        {preview.paceAfterReport.plannedDailyVolume} {unitLabel}/ngày
                      </strong>
                    </span>
                  )}
                </div>
              </div>

              {/* Ô nhập khối lượng hôm nay */}
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Khối lượng thi công hôm nay ({unitLabel}) *
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder={`Ví dụ: 100`}
                    value={volumeInput}
                    onChange={(e) => {
                      setVolumeInput(e.target.value);
                      setConfirmOverVolume(false);
                      setErrorMsg(null);
                    }}
                    className="flex-1 min-h-[48px] px-3.5 rounded-xl border border-slate-300 text-lg font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#002060] focus:ring-2 focus:ring-[#002060]/15"
                  />
                  <span className="px-3 min-h-[48px] rounded-xl bg-slate-100 border border-slate-200 text-sm font-bold text-slate-700 flex items-center">
                    {unitLabel}
                  </span>
                </div>

                {/* Nút chọn nhanh 1 chạm */}
                <div className="flex flex-wrap gap-2">
                  {quickButtons.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setVolumeInput(String(numericReported + val));
                        setConfirmOverVolume(false);
                      }}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 active:scale-95 text-xs font-bold text-[#002060] tabular-nums cursor-pointer"
                    >
                      +{val} {unitLabel}
                    </button>
                  ))}
                  {totalVolume > preview.previousVolume && (
                    <button
                      type="button"
                      onClick={() => {
                        setVolumeInput(String(Math.round((totalVolume - preview.previousVolume) * 100) / 100));
                        setConfirmOverVolume(false);
                      }}
                      className="min-h-[40px] px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 active:scale-95 text-xs font-bold text-[#002060] tabular-nums cursor-pointer"
                    >
                      Hoàn thành phần còn lại
                    </button>
                  )}
                </div>
              </div>

              {/* Xem trước lũy kế & Cảnh báo tiến độ */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>Lũy kế sau báo cáo:</span>
                  <span className="text-sm font-extrabold text-[#002060] tabular-nums">
                    {preview.newCumulativeVolume} / {totalVolume} {unitLabel} ({preview.newProgressPercent}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-white border border-blue-100 overflow-hidden">
                  <div
                    className="h-full bg-[#002060] transition-all duration-200"
                    style={{ width: `${Math.min(100, preview.newProgressPercent)}%` }}
                  />
                </div>
                {preview.paceAfterReport.warningMessage && (
                  <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                    {preview.paceAfterReport.warningMessage}
                  </div>
                )}
              </div>

              {confirmOverVolume && preview.isOverVolume && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-800 space-y-1">
                  <div>
                    Cảnh báo vượt khối lượng: lũy kế mới ({preview.newCumulativeVolume} {unitLabel}) vượt{' '}
                    <strong>+{preview.extraVolume} {unitLabel}</strong> so với hợp đồng ({totalVolume} {unitLabel}).
                  </div>
                  <div>Bấm "Xác nhận gửi" thêm 1 lần nữa nếu đây là khối lượng thực tế/phát sinh.</div>
                </div>
              )}

              {/* Ngày & Ghi chú */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wide text-slate-600 mb-1">
                    Ngày thi công
                  </label>
                  <input
                    type="date"
                    value={reportDate}
                    onChange={(e) => setReportDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wide text-slate-600 mb-1">
                    Ảnh hiện trường ({images.length})
                  </label>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => handleUploadFiles(e.target.files)}
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:scale-95 text-xs font-bold text-[#002060] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]">photo_camera</span>
                    <span>{uploading ? 'Đang tải ảnh...' : 'Chụp / Chọn ảnh'}</span>
                  </button>
                </div>
              </div>

              {images.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {images.map((url, idx) => (
                    <div key={idx} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200">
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

              <div>
                <label className="block text-xs font-bold uppercase tracking-wide text-slate-600 mb-1">
                  Ghi chú / Vướng mắc
                </label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ví dụ: Đã kéo xong đoạn A-B, vướng mặt bằng..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm text-slate-800 focus:outline-none focus:border-[#002060]"
                />
              </div>

              {errorMsg && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {errorMsg}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-2.5">
              {loadingHistory ? (
                <div className="py-8 text-center text-xs text-slate-500">Đang tải lịch sử sản lượng...</div>
              ) : history.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  Chưa có báo cáo sản lượng theo ngày nào cho đầu mục này.
                </div>
              ) : (
                history.map((row) => (
                  <div
                    key={row.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#002060] tabular-nums">
                        {row.reportDate} · +{row.reportedVolume} {unitLabel}
                      </span>
                      <span className="text-xs font-bold text-slate-700 tabular-nums">
                        Lũy kế: {row.cumulativeVolume} {unitLabel} ({row.progressPercent}%)
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Người báo cáo: <strong className="text-slate-700">{row.reporterName || '—'}</strong>
                    </div>
                    {row.note && <div className="text-xs text-slate-700 bg-slate-50 rounded-lg p-2">{row.note}</div>}
                    {row.images.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {row.images.map((u, i) => (
                          <a key={i} href={u} target="_blank" rel="noreferrer" className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 block">
                            <img src={u} alt="Ảnh" className="w-full h-full object-cover" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer nút hành động chính ở đáy (Thumb zone + Safe Area) */}
        {activeTab === 'report' && (
          <div className="border-t border-slate-200 bg-white px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:scale-95 text-sm font-bold text-slate-700 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={submitting || uploading}
              onClick={handleSubmit}
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#002060] hover:bg-[#00184a] active:scale-[0.99] disabled:opacity-50 text-sm font-bold text-white shadow-sm cursor-pointer"
            >
              {submitting
                ? 'Đang gửi báo cáo...'
                : confirmOverVolume
                  ? 'Xác nhận gửi (vượt KL)'
                  : 'Gửi báo cáo sản lượng'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
