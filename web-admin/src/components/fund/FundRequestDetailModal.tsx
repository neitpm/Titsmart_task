import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../common/Modal';
import { CustomSelect } from '../common/CustomSelect';
import { BeforeAfterDiffCard, ApprovalWorkflowStepper } from '../common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
import { uploadAttachment } from '../../utils/fileUploadHelper';
import { numberToVietnameseWords } from '../../utils/currencyToWords';
import {
  FundRequest,
  FundRequestStatus,
  canAcceptTransferFund,
  canApproveFund,
  canCheckFund,
  canConfirmReceiptFund,
  canConfirmTransferFund,
  canRejectOrNeedInfoFund,
  getFundStatusMeta,
  getFundActionLabel,
  reviewFundRequestRpc,
  supplementFundRequestUnc,
  updateFundRequestDetailsRpc,
} from '../../services/fundRequestService';
import { api } from '../../services/apiSupabase';
import { hasPermission } from '../../services/authStore';
import { isHighestLevelPerson } from '../../utils/taskPermission';
import { pushToUsers } from '../../services/notificationDispatchService';

interface FundRequestDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  request: FundRequest | null;
  currentUser: any;
  accountantOptions?: { id: string; name: string; title?: string }[];
  onUpdated?: (updated: FundRequest) => void;
  onOpenProject?: (projectCode: string) => void;
}

const TIMELINE_STEPS: { key: FundRequestStatus; label: string }[] = [
  { key: 'PENDING_CHECK', label: '1. Kiểm tra' },
  { key: 'CHECKED_WAITING_APPROVAL', label: '2. Phê duyệt' },
  { key: 'APPROVED_WAITING_ACCOUNTING', label: '3. Chờ kế toán' },
  { key: 'ACCOUNTING_PROCESSING', label: '4. Đang xử lý' },
  { key: 'TRANSFERRED_WAITING_CONFIRMATION', label: '5. Đã chuyển tiền' },
  { key: 'COMPLETED', label: '6. Hoàn tất' },
];

const STEP_ORDER = TIMELINE_STEPS.map((s) => s.key);

