import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { PurchaseRequest, PurchaseRequestItem } from '../../types';

export interface PurchaseOrderConfirmationData {
  requestId: string;
  expectedDate?: string;
  supplierNote?: string;
  items: {
    id: string;
    actualVolume: number;
    expectedDate?: string;
  }[];
}

interface ConfirmPurchaseOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  request: PurchaseRequest;
  onConfirm: (data: PurchaseOrderConfirmationData) => Promise<void>;
}

export const ConfirmPurchaseOrderModal: React.FC<ConfirmPurchaseOrderModalProps> = ({
  isOpen,
  onClose,
  request,
  onConfirm
}) => {
  const [expectedDate, setExpectedDate] = useState(() => {
    return request.neededDate || new Date().toISOString().split('T')[0];
  });
  const [supplierNote, setSupplierNote] = useState('');
  const [volumes, setVolumes] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    (request.items || []).forEach(item => {
      init[item.id] = Number(item.quantity || item.planQuantity || 1);
    });
    return init;
  });
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const items = (request.items || []).map(item => ({
        id: item.id,
        actualVolume: volumes[item.id] !== undefined ? volumes[item.id] : Number(item.quantity || 1),
        expectedDate
      }));

      await onConfirm({
        requestId: request.id,
        expectedDate,
        supplierNote: supplierNote.trim(),
        items
      });
      onClose();
    } catch (err: any) {
      alert(err.message || 'Lỗi khi xác nhận khối lượng mua!');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Xác nhận Đặt hàng & Khối lượng thực mua [${request.code}]`}
      size="xl"
      icon="local_shipping"
    >
      <form onSubmit={handleSubmit} className="p-4 space-y-4">
        {/* Banner thông tin đơn yêu cầu */}
        <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-950">
          <div>
            <span className="text-slate-500 font-semibold">Dự án: </span>
            <span className="font-bold">{request.projectName || request.projectCode}</span>
          </div>
          <div>
            <span className="text-slate-500 font-semibold">Người đề xuất: </span>
            <span className="font-bold text-slate-800">{request.creatorName}</span>
          </div>
          <div>
            <span className="text-slate-500 font-semibold">Lãnh đạo duyệt: </span>
            <span className="font-bold text-emerald-800">{request.reviewerName || '-'}</span>
          </div>
        </div>

        {/* Bảng danh sách vật tư và xác nhận khối lượng */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-slate-700">
              Danh sách vật tư đặt mua ({request.items?.length || 0} mục)
            </label>
            <span className="text-[11px] text-slate-500 italic">
              * Khối lượng mua thực tế có thể điều chỉnh theo đơn hàng thực xuất của NCC.
            </span>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-60 custom-scrollbar">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2 px-2.5 text-center w-10">STT</th>
                  <th className="py-2 px-2.5 min-w-[150px]">Tên vật tư / Thiết bị</th>
                  <th className="py-2 px-2.5 text-center w-14">ĐVT</th>
                  <th className="py-2 px-2.5 text-right w-24">KL Kế hoạch</th>
                  <th className="py-2 px-2.5 text-right w-24">KL Đề xuất</th>
                  <th className="py-2 px-2.5 text-right w-32">KL Mua thực tế *</th>
                  <th className="py-2 px-2.5 text-center w-24">So với ĐX</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(request.items || []).map((item, idx) => {
                  const reqQty = Number(item.quantity || 0);
                  const planQty = Number(item.planQuantity || 0);
                  const actualQty = volumes[item.id] !== undefined ? volumes[item.id] : reqQty;
                  const diffFromReq = actualQty - reqQty;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-2 px-2.5 text-center font-mono font-bold text-slate-400">{idx + 1}</td>
                      <td className="py-2 px-2.5 font-medium text-slate-800">{item.name}</td>
                      <td className="py-2 px-2.5 text-center font-semibold text-slate-600">{item.unit || '-'}</td>
                      <td className="py-2 px-2.5 text-right font-mono text-slate-500">
                        {planQty > 0 ? planQty.toLocaleString('vi-VN') : '-'}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-700">
                        {reqQty.toLocaleString('vi-VN')}
                      </td>
                      <td className="py-2 px-2.5 text-right">
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          required
                          value={actualQty}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setVolumes(prev => ({ ...prev, [item.id]: val }));
                          }}
                          className="w-24 px-2 py-1 border border-indigo-300 rounded text-right font-mono font-bold text-indigo-900 bg-indigo-50/30 focus:ring-1 focus:ring-indigo-500 outline-none"
                        />
                      </td>
                      <td className="py-2 px-2.5 text-center">
                        {diffFromReq === 0 ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-500">
                            Khớp ĐX
                          </span>
                        ) : diffFromReq > 0 ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800" title={`Mua nhiều hơn đề xuất +${diffFromReq.toLocaleString('vi-VN')}`}>
                            ▲ +{diffFromReq.toLocaleString('vi-VN')}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 text-sky-800" title={`Mua ít hơn đề xuất ${diffFromReq.toLocaleString('vi-VN')}`}>
                            ▼ {diffFromReq.toLocaleString('vi-VN')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Thông tin tiến độ giao hàng & Nhà cung cấp */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Ngày dự kiến có hàng / Giao đến công trường
            </label>
            <input
              type="date"
              value={expectedDate}
              onChange={(e) => setExpectedDate(e.target.value)}
              className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-1 focus:ring-primary outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Nhà cung cấp / Số HĐ mua / Ghi chú
            </label>
            <input
              type="text"
              placeholder="VD: Cty TNHH Thiết bị ABC - HĐ số 12/2026..."
              value={supplierNote}
              onChange={(e) => setSupplierNote(e.target.value)}
              className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-1 focus:ring-primary outline-none"
            />
          </div>
        </div>

        {/* Footer actions */}
        <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            Hủy bỏ
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            <span>{submitting ? 'Đang cập nhật...' : 'Xác nhận & Cập nhật Tiến độ hàng hóa'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
