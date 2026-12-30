import { supabase } from '../lib/supabase';
import { isHighestLevelPerson } from '../utils/taskPermission';
import { hasPermission } from './authStore';
import { callEdgeService, isEdgeFinanceEnabled, shouldFallbackEdgeService } from './serviceClient';

export type FundRequestStatus =
  | 'DRAFT'
  | 'PENDING_CHECK'
  | 'CHECKED_WAITING_APPROVAL'
  | 'APPROVED_WAITING_ACCOUNTING'
  | 'ACCOUNTING_PROCESSING'
  | 'TRANSFERRED_WAITING_CONFIRMATION'
  | 'COMPLETED'
  | 'REJECTED'
  | 'NEED_MORE_INFO';

export interface FundRequestAuditLog {
  id?: string;
  action: string;
  actorId?: string;
  actorName: string;
  actorRole?: string;
  prevStatus?: string;
  nextStatus?: string;
  timestamp: string;
  note?: string;
  amountSnapshot?: number;
  attachmentUrl?: string;
  signatureUrl?: string;
}

export type FundSourceType = 'PROJECT' | 'PAYROLL' | 'OFFICE' | 'GENERAL';
export type FundPaymentFlowType = 'SELF_PAID' | 'ACCOUNTANT_TRANSFER';
export const COMPANY_PAYMENT_THRESHOLD = 5_000_000;

export interface FundRequest {
  id: string;
  code: string;
  requestCode?: string;
  companyId?: string;
  projectCode: string;
  projectName?: string;
  sourceType?: FundSourceType;
  sourceRef?: string;
  paymentFlowType?: FundPaymentFlowType;
  payrollItemIds?: string[];
  type: string;
  amount: number;
  purpose: string;
  reason?: string;
  neededDate?: string;
  creatorId?: string;
  requesterId?: string;
  creatorName: string;
  requesterName?: string;
  creatorTitle?: string;
  creatorSignature?: string;
  checkerId?: string;
  checkerName?: string;
  checkerTitle?: string;
  checkerSignature?: string;
  reviewerId?: string;
  approverId?: string;
  reviewerName?: string;
  approverName?: string;
  reviewerTitle?: string;
  reviewerSignature?: string;
  accountantId?: string;
  accountantName?: string;
  accountantSignature?: string;
  receiverSignature?: string;
  transferAmount?: number;
  transferDate?: string;
  transactionCode?: string;
  transferDocUrl?: string;
  transferNote?: string;
  receivedAmount?: number;
  note?: string;
  status: FundRequestStatus;
  previousStatusBeforeInfo?: string;
  version: number;
  updatedBy?: string;
  createdAt: string;
  updatedAt?: string;
  history: FundRequestAuditLog[];
}

export const FUND_REQUEST_UPDATED_EVENT = 'fund-request-updated';

export interface FundRequestUpdatedDetail {
  requestId: string;
  projectCode?: string;
  status?: FundRequestStatus | string;
  version?: number;
  updatedAt: string;
}

export const emitFundRequestUpdated = (
  detail: Omit<FundRequestUpdatedDetail, 'updatedAt'> & { updatedAt?: string }
) => {
  const payload: FundRequestUpdatedDetail = {
    ...detail,
    updatedAt: detail.updatedAt || new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FUND_REQUEST_UPDATED_EVENT, { detail: payload }));
  }
  try {
    supabase.channel('fund-request-rt-global').send({
      type: 'broadcast',
      event: FUND_REQUEST_UPDATED_EVENT,
      payload,
    });
  } catch {}
};

