import { supabase } from '../lib/supabase';
import {
  PurchaseRequest,
  PurchaseRequestAuditLog,
  PurchaseRequestItem,
  PurchaseRequestStatus,
} from '../types';
import { isHighestLevelPerson } from '../utils/taskPermission';
import { hasPermission } from './authStore';
import { callEdgeService, isEdgeFinanceEnabled, shouldFallbackEdgeService } from './serviceClient';

export const PURCHASE_REQUEST_UPDATED_EVENT = 'purchase-request-updated';
export const PAYMENT_SELF_APPROVAL_THRESHOLD = 5_000_000;

export const getPurchasePaymentStatusMeta = (paymentStatus?: string, flowType?: string) => {
  switch (String(paymentStatus || 'UNPAID')) {
    case 'PENDING_ACCOUNTANT':
      return {
        label: 'Chờ kế toán TT (≥ 5tr)',
        badge: 'text-amber-800',
        icon: 'account_balance',
      };
    case 'SELF_PAID_UNDER_5M':
      return {
        label: 'Đã tự TT (< 5tr)',
        badge: 'text-emerald-700',
        icon: 'check_circle',
      };
    case 'PAID_BY_ACCOUNTANT':
      return {
        label: 'Đã TT (Kế toán)',
        badge: 'text-emerald-800',
        icon: 'verified',
      };
    case 'PARTIAL_PAID':
      return {
        label: flowType === 'ACCOUNTANT_OVER_5M' ? 'TT một phần (≥ 5tr)' : 'Thanh toán một phần',
        badge: 'text-blue-700',
        icon: 'pie_chart',
      };
    default:
      return {
        label: 'Chưa thanh toán',
        badge: 'text-slate-600',
        icon: 'payments',
      };
  }
};

export interface PurchaseRequestUpdatedDetail {
  requestId: string;
  projectCode?: string;
  status?: PurchaseRequestStatus | string;
  version?: number;
  updatedAt: string;
}

export const emitPurchaseRequestUpdated = (detail: Omit<PurchaseRequestUpdatedDetail, 'updatedAt'> & { updatedAt?: string }) => {
  const payload: PurchaseRequestUpdatedDetail = {
    ...detail,
    updatedAt: detail.updatedAt || new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PURCHASE_REQUEST_UPDATED_EVENT, { detail: payload }));
  }
  try {
    supabase.channel('purchase-request-rt-global').send({
      type: 'broadcast',
      event: PURCHASE_REQUEST_UPDATED_EVENT,
      payload,
    });
  } catch {}
};

export const subscribePurchaseRequestUpdated = (
  handler: (detail: PurchaseRequestUpdatedDetail) => void
): (() => void) => {
  const onDomEvent = (ev: Event) => {
    const custom = ev as CustomEvent<PurchaseRequestUpdatedDetail>;
    if (custom.detail?.requestId) handler(custom.detail);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(PURCHASE_REQUEST_UPDATED_EVENT, onDomEvent);
  }
  const channel = supabase
    .channel(`pr-sync-${Math.random().toString(36).slice(2, 8)}`)
    .on('broadcast', { event: PURCHASE_REQUEST_UPDATED_EVENT }, (msg: any) => {
      if (msg?.payload?.requestId) handler(msg.payload as PurchaseRequestUpdatedDetail);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_requests' }, (payload: any) => {
      const row = payload.new || payload.old;
      if (row?.id) {
        handler({
          requestId: row.id,
          projectCode: row.project_code,
          status: row.status,
          version: row.version,
          updatedAt: row.updated_at || new Date().toISOString(),
        });
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_request_items' }, (payload: any) => {
      const row = payload.new || payload.old;
      if (row?.purchase_request_id) {
        handler({
          requestId: row.purchase_request_id,
          updatedAt: row.updated_at || new Date().toISOString(),
        });
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'goods_receipts' }, (payload: any) => {
      const row = payload.new || payload.old;
      if (row?.purchase_request_id) {
        handler({
          requestId: row.purchase_request_id,
          updatedAt: row.created_at || new Date().toISOString(),
        });
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'goods_receipt_items' }, (payload: any) => {
      const row = payload.new || payload.old;
      if (row?.goods_receipt_id) {
        handler({
          requestId: row.purchase_request_id || '',
          updatedAt: new Date().toISOString(),
        });
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_transactions' }, (payload: any) => {
      const row = payload.new || payload.old;
      if (row?.purchase_request_id) {
        handler({
          requestId: row.purchase_request_id,
          projectCode: row.source_or_project,
          updatedAt: row.created_at || new Date().toISOString(),
        });
      }
    })
    .subscribe();

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(PURCHASE_REQUEST_UPDATED_EVENT, onDomEvent);
    }
    supabase.removeChannel(channel);
  };
};

export const mergePurchaseRequestIfNewer = (
  list: PurchaseRequest[],
  incoming: PurchaseRequest | null | undefined
): PurchaseRequest[] => {
  if (!incoming?.id) return list;
  const idx = list.findIndex((r) => r.id === incoming.id);
  if (idx === -1) return [incoming, ...list];
  const existing = list[idx];
  const incVer = Number(incoming.version ?? 0);
  const curVer = Number(existing.version ?? 0);
  if (incVer > 0 && curVer > 0 && incVer < curVer) {
    return list; // Không cho dữ liệu version cũ ghi đè version mới hơn
  }
  const next = [...list];
  next[idx] = incoming;
  return next;
};

export type PurchaseTransitionAction =
  | 'CHECK'
  | 'APPROVE'
  | 'UPDATE_ITEMS'
  | 'ORDER'
  | 'RECONCILE'
  | 'COMPLETE'
  | 'REJECT'
  | 'CANCEL'
  | 'PAUSE'
  | 'REQUEST_REAPPROVAL';

const ensureValidAuthSession = async (): Promise<void> => {
  const { data } = await supabase.auth.getSession();
  if (data?.session) return;

  try {
    const { data: refreshed } = await supabase.auth.refreshSession();
    if (refreshed?.session) return;
  } catch {}

  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('titsmart_auth_session') : null;
    const authUser = raw ? JSON.parse(raw) : null;
    const uName = String(authUser?.username || '').trim();
    const uMail = String(authUser?.email || '').trim();
    if (uName || uMail) {
      const { data: eng } = await supabase
        .from('engineers')
        .select('email, password, username, name')
        .or(`email.eq.${uMail || 'null'},username.eq.${uName || 'null'}`)
        .maybeSingle();
      const effectiveEmail =
        (eng?.email && String(eng.email).trim()) ||
        (uMail && uMail.includes('@') ? uMail : uName ? `${uName}@titsmart.vn` : '');
      const effectivePwd = eng?.password || (uName === 'admin' ? 'admin123' : undefined);
      if (effectiveEmail && effectivePwd) {
        const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
          email: effectiveEmail,
          password: effectivePwd,
        });
        if (!signInErr && signInData?.session) return;
        const { data: signUpData } = await supabase.auth.signUp({
          email: effectiveEmail,
          password: effectivePwd,
          options: { data: { name: eng?.name || uName } },
        });
        if (signUpData?.session) return;
      }
    }
  } catch (err) {
    console.warn('[ensureValidAuthSession] Silent reAuth error:', err);
  }

  throw new Error('Phiên xác thực Supabase đã hết hạn. Vui lòng đăng xuất và đăng nhập lại bằng email/mật khẩu.');
};

