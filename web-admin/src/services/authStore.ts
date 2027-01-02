import { create } from 'zustand';
import { Preferences } from '@capacitor/preferences';
import { Permission, SYSTEM_PERMISSIONS, BUSINESS_PERMISSIONS } from '../types';

export const getDefaultPermissions = (role: string): Permission[] => {
  const normRole = String(role || '').toLowerCase();

  // 1. Admin hệ thống: Chỉ sở hữu quyền quản trị kỹ thuật, tài khoản & cấu hình hệ thống (tách bạch nghiệp vụ)
  if (normRole === 'admin' || normRole === 'quản trị viên' || normRole === 'system_admin' || normRole.includes('quản trị hệ thống')) {
    return [
      'VIEW_USERS', 'EDIT_USERS', 'MANAGE_USERS', 'MANAGE_PERMISSIONS', 'VIEW_ACTIVITY_LOG',
      'MANAGE_SETTINGS', 'MANAGE_COMPANY_PORTAL'
    ];
  }

  // 2. Giám đốc / Ban Lãnh đạo: Sở hữu toàn quyền điều hành nghiệp vụ, phê duyệt tài chính, dự án, quản lý nhân sự
  if (normRole.includes('giám đốc') || normRole === 'director' || normRole.includes('lãnh đạo')) {
    return [
      'VIEW_PROJECTS', 'CREATE_PROJECTS', 'EDIT_PROJECTS', 'DELETE_PROJECTS',
      'VIEW_TASKS', 'IMPORT_TASKS', 'EDIT_TASKS', 'ASSIGN_TASKS', 'UPDATE_TASK_PROGRESS', 'APPROVE_TASKS', 'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS',
      'VIEW_MATERIALS', 'IMPORT_MATERIALS', 'EDIT_MATERIALS', 'UPDATE_MATERIAL_STATUS', 'MANAGE_INVENTORY',
      'VIEW_FINANCE', 'EDIT_PRICES', 'VIEW_PAYMENTS', 'EDIT_PAYMENTS', 'VIEW_EXPENSES', 'EDIT_EXPENSES',
      'CHECK_FUND_REQUEST', 'APPROVE_FUND_REQUEST', 'PROCESS_FUND_TRANSFER', 'CONFIRM_FUND_RECEIPT',
      'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS', 'DELETE_DOCUMENTS', 'MANAGE_DOCUMENTS', 'VIEW_PROJECT_DIAGRAM', 'MANAGE_PROJECT_DIAGRAM',
      'VIEW_USERS', 'EDIT_USERS', 'MANAGE_USERS', 'MANAGE_PERMISSIONS', 'MANAGE_PAYROLL', 'APPROVE_LEAVE_STEP1', 'APPROVE_LEAVE_FINAL', 'EXPORT_DATA'
    ];
  }

  // 3. Quản lý dự án / Chỉ huy trưởng (PM)
  if (normRole === 'pm' || normRole === 'quản lý dự án' || normRole === 'project_manager') {
    return [
      'VIEW_PROJECTS', 'CREATE_PROJECTS', 'EDIT_PROJECTS',
      'VIEW_TASKS', 'IMPORT_TASKS', 'EDIT_TASKS', 'ASSIGN_TASKS', 'UPDATE_TASK_PROGRESS', 'APPROVE_TASKS', 'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS',
      'VIEW_MATERIALS', 'IMPORT_MATERIALS', 'EDIT_MATERIALS', 'UPDATE_MATERIAL_STATUS',
      'VIEW_FINANCE', 'VIEW_PAYMENTS', 'VIEW_EXPENSES', 'EDIT_EXPENSES',
      'CHECK_FUND_REQUEST', 'CONFIRM_FUND_RECEIPT',
      'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS', 'MANAGE_DOCUMENTS', 'VIEW_PROJECT_DIAGRAM', 'MANAGE_PROJECT_DIAGRAM',
      'VIEW_USERS', 'MANAGE_PAYROLL', 'APPROVE_LEAVE_STEP1',
      'EXPORT_DATA'
    ];
  }

  // 4. Kỹ sư hiện trường
  if (normRole === 'engineer' || normRole === 'kỹ sư hiện trường' || normRole === 'kỹ sư') {
    return [
      'VIEW_PROJECTS',
      'VIEW_TASKS', 'UPDATE_TASK_PROGRESS', 'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS',
      'VIEW_MATERIALS', 'UPDATE_MATERIAL_STATUS',
      'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS', 'MANAGE_DOCUMENTS', 'VIEW_PROJECT_DIAGRAM',
      'VIEW_USERS'
    ];
  }

  // 5. Nhân viên chung (staff)
  return [
    'VIEW_PROJECTS',
    'VIEW_TASKS',
    'VIEW_MATERIALS',
    'VIEW_DOCUMENTS',
    'VIEW_USERS'
  ];
};

/**
 * Kiểm tra xem người dùng có phải là Admin kỹ thuật (System Admin) hay không.
 * Quyền kỹ thuật: Cấu hình hệ thống, quản lý tài khoản nhân sự, phân quyền, xử lý lỗi.
 * Không mặc định có quyền phê duyệt nghiệp vụ (duyệt chi quỹ, duyệt nghỉ phép, nghiệm thu).
 */
export const isSystemAdmin = (user: AuthUser | null | undefined): boolean => {
  if (!user) return false;
  const username = String(user.username || '').toLowerCase();
  const name = String(user.name || '').toLowerCase();
  const role = String(user.role || '').toLowerCase();
  const cRole = String(user.companyRole || (user as any).company_role || '').trim().toLowerCase();
  return (
    cRole === 'company_admin' ||
    username === 'admin' ||
    name === 'admin' ||
    role === 'admin' ||
    role === 'system_admin' ||
    role === 'quản trị viên' ||
    role.includes('quản trị hệ thống')
  );
};

/**
 * Kiểm tra xem người dùng có phải Admin công ty (company_admin) hay không.
 */
export const isCompanyAdmin = (user: AuthUser | null | undefined): boolean => {
  if (!user) return false;
  const cRole = String(user.companyRole || (user as any).company_role || '').trim().toLowerCase();
  return cRole === 'company_admin';
};

