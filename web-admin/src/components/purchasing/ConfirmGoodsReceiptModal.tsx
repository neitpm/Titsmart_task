import React, { useState, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { PurchaseRequest } from '../../types';

export interface GoodsReceiptItemData {
  id: string;
  name: string;
  unit: string;
  orderedQuantity: number;
  receivedQuantity: number;
  specs: string;
  note: string;
}

export interface GoodsReceiptConfirmationData {
  items: GoodsReceiptItemData[];
  receivedDate: string;
  receiverNote: string;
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
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && request) {
      setItems(
        (request.items || []).map((item) => ({
          id: item.id,
          name: item.name,
          unit: item.unit,
          orderedQuantity: Number(item.quantity || 0),
          receivedQuantity: Number(item.quantity || 0),
          specs: '',
          note: '',
        }))
      );
      setReceivedDate(new Date().toISOString().split('T')[0]);
      setReceiverNote('');
    }
  }, [isOpen, request]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onConfirm({
        items,
        receivedDate,
        receiverNote,
      });
      onClose();
    } catch (err) {
      console.error('ConfirmGoodsReceiptModal error:', err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Xác nhận đã nhận hàng & Nhập kho [${request.code}]`}
      maxWidth="4xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 flex flex-wrap gap-4 justify-between">
          <div>
            <span className="text-slate-500">Dự án:</span>{' '}
            <span className="font-bold text-slate-900">{request.projectName || request.projectCode}</span>
          </div>
          <div>
            <span className="text-slate-500">Trạng thái sau xác nhận:</span>{' '}
            <span className="font-bold text-emerald-700">Đã có hàng (Nhập Kho dự án & Kho chung)</span>
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="p-2.5 w-10 text-center">STT</th>
                <th className="p-2.5">Tên vật tư / Thiết bị</th>
                <th className="p-2.5 w-16 text-center">ĐVT</th>
                <th className="p-2.5 w-24 text-center">SL Thực nhận *</th>
                <th className="p-2.5 w-56">Thông số kỹ thuật / Model / Serial</th>
                <th className="p-2.5 w-40">Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item, idx) => (
                <tr key={item.id || idx} className="hover:bg-slate-50/50">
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
                    <input
                      type="text"
                      placeholder="VD: Model, Serial, Hãng SX..."
                      value={item.specs}
                      onChange={(e) => {
                        const val = e.target.value;
                        setItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, specs: val } : it))
                        );
                      }}
                      className="w-full px-2 py-1 border border-slate-300 rounded text-slate-800 focus:outline-none focus:border-teal-500"
                    />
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
            <label className="block text-xs font-bold text-slate-700 mb-1">Ngày nhận hàng thực tế</label>
            <input
              type="date"
              required
              value={receivedDate}
              onChange={(e) => setReceivedDate(e.target.value)}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-teal-500"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Ghi chú nhận hàng chung</label>
            <input
              type="text"
              placeholder="VD: Đã kiểm đếm đủ, nhập kho dự án & kho chung..."
              value={receiverNote}
              onChange={(e) => setReceiverNote(e.target.value)}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-teal-500"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
          >
            Hủy bỏ
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-1.5 rounded-lg bg-primary hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[16px]">inventory_2</span>
            {submitting ? 'Đang nhập kho...' : 'Xác nhận đã nhận hàng & Nhập kho'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
