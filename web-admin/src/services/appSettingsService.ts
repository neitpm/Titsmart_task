import { supabase } from '../lib/supabase';
import { getCurrentCompanyId } from './apiSupabase';

export interface NotificationCategoryPrefs {
  tasks: boolean;
  approvals: boolean;
  attendance: boolean;
  inventory: boolean;
  documents: boolean;
  finance: boolean;
  appUpdates: boolean;
}

export interface LocaleSettings {
  language: 'vi' | 'en';
  timezone: string;
  dateFormat: 'dd/MM/yyyy' | 'yyyy-MM-dd' | 'MM/dd/yyyy';
  weekStart: 'monday' | 'sunday';
  currency: 'VND';
  numberFormat: 'vi-VN' | 'en-US';
}

export interface UserAppSettings {
  notificationCategories: NotificationCategoryPrefs;
  urgentAlertsOnly: boolean;
  locale: LocaleSettings;
  updatedAt?: string;
}

export interface CompanyAppSettings {
  allowDirectFundApproval: boolean;
  allowDualCheckerReviewerRole: boolean;
  blockSelfApproval: boolean;
  defaultCheckerId?: string;
  defaultCheckerName?: string;
  defaultApproverId?: string;
  defaultApproverName?: string;
  defaultAccountantId?: string;
  defaultAccountantName?: string;
  projectTypes: string[];
  expenseCategories: string[];
  navigationConfig?: Record<string, boolean>;
  internalCatalogs?: Record<string, string[]>;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_NOTIFICATION_CATEGORIES: NotificationCategoryPrefs = {
  tasks: true,
  approvals: true,
  attendance: true,
  inventory: true,
  documents: true,
  finance: true,
  appUpdates: true,
};

export const DEFAULT_LOCALE_SETTINGS: LocaleSettings = {
  language: 'vi',
  timezone: 'Asia/Ho_Chi_Minh',
  dateFormat: 'dd/MM/yyyy',
  weekStart: 'monday',
  currency: 'VND',
  numberFormat: 'vi-VN',
};

export const DEFAULT_PROJECT_TYPES = [
  'Xây dựng Dân dụng',
  'Cơ điện M&E',
  'Hạ tầng Giao thông',
  'Nội thất & Hoàn thiện',
  'Bảo trì Nhà máy',
];

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Vật tư / Thiết bị',
  'TT Tiền công thợ',
  'Ăn uống / Tiếp khách',
  'Xăng xe / Đi lại',
  'Văn phòng phẩm',
  'Chi phí khác',
];

const getUserStorageKey = (userId?: string) => `titsmart_user_app_settings_${userId || 'guest'}`;
const getCompanyStorageKey = (companyId?: string | null) => `titsmart_company_app_settings_${companyId || 'default'}`;

export const loadLocalUserAppSettings = (userId?: string): UserAppSettings => {
  try {
    const raw = localStorage.getItem(getUserStorageKey(userId));
    const savedLang = (localStorage.getItem('titsmart_language') as 'vi' | 'en') || 'vi';
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        notificationCategories: {
          ...DEFAULT_NOTIFICATION_CATEGORIES,
          ...(parsed.notificationCategories || {}),
        },
        urgentAlertsOnly: Boolean(parsed.urgentAlertsOnly),
        locale: {
          ...DEFAULT_LOCALE_SETTINGS,
          language: savedLang,
          ...(parsed.locale || {}),
        },
        updatedAt: parsed.updatedAt,
      };
    }
    return {
      notificationCategories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
      urgentAlertsOnly: false,
      locale: { ...DEFAULT_LOCALE_SETTINGS, language: savedLang },
    };
  } catch {
    return {
      notificationCategories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
      urgentAlertsOnly: false,
      locale: { ...DEFAULT_LOCALE_SETTINGS },
    };
  }
};

export const fetchUserAppSettingsFromCloud = async (userId?: string): Promise<UserAppSettings> => {
  const local = loadLocalUserAppSettings(userId);
  if (!userId) return local;
  try {
    const iconKey = `USER_APP_SETTINGS_${userId}`;
    const { data, error } = await supabase
      .from('activity_logs')
      .select('action, timestamp')
      .eq('icon', iconKey)
      .order('timestamp', { ascending: false })
      .limit(1);

    if (!error && data && data.length > 0) {
      const payload = typeof data[0].action === 'string' ? JSON.parse(data[0].action) : data[0].action;
      const merged: UserAppSettings = {
        notificationCategories: {
          ...DEFAULT_NOTIFICATION_CATEGORIES,
          ...(payload.notificationCategories || {}),
        },
        urgentAlertsOnly: Boolean(payload.urgentAlertsOnly),
        locale: {
          ...DEFAULT_LOCALE_SETTINGS,
          ...(payload.locale || {}),
        },
        updatedAt: payload.updatedAt || data[0].timestamp,
      };
      localStorage.setItem(getUserStorageKey(userId), JSON.stringify(merged));
      localStorage.setItem('titsmart_language', merged.locale.language);
      return merged;
    }
  } catch (err) {
    console.warn('[AppSettings] fetchUserAppSettingsFromCloud fallback to local:', err);
  }
  return local;
};