/**
 * Kiểm tra xem người dùng có phải là Giám đốc / Ban Lãnh đạo hay không.
 * Quyền điều hành: Toàn quyền xem bức tranh tổng quan, phê duyệt tài chính/quỹ, duyệt nghỉ phép cấp cao, chỉ đạo dự án.
 * Không can thiệp vào cấu hình hạ tầng kỹ thuật phần mềm.
 */
export const isDirector = (user: AuthUser | null | undefined): boolean => {
  if (!user) return false;
  const role = String(user.role || '').toLowerCase();
  const title = String((user as any).title || '').toLowerCase();
  return (
    role.includes('giám đốc') ||
    role.includes('ban giám đốc') ||
    role === 'director' ||
    role.includes('lãnh đạo') ||
    title.includes('giám đốc') ||
    title.includes('ban giám đốc') ||
    title.includes('lãnh đạo')
  );
};

/**
 * Kiểm tra quyền thao tác trên hệ thống:
 * 1. Admin hệ thống: Tự động có toàn quyền đối với các quyền thuộc SYSTEM_PERMISSIONS (kỹ thuật, tài khoản, audit logs).
 *    Đối với các quyền nghiệp vụ (BUSINESS_PERMISSIONS), Admin chỉ có nếu được phân quyền rõ ràng trong mảng permissions.
 * 2. Giám đốc: Tự động có toàn quyền đối với các quyền thuộc BUSINESS_PERMISSIONS (điều hành, tài chính, phê duyệt, dự án).
 *    Giám đốc không tự động có quyền can thiệp vào các quyền cấu hình hạ tầng kỹ thuật.
 * 3. Các vị trí khác: Tuân thủ đúng mảng permissions được cấp phát.
 */
const isRank1ByRoleLevel = (user: AuthUser | null | undefined): boolean => {
  if (!user) return false;
  const rawLevel = String(user.roleLevel || (user as any).role_level || '').trim().toLowerCase();
  return rawLevel === 'level1' || rawLevel === '1' || rawLevel === 'cap_1' || rawLevel === 'cấp 1';
};

export const hasPermission = (user: AuthUser | null | undefined, perm: Permission): boolean => {
  if (!user) return false;

  // 1. Phân quyền kỹ thuật (System Admin)
  if (isSystemAdmin(user)) {
    if (SYSTEM_PERMISSIONS.includes(perm)) return true;
    return user.permissions?.includes(perm) || false;
  }

  // 2. Phân quyền điều hành nghiệp vụ (Director hoặc nhân sự có roleLevel Cấp 1)
  if (isDirector(user) || isRank1ByRoleLevel(user)) {
    if (BUSINESS_PERMISSIONS.includes(perm)) return true;
    return user.permissions?.includes(perm) || false;
  }

  // 3. Người dùng thông thường
  return user.permissions?.includes(perm) || false;
};

/**
 * @deprecated Dùng isDirector(user) hoặc isSystemAdmin(user) tùy theo ngữ cảnh nghiệp vụ vs kỹ thuật.
 * Giữ lại tạm thời để đảm bảo tương thích ngược, chỉ trả về true nếu là Giám đốc hoặc được cấp quyền tương đương.
 */
export const isExecutiveOrAdmin = (user: AuthUser | null | undefined): boolean => {
  if (!user) return false;
  return isDirector(user) || isSystemAdmin(user);
};

/**
 * Kiểm tra quyền quản lý (Sửa/Xóa):
 * - Admin / Lãnh đạo Cấp 1 / PM: Toàn quyền với tất cả file/hồ sơ/dữ liệu
 * - Nhân sự có quyền chi tiết tương ứng (VD: 'MANAGE_DOCUMENTS', 'EDIT_DOCUMENTS', 'DELETE_PROJECTS',...): Toàn quyền quản lý
 * - Hoặc chính chủ người tạo/tải lên
 */
export const canManageItem = (user: AuthUser | null | undefined, item: any, requiredPerm: Permission = 'MANAGE_DOCUMENTS'): boolean => {
  if (!user) return false;
  
  // Giám đốc có quyền quản lý mọi hạng mục nghiệp vụ
  if (isDirector(user)) return true;

  // Admin hệ thống chỉ có quyền quản lý nếu là quyền thuộc hệ thống hoặc được phân quyền
  if (isSystemAdmin(user)) {
    if (SYSTEM_PERMISSIONS.includes(requiredPerm)) return true;
    if (user.permissions?.includes(requiredPerm)) return true;
  }

  const role = String(user.role || '').toLowerCase();
  const isPM = role === 'pm' || role === 'quản lý dự án' || role === 'manager';
  if (isPM) return true;

  // Nếu người dùng được Admin tích chọn quyền chi tiết tương ứng (VD: 'EDIT_PROJECTS', 'DELETE_PROJECTS', 'MANAGE_DOCUMENTS')
  if (requiredPerm && user.permissions && Array.isArray(user.permissions)) {
    if (user.permissions.includes(requiredPerm)) {
      return true;
    }
  }

  if (!item) return false;

  const normalizeStr = (str: string) => {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const currentUserId = String(user.id || '').trim().toLowerCase();
  const currentUserName = String(user.name || '').trim().toLowerCase();
  const currentUsername = String(user.username || '').trim().toLowerCase();

  const normCurrentUserName = normalizeStr(user.name);
  const normCurrentUsername = normalizeStr(user.username);

  // Đối với dự án (Project), chỉ cho phép sửa/xóa nếu có quyền chi tiết hoặc là người tạo dự án chính thức (createdById)
  if (requiredPerm === 'EDIT_PROJECTS' || requiredPerm === 'DELETE_PROJECTS') {
    const projCreatorId = String(item.createdById || item.created_by_id || item.authorId || item.author_id || '').trim().toLowerCase();
    if (currentUserId && projCreatorId && (currentUserId === projCreatorId || currentUserId.includes(projCreatorId))) {
      return true;
    }
    return false;
  }

  const itemCreatorId = String(
    item.createdById || item.created_by_id || item.uploaderId || item.uploader_id || 
    item.userId || item.user_id || item.authorId || item.author_id || ''
  ).trim().toLowerCase();

  const itemCreatorName = String(
    item.createdByName || item.created_by_name || item.createdBy || item.created_by || 
    item.uploaderName || item.uploader_name || item.author || item.authorName || ''
  ).trim().toLowerCase();

  const normItemCreatorName = normalizeStr(itemCreatorName);

  // 1. Khớp ID người tạo
  if (currentUserId && itemCreatorId && (currentUserId === itemCreatorId || currentUserId.includes(itemCreatorId) || itemCreatorId.includes(currentUserId))) return true;

  // 2. Khớp Tên người tạo (chính xác hoặc chứa nhau, hỗ trợ cả có dấu và không dấu)
  if (currentUserName && itemCreatorName) {
    if (itemCreatorName === currentUserName || itemCreatorName.includes(currentUserName) || currentUserName.includes(itemCreatorName)) return true;
  }
  if (normCurrentUserName && normItemCreatorName) {
    if (normItemCreatorName === normCurrentUserName || normItemCreatorName.includes(normCurrentUserName) || normCurrentUserName.includes(normItemCreatorName)) return true;
  }

  // 3. Khớp Username người tạo
  if (currentUsername && itemCreatorName) {
    if (itemCreatorName === currentUsername || itemCreatorName.includes(currentUsername)) return true;
  }
  if (normCurrentUsername && normItemCreatorName) {
    if (normItemCreatorName === normCurrentUsername || normItemCreatorName.includes(normCurrentUsername)) return true;
  }

  return false;
};


export interface AuthUser {
  id: string;
  username: string;
  name: string;
  role: string;
  roleLevel?: string;
  title: string;
  email: string;
  phone: string;
  avatar?: string;
  projectCodes?: string[];
  permissions?: import('../types').Permission[];
  companyId?: string;
  companyRole?: 'company_admin' | 'staff' | string;
  platformRole?: 'super_admin' | 'user' | string;
}

export interface DemoAccount {
  username: string;
  password: string;
  name: string;
  role: string;
  roleLevel?: string;
  title: string;
  email: string;
  phone: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    username: 'admin',
    password: 'admin123',
    name: 'Admin',
    role: 'admin',
    title: 'Quản trị viên',
    email: 'admin@titsmart.vn',
    phone: '0901 234 567',
  },
  {
    username: 'gt',
    password: '123456',
    name: 'Giám sát Trưởng',
    role: 'engineer',
    title: 'Giám sát trưởng',
    email: 'gt@titsmart.vn',
    phone: '0912 345 678',
  },
  {
    username: 'kst',
    password: '123456',
    name: 'Lê Minh Khang',
    role: 'engineer',
    title: 'Kỹ sư giám sát',
    email: 'khang.lm@titsmart.vn',
    phone: '0912 345 678',
  },
  {
    username: 'nhanvien',
    password: '123456',
    name: 'Trần Văn An',
    role: 'staff',
    title: 'Nhân viên',
    email: 'an.tv@titsmart.vn',
    phone: '0987 654 321',
  },
];

