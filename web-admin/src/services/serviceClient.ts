import { isCloudSupabase, supabase, supabaseAnonKey, supabaseUrl } from '../lib/supabase';

const NON_FALLBACK_STATUSES = new Set([400, 401, 403, 409, 422]);
const UNAVAILABLE_STATUSES = new Set([0, 404, 502, 503]);

export class EdgeServiceError extends Error {
  status: number;
  isServiceUnavailable: boolean;
  isBusinessOrAuthError: boolean;

  constructor(message: string, status = 500, isServiceUnavailable = false) {
    super(message);
    this.name = 'EdgeServiceError';
    this.status = status;
    this.isBusinessOrAuthError = NON_FALLBACK_STATUSES.has(status);
    // Tuyệt đối không coi lỗi nghiệp vụ/phân quyền (400, 401, 403, 409, 422) là lỗi hạ tầng
    this.isServiceUnavailable = !this.isBusinessOrAuthError && isServiceUnavailable;
  }
}

export const isBusinessOrPermissionError = (err: unknown): boolean => {
  if (err instanceof EdgeServiceError) {
    return err.isBusinessOrAuthError || NON_FALLBACK_STATUSES.has(err.status);
  }
  return false;
};

/**
 * Chỉ cho phép fallback sang DB/RPC trực tiếp khi Edge Function chưa được deploy (404),
 * nghẽn gateway (502/503) hoặc mất kết nối mạng (status = 0).
 * TUYỆT ĐỐI không fallback khi Edge trả 400 / 401 / 403 / 409 / 422 / 500.
 */
export const shouldFallbackEdgeService = (err: unknown): boolean => {
  if (!(err instanceof EdgeServiceError)) return false;
  if (err.isBusinessOrAuthError || NON_FALLBACK_STATUSES.has(err.status)) return false;
  return err.isServiceUnavailable && UNAVAILABLE_STATUSES.has(err.status);
};

export const isEdgeFinanceEnabled = (): boolean => {
  const flag = String(import.meta.env.VITE_ENABLE_EDGE_FINANCE ?? '').trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  return isCloudSupabase;
};

export const isEdgeInventoryEnabled = (): boolean => {
  const flag = String(import.meta.env.VITE_ENABLE_EDGE_INVENTORY ?? '').trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  return isCloudSupabase;
};

export const isEdgeHrEnabled = (): boolean => {
  const flag = String(import.meta.env.VITE_ENABLE_EDGE_HR ?? '').trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  return isCloudSupabase;
};

export const isEdgeProjectTaskEnabled = (): boolean => {
  const flag = String(import.meta.env.VITE_ENABLE_EDGE_PROJECT_TASK ?? '').trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  return isCloudSupabase;
};

export const isEdgeAutomationEnabled = (): boolean => {
  const flag = String(import.meta.env.VITE_ENABLE_EDGE_AUTOMATION ?? '').trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  return isCloudSupabase;
};

async function resolveValidAccessToken(forceRefresh = false): Promise<string | null> {
  try {
    if (forceRefresh) {
      const { data: refreshed, error } = await supabase.auth.refreshSession();
      if (!error && refreshed?.session?.access_token) {
        return refreshed.session.access_token;
      }
      return null;
    }

    const { data: sessionRes, error: sessionErr } = await supabase.auth.getSession();
    const session = sessionRes?.session;
    if (sessionErr || !session?.access_token) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      return refreshed?.session?.access_token || null;
    }

    const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0;
    if (expiresAtMs > 0 && expiresAtMs <= Date.now() + 60_000) {
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshed?.session?.access_token) {
        return refreshed.session.access_token;
      }
    }

    return session.access_token;
  } catch {
    return null;
  }
}

function redirectToLoginOnMissingSession() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('titsmart_auth_session');
  } catch {
    // ignore storage errors
  }
  const hash = window.location.hash || '';
  if (!hash.includes('/login')) {
    window.location.hash = '#/login';
  }
}

function parseErrorMessage(payload: any, status: number, serviceName: string): string {
  const rawMsg =
    (typeof payload?.error === 'string' && payload.error) ||
    (typeof payload?.message === 'string' && payload.message) ||
    (typeof payload?.msg === 'string' && payload.msg) ||
    '';

  if (rawMsg.trim()) return rawMsg.trim();
  if (status === 401) return 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.';
  if (status === 403) return 'Bạn hoặc doanh nghiệp không có quyền thực hiện thao tác này.';
  if (status === 404) return `Dịch vụ ${serviceName} chưa khả dụng (HTTP 404).`;
  return `Lỗi máy chủ ${serviceName} (HTTP ${status}).`;
}

/**
 * Cổng gọi tập trung tới các Edge Function Microservices (Deno).
 * Luôn kiểm tra & làm mới JWT trước khi gọi — không bao giờ bắn request ẩn danh (anon).
 */
export async function callEdgeService<T = any>(
  serviceName: string,
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await resolveValidAccessToken(false);
  if (!token) {
    redirectToLoginOnMissingSession();
    throw new EdgeServiceError(
      'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      401,
      false
    );
  }

  const normalizedBase = supabaseUrl.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${normalizedBase}/functions/v1/${serviceName}${normalizedPath}`;

  const executeFetch = async (bearerToken: string): Promise<Response> => {
    try {
      return await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${bearerToken}`,
          ...(options.headers || {}),
        },
      });
    } catch (networkErr: any) {
      throw new EdgeServiceError(
        networkErr?.message || `Không kết nối được tới ${serviceName}.`,
        0,
        true
      );
    }
  };

  let res = await executeFetch(token);
  if (res.status === 401) {
    const refreshedToken = await resolveValidAccessToken(true);
    if (refreshedToken) {
      res = await executeFetch(refreshedToken);
    } else {
      redirectToLoginOnMissingSession();
      throw new EdgeServiceError(
        'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        401,
        false
      );
    }
  }

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) {
      redirectToLoginOnMissingSession();
    }
    const msg = parseErrorMessage(payload, res.status, serviceName);
    // Chỉ coi là chưa khả dụng khi 404 (chưa deploy function) hoặc 502/503 gateway.
    // 400 / 401 / 403 / 409 / 422 luôn ném lỗi thẳng ra UI, KHÔNG BAO GIỜ fallback DB.
    const isUnavailable =
      !NON_FALLBACK_STATUSES.has(res.status) && UNAVAILABLE_STATUSES.has(res.status);
    throw new EdgeServiceError(msg, res.status, isUnavailable);
  }

  return payload as T;
}
