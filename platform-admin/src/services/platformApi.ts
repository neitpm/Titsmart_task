import { supabase, supabaseAnonKey, supabaseUrl } from '../lib/supabase';
import {
  CompanyAdminAccount,
  CompanyModuleItem,
  CompanySubscriptionItem,
  PlatformAdminProfile,
  PlatformAuditLogItem,
  PlatformCompany,
  PlatformModuleCatalogItem,
} from '../types/platform';

const API_BASE = `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/platform-admin-api`;

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data: sessionRes } = await supabase.auth.getSession();
  const token = sessionRes?.session?.access_token;
  if (!token) {
    throw new Error('Phiên đăng nhập Super Admin đã hết hạn. Vui lòng đăng nhập lại.');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.error || `Lỗi máy chủ Platform API (HTTP ${res.status})`);
  }
  return payload as T;
}

export const platformApi = {
  getMe: () => request<{ admin: PlatformAdminProfile }>('/me'),

  getModules: () => request<{ modules: PlatformModuleCatalogItem[] }>('/modules'),

  getCompanies: () =>
    request<{ companies: PlatformCompany[]; all_modules: PlatformModuleCatalogItem[] }>('/companies'),

  getCompanyDetail: (id: string) =>
    request<{
      company: PlatformCompany;
      modules: CompanyModuleItem[];
      subscriptions: CompanySubscriptionItem[];
      company_admins: CompanyAdminAccount[];
      user_count: number;
      audit_logs: PlatformAuditLogItem[];
    }>(`/companies/${encodeURIComponent(id)}`),

  createCompany: (body: {
    code: string;
    name: string;
    slogan?: string;
    tax_code?: string;
    plan: string;
    max_users: number;
    price_vnd: number;
    billing_cycle: string;
    expires_at: string | null;
    admin_name: string;
    admin_email: string;
    admin_username?: string;
    admin_password: string;
    admin_phone?: string;
    enabled_modules: string[];
  }) =>
    request<{ company: PlatformCompany; admin_user: CompanyAdminAccount; enabled_modules: string[] }>('/companies', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateCompanyModules: (
    companyId: string,
    body: {
      enabled_modules: string[];
      max_users?: number;
      expires_at?: string | null;
      plan?: string;
    }
  ) =>
    request<{ success: boolean; enabled_modules: string[] }>(
      `/companies/${encodeURIComponent(companyId)}/modules`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      }
    ),

  updateCompanyStatus: (
    companyId: string,
    body: {
      status?: string;
      name?: string;
      slogan?: string;
      plan?: string;
      max_users?: number;
      expires_at?: string | null;
      admin_phone?: string;
      price_vnd?: number;
      billing_cycle?: string;
      starts_at?: string;
      note?: string;
      record_subscription?: boolean;
    }
  ) =>
    request<{ company: PlatformCompany }>(`/companies/${encodeURIComponent(companyId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  resetCompanyAdminPassword: (
    companyId: string,
    body: { engineer_id?: string; new_password: string }
  ) =>
    request<{ success: boolean; message: string }>(
      `/companies/${encodeURIComponent(companyId)}/reset-admin-password`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  getSubscriptions: () => request<{ subscriptions: CompanySubscriptionItem[] }>('/subscriptions'),

  getAuditLogs: () => request<{ logs: PlatformAuditLogItem[] }>('/audit-logs'),
};
