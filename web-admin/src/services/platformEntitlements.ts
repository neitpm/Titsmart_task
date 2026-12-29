import { supabase } from '../lib/supabase';
import { SYSTEM_MODULE_TREE } from '../utils/permissionCatalog';

export interface PlatformModuleEntitlement {
  code: string;
  name: string;
  description?: string;
  isCore?: boolean;
  isEnabled: boolean;
  startDate?: string | null;
  expiryDate?: string | null;
}

export interface PlatformPendingInvoice {
  id: string;
  company_id: string;
  invoice_code: string;
  plan_name: string;
  billing_cycle: string;
  period_months: number;
  amount_vnd: number;
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  vietqr_url?: string | null;
  bank_id?: string | null;
  account_no?: string | null;
  account_name?: string | null;
  payment_reference?: string | null;
  payment_source?: string | null;
  paid_at?: string | null;
  due_date?: string | null;
  note?: string | null;
  created_at?: string;
}

export interface PlatformCompanyEntitlements {
  companyId: string;
  company: {
    id: string;
    code: string;
    name: string;
    slogan?: string | null;
    logo_url?: string | null;
    status: string;
    plan: string;
    maxUsers?: number;
    startDate?: string | null;
    expiryDate?: string | null;
  };
  daysRemaining?: number | null;
  pendingInvoice?: PlatformPendingInvoice | null;
  modules: PlatformModuleEntitlement[];
}

export function evaluateCompanyBlockStatus(entitlements: PlatformCompanyEntitlements | null | undefined): {
  blocked: boolean;
  reason: 'locked' | 'expired' | null;
  companyName?: string;
  companyCode?: string;
  expiryDate?: string | null;
} {
  if (!entitlements?.company) {
    return { blocked: false, reason: null };
  }
  const status = String(entitlements.company.status || 'active').toLowerCase();
  const expiryDate = entitlements.company.expiryDate || null;

  if (status === 'locked' || status === 'suspended') {
    return {
      blocked: true,
      reason: 'locked',
      companyName: entitlements.company.name,
      companyCode: entitlements.company.code,
      expiryDate,
    };
  }

  if (status === 'expired') {
    return {
      blocked: true,
      reason: 'expired',
      companyName: entitlements.company.name,
      companyCode: entitlements.company.code,
      expiryDate,
    };
  }

  if (expiryDate) {
    const today = new Date().toISOString().slice(0, 10);
    if (String(expiryDate).slice(0, 10) < today) {
      return {
        blocked: true,
        reason: 'expired',
        companyName: entitlements.company.name,
        companyCode: entitlements.company.code,
        expiryDate,
      };
    }
  }

  return {
    blocked: false,
    reason: null,
    companyName: entitlements.company.name,
    companyCode: entitlements.company.code,
    expiryDate,
  };
}

/**
 * Đọc trực tiếp quyền module & trạng thái thuê bao công ty từ Supabase
 * (không còn phụ thuộc dịch vụ local http://127.0.0.1:55400).
 */