export const transitionPurchaseRequestRpc = async (params: {
  requestId: string;
  action: PurchaseTransitionAction;
  expectedVersion?: number;
  note?: string;
  itemsPatch?: any[];
  poData?: {
    poCode?: string;
    supplierName?: string;
    totalAmount?: number;
    vatAmount?: number;
    expectedDate?: string;
    docUrl?: string;
    docName?: string;
  };
}): Promise<PurchaseRequest> => {
  await ensureValidAuthSession();
  const { data, error } = await supabase.rpc('transition_purchase_request', {
    p_request_id: params.requestId,
    p_action: params.action,
    p_expected_version: params.expectedVersion ?? null,
    p_note: params.note ?? null,
    p_items_patch: params.itemsPatch ?? null,
    p_po_data: params.poData ?? null,
  });
  if (error) {
    throw new Error(error.message || 'Lỗi xử lý chuyển trạng thái phiếu mua hàng');
  }
  if (!data) {
    throw new Error('RPC transition_purchase_request không trả về dữ liệu phiếu');
  }
  const mapped = mapDbRowToPurchaseRequest(data);
  emitPurchaseRequestUpdated({
    requestId: mapped.id,
    projectCode: mapped.projectCode,
    status: mapped.status,
    version: mapped.version,
    updatedAt: mapped.updatedAt,
  });
  return mapped;
};

export const confirmPurchaseGoodsReceiptRpc = async (params: {
  requestId: string;
  expectedVersion?: number;
  receivedDate: string;
  warehouseMode: 'project_direct' | 'general_then_transfer';
  note?: string;
  items: { id: string; receivedQuantity: number; specs?: string; note?: string }[];
}): Promise<PurchaseRequest> => {
  await ensureValidAuthSession();
  const { data, error } = await supabase.rpc('confirm_purchase_goods_receipt', {
    p_request_id: params.requestId,
    p_expected_version: params.expectedVersion ?? null,
    p_received_date: params.receivedDate,
    p_warehouse_mode: params.warehouseMode,
    p_note: params.note ?? null,
    p_items: params.items,
  });
  if (error) {
    throw new Error(error.message || 'Lỗi đồng bộ nhập kho khi nhận hàng');
  }
  if (!data) {
    throw new Error('RPC confirm_purchase_goods_receipt không trả về dữ liệu phiếu');
  }
  const mapped = mapDbRowToPurchaseRequest(data);
  emitPurchaseRequestUpdated({
    requestId: mapped.id,
    projectCode: mapped.projectCode,
    status: mapped.status,
    version: mapped.version,
    updatedAt: mapped.updatedAt,
  });
  return mapped;
};

export const PURCHASE_STATUS_META: Record<
  PurchaseRequestStatus,
  { label: string; badge: string; icon: string; isTerminal?: boolean }
> = {
  DRAFT: { label: 'Nháp', badge: 'text-slate-700', icon: 'edit_note' },
  PENDING_CHECK: { label: 'Chờ kiểm tra kỹ thuật', badge: 'text-amber-700', icon: 'schedule' },
  CHECKED_WAITING_APPROVAL: { label: 'Chờ phê duyệt', badge: 'text-blue-700', icon: 'hourglass_top' },
  APPROVED: { label: 'Đã duyệt – chờ đặt hàng', badge: 'text-emerald-700', icon: 'verified' },
  ORDERED: { label: 'Đã đặt hàng / chờ giao', badge: 'text-indigo-700', icon: 'local_shipping' },
  PARTIAL_RECEIVED: { label: 'Nhận một phần', badge: 'text-cyan-700', icon: 'inventory' },
  RECEIVED: { label: 'Đã nhận đủ / nhập kho hoàn tất', badge: 'text-emerald-700', icon: 'inventory_2' },
  DOCUMENT_RECONCILIATION: { label: 'Đối soát chứng từ', badge: 'text-violet-700', icon: 'receipt_long' },
  COMPLETED: { label: 'Hoàn tất', badge: 'text-emerald-800', icon: 'task_alt', isTerminal: true },
  REJECTED: { label: 'Từ chối', badge: 'text-rose-700', icon: 'cancel', isTerminal: true },
  CANCELLED: { label: 'Hủy', badge: 'text-slate-500', icon: 'block', isTerminal: true },
  PAUSED: { label: 'Tạm dừng', badge: 'text-amber-800', icon: 'pause_circle' },
  SHORT_DELIVERY: { label: 'Giao thiếu / chờ bổ sung', badge: 'text-orange-700', icon: 'warning' },
  WAREHOUSE_SYNC_ERROR: { label: 'Lỗi đồng bộ kho', badge: 'text-rose-800', icon: 'sync_problem' },
  RETURNED: { label: 'Trả hàng', badge: 'text-rose-700', icon: 'assignment_return', isTerminal: true },
  RE_APPROVAL_REQUIRED: { label: 'Chờ duyệt lại', badge: 'text-amber-800', icon: 'restart_alt' },
};

export const getPurchaseStatusMeta = (status?: string) => {
  const key = String(status || 'PENDING_CHECK') as PurchaseRequestStatus;
  return PURCHASE_STATUS_META[key] || {
    label: status || 'Chờ kiểm tra kỹ thuật',
    badge: 'text-slate-700',
    icon: 'info',
  };
};

export const isPurchaseTerminal = (status?: string): boolean => {
  const key = String(status || '') as PurchaseRequestStatus;
  return Boolean(PURCHASE_STATUS_META[key]?.isTerminal);
};

