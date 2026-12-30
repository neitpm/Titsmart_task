import { v4 as uuidv4 } from 'uuid';
import { supabase } from '../../lib/supabase';
import {
  callEdgeService,
  isEdgeInventoryEnabled,
  shouldFallbackEdgeService,
} from '../serviceClient';
import {
  generateMaterialCode,
  getCurrentCompanyId,
  mapArray,
  toCamelCase,
  toSnakeCase,
  UUID_RE,
} from './sharedHelpers';

export const materialsApi = {
  getAll: async (projectId?: string) => {
    const companyId = getCurrentCompanyId();
    let query = supabase.from('materials').select('*');
    if (projectId) query = query.eq('project_code', projectId);
    if (companyId) query = query.eq('company_id', companyId);
    const { data, error } = await query;
    if (error) throw error;
    return mapArray(data || []);
  },
  getTransactions: async () => {
    const companyId = getCurrentCompanyId();
    let query = supabase.from('inventory_transactions').select('*');
    if (companyId) query = query.eq('company_id', companyId);
    const { data, error } = await query;
    if (error) throw error;
    const list = mapArray(data || []);
    return list.map((tx: any) => {
      const notesStr = tx.notes || '';
      if (notesStr) {
        const assetMatch = notesStr.match(/\[ASSET_INFO:([^\]]+)\]/i);
        if (assetMatch) {
          try {
            const info = JSON.parse(assetMatch[1]);
            if (info.receiverId) tx.receiverId = info.receiverId;
            if (info.isAsset !== undefined) tx.isAsset = info.isAsset;
            if (info.custodyStatus) tx.custodyStatus = info.custodyStatus;
            if (info.ownership) tx.ownership = info.ownership;
            if (info.returnDate) tx.returnDate = info.returnDate;
            if (info.returnTxId) tx.returnTransactionId = info.returnTxId;
          } catch {}
        }
      }
      return tx;
    });
  },
  createTransaction: async (data: any) => {
    if (isEdgeInventoryEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: any; material?: any }>(
          'inventory-service',
          '/transactions',
          {
            method: 'POST',
            body: JSON.stringify(data),
          }
        );
        if (edgeRes?.data) {
          const camelTx = toCamelCase(edgeRes.data);
          if (data.receiverId) camelTx.receiverId = data.receiverId;
          if (data.isAsset !== undefined) camelTx.isAsset = data.isAsset;
          if (data.custodyStatus) camelTx.custodyStatus = data.custodyStatus;
          if (data.ownership) camelTx.ownership = data.ownership;
          if (data.returnDate) camelTx.returnDate = data.returnDate;
          return {
            ...camelTx,
            material: edgeRes.material ? toCamelCase(edgeRes.material) : undefined,
          };
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Inventory.createTransaction] inventory-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const payload = toSnakeCase(data);
    if (!payload.company_id) {
      payload.company_id = getCurrentCompanyId();
    }
    if (!payload.id) payload.id = uuidv4();

    if (payload.material_id && !UUID_RE.test(String(payload.material_id))) {
      delete payload.material_id;
    }

    if (data.isAsset || data.receiverId || data.custodyStatus) {
      const assetObj = {
        receiverId: data.receiverId || '',
        isAsset: Boolean(data.isAsset),
        custodyStatus: data.custodyStatus || 'IN_USE',
        ownership: data.ownership || 'COMPANY_OWNED',
        returnDate: data.returnDate || '',
        returnTxId: data.returnTransactionId || '',
      };
      const assetTag = `[ASSET_INFO:${JSON.stringify(assetObj)}]`;
      payload.notes = (payload.notes ? payload.notes + ' ' : '') + assetTag;
    }

    if (!payload.date) payload.date = new Date().toISOString().split('T')[0];
    const allowedKeys = [
      'id',
      'company_id',
      'type',
      'date',
      'material_id',
      'material_code',
      'material_name',
      'specs',
      'category',
      'unit',
      'quantity',
      'unit_price',
      'total_price',
      'source_or_project',
      'receiver_name',
      'performed_by_name',
      'created_by_name',
      'performed_by',
      'notes',
      'created_at',
    ];
    const sanitizedPayload: any = {};
    for (const key of Object.keys(payload)) {
      if (allowedKeys.includes(key) && payload[key] !== undefined && payload[key] !== '') {
        sanitizedPayload[key] = payload[key];
      }
    }

    let { data: result, error } = await supabase
      .from('inventory_transactions')
      .insert(sanitizedPayload)
      .select()
      .single();
    if (error) {
      const coreKeys = [
        'id',
        'company_id',
        'type',
        'date',
        'material_id',
        'material_code',
        'material_name',
        'unit',
        'quantity',
        'source_or_project',
        'notes',
        'created_at',
      ];
      const corePayload: any = {};
      for (const key of coreKeys) {
        if (sanitizedPayload[key] !== undefined) corePayload[key] = sanitizedPayload[key];
      }
      const retry = await supabase
        .from('inventory_transactions')
        .insert(corePayload)
        .select()
        .single();
      result = retry.data;
      error = retry.error;
    }
    if (error) throw error;

    const camelResult = toCamelCase(result);
    if (data.receiverId) camelResult.receiverId = data.receiverId;
    if (data.isAsset !== undefined) camelResult.isAsset = data.isAsset;
    if (data.custodyStatus) camelResult.custodyStatus = data.custodyStatus;
    if (data.ownership) camelResult.ownership = data.ownership;
    if (data.returnDate) camelResult.returnDate = data.returnDate;

    const matIdOrCode = data.materialId || data.materialCode;
    let returnedMaterial: any = null;
    if (matIdOrCode || data.materialName) {
      let matQuery = supabase.from('materials').select('*');
      if (matIdOrCode && UUID_RE.test(String(matIdOrCode))) {
        matQuery = matQuery.eq('id', matIdOrCode);
      } else if (matIdOrCode) {
        matQuery = matQuery.eq('code', String(matIdOrCode));
        if (data.projectCode) {
          matQuery = matQuery.eq('project_code', String(data.projectCode));
        }
      } else {
        matQuery = matQuery.eq('name', String(data.materialName));
        if (data.projectCode) {
          matQuery = matQuery.eq('project_code', String(data.projectCode));
        }
      }
      const { data: currentMatList } = await matQuery;
      const currentMat = currentMatList?.[0];
      const isImport = data.type === 'IMPORT';
      const qty = Number(data.quantity) || 0;

      if (currentMat) {
        const prevStock = Number(currentMat.current_stock ?? 0);
        const newImport = (Number(currentMat.total_import) || 0) + (isImport ? qty : 0);
        const newExport = (Number(currentMat.total_export) || 0) + (!isImport ? qty : 0);
        const currentStock = isImport ? prevStock + qty : prevStock - qty;

        let { data: updatedMat, error: updateMatError } = await supabase
          .from('materials')
          .update({
            total_import: newImport,
            total_export: newExport,
            current_stock: currentStock,
          })
          .eq('id', currentMat.id)
          .select()
          .maybeSingle();

        if (updateMatError) {
          const retryRes = await supabase
            .from('materials')
            .update({ current_stock: currentStock })
            .eq('id', currentMat.id)
            .select()
            .maybeSingle();
          if (retryRes.error) {
            throw retryRes.error;
          }
          updatedMat = retryRes.data;
        }

        returnedMaterial = toCamelCase(
          updatedMat || {
            ...currentMat,
            total_import: newImport,
            total_export: newExport,
            current_stock: currentStock,
          }
        );
      } else {
        const initStock = Number(data.initialStock) || 0;
        const totalImport = isImport ? qty : 0;
        const totalExport = !isImport ? qty : 0;
        const currentStock = initStock + totalImport - totalExport;
        const projCode =
          data.projectCode ||
          (data.sourceOrProject?.toLowerCase().includes('dự án') ? undefined : 'COMPANY') ||
          'COMPANY';
        const projName =
          data.projectName || (projCode === 'COMPANY' ? 'Kho Tổng (Kho Công Ty)' : projCode);

        try {
          const newMatPayload: any = {
            code: data.materialCode || generateMaterialCode(data.materialName || 'MAT'),
            name: data.materialName || 'Vật tư mới',
            specs: data.specs || '',
            category: data.category || 'Vật tư chung',
            unit: data.unit || 'cái',
            unit_price: Number(data.unitPrice) || 0,
            supplier: data.supplier || data.sourceOrProject || '',
            project_code: projCode,
            project_name: projName,
            volume: Number(data.volume) || qty,
            initial_stock: initStock,
            total_import: totalImport,
            total_export: totalExport,
            current_stock: currentStock,
            status: 'Đã có hàng',
            constr_status: 'Chưa thi công',
          };

          const createdMat = await materialsApi.create(newMatPayload);
          if (createdMat) {
            returnedMaterial = createdMat;
            if (
              createdMat.id &&
              UUID_RE.test(String(createdMat.id)) &&
              (!sanitizedPayload.material_id || !UUID_RE.test(String(sanitizedPayload.material_id)))
            ) {
              await supabase
                .from('inventory_transactions')
                .update({ material_id: createdMat.id })
                .eq('id', sanitizedPayload.id);
              result.material_id = createdMat.id;
            }
          }
        } catch (createMatErr) {
          console.warn('[Inventory] Auto-create material in DB warning:', createMatErr);
        }
      }
    }

    const resCamel = toCamelCase(result);
    return {
      ...resCamel,
      material: returnedMaterial || undefined,
    };
  },
  updateTransaction: async (id: string, data: any) => {
    if (isEdgeInventoryEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: any }>(
          'inventory-service',
          `/transactions/${encodeURIComponent(id)}`,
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
        console.warn('[Inventory.updateTransaction] inventory-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const { data: oldTx } = await supabase
      .from('inventory_transactions')
      .select('id, material_id, type, quantity, unit_price')
      .eq('id', id)
      .maybeSingle();

    const payload = toSnakeCase(data);
    if (!payload.company_id) {
      payload.company_id = getCurrentCompanyId();
    }
    if (
      data.isAsset !== undefined ||
      data.receiverId !== undefined ||
      data.custodyStatus !== undefined ||
      data.returnDate !== undefined
    ) {
      const existingNotes = data.notes || '';
      const cleanNotes = existingNotes.replace(/\[ASSET_INFO:[^\]]+\]/gi, '').trim();
      const assetObj = {
        receiverId: data.receiverId || '',
        isAsset: Boolean(data.isAsset),
        custodyStatus: data.custodyStatus || 'IN_USE',
        ownership: data.ownership || 'COMPANY_OWNED',
        returnDate: data.returnDate || '',
        returnTxId: data.returnTransactionId || '',
      };
      const assetTag = `[ASSET_INFO:${JSON.stringify(assetObj)}]`;
      payload.notes = (cleanNotes ? cleanNotes + ' ' : '') + assetTag;
    }
    const allowedKeys = [
      'type',
      'date',
      'material_id',
      'material_code',
      'material_name',
      'specs',
      'category',
      'unit',
      'quantity',
      'unit_price',
      'total_price',
      'source_or_project',
      'receiver_name',
      'notes',
    ];
    const sanitizedPayload: any = {};
    for (const key of Object.keys(payload)) {
      if (allowedKeys.includes(key)) {
        sanitizedPayload[key] = payload[key];
      }
    }
    if (data.quantity !== undefined) {
      const unitPrice = Number(sanitizedPayload.unit_price ?? oldTx?.unit_price ?? 0);
      if (unitPrice > 0) {
        sanitizedPayload.total_price = unitPrice * Number(data.quantity);
      }
    }
    const { data: result, error } = await supabase
      .from('inventory_transactions')
      .update(sanitizedPayload)
      .eq('id', id)
      .select()
      .single();
    if (error) {
      throw error;
    }
    if (oldTx?.material_id && (data.quantity !== undefined || data.type !== undefined)) {
      try {
        const [{ data: matRow }, { data: allTxRows }] = await Promise.all([
          supabase.from('materials').select('id, initial_stock').eq('id', oldTx.material_id).maybeSingle(),
          supabase.from('inventory_transactions').select('type, quantity').eq('material_id', oldTx.material_id),
        ]);
        if (matRow && Array.isArray(allTxRows)) {
          let totalImport = 0;
          let totalExport = 0;
          for (const tx of allTxRows) {
            const q = Number(tx.quantity || 0);
            if (tx.type === 'IMPORT') totalImport += q;
            else if (tx.type === 'EXPORT') totalExport += q;
          }
          const nextStock = Number(matRow.initial_stock || 0) + totalImport - totalExport;
          await supabase
            .from('materials')
            .update({
              total_import: totalImport,
              total_export: totalExport,
              current_stock: nextStock,
            })
            .eq('id', matRow.id);
        }
      } catch (syncErr) {
        console.warn('[updateTransaction] Lỗi đồng bộ tồn kho:', syncErr);
      }
    }
    return toCamelCase(result);
  },
  deleteTransaction: async (id: string) => {
    if (isEdgeInventoryEnabled()) {
      try {
        await callEdgeService<{ success: boolean }>(
          'inventory-service',
          `/transactions/${encodeURIComponent(id)}`,
          { method: 'DELETE' }
        );
        return { success: true };
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Inventory.deleteTransaction] inventory-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const { data: txRow } = await supabase
      .from('inventory_transactions')
      .select('id, material_id, type, quantity')
      .eq('id', id)
      .maybeSingle();

    const { error } = await supabase.from('inventory_transactions').delete().eq('id', id);
    if (error) throw error;

    if (txRow?.material_id && Number(txRow.quantity || 0) > 0) {
      try {
        const { data: matRow } = await supabase
          .from('materials')
          .select('id, initial_stock, total_import, total_export')
          .eq('id', txRow.material_id)
          .maybeSingle();
        if (matRow) {
          const qty = Number(txRow.quantity || 0);
          const curImport = Number(matRow.total_import || 0);
          const curExport = Number(matRow.total_export || 0);
          const nextImport = txRow.type === 'IMPORT' ? Math.max(0, curImport - qty) : curImport;
          const nextExport = txRow.type === 'EXPORT' ? Math.max(0, curExport - qty) : curExport;
          const nextStock = Number(matRow.initial_stock || 0) + nextImport - nextExport;
          await supabase
            .from('materials')
            .update({
              total_import: nextImport,
              total_export: nextExport,
              current_stock: nextStock,
            })
            .eq('id', matRow.id);
        }
      } catch (revertErr) {
        console.warn('[deleteTransaction] Lỗi hoàn trả tồn kho:', revertErr);
      }
    }
    return { success: true };
  },
  createExportSlip: async (payload: {
    slipNo: string;
    exportDate: string;
    receiverName?: string;
    projectCode?: string;
    projectName?: string;
    reason?: string;
    items: any[];
  }) => {
    if (isEdgeInventoryEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ slipNo: string; results: any[] }>(
          'inventory-service',
          '/export-slips',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        );
        return {
          slipNo: edgeRes.slipNo,
          results: (edgeRes.results || []).map((r: any) => ({
            transaction: r?.transaction ? toCamelCase(r.transaction) : undefined,
            material: r?.material ? toCamelCase(r.material) : undefined,
          })),
        };
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Inventory.createExportSlip] inventory-service chưa khả dụng, fallback sequential:', edgeErr.message);
      }
    }

    const results = [];
    for (const item of payload.items || []) {
      const res = await materialsApi.createTransaction({
        ...item,
        type: 'EXPORT',
        date: item.date || payload.exportDate,
        projectCode: payload.projectCode || item.projectCode,
        sourceOrProject:
          item.sourceOrProject || payload.projectName || payload.projectCode || '',
        receiverName: item.receiverName || payload.receiverName || '',
      });
      results.push({ transaction: res, material: res?.material });
    }
    return { slipNo: payload.slipNo, results };
  },
  assignAsset: async (payload: any) => {
    if (isEdgeInventoryEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: any }>(
          'inventory-service',
          '/assets/assign',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        );
        return edgeRes?.data;
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Inventory.assignAsset] inventory-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }
    return await materialsApi.createTransaction({
      ...payload,
      type: 'EXPORT',
      isAsset: true,
      custodyStatus: 'IN_USE',
    });
  },
  returnOrTransferAsset: async (payload: {
    transactionId: string;
    actionType: 'WAREHOUSE' | 'TRANSFER';
    returnDate: string;
    returnQuantity?: number;
    returnNotes?: string;
    newCustodianId?: string;
    selectedAssetTx?: any;
    newEngName?: string;
  }) => {
    if (isEdgeInventoryEnabled()) {
      try {
        return await callEdgeService<any>('inventory-service', '/assets/return-transfer', {
          method: 'POST',
          body: JSON.stringify({
            transactionId: payload.transactionId,
            actionType: payload.actionType,
            returnDate: payload.returnDate,
            returnQuantity: payload.returnQuantity,
            returnNotes: payload.returnNotes,
            newCustodianId: payload.newCustodianId,
          }),
        });
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Inventory.returnOrTransferAsset] inventory-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const tx = payload.selectedAssetTx;
    if (payload.actionType === 'WAREHOUSE' && tx) {
      await materialsApi.createTransaction({
        type: 'IMPORT',
        date: payload.returnDate,
        materialId: tx.materialId,
        materialCode: tx.materialCode,
        materialName: tx.materialName,
        specs: tx.specs || '',
        unit: tx.unit,
        quantity: payload.returnQuantity || tx.quantity || 1,
        unitPrice: tx.unitPrice || 0,
        totalPrice: (tx.unitPrice || 0) * (payload.returnQuantity || tx.quantity || 1),
        sourceOrProject: `Thu hồi từ ${tx.receiverName || 'Nhân viên'} (${tx.sourceOrProject || ''})`,
        receiverName: 'Kho Tổng',
        notes: payload.returnNotes
          ? `Hoàn trả tài sản: ${payload.returnNotes}`
          : 'Hoàn trả tài sản công ty về kho',
        isAsset: false,
      });
      await materialsApi.updateTransaction(payload.transactionId, {
        custodyStatus: 'RETURNED',
        returnDate: payload.returnDate,
        notes: (tx.notes ? tx.notes + ' | ' : '') + `Đã hoàn trả về kho ngày ${payload.returnDate}`,
      });
      return { actionType: 'WAREHOUSE' };
    }

    await materialsApi.updateTransaction(payload.transactionId, {
      receiverId: payload.newCustodianId,
      receiverName: payload.newEngName || 'Nhân sự mới',
      custodyStatus: 'IN_USE',
      notes:
        (tx?.notes ? tx.notes + ' | ' : '') +
        `Bàn giao sang ${payload.newEngName || 'nhân sự mới'} ngày ${payload.returnDate}`,
    });
    return { actionType: 'TRANSFER' };
  },
  create: async (data: any) => {
    const payload = toSnakeCase(data);
    if (!payload.company_id) {
      payload.company_id = getCurrentCompanyId();
    }
    if (payload.id && String(payload.id).startsWith('mat-')) {
      delete payload.id;
    }

    const allowedKeys = [
      'company_id',
      'code',
      'name',
      'english_name',
      'project_code',
      'project_name',
      'volume',
      'initial_stock',
      'current_stock',
      'total_import',
      'total_export',
      'unit',
      'unit_price',
      'status',
      'constr_status',
      'supplier',
      'specs',
      'category',
      'notes',
      'created_at',
    ];
    const sanitizedPayload: any = {};
    for (const key of Object.keys(payload)) {
      if (allowedKeys.includes(key)) {
        sanitizedPayload[key] = payload[key];
      }
    }

    if (!sanitizedPayload.unit || String(sanitizedPayload.unit).trim() === '') {
      sanitizedPayload.unit = 'cái';
    }

    const { data: result, error } = await supabase
      .from('materials')
      .insert(sanitizedPayload)
      .select()
      .single();
    if (error) {
      if (
        error.code === '23503' ||
        String(error.message).includes('foreign key constraint') ||
        String(error.message).includes('materials_project_code_fkey')
      ) {
        const projCode = sanitizedPayload.project_code || 'COMPANY';
        await supabase.from('projects').insert({
          name: projCode === 'COMPANY' ? 'Kho Tổng (Kho Công Ty)' : projCode,
          code: projCode,
          status: 'active',
          location: 'Kho Công ty',
          client: 'Nội bộ',
        });
        const { data: retryResult, error: retryError } = await supabase
          .from('materials')
          .insert(sanitizedPayload)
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
        delete sanitizedPayload.updated_at;
        delete sanitizedPayload.updated_by;
        const { data: retryResult, error: retryError } = await supabase
          .from('materials')
          .insert(sanitizedPayload)
          .select()
          .single();
        if (retryError) throw retryError;
        return toCamelCase(retryResult);
      }
      throw error;
    }
    return toCamelCase(result);
  },
  createBatch: async (dataArray: any[]) => {
    const allowedKeys = [
      'company_id',
      'code',
      'name',
      'english_name',
      'project_code',
      'project_name',
      'volume',
      'initial_stock',
      'current_stock',
      'total_import',
      'total_export',
      'unit',
      'unit_price',
      'status',
      'constr_status',
      'supplier',
      'specs',
      'category',
      'notes',
      'created_at',
    ];
    const cid = getCurrentCompanyId();
    const payloads = dataArray.map((data) => {
      const payload = toSnakeCase(data);
      if (!payload.company_id && cid) {
        payload.company_id = cid;
      }
      if (payload.id && String(payload.id).startsWith('mat-')) {
        delete payload.id;
      }
      const sanitized: any = {};
      for (const key of Object.keys(payload)) {
        if (allowedKeys.includes(key)) {
          sanitized[key] = payload[key];
        }
      }
      if (!sanitized.unit || String(sanitized.unit).trim() === '') {
        sanitized.unit = 'cái';
      }
      return sanitized;
    });

    const { data: result, error } = await supabase.from('materials').insert(payloads).select();
    if (error) {
      if (error.code === '23503' || String(error.message).includes('foreign key constraint')) {
        await supabase.from('projects').upsert(
          {
            name: 'Kho Tổng (Kho Công Ty)',
            code: 'COMPANY',
            status: 'active',
            location: 'Kho Công ty',
            client: 'Nội bộ',
          },
          { onConflict: 'code' }
        );
        const { data: retryResult, error: retryError } = await supabase
          .from('materials')
          .insert(payloads)
          .select();
        if (retryError) throw retryError;
        return mapArray(retryResult || []);
      }
      throw error;
    }
    return mapArray(result || []);
  },
  update: async (id: string, data: any) => {
    const payload = toSnakeCase(data);
    if (!payload.company_id) {
      payload.company_id = getCurrentCompanyId();
    }
    if (Object.keys(payload).length === 0) return { id };

    const allowedKeys = [
      'code',
      'name',
      'english_name',
      'project_code',
      'project_name',
      'volume',
      'initial_stock',
      'current_stock',
      'total_import',
      'total_export',
      'unit',
      'unit_price',
      'status',
      'constr_status',
      'supplier',
      'specs',
      'category',
      'notes',
      'created_at',
    ];
    const sanitizedPayload: any = {};
    for (const key of Object.keys(payload)) {
      if (allowedKeys.includes(key)) {
        sanitizedPayload[key] = payload[key];
      }
    }

    let query = supabase.from('materials').update(sanitizedPayload);
    if (UUID_RE.test(id)) {
      query = query.eq('id', id);
    } else {
      query = query.eq('code', id);
    }

    const { data: result, error } = await query.select();
    if (error) {
      if (error.code === 'PGRST116')
        throw new Error(
          'Dữ liệu không tồn tại trên máy chủ (có thể đã bị xóa bởi người khác). Vui lòng F5 tải lại trang.'
        );
      if (
        error.code === 'PGRST204' ||
        String(error.code).includes('400') ||
        String(error.message).includes('column')
      ) {
        delete sanitizedPayload.updated_at;
        delete sanitizedPayload.updated_by;
        let retryQuery = supabase.from('materials').update(sanitizedPayload);
        if (UUID_RE.test(id)) retryQuery = retryQuery.eq('id', id);
        else retryQuery = retryQuery.eq('code', id);
        const { data: retryResult, error: retryError } = await retryQuery.select();
        if (retryError) throw retryError;
        return toCamelCase(retryResult?.[0] || { id, ...data });
      }
      throw error;
    }
    return toCamelCase(result?.[0] || { id, ...data });
  },
  delete: async (id: string) => {
    const { error } = await supabase.from('materials').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },
};
