import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function addMonthsToIsoDate(baseDateStr: string, months: number): string {
  const parts = String(baseDateStr || "").slice(0, 10).split("-").map(Number);
  const now = new Date();
  const base =
    parts.length === 3 && !parts.some((n) => Number.isNaN(n))
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const targetMonth = base.getUTCMonth() + months;
  const day = base.getUTCDate();
  const result = new Date(Date.UTC(base.getUTCFullYear(), targetMonth, 1));
  const lastDayOfTargetMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDayOfTargetMonth));
  return result.toISOString().slice(0, 10);
}

function maxIsoDate(dates: Array<string | null | undefined>): string {
  const valid = dates
    .map((d) => String(d || "").trim().slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const todayVn = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  valid.push(todayVn);
  valid.sort();
  return valid[valid.length - 1];
}

function extractInvoiceCode(payload: Record<string, unknown>): string | null {
  const haystack = [
    payload.code,
    payload.content,
    payload.description,
    payload.referenceCode,
  ]
    .filter(Boolean)
    .map((v) => String(v))
    .join(" ")
    .toUpperCase();

  const match = haystack.match(/TSM[0-9A-Z]{4,20}/);
  return match ? match[0] : null;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Server configuration error" }, 500);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Validate SePay Apikey authorization header against platform_billing_settings
    const authHeader = (req.headers.get("Authorization") || "").trim();
    const apiKeyMatch = authHeader.match(/^Apikey\s+(.+)$/i);
    const providedSecret = apiKeyMatch ? apiKeyMatch[1].trim() : "";

    const { data: billingSettings, error: billingErr } = await adminClient
      .from("platform_billing_settings")
      .select("sepay_webhook_secret")
      .eq("id", "default")
      .maybeSingle();

    if (billingErr) {
      console.error("[sepay-webhook] Failed to load billing settings:", billingErr);
      return jsonResponse({ error: "Cannot load billing settings" }, 500);
    }

    const expectedSecret =
      String(billingSettings?.sepay_webhook_secret || "").trim() ||
      String(Deno.env.get("SEPAY_WEBHOOK_SECRET") || "").trim();

    if (!expectedSecret || !providedSecret || !constantTimeEquals(providedSecret, expectedSecret)) {
      return jsonResponse({ error: "Unauthorized webhook signature" }, 401);
    }

    const payload = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawTxId = payload.id ?? payload.transactionId ?? payload.referenceCode ?? "";
    const sepayTxId = rawTxId ? String(rawTxId).trim() : "";
    const transferType = String(payload.transferType || "in").trim().toLowerCase();
    const transferAmount = Math.round(Number(payload.transferAmount || 0));
    const extractedCode = extractInvoiceCode(payload);
    const referenceCode = String(payload.referenceCode || payload.id || "").trim();

    // 2. Idempotency check if SePay sent a transaction id
    if (sepayTxId) {
      const { data: existingLog } = await adminClient
        .from("payment_webhook_logs")
        .select("id, processing_status, matched_invoice_id")
        .eq("sepay_tx_id", sepayTxId)
        .maybeSingle();

      if (existingLog) {
        return jsonResponse({
          success: true,
          duplicate: true,
          status: existingLog.processing_status,
          invoice_id: existingLog.matched_invoice_id,
        });
      }
    }

    const writeWebhookLog = async (
      status: string,
      message: string,
      matchedInvoiceId: string | null = null,
      companyId: string | null = null
    ) => {
      await adminClient.from("payment_webhook_logs").insert({
        sepay_tx_id: sepayTxId || null,
        gateway: payload.gateway ? String(payload.gateway) : null,
        transaction_date: payload.transactionDate ? String(payload.transactionDate) : null,
        account_number: payload.accountNumber ? String(payload.accountNumber) : null,
        transfer_type: transferType,
        transfer_amount: Number.isFinite(transferAmount) ? transferAmount : 0,
        content: String(payload.content || payload.description || "").slice(0, 1000),
        extracted_invoice_code: extractedCode,
        matched_invoice_id: matchedInvoiceId,
        company_id: companyId,
        processing_status: status,
        processing_message: message,
        raw_payload: payload,
      });
    };

    if (transferType !== "in") {
      await writeWebhookLog("ignored", `Bỏ qua giao dịch transferType=${transferType}`);
      return jsonResponse({ success: true, ignored: true, reason: "outgoing_transfer" });
    }

    if (!extractedCode) {
      await writeWebhookLog("not_found", "Không tìm thấy mã hóa đơn TSM... trong nội dung chuyển khoản");
      return jsonResponse({ success: false, status: "invoice_code_missing" });
    }

    const { data: invoice, error: invoiceErr } = await adminClient
      .from("subscription_invoices")
      .select("*")
      .eq("invoice_code", extractedCode)
      .maybeSingle();

    if (invoiceErr) {
      await writeWebhookLog("error", invoiceErr.message);
      return jsonResponse({ error: invoiceErr.message }, 500);
    }

    if (!invoice) {
      await writeWebhookLog("not_found", `Không tồn tại hóa đơn ${extractedCode}`);
      return jsonResponse({ success: false, status: "not_found", invoice_code: extractedCode });
    }

    if (invoice.status === "paid") {
      await writeWebhookLog(
        "duplicate",
        `Hóa đơn ${extractedCode} đã được thanh toán trước đó`,
        invoice.id,
        invoice.company_id
      );
      return jsonResponse({
        success: true,
        duplicate: true,
        status: "already_paid",
        invoice_code: extractedCode,
      });
    }

    if (invoice.status !== "pending") {
      await writeWebhookLog(
        "ignored",
        `Hóa đơn ${extractedCode} đang ở trạng thái ${invoice.status}`,
        invoice.id,
        invoice.company_id
      );
      return jsonResponse({ success: false, status: invoice.status, invoice_code: extractedCode });
    }

    const expectedAmount = Math.round(Number(invoice.amount_vnd || 0));
    if (transferAmount < expectedAmount) {
      await writeWebhookLog(
        "amount_mismatch",
        `Số tiền nhận ${transferAmount}đ nhỏ hơn giá trị hóa đơn ${expectedAmount}đ`,
        invoice.id,
        invoice.company_id
      );
      return jsonResponse({
        success: false,
        status: "amount_mismatch",
        expected_amount: expectedAmount,
        received_amount: transferAmount,
      });
    }

    // 3. Mark invoice paid atomically with status='pending' guard
    const nowIso = new Date().toISOString();
    const { data: settledInvoice, error: settleErr } = await adminClient
      .from("subscription_invoices")
      .update({
        status: "paid",
        paid_at: nowIso,
        payment_reference: referenceCode || sepayTxId || "SEPAY",
        payment_source: "sepay_webhook",
        updated_at: nowIso,
      })
      .eq("id", invoice.id)
      .eq("status", "pending")
      .select("*")
      .maybeSingle();

    if (settleErr) {
      await writeWebhookLog("error", settleErr.message, invoice.id, invoice.company_id);
      return jsonResponse({ error: settleErr.message }, 500);
    }

    if (!settledInvoice) {
      await writeWebhookLog(
        "duplicate",
        `Hóa đơn ${extractedCode} vừa được xử lý đồng thời`,
        invoice.id,
        invoice.company_id
      );
      return jsonResponse({ success: true, duplicate: true, invoice_code: extractedCode });
    }

    // 4. Extend subscription, company.expiry_date, company_modules.expires_at & unlock company
    const { data: company } = await adminClient
      .from("companies")
      .select("id, code, name, plan, max_users, expiry_date, status")
      .eq("id", invoice.company_id)
      .maybeSingle();

    const { data: latestSub } = await adminClient
      .from("company_subscriptions")
      .select("id, expires_at")
      .eq("company_id", invoice.company_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const baseDate = maxIsoDate([company?.expiry_date, latestSub?.expires_at]);
    const periodMonths = Math.max(1, Number(invoice.period_months || 12));
    const newExpiryDate = addMonthsToIsoDate(baseDate, periodMonths);
    const todayVn = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

    await adminClient
      .from("companies")
      .update({
        expiry_date: newExpiryDate,
        status: "active",
        plan: invoice.plan_name || company?.plan || "standard",
      })
      .eq("id", invoice.company_id);

    if (invoice.subscription_id) {
      await adminClient
        .from("company_subscriptions")
        .update({
          expires_at: newExpiryDate,
          status: "active",
          plan_name: invoice.plan_name || company?.plan || "standard",
          billing_cycle: invoice.billing_cycle || "yearly",
          last_reminder_stage: null,
          last_reminder_at: null,
        })
        .eq("id", invoice.subscription_id);
    } else if (latestSub?.id) {
      await adminClient
        .from("company_subscriptions")
        .update({
          expires_at: newExpiryDate,
          status: "active",
          last_reminder_stage: null,
          last_reminder_at: null,
        })
        .eq("id", latestSub.id);
    } else {
      await adminClient.from("company_subscriptions").insert({
        company_id: invoice.company_id,
        plan_name: invoice.plan_name || company?.plan || "standard",
        max_users: company?.max_users || 50,
        price_vnd: expectedAmount,
        billing_cycle: invoice.billing_cycle || "yearly",
        starts_at: todayVn,
        expires_at: newExpiryDate,
        status: "active",
        note: `Tự động kích hoạt qua SePay (${extractedCode})`,
      });
    }

    await adminClient
      .from("company_modules")
      .update({ expires_at: newExpiryDate })
      .eq("company_id", invoice.company_id);

    await writeWebhookLog(
      "paid",
      `Thanh toán tự động ${extractedCode} (${transferAmount}đ), gia hạn đến ${newExpiryDate}`,
      invoice.id,
      invoice.company_id
    );

    await adminClient.from("platform_audit_logs").insert({
      action: "AUTO_PAID_INVOICE",
      target_company_id: invoice.company_id,
      target_company_code: company?.code || null,
      actor_email: "sepay-webhook@system",
      details: {
        invoice_id: invoice.id,
        invoice_code: extractedCode,
        amount_vnd: expectedAmount,
        transfer_amount: transferAmount,
        sepay_tx_id: sepayTxId || null,
        reference_code: referenceCode || null,
        period_months: periodMonths,
        new_expiry_date: newExpiryDate,
      },
    });

    return jsonResponse({
      success: true,
      status: "paid",
      invoice_code: extractedCode,
      company_id: invoice.company_id,
      new_expiry_date: newExpiryDate,
    });
  } catch (err: any) {
    console.error("[sepay-webhook] Unhandled error:", err);
    return jsonResponse({ error: err?.message || "Internal Server Error" }, 500);
  }
});
