import {
  hasValidAuthSession,
  isAuthPermissionError,
  recoverOrForceLogoutOnAuthError,
  supabase,
} from '../../lib/supabase';
import { NotificationItem } from '../../types';
import {
  deleteStorageFiles,
  getCurrentCompanyId,
  mapArray,
  parseInvoiceUrls,
  recordMissingCol,
  stripKnownMissingCols,
  toCamelCase,
  UUID_RE,
} from './sharedHelpers';
import { translateDbError } from '../../utils/formValidation';

let notifInsertStartIdx = 1;

const parseNotificationMeta = (n: any) => {
  if (!n || typeof n.message !== 'string') return n;
  const m = n.message.match(/\u200B\[\[META:([^\]]*)\]\]$/);
  if (!m) return n;
  try {
    const meta = JSON.parse(decodeURIComponent(m[1]));
    return {
      ...n,
      message: n.message.replace(m[0], ''),
      link: n.link || meta.l || undefined,
      senderId: n.senderId || meta.s || undefined,
      senderName: n.senderName || meta.n || undefined,
    };
  } catch {
    return { ...n, message: n.message.replace(m[0], '') };
  }
};

const stripDocMetaTags = (raw?: string) =>
  String(raw || '')
    .replace(/\[STATUS:[^\]]+\]/g, '')
    .replace(/\[FLOW:(?:input|output)\]/gi, '')
    .replace(/\[TAX:[^\]]+\]/gi, '')
    .trim();

const parseDocTaxTag = (raw?: string) => {
  const m = String(raw || '').match(/\[TAX:([^|\]]*)\|([^|\]]*)\|([^\]]*)\]/i);
  if (!m) return {};
  const vatRate = m[1] !== '' && Number.isFinite(Number(m[1])) ? Number(m[1]) : undefined;
  const beforeTaxAmount = m[2] !== '' && Number.isFinite(Number(m[2])) ? Number(m[2]) : undefined;
  const vatAmount = m[3] !== '' && Number.isFinite(Number(m[3])) ? Number(m[3]) : undefined;
  return { vatRate, beforeTaxAmount, vatAmount };
};