export const saveUserAppSettingsToCloud = async (
  userId: string | undefined,
  userName: string | undefined,
  settings: UserAppSettings
): Promise<UserAppSettings> => {
  const now = new Date().toISOString();
  const next: UserAppSettings = { ...settings, updatedAt: now };
  localStorage.setItem(getUserStorageKey(userId), JSON.stringify(next));
  localStorage.setItem('titsmart_language', next.locale.language);

  if (!userId) return next;

  const companyId = getCurrentCompanyId();
  const payload: Record<string, any> = {
    user: userName || userId,
    project: 'USER_PREFERENCES',
    icon: `USER_APP_SETTINGS_${userId}`,
    action: JSON.stringify(next),
    timestamp: now,
  };
  if (companyId) payload.company_id = companyId;

  const { error } = await supabase.from('activity_logs').insert(payload);
  if (error) {
    delete payload.company_id;
    const retry = await supabase.from('activity_logs').insert(payload);
    if (retry.error) throw retry.error;
  }
  return next;
};

export const loadLocalCompanyAppSettings = (): Partial<CompanyAppSettings> => {
  const companyId = getCurrentCompanyId();
  try {
    const raw = localStorage.getItem(getCompanyStorageKey(companyId));
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
};

export const fetchCompanyAppSettingsFromCloud = async (): Promise<Partial<CompanyAppSettings> | null> => {
  const companyId = getCurrentCompanyId();
  try {
    let query = supabase
      .from('activity_logs')
      .select('action, timestamp, user')
      .eq('icon', 'COMPANY_APP_SETTINGS')
      .order('timestamp', { ascending: false })
      .limit(1);
    if (companyId) {
      query = query.eq('company_id', companyId);
    }
    const { data, error } = await query;
    if (!error && data && data.length > 0) {
      const payload = typeof data[0].action === 'string' ? JSON.parse(data[0].action) : data[0].action;
      const normalized: Partial<CompanyAppSettings> = {
        ...payload,
        updatedAt: payload.updatedAt || data[0].timestamp,
        updatedBy: payload.updatedBy || data[0].user,
      };
      localStorage.setItem(getCompanyStorageKey(companyId), JSON.stringify(normalized));
      return normalized;
    }
  } catch (err) {
    console.warn('[AppSettings] fetchCompanyAppSettingsFromCloud fallback:', err);
  }
  return loadLocalCompanyAppSettings();
};

export const saveCompanyAppSettingsToCloud = async (
  settings: CompanyAppSettings,
  updatedBy?: string
): Promise<CompanyAppSettings> => {
  const companyId = getCurrentCompanyId();
  const now = new Date().toISOString();
  const existingLocal = loadLocalCompanyAppSettings();
  const next: CompanyAppSettings = {
    ...existingLocal,
    ...settings,
    navigationConfig: settings.navigationConfig ?? existingLocal.navigationConfig,
    internalCatalogs: settings.internalCatalogs ?? existingLocal.internalCatalogs,
    updatedAt: now,
    updatedBy: updatedBy || 'Admin',
  };
  localStorage.setItem(getCompanyStorageKey(companyId), JSON.stringify(next));

  const payload: Record<string, any> = {
    user: updatedBy || 'Admin',
    project: 'SYSTEM_SETTINGS',
    icon: 'COMPANY_APP_SETTINGS',
    action: JSON.stringify(next),
    timestamp: now,
  };
  if (companyId) payload.company_id = companyId;

  const { error } = await supabase.from('activity_logs').insert(payload);
  if (error) {
    delete payload.company_id;
    const retry = await supabase.from('activity_logs').insert(payload);
    if (retry.error) throw retry.error;
  }
  return next;
};

export type BrowserPermState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export const checkBrowserPermissionStates = async (): Promise<{
  notifications: BrowserPermState;
  geolocation: BrowserPermState;
  camera: BrowserPermState;
}> => {
  const notifications: BrowserPermState =
    typeof window !== 'undefined' && 'Notification' in window
      ? (Notification.permission === 'default' ? 'prompt' : (Notification.permission as BrowserPermState))
      : 'unsupported';

  let geolocation: BrowserPermState =
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unsupported';
  let camera: BrowserPermState =
    typeof navigator !== 'undefined' && 'mediaDevices' in navigator ? 'prompt' : 'unsupported';

  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      const geo = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      geolocation = geo.state as BrowserPermState;
    } catch {}
    try {
      const cam = await navigator.permissions.query({ name: 'camera' as PermissionName });
      camera = cam.state as BrowserPermState;
    } catch {}
  }

  return { notifications, geolocation, camera };
};
