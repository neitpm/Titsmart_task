import { supabase } from '../lib/supabase';
import { v4 as uuidv4 } from 'uuid';
import { CheckInPoint, NotificationItem } from '../types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const cleanUuid = (value: unknown) => (typeof value === 'string' && UUID_RE.test(value) ? value : null);

// Ãnh xáº¡ CamelCase (cá»§a UI) sang snake_case (cá»§a Database)
const toSnakeCase = (obj: any) => {
  if (!obj || typeof obj !== 'object') return obj;
  const result: any = {};
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      if (key.startsWith('_') || key === 'subTasks' || key === 'children' || key === 'computedStt' || key === 'isSec' || key === 'depth' || key === 'projectId') continue;
      const snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      result[snakeKey] = obj[key];
    }
  }
  return result;
};

// Ãnh xáº¡ snake_case (cá»§a Database) sang camelCase (cá»§a UI)
const toCamelCase = (obj: any) => {
  if (!obj || typeof obj !== 'object') return obj;
  const result: any = {};
  for (const key in obj) {
    const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    result[camelKey] = obj[key];
  }
  return result;
};

const mapArray = (arr: any[]) => arr.map(toCamelCase);

export const api = {
  projects: {
    getAll: async () => {
      const { data, error } = await supabase.from('projects').select('*');
      if (error) throw error;
      const list = mapArray(data || []).map((p: any) => {
        const rawNotes = String(p.notes || '');
        const prioMatch = rawNotes.match(/\[PRIORITY:([^\]]*)\]/i);
        const priority = prioMatch ? prioMatch[1].trim() : (p.priority || 'normal');
        return { ...p, priority };
      });
      return list.sort((a: any, b: any) => {
        const getWeight = (pr?: string) => {
          const s = String(pr || '').toLowerCase().trim();
          if (s === 'urgent' || s === 'cấp 1' || s === 'cap 1' || s === '1') return 1;
          if (s === 'high' || s === 'cấp 2' || s === 'cap 2' || s === '2') return 2;
          if (s === 'low' || s === 'cấp 4' || s === 'cap 4' || s === '4') return 4;
          return 3;
        };
        const wA = getWeight(a.priority);
        const wB = getWeight(b.priority);
        if (wA !== wB) return wA - wB;
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });
    },
    getById: async (id: string) => {
      const { data, error } = await supabase.from('projects').select('*').eq('id', id).single();
      if (error) throw error;
      return toCamelCase(data);
    },
    create: async (data: any) => {
      const payload = toSnakeCase(data);
      delete payload.members;
      delete payload.member_ids;
      if (!payload.manager_id || typeof payload.manager_id !== 'string' || payload.manager_id.length < 36) {
         payload.manager_id = null;
      }
      
      const { data: result, error } = await supabase.from('projects').insert(payload).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    update: async (id: string, data: any) => {
      const payload = toSnakeCase(data);
      delete payload.members;
      delete payload.member_ids;
      if (!payload.manager_id || typeof payload.manager_id !== 'string' || payload.manager_id.length < 36) {
         payload.manager_id = null;
      }
      
      const { data: result, error } = await supabase.from('projects').update(payload).eq('id', id).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    delete: async (id: string) => {
      const { error } = await supabase.from('projects').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
  },
  tasks: {
    getAll: async (projectId?: string) => {
      let query = supabase.from('tasks').select('*');
      if (projectId) query = query.eq('project_code', projectId);
      const { data, error } = await query;
      if (error) throw error;
      return mapArray(data || []);
    },
    create: async (data: any) => {
      const payload = toSnakeCase(data);
      if (payload.parent_id === '') payload.parent_id = null;
      if (payload.assigned_engineer_id === '') payload.assigned_engineer_id = null;
      if (payload.assigner_id === '') payload.assigner_id = null;
      if (payload.reviewer_id === '') payload.reviewer_id = null;

      const { data: result, error } = await supabase.from('tasks').insert(payload).select().single();
      if (error) {
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          delete payload.is_section_header;
          delete payload.section_name;
          delete payload.project_name;
          delete payload.assigned_engineer_name;
          delete payload.assigner_name;
          const { data: retryResult, error: retryError } = await supabase.from('tasks').insert(payload).select().single();
          if (retryError) throw retryError;
          return toCamelCase({ ...data, ...retryResult });
        }
        throw error;
      }
      return toCamelCase(result);
    },
    createBatch: async (dataArray: any[]) => {
      const payloads = dataArray.map(data => {
        const payload = toSnakeCase(data);
        if (payload.parent_id === '') payload.parent_id = null;
        if (payload.assigned_engineer_id === '') payload.assigned_engineer_id = null;
        if (payload.assigner_id === '') payload.assigner_id = null;
        if (payload.reviewer_id === '') payload.reviewer_id = null;
        return payload;
      });

      const { data: result, error } = await supabase.from('tasks').insert(payloads).select();
      if (error) {
        console.warn('Fallback: saving tasks batch without new columns. Error was:', error);
        payloads.forEach(p => {
           delete p.is_section_header;
           delete p.section_name;
           delete p.project_name;
           delete p.assigned_engineer_name;
           delete p.assigner_name;
           delete p.reviewer_id;
           delete p.reviewer_name;
           delete p.assigner_id;
           delete p.due_date;
           delete p.priority;
           delete p.created_at;
           delete p.issue;
           delete p.issue_status;
        });
        const { data: retryResult, error: retryError } = await supabase.from('tasks').insert(payloads).select();
        if (retryError) throw retryError;
        return mapArray(retryResult || []).map((t: any, i: number) => ({
           ...dataArray[i],
           ...t
        }));
      }
      return mapArray(result || []);
    },
    update: async (id: string, data: any) => {
      const payload = toSnakeCase(data);
      if (payload.parent_id === '') payload.parent_id = null;
      if (payload.assigned_engineer_id === '') payload.assigned_engineer_id = null;
      if (payload.assigner_id === '') payload.assigner_id = null;
      if (payload.reviewer_id === '') payload.reviewer_id = null;

      const { data: result, error } = await supabase.from('tasks').update(payload).eq('id', id).select().single();
      if (error) {
        if (error.code === 'PGRST116') throw new Error('Dá»¯ liá»‡u khÃ´ng tá»“n táº¡i trÃªn mÃ¡y chá»§ (cÃ³ thá»ƒ Ä‘Ã£ bá»‹ xÃ³a bá»Ÿi ngÆ°á»i khÃ¡c). Vui lÃ²ng F5 táº£i láº¡i trang.');
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          delete payload.is_section_header;
          delete payload.section_name;
          delete payload.project_name;
          delete payload.assigned_engineer_name;
          delete payload.assigner_name;
          const { data: retryResult, error: retryError } = await supabase.from('tasks').update(payload).eq('id', id).select().single();
          if (retryError) {
             if (retryError.code === 'PGRST116') throw new Error('Dá»¯ liá»‡u khÃ´ng tá»“n táº¡i trÃªn mÃ¡y chá»§ (cÃ³ thá»ƒ Ä‘Ã£ bá»‹ xÃ³a bá»Ÿi ngÆ°á»i khÃ¡c). Vui lÃ²ng F5 táº£i láº¡i trang.');
             throw retryError;
          }
          return toCamelCase({ ...data, ...retryResult });
        }
        throw error;
      }
      return toCamelCase(result);
    },
    delete: async (id: string) => {
      const { error } = await supabase.from('tasks').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
  },
  materials: {
    getAll: async (projectId?: string) => {
      let query = supabase.from('materials').select('*');
      if (projectId) query = query.eq('project_code', projectId);
      const { data, error } = await query;
      if (error) throw error;
      return mapArray(data || []);
    },
    getTransactions: async () => {
      const { data, error } = await supabase.from('inventory_transactions').select('*');
      if (error) throw error;
      return mapArray(data || []);
    },
    createTransaction: async (data: any) => {
      const payload = toSnakeCase(data);
      if (!payload.id) payload.id = uuidv4();
      
      // Loáº¡i bá» cÃ¡c trÆ°á»ng khÃ´ng thuá»™c báº£ng inventory_transactions
      const allowedKeys = ['id', 'type', 'date', 'material_id', 'material_code', 'material_name', 'specs', 'category', 'unit', 'quantity', 'source_or_project', 'receiver_name', 'notes', 'created_at'];
      const sanitizedPayload: any = {};
      for (const key of Object.keys(payload)) {
        if (allowedKeys.includes(key)) {
          sanitizedPayload[key] = payload[key];
        }
      }

      const { data: result, error } = await supabase.from('inventory_transactions').insert(sanitizedPayload).select().single();
      if (error) throw error;
      
      // Update material stock
      if (data.materialId) {
        const { data: currentMat } = await supabase.from('materials').select('initial_stock, total_import, total_export').eq('id', data.materialId).single();
        if (currentMat) {
          const isImport = data.type === 'IMPORT';
          const qty = Number(data.quantity) || 0;
          const initialStock = Number(currentMat.initial_stock) || 0;
          const newImport = (Number(currentMat.total_import) || 0) + (isImport ? qty : 0);
          const newExport = (Number(currentMat.total_export) || 0) + (!isImport ? qty : 0);
          const currentStock = initialStock + newImport - newExport;
          
          await supabase.from('materials').update({
            total_import: newImport,
            total_export: newExport,
            current_stock: currentStock
          }).eq('id', data.materialId);
        }
      }
      
      return toCamelCase(result);
    },
    create: async (data: any) => {
      const payload = toSnakeCase(data);
      if (payload.id && String(payload.id).startsWith('mat-')) {
        delete payload.id;
      }
      const { data: result, error } = await supabase.from('materials').insert(payload).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    update: async (id: string, data: any) => {
      const payload = toSnakeCase(data);
      if (Object.keys(payload).length === 0) return { id };
      const { data: result, error } = await supabase.from('materials').update(payload).eq('id', id).select().single();
      if (error) {
        if (error.code === 'PGRST116') throw new Error('Dá»¯ liá»‡u khÃ´ng tá»“n táº¡i trÃªn mÃ¡y chá»§ (cÃ³ thá»ƒ Ä‘Ã£ bá»‹ xÃ³a bá»Ÿi ngÆ°á»i khÃ¡c). Vui lÃ²ng F5 táº£i láº¡i trang.');
        throw error;
      }
      return toCamelCase(result);
    },
    delete: async (id: string) => {
      const { error } = await supabase.from('materials').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
  },
  issues: {
    getAll: async (projectId?: string) => {
      let query = supabase.from('issues').select('*');
      if (projectId) query = query.eq('project_code', projectId);
      const { data, error } = await query;
      if (error) throw error;
      return mapArray(data || []);
    },
    create: async (data: any) => {
      const { data: result, error } = await supabase.from('issues').insert(toSnakeCase(data)).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    update: async (id: string, data: any) => {
      const { data: result, error } = await supabase.from('issues').update(toSnakeCase(data)).eq('id', id).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    delete: async (id: string) => {
      const { error } = await supabase.from('issues').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
  },
  engineers: {
    getAll: async () => {
      const { data, error } = await supabase.from('engineers').select('*');
      if (error) throw error;
      return mapArray(data || []);
    },
    create: async (data: any) => {
      const payload = toSnakeCase(data);
      const { data: result, error } = await supabase.from('engineers').insert(payload).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    update: async (id: string, data: any) => {
      const { data: result, error } = await supabase.from('engineers').update(toSnakeCase(data)).eq('id', id).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    delete: async (id: string) => {
      const { error } = await supabase.from('engineers').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
  },
  activityLogs: {
    getAll: async () => {
      const { data, error } = await supabase.from('activity_logs').select('*').order('timestamp', { ascending: false });
      if (error) throw error;
      return mapArray(data || []);
    },
    create: async (data: any) => {
      const payload = toSnakeCase(data);
      const { data: result, error } = await supabase.from('activity_logs').insert(payload).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
  },

  accounting: {
    getMaterialPlans: async () => {
      const { data, error } = await supabase.from('material_plans').select('*');
      if (error) throw error;
      return data.map(toCamelCase);
    },
    createMaterialPlan: async (data: any) => {
      const payload = toSnakeCase(data);
      const { data: result, error } = await supabase.from('material_plans').insert(payload).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    createMaterialPlanBatch: async (dataArray: any[]) => {
      const payloads = dataArray.map(toSnakeCase);
      const { data: result, error } = await supabase.from('material_plans').insert(payloads).select();
      if (error) throw error;
      return mapArray(result || []);
    },
    updateMaterialPlan: async (id: string, data: any) => {
      const payload = toSnakeCase(data);
      if (Object.keys(payload).length === 0) return { id };
      const { data: result, error } = await supabase.from('material_plans').update(payload).eq('id', id).select().single();
      if (error) {
        if (error.code === 'PGRST116') throw new Error('Dá»¯ liá»‡u khÃ´ng tá»“n táº¡i trÃªn mÃ¡y chá»§ (cÃ³ thá»ƒ Ä‘Ã£ bá»‹ xÃ³a bá»Ÿi ngÆ°á»i khÃ¡c). Vui lÃ²ng F5 táº£i láº¡i trang.');
        throw error;
      }
      return toCamelCase(result);
    },
    deleteMaterialPlan: async (id: string) => {
      const { error } = await supabase.from('material_plans').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },

    getPurchasings: async () => {
      const { data, error } = await supabase.from('purchasing_plans').select('*');
      if (error) throw error;
      return data.map(toCamelCase);
    },
    createPurchasing: async (data: any) => {
      const payload = toSnakeCase(data);
      const { data: result, error } = await supabase.from('purchasing_plans').insert(payload).select().single();
      if (error) {
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          console.warn('Fallback: saving without parent_id because columns are missing in DB');
          delete payload.parent_id;
          delete payload.material_plan_id;
          const { data: retryResult, error: retryError } = await supabase.from('purchasing_plans').insert(payload).select().single();
          if (retryError) throw retryError;
          return toCamelCase({ ...retryResult, parent_id: data.parentId, material_plan_id: data.materialPlanId });
        }
        throw error;
      }
      return toCamelCase(result);
    },
    createPurchasingBatch: async (dataArray: any[]) => {
      const payloads = dataArray.map(toSnakeCase);
      const { data: result, error } = await supabase.from('purchasing_plans').insert(payloads).select();
      if (error) {
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          console.warn('Fallback: saving batch without parent_id because columns are missing in DB');
          payloads.forEach(p => {
             delete p.parent_id;
             delete p.material_plan_id;
          });
          const { data: retryResult, error: retryError } = await supabase.from('purchasing_plans').insert(payloads).select();
          if (retryError) throw retryError;
          return retryResult.map((r: any, i: number) => toCamelCase({ ...r, parent_id: dataArray[i].parentId, material_plan_id: dataArray[i].materialPlanId }));
        }
        throw error;
      }
      return mapArray(result || []);
    },
    updatePurchasing: async (id: string, data: any) => {
      const payload = toSnakeCase(data);
      if (Object.keys(payload).length === 0) return { id };
      const { data: result, error } = await supabase.from('purchasing_plans').update(payload).eq('id', id).select().single();
      if (error) {
        if (error.code === 'PGRST116') throw new Error('Dá»¯ liá»‡u khÃ´ng tá»“n táº¡i trÃªn mÃ¡y chá»§ (cÃ³ thá»ƒ Ä‘Ã£ bá»‹ xÃ³a bá»Ÿi ngÆ°á»i khÃ¡c). Vui lÃ²ng F5 táº£i láº¡i trang.');
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          delete payload.parent_id;
          delete payload.material_plan_id;
          const { data: retryResult, error: retryError } = await supabase.from('purchasing_plans').update(payload).eq('id', id).select().single();
          if (retryError) {
            if (retryError.code === 'PGRST116') throw new Error('Dá»¯ liá»‡u khÃ´ng tá»“n táº¡i trÃªn mÃ¡y chá»§ (cÃ³ thá»ƒ Ä‘Ã£ bá»‹ xÃ³a bá»Ÿi ngÆ°á»i khÃ¡c). Vui lÃ²ng F5 táº£i láº¡i trang.');
            throw retryError;
          }
          return toCamelCase({ ...retryResult, parent_id: data.parentId, material_plan_id: data.materialPlanId });
        }
        throw error;
      }
      return toCamelCase(result);
    },
    deletePurchasing: async (id: string) => {
      const { error } = await supabase.from('purchasing_plans').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },

    getExpenses: async (projectCode?: string) => {
      const queryCols = 'id,date,content,amount,category,payment_method,requester,status,notes,project_code,created_at,stt,description,unit,quantity,unit_price,tax_amount,total_amount,income_amount,balance_fund,invoice_url,spender_name,updated_by,updated_at';
      let query = supabase.from('expenses').select(queryCols);
      if (projectCode) {
        query = query.eq('project_code', projectCode);
      } else {
        query = query.order('created_at', { ascending: false }).limit(2000);
      }
      const { data, error } = await query;
      if (error) {
        console.warn('[Accounting] Primary query for expenses failed, trying fallback:', error.message || error);
        const fbCols = 'id,date,content,amount,category,payment_method,requester,status,notes,project_code,created_at,stt,description,unit,quantity,unit_price,tax_amount,total_amount,income_amount,balance_fund';
        let fbQuery = supabase.from('expenses').select(fbCols);
        if (projectCode) fbQuery = fbQuery.eq('project_code', projectCode);
        const { data: fbData, error: fbErr } = await fbQuery.limit(2000);
        if (!fbErr && Array.isArray(fbData)) return fbData.map(toCamelCase);
        return [];
      }
      return (data || []).map(toCamelCase);
    },
    createExpense: async (data: any) => {
      const payload = toSnakeCase(data);
      const { data: result, error } = await supabase.from('expenses').insert(payload).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    updateExpense: async (id: string, data: any) => {
      const { data: result, error } = await supabase.from('expenses').update(toSnakeCase(data)).eq('id', id).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    deleteExpense: async (id: string) => {
      const { error } = await supabase.from('expenses').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },

    getLaborPayrolls: async () => {
      const { data, error } = await supabase.from('labor_payrolls').select('*');
      if (error) throw error;
      return data.map(toCamelCase);
    },
    createLaborPayroll: async (data: any) => {
      const payload = toSnakeCase(data);
      const { data: result, error } = await supabase.from('labor_payrolls').insert(payload).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    updateLaborPayroll: async (id: string, data: any) => {
      const { data: result, error } = await supabase.from('labor_payrolls').update(toSnakeCase(data)).eq('id', id).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    deleteLaborPayroll: async (id: string) => {
      const { error } = await supabase.from('labor_payrolls').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },

    getDocumentTracks: async () => {
      const { data, error } = await supabase.from('document_tracks').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return data.map(toCamelCase);
    },
    createDocumentTrack: async (data: any) => {
      const payload = toSnakeCase(data);
      if (!payload.receive_date) payload.receive_date = null;
      if (!payload.send_date) payload.send_date = new Date().toISOString().split('T')[0];
      
      let currentPayload = { ...payload };
      for (let attempt = 0; attempt < 12; attempt++) {
        const { data: result, error } = await supabase.from('document_tracks').insert(currentPayload).select().single();
        if (!error) return toCamelCase(result);
        
        const missingMatch = (error.message || '').match(/Could not find the '([^']+)' column/i);
        if (missingMatch && missingMatch[1] && currentPayload[missingMatch[1]] !== undefined) {
          delete currentPayload[missingMatch[1]];
          continue;
        }
        if (error.code === '23503' || String(error.message).includes('foreign key constraint')) {
          if (currentPayload.project_id !== undefined) delete currentPayload.project_id;
          else if (currentPayload.project_code !== undefined) delete currentPayload.project_code;
          continue;
        }
        throw error;
      }
      const { data: result, error } = await supabase.from('document_tracks').insert(currentPayload).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    updateDocumentTrack: async (id: string, data: any) => {
      const payload = toSnakeCase(data);
      if (payload.receive_date === '') payload.receive_date = null;
      
      let currentPayload = { ...payload };
      for (let attempt = 0; attempt < 12; attempt++) {
        const { data: result, error } = await supabase.from('document_tracks').update(currentPayload).eq('id', id).select().single();
        if (!error) return toCamelCase(result);
        
        const missingMatch = (error.message || '').match(/Could not find the '([^']+)' column/i);
        if (missingMatch && missingMatch[1] && currentPayload[missingMatch[1]] !== undefined) {
          delete currentPayload[missingMatch[1]];
          continue;
        }
        if (error.code === '23503' || String(error.message).includes('foreign key constraint')) {
          if (currentPayload.project_id !== undefined) delete currentPayload.project_id;
          else if (currentPayload.project_code !== undefined) delete currentPayload.project_code;
          continue;
        }
        throw error;
      }
      const { data: result, error } = await supabase.from('document_tracks').update(currentPayload).eq('id', id).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    deleteDocumentTrack: async (id: string) => {
      const { error } = await supabase.from('document_tracks').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
  },
  fieldLogs: {
    getAll: async () => {
      const { data, error } = await supabase.from('field_logs').select('*');
      if (error) throw error;
      return data.map((d: any) => ({
        id: d.id,
        projectCode: d.project_code,
        note: d.notes,
        images: d.photos || [],
        timestamp: d.created_at,
        taskId: d.task_id,
      }));
    },
    create: async (data: any) => {
      const payload = {
        project_code: data.projectCode,
        notes: data.note,
        photos: data.images,
        task_id: data.taskId || null,
      };
      const { data: result, error } = await supabase.from('field_logs').insert(payload).select().single();
      if (error) throw error;
      return {
        id: result.id,
        projectCode: result.project_code,
        note: result.notes,
        images: result.photos || [],
        timestamp: result.created_at,
        taskId: result.task_id,
      };
    },
    delete: async (id: string) => {
      const { data } = await supabase.from('field_logs').select('photos').eq('id', id).single();
      if (data && data.photos && data.photos.length > 0) {
        const paths = data.photos.map((url: any) => typeof url === 'string' ? url.split('titsmart-images/')[1] : null).filter(Boolean);
        if (paths.length > 0) await supabase.storage.from('titsmart-images').remove(paths);
      }
      const { error } = await supabase.from('field_logs').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
    update: async (id: string, data: any) => {
      const payload: any = {};
      if (data.note !== undefined) payload.notes = data.note;
      if (data.taskId !== undefined) payload.task_id = data.taskId || null;
      if (data.images || data.existingImages) {
        payload.photos = [...(data.existingImages || []), ...(data.images || [])];
        const { data: oldData } = await supabase.from('field_logs').select('photos').eq('id', id).single();
        if (oldData && oldData.photos) {
           const removed = oldData.photos.filter((url: any) => !payload.photos.includes(url));
           if (removed.length > 0) {
              const paths = removed.map((url: any) => typeof url === 'string' ? url.split('titsmart-images/')[1] : null).filter(Boolean);
              if (paths.length > 0) await supabase.storage.from('titsmart-images').remove(paths);
           }
        }
      }
      const { data: result, error } = await supabase.from('field_logs').update(payload).eq('id', id).select().single();
      if (error) throw error;
      return {
        id: result.id,
        projectCode: result.project_code,
        note: result.notes,
        images: result.photos || [],
        timestamp: result.created_at,
      };
    },
  },
  notifications: {
    create: async (data: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>) => {
      const payload = {
        title: data.title,
        message: data.message,
        type: data.type,
        icon: data.icon,
        read: false,
        timestamp: new Date().toISOString()
      };
      const { data: result, error } = await supabase.from('notifications').insert(payload).select().single();
      if (error) throw error;
      return toCamelCase(result);
    },
    getAll: async () => {
      const { data, error } = await supabase.from('notifications').select('*').order('timestamp', { ascending: false }).limit(50);
      if (error) throw error;
      return mapArray(data || []);
    },
    markRead: async (id: string) => {
      const { error } = await supabase.from('notifications').update({ read: true }).eq('id', id);
      if (error) throw error;
      return { success: true };
    },
    clear: async () => {
      const { error } = await supabase.from('notifications').delete().neq('id', '0');
      if (error) throw error;
      return { success: true };
    }
  },
  attendance: {
    getAll: async () => {
      const { data, error } = await supabase.from('activity_logs').select('*').eq('icon', 'ATTENDANCE_SESSION').order('timestamp', { ascending: false });
      if (error) throw error;
      return (data || []).map(row => {
        try {
          const payload = JSON.parse(row.action);
          return { id: row.id, ...payload };
        } catch { return null; }
      }).filter(Boolean);
    },
    getByUser: async (userId: string) => {
      const { data, error } = await supabase.from('activity_logs').select('*').eq('icon', 'ATTENDANCE_SESSION').order('timestamp', { ascending: false });
      if (error) throw error;
      return (data || []).map(row => {
        try {
          const payload = JSON.parse(row.action);
          if (payload.userId !== userId) return null;
          return { id: row.id, ...payload };
        } catch { return null; }
      }).filter(Boolean);
    },
    getToday: async (userId: string) => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const { data, error } = await supabase.from('activity_logs').select('*').eq('icon', 'ATTENDANCE_SESSION').gte('timestamp', today.toISOString()).order('timestamp', { ascending: false });
      if (error) throw error;
      return (data || []).map(row => {
        try {
          const payload = JSON.parse(row.action);
          if (payload.userId !== userId) return null;
          return { id: row.id, ...payload };
        } catch { return null; }
      }).filter(Boolean);
    },
    /** Vị trí chính của dự án + các trạm đang hoạt động */
    getCheckInPoints: async (projectId: string): Promise<CheckInPoint[]> => {
      const [projRes, stationRes] = await Promise.all([
        supabase.from('projects').select('*').eq('id', projectId).single(),
        supabase.from('project_stations').select('id, name, lat, lng, radius_m')
          .eq('project_id', projectId).eq('is_active', true).order('created_at', { ascending: true }),
      ]);
      if (projRes.error) throw projRes.error;
      if (stationRes.error) throw stationRes.error;

      const points: CheckInPoint[] = (stationRes.data || []).map(s => ({
        stationId: s.id, name: s.name, lat: s.lat, lng: s.lng, radiusM: s.radius_m,
      }));

      // Tọa độ chính: thẻ [GEO:lat,lng,radius] trong notes, sau đó tới cột latitude/longitude
      const proj = projRes.data;
      const geo = (String(proj.notes || '').match(/\[GEO:([^\]]+)\]/i) || [])[1];
      const [lat, lng, radius] = geo
        ? geo.split(',').map((v: string) => parseFloat(v))
        : [proj.latitude, proj.longitude, proj.radius_meters].map(v => (v === null || v === undefined ? NaN : Number(v)));
      const hasCenter = Number.isFinite(lat) && Number.isFinite(lng);
      if (hasCenter || points.length === 0) {
        points.unshift({
          stationId: '',
          name: 'Vị trí chính của dự án',
          lat: hasCenter ? lat : undefined,
          lng: hasCenter ? lng : undefined,
          radiusM: radius > 0 ? radius : 500,
        });
      }
      return points;
    },
    checkIn: async (input: {
      userId: string; userName: string; projectId?: string; projectName?: string; checkInImage?: string; notes?: string;
      stationId?: string; stationName?: string; workLocationType?: 'office' | 'field' | 'remote';
      checkInLat?: number; checkInLng?: number; checkInAccuracyMeters?: number;
      checkInDistanceMeters?: number; checkInWithinRadius?: boolean;
    }) => {
      // Ưu tiên hr-payroll-service để server tự tính khoảng cách và kiểm tra bán kính
      const { data: edgeData, error: edgeError } = await supabase.functions.invoke('hr-payroll-service/attendance/check-in', {
        body: { ...input, mode: 'check_in' },
      });
      if (!edgeError && edgeData?.data) return edgeData.data as any;
      // Chỉ ghi DB trực tiếp khi service chưa deploy / mất kết nối; lỗi nghiệp vụ phải báo cho người dùng
      const status: number = edgeError?.context?.status ?? 0;
      if (![0, 404, 502, 503].includes(status)) {
        const body = await edgeError?.context?.json?.().catch(() => null);
        throw new Error(body?.error || 'Không thể chấm công. Vui lòng thử lại.');
      }

      const payloadData = {
        userId: input.userId,
        userName: input.userName,
        projectId: input.projectId || null,
        projectName: input.projectName || null,
        stationId: input.stationId || null,
        stationName: input.stationName || null,
        checkInTime: new Date().toISOString(),
        checkOutTime: null,
        checkInImage: input.checkInImage || null,
        checkOutImage: null,
        notes: input.notes || null,
        workLocationType: input.workLocationType || 'field',
        checkInLat: input.checkInLat ?? null,
        checkInLng: input.checkInLng ?? null,
        checkInAccuracyMeters: input.checkInAccuracyMeters ?? null,
        checkInDistanceMeters: input.checkInDistanceMeters ?? null,
        checkInWithinRadius: input.checkInWithinRadius ?? null,
        matchedBy: input.checkInDistanceMeters === undefined ? null : input.stationId ? 'station' : 'center',
      };
      const payload = {
        user: input.userName,
        project: input.projectName || '',
        icon: 'ATTENDANCE_SESSION',
        action: JSON.stringify(payloadData),
        timestamp: payloadData.checkInTime,
      };
      const { data, error } = await supabase.from('activity_logs').insert(payload).select().single();
      if (error) throw error;
      return { id: data.id, ...payloadData } as any;
    },
    checkOut: async (id: string, input: { checkOutImage?: string; notes?: string }) => {
      const { data: row, error: fetchErr } = await supabase.from('activity_logs').select('action').eq('id', id).single();
      if (fetchErr) throw fetchErr;
      const payloadData = JSON.parse(row.action);
      payloadData.checkOutTime = new Date().toISOString();
      if (input.checkOutImage) payloadData.checkOutImage = input.checkOutImage;
      if (input.notes) payloadData.notes = payloadData.notes ? payloadData.notes + ' | ' + input.notes : input.notes;
      
      const { data, error } = await supabase.from('activity_logs').update({ action: JSON.stringify(payloadData) }).eq('id', id).select().single();
      if (error) throw error;
      return { id: data.id, ...payloadData } as any;
    },
    delete: async (id: string) => {
      const { error } = await supabase.from('activity_logs').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    }
  },

  leaves: {
    getAll: async () => {
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .eq('icon', 'LEAVE_REQUEST')
        .order('timestamp', { ascending: false });
      if (error) throw error;
      return (data || []).map(row => {
        try {
          const payload = JSON.parse(row.action);
          return { id: row.id, ...payload };
        } catch { return null; }
      }).filter(Boolean);
    },
    getByUser: async (userId: string) => {
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .eq('icon', 'LEAVE_REQUEST')
        .order('timestamp', { ascending: false });
      if (error) throw error;
      return (data || []).map(row => {
        try {
          const payload = JSON.parse(row.action);
          if (payload.userId !== userId) return null;
          return { id: row.id, ...payload };
        } catch { return null; }
      }).filter(Boolean);
    },
    create: async (input: { userId: string; userName: string; leaveType: string; startDate: string; endDate: string; totalDays: number; reason: string }) => {
      const payloadData = {
        userId: input.userId,
        userName: input.userName,
        leaveType: input.leaveType,
        startDate: input.startDate,
        endDate: input.endDate,
        totalDays: input.totalDays,
        reason: input.reason,
        status: 'PENDING',
        createdAt: new Date().toISOString(),
      };
      const payload = {
        user: input.userName,
        project: 'Tài khoản',
        icon: 'LEAVE_REQUEST',
        action: JSON.stringify(payloadData),
        timestamp: payloadData.createdAt,
      };
      const { data, error } = await supabase.from('activity_logs').insert(payload).select().single();
      if (error) throw error;
      return { id: data.id, ...payloadData } as any;
    },
    review: async (id: string, reviewData: { status: 'APPROVED' | 'REJECTED'; reviewerId: string; reviewerName: string; reviewNote?: string }) => {
      const { data: row, error: fetchErr } = await supabase.from('activity_logs').select('action').eq('id', id).single();
      if (fetchErr) throw fetchErr;
      const payloadData = JSON.parse(row.action);
      payloadData.status = reviewData.status;
      payloadData.reviewerId = reviewData.reviewerId;
      payloadData.reviewerName = reviewData.reviewerName;
      if (reviewData.reviewNote) payloadData.reviewNote = reviewData.reviewNote;

      const { data, error } = await supabase.from('activity_logs').update({ action: JSON.stringify(payloadData) }).eq('id', id).select().single();
      if (error) throw error;
      return { id: data.id, ...payloadData } as any;
    },
    delete: async (id: string) => {
      const { error } = await supabase.from('activity_logs').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    }
  },

  directMessages: {
    getAll: async () => {
      const { data, error } = await supabase
        .from('direct_messages')
        .select('*')
        .order('created_at', { ascending: true });
      if (error) {
        console.error('Failed to fetch direct messages:', error);
        return [];
      }
      return mapArray(data || []);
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
    }) => {
      const payload = toSnakeCase(messageData);
      const { data, error } = await supabase
        .from('direct_messages')
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      return toCamelCase(data);
    },
    markAsRead: async (messageId: string, userId: string) => {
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
    }
  }
};