export const normalizePurchaseItem = (raw: any): PurchaseRequestItem => {
  const requested = Number(raw.requestedQuantity ?? raw.quantity ?? 0);
  const approved = Number(raw.approvedQuantity ?? requested);
  const ordered = Number(raw.orderedQuantity ?? (['Đang giao', 'Đang giao hàng', 'Nhận một phần', 'Đã nhận đủ', 'Đã có hàng'].includes(raw.currentStatus) ? approved : 0));
  const received = Number(raw.receivedQuantity ?? (['Đã nhận đủ', 'Đã có hàng'].includes(raw.currentStatus) ? ordered || requested : 0));
  const returned = Number(raw.returnedQuantity ?? 0);
  const baseTarget = ordered > 0 ? ordered : approved > 0 ? approved : requested;
  const remaining = Math.max(0, Number(raw.remainingQuantity ?? baseTarget - received - returned));

  const vatPct =
    raw.vatPercent !== undefined
      ? Number(raw.vatPercent)
      : raw.vatRate !== undefined
      ? Number(raw.vatRate)
      : 0;
  const unitPrice = Number(raw.unitPrice || 0);
  const rawTotal = Number(raw.totalAmount || 0);
  const totalAmount =
    rawTotal > 0
      ? rawTotal
      : unitPrice > 0
      ? Math.round(requested * unitPrice * (1 + vatPct / 100))
      : 0;

  return {
    ...raw,
    id: String(raw.id || raw.materialPlanId || ''),
    materialPlanId: raw.materialPlanId || raw.id,
    name: raw.name || raw.materialName || 'Vật tư',
    materialName: raw.materialName || raw.name || 'Vật tư',
    planQuantity: Number(raw.planQuantity ?? raw.contractVolume ?? 0),
    quantity: requested,
    requestedQuantity: requested,
    approvedQuantity: approved,
    orderedQuantity: ordered,
    receivedQuantity: received,
    remainingQuantity: remaining,
    returnedQuantity: returned,
    unitPrice,
    vatPercent: vatPct,
    totalAmount,
    currentStatus: raw.currentStatus || 'Chưa đặt',
  };
};

const isSelfCreator = (req: PurchaseRequest, user: any): boolean => {
  if (!user || !req) return false;
  if (req.creatorId && user.id && String(req.creatorId) === String(user.id)) return true;
  if (req.creatorName && user.name && req.creatorName.trim().toLowerCase() === user.name.trim().toLowerCase()) return true;
  return false;
};

export const canCheckPurchase = (req: PurchaseRequest, user: any): boolean => {
  if (!user || !req) return false;
  if (req.status !== 'PENDING_CHECK') return false;
  if (isHighestLevelPerson(user)) return true;
  if (isSelfCreator(req, user)) return false; // Cấp dưới không được tự kiểm tra phiếu của mình
  return Boolean(req.checkerId && String(req.checkerId) === String(user.id));
};

export const canApprovePurchase = (req: PurchaseRequest, user: any): boolean => {
  if (!user || !req) return false;
  if (req.status !== 'CHECKED_WAITING_APPROVAL' && req.status !== 'RE_APPROVAL_REQUIRED') return false;
  if (isHighestLevelPerson(user)) return true;
  if (isSelfCreator(req, user)) return false; // Cấp dưới không được tự duyệt phiếu của mình
  if (req.reviewerId && String(req.reviewerId) === String(user.id)) return true;
  if ((req as any).creatorRoleLevel === 'level1') return false; // Cấp 2 không tự ý duyệt thay khi phiếu của Cấp 1 không chỉ định mình
  return !req.reviewerId && hasPermission(user, 'APPROVE_PURCHASE_ORDER');
};

export const canOrderPurchase = (req: PurchaseRequest, user: any): boolean => {
  if (!user || !req) return false;
  if (req.status !== 'APPROVED') return false;
  if (isHighestLevelPerson(user)) return true;
  if (req.purchaserId && String(req.purchaserId) === String(user.id)) return true;
  return hasPermission(user, 'CREATE_PURCHASE_REQUEST') || hasPermission(user, 'APPROVE_PURCHASE_ORDER') || hasPermission(user, 'MANAGE_INVENTORY');
};

export const isItemPaidOrDeposited = (item: any, req?: PurchaseRequest): boolean => {
  if (!item) return false;
  const itemPaid = Number(item.paidAmount || 0);
  const itemPayStatus = String(item.paymentStatus || '').toUpperCase();
  if (itemPaid > 0 || ['SELF_PAID_UNDER_5M', 'PAID_BY_ACCOUNTANT', 'PARTIAL_PAID'].includes(itemPayStatus)) {
    return true;
  }
  if (req) {
    const reqPaid = Number(req.paidAmount || 0);
    const reqPayStatus = String(req.paymentStatus || '').toUpperCase();
    const itemTotal = Number(item.totalAmount || 0);
    if (['SELF_PAID_UNDER_5M', 'PAID_BY_ACCOUNTANT'].includes(reqPayStatus) && reqPayStatus !== 'PENDING_ACCOUNTANT') {
      return true;
    }
    if (itemTotal <= 0 && (reqPaid > 0 || reqPayStatus === 'PARTIAL_PAID')) {
      return true;
    }
  }
  return false;
};

export const canReceivePurchaseItem = (item: any, req: PurchaseRequest): boolean => {
  if (!item || !req) return false;
  const st = String(item.currentStatus || '');
  const effectiveStatus = st || (req.status === 'ORDERED' ? 'Đang giao hàng' : '');
  if (!['Đang giao', 'Đang giao hàng', 'Nhận một phần', 'Giao thiếu'].includes(effectiveStatus)) {
    return false;
  }
  if (item.paymentTerms === 'CREDIT') return true;
  return isItemPaidOrDeposited(item, req);
};

export const canReceivePurchase = (req: PurchaseRequest, user: any): boolean => {
  if (!user || !req) return false;
  if (!['ORDERED', 'PARTIAL_RECEIVED', 'SHORT_DELIVERY', 'WAREHOUSE_SYNC_ERROR'].includes(req.status)) return false;
  const hasPerm =
    isHighestLevelPerson(user) ||
    hasPermission(user, 'MANAGE_INVENTORY') ||
    hasPermission(user, 'CREATE_PURCHASE_REQUEST') ||
    String(req.creatorId || '') === String(user.id);
  if (!hasPerm) return false;
  return (req.items || []).some((it) => canReceivePurchaseItem(it, req));
};

