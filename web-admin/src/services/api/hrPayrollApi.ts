import { supabase } from '../../lib/supabase';
import { AttendanceConfig, DEFAULT_ATTENDANCE_CONFIG, MonthlyPayrollItem } from '../../types';
import {
  callEdgeService,
  isEdgeHrEnabled,
  shouldFallbackEdgeService,
} from '../serviceClient';
import {
  deleteStorageFiles,
  ensureAuthSession,
  extractStorageUrlsFromRaw,
  getCurrentCompanyId,
  mapArray,
  toCamelCase,
  toSnakeCase,
  UUID_RE,
} from './sharedHelpers';

const emitAttendanceSync = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
  }
  import('../realtimeStore')
    .then(({ broadcastRealtimeSync }) => {
      broadcastRealtimeSync('activity_logs');
    })
    .catch(() => {});
};

export const engineersApi = {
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
      if (
        error &&
        (error.code === 'PGRST204' ||
          error.code === '42703' ||
          String(error.message).includes('company_id') ||
          String(error.message).includes('column'))
      ) {
        const fallbackRes = await supabase
          .from('engineers')
          .select('*')
          .order('created_at', { ascending: true });
        data = fallbackRes.data;
        error = fallbackRes.error;
      }
      if (error) {
        console.warn('[Engineers] Supabase error:', error);
        return [];
      }
      return mapArray(
        (data || []).map((d: any) => ({
          ...d,
          isLocked: Boolean(d.is_locked) || d.is_active === false,
        }))
      );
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
      payload.project_codes = Array.isArray(data.projectCodes)
        ? data.projectCodes
        : Array.isArray(data.project_codes)
        ? data.project_codes
        : [];
    }
    delete payload.managed_projects;
    delete payload.member_projects;
    delete payload.managedProjects;
    delete payload.memberProjects;
    delete payload.projectCodes;
    if (payload.join_date === '') {
      payload.join_date = null;
    }
    if (
      'department_id' in payload &&
      !(typeof payload.department_id === 'string' && UUID_RE.test(payload.department_id.trim()))
    ) {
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
      const { data: result, error } = await supabase
        .from('engineers')
        .insert(currentPayload)
        .select()
        .single();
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
      const isUuidOrFkError =
        error.code === '23503' || /invalid input syntax for type uuid|foreign key constraint/i.test(msg);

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
      payload.company_id = getCurrentCompanyId();
    }
    if (payload.is_locked !== undefined) {
      payload.is_active = !payload.is_locked;
    }

    const projCodes = Array.isArray(data.projectCodes)
      ? data.projectCodes
      : Array.isArray(data.project_codes)
      ? data.project_codes
      : undefined;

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
        throw new Error(
          'Không thể cập nhật hồ sơ nhân sự (không tìm thấy bản ghi hoặc thiếu quyền RLS).'
        );
      }

      const msg = String(error.message || '');
      const colMatch = msg.match(/Could not find the '([^']+)' column|column "([^"]+)" of relation/i);
      const isMissingCol = error.code === 'PGRST204' || Boolean(colMatch);
      const isInvalidDate = /invalid input syntax for type date/i.test(msg);
      const isUuidOrFkError =
        error.code === '23503' || /invalid input syntax for type uuid|foreign key constraint/i.test(msg);

      if (isInvalidDate && 'join_date' in currentPayload && attempt < 7) {
        delete currentPayload.join_date;
        continue;
      }

      if (
        isUuidOrFkError &&
        'department_id' in currentPayload &&
        currentPayload.department_id !== null &&
        attempt < 7
      ) {
        currentPayload.department_id = null;
        continue;
      }

      if (isMissingCol && attempt < 7) {
        const missingCol = colMatch?.[1] || colMatch?.[2];
        if (missingCol && missingCol in currentPayload) {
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
      const { data: sessionData } = await supabase.auth.getSession();
      let token = sessionData?.session?.access_token;

      if (!token) {
        const authUser = (() => {
          try {
            const raw = localStorage.getItem('titsmart_auth_session');
            return raw ? JSON.parse(raw) : null;
          } catch {
            return null;
          }
        })();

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
              const { data: reAuthData } = await supabase.auth.signInWithPassword({
                email: effectiveEmail,
                password: effectivePwd,
              });
              token = reAuthData?.session?.access_token;
            }
          } catch (reErr) {
            console.warn('[syncAuthAccount] Silent reAuth exception:', reErr);
          }
        }
      }

      if (!token) {
        throw new Error('Bạn cần đăng nhập với quyền Quản trị viên để thực hiện thao tác này.');
      }

      const cleanEmail = (engineer.email || '').trim();
      if (!cleanEmail) {
        throw new Error(
          'Nhân viên này chưa có Email. Vui lòng bấm chỉnh sửa để cập nhật Email trước khi kích hoạt.'
        );
      }

      const effectivePassword = password || engineer.password || '123456';

      const { data: resData, error: funcError } = await supabase.functions.invoke(
        'admin-create-staff-account',
        {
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
            emergency_contact_name:
              engineer.emergencyContactName || engineer.emergency_contact_name,
          },
        }
      );

      if (funcError) {
        let errorDetail = funcError.message || 'Lỗi khi kích hoạt tài khoản qua Edge Function';
        const httpStatus = (funcError as any).context?.status;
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
        } catch {}

        throw new Error(`(HTTP ${httpStatus || 'Error'}): ${errorDetail}`);
      }

      return { success: true, data: resData };
    } catch (err: any) {
      console.error('[Engineers] syncAuthAccount error:', err);
      if (engineer.id) {
        await supabase
          .from('engineers')
          .update({
            account_status: 'SYNC_ERROR',
            sync_error: err?.message || 'Lỗi đồng bộ tài khoản',
            last_synced_at: new Date().toISOString(),
          })
          .eq('id', engineer.id);
      }
      return { success: false, error: err?.message || 'Không thể đồng bộ tài khoản' };
    }
  },
};