export async function fetchPlatformEntitlements(params: {
  companyId?: string;
  email?: string;
}): Promise<PlatformCompanyEntitlements | null> {
  let targetCompanyId = params.companyId || '';

  if (!targetCompanyId && params.email) {
    const { data: eng } = await supabase
      .from('engineers')
      .select('company_id')
      .ilike('email', params.email.trim())
      .maybeSingle();
    if (eng?.company_id) {
      targetCompanyId = eng.company_id;
    }
  }

  if (!targetCompanyId) {
    targetCompanyId = '00000000-0000-0000-0000-000000000001';
  }

  const [
    { data: companyRow, error: companyErr },
    { data: companyModRows, error: compModErr },
    { data: catalogRows },
    { data: pendingInvoiceRow },
  ] = await Promise.all([
    supabase
      .from('companies')
      .select('id, code, name, slogan, logo_url, status, plan, max_users, start_date, expiry_date')
      .eq('id', targetCompanyId)
      .maybeSingle(),
    supabase
      .from('company_modules')
      .select('module_id, is_enabled, enabled, starts_at, expires_at')
      .eq('company_id', targetCompanyId),
    supabase
      .from('modules')
      .select('id, code, key, name, description, is_core, sort_order')
      .order('sort_order', { ascending: true }),
    supabase
      .from('subscription_invoices')
      .select(
        'id, company_id, invoice_code, plan_name, billing_cycle, period_months, amount_vnd, status, vietqr_url, bank_id, account_no, account_name, payment_reference, payment_source, paid_at, due_date, note, created_at'
      )
      .eq('company_id', targetCompanyId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  // Nếu DB chưa có bảng multi-tenant (môi trường cũ chưa chạy migration), trả về null để fail-safe
  const isMissingTable =
    companyErr?.code === 'PGRST205' ||
    companyErr?.code === '42P01' ||
    compModErr?.code === 'PGRST205' ||
    compModErr?.code === '42P01';
  if (isMissingTable) {
    return null;
  }

  if (companyErr) {
    throw new Error(companyErr.message || 'Không thể tải thông tin công ty từ Supabase.');
  }

  if (!companyRow) {
    // Nếu truy vấn DB không lỗi missing-table nhưng không đọc được công ty (bị RLS hoặc công ty chưa kích hoạt):
    // Fail-closed cho tenant khác mặc định để không bao giờ lộ menu của các module chưa mua gói.
    if (targetCompanyId && targetCompanyId !== '00000000-0000-0000-0000-000000000001') {
      return {
        companyId: targetCompanyId,
        company: {
          id: targetCompanyId,
          code: '',
          name: '',
          status: 'active',
          plan: 'standard',
        },
        modules: SYSTEM_MODULE_TREE.map((m) => ({
          code: m.key,
          name: m.label,
          description: m.description,
          isCore: Boolean(m.core),
          isEnabled: Boolean(m.core),
        })),
      };
    }
    return null;
  }

  const today = new Date().toISOString().slice(0, 10);
  const catalogList =
    Array.isArray(catalogRows) && catalogRows.length > 0
      ? catalogRows
      : SYSTEM_MODULE_TREE.map((m) => ({
          id: m.key,
          code: m.key,
          key: m.key,
          name: m.label,
          description: m.description,
          is_core: Boolean(m.core),
        }));

  const modules: PlatformModuleEntitlement[] = catalogList.map((mod: any) => {
    const modCode = String(mod.code || mod.key || mod.id);
    const isCore = Boolean(mod.is_core);
    const hit = (companyModRows || []).find(
      (cm: any) => String(cm.module_id).toLowerCase() === String(mod.id).toLowerCase()
    );
    const rawEnabled = isCore ? true : Boolean(hit ? (hit.is_enabled ?? hit.enabled) : false);
    const modExpired = Boolean(hit?.expires_at && String(hit.expires_at).slice(0, 10) < today);
    return {
      code: modCode,
      name: mod.name || modCode,
      description: mod.description || '',
      isCore,
      isEnabled: rawEnabled && !modExpired,
      startDate: hit?.starts_at || null,
      expiryDate: hit?.expires_at || null,
    };
  });

  let daysRemaining: number | null = null;
  if (companyRow.expiry_date) {
    const exp = String(companyRow.expiry_date).slice(0, 10);
    const expMs = new Date(`${exp}T00:00:00Z`).getTime();
    const todayMs = new Date(`${today}T00:00:00Z`).getTime();
    if (!Number.isNaN(expMs) && !Number.isNaN(todayMs)) {
      daysRemaining = Math.round((expMs - todayMs) / (24 * 3600 * 1000));
    }
  }

  return {
    companyId: companyRow.id,
    company: {
      id: companyRow.id,
      code: companyRow.code,
      name: companyRow.name,
      slogan: companyRow.slogan,
      logo_url: companyRow.logo_url,
      status: companyRow.status || 'active',
      plan: companyRow.plan || 'standard',
      maxUsers: companyRow.max_users,
      startDate: companyRow.start_date,
      expiryDate: companyRow.expiry_date,
    },
    daysRemaining,
    pendingInvoice: (pendingInvoiceRow as PlatformPendingInvoice | null) || null,
    modules,
  };
}

export async function getOrCreateCompanyRenewalInvoice(
  periodMonths?: number
): Promise<PlatformPendingInvoice> {
  const args = periodMonths ? { p_period_months: periodMonths } : {};
  const { data, error } = await supabase.rpc('get_or_create_company_renewal_invoice', args);
  if (error || !data) {
    throw new Error(error?.message || 'Không khởi tạo được hóa đơn gia hạn VietQR.');
  }
  return data as PlatformPendingInvoice;
}

export async function fetchInvoiceStatusById(
  invoiceId: string
): Promise<PlatformPendingInvoice | null> {
  const { data, error } = await supabase
    .from('subscription_invoices')
    .select(
      'id, company_id, invoice_code, plan_name, billing_cycle, period_months, amount_vnd, status, vietqr_url, bank_id, account_no, account_name, payment_reference, payment_source, paid_at, due_date, note, created_at'
    )
    .eq('id', invoiceId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return (data as PlatformPendingInvoice | null) || null;
}

export function hasPlatformModule(
  entitlements: PlatformCompanyEntitlements | null | undefined,
  moduleCode: string,
): boolean {
  if (!entitlements) return true;
  if (evaluateCompanyBlockStatus(entitlements).blocked) return false;
  return Boolean(
    entitlements.modules.some((module) => (module.code === moduleCode && (module.isCore || module.isEnabled)))
  );
}