export const documentTracksApi = {
  getDocumentTracks: async () => {
    try {
      const validJwt = await hasValidAuthSession();
      if (!validJwt) return [];

      const companyId = getCurrentCompanyId();
      const buildQuery = () => {
        let query = supabase
          .from('document_tracks')
          .select('*')
          .order('created_at', { ascending: false });
        if (companyId) {
          query = query.eq('company_id', companyId);
        }
        return query;
      };

      let { data, error } = await buildQuery();
      if (error && isAuthPermissionError(error)) {
        const recovered = await recoverOrForceLogoutOnAuthError(error);
        if (recovered) {
          ({ data, error } = await buildQuery());
        }
      }
      if (error) return [];

      return (data || []).map((row: any) => {
        const notesText = row.notes || '';
        let parsedDocStatus = row.doc_status || row.status || 'Chưa ký';
        let parsedPaymentStatus = row.payment_status || 'Chưa thanh toán';
        let parsedIsCompleted = !!row.is_completed;
        let parsedCreatorId = row.created_by_id || row.created_by || '';
        let parsedCreatorName = row.created_by_name || row.created_by || '';
        let parsedUpdatedBy = row.updated_by || '';
        let cleanNotes = notesText;
        let parsedFlowType: 'input' | 'output' | 'unclassified' =
          row.flow_type === 'input' || row.flow_type === 'output'
            ? row.flow_type
            : 'unclassified';

        if (notesText.includes('[STATUS:')) {
          const match = notesText.match(
            /\[STATUS:([^|]+)\|PAY:([^|]+)\|COMP:([^|\]]+)(?:\|CREATOR:([^|]*))?(?:\|CID:([^|]*))?(?:\|UPD:([^\]]*))?\]/
          );
          if (match) {
            parsedDocStatus = match[1];
            parsedPaymentStatus = match[2];
            parsedIsCompleted = match[3] === '1';
            if (match[4]) parsedCreatorName = match[4];
            if (match[5]) parsedCreatorId = match[5];
            if (match[6]) parsedUpdatedBy = match[6];
            cleanNotes = notesText.replace(match[0], '').trim();
          }
        }

        const flowTag = notesText.match(/\[FLOW:(input|output)\]/i);
        if (parsedFlowType === 'unclassified' && flowTag) {
          parsedFlowType = flowTag[1].toLowerCase() as 'input' | 'output';
        }
        cleanNotes = stripDocMetaTags(notesText);
        const taxMeta = parseDocTaxTag(notesText);
        const contractVal = Number(row.total_amount ?? row.contract_value ?? 0) || 0;
        const prepayAmt = Number(row.paid_amount ?? row.prepay_amount ?? 0) || 0;

        const finalCreatorName = parsedCreatorName || parsedUpdatedBy || row.updated_by || '';
        const finalUpdatedBy = parsedUpdatedBy || row.updated_by || finalCreatorName || '';

        return {
          id: row.id,
          parentId: row.parent_id ?? null,
          batchNo: row.batch_no != null ? Number(row.batch_no) : null,
          stt: row.stt || '',
          contractNo:
            row.contract_no ||
            (row.contract_name &&
            row.contract_name.startsWith('[') &&
            row.contract_name.includes(']')
              ? row.contract_name.split(']')[0].replace('[', '')
              : cleanNotes.startsWith('[') && cleanNotes.includes(']')
              ? cleanNotes.split(']')[0].replace('[', '')
              : ''),
          contractName:
            row.contract_name &&
            row.contract_name.startsWith('[') &&
            row.contract_name.includes(']')
              ? row.contract_name.split(']').slice(1).join(']').trim()
              : row.contract_name ||
                (cleanNotes.startsWith('[') && cleanNotes.includes(']')
                  ? cleanNotes.split(']').slice(1).join(']').trim()
                  : cleanNotes),
          projectCode: row.project_code || '',
          company:
            row.company ||
            (row.recipient && row.recipient.includes(' - ')
              ? row.recipient.split(' - ')[0]
              : row.recipient || ''),
          receiverName:
            row.receiver_name ||
            (row.recipient && row.recipient.includes(' - ')
              ? row.recipient.split(' - ')[1]
              : row.recipient || ''),
          phone: row.phone || '',
          address: row.address || '',
          sendDate: row.send_date || row.submission_date || '',
          receiveDate: row.receive_date || '',
          docStatus: parsedDocStatus,
          docType: row.doc_type || row.document_type || 'Giao',
          side: row.side || 'Bên trả',
          contractValue: contractVal,
          prepayPercent: Number(row.prepay_percent || 0),
          prepayAmount: prepayAmt,
          totalAmount: contractVal,
          paidAmount: prepayAmt,
          ...(taxMeta.vatRate !== undefined ? { vatRate: taxMeta.vatRate } : {}),
          ...(taxMeta.beforeTaxAmount !== undefined ? { beforeTaxAmount: taxMeta.beforeTaxAmount } : {}),
          ...(taxMeta.vatAmount !== undefined ? { vatAmount: taxMeta.vatAmount } : {}),
          ...(Array.isArray(row.installments) ? { installments: row.installments } : {}),
          paymentStatus: parsedPaymentStatus,
          isCompleted: parsedIsCompleted,
          isSettled: Boolean(row.is_settled),
          actualRevenue: row.actual_revenue != null ? Number(row.actual_revenue) : undefined,
          notes: cleanNotes,
          dueDate: row.due_date || row.expected_approval_date || '',
          remindDays: row.remind_days || 3,
          flowType: parsedFlowType,
          flowClassificationReason: row.flow_classification_reason || '',
          flowClassifiedAt: row.flow_classified_at || '',
          flowClassifiedBy: row.flow_classified_by || '',
          fileUrls:
            row.file_urls && row.file_urls.length > 0
              ? row.file_urls
              : row.soft_copy_link
              ? [row.soft_copy_link]
              : [],
          createdAt: row.created_at || '',
          createdById: parsedCreatorId,
          createdByName: finalCreatorName,
          updatedBy: finalUpdatedBy,
          updatedAt: row.updated_at || row.created_at || '',
          assignedToId: row.assigned_to_id ?? null,
          assignedToName: row.assigned_to_name ?? null,
          assignedAt: row.assigned_at ?? null,
        };
      });
    } catch {
      return [];
    }
  },
  createDocumentTrack: async (data: any) => {
    const cleanDate = (d: any) => {
      if (!d || typeof d !== 'string') return null;
      const trimmed = d.trim();
      return /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.split('T')[0] : null;
    };

    const fallbackDate = new Date().toISOString().split('T')[0];
    const sendDateVal = cleanDate(data.sendDate) || fallbackDate;
    const contractNoVal = data.contractNo || `HD-${Date.now().toString().slice(-6)}`;
    const contractNameVal = data.contractName || 'Hồ sơ mới';
    const effectiveTotal =
      Number(data.contractValue ?? data.totalAmount ?? data.approvedAmount ?? 0) || 0;
    const effectivePaid = Number(data.prepayAmount ?? data.paidAmount ?? 0) || 0;
    const effectivePrepayPercent =
      data.prepayPercent !== undefined
        ? Number(data.prepayPercent) || 0
        : effectiveTotal > 0
        ? Math.round((effectivePaid / effectiveTotal) * 10000) / 100
        : 0;
    const effectivePaymentStatus =
      data.paymentStatus ||
      (effectiveTotal > 0 && effectivePaid >= effectiveTotal
        ? 'Đã thanh toán'
        : effectivePaid > 0
        ? 'Thanh toán 1 phần'
        : 'Chưa thanh toán');

    const statusTag = `[STATUS:${data.docStatus || 'Chưa ký'}|PAY:${effectivePaymentStatus}|COMP:${data.isCompleted ? '1' : '0'}|CREATOR:${data.createdByName || ''}|CID:${data.createdById || ''}|UPD:${data.updatedBy || data.createdByName || ''}]`;
    const flowTag =
      data.flowType === 'input' || data.flowType === 'output' ? `[FLOW:${data.flowType}]` : '';
    const hasTaxMeta =
      data.vatRate !== undefined || data.beforeTaxAmount !== undefined || data.vatAmount !== undefined;
    const taxTag = hasTaxMeta
      ? `[TAX:${data.vatRate ?? ''}|${data.beforeTaxAmount ?? ''}|${data.vatAmount ?? ''}]`
      : '';
    const baseNotes = stripDocMetaTags(data.notes || '');
    const combinedNotes = `${statusTag} ${flowTag} ${taxTag} ${baseNotes}`.trim();

    const ensureCompanyProject = async (code: string) => {
      if (code === 'COMPANY' || code === 'OFFICE') {
        try {
          const { data: existing } = await supabase
            .from('projects')
            .select('code')
            .eq('code', code)
            .maybeSingle();
          if (!existing) {
            await supabase.from('projects').insert({
              name: code === 'COMPANY' ? 'Hồ sơ Công ty / Chung' : 'Văn phòng',
              code: code,
              status: 'active',
              location: 'Văn phòng Công ty',
              client: 'Nội bộ',
            });
          }
        } catch {}
      }
    };

    if (data.projectCode) {
      await ensureCompanyProject(data.projectCode);
    }

    const tryInsert = async (initialPayload: any) => {
      const currentPayload = { ...initialPayload };
      stripKnownMissingCols('document_tracks', currentPayload);
      for (let attempt = 0; attempt < 12; attempt++) {
        const { data: res, error } = await supabase
          .from('document_tracks')
          .insert(currentPayload)
          .select()
          .single();
        if (!error) return { data: res, error: null };

        const missingCol = recordMissingCol('document_tracks', error);
        if (missingCol === 'parent_id' || missingCol === 'batch_no') {
          throw new Error(
            'Cơ sở dữ liệu chưa cập nhật cột phân đợt hồ sơ (parent_id / batch_no). Vui lòng chạy migration mới nhất.'
          );
        }
        if (missingCol && currentPayload[missingCol] !== undefined) {
          delete currentPayload[missingCol];
          continue;
        }
        if (error.code === '23503' || String(error.message).includes('foreign key constraint')) {
          if (currentPayload.project_id !== undefined) delete currentPayload.project_id;
          else if (currentPayload.project_code !== undefined) delete currentPayload.project_code;
          continue;
        }
        return { data: res, error };
      }
      const { data: res, error } = await supabase
        .from('document_tracks')
        .insert(currentPayload)
        .select()
        .single();
      return { data: res, error };
    };

    const payload: any = {
      ...(data.companyId || getCurrentCompanyId()
        ? { company_id: data.companyId || getCurrentCompanyId() }
        : {}),
      contract_no: contractNoVal,
      contract_name: contractNameVal,
      company: data.company || '',
      receiver_name: data.receiverName || '',
      phone: data.phone || '',
      address: data.address || '',
      send_date: sendDateVal,
      receive_date: cleanDate(data.receiveDate),
      doc_status: data.docStatus || 'Chưa ký',
      doc_type: data.docType || 'Giao',
      document_type: data.docType || 'Giao',
      side: data.side || 'Bên trả',
      contract_value: effectiveTotal,
      prepay_percent: effectivePrepayPercent,
      prepay_amount: effectivePaid,
      payment_status: effectivePaymentStatus,
      is_completed: !!data.isCompleted,
      is_settled: Boolean(data.isSettled),
      actual_revenue: data.actualRevenue != null ? Number(data.actualRevenue) : null,
      notes: combinedNotes,
      due_date: cleanDate(data.dueDate),
      remind_days: data.remindDays || 3,
      flow_type: data.flowType === 'input' || data.flowType === 'output' ? data.flowType : null,
      ...(data.flowClassificationReason
        ? { flow_classification_reason: data.flowClassificationReason }
        : {}),
      ...(data.flowClassifiedAt ? { flow_classified_at: data.flowClassifiedAt } : {}),
      ...(data.flowClassifiedBy ? { flow_classified_by: data.flowClassifiedBy } : {}),
      file_urls: Array.isArray(data.fileUrls)
        ? data.fileUrls
        : data.fileUrls
        ? [data.fileUrls]
        : [],
      updated_by: data.updatedBy || data.createdByName || '',
      ...(data.installments ? { installments: data.installments } : {}),
      ...(data.parentId !== undefined ? { parent_id: data.parentId || null } : {}),
      ...(data.batchNo !== undefined ? { batch_no: data.batchNo != null ? Number(data.batchNo) : null } : {}),
      ...(data.assignedToId !== undefined ? { assigned_to_id: data.assignedToId || null } : {}),
      ...(data.assignedToName !== undefined ? { assigned_to_name: data.assignedToName || null } : {}),
      ...(data.assignedAt !== undefined ? { assigned_at: data.assignedAt || null } : {}),
    };

    if (data.projectCode && data.projectCode.trim() && data.projectCode !== 'COMPANY') {
      payload.project_code = data.projectCode.trim();
    }
    if (
      data.projectId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.projectId)
    ) {
      payload.project_id = data.projectId;
    }

    let result = await tryInsert(payload);

    if (result.error && isAuthPermissionError(result.error)) {
      const recovered = await recoverOrForceLogoutOnAuthError(result.error);
      if (recovered) {
        result = await tryInsert(payload);
      }
      if (result.error && isAuthPermissionError(result.error)) {
        throw new Error(
          recovered
            ? 'Bạn chưa được cấp quyền Tạo mới hồ sơ (CREATE_DOCUMENTS).'
            : 'Phiên xác thực đã hết hạn. Vui lòng đăng nhập lại để lưu hồ sơ.'
        );
      }
    }

    if (result.error) {
      console.error('[DocumentTrack] Insert failed in Supabase:', result.error);
      throw new Error(translateDbError(result.error, 'Không thể lưu hồ sơ vào cơ sở dữ liệu'));
    }

    const finalRow = result.data;
    const finalContractValue = Number(finalRow.total_amount ?? finalRow.contract_value ?? effectiveTotal) || 0;
    const finalPrepayAmount = Number(finalRow.paid_amount ?? finalRow.prepay_amount ?? effectivePaid) || 0;
    return {
      ...data,
      ...toCamelCase(finalRow),
      id: finalRow.id,
      parentId: finalRow.parent_id ?? data.parentId ?? null,
      batchNo: finalRow.batch_no != null ? Number(finalRow.batch_no) : (data.batchNo ?? null),
      contractNo: finalRow.contract_no || data.contractNo || contractNoVal,
      contractName: finalRow.contract_name || data.contractName || contractNameVal,
      projectCode: finalRow.project_code || data.projectCode || '',
      company: finalRow.company || data.company || '',
      receiverName: finalRow.receiver_name || data.receiverName || '',
      sendDate: finalRow.send_date || finalRow.submission_date || sendDateVal,
      receiveDate: finalRow.receive_date || data.receiveDate || '',
      docStatus: finalRow.doc_status || finalRow.status || data.docStatus || 'Chưa ký',
      paymentStatus: finalRow.payment_status || effectivePaymentStatus,
      contractValue: finalContractValue,
      totalAmount: finalContractValue,
      prepayAmount: finalPrepayAmount,
      paidAmount: finalPrepayAmount,
      prepayPercent: Number(finalRow.prepay_percent ?? effectivePrepayPercent) || 0,
      isCompleted:
        finalRow.is_completed !== undefined ? !!finalRow.is_completed : !!data.isCompleted,
      notes: stripDocMetaTags(finalRow.notes || data.notes || ''),
      createdById: data.createdById || '',
      createdByName: data.createdByName || '',
      updatedBy: data.updatedBy || data.createdByName || '',
      updatedAt: finalRow.updated_at || finalRow.created_at || new Date().toISOString(),
      createdAt: finalRow.created_at || '',
      assignedToId: finalRow.assigned_to_id ?? data.assignedToId ?? null,
      assignedToName: finalRow.assigned_to_name ?? data.assignedToName ?? null,
      assignedAt: finalRow.assigned_at ?? data.assignedAt ?? null,
    };
  },
  updateDocumentTrack: async (id: string, data: any) => {
    const cleanDate = (d: any) => {
      if (!d || typeof d !== 'string') return null;
      const trimmed = d.trim();
      return /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.split('T')[0] : null;
    };

    let originalCreatorName = data.createdByName;
    let originalCreatorId = data.createdById;
    let existingNotes = '';
    let existingDocStatus = data.docStatus;
    let existingPaymentStatus = data.paymentStatus;
    let existingIsCompleted = data.isCompleted;
    let existingContractVal = 0;
    let existingPrepayAmt = 0;

    if (
      !originalCreatorName ||
      !originalCreatorId ||
      data.flowType === undefined ||
      data.notes === undefined ||
      data.docStatus === undefined ||
      data.paymentStatus === undefined ||
      data.totalAmount !== undefined ||
      data.paidAmount !== undefined ||
      data.contractValue !== undefined ||
      data.prepayAmount !== undefined ||
      data.vatRate !== undefined ||
      data.beforeTaxAmount !== undefined ||
      data.vatAmount !== undefined
    ) {
      try {
        const { data: existingRow } = await supabase
          .from('document_tracks')
          .select('notes, doc_status, payment_status, is_completed, contract_value, prepay_amount')
          .eq('id', id)
          .maybeSingle();
        if (existingRow) {
          existingContractVal = Number(existingRow.contract_value || 0);
          existingPrepayAmt = Number(existingRow.prepay_amount || 0);
          if (existingDocStatus === undefined && existingRow.doc_status)
            existingDocStatus = existingRow.doc_status;
          if (existingPaymentStatus === undefined && existingRow.payment_status)
            existingPaymentStatus = existingRow.payment_status;
          if (existingIsCompleted === undefined && existingRow.is_completed !== undefined)
            existingIsCompleted = !!existingRow.is_completed;
          if (existingRow.notes) {
            existingNotes = existingRow.notes;
            const statusMatch = existingRow.notes.match(
              /\[STATUS:([^|]+)\|PAY:([^|]+)\|COMP:([^|\]]+)/
            );
            if (statusMatch) {
              if (existingDocStatus === undefined) existingDocStatus = statusMatch[1];
              if (existingPaymentStatus === undefined) existingPaymentStatus = statusMatch[2];
              if (existingIsCompleted === undefined) existingIsCompleted = statusMatch[3] === '1';
            }
            const m = existingRow.notes.match(/\|CREATOR:([^|]*)\|CID:([^|]*)/);
            if (m) {
              if (!originalCreatorName && m[1]) originalCreatorName = m[1];
              if (!originalCreatorId && m[2]) originalCreatorId = m[2];
            }
          }
        }
      } catch {}
    }

    const incomingTotalRaw = data.contractValue ?? data.totalAmount ?? data.approvedAmount;
    const incomingPaidRaw = data.prepayAmount ?? data.paidAmount;
    const resolvedTotalVal =
      incomingTotalRaw !== undefined ? Number(incomingTotalRaw) || 0 : existingContractVal;
    const resolvedPaidVal =
      incomingPaidRaw !== undefined ? Number(incomingPaidRaw) || 0 : existingPrepayAmt;
    if (
      data.paymentStatus === undefined &&
      (incomingTotalRaw !== undefined || incomingPaidRaw !== undefined)
    ) {
      existingPaymentStatus =
        resolvedTotalVal > 0 && resolvedPaidVal >= resolvedTotalVal
          ? 'Đã thanh toán'
          : resolvedPaidVal > 0
          ? 'Thanh toán 1 phần'
          : 'Chưa thanh toán';
    }

    const statusTag = `[STATUS:${existingDocStatus || 'Chưa ký'}|PAY:${existingPaymentStatus || 'Chưa thanh toán'}|COMP:${existingIsCompleted ? '1' : '0'}|CREATOR:${originalCreatorName || ''}|CID:${originalCreatorId || ''}|UPD:${data.updatedBy || ''}]`;
    const savedFlow = existingNotes.match(/\[FLOW:(input|output)\]/i)?.[1]?.toLowerCase() as
      | 'input'
      | 'output'
      | undefined;
    const effectiveFlow: 'input' | 'output' | undefined =
      data.flowType === 'input' || data.flowType === 'output' ? data.flowType : savedFlow;
    const flowTag =
      effectiveFlow === 'input' || effectiveFlow === 'output' ? `[FLOW:${effectiveFlow}]` : '';
    const existingTax = parseDocTaxTag(existingNotes);
    const nextVatRate = data.vatRate !== undefined ? data.vatRate : existingTax.vatRate;
    const nextBeforeTax =
      data.beforeTaxAmount !== undefined ? data.beforeTaxAmount : existingTax.beforeTaxAmount;
    const nextVatAmt = data.vatAmount !== undefined ? data.vatAmount : existingTax.vatAmount;
    const taxTag =
      nextVatRate !== undefined || nextBeforeTax !== undefined || nextVatAmt !== undefined
        ? `[TAX:${nextVatRate ?? ''}|${nextBeforeTax ?? ''}|${nextVatAmt ?? ''}]`
        : '';
    const rawNotes = data.notes !== undefined ? data.notes : existingNotes;
    const baseNotes = stripDocMetaTags(rawNotes);
    const combinedNotes = `${statusTag} ${flowTag} ${taxTag} ${baseNotes}`.trim();

    const fullPayload: any = {};
    if (data.contractNo !== undefined) fullPayload.contract_no = data.contractNo;
    if (data.contractName !== undefined) fullPayload.contract_name = data.contractName;
    if (data.projectCode !== undefined) {
      fullPayload.project_code =
        data.projectCode === 'COMPANY' || !data.projectCode ? null : data.projectCode;
    }
    if (data.company !== undefined) fullPayload.company = data.company;
    if (data.receiverName !== undefined) fullPayload.receiver_name = data.receiverName;
    if (data.phone !== undefined) fullPayload.phone = data.phone;
    if (data.address !== undefined) fullPayload.address = data.address;
    if (data.sendDate !== undefined) fullPayload.send_date = cleanDate(data.sendDate);
    if (data.receiveDate !== undefined) fullPayload.receive_date = cleanDate(data.receiveDate);
    if (data.docStatus !== undefined) fullPayload.doc_status = data.docStatus;
    if (data.docType !== undefined) fullPayload.doc_type = data.docType;
    if (data.side !== undefined) fullPayload.side = data.side;
    if (incomingTotalRaw !== undefined) {
      fullPayload.contract_value = Number(incomingTotalRaw) || 0;
    }
    if (data.prepayPercent !== undefined) {
      fullPayload.prepay_percent = Number(data.prepayPercent) || 0;
    } else if (incomingTotalRaw !== undefined || incomingPaidRaw !== undefined) {
      fullPayload.prepay_percent =
        resolvedTotalVal > 0 ? Math.round((resolvedPaidVal / resolvedTotalVal) * 10000) / 100 : 0;
    }
    if (incomingPaidRaw !== undefined) {
      fullPayload.prepay_amount = Number(incomingPaidRaw) || 0;
    }
    if (data.paymentStatus !== undefined) {
      fullPayload.payment_status = data.paymentStatus;
    } else if (incomingTotalRaw !== undefined || incomingPaidRaw !== undefined) {
      fullPayload.payment_status = existingPaymentStatus;
    }
    if (data.isCompleted !== undefined) fullPayload.is_completed = !!data.isCompleted;
    if (data.isSettled !== undefined) fullPayload.is_settled = Boolean(data.isSettled);
    if (data.actualRevenue !== undefined) {
      fullPayload.actual_revenue = data.actualRevenue != null ? Number(data.actualRevenue) : null;
    }
    if (
      data.notes !== undefined ||
      data.flowType !== undefined ||
      incomingTotalRaw !== undefined ||
      incomingPaidRaw !== undefined ||
      data.vatRate !== undefined ||
      data.beforeTaxAmount !== undefined ||
      data.vatAmount !== undefined
    ) {
      fullPayload.notes = combinedNotes;
    }
    if (data.installments !== undefined) fullPayload.installments = data.installments;
    if (data.parentId !== undefined) fullPayload.parent_id = data.parentId || null;
    if (data.batchNo !== undefined) {
      fullPayload.batch_no = data.batchNo != null ? Number(data.batchNo) : null;
    }
    if (data.dueDate !== undefined) fullPayload.due_date = cleanDate(data.dueDate);
    if (data.remindDays !== undefined) fullPayload.remind_days = data.remindDays;
    if (data.flowType !== undefined)
      fullPayload.flow_type =
        data.flowType === 'input' || data.flowType === 'output' ? data.flowType : null;
    if (data.flowClassificationReason !== undefined)
      fullPayload.flow_classification_reason = data.flowClassificationReason || null;
    if (data.flowClassifiedAt !== undefined)
      fullPayload.flow_classified_at = data.flowClassifiedAt || null;
    if (data.flowClassifiedBy !== undefined)
      fullPayload.flow_classified_by = data.flowClassifiedBy || null;
    if (data.fileUrls !== undefined) {
      fullPayload.file_urls = Array.isArray(data.fileUrls)
        ? data.fileUrls
        : data.fileUrls
        ? [data.fileUrls]
        : [];
    }
    if (data.updatedBy !== undefined) fullPayload.updated_by = data.updatedBy;
    if (data.assignedToId !== undefined) fullPayload.assigned_to_id = data.assignedToId || null;
    if (data.assignedToName !== undefined) fullPayload.assigned_to_name = data.assignedToName || null;
    if (data.assignedAt !== undefined) fullPayload.assigned_at = data.assignedAt || null;
    fullPayload.updated_at = new Date().toISOString();

    const tryUpdate = async (initialPayload: any) => {
      const currentPayload = { ...initialPayload };
      for (let attempt = 0; attempt < 12; attempt++) {
        const { data: res, error } = await supabase
          .from('document_tracks')
          .update(currentPayload)
          .eq('id', id)
          .select()
          .single();
        if (!error) return { data: res, error: null };

        const missingMatch = (error.message || '').match(/Could not find the '([^']+)' column/i);
        if (missingMatch && (missingMatch[1] === 'parent_id' || missingMatch[1] === 'batch_no')) {
          throw new Error(
            'Cơ sở dữ liệu chưa cập nhật cột phân đợt hồ sơ (parent_id / batch_no). Vui lòng chạy migration mới nhất.'
          );
        }
        if (missingMatch && missingMatch[1] && currentPayload[missingMatch[1]] !== undefined) {
          delete currentPayload[missingMatch[1]];
          continue;
        }
        if (error.code === '23503' || String(error.message).includes('foreign key constraint')) {
          if (currentPayload.project_id !== undefined) delete currentPayload.project_id;
          else if (currentPayload.project_code !== undefined) delete currentPayload.project_code;
          continue;
        }
        return { data: res, error };
      }
      const { data: res, error } = await supabase
        .from('document_tracks')
        .update(currentPayload)
        .eq('id', id)
        .select()
        .single();
      return { data: res, error };
    };

    let result = await tryUpdate(fullPayload);

    if (result.error && isAuthPermissionError(result.error)) {
      const recovered = await recoverOrForceLogoutOnAuthError(result.error);
      if (recovered) {
        result = await tryUpdate(fullPayload);
      }
      if (result.error && isAuthPermissionError(result.error)) {
        throw new Error(
          recovered
            ? 'Bạn chưa được cấp quyền Sửa hồ sơ (EDIT_DOCUMENTS).'
            : 'Phiên xác thực đã hết hạn. Vui lòng đăng nhập lại để lưu dữ liệu.'
        );
      }
    }

    if (result.error) {
      console.error('[DocumentTrack] update failed in Supabase:', result.error);
      throw new Error(translateDbError(result.error, 'Không thể cập nhật hồ sơ vào cơ sở dữ liệu'));
    }

    const res = result.data;
    const resCamel = res ? toCamelCase(res) : {};
    const resolvedFlowType =
      effectiveFlow ||
      (resCamel.flowType === 'input' || resCamel.flowType === 'output'
        ? resCamel.flowType
        : undefined) ||
      (data.flowType === 'input' || data.flowType === 'output' ? data.flowType : undefined);
    const finalUpdateContractVal = Number(
      res?.total_amount ?? res?.contract_value ?? fullPayload.contract_value ?? data.totalAmount ?? data.contractValue ?? 0
    ) || 0;
    const finalUpdatePrepayAmt = Number(
      res?.paid_amount ?? res?.prepay_amount ?? fullPayload.prepay_amount ?? data.paidAmount ?? data.prepayAmount ?? 0
    ) || 0;
    return {
      ...data,
      ...resCamel,
      id,
      parentId: res?.parent_id !== undefined ? res.parent_id : (data.parentId ?? null),
      batchNo:
        res?.batch_no !== undefined
          ? (res.batch_no != null ? Number(res.batch_no) : null)
          : (data.batchNo ?? null),
      contractValue: finalUpdateContractVal,
      totalAmount: finalUpdateContractVal,
      prepayAmount: finalUpdatePrepayAmt,
      paidAmount: finalUpdatePrepayAmt,
      ...(nextVatRate !== undefined ? { vatRate: nextVatRate } : {}),
      ...(nextBeforeTax !== undefined ? { beforeTaxAmount: nextBeforeTax } : {}),
      ...(nextVatAmt !== undefined ? { vatAmount: nextVatAmt } : {}),
      flowType: resolvedFlowType,
      createdById: originalCreatorId || data.createdById || '',
      createdByName: originalCreatorName || data.createdByName || '',
      notes: stripDocMetaTags(res?.notes || data.notes || ''),
      updatedBy: data.updatedBy || '',
      updatedAt: res?.updated_at || new Date().toISOString(),
      assignedToId: res?.assigned_to_id !== undefined ? res.assigned_to_id : (data.assignedToId ?? null),
      assignedToName: res?.assigned_to_name !== undefined ? res.assigned_to_name : (data.assignedToName ?? null),
      assignedAt: res?.assigned_at !== undefined ? res.assigned_at : (data.assignedAt ?? null),
    };
  },
  deleteDocumentTrack: async (id: string, knownFileUrls?: any) => {
    try {
      let fileUrls = knownFileUrls;
      if (!fileUrls) {
        const { data: docRow } = await supabase
          .from('document_tracks')
          .select('file_urls')
          .eq('id', id)
          .maybeSingle();
        if (docRow && docRow.file_urls) fileUrls = docRow.file_urls;
      }
      if (fileUrls) {
        const list = Array.isArray(fileUrls) ? fileUrls : parseInvoiceUrls(fileUrls);
        await deleteStorageFiles(list);
      }
    } catch (stErr) {
      console.warn('[Storage] Cảnh báo lỗi dọn dẹp file theo dõi hồ sơ:', stErr);
    }

    let { error: deleteErr } = await supabase.from('document_tracks').delete().eq('id', id);
    if (deleteErr && isAuthPermissionError(deleteErr)) {
      const recovered = await recoverOrForceLogoutOnAuthError(deleteErr);
      if (recovered) {
        ({ error: deleteErr } = await supabase.from('document_tracks').delete().eq('id', id));
      }
      if (deleteErr && isAuthPermissionError(deleteErr)) {
        throw new Error(
          recovered
            ? 'Bạn chưa được cấp quyền Xóa hồ sơ (DELETE_DOCUMENTS).'
            : 'Phiên xác thực đã hết hạn. Vui lòng đăng nhập lại để xóa hồ sơ.'
        );
      }
    }
    if (deleteErr) {
      throw new Error(deleteErr.message || 'Không thể xóa hồ sơ khỏi cơ sở dữ liệu');
    }
    return { success: true };
  },
};