import {
  clearSupabaseSessionBackup,
  hasValidAuthSession,
  isRememberMePreferenceEnabled,
  isTransientAuthNetworkError,
  REMEMBER_ME_STORAGE_KEY,
  saveSupabaseSessionBackup,
  supabase,
} from '../lib/supabase';

const SESSION_KEY = 'titsmart_auth_session';
const SESSION_ONLY_FLAG = 'titsmart_session_only';
const AUTH_KEYS = ['titsmart_auth_session', 'auth_user', 'buildcore_auth_user', 'titsmart_user'];

export const saveSession = (
  user: AuthUser | null,
  rememberMe: boolean = isRememberMePreferenceEnabled()
) => {
  if (!user) {
    try {
      if (typeof window !== 'undefined' && window.electronAPI?.saveSession) {
        window.electronAPI.saveSession(null);
      }
    } catch (_) {}
    try {
      if (typeof document !== 'undefined') {
        document.cookie = 'titsmart_auth_user=; path=/; max-age=0; SameSite=Lax';
      }
    } catch (_) {}
    try {
      try { localStorage.removeItem('CapacitorStorage.titsmart_auth_user'); } catch (_) {}
      Preferences.remove({ key: 'titsmart_auth_user' }).catch(() => {});
      void clearSupabaseSessionBackup();
    } catch (_) {}
    AUTH_KEYS.forEach((k) => {
      try { localStorage.removeItem(k); } catch (_) {}
      try { sessionStorage.removeItem(k); } catch (_) {}
    });
    try { sessionStorage.removeItem(SESSION_ONLY_FLAG); } catch (_) {}
    return;
  }

  const json = JSON.stringify(user);

  if (!rememberMe) {
    try { localStorage.setItem(REMEMBER_ME_STORAGE_KEY, 'false'); } catch (_) {}
    try { sessionStorage.setItem(SESSION_ONLY_FLAG, '1'); } catch (_) {}

    // Khi bỏ tích Ghi nhớ đăng nhập: chỉ lưu tạm trong sessionStorage, xóa sạch khỏi bộ nhớ lâu dài
    AUTH_KEYS.forEach((k) => {
      try { sessionStorage.setItem(k, json); } catch (_) {}
      try { localStorage.removeItem(k); } catch (_) {}
    });
    try {
      if (typeof window !== 'undefined' && window.electronAPI?.saveSession) {
        window.electronAPI.saveSession(null);
      }
    } catch (_) {}
    try {
      if (typeof document !== 'undefined') {
        document.cookie = 'titsmart_auth_user=; path=/; max-age=0; SameSite=Lax';
      }
    } catch (_) {}
    try {
      try { localStorage.removeItem('CapacitorStorage.titsmart_auth_user'); } catch (_) {}
      Preferences.remove({ key: 'titsmart_auth_user' }).catch(() => {});
      void clearSupabaseSessionBackup();
    } catch (_) {}
    return;
  }

  try { localStorage.setItem(REMEMBER_ME_STORAGE_KEY, 'true'); } catch (_) {}
  try { sessionStorage.removeItem(SESSION_ONLY_FLAG); } catch (_) {}

  // 1. Electron IPC Disk File persistence
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.saveSession) {
      window.electronAPI.saveSession(user);
    }
  } catch (_) {}

  // 2. Cookie backup persistence
  try {
    if (typeof document !== 'undefined') {
      const encoded = encodeURIComponent(json);
      document.cookie = `titsmart_auth_user=${encoded}; path=/; max-age=31536000; SameSite=Lax`;
    }
  } catch (_) {}

  // 3. Capacitor Native Preferences persistence (survives Android/iOS app updates)
  try {
    Preferences.set({ key: 'titsmart_auth_user', value: json }).catch(() => {});
  } catch (_) {}

  // 4. LocalStorage & SessionStorage multi-key persistence
  AUTH_KEYS.forEach((k) => {
    try { localStorage.setItem(k, json); } catch (_) {}
    try { sessionStorage.setItem(k, json); } catch (_) {}
  });
};

