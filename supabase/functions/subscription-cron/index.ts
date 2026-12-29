import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getTodayVnIso(): string {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function parseUtcDate(isoDate: string): Date | null {
  const clean = String(isoDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const [y, m, d] = clean.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function diffDays(targetIso: string, baseIso: string): number | null {
  const a = parseUtcDate(targetIso);
  const b = parseUtcDate(baseIso);
  if (!a || !b) return null;
  return Math.round((a.getTime() - b.getTime()) / (24 * 3600 * 1000));
}

function buildVietQrUrl(
  bankId: string,
  accountNo: string,
  amountVnd: number,
  invoiceCode: string,
  accountName: string
): string | null {
  const bank = String(bankId || "").trim();
  const acc = String(accountNo || "").replace(/\s+/g, "");
  const code = String(invoiceCode || "").trim();
  if (!bank || !acc || !code) return null;
  const params = new URLSearchParams({
    amount: String(Math.max(0, Math.round(amountVnd))),
    addInfo: code,
  });
  if (accountName.trim()) {
    params.set("accountName", accountName.trim());
  }
  return `https://img.vietqr.io/image/${encodeURIComponent(bank)}-${encodeURIComponent(acc)}-compact2.png?${params.toString()}`;
}

function resolveDefaultAmount(plan: string, sub: any): number {
  if (sub && Number(sub.price_vnd || 0) > 0) {
    return Math.round(Number(sub.price_vnd));
  }
  if (plan === "starter") return 500000 * 12;
  if (plan === "enterprise") return 2500000 * 12;
  return 1200000 * 12;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Missing Supabase env vars" }, 500);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Authorize: x-cron-secret OR Service Role Bearer OR active Platform Admin JWT
    const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
    const headerSecret = (req.headers.get("x-cron-secret") || "").trim();
    const authHeader = (req.headers.get("Authorization") || "").trim();
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();

    let authorized = false;
    let actorEmail = "subscription-cron@system";

    if (cronSecret && headerSecret && headerSecret === cronSecret) {
      authorized = true;
    } else if (bearer && bearer === serviceRoleKey) {
      authorized = true;
    } else if (authHeader && supabaseAnonKey) {
      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: userRes } = await userClient.auth.getUser();
      if (userRes?.user) {
        const { data: adminRow } = await adminClient
          .from("platform_admins")
          .select("email, is_active")
          .eq("auth_user_id", userRes.user.id)
          .eq("is_active", true)
          .maybeSingle();
        if (adminRow) {
          authorized = true;
          actorEmail = adminRow.email || userRes.user.email || actorEmail;
        }
      }
    }

    if (!authorized) {
      return jsonResponse({ error: "Unauthorized cron invocation" }, 401);
    }

    const todayIso = getTodayVnIso();

    const { data: billingSettings } = await adminClient
      .from("platform_billing_settings")
      .select("bank_id, account_no, account_name, grace_period_days, reminder_days_before")
      .eq("id", "default")
      .maybeSingle();

    const gracePeriodDays = Math.max(0, Number(billingSettings?.grace_period_days ?? 3));
    const reminderDaysBefore = Math.max(1, Number(billingSettings?.reminder_days_before ?? 7));
    const bankId = String(billingSettings?.bank_id || "MB");
    const accountNo = String(billingSettings?.account_no || "");
    const accountName = String(billingSettings?.account_name || "");

    const { data: companies, error: compErr } = await adminClient
      .from("companies")
      .select("id, code, name, status, plan, expiry_date")
      .in("status", ["active", "trial"]);

    if (compErr) {
      return jsonResponse({ error: compErr.message }, 500);
    }

    const { data: allSubs } = await adminClient
      .from("company_subscriptions")
      .select("id, company_id, plan_name, price_vnd, billing_cycle, expires_at, status, last_reminder_stage, created_at")
      .order("created_at", { ascending: false });

    const latestSubByCompany = new Map<string, any>();
    for (const sub of allSubs || []) {
      if (!latestSubByCompany.has(sub.company_id)) {
        latestSubByCompany.set(sub.company_id, sub);
      }
    }

    const { data: allAdmins } = await adminClient
      .from("engineers")
      .select("company_id, email, name, role")
      .in("role", ["SYSTEM_ADMIN", "admin"]);

    const adminEmailByCompany = new Map<string, string>();
    for (const eng of allAdmins || []) {
      if (eng.company_id && eng.email && !adminEmailByCompany.has(eng.company_id)) {
        adminEmailByCompany.set(eng.company_id, String(eng.email));
      }
    }

    const resendApiKey = (Deno.env.get("RESEND_API_KEY") || "").trim();
    const resendFrom = (Deno.env.get("RESEND_FROM_EMAIL") || "billing@titsmart.vn").trim();

    const remindersSent: Array<{ company_code: string; stage: string; invoice_code: string; delivery: string }> = [];
    const companiesExpired: Array<{ company_code: string; expiry_date: string }> = [];

    for (const company of companies || []) {
      if (!company.expiry_date) continue;
      const daysRemaining = diffDays(company.expiry_date, todayIso);
      if (daysRemaining === null) continue;

      const latestSub = latestSubByCompany.get(company.id);

      // A. Auto-lock companies past grace period
      if (daysRemaining < -gracePeriodDays) {
        await adminClient
          .from("companies")
          .update({ status: "expired" })
          .eq("id", company.id);

        await adminClient
          .from("company_subscriptions")
          .update({ status: "expired" })
          .eq("company_id", company.id)
          .eq("status", "active");

        await adminClient.from("platform_audit_logs").insert({
          action: "AUTO_EXPIRE_COMPANY",
          target_company_id: company.id,
          target_company_code: company.code,
          actor_email: actorEmail,
          details: {
            expiry_date: company.expiry_date,
            grace_period_days: gracePeriodDays,
            days_overdue: Math.abs(daysRemaining),
          },
        });

        companiesExpired.push({
          company_code: company.code,
          expiry_date: company.expiry_date,
        });
        continue;
      }

      // B. Reminder at <= reminderDaysBefore (default 7d) and <= 1d
      let stage: string | null = null;
      if (daysRemaining <= 1 && daysRemaining >= 0) {
        stage = "1d";
      } else if (daysRemaining <= reminderDaysBefore && daysRemaining > 1) {
        stage = `${reminderDaysBefore}d`;
      }

      if (!stage || latestSub?.last_reminder_stage === stage) {
        continue;
      }

      // Ensure pending renewal invoice exists
      let { data: pendingInvoice } = await adminClient
        .from("subscription_invoices")
        .select("*")
        .eq("company_id", company.id)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!pendingInvoice) {
        const { data: generatedCode } = await adminClient.rpc("generate_subscription_invoice_code");
        const invoiceCode = String(generatedCode || `TSM${Date.now().toString().slice(-8)}`);
        const cycle = String(latestSub?.billing_cycle || "yearly");
        const periodMonths =
          cycle === "monthly" ? 1 : cycle === "quarterly" ? 3 : cycle === "semi_annual" ? 6 : 12;
        const amountVnd = resolveDefaultAmount(company.plan || "standard", latestSub);
        const qrUrl = buildVietQrUrl(bankId, accountNo, amountVnd, invoiceCode, accountName);

        const { data: insertedInv } = await adminClient
          .from("subscription_invoices")
          .insert({
            company_id: company.id,
            subscription_id: latestSub?.id || null,
            invoice_code: invoiceCode,
            plan_name: latestSub?.plan_name || company.plan || "standard",
            billing_cycle: ["monthly", "quarterly", "semi_annual", "yearly"].includes(cycle) ? cycle : "yearly",
            period_months: periodMonths,
            amount_vnd: amountVnd,
            status: "pending",
            vietqr_url: qrUrl,
            bank_id: bankId,
            account_no: accountNo,
            account_name: accountName,
            due_date: new Date(Date.now() + Math.max(1, daysRemaining) * 24 * 3600 * 1000).toISOString(),
            note: `Hệ thống tự động phát hành hóa đơn nhắc hạn (${stage})`,
          })
          .select("*")
          .maybeSingle();

        pendingInvoice = insertedInv;
      }

      const recipientEmail = adminEmailByCompany.get(company.id) || null;
      let delivery = "reminder_queued";

      if (resendApiKey && recipientEmail && pendingInvoice) {
        try {
          const emailRes = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: resendFrom,
              to: [recipientEmail],
              subject: `[TITSMART] Thông báo gia hạn gói dịch vụ (${company.name}) — Còn ${daysRemaining} ngày`,
              html: `<p>Xin chào Quản trị viên <b>${company.name}</b>,</p>
                <p>Gói dịch vụ <b>${pendingInvoice.plan_name}</b> của quý công ty sẽ hết hạn vào ngày <b>${company.expiry_date}</b> (còn ${daysRemaining} ngày).</p>
                <p>Mã hóa đơn gia hạn: <b>${pendingInvoice.invoice_code}</b> — Số tiền: <b>${Number(pendingInvoice.amount_vnd || 0).toLocaleString("vi-VN")} VNĐ</b>.</p>
                <p>Vui lòng đăng nhập Admin Console hoặc quét mã VietQR để hệ thống tự động gia hạn ngay.</p>`,
            }),
          });
          delivery = emailRes.ok ? "email_sent" : `email_failed_${emailRes.status}`;
        } catch {
          delivery = "email_error_queued";
        }
      }

      if (latestSub?.id) {
        await adminClient
          .from("company_subscriptions")
          .update({
            last_reminder_stage: stage,
            last_reminder_at: new Date().toISOString(),
          })
          .eq("id", latestSub.id);
      }

      await adminClient.from("platform_audit_logs").insert({
        action: "SUBSCRIPTION_EXPIRY_REMINDER",
        target_company_id: company.id,
        target_company_code: company.code,
        actor_email: actorEmail,
        details: {
          stage,
          days_remaining: daysRemaining,
          expiry_date: company.expiry_date,
          invoice_code: pendingInvoice?.invoice_code || null,
          amount_vnd: pendingInvoice?.amount_vnd || 0,
          recipient_email: recipientEmail,
          delivery,
        },
      });

      remindersSent.push({
        company_code: company.code,
        stage,
        invoice_code: pendingInvoice?.invoice_code || "",
        delivery,
      });
    }

    return jsonResponse({
      success: true,
      checked_date: todayIso,
      reminders_count: remindersSent.length,
      expired_count: companiesExpired.length,
      reminders: remindersSent,
      expired: companiesExpired,
    });
  } catch (err: any) {
    console.error("[subscription-cron] Unhandled error:", err);
    return jsonResponse({ error: err?.message || "Internal Server Error" }, 500);
  }
});