export const FundRequestDetailModal: React.FC<FundRequestDetailModalProps> = ({
  isOpen,
  onClose,
  request,
  currentUser,
  accountantOptions = [],
  onUpdated,
  onOpenProject,
}) => {
  const [req, setReq] = useState<FundRequest | null>(request);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingUnc, setUploadingUnc] = useState(false);
  const [previewUncUrl, setPreviewUncUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [note, setNote] = useState('');
  const [accountantId, setAccountantId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDate, setTransferDate] = useState('');
  const [transactionCode, setTransactionCode] = useState('');
  const [uncDocs, setUncDocs] = useState<Array<{ name: string; url: string }>>([]);
  const [receivedAmount, setReceivedAmount] = useState('');
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [editAmount, setEditAmount] = useState('');
  const [editPurpose, setEditPurpose] = useState('');
  const [editNeededDate, setEditNeededDate] = useState('');
  const [editNote, setEditNote] = useState('');
  const lastInitKeyRef = useRef<string>('');

  const parseUncDocs = (raw?: string | null): Array<{ name: string; url: string }> => {
    if (!raw) return [];
    return String(raw)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((url, idx) => {
        try {
          const lastSeg = decodeURIComponent(url.split('/').pop()?.split('?')[0] || '');
          const cleanName = lastSeg.replace(/^\d+_[a-z0-9]+_/i, '').trim();
          return { name: cleanName || `Chứng từ UNC #${idx + 1}`, url };
        } catch {
          return { name: `Chứng từ UNC #${idx + 1}`, url };
        }
      });
  };

  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sigDrawingRef = useRef(false);
  const [hasSig, setHasSig] = useState(false);

  useEffect(() => {
    if (!isOpen || !request) {
      lastInitKeyRef.current = '';
      setReq(null);
      return;
    }
    setReq(request);
    const initKey = String(request.id);
    if (lastInitKeyRef.current === initKey) {
      return;
    }
    lastInitKeyRef.current = initKey;
    setErrorMsg(null);
    setNote('');
    setAccountantId(request.accountantId || '');
    const amt = Number(request.transferAmount || request.amount || 0);
    setTransferAmount(amt > 0 ? amt.toLocaleString('vi-VN') : '');
    setTransferDate(request.transferDate || new Date().toISOString().split('T')[0]);
    setTransactionCode(request.transactionCode || '');
    setUncDocs(parseUncDocs(request.transferDocUrl));
    setReceivedAmount(amt > 0 ? amt.toLocaleString('vi-VN') : '');
    setIsEditingDetails(false);
    setEditAmount(Number(request.amount || 0) > 0 ? Number(request.amount).toLocaleString('vi-VN') : '');
    setEditPurpose(request.purpose || '');
    setEditNeededDate(request.neededDate ? String(request.neededDate).slice(0, 10) : '');
    setEditNote(request.note || '');
    setHasSig(false);
    if (sigCanvasRef.current) {
      const ctx = sigCanvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, sigCanvasRef.current.width, sigCanvasRef.current.height);
    }
  }, [request, isOpen]);

  if (!isOpen || !req) return null;

  const statusMeta = getFundStatusMeta(req.status);
  const curStepIdx = STEP_ORDER.indexOf(req.status);

  const canCheck = canCheckFund(req, currentUser);
  const canApprove = canApproveFund(req, currentUser);
  const canAccept = canAcceptTransferFund(req, currentUser);
  const canTransfer = canConfirmTransferFund(req, currentUser);
  const canConfirmReceipt = canConfirmReceiptFund(req, currentUser);
  const canReject = canRejectOrNeedInfoFund(req, currentUser);
  const canReassignAccountant =
    (canApprove ||
      ((req.status === 'APPROVED_WAITING_ACCOUNTING' || req.status === 'ACCOUNTING_PROCESSING') &&
        isHighestLevelPerson(currentUser))) &&
    accountantOptions.length > 0;
  const canSupplementUnc =
    (req.status === 'TRANSFERRED_WAITING_CONFIRMATION' || req.status === 'COMPLETED') &&
    (isHighestLevelPerson(currentUser) ||
      hasPermission(currentUser, 'PROCESS_FUND_TRANSFER'));
  const savedUncList = parseUncDocs(req.transferDocUrl);
  const hasSavedUnc = savedUncList.length > 0;
  const isAmountLocked =
    hasSavedUnc ||
    req.status === 'TRANSFERRED_WAITING_CONFIRMATION' ||
    req.status === 'COMPLETED';
  const canEditDetails =
    !isAmountLocked &&
    ['DRAFT', 'PENDING_CHECK', 'CHECKED_WAITING_APPROVAL', 'NEED_MORE_INFO'].includes(req.status) &&
    (isHighestLevelPerson(currentUser) ||
      (req.creatorId && req.creatorId === currentUser?.id) ||
      (req.creatorName && currentUser?.name && req.creatorName === currentUser.name));
  const hasAnyAction = canCheck || canApprove || canAccept || canTransfer || canConfirmReceipt || canReject || canReassignAccountant;

  const getSignatureDataUrl = (): string | null => {
    if (!hasSig || !sigCanvasRef.current) return null;
    return sigCanvasRef.current.toDataURL('image/png');
  };

  const runTransition = async (
    targetStatus: FundRequestStatus,
    extra?: {
      noteOverride?: string;
      includeTransfer?: boolean;
      includeReceipt?: boolean;
    }
  ) => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const accObj = accountantOptions.find((a) => a.id === accountantId);
      const targetAccountantId =
        targetStatus === 'APPROVED_WAITING_ACCOUNTING' ? accountantId || req.accountantId : undefined;
      const targetAccountantName =
        targetStatus === 'APPROVED_WAITING_ACCOUNTING' ? accObj?.name || req.accountantName : undefined;
      const parsedTransfer = Number(String(transferAmount).replace(/\D/g, '')) || null;
      const parsedReceived = Number(String(receivedAmount).replace(/\D/g, '')) || null;

      const updated = await reviewFundRequestRpc({
        requestId: req.id,
        targetStatus,
        expectedVersion: req.version,
        accountantId: targetAccountantId,
        accountantName: targetAccountantName,
        transferAmount: extra?.includeTransfer ? parsedTransfer : undefined,
        transferDate: extra?.includeTransfer ? transferDate || null : undefined,
        transactionCode: extra?.includeTransfer ? transactionCode || null : undefined,
        transferDocUrl: extra?.includeTransfer ? (uncDocs.map((d) => d.url).join(',') || null) : undefined,
        transferNote: extra?.includeTransfer ? note || null : undefined,
        receivedAmount: extra?.includeReceipt ? parsedReceived : undefined,
        signature: getSignatureDataUrl(),
        note: extra?.noteOverride ?? (note.trim() || undefined),
      });
      setReq(updated);
      if (extra?.includeTransfer) {
        setUncDocs(parseUncDocs(updated.transferDocUrl));
      }
      setHasSig(false);
      onUpdated?.(updated);

      if (
        targetStatus === 'APPROVED_WAITING_ACCOUNTING' &&
        targetAccountantId &&
        targetAccountantId !== currentUser?.id
      ) {
        const actorName = currentUser?.name || currentUser?.username || 'Lãnh đạo';
        const amtStr = `${Number(updated.amount || req.amount || 0).toLocaleString('vi-VN')} đ`;
        const projLabel = updated.projectName || updated.projectCode || 'Dự án';
        const title = 'Yêu cầu cấp quỹ chờ cấp tiền';
        const message = `${actorName} đã phân công/chuyển phiếu cấp quỹ ${updated.code} (${amtStr} - ${projLabel}) cho bạn xử lý chuyển khoản.`;
        const link = `/projects/${updated.projectCode || 'all'}/cost-plan?tab=EXPENSE&openFundId=${updated.id}`;
        void api.notifications
          .create({
            userId: targetAccountantId,
            title,
            message,
            type: 'info',
            link,
            projectCode: updated.projectCode,
          } as any)
          .catch(() => {});
        void pushToUsers([targetAccountantId], title, message, { link }).catch(() => {});
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi cập nhật trạng thái phiếu cấp quỹ');
      const fresh = await api.fundRequests.getById(req.id).catch(() => null);
      if (fresh) setReq(fresh);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUncUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingUnc(true);
    setErrorMsg(null);
    try {
      const uploadedDocs: Array<{ name: string; url: string }> = [];
      for (const file of files) {
        const res = await uploadAttachment(file, 'fund_unc');
        if (!res?.url) {
          throw new Error(`Tải lên "${file.name}" thành công nhưng không nhận được đường dẫn chứng từ.`);
        }
        uploadedDocs.push({ name: file.name, url: res.url });
      }
      setUncDocs((prev) => [...prev, ...uploadedDocs]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi tải lên chứng từ UNC');
    } finally {
      e.target.value = '';
      setUploadingUnc(false);
    }
  };

  const handleCanvasStart = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    ctx.beginPath();
    ctx.moveTo(clientX - rect.left, clientY - rect.top);
    sigDrawingRef.current = true;
    setHasSig(true);
  };

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!sigDrawingRef.current || !sigCanvasRef.current) return;
    const ctx = sigCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const rect = sigCanvasRef.current.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#002060';
    ctx.lineTo(clientX - rect.left, clientY - rect.top);
    ctx.stroke();
  };

  const handleCanvasEnd = () => {
    sigDrawingRef.current = false;
  };

  return createPortal(
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      noPadding
      title={`Phiếu Yêu cầu Cấp quỹ [${req.code}]`}
      size="xl"
      icon="account_balance_wallet"
      zIndexClass="z-[10060]"
    >
      <div className="p-4 space-y-3 text-xs">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && (
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-[11px] text-slate-600 min-w-0">
              <span>
                Người lập: <strong className="text-slate-900">{req.creatorName}</strong> · Dự án:{' '}
                <strong className="text-slate-900">{req.projectName || req.projectCode}</strong>
              </span>
              <span className="font-sans tabular-nums text-slate-500">{req.code}</span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 min-w-0">
              <div className="lg:col-span-6 min-w-0">
                <BeforeAfterDiffCard
                  beforeLabel="Số tiền đề xuất"
                  beforeValue={`${Number(req.amount || 0).toLocaleString('vi-VN')} đ`}
                  beforeSub={req.purpose || 'Cấp quỹ dự án'}
                  afterLabel="Thực chuyển / Duyệt cấp"
                  afterValue={`${Number((req as any).actualTransferredAmount ?? (req as any).transferredAmount ?? req.amount ?? 0).toLocaleString('vi-VN')} đ`}
                  afterSub={getFundStatusMeta(req.status).label}
                  tone="blue"
                />
              </div>
              <div className="lg:col-span-6 min-w-0">
                <ApprovalWorkflowStepper
                  steps={TIMELINE_STEPS.map((s, idx) => ({
                    label: s.label,
                    state: curStepIdx > idx ? 'done' : req.status === s.key ? 'current' : 'pending',
                  }))}
                />
              </div>
            </div>
          </div>
        )}
        {/* Timeline trạng thái chuẩn */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white border border-slate-200 rounded text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {TIMELINE_STEPS.map((step, idx) => {
              const active = req.status === step.key;
              const passed = curStepIdx > idx;
              return (
                <React.Fragment key={step.key}>
                  <span
                    className={`px-2 py-0.5 rounded border font-semibold ${
                      active
                        ? 'bg-[#002060] text-white border-[#002060]'
                        : passed
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    {step.label}
                  </span>
                  {idx < TIMELINE_STEPS.length - 1 && <span className="text-slate-300">→</span>}
                </React.Fragment>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <span className={`px-2 py-0.5 rounded border font-bold ${statusMeta.badge}`}>{statusMeta.label}</span>
            {onOpenProject && req.projectCode && (
              <button
                type="button"
                onClick={() => onOpenProject(req.projectCode)}
                className="px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[#002060] font-semibold cursor-pointer"
              >
                Mở dự án
              </button>
            )}
          </div>
        </div>

        {/* Thông tin chính */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-slate-50 border border-slate-200 rounded">
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-500">Dự án</div>
            <div className="font-bold text-slate-800 mt-0.5">{req.projectName || req.projectCode}</div>
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-500">Người đề nghị</div>
            <div className="font-semibold text-slate-800 mt-0.5">{req.creatorName}</div>
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-500">Loại / Hạn cần</div>
            <div className="font-semibold text-slate-800 mt-0.5">
              {req.type} • {req.neededDate ? new Date(req.neededDate).toLocaleDateString('vi-VN') : '-'}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-slate-500">Số tiền đề nghị</div>
            <div className="font-extrabold text-[#002060] mt-0.5 font-sans tabular-nums">
              {Number(req.amount || 0).toLocaleString('vi-VN')} đ
            </div>
            <div className="text-[11px] text-slate-500 italic">{numberToVietnameseWords(Number(req.amount || 0))}</div>
          </div>
        </div>

        <div className="px-3 py-2 bg-white border border-slate-200 rounded space-y-1">
          <div className="text-[11px] font-bold text-slate-600">Nội dung / Mục đích chi:</div>
          <div className="text-slate-800">{req.purpose || '-'}</div>
          <div className="text-[11px] text-slate-500 pt-1 flex flex-wrap gap-4">
            <span>Kiểm tra: <b>{req.checkerName || '-'}</b></span>
            <span>Phê duyệt: <b>{req.reviewerName || '-'}</b></span>
            <span>Kế toán: <b>{req.accountantName || '-'}</b></span>
            {req.transferAmount ? <span>Thực chuyển: <b className="text-emerald-700">{Number(req.transferAmount).toLocaleString('vi-VN')} đ</b></span> : null}
            {req.transferDocUrl && parseUncDocs(req.transferDocUrl).map((d, i, arr) => (
              <button
                key={`${d.url}-${i}`}
                type="button"
                onClick={() => setPreviewUncUrl(d.url)}
                className="text-[#002060] underline font-semibold cursor-pointer hover:text-blue-800"
              >
                {arr.length > 1 ? `Xem UNC #${i + 1}` : 'Xem chứng từ UNC'}
              </button>
            ))}
          </div>
        </div>

        {/* Khu thao tác theo bước & quyền */}
        {hasAnyAction && (
          <div className="p-3 bg-white border border-slate-200 rounded space-y-2.5">
            {canReassignAccountant && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {canApprove
                    ? 'Phân công Kế toán / Thủ quỹ xử lý (nếu không tự chuyển)'
                    : 'Phân công / Chuyển Kế toán xử lý'}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <CustomSelect
                    value={accountantId}
                    onChange={(e) => setAccountantId(e.target.value)}
                    className="h-8 w-full sm:w-72 px-2.5 border border-slate-300 rounded text-xs font-semibold bg-white"
                  >
                    <option value="">-- Giữ kế toán mặc định / Chọn --</option>
                    {(() => {
                      const accountingOnly = accountantOptions.filter((a) => {
                        const text = `${a.title || ''} ${a.name || ''}`.toLowerCase();
                        return text.includes('kế toán') || text.includes('ke toan') || text.includes('thủ quỹ') || text.includes('thu quy') || text.includes('tài chính');
                      });
                      const list = accountingOnly.length > 0 ? accountingOnly : accountantOptions;
                      return list.map((a) => (
                        <option key={a.id} value={a.id}>{a.name} {a.title ? `(${a.title})` : ''}</option>
                      ));
                    })()}
                  </CustomSelect>
                  {!canApprove &&
                    (req.status === 'APPROVED_WAITING_ACCOUNTING' || req.status === 'ACCOUNTING_PROCESSING') && (
                      <button
                        type="button"
                        disabled={!accountantId || submitting || uploadingUnc}
                        onClick={() => {
                          const accObj = accountantOptions.find((a) => a.id === accountantId);
                          runTransition('APPROVED_WAITING_ACCOUNTING', {
                            noteOverride:
                              note.trim() ||
                              `Chuyển cho kế toán ${accObj?.name || ''} xử lý`,
                          });
                        }}
                        className="h-8 px-3 rounded border border-[#002060] bg-white hover:bg-blue-50 text-[#002060] text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {submitting ? 'Đang chuyển...' : 'Chuyển cho Kế toán'}
                      </button>
                    )}
                </div>
              </div>
            )}

            {canTransfer && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Số tiền thực chuyển (đ) {isAmountLocked && <span className="text-[11px] font-normal text-amber-700">(Đã khóa)</span>}
                  </label>
                  <input
                    type="text"
                    value={transferAmount}
                    disabled={isAmountLocked}
                    readOnly={isAmountLocked}
                    onChange={(e) => {
                      if (isAmountLocked) return;
                      const d = e.target.value.replace(/\D/g, '');
                      setTransferAmount(d ? Number(d).toLocaleString('vi-VN') : '');
                    }}
                    className={`h-8 w-full px-2.5 border border-slate-300 rounded text-xs font-sans tabular-nums font-bold ${isAmountLocked ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : ''}`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Ngày chuyển</label>
                  <input
                    type="date"
                    value={transferDate}
                    onChange={(e) => setTransferDate(e.target.value)}
                    className="h-8 w-full px-2.5 border border-slate-300 rounded text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Chứng từ UNC / Mã GD</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={transactionCode}
                      onChange={(e) => setTransactionCode(e.target.value)}
                      placeholder="Mã giao dịch..."
                      className="h-8 flex-1 px-2 border border-slate-300 rounded text-xs"
                    />
                    <label className="h-8 px-2.5 border border-slate-300 rounded bg-slate-50 hover:bg-slate-100 flex items-center text-[11px] font-semibold cursor-pointer shrink-0">
                      {uploadingUnc ? 'Đang tải...' : (uncDocs.length > 0 ? 'Thêm file' : 'Tải UNC')}
                      <input type="file" multiple accept="image/*,.pdf" className="hidden" onChange={handleUncUpload} disabled={uploadingUnc} />
                    </label>
                  </div>
                  {errorMsg && (
                    <div className="mt-1.5 px-2.5 py-1.5 rounded border border-rose-200 bg-rose-50 text-[11px] font-semibold text-rose-700">
                      {errorMsg}
                    </div>
                  )}
                  {uncDocs.length > 0 && (
                    <div className="mt-1.5 space-y-1.5">
                      {uncDocs.map((doc, idx) => (
                        <div key={`${doc.url}-${idx}`} className="p-2 border border-emerald-200 bg-emerald-50/50 rounded flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {/\.(png|jpe?g|webp|gif)(\?|$)/i.test(doc.url) ? (
                              <img
                                src={doc.url}
                                alt={doc.name}
                                onClick={() => setPreviewUncUrl(doc.url)}
                                className="w-9 h-9 object-cover rounded border border-slate-200 shrink-0 cursor-pointer"
                              />
                            ) : (
                              <span className="material-symbols-outlined text-emerald-700 text-[18px] shrink-0">description</span>
                            )}
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold text-emerald-800 truncate">
                                {doc.name || `Chứng từ UNC #${idx + 1}`}
                              </div>
                              <div className="text-[11px] text-emerald-600">Sẵn sàng xác nhận chuyển tiền</div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewUncUrl(doc.url)}
                              className="px-2 py-1 text-[11px] font-semibold bg-white border border-slate-300 rounded text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              Xem
                            </button>
                            {!savedUncList.some((s) => s.url === doc.url) && (
                              <button
                                type="button"
                                onClick={() => setUncDocs((prev) => prev.filter((_, i) => i !== idx))}
                                className="px-2 py-1 text-[11px] font-semibold bg-white border border-rose-200 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                Xóa
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {canConfirmReceipt && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Số tiền thực nhận (đ)</label>
                <input
                  type="text"
                  value={receivedAmount}
                  disabled={req.status === 'COMPLETED'}
                  readOnly={req.status === 'COMPLETED'}
                  onChange={(e) => {
                    if (req.status === 'COMPLETED') return;
                    const d = e.target.value.replace(/\D/g, '');
                    setReceivedAmount(d ? Number(d).toLocaleString('vi-VN') : '');
                  }}
                  className={`h-8 w-full sm:w-64 px-2.5 border border-slate-300 rounded text-xs font-sans tabular-nums font-bold ${req.status === 'COMPLETED' ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : ''}`}
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Ghi chú / Lý do xử lý</label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Nhập ghi chú, lý do từ chối hoặc yêu cầu bổ sung..."
                  className="w-full p-2 border border-slate-300 rounded text-xs"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-700">Chữ ký điện tử (nếu cần)</label>
                  {hasSig && (
                    <button
                      type="button"
                      onClick={() => {
                        setHasSig(false);
                        const ctx = sigCanvasRef.current?.getContext('2d');
                        if (ctx && sigCanvasRef.current) ctx.clearRect(0, 0, sigCanvasRef.current.width, sigCanvasRef.current.height);
                      }}
                      className="text-[11px] text-rose-600 font-semibold cursor-pointer"
                    >
                      Xóa chữ ký
                    </button>
                  )}
                </div>
                <canvas
                  ref={sigCanvasRef}
                  width={460}
                  height={150}
                  onMouseDown={handleCanvasStart}
                  onMouseMove={handleCanvasMove}
                  onMouseUp={handleCanvasEnd}
                  onMouseLeave={handleCanvasEnd}
                  onTouchStart={handleCanvasStart}
                  onTouchMove={handleCanvasMove}
                  onTouchEnd={handleCanvasEnd}
                  className="w-full h-16 border border-slate-300 rounded bg-slate-50 cursor-crosshair touch-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* Khối chỉnh sửa thông tin phiếu khi chưa chi */}
        {isEditingDetails && canEditDetails && (
          <div className="p-3 bg-amber-50/40 border border-amber-200 rounded space-y-2.5">
            <div className="text-xs font-bold text-slate-800">Chỉnh sửa thông tin phiếu cấp quỹ</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Số tiền đề nghị (đ)</label>
                <input
                  type="text"
                  value={editAmount}
                  onChange={(e) => {
                    const d = e.target.value.replace(/\D/g, '');
                    setEditAmount(d ? Number(d).toLocaleString('vi-VN') : '');
                  }}
                  className="h-8 w-full px-2.5 border border-slate-300 rounded text-xs font-sans tabular-nums font-bold bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Hạn cần</label>
                <input
                  type="date"
                  value={editNeededDate}
                  onChange={(e) => setEditNeededDate(e.target.value)}
                  className="h-8 w-full px-2.5 border border-slate-300 rounded text-xs bg-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Mục đích chi</label>
              <input
                type="text"
                value={editPurpose}
                onChange={(e) => setEditPurpose(e.target.value)}
                className="h-8 w-full px-2.5 border border-slate-300 rounded text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Ghi chú</label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="h-8 w-full px-2.5 border border-slate-300 rounded text-xs bg-white"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditingDetails(false)}
                className="px-3 py-1 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const num = Number(String(editAmount).replace(/\D/g, '')) || 0;
                  if (num <= 0) {
                    setErrorMsg('Số tiền đề nghị phải lớn hơn 0.');
                    return;
                  }
                  setSubmitting(true);
                  setErrorMsg(null);
                  try {
                    const updated = await updateFundRequestDetailsRpc({
                      requestId: req.id,
                      amount: num,
                      purpose: editPurpose.trim(),
                      neededDate: editNeededDate || null,
                      note: editNote.trim(),
                    });
                    setReq(updated);
                    setIsEditingDetails(false);
                    onUpdated?.(updated);
                  } catch (err: any) {
                    setErrorMsg(err?.message || 'Lỗi cập nhật thông tin phiếu');
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="px-3 py-1 rounded bg-[#002060] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </div>
        )}

        {/* Khối bổ sung / cập nhật chứng từ UNC sau chi */}
        {canSupplementUnc && (
          <div className="p-3 bg-slate-50/70 border border-slate-200 rounded space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800">Bổ sung / Cập nhật chứng từ UNC</div>
              <label className="h-7 px-2.5 rounded border border-[#002060] bg-white hover:bg-blue-50 text-[11px] font-bold text-[#002060] inline-flex items-center gap-1 cursor-pointer">
                <span className="material-symbols-outlined text-[14px]">upload_file</span>
                <span>{uploadingUnc ? 'Đang tải...' : 'Tải thêm UNC'}</span>
                <input
                  type="file"
                  multiple
                  accept="image/*,.pdf"
                  disabled={uploadingUnc || submitting}
                  onChange={handleUncUpload}
                  className="hidden"
                />
              </label>
            </div>
            {uncDocs.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {uncDocs.map((doc, idx) => (
                  <div key={`${doc.url}-${idx}`} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPreviewUncUrl(doc.url)}
                      className="text-blue-700 font-semibold hover:underline cursor-pointer truncate max-w-[160px]"
                    >
                      {doc.name}
                    </button>
                    {!savedUncList.some((s) => s.url === doc.url) && (
                      <button
                        type="button"
                        onClick={() => setUncDocs((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-500 hover:text-rose-600 cursor-pointer"
                        title="Xóa file này"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Mã giao dịch</label>
                <input
                  type="text"
                  value={transactionCode}
                  onChange={(e) => setTransactionCode(e.target.value)}
                  placeholder="Mã GD / Số UNC..."
                  className="h-8 w-full px-2.5 border border-slate-300 rounded text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Ngày chuyển</label>
                <input
                  type="date"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="h-8 w-full px-2.5 border border-slate-300 rounded text-xs bg-white"
                />
              </div>
              <div>
                <button
                  type="button"
                  disabled={submitting || uploadingUnc}
                  onClick={async () => {
                    setSubmitting(true);
                    setErrorMsg(null);
                    try {
                      const updated = await supplementFundRequestUnc({
                        requestId: req.id,
                        transferDocUrl: uncDocs.map((d) => d.url).join(',') || null,
                        transactionCode: transactionCode.trim() || null,
                        transferDate: transferDate || null,
                        note: note.trim() || null,
                      });
                      setReq(updated);
                      setUncDocs(parseUncDocs(updated.transferDocUrl));
                      onUpdated?.(updated);
                    } catch (err: any) {
                      setErrorMsg(err?.message || 'Lỗi lưu bổ sung UNC');
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="h-8 w-full px-3 rounded bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Đang lưu...' : 'Lưu bổ sung UNC'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Lịch sử audit bất biến */}
        {Array.isArray(req.history) && req.history.length > 0 && (
          <div className="space-y-1">
            <div className="text-xs font-bold text-slate-700">Lịch sử audit bất biến ({req.history.length})</div>
            <div className="border border-slate-200 rounded divide-y divide-slate-100 max-h-36 overflow-y-auto text-[11px]">
              {req.history.map((h, idx) => (
                <div key={h.id || idx} className="px-3 py-1.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-800">{h.actorName}</span>
                    <span className="text-slate-600"> — {getFundActionLabel(h.action)}</span>
                    {h.prevStatus && h.nextStatus && (
                      <span className="text-[11px] font-sans tabular-nums text-slate-500 ml-1">
                        [{getFundStatusMeta(h.prevStatus).label} → {getFundStatusMeta(h.nextStatus).label}]
                      </span>
                    )}
                    {h.note && <span className="text-slate-500 italic"> ({h.note})</span>}
                  </div>
                  <span className="text-slate-500 font-sans tabular-nums whitespace-nowrap">
                    {h.timestamp ? new Date(h.timestamp).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="px-3 py-2 rounded border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700">
            {errorMsg}
          </div>
        )}

        {/* Thanh thao tác cố định */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            {canEditDetails && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setIsEditingDetails((v) => !v)}
                className="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer disabled:opacity-50"
              >
                {isEditingDetails ? 'Đóng sửa' : 'Sửa phiếu'}
              </button>
            )}
            {canReject && (
              <>
                <button
                  type="button"
                  disabled={submitting || uploadingUnc}
                  onClick={() => {
                    if (!note.trim()) {
                      setErrorMsg('Vui lòng nhập lý do từ chối.');
                      return;
                    }
                    runTransition('REJECTED');
                  }}
                  className="px-3 py-1.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold cursor-pointer disabled:opacity-50"
                >
                  Từ chối
                </button>
                <button
                  type="button"
                  disabled={submitting || uploadingUnc}
                  onClick={() => {
                    if (!note.trim()) {
                      setErrorMsg('Vui lòng nhập nội dung cần bổ sung.');
                      return;
                    }
                    runTransition('NEED_MORE_INFO');
                  }}
                  className="px-3 py-1.5 rounded border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold cursor-pointer disabled:opacity-50"
                >
                  Yêu cầu bổ sung
                </button>
              </>
            )}
            {canCheck && (
              <button
                type="button"
                disabled={submitting || uploadingUnc}
                onClick={() => runTransition('CHECKED_WAITING_APPROVAL')}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Đang xử lý...' : 'Xác nhận kiểm tra'}
              </button>
            )}
            {canApprove && (
              <button
                type="button"
                disabled={submitting || uploadingUnc}
                onClick={() => runTransition('APPROVED_WAITING_ACCOUNTING')}
                className="px-3 py-1.5 rounded bg-[#002060] hover:bg-blue-900 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Đang xử lý...' : 'Phê duyệt'}
              </button>
            )}
            {canAccept && req.status === 'APPROVED_WAITING_ACCOUNTING' && (
              <button
                type="button"
                disabled={submitting || uploadingUnc}
                onClick={() => runTransition('ACCOUNTING_PROCESSING')}
                className="px-3 py-1.5 rounded border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold cursor-pointer disabled:opacity-50"
              >
                Tiếp nhận chuyển tiền
              </button>
            )}
            {canTransfer && (
              <button
                type="button"
                disabled={submitting || uploadingUnc}
                onClick={() => runTransition('TRANSFERRED_WAITING_CONFIRMATION', { includeTransfer: true })}
                className="px-3 py-1.5 rounded bg-violet-600 hover:bg-violet-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Đang xử lý...' : 'Xác nhận chuyển tiền + UNC'}
              </button>
            )}
            {canConfirmReceipt && (
              <button
                type="button"
                disabled={submitting || uploadingUnc}
                onClick={() => runTransition('COMPLETED', { includeReceipt: true })}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Đang xử lý...' : 'Xác nhận đã nhận tiền'}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>

      {(submitting || uploadingUnc) && (
        <div className="fixed inset-0 z-[100050] bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg px-5 py-4 flex items-center gap-3">
            <span className="w-5 h-5 border-2 border-primary/25 border-t-primary rounded-full animate-spin shrink-0" />
            <div className="text-xs font-bold text-slate-800">
              {uploadingUnc ? 'Đang tải chứng từ UNC lên Cloud...' : 'Đang xử lý và đồng bộ phiếu cấp quỹ...'}
            </div>
          </div>
        </div>
      )}
      {previewUncUrl && (
        <div
          className="fixed inset-0 z-[100060] bg-black/60 flex items-center justify-center p-3"
          onClick={() => setPreviewUncUrl(null)}
        >
          <div
            className="bg-white w-full max-w-4xl h-[85vh] rounded border border-slate-300 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <span className="text-xs font-bold text-[#002060]">Xem chứng từ UNC</span>
              <button
                type="button"
                onClick={() => setPreviewUncUrl(null)}
                className="px-2 py-1 text-xs border border-slate-300 rounded bg-white hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <div className="flex-1 bg-slate-100 overflow-auto flex items-center justify-center p-2">
              {/\.pdf($|\?)/i.test(previewUncUrl) ? (
                <iframe src={previewUncUrl} title="Chứng từ UNC" className="w-full h-full border-0 bg-white" />
              ) : (
                <img src={previewUncUrl} alt="Chứng từ UNC" className="max-w-full max-h-full object-contain" />
              )}
            </div>
          </div>
        </div>
      )}
      </Modal>,
    document.body
  );
};