export const activityLogsApi = {
  getAll: async (projectCode?: string) => {
    try {
      const companyId = getCurrentCompanyId();
      let query: any = supabase
        .from('activity_logs')
        .select('*')
        .order('timestamp', { ascending: false })
        .limit(300);
      if (projectCode) {
        query = query.eq('project', projectCode);
      }
      if (companyId) {
        query = query.eq('company_id', companyId);
      }
      let { data, error } = await query;

      if (error || !data || data.length === 0) {
        let fbQuery: any = supabase
          .from('activity_logs')
          .select('*')
          .order('timestamp', { ascending: false })
          .limit(300);
        if (companyId) {
          fbQuery = fbQuery.eq('company_id', companyId);
        }
        const fbRes = await fbQuery;
        if (!fbRes.error && fbRes.data) {
          data = fbRes.data;
          error = null;
        }
      }

      if (error) {
        console.warn('[ActivityLogs] Could not fetch from Supabase:', error.message);
        return [];
      }

      return (data || [])
        .filter(
          (row: any) =>
            row.icon !== 'LEAVE_REQUEST' &&
            row.icon !== 'ATTENDANCE_SESSION' &&
            row.icon !== 'ADJUSTMENT_REQUEST' &&
            row.icon !== 'FUND_REQUEST' &&
            row.icon !== 'BRANDING_CONFIG'
        )
        .map((row: any) => {
          const act = (row.action || '').toLowerCase();
          const icon =
            row.icon ||
            (act.includes('tiến độ')
              ? 'trending_up'
              : act.includes('chi') || act.includes('lương') || act.includes('hợp đồng')
              ? 'payments'
              : act.includes('kho') || act.includes('vật tư')
              ? 'warehouse'
              : act.includes('hồ sơ')
              ? 'drafts'
              : 'history');
          const badgeBg =
            row.badge_bg ||
            row.badgeBg ||
            (act.includes('tiến độ')
              ? 'bg-blue-50'
              : act.includes('chi') || act.includes('lương') || act.includes('hợp đồng')
              ? 'bg-emerald-50'
              : act.includes('kho') || act.includes('vật tư')
              ? 'bg-amber-50'
              : act.includes('hồ sơ')
              ? 'bg-violet-50'
              : 'bg-slate-50');
          const iconColor =
            row.icon_color ||
            row.iconColor ||
            (act.includes('tiến độ')
              ? 'text-blue-500'
              : act.includes('chi') || act.includes('lương') || act.includes('hợp đồng')
              ? 'text-emerald-500'
              : act.includes('kho') || act.includes('vật tư')
              ? 'text-amber-500'
              : act.includes('hồ sơ')
              ? 'text-violet-500'
              : 'text-slate-500');

          return {
            id: row.id,
            action: row.action || '',
            project: row.project_code || row.project || 'COMPANY',
            user: row.user_name || row.user || row.user_id || 'Hệ thống',
            timestamp: row.timestamp || row.created_at || new Date().toISOString(),
            icon,
            badgeBg,
            iconColor,
          };
        });
    } catch (err) {
      console.error('[ActivityLogs] Failed to fetch:', err);
      return [];
    }
  },
  create: async (data: any) => {
    const nowIso = new Date().toISOString();
    const payloadVariants: any[] = [
      {
        action: data.action,
        project: data.project || 'COMPANY',
        user: data.user || 'Hệ thống',
        icon: data.icon || 'history',
        badge_bg: data.badgeBg || 'bg-slate-50',
        timestamp: nowIso,
      },
      {
        action: data.action,
        project_code: data.project || 'COMPANY',
        user_name: data.user || 'Hệ thống',
        icon: data.icon || 'history',
        badge_bg: data.badgeBg || 'bg-slate-50',
        created_at: nowIso,
      },
      {
        action: data.action,
        user: data.user || 'Hệ thống',
        icon: data.icon || 'history',
        timestamp: nowIso,
      },
      {
        action: data.action,
        user: data.user || 'Hệ thống',
        icon: data.icon || 'history',
      },
    ];

    for (const payload of payloadVariants) {
      try {
        const { data: res, error } = await supabase
          .from('activity_logs')
          .insert(payload)
          .select()
          .single();
        if (!error && res) return { id: res.id, ...data, timestamp: nowIso };
      } catch {}
    }
    return { id: `act-${Date.now()}`, ...data, timestamp: nowIso };
  },
  update: async (id: string, data: any) => ({ id, ...data }),
  delete: async (_id: string) => ({ success: true }),
};

