import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';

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

let validSessionCheckInFlight: Promise<boolean> | null = null;
let authErrorRecoveryInFlight: Promise<boolean> | null = null;

/**
 * Kiểm tra xem Supabase Auth có JWT access_token còn hiệu lực hay không.
 * Nếu token sắp hết hạn hoặc đã hết hạn, chủ động thử refreshSession() 1 lần.
 */
export async function hasValidAuthSession(): Promise<boolean> {
  if (supabaseConfigError) return false;
  if (validSessionCheckInFlight) return validSessionCheckInFlight;
  validSessionCheckInFlight = (async () => {
    try {
      const { data: sessionRes, error: sessionErr } = await supabase.auth.getSession();
      const session = sessionRes?.session;
      if (sessionErr || !session?.access_token) {
        return false;
      }

      const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0;
      if (expiresAtMs > 0 && expiresAtMs <= Date.now() + 60_000) {
        const { data: refreshRes, error: refreshErr } = await supabase.auth.refreshSession();
        if (refreshErr || !refreshRes?.session?.access_token) {
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    validSessionCheckInFlight = null;
  });
  return validSessionCheckInFlight;
}

export function isAuthPermissionError(err: any): boolean {
  if (!err) return false;
  const code = String(err?.code || '').toUpperCase();
  const status = Number(err?.status || err?.statusCode || 0);
  const msg = String(err?.message || '');
  return (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 401 ||
    /permission denied|jwt expired|not authenticated/i.test(msg)
  );
}

/**
 * Khi gặp lỗi 42501 / PGRST301 / 401: thử refreshSession() 1 lần.
 * Nếu vẫn thất bại, đăng xuất sạch và đưa về /login thay vì retry gây ngập Postgres Logs.
 */
export async function recoverOrForceLogoutOnAuthError(err?: any): Promise<boolean> {
  if (err && !isAuthPermissionError(err)) {
    return false;
  }
  if (authErrorRecoveryInFlight) return authErrorRecoveryInFlight;
  authErrorRecoveryInFlight = (async () => {
    try {
      const { data: refreshRes, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshRes?.session?.access_token) {
        return true;
      }
    } catch {}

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