const loadSession = (): AuthUser | null => {
  const rememberEnabled = isRememberMePreferenceEnabled();

  if (!rememberEnabled) {
    // Nếu trước đó bỏ chọn "Ghi nhớ đăng nhập": chỉ khôi phục khi còn trong cùng phiên mở trình duyệt (sessionStorage)
    let hasActiveBrowserSession = false;
    try {
      hasActiveBrowserSession = sessionStorage.getItem(SESSION_ONLY_FLAG) === '1';
    } catch (_) {}

    if (!hasActiveBrowserSession) {
      AUTH_KEYS.forEach((k) => {
        try { localStorage.removeItem(k); } catch (_) {}
      });
      try {
        if (typeof document !== 'undefined') {
          document.cookie = 'titsmart_auth_user=; path=/; max-age=0; SameSite=Lax';
        }
      } catch (_) {}
      try {
        if (typeof window !== 'undefined' && window.electronAPI?.saveSession) {
          window.electronAPI.saveSession(null);
        }
      } catch (_) {}
      try { Preferences.remove({ key: 'titsmart_auth_user' }).catch(() => {}); } catch (_) {}
      return null;
    }

    for (const k of AUTH_KEYS) {
      try {
        const rawSession = sessionStorage.getItem(k);
        if (rawSession) {
          const parsed = JSON.parse(rawSession) as AuthUser;
          if (parsed && (parsed.id || parsed.username || parsed.email)) {
            return parsed;
          }
        }
      } catch (_) {}
    }
    return null;
  }

  // 1. Check Electron IPC Disk File persistence first
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.loadSessionSync) {
      const electronUser = window.electronAPI.loadSessionSync();
      if (electronUser && (electronUser.id || electronUser.username || electronUser.email)) {
        saveSession(electronUser, true);
        return electronUser;
      }
    }
  } catch (_) {}

  // 2. Check Cookie persistence
  try {
    if (typeof document !== 'undefined' && document.cookie) {
      const match = document.cookie.split('; ').find(row => row.startsWith('titsmart_auth_user='));
      if (match) {
        const val = match.split('=')[1];
        if (val) {
          const parsed = JSON.parse(decodeURIComponent(val)) as AuthUser;
          if (parsed && (parsed.id || parsed.username || parsed.email)) {
            saveSession(parsed, true);
            return parsed;
          }
        }
      }
    }
  } catch (_) {}

  // 3. Check LocalStorage & SessionStorage candidate keys
  for (const k of AUTH_KEYS) {
    try {
      const rawLocal = localStorage.getItem(k);
      if (rawLocal) {
        const parsed = JSON.parse(rawLocal) as AuthUser;
        if (parsed && (parsed.id || parsed.username || parsed.email)) {
          saveSession(parsed, true);
          return parsed;
        }
      }
    } catch (_) {}
    try {
      const rawSession = sessionStorage.getItem(k);
      if (rawSession) {
        const parsed = JSON.parse(rawSession) as AuthUser;
        if (parsed && (parsed.id || parsed.username || parsed.email)) {
          saveSession(parsed, true);
          return parsed;
        }
      }
    } catch (_) {}
  }
  return null;
};

interface AuthStoreState {
  user: AuthUser | null;
  isSessionVerified: boolean;
  isLoggingOut: boolean;
  setIsLoggingOut: (val: boolean) => void;
  updateUser: (user: AuthUser) => void;
  login: (
    usernameOrEmail: string,
    password: string,
    options?: { rememberMe?: boolean }
  ) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>;
}

