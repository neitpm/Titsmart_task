import { supabase, isCloudSupabase } from '../../lib/supabase';
import { deleteStorageFiles, parseInvoiceUrls } from '../../utils/fileUploadHelper';

export { deleteStorageFiles, parseInvoiceUrls };

/**
 * Trích xuất mọi link Storage titsmart-images từ một đối tượng/chuỗi bất kỳ để dọn dẹp Storage
 */
export const extractStorageUrlsFromRaw = (raw?: any): string[] => {
  if (!raw) return [];
  const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
  const regex = /https?:\/\/[^\s"'\\]+titsmart-images\/[^\s"'\\]+/g;
  const matches = str.match(regex);
  if (!matches) return [];
  const results: string[] = [];
  for (const m of matches) {
    const clean = m.replace(/[",)\]]+$/, '');
    if (!results.includes(clean)) results.push(clean);
  }
  return results;
};

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const cleanCodeString = (str: string) => {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
};

export const generateMaterialCode = (name: string, suffix?: string) => {
  const normalized = cleanCodeString(name);
  return `TSM-${normalized}${suffix ? `-${suffix}` : ''}`.substring(0, 100);
};

export const cleanUuid = (value: unknown) =>
  typeof value === 'string' && UUID_RE.test(value) ? value : null;

export const getCurrentAuditPayload = () => {
  if (isCloudSupabase) {
    try {
      const raw = localStorage.getItem('titsmart_auth_session');
      const user = raw ? JSON.parse(raw) : null;
      return {
        updated_by: user?.name || user?.username || 'Hệ thống',
        updated_at: new Date().toISOString(),
      };
    } catch {
      return {
        updated_by: 'Hệ thống',
        updated_at: new Date().toISOString(),
      };
    }
  }
  try {
    const raw = localStorage.getItem('titsmart_auth_session');
    const user = raw ? JSON.parse(raw) : null;
    return {
      updated_by: user?.name || user?.username || 'Hệ thống',
      updated_at: new Date().toISOString(),
      company_id: user?.companyId || user?.company_id || '00000000-0000-0000-0000-000000000001',
    };
  } catch {
    return {
      updated_by: 'Hệ thống',
      updated_at: new Date().toISOString(),
      company_id: '00000000-0000-0000-0000-000000000001',
    };
  }
};

export const getCurrentCompanyId = (): string => {
  try {
    const raw = localStorage.getItem('titsmart_auth_session');
    const user = raw ? JSON.parse(raw) : null;
    return user?.companyId || user?.company_id || '00000000-0000-0000-0000-000000000001';
  } catch {
    return '00000000-0000-0000-0000-000000000001';
  }
};

const missingColsByTable = new Map<string, Set<string>>();

export const stripKnownMissingCols = (table: string, payload: Record<string, any>) => {
  const known = missingColsByTable.get(table);
  if (known) {
    known.forEach((col) => {
      delete payload[col];
    });
  }
  if (!getCurrentCompanyId()) {
    delete payload.company_id;
  }
};

export const recordMissingCol = (table: string, error: any): string | null => {
  const match = (error?.message || '').match(/Could not find the '([^']+)' column/i);
  if (!match?.[1]) return null;
  const col = match[1];
  let set = missingColsByTable.get(table);
  if (!set) {
    set = new Set<string>();
    missingColsByTable.set(table, set);
  }
  set.add(col);
  return col;
};

let isHandlingAuthExpired = false;
export const handleSessionExpired = async (
  reason = 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.'
) => {
  if (isHandlingAuthExpired) return;
  isHandlingAuthExpired = true;

  try {
    const raw =
      localStorage.getItem('titsmart_auth_session') || localStorage.getItem('titsmart_user_session');
    if (!raw && window.location.pathname === '/login') {
      isHandlingAuthExpired = false;
      return;
    }

    const { useAuthStore } = await import('../authStore');
    await useAuthStore.getState().logout();

    try {
      sessionStorage.setItem('titsmart_login_notice', reason);
    } catch (_) {}

    if (window.location.pathname !== '/login') {
      window.location.href = `/login?reason=session_expired`;
    }
  } catch (err) {
    console.warn('[handleSessionExpired] Error while logging out expired session:', err);
    if (window.location.pathname !== '/login') {
      window.location.href = `/login`;
    }
  } finally {
    setTimeout(() => {
      isHandlingAuthExpired = false;
    }, 2000);
  }
};

export const ensureAuthSession = async (): Promise<boolean> => {
  try {
    const { data: sessionRes, error: sessionErr } = await supabase.auth.getSession();
    if (sessionRes?.session?.user && !sessionErr) {
      return true;
    }

    const raw =
      localStorage.getItem('titsmart_auth_session') || localStorage.getItem('titsmart_user_session');
    if (raw) {
      console.warn(
        '[ensureAuthSession] Không lấy được session từ Supabase, giữ nguyên phiên cục bộ.'
      );
      return false;
    }

    return false;
  } catch (err) {
    console.warn('[ensureAuthSession] Exception during auth check:', err);
    return false;
  }
};

// Ánh xạ CamelCase (của UI) sang snake_case (của Database)
export const toSnakeCase = (obj: any) => {
  if (!obj || typeof obj !== 'object') return obj;
  const result: any = {};
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      if (
        key.startsWith('_') ||
        key === 'subTasks' ||
        key === 'children' ||
        key === 'computedStt' ||
        key === 'isSec' ||
        key === 'depth' ||
        key === 'projectId' ||
        key === 'isLabor' ||
        key === 'is_labor' ||
        key === 'autoBalance' ||
        key === 'auto_balance' ||
        key === 'auto_balance_fund' ||
        key === 'balance_fund' ||
        key === 'autobalance' ||
        key === 'balanceFund'
      )
        continue;
      const snakeKey = key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
      let val = obj[key];

      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed === '') {
          if (
            snakeKey.endsWith('_date') ||
            snakeKey.endsWith('_at') ||
            snakeKey.endsWith('_time') ||
            snakeKey === 'date' ||
            snakeKey === 'time' ||
            snakeKey === 'timestamp'
          ) {
            val = null;
          }
        } else if (snakeKey === 'date' || snakeKey.endsWith('_date')) {
          if (trimmed.includes('T')) {
            val = trimmed.split('T')[0];
          } else if (trimmed.includes('/')) {
            const parts = trimmed.split('/');
            if (parts.length === 3) {
              const d = parts[0].padStart(2, '0');
              const m = parts[1].padStart(2, '0');
              const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
              val = `${y}-${m}-${d}`;
            }
          }
        } else if (
          snakeKey === 'quantity' ||
          snakeKey === 'unit_price' ||
          snakeKey === 'tax_amount' ||
          snakeKey === 'total_amount' ||
          snakeKey === 'income_amount' ||
          snakeKey === 'balance_fund' ||
          snakeKey === 'amount' ||
          snakeKey === 'volume' ||
          snakeKey === 'volume_contract' ||
          snakeKey === 'volume_order' ||
          snakeKey === 'vat_rate' ||
          snakeKey === 'vat_amount' ||
          snakeKey === 'prepay_percent' ||
          snakeKey === 'prepay_amount' ||
          snakeKey === 'remaining_amount'
        ) {
          if (trimmed === '') {
            val = 0;
          } else {
            const num = Number(trimmed);
            val = isNaN(num) ? 0 : num;
          }
        }
      }

      if (
        snakeKey.endsWith('_id') ||
        snakeKey === 'parent_id' ||
        snakeKey === 'manager_id' ||
        snakeKey === 'assigner_id' ||
        snakeKey === 'reviewer_id' ||
        snakeKey === 'assigned_engineer_id' ||
        snakeKey === 'material_plan_id'
      ) {
        if (val && typeof val === 'string' && !UUID_RE.test(val)) {
          val = null;
        } else if (!val) {
          val = null;
        }
      } else if (snakeKey === 'id') {
        if (val && typeof val === 'string' && !UUID_RE.test(val)) {
          continue;
        }
      }

      result[snakeKey] = val;
    }
  }
  const audit = getCurrentAuditPayload();
  if (result.updated_by === undefined && obj.updatedBy !== undefined)
    result.updated_by = obj.updatedBy || audit.updated_by;
  if (result.updated_at === undefined && obj.updatedAt !== undefined)
    result.updated_at = obj.updatedAt || audit.updated_at;
  if (obj.updatedBy === undefined && obj.updatedAt === undefined) {
    result.updated_by = audit.updated_by;
    result.updated_at = audit.updated_at;
  }
  return result;
};

