import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

const LOCAL_LAN_IP = '10.0.2.2'; // IP đại diện cho Host PC trên Android Emulator
const LOCAL_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const FALLBACK_CONFIG_URL = 'https://missing-env.supabase.invalid';
const FALLBACK_CONFIG_KEY = 'missing-vite-supabase-anon-key';

const envUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const envKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

let supabaseUrl = '';
let supabaseAnonKey = '';
let supabaseConfigError: string | null = null;

// Khi lập trình ở môi trường dev (development mode / dev:local) -> Kết nối DB Local hoặc env chỉ định
if (import.meta.env.MODE === 'development') {
  if (Capacitor.isNativePlatform()) {
    // Trên máy ảo Android Emulator, 127.0.0.1 trỏ về chính cái điện thoại ảo nên bị 'Failed to fetch'.
    // Tự động thay 127.0.0.1 / localhost thành 10.0.2.2 để kết nối về Supabase trên PC.
    if (envUrl && !envUrl.includes('supabase.co')) {
      supabaseUrl = envUrl.replace('127.0.0.1', LOCAL_LAN_IP).replace('localhost', LOCAL_LAN_IP);
    } else {
      supabaseUrl = `http://${LOCAL_LAN_IP}:54321`;
    }
    supabaseAnonKey = envKey || LOCAL_ANON_KEY;
  } else if (envUrl) {
    supabaseUrl = envUrl.replace(/\/+$/, '');
    supabaseAnonKey = envKey || LOCAL_ANON_KEY;
  } else {
    supabaseUrl = 'http://127.0.0.1:54321';
    supabaseAnonKey = LOCAL_ANON_KEY;
  }
} else {
  // Khi phát hành bản Production (Cloud hoặc VPS Self-Hosted): bắt buộc đọc từ biến môi trường VITE_*
  if (!envUrl || !envKey) {
    supabaseConfigError =
      'Thiếu biến môi trường VITE_SUPABASE_URL hoặc VITE_SUPABASE_ANON_KEY trong môi trường production (.env.production / Netlify Environment Variables).';
    console.error(`[Supabase Config] ${supabaseConfigError}`);
    supabaseUrl = (envUrl || FALLBACK_CONFIG_URL).replace(/\/+$/, '');
    supabaseAnonKey = envKey || FALLBACK_CONFIG_KEY;
  } else {
    supabaseUrl = envUrl.replace(/\/+$/, '');
    supabaseAnonKey = envKey;
  }
}

const isLoopbackSupabaseUrl = /^https?:\/\/(127\.0\.0\.1|localhost|10\.0\.2\.2)(:\d+)?(\/|$)/i.test(supabaseUrl);
export const isCloudSupabase = !isLoopbackSupabaseUrl;
export { supabaseUrl, supabaseAnonKey, supabaseConfigError };

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: {
    timeout: 20000,
  }
});

export const SUPABASE_SESSION_BACKUP_KEY = 'titsmart_supabase_session';
export const REMEMBER_ME_STORAGE_KEY = 'titsmart_remember_me';

export function isRememberMePreferenceEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem(REMEMBER_ME_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export async function saveSupabaseSessionBackup(
  session: { access_token?: string | null; refresh_token?: string | null } | null | undefined
): Promise<void> {
  if (!session?.access_token || !session?.refresh_token) return;
  if (!isRememberMePreferenceEnabled()) return;
  try {
    await Preferences.set({
      key: SUPABASE_SESSION_BACKUP_KEY,
      value: JSON.stringify({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      }),
    });
  } catch {}
}

export async function clearSupabaseSessionBackup(): Promise<void> {
  try {
    await Preferences.remove({ key: SUPABASE_SESSION_BACKUP_KEY });
  } catch {}
}

export function isInvalidRefreshTokenError(err: any): boolean {
  if (!err) return false;
  const status = Number(err?.status || err?.statusCode || 0);
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || err?.error_description || '').toLowerCase();
  if (status === 400 || status === 401 || status === 403) {
    return true;
  }
  return /invalid_grant|refresh_token_not_found|invalid refresh token|already used|session_not_found|token has expired|revoked/i.test(
    `${code} ${msg}`
  );
}

export function isTransientAuthNetworkError(err: any): boolean {
  if (!err || isInvalidRefreshTokenError(err)) return false;
  const name = String(err?.name || '');
  const status = Number(err?.status || err?.statusCode || -1);
  const msg = String(err?.message || err?.error_description || '').toLowerCase();
  if (name === 'AuthRetryableFetchError') return true;
  if (status === 0 || status === 502 || status === 503 || status === 504) return true;
  return /failed to fetch|networkerror|network request failed|load failed|timeout|timed out|aborted|econnrefused|enotfound|etimedout|offline|internet disconnected/i.test(
    msg
  );
}

if (typeof window !== 'undefined') {
  supabase.auth.onAuthStateChange((event, session) => {
    if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session) {
      void saveSupabaseSessionBackup(session);
    } else if (event === 'SIGNED_OUT') {
      void clearSupabaseSessionBackup();
    }
  });
}

let validSessionCheckInFlight: Promise<boolean> | null = null;
let authErrorRecoveryInFlight: Promise<boolean> | null = null;

/**
 * Kiểm tra xem Supabase Auth có JWT access_token còn hiệu lực hay không.
 * Nếu token sắp hết hạn hoặc đã hết hạn, chủ động thử refreshSession() 1 lần.
 * Không ép đăng xuất nếu chỉ gặp lỗi mạng tạm thời khi refresh/khôi phục.
 */
