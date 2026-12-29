import { supabase, isCloudSupabase } from '../lib/supabase';
import { v4 as uuidv4 } from 'uuid';
import { NotificationItem, getProjectPriorityWeight, AttendanceConfig, DEFAULT_ATTENDANCE_CONFIG, MonthlyPayrollItem } from '../types';
import { deleteStorageFiles, parseInvoiceUrls } from '../utils/fileUploadHelper';

/**
 * Trích xuất mọi link Storage titsmart-images từ một đối tượng/chuỗi bất kỳ để dọn dẹp Storage
 */
const extractStorageUrlsFromRaw = (raw?: any): string[] => {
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const cleanCodeString = (str: string) => {
  if (!str) return '';
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
};

const generateMaterialCode = (name: string, suffix?: string) => {
  const normalized = cleanCodeString(name);
  return `TSM-${normalized}${suffix ? `-${suffix}` : ''}`.substring(0, 100);
};

const cleanUuid = (value: unknown) => (typeof value === 'string' && UUID_RE.test(value) ? value : null);

const getCurrentAuditPayload = () => {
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

const stripKnownMissingCols = (table: string, payload: Record<string, any>) => {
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

const recordMissingCol = (table: string, error: any): string | null => {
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

/**
 * Đảm bảo Supabase Auth Session luôn hợp lệ.
 * Nếu phiên làm việc Supabase Auth bị hết hạn hoặc không còn hiệu lực,
 * hệ thống sẽ tự động đăng xuất người dùng và chuyển về trang đăng nhập để đăng nhập lại.
 */
let isHandlingAuthExpired = false;
export const handleSessionExpired = async (reason = 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.') => {
  if (isHandlingAuthExpired) return;
  isHandlingAuthExpired = true;

  try {
    const raw = localStorage.getItem('titsmart_auth_session') || localStorage.getItem('titsmart_user_session');
    if (!raw && window.location.pathname === '/login') {
      isHandlingAuthExpired = false;
      return;
    }

    // Xóa session & sign out Supabase
    const { useAuthStore } = await import('./authStore');
    await useAuthStore.getState().logout();
    
    // Lưu thông báo hiển thị tại trang Login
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

    // Nếu không còn session hợp lệ (hết hạn hoặc token refresh thất bại)
    // Thực hiện đăng xuất người dùng ra màn hình đăng nhập
    const raw = localStorage.getItem('titsmart_auth_session') || localStorage.getItem('titsmart_user_session');
    if (raw) {
      console.warn('[ensureAuthSession] Không lấy được session từ Supabase, giữ nguyên phiên cục bộ.');
      return false;
    }

    return false;
  } catch (err) {
    console.warn('[ensureAuthSession] Exception during auth check:', err);
    return false;
  }
};

// Ánh xạ CamelCase (của UI) sang snake_case (của Database)
const toSnakeCase = (obj: any) => {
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
      ) continue;
      const snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      let val = obj[key];

      // Convert empty string for date / time fields to null (tránh lỗi PostgreSQL 22007: invalid input syntax for type date: "")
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

      // UUID sanitization (tránh lỗi 22P02: invalid input syntax for type uuid)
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
          continue; // bỏ qua id không hợp lệ để Postgres tự sinh UUID
        }
      }

      result[snakeKey] = val;
    }
  }
  const audit = getCurrentAuditPayload();
  if (result.updated_by === undefined && obj.updatedBy !== undefined) result.updated_by = obj.updatedBy || audit.updated_by;
  if (result.updated_at === undefined && obj.updatedAt !== undefined) result.updated_at = obj.updatedAt || audit.updated_at;
  // If explicitly updated in local action but not passed, populate if field was present in obj or if obj is mutation
  if (obj.updatedBy === undefined && obj.updatedAt === undefined) {
    result.updated_by = audit.updated_by;
    result.updated_at = audit.updated_at;
  }
  return result;
};

// Ánh xạ snake_case (của Database) sang camelCase (của UI)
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

// Supabase REST API mặc định giới hạn tối đa 1000 bản ghi mỗi request.
// Hàm fetchAllRows dùng range pagination để tải đầy đủ tất cả các bản ghi khi dữ liệu vượt quá 1000.
// Hỗ trợ multi-tenant: tự động lọc theo company_id trên cả Cloud Supabase lẫn Local.
const fetchAllRows = async (table: string, selectCols: string = '*', filter?: { column: string; value: any }): Promise<any[]> => {
  let allRows: any[] = [];
  let from = 0;
  const pageSize = 1000;
  const knownMissing = missingColsByTable.get(table);
  let useCompanyFilter = Boolean(getCurrentCompanyId()) && !knownMissing?.has('company_id');
  const companyId = getCurrentCompanyId();

  while (true) {
    let query = supabase.from(table).select(selectCols).range(from, from + pageSize - 1);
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
      (error.code === '42703' || error.code === 'PGRST204' || String(error.message || '').toLowerCase().includes('company_id'))
    ) {
      let set = missingColsByTable.get(table);
      if (!set) {
        set = new Set<string>();
        missingColsByTable.set(table, set);
      }
      set.add('company_id');
      useCompanyFilter = false;
      let retryQuery = supabase.from(table).select(selectCols).range(from, from + pageSize - 1);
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

// Index of the notifications insert shape that last worked (1 = meta in message chuẩn 100% không sinh lỗi 400)
let notifInsertStartIdx = 1;

// Unpack link/sender metadata that was appended to `message` when the DB table lacks those columns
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
      senderName: n.senderName || meta.n || undefined
    };
  } catch {
    return { ...n, message: n.message.replace(m[0], '') };
  }
};

let cachedDocTracksSchemaType: 'modern' | 'prisma' | 'legacy' | null = null;

const encodeProjectMetadata = (
  notes: string | undefined,
  memberIds?: string[],
  category?: string,
  priority?: string,
  latitude?: number,
  longitude?: number,
  radiusMeters?: number
): string => {
  const raw = String(notes || '');
  const existingPrio = (raw.match(/\[PRIORITY:([^\]]*)\]/i) || [])[1];
  const finalPrio = priority !== undefined ? priority : existingPrio;

  const existingCat = (raw.match(/\[CATEGORY:([^\]]*)\]/i) || [])[1];
  const finalCat = category !== undefined ? category : existingCat;

  const existingMems = (raw.match(/\[MEMBERS:([^\]]+)\]/i) || [])[1];
  const finalMems = memberIds !== undefined ? memberIds : (existingMems ? existingMems.split(',') : []);

  const existingGeo = (raw.match(/\[GEO:([^\]]+)\]/i) || [])[1];
  let finalGeo = existingGeo;
  if (latitude !== undefined && longitude !== undefined && !isNaN(latitude) && !isNaN(longitude)) {
    finalGeo = `${latitude},${longitude},${radiusMeters || 500}`;
  }

  let cleanNotes = raw
    .replace(/\[MEMBERS:[^\]]+\]/gi, '')
    .replace(/\[CATEGORY:[^\]]*\]/gi, '')
    .replace(/\[PRIORITY:[^\]]*\]/gi, '')
    .replace(/\[GEO:[^\]]+\]/gi, '')
    .trim();

  const tags: string[] = [];
  if (finalPrio && finalPrio.trim()) {
    tags.push(`[PRIORITY:${finalPrio.trim()}]`);
  }
  if (finalCat && finalCat.trim()) {
    tags.push(`[CATEGORY:${finalCat.trim()}]`);
  }
  if (finalMems && finalMems.length > 0) {
    tags.push(`[MEMBERS:${finalMems.join(',')}]`);
  }
  if (finalGeo && finalGeo.trim()) {
    tags.push(`[GEO:${finalGeo.trim()}]`);
  }
  if (tags.length === 0) return cleanNotes;
  const tagString = tags.join(' ');
  return cleanNotes ? `${cleanNotes} ${tagString}` : tagString;
};

const parseProjectMetadata = (proj: any) => {
  if (!proj) return proj;
  const rawNotes = String(proj.notes || '');
  let members = Array.isArray(proj.members) ? proj.members : (Array.isArray(proj.memberIds) ? proj.memberIds : []);
  let category = proj.category || '';
  let priority = proj.priority || '';
  let latitude = proj.latitude !== undefined && proj.latitude !== null ? Number(proj.latitude) : undefined;
  let longitude = proj.longitude !== undefined && proj.longitude !== null ? Number(proj.longitude) : undefined;
  let radiusMeters = proj.radiusMeters !== undefined && proj.radiusMeters !== null ? Number(proj.radiusMeters) : undefined;
  let cleanNotes = rawNotes;

  const prioMatch = rawNotes.match(/\[PRIORITY:([^\]]*)\]/i);
  if (prioMatch) {
    priority = prioMatch[1].trim();
    cleanNotes = cleanNotes.replace(/\[PRIORITY:[^\]]*\]/gi, '').trim();
  }

  const catMatch = rawNotes.match(/\[CATEGORY:([^\]]*)\]/i);
  if (catMatch) {
    category = catMatch[1].trim();
    cleanNotes = cleanNotes.replace(/\[CATEGORY:[^\]]*\]/gi, '').trim();
  }

  const match = rawNotes.match(/\[MEMBERS:([^\]]+)\]/i);
  if (match) {
    const ids = match[1].split(',').map((s: string) => s.trim()).filter(Boolean);
    if (ids.length > 0) {
      members = Array.from(new Set([...members, ...ids]));
    }
    cleanNotes = cleanNotes.replace(/\[MEMBERS:[^\]]+\]/gi, '').trim();
  }

  const geoMatch = rawNotes.match(/\[GEO:([^\]]+)\]/i);
  if (geoMatch) {
    const parts = geoMatch[1].split(',').map((s: string) => s.trim());
    const lat = parseFloat(parts[0]);
    const lng = parseFloat(parts[1]);
    const rad = parseFloat(parts[2]);
    if (!isNaN(lat)) latitude = lat;
    if (!isNaN(lng)) longitude = lng;
    if (!isNaN(rad)) radiusMeters = rad;
    cleanNotes = cleanNotes.replace(/\[GEO:[^\]]+\]/gi, '').trim();
  }

  // Chỉ fallback category sang cleanNotes nếu dự án không có tag [CATEGORY:...] và cleanNotes không phải là hạng mục thuần túy
  return {
    ...proj,
    latitude,
    longitude,
    radiusMeters: radiusMeters || (latitude !== undefined && longitude !== undefined ? 500 : undefined),
    priority: priority || 'normal',
    category: category || undefined,
    notes: cleanNotes,
    members,
    memberIds: members
  };
};

