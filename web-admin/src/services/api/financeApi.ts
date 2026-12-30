import { supabase } from '../../lib/supabase';
import {
  callEdgeService,
  isEdgeFinanceEnabled,
  shouldFallbackEdgeService,
} from '../serviceClient';
import {
  deleteStorageFiles,
  ensureAuthSession,
  extractStorageUrlsFromRaw,
  fetchAllRows,
  getCurrentCompanyId,
  mapArray,
  parseInvoiceUrls,
  recordMissingCol,
  stripKnownMissingCols,
  toCamelCase,
  toSnakeCase,
} from './sharedHelpers';

export const accountingFinanceApi = {
  getMaterialPlans: async () => {
    const data = await fetchAllRows('material_plans');
    return data.map(toCamelCase);
  },
  createMaterialPlan: async (data: any) => {
    const payload = toSnakeCase(data);
    delete payload.company_id;
    const allowedKeys = [
      'id',
      'parent_id',
      'project_code',
      'stt',
      'job_content',
      'unit',
      'contract_volume',
      'tech_spec_model',
      'tech_spec_origin',
      'tech_spec_status',
      'progress_status',
      'ordered_volume',
      'ordered_status',
      'expected_date',
      'issue_content',
      'issue_status',
      'doc_co',
      'doc_cq',
      'doc_fire_inspection',
      'dispatch_to_site',
      'supply_scope',
      'notes',
    ];
    for (const key of Object.keys(payload)) {
      if (!allowedKeys.includes(key)) {
        delete payload[key];
      }
    }
    stripKnownMissingCols('material_plans', payload);

    let lastError: any = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: result, error } = await supabase
        .from('material_plans')
        .insert(payload)
        .select()
        .single();
      if (!error && result) {
        return toCamelCase(result);
      }
      lastError = error;
      if (error) {
        const missingCol = recordMissingCol('material_plans', error);
        if (missingCol) {
          delete payload[missingCol];
          continue;
        }
        if (
          error.code === 'PGRST204' ||
          String(error.code).includes('400') ||
          String(error.message).includes('column')
        ) {
          delete payload.updated_at;
          delete payload.updated_by;
          delete payload.company_id;
          delete payload.progress_status;
          delete payload.dispatch_to_site;
          continue;
        }
      }
      break;
    }
    throw lastError;
  },
  createMaterialPlanBatch: async (dataArray: any[]) => {
    const payloads = dataArray.map(toSnakeCase);
    const { data: result, error } = await supabase
      .from('material_plans')
      .insert(payloads)
      .select();
    if (error) {
      if (
        error.code === 'PGRST204' ||
        String(error.code).includes('400') ||
        String(error.message).includes('column') ||
        String(error.message).includes('dispatch_to_site')
      ) {
        const allowedKeys = [
          'id',
          'parent_id',
          'project_code',
          'stt',
          'job_content',
          'unit',
          'contract_volume',
          'tech_spec_model',
          'tech_spec_origin',
          'tech_spec_status',
          'progress_status',
          'ordered_volume',
          'ordered_status',
          'expected_date',
          'issue_content',
          'issue_status',
          'doc_co',
          'doc_cq',
          'doc_fire_inspection',
          'supply_scope',
          'notes',
        ];
        const cleanedPayloads = payloads.map((p) => {
          const cleanObj: any = {};
          for (const key of Object.keys(p)) {
            if (allowedKeys.includes(key)) cleanObj[key] = p[key];
          }
          return cleanObj;
        });
        const { data: retryResult, error: retryError } = await supabase
          .from('material_plans')
          .insert(cleanedPayloads)
          .select();
        if (retryError) throw retryError;
        return mapArray(retryResult || []);
      }
      throw error;
    }
    return mapArray(result || []);
  },
  updateMaterialPlan: async (id: string, data: any) => {
    const payload = toSnakeCase(data);
    delete payload.company_id;
    if (Object.keys(payload).length === 0) return { id, ...data };

    const allowedKeys = [
      'parent_id',
      'project_code',
      'stt',
      'job_content',
      'unit',
      'contract_volume',
      'tech_spec_model',
      'tech_spec_origin',
      'tech_spec_status',
      'ordered_volume',
      'ordered_status',
      'expected_date',
      'issue_content',
      'issue_status',
      'doc_co',
      'doc_cq',
      'doc_fire_inspection',
      'dispatch_to_site',
      'supply_scope',
      'notes',
      'updated_by',
      'updated_at',
    ];
    const cleanedPayload: any = {};
    for (const key of Object.keys(payload)) {
      if (allowedKeys.includes(key)) cleanedPayload[key] = payload[key];
    }

    try {
      const { data: result, error } = await supabase
        .from('material_plans')
        .update(cleanedPayload)
        .eq('id', id)
        .select();
      if (error) {
        delete cleanedPayload.updated_at;
        delete cleanedPayload.updated_by;
        delete cleanedPayload.progress_status;
        const { data: retryResult } = await supabase
          .from('material_plans')
          .update(cleanedPayload)
          .eq('id', id)
          .select();
        const row1 =
          Array.isArray(retryResult) && retryResult.length > 0
            ? retryResult[0]
            : { id, ...cleanedPayload };
        return { ...data, ...toCamelCase(row1) };
      }
      const row =
        Array.isArray(result) && result.length > 0 ? result[0] : { id, ...cleanedPayload };
      return { ...data, ...toCamelCase(row) };
    } catch {
      return { id, ...data };
    }
  },
  deleteMaterialPlan: async (id: string, knownPlan?: any) => {
    try {
      let rawData = knownPlan;
      if (!rawData) {
        const { data: mpRow } = await supabase
          .from('material_plans')
          .select('models, file_urls')
          .eq('id', id)
          .maybeSingle();
        if (mpRow) rawData = mpRow;
      }
      if (rawData) {
        const urls = extractStorageUrlsFromRaw(rawData);
        if (urls.length > 0) await deleteStorageFiles(urls);
      }
    } catch (stErr) {
      console.warn('[Storage] Cảnh báo lỗi dọn dẹp file kế hoạch vật tư:', stErr);
    }

    const { error } = await supabase.from('material_plans').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },

  getPurchasings: async () => {
    const data = await fetchAllRows('purchasing_plans');
    return data.map(toCamelCase);
  },
  createPurchasing: async (data: any) => {
    const payload = toSnakeCase(data);
    const cid = getCurrentCompanyId();
    if (cid) {
      if (!payload.company_id) payload.company_id = cid;
    } else {
      delete payload.company_id;
    }
    stripKnownMissingCols('purchasing_plans', payload);
    for (let attempt = 0; attempt < 10; attempt++) {
      const { data: result, error } = await supabase
        .from('purchasing_plans')
        .insert(payload)
        .select()
        .single();
      if (!error && result) {
        return toCamelCase({
          ...result,
          parent_id: data.parentId,
          material_plan_id: data.materialPlanId,
        });
      }
      const missingCol = recordMissingCol('purchasing_plans', error);
      if (missingCol && payload[missingCol] !== undefined) {
        delete payload[missingCol];
        continue;
      }
      if (
        error &&
        (error.code === 'PGRST204' ||
          String(error.code).includes('400') ||
          String(error.message).includes('column'))
      ) {
        delete payload.parent_id;
        delete payload.material_plan_id;
        delete payload.updated_at;
        delete payload.updated_by;
        delete payload.company_id;
        continue;
      }
      throw error;
    }
    const { data: finalRes, error: finalErr } = await supabase
      .from('purchasing_plans')
      .insert(payload)
      .select()
      .single();
    if (finalErr) throw finalErr;
    return toCamelCase({
      ...finalRes,
      parent_id: data.parentId,
      material_plan_id: data.materialPlanId,
    });
  },
  createPurchasingBatch: async (dataArray: any[]) => {
    const payloads = dataArray.map(toSnakeCase);
    const { data: result, error } = await supabase
      .from('purchasing_plans')
      .insert(payloads)
      .select();
    if (error) {
      if (
        error.code === 'PGRST204' ||
        String(error.code).includes('400') ||
        String(error.message).includes('column')
      ) {
        const allowedKeys = [
          'id',
          'project_code',
          'stt',
          'content',
          'unit',
          'volume_contract',
          'volume_order',
          'unit_price',
          'vat_rate',
          'vat_amount',
          'total_amount',
          'prepay_percent',
          'prepay_amount',
          'supplier',
          'cost_paid_amount',
          'cost_payment_date',
          'cost_payment_method',
          'cost_payer_name',
          'remaining_amount',
          'order_status',
          'contract_status',
          'invoice_status',
          'notes',
          'expected_date',
          'payment_date',
        ];
        const cleanedPayloads = payloads.map((p) => {
          const cleanObj: any = {};
          for (const key of Object.keys(p)) {
            if (allowedKeys.includes(key)) cleanObj[key] = p[key];
          }
          return cleanObj;
        });
        const { data: retryResult, error: retryError } = await supabase
          .from('purchasing_plans')
          .insert(cleanedPayloads)
          .select();
        if (retryError) throw retryError;
        return retryResult.map((r: any, i: number) =>
          toCamelCase({
            ...r,
            parent_id: dataArray[i].parentId,
            material_plan_id: dataArray[i].materialPlanId,
          })
        );
      }
      throw error;
    }
    return mapArray(result || []);
  },
  updatePurchasing: async (id: string, data: any) => {
    const payload = toSnakeCase(data);
    const cid = getCurrentCompanyId();
    if (cid) {
      if (!payload.company_id) payload.company_id = cid;
    } else {
      delete payload.company_id;
    }
    if (Object.keys(payload).length === 0) return { id };
    stripKnownMissingCols('purchasing_plans', payload);
    for (let attempt = 0; attempt < 10; attempt++) {
      if (Object.keys(payload).length === 0) return { id };
      const { data: result, error } = await supabase
        .from('purchasing_plans')
        .update(payload)
        .eq('id', id)
        .select()
        .single();
      if (!error && result) {
        return toCamelCase({
          ...result,
          parent_id: data.parentId,
          material_plan_id: data.materialPlanId,
        });
      }
      if (error?.code === 'PGRST116')
        throw new Error(
          'Dữ liệu không tồn tại trên máy chủ (có thể đã bị xóa bởi người khác). Vui lòng F5 tải lại trang.'
        );
      const missingCol = recordMissingCol('purchasing_plans', error);
      if (missingCol && payload[missingCol] !== undefined) {
        delete payload[missingCol];
        continue;
      }
      if (
        error &&
        (error.code === 'PGRST204' ||
          String(error.code).includes('400') ||
          String(error.message).includes('column'))
      ) {
        delete payload.parent_id;
        delete payload.material_plan_id;
        delete payload.updated_at;
        delete payload.updated_by;
        delete payload.company_id;
        continue;
      }
      throw error;
    }
    return { id };
  },
  deletePurchasing: async (id: string) => {
    const { error } = await supabase.from('purchasing_plans').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },

  getExpenses: async (projectCode?: string) => {
    try {
      const queryCols =
        'id,date,content,amount,category,payment_method,requester,status,notes,project_code,created_at,stt,description,unit,quantity,unit_price,tax_amount,total_amount,income_amount,balance_fund,invoice_url,spender_name,updated_by,updated_at';
      const data = await fetchAllRows(
        'expenses',
        queryCols,
        projectCode ? { column: 'project_code', value: projectCode } : undefined
      );
      return (data || []).map((row: any) => {
        const item = toCamelCase(row);
        if (item.expenseDate && !item.date) item.date = item.expenseDate;
        if (item.date && !item.expenseDate) item.expenseDate = item.date;
        return item;
      });
    } catch (err) {
      console.warn('[Accounting] Error fetching expenses, trying fallback cols:', err);
      try {
        const fallbackCols =
          'id,date,content,amount,category,payment_method,requester,status,notes,project_code,created_at,stt,description,unit,quantity,unit_price,tax_amount,total_amount,income_amount,balance_fund';
        const fbData = await fetchAllRows(
          'expenses',
          fallbackCols,
          projectCode ? { column: 'project_code', value: projectCode } : undefined
        );
        return (fbData || []).map((row: any) => {
          const item = toCamelCase(row);
          if (item.expenseDate && !item.date) item.date = item.expenseDate;
          if (item.date && !item.expenseDate) item.expenseDate = item.date;
          return item;
        });
      } catch (fbErr) {
        console.error('[Accounting] Failed to fetch expenses:', fbErr);
        return [];
      }
    }
  },
  createExpense: async (data: any) => {
    if (isEdgeFinanceEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: any }>('finance-service', '/expenses', {
          method: 'POST',
          body: JSON.stringify(data),
        });
        if (edgeRes?.data) {
          return toCamelCase(edgeRes.data);
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Accounting.createExpense] finance-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const payload = toSnakeCase(data);
    if (!payload.company_id) {
      payload.company_id = getCurrentCompanyId();
    }

    if (payload.fund_request_id || (payload.notes && payload.notes.includes('[FUND_ID:'))) {
      try {
        const reqId = payload.fund_request_id;
        let checkQuery = supabase.from('expenses').select('id, fund_request_id, notes');
        if (reqId) {
          checkQuery = checkQuery.or(
            `fund_request_id.eq.${reqId},notes.ilike.%[FUND_ID:${reqId}]%`
          );
        } else {
          const m = payload.notes.match(/\[FUND_ID:([^\]]+)\]/);
          if (m && m[1]) {
            checkQuery = checkQuery.or(
              `fund_request_id.eq.${m[1]},notes.ilike.%[FUND_ID:${m[1]}]%`
            );
          }
        }
        const { data: existingRows } = await checkQuery.limit(1);
        if (existingRows && existingRows.length > 0) {
          console.warn('[Accounting] Bỏ qua vì giao dịch cấp quỹ đã tồn tại:', existingRows[0].id);
          return toCamelCase(existingRows[0]);
        }
      } catch (checkErr) {
        console.warn('[Accounting] Kiểm tra trùng fund_request_id bỏ qua lỗi nhỏ:', checkErr);
      }
    }

    const expenseKeys = [
      'id',
      'company_id',
      'date',
      'content',
      'amount',
      'category',
      'payment_method',
      'requester',
      'status',
      'notes',
      'project_code',
      'created_at',
      'stt',
      'description',
      'unit',
      'quantity',
      'unit_price',
      'tax_amount',
      'total_amount',
      'income_amount',
      'balance_fund',
      'invoice_url',
      'spender_name',
      'updated_by',
      'updated_at',
      'fund_request_id',
      'vat_percent',
      'actual_received',
      'pic',
    ];
    const cleanedInitialPayload: any = {};
    for (const key of Object.keys(payload)) {
      if (expenseKeys.includes(key)) cleanedInitialPayload[key] = payload[key];
    }

    const { data: result, error } = await supabase
      .from('expenses')
      .insert(cleanedInitialPayload)
      .select()
      .single();
    if (error) {
      if (
        error.code === '23503' ||
        String(error.message).includes('foreign key constraint') ||
        String(error.message).includes('expenses_project_code_fkey')
      ) {
        const projCode = cleanedInitialPayload.project_code || 'OFFICE';
        await supabase.from('projects').insert({
          name: projCode === 'OFFICE' ? 'Văn phòng' : projCode,
          code: projCode,
          status: 'active',
          location: 'Văn phòng Công ty',
          client: 'Nội bộ',
          notes: 'Chi phí văn phòng',
        });
        const { data: retryResult, error: retryError } = await supabase
          .from('expenses')
          .insert(cleanedInitialPayload)
          .select()
          .single();
        if (retryError) throw retryError;
        return toCamelCase(retryResult);
      }
      if (
        error.code === 'PGRST204' ||
        String(error.code).includes('400') ||
        String(error.message).includes('column')
      ) {
        const cleaned = { ...cleanedInitialPayload };
        delete cleaned.updated_at;
        delete cleaned.updated_by;
        delete cleaned.fund_request_id;
        const { data: retryResult, error: retryError } = await supabase
          .from('expenses')
          .insert(cleaned)
          .select()
          .single();
        if (retryError) throw retryError;
        return toCamelCase(retryResult);
      }
      throw error;
    }
    return toCamelCase(result);
  },
  createExpensesBatch: async (dataArray: any[]) => {
    if (!dataArray || dataArray.length === 0) return [];
    const allowedKeys = [
      'id',
      'company_id',
      'project_code',
      'stt',
      'date',
      'content',
      'description',
      'spender_name',
      'unit',
      'quantity',
      'unit_price',
      'tax_amount',
      'total_amount',
      'income_amount',
      'balance_fund',
      'notes',
      'invoice_url',
      'created_by',
    ];
    const cid = getCurrentCompanyId();
    const payloads = dataArray.map(toSnakeCase).map((p: any) => {
      const cleanObj: any = {};
      for (const key of Object.keys(p)) {
        if (allowedKeys.includes(key)) cleanObj[key] = p[key];
      }
      if (!cleanObj.company_id && cid) cleanObj.company_id = cid;
      return cleanObj;
    });
    const { data: result, error } = await supabase.from('expenses').insert(payloads).select();
    if (error) {
      if (
        error.code === '23503' ||
        String(error.message).includes('foreign key constraint') ||
        String(error.message).includes('expenses_project_code_fkey')
      ) {
        const projectCodes = Array.from(
          new Set(payloads.map((p: any) => p.project_code).filter(Boolean))
        );
        for (const projCode of projectCodes) {
          await supabase.from('projects').upsert(
            {
              name: projCode === 'OFFICE' ? 'Văn phòng' : projCode,
              code: projCode,
              status: 'active',
              location: 'Văn phòng Công ty',
              client: 'Nội bộ',
              notes: 'Tự động tạo cho chi phí',
            },
            { onConflict: 'code' }
          );
        }
        const { data: retryResult, error: retryError } = await supabase
          .from('expenses')
          .insert(payloads)
          .select();
        if (!retryError) return (retryResult || []).map(toCamelCase);
      }
      throw error;
    }
    return (result || []).map(toCamelCase);
  },
  updateExpense: async (id: string, data: any) => {
    if (isEdgeFinanceEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: any }>(
          'finance-service',
          `/expenses/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(data),
          }
        );
        if (edgeRes?.data) {
          return toCamelCase(edgeRes.data);
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Accounting.updateExpense] finance-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    if (data.invoiceUrl !== undefined || data.invoice_url !== undefined) {
      try {
        const nextUrl = data.invoice_url ?? data.invoiceUrl ?? '';
        const { data: oldRow } = await supabase
          .from('expenses')
          .select('invoice_url')
          .eq('id', id)
          .maybeSingle();
        if (oldRow && oldRow.invoice_url) {
          const oldList = parseInvoiceUrls(oldRow.invoice_url);
          const nextList = parseInvoiceUrls(nextUrl);
          const removed = oldList.filter((u) => !nextList.includes(u));
          if (removed.length > 0) {
            await deleteStorageFiles(removed);
          }
        }
      } catch (e) {
        console.warn('[Storage] Cảnh báo lỗi dọn dẹp ảnh hóa đơn bị gỡ bỏ:', e);
      }
    }

    const payload = toSnakeCase(data);
    if (!payload.company_id) {
      payload.company_id = getCurrentCompanyId();
    }
    delete payload.id;
    delete payload.auto_balance;
    delete payload.auto_balance_fund;
    delete payload.autobalance;

    const { data: result, error } = await supabase
      .from('expenses')
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (error) {
      if (
        error.code === 'PGRST204' ||
        String(error.code).includes('400') ||
        String(error.message).includes('column')
      ) {
        const allowedKeys = [
          'project_code',
          'stt',
          'date',
          'content',
          'description',
          'spender_name',
          'unit',
          'quantity',
          'unit_price',
          'tax_amount',
          'total_amount',
          'income_amount',
          'balance_fund',
          'notes',
          'invoice_url',
          'updated_by',
          'updated_at',
        ];
        const cleanPayload: any = {};
        for (const key of Object.keys(payload)) {
          if (allowedKeys.includes(key)) cleanPayload[key] = payload[key];
        }
        const { data: retryResult, error: retryError } = await supabase
          .from('expenses')
          .update(cleanPayload)
          .eq('id', id)
          .select()
          .single();
        if (retryError) throw retryError;
        return toCamelCase(retryResult);
      }
      throw error;
    }
    return toCamelCase(result);
  },
  deleteExpense: async (id: string, knownInvoiceUrl?: string) => {
    try {
      let invoiceUrl = knownInvoiceUrl;
      if (!invoiceUrl) {
        const { data: expRow } = await supabase
          .from('expenses')
          .select('invoice_url')
          .eq('id', id)
          .maybeSingle();
        if (expRow && expRow.invoice_url) invoiceUrl = expRow.invoice_url;
      }
      if (invoiceUrl) {
        const urls = parseInvoiceUrls(invoiceUrl);
        await deleteStorageFiles(urls);
      }
    } catch (stErr) {
      console.warn('[Storage] Cảnh báo lỗi dọn dẹp file chi phí:', stErr);
    }

    const { error } = await supabase.from('expenses').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },

  getLaborPayrolls: async () => {
    const data = await fetchAllRows('labor_payrolls');
    return data.map(toCamelCase);
  },
  createLaborPayroll: async (data: any) => {
    const payload = toSnakeCase(data);
    if (!payload.company_id) {
      payload.company_id = getCurrentCompanyId();
    }
    const { data: result, error } = await supabase
      .from('labor_payrolls')
      .insert(payload)
      .select()
      .single();
    if (error) {
      if (
        error.code === 'PGRST204' ||
        String(error.code).includes('400') ||
        String(error.message).includes('column')
      ) {
        delete payload.updated_at;
        delete payload.updated_by;
        const { data: retryResult, error: retryError } = await supabase
          .from('labor_payrolls')
          .insert(payload)
          .select()
          .single();
        if (retryError) throw retryError;
        return toCamelCase(retryResult);
      }
      throw error;
    }
    return toCamelCase(result);
  },
  updateLaborPayroll: async (id: string, data: any) => {
    const payload = toSnakeCase(data);
    if (!payload.company_id) {
      payload.company_id = getCurrentCompanyId();
    }
    delete payload.id;
    delete payload.auto_balance;
    delete payload.auto_balance_fund;
    delete payload.autobalance;
    const { data: result, error } = await supabase
      .from('labor_payrolls')
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (error) {
      if (
        error.code === 'PGRST204' ||
        String(error.code).includes('400') ||
        String(error.message).includes('column')
      ) {
        const allowedKeys = [
          'project_code',
          'stt',
          'date',
          'content',
          'description',
          'worker_name',
          'unit',
          'quantity',
          'unit_price',
          'total_amount',
          'bank_account',
          'bank_info',
          'id_card_front_url',
          'id_card_back_url',
          'payment_status',
          'notes',
          'updated_by',
          'updated_at',
        ];
        const cleanPayload: any = {};
        for (const key of Object.keys(payload)) {
          if (allowedKeys.includes(key)) cleanPayload[key] = payload[key];
        }
        const { data: retryResult, error: retryError } = await supabase
          .from('labor_payrolls')
          .update(cleanPayload)
          .eq('id', id)
          .select()
          .single();
        if (retryError) throw retryError;
        return toCamelCase(retryResult);
      }
      throw error;
    }
    return toCamelCase(result);
  },
  deleteLaborPayroll: async (id: string) => {
    const { error } = await supabase.from('labor_payrolls').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },
};

export const fundRequestsApi = {
  getAll: async (options?: { page?: number; pageSize?: number }) => {
    try {
      await ensureAuthSession();
      const { mapDbRowToFundRequest } = await import('../fundRequestService');

      const page = options?.page || 1;
      const pageSize = options?.pageSize;

      let query = supabase
        .from('fund_requests')
        .select('*, fund_request_history(*)', { count: 'exact' })
        .order('created_at', { ascending: false });

      if (pageSize && pageSize > 0) {
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        query = query.range(from, to);
      }

      const { data, error, count } = await query;
      if (error) {
        console.error('[fundRequests.getAll Error]:', error);
        throw new Error(error.message || 'Không thể tải danh sách yêu cầu cấp quỹ');
      }

      const list: any = (data || []).map((row: any) => mapDbRowToFundRequest(row));
      list.totalCount = count ?? list.length;
      list.page = page;
      list.pageSize = pageSize;
      return list;
    } catch (err) {
      console.error('[fundRequests.getAll Exception]:', err);
      return [];
    }
  },
  create: async (input: {
    projectCode: string;
    projectName?: string;
    amount: number | string;
    type: string;
    purpose: string;
    neededDate: string;
    creatorId?: string;
    creatorName: string;
    creatorTitle?: string;
    checkerId?: string;
    checkerName?: string;
    checkerTitle?: string;
    reviewerId: string;
    reviewerName: string;
    reviewerTitle?: string;
    accountantId?: string;
    accountantName?: string;
    note?: string;
    status?: string;
    history?: any[];
  }) => {
    await ensureAuthSession();
    const { createFundRequestRpc } = await import('../fundRequestService');
    return createFundRequestRpc({
      projectCode: input.projectCode,
      projectName: input.projectName || input.projectCode,
      amount: Number(input.amount) || 0,
      type: input.type || 'Tạm ứng',
      purpose: input.purpose,
      neededDate: input.neededDate,
      checkerId: input.checkerId,
      checkerName: input.checkerName,
      checkerTitle: input.checkerTitle,
      reviewerId: input.reviewerId,
      reviewerName: input.reviewerName,
      reviewerTitle: input.reviewerTitle,
      accountantId: input.accountantId,
      accountantName: input.accountantName,
      note: input.note,
      creatorSignature: (input as any).creatorSignature,
      isDraft: input.status === 'DRAFT',
    });
  },
  getById: async (id: string) => {
    try {
      const { mapDbRowToFundRequest } = await import('../fundRequestService');
      const { data, error } = await supabase
        .from('fund_requests')
        .select('*, fund_request_history(*)')
        .eq('id', id)
        .maybeSingle();

      if (error || !data) return null;
      return mapDbRowToFundRequest(data);
    } catch (err) {
      console.error('[fundRequests.getById Error]:', err);
      return null;
    }
  },
  review: async (id: string, reviewData: any) => {
    await ensureAuthSession();
    const { reviewFundRequestRpc } = await import('../fundRequestService');

    const rawAmountStr = String(
      reviewData.actualTransferAmount ?? reviewData.transferAmount ?? ''
    ).replace(/[^0-9]/g, '');
    const parsedAmount = rawAmountStr && rawAmountStr !== '' ? Number(rawAmountStr) : null;
    const rawRecvStr = String(reviewData.receivedAmount ?? '').replace(/[^0-9]/g, '');
    const parsedRecv = rawRecvStr && rawRecvStr !== '' ? Number(rawRecvStr) : null;

    return reviewFundRequestRpc({
      requestId: id,
      targetStatus: reviewData.status,
      expectedVersion: reviewData.expectedVersion ?? reviewData.version,
      accountantId: reviewData.accountantId || undefined,
      accountantName: reviewData.accountantName || undefined,
      transferAmount: parsedAmount && !isNaN(parsedAmount) && parsedAmount > 0 ? parsedAmount : null,
      transferDate: reviewData.transferDate || null,
      transactionCode: reviewData.transactionCode || null,
      transferDocUrl: reviewData.transferDocUrl || null,
      transferNote: reviewData.transferNote || null,
      receivedAmount: parsedRecv && !isNaN(parsedRecv) && parsedRecv > 0 ? parsedRecv : null,
      signature: reviewData.signature || null,
      note: reviewData.auditEntry?.note || reviewData.note || reviewData.notes || null,
    });
  },
  delete: async (id: string) => {
    const { error } = await supabase.from('fund_requests').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },
};

export const paymentRequestsApi = {
  getAll: async (options?: { page?: number; pageSize?: number }) => {
    try {
      const page = options?.page || 1;
      const pageSize = options?.pageSize;

      let query = supabase
        .from('activity_logs')
        .select('*', { count: 'exact' })
        .eq('icon', 'PAYMENT_REQUEST')
        .order('timestamp', { ascending: false });

      if (pageSize && pageSize > 0) {
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        query = query.range(from, to);
      }

      const { data, error, count } = await query;
      if (error) return [];

      const list: any = (data || [])
        .map((row) => {
          try {
            const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
            return { ...payload, id: row.id };
          } catch {
            return null;
          }
        })
        .filter(Boolean);

      list.totalCount = count ?? list.length;
      list.page = page;
      list.pageSize = pageSize;
      return list;
    } catch {
      return [];
    }
  },
  getById: async (id: string) => {
    try {
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .eq('id', id)
        .single();

      if (error || !data) return null;
      const payload = typeof data.action === 'string' ? JSON.parse(data.action) : data.action;
      return { id: data.id, ...payload };
    } catch {
      return null;
    }
  },
  create: async (input: Partial<import('../../types').PaymentRequest>) => {
    const nowIso = new Date().toISOString();
    const code = input.code || `YCTT-${Date.now().toString().slice(-6)}`;
    const payload: import('../../types').PaymentRequest = {
      id: '',
      code,
      projectCode: input.projectCode || 'COMPANY',
      projectName: input.projectName || input.projectCode || 'Công ty',
      paymentType: input.paymentType || 'other',
      recipientName: input.recipientName || '',
      content: input.content || '',
      amount: Number(input.amount) || 0,
      vatAmount: Number(input.vatAmount) || 0,
      totalAmount: (Number(input.amount) || 0) + (Number(input.vatAmount) || 0),
      paymentMethod: input.paymentMethod || 'bank_transfer',
      bankName: input.bankName || '',
      bankAccountNumber: input.bankAccountNumber || '',
      bankAccountHolder: input.bankAccountHolder || '',
      dueDate: input.dueDate || nowIso.split('T')[0],
      note: input.note || '',
      status: input.status || 'PENDING_APPROVAL',
      creatorId: input.creatorId || '',
      creatorName: input.creatorName || '',
      creatorTitle: input.creatorTitle || '',
      createdAt: nowIso,
      attachments: input.attachments || [],
      ...(input.purchaseRequestId ? { purchaseRequestId: input.purchaseRequestId } : {}),
      ...(input.purchaseRequestCode ? { purchaseRequestCode: input.purchaseRequestCode } : {}),
      ...(input.documentId ? { documentId: input.documentId } : {}),
      ...(input.itemId ? { itemId: input.itemId } : {}),
      ...(input.itemName ? { itemName: input.itemName } : {}),
      ...(input.flowType ? { flowType: input.flowType } : {}),
      ...(input.paidAt ? { paidAt: input.paidAt } : {}),
      ...(input.proofUrl ? { proofUrl: input.proofUrl, paymentDocUrl: input.proofUrl } : {}),
      ...(input.items ? { items: input.items } : {}),
      ...(input.accountantName ? { accountantName: input.accountantName } : {}),
      ...(input.paymentNote ? { paymentNote: input.paymentNote } : {}),
      history: [
        {
          action: 'CREATED',
          actorId: input.creatorId || '',
          actorName: input.creatorName || 'Người đề nghị',
          actorRole: input.creatorTitle || 'Người đề nghị',
          timestamp: nowIso,
          note: input.note,
        },
      ],
    };

    const { data, error } = await supabase
      .from('activity_logs')
      .insert({
        user: payload.creatorName,
        project: payload.projectCode,
        icon: 'PAYMENT_REQUEST',
        action: JSON.stringify(payload),
        timestamp: nowIso,
        badge_bg: 'bg-emerald-50',
        icon_color: 'text-emerald-600',
      })
      .select()
      .single();

    if (error) {
      console.error('[createPaymentRequest Error]:', error);
      throw error;
    }

    payload.id = data.id;
    return payload;
  },
  update: async (
    id: string,
    updates: Partial<import('../../types').PaymentRequest>,
    auditEntry?: import('../../types').PaymentRequestAuditLog
  ) => {
    const { data: existing, error: getErr } = await supabase
      .from('activity_logs')
      .select('*')
      .eq('id', id)
      .single();

    if (getErr || !existing) throw new Error('Không tìm thấy yêu cầu thanh toán');

    const currentPayload =
      typeof existing.action === 'string' ? JSON.parse(existing.action) : existing.action;
    const history = Array.isArray(currentPayload.history) ? [...currentPayload.history] : [];
    if (auditEntry) {
      history.push(auditEntry);
    }

    const mergedPayload: import('../../types').PaymentRequest = {
      ...currentPayload,
      ...updates,
      id,
      history,
    };

    if (updates.amount !== undefined || updates.vatAmount !== undefined) {
      mergedPayload.totalAmount =
        (Number(mergedPayload.amount) || 0) + (Number(mergedPayload.vatAmount) || 0);
    }

    const { error: updateErr } = await supabase
      .from('activity_logs')
      .update({
        action: JSON.stringify(mergedPayload),
        timestamp: new Date().toISOString(),
      })
      .eq('id', id);

    if (updateErr) {
      console.error('[updatePaymentRequest Error]:', updateErr);
      throw updateErr;
    }

    return mergedPayload;
  },
  delete: async (id: string) => {
    const { error } = await supabase.from('activity_logs').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },
};

export const purchaseRequestsApi = {
  getAll: async (options?: { page?: number; pageSize?: number }) => {
    const { mapDbRowToPurchaseRequest } = await import('../purchaseRequestService');
    const page = options?.page || 1;
    const pageSize = options?.pageSize;

    let query = supabase
      .from('purchase_requests')
      .select('*, purchase_request_items(*), purchase_request_history(*)', { count: 'exact' })
      .order('created_at', { ascending: false });

    if (pageSize && pageSize > 0) {
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      query = query.range(from, to);
    }

    const { data: tableRows, error, count } = await query;
    if (error) {
      console.error('[purchaseRequests.getAll Error]:', error);
      throw new Error(error.message || 'Không thể tải danh sách yêu cầu mua hàng');
    }

    const list: any = (tableRows || []).map((row: any) => mapDbRowToPurchaseRequest(row));
    try {
      const { data: legacyRows } = await supabase
        .from('activity_logs')
        .select('id, action, project, timestamp')
        .eq('icon', 'PURCHASE_REQUEST')
        .order('timestamp', { ascending: false })
        .limit(200);
      if (Array.isArray(legacyRows) && legacyRows.length > 0) {
        const existingIds = new Set(list.map((r: any) => r.id));
        const existingCodes = new Set(list.map((r: any) => r.code).filter(Boolean));
        legacyRows.forEach((lr: any) => {
          try {
            const parsed = typeof lr.action === 'string' ? JSON.parse(lr.action) : lr.action;
            if (parsed && parsed.code && !existingIds.has(parsed.id) && !existingCodes.has(parsed.code)) {
              list.push({
                ...parsed,
                id: parsed.id || lr.id,
                projectCode: parsed.projectCode || lr.project || '',
                createdAt: parsed.createdAt || lr.timestamp,
              });
              existingIds.add(parsed.id || lr.id);
              existingCodes.add(parsed.code);
            }
          } catch {}
        });
        list.sort(
          (a: any, b: any) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
      }
    } catch (legacyErr) {
      console.warn('[purchaseRequests.getAll legacy fallback]:', legacyErr);
    }
    list.totalCount = count ?? list.length;
    list.page = page;
    list.pageSize = pageSize;
    return list;
  },
  getById: async (id: string) => {
    const { mapDbRowToPurchaseRequest } = await import('../purchaseRequestService');
    const { data: tableRow, error } = await supabase
      .from('purchase_requests')
      .select('*, purchase_request_items(*), purchase_request_history(*)')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      throw new Error(error.message || 'Không thể tải chi tiết yêu cầu mua hàng');
    }
    return tableRow ? mapDbRowToPurchaseRequest(tableRow) : null;
  },
  create: async (input: Partial<import('../../types').PurchaseRequest>) => {
    const { mapDbRowToPurchaseRequest, normalizePurchaseItem, emitPurchaseRequestUpdated } =
      await import('../purchaseRequestService');
    const nowIso = new Date().toISOString();
    const companyId = getCurrentCompanyId();
    const code = input.code || `YCMH-${Date.now().toString().slice(-6)}`;
    const normalizedItems = (input.items || []).map((it: any) =>
      normalizePurchaseItem({ ...it, currentStatus: it.currentStatus || 'Chưa đặt' })
    );

    const { data: createdRow, error: createErr } = await supabase
      .from('purchase_requests')
      .insert({
        code,
        company_id: companyId || null,
        project_code: input.projectCode || 'COMPANY',
        project_name: input.projectName || input.projectCode || 'Công trình',
        creator_id: input.creatorId || '',
        creator_name: input.creatorName || '',
        creator_title: input.creatorTitle || '',
        checker_id: input.checkerId || '',
        checker_name: input.checkerName || '',
        checker_title: input.checkerTitle || '',
        reviewer_id: input.reviewerId || '',
        reviewer_name: input.reviewerName || '',
        reviewer_title: input.reviewerTitle || '',
        purchaser_id: input.purchaserId || '',
        purchaser_name: input.purchaserName || '',
        needed_date: input.neededDate || nowIso.split('T')[0],
        priority: input.priority || 'normal',
        reason: input.reason || '',
        note: input.note || '',
        status: input.status || 'PENDING_CHECK',
        warehouse_mode: input.warehouseMode || 'project_direct',
        version: 1,
        updated_by: input.creatorName || '',
      })
      .select()
      .single();

    if (createErr || !createdRow) {
      throw new Error(createErr?.message || 'Không thể tạo yêu cầu mua hàng');
    }

    if (normalizedItems.length > 0) {
      const { error: itemsErr } = await supabase.from('purchase_request_items').insert(
        normalizedItems.map((it) => {
          const qty = Number(it.requestedQuantity || it.quantity || 0);
          const unitPrice = Number(it.unitPrice || 0);
          const vatPercent = it.vatPercent !== undefined ? Number(it.vatPercent) : 0;
          const totalAmount =
            it.totalAmount !== undefined && Number(it.totalAmount) > 0
              ? Number(it.totalAmount)
              : Math.round(qty * unitPrice * (1 + vatPercent / 100));
          return {
            purchase_request_id: createdRow.id,
            material_plan_id: it.materialPlanId || it.id,
            stt: it.stt || '',
            name: it.name,
            unit: it.unit || '',
            plan_quantity: Number(it.planQuantity || 0),
            requested_quantity: qty,
            approved_quantity: Number(it.approvedQuantity || qty),
            ordered_quantity: Number(it.orderedQuantity || 0),
            received_quantity: Number(it.receivedQuantity || 0),
            remaining_quantity: Number(it.remainingQuantity ?? qty),
            returned_quantity: Number(it.returnedQuantity || 0),
            unit_price: unitPrice,
            vat_percent: vatPercent,
            total_amount: totalAmount,
            item_status: it.currentStatus || 'Chưa đặt',
            note: it.note || '',
            updated_by: input.creatorName || '',
          };
        })
      );
      if (itemsErr) throw new Error(itemsErr.message);
    }

    await supabase.from('purchase_request_history').insert({
      purchase_request_id: createdRow.id,
      action: 'CREATE',
      actor_id: input.creatorId || '',
      actor_name: input.creatorName || 'Người đề xuất',
      actor_role: input.creatorTitle || 'Người đề xuất',
      prev_status: null,
      next_status: input.status || 'PENDING_CHECK',
      reason: input.reason || input.note || 'Tạo yêu cầu mua hàng',
    });

    const full = await purchaseRequestsApi.getById(createdRow.id);
    const result = full || mapDbRowToPurchaseRequest({ ...createdRow, items: normalizedItems });
    emitPurchaseRequestUpdated({
      requestId: result.id,
      projectCode: result.projectCode,
      status: result.status,
      version: result.version || 1,
    });
    return result;
  },
  transition: async (params: {
    requestId: string;
    action: import('../purchaseRequestService').PurchaseTransitionAction;
    expectedVersion?: number;
    note?: string;
    itemsPatch?: any[];
    poData?: any;
  }) => {
    const { transitionPurchaseRequestRpc } = await import('../purchaseRequestService');
    return transitionPurchaseRequestRpc(params);
  },
  confirmReceipt: async (params: {
    requestId: string;
    expectedVersion?: number;
    receivedDate: string;
    warehouseMode: 'project_direct' | 'general_then_transfer';
    note?: string;
    items: { id: string; receivedQuantity: number; specs?: string; note?: string }[];
  }) => {
    const { confirmPurchaseGoodsReceiptRpc } = await import('../purchaseRequestService');
    return confirmPurchaseGoodsReceiptRpc(params);
  },
  update: async (
    id: string,
    updates: Partial<import('../../types').PurchaseRequest>,
    auditEntry?: import('../../types').PurchaseRequestAuditLog
  ) => {
    const { transitionPurchaseRequestRpc } = await import('../purchaseRequestService');
    const statusToAction: Record<
      string,
      import('../purchaseRequestService').PurchaseTransitionAction
    > = {
      CHECKED_WAITING_APPROVAL: 'CHECK',
      APPROVED: 'APPROVE',
      ORDERED: 'ORDER',
      DOCUMENT_RECONCILIATION: 'RECONCILE',
      COMPLETED: 'COMPLETE',
      REJECTED: 'REJECT',
      CANCELLED: 'CANCEL',
      PAUSED: 'PAUSE',
      RE_APPROVAL_REQUIRED: 'REQUEST_REAPPROVAL',
    };
    const action = updates.status ? statusToAction[updates.status] : undefined;
    if (!action) {
      throw new Error('Mọi thay đổi trạng thái yêu cầu mua hàng bắt buộc đi qua RPC nghiệp vụ.');
    }
    const itemsPatch = Array.isArray(updates.items)
      ? updates.items.map((it: any) => ({
          id: it.id,
          itemStatus: it.currentStatus,
          approvedQuantity: it.approvedQuantity,
          orderedQuantity: it.orderedQuantity,
          remainingQuantity: it.remainingQuantity,
          supplierName: it.supplierName,
          unitPrice: it.unitPrice,
          vatPercent: it.vatPercent,
          totalAmount: it.totalAmount,
          paidAmount: it.paidAmount,
          expectedDate: it.expectedDate,
          docType: it.docType,
          attachmentUrl: it.attachmentUrl,
          attachmentName: it.attachmentName,
        }))
      : undefined;
    return transitionPurchaseRequestRpc({
      requestId: id,
      action,
      expectedVersion: (updates as any).expectedVersion ?? updates.version,
      note: auditEntry?.note,
      itemsPatch,
    });
  },
  delete: async (id: string) => {
    const { error } = await supabase.from('purchase_requests').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },
};
