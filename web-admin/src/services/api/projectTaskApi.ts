import {
  hasValidAuthSession,
  recoverOrForceLogoutOnAuthError,
  supabase,
} from '../../lib/supabase';
import { getProjectPriorityWeight, ProjectStation, ProjectStationInput } from '../../types';
import {
  callEdgeService,
  isEdgeProjectTaskEnabled,
  shouldFallbackEdgeService,
} from '../serviceClient';
import {
  deleteStorageFiles,
  extractStorageUrlsFromRaw,
  fetchAllRows,
  getCurrentAuditPayload,
  getCurrentCompanyId,
  mapArray,
  recordMissingCol,
  stripKnownMissingCols,
  toCamelCase,
  toSnakeCase,
  UUID_RE,
} from './sharedHelpers';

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
  const finalMems =
    memberIds !== undefined ? memberIds : existingMems ? existingMems.split(',') : [];

  const existingGeo = (raw.match(/\[GEO:([^\]]+)\]/i) || [])[1];
  let finalGeo = existingGeo;
  if (latitude !== undefined && longitude !== undefined && !isNaN(latitude) && !isNaN(longitude)) {
    finalGeo = `${latitude},${longitude},${radiusMeters || 500}`;
  }

  const cleanNotes = raw
    .replace(/\[MEMBERS:[^\]]+\]/gi, '')
    .replace(/\[CATEGORY:[^\]]*\]/gi, '')
    .replace(/\[PRIORITY:[^\]]*\]/gi, '')
    .replace(/\[GEO:[^\]]+\]/gi, '')
    .trim();

  const tags: string[] = [];
  if (finalPrio && finalPrio.trim()) tags.push(`[PRIORITY:${finalPrio.trim()}]`);
  if (finalCat && finalCat.trim()) tags.push(`[CATEGORY:${finalCat.trim()}]`);
  if (finalMems && finalMems.length > 0) tags.push(`[MEMBERS:${finalMems.join(',')}]`);
  if (finalGeo && finalGeo.trim()) tags.push(`[GEO:${finalGeo.trim()}]`);
  if (tags.length === 0) return cleanNotes;
  const tagString = tags.join(' ');
  return cleanNotes ? `${cleanNotes} ${tagString}` : tagString;
};

const parseProjectMetadata = (proj: any) => {
  if (!proj) return proj;
  const rawNotes = String(proj.notes || '');
  let members = Array.isArray(proj.members)
    ? proj.members
    : Array.isArray(proj.memberIds)
    ? proj.memberIds
    : [];
  let category = proj.category || '';
  let priority = proj.priority || '';
  let latitude =
    proj.latitude !== undefined && proj.latitude !== null ? Number(proj.latitude) : undefined;
  let longitude =
    proj.longitude !== undefined && proj.longitude !== null ? Number(proj.longitude) : undefined;
  let radiusMeters =
    proj.radiusMeters !== undefined && proj.radiusMeters !== null
      ? Number(proj.radiusMeters)
      : undefined;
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
    const ids = match[1]
      .split(',')
      .map((s: string) => s.trim())
      .filter(Boolean);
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

  return {
    ...proj,
    latitude,
    longitude,
    radiusMeters:
      radiusMeters || (latitude !== undefined && longitude !== undefined ? 500 : undefined),
    priority: priority || 'normal',
    category: category || undefined,
    notes: cleanNotes,
    members,
    memberIds: members,
  };
};