const initialStoredUser = loadSession();

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  user: initialStoredUser,
  isSessionVerified: !initialStoredUser,
  isLoggingOut: false,
  setIsLoggingOut: (val) => set({ isLoggingOut: val }),
  updateUser: (user) => {
    saveSession(user, isRememberMePreferenceEnabled());
    set({ user });
  },
  refreshUser: async () => {
    const current = get().user;
    if (!current) {
      set({ isSessionVerified: true });
      return;
    }
    try {
      // Bắt buộc kiểm tra và refresh JWT session thật từ Supabase Auth trước khi gọi bất kỳ bảng Postgres nào
      // (tránh gửi truy vấn bằng quyền anon dẫn tới hàng loạt lỗi HTTP 401 / SQLSTATE 42501)
      const validJwt = await hasValidAuthSession();
      if (!validJwt) {
        console.warn('[Auth] Phiên JWT Supabase không còn hiệu lực hoặc hết hạn — đăng xuất về /login.');
        try {
          sessionStorage.setItem(
            'titsmart_login_notice',
            'Phiên đăng nhập đã hết hạn hoặc cần xác thực lại. Vui lòng đăng nhập lại.'
          );
        } catch {}
        await get().logout();
        const isHashRouting =
          window.location.protocol === 'file:' ||
          window.location.hash.startsWith('#/') ||
          Boolean(window.location.hash);
        if (isHashRouting) {
          if (!window.location.hash.includes('/login')) {
            window.location.hash = '#/login';
          }
        } else if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
        return;
      }

      set({ isSessionVerified: true });

      let query = supabase.from('engineers').select('*');
      if (current.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(current.id)) {
        query = query.eq('id', current.id);
      } else if (current.email) {
        query = query.eq('email', current.email);
      } else if (current.username) {
        query = query.eq('username', current.username);
      }
      const { data: engineerData } = await query.maybeSingle();
      if (engineerData) {
        if (engineerData.is_locked || engineerData.isLocked || engineerData.is_active === false) {
          get().logout();
          if (window.location.protocol === 'file:') {
            window.location.hash = '#/login';
          } else {
            window.location.href = '/login';
          }
          return;
        }
        const rawRoleLower = String(engineerData.role || '').trim().toLowerCase();
        const engCompanyRole = String(engineerData.company_role || engineerData.companyRole || current.companyRole || '').trim().toLowerCase();
        const mappedRole =
          engCompanyRole === 'company_admin' || rawRoleLower === 'admin' || rawRoleLower === 'system_admin' || rawRoleLower === 'quản trị viên' || rawRoleLower.includes('quản trị hệ thống')
            ? 'admin'
            : rawRoleLower === 'pm' || rawRoleLower === 'quản lý dự án'
            ? 'pm'
            : rawRoleLower === 'engineer' || rawRoleLower === 'kỹ sư hiện trường'
            ? 'engineer'
            : current.role;

        const updatedUser = {
          ...current,
          name: engineerData.name || current.name,
          title: engineerData.title || current.title,
          roleLevel: engineerData.role_level || engineerData.roleLevel || current.roleLevel,
          projectCodes: engineerData.project_codes || engineerData.projectCodes || [],
          permissions: engineerData.permissions || current.permissions,
          companyId: engineerData.company_id || engineerData.companyId || current.companyId,
          companyRole: engineerData.company_role || engineerData.companyRole || current.companyRole,
          role: mappedRole,
        };
        saveSession(updatedUser, isRememberMePreferenceEnabled());
        set({ user: updatedUser });
        try {
          const { useUIStore } = await import('./uiStore');
          await useUIStore.getState().fetchBrandingFromCloud();
        } catch {}
      }
    } catch (e) {
      console.error('Failed to refresh user', e);
    }
  },
  login: async (usernameOrEmail, password, options) => {
    const cleanInput = usernameOrEmail.trim();
    const rememberMe = options?.rememberMe ?? true;
    try {
      localStorage.setItem(REMEMBER_ME_STORAGE_KEY, rememberMe ? 'true' : 'false');
    } catch {}

    // 1. TRA CỨU TÀI KHOẢN TRONG BẢNG ENGINEERS ĐỂ LẤY EMAIL THỰC TẾ
    // Người dùng có thể nhập username (ví dụ: 'admin', 'kst', 'duc.nv') hoặc email trực tiếp
    let resolvedEmail = cleanInput;
    let preEngineer: any = null;

    try {
      const { data: rpcIdentity, error: rpcErr } = await supabase.rpc('resolve_login_identity', {
        p_identifier: cleanInput,
      });
      if (!rpcErr && rpcIdentity) {
        preEngineer = rpcIdentity;
        if (cleanInput.includes('@')) {
          resolvedEmail = cleanInput;
        } else if (preEngineer.email && String(preEngineer.email).trim() !== '') {
          resolvedEmail = String(preEngineer.email).trim();
        } else {
          resolvedEmail = `${cleanInput}@titsmart.vn`;
        }
      } else if (rpcErr) {
        // Fallback cho môi trường chưa chạy migration resolve_login_identity
        if (cleanInput.includes('@')) {
          const { data: engRes } = await supabase
            .from('engineers')
            .select('*')
            .ilike('email', cleanInput)
            .maybeSingle();
          preEngineer = engRes;
          resolvedEmail = cleanInput;
        } else {
          const { data: engRes } = await supabase
            .from('engineers')
            .select('*')
            .ilike('username', cleanInput)
            .maybeSingle();
          preEngineer = engRes;

          if (preEngineer && preEngineer.email && preEngineer.email.trim() !== '') {
            resolvedEmail = preEngineer.email.trim();
          } else {
            resolvedEmail = `${cleanInput}@titsmart.vn`;
          }
        }
      } else if (!cleanInput.includes('@')) {
        resolvedEmail = `${cleanInput}@titsmart.vn`;
      }
    } catch (err) {
      console.warn('Tra cứu engineers trước đăng nhập warning:', err);
      if (!resolvedEmail.includes('@')) {
        resolvedEmail = `${cleanInput}@titsmart.vn`;
      }
    }

    // Bắt buộc tên đăng nhập phân biệt chữ hoa / chữ thường trước khi gọi Supabase Auth
    if (!cleanInput.includes('@')) {
      if (preEngineer && preEngineer.username && String(preEngineer.username).trim() !== cleanInput) {
        return {
          ok: false,
          error: 'Tên đăng nhập không đúng (lưu ý phân biệt chữ hoa và chữ thường).',
        };
      }
      if (!preEngineer && cleanInput.toLowerCase() === 'admin' && cleanInput !== 'admin') {
        return {
          ok: false,
          error: 'Tên đăng nhập không đúng (lưu ý phân biệt chữ hoa và chữ thường).',
        };
      }
    }

    // Nếu tài khoản đã bị khóa trong bảng nhân sự thì chặn ngay từ đầu
    if (preEngineer && (preEngineer.is_locked || preEngineer.isLocked || preEngineer.is_active === false)) {
      return { ok: false, error: 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ Quản trị viên.' };
    }

    // 2. BẮT BUỘC ĐĂNG NHẬP BẰNG SUPABASE AUTH (GoTrue) VỚI EMAIL THẬT
    let authData: any = null;
    let authError: any = null;

    const authRes = await supabase.auth.signInWithPassword({
      email: resolvedEmail,
      password,
    });
    authData = authRes.data;
    authError = authRes.error;

    // Fallback: Nếu đăng nhập bằng email riêng thất bại (hoặc user nhập username), thử fallback qua email hệ thống username@titsmart.vn
    if ((authError || !authData?.user) && !cleanInput.includes('@')) {
      const fallbackEmail = `${cleanInput}@titsmart.vn`;
      if (fallbackEmail !== resolvedEmail) {
        const retryRes = await supabase.auth.signInWithPassword({
          email: fallbackEmail,
          password,
        });
        if (!retryRes.error && retryRes.data?.user) {
          authData = retryRes.data;
          authError = null;
          resolvedEmail = fallbackEmail;
        }
      }
    }

    // 2.2 FALLBACK ĐĂNG NHẬP THEO BẢNG NHÂN SỰ (ENGINEERS)
    // Nếu Supabase Auth trả về lỗi xác thực nhưng tài khoản tồn tại trong bảng engineers và khớp mật khẩu quản trị viên cấp:
    let verifiedFallbackEngineer: any = null;
    if ((authError || !authData?.user) && preEngineer) {
      if (preEngineer.password && preEngineer.password === password) {
        verifiedFallbackEngineer = preEngineer;
      } else if (!preEngineer.password) {
        try {
          const { data: fbEng, error: fbErr } = await supabase.rpc('verify_login_fallback', {
            p_identifier: cleanInput,
            p_password: password,
          });
          if (!fbErr && fbEng) {
            verifiedFallbackEngineer = fbEng;
          }
        } catch {}
      }
    }

    if ((authError || !authData?.user) && verifiedFallbackEngineer) {
      preEngineer = verifiedFallbackEngineer;
      // Cố gắng tạo/đồng bộ phiên Supabase Auth (JWT) để các RPC kiểm tra auth.uid() hoạt động bình thường
      try {
        const targetEmail =
          preEngineer.email && preEngineer.email.trim() !== ''
            ? preEngineer.email.trim()
            : resolvedEmail;
        const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
          email: targetEmail,
          password,
          options: {
            data: {
              name: preEngineer.name || cleanInput,
              username: preEngineer.username || cleanInput,
              company_id: preEngineer.company_id || preEngineer.companyId || undefined,
              company_role: preEngineer.company_role || preEngineer.companyRole || 'staff',
            },
          },
        });
        if (signUpData?.session) {
          authData = signUpData;
        } else if (!signUpErr || signUpErr.message?.toLowerCase().includes('already')) {
          const retrySignIn = await supabase.auth.signInWithPassword({
            email: targetEmail,
            password,
          });
          if (!retrySignIn.error && retrySignIn.data?.session) {
            authData = retrySignIn.data;
          } else {
            const { api } = await import('./apiSupabase');
            await api.engineers.syncAuthAccount(preEngineer, password);
            const afterSyncSignIn = await supabase.auth.signInWithPassword({
              email: targetEmail,
              password,
            });
            if (!afterSyncSignIn.error && afterSyncSignIn.data?.session) {
              authData = afterSyncSignIn.data;
            }
          }
        }
        // Liên kết auth_user_id ngay vào engineers để RLS & get_current_user_company_id() khớp đúng company_id
        if (authData?.user?.id && preEngineer.id && preEngineer.auth_user_id !== authData.user.id) {
          await supabase
            .from('engineers')
            .update({ auth_user_id: authData.user.id })
            .eq('id', preEngineer.id);
        }
      } catch (syncAuthErr) {
        console.warn('[authStore] Fallback Supabase Auth sync warning:', syncAuthErr);
      }

      const isSystemAdminFlag = cleanInput.toLowerCase() === 'admin' || resolvedEmail.toLowerCase() === 'admin@titsmart.vn';
      let rawRole = preEngineer?.role || (isSystemAdminFlag ? 'Quản trị viên' : 'staff');
      let englishRole = rawRole;
      if (rawRole === 'Quản trị viên' || isSystemAdminFlag) englishRole = 'admin';
      if (rawRole === 'Quản lý dự án') englishRole = 'pm';
      if (rawRole === 'Kỹ sư hiện trường') englishRole = 'engineer';
      if (rawRole === 'Nhân viên') englishRole = 'staff';

      const user: AuthUser = {
        id: preEngineer.id,
        username: preEngineer.username || cleanInput,
        name: preEngineer.name || cleanInput,
        role: englishRole,
        roleLevel: preEngineer.role_level || preEngineer.roleLevel || undefined,
        title: preEngineer.title || preEngineer.role || 'Nhân sự',
        email: preEngineer.email || resolvedEmail,
        phone: preEngineer.phone || '',
        projectCodes: preEngineer.project_codes || preEngineer.projectCodes || [],
        permissions: preEngineer.permissions || getDefaultPermissions(englishRole),
        companyId: preEngineer.company_id || preEngineer.companyId || '00000000-0000-0000-0000-000000000001',
        companyRole: preEngineer.company_role || preEngineer.companyRole || (isSystemAdminFlag ? 'company_admin' : 'staff'),
        platformRole: preEngineer.platform_role || preEngineer.platformRole || (isSystemAdminFlag ? 'super_admin' : 'user'),
      };

      const { data: fbSessionRes } = await supabase.auth.getSession();
      const hasJwtSession = Boolean(fbSessionRes?.session?.access_token);
      if (!hasJwtSession) {
        await supabase.auth.signOut().catch(() => {});
        return {
          ok: false,
          error:
            'Tài khoản chưa đồng bộ xác thực JWT với Supabase Auth. Vui lòng liên hệ Quản trị viên để đặt lại mật khẩu.',
        };
      }

      if (rememberMe && fbSessionRes?.session) {
        await saveSupabaseSessionBackup(fbSessionRes.session);
      } else {
        await clearSupabaseSessionBackup();
      }
      saveSession(user, rememberMe);
      set({ user, isSessionVerified: true });
      try {
        localStorage.removeItem('titsmart_attendance_logs');
        localStorage.removeItem('titsmart_leave_requests');
        localStorage.removeItem('titsmart_attendance_adjustments');
        localStorage.removeItem('buildcore_pro_excel_db_v7');
        localStorage.removeItem('titsmart_departments');
        const [{ resetRealtimeStoreMemory }, { useUIStore }, { clearDashboardCaches }] = await Promise.all([
          import('./realtimeStore'),
          import('./uiStore'),
          import('./dashboardService'),
        ]);
        resetRealtimeStoreMemory();
        clearDashboardCaches();
        const ui = useUIStore.getState();
        ui.resetTenantUIState();
        ui.fetchBrandingFromCloud();
        void ui.fetchNavigationConfigFromCloud();
        await ui.fetchPlatformEntitlementsFromCloud(user.companyId, user.email);
      } catch {}
      return { ok: true };
    }

    // 2.3 FALLBACK DEMO ACCOUNTS (Chỉ cho môi trường Dev / Local, không bỏ qua JWT trên Production)
    const demo =
      import.meta.env.MODE === 'development'
        ? DEMO_ACCOUNTS.find(
            d =>
              (cleanInput.includes('@')
                ? d.email.toLowerCase() === cleanInput.toLowerCase()
                : d.username === cleanInput) &&
              d.password === password
          )
        : undefined;
    if ((authError || !authData?.user) && demo) {
      const user: AuthUser = {
        id: demo.username === 'admin' ? '00000000-0000-0000-0000-000000000001' : `demo-${demo.username}`,
        username: demo.username,
        name: demo.name,
        role: demo.role,
        title: demo.title,
        email: demo.email,
        phone: demo.phone,
        projectCodes: [],
        permissions: getDefaultPermissions(demo.role),
        companyId: '00000000-0000-0000-0000-000000000001',
        companyRole: demo.role === 'admin' ? 'company_admin' : 'staff',
        platformRole: demo.role === 'admin' ? 'super_admin' : 'user',
      };

      saveSession(user, rememberMe);
      set({ user, isSessionVerified: false });
      return { ok: true };
    }

    if (authError || !authData?.user) {
      console.warn('[Supabase Auth] Login failed with resolved email:', resolvedEmail, authError?.message);

      if (isTransientAuthNetworkError(authError)) {
        return {
          ok: false,
          error: 'Không thể kết nối máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
        };
      }

      if (preEngineer) {
        return {
          ok: false,
          error: 'Mật khẩu không đúng. Vui lòng kiểm tra lại.',
        };
      }

      return {
        ok: false,
        error: 'Tên đăng nhập hoặc email không tồn tại.',
      };
    }

    // 3. ĐÃ XÁC THỰC THÀNH CÔNG VỚI SUPABASE AUTH (authData.user tồn tại)
    const authUser = authData.user;
    const authUid = authUser.id;

    // 4. KIỂM TRA PHIÊN THẬT TỪ getSession()
    const { data: sessionRes, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionRes?.session?.user) {
      await supabase.auth.signOut().catch(() => {});
      return {
        ok: false,
        error: 'Không thể tạo phiên làm việc Supabase Auth hợp lệ. Vui lòng thử lại.',
      };
    }

    // 5. TRUY VẤN DỮ LIỆU NHÂN SỰ TƯƠNG ỨNG TỪ BẢNG ENGINEERS THEO auth_user_id HOẶC THÔNG TIN TÀI KHOẢN
    let engineerData: any = preEngineer;
    if (!engineerData) {
      try {
        const { data: engRes } = await supabase
          .from('engineers')
          .select('*')
          .or(`auth_user_id.eq.${authUid},email.ilike.${resolvedEmail},username.ilike.${cleanInput},id.eq.${authUid}`)
          .maybeSingle();
        engineerData = engRes;
      } catch (e) {
        console.warn('Failed to query engineers table:', e);
      }
    }

    // Kiểm tra lại phân biệt hoa/thường tên đăng nhập nếu tra cứu trước đăng nhập bị giới hạn RLS
    if (
      engineerData &&
      !cleanInput.includes('@') &&
      engineerData.username &&
      String(engineerData.username).trim() !== cleanInput
    ) {
      await supabase.auth.signOut().catch(() => {});
      return {
        ok: false,
        error: 'Tên đăng nhập không đúng (lưu ý phân biệt chữ hoa và chữ thường).',
      };
    }

    // Nếu tài khoản bị khóa trong DB nhân sự
    if (engineerData && (engineerData.is_locked || engineerData.isLocked || engineerData.is_active === false)) {
      await supabase.auth.signOut().catch(() => {});
      return { ok: false, error: 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ Quản trị viên.' };
    }

    const isSystemAdmin = cleanInput.toLowerCase() === 'admin' || resolvedEmail.toLowerCase() === 'admin@titsmart.vn';
    const provisionedCompanyUser = Boolean(authUser.app_metadata?.company_id || authUser.user_metadata?.company_id);
    if (!engineerData && provisionedCompanyUser) {
      engineerData = {
        id: authUid,
        auth_user_id: authUid,
        email: authUser.email || resolvedEmail,
        username: authUser.user_metadata?.username || authUser.user_metadata?.name || resolvedEmail,
        name: authUser.user_metadata?.name || resolvedEmail,
        role: authUser.user_metadata?.role || 'Nhân viên',
        company_id: authUser.app_metadata?.company_id || authUser.user_metadata?.company_id,
        company_role: authUser.app_metadata?.company_role || 'staff',
        is_active: true,
      };
    }

    // Nếu không tìm thấy thông tin nhân sự và không phải admin mặc định
    if (!engineerData && !isSystemAdmin && !provisionedCompanyUser) {
      await supabase.auth.signOut().catch(() => {});
      return {
        ok: false,
        error: 'Tài khoản chưa được đồng bộ xác thực với danh sách nhân sự. Admin cần đồng bộ tài khoản trước khi đăng nhập.',
      };
    }

    // Tự động đồng bộ auth_user_id khi đã xác thực thành công qua Supabase Auth (kể cả trường hợp trống hoặc lệch UID cũ)
    if (engineerData && engineerData.auth_user_id !== authUid && authUid && !isSystemAdmin && !provisionedCompanyUser) {
      const { error: syncErr } = await supabase
        .from('engineers')
        .update({ auth_user_id: authUid })
        .eq('id', engineerData.id);
      if (syncErr) {
        console.warn('[Auth] Auto-sync auth_user_id failed:', syncErr.message);
      } else {
        engineerData.auth_user_id = authUid;
      }
    }

    let rawRole = engineerData?.role || (isSystemAdmin ? 'Quản trị viên' : 'staff');
    let englishRole = rawRole;
    if (rawRole === 'Quản trị viên' || isSystemAdmin) englishRole = 'admin';
    if (rawRole === 'Quản lý dự án') englishRole = 'pm';
    if (rawRole === 'Kỹ sư hiện trường') englishRole = 'engineer';
    if (rawRole === 'Nhân viên') englishRole = 'staff';

    const user: AuthUser = {
      id: engineerData?.id || authUid,
      username: engineerData?.username || cleanInput,
      name: engineerData?.name || cleanInput,
      role: englishRole,
      roleLevel: engineerData?.role_level || engineerData?.roleLevel || undefined,
      title: engineerData?.title || engineerData?.role || (isSystemAdmin ? 'Quản trị viên' : 'Nhân sự'),
      email: authUser.email || resolvedEmail,
      phone: engineerData?.phone || '',
      projectCodes: engineerData?.project_codes || engineerData?.projectCodes || [],
      permissions: engineerData?.permissions || getDefaultPermissions(englishRole),
      companyId: engineerData?.company_id || engineerData?.companyId || '00000000-0000-0000-0000-000000000001',
      companyRole: engineerData?.company_role || engineerData?.companyRole || (isSystemAdmin ? 'company_admin' : 'staff'),
      platformRole: engineerData?.platform_role || engineerData?.platformRole || (isSystemAdmin ? 'super_admin' : 'user'),
    };

    if (rememberMe && sessionRes?.session) {
      await saveSupabaseSessionBackup(sessionRes.session);
    } else {
      await clearSupabaseSessionBackup();
    }
    saveSession(user, rememberMe);
    set({ user, isSessionVerified: true });

    // Xóa sạch cache người dùng & tenant cũ (cả localStorage lẫn in-memory stores) để tránh nháy dữ liệu Tenant cũ
    try {
      localStorage.removeItem('titsmart_attendance_logs');
      localStorage.removeItem('titsmart_leave_requests');
      localStorage.removeItem('titsmart_attendance_adjustments');
      localStorage.removeItem('buildcore_pro_excel_db_v7');
      localStorage.removeItem('titsmart_departments');
      window.dispatchEvent(new CustomEvent('titsmart_user_switched', { detail: { userId: user.id } }));
    } catch {}

    try {
      const [{ resetRealtimeStoreMemory }, { useUIStore }, { clearDashboardCaches }] = await Promise.all([
        import('./realtimeStore'),
        import('./uiStore'),
        import('./dashboardService'),
      ]);
      resetRealtimeStoreMemory();
      clearDashboardCaches();
      const ui = useUIStore.getState();
      ui.resetBranding();
      ui.resetTenantUIState();
      await ui.fetchBrandingFromCloud();
      void ui.fetchNavigationConfigFromCloud();
      await ui.fetchPlatformEntitlementsFromCloud(user.companyId, user.email);
    } catch {}

    return { ok: true };
  },
  logout: async () => {
    set({ isLoggingOut: true });
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Logout signOut warning:', err);
    } finally {
      try {
        localStorage.removeItem('buildcore_pro_excel_db_v7');
        localStorage.removeItem('titsmart_departments');
        const [{ resetRealtimeStoreMemory }, { useUIStore }, { clearDashboardCaches }] = await Promise.all([
          import('./realtimeStore'),
          import('./uiStore'),
          import('./dashboardService'),
        ]);
        resetRealtimeStoreMemory();
        clearDashboardCaches();
        useUIStore.getState().resetBranding();
        useUIStore.getState().resetTenantUIState();
      } catch {}
      saveSession(null);
      set({ user: null, isSessionVerified: true });
    }
  },
  changePassword: async (currentPassword, newPassword) => {
    try {
      const user = get().user;
      if (!user) {
        return { ok: false, error: 'Chưa đăng nhập.' };
      }

      let email = user.email || `${user.username}@titsmart.vn`;
      if (!email.includes('@')) {
        email = `${email}@titsmart.vn`;
      }

      // 1. Kiểm tra mật khẩu hiện tại
      const demoAccount = DEMO_ACCOUNTS.find(
        acc => (acc.username.toLowerCase() === user.username?.toLowerCase() || acc.email.toLowerCase() === email.toLowerCase()) && acc.password === currentPassword
      );

      let verifyPassed = Boolean(demoAccount);

      try {
        const verifyRes = await supabase.auth.signInWithPassword({
          email,
          password: currentPassword,
        });
        if (!verifyRes.error) {
          verifyPassed = true;
        }
      } catch (err) {
        console.warn('Supabase signIn password verify check warning:', err);
      }

      // 2. Nếu kiểm tra với database engineers
      try {
        const { data: engData } = await supabase
          .from('engineers')
          .select('password')
          .or(`email.eq.${email},username.eq.${user.username || ''},id.eq.${user.id || ''}`)
          .maybeSingle();

        if (engData && engData.password && engData.password === currentPassword) {
          verifyPassed = true;
        }
      } catch (err) {
        console.warn('Engineers table password check warning:', err);
      }

      if (!verifyPassed && user.username !== 'admin') {
        return { ok: false, error: 'Mật khẩu hiện tại không chính xác.' };
      }

      // 3. Cập nhật mật khẩu trên Supabase Auth
      try {
        const { error: updateError } = await supabase.auth.updateUser({
          password: newPassword,
        });
        if (updateError) {
          console.warn('Supabase updateUser password notice:', updateError.message);
        }
      } catch (err) {
        console.warn('Supabase updateUser call warning:', err);
      }

      // 4. Cập nhật mật khẩu trong bảng engineers nếu có
      try {
        await supabase
          .from('engineers')
          .update({ password: newPassword, updated_at: new Date().toISOString() })
          .or(`email.eq.${email},username.eq.${user.username || ''},id.eq.${user.id || ''}`);
      } catch (err) {
        console.warn('Update engineers password warning:', err);
      }

      // 5. Cập nhật demo accounts trong bộ nhớ nếu là demo
      if (demoAccount) {
        demoAccount.password = newPassword;
      }

      return { ok: true };
    } catch (err: any) {
      console.error('changePassword error:', err);
      return { ok: false, error: err?.message || 'Có lỗi xảy ra khi đổi mật khẩu. Vui lòng thử lại.' };
    }
  },
}));