export const attendanceApi = {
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

      return (data || [])
        .map((row) => {
          try {
            const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
            return { ...payload, id: row.id };
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  },
  getByUser: async (userId: string, userName?: string) => {
    try {
      const allLogs = await attendanceApi.getAll();
      return allLogs.filter((l: any) => {
        if (!l) return false;
        const matchId = String(l.userId || '') === String(userId || '');
        const matchName =
          userName &&
          l.userName &&
          l.userName.trim().toLowerCase() === userName.trim().toLowerCase();
        return matchId || matchName;
      });
    } catch (err) {
      console.error('[Attendance] Failed to fetch user logs:', err);
      return [];
    }
  },
  getToday: async (userId: string, userName?: string) => {
    try {
      const logs = await attendanceApi.getByUser(userId, userName);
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
    stationId?: string;
    stationName?: string;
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
    checkInAccuracyMeters?: number;
    checkInDistanceMeters?: number;
    checkInWithinRadius?: boolean;
  }) => {
    if (isEdgeHrEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: any }>(
          'hr-payroll-service',
          '/attendance/check-in',
          {
            method: 'POST',
            body: JSON.stringify({ ...input, mode: 'check_in' }),
          }
        );
        if (edgeRes?.data) {
          emitAttendanceSync();
          return edgeRes.data;
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Attendance.checkIn] hr-payroll-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const payloadData = {
      userId: input.userId,
      userName: input.userName,
      projectId: input.projectId || null,
      projectName: input.projectName || null,
      stationId: input.stationId || null,
      stationName: input.stationName || null,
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
      checkInAccuracyMeters: input.checkInAccuracyMeters ?? null,
      checkInDistanceMeters: input.checkInDistanceMeters ?? null,
      checkInWithinRadius:
        input.checkInWithinRadius !== undefined ? input.checkInWithinRadius : null,
      matchedBy:
        input.checkInDistanceMeters === undefined ? null : input.stationId ? 'station' : 'center',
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

    emitAttendanceSync();
    return { id: data?.id || `att-${Date.now()}`, ...payloadData } as any;
  },
  checkOut: async (
    id: string,
    input: {
      checkOutImage?: string;
      notes?: string;
      checkOutLat?: number;
      checkOutLng?: number;
      checkOutLocationName?: string;
      checkOutDistanceMeters?: number;
      checkOutWithinRadius?: boolean;
    }
  ) => {
    if (isEdgeHrEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: any }>(
          'hr-payroll-service',
          '/attendance/check-in',
          {
            method: 'POST',
            body: JSON.stringify({ ...input, id, mode: 'check_out' }),
          }
        );
        if (edgeRes?.data) {
          emitAttendanceSync();
          return edgeRes.data;
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Attendance.checkOut] hr-payroll-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const { data: row, error: fetchErr } = await supabase
      .from('activity_logs')
      .select('action')
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!row) throw new Error('Không tìm thấy bản ghi.');
    const payloadData = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
    payloadData.checkOutTime = new Date().toISOString();
    if (input.checkOutImage) payloadData.checkOutImage = input.checkOutImage;
    if (input.notes)
      payloadData.notes = payloadData.notes ? payloadData.notes + ' | ' + input.notes : input.notes;
    if (input.checkOutLat !== undefined) payloadData.checkOutLat = input.checkOutLat;
    if (input.checkOutLng !== undefined) payloadData.checkOutLng = input.checkOutLng;
    if (input.checkOutLocationName) payloadData.checkOutLocationName = input.checkOutLocationName;
    if (input.checkOutDistanceMeters !== undefined)
      payloadData.checkOutDistanceMeters = input.checkOutDistanceMeters;
    if (input.checkOutWithinRadius !== undefined)
      payloadData.checkOutWithinRadius = input.checkOutWithinRadius;

    const { data, error } = await supabase
      .from('activity_logs')
      .update({ action: JSON.stringify(payloadData) })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;

    emitAttendanceSync();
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
          shifts:
            Array.isArray(payload.shifts) && payload.shifts.length > 0
              ? payload.shifts
              : DEFAULT_ATTENDANCE_CONFIG.shifts,
          locations:
            Array.isArray(payload.locations) && payload.locations.length > 0
              ? payload.locations
              : DEFAULT_ATTENDANCE_CONFIG.locations,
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
        updatedBy: updatedBy || 'Admin',
      };
      const payload: any = {
        user: updatedBy || 'Admin',
        project: 'SYSTEM_SETTINGS',
        icon: 'ATTENDANCE_CONFIG',
        action: JSON.stringify(payloadData),
        timestamp: payloadData.updatedAt,
      };
      if (companyId) payload.company_id = companyId;

      const { error } = await supabase.from('activity_logs').insert(payload);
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
  },
};

export const leavesApi = {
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

      return (data || [])
        .map((row) => {
          try {
            const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
            return { ...payload, id: row.id };
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  },
  getByUser: async (userId: string, userName?: string) => {
    try {
      const allLeaves = await leavesApi.getAll();
      return allLeaves.filter((l: any) => {
        if (!l) return false;
        const matchId = String(l.userId || '') === String(userId || '');
        const matchName =
          userName &&
          l.userName &&
          l.userName.trim().toLowerCase() === userName.trim().toLowerCase();
        const matchFollower =
          Array.isArray(l.followerIds) &&
          (l.followerIds.includes(userId) || (userName && l.followerNames?.includes(userName)));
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
      if (
        error.code === 'PGRST204' ||
        String(error.message).includes('created_at') ||
        String(error.message).includes('timestamp')
      ) {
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
    const { data: row, error: fetchErr } = await supabase
      .from('activity_logs')
      .select('action')
      .eq('id', id)
      .maybeSingle();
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
    emitAttendanceSync();
    return { id: data.id, ...nextPayload } as any;
  },
  review: async (
    id: string,
    reviewData: {
      status: 'APPROVED_STEP1' | 'APPROVED' | 'REJECTED';
      reviewerId: string;
      reviewerName: string;
      reviewNote?: string;
      step?: 1 | 2;
    }
  ) => {
    if (isEdgeHrEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: any }>(
          'hr-payroll-service',
          '/leave/review',
          {
            method: 'POST',
            body: JSON.stringify({ id, ...reviewData }),
          }
        );
        if (edgeRes?.data) {
          emitAttendanceSync();
          return edgeRes.data;
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Leaves.review] hr-payroll-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const { data: row, error: fetchErr } = await supabase
      .from('activity_logs')
      .select('action')
      .eq('id', id)
      .maybeSingle();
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

    payloadData.reviewerId = reviewData.reviewerId;
    payloadData.reviewerName = reviewData.reviewerName;
    if (reviewData.reviewNote) payloadData.reviewNote = reviewData.reviewNote;

    const { data, error } = await supabase
      .from('activity_logs')
      .update({ action: JSON.stringify(payloadData) })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;

    emitAttendanceSync();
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
  },
};

export const adjustmentsApi = {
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

      return (data || [])
        .map((row) => {
          try {
            const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
            return { ...payload, id: row.id };
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  },
  getByUser: async (userId: string, userName?: string) => {
    try {
      const all = await adjustmentsApi.getAll();
      return all.filter((a: any) => {
        if (!a) return false;
        const matchId = String(a.userId || '') === String(userId || '');
        const matchName =
          userName &&
          a.userName &&
          a.userName.trim().toLowerCase() === userName.trim().toLowerCase();
        const matchFollower =
          Array.isArray(a.followerIds) &&
          (a.followerIds.includes(userId) || (userName && a.followerNames?.includes(userName)));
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
      if (
        error.code === 'PGRST204' ||
        String(error.message).includes('created_at') ||
        String(error.message).includes('timestamp')
      ) {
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
    const { data: row, error: fetchErr } = await supabase
      .from('activity_logs')
      .select('action')
      .eq('id', id)
      .maybeSingle();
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
    emitAttendanceSync();
    return { id: data.id, ...nextPayload } as any;
  },
  review: async (
    id: string,
    reviewData: {
      status: 'APPROVED_STEP1' | 'APPROVED' | 'REJECTED';
      reviewerId: string;
      reviewerName: string;
      reviewNote?: string;
      step?: 1 | 2;
    }
  ) => {
    if (isEdgeHrEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: any }>(
          'hr-payroll-service',
          '/adjustment/review',
          {
            method: 'POST',
            body: JSON.stringify({ id, ...reviewData }),
          }
        );
        if (edgeRes?.data) {
          emitAttendanceSync();
          return edgeRes.data;
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Adjustments.review] hr-payroll-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const { data: row, error: fetchErr } = await supabase
      .from('activity_logs')
      .select('action')
      .eq('id', id)
      .maybeSingle();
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

    const { data, error } = await supabase
      .from('activity_logs')
      .update({ action: JSON.stringify(payloadData) })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;

    emitAttendanceSync();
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
  },
};

export const payrollApi = {
  getAll: async (month?: number, year?: number): Promise<MonthlyPayrollItem[]> => {
    try {
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .eq('icon', 'PAYROLL_CONFIRMATION')
        .order('timestamp', { ascending: false })
        .limit(500);

      let cloudList: MonthlyPayrollItem[] = [];
      if (!error && Array.isArray(data)) {
        cloudList = data
          .map((row) => {
            try {
              const payload = typeof row.action === 'string' ? JSON.parse(row.action) : row.action;
              return { ...payload, id: row.id, cloudId: row.id };
            } catch {
              return null;
            }
          })
          .filter(Boolean);
      }

      let localList: MonthlyPayrollItem[] = [];
      try {
        const raw = localStorage.getItem('titsmart_payroll_confirmations');
        localList = raw ? JSON.parse(raw) : [];
      } catch {}

      const mergedMap = new Map<string, MonthlyPayrollItem>();
      localList.forEach((item) => {
        const key = `${item.userId}_${item.year}_${item.month}`;
        mergedMap.set(key, item);
      });

      cloudList.forEach((item) => {
        const key = `${item.userId}_${item.year}_${item.month}`;
        const local = mergedMap.get(key);
        if (
          !local ||
          (item.updatedAt && (!local.updatedAt || new Date(item.updatedAt) >= new Date(local.updatedAt)))
        ) {
          mergedMap.set(key, item);
        }
      });

      let list = Array.from(mergedMap.values());
      if (year) {
        list = list.filter((item) => item.year === year);
      }
      if (month) {
        list = list.filter((item) => item.month === month);
      }
      return list;
    } catch (err) {
      console.error('[Payroll] Lỗi tải danh sách xác nhận bảng lương:', err);
      try {
        const raw = localStorage.getItem('titsmart_payroll_confirmations');
        let list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
        if (year) list = list.filter((item) => item.year === year);
        if (month) list = list.filter((item) => item.month === month);
        return list;
      } catch {
        return [];
      }
    }
  },

  getByUser: async (
    userId: string,
    month?: number,
    year?: number
  ): Promise<MonthlyPayrollItem | null> => {
    try {
      const all = await payrollApi.getAll(month, year);
      return all.find((item) => String(item.userId) === String(userId)) || null;
    } catch (err) {
      console.error('[Payroll] Lỗi tìm phiếu lương nhân sự:', err);
      return null;
    }
  },

  save: async (item: MonthlyPayrollItem, updatedBy?: string): Promise<MonthlyPayrollItem> => {
    if (isEdgeHrEnabled()) {
      try {
        const edgeRes = await callEdgeService<{ data: MonthlyPayrollItem }>(
          'hr-payroll-service',
          '/payroll/save',
          {
            method: 'POST',
            body: JSON.stringify({ item, updatedBy }),
          }
        );
        if (edgeRes?.data) {
          try {
            const raw = localStorage.getItem('titsmart_payroll_confirmations');
            const list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
            const idx = list.findIndex(
              (p) =>
                (p.id && edgeRes.data.id && p.id === edgeRes.data.id) ||
                (String(p.userId) === String(edgeRes.data.userId) &&
                  p.month === edgeRes.data.month &&
                  p.year === edgeRes.data.year)
            );
            if (idx >= 0) list[idx] = edgeRes.data;
            else list.unshift(edgeRes.data);
            localStorage.setItem('titsmart_payroll_confirmations', JSON.stringify(list));
          } catch {}
          return edgeRes.data;
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Payroll.save] hr-payroll-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const nowIso = new Date().toISOString();
    const payloadData: MonthlyPayrollItem = {
      ...item,
      updatedAt: nowIso,
      updatedBy: updatedBy || item.userName || 'System',
    };

    try {
      const raw = localStorage.getItem('titsmart_payroll_confirmations');
      const list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex(
        (p) =>
          (p.id && item.id && p.id === item.id) ||
          (String(p.userId) === String(item.userId) &&
            p.month === item.month &&
            p.year === item.year)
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

        const existing = (existingRows || []).find((r) => {
          try {
            const p = typeof r.action === 'string' ? JSON.parse(r.action) : r.action;
            return (
              String(p.userId) === String(item.userId) &&
              p.month === item.month &&
              p.year === item.year
            );
          } catch {
            return false;
          }
        });
        if (existing?.id) {
          existingId = existing.id;
        }
      }

      if (existingId) {
        const updatePayload: any = {
          user: item.userName,
          user_name: item.userName,
          project: `PAYROLL_${item.year}_${item.month}`,
          action: JSON.stringify(payloadData),
          timestamp: payloadData.updatedAt,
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
          const res = await supabase
            .from('activity_logs')
            .update(updatePayload)
            .eq('id', existingId)
            .select()
            .maybeSingle();
          data = res.data;
        }

        const finalItem: MonthlyPayrollItem = {
          ...payloadData,
          id: data?.id || existingId,
          cloudId: data?.id || existingId,
        };

        try {
          const raw = localStorage.getItem('titsmart_payroll_confirmations');
          const list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
          const idx = list.findIndex(
            (p) =>
              (p.id && (p.id === existingId || p.id === item.id)) ||
              (String(p.userId) === String(item.userId) &&
                p.month === item.month &&
                p.year === item.year)
          );
          if (idx >= 0) list[idx] = finalItem;
          else list.unshift(finalItem);
          localStorage.setItem('titsmart_payroll_confirmations', JSON.stringify(list));
        } catch {}

        return finalItem;
      } else {
        const insertPayload: any = {
          user: item.userName,
          user_name: item.userName,
          project: `PAYROLL_${item.year}_${item.month}`,
          icon: 'PAYROLL_CONFIRMATION',
          action: JSON.stringify(payloadData),
          timestamp: payloadData.updatedAt,
        };
        if (companyId) insertPayload.company_id = companyId;

        let { data, error } = await supabase
          .from('activity_logs')
          .insert(insertPayload)
          .select()
          .maybeSingle();
        if (error) {
          delete insertPayload.company_id;
          const res = await supabase
            .from('activity_logs')
            .insert(insertPayload)
            .select()
            .maybeSingle();
          if (
            res.error &&
            (res.error.code === 'PGRST204' || String(res.error.message).includes('timestamp'))
          ) {
            delete insertPayload.timestamp;
            insertPayload.created_at = payloadData.updatedAt;
            const res2 = await supabase
              .from('activity_logs')
              .insert(insertPayload)
              .select()
              .maybeSingle();
            data = res2.data;
          } else {
            data = res.data;
          }
        }

        const finalId = data?.id || item.id || `payroll-${item.year}-${item.month}-${item.userId}`;
        const finalItem: MonthlyPayrollItem = {
          ...payloadData,
          id: finalId,
          cloudId: data?.id,
        };

        try {
          const raw = localStorage.getItem('titsmart_payroll_confirmations');
          const list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
          const idx = list.findIndex(
            (p) =>
              (p.id && p.id === finalId) ||
              (String(p.userId) === String(item.userId) &&
                p.month === item.month &&
                p.year === item.year)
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
    if (isEdgeHrEnabled()) {
      try {
        const bodyPayload =
          typeof payrollItemOrId === 'object' && payrollItemOrId !== null
            ? { payrollItem: payrollItemOrId, ...signData }
            : { payrollId: String(payrollItemOrId), ...signData };
        const edgeRes = await callEdgeService<{ data: MonthlyPayrollItem }>(
          'hr-payroll-service',
          '/payroll/sign',
          {
            method: 'POST',
            body: JSON.stringify(bodyPayload),
          }
        );
        if (edgeRes?.data) {
          try {
            const raw = localStorage.getItem('titsmart_payroll_confirmations');
            const list: MonthlyPayrollItem[] = raw ? JSON.parse(raw) : [];
            const idx = list.findIndex(
              (p) =>
                (p.id && edgeRes.data.id && p.id === edgeRes.data.id) ||
                (String(p.userId) === String(edgeRes.data.userId) &&
                  p.month === edgeRes.data.month &&
                  p.year === edgeRes.data.year)
            );
            if (idx >= 0) list[idx] = edgeRes.data;
            else list.unshift(edgeRes.data);
            localStorage.setItem('titsmart_payroll_confirmations', JSON.stringify(list));
          } catch {}
          return edgeRes.data;
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Payroll.sign] hr-payroll-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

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
        if (
          rpcErr &&
          !/Could not find the function|does not exist|PGRST202/i.test(String(rpcErr.message || ''))
        ) {
          throw new Error(rpcErr.message);
        }
      } catch (rpcCatch: any) {
        if (
          rpcCatch?.message &&
          !/Could not find the function|does not exist|PGRST202/i.test(String(rpcCatch.message))
        ) {
          throw rpcCatch;
        }
      }
      return await payrollApi.save(updatedItem, signData.signedByName);
    }

    const payrollId = String(payrollItemOrId);
    const allPayrolls = await payrollApi.getAll();
    const existing = allPayrolls.find(
      (p) => p.id === payrollId || (p as any).cloudId === payrollId
    );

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
      return await payrollApi.save(updatedItem, signData.signedByName);
    }

    if (UUID_RE.test(payrollId)) {
      const { data: row } = await supabase
        .from('activity_logs')
        .select('action')
        .eq('id', payrollId)
        .maybeSingle();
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
        return await payrollApi.save(updatedItem, signData.signedByName);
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
    if (isEdgeHrEnabled()) {
      try {
        const bodyPayload =
          typeof payrollItemOrId === 'object' && payrollItemOrId !== null
            ? { mode: 'submit', payrollItem: payrollItemOrId, ...disputeData }
            : { mode: 'submit', payrollId: String(payrollItemOrId), ...disputeData };
        const edgeRes = await callEdgeService<{ data: MonthlyPayrollItem }>(
          'hr-payroll-service',
          '/payroll/dispute',
          {
            method: 'POST',
            body: JSON.stringify(bodyPayload),
          }
        );
        if (edgeRes?.data) {
          return edgeRes.data;
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Payroll.dispute] hr-payroll-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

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
      return await payrollApi.save(updatedItem, disputeData.userName);
    }

    const payrollId = String(payrollItemOrId);
    const allPayrolls = await payrollApi.getAll();
    const existing = allPayrolls.find(
      (p) => p.id === payrollId || (p as any).cloudId === payrollId
    );

    if (existing) {
      const updatedItem: MonthlyPayrollItem = {
        ...existing,
        signatureStatus: 'disputed',
        disputeNote: disputeData.disputeNote,
        disputedAt: nowIso,
        updatedAt: nowIso,
        updatedBy: disputeData.userName,
      };
      return await payrollApi.save(updatedItem, disputeData.userName);
    }

    if (UUID_RE.test(payrollId)) {
      const { data: row } = await supabase
        .from('activity_logs')
        .select('action')
        .eq('id', payrollId)
        .maybeSingle();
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
        return await payrollApi.save(updatedItem, disputeData.userName);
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
    if (isEdgeHrEnabled()) {
      try {
        const bodyPayload =
          typeof payrollItemOrId === 'object' && payrollItemOrId !== null
            ? { mode: 'resolve', payrollItem: payrollItemOrId, ...resolution }
            : { mode: 'resolve', payrollId: String(payrollItemOrId), ...resolution };
        const edgeRes = await callEdgeService<{ data: MonthlyPayrollItem }>(
          'hr-payroll-service',
          '/payroll/dispute',
          {
            method: 'POST',
            body: JSON.stringify(bodyPayload),
          }
        );
        if (edgeRes?.data) {
          return edgeRes.data;
        }
      } catch (edgeErr: any) {
        if (!shouldFallbackEdgeService(edgeErr)) {
          throw edgeErr;
        }
        console.warn('[Payroll.resolveDispute] hr-payroll-service chưa khả dụng, fallback DB trực tiếp:', edgeErr.message);
      }
    }

    const nowIso = new Date().toISOString();

    let targetItem: MonthlyPayrollItem | null = null;
    if (typeof payrollItemOrId === 'object' && payrollItemOrId !== null) {
      targetItem = { ...payrollItemOrId };
    } else {
      const payrollId = String(payrollItemOrId);
      const allPayrolls = await payrollApi.getAll();
      targetItem =
        allPayrolls.find((p) => p.id === payrollId || (p as any).cloudId === payrollId) || null;
      if (!targetItem && UUID_RE.test(payrollId)) {
        const { data: row } = await supabase
          .from('activity_logs')
          .select('action')
          .eq('id', payrollId)
          .maybeSingle();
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

    return await payrollApi.save(targetItem, resolution.approvedBy);
  },

  delete: async (id: string) => {
    try {
      const raw = localStorage.getItem('titsmart_payroll_confirmations');
      if (raw) {
        const list: MonthlyPayrollItem[] = JSON.parse(raw);
        const filtered = list.filter((p) => p.id !== id && (p as any).cloudId !== id);
        localStorage.setItem('titsmart_payroll_confirmations', JSON.stringify(filtered));
      }
    } catch {}

    if (UUID_RE.test(id)) {
      const { error } = await supabase.from('activity_logs').delete().eq('id', id);
      if (error) throw error;
    }
    return { success: true };
  },
};

export const customRoleLevelsApi = {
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
        updatedAt: new Date().toISOString(),
      };

      const payload: any = {
        user: updatedBy || 'Admin',
        project: 'SYSTEM_SETTINGS',
        icon: 'ROLE_LEVELS_CONFIG',
        action: JSON.stringify(payloadData),
        timestamp: payloadData.updatedAt,
      };
      if (companyId) {
        payload.company_id = companyId;
      }

      const { error } = await supabase.from('activity_logs').insert(payload);
      if (error) {
        if (
          error.code === 'PGRST204' ||
          String(error.message).includes('created_at') ||
          String(error.message).includes('timestamp')
        ) {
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
  },
};