export const subscribeFundRequestUpdated = (
  handler: (detail: FundRequestUpdatedDetail) => void
): (() => void) => {
  const onDomEvent = (ev: Event) => {
    const custom = ev as CustomEvent<FundRequestUpdatedDetail>;
    if (custom.detail?.requestId) handler(custom.detail);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(FUND_REQUEST_UPDATED_EVENT, onDomEvent);
  }
  const channel = supabase
    .channel(`fr-sync-${Math.random().toString(36).slice(2, 8)}`)
    .on('broadcast', { event: FUND_REQUEST_UPDATED_EVENT }, (msg: any) => {
      if (msg?.payload?.requestId) handler(msg.payload as FundRequestUpdatedDetail);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'fund_requests' }, (payload: any) => {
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
    .on('postgres_changes', { event: '*', schema: 'public', table: 'fund_request_history' }, (payload: any) => {
      const row = payload.new || payload.old;
      if (row?.fund_request_id) {
        handler({
          requestId: row.fund_request_id,
          updatedAt: row.created_at || new Date().toISOString(),
        });
      }
    })
    .subscribe();

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(FUND_REQUEST_UPDATED_EVENT, onDomEvent);
    }
    supabase.removeChannel(channel);
  };
};

export const FUND_STATUS_META: Record<
  string,
  { label: string; tooltip?: string; badge: string; isTerminal?: boolean }
> = {
  DRAFT: { label: 'Nháp', badge: 'bg-slate-100 text-slate-700 border-slate-300' },
  PENDING: { label: 'Chờ kiểm tra', badge: 'bg-slate-50 text-amber-700 border-slate-200' },
  PENDING_CHECK: { label: 'Chờ kiểm tra', badge: 'bg-slate-50 text-amber-700 border-slate-200' },
  CHECKED_WAITING_APPROVAL: { label: 'Chờ duyệt', badge: 'bg-slate-50 text-blue-700 border-slate-200' },
  APPROVED_WAITING_ACCOUNTING: { label: 'Chờ chuyển khoản', badge: 'bg-slate-50 text-slate-800 border-slate-200' },
  APPROVED_WAITING_TRANSFER: { label: 'Chờ chuyển khoản', badge: 'bg-slate-50 text-slate-800 border-slate-200' },
  ACCOUNTING_PROCESSING: { label: 'Đang xử lý chuyển tiền', badge: 'bg-slate-50 text-slate-800 border-slate-200' },
  TRANSFERRED: { label: 'Chờ xác nhận nhận tiền', badge: 'bg-slate-50 text-slate-800 border-slate-200' },
  TRANSFERRED_WAITING_CONFIRMATION: { label: 'Chờ xác nhận nhận tiền', badge: 'bg-slate-50 text-slate-800 border-slate-200' },
  COMPLETED: { label: 'Hoàn tất', badge: 'bg-white text-emerald-700 border-emerald-300', isTerminal: true },
  REJECTED: { label: 'Từ chối', badge: 'bg-rose-50 text-rose-700 border-rose-200', isTerminal: true },
  REJECTED_BY_CHECKER: {
    label: 'Bị từ chối khi kiểm tra',
    tooltip: 'Người kiểm tra từ chối',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    isTerminal: true,
  },
  CANCELLED: { label: 'Đã hủy', badge: 'bg-slate-100 text-slate-600 border-slate-300', isTerminal: true },
  NEED_MORE_INFO: { label: 'Cần bổ sung thông tin', badge: 'bg-slate-50 text-amber-700 border-slate-200' },
};

export const getFundStatusMeta = (status?: string) => {
  const key = String(status || 'PENDING_CHECK').trim().toUpperCase();
  const meta = FUND_STATUS_META[key];
  if (meta) return meta;
  if (status) {
    console.warn('[FundStatus] Unknown fund request status code:', status);
  }
  return {
    label: 'Trạng thái chưa xác định',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
  };
};