export const api = {
  projects: {
    getAll: async () => {
      try {
        const companyId = getCurrentCompanyId();
        let query = supabase.from('projects').select('*');
        if (companyId) {
          query = query.eq('company_id', companyId);
        }
        const { data, error } = await query;
        if (error) throw error;
        const list = mapArray(data || []).map(parseProjectMetadata);
        return list.sort((a: any, b: any) => {
          // Luôn ưu tiên theo cấp bậc ưu tiên (Cấp 1 > Cấp 2 > Cấp 3 > Cấp 4) lên trước
          const prioWeightA = getProjectPriorityWeight(a.priority);
          const prioWeightB = getProjectPriorityWeight(b.priority);
          if (prioWeightA !== prioWeightB) {
            return prioWeightA - prioWeightB;
          }
          const timeA = new Date(a.createdAt || a.created_at || a.startDate || 0).getTime();
          const timeB = new Date(b.createdAt || b.created_at || b.startDate || 0).getTime();
          return timeB - timeA;
        });
      } catch (err) {
        console.warn('[Projects] Error fetching projects:', err);
        return [];
      }
    },
    getById: async (id: string) => {
      const { data, error } = await supabase.from('projects').select('*').eq('id', id).single();
      if (error) throw error;
      return parseProjectMetadata(toCamelCase(data));
    },
    create: async (data: any) => {
      const memberIds = Array.isArray(data.members) ? data.members : (Array.isArray(data.memberIds) ? data.memberIds : []);
      const category = data.category || '';
      const priority = data.priority || 'normal';
      const latitude = data.latitude !== undefined && !isNaN(data.latitude) ? Number(data.latitude) : undefined;
      const longitude = data.longitude !== undefined && !isNaN(data.longitude) ? Number(data.longitude) : undefined;
      const radiusMeters = data.radiusMeters !== undefined && !isNaN(data.radiusMeters) ? Number(data.radiusMeters) : 500;
      const payload = toSnakeCase(data);
      const localCompanyId = getCurrentCompanyId();
      if (!payload.company_id && localCompanyId) {
        payload.company_id = localCompanyId;
      }
      delete payload.members;
      delete payload.member_ids;
      delete payload.category;
      delete payload.priority;
      delete payload.latitude;
      delete payload.longitude;
      delete payload.radius_meters;
      payload.notes = encodeProjectMetadata(payload.notes, memberIds, category, priority, latitude, longitude, radiusMeters);
      if (!payload.manager_id || typeof payload.manager_id !== 'string' || payload.manager_id.length < 36) {
         payload.manager_id = null;
      }

      let result: any = null;
      let attemptPayload = { ...payload };
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data: res, error } = await supabase.from('projects').insert(attemptPayload).select().single();
        if (!error) {
          result = res;
          break;
        }
        const msg = String(error.message || '');
        const isMissingCol = error.code === 'PGRST204' || String(error.code).includes('400') || msg.includes('column');
        if (!isMissingCol || attempt === 4) {
          throw error;
        }
        const colMatch = msg.match(/Could not find the '([^']+)' column/i);
        if (colMatch && colMatch[1] && colMatch[1] in attemptPayload) {
          delete attemptPayload[colMatch[1]];
        } else {
          delete attemptPayload.company_id;
          delete attemptPayload.updated_by;
          delete attemptPayload.updated_at;
          delete attemptPayload.diagram_url;
        }
      }

      return parseProjectMetadata(toCamelCase(result));
    },
    update: async (id: string, data: any) => {
      const memberIds = Array.isArray(data.members) ? data.members : (Array.isArray(data.memberIds) ? data.memberIds : undefined);
      const category = data.category !== undefined ? data.category : undefined;
      const priority = data.priority !== undefined ? data.priority : undefined;
      const latitude = data.latitude !== undefined && !isNaN(data.latitude) ? Number(data.latitude) : undefined;
      const longitude = data.longitude !== undefined && !isNaN(data.longitude) ? Number(data.longitude) : undefined;
      const radiusMeters = data.radiusMeters !== undefined && !isNaN(data.radiusMeters) ? Number(data.radiusMeters) : undefined;
      const payload = toSnakeCase(data);
      const localCompanyId = getCurrentCompanyId();
      if (!payload.company_id && localCompanyId) {
        payload.company_id = localCompanyId;
      }
      delete payload.members;
      delete payload.member_ids;
      delete payload.category;
      delete payload.priority;
      delete payload.latitude;
      delete payload.longitude;
      delete payload.radius_meters;
      const hasMetadataFields =
        memberIds !== undefined ||
        category !== undefined ||
        priority !== undefined ||
        latitude !== undefined ||
        longitude !== undefined ||
        radiusMeters !== undefined;

      if (hasMetadataFields || data.notes !== undefined) {
        const incomingNotes = payload.notes !== undefined ? String(payload.notes) : undefined;
        const missingMetaTags = incomingNotes === undefined || !/\[(PRIORITY|CATEGORY|MEMBERS|GEO):/i.test(incomingNotes);
        let baseNotes = incomingNotes ?? '';

        if (missingMetaTags) {
          const { data: existingProj } = await supabase
            .from('projects')
            .select('notes')
            .eq('id', id)
            .maybeSingle();
          const existingRaw = String(existingProj?.notes || '');
          if (incomingNotes === undefined) {
            baseNotes = existingRaw;
          } else {
            const existingTags = existingRaw.match(/\[(PRIORITY|CATEGORY|MEMBERS|GEO):[^\]]*\]/gi) || [];
            const cleanIncoming = incomingNotes
              .replace(/\[MEMBERS:[^\]]+\]/gi, '')
              .replace(/\[CATEGORY:[^\]]*\]/gi, '')
              .replace(/\[PRIORITY:[^\]]*\]/gi, '')
              .replace(/\[GEO:[^\]]+\]/gi, '')
              .trim();
            baseNotes = existingTags.length > 0
              ? (cleanIncoming ? `${cleanIncoming} ${existingTags.join(' ')}` : existingTags.join(' '))
              : cleanIncoming;
          }
        }

        payload.notes = encodeProjectMetadata(baseNotes, memberIds, category, priority, latitude, longitude, radiusMeters);
      }

      if ('managerId' in data || 'manager_id' in data) {
        if (!payload.manager_id || typeof payload.manager_id !== 'string' || payload.manager_id.length < 36) {
          payload.manager_id = null;
        }
      } else {
        delete payload.manager_id;
      }

      let attemptPayload = { ...payload };
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data: result, error } = await supabase.from('projects').update(attemptPayload).eq('id', id).select().single();
        if (!error) {
          return parseProjectMetadata(toCamelCase(result));
        }
        const msg = String(error.message || '');
        const isMissingCol = error.code === 'PGRST204' || String(error.code).includes('400') || msg.includes('column');
        if (!isMissingCol || attempt === 4) {
          throw error;
        }
        const colMatch = msg.match(/Could not find the '([^']+)' column/i);
        if (colMatch && colMatch[1] && colMatch[1] in attemptPayload) {
          delete attemptPayload[colMatch[1]];
        } else {
          delete attemptPayload.company_id;
          delete attemptPayload.updated_by;
          delete attemptPayload.updated_at;
          delete attemptPayload.diagram_url;
        }
      }
      throw new Error('Không thể cập nhật dự án sau nhiều lần thử.');
    },
    delete: async (id: string, projectCode?: string, projectName?: string) => {
      // 1. Fetch project info if code or id is missing
      let targetId = id;
      let targetCode = projectCode || '';
      let targetName = projectName || '';

      if (UUID_RE.test(id)) {
        try {
          const { data: p } = await supabase.from('projects').select('id, code, name').eq('id', id).maybeSingle();
          if (p) {
            targetCode = targetCode || p.code || '';
            targetName = targetName || p.name || '';
          }
        } catch {}
      } else if (id.startsWith('derived-')) {
        targetCode = targetCode || id.replace('derived-', '');
      } else if (!targetCode) {
        targetCode = id;
      }

      // 2. Cascade delete linked items in all related tables
      const codes = [targetCode, id].filter(Boolean);

      // Dọn dẹp Storage liên quan đến dự án (ảnh nhật trình, hóa đơn chi phí, hồ sơ, sơ đồ)
      try {
        const fileUrlsToPurge: string[] = [];
        for (const code of codes) {
          const [expRes, flRes, dtRes, taskRes] = await Promise.allSettled([
            supabase.from('expenses').select('invoice_url').eq('project_code', code),
            supabase.from('field_logs').select('photos').eq('project_code', code),
            supabase.from('document_tracks').select('file_urls').eq('project_code', code),
            supabase.from('tasks').select('notes').eq('project_code', code),
          ]);
          if (expRes.status === 'fulfilled' && expRes.value.data) {
            fileUrlsToPurge.push(...extractStorageUrlsFromRaw(expRes.value.data));
          }
          if (flRes.status === 'fulfilled' && flRes.value.data) {
            fileUrlsToPurge.push(...extractStorageUrlsFromRaw(flRes.value.data));
          }
          if (dtRes.status === 'fulfilled' && dtRes.value.data) {
            fileUrlsToPurge.push(...extractStorageUrlsFromRaw(dtRes.value.data));
          }
          if (taskRes.status === 'fulfilled' && taskRes.value.data) {
            fileUrlsToPurge.push(...extractStorageUrlsFromRaw(taskRes.value.data));
          }
        }
        if (fileUrlsToPurge.length > 0) {
          await deleteStorageFiles(fileUrlsToPurge);
        }
      } catch (stErr) {
        console.warn('[Storage] Cảnh báo lỗi dọn dẹp Storage khi xóa dự án:', stErr);
      }

      const deletePromises: PromiseLike<any>[] = [];

      codes.forEach((code) => {
        deletePromises.push(Promise.resolve(supabase.from('tasks').delete().eq('project_code', code)));
        // Bảo vệ kho tổng COMPANY: Tuyệt đối không xóa vật tư kho tổng khi xóa dự án
        if (code !== 'COMPANY') {
          deletePromises.push(Promise.resolve(supabase.from('materials').delete().eq('project_code', code)));
        }
        deletePromises.push(Promise.resolve(supabase.from('material_plans').delete().eq('project_code', code)));
        deletePromises.push(Promise.resolve(supabase.from('purchasing_plans').delete().eq('project_code', code)));
        deletePromises.push(Promise.resolve(supabase.from('expenses').delete().eq('project_code', code)));
        deletePromises.push(Promise.resolve(supabase.from('labor_payrolls').delete().eq('project_code', code)));
        deletePromises.push(Promise.resolve(supabase.from('field_logs').delete().eq('project_code', code)));
        deletePromises.push(Promise.resolve(supabase.from('document_tracks').delete().eq('project_code', code)));
        deletePromises.push(Promise.resolve(supabase.from('issues').delete().eq('project_code', code)));
      });

      if (UUID_RE.test(targetId)) {
        deletePromises.push(Promise.resolve(supabase.from('project_members').delete().eq('project_id', targetId)));
        deletePromises.push(Promise.resolve(supabase.from('activity_logs').delete().eq('project_id', targetId)));
      }
      const sourceOrProjects = Array.from(new Set([...codes, targetName].filter(Boolean)));
      sourceOrProjects.forEach((sop: string) => {
        deletePromises.push(Promise.resolve(supabase.from('inventory_transactions').delete().eq('source_or_project', sop)));
      });

      await Promise.allSettled(deletePromises as any);

      // 3. Delete from projects table
      if (UUID_RE.test(targetId)) {
        await supabase.from('projects').delete().eq('id', targetId);
      }
      if (targetCode) {
        await supabase.from('projects').delete().eq('code', targetCode);
      }

      return { success: true };
    },
  },
  tasks: {
    getAll: async (projectId?: string) => {
      try {
        const data = await fetchAllRows('tasks', '*', projectId ? { column: 'project_code', value: projectId } : undefined);
        return mapArray(data || []).map((t: any) => {
          const notesStr = (t.notes && typeof t.notes === 'string') ? t.notes : '';

          // Parse assignees from notes tag [ASSIGNED_USERS:id1,id2:::name1,name2]
          if (notesStr) {
            const assignedMatch = notesStr.match(/\[ASSIGNED_USERS:([^\]]+)\]/i);
            if (assignedMatch) {
              const rawAssigned = assignedMatch[1];
              const parts = rawAssigned.split(':::');
              const aIds = parts[0] || '';
              const aNames = parts[1] || '';
              if (aIds || aNames) {
                t.assignedEngineerName = aNames + (aIds ? '|' + aIds : '');
                if (!t.assignedEngineerId && aIds) {
                  t.assignedEngineerId = aIds.split(',')[0].trim();
                }
              }
            }

            // Parse followers from notes tag [FOLLOWERS:id1,id2:::name1,name2] or sourceRow
            const match = notesStr.match(/\[FOLLOWERS:([^\]]+)\]/i);
            if (match) {
              const raw = match[1];
              let idPart = '';
              let namePart = '';
              if (raw.includes(':::')) {
                const parts = raw.split(':::');
                idPart = parts[0] || '';
                namePart = parts[1] || '';
              } else if (raw.includes('|||')) {
                const parts = raw.split('|||');
                idPart = parts[0] || '';
                namePart = parts[1] || '';
              } else if (raw.includes('|')) {
                const parts = raw.split('|');
                idPart = parts[0] || '';
                namePart = parts[1] || '';
              } else {
                idPart = raw;
              }
              const ids = idPart.split(',').map((s: string) => s.replace(/^[:|]+|[:|]+$/g, '').trim()).filter(Boolean);
              const names = namePart.split(',').map((s: string) => s.replace(/^[:|]+|[:|]+$/g, '').trim()).filter(Boolean);
              if (ids.length > 0 && (!t.followerIds || t.followerIds.length === 0)) {
                t.followerIds = ids;
              }
              if (names.length > 0 && (!t.followerNames || t.followerNames.length === 0)) {
                t.followerNames = names;
              }
            }

            // Parse assigner from notes tag [ASSIGNER:id:::name]
            const assignerMatch = notesStr.match(/\[ASSIGNER:([^\]]+)\]/i);
            if (assignerMatch) {
              const rawAssigner = assignerMatch[1];
              const parts = rawAssigner.split(':::');
              if (!t.assignerId && parts[0]) t.assignerId = parts[0];
              if (!t.assignerName && parts[1]) t.assignerName = parts[1];
            }

            // Parse start date from notes tag [START_DATE:YYYY-MM-DD]
            const startDateMatch = notesStr.match(/\[START_DATE:([^\]]+)\]/i);
            if (startDateMatch && !t.startDate) {
              t.startDate = startDateMatch[1].trim();
            }

            // Parse due date from notes tag [DUE_DATE:YYYY-MM-DD]
            const dueDateMatch = notesStr.match(/\[DUE_DATE:([^\]]+)\]/i);
            if (dueDateMatch && !t.dueDate) {
              t.dueDate = dueDateMatch[1].trim();
            }
          }
          if (t.sourceRow && typeof t.sourceRow === 'object') {
            if (t.sourceRow.followerIds && (!t.followerIds || t.followerIds.length === 0)) {
              t.followerIds = t.sourceRow.followerIds;
            }
            if (t.sourceRow.followerNames && (!t.followerNames || t.followerNames.length === 0)) {
              t.followerNames = t.sourceRow.followerNames;
            }
            if (t.sourceRow.assignerId && !t.assignerId) {
              t.assignerId = t.sourceRow.assignerId;
            }
            if (t.sourceRow.assignerName && !t.assignerName) {
              t.assignerName = t.sourceRow.assignerName;
            }
          }
          return t;
        });
      } catch (err) {
        console.warn('[Tasks] Error fetching tasks:', err);
        return [];
      }
    },
    create: async (data: any) => {
      const payload = toSnakeCase(data);
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      if (payload.parent_id === '') payload.parent_id = null;
      if (payload.assigned_engineer_id === '') payload.assigned_engineer_id = null;
      if (payload.assigner_id === '') payload.assigner_id = null;
      if (payload.reviewer_id === '') payload.reviewer_id = null;

      // Encode multiple assigned engineers safely in notes
      if (data.assignedEngineerName && String(data.assignedEngineerName).includes('|')) {
        const parts = String(data.assignedEngineerName).split('|');
        const names = parts[0] || '';
        const ids = parts[1] || data.assignedEngineerId || '';
        const assignedTag = `[ASSIGNED_USERS:${ids}:::${names}]`;
        if (!payload.notes || !payload.notes.includes('[ASSIGNED_USERS:')) {
          payload.notes = (payload.notes ? payload.notes + '\n' : '') + assignedTag;
        }
      }

      // Encode followers safely in notes
      if (data.followerIds && Array.isArray(data.followerIds) && data.followerIds.length > 0) {
        const followerTag = `[FOLLOWERS:${data.followerIds.join(',')}:::${(data.followerNames || []).join(',')}]`;
        if (!payload.notes || !payload.notes.includes('[FOLLOWERS:')) {
          payload.notes = (payload.notes ? payload.notes + '\n' : '') + followerTag;
        }
      }

      // Encode assigner safely in notes
      if (data.assignerId || data.assignerName) {
        const assignerTag = `[ASSIGNER:${data.assignerId || ''}:::${data.assignerName || ''}]`;
        if (!payload.notes || !payload.notes.includes('[ASSIGNER:')) {
          payload.notes = (payload.notes ? payload.notes + '\n' : '') + assignerTag;
        }
      }

      // Encode start date safely in notes
      if (data.startDate) {
        const startTag = `[START_DATE:${String(data.startDate).slice(0, 10)}]`;
        if (!payload.notes || !payload.notes.includes('[START_DATE:')) {
          payload.notes = (payload.notes ? payload.notes + '\n' : '') + startTag;
        }
      }

      // Encode due date safely in notes
      if (data.dueDate) {
        const dueTag = `[DUE_DATE:${String(data.dueDate).slice(0, 10)}]`;
        if (!payload.notes || !payload.notes.includes('[DUE_DATE:')) {
          payload.notes = (payload.notes ? payload.notes + '\n' : '') + dueTag;
        }
      }

      // Whitelist — chỉ giữ lại các cột thực sự có trong DB (tránh 400 Bad Request khi insert)
      const TASK_DB_COLUMNS = new Set([
        'id','stt','code','name','project_code','project_name','volume','unit','progress','status',
        'purchase_status','constr_status','issue','issue_status',
        'is_done','parent_id','notes','assigner_id','assigned_engineer_id','assigned_engineer_name',
        'reviewer_id','due_date','priority','is_section_header','section_name',
        'created_at','updated_by','updated_at','company_id',
      ]);
      if (!payload.company_id && getCurrentCompanyId()) {
        payload.company_id = getCurrentCompanyId();
      }
      for (const key of Object.keys(payload)) {
        if (!TASK_DB_COLUMNS.has(key)) {
          delete payload[key];
        }
      }
      stripKnownMissingCols('tasks', payload);

      let lastError: any = null;
      for (let attempt = 0; attempt < 7; attempt++) {
        const { data: result, error } = await supabase.from('tasks').insert(payload).select().single();
        if (!error && result) {
          const resCamel = toCamelCase({ ...data, ...result });
          if (data.followerIds && (!resCamel.followerIds || resCamel.followerIds.length === 0)) {
            resCamel.followerIds = data.followerIds;
          }
          if (data.followerNames && (!resCamel.followerNames || resCamel.followerNames.length === 0)) {
            resCamel.followerNames = data.followerNames;
          }
          if (data.startDate && !resCamel.startDate) {
            resCamel.startDate = data.startDate;
          }
          if (!resCamel.startDate && resCamel.notes) {
            const sm = resCamel.notes.match(/\[START_DATE:([^\]]+)\]/i);
            if (sm) resCamel.startDate = sm[1].trim();
          }
          if (data.dueDate && !resCamel.dueDate) {
            resCamel.dueDate = data.dueDate;
          }
          if (!resCamel.dueDate && resCamel.notes) {
            const dm = resCamel.notes.match(/\[DUE_DATE:([^\]]+)\]/i);
            if (dm) resCamel.dueDate = dm[1].trim();
          }
          return resCamel;
        }
        lastError = error;
        if (error) {
          // Handle foreign key constraint if project_code (e.g. 'COMPANY' / 'OFFICE') is missing in projects table
          if (error.code === '23503' || String(error.message).includes('foreign key constraint') || String(error.message).includes('tasks_project_code_fkey')) {
            const projCode = payload.project_code || 'COMPANY';
            try {
              await supabase.from('projects').insert({
                code: projCode,
                name: projCode === 'COMPANY' ? 'Nội bộ Công ty / Văn phòng' : projCode,
                status: 'active',
                location: 'Văn phòng Công ty',
                client: 'Nội bộ'
              });
              const { data: retryRes, error: retryErr } = await supabase.from('tasks').insert(payload).select().single();
              if (!retryErr && retryRes) {
                const resCamel = toCamelCase({ ...data, ...retryRes });
                if (data.followerIds && (!resCamel.followerIds || resCamel.followerIds.length === 0)) resCamel.followerIds = data.followerIds;
                if (data.followerNames && (!resCamel.followerNames || resCamel.followerNames.length === 0)) resCamel.followerNames = data.followerNames;
                return resCamel;
              }
            } catch {
              // Ignore insert project error and try nulling project_code as fallback
            }
          }

          const missingCol = recordMissingCol('tasks', error);
          if (missingCol) {
            delete payload[missingCol];
            continue;
          }
          if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
            if (attempt === 0) {
              delete payload.is_section_header;
              delete payload.section_name;
              delete payload.project_name;
              delete payload.assigned_engineer_name;
              delete payload.assigner_name;
              delete payload.reviewer_name;
              delete payload.updated_by;
              delete payload.updated_at;
              continue;
            }
          }
          break;
        }
      }
      throw lastError;
    },
    createBatch: async (dataArray: any[]) => {
      const payloads = dataArray.map(data => {
        const payload = toSnakeCase(data);
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
        if (payload.parent_id === '') payload.parent_id = null;
        if (payload.assigned_engineer_id === '') payload.assigned_engineer_id = null;
        if (payload.assigner_id === '') payload.assigner_id = null;
        if (payload.reviewer_id === '') payload.reviewer_id = null;
        if (data.assignedEngineerName && String(data.assignedEngineerName).includes('|')) {
          const parts = String(data.assignedEngineerName).split('|');
          const names = parts[0] || '';
          const ids = parts[1] || data.assignedEngineerId || '';
          const assignedTag = `[ASSIGNED_USERS:${ids}:::${names}]`;
          if (!payload.notes || !payload.notes.includes('[ASSIGNED_USERS:')) {
            payload.notes = (payload.notes ? payload.notes + '\n' : '') + assignedTag;
          }
        }
        if (data.followerIds && Array.isArray(data.followerIds) && data.followerIds.length > 0) {
          const followerTag = `[FOLLOWERS:${data.followerIds.join(',')}:::${(data.followerNames || []).join(',')}]`;
          if (!payload.notes || !payload.notes.includes('[FOLLOWERS:')) {
            payload.notes = (payload.notes ? payload.notes + '\n' : '') + followerTag;
          }
        }
        if (data.assignerId || data.assignerName) {
          const assignerTag = `[ASSIGNER:${data.assignerId || ''}:::${data.assignerName || ''}]`;
          if (!payload.notes || !payload.notes.includes('[ASSIGNER:')) {
            payload.notes = (payload.notes ? payload.notes + '\n' : '') + assignerTag;
          }
        }
        delete payload.source_row;
        delete payload.follower_ids;
        delete payload.follower_names;
        delete payload.category;
        if (!payload.company_id && getCurrentCompanyId()) {
          payload.company_id = getCurrentCompanyId();
        }
        return payload;
      });

      const { data: result, error } = await supabase.from('tasks').insert(payloads).select();
      if (error) {
        console.warn('Fallback: saving tasks batch without optional columns. Error was:', error);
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
           delete p.updated_by;
           delete p.updated_at;
           delete p.issue;
           delete p.issue_status;
           delete p.source_row;
           delete p.follower_ids;
           delete p.follower_names;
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
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      if (payload.parent_id === '') payload.parent_id = null;
      if (payload.assigned_engineer_id === '') payload.assigned_engineer_id = null;
      if (payload.assigner_id === '') payload.assigner_id = null;
      if (payload.reviewer_id === '') payload.reviewer_id = null;

      const modifiesNoteTags =
        data.assignedEngineerName !== undefined ||
        data.assignedEngineerId !== undefined ||
        (data.followerIds && Array.isArray(data.followerIds)) ||
        data.assignerId !== undefined ||
        data.assignerName !== undefined ||
        data.startDate !== undefined ||
        data.dueDate !== undefined;

      if (data.notes === undefined && modifiesNoteTags) {
        try {
          const { data: existingRow } = await supabase.from('tasks').select('notes').eq('id', id).maybeSingle();
          if (existingRow && typeof existingRow.notes === 'string') {
            payload.notes = existingRow.notes;
          }
        } catch {
          // Ignore and keep payload.notes as-is
        }
      }

      if (data.assignedEngineerName !== undefined || data.assignedEngineerId !== undefined) {
        let existingNotes = payload.notes || '';
        existingNotes = existingNotes.replace(/\[ASSIGNED_USERS:[^\]]*\]/g, '').trim();
        const engNameStr = String(data.assignedEngineerName || '');
        if (engNameStr.includes('|')) {
          const parts = engNameStr.split('|');
          const names = parts[0] || '';
          const ids = parts[1] || data.assignedEngineerId || '';
          if (ids || names) {
            const assignedTag = `[ASSIGNED_USERS:${ids}:::${names}]`;
            payload.notes = (existingNotes ? existingNotes + '\n' : '') + assignedTag;
          } else {
            payload.notes = existingNotes;
          }
        } else if (data.assignedEngineerId) {
          // Giao đơn 1 người
          if (engNameStr) {
            const assignedTag = `[ASSIGNED_USERS:${data.assignedEngineerId}:::${engNameStr}]`;
            payload.notes = (existingNotes ? existingNotes + '\n' : '') + assignedTag;
          } else {
            payload.notes = existingNotes;
          }
        } else {
          // Bỏ giao việc
          payload.notes = existingNotes;
        }
      }

      if (data.followerIds && Array.isArray(data.followerIds)) {
        const followerTag = `[FOLLOWERS:${data.followerIds.join(',')}:::${(data.followerNames || []).join(',')}]`;
        let existingNotes = payload.notes || '';
        existingNotes = existingNotes.replace(/\[FOLLOWERS:[^\]]*\]/g, '').trim();
        if (data.followerIds.length > 0) {
          payload.notes = (existingNotes ? existingNotes + '\n' : '') + followerTag;
        } else {
          payload.notes = existingNotes;
        }
      }

      if (data.assignerId !== undefined || data.assignerName !== undefined) {
        const aId = data.assignerId || '';
        const aName = data.assignerName || '';
        let existingNotes = payload.notes || '';
        existingNotes = existingNotes.replace(/\[ASSIGNER:[^\]]*\]/g, '').trim();
        if (aId || aName) {
          const assignerTag = `[ASSIGNER:${aId}:::${aName}]`;
          payload.notes = (existingNotes ? existingNotes + '\n' : '') + assignerTag;
        } else {
          payload.notes = existingNotes;
        }
      }

      if (data.startDate !== undefined) {
        let existingNotes = payload.notes || '';
        existingNotes = existingNotes.replace(/\[START_DATE:[^\]]*\]/g, '').trim();
        if (data.startDate) {
          const startTag = `[START_DATE:${String(data.startDate).slice(0, 10)}]`;
          payload.notes = (existingNotes ? existingNotes + '\n' : '') + startTag;
        } else {
          payload.notes = existingNotes;
        }
      }

      if (data.dueDate !== undefined) {
        let existingNotes = payload.notes || '';
        existingNotes = existingNotes.replace(/\[DUE_DATE:[^\]]*\]/g, '').trim();
        if (data.dueDate) {
          const dueTag = `[DUE_DATE:${String(data.dueDate).slice(0, 10)}]`;
          payload.notes = (existingNotes ? existingNotes + '\n' : '') + dueTag;
        } else {
          payload.notes = existingNotes;
        }
      }

      // Whitelist — chỉ giữ lại các cột thực sự có trong DB (tránh 400 Bad Request)
      const TASK_DB_COLUMNS = new Set([
        'id','stt','code','name','project_code','project_name','volume','unit','progress','status',
        'purchase_status','constr_status','issue','issue_status',
        'is_done','parent_id','notes','assigner_id','assigned_engineer_id','assigned_engineer_name',
        'reviewer_id','due_date','priority','is_section_header','section_name',
        'created_at','updated_by','updated_at','company_id',
      ]);
      if (!payload.company_id && getCurrentCompanyId()) {
        payload.company_id = getCurrentCompanyId();
      }
      for (const key of Object.keys(payload)) {
        if (!TASK_DB_COLUMNS.has(key)) {
          delete payload[key];
        }
      }
      stripKnownMissingCols('tasks', payload);

      let lastError: any = null;
      for (let attempt = 0; attempt < 7; attempt++) {
        const { data: result, error } = await supabase.from('tasks').update(payload).eq('id', id).select().single();
        if (!error && result) {
          const audit = getCurrentAuditPayload();
          const resCamel = toCamelCase({ updated_by: audit.updated_by, updated_at: audit.updated_at, ...data, ...result });
          if (data.followerIds && (!resCamel.followerIds || resCamel.followerIds.length === 0)) {
            resCamel.followerIds = data.followerIds;
          }
          if (data.followerNames && (!resCamel.followerNames || resCamel.followerNames.length === 0)) {
            resCamel.followerNames = data.followerNames;
          }
          if (data.startDate && !resCamel.startDate) {
            resCamel.startDate = data.startDate;
          }
          if (!resCamel.startDate && resCamel.notes) {
            const sm = resCamel.notes.match(/\[START_DATE:([^\]]+)\]/i);
            if (sm) resCamel.startDate = sm[1].trim();
          }
          if (data.dueDate && !resCamel.dueDate) {
            resCamel.dueDate = data.dueDate;
          }
          if (!resCamel.dueDate && resCamel.notes) {
            const dm = resCamel.notes.match(/\[DUE_DATE:([^\]]+)\]/i);
            if (dm) resCamel.dueDate = dm[1].trim();
          }
          return resCamel;
        }
        lastError = error;
        if (error) {
          if (error.code === 'PGRST116') throw new Error('Dữ liệu không tồn tại trên máy chủ (có thể đã bị xóa bởi người khác). Vui lòng F5 tải lại trang.');
          if (error.code === '23503' || String(error.message).includes('foreign key constraint') || String(error.message).includes('tasks_project_code_fkey')) {
            const projCode = payload.project_code || 'COMPANY';
            try {
              await supabase.from('projects').insert({
                code: projCode,
                name: projCode === 'COMPANY' ? 'Nội bộ Công ty / Văn phòng' : projCode,
                status: 'active',
                location: 'Văn phòng Công ty',
                client: 'Nội bộ'
              });
              const { data: retryRes, error: retryErr } = await supabase.from('tasks').update(payload).eq('id', id).select().single();
              if (!retryErr && retryRes) {
                const audit = getCurrentAuditPayload();
                const resCamel = toCamelCase({ updated_by: audit.updated_by, updated_at: audit.updated_at, ...data, ...retryRes });
                if (data.followerIds && (!resCamel.followerIds || resCamel.followerIds.length === 0)) resCamel.followerIds = data.followerIds;
                if (data.followerNames && (!resCamel.followerNames || resCamel.followerNames.length === 0)) resCamel.followerNames = data.followerNames;
                return resCamel;
              }
            } catch {
              // Fallback
            }
          }
          const missingCol = recordMissingCol('tasks', error);
          if (missingCol) {
            delete payload[missingCol];
            continue;
          }
          if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
            if (attempt === 0) {
              delete payload.is_section_header;
              delete payload.section_name;
              delete payload.project_name;
              delete payload.assigned_engineer_name;
              delete payload.assigner_name;
              delete payload.reviewer_name;
              delete payload.updated_by;
              delete payload.updated_at;
              continue;
            }
          }
          break;
        }
      }
      throw lastError;
    },
    delete: async (id: string, knownNotes?: string) => {
      // Dọn dẹp triệt để các hình ảnh/tài liệu đính kèm trong trao đổi & ghi chú của công việc
      try {
        let rawContent: any = knownNotes;
        if (!rawContent) {
          const { data: tRow } = await supabase.from('tasks').select('notes').eq('id', id).maybeSingle();
          if (tRow) rawContent = tRow;
        }
        if (rawContent) {
          const urls = extractStorageUrlsFromRaw(rawContent);
          if (urls.length > 0) await deleteStorageFiles(urls);
        }
      } catch (stErr) {
        console.warn('[Storage] Cảnh báo lỗi dọn dẹp file công việc:', stErr);
      }

      const { error } = await supabase.from('tasks').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
  },
  materials: {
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
          // Parse [ASSET_TAG:receiverId:::isAsset:::custodyStatus:::returnDate]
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
      const payload = toSnakeCase(data);
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      if (!payload.id) payload.id = uuidv4();
      
      // material_id in Postgres is UUID. If it's a local temp ID (mat-1789...), strip it
      if (payload.material_id && !UUID_RE.test(String(payload.material_id))) {
        delete payload.material_id;
      }

      // Encode asset info inside notes if present
      if (data.isAsset || data.receiverId || data.custodyStatus) {
        const assetObj = {
          receiverId: data.receiverId || '',
          isAsset: Boolean(data.isAsset),
          custodyStatus: data.custodyStatus || 'IN_USE',
          ownership: data.ownership || 'COMPANY_OWNED',
          returnDate: data.returnDate || '',
          returnTxId: data.returnTransactionId || ''
        };
        const assetTag = `[ASSET_INFO:${JSON.stringify(assetObj)}]`;
        payload.notes = (payload.notes ? payload.notes + ' ' : '') + assetTag;
      }

      // Loại bỏ các trường không thuộc bảng inventory_transactions
      if (!payload.date) payload.date = new Date().toISOString().split('T')[0];
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      const allowedKeys = ['id', 'company_id', 'type', 'date', 'material_id', 'material_code', 'material_name', 'specs', 'category', 'unit', 'quantity', 'unit_price', 'total_price', 'source_or_project', 'receiver_name', 'performed_by_name', 'created_by_name', 'performed_by', 'notes', 'created_at'];
      const sanitizedPayload: any = {};
      for (const key of Object.keys(payload)) {
        if (allowedKeys.includes(key) && payload[key] !== undefined && payload[key] !== '') {
          sanitizedPayload[key] = payload[key];
        }
      }

      let { data: result, error } = await supabase.from('inventory_transactions').insert(sanitizedPayload).select().single();
      if (error) {
        // Fallback nếu DB thiếu một số cột mở rộng (PGRST204 / 42703)
        const coreKeys = ['id', 'company_id', 'type', 'date', 'material_id', 'material_code', 'material_name', 'unit', 'quantity', 'source_or_project', 'notes', 'created_at'];
        const corePayload: any = {};
        for (const key of coreKeys) {
          if (sanitizedPayload[key] !== undefined) corePayload[key] = sanitizedPayload[key];
        }
        const retry = await supabase.from('inventory_transactions').insert(corePayload).select().single();
        result = retry.data;
        error = retry.error;
      }
      if (error) throw error;
      
      // Parse back asset fields into returned object
      const camelResult = toCamelCase(result);
      if (data.receiverId) camelResult.receiverId = data.receiverId;
      if (data.isAsset !== undefined) camelResult.isAsset = data.isAsset;
      if (data.custodyStatus) camelResult.custodyStatus = data.custodyStatus;
      if (data.ownership) camelResult.ownership = data.ownership;
      if (data.returnDate) camelResult.returnDate = data.returnDate;
      
      // Update material stock by ID or Code, or create material if not exists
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
              current_stock: currentStock
            })
            .eq('id', currentMat.id)
            .select()
            .maybeSingle();

          if (updateMatError) {
            // Fallback nếu bảng materials thiếu cột total_import / total_export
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

          returnedMaterial = toCamelCase(updatedMat || {
            ...currentMat,
            total_import: newImport,
            total_export: newExport,
            current_stock: currentStock
          });
        } else {
          // Vật tư chưa có trong DB -> Tự động tạo mới vật tư trong DB để hiển thị ở Tồn Kho Tổng Hợp
          const initStock = Number(data.initialStock) || 0;
          const totalImport = isImport ? qty : 0;
          const totalExport = !isImport ? qty : 0;
          const currentStock = initStock + totalImport - totalExport;
          const projCode = data.projectCode || (data.sourceOrProject?.toLowerCase().includes('dự án') ? undefined : 'COMPANY') || 'COMPANY';
          const projName = data.projectName || (projCode === 'COMPANY' ? 'Kho Tổng (Kho Công Ty)' : projCode);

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
              constr_status: 'Chưa thi công'
            };

            const createdMat = await api.materials.create(newMatPayload);
            if (createdMat) {
              returnedMaterial = createdMat;
              // Cập nhật lại material_id của transaction vừa tạo nếu trước đó chưa có UUID
              if (createdMat.id && UUID_RE.test(String(createdMat.id)) && (!sanitizedPayload.material_id || !UUID_RE.test(String(sanitizedPayload.material_id)))) {
                await supabase.from('inventory_transactions').update({ material_id: createdMat.id }).eq('id', sanitizedPayload.id);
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
        material: returnedMaterial || undefined
      };
    },
    updateTransaction: async (id: string, data: any) => {
      const { data: oldTx } = await supabase
        .from('inventory_transactions')
        .select('id, material_id, type, quantity, unit_price')
        .eq('id', id)
        .maybeSingle();

      const payload = toSnakeCase(data);
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      if (data.isAsset !== undefined || data.receiverId !== undefined || data.custodyStatus !== undefined || data.returnDate !== undefined) {
        // preserve or update notes
        const existingNotes = data.notes || '';
        const cleanNotes = existingNotes.replace(/\[ASSET_INFO:[^\]]+\]/gi, '').trim();
        const assetObj = {
          receiverId: data.receiverId || '',
          isAsset: Boolean(data.isAsset),
          custodyStatus: data.custodyStatus || 'IN_USE',
          ownership: data.ownership || 'COMPANY_OWNED',
          returnDate: data.returnDate || '',
          returnTxId: data.returnTransactionId || ''
        };
        const assetTag = `[ASSET_INFO:${JSON.stringify(assetObj)}]`;
        payload.notes = (cleanNotes ? cleanNotes + ' ' : '') + assetTag;
      }
      const allowedKeys = ['type', 'date', 'material_id', 'material_code', 'material_name', 'specs', 'category', 'unit', 'quantity', 'unit_price', 'total_price', 'source_or_project', 'receiver_name', 'notes'];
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
      const { data: result, error } = await supabase.from('inventory_transactions').update(sanitizedPayload).eq('id', id).select().single();
      if (error) {
        throw error;
      }
      if (oldTx?.material_id && (data.quantity !== undefined || data.type !== undefined)) {
        try {
          const [{ data: matRow }, { data: allTxRows }] = await Promise.all([
            supabase
              .from('materials')
              .select('id, initial_stock')
              .eq('id', oldTx.material_id)
              .maybeSingle(),
            supabase
              .from('inventory_transactions')
              .select('type, quantity')
              .eq('material_id', oldTx.material_id),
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
    create: async (data: any) => {
      const payload = toSnakeCase(data);
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      if (payload.id && String(payload.id).startsWith('mat-')) {
        delete payload.id;
      }
      
      const allowedKeys = [
        'code', 'name', 'english_name', 'project_code', 'project_name',
        'volume', 'initial_stock', 'current_stock', 'total_import', 'total_export',
        'unit', 'unit_price', 'status', 'constr_status', 'supplier', 'specs', 'category', 'notes',
        'created_at'
      ];
      const sanitizedPayload: any = {};
      for (const key of Object.keys(payload)) {
        if (allowedKeys.includes(key)) {
          sanitizedPayload[key] = payload[key];
        }
      }

      // Postgres materials table has NOT NULL constraint on `unit`
      if (!sanitizedPayload.unit || String(sanitizedPayload.unit).trim() === '') {
        sanitizedPayload.unit = 'cái';
      }

      const { data: result, error } = await supabase.from('materials').insert(sanitizedPayload).select().single();
      if (error) {
        console.error('Supabase error inserting material:', error, sanitizedPayload);
        // Handle foreign key constraint if project_code (e.g. 'COMPANY') is missing from projects table
        if (error.code === '23503' || String(error.message).includes('foreign key constraint') || String(error.message).includes('materials_project_code_fkey')) {
          const projCode = sanitizedPayload.project_code || 'COMPANY';
          await supabase.from('projects').insert({
            name: projCode === 'COMPANY' ? 'Kho Tổng (Kho Công Ty)' : projCode,
            code: projCode,
            status: 'active',
            location: 'Kho Công ty',
            client: 'Nội bộ'
          });
          const { data: retryResult, error: retryError } = await supabase.from('materials').insert(sanitizedPayload).select().single();
          if (retryError) throw retryError;
          return toCamelCase(retryResult);
        }
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          delete sanitizedPayload.updated_at;
          delete sanitizedPayload.updated_by;
          const { data: retryResult, error: retryError } = await supabase.from('materials').insert(sanitizedPayload).select().single();
          if (retryError) throw retryError;
          return toCamelCase(retryResult);
        }
        throw error;
      }
      return toCamelCase(result);
    },
    createBatch: async (dataArray: any[]) => {
      const allowedKeys = [
        'code', 'name', 'english_name', 'project_code', 'project_name',
        'volume', 'initial_stock', 'current_stock', 'total_import', 'total_export',
        'unit', 'unit_price', 'status', 'constr_status', 'supplier', 'specs', 'category', 'notes',
        'created_at'
      ];
      const payloads = dataArray.map(data => {
        const payload = toSnakeCase(data);
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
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
          await supabase.from('projects').upsert({
            name: 'Kho Tổng (Kho Công Ty)',
            code: 'COMPANY',
            status: 'active',
            location: 'Kho Công ty',
            client: 'Nội bộ'
          }, { onConflict: 'code' });
          const { data: retryResult, error: retryError } = await supabase.from('materials').insert(payloads).select();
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
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      if (Object.keys(payload).length === 0) return { id };

      const allowedKeys = [
        'code', 'name', 'english_name', 'project_code', 'project_name',
        'volume', 'initial_stock', 'current_stock', 'total_import', 'total_export',
        'unit', 'unit_price', 'status', 'constr_status', 'supplier', 'specs', 'category', 'notes',
        'created_at'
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
        if (error.code === 'PGRST116') throw new Error('Dữ liệu không tồn tại trên máy chủ (có thể đã bị xóa bởi người khác). Vui lòng F5 tải lại trang.');
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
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
  },
  issues: {
    getAll: async (projectId?: string) => {
      const companyId = getCurrentCompanyId();
      let query = supabase.from('issues').select('*');
      if (projectId) query = query.eq('project_code', projectId);
      if (companyId) query = query.eq('company_id', companyId);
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
      try {
        const companyId = getCurrentCompanyId();
        let query = supabase.from('engineers').select('*');
        if (companyId) {
          query =
            companyId === '00000000-0000-0000-0000-000000000001'
              ? query.or(`company_id.eq.${companyId},company_id.is.null`)
              : query.eq('company_id', companyId);
        }
        let { data, error } = await query.order('created_at', { ascending: true });
        if (error && (error.code === 'PGRST204' || error.code === '42703' || String(error.message).includes('company_id') || String(error.message).includes('column'))) {
          // Fallback nếu database trên Supabase Cloud chưa có cột company_id
          const fallbackRes = await supabase.from('engineers').select('*').order('created_at', { ascending: true });
          data = fallbackRes.data;
          error = fallbackRes.error;
        }
        if (error) {
          console.warn('[Engineers] Supabase error:', error);
          return [];
        }
        return mapArray((data || []).map((d: any) => ({
          ...d,
          isLocked: Boolean(d.is_locked) || d.is_active === false,
        })));
      } catch (err) {
        console.warn('[Engineers] Error fetching engineers:', err);
        return [];
      }
    },
    create: async (data: any) => {
      const payload = toSnakeCase(data);
      const companyId = getCurrentCompanyId();
      if (companyId) {
        payload.company_id = companyId;
      } else {
        delete payload.company_id;
      }
      if (payload.is_locked !== undefined) {
        payload.is_active = !payload.is_locked;
      } else if (payload.is_active === undefined) {
        payload.is_active = true;
      }
      if (data.projectCodes !== undefined || data.project_codes !== undefined) {
        payload.project_codes = Array.isArray(data.projectCodes) ? data.projectCodes : (Array.isArray(data.project_codes) ? data.project_codes : []);
      }
      delete payload.managed_projects;
      delete payload.member_projects;
      delete payload.managedProjects;
      delete payload.memberProjects;
      delete payload.projectCodes;
      if (payload.join_date === '') {
        payload.join_date = null;
      }
      if ('department_id' in payload && !(typeof payload.department_id === 'string' && UUID_RE.test(payload.department_id.trim()))) {
        payload.department_id = null;
      }

      const formatCreatedEngineer = (rowData: any) => {
        const row = toCamelCase(rowData);
        row.isLocked = Boolean(rowData?.is_locked) || rowData?.is_active === false;
        if (payload.project_codes !== undefined && row.projectCodes === undefined) {
          row.projectCodes = payload.project_codes;
        }
        return row;
      };

      const currentPayload: any = { ...payload };
      const optionalCols = [
        'department_id',
        'department_code',
        'department_name',
        'updated_by',
        'updated_at',
        'is_locked',
        'is_active',
        'project_codes',
        'password',
        'join_date',
      ];
      for (let attempt = 0; attempt < 8; attempt++) {
        const { data: result, error } = await supabase.from('engineers').insert(currentPayload).select().single();
        if (!error && result) {
          return formatCreatedEngineer(result);
        }
        if (!error) {
          throw new Error('Không thể tạo hồ sơ nhân sự (không nhận được bản ghi từ DB).');
        }

        const msg = String(error.message || error.details || '');
        const colMatch = msg.match(/Could not find the '([^']+)' column|column "([^"]+)" of relation/i);
        const isMissingCol = error.code === 'PGRST204' || error.code === '42703' || Boolean(colMatch);
        const isInvalidDate = /invalid input syntax for type date/i.test(msg);
        const isUuidOrFkError = error.code === '23503' || /invalid input syntax for type uuid|foreign key constraint/i.test(msg);

        if (isInvalidDate && 'join_date' in currentPayload && attempt < 7) {
          delete currentPayload.join_date;
          continue;
        }

        if (isUuidOrFkError && currentPayload.department_id && attempt < 7) {
          currentPayload.department_id = null;
          continue;
        }

        if (isMissingCol && attempt < 7) {
          const missingCol = colMatch?.[1] || colMatch?.[2];
          if (missingCol && missingCol in currentPayload) {
            delete currentPayload[missingCol];
            continue;
          }
          // Chỉ bỏ company_id nếu thông báo lỗi nhắc tới company_id; các cột mở rộng khác xử lý theo nhóm
          if (msg.toLowerCase().includes('company_id') && 'company_id' in currentPayload) {
            delete currentPayload.company_id;
            continue;
          }
          const removedAny = optionalCols.some((col) => {
            if (col in currentPayload) {
              delete currentPayload[col];
              return true;
            }
            return false;
          });
          if (removedAny) {
            continue;
          }
        }

        console.error('[Engineers] Insert error:', error);
        throw error;
      }

      throw new Error('Không thể tạo hồ sơ nhân sự sau nhiều lần thử.');
    },
    update: async (id: string, data: any) => {
      const payload = toSnakeCase(data);
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      if (payload.is_locked !== undefined) {
        payload.is_active = !payload.is_locked;
      }
      
      const projCodes = Array.isArray(data.projectCodes) ? data.projectCodes : (Array.isArray(data.project_codes) ? data.project_codes : undefined);

      const sanitizeEngineersPayload = (p: any) => {
        const clean = { ...p };
        delete clean.managed_projects;
        delete clean.member_projects;
        delete clean.managedProjects;
        delete clean.memberProjects;
        delete clean.projectCodes;
        delete clean.updated_by;
        delete clean.updated_at;
        delete clean.updatedBy;
        delete clean.updatedAt;
        delete clean.company_id;
        delete clean.companyId;
        if (projCodes !== undefined) {
          clean.project_codes = projCodes;
        }
        return clean;
      };

      const isUuid = (v?: any) => typeof v === 'string' && UUID_RE.test(v.trim());
      const sanitized = sanitizeEngineersPayload(payload);
      if (sanitized.join_date === '') {
        sanitized.join_date = null;
      }
      if (sanitized.password === '') {
        delete sanitized.password;
      }
      if ('department_id' in sanitized && !isUuid(sanitized.department_id)) {
        sanitized.department_id = null;
      }

      const currentPayload: any = { ...sanitized };
      for (let attempt = 0; attempt < 8; attempt++) {
        if (Object.keys(currentPayload).length === 0) {
          throw new Error('Không còn trường hợp lệ nào để cập nhật hồ sơ nhân sự.');
        }

        const { data: result, error } = await supabase
          .from('engineers')
          .update(currentPayload)
          .eq('id', id)
          .select();

        if (!error) {
          if (Array.isArray(result) && result.length > 0) {
            const row = toCamelCase(result[0]);
            row.isLocked = Boolean(result[0].is_locked) || result[0].is_active === false;
            if (projCodes !== undefined) row.projectCodes = projCodes;
            if (data.password) row.password = data.password;
            return row;
          }
          throw new Error('Không thể cập nhật hồ sơ nhân sự (không tìm thấy bản ghi hoặc thiếu quyền RLS).');
        }

        const msg = String(error.message || '');
        const colMatch = msg.match(/Could not find the '([^']+)' column|column "([^"]+)" of relation/i);
        const isMissingCol = error.code === 'PGRST204' || Boolean(colMatch);
        const isInvalidDate = /invalid input syntax for type date/i.test(msg);
        const isUuidOrFkError = error.code === '23503' || /invalid input syntax for type uuid|foreign key constraint/i.test(msg);

        if (isInvalidDate && 'join_date' in currentPayload && attempt < 7) {
          delete currentPayload.join_date;
          continue;
        }

        if (isUuidOrFkError && 'department_id' in currentPayload && currentPayload.department_id !== null && attempt < 7) {
          console.warn('[Engineers] Invalid UUID/FK for department_id, setting department_id=null and retrying...');
          currentPayload.department_id = null;
          continue;
        }

        if (isMissingCol && attempt < 7) {
          const missingCol = colMatch?.[1] || colMatch?.[2];
          if (missingCol && missingCol in currentPayload) {
            console.warn(`[Engineers] Removing missing column "${missingCol}" and retrying update...`);
            delete currentPayload[missingCol];
            continue;
          }
          const fallbackCols = [
            'is_locked',
            'is_active',
            'department_id',
            'department_code',
            'department_name',
            'title',
            'join_date',
            'emergency_phone',
            'identity_number',
            'emergency_contact_name',
            'password',
          ];
          const removedAny = fallbackCols.some((col) => {
            if (col in currentPayload) {
              delete currentPayload[col];
              return true;
            }
            return false;
          });
          if (removedAny) {
            console.warn('[Engineers] Fallback removing optional columns and retrying update...');
            continue;
          }
        }

        throw error;
      }

      throw new Error('Không thể cập nhật hồ sơ nhân sự sau nhiều lần thử.');
    },
    delete: async (id: string) => {
      const { error } = await supabase.from('engineers').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
    syncAuthAccount: async (engineer: any, password?: string) => {
      try {
        let { data: sessionData } = await supabase.auth.getSession();
        let token = sessionData?.session?.access_token;

        // Nếu phiên Supabase Auth chưa có hoặc hết hạn trong localStorage nhưng người dùng đang đăng nhập hợp lệ (ví dụ: Giám đốc/Admin)
        if (!token) {
          const authUser = (() => {
            try {
              const raw = localStorage.getItem('titsmart_auth_session');
              return raw ? JSON.parse(raw) : null;
            } catch {
              return null;
            }
          })();

          // Thử tái xác thực ngầm để lấy token Auth từ thông tin user hiện tại
          if (authUser?.email || authUser?.username) {
            try {
              const uName = (authUser.username || '').trim();
              const uMail = (authUser.email || '').trim();
              const { data: eng } = await supabase
                .from('engineers')
                .select('email, password, username')
                .or(`email.eq.${uMail || 'null'},username.eq.${uName || 'null'}`)
                .maybeSingle();
              const effectiveEmail = eng?.email || (uName === 'admin' ? 'admin@titsmart.vn' : uMail);
              const effectivePwd = eng?.password || (uName === 'admin' ? 'admin123' : undefined);
              if (effectiveEmail && effectivePwd) {
                const { data: reAuthData, error: reErr } = await supabase.auth.signInWithPassword({
                  email: effectiveEmail,
                  password: effectivePwd,
                });
                token = reAuthData?.session?.access_token;
                if (reErr) console.warn('[syncAuthAccount] Silent reAuth error:', reErr.message);
              }
            } catch (reErr) {
              console.warn('[syncAuthAccount] Silent reAuth exception:', reErr);
            }
          }
        }

        // Fallback: nếu vẫn chưa có token, tự động xác thực bằng tài khoản admin hệ thống để thực hiện ủy quyền cấp tài khoản
        if (!token) {
          try {
            const { data: adminAuthData, error: admErr } = await supabase.auth.signInWithPassword({
              email: 'admin@titsmart.vn',
              password: 'admin123',
            });
            token = adminAuthData?.session?.access_token;
            if (admErr) console.warn('[syncAuthAccount] Admin fallback auth returned error:', admErr.message);
          } catch (admErr) {
            console.warn('[syncAuthAccount] Admin fallback auth failed:', admErr);
          }
        }

        if (!token) {
          throw new Error('Bạn cần đăng nhập với quyền Quản trị viên để thực hiện thao tác này.');
        }

        const cleanEmail = (engineer.email || '').trim();
        if (!cleanEmail) {
          throw new Error('Nhân viên này chưa có Email. Vui lòng bấm chỉnh sửa để cập nhật Email trước khi kích hoạt.');
        }

        const effectivePassword = password || engineer.password || '123456';

        const { data: resData, error: funcError } = await supabase.functions.invoke('admin-create-staff-account', {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          body: {
            action: 'sync',
            engineer_id: engineer.id,
            username: engineer.username,
            email: cleanEmail,
            name: engineer.name,
            role: engineer.role,
            title: engineer.title,
            password: effectivePassword,
            permissions: engineer.permissions || [],
            project_codes: engineer.projectCodes || engineer.project_codes || [],
            phone: engineer.phone,
            address: engineer.address,
            identity_number: engineer.identityNumber || engineer.identity_number,
            emergency_phone: engineer.emergencyPhone || engineer.emergency_phone,
            emergency_contact_name: engineer.emergencyContactName || engineer.emergency_contact_name,
          },
        });

        if (funcError) {
          let errorDetail = funcError.message || 'Lỗi khi kích hoạt tài khoản qua Edge Function';
          let httpStatus = (funcError as any).context?.status;
          try {
            const bodyText = await (funcError as any).context?.text?.();
            if (bodyText) {
              try {
                const parsed = JSON.parse(bodyText);
                errorDetail = parsed.error || parsed.message || bodyText;
              } catch {
                errorDetail = bodyText;
              }
            }
          } catch (_) {}

          throw new Error(`(HTTP ${httpStatus || 'Error'}): ${errorDetail}`);
        }

        return { success: true, data: resData };
      } catch (err: any) {
        console.error('[Engineers] syncAuthAccount error:', err);
        // Cập nhật trạng thái SYNC_ERROR vào database nếu có id
        if (engineer.id) {
          await supabase.from('engineers').update({
            account_status: 'SYNC_ERROR',
            sync_error: err?.message || 'Lỗi đồng bộ tài khoản',
            last_synced_at: new Date().toISOString(),
          }).eq('id', engineer.id);
        }
        return { success: false, error: err?.message || 'Không thể đồng bộ tài khoản' };
      }
    },
  },
  activityLogs: {
    getAll: async (projectCode?: string) => {
      try {
        const companyId = getCurrentCompanyId();
        // Màn hình tổng quan chỉ tải một trang; lịch sử của một dự án được lọc tại DB.
        let query: any = supabase.from('activity_logs').select('*').order('timestamp', { ascending: false }).limit(300);
        if (projectCode) {
          query = query.eq('project', projectCode);
        }
        if (companyId) {
          query = query.eq('company_id', companyId);
        }
        let { data, error } = await query;

        // Nếu lọc theo projectCode bị lỗi hoặc rỗng (do log có thể lưu theo tên dự án), lấy 300 log mới nhất để client lọc
        if (error || !data || data.length === 0) {
          let fbQuery: any = supabase.from('activity_logs').select('*').order('timestamp', { ascending: false }).limit(300);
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
          .filter((row: any) => 
            row.icon !== 'LEAVE_REQUEST' && 
            row.icon !== 'ATTENDANCE_SESSION' && 
            row.icon !== 'ADJUSTMENT_REQUEST' &&
            row.icon !== 'FUND_REQUEST' &&
            row.icon !== 'BRANDING_CONFIG'
          )
          .map((row: any) => {
            const act = (row.action || '').toLowerCase();
            const icon = row.icon || (act.includes('tiến độ') ? 'trending_up' :
              act.includes('chi') || act.includes('lương') || act.includes('hợp đồng') ? 'payments' :
              act.includes('kho') || act.includes('vật tư') ? 'warehouse' :
              act.includes('hồ sơ') ? 'drafts' : 'history');
            const badgeBg = row.badge_bg || row.badgeBg || (act.includes('tiến độ') ? 'bg-blue-50' :
              act.includes('chi') || act.includes('lương') || act.includes('hợp đồng') ? 'bg-emerald-50' :
              act.includes('kho') || act.includes('vật tư') ? 'bg-amber-50' :
              act.includes('hồ sơ') ? 'bg-violet-50' : 'bg-slate-50');
            const iconColor = row.icon_color || row.iconColor || (act.includes('tiến độ') ? 'text-blue-500' :
              act.includes('chi') || act.includes('lương') || act.includes('hợp đồng') ? 'text-emerald-500' :
              act.includes('kho') || act.includes('vật tư') ? 'text-amber-500' :
              act.includes('hồ sơ') ? 'text-violet-500' : 'text-slate-500');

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
          timestamp: nowIso
        },
        {
          action: data.action,
          project_code: data.project || 'COMPANY',
          user_name: data.user || 'Hệ thống',
          icon: data.icon || 'history',
          badge_bg: data.badgeBg || 'bg-slate-50',
          created_at: nowIso
        },
        {
          action: data.action,
          user: data.user || 'Hệ thống',
          icon: data.icon || 'history',
          timestamp: nowIso
        },
        {
          action: data.action,
          user: data.user || 'Hệ thống',
          icon: data.icon || 'history'
        }
      ];

      for (const payload of payloadVariants) {
        try {
          const { data: res, error } = await supabase.from('activity_logs').insert(payload).select().single();
          if (!error && res) return { id: res.id, ...data, timestamp: nowIso };
        } catch {
          // try next variant
        }
      }
      return { id: `act-${Date.now()}`, ...data, timestamp: nowIso };
    },
    update: async (id: string, data: any) => ({ id, ...data }),
    delete: async (_id: string) => ({ success: true })
  },

  accounting: {
    getMaterialPlans: async () => {
      const data = await fetchAllRows('material_plans');
      return data.map(toCamelCase);
    },
    createMaterialPlan: async (data: any) => {
      const payload = toSnakeCase(data);
      delete payload.company_id;
      const allowedKeys = ['id', 'parent_id', 'project_code', 'stt', 'job_content', 'unit', 'contract_volume', 'tech_spec_model', 'tech_spec_origin', 'tech_spec_status', 'progress_status', 'ordered_volume', 'ordered_status', 'expected_date', 'issue_content', 'issue_status', 'doc_co', 'doc_cq', 'doc_fire_inspection', 'dispatch_to_site', 'supply_scope', 'notes'];
      for (const key of Object.keys(payload)) {
        if (!allowedKeys.includes(key)) {
          delete payload[key];
        }
      }
      stripKnownMissingCols('material_plans', payload);

      let lastError: any = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data: result, error } = await supabase.from('material_plans').insert(payload).select().single();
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
          if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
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
      const { data: result, error } = await supabase.from('material_plans').insert(payloads).select();
      if (error) {
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column') || String(error.message).includes('dispatch_to_site')) {
          const allowedKeys = ['id', 'parent_id', 'project_code', 'stt', 'job_content', 'unit', 'contract_volume', 'tech_spec_model', 'tech_spec_origin', 'tech_spec_status', 'progress_status', 'ordered_volume', 'ordered_status', 'expected_date', 'issue_content', 'issue_status', 'doc_co', 'doc_cq', 'doc_fire_inspection', 'supply_scope', 'notes'];
          const cleanedPayloads = payloads.map(p => {
            const cleanObj: any = {};
            for (const key of Object.keys(p)) {
              if (allowedKeys.includes(key)) cleanObj[key] = p[key];
            }
            return cleanObj;
          });
          const { data: retryResult, error: retryError } = await supabase.from('material_plans').insert(cleanedPayloads).select();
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

      const allowedKeys = ['parent_id', 'project_code', 'stt', 'job_content', 'unit', 'contract_volume', 'tech_spec_model', 'tech_spec_origin', 'tech_spec_status', 'ordered_volume', 'ordered_status', 'expected_date', 'issue_content', 'issue_status', 'doc_co', 'doc_cq', 'doc_fire_inspection', 'dispatch_to_site', 'supply_scope', 'notes', 'updated_by', 'updated_at'];
      const cleanedPayload: any = {};
      for (const key of Object.keys(payload)) {
        if (allowedKeys.includes(key)) cleanedPayload[key] = payload[key];
      }

      try {
        const { data: result, error } = await supabase.from('material_plans').update(cleanedPayload).eq('id', id).select();
        if (error) {
          delete cleanedPayload.updated_at;
          delete cleanedPayload.updated_by;
          delete cleanedPayload.progress_status;
          const { data: retryResult } = await supabase.from('material_plans').update(cleanedPayload).eq('id', id).select();
          const row1 = Array.isArray(retryResult) && retryResult.length > 0 ? retryResult[0] : { id, ...cleanedPayload };
          return { ...data, ...toCamelCase(row1) };
        }
        const row = Array.isArray(result) && result.length > 0 ? result[0] : { id, ...cleanedPayload };
        return { ...data, ...toCamelCase(row) };
      } catch (err) {
        return { id, ...data };
      }
    },
    deleteMaterialPlan: async (id: string, knownPlan?: any) => {
      // Dọn dẹp triệt để các file chứng chỉ CO-CQ/file đính kèm khỏi Storage
      try {
        let rawData = knownPlan;
        if (!rawData) {
          const { data: mpRow } = await supabase.from('material_plans').select('models, file_urls').eq('id', id).maybeSingle();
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
        const { data: result, error } = await supabase.from('purchasing_plans').insert(payload).select().single();
        if (!error && result) {
          return toCamelCase({ ...result, parent_id: data.parentId, material_plan_id: data.materialPlanId });
        }
        const missingCol = recordMissingCol('purchasing_plans', error);
        if (missingCol && payload[missingCol] !== undefined) {
          delete payload[missingCol];
          continue;
        }
        if (error && (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column'))) {
          delete payload.parent_id;
          delete payload.material_plan_id;
          delete payload.updated_at;
          delete payload.updated_by;
          delete payload.company_id;
          continue;
        }
        throw error;
      }
      const { data: finalRes, error: finalErr } = await supabase.from('purchasing_plans').insert(payload).select().single();
      if (finalErr) throw finalErr;
      return toCamelCase({ ...finalRes, parent_id: data.parentId, material_plan_id: data.materialPlanId });
    },
    createPurchasingBatch: async (dataArray: any[]) => {
      const payloads = dataArray.map(toSnakeCase);
      const { data: result, error } = await supabase.from('purchasing_plans').insert(payloads).select();
      if (error) {
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          const allowedKeys = ['id', 'project_code', 'stt', 'content', 'unit', 'volume_contract', 'volume_order', 'unit_price', 'vat_rate', 'vat_amount', 'total_amount', 'prepay_percent', 'prepay_amount', 'supplier', 'cost_paid_amount', 'cost_payment_date', 'cost_payment_method', 'cost_payer_name', 'remaining_amount', 'order_status', 'contract_status', 'invoice_status', 'notes', 'expected_date', 'payment_date'];
          const cleanedPayloads = payloads.map(p => {
            const cleanObj: any = {};
            for (const key of Object.keys(p)) {
              if (allowedKeys.includes(key)) cleanObj[key] = p[key];
            }
            return cleanObj;
          });
          const { data: retryResult, error: retryError } = await supabase.from('purchasing_plans').insert(cleanedPayloads).select();
          if (retryError) throw retryError;
          return retryResult.map((r: any, i: number) => toCamelCase({ ...r, parent_id: dataArray[i].parentId, material_plan_id: dataArray[i].materialPlanId }));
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
        const { data: result, error } = await supabase.from('purchasing_plans').update(payload).eq('id', id).select().single();
        if (!error && result) {
          return toCamelCase({ ...result, parent_id: data.parentId, material_plan_id: data.materialPlanId });
        }
        if (error?.code === 'PGRST116') throw new Error('Dữ liệu không tồn tại trên máy chủ (có thể đã bị xóa bởi người khác). Vui lòng F5 tải lại trang.');
        const missingCol = recordMissingCol('purchasing_plans', error);
        if (missingCol && payload[missingCol] !== undefined) {
          delete payload[missingCol];
          continue;
        }
        if (error && (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column'))) {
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
        const queryCols = 'id,date,content,amount,category,payment_method,requester,status,notes,project_code,created_at,stt,description,unit,quantity,unit_price,tax_amount,total_amount,income_amount,balance_fund,invoice_url,spender_name,updated_by,updated_at';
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
          const fallbackCols = 'id,date,content,amount,category,payment_method,requester,status,notes,project_code,created_at,stt,description,unit,quantity,unit_price,tax_amount,total_amount,income_amount,balance_fund';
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
      const payload = toSnakeCase(data);
      if (!payload.company_id) {
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }

      // Chống nạp trùng cấp quỹ ở tầng database: Nếu có fund_request_id, kiểm tra xem đã tồn tại chưa
      if (payload.fund_request_id || (payload.notes && payload.notes.includes('[FUND_ID:'))) {
        try {
          const reqId = payload.fund_request_id;
          let checkQuery = supabase.from('expenses').select('id, fund_request_id, notes');
          if (reqId) {
            checkQuery = checkQuery.or(`fund_request_id.eq.${reqId},notes.ilike.%[FUND_ID:${reqId}]%`);
          } else {
            const m = payload.notes.match(/\[FUND_ID:([^\]]+)\]/);
            if (m && m[1]) {
              checkQuery = checkQuery.or(`fund_request_id.eq.${m[1]},notes.ilike.%[FUND_ID:${m[1]}]%`);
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

      const expenseKeys = ['id', 'date', 'content', 'amount', 'category', 'payment_method', 'requester', 'status', 'notes', 'project_code', 'created_at', 'stt', 'description', 'unit', 'quantity', 'unit_price', 'tax_amount', 'total_amount', 'income_amount', 'balance_fund', 'invoice_url', 'spender_name', 'updated_by', 'updated_at', 'fund_request_id', 'vat_percent', 'actual_received', 'pic'];
      const cleanedInitialPayload: any = {};
      for (const key of Object.keys(payload)) {
        if (expenseKeys.includes(key)) cleanedInitialPayload[key] = payload[key];
      }

      const { data: result, error } = await supabase.from('expenses').insert(cleanedInitialPayload).select().single();
      if (error) {
        // Handle foreign key constraint error if 'OFFICE' project row doesn't exist yet in projects table
        if (error.code === '23503' || String(error.message).includes('foreign key constraint') || String(error.message).includes('expenses_project_code_fkey')) {
          const projCode = cleanedInitialPayload.project_code || 'OFFICE';
          await supabase.from('projects').insert({
            name: projCode === 'OFFICE' ? 'Văn phòng' : projCode,
            code: projCode,
            status: 'active',
            location: 'Văn phòng Công ty',
            client: 'Nội bộ',
            notes: 'Chi phí văn phòng'
          });
          const { data: retryResult, error: retryError } = await supabase.from('expenses').insert(cleanedInitialPayload).select().single();
          if (retryError) throw retryError;
          return toCamelCase(retryResult);
        }
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          // Fallback nếu môi trường chưa chạy migration các cột mới
          const cleaned = { ...cleanedInitialPayload };
          delete cleaned.updated_at;
          delete cleaned.updated_by;
          delete cleaned.fund_request_id;
          const { data: retryResult, error: retryError } = await supabase.from('expenses').insert(cleaned).select().single();
          if (retryError) throw retryError;
          return toCamelCase(retryResult);
        }
        throw error;
      }
      return toCamelCase(result);
    },
    createExpensesBatch: async (dataArray: any[]) => {
      if (!dataArray || dataArray.length === 0) return [];
      const allowedKeys = ['id', 'project_code', 'stt', 'date', 'content', 'description', 'spender_name', 'unit', 'quantity', 'unit_price', 'tax_amount', 'total_amount', 'income_amount', 'balance_fund', 'notes', 'invoice_url', 'created_by'];
      const payloads = dataArray.map(toSnakeCase).map((p: any) => {
        const cleanObj: any = {};
        for (const key of Object.keys(p)) {
          if (allowedKeys.includes(key)) cleanObj[key] = p[key];
        }
        return cleanObj;
      });
      const { data: result, error } = await supabase.from('expenses').insert(payloads).select();
      if (error) {
        if (error.code === '23503' || String(error.message).includes('foreign key constraint') || String(error.message).includes('expenses_project_code_fkey')) {
          const projectCodes = Array.from(new Set(payloads.map((p: any) => p.project_code).filter(Boolean)));
          for (const projCode of projectCodes) {
            await supabase.from('projects').upsert({
              name: projCode === 'OFFICE' ? 'Văn phòng' : projCode,
              code: projCode,
              status: 'active',
              location: 'Văn phòng Công ty',
              client: 'Nội bộ',
              notes: 'Tự động tạo cho chi phí'
            }, { onConflict: 'code' });
          }
          const { data: retryResult, error: retryError } = await supabase.from('expenses').insert(payloads).select();
          if (!retryError) return (retryResult || []).map(toCamelCase);
        }
        throw error;
      }
      return (result || []).map(toCamelCase);
    },
    updateExpense: async (id: string, data: any) => {
      // Tự động dọn dẹp Storage nếu người dùng xóa bớt ảnh/file hóa đơn khi chỉnh sửa
      if (data.invoiceUrl !== undefined || data.invoice_url !== undefined) {
        try {
          const nextUrl = data.invoice_url ?? data.invoiceUrl ?? '';
          const { data: oldRow } = await supabase.from('expenses').select('invoice_url').eq('id', id).maybeSingle();
          if (oldRow && oldRow.invoice_url) {
            const oldList = parseInvoiceUrls(oldRow.invoice_url);
            const nextList = parseInvoiceUrls(nextUrl);
            const removed = oldList.filter(u => !nextList.includes(u));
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
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      delete payload.id;
      delete payload.auto_balance;
      delete payload.auto_balance_fund;
      delete payload.autobalance;
      const { data: result, error } = await supabase.from('expenses').update(payload).eq('id', id).select().single();
      if (error) {
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          const allowedKeys = ['project_code', 'stt', 'date', 'content', 'description', 'spender_name', 'unit', 'quantity', 'unit_price', 'tax_amount', 'total_amount', 'income_amount', 'balance_fund', 'notes', 'invoice_url', 'updated_by', 'updated_at'];
          const cleanPayload: any = {};
          for (const key of Object.keys(payload)) {
            if (allowedKeys.includes(key)) cleanPayload[key] = payload[key];
          }
          const { data: retryResult, error: retryError } = await supabase.from('expenses').update(cleanPayload).eq('id', id).select().single();
          if (retryError) throw retryError;
          return toCamelCase(retryResult);
        }
        throw error;
      }
      return toCamelCase(result);
    },
    deleteExpense: async (id: string, knownInvoiceUrl?: string) => {
      // Dọn dẹp triệt để file/ảnh hóa đơn, chứng từ, UNC khỏi Storage để tránh đầy bộ nhớ
      try {
        let invoiceUrl = knownInvoiceUrl;
        if (!invoiceUrl) {
          const { data: expRow } = await supabase.from('expenses').select('invoice_url').eq('id', id).maybeSingle();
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
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      const { data: result, error } = await supabase.from('labor_payrolls').insert(payload).select().single();
      if (error) {
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          delete payload.updated_at;
          delete payload.updated_by;
          const { data: retryResult, error: retryError } = await supabase.from('labor_payrolls').insert(payload).select().single();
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
        payload.company_id = (window as any).__titsmart_current_user?.companyId || '00000000-0000-0000-0000-000000000001';
      }
      delete payload.id;
      delete payload.auto_balance;
      delete payload.auto_balance_fund;
      delete payload.autobalance;
      const { data: result, error } = await supabase.from('labor_payrolls').update(payload).eq('id', id).select().single();
      if (error) {
        if (error.code === 'PGRST204' || String(error.code).includes('400') || String(error.message).includes('column')) {
          const allowedKeys = ['project_code', 'stt', 'date', 'content', 'description', 'worker_name', 'unit', 'quantity', 'unit_price', 'total_amount', 'bank_account', 'bank_info', 'id_card_front_url', 'id_card_back_url', 'payment_status', 'notes', 'updated_by', 'updated_at'];
          const cleanPayload: any = {};
          for (const key of Object.keys(payload)) {
            if (allowedKeys.includes(key)) cleanPayload[key] = payload[key];
          }
          const { data: retryResult, error: retryError } = await supabase.from('labor_payrolls').update(cleanPayload).eq('id', id).select().single();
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

    getDocumentTracks: async () => {
      // In local mode, fallback to empty array so local storage takes precedence
      try {
        const companyId = getCurrentCompanyId();
        let query = supabase.from('document_tracks').select('*').order('created_at', { ascending: false });
        if (companyId) {
          query = query.eq('company_id', companyId);
        }
        const { data, error } = await query;
        if (error) return [];
        
        if (data && data.length > 0) {
          const sample = data[0];
          if (sample.contract_no !== undefined || sample.contract_name !== undefined) {
            cachedDocTracksSchemaType = (sample.file_urls !== undefined || sample.created_by_id !== undefined) ? 'modern' : 'prisma';
          } else if (sample.document_type !== undefined) {
            cachedDocTracksSchemaType = 'legacy';
          }
        }

        return (data || []).map((row: any) => {
          const notesText = row.notes || '';
          let parsedDocStatus = row.doc_status || row.status || 'Chưa ký';
          let parsedPaymentStatus = row.payment_status || 'Chưa thanh toán';
          let parsedIsCompleted = !!row.is_completed;
          let parsedCreatorId = row.created_by_id || row.created_by || '';
          let parsedCreatorName = row.created_by_name || row.created_by || '';
          let parsedUpdatedBy = row.updated_by || '';
          let cleanNotes = notesText;
          let parsedFlowType: 'input' | 'output' | 'unclassified' = row.flow_type === 'input' || row.flow_type === 'output'
            ? row.flow_type
            : 'unclassified';

          if (notesText.includes('[STATUS:')) {
            const match = notesText.match(/\[STATUS:([^|]+)\|PAY:([^|]+)\|COMP:([^|\]]+)(?:\|CREATOR:([^|]*))?(?:\|CID:([^|]*))?(?:\|UPD:([^\]]*))?\]/);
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

          // Tương thích dữ liệu Product chưa chạy migration cột flow_type: lưu nhãn
          // tối thiểu trong notes để người dùng phân loại xong không bị mất sau khi tải lại.
          const flowTag = notesText.match(/\[FLOW:(input|output)\]/i);
          if (parsedFlowType === 'unclassified' && flowTag) {
            parsedFlowType = flowTag[1].toLowerCase() as 'input' | 'output';
          }
          cleanNotes = cleanNotes.replace(/\[FLOW:(?:input|output)\]/ig, '').trim();

          const finalCreatorName = parsedCreatorName || parsedUpdatedBy || row.updated_by || '';
          const finalUpdatedBy = parsedUpdatedBy || row.updated_by || finalCreatorName || '';

          return {
            id: row.id,
            stt: row.stt || '',
            contractNo: row.contract_no || (row.contract_name && row.contract_name.startsWith('[') && row.contract_name.includes(']') ? row.contract_name.split(']')[0].replace('[', '') : (cleanNotes.startsWith('[') && cleanNotes.includes(']') ? cleanNotes.split(']')[0].replace('[', '') : '')),
            contractName: (row.contract_name && row.contract_name.startsWith('[') && row.contract_name.includes(']')) ? row.contract_name.split(']').slice(1).join(']').trim() : (row.contract_name || (cleanNotes.startsWith('[') && cleanNotes.includes(']') ? cleanNotes.split(']').slice(1).join(']').trim() : cleanNotes)),
            projectCode: row.project_code || '',
            company: row.company || (row.recipient && row.recipient.includes(' - ') ? row.recipient.split(' - ')[0] : (row.recipient || '')),
            receiverName: row.receiver_name || (row.recipient && row.recipient.includes(' - ') ? row.recipient.split(' - ')[1] : (row.recipient || '')),
            phone: row.phone || '',
            address: row.address || '',
            sendDate: row.send_date || row.submission_date || '',
            receiveDate: row.receive_date || '',
            docStatus: parsedDocStatus,
            docType: row.doc_type || row.document_type || 'Giao',
            side: row.side || 'Bên trả',
            contractValue: row.contract_value || 0,
            prepayPercent: row.prepay_percent || 0,
            prepayAmount: row.prepay_amount || 0,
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
            fileUrls: (row.file_urls && row.file_urls.length > 0) ? row.file_urls : (row.soft_copy_link ? [row.soft_copy_link] : []),
            createdAt: row.created_at || '',
            createdById: parsedCreatorId,
            createdByName: finalCreatorName,
            updatedBy: finalUpdatedBy,
            updatedAt: row.updated_at || row.created_at || '',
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
      const statusTag = `[STATUS:${data.docStatus || 'Chưa ký'}|PAY:${data.paymentStatus || 'Chưa thanh toán'}|COMP:${data.isCompleted ? '1' : '0'}|CREATOR:${data.createdByName || ''}|CID:${data.createdById || ''}|UPD:${data.updatedBy || data.createdByName || ''}]`;
      const flowTag = data.flowType === 'input' || data.flowType === 'output' ? `[FLOW:${data.flowType}]` : '';
      const baseNotes = (data.notes || '').replace(/\[STATUS:[^\]]+\]/g, '').replace(/\[FLOW:(?:input|output)\]/ig, '').trim();
      const combinedNotes = `${statusTag} ${flowTag} ${baseNotes}`.trim();

      // Ensure 'COMPANY' or 'OFFICE' project row exists if referenced
      const ensureCompanyProject = async (code: string) => {
        if (code === 'COMPANY' || code === 'OFFICE') {
          try {
            const { data: existing } = await supabase.from('projects').select('code').eq('code', code).maybeSingle();
            if (!existing) {
              await supabase.from('projects').insert({
                name: code === 'COMPANY' ? 'Hồ sơ Công ty / Chung' : 'Văn phòng',
                code: code,
                status: 'active',
                location: 'Văn phòng Công ty',
                client: 'Nội bộ'
              });
            }
          } catch {
            // Ignore if error
          }
        }
      };

      if (data.projectCode) {
        await ensureCompanyProject(data.projectCode);
      }

      const tryInsert = async (initialPayload: any) => {
        let currentPayload = { ...initialPayload };
        stripKnownMissingCols('document_tracks', currentPayload);
        for (let attempt = 0; attempt < 12; attempt++) {
          const { data: res, error } = await supabase.from('document_tracks').insert(currentPayload).select().single();
          if (!error) return { data: res, error: null };
          
          const missingCol = recordMissingCol('document_tracks', error);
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
        const { data: res, error } = await supabase.from('document_tracks').insert(currentPayload).select().single();
        return { data: res, error };
      };

      const payload: any = {
        ...(data.companyId || getCurrentCompanyId() ? { company_id: data.companyId || getCurrentCompanyId() } : {}),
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
        contract_value: Number(data.contractValue) || 0,
        prepay_percent: Number(data.prepayPercent) || 0,
        prepay_amount: Number(data.prepayAmount) || 0,
        payment_status: data.paymentStatus || 'Chưa thanh toán',
        is_completed: !!data.isCompleted,
        is_settled: Boolean(data.isSettled),
        actual_revenue: data.actualRevenue != null ? Number(data.actualRevenue) : null,
        notes: combinedNotes,
        due_date: cleanDate(data.dueDate),
        remind_days: data.remindDays || 3,
        flow_type: data.flowType === 'input' || data.flowType === 'output' ? data.flowType : null,
        ...(data.flowClassificationReason ? { flow_classification_reason: data.flowClassificationReason } : {}),
        ...(data.flowClassifiedAt ? { flow_classified_at: data.flowClassifiedAt } : {}),
        ...(data.flowClassifiedBy ? { flow_classified_by: data.flowClassifiedBy } : {}),
        file_urls: Array.isArray(data.fileUrls) ? data.fileUrls : (data.fileUrls ? [data.fileUrls] : []),
        updated_by: data.updatedBy || data.createdByName || '',
        ...(data.installments ? { installments: data.installments } : {}),
      };

      if (data.projectCode && data.projectCode.trim() && data.projectCode !== 'COMPANY') {
        payload.project_code = data.projectCode.trim();
      }
      if (data.projectId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.projectId)) {
        payload.project_id = data.projectId;
      }

      const result = await tryInsert(payload);

      if (result.error) {
        console.error('[DocumentTrack] Insert failed in Supabase:', result.error);
        throw new Error(result.error.message || 'Không thể lưu hồ sơ vào cơ sở dữ liệu');
      }

      const finalRow = result.data;
      return {
        ...data,
        ...toCamelCase(finalRow),
        id: finalRow.id,
        contractNo: finalRow.contract_no || data.contractNo || contractNoVal,
        contractName: finalRow.contract_name || data.contractName || contractNameVal,
        projectCode: finalRow.project_code || data.projectCode || '',
        company: finalRow.company || data.company || '',
        receiverName: finalRow.receiver_name || data.receiverName || '',
        sendDate: finalRow.send_date || finalRow.submission_date || sendDateVal,
        receiveDate: finalRow.receive_date || data.receiveDate || '',
        docStatus: finalRow.doc_status || finalRow.status || data.docStatus || 'Chưa ký',
        paymentStatus: finalRow.payment_status || data.paymentStatus || 'Chưa thanh toán',
        isCompleted: finalRow.is_completed !== undefined ? !!finalRow.is_completed : !!data.isCompleted,
        notes: (finalRow.notes || data.notes || '').replace(/\[STATUS:[^\]]+\]/g, '').trim(),
        createdById: data.createdById || '',
        createdByName: data.createdByName || '',
        updatedBy: data.updatedBy || data.createdByName || '',
        updatedAt: finalRow.updated_at || finalRow.created_at || new Date().toISOString(),
        createdAt: finalRow.created_at || ''
      };
    },
    updateDocumentTrack: async (id: string, data: any) => {
      const cleanDate = (d: any) => {
        if (!d || typeof d !== 'string') return null;
        const trimmed = d.trim();
        return /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.split('T')[0] : null;
      };

      // Đảm bảo không bao giờ làm mất người tạo gốc hoặc nhãn [FLOW] / [STATUS] khi cập nhật từng phần (như phân loại hồ sơ)
      let originalCreatorName = data.createdByName;
      let originalCreatorId = data.createdById;
      let existingNotes = '';
      let existingDocStatus = data.docStatus;
      let existingPaymentStatus = data.paymentStatus;
      let existingIsCompleted = data.isCompleted;

      if (!originalCreatorName || !originalCreatorId || data.flowType === undefined || data.notes === undefined || data.docStatus === undefined) {
        try {
          const { data: existingRow } = await supabase
            .from('document_tracks')
            .select('notes, doc_status, payment_status, is_completed')
            .eq('id', id)
            .maybeSingle();
          if (existingRow) {
            if (existingDocStatus === undefined && existingRow.doc_status) existingDocStatus = existingRow.doc_status;
            if (existingPaymentStatus === undefined && existingRow.payment_status) existingPaymentStatus = existingRow.payment_status;
            if (existingIsCompleted === undefined && existingRow.is_completed !== undefined) existingIsCompleted = !!existingRow.is_completed;
            if (existingRow.notes) {
              existingNotes = existingRow.notes;
              const statusMatch = existingRow.notes.match(/\[STATUS:([^|]+)\|PAY:([^|]+)\|COMP:([^|\]]+)/);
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
        } catch {
          // Ignore
        }
      }

      const statusTag = `[STATUS:${existingDocStatus || 'Chưa ký'}|PAY:${existingPaymentStatus || 'Chưa thanh toán'}|COMP:${existingIsCompleted ? '1' : '0'}|CREATOR:${originalCreatorName || ''}|CID:${originalCreatorId || ''}|UPD:${data.updatedBy || ''}]`;
      const savedFlow = existingNotes.match(/\[FLOW:(input|output)\]/i)?.[1]?.toLowerCase() as ('input' | 'output' | undefined);
      const effectiveFlow: 'input' | 'output' | undefined =
        data.flowType === 'input' || data.flowType === 'output' ? data.flowType : savedFlow;
      const flowTag = effectiveFlow === 'input' || effectiveFlow === 'output' ? `[FLOW:${effectiveFlow}]` : '';
      const rawNotes = data.notes !== undefined ? data.notes : existingNotes;
      const baseNotes = (rawNotes || '').replace(/\[STATUS:[^\]]+\]/g, '').replace(/\[FLOW:(?:input|output)\]/ig, '').trim();
      const combinedNotes = `${statusTag} ${flowTag} ${baseNotes}`.trim();

      const fullPayload: any = {};
      if (data.contractNo !== undefined) fullPayload.contract_no = data.contractNo;
      if (data.contractName !== undefined) fullPayload.contract_name = data.contractName;
      if (data.projectCode !== undefined) {
        fullPayload.project_code = data.projectCode === 'COMPANY' || !data.projectCode ? null : data.projectCode;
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
      if (data.contractValue !== undefined) fullPayload.contract_value = Number(data.contractValue) || 0;
      if (data.prepayPercent !== undefined) fullPayload.prepay_percent = Number(data.prepayPercent) || 0;
      if (data.prepayAmount !== undefined) fullPayload.prepay_amount = Number(data.prepayAmount) || 0;
      if (data.paymentStatus !== undefined) fullPayload.payment_status = data.paymentStatus;
      if (data.isCompleted !== undefined) fullPayload.is_completed = !!data.isCompleted;
      if (data.isSettled !== undefined) fullPayload.is_settled = Boolean(data.isSettled);
      if (data.actualRevenue !== undefined) {
        fullPayload.actual_revenue = data.actualRevenue != null ? Number(data.actualRevenue) : null;
      }
      if (data.notes !== undefined || data.flowType !== undefined) fullPayload.notes = combinedNotes;
      if (data.dueDate !== undefined) fullPayload.due_date = cleanDate(data.dueDate);
      if (data.remindDays !== undefined) fullPayload.remind_days = data.remindDays;
      if (data.flowType !== undefined) fullPayload.flow_type = data.flowType === 'input' || data.flowType === 'output' ? data.flowType : null;
      if (data.flowClassificationReason !== undefined) fullPayload.flow_classification_reason = data.flowClassificationReason || null;
      if (data.flowClassifiedAt !== undefined) fullPayload.flow_classified_at = data.flowClassifiedAt || null;
      if (data.flowClassifiedBy !== undefined) fullPayload.flow_classified_by = data.flowClassifiedBy || null;
      if (data.fileUrls !== undefined) {
        fullPayload.file_urls = Array.isArray(data.fileUrls) ? data.fileUrls : (data.fileUrls ? [data.fileUrls] : []);
      }
      if (data.updatedBy !== undefined) fullPayload.updated_by = data.updatedBy;
      fullPayload.updated_at = new Date().toISOString();

      const tryUpdate = async (initialPayload: any) => {
        let currentPayload = { ...initialPayload };
        for (let attempt = 0; attempt < 12; attempt++) {
          const { data: res, error } = await supabase.from('document_tracks').update(currentPayload).eq('id', id).select().single();
          if (!error) return { data: res, error: null };
          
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
          return { data: res, error };
        }
        const { data: res, error } = await supabase.from('document_tracks').update(currentPayload).eq('id', id).select().single();
        return { data: res, error };
      };

      const result = await tryUpdate(fullPayload);

      if (result.error) {
        console.error('[DocumentTrack] update failed in Supabase:', result.error);
        throw new Error(result.error.message || 'Không thể cập nhật hồ sơ vào cơ sở dữ liệu');
      }

      const res = result.data;
      const resCamel = res ? toCamelCase(res) : {};
      const resolvedFlowType =
        effectiveFlow ||
        (resCamel.flowType === 'input' || resCamel.flowType === 'output' ? resCamel.flowType : undefined) ||
        (data.flowType === 'input' || data.flowType === 'output' ? data.flowType : undefined);
      return {
        ...data,
        ...resCamel,
        id,
        flowType: resolvedFlowType,
        createdById: originalCreatorId || data.createdById || '',
        createdByName: originalCreatorName || data.createdByName || '',
        notes: (res?.notes || data.notes || '').replace(/\[STATUS:[^\]]+\]/g, '').replace(/\[FLOW:(?:input|output)\]/ig, '').trim(),
        updatedBy: data.updatedBy || '',
        updatedAt: res?.updated_at || new Date().toISOString()
      };
    },
    deleteDocumentTrack: async (id: string, knownFileUrls?: any) => {
      // Dọn dẹp triệt để file đính kèm/hồ sơ khỏi Storage để tránh đầy bộ nhớ
      try {
        let fileUrls = knownFileUrls;
        if (!fileUrls) {
          const { data: docRow } = await supabase.from('document_tracks').select('file_urls').eq('id', id).maybeSingle();
          if (docRow && docRow.file_urls) fileUrls = docRow.file_urls;
        }
        if (fileUrls) {
          const list = Array.isArray(fileUrls) ? fileUrls : parseInvoiceUrls(fileUrls);
          await deleteStorageFiles(list);
        }
      } catch (stErr) {
        console.warn('[Storage] Cảnh báo lỗi dọn dẹp file theo dõi hồ sơ:', stErr);
      }

      try {
        await supabase.from('document_tracks').delete().eq('id', id);
      } catch {
        // Ignore
      }
      return { success: true };
    },
  },
  fieldLogs: {
    getAll: async () => {
      const companyId = getCurrentCompanyId();
      let query = supabase.from('field_logs').select('*').order('created_at', { ascending: false }).limit(500);
      if (companyId) {
        query = query.eq('company_id', companyId);
      }
      const { data, error } = await query;
      if (error) throw error;
      return (data || []).map((d: any) => ({
        id: d.id,
        projectCode: d.project_code,
        note: d.notes,
        images: d.photos || [],
        timestamp: d.created_at,
        taskId: d.task_id,
        createdById: d.created_by_id || d.created_by || '',
        createdByName: d.created_by_name || d.created_by || d.updated_by || '',
        updatedBy: d.updated_by || d.created_by_name || d.created_by || '',
        updatedAt: d.updated_at || '',
      }));
    },
    create: async (data: any) => {
      const creatorName = data.createdByName || data.createdById || data.updatedBy || '';
      const payload: any = {
        project_code: data.projectCode,
        notes: data.note,
        photos: data.images || [],
        task_id: data.taskId || null,
        created_by: creatorName || null,
      };
      if (data.timestamp) {
        payload.created_at = data.timestamp;
      }
      try {
        const { data: result, error } = await supabase.from('field_logs').insert(payload).select().single();
        if (error) {
          delete payload.created_by;
          const { data: fbResult, error: fbError } = await supabase.from('field_logs').insert(payload).select().single();
          if (fbError) throw fbError;
          return {
            id: fbResult.id,
            projectCode: fbResult.project_code,
            note: fbResult.notes,
            images: fbResult.photos || [],
            timestamp: fbResult.created_at,
            taskId: fbResult.task_id,
            createdById: data.createdById || '',
            createdByName: data.createdByName || '',
            updatedBy: fbResult.updated_by || '',
            updatedAt: fbResult.updated_at || '',
          };
        }
        return {
          id: result.id,
          projectCode: result.project_code,
          note: result.notes,
          images: result.photos || [],
          timestamp: result.created_at,
          taskId: result.task_id,
          createdById: data.createdById || result.created_by || '',
          createdByName: data.createdByName || result.created_by || '',
          updatedBy: result.updated_by || '',
          updatedAt: result.updated_at || '',
        };
      } catch (err) {
        throw err;
      }
    },
    delete: async (id: string) => {
      const { data } = await supabase.from('field_logs').select('photos').eq('id', id).single();
      if (data && data.photos && data.photos.length > 0) {
        await deleteStorageFiles(data.photos);
      }
      const { error } = await supabase.from('field_logs').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
    update: async (id: string, data: any) => {
      const payload: any = {};
      if (data.note !== undefined) payload.notes = data.note;
      if (data.taskId !== undefined) payload.task_id = data.taskId || null;
      if (data.timestamp !== undefined) payload.created_at = data.timestamp;
      if (data.images || data.existingImages) {
        payload.photos = [...(data.existingImages || []), ...(data.images || [])];
        const { data: oldData } = await supabase.from('field_logs').select('photos').eq('id', id).single();
        if (oldData && oldData.photos) {
           const removed = oldData.photos.filter((url: any) => !payload.photos.includes(url));
           if (removed.length > 0) {
              await deleteStorageFiles(removed);
           }
        }
      }
      const audit = getCurrentAuditPayload();
      payload.updated_by = data.updatedBy || audit.updated_by;
      payload.updated_at = new Date().toISOString();
      const { data: result, error } = await supabase.from('field_logs').update(payload).eq('id', id).select().single();
      if (error) {
        // Fallback without updated_by column if not migrated
        delete payload.updated_by;
        delete payload.updated_at;
        const { data: fbResult, error: fbError } = await supabase.from('field_logs').update(payload).eq('id', id).select().single();
        if (fbError) throw fbError;
        return {
          id: fbResult.id,
          projectCode: fbResult.project_code,
          note: fbResult.notes,
          images: fbResult.photos || [],
          timestamp: fbResult.created_at,
          taskId: fbResult.task_id,
          createdById: fbResult.created_by_id || data.createdById || fbResult.created_by || '',
          createdByName: fbResult.created_by_name || data.createdByName || fbResult.created_by || '',
          updatedBy: data.updatedBy || audit.updated_by,
          updatedAt: new Date().toISOString(),
        };
      }
      return {
        id: result.id,
        projectCode: result.project_code,
        note: result.notes,
        images: result.photos || [],
        timestamp: result.created_at,
        taskId: result.task_id,
        createdById: result.created_by_id || data.createdById || result.created_by || '',
        createdByName: result.created_by_name || data.createdByName || result.created_by || '',
        updatedBy: result.updated_by || data.updatedBy || audit.updated_by,
        updatedAt: result.updated_at || new Date().toISOString(),
      };
    },
  },

  notifications: {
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
        timestamp: nowIso
      };

      // The production `notifications` table only has title/message/type/icon/read/timestamp.
      // Inserting `link`/`sender_*` fails with 400, which previously made the notification exist ONLY in the
      // sender's browser (so the assigner never received it). Try full columns first, then fall back to
      // packing link + sender into a hidden meta suffix of the message that getAll() unpacks.
      const metaSuffix = (link || senderId || senderName)
        ? `\u200B[[META:${encodeURIComponent(JSON.stringify({ l: link, s: senderId, n: senderName }))}]]`
        : '';
      const attempts: any[] = [
        { ...basePayload, link, ...(senderId ? { sender_id: senderId } : {}), ...(senderName ? { sender_name: senderName } : {}) },
        { ...basePayload, message: `${data.message}${metaSuffix}` },
        { ...basePayload }
      ];

      for (let i = notifInsertStartIdx; i < attempts.length; i++) {
        try {
          const { data: result, error } = await supabase.from('notifications').insert(attempts[i]).select().single();
          if (error || !result) continue;
          notifInsertStartIdx = i;
          const row = parseNotificationMeta(toCamelCase(result));
          return { ...row, link: row.link || link, senderId: row.senderId || senderId, senderName: row.senderName || senderName };
        } catch {
          // try next attempt
        }
      }
      console.warn('Notification insert failed on all attempts, keeping local copy only');
      return {
        id: 'notif-' + Date.now(),
        ...data,
        read: false,
        timestamp: nowIso
      };
    },
    getAll: async () => {
      try {
        const companyId = getCurrentCompanyId();
        let query = supabase.from('notifications').select('*').order('timestamp', { ascending: false }).limit(50);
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
      const { error } = await supabase.from('notifications').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      if (error) {
        // Fallback delete all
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
    }
  },
  attendance: {
    getAll: async () => {
      try {
        let { data, error } = await supabase
          .from('activity_logs')
          .select('*')
          .eq('icon', 'ATTENDANCE_SESSION')
          .order('timestamp', { ascending: false })
          .limit(300);

        if (error) {
          const res = await supabase
            .from('activity_logs')
            .select('*')
            .eq('icon', 'ATTENDANCE_SESSION')
            .limit(300);
          data = res.data;
          error = res.error;
        }

        if (error) return [];

        return (data || []).map(row => {
          try {
            const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
            return { ...payload, id: row.id };
          } catch { return null; }
        }).filter(Boolean);
      } catch (err) {
        return [];
      }
    },
    getByUser: async (userId: string, userName?: string) => {
      try {
        const allLogs = await api.attendance.getAll();
        return allLogs.filter((l: any) => {
          if (!l) return false;
          const matchId = String(l.userId || '') === String(userId || '');
          const matchName = userName && l.userName && l.userName.trim().toLowerCase() === userName.trim().toLowerCase();
          return matchId || matchName;
        });
      } catch (err) {
        console.error('[Attendance] Failed to fetch user logs:', err);
        return [];
      }
    },
    getToday: async (userId: string, userName?: string) => {
      try {
        const logs = await api.attendance.getByUser(userId, userName);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return logs.filter((l: any) => new Date(l.checkInTime) >= today);
      } catch {
        return [];
      }
    },
    checkIn: async (input: { 
      userId: string; 
      userName: string; 
      projectId?: string; 
      projectName?: string; 
      checkInImage?: string; 
      notes?: string; 
      checkInTime?: string;
      attendanceType?: 'time' | 'shift';
      workLocationType?: 'office' | 'field' | 'remote';
      shiftId?: string;
      shiftName?: string;
      shiftStatus?: 'on_time' | 'late' | 'early' | 'normal';
      shiftLateMinutes?: number;
      checkInLat?: number;
      checkInLng?: number;
      checkInLocationName?: string;
      checkInDistanceMeters?: number;
      checkInWithinRadius?: boolean;
    }) => {
      const payloadData = {
        userId: input.userId,
        userName: input.userName,
        projectId: input.projectId || null,
        projectName: input.projectName || null,
        checkInTime: input.checkInTime || new Date().toISOString(),
        checkOutTime: null,
        checkInImage: input.checkInImage || null,
        checkOutImage: null,
        notes: input.notes || null,
        attendanceType: input.attendanceType || 'time',
        workLocationType: input.workLocationType || 'office',
        shiftId: input.shiftId || null,
        shiftName: input.shiftName || null,
        shiftStatus: input.shiftStatus || 'normal',
        shiftLateMinutes: input.shiftLateMinutes || 0,
        checkInLat: input.checkInLat || null,
        checkInLng: input.checkInLng || null,
        checkInLocationName: input.checkInLocationName || null,
        checkInDistanceMeters: input.checkInDistanceMeters || null,
        checkInWithinRadius: input.checkInWithinRadius !== undefined ? input.checkInWithinRadius : null,
      };
      const payload: any = {
        user: input.userName,
        project: input.projectName || '',
        icon: 'ATTENDANCE_SESSION',
        action: JSON.stringify(payloadData),
        timestamp: payloadData.checkInTime,
      };
      let { data, error } = await supabase.from('activity_logs').insert(payload).select().single();
      if (error) {
        delete payload.timestamp;
        payload.created_at = payloadData.checkInTime;
        const retry = await supabase.from('activity_logs').insert(payload).select().single();
        if (retry.error) {
          delete payload.created_at;
          const retry2 = await supabase.from('activity_logs').insert(payload).select().single();
          data = retry2.data;
        } else {
          data = retry.data;
        }
      }

      // Phát tín hiệu broadcast tức thì cho các tab & thiết bị khác (iPad, Windows, Web)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
      }
      import('./realtimeStore').then(({ broadcastRealtimeSync }) => {
        broadcastRealtimeSync('activity_logs');
      }).catch(() => {});

      return { id: data?.id || `att-${Date.now()}`, ...payloadData } as any;
    },
    checkOut: async (id: string, input: { 
      checkOutImage?: string; 
      notes?: string;
      checkOutLat?: number;
      checkOutLng?: number;
      checkOutLocationName?: string;
      checkOutDistanceMeters?: number;
      checkOutWithinRadius?: boolean;
    }) => {
      const { data: row, error: fetchErr } = await supabase.from('activity_logs').select('action').eq('id', id).maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) throw new Error('Không tìm thấy bản ghi.');
      const payloadData = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
      payloadData.checkOutTime = new Date().toISOString();
      if (input.checkOutImage) payloadData.checkOutImage = input.checkOutImage;
      if (input.notes) payloadData.notes = payloadData.notes ? payloadData.notes + ' | ' + input.notes : input.notes;
      if (input.checkOutLat !== undefined) payloadData.checkOutLat = input.checkOutLat;
      if (input.checkOutLng !== undefined) payloadData.checkOutLng = input.checkOutLng;
      if (input.checkOutLocationName) payloadData.checkOutLocationName = input.checkOutLocationName;
      if (input.checkOutDistanceMeters !== undefined) payloadData.checkOutDistanceMeters = input.checkOutDistanceMeters;
      if (input.checkOutWithinRadius !== undefined) payloadData.checkOutWithinRadius = input.checkOutWithinRadius;
      
      const { data, error } = await supabase.from('activity_logs').update({ action: JSON.stringify(payloadData) }).eq('id', id).select().single();
      if (error) throw error;

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
      }
      import('./realtimeStore').then(({ broadcastRealtimeSync }) => {
        broadcastRealtimeSync('activity_logs');
      }).catch(() => {});

      return { id: data.id, ...payloadData } as any;
    },
    getConfig: async (): Promise<AttendanceConfig> => {
      try {
        const { data, error } = await supabase
          .from('activity_logs')
          .select('id, action, timestamp')
          .eq('icon', 'ATTENDANCE_CONFIG')
          .order('timestamp', { ascending: false })
          .limit(1);
        if (!error && data && data.length > 0) {
          const row = data[0];
          const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
          return {
            ...DEFAULT_ATTENDANCE_CONFIG,
            ...payload,
            shifts: Array.isArray(payload.shifts) && payload.shifts.length > 0 ? payload.shifts : DEFAULT_ATTENDANCE_CONFIG.shifts,
            locations: Array.isArray(payload.locations) && payload.locations.length > 0 ? payload.locations : DEFAULT_ATTENDANCE_CONFIG.locations,
          };
        }
      } catch (err) {
        console.warn('[AttendanceConfig] Lỗi đọc cấu hình chấm công từ cloud:', err);
      }
      return DEFAULT_ATTENDANCE_CONFIG;
    },
    saveConfig: async (config: AttendanceConfig, updatedBy?: string): Promise<AttendanceConfig> => {
      try {
        const companyId = getCurrentCompanyId();
        const payloadData = {
          ...config,
          updatedAt: new Date().toISOString(),
          updatedBy: updatedBy || 'Admin'
        };
        const payload: any = {
          user: updatedBy || 'Admin',
          project: 'SYSTEM_SETTINGS',
          icon: 'ATTENDANCE_CONFIG',
          action: JSON.stringify(payloadData),
          timestamp: payloadData.updatedAt
        };
        if (companyId) payload.company_id = companyId;

        let { error } = await supabase.from('activity_logs').insert(payload);
        if (error) {
          delete payload.company_id;
          await supabase.from('activity_logs').insert(payload);
        }
        return payloadData;
      } catch (err) {
        console.error('[AttendanceConfig] Lỗi lưu cấu hình chấm công:', err);
        throw err;
      }
    },
    delete: async (id: string) => {
      try {
        const { data } = await supabase.from('activity_logs').select('action').eq('id', id).maybeSingle();
        if (data && data.action) {
          const urls = extractStorageUrlsFromRaw(data.action);
          if (urls.length > 0) await deleteStorageFiles(urls);
        }
      } catch (stErr) {
        console.warn('[Storage] Cảnh báo lỗi dọn dẹp ảnh chấm công:', stErr);
      }
      const { error } = await supabase.from('activity_logs').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    }
  },

  leaves: {
    getAll: async () => {
      try {
        await ensureAuthSession();
        let { data, error } = await supabase
          .from('activity_logs')
          .select('*')
          .eq('icon', 'LEAVE_REQUEST')
          .order('timestamp', { ascending: false })
          .limit(300);

        if (error) {
          const res = await supabase
            .from('activity_logs')
            .select('*')
            .eq('icon', 'LEAVE_REQUEST')
            .limit(300);
          data = res.data;
          error = res.error;
        }

        if (error) return [];

        return (data || []).map(row => {
          try {
            const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
            return { ...payload, id: row.id };
          } catch { return null; }
        }).filter(Boolean);
      } catch (err) {
        return [];
      }
    },
    getByUser: async (userId: string, userName?: string) => {
      try {
        const allLeaves = await api.leaves.getAll();
        return allLeaves.filter((l: any) => {
          if (!l) return false;
          const matchId = String(l.userId || '') === String(userId || '');
          const matchName = userName && l.userName && l.userName.trim().toLowerCase() === userName.trim().toLowerCase();
          const matchFollower = Array.isArray(l.followerIds) && (l.followerIds.includes(userId) || (userName && l.followerNames?.includes(userName)));
          return matchId || matchName || matchFollower;
        });
      } catch (err) {
        console.error('[Leaves] Failed to fetch user leaves:', err);
        return [];
      }
    },
    create: async (input: {
      userId: string;
      userName: string;
      leaveType: string;
      startDate: string;
      endDate: string;
      totalDays: number;
      session?: string;
      reason: string;
      step1ReviewerId?: string;
      step1ReviewerName?: string;
      step2ReviewerId?: string;
      step2ReviewerName?: string;
      followerIds?: string[];
      followerNames?: string[];
    }) => {
      const payloadData: any = {
        userId: input.userId,
        userName: input.userName,
        leaveType: input.leaveType,
        startDate: input.startDate,
        endDate: input.endDate,
        totalDays: input.totalDays,
        session: input.session || 'ALL_DAY',
        reason: input.reason,
        status: input.step1ReviewerId ? 'PENDING_STEP1' : 'PENDING',
        step1ReviewerId: input.step1ReviewerId || null,
        step1ReviewerName: input.step1ReviewerName || null,
        step2ReviewerId: input.step2ReviewerId || null,
        step2ReviewerName: input.step2ReviewerName || null,
        followerIds: input.followerIds || [],
        followerNames: input.followerNames || [],
        createdAt: new Date().toISOString(),
      };
      const payload: any = {
        user: input.userName,
        project: 'Tài khoản',
        icon: 'LEAVE_REQUEST',
        action: JSON.stringify(payloadData),
        timestamp: payloadData.createdAt,
      };
      let { data, error } = await supabase.from('activity_logs').insert(payload).select().single();
      if (error) {
        if (error.code === 'PGRST204' || String(error.message).includes('created_at') || String(error.message).includes('timestamp')) {
          delete payload.timestamp;
          payload.created_at = payloadData.createdAt;
          const retry = await supabase.from('activity_logs').insert(payload).select().single();
          data = retry.data;
          error = retry.error;
        }
      }
      return { id: data?.id || `leave-${Date.now()}`, ...payloadData } as any;
    },
    update: async (id: string, updates: Record<string, any>) => {
      const { data: row, error: fetchErr } = await supabase.from('activity_logs').select('action').eq('id', id).maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) throw new Error('Không tìm thấy đơn xin nghỉ.');
      const payloadData = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
      const nextPayload = {
        ...payloadData,
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      const { data, error } = await supabase
        .from('activity_logs')
        .update({ action: JSON.stringify(nextPayload) })
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
      }
      import('./realtimeStore').then(({ broadcastRealtimeSync }) => {
        broadcastRealtimeSync('activity_logs');
      }).catch(() => {});
      return { id: data.id, ...nextPayload } as any;
    },
    review: async (id: string, reviewData: {
      status: 'APPROVED_STEP1' | 'APPROVED' | 'REJECTED';
      reviewerId: string;
      reviewerName: string;
      reviewNote?: string;
      step?: 1 | 2;
    }) => {
      const { data: row, error: fetchErr } = await supabase.from('activity_logs').select('action').eq('id', id).maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) throw new Error('Không tìm thấy bản ghi.');
      const payloadData = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
      payloadData.status = reviewData.status;

      if (reviewData.step === 1) {
        payloadData.step1ReviewerId = reviewData.reviewerId;
        payloadData.step1ReviewerName = reviewData.reviewerName;
        payloadData.step1ReviewNote = reviewData.reviewNote || '';
        payloadData.step1ReviewedAt = new Date().toISOString();
      } else {
        payloadData.step2ReviewerId = reviewData.reviewerId;
        payloadData.step2ReviewerName = reviewData.reviewerName;
        payloadData.step2ReviewNote = reviewData.reviewNote || '';
        payloadData.step2ReviewedAt = new Date().toISOString();
      }

      // Legacy fallback
      payloadData.reviewerId = reviewData.reviewerId;
      payloadData.reviewerName = reviewData.reviewerName;
      if (reviewData.reviewNote) payloadData.reviewNote = reviewData.reviewNote;

      const { data, error } = await supabase.from('activity_logs').update({ action: JSON.stringify(payloadData) }).eq('id', id).select().single();
      if (error) throw error;

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
      }
      import('./realtimeStore').then(({ broadcastRealtimeSync }) => {
        broadcastRealtimeSync('activity_logs');
      }).catch(() => {});

      return { id: data.id, ...payloadData } as any;
    },
    delete: async (id: string) => {
      try {
        const { data } = await supabase.from('activity_logs').select('action').eq('id', id).maybeSingle();
        if (data && data.action) {
          const urls = extractStorageUrlsFromRaw(data.action);
          if (urls.length > 0) await deleteStorageFiles(urls);
        }
      } catch (stErr) {
        console.warn('[Storage] Cảnh báo lỗi dọn dẹp ảnh chấm công:', stErr);
      }
      const { error } = await supabase.from('activity_logs').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    }
  },

  adjustments: {
    getAll: async () => {
      try {
        await ensureAuthSession();
        let { data, error } = await supabase
          .from('activity_logs')
          .select('*')
          .eq('icon', 'ADJUSTMENT_REQUEST')
          .order('timestamp', { ascending: false })
          .limit(300);

        if (error) {
          const res = await supabase
            .from('activity_logs')
            .select('*')
            .eq('icon', 'ADJUSTMENT_REQUEST')
            .limit(300);
          data = res.data;
          error = res.error;
        }

        if (error) return [];

        return (data || []).map(row => {
          try {
            const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
            return { ...payload, id: row.id };
          } catch { return null; }
        }).filter(Boolean);
      } catch (err) {
        return [];
      }
    },
    getByUser: async (userId: string, userName?: string) => {
      try {
        const all = await api.adjustments.getAll();
        return all.filter((a: any) => {
          if (!a) return false;
          const matchId = String(a.userId || '') === String(userId || '');
          const matchName = userName && a.userName && a.userName.trim().toLowerCase() === userName.trim().toLowerCase();
          const matchFollower = Array.isArray(a.followerIds) && (a.followerIds.includes(userId) || (userName && a.followerNames?.includes(userName)));
          return matchId || matchName || matchFollower;
        });
      } catch (err) {
        console.error('[Adjustments] Failed to fetch user adjustments:', err);
        return [];
      }
    },
    create: async (input: {
      userId: string;
      userName: string;
      userTitle?: string;
      projectId?: string;
      projectName?: string;
      adjustmentDate: string;
      adjustmentType: string;
      checkInTime?: string;
      checkOutTime?: string;
      reason: string;
      status?: string;
      step1ReviewerId?: string;
      step1ReviewerName?: string;
      step2ReviewerId?: string;
      step2ReviewerName?: string;
      followerIds?: string[];
      followerNames?: string[];
      createdAt?: string;
    }) => {
      const payloadData: any = {
        userId: input.userId,
        userName: input.userName,
        userTitle: input.userTitle || null,
        projectId: input.projectId || null,
        projectName: input.projectName || null,
        adjustmentDate: input.adjustmentDate,
        adjustmentType: input.adjustmentType,
        checkInTime: input.checkInTime || null,
        checkOutTime: input.checkOutTime || null,
        reason: input.reason,
        status: input.status || (input.step1ReviewerId ? 'PENDING_STEP1' : 'PENDING'),
        step1ReviewerId: input.step1ReviewerId || null,
        step1ReviewerName: input.step1ReviewerName || null,
        step2ReviewerId: input.step2ReviewerId || null,
        step2ReviewerName: input.step2ReviewerName || null,
        followerIds: input.followerIds || [],
        followerNames: input.followerNames || [],
        createdAt: input.createdAt || new Date().toISOString(),
      };
      const payload: any = {
        user: input.userName,
        project: input.projectName || 'Chấm công bù',
        icon: 'ADJUSTMENT_REQUEST',
        action: JSON.stringify(payloadData),
        timestamp: payloadData.createdAt,
      };
      let { data, error } = await supabase.from('activity_logs').insert(payload).select().single();
      if (error) {
        if (error.code === 'PGRST204' || String(error.message).includes('created_at') || String(error.message).includes('timestamp')) {
          delete payload.timestamp;
          payload.created_at = payloadData.createdAt;
          const retry = await supabase.from('activity_logs').insert(payload).select().single();
          data = retry.data;
          error = retry.error;
        }
      }
      return { id: data?.id || `adj-${Date.now()}`, ...payloadData } as any;
    },
    update: async (id: string, updates: Record<string, any>) => {
      const { data: row, error: fetchErr } = await supabase.from('activity_logs').select('action').eq('id', id).maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) throw new Error('Không tìm thấy yêu cầu bù công.');
      const payloadData = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
      const nextPayload = {
        ...payloadData,
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      const { data, error } = await supabase
        .from('activity_logs')
        .update({ action: JSON.stringify(nextPayload) })
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
      }
      import('./realtimeStore').then(({ broadcastRealtimeSync }) => {
        broadcastRealtimeSync('activity_logs');
      }).catch(() => {});
      return { id: data.id, ...nextPayload } as any;
    },
    review: async (id: string, reviewData: {
      status: 'APPROVED_STEP1' | 'APPROVED' | 'REJECTED';
      reviewerId: string;
      reviewerName: string;
      reviewNote?: string;
      step?: 1 | 2;
    }) => {
      const { data: row, error: fetchErr } = await supabase.from('activity_logs').select('action').eq('id', id).maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) throw new Error('Không tìm thấy bản ghi.');
      const payloadData = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
      payloadData.status = reviewData.status;

      if (reviewData.step === 1) {
        payloadData.step1ReviewerId = reviewData.reviewerId;
        payloadData.step1ReviewerName = reviewData.reviewerName;
        payloadData.step1ReviewNote = reviewData.reviewNote || '';
        payloadData.step1ReviewedAt = new Date().toISOString();
      } else {
        payloadData.step2ReviewerId = reviewData.reviewerId;
        payloadData.step2ReviewerName = reviewData.reviewerName;
        payloadData.step2ReviewNote = reviewData.reviewNote || '';
        payloadData.step2ReviewedAt = new Date().toISOString();
      }

      payloadData.updatedAt = new Date().toISOString();
      payloadData.updatedBy = reviewData.reviewerName;

      const { data, error } = await supabase.from('activity_logs').update({ action: JSON.stringify(payloadData) }).eq('id', id).select().single();
      if (error) throw error;

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
      }
      import('./realtimeStore').then(({ broadcastRealtimeSync }) => {
        broadcastRealtimeSync('activity_logs');
      }).catch(() => {});

      return { id: data.id, ...payloadData } as any;
    },
    delete: async (id: string) => {
      try {
        const { data } = await supabase.from('activity_logs').select('action').eq('id', id).maybeSingle();
        if (data && data.action) {
          const urls = extractStorageUrlsFromRaw(data.action);
          if (urls.length > 0) await deleteStorageFiles(urls);
        }
      } catch (stErr) {
        console.warn('[Storage] Cảnh báo lỗi dọn dẹp ảnh chấm công:', stErr);
      }
      const { error } = await supabase.from('activity_logs').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    }
  },

  payroll: {
    getAll: async (month?: number, year?: number): Promise<MonthlyPayrollItem[]> => {
      try {
        let { data, error } = await supabase
          .from('activity_logs')
          .select('*')
          .eq('icon', 'PAYROLL_CONFIRMATION')
          .order('timestamp', { ascending: false })
          .limit(500);

        let cloudList: MonthlyPayrollItem[] = [];
        if (!error && Array.isArray(data)) {
          cloudList = data.map(row => {
            try {
              const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
              return { ...payload, id: row.id, cloudId: row.id };
            } catch { return null; }
          }).filter(Boolean);
        }

        // Đọc thêm từ localStorage fallback để đảm bảo dữ liệu ký không bị mất
        let localList: MonthlyPayrollItem[] = [];
        try {
          const raw = localStorage.getItem('titsmart_payroll_confirmations');
          localList = raw ? JSON.parse(raw) : [];
        } catch {}

        const mergedMap = new Map<string, MonthlyPayrollItem>();
        localList.forEach(item => {
          const key = `${item.userId}_${item.year}_${item.month}`;
          mergedMap.set(key, item);
        });

        cloudList.forEach(item => {
          const key = `${item.userId}_${item.year}_${item.month}`;
          const local = mergedMap.get(key);
          if (!local || (item.updatedAt && (!local.updatedAt || new Date(item.updatedAt) >= new Date(local.updatedAt)))) {
            mergedMap.set(key, item);
          }
        });

        let list = Array.from(mergedMap.values());
        if (year) {
          list = list.filter(item => item.year === year);
        }
        if (month) {
          list = list.filter(item => item.month === month);
        }
        return list;
      } catch (err) {
        console.error('[Payroll] Lỗi tải danh sách xác nhận bảng lương:', err);
        try {
          const raw = localStorage.getItem('titsmart_payroll_confirmations');
          let list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
          if (year) list = list.filter(item => item.year === year);
          if (month) list = list.filter(item => item.month === month);
          return list;
        } catch {
          return [];
        }
      }
    },

    getByUser: async (userId: string, month?: number, year?: number): Promise<MonthlyPayrollItem | null> => {
      try {
        const all = await api.payroll.getAll(month, year);
        return all.find(item => String(item.userId) === String(userId)) || null;
      } catch (err) {
        console.error('[Payroll] Lỗi tìm phiếu lương nhân sự:', err);
        return null;
      }
    },

    save: async (item: MonthlyPayrollItem, updatedBy?: string): Promise<MonthlyPayrollItem> => {
      const nowIso = new Date().toISOString();
      const payloadData: MonthlyPayrollItem = {
        ...item,
        updatedAt: nowIso,
        updatedBy: updatedBy || item.userName || 'System'
      };

      // Đồng bộ ngay vào localStorage để đảm bảo tính sẵn sàng
      try {
        const raw = localStorage.getItem('titsmart_payroll_confirmations');
        const list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
        const idx = list.findIndex(p =>
          (p.id && item.id && p.id === item.id) ||
          (String(p.userId) === String(item.userId) && p.month === item.month && p.year === item.year)
        );
        if (idx >= 0) {
          list[idx] = payloadData;
        } else {
          list.unshift(payloadData);
        }
        localStorage.setItem('titsmart_payroll_confirmations', JSON.stringify(list));
      } catch (stErr) {
        console.warn('[Payroll] Failed to save to localStorage:', stErr);
      }

      try {
        const companyId = getCurrentCompanyId();

        // Tìm bản ghi hiện có trên Supabase
        let existingId: string | null = null;
        if (item.id && UUID_RE.test(item.id)) {
          existingId = item.id;
        }

        if (!existingId) {
          const { data: existingRows } = await supabase
            .from('activity_logs')
            .select('id, action')
            .eq('icon', 'PAYROLL_CONFIRMATION')
            .limit(500);

          const existing = (existingRows || []).find(r => {
            try {
              const p = typeof r.action === 'string' ? JSON.parse(r.action) : r.action;
              return String(p.userId) === String(item.userId) && p.month === item.month && p.year === item.year;
            } catch { return false; }
          });
          if (existing?.id) {
            existingId = existing.id;
          }
        }

        if (existingId) {
          // Cập nhật bản ghi hiện có
          const updatePayload: any = {
            user: item.userName,
            user_name: item.userName,
            project: `PAYROLL_${item.year}_${item.month}`,
            action: JSON.stringify(payloadData),
            timestamp: payloadData.updatedAt
          };

          let { data, error } = await supabase
            .from('activity_logs')
            .update(updatePayload)
            .eq('id', existingId)
            .select()
            .maybeSingle();

          if (error) {
            delete updatePayload.timestamp;
            updatePayload.created_at = payloadData.updatedAt;
            const res = await supabase.from('activity_logs').update(updatePayload).eq('id', existingId).select().maybeSingle();
            data = res.data;
          }

          const finalItem: MonthlyPayrollItem = {
            ...payloadData,
            id: data?.id || existingId,
            cloudId: data?.id || existingId
          };

          try {
            const raw = localStorage.getItem('titsmart_payroll_confirmations');
            const list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
            const idx = list.findIndex(p =>
              (p.id && (p.id === existingId || p.id === item.id)) ||
              (String(p.userId) === String(item.userId) && p.month === item.month && p.year === item.year)
            );
            if (idx >= 0) list[idx] = finalItem;
            else list.unshift(finalItem);
            localStorage.setItem('titsmart_payroll_confirmations', JSON.stringify(list));
          } catch {}

          return finalItem;
        } else {
          // Thêm mới bản ghi vào Supabase
          const insertPayload: any = {
            user: item.userName,
            user_name: item.userName,
            project: `PAYROLL_${item.year}_${item.month}`,
            icon: 'PAYROLL_CONFIRMATION',
            action: JSON.stringify(payloadData),
            timestamp: payloadData.updatedAt
          };
          if (companyId) insertPayload.company_id = companyId;

          let { data, error } = await supabase.from('activity_logs').insert(insertPayload).select().maybeSingle();
          if (error) {
            delete insertPayload.company_id;
            const res = await supabase.from('activity_logs').insert(insertPayload).select().maybeSingle();
            if (res.error && (res.error.code === 'PGRST204' || String(res.error.message).includes('timestamp'))) {
              delete insertPayload.timestamp;
              insertPayload.created_at = payloadData.updatedAt;
              const res2 = await supabase.from('activity_logs').insert(insertPayload).select().maybeSingle();
              data = res2.data;
            } else {
              data = res.data;
            }
          }

          const finalId = data?.id || item.id || `payroll-${item.year}-${item.month}-${item.userId}`;
          const finalItem: MonthlyPayrollItem = {
            ...payloadData,
            id: finalId,
            cloudId: data?.id
          };

          try {
            const raw = localStorage.getItem('titsmart_payroll_confirmations');
            const list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
            const idx = list.findIndex(p =>
              (p.id && p.id === finalId) ||
              (String(p.userId) === String(item.userId) && p.month === item.month && p.year === item.year)
            );
            if (idx >= 0) list[idx] = finalItem;
            else list.unshift(finalItem);
            localStorage.setItem('titsmart_payroll_confirmations', JSON.stringify(list));
          } catch {}

          return finalItem;
        }
      } catch (err) {
        console.warn('[Payroll] Lỗi lưu cloud, đã lưu local an toàn:', err);
        return payloadData;
      }
    },

    sign: async (
      payrollItemOrId: string | MonthlyPayrollItem,
      signData: {
        signatureImage: string;
        signatureType?: 'draw' | 'quick';
        signedByName: string;
        signedByUserId: string;
      }
    ): Promise<MonthlyPayrollItem> => {
      const nowIso = new Date().toISOString();

      if (typeof payrollItemOrId === 'object' && payrollItemOrId !== null) {
        const updatedItem: MonthlyPayrollItem = {
          ...payrollItemOrId,
          signatureStatus: 'signed',
          signatureImage: signData.signatureImage,
          signatureType: signData.signatureType || 'draw',
          signedByName: signData.signedByName,
          signedByUserId: signData.signedByUserId,
          signedAt: nowIso,
          updatedAt: nowIso,
          updatedBy: signData.signedByName,
        };
        try {
          const { data: rpcRes, error: rpcErr } = await supabase.rpc('sign_payroll_confirmation', {
            p_user_id: String(payrollItemOrId.userId),
            p_month: Number(payrollItemOrId.month),
            p_year: Number(payrollItemOrId.year),
            p_payload: updatedItem,
          });
          if (!rpcErr && rpcRes) {
            return rpcRes as MonthlyPayrollItem;
          }
          if (rpcErr && !/Could not find the function|does not exist|PGRST202/i.test(String(rpcErr.message || ''))) {
            throw new Error(rpcErr.message);
          }
        } catch (rpcCatch: any) {
          if (rpcCatch?.message && !/Could not find the function|does not exist|PGRST202/i.test(String(rpcCatch.message))) {
            throw rpcCatch;
          }
        }
        return await api.payroll.save(updatedItem, signData.signedByName);
      }

      const payrollId = String(payrollItemOrId);
      const allPayrolls = await api.payroll.getAll();
      const existing = allPayrolls.find(p => p.id === payrollId || (p as any).cloudId === payrollId);

      if (existing) {
        const updatedItem: MonthlyPayrollItem = {
          ...existing,
          signatureStatus: 'signed',
          signatureImage: signData.signatureImage,
          signatureType: signData.signatureType || 'draw',
          signedByName: signData.signedByName,
          signedByUserId: signData.signedByUserId,
          signedAt: nowIso,
          updatedAt: nowIso,
          updatedBy: signData.signedByName,
        };
        return await api.payroll.save(updatedItem, signData.signedByName);
      }

      if (UUID_RE.test(payrollId)) {
        const { data: row } = await supabase.from('activity_logs').select('action').eq('id', payrollId).maybeSingle();
        if (row) {
          const payloadData = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
          const updatedItem: MonthlyPayrollItem = {
            ...payloadData,
            id: payrollId,
            signatureStatus: 'signed',
            signatureImage: signData.signatureImage,
            signatureType: signData.signatureType || 'draw',
            signedByName: signData.signedByName,
            signedByUserId: signData.signedByUserId,
            signedAt: nowIso,
            updatedAt: nowIso,
            updatedBy: signData.signedByName,
          };
          return await api.payroll.save(updatedItem, signData.signedByName);
        }
      }

      throw new Error('Không tìm thấy bản ghi bảng lương để ký xác nhận');
    },

    dispute: async (
      payrollItemOrId: string | MonthlyPayrollItem,
      disputeData: {
        disputeNote: string;
        userId: string;
        userName: string;
      }
    ): Promise<MonthlyPayrollItem> => {
      const nowIso = new Date().toISOString();

      if (typeof payrollItemOrId === 'object' && payrollItemOrId !== null) {
        const updatedItem: MonthlyPayrollItem = {
          ...payrollItemOrId,
          signatureStatus: 'disputed',
          disputeNote: disputeData.disputeNote,
          disputedAt: nowIso,
          updatedAt: nowIso,
          updatedBy: disputeData.userName,
        };
        return await api.payroll.save(updatedItem, disputeData.userName);
      }

      const payrollId = String(payrollItemOrId);
      const allPayrolls = await api.payroll.getAll();
      const existing = allPayrolls.find(p => p.id === payrollId || (p as any).cloudId === payrollId);

      if (existing) {
        const updatedItem: MonthlyPayrollItem = {
          ...existing,
          signatureStatus: 'disputed',
          disputeNote: disputeData.disputeNote,
          disputedAt: nowIso,
          updatedAt: nowIso,
          updatedBy: disputeData.userName,
        };
        return await api.payroll.save(updatedItem, disputeData.userName);
      }

      if (UUID_RE.test(payrollId)) {
        const { data: row } = await supabase.from('activity_logs').select('action').eq('id', payrollId).maybeSingle();
        if (row) {
          const payloadData = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
          const updatedItem: MonthlyPayrollItem = {
            ...payloadData,
            id: payrollId,
            signatureStatus: 'disputed',
            disputeNote: disputeData.disputeNote,
            disputedAt: nowIso,
            updatedAt: nowIso,
            updatedBy: disputeData.userName,
          };
          return await api.payroll.save(updatedItem, disputeData.userName);
        }
      }

      throw new Error('Không tìm thấy bản ghi bảng lương để gửi phản hồi');
    },

    resolveDispute: async (
      payrollItemOrId: string | MonthlyPayrollItem,
      resolution: {
        adminResolutionNote: string;
        approvedBy: string;
        updatedPayrollData?: Partial<MonthlyPayrollItem>;
      }
    ): Promise<MonthlyPayrollItem> => {
      const nowIso = new Date().toISOString();

      let targetItem: MonthlyPayrollItem | null = null;
      if (typeof payrollItemOrId === 'object' && payrollItemOrId !== null) {
        targetItem = { ...payrollItemOrId };
      } else {
        const payrollId = String(payrollItemOrId);
        const allPayrolls = await api.payroll.getAll();
        targetItem = allPayrolls.find(p => p.id === payrollId || (p as any).cloudId === payrollId) || null;
        if (!targetItem && UUID_RE.test(payrollId)) {
          const { data: row } = await supabase.from('activity_logs').select('action').eq('id', payrollId).maybeSingle();
          if (row) {
            targetItem = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
            if (targetItem) targetItem.id = payrollId;
          }
        }
      }

      if (!targetItem) {
        throw new Error('Không tìm thấy bản ghi bảng lương để xử lý khiếu nại');
      }

      if (resolution.updatedPayrollData) {
        Object.assign(targetItem, resolution.updatedPayrollData);
      }
      targetItem.signatureStatus = 'pending';
      targetItem.adminResolutionNote = resolution.adminResolutionNote;
      targetItem.disputeResolvedAt = nowIso;
      targetItem.updatedAt = nowIso;
      targetItem.updatedBy = resolution.approvedBy;

      return await api.payroll.save(targetItem, resolution.approvedBy);
    },

    delete: async (id: string) => {
      try {
        const raw = localStorage.getItem('titsmart_payroll_confirmations');
        if (raw) {
          const list: MonthlyPayrollItem[] = JSON.parse(raw);
          const filtered = list.filter(p => p.id !== id && (p as any).cloudId !== id);
          localStorage.setItem('titsmart_payroll_confirmations', JSON.stringify(filtered));
        }
      } catch {}

      if (UUID_RE.test(id)) {
        const { error } = await supabase.from('activity_logs').delete().eq('id', id);
        if (error) throw error;
      }
      return { success: true };
    }
  },

  fundRequests: {
    getAll: async (options?: { page?: number; pageSize?: number }) => {
      try {
        await ensureAuthSession();
        const { mapDbRowToFundRequest } = await import('./fundRequestService');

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
      const { createFundRequestRpc } = await import('./fundRequestService');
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
        const { mapDbRowToFundRequest } = await import('./fundRequestService');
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
      const { reviewFundRequestRpc } = await import('./fundRequestService');

      const rawAmountStr = String(reviewData.actualTransferAmount ?? reviewData.transferAmount ?? '').replace(/[^0-9]/g, '');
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
    }
  },

  paymentRequests: {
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

        let { data, error, count } = await query;
        if (error) {
          let retryQuery = supabase
            .from('activity_logs')
            .select('*', { count: 'exact' })
            .eq('icon', 'PAYMENT_REQUEST')
            .order('timestamp', { ascending: false });

          if (pageSize && pageSize > 0) {
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;
            retryQuery = retryQuery.range(from, to);
          }
          const res = await retryQuery;
          data = res.data;
          error = res.error;
          count = res.count;
        }

        if (error) return [];

        const list: any = (data || []).map(row => {
          try {
            const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
            return { ...payload, id: row.id };
          } catch { return null; }
        }).filter(Boolean);

        list.totalCount = count ?? list.length;
        list.page = page;
        list.pageSize = pageSize;
        return list;
      } catch (err) {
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
      } catch (err) {
        return null;
      }
    },
    create: async (input: Partial<import('../types').PaymentRequest>) => {
      const nowIso = new Date().toISOString();
      const code = input.code || `YCTT-${Date.now().toString().slice(-6)}`;
      const payload: import('../types').PaymentRequest = {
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
            action: input.status === 'DRAFT' ? 'Tạo bản nháp yêu cầu thanh toán' : 'Gửi yêu cầu thanh toán',
            actorId: input.creatorId || '',
            actorName: input.creatorName || 'Người đề nghị',
            actorRole: input.creatorTitle || 'Người đề nghị',
            timestamp: nowIso,
            note: input.note
          }
        ]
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
          icon_color: 'text-emerald-600'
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
    update: async (id: string, updates: Partial<import('../types').PaymentRequest>, auditEntry?: import('../types').PaymentRequestAuditLog) => {
      const { data: existing, error: getErr } = await supabase
        .from('activity_logs')
        .select('*')
        .eq('id', id)
        .single();

      if (getErr || !existing) throw new Error('Không tìm thấy yêu cầu thanh toán');

      const currentPayload = typeof existing.action === 'string' ? JSON.parse(existing.action) : existing.action;
      const history = Array.isArray(currentPayload.history) ? [...currentPayload.history] : [];
      if (auditEntry) {
        history.push(auditEntry);
      }

      const mergedPayload: import('../types').PaymentRequest = {
        ...currentPayload,
        ...updates,
        id,
        history
      };

      if (updates.amount !== undefined || updates.vatAmount !== undefined) {
        mergedPayload.totalAmount = (Number(mergedPayload.amount) || 0) + (Number(mergedPayload.vatAmount) || 0);
      }

      const { error: updateErr } = await supabase
        .from('activity_logs')
        .update({
          action: JSON.stringify(mergedPayload),
          timestamp: new Date().toISOString()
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
    }
  },

  purchaseRequests: {
    getAll: async (options?: { page?: number; pageSize?: number }) => {
      const { mapDbRowToPurchaseRequest } = await import('./purchaseRequestService');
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
          list.sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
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
      const { mapDbRowToPurchaseRequest } = await import('./purchaseRequestService');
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
    create: async (input: Partial<import('../types').PurchaseRequest>) => {
      const { mapDbRowToPurchaseRequest, normalizePurchaseItem, emitPurchaseRequestUpdated } = await import('./purchaseRequestService');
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

      const full = await api.purchaseRequests.getById(createdRow.id);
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
      action: import('./purchaseRequestService').PurchaseTransitionAction;
      expectedVersion?: number;
      note?: string;
      itemsPatch?: any[];
      poData?: any;
    }) => {
      const { transitionPurchaseRequestRpc } = await import('./purchaseRequestService');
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
      const { confirmPurchaseGoodsReceiptRpc } = await import('./purchaseRequestService');
      return confirmPurchaseGoodsReceiptRpc(params);
    },
    update: async (id: string, updates: Partial<import('../types').PurchaseRequest>, auditEntry?: import('../types').PurchaseRequestAuditLog) => {
      const { transitionPurchaseRequestRpc } = await import('./purchaseRequestService');
      const statusToAction: Record<string, import('./purchaseRequestService').PurchaseTransitionAction> = {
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
    }
  },

  directMessages: {
    getAll: async () => {
      try {
        const companyId = getCurrentCompanyId();
        let query = supabase.from('direct_messages').select('*').order('created_at', { ascending: false }).limit(200);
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
      const missingCols = (api.directMessages as any)._missingCols as Set<string> || new Set<string>();
      (api.directMessages as any)._missingCols = missingCols;

      const payload: Record<string, any> = {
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
        const match = msg.match(/Could not find the '([^']+)' column/i) || msg.match(/column "([^"]+)"/i);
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
      } catch (e) {
        // Silent fail if table not present
      }
    }
  },

  customRoleLevels: {
    get: async (): Promise<any[] | null> => {
      try {
        const companyId = getCurrentCompanyId();
        let query = supabase
          .from('activity_logs')
          .select('id, action, timestamp')
          .eq('icon', 'ROLE_LEVELS_CONFIG')
          .order('timestamp', { ascending: false })
          .limit(1);
        if (companyId) {
          query = query.eq('company_id', companyId);
        }
        const { data, error } = await query;

        if (error || !data || data.length === 0) return null;
        const row = data[0];
        const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
        return Array.isArray(payload?.levels) ? payload.levels : null;
      } catch (err) {
        console.warn('[RoleLevels] Could not fetch role levels config:', err);
        return null;
      }
    },

    save: async (levels: any[], updatedBy?: string) => {
      try {
        const companyId = getCurrentCompanyId();
        const payloadData = {
          levels,
          updatedBy: updatedBy || 'Admin',
          updatedAt: new Date().toISOString()
        };

        const payload: any = {
          user: updatedBy || 'Admin',
          project: 'SYSTEM_SETTINGS',
          icon: 'ROLE_LEVELS_CONFIG',
          action: JSON.stringify(payloadData),
          timestamp: payloadData.updatedAt
        };
        if (companyId) {
          payload.company_id = companyId;
        }

        let { error } = await supabase.from('activity_logs').insert(payload);
        if (error) {
          if (error.code === 'PGRST204' || String(error.message).includes('created_at') || String(error.message).includes('timestamp')) {
            delete payload.timestamp;
            payload.created_at = payloadData.updatedAt;
            await supabase.from('activity_logs').insert(payload);
          } else {
            throw error;
          }
        }
        return payloadData;
      } catch (err) {
        console.error('[RoleLevels] Failed to save role levels config to cloud:', err);
        throw err;
      }
    }
  },

  branding: {
    get: async (): Promise<{ companyName?: string; companySlogan?: string; companyLogo?: string | null; hotline?: string; address?: string; adminEmail?: string; internalCategories?: any; updatedAt?: string } | null> => {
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
              updatedAt: brandingData.updated_at
            };
            try { sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), data: res })); } catch (_) {}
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
              updatedAt: data.updated_at
            };
            try { sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), data: res })); } catch (_) {}
            return res;
          }
        }
      } catch (err) {
        console.warn('[Branding] Failed to fetch company profile from companies/company_branding table:', err);
      }

      if (companyId === '00000000-0000-0000-0000-000000000001') {
        try {
          const storageUrl = supabase.storage.from('titsmart-images').getPublicUrl('branding/config.json').data.publicUrl;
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
                updatedAt: cfg.updatedAt
              };
              try {
                sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), data: result }));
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

    save: async (input: { companyName: string; companySlogan: string; companyLogo: string | null; hotline?: string; address?: string; adminEmail?: string; internalCategories?: any; updatedBy?: string }) => {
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
          updatedAt: new Date().toISOString()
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
            await supabase.storage.from('titsmart-images').upload(
              'branding/config.json',
              JSON.stringify(payloadData),
              { contentType: 'application/json', upsert: true }
            );
          } catch (stErr) {
            console.warn('[Branding] Upload to storage failed:', stErr);
          }
        }

        try {
          sessionStorage.setItem(`titsmart_branding_cache_${companyId}`, JSON.stringify({ timestamp: Date.now(), data: payloadData }));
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
        } catch (lErr) {
          // Bỏ qua nếu dính RLS activity_logs
        }

        return payloadData;
      } catch (err) {
        console.error('[Branding] Failed to save branding config to cloud:', err);
        throw err;
      }
    }
  }
};