export const canReconcilePurchase = (req: PurchaseRequest, user: any): boolean => {
  if (!user || !req) return false;
  if (!['RECEIVED', 'DOCUMENT_RECONCILIATION'].includes(req.status)) return false;
  if (isHighestLevelPerson(user)) return true;
  return hasPermission(user, 'VIEW_FINANCE') || hasPermission(user, 'PROCESS_FUND_TRANSFER') || hasPermission(user, 'APPROVE_PURCHASE_ORDER');
};

export const canRejectOrPausePurchase = (req: PurchaseRequest, user: any): boolean => {
  if (!user || !req) return false;
  if (isPurchaseTerminal(req.status)) return false;
  if (isHighestLevelPerson(user)) return true;
  return canCheckPurchase(req, user) || canApprovePurchase(req, user);
};

export const getPurchaseActionQueueType = (
  req: PurchaseRequest,
  user: any
): 'check' | 'approve' | 'order' | 'receive' | 'reconcile' | null => {
  if (canCheckPurchase(req, user)) return 'check';
  if (canApprovePurchase(req, user)) return 'approve';
  if (canOrderPurchase(req, user)) return 'order';
  if (canReceivePurchase(req, user)) return 'receive';
  if (canReconcilePurchase(req, user)) return 'reconcile';
  return null;
};

export const isPurchaseRelatedToUser = (req: PurchaseRequest, user: any): boolean => {
  if (!user || !req) return false;
  if (isHighestLevelPerson(user)) return true;
  if (getPurchaseActionQueueType(req, user) !== null) return true;
  const uid = String(user.id || '');
  return (
    String(req.creatorId || '') === uid ||
    String(req.checkerId || '') === uid ||
    String(req.reviewerId || '') === uid ||
    String(req.purchaserId || '') === uid
  );
};

export const mapDbRowToPurchaseRequest = (row: any): PurchaseRequest => {
  const items = Array.isArray(row.purchase_request_items)
    ? row.purchase_request_items.map((it: any) =>
        normalizePurchaseItem({
          id: it.id,
          materialPlanId: it.material_plan_id,
          stt: it.stt,
          name: it.name,
          unit: it.unit,
          planQuantity: it.plan_quantity,
          requestedQuantity: it.requested_quantity,
          quantity: it.requested_quantity,
          approvedQuantity: it.approved_quantity,
          orderedQuantity: it.ordered_quantity,
          receivedQuantity: it.received_quantity,
          remainingQuantity: it.remaining_quantity,
          returnedQuantity: it.returned_quantity,
          currentStatus: it.item_status,
          supplierName: it.supplier_name,
          unitPrice: it.unit_price,
          vatPercent: it.vat_percent,
          totalAmount: it.total_amount,
          paidAmount: it.paid_amount,
          paymentTerms: it.payment_terms || it.paymentTerms || 'PREPAID',
          paymentStatus: it.payment_status || it.paymentStatus || 'UNPAID',
          expectedDate: it.expected_date,
          actualReceivedDate: it.actual_received_date,
          serialSpecs: it.serial_specs,
          docType: it.doc_type,
          attachmentUrl: it.attachment_url,
          attachmentName: it.attachment_name,
          note: it.note,
          updatedBy: it.updated_by,
          updatedAt: it.updated_at,
        })
      )
    : Array.isArray(row.items)
    ? row.items.map(normalizePurchaseItem)
    : [];

  const history: PurchaseRequestAuditLog[] = Array.isArray(row.purchase_request_history)
    ? row.purchase_request_history
        .map((h: any) => ({
          id: h.id,
          action: h.action,
          actorId: h.actor_id,
          actorName: h.actor_name,
          actorRole: h.actor_role,
          prevStatus: h.prev_status,
          nextStatus: h.next_status,
          timestamp: h.created_at,
          note: h.reason,
          quantitySnapshot: h.quantity_snapshot,
          amountSnapshot: h.amount_snapshot,
          attachmentUrl: h.attachment_url,
        }))
        .sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    : Array.isArray(row.history)
    ? row.history
    : [];

  return {
    id: row.id,
    code: row.code,
    companyId: row.company_id,
    projectCode: row.project_code || row.projectCode || '',
    projectName: row.project_name || row.projectName || '',
    creatorId: row.creator_id || row.creatorId || '',
    creatorName: row.creator_name || row.creatorName || '',
    creatorTitle: row.creator_title || row.creatorTitle || '',
    checkerId: row.checker_id || row.checkerId || '',
    checkerName: row.checker_name || row.checkerName || '',
    checkerTitle: row.checker_title || row.checkerTitle || '',
    reviewerId: row.reviewer_id || row.reviewerId || '',
    reviewerName: row.reviewer_name || row.reviewerName || '',
    reviewerTitle: row.reviewer_title || row.reviewerTitle || '',
    purchaserId: row.purchaser_id || row.purchaserId || '',
    purchaserName: row.purchaser_name || row.purchaserName || '',
    neededDate: row.needed_date || row.neededDate || '',
    priority: (row.priority || 'normal') as 'normal' | 'urgent',
    reason: row.reason || '',
    note: row.note || '',
    status: (row.status || 'PENDING_CHECK') as PurchaseRequestStatus,
    warehouseMode: row.warehouse_mode || row.warehouseMode || 'project_direct',
    version: Number(row.version ?? 1),
    inputDocumentId: row.input_document_id,
    paymentRequestId: row.payment_request_id,
    paymentStatus: row.payment_status || row.paymentStatus || 'UNPAID',
    paidAmount: Number(row.paid_amount ?? row.paidAmount ?? 0),
    paymentFlowType: row.payment_flow_type || row.paymentFlowType || undefined,
    lastPaymentAt: row.last_payment_at || row.lastPaymentAt || undefined,
    lastPaymentBy: row.last_payment_by || row.lastPaymentBy || undefined,
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    updatedAt: row.updated_at || row.updatedAt,
    updatedBy: row.updated_by || row.updatedBy,
    items,
    history,
  };
};