export const notificationsApi = {
  create: async (data: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>) => {
    const nowIso = new Date().toISOString();
    const senderId = (data as any).senderId || (data as any).createdById || '';
    const senderName = (data as any).senderName || (data as any).createdByName || '';
    const link = (data as any).link || '';

    const basePayload: any = {
      title: data.title,
      message: data.message,
      type: data.type,
      icon: data.icon,
      read: false,
      timestamp: nowIso,
    };

    const metaSuffix =
      link || senderId || senderName
        ? `\u200B[[META:${encodeURIComponent(
            JSON.stringify({ l: link, s: senderId, n: senderName })
          )}]]`
        : '';
    const attempts: any[] = [
      {
        ...basePayload,
        link,
        ...(senderId ? { sender_id: senderId } : {}),
        ...(senderName ? { sender_name: senderName } : {}),
      },
      { ...basePayload, message: `${data.message}${metaSuffix}` },
      { ...basePayload },
    ];

    for (let i = notifInsertStartIdx; i < attempts.length; i++) {
      try {
        const { data: result, error } = await supabase
          .from('notifications')
          .insert(attempts[i])
          .select()
          .single();
        if (error || !result) continue;
        notifInsertStartIdx = i;
        const row = parseNotificationMeta(toCamelCase(result));
        return {
          ...row,
          link: row.link || link,
          senderId: row.senderId || senderId,
          senderName: row.senderName || senderName,
        };
      } catch {}
    }
    return {
      id: 'notif-' + Date.now(),
      ...data,
      read: false,
      timestamp: nowIso,
    };
  },
  getAll: async () => {
    try {
      const companyId = getCurrentCompanyId();
      let query = supabase
        .from('notifications')
        .select('*')
        .order('timestamp', { ascending: false })
        .limit(50);
      if (companyId) {
        query = query.eq('company_id', companyId);
      }
      const { data, error } = await query;
      if (!error && data) return mapArray(data).map(parseNotificationMeta);
      if (error) {
        let fbQuery = supabase.from('notifications').select('*').limit(50);
        if (companyId) {
          fbQuery = fbQuery.eq('company_id', companyId);
        }
        const { data: fbData, error: fbError } = await fbQuery;
        if (!fbError && fbData) return mapArray(fbData).map(parseNotificationMeta);
      }
    } catch (err) {
      console.warn('Notification getAll fallback:', err);
    }
    return [];
  },

  markRead: async (id: string) => {
    if (!id || !UUID_RE.test(id)) return { success: true };
    const { error } = await supabase.from('notifications').update({ read: true }).eq('id', id);
    if (error) throw error;
    return { success: true };
  },
  markAllRead: async () => {
    const { error } = await supabase.from('notifications').update({ read: true }).eq('read', false);
    if (error) throw error;
    return { success: true };
  },
  delete: async (id: string) => {
    if (!id || !UUID_RE.test(id)) return { success: true };
    const { error } = await supabase.from('notifications').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },
  clear: async () => {
    const { error } = await supabase
      .from('notifications')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) {
      await supabase.from('notifications').delete().gt('id', 0);
    }
    return { success: true };
  },
  cleanupOld: async (days: number = 30) => {
    try {
      const cutoffDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const { error } = await supabase.from('notifications').delete().lt('timestamp', cutoffDate);
      if (error) {
        console.warn('[Notifications] Cleanup old notifications warning:', error);
      }
    } catch (err) {
      console.warn('[Notifications] Cleanup old notifications error:', err);
    }
    return { success: true };
  },
};

