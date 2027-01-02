import React, { useState, useMemo, useRef } from 'react';
import { Modal, MODAL_Z_INDEX } from '../common/Modal';
import { CustomSelect } from '../common/CustomSelect';
import { StandardFilterToolbar } from '../common/StandardFilterToolbar';
import { RowActionMenu } from '../common/RowActionMenu';
import { StatusTransitionPill } from '../common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
import { AuditInfoCell } from '../common/AuditInfoCell';
import { PurchaseRequest, PurchaseRequestStatus } from '../../types';
import { hasPermission } from '../../services/authStore';
import { isHighestLevelPerson } from '../../utils/taskPermission';
import { api } from '../../services/apiSupabase';
import { supabase } from '../../lib/supabase';
import { uploadAttachment } from '../../utils/fileUploadHelper';
import { useRealtimeStore } from '../../services/realtimeStore';
import { pushToUsers } from '../../services/notificationDispatchService';
import { ConfirmPurchaseOrderModal, PurchaseOrderConfirmationData } from './ConfirmPurchaseOrderModal';
import { ConfirmGoodsReceiptModal, GoodsReceiptConfirmationData } from './ConfirmGoodsReceiptModal';
import { PurchasePaymentModal } from './PurchasePaymentModal';
import {
  PURCHASE_STATUS_META,
  canApprovePurchase,
  canCheckPurchase,
  canOrderPurchase,
  canReconcilePurchase,
  canReceivePurchase,
  canReceivePurchaseItem,
  canRejectOrPausePurchase,
  emitPurchaseRequestUpdated,
  getPurchasePaymentStatusMeta,
  getPurchaseStatusMeta,
  transitionPurchaseRequestRpc,
  confirmPurchaseGoodsReceiptRpc,
} from '../../services/purchaseRequestService';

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
  onApproveByChecker?: (req: PurchaseRequest, note?: string) => Promise<void>;
  onApproveByReviewer?: (req: PurchaseRequest, note?: string) => Promise<void>;
  onReject?: (req: PurchaseRequest, note?: string) => Promise<void>;
  onMarkOrdered?: (req: PurchaseRequest, confirmationData?: PurchaseOrderConfirmationData) => Promise<void>;
  onConfirmReceipt?: (req: PurchaseRequest, receiptData: GoodsReceiptConfirmationData) => Promise<void>;
  onRefresh?: () => void;
  loading?: boolean;
  initialDetailReq?: PurchaseRequest | null;
}

