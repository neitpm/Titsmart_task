-- ============================================================================
-- Migration: SaaS Billing, VietQR Invoices, SePay Webhook & Auto-Expiry Cron
-- Date: 2026-12-30
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Sequence for human-friendly transfer codes (TSM20260001...)
CREATE SEQUENCE IF NOT EXISTS public.subscription_invoice_seq START 1;

-- 2. Super Admin Billing & VietQR Settings (Singleton)
CREATE TABLE IF NOT EXISTS public.platform_billing_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  bank_id TEXT NOT NULL DEFAULT 'MB',
  account_no TEXT NOT NULL DEFAULT '',
  account_name TEXT NOT NULL DEFAULT 'CONG TY CO PHAN TITSMART',
  sepay_webhook_secret TEXT NOT NULL DEFAULT '',
  grace_period_days INTEGER NOT NULL DEFAULT 3 CHECK (grace_period_days >= 0 AND grace_period_days <= 90),
  reminder_days_before INTEGER NOT NULL DEFAULT 7 CHECK (reminder_days_before >= 1 AND reminder_days_before <= 60),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.platform_billing_settings (
  id, bank_id, account_no, account_name, sepay_webhook_secret, grace_period_days, reminder_days_before
)
VALUES (
  'default', 'MB', '', 'CONG TY CO PHAN TITSMART', '', 3, 7
)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.platform_billing_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_billing_settings_admin_select ON public.platform_billing_settings;
CREATE POLICY platform_billing_settings_admin_select
  ON public.platform_billing_settings
  FOR SELECT
  TO authenticated
  USING (public.is_active_platform_admin());

DROP POLICY IF EXISTS platform_billing_settings_admin_update ON public.platform_billing_settings;
CREATE POLICY platform_billing_settings_admin_update
  ON public.platform_billing_settings
  FOR UPDATE
  TO authenticated
  USING (public.is_active_platform_admin())
  WITH CHECK (public.is_active_platform_admin());

REVOKE ALL ON public.platform_billing_settings FROM anon;
REVOKE INSERT, DELETE ON public.platform_billing_settings FROM authenticated;
GRANT SELECT, UPDATE ON public.platform_billing_settings TO authenticated;

-- 3. Subscription Invoices
CREATE TABLE IF NOT EXISTS public.subscription_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  subscription_id UUID REFERENCES public.company_subscriptions(id) ON DELETE SET NULL,
  invoice_code TEXT NOT NULL UNIQUE,
  plan_name TEXT NOT NULL DEFAULT 'standard',
  billing_cycle TEXT NOT NULL DEFAULT 'yearly' CHECK (billing_cycle IN ('monthly', 'quarterly', 'semi_annual', 'yearly', 'custom')),
  period_months INTEGER NOT NULL DEFAULT 12 CHECK (period_months >= 1 AND period_months <= 120),
  amount_vnd BIGINT NOT NULL DEFAULT 0 CHECK (amount_vnd >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'cancelled')),
  vietqr_url TEXT,
  bank_id TEXT,
  account_no TEXT,
  account_name TEXT,
  payment_reference TEXT,
  payment_source TEXT CHECK (payment_source IS NULL OR payment_source IN ('sepay_webhook', 'manual_admin')),
  paid_at TIMESTAMPTZ,
  due_date TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  note TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_invoices_company_id
  ON public.subscription_invoices(company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_invoices_status
  ON public.subscription_invoices(status, due_date);

ALTER TABLE public.subscription_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscription_invoices_select_own_or_platform ON public.subscription_invoices;
CREATE POLICY subscription_invoices_select_own_or_platform
  ON public.subscription_invoices
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_platform_admin()
    OR company_id = public.get_current_user_company_id()
  );

REVOKE ALL ON public.subscription_invoices FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.subscription_invoices FROM authenticated;
GRANT SELECT ON public.subscription_invoices TO authenticated;

