import { supabase, supabaseAnonKey, supabaseUrl } from '../lib/supabase';
import {
  CleanupLogsResult,
  CompanyAdminAccount,
  CompanyBrandingInfo,
  CompanyModuleItem,
  CompanySubscriptionItem,
  PaymentWebhookLogItem,
  PlatformAdminProfile,
  PlatformAuditLogItem,
  PlatformBillingSettings,
  PlatformCompany,
  PlatformDbHealth,
  PlatformModuleCatalogItem,
  SubscriptionInvoiceItem,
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
      branding?: CompanyBrandingInfo | null;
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
    logo_url?: string;
    hotline?: string;
    address?: string;
    email?: string;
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
      logo_url?: string | null;
      hotline?: string | null;
      address?: string | null;
      email?: string | null;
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

  getBillingSettings: () => request<{ settings: PlatformBillingSettings }>('/billing/settings'),

  updateBillingSettings: (body: Partial<PlatformBillingSettings>) =>
    request<{ settings: PlatformBillingSettings }>('/billing/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  getBillingInvoices: (params?: { company_id?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.company_id) qs.set('company_id', params.company_id);
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ invoices: SubscriptionInvoiceItem[]; webhookLogs: PaymentWebhookLogItem[] }>(
      `/billing/invoices${suffix}`
    );
  },

  createCompanyInvoice: (
    companyId: string,
    body: {
      period_months: number;
      amount_vnd: number;
      plan_name?: string;
      billing_cycle?: string;
      due_days?: number;
      note?: string;
    }
  ) =>
    request<{ invoice: SubscriptionInvoiceItem }>(
      `/companies/${encodeURIComponent(companyId)}/invoices`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  markInvoicePaid: (invoiceId: string, body?: { payment_reference?: string; note?: string }) =>
    request<{ success: boolean; invoice: SubscriptionInvoiceItem; new_expiry_date: string }>(
      `/billing/invoices/${encodeURIComponent(invoiceId)}/mark-paid`,
      {
        method: 'POST',
        body: JSON.stringify(body || {}),
      }
    ),

  cancelInvoice: (invoiceId: string) =>
    request<{ invoice: SubscriptionInvoiceItem }>(
      `/billing/invoices/${encodeURIComponent(invoiceId)}/cancel`,
      { method: 'POST' }
    ),

  runSubscriptionCron: async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) throw new Error('Phiên đăng nhập Super Admin đã hết hạn.');

    const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/subscription-cron`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data as {
      success: boolean;
      checked_date: string;
      reminders_count: number;
      expired_count: number;
    };
  },

  getSystemHealth: () => request<PlatformDbHealth>('/system/health'),

  cleanupOldLogs: (keepDays = 180) =>
    request<{ success: boolean; result: CleanupLogsResult }>('/system/cleanup-logs', {
      method: 'POST',
      body: JSON.stringify({ keepDays }),
    }),
};
