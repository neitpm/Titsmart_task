import React, { useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../common/Modal';
import { CustomSelect } from '../common/CustomSelect';
import { BeforeAfterDiffCard, StatusTransitionPill, ApprovalWorkflowStepper } from '../common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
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
    paymentTerms?: 'PREPAID' | 'CREDIT';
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
      const v = it.vatRate ?? it.vatPercent;
      init[it.id] = v !== undefined ? Number(v) : 0;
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
  const [itemPaymentTerms, setItemPaymentTerms] = useState<Record<string, 'PREPAID' | 'CREDIT'>>(() => {
    const init: Record<string, 'PREPAID' | 'CREDIT'> = {};
    (request.items || []).forEach((it: any) => {
      init[it.id] = it.paymentTerms === 'CREDIT' ? 'CREDIT' : 'PREPAID';
    });
    return init;
  });
  const [openDocTypeRowId, setOpenDocTypeRowId] = useState<string | null>(null);
  const [docTypeMenuPos, setDocTypeMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [openVatRowId, setOpenVatRowId] = useState<string | null>(null);
  const [vatMenuPos, setVatMenuPos] = useState<{ top: number; left: number } | null>(null);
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
          paymentTerms: itemPaymentTerms[item.id] || 'PREPAID',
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
      size="full"
      icon="local_shipping"
      zIndexClass="z-[10070]"
    >
      <form onSubmit={handleSubmit} className="p-3 space-y-2.5">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <StatusTransitionPill fromLabel="Chờ đặt hàng" toLabel="Đã đặt hàng (PO)" tone="emerald" />
              <span className="text-[11px] font-sans tabular-nums text-slate-500">{request.code}</span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
              <div className="lg:col-span-7">
                {(() => {
                  const origTotal = (request.items || []).reduce(
                    (s, it: any) => s + (Number(it.totalAmount || 0) || Number(it.unitPrice || 0) * Number(it.requestedQty || 0)),
                    0
                  );
                  const confirmedTotal =
                    Object.values(itemTotalAmounts).reduce((s, v) => s + (Number(v) || 0), 0) || origTotal;
                  return (
                    <BeforeAfterDiffCard
                      beforeLabel="Tổng đề xuất ban đầu"
                      beforeValue={`${origTotal.toLocaleString('vi-VN')} đ`}
                      beforeSub={`${request.items?.length || 0} hạng mục`}
                      afterLabel="Giá trị xác nhận đặt hàng"
                      afterValue={`${confirmedTotal.toLocaleString('vi-VN')} đ`}
                      afterSub="Theo khối lượng thực đặt"
                      tone="emerald"
                    />
                  );
                })()}
              </div>
              <div className="lg:col-span-5">
                <ApprovalWorkflowStepper
                  steps={[
                    { label: 'Kiểm tra KT', actor: request.checkerName, state: 'done' },
                    { label: 'Phê duyệt', actor: request.reviewerName, state: 'done' },
                    { label: 'Đặt hàng NCC', actor: 'Đang xác nhận', state: 'current' },
                  ]}
                />
              </div>
            </div>
          </div>
        )}
        {/* Banner thông tin đơn yêu cầu */}
        <div className="px-3 py-2 bg-indigo-50/70 border border-indigo-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px] text-indigo-950">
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

        {/* Danh sách vật tư và xác nhận khối lượng (bố cục 2 tầng gọn, không cuộn ngang) */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-slate-700">
              Danh sách vật tư đặt mua ({request.items?.length || 0} mục)
            </label>
            <span className="text-[11px] text-slate-500 italic">
              * Khối lượng mua thực tế có thể điều chỉnh theo đơn hàng thực xuất của NCC.
            </span>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-y-auto max-h-[45vh] min-h-[280px] divide-y divide-slate-200 bg-white custom-scrollbar">
            {(request.items || []).map((item, idx) => {
              const reqQty = Number(item.quantity || 0);
              const planQty = Number(item.planQuantity || 0);
              const actualQty = volumes[item.id] !== undefined ? volumes[item.id] : reqQty;
              const diffFromReq = actualQty - reqQty;

              const st = (item as any).currentStatus || '';
              const canOrder = st === 'Đang đặt hàng' || (!st && request.status === 'APPROVED');
              const isSelected = selectedMap[item.id] !== false;

              const vRate = itemVatRates[item.id] ?? 0;
              const uPrice = parseDigits(itemUnitPrices[item.id]);
              const preVat = Math.round(actualQty * uPrice);
              const totalVal = parseDigits(itemTotalAmounts[item.id]);
              const vatAmt = totalVal > preVat && uPrice > 0
                ? totalVal - preVat
                : Math.round((preVat * vRate) / 100);

              const doc = itemDocs[item.id] || { docType: 'Đơn đặt hàng (PO)', attachmentUrl: '', attachmentName: '' };
              const isUp = uploadingItemId === item.id;
              const attachedNames = doc.attachmentName ? doc.attachmentName.split(' | ').filter(Boolean) : [];

              const openDocMenu = (anchorEl: HTMLElement | null) => {
                if (!anchorEl) return;
                const rect = anchorEl.getBoundingClientRect();
                const menuW = 180;
                const menuH = 190;
                const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuW - 8));
                const openUp = rect.bottom + 4 + menuH > window.innerHeight - 8;
                const top = openUp ? Math.max(8, rect.top - menuH - 4) : rect.bottom + 4;
                setDocTypeMenuPos({ top, left });
              };

              return (
                <div
                  key={item.id}
                  className={`p-3 space-y-2.5 transition-colors ${
                    canOrder ? 'hover:bg-slate-50/70' : 'bg-slate-50/60 opacity-50 pointer-events-none select-none'
                  }`}
                >
                  {/* Hàng 1: Chọn, STT, Tên vật tư, Khối lượng & Số tiền */}
                  <div className="flex flex-wrap xl:flex-nowrap items-start gap-2.5">
                    <div className="w-9 pt-5 flex justify-center shrink-0">
                      <input
                        type="checkbox"
                        disabled={!canOrder}
                        checked={canOrder && isSelected}
                        onChange={(e) => canOrder && setSelectedMap(prev => ({ ...prev, [item.id]: e.target.checked }))}
                        title={!canOrder ? 'Mục này chưa được kiểm tra/duyệt hoặc đã đặt hàng' : 'Chọn đặt hàng'}
                        className={`w-4 h-4 rounded border-slate-300 text-indigo-600 ${canOrder ? 'cursor-pointer' : 'cursor-not-allowed opacity-40'}`}
                      />
                    </div>

                    <div className="w-9 pt-5 text-center font-sans tabular-nums text-xs font-bold text-slate-500 shrink-0">
                      #{idx + 1}
                    </div>

                    <div className="flex-1 min-w-[220px]">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-0.5">
                        Tên vật tư / Thiết bị
                      </div>
                      <div className="text-xs font-semibold text-slate-800 leading-snug break-words">
                        {item.name}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500 font-medium flex flex-wrap items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                          {item.unit || '-'}
                        </span>
                        <span>•</span>
                        <span>KH: <strong className="font-sans tabular-nums text-slate-700">{planQty > 0 ? planQty.toLocaleString('vi-VN') : '-'}</strong></span>
                        <span>•</span>
                        <span>ĐX: <strong className="font-sans tabular-nums text-slate-800">{reqQty.toLocaleString('vi-VN')}</strong></span>
                      </div>
                    </div>

                    {/* KL Mua * + So ĐX */}
                    <div className="w-[84px] shrink-0">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">KL Mua *</label>
                      <input
                        type="number"
                        step="any"
                        min="0.001"
                        required
                        disabled={!canOrder || !isSelected}
                        value={actualQty}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setVolumes(prev => ({ ...prev, [item.id]: val }));
                          const up = parseDigits(itemUnitPrices[item.id]);
                          if (up > 0) {
                            recalcForward(item.id, val, up, itemVatRates[item.id] ?? 0);
                          }
                        }}
                        className="w-full px-2 py-1.5 border border-indigo-300 rounded text-right text-xs font-sans tabular-nums font-bold text-indigo-900 bg-indigo-50/30 focus:ring-1 focus:ring-indigo-500 outline-none disabled:bg-slate-100"
                      />
                      <div className="mt-1 text-center">
                        {diffFromReq === 0 ? (
                          <span className="inline-block px-1.5 py-0.5 rounded text-[11px] font-bold bg-slate-100 text-slate-500">
                            Khớp ĐX
                          </span>
                        ) : diffFromReq > 0 ? (
                          <span className="inline-block px-1.5 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800" title={`Mua nhiều hơn đề xuất +${diffFromReq.toLocaleString('vi-VN')}`}>
                            ▲ +{diffFromReq.toLocaleString('vi-VN')}
                          </span>
                        ) : (
                          <span className="inline-block px-1.5 py-0.5 rounded text-[11px] font-bold bg-sky-100 text-sky-800" title={`Mua ít hơn đề xuất ${diffFromReq.toLocaleString('vi-VN')}`}>
                            ▼ {diffFromReq.toLocaleString('vi-VN')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Đơn giá (trước VAT) */}
                    <div className="w-[130px] shrink-0">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1 text-right">Đơn giá (trước VAT)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        disabled={!canOrder || !isSelected}
                        value={formatThousands(itemUnitPrices[item.id])}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^\d]/g, '');
                          setItemUnitPrices(prev => ({ ...prev, [item.id]: raw }));
                          recalcForward(item.id, actualQty, Number(raw || 0), itemVatRates[item.id] ?? 0);
                        }}
                        placeholder="0"
                        className="w-full border border-slate-300 rounded px-2 py-1.5 text-right text-xs font-semibold tabular-nums focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                      />
                    </div>

                    {/* VAT (%) */}
                    <div className="w-[92px] shrink-0">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1 text-center">VAT (%)</label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="decimal"
                          disabled={!canOrder || !isSelected}
                          value={itemVatRates[item.id] ?? 0}
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/[^\d.]/g, '');
                            const parsed = cleaned === '' ? 0 : Math.min(100, Number(cleaned) || 0);
                            setItemVatRates(prev => ({ ...prev, [item.id]: parsed }));
                            recalcForward(item.id, actualQty, uPrice, parsed);
                          }}
                          onFocus={(e) => {
                            e.currentTarget.select();
                            const rect = e.currentTarget.parentElement?.getBoundingClientRect();
                            if (rect) {
                              const menuH = 140;
                              const openUp = rect.bottom + 4 + menuH > window.innerHeight - 8;
                              setVatMenuPos({
                                top: openUp ? Math.max(8, rect.top - menuH - 4) : rect.bottom + 4,
                                left: Math.max(8, Math.min(rect.left, window.innerWidth - 104)),
                              });
                            }
                            setOpenVatRowId(item.id);
                          }}
                          className="w-full border border-slate-300 rounded px-2 py-1.5 pr-9 text-right text-xs font-semibold tabular-nums bg-white focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                        />
                        <span className="absolute right-5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-500 pointer-events-none">%</span>
                        <button
                          type="button"
                          disabled={!canOrder || !isSelected}
                          onClick={(e) => {
                            const rect = e.currentTarget.parentElement?.getBoundingClientRect();
                            if (rect) {
                              const menuH = 140;
                              const openUp = rect.bottom + 4 + menuH > window.innerHeight - 8;
                              setVatMenuPos({
                                top: openUp ? Math.max(8, rect.top - menuH - 4) : rect.bottom + 4,
                                left: Math.max(8, Math.min(rect.left, window.innerWidth - 104)),
                              });
                            }
                            setOpenVatRowId((prev) => (prev === item.id ? null : item.id));
                          }}
                          className="absolute right-0.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 cursor-pointer disabled:cursor-not-allowed"
                          tabIndex={-1}
                        >
                          <span className="material-symbols-outlined text-[15px]">expand_more</span>
                        </button>
                      </div>
                      {openVatRowId === item.id && vatMenuPos && createPortal(
                        <>
                          <div className="fixed inset-0 z-[10060]" onClick={() => setOpenVatRowId(null)} />
                          <div
                            style={{ position: 'fixed', top: vatMenuPos.top, left: vatMenuPos.left }}
                            className="w-[92px] bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-[10070]"
                          >
                            {[0, 5, 8, 10].map((rate) => (
                              <button
                                key={rate}
                                type="button"
                                onClick={() => {
                                  setItemVatRates(prev => ({ ...prev, [item.id]: rate }));
                                  recalcForward(item.id, actualQty, uPrice, rate);
                                  setOpenVatRowId(null);
                                }}
                                className={`w-full text-right px-3 py-1.5 text-xs hover:bg-blue-50 cursor-pointer tabular-nums ${
                                  vRate === rate ? 'font-bold text-primary bg-blue-50/60' : 'text-slate-700'
                                }`}
                              >
                                {rate}%
                              </button>
                            ))}
                          </div>
                        </>,
                        document.body
                      )}
                      <div className="text-[11px] text-slate-500 tabular-nums text-right mt-1 truncate">
                        +{vatAmt.toLocaleString('vi-VN')} đ
                      </div>
                    </div>

                    {/* Tổng tiền (sau VAT) */}
                    <div className="w-[135px] shrink-0">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1 text-right">Tổng tiền (sau VAT)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        disabled={!canOrder || !isSelected}
                        value={formatThousands(itemTotalAmounts[item.id])}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^\d]/g, '');
                          setItemTotalAmounts(prev => ({ ...prev, [item.id]: raw }));
                          const totalNum = Number(raw || 0);
                          const vr = itemVatRates[item.id] ?? 0;
                          const pv = Math.round(totalNum / (1 + vr / 100));
                          const unitP = actualQty > 0 ? Math.round(pv / actualQty) : 0;
                          setItemUnitPrices(prev => ({ ...prev, [item.id]: unitP > 0 ? String(unitP) : '' }));
                        }}
                        placeholder="0"
                        className="w-full border border-slate-300 rounded px-2 py-1.5 text-right text-xs font-bold tabular-nums focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                      />
                    </div>

                    {/* Đã thanh toán */}
                    <div className="w-[130px] shrink-0">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1 text-right">Đã thanh toán</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        disabled={!canOrder || !isSelected}
                        value={formatThousands(itemPaidAmounts[item.id])}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^\d]/g, '');
                          setItemPaidAmounts(prev => ({ ...prev, [item.id]: raw }));
                        }}
                        placeholder="0"
                        className="w-full border border-slate-300 rounded px-2 py-1.5 text-right text-xs font-bold tabular-nums text-emerald-700 focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  {/* Hàng 2: Ngày có hàng, NCC / Ghi chú & Hồ sơ đính kèm */}
                  <div className="flex flex-wrap lg:flex-nowrap items-end gap-2.5 pl-0 sm:pl-[82px]">
                    <div className="w-[140px] shrink-0">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Ngày có hàng</label>
                      <input
                        type="date"
                        disabled={!canOrder || !isSelected}
                        value={itemExpectedDates[item.id] ?? defaultExpectedDate}
                        onChange={(e) => setItemExpectedDates(prev => ({ ...prev, [item.id]: e.target.value }))}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 text-xs bg-white focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                      />
                    </div>

                    <div className="w-[170px] shrink-0">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Điều khoản TT</label>
                      <CustomSelect
                        disabled={!canOrder || !isSelected}
                        value={itemPaymentTerms[item.id] || 'PREPAID'}
                        onChange={(e) => setItemPaymentTerms(prev => ({ ...prev, [item.id]: e.target.value as 'PREPAID' | 'CREDIT' }))}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 text-xs font-semibold bg-white focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                      >
                        <option value="PREPAID">TT trước / Ngay</option>
                        <option value="CREDIT">Mua công nợ (TT sau)</option>
                      </CustomSelect>
                    </div>

                    <div className="flex-1 min-w-[200px]">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">NCC / Số HĐ / Ghi chú</label>
                      <input
                        type="text"
                        disabled={!canOrder || !isSelected}
                        placeholder="NCC / Số HĐ / Ghi chú..."
                        value={itemNotes[item.id] || ''}
                        onChange={(e) => setItemNotes(prev => ({ ...prev, [item.id]: e.target.value }))}
                        className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white focus:ring-1 focus:ring-primary outline-none disabled:bg-slate-100"
                      />
                    </div>

                    <div className="w-full lg:w-auto flex flex-wrap sm:flex-nowrap items-end gap-1.5 shrink-0">
                      <div className="relative w-[180px] shrink-0">
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">Loại hồ sơ</label>
                        <div className="relative">
                          <input
                            type="text"
                            spellCheck={false}
                            disabled={!canOrder || !isSelected}
                            value={doc.docType}
                            onChange={(e) => setItemDocs(prev => ({ ...prev, [item.id]: { ...doc, docType: e.target.value } }))}
                            onFocus={(e) => {
                              openDocMenu(e.currentTarget);
                              setOpenDocTypeRowId(item.id);
                            }}
                            placeholder="Loại hồ sơ..."
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5 pr-7 text-xs bg-white outline-none focus:ring-1 focus:ring-primary disabled:bg-slate-100"
                          />
                          <button
                            type="button"
                            disabled={!canOrder || !isSelected}
                            onClick={(e) => {
                              openDocMenu(e.currentTarget.parentElement);
                              setOpenDocTypeRowId((prev) => (prev === item.id ? null : item.id));
                            }}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 cursor-pointer disabled:cursor-not-allowed"
                            tabIndex={-1}
                          >
                            <span className="material-symbols-outlined text-[16px]">expand_more</span>
                          </button>
                        </div>

                        {openDocTypeRowId === item.id && docTypeMenuPos && createPortal(
                          <>
                            <div className="fixed inset-0 z-[10060]" onClick={() => setOpenDocTypeRowId(null)} />
                            <div
                              style={{ position: 'fixed', top: docTypeMenuPos.top, left: docTypeMenuPos.left }}
                              className="w-[180px] bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-[10070]"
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
                                  className={`w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 cursor-pointer ${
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

                      <div className="flex items-center gap-1.5">
                        <label className="flex items-center gap-1.5 px-2.5 py-1.5 border border-dashed border-slate-300 rounded bg-white hover:bg-blue-50/40 text-xs text-slate-700 cursor-pointer shrink-0">
                          <span className="material-symbols-outlined text-[15px] text-primary shrink-0">upload_file</span>
                          <span>
                            {isUp
                              ? 'Đang tải...'
                              : attachedNames.length > 0
                              ? `${attachedNames.length} file (+ Thêm)`
                              : 'Chọn nhiều file'}
                          </span>
                          <input
                            type="file"
                            multiple
                            className="hidden"
                            disabled={isUp || !canOrder || !isSelected}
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
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded cursor-pointer shrink-0"
                            title="Xóa file"
                          >
                            <span className="material-symbols-outlined text-[15px]">close</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {attachedNames.length > 0 && (
                    <div className="pl-0 sm:pl-[82px] flex flex-wrap gap-1.5">
                      {attachedNames.map((fname, fIdx) => (
                        <span
                          key={`${item.id}-file-${fIdx}`}
                          // allow-badge-border
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] text-blue-800 max-w-[260px]"
                          title={fname}
                        >
                          <span className="material-symbols-outlined text-[12px] shrink-0">attach_file</span>
                          <span className="truncate">{fname}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Thanh tổng hợp trước VAT / VAT / Sau VAT / Đã thanh toán */}
        <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
          <div>
            <span className="text-[11px] text-slate-500 block">Tổng trước VAT</span>
            <span className="font-bold text-slate-800">{summaryTotals.sumPreVat.toLocaleString('vi-VN')} đ</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Tổng tiền VAT</span>
            <span className="font-bold text-amber-700">{summaryTotals.sumVat.toLocaleString('vi-VN')} đ</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Tổng sau VAT</span>
            <span className="font-extrabold text-[#002060]">{summaryTotals.sumTotal.toLocaleString('vi-VN')} đ</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Đã thanh toán</span>
            <span className="font-bold text-emerald-700">{summaryTotals.sumPaid.toLocaleString('vi-VN')} đ</span>
          </div>
        </div>

        {/* Footer actions */}
        <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="h-9 px-3.5 border border-slate-200 bg-white text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="h-9 px-3.5 bg-primary hover:opacity-95 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            <span>{submitting ? 'Đang cập nhật...' : 'Xác nhận'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