export const syncPurchasePaymentStatusRpc = async (params: {
  purchaseRequestId: string;
  paidDelta: number;
  paymentStatus: string;
  paymentFlowType?: 'SELF_UNDER_5M' | 'ACCOUNTANT_OVER_5M' | string;
  actorName: string;
  note?: string;
}): Promise<PurchaseRequest | null> => {
  if (!params.purchaseRequestId) return null;
  if (params.paymentFlowType === 'SELF_UNDER_5M' && Number(params.paidDelta || 0) >= PAYMENT_SELF_APPROVAL_THRESHOLD) {
    throw new Error('Khoản thanh toán từ 5.000.000 đ trở lên bắt buộc phải qua Kế toán xử lý.');
  }

  let effectiveDelta = Math.max(0, Number(params.paidDelta || 0));
  if (effectiveDelta > 0) {
    try {
      const [{ data: prRow }, { data: itemRows }] = await Promise.all([
        supabase.from('purchase_requests').select('paid_amount').eq('id', params.purchaseRequestId).maybeSingle(),
        supabase.from('purchase_request_items').select('total_amount, unit_price, ordered_quantity, approved_quantity, requested_quantity').eq('purchase_request_id', params.purchaseRequestId),
      ]);
      const currentPaid = Number(prRow?.paid_amount || 0);
      const totalOrder = (itemRows || []).reduce((s: number, it: any) => {
        const qty = Number(it.ordered_quantity || it.approved_quantity || it.requested_quantity || 0);
        const lineTotal = Number(it.total_amount || 0) > 0 ? Number(it.total_amount) : Number(it.unit_price || 0) * qty;
        return s + lineTotal;
      }, 0);
      if (totalOrder > 0) {
        effectiveDelta = Math.max(0, Math.min(effectiveDelta, totalOrder - currentPaid));
      }
    } catch {}
  }

  try {
    await ensureValidAuthSession();
    const { data, error } = await supabase.rpc('sync_purchase_payment_status', {
      p_purchase_request_id: params.purchaseRequestId,
      p_paid_delta: effectiveDelta,
      p_payment_status: params.paymentStatus,
      p_payment_flow_type: params.paymentFlowType ?? null,
      p_actor_name: params.actorName || 'Hệ thống',
      p_note: params.note ?? null,
    });
    if (!error && data) {
      const mapped = mapDbRowToPurchaseRequest(data);
      emitPurchaseRequestUpdated({
        requestId: mapped.id,
        projectCode: mapped.projectCode,
        status: mapped.status,
        version: mapped.version,
        updatedAt: mapped.updatedAt,
      });
      return mapped;
    }
    if (error && !String(error.message || '').includes('sync_purchase_payment_status')) {
      throw new Error(error.message);
    }
  } catch (err: any) {
    if (String(err?.message || '').includes('5.000.000')) {
      throw err;
    }
    console.warn('[syncPurchasePaymentStatusRpc] Fallback direct update:', err);
  }

  // Fallback nếu DB chưa chạy migration RPC sync_purchase_payment_status
  const { data: cur } = await supabase
    .from('purchase_requests')
    .select('paid_amount, version')
    .eq('id', params.purchaseRequestId)
    .maybeSingle();
  const nextPaid = Number(cur?.paid_amount || 0) + effectiveDelta;
  const nowIso = new Date().toISOString();
  await supabase
    .from('purchase_requests')
    .update({
      paid_amount: nextPaid,
      payment_status: params.paymentStatus,
      payment_flow_type: params.paymentFlowType || null,
      ...(params.paidDelta > 0 ? { last_payment_at: nowIso, last_payment_by: params.actorName } : {}),
      version: Number(cur?.version || 1) + 1,
      updated_by: params.actorName,
      updated_at: nowIso,
    })
    .eq('id', params.purchaseRequestId);

  emitPurchaseRequestUpdated({
    requestId: params.purchaseRequestId,
    updatedAt: nowIso,
  });
  return null;
};

const syncPaidToDocumentAndPurchasing = async (params: {
  projectCode?: string;
  purchaseRequestCode?: string;
  documentId?: string;
  paidDelta: number;
  paymentDate: string;
  paymentMethodLabel: string;
  payerName: string;
  items?: any[];
}) => {
  if (params.paidDelta <= 0) return;
  try {
    const { useRealtimeStore } = await import('./realtimeStore');
    const store = useRealtimeStore.getState();

    // 1. Cập nhật Hồ sơ đầu vào (documentTracks)
    const doc =
      (params.documentId && (store.documentTracks || []).find((d) => d.id === params.documentId)) ||
      (params.purchaseRequestCode &&
        (store.documentTracks || []).find((d) => d.flowType === 'input' && d.contractNo === params.purchaseRequestCode));
    if (doc) {
      const prevDocTotal = Number(doc.totalAmount ?? doc.contractValue ?? 0);
      const prevDocPaid = Number(doc.paidAmount ?? doc.prepayAmount ?? 0);
      const nextDocPaid = prevDocPaid + Number(params.paidDelta || 0);
      const nextDocTotal = Math.max(prevDocTotal, nextDocPaid);
      await store.updateDocumentTrack(doc.id, {
        paidAmount: nextDocPaid,
        prepayAmount: nextDocPaid,
        ...(nextDocTotal > prevDocTotal
          ? { totalAmount: nextDocTotal, contractValue: nextDocTotal }
          : {}),
      } as any);
    }

    // 2. Cập nhật bảng Thanh toán (purchasingPlans) nếu có liên kết
    if (Array.isArray(params.items) && params.items.length > 0) {
      const plans = store.purchasingPlans || [];
      let remainingDelta = Math.max(0, Number(params.paidDelta || 0));
      const matchedEntries = params.items
        .map((it: any) => {
          const matchedPlan = plans.find(
            (p: any) =>
              (!params.projectCode || p.projectCode === params.projectCode) &&
              ((it.materialPlanId && p.materialPlanId === it.materialPlanId) || (it.stt && p.stt === it.stt))
          );
          return matchedPlan ? { it, matchedPlan } : null;
        })
        .filter(Boolean) as Array<{ it: any; matchedPlan: any }>;

      for (let idx = 0; idx < matchedEntries.length; idx++) {
        const { it, matchedPlan } = matchedEntries[idx];
        const explicitPaid = Number(it.payAmount ?? it.amount ?? 0);
        let itemPaid = 0;
        if (explicitPaid > 0) {
          itemPaid = explicitPaid;
        } else if (matchedEntries.length === 1) {
          itemPaid = remainingDelta;
        } else if (remainingDelta > 0) {
          const itemTotal = Number(it.totalAmount ?? matchedPlan.totalAmount ?? 0);
          const prevPaid = Number(matchedPlan.costPaidAmount ?? it.paidAmount ?? 0);
          const itemOwed = itemTotal > 0 ? Math.max(0, itemTotal - prevPaid) : 0;
          if (idx === matchedEntries.length - 1) {
            itemPaid = remainingDelta;
          } else if (itemOwed > 0) {
            itemPaid = Math.min(remainingDelta, itemOwed);
          } else {
            itemPaid = Math.round(remainingDelta / (matchedEntries.length - idx));
          }
          remainingDelta = Math.max(0, remainingDelta - itemPaid);
        }

        const prevPlanPaid = Number((matchedPlan as any).costPaidAmount || 0);
        const nextPlanPaid = prevPlanPaid + (itemPaid > 0 ? itemPaid : 0);
        const planTotal = Number((matchedPlan as any).totalAmount || it.totalAmount || 0);
        await store.updatePurchasingPlan(matchedPlan.id, {
          ...(itemPaid > 0
            ? {
                costPaidAmount: nextPlanPaid,
                ...(planTotal > 0 ? { remainingAmount: Math.max(0, planTotal - nextPlanPaid) } : {}),
              }
            : {}),
          costPaymentDate: params.paymentDate,
          costPaymentMethod: params.paymentMethodLabel,
          costPayer: params.payerName,
          costPayerName: params.payerName,
        } as any);
      }
    }
  } catch (err) {
    console.warn('[syncPaidToDocumentAndPurchasing] Lỗi đồng bộ phụ:', err);
  }
};