export async function hasValidAuthSession(): Promise<boolean> {
  if (supabaseConfigError) return false;
  if (validSessionCheckInFlight) return validSessionCheckInFlight;
  validSessionCheckInFlight = (async () => {
    try {
      let { data: sessionRes, error: sessionErr } = await supabase.auth.getSession();
      let session = sessionRes?.session;

      if ((sessionErr || !session?.access_token) && isRememberMePreferenceEnabled()) {
        try {
          const { value: backupRaw } = await Preferences.get({ key: SUPABASE_SESSION_BACKUP_KEY });
          if (backupRaw) {
            const parsed = JSON.parse(backupRaw) as { access_token?: string; refresh_token?: string };
            if (parsed?.access_token && parsed?.refresh_token) {
              const { data: setRes, error: setErr } = await supabase.auth.setSession({
                access_token: parsed.access_token,
                refresh_token: parsed.refresh_token,
              });
              if (!setErr && setRes?.session?.access_token) {
                session = setRes.session;
                sessionErr = null;
              } else if (setErr && !isInvalidRefreshTokenError(setErr) && isTransientAuthNetworkError(setErr)) {
                console.warn('[Auth] Lỗi mạng tạm thời khi khôi phục session từ Preferences, giữ phiên cục bộ.');
                return true;
              } else if (setErr && isInvalidRefreshTokenError(setErr)) {
                await clearSupabaseSessionBackup();
                return false;
              }
            }
          }
        } catch (restoreErr) {
          if (isTransientAuthNetworkError(restoreErr)) {
            return true;
          }
        }
      }

      if (sessionErr || !session?.access_token) {
        return false;
      }

      const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0;
      if (expiresAtMs > 0 && expiresAtMs <= Date.now() + 60_000) {
        const hasLocalRefresh = Boolean(session.refresh_token);
        const { data: refreshRes, error: refreshErr } = await supabase.auth.refreshSession();
        if (refreshErr || !refreshRes?.session?.access_token) {
          if (hasLocalRefresh && !isInvalidRefreshTokenError(refreshErr) && isTransientAuthNetworkError(refreshErr)) {
            console.warn('[Auth] Lỗi mạng tạm thời khi refresh token lúc khởi động, giữ phiên hiện tại:', refreshErr?.message);
            return true;
          }
          if (isInvalidRefreshTokenError(refreshErr)) {
            await clearSupabaseSessionBackup();
          }
          return false;
        }
        await saveSupabaseSessionBackup(refreshRes.session);
      } else {
        await saveSupabaseSessionBackup(session);
      }
      return true;
    } catch (err) {
      if (isTransientAuthNetworkError(err)) {
        return true;
      }
      return false;
    }
  })().finally(() => {
    validSessionCheckInFlight = null;
  });
  return validSessionCheckInFlight;
}

export function isAuthPermissionError(err: any): boolean {
  if (!err) return false;
  const target = err?.error || err;
  const code = String(target?.code || '').toUpperCase();
  const status = Number(target?.status || target?.statusCode || 0);
  const msg = String(target?.message || '');
  return (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 401 ||
    /permission denied|jwt expired|not authenticated/i.test(msg)
  );
}

/**
 * Khi gặp lỗi 42501 / PGRST301 / 401: thử refreshSession() 1 lần.
 * Chỉ đăng xuất khi Auth server xác nhận refresh token không còn hợp lệ (không ép đăng xuất khi mất mạng tạm thời).
 */
export async function recoverOrForceLogoutOnAuthError(err?: any): Promise<boolean> {
  if (err && !isAuthPermissionError(err)) {
    return false;
  }
  if (authErrorRecoveryInFlight) return authErrorRecoveryInFlight;
  authErrorRecoveryInFlight = (async () => {
    let hasLocalToken = false;
    try {
      const { data: curRes } = await supabase.auth.getSession();
      if (curRes?.session?.refresh_token) {
        hasLocalToken = true;
      } else if (isRememberMePreferenceEnabled()) {
        const { value: backupRaw } = await Preferences.get({ key: SUPABASE_SESSION_BACKUP_KEY });
        if (backupRaw) {
          const parsed = JSON.parse(backupRaw) as { access_token?: string; refresh_token?: string };
          if (parsed?.access_token && parsed?.refresh_token) {
            hasLocalToken = true;
            const { data: setRes, error: setErr } = await supabase.auth.setSession({
              access_token: parsed.access_token,
              refresh_token: parsed.refresh_token,
            });
            if (!setErr && setRes?.session?.access_token) {
              await saveSupabaseSessionBackup(setRes.session);
              return true;
            }
            if (setErr && !isInvalidRefreshTokenError(setErr) && isTransientAuthNetworkError(setErr)) {
              return false;
            }
          }
        }
      }
    } catch (e) {
      if (isTransientAuthNetworkError(e)) {
        return false;
      }
    }

    try {
      const { data: refreshRes, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshRes?.session?.access_token) {
        await saveSupabaseSessionBackup(refreshRes.session);
        return true;
      }
      if (refreshErr && hasLocalToken && !isInvalidRefreshTokenError(refreshErr) && isTransientAuthNetworkError(refreshErr)) {
        console.warn('[Auth] Lỗi mạng tạm thời khi khôi phục phiên, không ép logout:', refreshErr.message);
        return false;
      }
    } catch (e) {
      if (hasLocalToken && isTransientAuthNetworkError(e)) {
        return false;
      }
    }

    await clearSupabaseSessionBackup();
    try {
      const { useAuthStore } = await import('../services/authStore');
      const state = useAuthStore.getState();
      if (state.user && !state.isLoggingOut) {
        try {
          sessionStorage.setItem(
            'titsmart_login_notice',
            'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
          );
        } catch {}
        await state.logout();
        if (typeof window !== 'undefined') {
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
        }
      }
    } catch {}
    return false;
  })().finally(() => {
    authErrorRecoveryInFlight = null;
  });
  return authErrorRecoveryInFlight;
}