export const directMessagesApi = {
  _missingCols: new Set<string>(),
  getAll: async () => {
    try {
      const companyId = getCurrentCompanyId();
      let query = supabase
        .from('direct_messages')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (companyId) {
        query = query.eq('company_id', companyId);
      }
      const { data, error } = await query;
      if (error) {
        console.warn('[DirectMessages] Table public.direct_messages query info:', error.message);
        return [];
      }
      const list = mapArray(data || []);
      return list.sort((a: any, b: any) => {
        const timeA = new Date(a.createdAt || a.created_at || a.timestamp || 0).getTime();
        const timeB = new Date(b.createdAt || b.created_at || b.timestamp || 0).getTime();
        return timeA - timeB;
      });
    } catch (err) {
      console.warn('[DirectMessages] Error fetching direct messages:', err);
      return [];
    }
  },
  sendMessage: async (messageData: {
    senderId: string;
    senderName: string;
    senderAvatar?: string;
    receiverId?: string;
    projectCode?: string;
    content: string;
    fileUrl?: string;
    fileType?: 'image' | 'file';
    fileName?: string;
  }) => {
    const missingCols = directMessagesApi._missingCols;
    const companyId = getCurrentCompanyId();

    const payload: Record<string, any> = {
      ...(companyId ? { company_id: companyId } : {}),
      sender_id: messageData.senderId,
      sender_name: messageData.senderName,
      sender_avatar: messageData.senderAvatar || null,
      receiver_id: messageData.receiverId || null,
      project_code: messageData.projectCode || null,
      content: messageData.content,
      file_url: messageData.fileUrl || null,
      file_type: messageData.fileType || null,
    };
    if (messageData.fileName) {
      payload.file_name = messageData.fileName;
    }

    missingCols.forEach((col) => {
      delete payload[col];
    });

    let lastError: any = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data, error } = await supabase
        .from('direct_messages')
        .insert(payload)
        .select()
        .single();

      if (!error) {
        return toCamelCase(data);
      }

      lastError = error;
      const msg = String(error.message || '');
      const match =
        msg.match(/Could not find the '([^']+)' column/i) || msg.match(/column "([^"]+)"/i);
      if ((error.code === 'PGRST204' || match) && match?.[1] && match[1] in payload) {
        missingCols.add(match[1]);
        delete payload[match[1]];
        continue;
      }
      break;
    }

    throw lastError || new Error('Không thể gửi tin nhắn lên máy chủ.');
  },
  markAsRead: async (messageId: string, userId: string) => {
    try {
      const { data: current } = await supabase
        .from('direct_messages')
        .select('read_by')
        .eq('id', messageId)
        .single();

      const currentRead = Array.isArray(current?.read_by) ? current.read_by : [];
      if (!currentRead.includes(userId)) {
        const updatedRead = [...currentRead, userId];
        await supabase
          .from('direct_messages')
          .update({ read_by: updatedRead })
          .eq('id', messageId);
      }
    } catch {}
  },
};