const incrementPurchaseItemPaidAmount = async (itemId?: string, paidDelta?: number, paymentStatus?: string) => {
  if (!itemId || !paidDelta || paidDelta <= 0) return;
  try {
    const { data: curItem } = await supabase
      .from('purchase_request_items')
      .select('paid_amount, total_amount')
      .eq('id', itemId)
      .maybeSingle();
    const nextItemPaid = Number(curItem?.paid_amount || 0) + Math.max(0, Number(paidDelta || 0));
    const itemTotal = Number(curItem?.total_amount || 0);
    const nextStatus =
      paymentStatus ||
      (itemTotal > 0 && nextItemPaid < itemTotal ? 'PARTIAL_PAID' : 'SELF_PAID_UNDER_5M');
    await supabase
      .from('purchase_request_items')
      .update({ paid_amount: nextItemPaid, payment_status: nextStatus })
      .eq('id', itemId);
  } catch (err) {
    console.warn('[incrementPurchaseItemPaidAmount] Lỗi cập nhật paid_amount dòng vật tư:', err);
  }
};

export interface SubmitPurchasePaymentInput {
  purchaseRequest: PurchaseRequest;
  amount: number;
  paymentMethod?: 'bank_transfer' | 'cash';
  paymentDate?: string;
  recipientName?: string;
  content?: string;
  note?: string;
  proofUrl?: string;
  proofName?: string;
  documentId?: string;
  itemId?: string;
  itemName?: string;
  actor: { id?: string; name?: string; username?: string; title?: string; role?: string; roleLevel?: number; role_level?: number };
  items?: any[];
  recordExpense?: boolean;
  forceDirectPay?: boolean;
}