// Ánh xạ snake_case (của Database) sang camelCase (của UI)
export const toCamelCase = (obj: any) => {
  if (!obj || typeof obj !== 'object') return obj;
  const result: any = {};
  for (const key in obj) {
    const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    result[camelKey] = obj[key];
  }
  return result;
};

export const mapArray = (arr: any[]) => arr.map(toCamelCase);

export const fetchAllRows = async (
  table: string,
  selectCols: string = '*',
  filter?: { column: string; value: any }
): Promise<any[]> => {
  let allRows: any[] = [];
  let from = 0;
  const pageSize = 1000;
  const knownMissing = missingColsByTable.get(table);
  let useCompanyFilter = Boolean(getCurrentCompanyId()) && !knownMissing?.has('company_id');
  const companyId = getCurrentCompanyId();

  while (true) {
    let query = supabase
      .from(table)
      .select(selectCols)
      .range(from, from + pageSize - 1);
    if (filter) {
      query = query.eq(filter.column, filter.value);
    }
    if (useCompanyFilter && companyId) {
      query = query.eq('company_id', companyId);
    }
    let { data, error } = await query;
    if (
      error &&
      useCompanyFilter &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        String(error.message || '').toLowerCase().includes('company_id'))
    ) {
      let set = missingColsByTable.get(table);
      if (!set) {
        set = new Set<string>();
        missingColsByTable.set(table, set);
      }
      set.add('company_id');
      useCompanyFilter = false;
      let retryQuery = supabase
        .from(table)
        .select(selectCols)
        .range(from, from + pageSize - 1);
      if (filter) {
        retryQuery = retryQuery.eq(filter.column, filter.value);
      }
      const retryRes = await retryQuery;
      data = retryRes.data;
      error = retryRes.error;
    }
    if (error) throw error;
    if (!data || data.length === 0) break;
    allRows = allRows.concat(data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
};