export const FUND_ACTION_LABELS: Record<string, string> = {
  CREATE: 'Tạo yêu cầu cấp quỹ',
  CHECK: 'Xác nhận kiểm tra',
  CHECKED_WAITING_APPROVAL: 'Xác nhận kiểm tra',
  APPROVE: 'Phê duyệt yêu cầu',
  APPROVED_WAITING_ACCOUNTING: 'Phê duyệt yêu cầu',
  APPROVED_WAITING_TRANSFER: 'Phê duyệt yêu cầu',
  ASSIGN_ACCOUNTANT: 'Chuyển kế toán/thủ quỹ xử lý',
  REASSIGN_ACCOUNTANT: 'Phân công / Chuyển kế toán xử lý',
  SUPPLEMENT_UNC: 'Bổ sung chứng từ UNC / Mã GD',
  EDIT_DETAILS: 'Chỉnh sửa nội dung phiếu',
  ACCEPT_TRANSFER: 'Tiếp nhận xử lý chuyển khoản',
  ACCOUNTING_PROCESSING: 'Tiếp nhận xử lý chuyển khoản',
  TRANSFER: 'Xác nhận chuyển tiền',
  TRANSFERRED_WAITING_CONFIRMATION: 'Xác nhận chuyển tiền',
  CONFIRM_RECEIPT: 'Xác nhận đã nhận tiền',
  COMPLETED: 'Xác nhận đã nhận tiền',
  REJECT_BY_CHECKER: 'Từ chối khi kiểm tra',
  REJECTED_BY_CHECKER: 'Từ chối khi kiểm tra',
  REJECT: 'Từ chối yêu cầu',
  REJECTED: 'Từ chối yêu cầu',
  NEED_MORE_INFO: 'Yêu cầu bổ sung thông tin',
};

export const getFundActionLabel = (action?: string): string => {
  const key = String(action || '').trim().toUpperCase();
  if (FUND_ACTION_LABELS[key]) return FUND_ACTION_LABELS[key];
  if (action) {
    console.warn('[FundAction] Unknown fund action code:', action);
  }
  return 'Đã cập nhật trạng thái';
};

export const isFundTerminal = (status?: string): boolean => {
  const key = String(status || '') as FundRequestStatus;
  return Boolean(FUND_STATUS_META[key]?.isTerminal);
};

const isSelfCreator = (fr: FundRequest, user: any): boolean => {
  if (!user || !fr) return false;
  const uid = String(user.id || '').trim().toLowerCase();
  const cId = String(fr.creatorId || '').trim().toLowerCase();
  const rId = String(fr.requesterId || '').trim().toLowerCase();
  if (uid && ((cId && cId === uid) || (rId && rId === uid))) return true;
  const uName = String(user.name || '').trim().toLowerCase();
  const uUser = String(user.username || '').trim().toLowerCase();
  const cName = String(fr.creatorName || fr.requesterName || '').trim().toLowerCase();
  const cBy = String((fr as any).createdBy || '').trim().toLowerCase();
  if (uName && cName && uName === cName) return true;
  return Boolean(uUser && ((cName && uUser === cName) || (cBy && uUser === cBy)));
};

export const canCheckFund = (fr: FundRequest, user: any): boolean => {
  if (!user || !fr) return false;
  if (fr.status !== 'PENDING_CHECK') return false;
  if (isHighestLevelPerson(user)) return true;
  if (isSelfCreator(fr, user)) return false;
  return Boolean(fr.checkerId && String(fr.checkerId) === String(user.id));
};

export const canApproveFund = (fr: FundRequest, user: any): boolean => {
  if (!user || !fr) return false;
  if (fr.status !== 'CHECKED_WAITING_APPROVAL') return false;
  if (isHighestLevelPerson(user)) return true;
  if (isSelfCreator(fr, user)) return false;
  const revId = fr.reviewerId || fr.approverId;
  if (revId && String(revId) === String(user.id)) return true;
  return !revId && hasPermission(user, 'APPROVE_FUND_REQUEST');
};