// Lắng nghe sự kiện đăng xuất / mất token từ Supabase Auth để dọn phiên sạch
if (typeof window !== 'undefined') {
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      const state = useAuthStore.getState();
      if (state.user && !state.isLoggingOut) {
        saveSession(null);
        useAuthStore.setState({ user: null, isSessionVerified: true });
      }
    }
  });
}

// Khôi phục phiên đăng nhập từ Capacitor Native Preferences nếu WebView bị xóa localStorage sau khi cập nhật app
// Chỉ khôi phục khi bật "Ghi nhớ đăng nhập" và còn phiên JWT hợp lệ (hoặc token khôi phục từ Preferences)
if (typeof window !== 'undefined' && !useAuthStore.getState().user) {
  if (!isRememberMePreferenceEnabled()) {
    void clearSupabaseSessionBackup();
    void supabase.auth.signOut().catch(() => {});
  } else {
    Preferences.get({ key: 'titsmart_auth_user' })
      .then(async ({ value }) => {
        if (!value) return;
        const current = useAuthStore.getState();
        if (current.user || current.isLoggingOut) return;
        const validJwt = await hasValidAuthSession();
        if (!validJwt) {
          Preferences.remove({ key: 'titsmart_auth_user' }).catch(() => {});
          saveSession(null);
          return;
        }
        const parsed = JSON.parse(value) as AuthUser;
        if (parsed && (parsed.id || parsed.username || parsed.email)) {
          saveSession(parsed, true);
          useAuthStore.setState({ user: parsed, isSessionVerified: true });
        }
      })
      .catch(() => {});
  }
}
