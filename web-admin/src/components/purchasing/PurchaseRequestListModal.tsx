import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { AuditInfoCell } from '../common/AuditInfoCell';
import { PurchaseRequest, PurchaseRequestStatus } from '../../types';
import { isHighestLevelPerson } from '../../utils/taskPermission';
import { api } from '../../services/apiSupabase';
import { useRealtimeStore } from '../../services/realtimeStore';
import { pushToUsers } from '../../services/notificationDispatchService';
import { ConfirmPurchaseOrderModal, PurchaseOrderConfirmationData } from './ConfirmPurchaseOrderModal';
import { ConfirmGoodsReceiptModal, GoodsReceiptConfirmationData } from './ConfirmGoodsReceiptModal';

const formatDate = (iso?: string) => {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('vi-VN');
  } catch {
    return iso;
  }
};

interface PurchaseRequestListModalProps {
  isOpen: boolean;
  onClose: () => void;
  requests: PurchaseRequest[];
  currentUser: any;
  onApproveByChecker: (req: PurchaseRequest, note?: string) => Promise<void>;
  onApproveByReviewer: (req: PurchaseRequest, note?: string) => Promise<void>;
  onReject: (req: PurchaseRequest, note?: string) => Promise<void>;
  onMarkOrdered?: (req: PurchaseRequest, confirmationData?: PurchaseOrderConfirmationData) => Promise<void>;
  onConfirmReceipt?: (req: PurchaseRequest, receiptData: GoodsReceiptConfirmationData) => Promise<void>;
  onRefresh?: () => void;
  loading?: boolean;
}

const STATUS_CONFIG: Record<PurchaseRequestStatus, { label: string; badge: string; icon: string }> = {
  PENDING_CHECK: { label: 'Chờ kiểm tra', badge: 'bg-amber-50 text-amber-700 border-amber-200', icon: 'schedule' },
  CHECKED_WAITING_APPROVAL: { label: 'Chờ duyệt', badge: 'bg-blue-50 text-blue-700 border-blue-200', icon: 'hourglass_top' },
  APPROVED: { label: 'Đã duyệt mua', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: 'verified' },
  ORDERED: { label: 'Đang giao hàng', badge: 'bg-indigo-50 text-indigo-700 border-indigo-200', icon: 'local_shipping' },
  RECEIVED: { label: 'Đã có hàng', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: 'inventory_2' },
  REJECTED: { label: 'Từ chối', badge: 'bg-rose-50 text-rose-700 border-rose-200', icon: 'cancel' },
};