export const submitPurchasePaymentRequest = async (input: SubmitPurchasePaymentInput) => {
  const { api } = await import('./apiSupabase');
  const { useRealtimeStore } = await import('./realtimeStore');
  const req = input.purchaseRequest;
  const amount = Math.max(0, Number(input.amount || 0));
  if (amount <= 0) {
    throw new Error('Số tiền đề nghị thanh toán phải lớn hơn 0 đ.');
  }

  const isUnderThreshold = amount < PAYMENT_SELF_APPROVAL_THRESHOLD;
  const actorRole = String(input.actor?.role || '').toLowerCase();
  const isHighestActor =
    actorRole === 'admin' ||
    Number(input.actor?.roleLevel ?? input.actor?.role_level) === 1 ||
    Boolean(input.forceDirectPay);
  const isDirectPay = isUnderThreshold || (isHighestActor && input.forceDirectPay !== false);
  const flowType: 'SELF_UNDER_5M' | 'ACCOUNTANT_OVER_5M' = isUnderThreshold ? 'SELF_UNDER_5M' : 'ACCOUNTANT_OVER_5M';
  const actorName = input.actor?.name || input.actor?.username || 'Mua hàng';
  const nowIso = new Date().toISOString();
  const payDate = input.paymentDate || nowIso.split('T')[0];
  const methodLabel = input.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản';

  if (isEdgeFinanceEnabled()) {
    try {
      const edgeRes = await callEdgeService<{
        paymentRequest: any;
        purchaseRequest: any;
        flowType: 'SELF_UNDER_5M' | 'ACCOUNTANT_OVER_5M';
        paymentStatus?: string;
      }>('finance-service', `/purchase-requests/${encodeURIComponent(req.id)}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          mode: 'submit',
          amount,
          paymentMethod: input.paymentMethod || 'bank_transfer',
          paymentDate: payDate,
          recipientName: input.recipientName || req.items?.[0]?.supplierName || 'Nhà cung cấp',
          content:
            input.content ||
            (input.itemName
              ? `Thanh toán [${req.code}] - ${input.itemName}`
              : `Thanh toán đơn mua hàng [${req.code}]`),
          note: input.note || '',
          proofUrl: input.proofUrl,
          proofName: input.proofName,
          documentId: input.documentId || req.inputDocumentId,
          itemId: input.itemId,
          itemName: input.itemName,
          items: input.items || req.items,
          recordExpense: input.recordExpense !== false,
          forceDirectPay: input.forceDirectPay,
        }),
      });

      const updatedReq = edgeRes?.purchaseRequest
        ? mapDbRowToPurchaseRequest(edgeRes.purchaseRequest)
        : null;
      if (updatedReq) {
        emitPurchaseRequestUpdated({
          requestId: updatedReq.id,
          projectCode: updatedReq.projectCode,
          status: updatedReq.status,
          version: updatedReq.version,
          updatedAt: updatedReq.updatedAt,
        });
      }

      const paidNow =
        edgeRes.flowType === 'SELF_UNDER_5M' ||
        edgeRes.paymentRequest?.status === 'PAID';
      if (paidNow) {
        await syncPaidToDocumentAndPurchasing({
          projectCode: req.projectCode,
          purchaseRequestCode: req.code,
          documentId: input.documentId || req.inputDocumentId,
          paidDelta: amount,
          paymentDate: payDate,
          paymentMethodLabel: methodLabel,
          payerName: actorName,
          items: input.items || req.items,
        });
      } else {
        try {
          const accountants = (useRealtimeStore.getState().engineers || []).filter(
            (e) =>
              isHighestLevelPerson(e) ||
              (Array.isArray(e.permissions) &&
                (e.permissions.includes('APPROVE_PAYMENT_REQUEST' as any) ||
                  e.permissions.includes('PROCESS_FUND_TRANSFER' as any))) ||
              String(e.departmentName || e.role || e.title || '').toLowerCase().includes('kế toán')
          );
          const targetIds = accountants.map((e) => e.id).filter(Boolean);
          const targetNames = accountants.map((e) => e.name).filter(Boolean);
          await useRealtimeStore.getState().addNotification({
            title: `Yêu cầu thanh toán ≥ 5 triệu [${req.code}]`,
            message: `${actorName} gửi yêu cầu thanh toán ${amount.toLocaleString('vi-VN')} đ cho đơn [${req.code}]. Vui lòng xử lý tại Trung tâm Phê duyệt.`,
            type:
              targetIds.length > 0
                ? `payment_pending:::${targetIds.join(',')}:::${targetNames.join(',')}`
                : 'payment_pending:::admin:::Kế toán',
            icon: 'payments',
            senderId: input.actor?.id || '',
            senderName: actorName,
            link: `/projects/${req.projectCode || ''}/cost-plan?tab=TECH`,
          });
        } catch {}
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
      }

      return {
        paymentRequest: edgeRes.paymentRequest,
        purchaseRequest: updatedReq,
        flowType: edgeRes.flowType,
      };
    } catch (err: any) {
      if (!shouldFallbackEdgeService(err)) {
        throw err;
      }
      console.warn('[submitPurchasePaymentRequest] finance-service chưa khả dụng, fallback luồng RPC cũ:', err.message);
    }
  }

  const totalOrderAmt = (req.items || []).reduce(
    (s, it: any) => s + Number(it.totalAmount ?? Number(it.unitPrice || 0) * Number(it.orderedQuantity || it.quantity || 0)),
    0
  );
  const prevPaid = Number(req.paidAmount || 0);
  let pendingTotal = 0;
  try {
    const pyRes = await (api as any).paymentRequests?.getAll?.({ pageSize: 500 });
    const allPy: any[] = pyRes?.data || [];
    pendingTotal = allPy
      .filter((pr: any) => {
        const matchOrder =
          (pr.purchaseRequestId && pr.purchaseRequestId === req.id) ||
          (pr.purchaseRequestCode && req.code && pr.purchaseRequestCode === req.code);
        if (!matchOrder) return false;
        const st = String(pr.status || '').toUpperCase();
        return st.startsWith('PENDING');
      })
      .reduce((s: number, pr: any) => s + Number(pr.totalAmount || pr.amount || 0), 0);
  } catch {}
  const remaining = Math.max(0, totalOrderAmt - prevPaid - pendingTotal);
  if (totalOrderAmt > 0 && amount > remaining + 1000) {
    throw new Error(
      pendingTotal > 0
        ? `Đơn hàng đã có ${pendingTotal.toLocaleString('vi-VN')} đ đang chờ duyệt. Số tiền tối đa còn có thể đề nghị là ${remaining.toLocaleString('vi-VN')} đ.`
        : `Số tiền chi vượt quá phần còn lại (${remaining.toLocaleString('vi-VN')} đ)`
    );
  }
  const remainingAfter = Math.max(0, totalOrderAmt - (prevPaid + amount));

  const createdPayment = await (api as any).paymentRequests.create({
    projectCode: req.projectCode || 'COMPANY',
    projectName: req.projectName || req.projectCode || 'Dự án',
    paymentType: 'supplier',
    recipientName: input.recipientName || req.items?.[0]?.supplierName || 'Nhà cung cấp',
    content: input.content || (input.itemName ? `Thanh toán [${req.code}] - ${input.itemName}` : `Thanh toán đơn mua hàng [${req.code}]`),
    amount,
    vatAmount: 0,
    paymentMethod: input.paymentMethod || 'bank_transfer',
    dueDate: payDate,
    note: input.note || '',
    status: isDirectPay ? 'PAID' : 'PENDING_ACCOUNTANT_APPROVAL',
    creatorId: input.actor?.id || '',
    creatorName: actorName,
    creatorTitle: input.actor?.title || input.actor?.role || 'Mua hàng',
    purchaseRequestId: req.id,
    purchaseRequestCode: req.code,
    documentId: input.documentId || req.inputDocumentId,
    itemId: input.itemId,
    itemName: input.itemName,
    flowType,
    paidAt: isDirectPay ? nowIso : undefined,
    proofUrl: input.proofUrl,
    paymentDocName: input.proofName,
    items: input.items || req.items,
  });

  if (isDirectPay) {
    const completedStatus = isUnderThreshold ? 'SELF_PAID_UNDER_5M' : 'PAID_BY_ACCOUNTANT';
    const nextPayStatus = remainingAfter > 0 && totalOrderAmt > 0 ? 'PARTIAL_PAID' : completedStatus;
    if (input.itemId) {
      await incrementPurchaseItemPaidAmount(input.itemId, amount, completedStatus);
    }
    const updatedReq = await syncPurchasePaymentStatusRpc({
      purchaseRequestId: req.id,
      paidDelta: amount,
      paymentStatus: nextPayStatus,
      paymentFlowType: flowType,
      actorName,
      note: isUnderThreshold
        ? `Tự thanh toán (< 5 triệu): ${amount.toLocaleString('vi-VN')} đ (${methodLabel})${input.itemName ? ` - ${input.itemName}` : ''}`
        : `Chi thẳng quyền Cấp 1 (≥ 5 triệu): ${amount.toLocaleString('vi-VN')} đ (${methodLabel})${input.itemName ? ` - ${input.itemName}` : ''}`,
    });

    await syncPaidToDocumentAndPurchasing({
      projectCode: req.projectCode,
      purchaseRequestCode: req.code,
      documentId: input.documentId || req.inputDocumentId,
      paidDelta: amount,
      paymentDate: payDate,
      paymentMethodLabel: methodLabel,
      payerName: actorName,
      items: input.items || req.items,
    });

    if (input.recordExpense !== false) {
      try {
        const store = useRealtimeStore.getState();
        await store.addExpense({
          projectCode: req.projectCode || 'COMPANY',
          date: payDate,
          content: isUnderThreshold
            ? `Thanh toán tự chi [< 5tr] - ${req.code}`
            : `Chi thẳng Cấp 1 [≥ 5tr] - ${req.code}`,
          description: input.content || `Thanh toán đơn mua hàng [${req.code}]`,
          unit: 'Đơn',
          quantity: 1,
          unitPrice: amount,
          amount,
          taxAmount: 0,
          totalAmount: amount,
          incomeAmount: 0,
          spenderName: actorName,
          notes: `[YCTT:${createdPayment.code}] [YCMH:${req.code}] ${isUnderThreshold ? 'Tự thanh toán dưới 5 triệu' : 'Chi thẳng quyền Cấp 1'}`,
          invoiceUrl: input.proofUrl || '',
          updatedBy: actorName,
        } as any);
      } catch (expErr) {
        console.warn('[submitPurchasePaymentRequest] Lỗi ghi nhận chi phí tự động:', expErr);
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
    }

    return { paymentRequest: createdPayment, purchaseRequest: updatedReq, flowType };
  } else {
    const updatedReq = await syncPurchasePaymentStatusRpc({
      purchaseRequestId: req.id,
      paidDelta: 0,
      paymentStatus: 'PENDING_ACCOUNTANT',
      paymentFlowType: 'ACCOUNTANT_OVER_5M',
      actorName,
      note: `Gửi Kế toán duyệt & chi (≥ 5 triệu): ${amount.toLocaleString('vi-VN')} đ${input.itemName ? ` - ${input.itemName}` : ''}`,
    });

    try {
      const store = useRealtimeStore.getState();
      const accountants = (store.engineers || []).filter(
        (e) =>
          isHighestLevelPerson(e) ||
          (Array.isArray(e.permissions) && (e.permissions.includes('APPROVE_PAYMENT_REQUEST' as any) || e.permissions.includes('PROCESS_FUND_TRANSFER' as any))) ||
          String(e.departmentName || e.role || e.title || '').toLowerCase().includes('kế toán')
      );
      const targetIds = accountants.map((e) => e.id).filter(Boolean);
      const targetNames = accountants.map((e) => e.name).filter(Boolean);
      await store.addNotification({
        title: `Yêu cầu thanh toán ≥ 5 triệu [${req.code}]`,
        message: `${actorName} gửi yêu cầu thanh toán ${amount.toLocaleString('vi-VN')} đ cho đơn [${req.code}]. Vui lòng xử lý tại Trung tâm Phê duyệt.`,
        type: targetIds.length > 0 ? `payment_pending:::${targetIds.join(',')}:::${targetNames.join(',')}` : 'payment_pending:::admin:::Kế toán',
        icon: 'payments',
        senderId: input.actor?.id || '',
        senderName: actorName,
        link: `/projects/${req.projectCode || ''}/cost-plan?tab=TECH`,
      });
    } catch {}

    return { paymentRequest: createdPayment, purchaseRequest: updatedReq, flowType };
  }
};

export const completeAccountantPaymentForPurchase = async (params: {
  paymentRequest: any;
  actor: { id?: string; name?: string; username?: string; title?: string; role?: string };
  note?: string;
  skipPaidIdempotencyCheck?: boolean;
}) => {
  const py = params.paymentRequest;
  const actorName = params.actor?.name || params.actor?.username || 'Kế toán';
  const nowIso = new Date().toISOString();
  const payDate = nowIso.split('T')[0];
  const totalAmt = Number(py.totalAmount || py.amount || 0);
  const methodLabel = py.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản';

  if (py.purchaseRequestId) {
    if (isEdgeFinanceEnabled()) {
      try {
        const edgeRes = await callEdgeService<{
          purchaseRequest: any;
          idempotent?: boolean;
        }>('finance-service', `/purchase-requests/${encodeURIComponent(py.purchaseRequestId)}/pay`, {
          method: 'POST',
          body: JSON.stringify({
            mode: 'accountant_complete',
            paymentRequestId: py.id,
            amount: totalAmt,
            paymentMethod: py.paymentMethod || 'bank_transfer',
            paymentDate: payDate,
            itemId: py.itemId,
            itemName: py.itemName,
            documentId: py.documentId,
            proofUrl: py.paymentDocUrl || py.proofUrl,
            note: params.note,
            recordExpense: false,
          }),
        });

        if (edgeRes?.idempotent) {
          return null;
        }

        const updatedReq = edgeRes?.purchaseRequest
          ? mapDbRowToPurchaseRequest(edgeRes.purchaseRequest)
          : null;
        if (updatedReq) {
          emitPurchaseRequestUpdated({
            requestId: updatedReq.id,
            projectCode: updatedReq.projectCode,
            status: updatedReq.status,
            version: updatedReq.version,
            updatedAt: updatedReq.updatedAt,
          });
        }

        await syncPaidToDocumentAndPurchasing({
          projectCode: py.projectCode,
          purchaseRequestCode: py.purchaseRequestCode,
          documentId: py.documentId,
          paidDelta: totalAmt,
          paymentDate: payDate,
          paymentMethodLabel: methodLabel,
          payerName: actorName,
          items: py.items,
        });

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
        }
        return updatedReq;
      } catch (err: any) {
        if (!shouldFallbackEdgeService(err)) {
          throw err;
        }
        console.warn('[completeAccountantPaymentForPurchase] finance-service chưa khả dụng, fallback luồng RPC cũ:', err.message);
      }
    }

    // Idempotency check: đọc lại trạng thái từ activity_logs, nếu đã PAID thì bỏ qua tránh cộng đúp
    if (!params.skipPaidIdempotencyCheck && py.id) {
      try {
        const { data: pyRow } = await supabase
          .from('activity_logs')
          .select('id, action')
          .eq('id', py.id)
          .maybeSingle();
        if (pyRow?.action) {
          const parsed = typeof pyRow.action === 'string' ? JSON.parse(pyRow.action) : pyRow.action;
          if (String(parsed?.status || '').toUpperCase() === 'PAID') {
            return null;
          }
        }
      } catch {}
    }
    if (py.itemId && totalAmt > 0) {
      await incrementPurchaseItemPaidAmount(py.itemId, totalAmt, 'PAID_BY_ACCOUNTANT');
    }
    const updatedReq = await syncPurchasePaymentStatusRpc({
      purchaseRequestId: py.purchaseRequestId,
      paidDelta: totalAmt,
      paymentStatus: 'PAID_BY_ACCOUNTANT',
      paymentFlowType: 'ACCOUNTANT_OVER_5M',
      actorName,
      note: params.note || `Kế toán xác nhận chi (${py.code || 'YCTT'}): ${totalAmt.toLocaleString('vi-VN')} đ${py.itemName ? ` - ${py.itemName}` : ''}`,
    });

    await syncPaidToDocumentAndPurchasing({
      projectCode: py.projectCode,
      purchaseRequestCode: py.purchaseRequestCode,
      documentId: py.documentId,
      paidDelta: totalAmt,
      paymentDate: payDate,
      paymentMethodLabel: methodLabel,
      payerName: actorName,
      items: py.items,
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
    }

    return updatedReq;
  }
  return null;
};
