import React, { useState, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { CustomSelect } from '../common/CustomSelect';
import { StatusTransitionPill } from '../common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
import { PurchaseRequest } from '../../types';
import { canReceivePurchaseItem } from '../../services/purchaseRequestService';
import { useRealtimeStore } from '../../services/realtimeStore';

export interface GoodsReceiptItemData {
  id: string;
  name: string;
  unit: string;
  orderedQuantity: number;
  previouslyReceived?: number;
  remainingQuantity?: number;
  receivedQuantity: number;
  selected: boolean;
  alreadyReceived: boolean;
  specs: string;
  note: string;
}

export interface GoodsReceiptConfirmationData {
  items: GoodsReceiptItemData[];
  receivedDate: string;
  receiverNote: string;
  warehouseMode: 'project_direct' | 'general_then_transfer';
}

interface ConfirmGoodsReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  request: PurchaseRequest;
  onConfirm: (data: GoodsReceiptConfirmationData) => Promise<void>;
}

export const ConfirmGoodsReceiptModal: React.FC<ConfirmGoodsReceiptModalProps> = ({
  isOpen,
  onClose,
  request,
  onConfirm,
}) => {
  const [items, setItems] = useState<GoodsReceiptItemData[]>([]);
  const [receivedDate, setReceivedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [receiverNote, setReceiverNote] = useState<string>('');
  const [warehouseMode, setWarehouseMode] = useState<'project_direct' | 'general_then_transfer'>(
    request?.warehouseMode || 'project_direct'
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && request) {
      setSubmitError(null);
      setWarehouseMode(request.warehouseMode || 'project_direct');
      setItems(
        (request.items || []).map((item: any) => {
          const fallbackQty = Number(item.approvedQuantity || item.requestedQuantity || item.quantity || 0);
          const rawOrdered = Number(item.orderedQuantity ?? 0);
          const ordered = rawOrdered > 0 ? rawOrdered : fallbackQty;
          const prevReceived = Number(item.receivedQuantity ?? 0);
          const rawRemaining = Number(item.remainingQuantity ?? 0);
          const isReceiveStage = ['Đang giao', 'Đang giao hàng', 'Nhận một phần'].includes(item.currentStatus || '') ||
            (!item.currentStatus && ['ORDERED', 'PARTIAL_RECEIVED', 'SHORT_DELIVERY', 'WAREHOUSE_SYNC_ERROR'].includes(request.status));
          const remaining = rawOrdered > 0 || rawRemaining > 0
            ? Math.max(0, rawRemaining > 0 ? rawRemaining : ordered - prevReceived)
            : (isReceiveStage ? Math.max(0, fallbackQty - prevReceived) : 0);
          const canPayReceive = canReceivePurchaseItem(item, request);
          const alreadyReceived = !isReceiveStage || !canPayReceive || remaining <= 0 || ['Đã có hàng', 'Đã nhận đủ', 'Từ chối'].includes(item.currentStatus || '');
          return {
            id: item.id,
            name: item.name,
            unit: item.unit || 'Cái',
            orderedQuantity: ordered,
            previouslyReceived: prevReceived,
            remainingQuantity: remaining,
            receivedQuantity: alreadyReceived ? 0 : remaining,
            selected: !alreadyReceived,
            alreadyReceived,
            currentStatus: item.currentStatus || '',
            specs: '',
            note: '',
          };
        })
      );
      setReceivedDate(new Date().toISOString().split('T')[0]);
      setReceiverNote('');
    }
  }, [isOpen, request]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const selectedItems = items.filter((it) => it.selected && !it.alreadyReceived);
    if (selectedItems.length === 0) {
      setSubmitError('Vui lòng chọn ít nhất 1 dòng vật tư để xác nhận nhận hàng.');
      return;
    }
    for (const it of selectedItems) {
      const qty = Number(it.receivedQuantity || 0);
      const maxQty = Number(it.remainingQuantity ?? it.orderedQuantity ?? 0);
      if (qty <= 0) {
        setSubmitError(`Số lượng nhận của "${it.name}" phải lớn hơn 0.`);
        return;
      }
      if (qty > maxQty) {
        setSubmitError(`Số lượng nhận của "${it.name}" (${qty}) vượt quá số còn chờ nhận (${maxQty}).`);
        return;
      }
    }
    setSubmitting(true);
    try {
      await onConfirm({
        items,
        receivedDate,
        receiverNote,
        warehouseMode,
      });
      onClose();
    } catch (err: any) {
      setSubmitError(err?.message || 'Lỗi khi đồng bộ nhập kho. Phiếu chưa được hoàn tất.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Xác nhận đã nhận hàng & Nhập kho [${request.code}]`}
      size="2xl"
      zIndexClass="z-[10070]"
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/80 text-xs">
            <StatusTransitionPill fromLabel="Đang giao hàng" toLabel="Xác nhận nhập kho" tone="emerald" />
            <span className="font-sans tabular-nums text-[11px] text-slate-600">
              {request.code} · {items.filter(i => i.selected).length}/{items.length} mục nhận
            </span>
          </div>
        )}
        <div className="bg-slate-50 border border-slate-200 rounded px-3 py-2 text-xs text-slate-700 flex flex-wrap gap-4 justify-between items-center">
          <div>
            <span className="text-slate-500">Dự án:</span>{' '}
            <span className="font-bold text-slate-900">
              {useRealtimeStore.getState().projects.find(p => p.code === request.projectCode || p.id === request.projectCode)?.name || request.projectName || request.projectCode}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-500">Mô hình nhập kho:</span>
            <CustomSelect
              value={warehouseMode}
              onChange={(e) => setWarehouseMode(e.target.value as 'project_direct' | 'general_then_transfer')}
              className="w-60 h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800"
            >
              <option value="project_direct">Nhập thẳng kho dự án</option>
              <option value="general_then_transfer">Nhập Kho chung → Chuyển kho dự án</option>
            </CustomSelect>
          </div>
        </div>
        {submitError && (
          <div className="px-3 py-2 rounded border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700">
            {submitError}
          </div>
        )}

        <div className="border border-slate-200 rounded overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
              <tr>
                <th className="px-2 py-2 w-10 text-center">Nhận</th>
                <th className="px-2 py-2 w-10 text-center">STT</th>
                <th className="px-2.5 py-2">Tên vật tư / Thiết bị</th>
                <th className="px-2 py-2 w-14 text-center">ĐVT</th>
                <th className="px-2 py-2 w-24 text-center">SL Nhận *</th>
                <th className="px-2.5 py-2 w-52">Thông số / Model / Serial</th>
                <th className="px-2.5 py-2 w-36">Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item, idx) => (
                <tr key={item.id || idx} className={`hover:bg-slate-50/50 ${!item.selected ? 'opacity-50' : ''}`}>
                  <td className="p-2.5 text-center">
                    {item.alreadyReceived ? (
                      <span className={`text-[11px] font-bold rounded px-1.5 py-0.5 whitespace-nowrap border ${(item as any).currentStatus === 'Đã có hàng' ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-slate-600 bg-slate-100 border-slate-200'}`}>
                        {(item as any).currentStatus === 'Đã có hàng' ? 'Đã nhận' : ((item as any).currentStatus || 'Chưa đặt')}
                      </span>
                    ) : (
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setItems((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? { ...it, selected: checked, receivedQuantity: checked ? it.orderedQuantity : 0 }
                                : it
                            )
                          );
                        }}
                        className="w-4 h-4 accent-primary cursor-pointer"
                      />
                    )}
                  </td>
                  <td className="p-2.5 text-center text-slate-500">{idx + 1}</td>
                  <td className="p-2.5 font-medium text-slate-800">{item.name}</td>
                  <td className="p-2.5 text-center text-slate-600">{item.unit}</td>
                  <td className="p-2.5">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      required
                      value={item.receivedQuantity}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, receivedQuantity: val } : it))
                        );
                      }}
                      className="w-full px-2 py-1 border border-slate-300 rounded text-center font-bold text-slate-800 focus:outline-none focus:border-teal-500"
                    />
                  </td>
                  <td className="p-2.5">
                    <div className="space-y-1">
                      {(item.specs ? item.specs.split(' | ') : ['']).map((sp, spIdx, arr) => (
                        <div key={spIdx} className="flex items-center gap-1">
                          <input
                            type="text"
                            placeholder="VD: Model, Serial, Hãng SX..."
                            value={sp}
                            onChange={(e) => {
                              const next = [...arr];
                              next[spIdx] = e.target.value;
                              const joined = next.join(' | ');
                              setItems((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, specs: joined } : it))
                              );
                            }}
                            className="w-full px-2 py-1 border border-slate-300 rounded text-slate-800 focus:outline-none focus:border-teal-500"
                          />
                          {spIdx === 0 && !item.alreadyReceived ? (
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...arr, ''];
                                setItems((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, specs: next.join(' | ') } : it))
                                );
                              }}
                              title="Thêm ô nhập thông số / serial"
                              className="w-6 h-6 shrink-0 rounded border border-slate-200 bg-white hover:bg-teal-50 text-teal-700 font-bold flex items-center justify-center cursor-pointer"
                            >
                              +
                            </button>
                          ) : spIdx > 0 && !item.alreadyReceived ? (
                            <button
                              type="button"
                              onClick={() => {
                                const next = arr.filter((_, k) => k !== spIdx);
                                setItems((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, specs: next.join(' | ') } : it))
                                );
                              }}
                              title="Xóa ô"
                              className="w-6 h-6 shrink-0 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold flex items-center justify-center cursor-pointer"
                            >
                              -
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className="p-2.5">
                    <input
                      type="text"
                      placeholder="Ghi chú..."
                      value={item.note}
                      onChange={(e) => {
                        const val = e.target.value;
                        setItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, note: val } : it))
                        );
                      }}
                      className="w-full px-2 py-1 border border-slate-300 rounded text-slate-800 focus:outline-none focus:border-teal-500"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày nhận hàng thực tế</label>
            <input
              type="date"
              required
              value={receivedDate}
              onChange={(e) => setReceivedDate(e.target.value)}
              className="w-full h-9 px-3 border border-slate-200 rounded-lg bg-white text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú nhận hàng chung</label>
            <input
              type="text"
              placeholder="VD: Đã kiểm đếm đủ, nhập kho dự án & kho chung..."
              value={receiverNote}
              onChange={(e) => setReceiverNote(e.target.value)}
              className="w-full h-9 px-3 border border-slate-200 rounded-lg bg-white text-[13px] font-medium text-slate-900 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
          >
            Hủy bỏ
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="h-9 px-3.5 rounded-lg bg-primary hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-opacity cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[16px]">inventory_2</span>
            {submitting ? 'Đang nhập kho...' : 'Xác nhận đã nhận hàng & Nhập kho'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