export const canAcceptTransferFund = (fr: FundRequest, user: any): boolean => {
  if (!user || !fr) return false;
  if (fr.status !== 'APPROVED_WAITING_ACCOUNTING') return false;
  if (isHighestLevelPerson(user)) return true;
  if (!hasPermission(user, 'PROCESS_FUND_TRANSFER')) return false;
  return !fr.accountantId || String(fr.accountantId) === String(user.id);
};

export const canConfirmTransferFund = (fr: FundRequest, user: any): boolean => {
  if (!user || !fr) return false;
  if (!['APPROVED_WAITING_ACCOUNTING', 'ACCOUNTING_PROCESSING'].includes(fr.status)) return false;
  if (isHighestLevelPerson(user)) return true;
  if (!hasPermission(user, 'PROCESS_FUND_TRANSFER')) return false;
  return !fr.accountantId || String(fr.accountantId) === String(user.id);
};

export const canConfirmReceiptFund = (fr: FundRequest, user: any): boolean => {
  if (!user || !fr) return false;
  if (fr.status !== 'TRANSFERRED_WAITING_CONFIRMATION') return false;
  if (isHighestLevelPerson(user)) return true;
  return isSelfCreator(fr, user);
};

export const canRejectOrNeedInfoFund = (fr: FundRequest, user: any): boolean => {
  if (!user || !fr) return false;
  if (isFundTerminal(fr.status)) return false;
  if (isHighestLevelPerson(user)) return true;
  return canCheckFund(fr, user) || canApproveFund(fr, user) || canConfirmTransferFund(fr, user);
};

export const getFundActionQueueType = (
  fr: FundRequest,
  user: any
): 'check' | 'approve' | 'reconcile' | 'receive' | null => {
  if (canCheckFund(fr, user)) return 'check';
  if (canApproveFund(fr, user)) return 'approve';
  if (canConfirmTransferFund(fr, user)) return 'reconcile';
  if (canConfirmReceiptFund(fr, user)) return 'receive';
  return null;
};

export const isFundRelatedToUser = (fr: FundRequest, user: any): boolean => {
  if (!user || !fr) return false;
  if (isHighestLevelPerson(user)) return true;
  if (getFundActionQueueType(fr, user) !== null) return true;
  const uid = String(user.id || '');
  return (
    isSelfCreator(fr, user) ||
    String(fr.checkerId || '') === uid ||
    String(fr.reviewerId || fr.approverId || '') === uid ||
    String(fr.accountantId || '') === uid ||
    hasPermission(user, 'CHECK_FUND_REQUEST') ||
    hasPermission(user, 'APPROVE_FUND_REQUEST') ||
    hasPermission(user, 'PROCESS_FUND_TRANSFER')
  );
};

export const mergeFundRequestIfNewer = (
  list: FundRequest[],
  incoming: FundRequest | null | undefined
): FundRequest[] => {
  if (!incoming?.id) return list;
  const idx = list.findIndex((r) => r.id === incoming.id);
  if (idx === -1) return [incoming, ...list];
  const existing = list[idx];
  const incVer = Number(incoming.version ?? 0);
  const curVer = Number(existing.version ?? 0);
  if (incVer > 0 && curVer > 0 && incVer < curVer) {
    return list;
  }
  const next = [...list];
  next[idx] = incoming;
  return next;
};