export const brandingApi = {
  get: async (): Promise<{
    companyName?: string;
    companySlogan?: string;
    companyLogo?: string | null;
    hotline?: string;
    address?: string;
    adminEmail?: string;
    internalCategories?: any;
    updatedAt?: string;
  } | null> => {
    const companyId = getCurrentCompanyId() || '00000000-0000-0000-0000-000000000001';
    const cacheKey = `titsmart_branding_cache_${companyId}`;

    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.timestamp && Date.now() - parsed.timestamp < 10 * 60 * 1000 && parsed.data) {
          return parsed.data;
        }
      }
    } catch (_) {}

    try {
      if (companyId) {
        const { data: brandingData, error: brandingError } = await supabase
          .from('company_branding')
          .select('company_name, company_slogan, company_logo, hotline, address, email, updated_at')
          .eq('company_id', companyId)
          .maybeSingle();

        if (!brandingError && brandingData && (brandingData.company_name || brandingData.company_logo)) {
          const res = {
            companyName: brandingData.company_name,
            companySlogan: brandingData.company_slogan,
            companyLogo: brandingData.company_logo,
            hotline: brandingData.hotline,
            address: brandingData.address,
            adminEmail: brandingData.email,
            updatedAt: brandingData.updated_at,
          };
          try {
            sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), data: res }));
          } catch (_) {}
          return res;
        }

        const { data, error } = await supabase
          .from('companies')
          .select('name, slogan, logo_url, hotline, address, admin_email, internal_categories, updated_at')
          .eq('id', companyId)
          .maybeSingle();

        if (!error && data && (data.name || data.logo_url)) {
          const res = {
            companyName: data.name,
            companySlogan: data.slogan,
            companyLogo: data.logo_url,
            hotline: data.hotline,
            address: data.address,
            adminEmail: data.admin_email,
            internalCategories: data.internal_categories || {},
            updatedAt: data.updated_at,
          };
          try {
            sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), data: res }));
          } catch (_) {}
          return res;
        }
      }
    } catch (err) {
      console.warn('[Branding] Failed to fetch company profile from companies/company_branding table:', err);
    }

    if (companyId === '00000000-0000-0000-0000-000000000001') {
      try {
        const storageUrl = supabase.storage
          .from('titsmart-images')
          .getPublicUrl('branding/config.json').data.publicUrl;
        const res = await fetch(storageUrl);
        if (res.ok) {
          const cfg = await res.json();
          if (cfg && (cfg.companyName || cfg.companySlogan || cfg.companyLogo !== undefined)) {
            const result = {
              companyName: cfg.companyName,
              companySlogan: cfg.companySlogan,
              companyLogo: cfg.companyLogo,
              hotline: cfg.hotline || '',
              address: cfg.address || '',
              adminEmail: cfg.adminEmail || '',
              updatedAt: cfg.updatedAt,
            };
            try {
              sessionStorage.setItem(
                cacheKey,
                JSON.stringify({ timestamp: Date.now(), data: result })
              );
            } catch (_) {}
            return result;
          }
        }
      } catch (e) {
        console.warn('[Branding] Failed to read cloud branding config:', e);
      }
    }

    return null;
  },

  save: async (input: {
    companyName: string;
    companySlogan: string;
    companyLogo: string | null;
    hotline?: string;
    address?: string;
    adminEmail?: string;
    internalCategories?: any;
    updatedBy?: string;
  }) => {
    try {
      const companyId = getCurrentCompanyId() || '00000000-0000-0000-0000-000000000001';
      const payloadData = {
        companyName: input.companyName,
        companySlogan: input.companySlogan,
        companyLogo: input.companyLogo,
        hotline: input.hotline,
        address: input.address,
        adminEmail: input.adminEmail,
        internalCategories: input.internalCategories,
        updatedBy: input.updatedBy || 'Admin',
        updatedAt: new Date().toISOString(),
      };

      try {
        await supabase.from('company_branding').upsert(
          {
            company_id: companyId,
            company_name: input.companyName.trim(),
            company_slogan: input.companySlogan.trim(),
            company_logo: input.companyLogo,
            hotline: input.hotline,
            address: input.address,
            email: input.adminEmail,
            updated_by: input.updatedBy || 'Admin',
            updated_at: payloadData.updatedAt,
          },
          { onConflict: 'company_id' }
        );
      } catch (dbErr) {
        console.warn('[Branding] Upsert company_branding table failed:', dbErr);
      }

      if (companyId === '00000000-0000-0000-0000-000000000001') {
        try {
          await supabase.storage
            .from('titsmart-images')
            .upload('branding/config.json', JSON.stringify(payloadData), {
              contentType: 'application/json',
              upsert: true,
            });
        } catch (stErr) {
          console.warn('[Branding] Upload to storage failed:', stErr);
        }
      }

      try {
        sessionStorage.setItem(
          `titsmart_branding_cache_${companyId}`,
          JSON.stringify({ timestamp: Date.now(), data: payloadData })
        );
      } catch (_) {}

      try {
        const payload: any = {
          user: input.updatedBy || 'Admin',
          project: 'SYSTEM_SETTINGS',
          icon: 'BRANDING_CONFIG',
          action: JSON.stringify(payloadData),
          timestamp: payloadData.updatedAt,
          company_id: companyId,
        };
        await supabase.from('activity_logs').insert(payload);
      } catch {}

      return payloadData;
    } catch (err) {
      console.error('[Branding] Failed to save branding config to cloud:', err);
      throw err;
    }
  },
};