const normalizeTaskResult = (rawTask: any, inputData?: any) => {
  const resCamel = toCamelCase({ ...(inputData || {}), ...(rawTask || {}) });
  const notesStr = typeof resCamel.notes === 'string' ? resCamel.notes : '';

  if (notesStr) {
    const assignedMatch = notesStr.match(/\[ASSIGNED_USERS:([^\]]+)\]/i);
    if (assignedMatch) {
      const parts = assignedMatch[1].split(':::');
      const aIds = parts[0] || '';
      const aNames = parts[1] || '';
      if (aIds || aNames) {
        resCamel.assignedEngineerName = aNames + (aIds ? '|' + aIds : '');
        if (!resCamel.assignedEngineerId && aIds) {
          resCamel.assignedEngineerId = aIds.split(',')[0].trim();
        }
      }
    }
    const followerMatch = notesStr.match(/\[FOLLOWERS:([^\]]+)\]/i);
    if (followerMatch) {
      const parts = followerMatch[1].split(':::');
      const ids = (parts[0] || '')
        .split(',')
        .map((s: string) => s.trim())
        .filter(Boolean);
      const names = (parts[1] || '')
        .split(',')
        .map((s: string) => s.trim())
        .filter(Boolean);
      if (ids.length > 0 && (!resCamel.followerIds || resCamel.followerIds.length === 0)) {
        resCamel.followerIds = ids;
      }
      if (names.length > 0 && (!resCamel.followerNames || resCamel.followerNames.length === 0)) {
        resCamel.followerNames = names;
      }
    }
    const assignerMatch = notesStr.match(/\[ASSIGNER:([^\]]+)\]/i);
    if (assignerMatch) {
      const parts = assignerMatch[1].split(':::');
      if (!resCamel.assignerId && parts[0]) resCamel.assignerId = parts[0];
      if (!resCamel.assignerName && parts[1]) resCamel.assignerName = parts[1];
    }
    const startMatch = notesStr.match(/\[START_DATE:([^\]]+)\]/i);
    if (startMatch && !resCamel.startDate) resCamel.startDate = startMatch[1].trim();
    const dueMatch = notesStr.match(/\[DUE_DATE:([^\]]+)\]/i);
    if (dueMatch && !resCamel.dueDate) resCamel.dueDate = dueMatch[1].trim();
  }

  if (inputData?.followerIds && (!resCamel.followerIds || resCamel.followerIds.length === 0)) {
    resCamel.followerIds = inputData.followerIds;
  }
  if (
    inputData?.followerNames &&
    (!resCamel.followerNames || resCamel.followerNames.length === 0)
  ) {
    resCamel.followerNames = inputData.followerNames;
  }
  if (inputData?.startDate && !resCamel.startDate) {
    resCamel.startDate = inputData.startDate;
  }
  if (inputData?.dueDate && !resCamel.dueDate) {
    resCamel.dueDate = inputData.dueDate;
  }
  return resCamel;
};

/** Đồng bộ trạm chấm công trực tiếp vào bảng project_stations (hỗ trợ thêm, sửa, xóa trạm). */
const saveProjectStationsDirect = async (projectId: string, stations?: ProjectStationInput[]) => {
  if (stations === undefined) return;
  const normalized = stations.map((st) => ({
    id: st.id || crypto.randomUUID(),
    project_id: projectId,
    name: st.name.trim(),
    address: st.address?.trim() || null,
    lat: st.lat,
    lng: st.lng,
    radius_m: Math.round(st.radiusM),
    note: st.note?.trim() || null,
    is_active: st.isActive,
    updated_at: new Date().toISOString(),
  }));

  const keepIds = new Set(normalized.map((st) => st.id));
  const { data: existingRows, error: fetchErr } = await supabase
    .from('project_stations')
    .select('id')
    .eq('project_id', projectId);
  if (fetchErr) throw new Error(`Lỗi đọc trạm chấm công: ${fetchErr.message}`);

  const deleteIds = (existingRows || [])
    .map((r: any) => String(r.id))
    .filter((rid) => !keepIds.has(rid));
  if (deleteIds.length > 0) {
    const { error: delErr } = await supabase
      .from('project_stations')
      .delete()
      .in('id', deleteIds);
    if (delErr) throw new Error(`Lỗi xóa trạm chấm công: ${delErr.message}`);
  }

  if (normalized.length > 0) {
    const { error } = await supabase
      .from('project_stations')
      .upsert(normalized, { onConflict: 'id' });
    if (error) throw new Error(`Lỗi lưu trạm chấm công: ${error.message}`);
  }
};

