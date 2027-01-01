import React, { useEffect, useMemo, useState } from 'react';
import { Modal } from '../common/Modal';
import { CustomSelect } from '../common/CustomSelect';
import { useAuthStore, isCompanyAdmin, isDirector } from '../../services/authStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { useUIStore } from '../../services/uiStore';
import { fetchCompanyAppSettingsFromCloud } from '../../services/appSettingsService';
import {
  COMPANY_PAYMENT_THRESHOLD,
  FundPaymentFlowType,
  FundRequest,
  createFundRequestRpc,
} from '../../services/fundRequestService';
import { uploadAttachment } from '../../utils/fileUploadHelper';
import { numberToVietnameseWords } from '../../utils/currencyToWords';
import { getUserRankLevel, isTechnicalAdminUser } from '../../utils/taskPermission';
import { pushToUsers } from '../../services/notificationDispatchService';

interface CompanyPaymentRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultSourceType?: 'PAYROLL' | 'OFFICE';
  defaultAmount?: number;
  defaultPurpose?: string;
  defaultSourceRef?: string;
  defaultType?: string;
  defaultNeededDate?: string;
  payrollItemIds?: string[];
  onCreated?: (created: FundRequest) => Promise<void> | void;
}

const formatNumericInput = (val: string | number): string => {
  const digits = String(val ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseNumericInput = (val: string | number): number => {
  const digits = String(val ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

export const CompanyPaymentRequestModal: React.FC<CompanyPaymentRequestModalProps> = ({
  isOpen,
  onClose,
  defaultSourceType = 'OFFICE',
  defaultAmount = 0,
  defaultPurpose = '',
  defaultSourceRef = '',
  defaultType,
  defaultNeededDate,
  payrollItemIds = [],
  onCreated,
}) => {
  const user = useAuthStore((s) => s.user);
  const engineers = useRealtimeStore((s) => s.engineers || []);
  const fetchAccounting = useRealtimeStore((s) => s.fetchAccounting);

  const defaultAccountantIdFromStore = useUIStore((s) => s.defaultAccountantId);
  const allowDirectFundApproval = useUIStore((s) => s.allowDirectFundApproval);

  const [sourceType, setSourceType] = useState<'PAYROLL' | 'OFFICE'>(defaultSourceType);
  const [paymentType, setPaymentType] = useState<string>(
    defaultType || (defaultSourceType === 'PAYROLL' ? 'Chi trả lương' : 'Chi phí văn phòng')
  );
  const [amountInput, setAmountInput] = useState<string>(
    defaultAmount > 0 ? formatNumericInput(defaultAmount) : ''
  );
  const [purpose, setPurpose] = useState<string>(defaultPurpose);
  const [neededDate, setNeededDate] = useState<string>(
    defaultNeededDate || new Date().toISOString().split('T')[0]
  );
  const [note, setNote] = useState<string>('');
  const [paymentFlowType, setPaymentFlowType] = useState<FundPaymentFlowType>(
    defaultAmount >= COMPANY_PAYMENT_THRESHOLD ? 'ACCOUNTANT_TRANSFER' : 'SELF_PAID'
  );

  const [checkerId, setCheckerId] = useState<string>('');
  const [reviewerId, setReviewerId] = useState<string>('');
  const [accountantId, setAccountantId] = useState<string>(defaultAccountantIdFromStore || '');

  const [uploadedDocs, setUploadedDocs] = useState<{ name: string; url: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeEngineers = useMemo(
    () =>
      engineers.filter(
        (e) =>
          !isTechnicalAdminUser(e) &&
          !e.isLocked &&
          !(e as any).is_locked &&
          String(e.name || '').trim()
      ),
    [engineers]
  );

  const checkerOptions = useMemo(
    () =>
      activeEngineers.filter((e) => {
        if (String(e.id) === String(user?.id)) return false;
        const perms = Array.isArray(e.permissions) ? e.permissions : [];
        return (
          perms.includes('CHECK_FUND_REQUEST') ||
          perms.includes('APPROVE_FUND_REQUEST') ||
          getUserRankLevel(e) <= 2
        );
      }),
    [activeEngineers, user?.id]
  );

  const approverOptions = useMemo(
    () =>
      activeEngineers.filter((e) => {
        const perms = Array.isArray(e.permissions) ? e.permissions : [];
        return (
          isDirector(e as any) ||
          isCompanyAdmin(e as any) ||
          getUserRankLevel(e) === 1 ||
          perms.includes('APPROVE_FUND_REQUEST')
        );
      }),
    [activeEngineers]
  );

  const accountantOptions = useMemo(() => {
    const withPerm = activeEngineers.filter((e) => {
      const perms = Array.isArray(e.permissions) ? e.permissions : [];
      return perms.includes('PROCESS_FUND_TRANSFER');
    });
    if (withPerm.length > 0) return withPerm;
    return activeEngineers.filter((e) => {
      const txt = `${e.departmentName || ''} ${e.title || ''} ${e.role || ''}`.toLowerCase();
      return txt.includes('kế toán') || txt.includes('thủ quỹ') || getUserRankLevel(e) === 1;
    });
  }, [activeEngineers]);

  // Đồng bộ giá trị mặc định mỗi lần mở modal
  useEffect(() => {
    if (!isOpen) return;
    setSourceType(defaultSourceType);
    setPaymentType(
      defaultType || (defaultSourceType === 'PAYROLL' ? 'Chi trả lương' : 'Chi phí văn phòng')
    );
    setAmountInput(defaultAmount > 0 ? formatNumericInput(defaultAmount) : '');
    setPurpose(defaultPurpose || '');
    setNeededDate(defaultNeededDate || new Date().toISOString().split('T')[0]);
    setNote('');
    setUploadedDocs([]);
    setErrorMsg(null);
    setPaymentFlowType(
      defaultAmount >= COMPANY_PAYMENT_THRESHOLD ? 'ACCOUNTANT_TRANSFER' : 'SELF_PAID'
    );

    fetchCompanyAppSettingsFromCloud()
      .then((cfg) => {
        if (!cfg) return;
        if (!allowDirectFundApproval && cfg.defaultCheckerId) {
          setCheckerId((prev) => prev || cfg.defaultCheckerId || '');
        }
        if (cfg.defaultApproverId) {
          setReviewerId((prev) => prev || cfg.defaultApproverId || '');
        } else if (approverOptions[0]?.id) {
          setReviewerId((prev) => prev || approverOptions[0].id);
        }
        if (cfg.defaultAccountantId) {
          setAccountantId((prev) => prev || cfg.defaultAccountantId || '');
        } else if (accountantOptions[0]?.id) {
          setAccountantId((prev) => prev || accountantOptions[0].id);
        }
      })
      .catch(() => {
        if (approverOptions[0]?.id) setReviewerId((prev) => prev || approverOptions[0].id);
        if (accountantOptions[0]?.id) setAccountantId((prev) => prev || accountantOptions[0].id);
      });
  }, [isOpen, defaultSourceType, defaultAmount, defaultPurpose, defaultType, defaultNeededDate]);

  useEffect(() => {
    if (!isOpen) return;
    if (!reviewerId && approverOptions[0]?.id) setReviewerId(approverOptions[0].id);
    if (!accountantId && (defaultAccountantIdFromStore || accountantOptions[0]?.id)) {
      setAccountantId(defaultAccountantIdFromStore || accountantOptions[0]?.id || '');
    }
  }, [isOpen, approverOptions, accountantOptions, defaultAccountantIdFromStore]);

  const numericAmount = parseNumericInput(amountInput);
  const isOverOrEqualThreshold = numericAmount >= COMPANY_PAYMENT_THRESHOLD;

  // Khi số tiền >= 5.000.000 đ -> tự động khóa & ép về luồng Kế toán chuyển khoản
  useEffect(() => {
    if (isOverOrEqualThreshold && paymentFlowType === 'SELF_PAID') {
      setPaymentFlowType('ACCOUNTANT_TRANSFER');
    }
  }, [isOverOrEqualThreshold, paymentFlowType]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setUploading(true);
    setErrorMsg(null);
    try {
      const results = await Promise.all(
        files.map(async (file) => {
          const res = await uploadAttachment(file, 'unc');
          return res?.url ? { name: file.name, url: res.url } : null;
        })
      );
      const valid = results.filter((r): r is { name: string; url: string } => r !== null);
      if (valid.length > 0) {
        setUploadedDocs((prev) => [...prev, ...valid]);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi tải lên tệp chứng từ');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (numericAmount <= 0) {
      setErrorMsg('Vui lòng nhập số tiền đề nghị lớn hơn 0.');
      return;
    }
    if (!purpose.trim()) {
      setErrorMsg('Vui lòng nhập nội dung / diễn giải thanh toán.');
      return;
    }

    const effectiveFlow: FundPaymentFlowType = isOverOrEqualThreshold
      ? 'ACCOUNTANT_TRANSFER'
      : paymentFlowType;

    if (effectiveFlow === 'ACCOUNTANT_TRANSFER' && !reviewerId) {
      setErrorMsg('Vui lòng chọn Lãnh đạo phê duyệt chi tiền.');
      return;
    }

    const checkerObj = activeEngineers.find((eng) => eng.id === checkerId);
    const reviewerObj = activeEngineers.find((eng) => eng.id === reviewerId);
    const accountantObj = activeEngineers.find((eng) => eng.id === accountantId);
    const docUrlJoined = uploadedDocs.map((d) => d.url).join(',');

    setSubmitting(true);
    try {
      const created = await createFundRequestRpc({
        projectCode: sourceType === 'OFFICE' ? 'OFFICE' : 'COMPANY',
        projectName:
          sourceType === 'PAYROLL' ? 'Bảng lương Công ty' : 'Chi phí Văn phòng',
        amount: numericAmount,
        type: paymentType,
        purpose: purpose.trim(),
        neededDate,
        checkerId: effectiveFlow === 'ACCOUNTANT_TRANSFER' ? checkerId || undefined : undefined,
        checkerName: effectiveFlow === 'ACCOUNTANT_TRANSFER' ? checkerObj?.name : undefined,
        checkerTitle:
          effectiveFlow === 'ACCOUNTANT_TRANSFER'
            ? checkerObj?.title || checkerObj?.role
            : undefined,
        reviewerId: effectiveFlow === 'ACCOUNTANT_TRANSFER' ? reviewerId || undefined : undefined,
        reviewerName: effectiveFlow === 'ACCOUNTANT_TRANSFER' ? reviewerObj?.name : undefined,
        reviewerTitle:
          effectiveFlow === 'ACCOUNTANT_TRANSFER'
            ? reviewerObj?.title || reviewerObj?.role
            : undefined,
        accountantId:
          effectiveFlow === 'ACCOUNTANT_TRANSFER' ? accountantId || undefined : undefined,
        accountantName:
          effectiveFlow === 'ACCOUNTANT_TRANSFER' ? accountantObj?.name : undefined,
        note: note.trim() || undefined,
        sourceType,
        sourceRef: defaultSourceRef || undefined,
        paymentFlowType: effectiveFlow,
        payrollItemIds: sourceType === 'PAYROLL' ? payrollItemIds : [],
        transferDocUrl: docUrlJoined || undefined,
      });

      if (effectiveFlow === 'ACCOUNTANT_TRANSFER') {
        const notifyTarget = checkerId || reviewerId;
        if (notifyTarget) {
          void pushToUsers(
            [notifyTarget],
            sourceType === 'PAYROLL'
              ? 'Yêu cầu thanh toán lương mới'
              : 'Yêu cầu thanh toán chi phí văn phòng',
            `${user?.name || user?.username || 'Nhân sự'} đề nghị ${numericAmount.toLocaleString('vi-VN')} đ — ${purpose.trim()}`,
            {
              url: sourceType === 'PAYROLL' ? '#/attendance?tab=payroll' : '#/office-costs?tab=requests',
              type: 'fund_request',
              id: created.id,
            }
          ).catch(() => {});
        }
      }

      await fetchAccounting(true).catch(() => {});
      await onCreated?.(created);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Không thể tạo yêu cầu thanh toán.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        sourceType === 'PAYROLL'
          ? 'Tạo Yêu cầu Thanh toán Lương'
          : 'Tạo Yêu cầu Thanh toán Chi phí Văn phòng'
      }
      icon="payments"
      size="lg"
    >
      <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs text-[#18181B]">
        {/* Loại nguồn & Phân loại chi */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-[#18181B] mb-1">Nguồn chi ngoài dự án</label>
            <CustomSelect
              variant="admin"
              value={sourceType}
              onChange={(e) => {
                const next = e.target.value as 'PAYROLL' | 'OFFICE';
                setSourceType(next);
                setPaymentType(next === 'PAYROLL' ? 'Chi trả lương' : 'Chi phí văn phòng');
              }}
              className="w-full h-9 text-xs font-semibold"
            >
              <option value="OFFICE">Chi phí Văn phòng / Vận hành</option>
              <option value="PAYROLL">Chi trả Bảng lương tháng</option>
            </CustomSelect>
          </div>

          <div>
            <label className="block font-bold text-[#18181B] mb-1">Khoản mục chi</label>
            <CustomSelect
              variant="admin"
              value={paymentType}
              onChange={(e) => setPaymentType(e.target.value)}
              className="w-full h-9 text-xs font-semibold"
            >
              {sourceType === 'PAYROLL' ? (
                <>
                  <option value="Chi trả lương">Chi trả lương tháng</option>
                  <option value="Thưởng / Phụ cấp">Thưởng / Phụ cấp</option>
                  <option value="Tạm ứng lương">Tạm ứng lương</option>
                </>
              ) : (
                <>
                  <option value="Chi phí văn phòng">Chi phí văn phòng</option>
                  <option value="Dịch vụ phần mềm / Cloud">Dịch vụ phần mềm / Cloud</option>
                  <option value="Điện / Nước / Internet">Điện / Nước / Internet</option>
                  <option value="Văn phòng phẩm / Thiết bị">Văn phòng phẩm / Thiết bị</option>
                  <option value="Tiếp khách / Công tác">Tiếp khách / Công tác</option>
                </>
              )}
            </CustomSelect>
          </div>
        </div>

        {/* Số tiền & Ngày cần chi */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-[#18181B] mb-1">
              Số tiền thanh toán (đ) <span className="text-[#932616]">*</span>
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={amountInput}
              onChange={(e) => setAmountInput(formatNumericInput(e.target.value))}
              placeholder="VD: 650.000 hoặc 6.000.000"
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md bg-white font-sans tabular-nums font-bold text-[#18181B] focus:outline-none focus:border-[#932616]"
            />
            {numericAmount > 0 && (
              <div className="mt-1 text-[11px] text-[#52525B] truncate">
                {numberToVietnameseWords(numericAmount)}
              </div>
            )}
          </div>

          <div>
            <label className="block font-bold text-[#18181B] mb-1">Ngày thanh toán / Hạn cần</label>
            <input
              type="date"
              value={neededDate}
              onChange={(e) => setNeededDate(e.target.value)}
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md bg-white text-[#18181B] focus:outline-none focus:border-[#932616]"
            />
          </div>
        </div>

        {/* Phân luồng ngưỡng 5.000.000 đ */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <label className="font-bold text-[#18181B]">
              Phân luồng thanh toán (Ngưỡng 5.000.000 đ)
            </label>
            <span className="font-sans tabular-nums text-[11px] text-[#52525B]">
              {isOverOrEqualThreshold ? '>= 5.000.000 đ' : '< 5.000.000 đ'}
            </span>
          </div>

          {isOverOrEqualThreshold && (
            <div className="px-3 py-2 rounded-md border border-[#D4D4D8] border-l-2 border-l-[#B45309] bg-white text-xs font-semibold text-[#B45309] flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px] shrink-0">warning</span>
              <span>Khoản từ 5.000.000 đ trở lên bắt buộc qua Kế toán xử lý &amp; Upload UNC</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={isOverOrEqualThreshold}
              onClick={() => {
                if (!isOverOrEqualThreshold) setPaymentFlowType('SELF_PAID');
              }}
              data-flow-option="SELF_PAID"
              className={`p-2.5 rounded-md border text-left transition-colors ${
                isOverOrEqualThreshold
                  ? 'border-[#E4E4E7] bg-[#F9FAFB] text-[#52525B] opacity-55 cursor-not-allowed'
                  : paymentFlowType === 'SELF_PAID'
                  ? 'border-[#932616] bg-white ring-1 ring-[#932616] cursor-pointer'
                  : 'border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] cursor-pointer'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#18181B]">Thanh toán tự chi</span>
                <span className="text-[11px] font-sans tabular-nums text-[#52525B]">
                  &lt; 5tr
                </span>
              </div>
              <p className="text-[11px] text-[#52525B] mt-0.5">
                Người đề xuất tự chi trước, đính kèm biên lai và ghi nhận ngay vào sổ chi phí.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setPaymentFlowType('ACCOUNTANT_TRANSFER')}
              data-flow-option="ACCOUNTANT_TRANSFER"
              className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                paymentFlowType === 'ACCOUNTANT_TRANSFER'
                  ? 'border-[#932616] bg-white ring-1 ring-[#932616]'
                  : 'border-[#D4D4D8] bg-white hover:bg-[#F9FAFB]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#18181B]">Gửi Kế toán chuyển khoản</span>
                <span className="text-[11px] font-sans tabular-nums font-semibold text-[#932616]">
                  Duyệt &amp; UNC
                </span>
              </div>
              <p className="text-[11px] text-[#52525B] mt-0.5">
                Đi theo quy trình Lãnh đạo duyệt chi → Kế toán chuyển tiền &amp; tải chứng từ UNC.
              </p>
            </button>
          </div>
        </div>

        {/* Nội dung & Ghi chú */}
        <div>
          <label className="block font-bold text-[#18181B] mb-1">
            Nội dung thanh toán <span className="text-[#932616]">*</span>
          </label>
          <input
            type="text"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder={
              sourceType === 'PAYROLL'
                ? 'VD: Chi trả lương Tháng 12/2026...'
                : 'VD: Thanh toán hóa đơn Supabase / Internet tháng 12...'
            }
            className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md bg-white text-[#18181B] focus:outline-none focus:border-[#932616]"
          />
        </div>

        {/* Tuyến duyệt khi gửi Kế toán chuyển khoản */}
        {paymentFlowType === 'ACCOUNTANT_TRANSFER' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-md border border-[#D4D4D8] bg-[#F9FAFB]">
            <div>
              <label className="block font-bold text-[#52525B] mb-1">Người kiểm tra (tùy chọn)</label>
              <CustomSelect
                variant="admin"
                value={checkerId}
                onChange={(e) => setCheckerId(e.target.value)}
                className="w-full h-9 text-xs"
              >
                <option value="">-- Bỏ qua bước kiểm tra --</option>
                {checkerOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.title || c.role || 'QL'})
                  </option>
                ))}
              </CustomSelect>
            </div>

            <div>
              <label className="block font-bold text-[#18181B] mb-1">
                Lãnh đạo duyệt <span className="text-[#932616]">*</span>
              </label>
              <CustomSelect
                variant="admin"
                value={reviewerId}
                onChange={(e) => setReviewerId(e.target.value)}
                className="w-full h-9 text-xs font-semibold"
              >
                <option value="">-- Chọn người duyệt --</option>
                {approverOptions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.title || a.role || 'Giám đốc'})
                  </option>
                ))}
              </CustomSelect>
            </div>

            <div>
              <label className="block font-bold text-[#18181B] mb-1">Kế toán chuyển khoản</label>
              <CustomSelect
                variant="admin"
                value={accountantId}
                onChange={(e) => setAccountantId(e.target.value)}
                className="w-full h-9 text-xs"
              >
                <option value="">-- Chọn khi duyệt --</option>
                {accountantOptions.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.title || acc.role || 'Kế toán'})
                  </option>
                ))}
              </CustomSelect>
            </div>
          </div>
        )}

        {/* Đính kèm hóa đơn / biên lai */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="font-bold text-[#18181B]">
              {paymentFlowType === 'SELF_PAID'
                ? 'Đính kèm ảnh hóa đơn / biên lai đã tự chi'
                : 'Hồ sơ / Bảng kê đính kèm (nếu có)'}
            </label>
            <label className="h-8 px-2.5 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#18181B] inline-flex items-center gap-1 cursor-pointer">
              <span className="material-symbols-outlined text-[15px]">upload_file</span>
              <span>{uploading ? 'Đang tải...' : 'Tải lên ảnh / PDF'}</span>
              <input
                type="file"
                multiple
                accept="image/*,.pdf"
                disabled={uploading || submitting}
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
          {uploadedDocs.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {uploadedDocs.map((d, idx) => (
                <div
                  key={`${d.url}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-[#D4D4D8] bg-white text-[11px]"
                >
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#2D4A6E] hover:underline truncate max-w-[180px]"
                  >
                    {d.name}
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      setUploadedDocs((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-[#52525B] hover:text-[#932616] cursor-pointer font-bold"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block font-bold text-[#52525B] mb-1">Ghi chú thêm</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Thông tin tài khoản nhận, kỳ thanh toán hoặc ghi chú cho kế toán..."
            className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md bg-white text-[#18181B] focus:outline-none focus:border-[#932616]"
          />
        </div>

        {errorMsg && (
          <div className="px-3 py-2 rounded-md border border-[#FECACA] bg-white text-xs font-semibold text-[#991B1B]">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E4E4E7]">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#18181B] cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting || uploading}
            className="h-9 px-4 bg-[#932616] hover:bg-[#781D10] text-white rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[16px]">
              {paymentFlowType === 'SELF_PAID' ? 'check_circle' : 'send'}
            </span>
            <span>
              {submitting
                ? 'Đang lưu...'
                : paymentFlowType === 'SELF_PAID'
                ? 'Lưu & Ghi nhận tự chi'
                : 'Gửi yêu cầu thanh toán'}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