export const mapDbRowToFundRequest = (row: any): FundRequest => {
  const history: FundRequestAuditLog[] = Array.isArray(row.fund_request_history)
    ? row.fund_request_history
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
          amountSnapshot: h.amount_snapshot ? Number(h.amount_snapshot) : undefined,
          attachmentUrl: h.attachment_url,
          signatureUrl: h.signature_url,
        }))
        .sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    : Array.isArray(row.history)
    ? row.history
    : [];

  return {
    id: row.id,
    code: row.code || row.requestCode || '',
    requestCode: row.code || row.requestCode || '',
    companyId: row.company_id || row.companyId,
    projectCode: row.project_code || row.projectCode || '',
    projectName: row.project_name || row.projectName || '',
    sourceType: (row.source_type || row.sourceType || 'PROJECT') as FundSourceType,
    sourceRef: row.source_ref || row.sourceRef || '',
    paymentFlowType: (row.payment_flow_type || row.paymentFlowType || 'ACCOUNTANT_TRANSFER') as FundPaymentFlowType,
    payrollItemIds: Array.isArray(row.payroll_item_ids)
      ? row.payroll_item_ids
      : Array.isArray(row.payrollItemIds)
      ? row.payrollItemIds
      : [],
    type: row.type || 'Tạm ứng',
    amount: Number(row.amount || 0),
    purpose: row.purpose || row.reason || '',
    reason: row.purpose || row.reason || '',
    neededDate: row.needed_date || row.neededDate || '',
    creatorId: row.creator_id || row.creatorId || '',
    requesterId: row.creator_id || row.requesterId || '',
    creatorName: row.creator_name || row.creatorName || '',
    requesterName: row.creator_name || row.requesterName || '',
    creatorTitle: row.creator_title || row.creatorTitle || '',
    creatorSignature: row.creator_signature || row.creatorSignature,
    checkerId: row.checker_id || row.checkerId || '',
    checkerName: row.checker_name || row.checkerName || '',
    checkerTitle: row.checker_title || row.checkerTitle || '',
    checkerSignature: row.checker_signature || row.checkerSignature,
    reviewerId: row.reviewer_id || row.reviewerId || '',
    approverId: row.reviewer_id || row.approverId || '',
    reviewerName: row.reviewer_name || row.reviewerName || '',
    approverName: row.reviewer_name || row.approverName || '',
    reviewerTitle: row.reviewer_title || row.reviewerTitle || '',
    reviewerSignature: row.reviewer_signature || row.reviewerSignature,
    accountantId: row.accountant_id || row.accountantId || '',
    accountantName: row.accountant_name || row.accountantName || '',
    accountantSignature: row.accountant_signature || row.accountantSignature,
    receiverSignature: row.receiver_signature || row.receiverSignature,
    transferAmount: row.transfer_amount !== null && row.transfer_amount !== undefined ? Number(row.transfer_amount) : row.transferAmount,
    transferDate: row.transfer_date || row.transferDate,
    transactionCode: row.transaction_code || row.transactionCode,
    transferDocUrl: row.transfer_doc_url || row.transferDocUrl,
    transferNote: row.transfer_note || row.transferNote,
    receivedAmount: row.received_amount !== null && row.received_amount !== undefined ? Number(row.received_amount) : row.receivedAmount,
    note: row.note || '',
    status: (row.status || 'PENDING_CHECK') as FundRequestStatus,
    previousStatusBeforeInfo: row.previous_status_before_info || row.previousStatusBeforeInfo,
    version: Number(row.version ?? 1),
    updatedBy: row.updated_by || row.updatedBy,
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    updatedAt: row.updated_at || row.updatedAt,
    history,
  };
};

