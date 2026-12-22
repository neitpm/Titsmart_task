import React, { useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../common/Modal';
import { CustomSelect } from '../common/CustomSelect';
import { PurchaseRequest, PurchaseRequestItem } from '../../types';
import { uploadAttachment } from '../../utils/fileUploadHelper';
import { useRealtimeStore } from '../../services/realtimeStore';

export interface PurchaseOrderConfirmationData {
  requestId: string;
  expectedDate?: string;
  supplierNote?: string;
  items: {
    id: string;
    name?: string;
    selected?: boolean;
    actualVolume: number;
    expectedDate?: string;
    supplierNote?: string;
    docType?: string;
    attachmentUrl?: string;
    attachmentName?: string;
    unitPrice?: number;
    preVatAmount?: number;
    vatRate?: number;
    vatAmount?: number;
    totalAmount?: number;
    paidAmount?: number;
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
  const defaultExpectedDate = request.neededDate || new Date().toISOString().split('T')[0];
  const [itemExpectedDates, setItemExpectedDates] = useState<Record<string, string>>({});
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});
  const [itemUnitPrices, setItemUnitPrices] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    (request.items || []).forEach((it: any) => {
      if (Number(it.unitPrice || 0) > 0) init[it.id] = String(Math.round(Number(it.unitPrice)));
    });
    return init;
  });
  const [itemVatRates, setItemVatRates] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    (request.items || []).forEach((it: any) => {
      init[it.id] = it.vatRate !== undefined ? Number(it.vatRate) : 0;
    });
    return init;
  });
  const [itemTotalAmounts, setItemTotalAmounts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    (request.items || []).forEach((it: any) => {
      if (Number(it.totalAmount || 0) > 0) init[it.id] = String(Math.round(Number(it.totalAmount)));
    });
    return init;
  });
  const [itemPaidAmounts, setItemPaidAmounts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    (request.items || []).forEach((it: any) => {
      if (Number(it.paidAmount || 0) > 0) init[it.id] = String(Math.round(Number(it.paidAmount)));
    });
    return init;
  });
  const [openDocTypeRowId, setOpenDocTypeRowId] = useState<string | null>(null);
  const [docTypeMenuPos, setDocTypeMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [itemDocs, setItemDocs] = useState<Record<string, { docType: string; attachmentUrl: string; attachmentName: string }>>(() => {
    const init: Record<string, { docType: string; attachmentUrl: string; attachmentName: string }> = {};
    (request.items || []).forEach((it: any) => {
      if (it.docType || it.attachmentUrl || it.attachmentName) {
        init[it.id] = {
          docType: it.docType || 'Đơn đặt hàng (PO)',
          attachmentUrl: it.attachmentUrl || '',
          attachmentName: it.attachmentName || (it.attachmentUrl ? 'Tệp đính kèm' : ''),
        };
      }
    });
    return init;
  });
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    (request.items || []).forEach(it => {
      const st = (it as any).currentStatus || '';
      const canOrder = st === 'Đang đặt hàng' || (!st && request.status === 'APPROVED');
      init[it.id] = canOrder;
    });
    return init;
  });
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [volumes, setVolumes] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    (request.items || []).forEach(item => {
      init[item.id] = Number(item.quantity || item.planQuantity || 1);
    });
    return init;
  });
  const [submitting, setSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);

  const parseDigits = (val?: string | number) => {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    const cleaned = String(val || '').replace(/[^\d]/g, '');
    return cleaned ? Number(cleaned) : 0;
  };

  const formatThousands = (val?: string | number) => {
    const n = parseDigits(val);
    return n > 0 ? Math.round(n).toLocaleString('vi-VN') : '';
  };

  const recalcForward = (itemId: string, qty: number, unitPrice: number, vatRate: number) => {
    const preVat = Math.round(qty * unitPrice);
    const vatAmt = Math.round((preVat * vatRate) / 100);
    const total = preVat + vatAmt;
    setItemTotalAmounts((prev) => ({ ...prev, [itemId]: total > 0 ? String(total) : '' }));
  };

  const summaryTotals = useMemo(() => {
    let sumPreVat = 0;
    let sumVat = 0;
    let sumTotal = 0;
    let sumPaid = 0;
    (request.items || []).forEach((item) => {
      const st = (item as any).currentStatus || '';
      const canOrder = st === 'Đang đặt hàng' || (!st && request.status === 'APPROVED');
      if (!canOrder || selectedMap[item.id] === false) return;
      const qty = volumes[item.id] !== undefined ? volumes[item.id] : Number(item.quantity || 1);
      const unitPrice = parseDigits(itemUnitPrices[item.id]);
      const vatRate = itemVatRates[item.id] ?? 0;
      const preVat = Math.round(qty * unitPrice);
      const totalAmt = parseDigits(itemTotalAmounts[item.id]) || Math.round(preVat * (1 + vatRate / 100));
      const vatAmt = totalAmt > preVat ? totalAmt - preVat : Math.round((preVat * vatRate) / 100);
      const paidAmt = parseDigits(itemPaidAmounts[item.id]);
      sumPreVat += preVat;
      sumVat += vatAmt;
      sumTotal += totalAmt;
      sumPaid += paidAmt;
    });
    return { sumPreVat, sumVat, sumTotal, sumPaid };
  }, [request.items, request.status, selectedMap, volumes, itemUnitPrices, itemVatRates, itemTotalAmounts, itemPaidAmounts]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    const selectedItems = (request.items || []).filter((item) => {
      const st = (item as any).currentStatus || '';
      const canOrder = st === 'Đang đặt hàng' || (!st && request.status === 'APPROVED');
      return canOrder && selectedMap[item.id] !== false;
    });
    if (selectedItems.some((it) => (volumes[it.id] !== undefined ? volumes[it.id] : Number(it.quantity || 1)) <= 0)) {
      alert('Khối lượng mua (KL Mua) của các mục được chọn phải lớn hơn 0.');
      return;
    }
    const missingPriceItems = selectedItems.filter((it) => parseDigits(itemTotalAmounts[it.id]) <= 0);
    if (missingPriceItems.length > 0) {
      const ok = window.confirm(
        `Có ${missingPriceItems.length} mục vật tư được chọn chưa nhập Tổng tiền (> 0). Bạn vẫn muốn xác nhận đặt hàng?`
      );
      if (!ok) return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    try {
      const items = (request.items || []).map(item => {
        const doc = itemDocs[item.id];
        const qty = volumes[item.id] !== undefined ? volumes[item.id] : Number(item.quantity || 1);
        const unitPrice = parseDigits(itemUnitPrices[item.id]);
        const vatRate = itemVatRates[item.id] ?? 0;
        const preVatAmount = Math.round(qty * unitPrice);
        const totalAmount = parseDigits(itemTotalAmounts[item.id]) || Math.round(preVatAmount * (1 + vatRate / 100));
        const vatAmount = totalAmount >= preVatAmount ? totalAmount - preVatAmount : Math.round((preVatAmount * vatRate) / 100);
        const paidAmount = parseDigits(itemPaidAmounts[item.id]);
        return {
          id: item.id,
          name: item.name,
          selected: selectedMap[item.id] !== false,
          actualVolume: qty,
          expectedDate: itemExpectedDates[item.id] || defaultExpectedDate,
          supplierNote: (itemNotes[item.id] || '').trim() || undefined,
          docType: doc?.attachmentUrl ? (doc.docType || 'Đơn đặt hàng (PO)') : undefined,
          attachmentUrl: doc?.attachmentUrl || undefined,
          attachmentName: doc?.attachmentName || undefined,
          unitPrice,
          preVatAmount,
          vatRate,
          vatAmount,
          totalAmount,
          paidAmount,
        };
      });

      await onConfirm({
        requestId: request.id,
        expectedDate: defaultExpectedDate,
        items
      });
      onClose();
    } catch (err: any) {
      alert(err.message || 'Lỗi khi xác nhận khối lượng mua!');
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Xác nhận Đặt hàng & Khối lượng thực mua [${request.code}]`}
      size="2xl"
      icon="local_shipping"
      zIndexClass="z-[10040]"
    >
      <form onSubmit={handleSubmit} className="p-3 space-y-2.5">
        {/* Banner thông tin đơn yêu cầu */}
        <div className="px-2.5 py-1.5 bg-indigo-50/70 border border-indigo-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px] text-indigo-950">
          <div>
            <span className="text-slate-500 font-semibold">Dự án: </span>
            <span className="font-bold">
              {useRealtimeStore.getState().projects.find(p => p.code === request.projectCode || p.id === request.projectCode)?.name || request.projectName || request.projectCode}
            </span>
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
                  <th className="py-2 px-1.5 text-center w-8">Chọn</th>
                  <th className="py-2 px-1.5 text-center w-9">STT</th>
                  <th className="py-2 px-2 min-w-[130px]">Tên vật tư / Thiết bị</th>
                  <th className="py-2 px-1.5 text-center w-11">ĐVT</th>
                  <th className="py-2 px-1.5 text-right w-16">KL KH</th>
                  <th className="py-2 px-1.5 text-right w-16">KL ĐX</th>
                  <th className="py-2 px-1.5 text-right w-24">KL Mua *</th>
                  <th className="py-2 px-1.5 text-center w-16">So ĐX</th>
                  <th className="py-2 px-1.5 text-right w-28">Đơn giá (trước VAT)</th>
                  <th className="py-2 px-1.5 text-center w-24">VAT (%)</th>
                  <th className="py-2 px-1.5 text-right w-28">Tổng tiền (sau VAT)</th>
                  <th className="py-2 px-1.5 text-right w-28">Đã thanh toán</th>
                  <th className="py-2 px-1.5 w-32">Ngày có hàng</th>
                  <th className="py-2 px-1.5 min-w-[135px]">NCC / Ghi chú</th>
                  <th className="py-2 px-1.5 min-w-[185px]">Hồ sơ đính kèm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(request.items || []).map((item, idx) => {
                  const reqQty = Number(item.quantity || 0);
                  const planQty = Number(item.planQuantity || 0);
                  const actualQty = volumes[item.id] !== undefined ? volumes[item.id] : reqQty;
                  const diffFromReq = actualQty - reqQty;

                  const st = (item as any).currentStatus || '';
                  const canOrder = st === 'Đang đặt hàng' || (!st && request.status === 'APPROVED');

                  return (
                    <tr key={item.id} className={canOrder ? 'hover:bg-slate-50' : 'bg-slate-50/60 opacity-50 pointer-events-none select-none'}>
                      <td className="py-2 px-1.5 text-center">
                        <input
                          type="checkbox"
                          disabled={!canOrder}
                          checked={canOrder && selectedMap[item.id] !== false}
                          onChange={(e) => canOrder && setSelectedMap(prev => ({ ...prev, [item.id]: e.target.checked }))}
                          title={!canOrder ? 'Mục này chưa được kiểm tra/duyệt hoặc đã đặt hàng' : 'Chọn đặt hàng'}
                          className={`w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 ${canOrder ? 'cursor-pointer' : 'cursor-not-allowed opacity-40'}`}
                        />
                      </td>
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
                            const uPrice = parseDigits(itemUnitPrices[item.id]);
                            if (uPrice > 0) {
                              recalcForward(item.id, val, uPrice, itemVatRates[item.id] ?? 0);
                            }
                          }}
                          className="w-20 px-1.5 py-1 border border-indigo-300 rounded text-right font-mono font-bold text-indigo-900 bg-indigo-50/30 focus:ring-1 focus:ring-indigo-500 outline-none"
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
                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={selectedMap[item.id] === false}
                          value={formatThousands(itemUnitPrices[item.id])}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^\d]/g, '');
                            setItemUnitPrices(prev => ({ ...prev, [item.id]: raw }));
                            recalcForward(item.id, actualQty, Number(raw || 0), itemVatRates[item.id] ?? 0);
                          }}
                          placeholder="0"
                          className="w-full border border-slate-300 rounded px-1.5 py-1 text-right text-[11px] font-semibold tabular-nums focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-1.5">
                        {(() => {
                          const vRate = itemVatRates[item.id] ?? 0;
                          const uPrice = parseDigits(itemUnitPrices[item.id]);
                          const preVat = Math.round(actualQty * uPrice);
                          const totalVal = parseDigits(itemTotalAmounts[item.id]);
                          const vatAmt = totalVal > preVat && uPrice > 0
                            ? totalVal - preVat
                            : Math.round((preVat * vRate) / 100);
                          return (
                            <div>
                              <select
                                disabled={selectedMap[item.id] === false}
                                value={vRate}
                                onChange={(e) => {
                                  const nextVat = Number(e.target.value);
                                  setItemVatRates(prev => ({ ...prev, [item.id]: nextVat }));
                                  recalcForward(item.id, actualQty, uPrice, nextVat);
                                }}
                                className="w-full border border-slate-300 rounded px-1 py-1 text-[11px] font-semibold bg-white focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                              >
                                <option value={0}>0%</option>
                                <option value={5}>5%</option>
                                <option value={8}>8%</option>
                                <option value={10}>10%</option>
                              </select>
                              <div className="text-[10px] text-slate-500 tabular-nums text-right mt-0.5">
                                +{vatAmt.toLocaleString('vi-VN')} đ
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={selectedMap[item.id] === false}
                          value={formatThousands(itemTotalAmounts[item.id])}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^\d]/g, '');
                            setItemTotalAmounts(prev => ({ ...prev, [item.id]: raw }));
                            const totalNum = Number(raw || 0);
                            const vRate = itemVatRates[item.id] ?? 0;
                            const preVat = Math.round(totalNum / (1 + vRate / 100));
                            const unitP = actualQty > 0 ? Math.round(preVat / actualQty) : 0;
                            setItemUnitPrices(prev => ({ ...prev, [item.id]: unitP > 0 ? String(unitP) : '' }));
                          }}
                          placeholder="0"
                          className="w-full border border-slate-300 rounded px-1.5 py-1 text-right text-[11px] font-semibold tabular-nums focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={selectedMap[item.id] === false}
                          value={formatThousands(itemPaidAmounts[item.id])}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^\d]/g, '');
                            setItemPaidAmounts(prev => ({ ...prev, [item.id]: raw }));
                          }}
                          placeholder="0"
                          className="w-full border border-slate-300 rounded px-1.5 py-1 text-right text-[11px] font-semibold tabular-nums text-emerald-700 focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <input
                          type="date"
                          value={itemExpectedDates[item.id] ?? defaultExpectedDate}
                          onChange={(e) => setItemExpectedDates(prev => ({ ...prev, [item.id]: e.target.value }))}
                          className="w-full border border-slate-300 rounded px-1.5 py-1 text-[11px] focus:ring-1 focus:ring-primary outline-none"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <input
                          type="text"
                          placeholder="NCC / Số HĐ / Ghi chú..."
                          value={itemNotes[item.id] || ''}
                          onChange={(e) => setItemNotes(prev => ({ ...prev, [item.id]: e.target.value }))}
                          className="w-full border border-slate-300 rounded px-2 py-1 text-[11px] focus:ring-1 focus:ring-primary outline-none"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        {(() => {
                          const doc = itemDocs[item.id] || { docType: 'Đơn đặt hàng (PO)', attachmentUrl: '', attachmentName: '' };
                          const isUp = uploadingItemId === item.id;
                          return (
                            <div className="flex items-center gap-1.5">
                              <div className="relative w-[150px] shrink-0">
                                <input
                                  type="text"
                                  spellCheck={false}
                                  value={doc.docType}
                                  onChange={(e) => setItemDocs(prev => ({ ...prev, [item.id]: { ...doc, docType: e.target.value } }))}
                                  onFocus={(e) => {
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setDocTypeMenuPos({ top: rect.bottom + 4, left: rect.left });
                                    setOpenDocTypeRowId(item.id);
                                  }}
                                  placeholder="Loại hồ sơ..."
                                  className="w-full border border-slate-300 rounded px-2 py-1 pr-6 text-[11px] bg-white outline-none focus:ring-1 focus:ring-primary"
                                />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    const rect = e.currentTarget.parentElement?.getBoundingClientRect();
                                    if (rect) setDocTypeMenuPos({ top: rect.bottom + 4, left: rect.left });
                                    setOpenDocTypeRowId((prev) => (prev === item.id ? null : item.id));
                                  }}
                                  className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                  tabIndex={-1}
                                >
                                  <span className="material-symbols-outlined text-[14px]">expand_more</span>
                                </button>
                                {openDocTypeRowId === item.id && docTypeMenuPos && createPortal(
                                  <>
                                    <div className="fixed inset-0 z-[9998]" onClick={() => setOpenDocTypeRowId(null)} />
                                    <div
                                      style={{ position: 'fixed', top: docTypeMenuPos.top, left: docTypeMenuPos.left }}
                                      className="w-44 bg-white border border-slate-200 rounded shadow-lg py-1 z-[9999]"
                                    >
                                      {[
                                        'Đơn đặt hàng (PO)',
                                        'Báo giá NCC',
                                        'Hợp đồng mua bán',
                                        'Hóa đơn GTGT',
                                        'Chứng chỉ CO/CQ/PCCC',
                                      ].map((opt) => (
                                        <button
                                          key={opt}
                                          type="button"
                                          onClick={() => {
                                            setItemDocs(prev => ({ ...prev, [item.id]: { ...doc, docType: opt } }));
                                            setOpenDocTypeRowId(null);
                                          }}
                                          className={`w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-blue-50 cursor-pointer ${
                                            doc.docType === opt ? 'font-bold text-primary bg-blue-50/50' : 'text-slate-700'
                                          }`}
                                        >
                                          {opt}
                                        </button>
                                      ))}
                                    </div>
                                  </>,
                                  document.body
                                )}
                              </div>
                              <label className="flex-1 flex items-center gap-1 px-2 py-1 border border-dashed border-slate-300 rounded bg-white hover:bg-blue-50/40 text-[11px] text-slate-700 cursor-pointer min-w-0">
                                <span className="material-symbols-outlined text-[14px] text-primary shrink-0">upload_file</span>
                                <span className="truncate">
                                  {isUp
                                    ? 'Đang tải...'
                                    : doc.attachmentName
                                    ? `${doc.attachmentName.split(' | ').length} file (+ Thêm)`
                                    : 'Chọn nhiều file'}
                                </span>
                                <input
                                  type="file"
                                  multiple
                                  className="hidden"
                                  disabled={isUp}
                                  onChange={async (e) => {
                                    const files = Array.from(e.target.files || []);
                                    if (files.length === 0) return;
                                    setUploadingItemId(item.id);
                                    try {
                                      const uploaded = await Promise.all(
                                        files.map(async (f) => {
                                          const res = await uploadAttachment(f, 'purchasing-docs');
                                          return { url: res.url, name: f.name };
                                        })
                                      );
                                      const prevUrls = doc.attachmentUrl ? doc.attachmentUrl.split(' | ').filter(Boolean) : [];
                                      const prevNames = doc.attachmentName ? doc.attachmentName.split(' | ').filter(Boolean) : [];
                                      const nextUrls = [...prevUrls, ...uploaded.map((u) => u.url)];
                                      const nextNames = [...prevNames, ...uploaded.map((u) => u.name)];
                                      setItemDocs(prev => ({
                                        ...prev,
                                        [item.id]: {
                                          ...doc,
                                          attachmentUrl: nextUrls.join(' | '),
                                          attachmentName: nextNames.join(' | '),
                                        },
                                      }));
                                    } catch (err: any) {
                                      alert(err?.message || 'Lỗi tải file hồ sơ');
                                    } finally {
                                      setUploadingItemId(null);
                                      e.target.value = '';
                                    }
                                  }}
                                />
                              </label>
                              {doc.attachmentUrl && (
                                <button
                                  type="button"
                                  onClick={() => setItemDocs(prev => ({ ...prev, [item.id]: { ...doc, attachmentUrl: '', attachmentName: '' } }))}
                                  className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer shrink-0"
                                  title="Xóa file"
                                >
                                  <span className="material-symbols-outlined text-[14px]">close</span>
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Thanh tổng hợp trước VAT / VAT / Sau VAT / Đã thanh toán */}
        <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
          <div>
            <span className="text-[10px] text-slate-500 block">Tổng trước VAT</span>
            <span className="font-bold text-slate-800">{summaryTotals.sumPreVat.toLocaleString('vi-VN')} đ</span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 block">Tổng tiền VAT</span>
            <span className="font-bold text-amber-700">{summaryTotals.sumVat.toLocaleString('vi-VN')} đ</span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 block">Tổng sau VAT</span>
            <span className="font-extrabold text-[#002060]">{summaryTotals.sumTotal.toLocaleString('vi-VN')} đ</span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 block">Đã thanh toán</span>
            <span className="font-bold text-emerald-700">{summaryTotals.sumPaid.toLocaleString('vi-VN')} đ</span>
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
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            <span>{submitting ? 'Đang cập nhật...' : 'Xác nhận'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