export const PurchaseRequestListModal: React.FC<PurchaseRequestListModalProps> = ({
  isOpen,
  onClose,
  requests,
  currentUser,
  onApproveByChecker,
  onApproveByReviewer,
  onReject,
  onMarkOrdered,
  onConfirmReceipt,
  onRefresh,
  loading = false,
}) => {
  const [selectedReq, setSelectedReq] = useState<PurchaseRequest | null>(null);
  const [detailReq, setDetailReq] = useState<PurchaseRequest | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ url: string; title: string } | null>(null);
  const [orderConfirmingReq, setOrderConfirmingReq] = useState<PurchaseRequest | null>(null);
  const [receiptConfirmingReq, setReceiptConfirmingReq] = useState<PurchaseRequest | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);

  const canCheck = (req: PurchaseRequest) => {
    if (req.status !== 'PENDING_CHECK') return false;
    if (isHighestLevelPerson(currentUser)) return true;
    return req.checkerId === currentUser?.id;
  };

  const canApprove = (req: PurchaseRequest) => {
    if (req.status !== 'CHECKED_WAITING_APPROVAL') return false;
    if (isHighestLevelPerson(currentUser)) return true;
    return req.reviewerId === currentUser?.id;
  };

  const handleAction = async (action: 'check' | 'approve' | 'reject' | 'order', req: PurchaseRequest) => {
    if (action === 'order') {
      // Mở modal xác nhận khối lượng thực mua và tiến độ hàng hóa
      setOrderConfirmingReq(req);
      return;
    }

    setProcessingId(req.id);
    try {
      if (action === 'check') {
        await onApproveByChecker(req, actionNote);
      } else if (action === 'approve') {
        await onApproveByReviewer(req, actionNote);
      } else if (action === 'reject') {
        await onReject(req, actionNote);
      }
      setActionNote('');
      setSelectedReq(null);
    } catch (err: any) {
      alert(err.message || 'Lỗi khi xử lý yêu cầu mua hàng!');
    } finally {
      setProcessingId(null);
    }
  };

  const handleConfirmOrderWithVolumes = async (confirmData: PurchaseOrderConfirmationData) => {
    if (!orderConfirmingReq || !onMarkOrdered) return;
    setProcessingId(orderConfirmingReq.id);
    try {
      await onMarkOrdered(orderConfirmingReq, confirmData);
      for (const item of confirmData.items) {
        if (item.attachmentUrl) {
          try {
            const projObj = useRealtimeStore.getState().projects.find(p => p.code === orderConfirmingReq.projectCode || p.id === orderConfirmingReq.projectCode);
            const docTitle = `${item.docType || 'Hồ sơ'} - ${item.name || orderConfirmingReq.code}${item.attachmentName ? ` (${item.attachmentName})` : ''}`;
            await (api as any).documents?.create?.({
              projectCode: projObj?.code || orderConfirmingReq.projectCode || '',
              flowType: 'input',
              docType: item.docType || 'Hợp đồng',
              docStatus: 'Nháp',
              contractNo: orderConfirmingReq.code,
              contractName: docTitle,
              company: item.supplierNote || confirmData.supplierNote || 'NCC',
              sendDate: new Date().toISOString().split('T')[0],
              fileUrls: [item.attachmentUrl],
              notes: item.supplierNote || confirmData.supplierNote || `Tự động đồng bộ từ đặt hàng ${orderConfirmingReq.code}`,
            });
          } catch (docErr) {
            console.warn('Không thể đồng bộ hồ sơ đặt hàng sang tab Hồ sơ:', docErr);
          }
        }
      }
      if (detailReq && detailReq.id === orderConfirmingReq.id) {
        const ciMap = new Map(confirmData.items.map(ci => [ci.id, ci]));
        setDetailReq({
          ...detailReq,
          items: (detailReq.items || []).map(it => {
            const ci = ciMap.get(it.id);
            if (!ci || ci.selected === false) return it;
            return {
              ...it,
              currentStatus: 'Đang giao hàng',
              actualVolume: ci.actualVolume,
              expectedDate: ci.expectedDate,
              supplierNote: ci.supplierNote,
              docType: ci.docType,
              attachmentUrl: ci.attachmentUrl,
              attachmentName: ci.attachmentName,
            };
          }),
        });
      }
      setOrderConfirmingReq(null);
    } catch (err: any) {
      alert(err.message || 'Lỗi khi xác nhận đặt hàng!');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Danh sách Yêu cầu Mua hàng" size="2xl" icon="list_alt">
      <div className="p-4 space-y-3">
        {/* Header toolbar */}
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>Quy trình duyệt: Người lập ➔ Kiểm tra ➔ Lãnh đạo phê duyệt ➔ Đặt hàng</span>
          <div className="flex items-center gap-2">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold flex items-center gap-1 cursor-pointer"
              >
                <span className={`material-symbols-outlined text-[14px] ${loading ? 'animate-spin' : ''}`}>sync</span>
                <span>Làm mới</span>
              </button>
            )}
            <span className="font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-full">
              {requests.length} yêu cầu
            </span>
          </div>
        </div>

        {/* Bảng danh sách yêu cầu */}
        <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-[60vh] table-scrollbar custom-scrollbar">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-2 px-2.5 w-10 text-center">STT</th>
                <th className="py-2 px-2.5 w-28">Mã đơn</th>
                <th className="py-2 px-2.5 min-w-[120px]">Dự án</th>
                <th className="py-2 px-2.5 min-w-[140px]">Vật tư đề xuất</th>
                <th className="py-2 px-2.5 w-28">Người lập</th>
                <th className="py-2 px-2.5 w-28">Cấp duyệt</th>
                <th className="py-2 px-2.5 w-24 text-center">Hạn cần</th>
                <th className="py-2 px-2.5 w-28 text-center">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400 italic">
                    Chưa có yêu cầu mua hàng nào được tạo.
                  </td>
                </tr>
              ) : (
                requests.map((req, idx) => {
                  const cfg = STATUS_CONFIG[req.status] || STATUS_CONFIG.PENDING_CHECK;
                  const isProcessing = processingId === req.id;
                  const eligibleCheck = canCheck(req);
                  const eligibleApprove = canApprove(req);

                  return (
                    <tr
                      key={req.id}
                      onClick={() => setDetailReq(req)}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="py-2 px-2.5 text-center font-mono font-bold text-slate-400">{idx + 1}</td>
                      <td className="py-2 px-2.5 font-mono font-bold text-primary">
                        <button
                          type="button"
                          onClick={() => setDetailReq(req)}
                          className="hover:underline text-left cursor-pointer"
                          title="Xem chi tiết đơn mua hàng"
                        >
                          {req.code}
                        </button>
                      </td>
                      <td className="py-2 px-2.5 font-semibold text-slate-800">
                        {useRealtimeStore.getState().projects.find(p => p.code === req.projectCode || p.id === req.projectCode)?.name || req.projectName || req.projectCode}
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="font-medium text-slate-800">
                          {req.items?.length || 0} mục vật tư:
                        </div>
                        <div 
                          className="text-[11px] text-slate-500 truncate max-w-xs" 
                          title={req.items?.map(i => {
                            const planStr = i.planQuantity !== undefined ? ` (KH: ${i.planQuantity})` : '';
                            return `${i.name}: Đề xuất ${i.quantity} ${i.unit || ''}${planStr}`;
                          }).join('\n')}
                        >
                          {req.items?.map(i => {
                            const isOver = i.planQuantity !== undefined && (i.quantity || 0) > i.planQuantity;
                            const isUnder = i.planQuantity !== undefined && (i.quantity || 0) < i.planQuantity;
                            return (
                              <span key={i.id || i.stt} className="inline-block mr-1.5">
                                {i.name} (<b>{i.quantity}</b> {i.unit || ''}
                                {isOver && <span className="text-amber-600 font-bold ml-0.5">▲</span>}
                                {isUnder && <span className="text-sky-600 font-bold ml-0.5">▼</span>})
                              </span>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-700">{req.creatorName}</div>
                        <div className="text-[10px] text-slate-400">{formatDate(req.createdAt)}</div>
                      </td>
                      <td className="py-2 px-2.5 text-[11px] whitespace-nowrap">
                        <div><span className="text-slate-400">KT:</span> <b>{req.checkerName || '-'}</b></div>
                        <div><span className="text-slate-400">Duyệt:</span> <b>{req.reviewerName || '-'}</b></div>
                      </td>
                      <td className="py-2 px-2.5 text-center font-semibold text-slate-700">
                        {req.neededDate ? formatDate(req.neededDate) : '-'}
                      </td>
                      <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border whitespace-nowrap ${cfg.badge}`}>
                          <span className="material-symbols-outlined text-[13px]">{cfg.icon}</span>
                          <span>{cfg.label}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal xác nhận đặt hàng & cập nhật khối lượng thực mua vào tiến độ hàng hóa */}
      {orderConfirmingReq && (
        <ConfirmPurchaseOrderModal
          isOpen={!!orderConfirmingReq}
          onClose={() => setOrderConfirmingReq(null)}
          request={orderConfirmingReq}
          onConfirm={handleConfirmOrderWithVolumes}
        />
      )}

      {/* Modal xác nhận đã nhận hàng & nhập thông số vào kho dự án + kho chung */}
      {receiptConfirmingReq && onConfirmReceipt && (
        <ConfirmGoodsReceiptModal
          isOpen={!!receiptConfirmingReq}
          onClose={() => setReceiptConfirmingReq(null)}
          request={receiptConfirmingReq}
          onConfirm={async (data) => {
            await onConfirmReceipt(receiptConfirmingReq, data);
            setReceiptConfirmingReq(null);
          }}
        />
      )}
      {/* Modal xem chi tiết đơn mua hàng (từng vật tư, trạng thái, lịch sử) */}
      {detailReq && !orderConfirmingReq && !receiptConfirmingReq && (
        <Modal
          isOpen={!!detailReq}
          onClose={() => setDetailReq(null)}
          title={`Chi tiết Yêu cầu Mua hàng [${detailReq.code}]`}
          size="2xl"
          icon="receipt_long"
        >
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <div>
                <div className="text-slate-400 text-[10px] font-bold uppercase">Dự án</div>
                <div className="font-bold text-slate-800 mt-0.5">
                  {useRealtimeStore.getState().projects.find(p => p.code === detailReq.projectCode || p.id === detailReq.projectCode)?.name || detailReq.projectName || detailReq.projectCode}
                </div>
              </div>
              <div>
                <div className="text-slate-400 text-[10px] font-bold uppercase">Người lập</div>
                <div className="font-semibold text-slate-800 mt-0.5">{detailReq.creatorName}</div>
              </div>
              <div>
                <div className="text-slate-400 text-[10px] font-bold uppercase">KT / Duyệt</div>
                <div className="text-slate-700 mt-0.5">
                  KT: <b>{detailReq.checkerName || '-'}</b> • Duyệt: <b>{detailReq.reviewerName || '-'}</b>
                </div>
              </div>
              <div>
                <div className="text-slate-400 text-[10px] font-bold uppercase">Hạn cần</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {detailReq.neededDate ? formatDate(detailReq.neededDate) : '-'}
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5 text-center w-10">STT</th>
                    <th className="py-2 px-2.5">Tên vật tư / Thiết bị</th>
                    <th className="py-2 px-2.5 text-center w-16">ĐVT</th>
                    <th className="py-2 px-2 text-right w-20">SL ĐX</th>
                    <th className="py-2 px-2 text-right w-20">KL Mua</th>
                    <th className="py-2 px-2 w-28">Ngày có hàng</th>
                    <th className="py-2 px-2 min-w-[120px]">NCC / Ghi chú</th>
                    <th className="py-2 px-2 min-w-[110px]">Hồ sơ</th>
                    <th className="py-2 px-2 text-center w-28">Trạng thái</th>
                    <th className="py-2 px-2.5 w-36">Người cập nhật</th>
                    <th className="py-2 px-2.5 text-center w-36">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(detailReq.items || []).map((it, i) => {
                    const st = (it as any).currentStatus || (STATUS_CONFIG[detailReq.status]?.label || detailReq.status);
                    return (
                      <tr key={it.id || i} className="hover:bg-slate-50">
                        <td className="py-2 px-2.5 text-center font-mono text-slate-400">{i + 1}</td>
                        <td className="py-2 px-2.5 font-medium text-slate-800">{it.name}</td>
                        <td className="py-2 px-2.5 text-center text-slate-600">{it.unit || '-'}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-slate-700">
                          {Number(it.quantity || 0).toLocaleString('vi-VN')}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-indigo-700">
                          {Number((it as any).actualVolume ?? it.quantity ?? 0).toLocaleString('vi-VN')}
                        </td>
                        <td className="py-2 px-2 text-slate-700 whitespace-nowrap">
                          {(it as any).expectedDate ? formatDate((it as any).expectedDate) : (detailReq.neededDate ? formatDate(detailReq.neededDate) : '-')}
                        </td>
                        <td className="py-2 px-2 text-slate-600 truncate max-w-[150px]" title={(it as any).supplierNote || ''}>
                          {(it as any).supplierNote || '-'}
                        </td>
                        <td className="py-2 px-2 text-slate-600">
                          {(it as any).attachmentUrl ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewDoc({
                                  url: (it as any).attachmentUrl,
                                  title: `${(it as any).docType ? `[${(it as any).docType}] ` : ''}${(it as any).attachmentName || 'Xem hồ sơ'}`,
                                });
                              }}
                              className="inline-flex items-center justify-center p-1 rounded hover:bg-blue-50 text-primary cursor-pointer"
                              title={`${(it as any).docType ? `[${(it as any).docType}] ` : ''}${(it as any).attachmentName || 'Xem hồ sơ'}`}
                            >
                              <span className="material-symbols-outlined text-[18px]">description</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <span className={`inline-block whitespace-nowrap px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${
                            st === 'Đã có hàng'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : st === 'Đang giao hàng'
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : st === 'Từ chối'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}>
                            {st}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 text-[11px] text-slate-600" onClick={(e) => e.stopPropagation()}>
                          <AuditInfoCell
                            updatedBy={(it as any).updatedBy || (detailReq as any).updatedBy || (detailReq.status === 'CHECKED_WAITING_APPROVAL' ? detailReq.checkerName : undefined)}
                            updatedAt={(it as any).updatedAt || detailReq.updatedAt}
                            projectCode={detailReq.projectCode}
                            itemTitle={it.materialName}
                          />
                        </td>
                        <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1">
                            {(canCheck(detailReq) || ((isHighestLevelPerson(currentUser) || detailReq.checkerId === currentUser?.id) && st === 'Chưa đặt hàng')) && !['Chờ duyệt', 'Đã duyệt', 'Đang đặt hàng', 'Đang giao hàng', 'Đã có hàng', 'Từ chối'].includes(st) && !['Chờ duyệt', 'Đã duyệt', 'CHECKED_WAITING_APPROVAL', 'PENDING_APPROVAL', 'APPROVED', 'ORDERED', 'DELIVERED', 'REJECTED'].includes(detailReq.status || '') && !(detailReq as any).checkedAt && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextItems = (detailReq.items || []).map((x, xi) =>
                                    (x.id ? x.id === it.id : xi === i)
                                      ? { ...x, currentStatus: 'Chờ duyệt', updatedBy: currentUser?.name || currentUser?.username || 'KT', updatedAt: new Date().toISOString() }
                                      : x
                                  );
                                  await (api as any).purchaseRequests?.update?.(detailReq.id, { items: nextItems });
                                  setDetailReq({ ...detailReq, items: nextItems });
                                  const actor = currentUser?.name || currentUser?.username || 'KT';
                                  const targets = Array.from(new Set([detailReq.requesterId, detailReq.requesterName, detailReq.reviewerId, detailReq.reviewerName].filter(Boolean))) as string[];
                                  const msg = `${actor} đã xác nhận kiểm tra "${it.materialName}" trong phiếu [${detailReq.code}]`;
                                  useRealtimeStore.getState().addNotification({
                                    title: 'Cập nhật phiếu mua hàng',
                                    message: msg,
                                    type: 'info',
                                    targetUserIds: targets,
                                    link: `/projects/${detailReq.projectCode || ''}/cost-plan`,
                                  } as any);
                                  pushToUsers(targets, 'Cập nhật phiếu mua hàng', msg, { projectCode: detailReq.projectCode, requestId: detailReq.id });
                                  await onRefresh?.();
                                  window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
                                }}
                                className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                Xác nhận KT
                              </button>
                            )}
                            {(canApprove(detailReq) || (st === 'Chờ duyệt' && (isHighestLevelPerson(currentUser) || detailReq.reviewerId === currentUser?.id))) && st !== 'Đang đặt hàng' && st !== 'Từ chối' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextItems = (detailReq.items || []).map((x, xi) =>
                                    (x.id ? x.id === it.id : xi === i)
                                      ? { ...x, currentStatus: 'Đang đặt hàng', updatedBy: currentUser?.name || currentUser?.username || 'Duyệt', updatedAt: new Date().toISOString() }
                                      : x
                                  );
                                  await (api as any).purchaseRequests?.update?.(detailReq.id, { items: nextItems });
                                  setDetailReq({ ...detailReq, items: nextItems });
                                  const actor = currentUser?.name || currentUser?.username || 'Duyệt';
                                  const targets = Array.from(new Set([detailReq.requesterId, detailReq.requesterName, detailReq.checkerId, detailReq.checkerName].filter(Boolean))) as string[];
                                  const msg = `${actor} đã duyệt mua "${it.materialName}" trong phiếu [${detailReq.code}]`;
                                  useRealtimeStore.getState().addNotification({
                                    title: 'Duyệt phiếu mua hàng',
                                    message: msg,
                                    type: 'success',
                                    targetUserIds: targets,
                                    link: `/projects/${detailReq.projectCode || ''}/cost-plan`,
                                  } as any);
                                  pushToUsers(targets, 'Duyệt phiếu mua hàng', msg, { projectCode: detailReq.projectCode, requestId: detailReq.id });
                                  await onRefresh?.();
                                  window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
                                }}
                                className="px-2 py-0.5 rounded bg-[#002060] hover:bg-blue-900 text-white text-[10.5px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                Duyệt
                              </button>
                            )}
                            {(((canCheck(detailReq) || ((isHighestLevelPerson(currentUser) || detailReq.checkerId === currentUser?.id) && st === 'Chưa đặt hàng')) && !['Chờ duyệt', 'Đang đặt hàng', 'Đang giao hàng', 'Đã có hàng', 'Từ chối'].includes(st)) || ((canApprove(detailReq) || (st === 'Chờ duyệt' && (isHighestLevelPerson(currentUser) || detailReq.reviewerId === currentUser?.id))) && !['Đang đặt hàng', 'Đang giao hàng', 'Đã có hàng', 'Từ chối'].includes(st))) && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextItems = (detailReq.items || []).map((x, xi) =>
                                    (x.id ? x.id === it.id : xi === i)
                                      ? { ...x, currentStatus: 'Từ chối', updatedBy: currentUser?.name || currentUser?.username || 'Người duyệt', updatedAt: new Date().toISOString() }
                                      : x
                                  );
                                  await (api as any).purchaseRequests?.update?.(detailReq.id, { items: nextItems });
                                  setDetailReq({ ...detailReq, items: nextItems });
                                  await onRefresh?.();
                                  window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
                                }}
                                title="Từ chối mục này"
                                className="p-0.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[13px]">close</span>
                              </button>
                            )}
                            {st === 'Đang đặt hàng' && onMarkOrdered && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOrderConfirmingReq(detailReq);
                                }}
                                className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                Đặt hàng
                              </button>
                            )}
                            {st === 'Đang giao hàng' && onConfirmReceipt && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReceiptConfirmingReq(detailReq);
                                }}
                                className="px-2 py-0.5 rounded bg-teal-600 hover:bg-teal-700 text-white text-[10.5px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                Nhận hàng
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {Array.isArray((detailReq as any).auditLogs) && (detailReq as any).auditLogs.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-700">Lịch sử xử lý</div>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-40 overflow-y-auto text-[11px]">
                  {(detailReq as any).auditLogs.map((log: any, idx: number) => (
                    <div key={idx} className="px-3 py-1.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-800">{log.actorName || 'Hệ thống'}</span>
                        <span className="text-slate-600"> — {log.action}</span>
                        {log.note && <span className="text-slate-400 italic"> ({log.note})</span>}
                      </div>
                      <span className="text-slate-400 whitespace-nowrap">
                        {log.timestamp ? formatDate(log.timestamp) : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setDetailReq(null)}
                className="px-4 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
          {previewDoc && (
        <Modal
          isOpen={!!previewDoc}
          onClose={() => setPreviewDoc(null)}
          title={previewDoc.title}
          size="2xl"
          icon="description"
        >
          <div className="p-3">
            {/\.(png|jpe?g|gif|webp|bmp|svg)(\?.*)?$/i.test(previewDoc.url) ? (
              <div className="flex justify-center bg-slate-50 rounded-lg p-2 max-h-[75vh] overflow-auto">
                <img src={previewDoc.url} alt={previewDoc.title} className="max-w-full max-h-[70vh] object-contain rounded" />
              </div>
            ) : (
              <iframe
                src={previewDoc.url}
                title={previewDoc.title}
                className="w-full h-[75vh] rounded-lg border border-slate-200 bg-white"
              />
            )}
          </div>
        </Modal>
      )}
    </Modal>
      )}
      {previewDoc && (
        <Modal
          isOpen={!!previewDoc}
          onClose={() => setPreviewDoc(null)}
          title={previewDoc.title}
          size="2xl"
          icon="description"
        >
          <div className="p-3">
            {/\.(png|jpe?g|gif|webp|bmp|svg)(\?.*)?$/i.test(previewDoc.url) ? (
              <div className="flex justify-center bg-slate-50 rounded-lg p-2 max-h-[75vh] overflow-auto">
                <img src={previewDoc.url} alt={previewDoc.title} className="max-w-full max-h-[70vh] object-contain rounded" />
              </div>
            ) : (
              <iframe
                src={previewDoc.url}
                title={previewDoc.title}
                className="w-full h-[75vh] rounded-lg border border-slate-200 bg-white"
              />
            )}
          </div>
        </Modal>
      )}
    </Modal>
  );
};