export const createFundRequestRpc = async (input: {
  projectCode: string;
  projectName?: string;
  amount: number;
  type?: string;
  purpose: string;
  neededDate: string;
  checkerId?: string;
  checkerName?: string;
  checkerTitle?: string;
  reviewerId?: string;
  reviewerName?: string;
  reviewerTitle?: string;
  accountantId?: string;
  accountantName?: string;
  note?: string;
  creatorSignature?: string;
  isDraft?: boolean;
  sourceType?: FundSourceType;
  sourceRef?: string;
  paymentFlowType?: FundPaymentFlowType;
  payrollItemIds?: string[];
  transferDocUrl?: string;
}): Promise<FundRequest> => {
  if (isEdgeFinanceEnabled()) {
    try {
      const edgeRes = await callEdgeService<{ data: any }>('finance-service', '/fund-requests/create', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      if (edgeRes?.data) {
        const mapped = mapDbRowToFundRequest(edgeRes.data);
        emitFundRequestUpdated({
          requestId: mapped.id,
          projectCode: mapped.projectCode,
          status: mapped.status,
          version: mapped.version,
          updatedAt: mapped.updatedAt,
        });
        return mapped;
      }
    } catch (err: any) {
      if (!shouldFallbackEdgeService(err)) {
        throw err;
      }
      console.warn('[createFundRequestRpc] finance-service chưa khả dụng, fallback về RPC:', err.message);
    }
  }

  const { data, error } = await supabase.rpc('create_fund_request', {
    p_project_code: input.projectCode,
    p_project_name: input.projectName || input.projectCode,
    p_amount: Number(input.amount || 0),
    p_type: input.type || 'Tạm ứng',
    p_purpose: input.purpose,
    p_needed_date: input.neededDate || null,
    p_checker_id: input.checkerId || null,
    p_checker_name: input.checkerName || null,
    p_checker_title: input.checkerTitle || null,
    p_reviewer_id: input.reviewerId || null,
    p_reviewer_name: input.reviewerName || null,
    p_reviewer_title: input.reviewerTitle || null,
    p_accountant_id: input.accountantId || null,
    p_accountant_name: input.accountantName || null,
    p_note: input.note || null,
    p_creator_signature: input.creatorSignature || null,
    p_is_draft: Boolean(input.isDraft),
    p_source_type: input.sourceType || 'PROJECT',
    p_source_ref: input.sourceRef || null,
    p_payment_flow_type: input.paymentFlowType || 'ACCOUNTANT_TRANSFER',
    p_payroll_item_ids: input.payrollItemIds || [],
    p_transfer_doc_url: input.transferDocUrl || null,
  });
  if (error) {
    throw new Error(error.message || 'Lỗi tạo yêu cầu cấp quỹ trên máy chủ');
  }
  const mapped = mapDbRowToFundRequest(data);
  emitFundRequestUpdated({
    requestId: mapped.id,
    projectCode: mapped.projectCode,
    status: mapped.status,
    version: mapped.version,
    updatedAt: mapped.updatedAt,
  });
  return mapped;
};

export const reviewFundRequestRpc = async (params: {
  requestId: string;
  targetStatus: FundRequestStatus;
  expectedVersion?: number;
  accountantId?: string;
  accountantName?: string;
  transferAmount?: number | null;
  transferDate?: string | null;
  transactionCode?: string | null;
  transferDocUrl?: string | null;
  transferNote?: string | null;
  receivedAmount?: number | null;
  signature?: string | null;
  note?: string | null;
}): Promise<FundRequest> => {
  if (isEdgeFinanceEnabled()) {
    try {
      const edgeRes = await callEdgeService<{ data: any }>(
        'finance-service',
        `/fund-requests/${encodeURIComponent(params.requestId)}/review`,
        {
          method: 'POST',
          body: JSON.stringify(params),
        }
      );
      if (edgeRes?.data) {
        const mapped = mapDbRowToFundRequest(edgeRes.data);
        emitFundRequestUpdated({
          requestId: mapped.id,
          projectCode: mapped.projectCode,
          status: mapped.status,
          version: mapped.version,
          updatedAt: mapped.updatedAt,
        });
        return mapped;
      }
    } catch (err: any) {
      if (!shouldFallbackEdgeService(err)) {
        throw err;
      }
      console.warn('[reviewFundRequestRpc] finance-service chưa khả dụng, fallback về RPC:', err.message);
    }
  }

  const { data, error } = await supabase.rpc('review_fund_request', {
    p_request_id: params.requestId,
    p_target_status: params.targetStatus,
    p_expected_version: params.expectedVersion ?? null,
    p_accountant_id: params.accountantId || null,
    p_accountant_name: params.accountantName || null,
    p_transfer_amount: params.transferAmount ?? null,
    p_transfer_date: params.transferDate || null,
    p_transaction_code: params.transactionCode || null,
    p_transfer_doc_url: params.transferDocUrl || null,
    p_transfer_note: params.transferNote || null,
    p_received_amount: params.receivedAmount ?? null,
    p_signature: params.signature || null,
    p_note: params.note || null,
  });
  if (error) {
    throw new Error(error.message || 'Lỗi cập nhật trạng thái yêu cầu cấp quỹ');
  }
  if (!data) {
    throw new Error('RPC review_fund_request không trả về dữ liệu phiếu');
  }
  const mapped = mapDbRowToFundRequest(data);
  emitFundRequestUpdated({
    requestId: mapped.id,
    projectCode: mapped.projectCode,
    status: mapped.status,
    version: mapped.version,
    updatedAt: mapped.updatedAt,
  });
  return mapped;
};

export const supplementFundRequestUnc = async (params: {
  requestId: string;
  transferDocUrl?: string | null;
  transactionCode?: string | null;
  transferDate?: string | null;
  note?: string | null;
}): Promise<FundRequest> => {
  if (isEdgeFinanceEnabled()) {
    try {
      const edgeRes = await callEdgeService<{ data: any }>(
        'finance-service',
        `/fund-requests/${encodeURIComponent(params.requestId)}/review`,
        {
          method: 'POST',
          body: JSON.stringify({ ...params, mode: 'supplement_unc' }),
        }
      );
      if (edgeRes?.data) {
        const mapped = mapDbRowToFundRequest(edgeRes.data);
        emitFundRequestUpdated({
          requestId: mapped.id,
          projectCode: mapped.projectCode,
          status: mapped.status,
          version: mapped.version,
          updatedAt: mapped.updatedAt,
        });
        return mapped;
      }
    } catch (err: any) {
      if (!shouldFallbackEdgeService(err)) {
        throw err;
      }
      console.warn('[supplementFundRequestUnc] finance-service chưa khả dụng, fallback về RPC:', err.message);
    }
  }

  const { data, error } = await supabase.rpc('supplement_fund_request_unc', {
    p_request_id: params.requestId,
    p_transfer_doc_url: params.transferDocUrl ?? null,
    p_transaction_code: params.transactionCode ?? null,
    p_transfer_date: params.transferDate || null,
    p_note: params.note || null,
  });
  if (error) {
    throw new Error(error.message || 'Lỗi bổ sung chứng từ UNC');
  }
  if (!data) {
    throw new Error('RPC supplement_fund_request_unc không trả về dữ liệu');
  }
  const mapped = mapDbRowToFundRequest(data);
  emitFundRequestUpdated({
    requestId: mapped.id,
    projectCode: mapped.projectCode,
    status: mapped.status,
    version: mapped.version,
    updatedAt: mapped.updatedAt,
  });
  return mapped;
};

export const updateFundRequestDetailsRpc = async (params: {
  requestId: string;
  amount?: number;
  purpose?: string;
  neededDate?: string | null;
  projectCode?: string;
  projectName?: string;
  note?: string | null;
}): Promise<FundRequest> => {
  const { data, error } = await supabase.rpc('update_fund_request_details', {
    p_request_id: params.requestId,
    p_amount: params.amount ?? null,
    p_purpose: params.purpose ?? null,
    p_needed_date: params.neededDate || null,
    p_project_code: params.projectCode ?? null,
    p_project_name: params.projectName ?? null,
    p_note: params.note ?? null,
  });
  if (error) {
    throw new Error(error.message || 'Lỗi cập nhật thông tin phiếu cấp quỹ');
  }
  if (!data) {
    throw new Error('RPC update_fund_request_details không trả về dữ liệu');
  }
  const mapped = mapDbRowToFundRequest(data);
  emitFundRequestUpdated({
    requestId: mapped.id,
    projectCode: mapped.projectCode,
    status: mapped.status,
    version: mapped.version,
    updatedAt: mapped.updatedAt,
  });
  return mapped;
};