const STATUS_CONFIG: Record<string, { label: string; badge: string; icon: string }> = PURCHASE_STATUS_META;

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
  initialDetailReq = null,
}) => {
  const [selectedReq, setSelectedReq] = useState<PurchaseRequest | null>(null);
  const [detailReq, setDetailReq] = useState<PurchaseRequest | null>(initialDetailReq);

  React.useEffect(() => {
    if (initialDetailReq) setDetailReq(initialDetailReq);
  }, [initialDetailReq]);
  const [rejectItemTarget, setRejectItemTarget] = useState<{ item?: any; index?: number; isBulk?: boolean } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [selectedItemKeys, setSelectedItemKeys] = useState<string[]>([]);
  const [isEditingPurchase, setIsEditingPurchase] = useState(false);
  const [editNeededDate, setEditNeededDate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editItemPrices, setEditItemPrices] = useState<Record<string, string>>({});
  const [editItemVats, setEditItemVats] = useState<Record<string, number>>({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isUploadingSuppUnc, setIsUploadingSuppUnc] = useState(false);
  const isSubmittingRef = useRef(false);

  const purchasingPlans = useRealtimeStore((s) => s.purchasingPlans);
  const materialPlans = useRealtimeStore((s) => s.materialPlans);

  const resolveItemPricing = React.useCallback(
    (it: any, req?: PurchaseRequest | null) => {
      const qty = Number(it?.actualVolume ?? it?.orderedQuantity ?? it?.quantity ?? 0);
      const savedUnitPrice = Number(it?.unitPrice || 0);
      const savedVat =
        it?.vatPercent !== undefined
          ? Number(it.vatPercent)
          : it?.vatRate !== undefined
          ? Number(it.vatRate)
          : undefined;
      const savedTotal = Number(it?.totalAmount || 0);

      if (savedUnitPrice > 0 || savedTotal > 0) {
        const unitPrice = savedUnitPrice > 0 ? savedUnitPrice : qty > 0 ? Math.round(savedTotal / qty) : 0;
        const vatPercent = savedVat ?? 0;
        const totalAmount = savedTotal > 0 ? savedTotal : Math.round(qty * unitPrice * (1 + vatPercent / 100));
        return { unitPrice, vatPercent, totalAmount, isFromPlan: false };
      }

      const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const itemName = norm(it?.name || it?.materialName);
      const itemStt = norm(it?.stt);
      const mpId = String(it?.materialPlanId || it?.id || '');
      const projCode = req?.projectCode;

      const matchedPurch = purchasingPlans.find((p) => {
        if (projCode && p.projectCode && p.projectCode !== projCode) return false;
        if (mpId && (p.materialPlanId === mpId || p.id === mpId)) return true;
        return Boolean(itemName && norm(p.content) === itemName && norm(p.stt) === itemStt);
      });
      const matchedPlan = materialPlans.find((m) => {
        if (projCode && m.projectCode && m.projectCode !== projCode) return false;
        if (mpId && m.id === mpId) return true;
        return Boolean(itemName && norm(m.jobContent) === itemName && norm(m.stt) === itemStt);
      });

      const planUnitPrice = Number(matchedPurch?.unitPrice || matchedPlan?.unitPrice || 0);
      if (planUnitPrice > 0) {
        const vatPercent =
          savedVat ??
          (matchedPurch?.vatRate !== undefined
            ? Number(matchedPurch.vatRate)
            : (matchedPlan as any)?.vatRate !== undefined
            ? Number((matchedPlan as any).vatRate)
            : 0);
        const totalAmount = Math.round(qty * planUnitPrice * (1 + vatPercent / 100));
        return { unitPrice: planUnitPrice, vatPercent, totalAmount, isFromPlan: true };
      }

      return { unitPrice: 0, vatPercent: savedVat ?? 0, totalAmount: 0, isFromPlan: false };
    },
    [purchasingPlans, materialPlans]
  );

  React.useEffect(() => {
    setSelectedItemKeys([]);
    setIsEditingPurchase(false);
    setEditNeededDate(detailReq?.neededDate ? String(detailReq.neededDate).slice(0, 10) : '');
    setEditNotes(detailReq?.note || '');
  }, [detailReq?.id]);

  React.useEffect(() => {
    if (!detailReq?.id) return;
    let cancelled = false;
    api.purchaseRequests.getById(detailReq.id).then((fresh) => {
      if (!cancelled && fresh) {
        setDetailReq((prev) => (prev && prev.id === fresh.id && Number(fresh.version ?? 0) >= Number(prev.version ?? 0) ? fresh : prev));
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [detailReq?.id]);

  React.useEffect(() => {
    if (!detailReq) return;
    const fresh = requests.find((r) => r.id === detailReq.id);
    if (fresh && Number(fresh.version ?? 0) >= Number(detailReq.version ?? 0)) {
      setDetailReq(fresh);
    }
  }, [requests, detailReq?.id]);
  const [previewDoc, setPreviewDoc] = useState<{ url: string; title: string } | null>(null);
  const [orderConfirmingReq, setOrderConfirmingReq] = useState<PurchaseRequest | null>(null);
  const [receiptConfirmingReq, setReceiptConfirmingReq] = useState<PurchaseRequest | null>(null);
  const [paymentModalReq, setPaymentModalReq] = useState<{
    req: PurchaseRequest;
    defaultAmount?: number;
    documentId?: string;
    itemId?: string;
    itemName?: string;
  } | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [openDocRowId, setOpenDocRowId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [requesterFilter, setRequesterFilter] = useState('ALL');

  const requesterOptions = useMemo(() => {
    const unique = Array.from(new Set(requests.map((r) => r.requesterName).filter(Boolean))).sort();
    return [{ value: 'ALL', label: 'Tất cả' }, ...unique.map((name) => ({ value: name, label: name }))];
  }, [requests]);

  const filteredRequests = useMemo(() => {
    let list = requests;
    if (statusFilter !== 'ALL') {
      list = list.filter((r) => r.status === statusFilter);
    }
    if (requesterFilter !== 'ALL') {
      list = list.filter((r) => r.requesterName === requesterFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        (r.requestCode || '').toLowerCase().includes(q) ||
        (r.requesterName || '').toLowerCase().includes(q) ||
        (r.items || []).some((it: any) => (it.materialName || it.name || '').toLowerCase().includes(q))
    );
  }, [requests, statusFilter, requesterFilter, searchQuery]);

  const isSelfCreatorReq = (req: PurchaseRequest) => {
    if (!currentUser || !req) return false;
    if (req.creatorId && currentUser.id && String(req.creatorId) === String(currentUser.id)) return true;
    if (req.creatorName && currentUser.name && req.creatorName.trim().toLowerCase() === currentUser.name.trim().toLowerCase()) return true;
    return false;
  };

  const canCheck = (req: PurchaseRequest) => {
    if (req.status !== 'PENDING_CHECK') return false;
    if (isHighestLevelPerson(currentUser)) return true;
    if (isSelfCreatorReq(req)) return false;
    return req.checkerId === currentUser?.id;
  };

  const canApprove = (req: PurchaseRequest) => {
    if (req.status !== 'CHECKED_WAITING_APPROVAL') return false;
    if (isHighestLevelPerson(currentUser)) return true;
    if (isSelfCreatorReq(req)) return false;
    return req.reviewerId === currentUser?.id;
  };

  const FINAL_ITEM_STATUSES = ['Đang đặt hàng', 'Đang giao', 'Đang giao hàng', 'Đã có hàng', 'Đã nhận đủ', 'Từ chối'];

  const canUserApproveItems = (req: PurchaseRequest) => {
    if (!['PENDING_CHECK', 'CHECKED_WAITING_APPROVAL', 'RE_APPROVAL_REQUIRED'].includes(req.status)) {
      return false;
    }
    if (isHighestLevelPerson(currentUser)) return true;
    if (isSelfCreatorReq(req)) return false;
    if (canApprove(req) || canApprovePurchase(req, currentUser)) return true;
    return req.reviewerId === currentUser?.id;
  };

  const computeNextRequestStatus = (items: any[], currentStatus: PurchaseRequestStatus): PurchaseRequestStatus => {
    if (!items || items.length === 0) return currentStatus;
    if (['ORDERED', 'PARTIAL_RECEIVED', 'RECEIVED', 'DOCUMENT_RECONCILIATION', 'COMPLETED'].includes(currentStatus)) {
      return currentStatus;
    }
    const allRejected = items.every((x: any) => x.currentStatus === 'Từ chối');
    if (allRejected) return 'REJECTED';
    const allFinalized = items.every((x: any) => FINAL_ITEM_STATUSES.includes(x.currentStatus || ''));
    const hasApproved = items.some((x: any) => ['Đang đặt hàng', 'Đang giao', 'Đang giao hàng', 'Đã có hàng', 'Đã nhận đủ'].includes(x.currentStatus || ''));
    if (allFinalized && hasApproved) return 'APPROVED';
    return currentStatus;
  };

  const handleItemDecision = async (mode: 'approve' | 'reject', targetKeys: string[], reasonText?: string) => {
    if (!detailReq || targetKeys.length === 0 || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsActionLoading(true);
    setActionError(null);
    try {
      const actor = currentUser?.name || currentUser?.username || 'Duyệt';
      const nowIso = new Date().toISOString();
      const targetSet = new Set(targetKeys);
      const affectedNames: string[] = [];
      const itemsPatch: any[] = [];

      const nextItems = (detailReq.items || []).map((x: any, xi: number) => {
        const key = String(x.id || xi);
        if (!targetSet.has(key)) return x;
        affectedNames.push(x.materialName || x.name || `Mục ${xi + 1}`);
        const itemId = String(x.id || x.materialPlanId || '');
        if (mode === 'approve') {
          if (itemId) {
            itemsPatch.push({
              id: itemId,
              itemStatus: 'Đang đặt hàng',
              approvedQuantity: Number(x.approvedQuantity ?? x.requestedQuantity ?? x.quantity ?? 0),
            });
          }
          return {
            ...x,
            currentStatus: 'Đang đặt hàng',
            updatedBy: actor,
            updatedAt: nowIso,
          };
        }
        if (itemId) {
          itemsPatch.push({
            id: itemId,
            itemStatus: 'Từ chối',
            supplierNote: `Từ chối: ${reasonText}`,
            note: `Từ chối: ${reasonText}`,
            rejectReason: reasonText,
          });
        }
        return {
          ...x,
          currentStatus: 'Từ chối',
          rejectReason: reasonText,
          supplierNote: `Từ chối: ${reasonText}`,
          updatedBy: actor,
          updatedAt: nowIso,
        };
      });

      const nextReqStatus = computeNextRequestStatus(nextItems, detailReq.status);
      const rpcAction =
        nextReqStatus === 'APPROVED'
          ? 'APPROVE'
          : nextReqStatus === 'REJECTED'
          ? 'REJECT'
          : 'UPDATE_ITEMS';

      const updated = await transitionPurchaseRequestRpc({
        requestId: detailReq.id,
        action: rpcAction,
        expectedVersion: detailReq.version,
        note: mode === 'reject' ? reasonText : undefined,
        itemsPatch,
      });
      setDetailReq(updated);
      setSelectedItemKeys((prev) => prev.filter((k) => !targetSet.has(k)));

      const targets = Array.from(new Set([detailReq.creatorId, detailReq.creatorName, detailReq.checkerId, detailReq.checkerName].filter(Boolean))) as string[];
      const namesPreview = affectedNames.slice(0, 3).join(', ') + (affectedNames.length > 3 ? ` (+${affectedNames.length - 3} mục)` : '');
      const title = mode === 'approve' ? 'Duyệt phiếu mua hàng' : 'Từ chối mua hàng';
      const msg = mode === 'approve'
        ? `${actor} đã duyệt mua "${namesPreview}" trong phiếu [${detailReq.code}]`
        : `${actor} đã từ chối "${namesPreview}" trong phiếu [${detailReq.code}]. Lý do: ${reasonText}`;

      useRealtimeStore.getState().addNotification({
        title,
        message: msg,
        type: `purchasing_update:::${detailReq.projectCode || ''}`,
        targetUserIds: targets,
        senderId: currentUser?.id || '',
        senderName: actor,
        link: `/projects/${detailReq.projectCode || ''}/cost-plan`,
      } as any);
      pushToUsers(targets, title, msg, { projectCode: detailReq.projectCode, requestId: detailReq.id });
      await onRefresh?.();
      window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
    } catch (err: any) {
      setActionError(err?.message || 'Lỗi xử lý mục vật tư');
    } finally {
      isSubmittingRef.current = false;
      setIsActionLoading(false);
    }
  };

  const handleAction = async (action: 'check' | 'approve' | 'reject' | 'order', req: PurchaseRequest) => {
    if (action === 'order') {
      // Lấy bản ghi mới nhất từ DB trước khi mở modal xác nhận đặt hàng để tránh lệch version
      const latest = await api.purchaseRequests.getById(req.id).catch(() => null);
      const target = latest || req;
      if (latest && detailReq?.id === req.id) setDetailReq(latest);
      setOrderConfirmingReq(target);
      return;
    }

    setProcessingId(req.id);
    setActionError(null);
    try {
      if (action === 'check') {
        if (onApproveByChecker) await onApproveByChecker(req, actionNote);
        else {
          const updated = await transitionPurchaseRequestRpc({ requestId: req.id, action: 'CHECK', expectedVersion: req.version, note: actionNote || undefined });
          if (detailReq?.id === req.id) setDetailReq(updated);
        }
      } else if (action === 'approve') {
        if (onApproveByReviewer) await onApproveByReviewer(req, actionNote);
        else {
          const updated = await transitionPurchaseRequestRpc({ requestId: req.id, action: 'APPROVE', expectedVersion: req.version, note: actionNote || undefined });
          if (detailReq?.id === req.id) setDetailReq(updated);
        }
      } else if (action === 'reject') {
        if (onReject) await onReject(req, actionNote);
        else {
          const updated = await transitionPurchaseRequestRpc({ requestId: req.id, action: 'REJECT', expectedVersion: req.version, note: actionNote || undefined });
          if (detailReq?.id === req.id) setDetailReq(updated);
        }
      }
      setActionNote('');
      setSelectedReq(null);
    } catch (err: any) {
      const msg = String(err?.message || 'Lỗi khi xử lý yêu cầu mua hàng!');
      if (msg.includes('version') || msg.includes('làm mới') || msg.includes('tải lại')) {
        const latest = await api.purchaseRequests.getById(req.id).catch(() => null);
        if (latest && detailReq?.id === req.id) setDetailReq(latest);
        await onRefresh?.();
      }
      setActionError(msg);
    } finally {
      setProcessingId(null);
    }
  };

  const handleConfirmOrderWithVolumes = async (confirmData: PurchaseOrderConfirmationData) => {
    if (!orderConfirmingReq) return;
    setProcessingId(orderConfirmingReq.id);
    setActionError(null);
    let latestOrderedReq: PurchaseRequest | null = null;
    try {
      if (onMarkOrdered) {
        await onMarkOrdered(orderConfirmingReq, confirmData);
        const fresh = await api.purchaseRequests.getById(orderConfirmingReq.id).catch(() => null);
        if (fresh) {
          latestOrderedReq = fresh;
          if (detailReq?.id === orderConfirmingReq.id) setDetailReq(fresh);
        }
        await onRefresh?.();
      } else {
        const itemsPatch = confirmData.items
          .filter((ci) => ci.selected !== false)
          .map((ci) => ({
            id: ci.id,
            itemStatus: 'Đang giao',
            orderedQuantity: Number(ci.actualVolume || 0),
            remainingQuantity: Number(ci.actualVolume || 0),
            supplierName: ci.supplierNote || '',
            note: ci.supplierNote || '',
            unitPrice: Number(ci.unitPrice || 0),
            preVatAmount: Number(ci.preVatAmount || 0),
            vatRate: Number(ci.vatRate || 0),
            vatPercent: Number(ci.vatRate || 0),
            vatAmount: Number(ci.vatAmount || 0),
            totalAmount: Number(ci.totalAmount || 0),
            paidAmount: Number(ci.paidAmount || 0),
            paymentTerms: ci.paymentTerms || 'PREPAID',
            expectedDate: ci.expectedDate || confirmData.expectedDate || null,
            docType: ci.docType || 'Đơn đặt hàng (PO)',
            attachmentUrl: ci.attachmentUrl || null,
            attachmentName: ci.attachmentName || null,
          }));
        const totalAmt = itemsPatch.reduce((s, x) => s + Number(x.totalAmount || 0), 0);
        const updated = await transitionPurchaseRequestRpc({
          requestId: orderConfirmingReq.id,
          action: 'ORDER',
          expectedVersion: orderConfirmingReq.version,
          note: confirmData.supplierNote || 'Xác nhận đặt hàng',
          itemsPatch,
          poData: {
            poCode: `PO-${orderConfirmingReq.code}`,
            supplierName: confirmData.supplierNote || itemsPatch[0]?.supplierName || '',
            totalAmount: totalAmt,
            expectedDate: confirmData.expectedDate || orderConfirmingReq.neededDate,
            docUrl: itemsPatch[0]?.attachmentUrl || undefined,
            docName: itemsPatch[0]?.attachmentName || undefined,
          },
        });
        if (detailReq?.id === orderConfirmingReq.id) setDetailReq(updated);
        latestOrderedReq = updated;
        setOrderConfirmingReq(updated);
        // Đồng bộ giá & VAT sang bảng project_purchasing nếu có liên kết
        try {
          const storeState = useRealtimeStore.getState();
          const plans = storeState.purchasingPlans || [];
          const reqItems = orderConfirmingReq.items || [];
          for (const ci of confirmData.items.filter((x) => x.selected !== false)) {
            const origItem = reqItems.find((r: any) => r.id === ci.id);
            const matchedPlan = plans.find((p: any) =>
              p.projectCode === orderConfirmingReq.projectCode &&
              ((origItem?.materialPlanId && p.materialPlanId === origItem.materialPlanId) ||
               (origItem?.stt && p.stt === origItem.stt))
            );
            if (matchedPlan && Number(ci.totalAmount || 0) > 0) {
              storeState.updatePurchasingPlan(matchedPlan.id, {
                unitPrice: Number(ci.unitPrice || 0),
                vatRate: Number(ci.vatRate || 0),
                vatAmount: Number(ci.vatAmount || 0),
                totalAmount: Number(ci.totalAmount || 0),
                prepayAmount: Number(ci.paidAmount || 0),
              } as any);
            }
          }
        } catch {}
        const projObj = useRealtimeStore.getState().projects.find(p => p.code === orderConfirmingReq.projectCode || p.id === orderConfirmingReq.projectCode);
        const memberIds = Array.isArray((projObj as any)?.members) ? (projObj as any).members.map((m: any) => m.id || m.userId || m) : [];
        const targets = Array.from(new Set([
          orderConfirmingReq.creatorId, orderConfirmingReq.checkerId, orderConfirmingReq.reviewerId,
          (projObj as any)?.managerId, (projObj as any)?.directorId, ...memberIds
        ].filter(Boolean))) as string[];
        const actor = currentUser?.name || currentUser?.username || 'Mua hàng';
        pushToUsers(targets, 'Cập nhật đặt hàng', `${actor} đã xác nhận đặt hàng đơn [${orderConfirmingReq.code}]`, { projectCode: orderConfirmingReq.projectCode, requestId: orderConfirmingReq.id });
        await onRefresh?.();
      }
      const orderedItems = confirmData.items.filter((i) => i.selected !== false);
      let remainingToPayAfterOrder = 0;
      let syncedDocumentId: string | undefined = orderConfirmingReq.inputDocumentId;
      if (orderedItems.length > 0) {
        try {
          const storeState = useRealtimeStore.getState();
          const projObj = storeState.projects.find((p) => p.code === orderConfirmingReq.projectCode || p.id === orderConfirmingReq.projectCode);
          const projCode = projObj?.code || orderConfirmingReq.projectCode || '';

          const checklistItems = orderedItems.map((item) => {
            const qty = Number((item as any).actualVolume ?? (item as any).orderedQty ?? (item as any).requestedQty ?? 0);
            const price = Number((item as any).unitPrice ?? 0);
            const vat = Number((item as any).vatRate ?? 0);
            const preVatAmt = Number((item as any).preVatAmount ?? Math.round(qty * price)) || 0;
            const vatAmt = Number((item as any).vatAmount ?? Math.round((preVatAmt * vat) / 100)) || 0;
            const itemTotal = Number((item as any).totalAmount ?? preVatAmt + vatAmt) || 0;
            const itemFiles = item.attachmentUrl
              ? String(item.attachmentUrl).split(' | ').map((s) => s.trim()).filter(Boolean)
              : [];
            return {
              id: `po-${orderConfirmingReq.id}-${item.id}`,
              itemType: 'CUSTOM' as const,
              title: `${item.docType || 'Đơn đặt hàng (PO)'} - ${item.name} (SL: ${qty} · ${itemTotal.toLocaleString('vi-VN')} đ)`,
              isRequired: true,
              status: (itemFiles.length > 0 ? 'DA_TAI_LEN' : 'CHUA_CO') as 'DA_TAI_LEN' | 'CHUA_CO',
              fileUrls: itemFiles,
              notes: item.supplierNote || '',
              _preVat: preVatAmt,
              _vatAmt: vatAmt,
              _total: itemTotal,
              _paid: Number((item as any).paidAmount ?? 0) || 0,
            };
          });

          const sumBeforeTax = checklistItems.reduce((s, c) => s + c._preVat, 0);
          const sumVat = checklistItems.reduce((s, c) => s + c._vatAmt, 0);
          const sumTotalRaw = checklistItems.reduce((s, c) => s + c._total, 0);
          const sumPaid = checklistItems.reduce((s, c) => s + c._paid, 0);
          const sumTotal = Math.max(sumTotalRaw, sumPaid);
          remainingToPayAfterOrder = Math.max(0, sumTotal - sumPaid);
          const allFileUrls = Array.from(new Set(checklistItems.flatMap((c) => c.fileUrls || [])));
          const cleanChecklist = checklistItems.map(({ _preVat, _vatAmt, _total, _paid, ...rest }) => rest);

          const existingDoc = (storeState.documentTracks || []).find(
            (d) => d.flowType === 'input' && d.contractNo === orderConfirmingReq.code
          );

          const supplierLabel =
            orderedItems.map((i) => i.supplierNote).filter(Boolean).join(', ') ||
            confirmData.supplierNote ||
            'NCC';

          if (!existingDoc) {
            const filesDoneCount = cleanChecklist.filter((c) => (c.fileUrls?.length || 0) > 0).length;
            const docStatus =
              filesDoneCount === cleanChecklist.length
                ? 'Đã duyệt'
                : filesDoneCount > 0
                ? 'Đang xử lý'
                : 'Chờ bổ sung chứng từ';

            const docPayload = {
              ...((currentUser as any)?.companyId ? { companyId: (currentUser as any).companyId } : {}),
              projectCode: projCode,
              flowType: 'input' as const,
              docType: orderedItems[0]?.docType || 'Đơn đặt hàng (PO)',
              docStatus,
              contractNo: orderConfirmingReq.code,
              contractName: `Đơn đặt hàng [${orderConfirmingReq.code}] (${orderedItems.length} mục vật tư)`,
              company: supplierLabel,
              sendDate: new Date().toISOString().split('T')[0],
              beforeTaxAmount: sumBeforeTax,
              vatRate: sumBeforeTax > 0 ? Math.round((sumVat / sumBeforeTax) * 100) : 0,
              vatAmount: sumVat,
              totalAmount: sumTotal,
              paidAmount: sumPaid,
              contractValue: sumTotal,
              prepayAmount: sumPaid,
              prepayPercent: sumTotal > 0 ? Math.round((sumPaid / sumTotal) * 10000) / 100 : 0,
              paymentStatus: sumTotal > 0 && sumPaid >= sumTotal ? 'Đã thanh toán' : sumPaid > 0 ? 'Thanh toán 1 phần' : 'Chưa thanh toán',
              fileUrls: allFileUrls,
              checklist: cleanChecklist,
              notes: confirmData.supplierNote || `Tự động đồng bộ từ đặt hàng ${orderConfirmingReq.code}`,
            };
            const createdDoc = await storeState.addDocumentTrack(docPayload as any);
            if ((createdDoc as any)?.id) syncedDocumentId = (createdDoc as any).id;
          } else {
            syncedDocumentId = existingDoc.id;
            const existingChecklist = Array.isArray(existingDoc.checklist) ? [...existingDoc.checklist] : [];
            const existingIds = new Set(existingChecklist.map((c) => c.id));
            let addedBeforeTax = 0;
            let addedVat = 0;
            let addedTotal = 0;
            let addedPaid = 0;

            checklistItems.forEach((ci) => {
              const { _preVat, _vatAmt, _total, _paid, ...cleanCi } = ci;
              const idx = existingChecklist.findIndex((ec) => ec.id === cleanCi.id);
              if (idx >= 0) {
                const prevFiles = Array.isArray(existingChecklist[idx].fileUrls) ? existingChecklist[idx].fileUrls || [] : [];
                const mergedFiles = Array.from(new Set([...prevFiles, ...(cleanCi.fileUrls || [])]));
                existingChecklist[idx] = {
                  ...existingChecklist[idx],
                  ...cleanCi,
                  fileUrls: mergedFiles,
                  status: mergedFiles.length > 0 ? 'DA_TAI_LEN' : existingChecklist[idx].status,
                };
              } else {
                existingChecklist.push(cleanCi);
                if (!existingIds.has(cleanCi.id)) {
                  addedBeforeTax += _preVat;
                  addedVat += _vatAmt;
                  addedTotal += _total;
                  addedPaid += _paid;
                }
              }
            });

            const mergedFileUrls = Array.from(
              new Set([
                ...(Array.isArray(existingDoc.fileUrls) ? existingDoc.fileUrls : []),
                ...allFileUrls,
              ])
            );
            const filesDoneCount = existingChecklist.filter((c) => (c.fileUrls?.length || 0) > 0).length;
            const nextDocStatus =
              filesDoneCount === existingChecklist.length && existingChecklist.length > 0
                ? 'Đã duyệt'
                : mergedFileUrls.length > 0
                ? 'Đang xử lý'
                : 'Chờ bổ sung chứng từ';

            const nextDocTotal = Math.max(Number(existingDoc.totalAmount ?? existingDoc.contractValue ?? 0) + addedTotal, Number(existingDoc.paidAmount ?? existingDoc.prepayAmount ?? 0) + addedPaid);
            const nextDocPaid = Number(existingDoc.paidAmount ?? existingDoc.prepayAmount ?? 0) + addedPaid;
            await storeState.updateDocumentTrack(existingDoc.id, {
              checklist: existingChecklist,
              fileUrls: mergedFileUrls,
              docStatus: nextDocStatus,
              beforeTaxAmount: Number((existingDoc as any).beforeTaxAmount || 0) + addedBeforeTax,
              vatAmount: Number((existingDoc as any).vatAmount || 0) + addedVat,
              totalAmount: nextDocTotal,
              paidAmount: nextDocPaid,
              contractValue: nextDocTotal,
              prepayAmount: nextDocPaid,
            } as any);
          }
        } catch (docErr) {
          console.error('[Đặt hàng -> Hồ sơ] Lỗi đồng bộ hồ sơ tổng:', docErr);
        }
      }
      if (orderConfirmingReq) {
        const actor = currentUser?.name || currentUser?.username || 'Mua hàng';
        const targets = Array.from(new Set([orderConfirmingReq.creatorId, orderConfirmingReq.creatorName, orderConfirmingReq.checkerId, orderConfirmingReq.checkerName, orderConfirmingReq.reviewerId, orderConfirmingReq.reviewerName].filter(Boolean))) as string[];
        const orderedNames = confirmData.items.filter(i => i.selected !== false).map(i => i.name).filter(Boolean).join(', ');
        const msg = `${actor} đã xác nhận đặt hàng ${orderedNames ? `"${orderedNames}" ` : ''}trong phiếu [${orderConfirmingReq.code}]`;
        useRealtimeStore.getState().addNotification({
          title: 'Đặt hàng vật tư',
          message: msg,
          type: `purchasing_update:::${orderConfirmingReq.projectCode || ''}`,
          targetUserIds: targets,
          senderId: currentUser?.id || '',
          senderName: actor,
          link: `/projects/${orderConfirmingReq.projectCode || ''}/cost-plan`,
        } as any);
        pushToUsers(targets, 'Đặt hàng vật tư', msg, { projectCode: orderConfirmingReq.projectCode, requestId: orderConfirmingReq.id });
      }
      let nextDetailSnapshot: PurchaseRequest | null = null;
      if (detailReq && detailReq.id === orderConfirmingReq.id) {
        const ciMap = new Map(confirmData.items.map(ci => [ci.id, ci]));
        nextDetailSnapshot = {
          ...(latestOrderedReq || detailReq),
          items: ((latestOrderedReq || detailReq).items || []).map(it => {
            const ci = ciMap.get(it.id);
            if (!ci || ci.selected === false) return it;
            return {
              ...it,
              currentStatus: 'Đang giao hàng',
              actualVolume: ci.actualVolume,
              orderedQuantity: ci.actualVolume,
              unitPrice: ci.unitPrice ?? (it as any).unitPrice,
              vatPercent: ci.vatRate ?? (it as any).vatPercent,
              totalAmount: ci.totalAmount ?? (it as any).totalAmount,
              paidAmount: ci.paidAmount ?? (it as any).paidAmount,
              paymentTerms: ci.paymentTerms ?? (it as any).paymentTerms,
              expectedDate: ci.expectedDate,
              supplierNote: ci.supplierNote,
              docType: ci.docType,
              attachmentUrl: ci.attachmentUrl,
              attachmentName: ci.attachmentName,
            };
          }),
        };
        setDetailReq(nextDetailSnapshot);
      }
      const orderReqForPayment = latestOrderedReq || nextDetailSnapshot || orderConfirmingReq;
      setOrderConfirmingReq(null);
      if (remainingToPayAfterOrder > 0) {
        setPaymentModalReq({
          req: orderReqForPayment,
          defaultAmount: remainingToPayAfterOrder,
          documentId: syncedDocumentId,
        });
      }
    } catch (err: any) {
      const msg = String(err?.message || 'Lỗi khi xác nhận đặt hàng!');
      if (orderConfirmingReq) {
        const latest = await api.purchaseRequests.getById(orderConfirmingReq.id).catch(() => null);
        if (latest) {
          if (detailReq?.id === latest.id) setDetailReq(latest);
          await onRefresh?.();
          if (!canOrderPurchase(latest, currentUser)) {
            setOrderConfirmingReq(null);
            setActionError('Phiếu đã được cập nhật trạng thái bởi người khác. Dữ liệu vừa được làm mới.');
            return;
          }
          setOrderConfirmingReq(latest);
        }
      }
      alert(msg);
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <>
    <Modal
      isOpen={isOpen && !(initialDetailReq && detailReq)}
      onClose={onClose}
      title="Danh sách Yêu cầu Mua hàng"
      size="2xl"
      noPadding
      icon="list_alt"
      headerContent={
        <div className="hidden sm:flex items-center gap-2 text-xs ml-auto">
          {useUIStore.getState().modalLayoutMode === 'enterprise' && (
            <StatusTransitionPill
              fromLabel="YCMH"
              toLabel={`${filteredRequests.length} phiếu`}
              tone="blue"
            />
          )}
          <StandardFilterToolbar
            popoverAlign="right"
            className="!p-0 !border-0 !shadow-none !bg-transparent"
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Tìm mã đơn, vật tư, người lập..."
            selectFilters={[
              {
                id: 'status',
                label: 'Trạng thái',
                value: statusFilter,
                onChange: setStatusFilter,
                options: [
                  { value: 'ALL', label: 'Tất cả' },
                  ...Object.entries(STATUS_CONFIG).map(([k, v]) => ({ value: k, label: v.label })),
                ],
              },
              {
                id: 'requester',
                label: 'Người lập',
                value: requesterFilter,
                onChange: setRequesterFilter,
                options: requesterOptions,
              },
            ]}
            onResetFilters={() => {
              setSearchQuery('');
              setStatusFilter('ALL');
              setRequesterFilter('ALL');
            }}
          />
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
            {filteredRequests.length} yêu cầu
          </span>
        </div>
      }
    >
      <div className="space-y-1.5">

        {/* Bảng danh sách yêu cầu */}
        <div className="overflow-x-auto max-h-[60vh] table-scrollbar custom-scrollbar">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-2 px-2.5 w-10 text-center">STT</th>
                <th className="py-2 px-2.5 w-28">Mã đơn</th>
                <th className="py-2 px-2.5 min-w-[140px]">Vật tư đề xuất</th>
                <th className="py-2 px-2.5 w-28">Người lập</th>
                <th className="py-2 px-2.5 w-28">Cấp duyệt</th>
                <th className="py-2 px-2.5 w-24 text-center">Hạn cần</th>
                <th className="py-2 px-2.5 w-28 text-center">Trạng thái</th>
                <th className="py-2 px-2.5 w-32 text-center">Thanh toán</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 italic">
                    Chưa có yêu cầu mua hàng nào được tạo.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((req, idx) => {
                  const reqItems = req.items || [];
                  const totalItems = reqItems.length;
                  const allRejected = totalItems > 0 && reqItems.every((it: any) => it.currentStatus === 'Từ chối');
                  const cfg = allRejected ? (STATUS_CONFIG.REJECTED || STATUS_CONFIG.PENDING_CHECK) : (STATUS_CONFIG[req.status] || STATUS_CONFIG.PENDING_CHECK);
                  const receivedCount = reqItems.filter((it: any) => it.currentStatus === 'Đã có hàng').length;
                  const orderedCount = reqItems.filter((it: any) => it.currentStatus === 'Đang giao hàng').length;
                  const orderingCount = reqItems.filter((it: any) => it.currentStatus === 'Đang đặt hàng').length;
                  const waitingApproveCount = reqItems.filter((it: any) => it.currentStatus === 'Chờ duyệt').length;
                  const statusLabel =
                    totalItems > 1 && receivedCount > 0 && receivedCount < totalItems
                      ? `Đã có hàng (${receivedCount}/${totalItems})`
                      : totalItems > 1 && orderedCount > 0 && orderedCount < totalItems
                        ? `Đang giao hàng (${orderedCount}/${totalItems})`
                        : totalItems > 1 && orderingCount > 0 && orderingCount < totalItems
                          ? `Đang đặt hàng (${orderingCount}/${totalItems})`
                          : totalItems > 1 && waitingApproveCount > 0 && waitingApproveCount < totalItems
                            ? `Chờ duyệt (${waitingApproveCount}/${totalItems})`
                            : cfg.label;
                  const isProcessing = processingId === req.id;
                  const eligibleCheck = canCheck(req);
                  const eligibleApprove = canApprove(req);

                  return (
                    <tr
                      key={req.id}
                      onClick={() => setDetailReq(req)}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="py-2 px-2.5 text-center font-sans tabular-nums font-bold text-slate-500">{idx + 1}</td>
                      <td className="py-2 px-2.5 font-sans tabular-nums font-bold text-primary">
                        <button
                          type="button"
                          onClick={() => setDetailReq(req)}
                          className="hover:underline text-left cursor-pointer"
                          title="Xem chi tiết đơn mua hàng"
                        >
                          {req.code}
                        </button>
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
                        <div className="text-[11px] text-slate-500">{formatDate(req.createdAt)}</div>
                      </td>
                      <td className="py-2 px-2.5 text-[11px] whitespace-nowrap">
                        <div><span className="text-slate-500">KT:</span> <b>{req.checkerName || '-'}</b></div>
                        <div><span className="text-slate-500">Duyệt:</span> <b>{req.reviewerName || '-'}</b></div>
                      </td>
                      <td className="py-2 px-2.5 text-center font-semibold text-slate-700">
                        {req.neededDate ? formatDate(req.neededDate) : '-'}
                      </td>
                      <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                        <span className={`inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap ${cfg.badge}`}>
                          <span className="material-symbols-outlined text-[13px]">{cfg.icon}</span>
                          <span>{statusLabel}</span>
                        </span>
                      </td>
                      <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                        {(() => {
                          const payMeta = getPurchasePaymentStatusMeta(req.paymentStatus, req.paymentFlowType);
                          const paidAmt = Number(req.paidAmount || 0);
                          return (
                            <div className="inline-flex flex-col items-center gap-0.5">
                              <span className={`inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap ${payMeta.badge}`}>
                                <span className="material-symbols-outlined text-[12px]">{payMeta.icon}</span>
                                <span>{payMeta.label}</span>
                              </span>
                              {paidAmt > 0 && (
                                <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                                  {paidAmt.toLocaleString('vi-VN')} đ
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>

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
      {receiptConfirmingReq && (
        <ConfirmGoodsReceiptModal
          isOpen={!!receiptConfirmingReq}
          onClose={() => setReceiptConfirmingReq(null)}
          request={receiptConfirmingReq}
          onConfirm={async (data) => {
            try {
              if (onConfirmReceipt) {
                await onConfirmReceipt(receiptConfirmingReq, data);
                const fresh = await api.purchaseRequests.getById(receiptConfirmingReq.id).catch(() => null);
                if (fresh && detailReq?.id === receiptConfirmingReq.id) {
                  setDetailReq(fresh);
                }
                await onRefresh?.();
                setReceiptConfirmingReq(null);
                return;
              }
              const payloadItems = data.items
                .filter((ri) => ri.selected !== false && Number(ri.receivedQuantity || 0) > 0)
                .map((ri) => ({
                  id: ri.id,
                  receivedQuantity: Number(ri.receivedQuantity || 0),
                  specs: ri.specs || '',
                  note: ri.note || '',
                }));
              const updatedReq = await confirmPurchaseGoodsReceiptRpc({
                requestId: receiptConfirmingReq.id,
                expectedVersion: receiptConfirmingReq.version,
                receivedDate: data.receivedDate,
                warehouseMode: data.warehouseMode,
                note: data.receiverNote,
                items: payloadItems,
              });
              if (detailReq && detailReq.id === receiptConfirmingReq.id) {
                setDetailReq(updatedReq);
              }
              const store = useRealtimeStore.getState();
              await store.fetchMaterials();
              const projObj = store.projects.find(p => p.code === receiptConfirmingReq.projectCode || p.id === receiptConfirmingReq.projectCode);
              const memberIds = Array.isArray((projObj as any)?.members) ? (projObj as any).members.map((m: any) => m.id || m.userId || m) : [];
              const targets = Array.from(new Set([
                receiptConfirmingReq.creatorId, receiptConfirmingReq.checkerId, receiptConfirmingReq.reviewerId,
                (projObj as any)?.managerId, (projObj as any)?.directorId, ...memberIds
              ].filter(Boolean))) as string[];
              const actor = currentUser?.name || currentUser?.username || 'Thủ kho';
              const allDone = updatedReq.status === 'RECEIVED';
              pushToUsers(
                targets,
                allDone ? 'Đã nhận đủ & nhập kho' : 'Đã nhận hàng một phần',
                `${actor} đã xác nhận nhận hàng đơn [${receiptConfirmingReq.code}]`,
                { projectCode: receiptConfirmingReq.projectCode, requestId: receiptConfirmingReq.id }
              );
              await onRefresh?.();
              setReceiptConfirmingReq(null);
            } catch (err: any) {
              const msg = String(err?.message || '');
              if (/version\s+\d+\s*!=\s*\d+/i.test(msg) || msg.includes('Phiếu đã được cập nhật')) {
                const latest = await api.purchaseRequests.getById(receiptConfirmingReq.id).catch(() => null);
                if (latest) {
                  setReceiptConfirmingReq(latest);
                  if (detailReq?.id === latest.id) setDetailReq(latest);
                  await onRefresh?.();
                  throw new Error(`${msg} Đã tự động cập nhật phiên bản mới nhất (v${latest.version}), vui lòng bấm xác nhận lại.`);
                }
              }
              throw err;
            }
          }}
        />
      )}
      {/* Modal xem chi tiết đơn mua hàng (từng vật tư, trạng thái, lịch sử) */}
      {detailReq && !orderConfirmingReq && !receiptConfirmingReq && (
        <Modal
          isOpen={!!detailReq}
          noPadding
          zIndexClass="z-[10060]"
          onClose={() => {
            setDetailReq(null);
            if (initialDetailReq) onClose();
          }}
          title={`Chi tiết Yêu cầu Mua hàng [${detailReq.code}]`}
          size="2xl"
          icon="receipt_long"
        >
          <div className="p-4 space-y-3">
            {/* Timeline trạng thái chuẩn */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white border border-slate-200 rounded text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['PENDING_CHECK', 'CHECKED_WAITING_APPROVAL', 'APPROVED', 'ORDERED', 'RECEIVED', 'COMPLETED'] as const).map((step, idx, arr) => {
                  const stepOrder = ['PENDING_CHECK', 'CHECKED_WAITING_APPROVAL', 'APPROVED', 'ORDERED', 'PARTIAL_RECEIVED', 'RECEIVED', 'DOCUMENT_RECONCILIATION', 'COMPLETED'];
                  const curIdx = stepOrder.indexOf(detailReq.status);
                  const sIdx = stepOrder.indexOf(step);
                  const isReceivedReady = detailReq.status === 'RECEIVED';
                  const passed = curIdx > sIdx || (isReceivedReady && step === 'RECEIVED');
                  const active =
                    (detailReq.status === step && !isReceivedReady) ||
                    (step === 'ORDERED' && detailReq.status === 'PARTIAL_RECEIVED') ||
                    (step === 'COMPLETED' && isReceivedReady);
                  const labels: Record<string, string> = {
                    PENDING_CHECK: '1. Kiểm tra KT',
                    CHECKED_WAITING_APPROVAL: '2. Phê duyệt',
                    APPROVED: '3. Đặt hàng',
                    ORDERED: '4. Thanh toán',
                    RECEIVED: '5. Nhận hàng & Nhập kho',
                    COMPLETED: '6. Hoàn tất',
                  };
                  return (
                    <React.Fragment key={step}>
                      <span className={`px-1 py-0.5 font-semibold ${
                        active
                          ? 'text-[#002060] font-extrabold underline underline-offset-4'
                          : passed
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                      }`}>
                        {labels[step]}
                      </span>
                      {idx < arr.length - 1 && <span className="text-slate-300">→</span>}
                    </React.Fragment>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {(() => {
                  const payMeta = getPurchasePaymentStatusMeta(detailReq.paymentStatus, detailReq.paymentFlowType);
                  const resolvedTotals = (detailReq.items || []).map((it: any) => resolveItemPricing(it, detailReq));
                  const totalOrder = resolvedTotals.reduce((s, r) => s + r.totalAmount, 0);
                  const hasEstimatedFromPlan = resolvedTotals.some((r) => r.isFromPlan && r.totalAmount > 0);
                  const paidAmt = Number(detailReq.paidAmount || 0);
                  return (
                    <>
                      <span className={`font-bold inline-flex items-center gap-1 ${payMeta.badge}`}>
                        <span className="material-symbols-outlined text-[13px]">{payMeta.icon}</span>
                        <span>{payMeta.label}</span>
                        {totalOrder > 0 && (
                          <span className="ml-1 font-sans tabular-nums text-[11px]">
                            {paidAmt > 0
                              ? `(${paidAmt.toLocaleString('vi-VN')} / ${totalOrder.toLocaleString('vi-VN')} đ)`
                              : `(Tổng${hasEstimatedFromPlan ? ' DT' : ''}: ${totalOrder.toLocaleString('vi-VN')} đ)`}
                          </span>
                        )}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className={`font-bold ${getPurchaseStatusMeta(detailReq.status).badge}`}>
                        {getPurchaseStatusMeta(detailReq.status).label}
                      </span>
                      {(paidAmt > 0 || detailReq.paymentStatus === 'PAID_BY_ACCOUNTANT' || detailReq.paymentStatus === 'SELF_PAID_UNDER_5M' || detailReq.paymentStatus === 'PARTIAL_PAID') &&
                        (isHighestLevelPerson(currentUser) ||
                          hasPermission(currentUser, 'PROCESS_FUND_TRANSFER')) && (
                          <label className="ml-1 px-2 py-0.5 rounded border border-[#002060] bg-white hover:bg-blue-50 text-[11px] font-bold text-[#002060] inline-flex items-center gap-1 cursor-pointer">
                            <span className="material-symbols-outlined text-[13px]">upload_file</span>
                            <span>{isUploadingSuppUnc ? 'Đang tải...' : 'Bổ sung UNC'}</span>
                            <input
                              type="file"
                              accept="image/*,.pdf"
                              disabled={isUploadingSuppUnc}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file || !detailReq) return;
                                setIsUploadingSuppUnc(true);
                                try {
                                  const res = await uploadAttachment(file, 'purchase_unc');
                                  await supabase.from('purchase_request_history').insert({
                                    purchase_request_id: detailReq.id,
                                    action: 'PAYMENT_SYNC',
                                    actor_id: currentUser?.id || '',
                                    actor_name: currentUser?.name || currentUser?.username || 'Kế toán',
                                    actor_role: currentUser?.title || currentUser?.role || 'Kế toán',
                                    prev_status: detailReq.status,
                                    next_status: detailReq.status,
                                    reason: `Bổ sung chứng từ UNC: ${file.name}`,
                                    attachment_url: res.url,
                                  });
                                  const fresh = await api.purchaseRequests.getById(detailReq.id).catch(() => null);
                                  if (fresh) setDetailReq(fresh);
                                  onRefresh?.();
                                } catch (err) {
                                  console.error('Lỗi bổ sung UNC YCMH:', err);
                                } finally {
                                  setIsUploadingSuppUnc(false);
                                }
                              }}
                              className="hidden"
                            />
                          </label>
                        )}
                      {(detailReq.status === 'PENDING_CHECK' || detailReq.status === 'CHECKED_WAITING_APPROVAL') &&
                        (isHighestLevelPerson(currentUser) || detailReq.creatorId === currentUser?.id) && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditNeededDate(detailReq.neededDate ? String(detailReq.neededDate).slice(0, 10) : '');
                              setEditNotes(detailReq.note || '');
                              const nextPrices: Record<string, string> = {};
                              const nextVats: Record<string, number> = {};
                              (detailReq.items || []).forEach((it: any, idx: number) => {
                                const k = String(it.id || idx);
                                const pricing = resolveItemPricing(it, detailReq);
                                nextPrices[k] = pricing.unitPrice > 0 ? String(Math.round(pricing.unitPrice)) : '';
                                nextVats[k] = pricing.vatPercent;
                              });
                              setEditItemPrices(nextPrices);
                              setEditItemVats(nextVats);
                              setIsEditingPurchase((v) => !v);
                            }}
                            className="ml-1 px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
                          >
                            {isEditingPurchase ? 'Đóng sửa' : 'Sửa phiếu'}
                          </button>
                        )}
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <div>
                <div className="text-slate-500 text-[11px] font-bold uppercase">Dự án</div>
                <div className="font-bold text-slate-800 mt-0.5">
                  {useRealtimeStore.getState().projects.find(p => p.code === detailReq.projectCode || p.id === detailReq.projectCode)?.name || detailReq.projectName || detailReq.projectCode}
                </div>
              </div>
              <div>
                <div className="text-slate-500 text-[11px] font-bold uppercase">Người lập</div>
                <div className="font-semibold text-slate-800 mt-0.5">{detailReq.creatorName}</div>
              </div>
              <div>
                <div className="text-slate-500 text-[11px] font-bold uppercase">KT / Duyệt</div>
                <div className="text-slate-700 mt-0.5">
                  KT: <b>{detailReq.checkerName || '-'}</b> • Duyệt: <b>{detailReq.reviewerName || '-'}</b>
                </div>
              </div>
              <div>
                <div className="text-slate-500 text-[11px] font-bold uppercase">Hạn cần</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {detailReq.neededDate ? formatDate(detailReq.neededDate) : '-'}
                </div>
              </div>
            </div>

            {isEditingPurchase && (
              <div className="p-3 bg-amber-50/40 border border-amber-200 rounded-lg space-y-2.5 text-xs">
                <div className="font-bold text-slate-800">Chỉnh sửa thông tin phiếu mua hàng ({detailReq.code})</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Hạn cần</label>
                    <input
                      type="date"
                      value={editNeededDate}
                      onChange={(e) => setEditNeededDate(e.target.value)}
                      className="h-8 w-full px-2.5 border border-slate-300 rounded bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Ghi chú phiếu</label>
                    <input
                      type="text"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="Nhập ghi chú..."
                      className="h-8 w-full px-2.5 border border-slate-300 rounded bg-white text-xs"
                    />
                  </div>
                </div>
                {(detailReq.items || []).length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-bold text-slate-700">Cập nhật đơn giá & VAT dự kiến theo vật tư</div>
                    <div className="max-h-40 overflow-y-auto border border-amber-200 bg-white divide-y divide-slate-100">
                      {(detailReq.items || []).map((it: any, idx: number) => {
                        const k = String(it.id || idx);
                        const qty = Number(it.actualVolume ?? it.orderedQuantity ?? it.quantity ?? 0);
                        const upVal = editItemPrices[k] ?? '';
                        const vatVal = editItemVats[k] ?? 0;
                        const upNum = Math.max(0, Number(String(upVal).replace(/[^\d.]/g, '')) || 0);
                        const totalVal = upNum > 0 ? Math.round(qty * upNum * (1 + vatVal / 100)) : 0;
                        const vatOptions = Array.from(new Set([0, 1, 5, 8, 10, vatVal])).sort((a, b) => a - b);
                        return (
                          <div key={k} className="grid grid-cols-12 items-center gap-2 px-2.5 py-1.5 text-[11px]">
                            <div className="col-span-5 truncate font-medium text-slate-800" title={it.name}>
                              <span className="font-sans tabular-nums text-slate-400 mr-1">{it.stt || idx + 1}.</span>
                              {it.name} <span className="text-slate-400">({qty} {it.unit || ''})</span>
                            </div>
                            <div className="col-span-3">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                placeholder="Đơn giá (đ)"
                                value={upVal}
                                onChange={(e) => setEditItemPrices((prev) => ({ ...prev, [k]: e.target.value }))}
                                className="h-7 w-full px-2 border border-slate-300 rounded text-right font-sans tabular-nums font-semibold text-slate-800"
                              />
                            </div>
                            <div className="col-span-2">
                              <CustomSelect
                                value={vatVal}
                                onChange={(e) => setEditItemVats((prev) => ({ ...prev, [k]: Number(e.target.value) || 0 }))}
                                className="h-7 w-full px-1.5 rounded-lg border border-slate-200 bg-white text-center font-sans tabular-nums text-xs font-medium text-slate-800"
                              >
                                {vatOptions.map((v) => (
                                  <option key={v} value={v}>VAT {v}%</option>
                                ))}
                              </CustomSelect>
                            </div>
                            <div className="col-span-2 text-right font-sans tabular-nums font-bold text-[#002060] whitespace-nowrap">
                              {totalVal > 0 ? `${totalVal.toLocaleString('vi-VN')} đ` : '-'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingPurchase(false)}
                    className="px-3 py-1 rounded border border-slate-300 bg-white text-slate-700 font-semibold cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={isSavingEdit}
                    onClick={async () => {
                      setIsSavingEdit(true);
                      try {
                        await supabase
                          .from('purchase_requests')
                          .update({
                            needed_date: editNeededDate || null,
                            note: editNotes.trim() || null,
                            updated_at: new Date().toISOString(),
                          })
                          .eq('id', detailReq.id);
                        const actorName = currentUser?.name || currentUser?.username || 'Nhân sự';
                        for (let idx = 0; idx < (detailReq.items || []).length; idx++) {
                          const it: any = (detailReq.items || [])[idx];
                          if (!it?.id) continue;
                          const k = String(it.id || idx);
                          const upNum = Math.max(0, Number(String(editItemPrices[k] ?? '').replace(/[^\d.]/g, '')) || 0);
                          const vatVal = editItemVats[k] ?? 0;
                          const qty = Number(it.actualVolume ?? it.orderedQuantity ?? it.quantity ?? 0);
                          const totalVal = upNum > 0 ? Math.round(qty * upNum * (1 + vatVal / 100)) : 0;
                          await supabase
                            .from('purchase_request_items')
                            .update({
                              unit_price: upNum,
                              vat_percent: vatVal,
                              total_amount: totalVal,
                              updated_by: actorName,
                              updated_at: new Date().toISOString(),
                            })
                            .eq('id', it.id);
                        }
                        await supabase.from('purchase_request_history').insert({
                          purchase_request_id: detailReq.id,
                          action: 'UPDATE',
                          actor_id: currentUser?.id || '',
                          actor_name: actorName,
                          actor_role: currentUser?.title || currentUser?.role || 'Nhân sự',
                          prev_status: detailReq.status,
                          next_status: detailReq.status,
                          reason: `Chỉnh sửa phiếu & đơn giá (Hạn cần: ${editNeededDate || '-'})`,
                        });
                        const fresh = await api.purchaseRequests.getById(detailReq.id).catch(() => null);
                        if (fresh) setDetailReq(fresh);
                        setIsEditingPurchase(false);
                        onRefresh?.();
                        const targetReq = fresh || detailReq;
                        emitPurchaseRequestUpdated({
                          requestId: targetReq.id,
                          projectCode: targetReq.projectCode,
                          status: targetReq.status,
                          version: targetReq.version,
                        });
                      } catch (err) {
                        console.error('Lỗi cập nhật phiếu mua hàng:', err);
                      } finally {
                        setIsSavingEdit(false);
                      }
                    }}
                    className="px-3 py-1 rounded bg-[#002060] text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    {isSavingEdit ? 'Đang lưu...' : 'Lưu thay đổi'}
                  </button>
                </div>
              </div>
            )}

            {(() => {
              const allItems = detailReq.items || [];
              const approvedCount = allItems.filter((x: any) => ['Đang đặt hàng', 'Đang giao hàng', 'Đã có hàng', 'Đã nhận đủ'].includes(x.currentStatus || '')).length;
              const rejectedCount = allItems.filter((x: any) => x.currentStatus === 'Từ chối').length;
              const pendingCount = Math.max(0, allItems.length - approvedCount - rejectedCount);
              const selectableKeys = allItems
                .map((x: any, xi: number) => ({ key: String(x.id || xi), st: (x as any).currentStatus || '' }))
                .filter((o) => !FINAL_ITEM_STATUSES.includes(o.st))
                .map((o) => o.key);
              const allSelectableChecked = selectableKeys.length > 0 && selectableKeys.every((k) => selectedItemKeys.includes(k));
              const showBulkApprove = canUserApproveItems(detailReq);
              const showBulkReject = showBulkApprove || canCheck(detailReq) || detailReq.checkerId === currentUser?.id;

              const estimatedTotalAll = allItems.reduce((s, it: any) => s + resolveItemPricing(it, detailReq).totalAmount, 0);
              const anyPlanFallback = allItems.some((it: any) => {
                const p = resolveItemPricing(it, detailReq);
                return p.isFromPlan && p.totalAmount > 0;
              });

              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                    <div className="flex items-center gap-3 font-semibold">
                      <span className="text-emerald-700">Đã duyệt: <b>{approvedCount}</b></span>
                      <span className="text-slate-300">|</span>
                      <span className="text-rose-600">Từ chối: <b>{rejectedCount}</b></span>
                      <span className="text-slate-300">|</span>
                      <span className="text-amber-700">Chờ: <b>{pendingCount}</b></span>
                      {estimatedTotalAll > 0 && (
                        <>
                          <span className="text-slate-300">|</span>
                          <span className="text-[#002060] font-sans tabular-nums">
                            Tổng tiền{anyPlanFallback ? ' (tham chiếu DT)' : ''}: <b>{estimatedTotalAll.toLocaleString('vi-VN')} đ</b>
                          </span>
                        </>
                      )}
                    </div>
                    {selectedItemKeys.length > 0 && (showBulkApprove || showBulkReject) && (
                      <div className="flex items-center gap-2">
                        {showBulkApprove && (
                          <button
                            type="button"
                            disabled={isActionLoading}
                            onClick={() => handleItemDecision('approve', selectedItemKeys)}
                            className="px-2.5 py-1 rounded bg-[#002060] hover:bg-blue-900 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            Duyệt {selectedItemKeys.length} mục đã chọn
                          </button>
                        )}
                        {showBulkReject && (
                          <button
                            type="button"
                            disabled={isActionLoading}
                            onClick={() => {
                              setRejectItemTarget({ isBulk: true });
                              setRejectReason('');
                            }}
                            className="px-2.5 py-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            Từ chối {selectedItemKeys.length} mục đã chọn
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    {/* Mobile Items List View (Master Spec Redesign) */}
                    <div className="md:hidden w-full bg-white divide-y divide-slate-200">
                      {(detailReq.items || []).map((it, i) => {
                        const st = (it as any).currentStatus || (STATUS_CONFIG[detailReq.status]?.label || detailReq.status);
                        const rowKey = String(it.id || i);
                        const isFinalRow = FINAL_ITEM_STATUSES.includes((it as any).currentStatus || '');
                        const isCheckedRow = selectedItemKeys.includes(rowKey);
                        const pricing = resolveItemPricing(it, detailReq);
                        const itemTotal = pricing.totalAmount;
                        const itemPaid = Number((it as any).paidAmount || 0);

                        let payLabel = '';
                        let payClass = 'text-slate-500';
                        if (detailReq.paymentStatus === 'PENDING_ACCOUNTANT' && (itemTotal <= 0 || itemPaid < itemTotal)) {
                          payLabel = 'Chờ KT TT (≥5tr)';
                          payClass = 'text-amber-700';
                        } else if (itemPaid > 0 && itemTotal > 0 && itemPaid < itemTotal) {
                          payLabel = 'TT một phần';
                          payClass = 'text-[#002060]';
                        } else if (itemPaid > 0 && (itemTotal <= 0 || itemPaid >= itemTotal)) {
                          payLabel = detailReq.paymentFlowType === 'ACCOUNTANT_OVER_5M' ? 'Đã TT (Kế toán)' : 'Đã tự TT (<5tr)';
                          payClass = 'text-emerald-700';
                        } else if (detailReq.paymentStatus === 'SELF_PAID_UNDER_5M') {
                          payLabel = 'Đã tự TT (<5tr)';
                          payClass = 'text-emerald-700';
                        } else if (detailReq.paymentStatus === 'PAID_BY_ACCOUNTANT') {
                          payLabel = 'Đã TT (Kế toán)';
                          payClass = 'text-emerald-700';
                        } else if (['Đang giao', 'Đang giao hàng', 'Nhận một phần', 'Đã có hàng', 'Đã nhận đủ'].includes(st)) {
                          payLabel = 'Chưa thanh toán';
                        }

                        return (
                          <div key={it.id || i} className={`p-3 space-y-2 relative ${isCheckedRow ? 'bg-blue-50/30' : ''}`}>
                            {/* Row 1: Checkbox + STT + Name + Badges */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-1.5 min-w-0 flex-1">
                                {(showBulkApprove || showBulkReject) && !isFinalRow && (
                                  <input
                                    type="checkbox"
                                    disabled={isFinalRow || isActionLoading}
                                    checked={isCheckedRow}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setSelectedItemKeys((prev) => Array.from(new Set([...prev, rowKey])));
                                      } else {
                                        setSelectedItemKeys((prev) => prev.filter((k) => k !== rowKey));
                                      }
                                    }}
                                    className="mt-0.5 rounded border-slate-300 text-[#002060] focus:ring-[#002060] cursor-pointer"
                                  />
                                )}
                                <span className="font-sans tabular-nums text-xs font-bold text-slate-500 shrink-0">#{(it as any).stt || i + 1}</span>
                                <h4 className="text-sm font-bold text-slate-900 leading-snug">
                                  {it.name}
                                </h4>
                              </div>

                              <div className="flex flex-col items-end gap-0.5 shrink-0">
                                <span className={`text-[11px] font-bold whitespace-nowrap ${
                                  st === 'Đã có hàng' || st === 'Đã nhận đủ'
                                    ? 'text-emerald-700'
                                    : st === 'Đang giao hàng'
                                    ? 'text-indigo-700'
                                    : st === 'Từ chối'
                                    ? 'text-rose-700'
                                    : 'text-amber-700'
                                }`}>
                                  {String(detailReq.status || '').startsWith('REJECTED') ? 'Từ chối' : st === 'Chưa đặt hàng' ? (detailReq.status === 'APPROVED' ? 'Đã duyệt mua' : detailReq.status === 'ORDERED' ? 'Đang giao hàng' : detailReq.status === 'RECEIVED' ? 'Đã có hàng' : detailReq.status === 'CHECKED_WAITING_APPROVAL' ? 'Chờ duyệt' : 'Chờ kiểm tra') : st}
                                </span>
                                {payLabel && (
                                  <span className={`text-[11px] font-semibold ${payClass}`}>
                                    {payLabel}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Row 2: Quantities, Unit, Unit Price, Total, Expected Date */}
                            <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600 font-medium tabular-nums">
                              <span>ĐVT: <b className="text-slate-800">{it.unit || '-'}</b></span>
                              <span>KL HĐ: <b className="text-slate-800">{(it as any).contractVolume ?? (it as any).planQuantity ?? '-'}</b></span>
                              <span>SL ĐX: <b className="text-slate-800">{Number(it.quantity || 0).toLocaleString('vi-VN')}</b></span>
                              <span>KL Mua: <b className="text-[#002060] font-bold">{Number((it as any).actualVolume ?? it.quantity ?? 0).toLocaleString('vi-VN')}</b></span>
                              <span>
                                Đơn giá:{' '}
                                <b className="text-slate-800">
                                  {pricing.unitPrice > 0
                                    ? `${pricing.unitPrice.toLocaleString('vi-VN')} đ${pricing.vatPercent > 0 ? ` (+${pricing.vatPercent}%)` : ''}${pricing.isFromPlan ? ' (DT)' : ''}`
                                    : '-'}
                                </b>
                              </span>
                              <span>
                                Thành tiền:{' '}
                                <b className="text-[#002060] font-bold">
                                  {pricing.totalAmount > 0 ? `${pricing.totalAmount.toLocaleString('vi-VN')} đ` : '-'}
                                </b>
                              </span>
                              {(it as any).expectedDate && (
                                <span className="inline-flex items-center gap-0.5 text-slate-500">
                                  <span className="material-symbols-outlined text-[13px] text-slate-500">calendar_today</span>
                                  <span>{formatDate((it as any).expectedDate)}</span>
                                </span>
                              )}
                            </div>

                            {/* Row 3: Model, Origin, Note, Attachments */}
                            {((it as any).model || (it as any).origin || (it as any).supplierNote || (it as any).attachmentUrl) && (
                              <div className="text-[11px] text-slate-500 space-y-0.5">
                                {((it as any).model || (it as any).origin) && (
                                  <div>
                                    {(it as any).model && <span>Mã hiệu: <strong className="text-slate-700">{(it as any).model}</strong></span>}
                                    {(it as any).model && (it as any).origin && <span> • </span>}
                                    {(it as any).origin && <span>Xuất xứ: <strong className="text-slate-700">{(it as any).origin}</strong></span>}
                                  </div>
                                )}
                                {(it as any).supplierNote && (
                                  <div className="italic truncate">
                                    NCC / Ghi chú: {(it as any).supplierNote}
                                  </div>
                                )}
                                {(it as any).attachmentUrl && (
                                  <div className="flex items-center gap-1 text-primary">
                                    <span className="material-symbols-outlined text-xs">attach_file</span>
                                    <a href={(it as any).attachmentUrl} target="_blank" rel="noreferrer" className="underline font-semibold">
                                      {(it as any).attachmentName || 'Xem hồ sơ đính kèm'}
                                    </a>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Row 4: Action Buttons (Left-Aligned, Full Item Actions) */}
                            <div className="flex items-center flex-wrap gap-1.5 pt-1.5 border-t border-slate-100">
                              {(isHighestLevelPerson(currentUser) || !isSelfCreatorReq(detailReq)) && (canCheck(detailReq) || ((isHighestLevelPerson(currentUser) || detailReq.checkerId === currentUser?.id) && st === 'Chưa đặt hàng')) && st === 'Chưa đặt hàng' && detailReq.status === 'PENDING_CHECK' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (isSubmittingRef.current) return;
                                    isSubmittingRef.current = true;
                                    setIsActionLoading(true);
                                    setActionError(null);
                                    try {
                                      const actor = currentUser?.name || currentUser?.username || 'KT';
                                      const nextItems = (detailReq.items || []).map((x, xi) =>
                                        (x.id ? x.id === it.id : xi === i)
                                          ? { ...x, currentStatus: 'Chờ duyệt' }
                                          : x
                                      );
                                      const allChecked = nextItems.every((x: any) => !['', 'Chưa đặt', 'Chưa đặt hàng', 'Chờ kiểm tra'].includes(x.currentStatus || ''));
                                      const itemId = String(it.id || (it as any).materialPlanId || '');
                                      const updated = await transitionPurchaseRequestRpc({
                                        requestId: detailReq.id,
                                        action: allChecked ? 'CHECK' : 'UPDATE_ITEMS',
                                        expectedVersion: detailReq.version,
                                        itemsPatch: itemId ? [{ id: itemId, itemStatus: 'Chờ duyệt' }] : [],
                                      });
                                      setDetailReq(updated);
                                      await onRefresh?.();
                                    } catch (err: any) {
                                      setActionError(err?.message || 'Lỗi xác nhận kiểm tra');
                                    } finally {
                                      isSubmittingRef.current = false;
                                      setIsActionLoading(false);
                                    }
                                  }}
                                  className="h-8 px-2.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                                >
                                  Xác nhận KT
                                </button>
                              )}

                              {canUserApproveItems(detailReq) && !FINAL_ITEM_STATUSES.includes(st) && (
                                <button
                                  type="button"
                                  disabled={isActionLoading}
                                  onClick={() => handleItemDecision('approve', [String(it.id || i)])}
                                  className="h-8 px-3 rounded bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                  Duyệt
                                </button>
                              )}

                              {!isSelfCreatorReq(detailReq) && (canUserApproveItems(detailReq) || canCheck(detailReq) || detailReq.checkerId === currentUser?.id) && !FINAL_ITEM_STATUSES.includes(st) && (
                                <button
                                  type="button"
                                  disabled={isActionLoading}
                                  onClick={() => {
                                    setRejectItemTarget({ item: it, index: i });
                                    setRejectReason('');
                                  }}
                                  className="h-8 px-2.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                  Từ chối
                                </button>
                              )}

                              {st === 'Đang đặt hàng' && ['APPROVED', 'ORDERED', 'PARTIAL_RECEIVED'].includes(detailReq.status) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOrderConfirmingReq(detailReq);
                                  }}
                                  className="h-8 px-3 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                                >
                                  Đặt hàng
                                </button>
                              )}

                              {(() => {
                                const isDeliveryStage = ['Đang giao', 'Đang giao hàng', 'Nhận một phần', 'Giao thiếu'].includes(st);
                                const isPostOrder = isDeliveryStage || ['Đã có hàng', 'Đã nhận đủ'].includes(st);
                                if (!isPostOrder) return null;
                                const canRecvItem = canReceivePurchaseItem(it, detailReq);
                                const isWaitingAccountant = detailReq.paymentStatus === 'PENDING_ACCOUNTANT' && (itemTotal <= 0 || itemPaid < itemTotal);
                                const itemRemaining = Math.max(0, itemTotal - itemPaid);

                                if (isDeliveryStage && !canRecvItem) {
                                  if (isWaitingAccountant) {
                                    return (
                                      <span className="h-8 px-2.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold inline-flex items-center">
                                        Chờ KT chi tiền
                                      </span>
                                    );
                                  }
                                  return (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPaymentModalReq({
                                          req: detailReq,
                                          defaultAmount: itemRemaining > 0 ? itemRemaining : undefined,
                                          documentId: detailReq.inputDocumentId,
                                          itemId: it.id,
                                          itemName: it.name,
                                        })
                                      }
                                      className="h-8 px-3 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <span className="material-symbols-outlined text-[13px]">payments</span>
                                      Yêu cầu thanh toán
                                    </button>
                                  );
                                }

                                const showPayMore = !isWaitingAccountant && (itemTotal > 0 ? itemRemaining > 0 : (it.paymentTerms === 'CREDIT' && itemPaid <= 0));
                                return (
                                  <>
                                    {isDeliveryStage && canRecvItem && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          const latest = await api.purchaseRequests.getById(detailReq.id).catch(() => null);
                                          if (latest) setDetailReq(latest);
                                          setReceiptConfirmingReq(latest || detailReq);
                                        }}
                                        className="h-8 px-3 rounded bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
                                      >
                                        Nhận hàng
                                      </button>
                                    )}
                                    {showPayMore && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPaymentModalReq({
                                            req: detailReq,
                                            defaultAmount: itemRemaining > 0 ? itemRemaining : undefined,
                                            documentId: detailReq.inputDocumentId,
                                            itemId: it.id,
                                            itemName: it.name,
                                          })
                                        }
                                        className="h-8 px-3 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                                      >
                                        <span className="material-symbols-outlined text-[13px]">payments</span>
                                        {isDeliveryStage ? 'Thanh toán' : 'Yêu cầu thanh toán'}
                                      </button>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                        </div>
                      );
                    })}
                  </div>

                    {/* Desktop Table View */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-2 text-center w-8">
                            <input
                              type="checkbox"
                              disabled={selectableKeys.length === 0 || isActionLoading}
                              checked={allSelectableChecked}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedItemKeys(selectableKeys);
                                else setSelectedItemKeys([]);
                              }}
                              title="Chọn tất cả mục chưa xử lý"
                              className="rounded border-slate-300 text-[#002060] focus:ring-[#002060] cursor-pointer"
                            />
                          </th>
                          <th className="py-2 px-2.5 text-center w-10">STT</th>
                    <th className="py-2 px-2.5">Tên vật tư / Thiết bị</th>
                    <th className="py-2 px-2.5 text-center w-16">ĐVT</th>
                    <th className="py-2 px-2 text-right w-16">KL HĐ</th>
                    <th className="py-2 px-2 w-24">Mã hiệu</th>
                    <th className="py-2 px-2 w-24">Xuất xứ</th>
                    <th className="py-2 px-2 text-right w-20">SL ĐX</th>
                    <th className="py-2 px-2 text-right w-20">KL Mua</th>
                    <th className="py-2 px-2 text-right w-28">Đơn giá</th>
                    <th className="py-2 px-2 text-right w-28">Thành tiền</th>
                    <th className="py-2 px-2 w-28">Ngày có hàng</th>
                    <th className="py-2 px-2 min-w-[120px]">NCC / Ghi chú</th>
                    <th className="py-2 px-2 min-w-[110px]">Hồ sơ</th>
                    <th className="py-2 px-2 text-center w-28">Trạng thái</th>
                    <th className="py-2 px-2.5 w-36">Người cập nhật</th>
                    <th className="py-2 px-2 text-center w-[56px]">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(detailReq.items || []).map((it, i) => {
                    const st = (it as any).currentStatus || (STATUS_CONFIG[detailReq.status]?.label || detailReq.status);
                    const rowKey = String(it.id || i);
                    const isFinalRow = FINAL_ITEM_STATUSES.includes((it as any).currentStatus || '');
                    const isCheckedRow = selectedItemKeys.includes(rowKey);
                    const desktopPricing = resolveItemPricing(it, detailReq);
                    return (
                      <tr key={it.id || i} className={`hover:bg-slate-50 ${isCheckedRow ? 'bg-blue-50/40' : ''}`}>
                        <td className="py-2 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            disabled={isFinalRow || isActionLoading}
                            checked={isCheckedRow}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedItemKeys((prev) => Array.from(new Set([...prev, rowKey])));
                              } else {
                                setSelectedItemKeys((prev) => prev.filter((k) => k !== rowKey));
                              }
                            }}
                            className="rounded border-slate-300 text-[#002060] focus:ring-[#002060] cursor-pointer disabled:opacity-40"
                          />
                        </td>
                        <td className="py-2 px-2.5 text-center font-sans tabular-nums text-slate-500 font-semibold">{(it as any).stt || i + 1}</td>
                        <td className="py-2 px-2.5 font-medium text-slate-800">{it.name}</td>
                        <td className="py-2 px-2.5 text-center text-slate-600">{it.unit || '-'}</td>
                        <td className="py-2 px-2 text-right font-sans tabular-nums text-slate-700">
                          {(it as any).contractVolume ?? (it as any).planQuantity ?? '-'}
                        </td>
                        <td className="py-2 px-2 text-slate-600">{(it as any).model || (it as any).code || '-'}</td>
                        <td className="py-2 px-2 text-slate-600">{(it as any).origin || '-'}</td>
                        <td className="py-2 px-2 text-right font-sans tabular-nums font-bold text-slate-700">
                          {Number(it.quantity || 0).toLocaleString('vi-VN')}
                        </td>
                        <td className="py-2 px-2 text-right font-sans tabular-nums font-bold text-indigo-700">
                          {Number((it as any).actualVolume ?? it.quantity ?? 0).toLocaleString('vi-VN')}
                        </td>
                        <td className="py-2 px-2 text-right font-sans tabular-nums whitespace-nowrap">
                          {desktopPricing.unitPrice > 0 ? (
                            <div className="flex flex-col items-end leading-tight">
                              <span className="font-semibold text-slate-800">
                                {desktopPricing.unitPrice.toLocaleString('vi-VN')} đ
                              </span>
                              {(desktopPricing.vatPercent > 0 || desktopPricing.isFromPlan) && (
                                <span className="text-[11px] text-slate-500">
                                  {desktopPricing.vatPercent > 0 ? `VAT ${desktopPricing.vatPercent}%` : ''}
                                  {desktopPricing.vatPercent > 0 && desktopPricing.isFromPlan ? ' · ' : ''}
                                  {desktopPricing.isFromPlan ? 'DT' : ''}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-sans tabular-nums font-bold text-[#002060] whitespace-nowrap">
                          {desktopPricing.totalAmount > 0 ? `${desktopPricing.totalAmount.toLocaleString('vi-VN')} đ` : '-'}
                        </td>
                        <td className="py-2 px-2 text-slate-700 whitespace-nowrap">
                          {(it as any).expectedDate ? formatDate((it as any).expectedDate) : (detailReq.neededDate ? formatDate(detailReq.neededDate) : '-')}
                        </td>
                        <td className="py-2 px-2 text-slate-600 truncate max-w-[150px]" title={(it as any).supplierNote || ''}>
                          {(it as any).supplierNote || '-'}
                        </td>
                        <td className="py-2 px-2 text-slate-600">
                          {(it as any).attachmentUrl ? (() => {
                            const urls = String((it as any).attachmentUrl).split(' | ').map(s => s.trim()).filter(Boolean);
                            const names = String((it as any).attachmentName || '').split(' | ').map(s => s.trim()).filter(Boolean);
                            const rowKey = `${detailReq.id}_${(it as any).id || (it as any).stt || (it as any).materialName || ''}`;
                            const docPrefix = (it as any).docType ? `[${(it as any).docType}] ` : '';
                            return (
                              <div className="relative inline-flex items-center">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (urls.length === 1) {
                                      setPreviewDoc({
                                        url: urls[0],
                                        title: `${docPrefix}${names[0] || 'Xem hồ sơ'}`,
                                      });
                                    } else {
                                      setOpenDocRowId((prev) => (prev === rowKey ? null : rowKey));
                                    }
                                  }}
                                  className="inline-flex items-center gap-0.5 p-1 rounded hover:bg-blue-50 text-primary cursor-pointer"
                                  title={urls.length === 1 ? `${docPrefix}${names[0] || 'Xem hồ sơ'}` : `${urls.length} tệp đính kèm`}
                                >
                                  <span className="material-symbols-outlined text-[18px]">description</span>
                                  {urls.length > 1 && (
                                    <span className="text-[11px] font-bold">({urls.length})</span>
                                  )}
                                </button>
                                {urls.length > 1 && openDocRowId === rowKey && (
                                  <>
                                    <div
                                      className="fixed inset-0 z-40"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenDocRowId(null);
                                      }}
                                    />
                                    <div className="absolute left-0 top-full mt-1 w-56 bg-white border border-slate-200 rounded-md py-1 z-50">
                                      {urls.map((u, uIdx) => {
                                        const fName = names[uIdx] || `File ${uIdx + 1}`;
                                        return (
                                          <button
                                            key={uIdx}
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setOpenDocRowId(null);
                                              setPreviewDoc({ url: u, title: `${docPrefix}${fName}` });
                                            }}
                                            className="w-full text-left px-2.5 py-1.5 text-[11px] text-slate-700 hover:bg-blue-50 hover:text-primary flex items-center gap-1.5 cursor-pointer"
                                          >
                                            <span className="material-symbols-outlined text-[14px] shrink-0">description</span>
                                            <span className="truncate">{fName}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </>
                                )}
                              </div>
                            );
                          })() : (
                            <span className="text-slate-500">-</span>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="flex flex-col items-center gap-0.5">
                            <span className={`inline-block whitespace-nowrap text-[11px] font-bold ${
                              st === 'Đã có hàng' || st === 'Đã nhận đủ'
                                ? 'text-emerald-700'
                                : st === 'Đang giao hàng'
                                ? 'text-indigo-700'
                                : st === 'Từ chối'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                            }`}>
                              {String(detailReq.status || '').startsWith('REJECTED') ? 'Từ chối' : st === 'Chưa đặt hàng' ? (detailReq.status === 'APPROVED' ? 'Đã duyệt mua' : detailReq.status === 'ORDERED' ? 'Đang giao hàng' : detailReq.status === 'RECEIVED' ? 'Đã có hàng' : detailReq.status === 'CHECKED_WAITING_APPROVAL' ? 'Chờ duyệt' : 'Chờ kiểm tra') : st}
                            </span>
                            {(() => {
                              const itemTotal = Number((it as any).totalAmount ?? (Number((it as any).unitPrice || 0) * Number((it as any).orderedQuantity || (it as any).quantity || 0))) || 0;
                              const itemPaid = Number((it as any).paidAmount || 0);
                              const isPostOrder = ['Đang giao', 'Đang giao hàng', 'Nhận một phần', 'Đã có hàng', 'Đã nhận đủ'].includes(st);
                              if (!isPostOrder && itemPaid <= 0 && !detailReq.paymentStatus) return null;

                              let payLabel = '';
                              let payClass = 'text-slate-500';
                              if (detailReq.paymentStatus === 'PENDING_ACCOUNTANT' && (itemTotal <= 0 || itemPaid < itemTotal)) {
                                payLabel = 'Chờ KT TT (≥5tr)';
                                payClass = 'text-amber-700';
                              } else if (itemPaid > 0 && itemTotal > 0 && itemPaid < itemTotal) {
                                payLabel = 'TT một phần';
                                payClass = 'text-[#002060]';
                              } else if (itemPaid > 0 && (itemTotal <= 0 || itemPaid >= itemTotal)) {
                                payLabel = detailReq.paymentFlowType === 'ACCOUNTANT_OVER_5M' ? 'Đã TT (Kế toán)' : 'Đã tự TT (<5tr)';
                                payClass = 'text-emerald-700';
                              } else if (detailReq.paymentStatus === 'SELF_PAID_UNDER_5M') {
                                payLabel = 'Đã tự TT (<5tr)';
                                payClass = 'text-emerald-700';
                              } else if (detailReq.paymentStatus === 'PAID_BY_ACCOUNTANT') {
                                payLabel = 'Đã TT (Kế toán)';
                                payClass = 'text-emerald-700';
                              } else if (isPostOrder) {
                                payLabel = 'Chưa thanh toán';
                              }

                              if (!payLabel) return null;
                              return (
                                <>
                                  <span className={`inline-block whitespace-nowrap text-[11px] font-semibold ${payClass}`}>
                                    {payLabel}
                                  </span>
                                  {itemPaid > 0 && (
                                    <span className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                      Đã TT: {itemPaid.toLocaleString('vi-VN')}{itemTotal > 0 ? ` / ${itemTotal.toLocaleString('vi-VN')}` : ''} đ
                                    </span>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-[11px] text-slate-600" onClick={(e) => e.stopPropagation()}>
                          <AuditInfoCell
                            updatedBy={(it as any).updatedBy || (detailReq as any).updatedBy || (detailReq.status === 'CHECKED_WAITING_APPROVAL' ? detailReq.checkerName : undefined)}
                            updatedAt={(it as any).updatedAt || detailReq.updatedAt}
                            projectCode={detailReq.projectCode}
                            itemTitle={it.materialName}
                            auditHistory={(() => {
                              const list = [
                                ...(Array.isArray((it as any).auditHistory) ? (it as any).auditHistory : []),
                                ...(Array.isArray((detailReq as any).auditHistory) ? (detailReq as any).auditHistory : []),
                              ];
                              return list.length > 0 ? list : undefined;
                            })()}
                          />
                        </td>
                        <td className="py-2 px-2 text-center w-[56px]" onClick={(e) => e.stopPropagation()}>
                          {(() => {
                            const canItemCheck =
                              (isHighestLevelPerson(currentUser) || !isSelfCreatorReq(detailReq)) &&
                              (canCheck(detailReq) || ((isHighestLevelPerson(currentUser) || detailReq.checkerId === currentUser?.id) && st === 'Chưa đặt hàng')) &&
                              st === 'Chưa đặt hàng' &&
                              detailReq.status === 'PENDING_CHECK';
                            const canItemApprove = canUserApproveItems(detailReq) && !FINAL_ITEM_STATUSES.includes(st);
                            const canItemReject =
                              !isSelfCreatorReq(detailReq) &&
                              (canUserApproveItems(detailReq) || canCheck(detailReq) || detailReq.checkerId === currentUser?.id) &&
                              !FINAL_ITEM_STATUSES.includes(st);
                            const canItemOrder = st === 'Đang đặt hàng' && ['APPROVED', 'ORDERED', 'PARTIAL_RECEIVED'].includes(detailReq.status);
                            const isDeliveryStage = ['Đang giao', 'Đang giao hàng', 'Nhận một phần', 'Giao thiếu'].includes(st);
                            const isPostOrder = isDeliveryStage || ['Đã có hàng', 'Đã nhận đủ'].includes(st);
                            const canRecvItem = isPostOrder && canReceivePurchaseItem(it, detailReq);
                            const itemTotal = Number((it as any).totalAmount ?? (Number((it as any).unitPrice || 0) * Number((it as any).orderedQuantity || (it as any).quantity || 0))) || 0;
                            const itemPaid = Number((it as any).paidAmount || 0);
                            const itemRemaining = Math.max(0, itemTotal - itemPaid);
                            const isWaitingAccountant = detailReq.paymentStatus === 'PENDING_ACCOUNTANT' && (itemTotal <= 0 || itemPaid < itemTotal);
                            const showPayAction =
                              isPostOrder &&
                              ((isDeliveryStage && !canRecvItem && !isWaitingAccountant) ||
                                (!isWaitingAccountant && (itemTotal > 0 ? itemRemaining > 0 : (it.paymentTerms === 'CREDIT' && itemPaid <= 0))));

                            const actionItems = [
                              {
                                key: 'check',
                                label: 'Xác nhận kiểm tra',
                                icon: 'fact_check',
                                hidden: !canItemCheck,
                                onClick: async () => {
                                  if (isSubmittingRef.current) return;
                                  isSubmittingRef.current = true;
                                  setIsActionLoading(true);
                                  setActionError(null);
                                  try {
                                    const actor = currentUser?.name || currentUser?.username || 'KT';
                                    const nextItems = (detailReq.items || []).map((x, xi) =>
                                      (x.id ? x.id === it.id : xi === i)
                                        ? { ...x, currentStatus: 'Chờ duyệt' }
                                        : x
                                    );
                                    const allChecked = nextItems.every((x: any) => !['', 'Chưa đặt', 'Chưa đặt hàng', 'Chờ kiểm tra'].includes(x.currentStatus || ''));
                                    const itemId = String(it.id || (it as any).materialPlanId || '');
                                    const updated = await transitionPurchaseRequestRpc({
                                      requestId: detailReq.id,
                                      action: allChecked ? 'CHECK' : 'UPDATE_ITEMS',
                                      expectedVersion: detailReq.version,
                                      itemsPatch: itemId ? [{ id: itemId, itemStatus: 'Chờ duyệt' }] : [],
                                    });
                                    setDetailReq(updated);
                                    const targets = Array.from(new Set([detailReq.creatorId, detailReq.creatorName, detailReq.reviewerId, detailReq.reviewerName].filter(Boolean))) as string[];
                                    const msg = `${actor} đã xác nhận kiểm tra "${it.materialName}" trong phiếu [${detailReq.code}]`;
                                    useRealtimeStore.getState().addNotification({
                                      title: 'Cập nhật phiếu mua hàng',
                                      message: msg,
                                      type: `purchasing_update:::${detailReq.projectCode || ''}`,
                                      targetUserIds: targets,
                                      senderId: currentUser?.id || '',
                                      senderName: actor,
                                      link: `/projects/${detailReq.projectCode || ''}/cost-plan`,
                                    } as any);
                                    pushToUsers(targets, 'Cập nhật phiếu mua hàng', msg, { projectCode: detailReq.projectCode, requestId: detailReq.id });
                                    await onRefresh?.();
                                    window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
                                  } catch (err: any) {
                                    setActionError(err?.message || 'Lỗi xác nhận kiểm tra mục vật tư');
                                  } finally {
                                    isSubmittingRef.current = false;
                                    setIsActionLoading(false);
                                  }
                                },
                              },
                              {
                                key: 'approve',
                                label: 'Duyệt mua',
                                icon: 'check_circle',
                                hidden: !canItemApprove,
                                disabled: isActionLoading,
                                onClick: () => handleItemDecision('approve', [String(it.id || i)]),
                              },
                              {
                                key: 'order',
                                label: 'Đặt hàng',
                                icon: 'shopping_cart',
                                hidden: !canItemOrder,
                                onClick: () => setOrderConfirmingReq(detailReq),
                              },
                              {
                                key: 'receive',
                                label: 'Nhận hàng',
                                icon: 'inventory',
                                hidden: !(isDeliveryStage && canRecvItem),
                                onClick: async () => {
                                  const latest = await api.purchaseRequests.getById(detailReq.id).catch(() => null);
                                  if (latest) setDetailReq(latest);
                                  setReceiptConfirmingReq(latest || detailReq);
                                },
                              },
                              {
                                key: 'pay',
                                label: isDeliveryStage && canRecvItem ? 'Thanh toán' : 'Yêu cầu thanh toán',
                                icon: 'payments',
                                hidden: !showPayAction,
                                onClick: () =>
                                  setPaymentModalReq({
                                    req: detailReq,
                                    defaultAmount: itemRemaining > 0 ? itemRemaining : undefined,
                                    documentId: detailReq.inputDocumentId,
                                    itemId: it.id,
                                    itemName: it.name,
                                  }),
                              },
                              {
                                key: 'reject',
                                label: 'Từ chối mục này',
                                icon: 'cancel',
                                danger: true,
                                hidden: !canItemReject,
                                disabled: isActionLoading,
                                onClick: () => {
                                  setRejectItemTarget({ item: it, index: i });
                                  setRejectReason('');
                                },
                              },
                            ];

                            if (isDeliveryStage && !canRecvItem && isWaitingAccountant) {
                              return (
                                <span className="text-[11px] font-bold text-amber-700 whitespace-nowrap">
                                  Chờ KT chi tiền
                                </span>
                              );
                            }

                            return <RowActionMenu items={actionItems} />;
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </div>
                </>
              );
            })()}

            {Array.isArray(detailReq.history) && detailReq.history.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-700">Lịch sử xử lý ({detailReq.history.length})</div>
                <div className="border border-slate-200 rounded divide-y divide-slate-100 max-h-40 overflow-y-auto text-[11px]">
                  {detailReq.history.map((log: any, idx: number) => {
                    const actionCode = String(log.action || '').trim().toUpperCase();
                    const actionLabelMap: Record<string, string> = {
                      CREATE: 'Tạo phiếu yêu cầu',
                      CHECK: 'Kiểm tra kỹ thuật',
                      APPROVE: 'Phê duyệt mua hàng',
                      REJECT: 'Từ chối',
                      ORDER: 'Xác nhận đặt hàng',
                      PAYMENT_SYNC: 'Cập nhật thanh toán',
                      PAYMENT: 'Thanh toán',
                      RECEIVE: 'Nhận hàng & nhập kho',
                      RECEIVE_PARTIAL: 'Nhận hàng một phần',
                      RECEIVE_FULL: 'Nhận đủ hàng & nhập kho',
                      GOODS_RECEIPT: 'Nhận hàng & nhập kho',
                      UPDATE_ITEMS: 'Cập nhật hạng mục mua',
                      COMPLETE: 'Hoàn tất',
                      CANCEL: 'Hủy phiếu',
                      ITEM_DECISION: 'Xử lý mục vật tư',
                      QUESTION: 'Hỏi / Yêu cầu làm rõ',
                      UPDATE: 'Cập nhật phiếu',
                      PAUSE: 'Tạm dừng phiếu',
                      RESUME: 'Tiếp tục xử lý phiếu',
                    };
                    const displayAction = actionLabelMap[actionCode] || log.action || 'Cập nhật';
                    return (
                    <div key={log.id || idx} className="px-3 py-1.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-800">{log.actorName || 'Hệ thống'}</span>
                        <span className="text-slate-600"> — {displayAction}</span>
                        {log.prevStatus && log.nextStatus && log.prevStatus !== log.nextStatus && (
                          <span className="text-[11px] font-sans tabular-nums text-slate-500 ml-1">
                            [{getPurchaseStatusMeta(log.prevStatus).label} → {getPurchaseStatusMeta(log.nextStatus).label}]
                          </span>
                        )}
                        {log.note && <span className="text-slate-500 italic"> ({log.note})</span>}
                        {log.attachmentUrl && (
                          <a
                            href={log.attachmentUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="ml-1.5 inline-flex items-center gap-0.5 text-[#002060] hover:underline font-semibold"
                          >
                            <span className="material-symbols-outlined text-[12px]">open_in_new</span>
                            Xem chứng từ
                          </a>
                        )}
                      </div>
                      <span className="text-slate-500 whitespace-nowrap font-sans tabular-nums">
                        {log.timestamp ? formatDate(log.timestamp) : ''}
                      </span>
                    </div>
                    );
                  })}
                </div>
              </div>
            )}

            {actionError && (
              <div className="px-3 py-2 rounded border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 flex items-center justify-between gap-2">
                <span>{actionError}</span>
                <button type="button" onClick={() => setActionError(null)} className="text-rose-500 hover:text-rose-700 font-bold cursor-pointer">×</button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2.5 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setDetailReq(null);
                  if (initialDetailReq) onClose();
                }}
                className="px-4 py-1.5 rounded border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
          {previewDoc && (
        <Modal
          isOpen={!!previewDoc}
          zIndexClass="z-[10070]"
          onClose={() => setPreviewDoc(null)}
          title={previewDoc.title}
          size="2xl"
          icon="description"
          mobileSheet
        >
          <div className="p-3">
            {/\.(png|jpe?g|gif|webp|bmp|svg)(\?.*)?$/i.test(previewDoc.url) ? (
              <div className="flex justify-center bg-slate-50 rounded-lg p-2 max-h-[75vh] overflow-auto">
                <img src={previewDoc.url} alt={previewDoc.title} className="max-w-full max-h-[70vh] object-contain rounded-lg" />
              </div>
            ) : (
              <iframe
                src={previewDoc.url}
                title={previewDoc.title}
                className="w-full h-[75vh] rounded-lg border border-slate-200 bg-white"
              />
            )}
          </div>
          {(processingId || isActionLoading) && (
        <div className={`fixed inset-0 ${MODAL_Z_INDEX.CONFIRM} bg-slate-900/40 flex items-center justify-center p-4`}>
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg px-5 py-4 flex items-center gap-3">
            <span className="w-5 h-5 border-2 border-primary/25 border-t-primary rounded-full animate-spin shrink-0" />
            <div className="text-xs font-bold text-slate-800">Đang xử lý và đồng bộ trạng thái lên Cloud...</div>
          </div>
        </div>
      )}
    </Modal>
      )}
      {(processingId || isActionLoading) && (
        <div className={`fixed inset-0 ${MODAL_Z_INDEX.CONFIRM} bg-slate-900/40 flex items-center justify-center p-4`}>
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg px-5 py-4 flex items-center gap-3">
            <span className="w-5 h-5 border-2 border-primary/25 border-t-primary rounded-full animate-spin shrink-0" />
            <div className="text-xs font-bold text-slate-800">Đang xử lý và đồng bộ trạng thái lên Cloud...</div>
          </div>
        </div>
      )}
    </Modal>
      )}
      {previewDoc && (
        <Modal
          isOpen={!!previewDoc}
          zIndexClass="z-[10070]"
          onClose={() => setPreviewDoc(null)}
          title={previewDoc.title}
          size="2xl"
          icon="description"
          mobileSheet
        >
          <div className="p-3">
            {/\.(png|jpe?g|gif|webp|bmp|svg)(\?.*)?$/i.test(previewDoc.url) ? (
              <div className="flex justify-center bg-slate-50 rounded-lg p-2 max-h-[75vh] overflow-auto">
                <img src={previewDoc.url} alt={previewDoc.title} className="max-w-full max-h-[70vh] object-contain rounded-lg" />
              </div>
            ) : (
              <iframe
                src={previewDoc.url}
                title={previewDoc.title}
                className="w-full h-[75vh] rounded-lg border border-slate-200 bg-white"
              />
            )}
          </div>
          {(processingId || isActionLoading) && (
        <div className={`fixed inset-0 ${MODAL_Z_INDEX.CONFIRM} bg-slate-900/40 flex items-center justify-center p-4`}>
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg px-5 py-4 flex items-center gap-3">
            <span className="w-5 h-5 border-2 border-primary/25 border-t-primary rounded-full animate-spin shrink-0" />
            <div className="text-xs font-bold text-slate-800">Đang xử lý và đồng bộ trạng thái lên Cloud...</div>
          </div>
        </div>
      )}
    </Modal>
      )}
      {/* Modal nhập lý do từ chối mục vật tư */}
      {rejectItemTarget && detailReq && (
        <Modal
          isOpen={true}
          zIndexClass="z-[10070]"
          onClose={() => setRejectItemTarget(null)}
          title="Lý do từ chối"
          size="sm"
          icon="cancel"
          mobileSheet
          footer={
            <>
              <button
                type="button"
                onClick={() => setRejectItemTarget(null)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!rejectReason.trim() || isActionLoading}
                onClick={async () => {
                  const reasonText = rejectReason.trim();
                  if (!reasonText) return;
                  const targetKeys = rejectItemTarget.isBulk
                    ? selectedItemKeys
                    : [String(rejectItemTarget.item?.id || rejectItemTarget.index)];
                  await handleItemDecision('reject', targetKeys, reasonText);
                  setRejectItemTarget(null);
                }}
                className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isActionLoading ? 'Đang xử lý...' : 'Xác nhận từ chối'}
              </button>
            </>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="text-slate-600">
              {rejectItemTarget.isBulk ? (
                <span>Từ chối <b className="text-slate-900">{selectedItemKeys.length} mục vật tư</b> đã chọn</span>
              ) : (
                <span>Vật tư: <b className="text-slate-900">{rejectItemTarget.item?.materialName || rejectItemTarget.item?.name}</b></span>
              )}
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nhập lý do từ chối *</label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="VD: Không đúng chủng loại, vượt dự toán..."
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-[13px] font-medium focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/10"
              />
            </div>
          </div>
          {(processingId || isActionLoading) && (
        <div className={`fixed inset-0 ${MODAL_Z_INDEX.CONFIRM} bg-slate-900/40 flex items-center justify-center p-4`}>
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg px-5 py-4 flex items-center gap-3">
            <span className="w-5 h-5 border-2 border-primary/25 border-t-primary rounded-full animate-spin shrink-0" />
            <div className="text-xs font-bold text-slate-800">Đang xử lý và đồng bộ trạng thái lên Cloud...</div>
          </div>
        </div>
      )}
    </Modal>
      )}
      {(processingId || isActionLoading) && (
        <div className={`fixed inset-0 ${MODAL_Z_INDEX.CONFIRM} bg-slate-900/40 flex items-center justify-center p-4`}>
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg px-5 py-4 flex items-center gap-3">
            <span className="w-5 h-5 border-2 border-primary/25 border-t-primary rounded-full animate-spin shrink-0" />
            <div className="text-xs font-bold text-slate-800">Đang xử lý và đồng bộ trạng thái lên Cloud...</div>
          </div>
        </div>
      )}
    {paymentModalReq && (
      <PurchasePaymentModal
        isOpen={!!paymentModalReq}
        onClose={() => setPaymentModalReq(null)}
        purchaseRequest={paymentModalReq.req}
        defaultAmount={paymentModalReq.defaultAmount}
        documentId={paymentModalReq.documentId}
        itemId={paymentModalReq.itemId}
        itemName={paymentModalReq.itemName}
        currentUser={currentUser}
        zIndexClass={MODAL_Z_INDEX.CONFIRM}
        onCompleted={async (updatedReq) => {
          if (updatedReq && detailReq?.id === updatedReq.id) {
            setDetailReq(updatedReq);
          } else if (paymentModalReq?.req?.id) {
            const fresh = await api.purchaseRequests.getById(paymentModalReq.req.id).catch(() => null);
            if (fresh && detailReq?.id === fresh.id) setDetailReq(fresh);
          }
          await onRefresh?.();
        }}
      />
    )}
    </>
  );
};
