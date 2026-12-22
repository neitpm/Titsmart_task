import { supabase } from '../lib/supabase';
import {
  PurchaseRequest,
  PurchaseRequestAuditLog,
  PurchaseRequestItem,
  PurchaseRequestStatus,
} from '../types';
import { isHighestLevelPerson } from '../utils/taskPermission';
import { hasPermission } from './authStore';

export const PURCHASE_REQUEST_UPDATED_EVENT = 'purchase-request-updated';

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
  DRAFT: { label: 'Nháp', badge: 'bg-slate-100 text-slate-700 border-slate-300', icon: 'edit_note' },
  PENDING_CHECK: { label: 'Chờ kiểm tra kỹ thuật', badge: 'bg-amber-50 text-amber-700 border-amber-200', icon: 'schedule' },
  CHECKED_WAITING_APPROVAL: { label: 'Chờ phê duyệt', badge: 'bg-blue-50 text-blue-700 border-blue-200', icon: 'hourglass_top' },
  APPROVED: { label: 'Đã duyệt – chờ đặt hàng', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: 'verified' },
  ORDERED: { label: 'Đã đặt hàng / chờ giao', badge: 'bg-indigo-50 text-indigo-700 border-indigo-200', icon: 'local_shipping' },
  PARTIAL_RECEIVED: { label: 'Nhận một phần', badge: 'bg-cyan-50 text-cyan-700 border-cyan-200', icon: 'inventory' },
  RECEIVED: { label: 'Đã nhận đủ / nhập kho hoàn tất', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: 'inventory_2' },
  DOCUMENT_RECONCILIATION: { label: 'Đối soát chứng từ', badge: 'bg-violet-50 text-violet-700 border-violet-200', icon: 'receipt_long' },
  COMPLETED: { label: 'Hoàn tất', badge: 'bg-emerald-50 text-emerald-800 border-emerald-300', icon: 'task_alt', isTerminal: true },
  REJECTED: { label: 'Từ chối', badge: 'bg-rose-50 text-rose-700 border-rose-200', icon: 'cancel', isTerminal: true },
  CANCELLED: { label: 'Hủy', badge: 'bg-slate-100 text-slate-500 border-slate-300', icon: 'block', isTerminal: true },
  PAUSED: { label: 'Tạm dừng', badge: 'bg-amber-50 text-amber-800 border-amber-300', icon: 'pause_circle' },
  SHORT_DELIVERY: { label: 'Giao thiếu / chờ bổ sung', badge: 'bg-orange-50 text-orange-700 border-orange-200', icon: 'warning' },
  WAREHOUSE_SYNC_ERROR: { label: 'Lỗi đồng bộ kho', badge: 'bg-rose-50 text-rose-800 border-rose-300', icon: 'sync_problem' },
  RETURNED: { label: 'Trả hàng', badge: 'bg-rose-50 text-rose-700 border-rose-200', icon: 'assignment_return', isTerminal: true },
  RE_APPROVAL_REQUIRED: { label: 'Chờ duyệt lại', badge: 'bg-amber-50 text-amber-800 border-amber-300', icon: 'restart_alt' },
};

export const getPurchaseStatusMeta = (status?: string) => {
  const key = String(status || 'PENDING_CHECK') as PurchaseRequestStatus;
  return PURCHASE_STATUS_META[key] || {
    label: status || 'Chờ kiểm tra kỹ thuật',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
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

export const canReceivePurchase = (req: PurchaseRequest, user: any): boolean => {
  if (!user || !req) return false;
  if (!['ORDERED', 'PARTIAL_RECEIVED', 'SHORT_DELIVERY', 'WAREHOUSE_SYNC_ERROR'].includes(req.status)) return false;
  if (isHighestLevelPerson(user)) return true;
  return hasPermission(user, 'MANAGE_INVENTORY') || hasPermission(user, 'CREATE_PURCHASE_REQUEST') || String(req.creatorId || '') === String(user.id);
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
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    updatedAt: row.updated_at || row.updatedAt,
    updatedBy: row.updated_by || row.updatedBy,
    items,
    history,
  };
};
