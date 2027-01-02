import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../../components/common/Modal';
import { CustomSelect } from '../../components/common/CustomSelect';
import { useRealtimeStore } from '../../services/realtimeStore';
import { api } from '../../services/apiSupabase';
import { pushToUsers } from '../../services/notificationDispatchService';
import { getMissingFields, isNonEmptyString, isPositiveNumber } from '../../utils/formValidation';

interface DirectFundTransferTabProps {
  user: any;
  projects: any[];
  engineers: any[];
  selectedProjectCode: string;
  onBackToExpense?: () => void;
}

export const DirectFundTransferTab: React.FC<DirectFundTransferTabProps> = ({
  user,
  projects,
  engineers,
  selectedProjectCode,
  onBackToExpense,
}) => {
  const expenses = useRealtimeStore((s) => s.expenses);
  const addExpense = useRealtimeStore((s) => (s as any).addExpense);

  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    const handler = () => setIsModalOpen(true);
    window.addEventListener('titsmart-open-direct-fund', handler);
    return () => window.removeEventListener('titsmart-open-direct-fund', handler);
  }, []);
  const [recipientId, setRecipientId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [dateInput, setDateInput] = useState(new Date().toISOString().split('T')[0]);
  const [noteInput, setNoteInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);

  const directTransfers = useMemo(() => {
    return (expenses || [])
      .filter((e: any) => {
        if (selectedProjectCode && selectedProjectCode !== 'all' && e.projectCode !== selectedProjectCode) {
          return false;
        }
        return Number(e.incomeAmount || 0) > 0;
      })
      .sort((a: any, b: any) => String(b.date || b.expenseDate || '').localeCompare(String(a.date || a.expenseDate || '')));
  }, [expenses, selectedProjectCode]);

  const totalTransferred = useMemo(
    () => directTransfers.reduce((sum: number, e: any) => sum + Number(e.incomeAmount || 0), 0),
    [directTransfers]
  );

  const uniqueRecipients = useMemo(
    () => new Set(directTransfers.map((e: any) => e.spenderName).filter(Boolean)).size,
    [directTransfers]
  );

  const handleDirectTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    const numericAmount = Number(String(amountInput).replace(/[^\d]/g, ''));
    const rec = engineers.find((eng: any) => eng.id === recipientId);
    if (!rec || !numericAmount || numericAmount <= 0) return;

    isSubmittingRef.current = true;
    setSubmitting(true);
    try {
      const projObj = projects.find((p: any) => p.code === selectedProjectCode || p.id === selectedProjectCode);
      const resolvedCode = projObj?.code || selectedProjectCode || '';
      const actorName = user?.name || user?.username || 'Giám đốc';

      if (addExpense) {
        await addExpense({
          projectCode: resolvedCode,
          date: dateInput,
          expenseDate: dateInput,
          content: 'Cấp quỹ trực tiếp',
          description: noteInput.trim() || `Cấp quỹ trực tiếp bởi ${actorName}`,
          unit: 'đợt',
          quantity: 1,
          unitPrice: 0,
          amount: 0,
          taxAmount: 0,
          totalAmount: 0,
          incomeAmount: numericAmount,
          spenderName: rec.name,
          notes: `[DIRECT_FUND] Cấp trực tiếp bởi ${actorName}`,
          updatedBy: actorName,
        });
      }

      if (rec.id && rec.id !== user?.id) {
        const msg = `${actorName} đã cấp quỹ trực tiếp ${numericAmount.toLocaleString('vi-VN')} đ cho bạn (${projObj?.name || resolvedCode || 'Dự án'}).`;
        try {
          await api.notifications.create({
            userId: rec.id,
            title: 'Đã nhận cấp quỹ trực tiếp',
            message: msg,
            type: 'info',
            link: `/projects/${resolvedCode || 'all'}/cost-plan?tab=EXPENSE`,
            projectCode: resolvedCode,
          } as any);
          pushToUsers([rec.id], 'Đã nhận cấp quỹ trực tiếp', msg, {
            link: `/projects/${resolvedCode || 'all'}/cost-plan?tab=EXPENSE`,
          });
        } catch {}
      }

      setIsModalOpen(false);
      setRecipientId('');
      setAmountInput('');
      setNoteInput('');
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-none overflow-hidden flex flex-col">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {onBackToExpense && (
            <button
              type="button"
              onClick={onBackToExpense}
              className="px-2.5 py-1 rounded-md border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer transition-colors duration-150"
            >
              ← Sổ chi phí
            </button>
          )}
          <h2 className="text-sm font-bold text-slate-900">Cấp quỹ &amp; Điều chuyển trực tiếp</h2>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200">
        <div className="p-3.5">
          <div className="text-xs font-semibold text-slate-500">Tổng đã cấp quỹ</div>
          <div className="mt-1 text-lg font-bold text-emerald-700 tabular-nums">
            {totalTransferred.toLocaleString('vi-VN')} đ
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs font-semibold text-slate-500">Số lượt cấp quỹ</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {directTransfers.length}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs font-semibold text-slate-500">Nhân sự đã nhận</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {uniqueRecipients}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
              <th className="px-2.5 py-2 w-24">Ngày cấp</th>
              <th className="px-2.5 py-2">Nhân sự nhận</th>
              <th className="px-3 py-2">Nội dung / Ghi chú</th>
              <th className="px-2.5 py-2 text-right">Số tiền cấp (đ)</th>
              <th className="px-2.5 py-2">Người cấp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {directTransfers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                  Chưa có giao dịch cấp quỹ trực tiếp nào.
                </td>
              </tr>
            ) : (
              directTransfers.map((item: any, idx: number) => (
                <tr key={item.id || idx} className="hover:bg-slate-50">
                  <td className="px-2.5 py-1.5 text-slate-600 tabular-nums whitespace-nowrap">
                    {item.date || item.expenseDate || '-'}
                  </td>
                  <td className="px-2.5 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                    {item.spenderName || '-'}
                  </td>
                  <td className="px-3 py-1.5 text-slate-700">
                    {item.description || item.content || '-'}
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                    {Number(item.incomeAmount || 0).toLocaleString('vi-VN')} đ
                  </td>
                  <td className="px-2.5 py-1.5 text-slate-600 whitespace-nowrap">
                    {item.updatedBy || '-'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Direct Fund Modal */}
      {isModalOpen && (
        <Modal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          title="Cấp quỹ trực tiếp"
          size="sm"
        >
          <form onSubmit={handleDirectTransfer} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nhân sự nhận quỹ <span className="text-rose-600">*</span>
              </label>
              <CustomSelect
                value={recipientId}
                onChange={(e) => setRecipientId(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-none text-xs font-semibold text-slate-800 bg-white"
              >
                <option value="">-- Chọn nhân sự --</option>
                {engineers.map((eng: any) => (
                  <option key={eng.id} value={eng.id}>
                    {eng.name} ({eng.title || eng.role || 'Nhân sự'})
                  </option>
                ))}
              </CustomSelect>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Số tiền cấp (đ) <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="VD: 10.000.000"
                className="w-full px-2.5 py-2 border border-slate-300 rounded-none text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Ngày cấp <span className="text-rose-600">*</span>
              </label>
              <input
                type="date"
                required
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-none text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nội dung / Ghi chú
              </label>
              <textarea
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Nhập nội dung cấp quỹ..."
                className="w-full px-2.5 py-2 border border-slate-300 rounded-none text-xs text-slate-800 min-h-16 focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div className="pt-2 space-y-2">
              {(() => {
                const numericAmt = Number(String(amountInput).replace(/[^\d]/g, ''));
                const validation = getMissingFields([
                  { label: 'Dự án', valid: isNonEmptyString(selectedProjectCode) && selectedProjectCode !== 'all' },
                  { label: 'Người nhận quỹ', valid: isNonEmptyString(recipientId) },
                  { label: 'Số tiền > 0', valid: isPositiveNumber(numericAmt) },
                  { label: 'Ngày cấp', valid: isNonEmptyString(dateInput) },
                ]);
                return (
                  <>
                    {!validation.canSubmit && (
                      <div className="text-[11px] text-[#DC2626]">{validation.summaryText}</div>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsModalOpen(false)}
                        className="px-3 py-1.5 rounded-none border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        disabled={!validation.canSubmit || submitting}
                        className="px-4 py-1.5 rounded-none bg-[#002060] hover:bg-blue-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {submitting ? 'Đang xử lý...' : 'Xác nhận cấp quỹ'}
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
