import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Modal } from '../common/Modal';
import { CustomSelect } from '../common/CustomSelect';
import { BeforeAfterDiffCard, StatusTransitionPill } from '../common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
import { PurchaseRequest } from '../../types';
import { getUserRankLevel, isTechnicalAdminUser } from '../../utils/taskPermission';
import {
  PAYMENT_SELF_APPROVAL_THRESHOLD,
  submitPurchasePaymentRequest,
} from '../../services/purchaseRequestService';
import { api } from '../../services/apiSupabase';
import { uploadAttachment } from '../../utils/fileUploadHelper';

interface PurchasePaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  purchaseRequest: PurchaseRequest;
  defaultAmount?: number;
  documentId?: string;
  itemId?: string;
  itemName?: string;
  currentUser: any;
  zIndexClass?: string;
  onCompleted?: (updatedReq: PurchaseRequest | null, flowType: 'SELF_UNDER_5M' | 'ACCOUNTANT_OVER_5M') => void;
}

export const PurchasePaymentModal: React.FC<PurchasePaymentModalProps> = ({
  isOpen,
  onClose,
  purchaseRequest,
  defaultAmount,
  documentId,
  itemId,
  itemName,
  currentUser,
  zIndexClass = 'z-[10080]',
  onCompleted,
}) => {
  const [pendingRequestsTotal, setPendingRequestsTotal] = useState<number>(0);

  const totalOrderAmt = (purchaseRequest.items || []).reduce(
    (s, it: any) =>
      s + Number(it.totalAmount ?? Number(it.unitPrice || 0) * Number(it.orderedQuantity || it.quantity || 0)),
    0
  );
  const alreadyPaid = Number(purchaseRequest.paidAmount || 0);
  const computedRemaining = Math.max(0, totalOrderAmt - alreadyPaid - pendingRequestsTotal);

  const [amountInput, setAmountInput] = useState<string>(() => {
    const init = defaultAmount !== undefined ? defaultAmount : computedRemaining;
    return init > 0 ? String(Math.round(init)) : '';
  });
  const [paymentMethod, setPaymentMethod] = useState<'bank_transfer' | 'cash'>('bank_transfer');
  const [paymentDate, setPaymentDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [recipientName, setRecipientName] = useState<string>(
    () => purchaseRequest.items?.[0]?.supplierName || 'Nhà cung cấp'
  );
  const [note, setNote] = useState<string>('');
  const [proofUrl, setProofUrl] = useState<string>('');
  const [proofName, setProofName] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [directPayAsBoss, setDirectPayAsBoss] = useState(true);

  const isHighest = useMemo(() => {
    if (!currentUser) return false;
    return (
      String(currentUser.role || '').toLowerCase() === 'admin' ||
      getUserRankLevel(currentUser) === 1 ||
      isTechnicalAdminUser(currentUser)
    );
  }, [currentUser]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setPendingRequestsTotal(0);
    setRecipientName(purchaseRequest.items?.[0]?.supplierName || 'Nhà cung cấp');
    setErrorMsg(null);
    (async () => {
      let pendingSum = 0;
      try {
        const res = await (api as any).paymentRequests?.getAll?.({ pageSize: 500 });
        const rows: any[] = res?.data || [];
        pendingSum = rows
          .filter((pr: any) => {
            const matchOrder =
              (pr.purchaseRequestId && pr.purchaseRequestId === purchaseRequest.id) ||
              (pr.purchaseRequestCode && purchaseRequest.code && pr.purchaseRequestCode === purchaseRequest.code);
            if (!matchOrder) return false;
            return String(pr.status || '').toUpperCase().startsWith('PENDING');
          })
          .reduce((s: number, pr: any) => s + Number(pr.totalAmount || pr.amount || 0), 0);
      } catch {}
      if (cancelled) return;
      setPendingRequestsTotal(pendingSum);
      const effectiveRem = Math.max(0, totalOrderAmt - alreadyPaid - pendingSum);
      const init = defaultAmount !== undefined ? Math.min(defaultAmount, effectiveRem) : effectiveRem;
      setAmountInput(init > 0 ? String(Math.round(init)) : '');
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, defaultAmount, totalOrderAmt, alreadyPaid, purchaseRequest.id, purchaseRequest.code]);

  const parsedAmount = Number(String(amountInput || '').replace(/[^\d]/g, '')) || 0;
  const isUnderThreshold = parsedAmount > 0 && parsedAmount < PAYMENT_SELF_APPROVAL_THRESHOLD;
  const isOverRemaining = parsedAmount > computedRemaining;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isSubmittingRef.current) return;
    if (computedRemaining <= 0) {
      setErrorMsg('Đơn hàng đã thanh toán đủ 100%, không thể tạo thêm thanh toán.');
      return;
    }
    if (parsedAmount <= 0) {
      setErrorMsg('Vui lòng nhập số tiền đề nghị thanh toán hợp lệ (> 0 đ).');
      return;
    }
    if (parsedAmount > computedRemaining) {
      setErrorMsg(
        `Số tiền thanh toán (${parsedAmount.toLocaleString('vi-VN')} đ) không được vượt quá số còn phải trả (${computedRemaining.toLocaleString('vi-VN')} đ).`
      );
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await submitPurchasePaymentRequest({
        purchaseRequest,
        amount: parsedAmount,
        paymentMethod,
        paymentDate,
        recipientName: recipientName.trim() || 'Nhà cung cấp',
        content: itemName ? `Thanh toán [${purchaseRequest.code}] - ${itemName}` : undefined,
        note: note.trim(),
        proofUrl: proofUrl || undefined,
        proofName: proofName || undefined,
        documentId: documentId || purchaseRequest.inputDocumentId,
        itemId,
        itemName,
        actor: currentUser || {},
        items: itemId
          ? (purchaseRequest.items || []).filter((it: any) => it.id === itemId)
          : purchaseRequest.items,
        forceDirectPay: isHighest && directPayAsBoss,
      });
      onCompleted?.(res.purchaseRequest, res.flowType);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi khi tạo yêu cầu thanh toán!');
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Yêu cầu thanh toán [${purchaseRequest.code}]`}
      icon="payments"
      size="md"
      zIndexClass={zIndexClass}
    >
      <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <StatusTransitionPill fromLabel="Chưa thanh toán" toLabel="Xác nhận thanh toán" tone="emerald" />
              <span className="text-[11px] font-sans tabular-nums text-slate-500">{purchaseRequest.code}</span>
            </div>
            <BeforeAfterDiffCard
              title="Đối chiếu thanh toán (Payment Breakdown)"
              beforeLabel="Còn phải trả trước đợt này"
              beforeValue={`${computedRemaining.toLocaleString('vi-VN')} đ`}
              beforeSub={`Đã TT: ${alreadyPaid.toLocaleString('vi-VN')} đ${pendingRequestsTotal > 0 ? ` · Chờ duyệt: ${pendingRequestsTotal.toLocaleString('vi-VN')} đ` : ''}`}
              afterLabel="Đề nghị chi đợt này"
              afterValue={`${Number(parsedAmount || 0).toLocaleString('vi-VN')} đ`}
              afterSub={`Còn lại sau chi: ${Math.max(0, computedRemaining - Number(parsedAmount || 0)).toLocaleString('vi-VN')} đ`}
              tone="blue"
            />
          </div>
        )}
        {itemName && (
          <div className="px-3.5 py-2.5 rounded-lg bg-blue-50/70 border border-blue-200 text-primary font-semibold flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px] shrink-0">inventory_2</span>
            <span className="truncate">Hạng mục: {itemName}</span>
          </div>
        )}
        {/* Tóm tắt giá trị đơn hàng */}
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-3 gap-2 tabular-nums">
          <div>
            <span className="text-[11px] text-slate-500 block">Tổng giá trị đơn</span>
            <span className="font-bold text-slate-800">{totalOrderAmt.toLocaleString('vi-VN')} đ</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Đã thanh toán</span>
            <span className="font-bold text-emerald-700">{alreadyPaid.toLocaleString('vi-VN')} đ</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Còn phải trả</span>
            <span className="font-extrabold text-[#002060]">{computedRemaining.toLocaleString('vi-VN')} đ</span>
          </div>
        </div>

        {/* Số tiền thanh toán + Badge phân luồng ngưỡng 5 triệu */}
        <div>
          <label className="block font-bold text-slate-700 mb-1">Số tiền đề nghị thanh toán (đ) *</label>
          <input
            type="text"
            inputMode="numeric"
            value={parsedAmount > 0 ? parsedAmount.toLocaleString('vi-VN') : ''}
            onChange={(e) => setAmountInput(e.target.value.replace(/[^\d]/g, ''))}
            placeholder="Nhập số tiền..."
            className="w-full h-9 px-3 border border-slate-200 rounded-lg bg-white text-sm font-bold text-slate-900 text-right tabular-nums focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
          />
          {isOverRemaining && (
            <div className="mt-1.5 px-2.5 py-1.5 rounded bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700">
              Số tiền thanh toán không được vượt quá phần còn phải trả ({computedRemaining.toLocaleString('vi-VN')} đ).
            </div>
          )}
          {parsedAmount > 0 && (
            isUnderThreshold ? (
              <div className="mt-2 px-3 py-2 rounded-lg border flex items-center gap-2 font-bold bg-emerald-50 border-emerald-200 text-emerald-800">
                <span className="material-symbols-outlined text-[18px] shrink-0">check_circle</span>
                <span>Dưới 5 triệu — Cho phép tự thanh toán (Không cần Kế toán)</span>
              </div>
            ) : isHighest ? (
              <div className="mt-2 space-y-1.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDirectPayAsBoss(true)}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center gap-2 ${
                      directPayAsBoss
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[17px] shrink-0">bolt</span>
                    <span>Chi thẳng ngay (Quyền Cấp 1)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirectPayAsBoss(false)}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center gap-2 ${
                      !directPayAsBoss
                        ? 'bg-amber-50 border-amber-400 text-amber-900 font-bold'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[17px] shrink-0">account_balance</span>
                    <span>Chuyển Kế toán duyệt chi</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-2 px-3 py-2 rounded-lg border flex items-center gap-2 font-bold bg-amber-50 border-amber-300 text-amber-900">
                <span className="material-symbols-outlined text-[18px] shrink-0">account_balance</span>
                <span>Từ 5 triệu trở lên — Bắt buộc gửi Kế toán duyệt & chi</span>
              </div>
            )
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Hình thức thanh toán</label>
            <CustomSelect
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as 'bank_transfer' | 'cash')}
              className="w-full h-9 px-3 border border-slate-200 rounded-lg bg-white text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
            >
              <option value="bank_transfer">Chuyển khoản</option>
              <option value="cash">Tiền mặt</option>
            </CustomSelect>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Ngày thanh toán</label>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full h-9 px-3 border border-slate-200 rounded-lg bg-white text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>

        <div>
          <label className="block font-bold text-slate-700 mb-1">Nhà cung cấp / Người nhận tiền</label>
          <input
            type="text"
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            placeholder="Tên NCC hoặc người nhận..."
            className="w-full h-9 px-3 border border-slate-200 rounded-lg bg-white text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-700 mb-1">Ghi chú / Nội dung chi</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="VD: Thanh toán đợt 1 theo PO..."
            className="w-full h-9 px-3 border border-slate-200 rounded-lg bg-white text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
          />
        </div>

        {/* Đính kèm chứng từ / UNC */}
        <div>
          <label className="block font-bold text-slate-700 mb-1">Chứng từ / UNC (tùy chọn)</label>
          <div className="flex items-center gap-2">
            <label className="flex-1 flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded-lg bg-white hover:bg-blue-50/40 cursor-pointer">
              <span className="material-symbols-outlined text-[16px] text-primary">upload_file</span>
              <span className="truncate text-slate-700 font-medium">
                {uploading ? 'Đang tải lên...' : proofName || 'Chọn ảnh UNC / hóa đơn...'}
              </span>
              <input
                type="file"
                className="hidden"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setUploading(true);
                  try {
                    const res = await uploadAttachment(file, 'payment-proofs');
                    setProofUrl(res.url);
                    setProofName(file.name);
                  } catch (err: any) {
                    setErrorMsg(err?.message || 'Lỗi tải file chứng từ');
                  } finally {
                    setUploading(false);
                    e.target.value = '';
                  }
                }}
              />
            </label>
            {proofUrl && (
              <button
                type="button"
                onClick={() => {
                  setProofUrl('');
                  setProofName('');
                }}
                className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                title="Xóa file"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
            {errorMsg}
          </div>
        )}

        <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Để sau
          </button>
          <button
            type="submit"
            disabled={submitting || uploading || computedRemaining <= 0 || parsedAmount <= 0 || isOverRemaining}
            className={`h-9 px-3.5 rounded-lg text-xs text-white font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 ${
              isUnderThreshold || (isHighest && directPayAsBoss)
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">
              {isUnderThreshold || (isHighest && directPayAsBoss) ? 'check_circle' : 'send'}
            </span>
            <span>
              {submitting
                ? 'Đang xử lý...'
                : isUnderThreshold
                ? 'Xác nhận Tự thanh toán'
                : isHighest && directPayAsBoss
                ? 'Xác nhận chi thẳng'
                : 'Gửi Kế toán duyệt chi'}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