export const projectsApi = {
  /** Danh sách trạm của dự án. Màn hình chấm công dùng `activeOnly` để chỉ lấy trạm đang hoạt động. */
  getStations: async (projectId: string, activeOnly = false): Promise<ProjectStation[]> => {
    if (!UUID_RE.test(projectId)) return [];
    let query = supabase.from('project_stations').select('*').eq('project_id', projectId);
    if (activeOnly) query = query.eq('is_active', true);
    const { data, error } = await query.order('created_at', { ascending: true }).order('name');
    if (error) throw error;
    return mapArray(data || []) as ProjectStation[];
  },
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
    const stations = await projectsApi.getStations(id);
    return { ...parseProjectMetadata(toCamelCase(data)), stations };
  },
  create: async (data: any) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ project: any }>('project-task-service', '/projects', {
          method: 'POST',
          body: JSON.stringify(data),
        });
        if (edgeRes?.project) {
          if (data.stations !== undefined && edgeRes.project.id) {
            await saveProjectStationsDirect(edgeRes.project.id, data.stations);
          }
          return parseProjectMetadata(toCamelCase(edgeRes.project));
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Projects.create] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const memberIds = Array.isArray(data.members)
      ? data.members
      : Array.isArray(data.memberIds)
      ? data.memberIds
      : [];
    const category = data.category || '';
    const priority = data.priority || 'normal';
    const latitude =
      data.latitude !== undefined && !isNaN(data.latitude) ? Number(data.latitude) : undefined;
    const longitude =
      data.longitude !== undefined && !isNaN(data.longitude) ? Number(data.longitude) : undefined;
    const radiusMeters =
      data.radiusMeters !== undefined && !isNaN(data.radiusMeters)
        ? Number(data.radiusMeters)
        : 500;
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
    delete payload.stations;
    payload.notes = encodeProjectMetadata(
      payload.notes,
      memberIds,
      category,
      priority,
      latitude,
      longitude,
      radiusMeters
    );
    if (!payload.manager_id || typeof payload.manager_id !== 'string' || payload.manager_id.length < 36) {
      payload.manager_id = null;
    }

    let result: any = null;
    const attemptPayload = { ...payload };
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: res, error } = await supabase
        .from('projects')
        .insert(attemptPayload)
        .select()
        .single();
      if (!error) {
        result = res;
        break;
      }
      const msg = String(error.message || '');
      const isMissingCol =
        error.code === 'PGRST204' || String(error.code).includes('400') || msg.includes('column');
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

    if (data.stations?.length) {
      try {
        await saveProjectStationsDirect(result.id, data.stations);
      } catch (stationErr) {
        // Gỡ dự án vừa tạo để người dùng sửa và gửi lại được (không bị báo trùng mã)
        await supabase.from('projects').delete().eq('id', result.id);
        throw stationErr;
      }
    }

    return parseProjectMetadata(toCamelCase(result));
  },
  update: async (id: string, data: any) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ project: any }>(
          'project-task-service',
          `/projects/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(data),
          }
        );
        if (edgeRes?.project) {
          if (data.stations !== undefined) {
            await saveProjectStationsDirect(id, data.stations);
          }
          return parseProjectMetadata(toCamelCase(edgeRes.project));
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Projects.update] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const memberIds = Array.isArray(data.members)
      ? data.members
      : Array.isArray(data.memberIds)
      ? data.memberIds
      : undefined;
    const category = data.category !== undefined ? data.category : undefined;
    const priority = data.priority !== undefined ? data.priority : undefined;
    const latitude =
      data.latitude !== undefined && !isNaN(data.latitude) ? Number(data.latitude) : undefined;
    const longitude =
      data.longitude !== undefined && !isNaN(data.longitude) ? Number(data.longitude) : undefined;
    const radiusMeters =
      data.radiusMeters !== undefined && !isNaN(data.radiusMeters)
        ? Number(data.radiusMeters)
        : undefined;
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
    delete payload.stations;
    const hasMetadataFields =
      memberIds !== undefined ||
      category !== undefined ||
      priority !== undefined ||
      latitude !== undefined ||
      longitude !== undefined ||
      radiusMeters !== undefined;

    if (hasMetadataFields || data.notes !== undefined) {
      const incomingNotes = payload.notes !== undefined ? String(payload.notes) : undefined;
      const missingMetaTags =
        incomingNotes === undefined || !/\[(PRIORITY|CATEGORY|MEMBERS|GEO):/i.test(incomingNotes);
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
          const existingTags =
            existingRaw.match(/\[(PRIORITY|CATEGORY|MEMBERS|GEO):[^\]]*\]/gi) || [];
          const cleanIncoming = incomingNotes
            .replace(/\[MEMBERS:[^\]]+\]/gi, '')
            .replace(/\[CATEGORY:[^\]]*\]/gi, '')
            .replace(/\[PRIORITY:[^\]]*\]/gi, '')
            .replace(/\[GEO:[^\]]+\]/gi, '')
            .trim();
          baseNotes =
            existingTags.length > 0
              ? cleanIncoming
                ? `${cleanIncoming} ${existingTags.join(' ')}`
                : existingTags.join(' ')
              : cleanIncoming;
        }
      }

      payload.notes = encodeProjectMetadata(
        baseNotes,
        memberIds,
        category,
        priority,
        latitude,
        longitude,
        radiusMeters
      );
    }

    if ('managerId' in data || 'manager_id' in data) {
      if (!payload.manager_id || typeof payload.manager_id !== 'string' || payload.manager_id.length < 36) {
        payload.manager_id = null;
      }
    } else {
      delete payload.manager_id;
    }

    await saveProjectStationsDirect(id, data.stations);

    const attemptPayload = { ...payload };
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: result, error } = await supabase
        .from('projects')
        .update(attemptPayload)
        .eq('id', id)
        .select()
        .single();
      if (!error) {
        return parseProjectMetadata(toCamelCase(result));
      }
      const msg = String(error.message || '');
      const isMissingCol =
        error.code === 'PGRST204' || String(error.code).includes('400') || msg.includes('column');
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
    if (isEdgeProjectTaskEnabled()) {
      try {
        const params = new URLSearchParams();
        if (projectCode) params.set('projectCode', projectCode);
        if (projectName) params.set('projectName', projectName);
        const qs = params.toString() ? `?${params.toString()}` : '';
        await callEdgeService<{ success: boolean }>(
          'project-task-service',
          `/projects/${encodeURIComponent(id)}${qs}`,
          { method: 'DELETE' }
        );
        return { success: true };
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Projects.delete] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const targetId = id;
    let targetCode = projectCode || '';
    let targetName = projectName || '';

    if (UUID_RE.test(id)) {
      try {
        const { data: p } = await supabase
          .from('projects')
          .select('id, code, name')
          .eq('id', id)
          .maybeSingle();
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

    const codes = [targetCode, id].filter(Boolean);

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

    if (UUID_RE.test(targetId)) {
      await supabase.from('projects').delete().eq('id', targetId);
    }
    if (targetCode) {
      await supabase.from('projects').delete().eq('code', targetCode);
    }

    return { success: true };
  },
};

export const tasksApi = {
  getAll: async (projectId?: string) => {
    try {
      const data = await fetchAllRows(
        'tasks',
        '*',
        projectId ? { column: 'project_code', value: projectId } : undefined
      );
      return mapArray(data || []).map((t: any) => {
        const notesStr = t.notes && typeof t.notes === 'string' ? t.notes : '';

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
            const ids = idPart
              .split(',')
              .map((s: string) => s.replace(/^[:|]+|[:|]+$/g, '').trim())
              .filter(Boolean);
            const names = namePart
              .split(',')
              .map((s: string) => s.replace(/^[:|]+|[:|]+$/g, '').trim())
              .filter(Boolean);
            if (ids.length > 0 && (!t.followerIds || t.followerIds.length === 0)) {
              t.followerIds = ids;
            }
            if (names.length > 0 && (!t.followerNames || t.followerNames.length === 0)) {
              t.followerNames = names;
            }
          }

          const assignerMatch = notesStr.match(/\[ASSIGNER:([^\]]+)\]/i);
          if (assignerMatch) {
            const rawAssigner = assignerMatch[1];
            const parts = rawAssigner.split(':::');
            if (!t.assignerId && parts[0]) t.assignerId = parts[0];
            if (!t.assignerName && parts[1]) t.assignerName = parts[1];
          }

          const startDateMatch = notesStr.match(/\[START_DATE:([^\]]+)\]/i);
          if (startDateMatch && !t.startDate) {
            t.startDate = startDateMatch[1].trim();
          }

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
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ task: any }>('project-task-service', '/tasks', {
          method: 'POST',
          body: JSON.stringify(data),
        });
        if (edgeRes?.task) {
          return normalizeTaskResult(edgeRes.task, data);
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Tasks.create] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const payload = toSnakeCase(data);
    // Không tự ý gán payload.company_id = getCurrentCompanyId() khi UPDATE nếu caller không truyền data.companyId
    if (data.companyId === undefined && data.company_id === undefined) {
      delete payload.company_id;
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

    if (data.startDate) {
      const startTag = `[START_DATE:${String(data.startDate).slice(0, 10)}]`;
      if (!payload.notes || !payload.notes.includes('[START_DATE:')) {
        payload.notes = (payload.notes ? payload.notes + '\n' : '') + startTag;
      }
    }

    if (data.dueDate) {
      const dueTag = `[DUE_DATE:${String(data.dueDate).slice(0, 10)}]`;
      if (!payload.notes || !payload.notes.includes('[DUE_DATE:')) {
        payload.notes = (payload.notes ? payload.notes + '\n' : '') + dueTag;
      }
    }

    const TASK_DB_COLUMNS = new Set([
      'id',
      'stt',
      'code',
      'name',
      'project_code',
      'project_name',
      'volume',
      'unit',
      'progress',
      'status',
      'purchase_status',
      'constr_status',
      'issue',
      'issue_status',
      'is_done',
      'parent_id',
      'notes',
      'assigner_id',
      'assigned_engineer_id',
      'assigned_engineer_name',
      'reviewer_id',
      'due_date',
      'priority',
      'is_section_header',
      'section_name',
      'created_at',
      'updated_by',
      'updated_at',
      'company_id',
    ]);
    for (const key of Object.keys(payload)) {
      if (!TASK_DB_COLUMNS.has(key)) {
        delete payload[key];
      }
    }
    stripKnownMissingCols('tasks', payload);

    let lastError: any = null;
    for (let attempt = 0; attempt < 7; attempt++) {
      const { data: result, error } = await supabase
        .from('tasks')
        .insert(payload)
        .select()
        .single();
      if (!error && result) {
        return normalizeTaskResult(result, data);
      }
      lastError = error;
      if (error) {
        if (
          error.code === '23503' ||
          String(error.message).includes('foreign key constraint') ||
          String(error.message).includes('tasks_project_code_fkey')
        ) {
          const projCode = payload.project_code || 'COMPANY';
          try {
            await supabase.from('projects').insert({
              code: projCode,
              name: projCode === 'COMPANY' ? 'Nội bộ Công ty / Văn phòng' : projCode,
              status: 'active',
              location: 'Văn phòng Công ty',
              client: 'Nội bộ',
            });
            const { data: retryRes, error: retryErr } = await supabase
              .from('tasks')
              .insert(payload)
              .select()
              .single();
            if (!retryErr && retryRes) {
              return normalizeTaskResult(retryRes, data);
            }
          } catch {}
        }

        const missingCol = recordMissingCol('tasks', error);
        if (missingCol) {
          delete payload[missingCol];
          continue;
        }
        if (
          error.code === 'PGRST204' ||
          String(error.code).includes('400') ||
          String(error.message).includes('column')
        ) {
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
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ tasks: any[] }>(
          'project-task-service',
          '/tasks/import',
          {
            method: 'POST',
            body: JSON.stringify({ tasks: dataArray }),
          }
        );
        if (Array.isArray(edgeRes?.tasks)) {
          return edgeRes.tasks.map((t: any, i: number) => normalizeTaskResult(t, dataArray[i]));
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Tasks.createBatch] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const payloads = dataArray.map((data) => {
      const payload = toSnakeCase(data);
      if (!payload.company_id) {
        payload.company_id = getCurrentCompanyId();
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
      return payload;
    });

    const { data: result, error } = await supabase.from('tasks').insert(payloads).select();
    if (error) {
      payloads.forEach((p) => {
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
      const { data: retryResult, error: retryError } = await supabase
        .from('tasks')
        .insert(payloads)
        .select();
      if (retryError) throw retryError;
      return mapArray(retryResult || []).map((t: any, i: number) => ({
        ...dataArray[i],
        ...t,
      }));
    }
    return mapArray(result || []);
  },
  update: async (id: string, data: any) => {
    const isEdgeTaskPatchEnabled =
      isEdgeProjectTaskEnabled() &&
      String(import.meta.env.VITE_ENABLE_EDGE_TASK_PATCH ?? '')
        .trim()
        .toLowerCase() === 'true';

    if (isEdgeTaskPatchEnabled) {
      try {
        const edgeRes = await callEdgeService<{ task: any }>(
          'project-task-service',
          `/tasks/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(data),
          }
        );
        if (edgeRes?.task) {
          const audit = getCurrentAuditPayload();
          return normalizeTaskResult(edgeRes.task, {
            updated_by: audit.updated_by,
            updated_at: audit.updated_at,
            ...data,
          });
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Tasks.update] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const payload = toSnakeCase(data);
    // Không tự ý gán payload.company_id = getCurrentCompanyId() khi UPDATE nếu caller không truyền data.companyId
    if (data.companyId === undefined && data.company_id === undefined) {
      delete payload.company_id;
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
        const { data: existingRow } = await supabase
          .from('tasks')
          .select('notes')
          .eq('id', id)
          .maybeSingle();
        if (existingRow && typeof existingRow.notes === 'string') {
          payload.notes = existingRow.notes;
        }
      } catch {}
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
          payload.notes = (existingNotes ? existingNotes + '\n' : '') + `[ASSIGNED_USERS:${ids}:::${names}]`;
        } else {
          payload.notes = existingNotes;
        }
      } else if (data.assignedEngineerId) {
        if (engNameStr) {
          payload.notes =
            (existingNotes ? existingNotes + '\n' : '') +
            `[ASSIGNED_USERS:${data.assignedEngineerId}:::${engNameStr}]`;
        } else {
          payload.notes = existingNotes;
        }
      } else {
        payload.notes = existingNotes;
      }
    }

    if (data.followerIds && Array.isArray(data.followerIds)) {
      const followerTag = `[FOLLOWERS:${data.followerIds.join(',')}:::${(data.followerNames || []).join(',')}]`;
      let existingNotes = payload.notes || '';
      existingNotes = existingNotes.replace(/\[FOLLOWERS:[^\]]*\]/g, '').trim();
      payload.notes =
        data.followerIds.length > 0
          ? (existingNotes ? existingNotes + '\n' : '') + followerTag
          : existingNotes;
    }

    if (data.assignerId !== undefined || data.assignerName !== undefined) {
      const aId = data.assignerId || '';
      const aName = data.assignerName || '';
      let existingNotes = payload.notes || '';
      existingNotes = existingNotes.replace(/\[ASSIGNER:[^\]]*\]/g, '').trim();
      payload.notes =
        aId || aName ? (existingNotes ? existingNotes + '\n' : '') + `[ASSIGNER:${aId}:::${aName}]` : existingNotes;
    }

    if (data.startDate !== undefined) {
      let existingNotes = payload.notes || '';
      existingNotes = existingNotes.replace(/\[START_DATE:[^\]]*\]/g, '').trim();
      payload.notes = data.startDate
        ? (existingNotes ? existingNotes + '\n' : '') + `[START_DATE:${String(data.startDate).slice(0, 10)}]`
        : existingNotes;
    }

    if (data.dueDate !== undefined) {
      let existingNotes = payload.notes || '';
      existingNotes = existingNotes.replace(/\[DUE_DATE:[^\]]*\]/g, '').trim();
      payload.notes = data.dueDate
        ? (existingNotes ? existingNotes + '\n' : '') + `[DUE_DATE:${String(data.dueDate).slice(0, 10)}]`
        : existingNotes;
    }

    const TASK_DB_COLUMNS = new Set([
      'id',
      'stt',
      'code',
      'name',
      'project_code',
      'project_name',
      'volume',
      'unit',
      'progress',
      'status',
      'purchase_status',
      'constr_status',
      'issue',
      'issue_status',
      'is_done',
      'parent_id',
      'notes',
      'assigner_id',
      'assigned_engineer_id',
      'assigned_engineer_name',
      'reviewer_id',
      'due_date',
      'priority',
      'is_section_header',
      'section_name',
      'created_at',
      'updated_by',
      'updated_at',
      'company_id',
    ]);
    for (const key of Object.keys(payload)) {
      if (!TASK_DB_COLUMNS.has(key)) {
        delete payload[key];
      }
    }
    stripKnownMissingCols('tasks', payload);

    let lastError: any = null;
    let retriedAuthRecovery = false;
    for (let attempt = 0; attempt < 7; attempt++) {
      const { data: result, error } = await supabase
        .from('tasks')
        .update(payload)
        .eq('id', id)
        .select()
        .maybeSingle();
      if (!error && result) {
        const audit = getCurrentAuditPayload();
        return normalizeTaskResult(result, {
          updated_by: audit.updated_by,
          updated_at: audit.updated_at,
          ...data,
        });
      }
      if (!error && !result) {
        if (!retriedAuthRecovery) {
          retriedAuthRecovery = true;
          const validJwt = await hasValidAuthSession();
          if (!validJwt) {
            const recovered = await recoverOrForceLogoutOnAuthError({
              code: '42501',
              status: 401,
            });
            if (recovered) {
              continue;
            }
          }
        }
        throw new Error(
          'Không thể cập nhật công việc (bạn chưa có quyền chỉnh sửa công việc hoặc dữ liệu không thuộc công ty hiện tại).'
        );
      }
      lastError = error;
      if (error) {
        if (error.code === 'PGRST116')
          throw new Error(
            'Dữ liệu không tồn tại trên máy chủ (có thể đã bị xóa bởi người khác). Vui lòng F5 tải lại trang.'
          );
        if (
          error.code === '23503' ||
          String(error.message).includes('foreign key constraint') ||
          String(error.message).includes('tasks_project_code_fkey')
        ) {
          const projCode = payload.project_code || 'COMPANY';
          try {
            await supabase.from('projects').insert({
              code: projCode,
              name: projCode === 'COMPANY' ? 'Nội bộ Công ty / Văn phòng' : projCode,
              status: 'active',
              location: 'Văn phòng Công ty',
              client: 'Nội bộ',
            });
            const { data: retryRes, error: retryErr } = await supabase
              .from('tasks')
              .update(payload)
              .eq('id', id)
              .select()
              .maybeSingle();
            if (!retryErr && retryRes) {
              const audit = getCurrentAuditPayload();
              return normalizeTaskResult(retryRes, {
                updated_by: audit.updated_by,
                updated_at: audit.updated_at,
                ...data,
              });
            }
            if (!retryErr && !retryRes) {
              throw new Error(
                'Không thể cập nhật công việc (bạn chưa có quyền chỉnh sửa công việc hoặc dữ liệu không thuộc công ty hiện tại).'
              );
            }
          } catch (retryThrown: any) {
            if (
              retryThrown instanceof Error &&
              retryThrown.message.includes('Không thể cập nhật công việc')
            ) {
              throw retryThrown;
            }
          }
        }
        const missingCol = recordMissingCol('tasks', error);
        if (missingCol) {
          delete payload[missingCol];
          continue;
        }
        if (
          error.code === 'PGRST204' ||
          String(error.code).includes('400') ||
          String(error.message).includes('column')
        ) {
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
  assign: async (id: string, data: any, notification?: any) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ task: any }>(
          'project-task-service',
          `/tasks/${encodeURIComponent(id)}/assign`,
          {
            method: 'POST',
            body: JSON.stringify({
              updates: data,
              ...(notification ? { notification } : { sendNotification: false }),
            }),
          }
        );
        if (edgeRes?.task) {
          return normalizeTaskResult(edgeRes.task, data);
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Tasks.assign] project-task-service chưa khả dụng, fallback update trực tiếp:', edgeErr.message);
      }
    }
    return tasksApi.update(id, data);
  },
  updateProgress: async (id: string, data: any) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ task: any }>(
          'project-task-service',
          `/tasks/${encodeURIComponent(id)}/progress`,
          {
            method: 'POST',
            body: JSON.stringify(data),
          }
        );
        if (edgeRes?.task) {
          return normalizeTaskResult(edgeRes.task, data);
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Tasks.updateProgress] project-task-service chưa khả dụng, fallback update trực tiếp:', edgeErr.message);
      }
    }
    return tasksApi.update(id, data);
  },
  approve: async (id: string, data: any = {}) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ task: any }>(
          'project-task-service',
          `/tasks/${encodeURIComponent(id)}/approve`,
          {
            method: 'POST',
            body: JSON.stringify(data),
          }
        );
        if (edgeRes?.task) {
          return normalizeTaskResult(edgeRes.task, data);
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Tasks.approve] project-task-service chưa khả dụng, fallback update trực tiếp:', edgeErr.message);
      }
    }
    return tasksApi.update(id, data);
  },
  delete: async (id: string, knownNotes?: string) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        await callEdgeService('project-task-service', `/tasks/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        return { success: true };
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Tasks.delete] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    try {
      let rawContent: any = knownNotes;
      if (!rawContent) {
        const { data: tRow } = await supabase
          .from('tasks')
          .select('notes')
          .eq('id', id)
          .maybeSingle();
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
};

export const fieldLogsApi = {
  getAll: async () => {
    const companyId = getCurrentCompanyId();
    let query = supabase
      .from('field_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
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
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ fieldLog: any }>(
          'project-task-service',
          '/field-logs',
          {
            method: 'POST',
            body: JSON.stringify(data),
          }
        );
        if (edgeRes?.fieldLog) {
          const result = edgeRes.fieldLog;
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
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[FieldLogs.create] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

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
    const { data: result, error } = await supabase
      .from('field_logs')
      .insert(payload)
      .select()
      .single();
    if (error) {
      delete payload.created_by;
      const { data: fbResult, error: fbError } = await supabase
        .from('field_logs')
        .insert(payload)
        .select()
        .single();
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
  },
  delete: async (id: string) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        await callEdgeService('project-task-service', `/field-logs/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        return { success: true };
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[FieldLogs.delete] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const { data } = await supabase.from('field_logs').select('photos').eq('id', id).single();
    if (data && data.photos && data.photos.length > 0) {
      await deleteStorageFiles(data.photos);
    }
    const { error } = await supabase.from('field_logs').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },
  update: async (id: string, data: any) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ fieldLog: any }>(
          'project-task-service',
          `/field-logs/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(data),
          }
        );
        if (edgeRes?.fieldLog) {
          const result = edgeRes.fieldLog;
          const audit = getCurrentAuditPayload();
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
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[FieldLogs.update] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const payload: any = {};
    if (data.note !== undefined) payload.notes = data.note;
    if (data.taskId !== undefined) payload.task_id = data.taskId || null;
    if (data.timestamp !== undefined) payload.created_at = data.timestamp;
    if (data.images || data.existingImages) {
      payload.photos = [...(data.existingImages || []), ...(data.images || [])];
      const { data: oldData } = await supabase
        .from('field_logs')
        .select('photos')
        .eq('id', id)
        .single();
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
    const { data: result, error } = await supabase
      .from('field_logs')
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (error) {
      delete payload.updated_by;
      delete payload.updated_at;
      const { data: fbResult, error: fbError } = await supabase
        .from('field_logs')
        .update(payload)
        .eq('id', id)
        .select()
        .single();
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
};

export const issuesApi = {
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
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ issue: any }>('project-task-service', '/issues', {
          method: 'POST',
          body: JSON.stringify(data),
        });
        if (edgeRes?.issue) {
          return toCamelCase(edgeRes.issue);
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Issues.create] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }
    const { data: result, error } = await supabase
      .from('issues')
      .insert(toSnakeCase(data))
      .select()
      .single();
    if (error) throw error;
    return toCamelCase(result);
  },
  update: async (id: string, data: any) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ issue: any }>(
          'project-task-service',
          `/issues/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(data),
          }
        );
        if (edgeRes?.issue) {
          return toCamelCase(edgeRes.issue);
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Issues.update] project-task-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }
    const { data: result, error } = await supabase
      .from('issues')
      .update(toSnakeCase(data))
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return toCamelCase(result);
  },
  delete: async (id: string) => {
    if (isEdgeProjectTaskEnabled()) {
      try {
        await callEdgeService('project-task-service', `/issues/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        return { success: true };
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
      }
    }
    const { error } = await supabase.from('issues').delete().eq('id', id);
    if (error) throw error;
    return { success: true };
  },
};