-- 4. Raw SePay Webhook Logs (Idempotency by sepay_tx_id)
CREATE TABLE IF NOT EXISTS public.payment_webhook_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sepay_tx_id TEXT UNIQUE,
  gateway TEXT,
  transaction_date TEXT,
  account_number TEXT,
  transfer_type TEXT,
  transfer_amount BIGINT,
  content TEXT,
  extracted_invoice_code TEXT,
  matched_invoice_id UUID REFERENCES public.subscription_invoices(id) ON DELETE SET NULL,
  company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
  processing_status TEXT NOT NULL DEFAULT 'received',
  processing_message TEXT,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_logs_created_at
  ON public.payment_webhook_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_logs_invoice_code
  ON public.payment_webhook_logs(extracted_invoice_code);

ALTER TABLE public.payment_webhook_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_webhook_logs_admin_select ON public.payment_webhook_logs;
CREATE POLICY payment_webhook_logs_admin_select
  ON public.payment_webhook_logs
  FOR SELECT
  TO authenticated
  USING (public.is_active_platform_admin());

REVOKE ALL ON public.payment_webhook_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.payment_webhook_logs FROM authenticated;
GRANT SELECT ON public.payment_webhook_logs TO authenticated;

-- 5. Add reminder tracking columns on company_subscriptions
ALTER TABLE public.company_subscriptions
  ADD COLUMN IF NOT EXISTS last_reminder_stage TEXT,
  ADD COLUMN IF NOT EXISTS last_reminder_at TIMESTAMPTZ;

-- 6. Helper functions for invoice code & VietQR URL
CREATE OR REPLACE FUNCTION public.generate_subscription_invoice_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq BIGINT;
  v_year TEXT;
BEGIN
  v_seq := NEXTVAL('public.subscription_invoice_seq');
  v_year := TO_CHAR(NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY');
  RETURN 'TSM' || v_year || LPAD(v_seq::TEXT, 4, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.url_encode_basic(p_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT REPLACE(
    REPLACE(
      REPLACE(
        REPLACE(
          REPLACE(COALESCE(p_text, ''), '%', '%25'),
          ' ', '%20'
        ),
        '&', '%26'
      ),
      '=', '%3D'
    ),
    '+', '%2B'
  );
$$;

CREATE OR REPLACE FUNCTION public.build_vietqr_url(
  p_bank_id TEXT,
  p_account_no TEXT,
  p_amount_vnd BIGINT,
  p_invoice_code TEXT,
  p_account_name TEXT DEFAULT ''
)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_bank TEXT := TRIM(COALESCE(p_bank_id, ''));
  v_acc TEXT := REGEXP_REPLACE(TRIM(COALESCE(p_account_no, '')), '\s+', '', 'g');
  v_code TEXT := TRIM(COALESCE(p_invoice_code, ''));
  v_name TEXT := TRIM(COALESCE(p_account_name, ''));
  v_url TEXT;
BEGIN
  IF v_bank = '' OR v_acc = '' OR v_code = '' THEN
    RETURN NULL;
  END IF;

  v_url := 'https://img.vietqr.io/image/'
    || public.url_encode_basic(v_bank)
    || '-'
    || public.url_encode_basic(v_acc)
    || '-compact2.png?amount='
    || GREATEST(COALESCE(p_amount_vnd, 0), 0)::TEXT
    || '&addInfo='
    || public.url_encode_basic(v_code);

  IF v_name <> '' THEN
    v_url := v_url || '&accountName=' || public.url_encode_basic(v_name);
  END IF;

  RETURN v_url;
END;
$$;

-- 7. Safe Customer Self-Service RPC (Company Admin fetches pending invoice or creates 1 renewal invoice)
-- Never exposes sepay_webhook_secret.
CREATE OR REPLACE FUNCTION public.get_or_create_company_renewal_invoice(
  p_period_months INTEGER DEFAULT NULL
)
RETURNS public.subscription_invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_company public.companies%ROWTYPE;
  v_sub public.company_subscriptions%ROWTYPE;
  v_billing public.platform_billing_settings%ROWTYPE;
  v_invoice public.subscription_invoices%ROWTYPE;
  v_months INTEGER;
  v_cycle TEXT;
  v_base_monthly BIGINT;
  v_amount BIGINT;
  v_code TEXT;
  v_qr TEXT;
BEGIN
  IF NOT (public.is_current_system_admin() OR public.is_active_platform_admin()) THEN
    RAISE EXCEPTION 'Chỉ Quản trị viên công ty mới có quyền khởi tạo hóa đơn gia hạn.';
  END IF;

  v_company_id := public.get_current_user_company_id();
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Không xác định được công ty của tài khoản hiện tại.';
  END IF;

  SELECT * INTO v_billing
  FROM public.platform_billing_settings
  WHERE id = 'default'
  LIMIT 1;

  -- If no specific period requested, reuse latest pending invoice if one exists
  IF p_period_months IS NULL THEN
    SELECT * INTO v_invoice
    FROM public.subscription_invoices
    WHERE company_id = v_company_id
      AND status = 'pending'
    ORDER BY created_at DESC
    LIMIT 1;

    IF FOUND THEN
      RETURN v_invoice;
    END IF;
    v_months := 12;
  ELSE
    v_months := LEAST(GREATEST(p_period_months, 1), 36);
    SELECT * INTO v_invoice
    FROM public.subscription_invoices
    WHERE company_id = v_company_id
      AND status = 'pending'
      AND period_months = v_months
    ORDER BY created_at DESC
    LIMIT 1;

    IF FOUND THEN
      RETURN v_invoice;
    END IF;
  END IF;

  SELECT * INTO v_company
  FROM public.companies
  WHERE id = v_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy thông tin công ty.';
  END IF;

  SELECT * INTO v_sub
  FROM public.company_subscriptions
  WHERE company_id = v_company_id
  ORDER BY created_at DESC
  LIMIT 1;

  v_cycle := CASE
    WHEN v_months = 1 THEN 'monthly'
    WHEN v_months = 3 THEN 'quarterly'
    WHEN v_months = 6 THEN 'semi_annual'
    WHEN v_months = 12 THEN 'yearly'
    ELSE 'custom'
  END;

  -- Calculate amount from active subscription if available, otherwise sensible plan default
  IF v_sub.id IS NOT NULL AND COALESCE(v_sub.price_vnd, 0) > 0 THEN
    v_base_monthly := CASE
      WHEN v_sub.billing_cycle = 'monthly' THEN v_sub.price_vnd
      WHEN v_sub.billing_cycle = 'quarterly' THEN ROUND(v_sub.price_vnd / 3.0)::BIGINT
      WHEN v_sub.billing_cycle = 'semi_annual' THEN ROUND(v_sub.price_vnd / 6.0)::BIGINT
      WHEN v_sub.billing_cycle = 'yearly' THEN ROUND(v_sub.price_vnd / 12.0)::BIGINT
      ELSE v_sub.price_vnd
    END;
    v_amount := GREATEST(v_base_monthly * v_months, 10000);
  ELSE
    v_base_monthly := CASE COALESCE(v_company.plan, 'standard')
      WHEN 'starter' THEN 500000
      WHEN 'enterprise' THEN 2500000
      ELSE 1200000
    END;
    v_amount := v_base_monthly * v_months;
  END IF;

  v_code := public.generate_subscription_invoice_code();
  v_qr := public.build_vietqr_url(
    v_billing.bank_id,
    v_billing.account_no,
    v_amount,
    v_code,
    v_billing.account_name
  );

  INSERT INTO public.subscription_invoices (
    company_id,
    subscription_id,
    invoice_code,
    plan_name,
    billing_cycle,
    period_months,
    amount_vnd,
    status,
    vietqr_url,
    bank_id,
    account_no,
    account_name,
    due_date,
    note,
    created_by
  )
  VALUES (
    v_company_id,
    v_sub.id,
    v_code,
    COALESCE(v_sub.plan_name, v_company.plan, 'standard'),
    v_cycle,
    v_months,
    v_amount,
    'pending',
    v_qr,
    v_billing.bank_id,
    v_billing.account_no,
    v_billing.account_name,
    NOW() + INTERVAL '7 days',
    'Khách hàng tự khởi tạo hóa đơn gia hạn từ màn hình Công ty',
    auth.uid()
  )
  RETURNING * INTO v_invoice;

  RETURN v_invoice;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_company_renewal_invoice(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_or_create_company_renewal_invoice(INTEGER) TO authenticated;
