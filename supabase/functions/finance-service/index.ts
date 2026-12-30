import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { errorResponse, handleCors, jsonResponse } from "../_shared/http.ts";
import { AuthContext, HttpError, requireAuthContext } from "../_shared/authContext.ts";

const THRESHOLD_5M = 5_000_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSubPath(reqUrl: string): string {
  const rawPath = new URL(reqUrl).pathname;
  const marker = "/finance-service";
  const idx = rawPath.indexOf(marker);
  const sub = idx >= 0 ? rawPath.slice(idx + marker.length) : rawPath;
  const cleaned = sub.replace(/\/+$/, "");
  return cleaned || "/";
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json();
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function resolveCompanyDefaults(
  ctx: AuthContext
): Promise<{
  checkerId?: string;
  checkerName?: string;
  checkerTitle?: string;
  reviewerId?: string;
  reviewerName?: string;
  reviewerTitle?: string;
  accountantId?: string;
  accountantName?: string;
}> {
  try {
    const { data: logs } = await ctx.adminClient
      .from("activity_logs")
      .select("action")
      .eq("icon", "COMPANY_APP_SETTINGS")
      .eq("company_id", ctx.companyId)
      .order("timestamp", { ascending: false })
      .limit(1);

    let cfg: Record<string, unknown> = {};
    if (logs && logs.length > 0 && logs[0]?.action) {
      cfg =
        typeof logs[0].action === "string"
          ? JSON.parse(logs[0].action)
          : (logs[0].action as Record<string, unknown>);
    }

    const checkerId = String(cfg.defaultCheckerId || "").trim() || undefined;
    const reviewerId = String(cfg.defaultApproverId || "").trim() || undefined;
    const accountantId = String(cfg.defaultAccountantId || "").trim() || undefined;

    const ids = [checkerId, reviewerId, accountantId].filter(Boolean) as string[];
    const engMap = new Map<string, { name: string; title: string }>();

    if (ids.length > 0) {
      const { data: engRows } = await ctx.adminClient
        .from("engineers")
        .select("id, name, title, role")
        .eq("company_id", ctx.companyId)
        .in("id", ids);

      for (const r of engRows || []) {
        engMap.set(String(r.id), {
          name: String(r.name || ""),
          title: String(r.title || r.role || ""),
        });
      }
    }

    return {
      checkerId,
      checkerName: checkerId ? engMap.get(checkerId)?.name || String(cfg.defaultCheckerName || "") : undefined,
      checkerTitle: checkerId ? engMap.get(checkerId)?.title : undefined,
      reviewerId,
      reviewerName: reviewerId ? engMap.get(reviewerId)?.name || String(cfg.defaultApproverName || "") : undefined,
      reviewerTitle: reviewerId ? engMap.get(reviewerId)?.title : undefined,
      accountantId,
      accountantName: accountantId
        ? engMap.get(accountantId)?.name || String(cfg.defaultAccountantName || "")
        : undefined,
    };
  } catch {
    return {};
  }
}

async function handleCreateFundRequest(ctx: AuthContext, body: Record<string, unknown>) {
  const amount = Number(body.amount ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return errorResponse("Số tiền đề nghị phải lớn hơn 0 đ.", 400);
  }

  const sourceType = String(body.sourceType ?? body.source_type ?? "PROJECT")
    .trim()
    .toUpperCase();
  if (!["PROJECT", "PAYROLL", "OFFICE", "GENERAL"].includes(sourceType)) {
    return errorResponse(`Loại nguồn thanh toán không hợp lệ: ${sourceType}`, 400);
  }

  const flowType = String(
    body.paymentFlowType ?? body.payment_flow_type ?? "ACCOUNTANT_TRANSFER"
  )
    .trim()
    .toUpperCase();
  if (!["SELF_PAID", "ACCOUNTANT_TRANSFER"].includes(flowType)) {
    return errorResponse(`Hình thức thanh toán không hợp lệ: ${flowType}`, 400);
  }

  // Ép quy tắc ngưỡng 5.000.000 đ ở server
  if (amount >= THRESHOLD_5M && flowType === "SELF_PAID") {
    return errorResponse(
      "Khoản từ 5.000.000 đ trở lên bắt buộc qua Kế toán xử lý.",
      400
    );
  }

  const purpose = String(body.purpose || "").trim();
  if (!purpose) {
    return errorResponse("Vui lòng nhập nội dung / mục đích đề nghị.", 400);
  }

  const defaults = await resolveCompanyDefaults(ctx);
  const isAccountantFlow = flowType === "ACCOUNTANT_TRANSFER";

  const checkerId = isAccountantFlow
    ? String(body.checkerId ?? body.checker_id ?? defaults.checkerId ?? "").trim() || null
    : null;
  const reviewerId = isAccountantFlow
    ? String(body.reviewerId ?? body.reviewer_id ?? defaults.reviewerId ?? "").trim() || null
    : null;
  const accountantId = isAccountantFlow
    ? String(body.accountantId ?? body.accountant_id ?? defaults.accountantId ?? "").trim() || null
    : null;

  const projectCode =
    String(body.projectCode ?? body.project_code ?? "").trim() ||
    (sourceType === "OFFICE" ? "OFFICE" : "COMPANY");
  const projectName =
    String(body.projectName ?? body.project_name ?? "").trim() || projectCode;

  const { data, error } = await ctx.userClient.rpc("create_fund_request", {
    p_project_code: projectCode,
    p_project_name: projectName,
    p_amount: amount,
    p_type: String(body.type || "").trim() || null,
    p_purpose: purpose,
    p_needed_date: body.neededDate ?? body.needed_date ?? null,
    p_checker_id: checkerId,
    p_checker_name: isAccountantFlow
      ? (body.checkerName ?? body.checker_name ?? defaults.checkerName ?? null)
      : null,
    p_checker_title: isAccountantFlow
      ? (body.checkerTitle ?? body.checker_title ?? defaults.checkerTitle ?? null)
      : null,
    p_reviewer_id: reviewerId,
    p_reviewer_name: isAccountantFlow
      ? (body.reviewerName ?? body.reviewer_name ?? defaults.reviewerName ?? null)
      : null,
    p_reviewer_title: isAccountantFlow
      ? (body.reviewerTitle ?? body.reviewer_title ?? defaults.reviewerTitle ?? null)
      : null,
    p_accountant_id: accountantId,
    p_accountant_name: isAccountantFlow
      ? (body.accountantName ?? body.accountant_name ?? defaults.accountantName ?? null)
      : null,
    p_note: body.note ?? null,
    p_creator_signature: body.creatorSignature ?? body.creator_signature ?? null,
    p_is_draft: Boolean(body.isDraft ?? body.is_draft),
    p_source_type: sourceType,
    p_source_ref: body.sourceRef ?? body.source_ref ?? null,
    p_payment_flow_type: flowType,
    p_payroll_item_ids: Array.isArray(body.payrollItemIds ?? body.payroll_item_ids)
      ? (body.payrollItemIds ?? body.payroll_item_ids)
      : [],
    p_transfer_doc_url: body.transferDocUrl ?? body.transfer_doc_url ?? null,
  });

  if (error) {
    return errorResponse(error.message || "Lỗi tạo yêu cầu cấp quỹ trên máy chủ.", 400);
  }

  return jsonResponse({ data }, 200);
}

async function handleReviewFundRequest(
  ctx: AuthContext,
  requestId: string,
  body: Record<string, unknown>
) {
  if (!UUID_RE.test(requestId)) {
    return errorResponse("ID phiếu cấp quỹ không hợp lệ.", 400);
  }

  const { data: existing, error: fetchErr } = await ctx.adminClient
    .from("fund_requests")
    .select("*")
    .eq("id", requestId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return errorResponse("Không tìm thấy phiếu cấp quỹ.", 404);
  }

  if (String(existing.company_id || "") !== ctx.companyId) {
    return errorResponse("Không được phép thao tác phiếu của doanh nghiệp khác.", 403);
  }

  const mode = String(body.mode || "").trim().toLowerCase();
  const targetStatus = String(body.targetStatus ?? body.target_status ?? "").trim();

  if (mode === "supplement_unc" || targetStatus === "SUPPLEMENT_UNC") {
    if (!ctx.hasPerm("PROCESS_FUND_TRANSFER") && !ctx.isDirectorOrLevel1) {
      return errorResponse(
        "Chỉ Kế toán có quyền PROCESS_FUND_TRANSFER hoặc Lãnh đạo cấp cao mới được bổ sung UNC.",
        403
      );
    }

    const { data, error } = await ctx.userClient.rpc("supplement_fund_request_unc", {
      p_request_id: requestId,
      p_transfer_doc_url: body.transferDocUrl ?? body.transfer_doc_url ?? null,
      p_transaction_code: body.transactionCode ?? body.transaction_code ?? null,
      p_transfer_date: body.transferDate ?? body.transfer_date ?? null,
      p_note: body.note ?? null,
    });

    if (error) {
      return errorResponse(error.message || "Lỗi bổ sung chứng từ UNC.", 400);
    }
    return jsonResponse({ data }, 200);
  }

  if (!targetStatus) {
    return errorResponse("Thiếu targetStatus khi duyệt phiếu.", 400);
  }

  // Kiểm tra quyền chi tiết theo từng bước trên server
  if (targetStatus === "CHECKED_WAITING_APPROVAL") {
    const allowed =
      ctx.isDirectorOrLevel1 ||
      ctx.hasPerm("CHECK_FUND_REQUEST") ||
      ctx.hasPerm("APPROVE_FUND_REQUEST") ||
      String(existing.checker_id || "") === ctx.actor.id;
    if (!allowed) {
      return errorResponse("Bạn không có quyền kiểm tra phiếu này.", 403);
    }
  } else if (targetStatus === "APPROVED_WAITING_ACCOUNTING") {
    const allowed =
      ctx.isDirectorOrLevel1 ||
      ctx.hasPerm("APPROVE_FUND_REQUEST") ||
      String(existing.reviewer_id || "") === ctx.actor.id;
    if (!allowed) {
      return errorResponse("Bạn không có quyền phê duyệt chi phiếu này.", 403);
    }
  } else if (
    targetStatus === "ACCOUNTING_PROCESSING" ||
    targetStatus === "TRANSFERRED_WAITING_CONFIRMATION"
  ) {
    if (!ctx.hasPerm("PROCESS_FUND_TRANSFER") && !ctx.isDirectorOrLevel1) {
      return errorResponse(
        "Chỉ Kế toán có quyền PROCESS_FUND_TRANSFER hoặc Lãnh đạo cấp cao mới được tiếp nhận / chuyển tiền.",
        403
      );
    }
  } else if (targetStatus === "COMPLETED") {
    const allowed =
      ctx.isDirectorOrLevel1 ||
      ctx.hasPerm("CONFIRM_FUND_RECEIPT") ||
      String(existing.creator_id || "") === ctx.actor.id ||
      String(existing.creator_name || "").trim().toLowerCase() ===
        ctx.actor.name.trim().toLowerCase();
    if (!allowed) {
      return errorResponse("Chỉ người lập phiếu hoặc cấp thẩm quyền mới được xác nhận đã nhận tiền.", 403);
    }
  } else if (targetStatus === "REJECTED") {
    const allowed =
      ctx.isDirectorOrLevel1 ||
      ctx.hasPerm("APPROVE_FUND_REQUEST") ||
      String(existing.checker_id || "") === ctx.actor.id ||
      String(existing.reviewer_id || "") === ctx.actor.id;
    if (!allowed) {
      return errorResponse("Bạn không có quyền từ chối phiếu cấp quỹ này.", 403);
    }
  }

  // Khóa số tiền khi đã có UNC
  const pTransferAmount =
    body.transferAmount ?? body.transfer_amount ?? null;
  if (
    String(existing.transfer_doc_url || "").trim() !== "" &&
    pTransferAmount !== null &&
    Number(pTransferAmount) !== Number(existing.transfer_amount)
  ) {
    return errorResponse("Đã có chứng từ UNC, không được sửa số tiền thực chuyển!", 400);
  }

  const { data, error } = await ctx.userClient.rpc("review_fund_request", {
    p_request_id: requestId,
    p_target_status: targetStatus,
    p_expected_version: body.expectedVersion ?? body.expected_version ?? null,
    p_accountant_id: body.accountantId ?? body.accountant_id ?? null,
    p_accountant_name: body.accountantName ?? body.accountant_name ?? null,
    p_transfer_amount: pTransferAmount,
    p_transfer_date: body.transferDate ?? body.transfer_date ?? null,
    p_transaction_code: body.transactionCode ?? body.transaction_code ?? null,
    p_transfer_doc_url: body.transferDocUrl ?? body.transfer_doc_url ?? null,
    p_transfer_note: body.transferNote ?? body.transfer_note ?? null,
    p_received_amount: body.receivedAmount ?? body.received_amount ?? null,
    p_signature: body.signature ?? null,
    p_note: body.note ?? null,
  });

  if (error) {
    return errorResponse(error.message || "Lỗi cập nhật trạng thái phiếu cấp quỹ.", 400);
  }

  return jsonResponse({ data }, 200);
}

async function handlePurchasePayment(
  ctx: AuthContext,
  purchaseRequestId: string,
  body: Record<string, unknown>
) {
  if (!UUID_RE.test(purchaseRequestId)) {
    return errorResponse("ID đơn mua hàng không hợp lệ.", 400);
  }

  const { data: prRow, error: prErr } = await ctx.adminClient
    .from("purchase_requests")
    .select("*")
    .eq("id", purchaseRequestId)
    .maybeSingle();

  if (prErr || !prRow) {
    return errorResponse("Không tìm thấy đơn mua hàng.", 404);
  }

  if (String(prRow.company_id || "") !== ctx.companyId) {
    return errorResponse("Không được phép thanh toán đơn hàng của doanh nghiệp khác.", 403);
  }

  const mode = String(body.mode || "submit").trim().toLowerCase();
  const amount = Number(body.amount ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return errorResponse("Số tiền thanh toán phải lớn hơn 0 đ.", 400);
  }

  const isUnderThreshold = amount < THRESHOLD_5M;
  const requestedFlow = String(
    body.paymentFlowType ??
      body.flowType ??
      (isUnderThreshold ? "SELF_UNDER_5M" : "ACCOUNTANT_OVER_5M")
  ).trim();
  const isAccountantMode = mode === "accountant_complete";
  const forceDirectPay = Boolean(body.forceDirectPay);

  // Kiểm tra quyền
  if (isAccountantMode || forceDirectPay || requestedFlow === "ACCOUNTANT_OVER_5M") {
    const canSubmitForAccountant =
      mode === "submit" &&
      !forceDirectPay &&
      (ctx.hasPerm("CREATE_PURCHASE_REQUEST") ||
        ctx.hasPerm("EDIT_MATERIALS") ||
        ctx.hasPerm("EDIT_PAYMENTS") ||
        ctx.hasPerm("PROCESS_FUND_TRANSFER") ||
        ctx.isDirectorOrLevel1);

    const canActAsAccountant =
      ctx.hasPerm("PROCESS_FUND_TRANSFER") ||
      ctx.hasPerm("EDIT_PAYMENTS") ||
      ctx.isDirectorOrLevel1;

    if (isAccountantMode || forceDirectPay) {
      if (!canActAsAccountant) {
        return errorResponse(
          "Chỉ Kế toán có quyền PROCESS_FUND_TRANSFER / EDIT_PAYMENTS hoặc Lãnh đạo cấp cao mới được chi thanh toán trực tiếp.",
          403
        );
      }
    } else if (!canSubmitForAccountant) {
      return errorResponse("Bạn không có quyền gửi đề nghị thanh toán mua hàng.", 403);
    }
  } else {
    const canSelfPay =
      ctx.hasPerm("CREATE_PURCHASE_REQUEST") ||
      ctx.hasPerm("EDIT_MATERIALS") ||
      ctx.hasPerm("EDIT_PAYMENTS") ||
      ctx.hasPerm("PROCESS_FUND_TRANSFER") ||
      ctx.hasPerm("EDIT_EXPENSES") ||
      ctx.isDirectorOrLevel1;
    if (!canSelfPay) {
      return errorResponse("Bạn không có quyền tự thanh toán đơn mua hàng.", 403);
    }
  }

  // Ép ngưỡng 5.000.000 đ ở server
  if (amount >= THRESHOLD_5M && requestedFlow === "SELF_UNDER_5M") {
    return errorResponse(
      "Khoản thanh toán từ 5.000.000 đ trở lên bắt buộc phải qua Kế toán xử lý.",
      400
    );
  }

  // Chống cộng đúp nếu truyền paymentRequestId đã PAID
  const existingPyId = String(body.paymentRequestId || "").trim();
  if (existingPyId && UUID_RE.test(existingPyId)) {
    const { data: pyRow } = await ctx.adminClient
      .from("activity_logs")
      .select("id, action")
      .eq("id", existingPyId)
      .eq("company_id", ctx.companyId)
      .maybeSingle();

    if (pyRow?.action) {
      const parsed =
        typeof pyRow.action === "string"
          ? JSON.parse(pyRow.action)
          : (pyRow.action as Record<string, unknown>);
      if (String(parsed?.status || "").toUpperCase() === "PAID") {
        return jsonResponse({ data: prRow, idempotent: true }, 200);
      }
    }
  }

  // Tính tổng giá trị đơn hàng từ purchase_request_items để chống thanh toán vượt
  const { data: itemRows } = await ctx.adminClient
    .from("purchase_request_items")
    .select("id, total_amount, unit_price, ordered_quantity, approved_quantity, requested_quantity, paid_amount")
    .eq("purchase_request_id", purchaseRequestId);

  const totalOrderAmt = (itemRows || []).reduce((sum, it) => {
    const qty = Number(it.ordered_quantity || it.approved_quantity || it.requested_quantity || 0);
    const lineTotal = Number(it.total_amount || 0) > 0 ? Number(it.total_amount) : Number(it.unit_price || 0) * qty;
    return sum + lineTotal;
  }, 0);
  const currentPaid = Number(prRow.paid_amount || 0);

  // Kiểm tra các YCTT đang PENDING để chống tạo trùng làm cộng đúp sau này
  let pendingTotal = 0;
  if (!isAccountantMode) {
    const { data: pendingRows } = await ctx.adminClient
      .from("activity_logs")
      .select("id, action")
      .eq("icon", "PAYMENT_REQUEST")
      .eq("company_id", ctx.companyId)
      .order("timestamp", { ascending: false })
      .limit(300);

    for (const row of pendingRows || []) {
      try {
        const p =
          typeof row.action === "string"
            ? JSON.parse(row.action)
            : (row.action as Record<string, unknown>);
        const samePr =
          p?.purchaseRequestId === purchaseRequestId ||
          (prRow.code && p?.purchaseRequestCode === prRow.code);
        if (samePr && String(p?.status || "").toUpperCase().startsWith("PENDING")) {
          pendingTotal += Number(p?.totalAmount || p?.amount || 0);
        }
      } catch {
        // skip invalid JSON
      }
    }
  }

  const remaining = Math.max(0, totalOrderAmt - currentPaid - pendingTotal);
  if (totalOrderAmt > 0 && amount > remaining + 1000) {
    return errorResponse(
      pendingTotal > 0
        ? `Đơn hàng đã có ${pendingTotal.toLocaleString("vi-VN")} đ đang chờ duyệt. Số tiền tối đa còn có thể thanh toán là ${remaining.toLocaleString("vi-VN")} đ.`
        : `Số tiền chi vượt quá phần còn lại của đơn hàng (${remaining.toLocaleString("vi-VN")} đ).`,
      400
    );
  }

  const isDirectPay =
    isAccountantMode ||
    isUnderThreshold ||
    ((ctx.isDirectorOrLevel1 || ctx.hasPerm("PROCESS_FUND_TRANSFER")) && forceDirectPay);

  const flowType = isUnderThreshold ? "SELF_UNDER_5M" : "ACCOUNTANT_OVER_5M";
  const effectiveDelta = isDirectPay
    ? totalOrderAmt > 0
      ? Math.max(0, Math.min(amount, totalOrderAmt - currentPaid))
      : amount
    : 0;
  const remainingAfter = Math.max(0, totalOrderAmt - (currentPaid + effectiveDelta));

  const targetPaymentStatus = isDirectPay
    ? remainingAfter > 0 && totalOrderAmt > 0
      ? "PARTIAL_PAID"
      : isUnderThreshold && !isAccountantMode
      ? "SELF_PAID_UNDER_5M"
      : "PAID_BY_ACCOUNTANT"
    : "PENDING_ACCOUNTANT";

  const nowIso = new Date().toISOString();
  const payDate = String(body.paymentDate || nowIso.split("T")[0]);
  const actorName = ctx.actor.name || ctx.actor.username;
  const paymentMethod = String(body.paymentMethod || "bank_transfer");
  const methodLabel = paymentMethod === "cash" ? "Tiền mặt" : "Chuyển khoản";

  let paymentRequestPayload: Record<string, unknown> | null = null;
  if (!isAccountantMode) {
    const pyCode = `YCTT-${Date.now().toString().slice(-6)}`;
    paymentRequestPayload = {
      id: "",
      code: pyCode,
      projectCode: prRow.project_code || "COMPANY",
      projectName: prRow.project_name || prRow.project_code || "Dự án",
      paymentType: "supplier",
      recipientName: String(body.recipientName || "Nhà cung cấp"),
      content: String(
        body.content ||
          (body.itemName
            ? `Thanh toán [${prRow.code}] - ${body.itemName}`
            : `Thanh toán đơn mua hàng [${prRow.code}]`)
      ),
      amount,
      vatAmount: 0,
      totalAmount: amount,
      paymentMethod,
      dueDate: payDate,
      note: String(body.note || ""),
      status: isDirectPay ? "PAID" : "PENDING_ACCOUNTANT_APPROVAL",
      creatorId: ctx.actor.id,
      creatorName: actorName,
      creatorTitle: ctx.actor.title || ctx.actor.role || "Mua hàng",
      createdAt: nowIso,
      purchaseRequestId,
      purchaseRequestCode: prRow.code,
      documentId: body.documentId || prRow.input_document_id || undefined,
      itemId: body.itemId || undefined,
      itemName: body.itemName || undefined,
      flowType,
      ...(isDirectPay ? { paidAt: nowIso } : {}),
      ...(body.proofUrl ? { proofUrl: body.proofUrl, paymentDocUrl: body.proofUrl } : {}),
      ...(body.proofName ? { paymentDocName: body.proofName } : {}),
      ...(Array.isArray(body.items) ? { items: body.items } : {}),
      history: [
        {
          action: "Gửi yêu cầu thanh toán",
          actorId: ctx.actor.id,
          actorName,
          actorRole: ctx.actor.title || ctx.actor.role || "Mua hàng",
          timestamp: nowIso,
          note: String(body.note || ""),
        },
      ],
    };

    const { data: insertedLog, error: logErr } = await ctx.adminClient
      .from("activity_logs")
      .insert({
        user: actorName,
        project: prRow.project_code || "COMPANY",
        company_id: ctx.companyId,
        icon: "PAYMENT_REQUEST",
        action: JSON.stringify(paymentRequestPayload),
        timestamp: nowIso,
        badge_bg: "bg-emerald-50",
        icon_color: "text-emerald-600",
      })
      .select("id")
      .single();

    if (logErr) {
      return errorResponse(`Lỗi tạo phiếu thanh toán: ${logErr.message}`, 500);
    }
    paymentRequestPayload.id = insertedLog.id;
  }

  const itemId = String(body.itemId || "").trim();
  if (isDirectPay && itemId && effectiveDelta > 0) {
    const matchedItem = (itemRows || []).find((it) => String(it.id) === itemId);
    if (matchedItem) {
      const nextItemPaid = Number(matchedItem.paid_amount || 0) + effectiveDelta;
      const itemTotal = Number(matchedItem.total_amount || 0);
      const nextItemPayStatus =
        itemTotal > 0 && nextItemPaid < itemTotal
          ? "PARTIAL_PAID"
          : isUnderThreshold && !isAccountantMode
          ? "SELF_PAID_UNDER_5M"
          : "PAID_BY_ACCOUNTANT";
      await ctx.adminClient
        .from("purchase_request_items")
        .update({ paid_amount: nextItemPaid, payment_status: nextItemPayStatus })
        .eq("id", itemId);
    }
  }

  const syncNote = String(
    body.note ||
      (isDirectPay
        ? isUnderThreshold && !isAccountantMode
          ? `Tự thanh toán (< 5 triệu): ${amount.toLocaleString("vi-VN")} đ (${methodLabel})`
          : `Kế toán / Cấp 1 thanh toán: ${amount.toLocaleString("vi-VN")} đ (${methodLabel})`
        : `Gửi Kế toán duyệt & chi (≥ 5 triệu): ${amount.toLocaleString("vi-VN")} đ`)
  );

  const { data: syncedPr, error: syncErr } = await ctx.userClient.rpc(
    "sync_purchase_payment_status",
    {
      p_purchase_request_id: purchaseRequestId,
      p_paid_delta: effectiveDelta,
      p_payment_status: targetPaymentStatus,
      p_payment_flow_type: flowType,
      p_actor_name: actorName,
      p_note: syncNote,
    }
  );

  if (syncErr) {
    // Fallback trực tiếp bằng adminClient nếu RPC chưa có
    const { error: updErr } = await ctx.adminClient
      .from("purchase_requests")
      .update({
        paid_amount: currentPaid + effectiveDelta,
        payment_status: targetPaymentStatus,
        payment_flow_type: flowType,
        ...(effectiveDelta > 0 ? { last_payment_at: nowIso, last_payment_by: actorName } : {}),
        version: Number(prRow.version || 1) + 1,
        updated_by: actorName,
        updated_at: nowIso,
      })
      .eq("id", purchaseRequestId);
    if (updErr) {
      return errorResponse(`Lỗi cập nhật trạng thái thanh toán đơn mua hàng: ${updErr.message}`, 500);
    }
  }

  if (isDirectPay && body.recordExpense !== false && effectiveDelta > 0) {
    await ctx.adminClient.from("expenses").insert({
      company_id: ctx.companyId,
      project_code: prRow.project_code || "COMPANY",
      date: payDate,
      content: isUnderThreshold
        ? `Thanh toán tự chi [< 5tr] - ${prRow.code}`
        : `Chi thanh toán [≥ 5tr] - ${prRow.code}`,
      description: String(body.content || `Thanh toán đơn mua hàng [${prRow.code}]`),
      unit: "Đơn",
      quantity: 1,
      unit_price: effectiveDelta,
      amount: effectiveDelta,
      tax_amount: 0,
      total_amount: effectiveDelta,
      income_amount: 0,
      spender_name: actorName,
      notes: `[YCMH:${prRow.code}] ${syncNote}`,
      invoice_url: String(body.proofUrl || ""),
      updated_by: actorName,
      updated_at: nowIso,
    });
  }

  return jsonResponse({
    paymentRequest: paymentRequestPayload,
    purchaseRequest: syncedPr || null,
    flowType,
    paymentStatus: targetPaymentStatus,
  });
}

async function handleCreateExpense(ctx: AuthContext, body: Record<string, unknown>) {
  const allowed =
    ctx.isDirectorOrLevel1 ||
    ctx.hasPerm("EDIT_EXPENSES") ||
    ctx.hasPerm("MANAGE_OFFICE_COSTS") ||
    ctx.hasPerm("EDIT_PAYMENTS");
  if (!allowed) {
    return errorResponse("Bạn không có quyền ghi nhận chi phí.", 403);
  }

  const projectCode = String(body.projectCode ?? body.project_code ?? "OFFICE").trim() || "OFFICE";
  const fundRequestId = String(body.fundRequestId ?? body.fund_request_id ?? "").trim() || undefined;
  const notesStr = String(body.notes || "");

  if (fundRequestId) {
    const { data: dupRow } = await ctx.adminClient
      .from("expenses")
      .select("*")
      .eq("company_id", ctx.companyId)
      .eq("fund_request_id", fundRequestId)
      .limit(1)
      .maybeSingle();
    if (dupRow) {
      return jsonResponse({ data: dupRow, idempotent: true }, 200);
    }
  }

  const nowIso = new Date().toISOString();
  const payload: Record<string, unknown> = {
    company_id: ctx.companyId,
    project_code: projectCode,
    stt: body.stt ? String(body.stt) : undefined,
    date: String(body.date || nowIso.split("T")[0]),
    content: String(body.content || "Chi phí"),
    description: String(body.description || ""),
    category: body.category ?? undefined,
    spender_name: String(body.spenderName ?? body.spender_name ?? ctx.actor.name),
    unit: String(body.unit || ""),
    quantity: Number(body.quantity ?? 1),
    unit_price: Number(body.unitPrice ?? body.unit_price ?? 0),
    tax_amount: Number(body.taxAmount ?? body.tax_amount ?? 0),
    amount: Number(body.amount ?? body.totalAmount ?? body.total_amount ?? 0),
    total_amount: Number(body.totalAmount ?? body.total_amount ?? body.amount ?? 0),
    income_amount: Number(body.incomeAmount ?? body.income_amount ?? 0),
    balance_fund: Number(body.balanceFund ?? body.balance_fund ?? 0),
    notes: notesStr,
    invoice_url: String(body.invoiceUrl ?? body.invoice_url ?? ""),
    fund_request_id: fundRequestId,
    updated_by: ctx.actor.name,
    updated_at: nowIso,
  };

  let { data, error } = await ctx.adminClient
    .from("expenses")
    .insert(payload)
    .select("*")
    .single();

  if (error && (error.code === "23503" || String(error.message || "").includes("foreign key"))) {
    await ctx.adminClient.from("projects").upsert(
      {
        company_id: ctx.companyId,
        name: projectCode === "OFFICE" ? "Văn phòng" : projectCode,
        code: projectCode,
        status: "active",
        location: "Văn phòng Công ty",
        client: "Nội bộ",
        notes: "Tự động tạo cho chi phí",
      },
      { onConflict: "code" }
    );
    const retry = await ctx.adminClient.from("expenses").insert(payload).select("*").single();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    return errorResponse(`Lỗi ghi nhận chi phí: ${error.message}`, 400);
  }
  return jsonResponse({ data }, 201);
}

async function handleUpdateExpense(
  ctx: AuthContext,
  expenseId: string,
  body: Record<string, unknown>
) {
  const allowed =
    ctx.isDirectorOrLevel1 ||
    ctx.hasPerm("EDIT_EXPENSES") ||
    ctx.hasPerm("MANAGE_OFFICE_COSTS") ||
    ctx.hasPerm("EDIT_PAYMENTS");
  if (!allowed) {
    return errorResponse("Bạn không có quyền chỉnh sửa chi phí.", 403);
  }

  const { data: existing, error: fetchErr } = await ctx.adminClient
    .from("expenses")
    .select("*")
    .eq("id", expenseId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return errorResponse("Không tìm thấy khoản chi.", 404);
  }

  if (String(existing.company_id || "") !== ctx.companyId) {
    return errorResponse("Không được phép sửa chi phí của doanh nghiệp khác.", 403);
  }

  // Khóa sửa số tiền nếu khoản chi gắn với phiếu cấp quỹ đã có chứng từ UNC
  if (existing.fund_request_id) {
    const { data: frRow } = await ctx.adminClient
      .from("fund_requests")
      .select("transfer_doc_url")
      .eq("id", existing.fund_request_id)
      .maybeSingle();

    const hasUnc = String(frRow?.transfer_doc_url || "").trim() !== "";
    if (hasUnc) {
      const checks: [unknown, unknown][] = [
        [body.amount, existing.amount],
        [body.totalAmount ?? body.total_amount, existing.total_amount],
        [body.unitPrice ?? body.unit_price, existing.unit_price],
        [body.quantity, existing.quantity],
        [body.incomeAmount ?? body.income_amount, existing.income_amount],
      ];
      for (const [incoming, curVal] of checks) {
        if (incoming !== undefined && incoming !== null && Number(incoming) !== Number(curVal || 0)) {
          return errorResponse(
            "Khoản chi gắn với phiếu đã có chứng từ UNC, không được sửa số tiền!",
            400
          );
        }
      }
    }
  }

  const updates: Record<string, unknown> = {
    updated_by: ctx.actor.name,
    updated_at: new Date().toISOString(),
  };

  const assignIfDefined = (key: string, val: unknown) => {
    if (val !== undefined) updates[key] = val;
  };
  assignIfDefined("date", body.date);
  assignIfDefined("content", body.content);
  assignIfDefined("description", body.description);
  assignIfDefined("spender_name", body.spenderName ?? body.spender_name);
  assignIfDefined("unit", body.unit);
  assignIfDefined("quantity", body.quantity);
  assignIfDefined("unit_price", body.unitPrice ?? body.unit_price);
  assignIfDefined("tax_amount", body.taxAmount ?? body.tax_amount);
  assignIfDefined("amount", body.amount);
  assignIfDefined("total_amount", body.totalAmount ?? body.total_amount);
  assignIfDefined("income_amount", body.incomeAmount ?? body.income_amount);
  assignIfDefined("notes", body.notes);
  assignIfDefined("invoice_url", body.invoiceUrl ?? body.invoice_url);

  const { data, error } = await ctx.adminClient
    .from("expenses")
    .update(updates)
    .eq("id", expenseId)
    .select("*")
    .single();

  if (error) {
    return errorResponse(`Lỗi cập nhật chi phí: ${error.message}`, 400);
  }
  return jsonResponse({ data }, 200);
}

serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    const subPath = getSubPath(req.url);
    const ctx = await requireAuthContext(req, { requiredModule: "finance" });
    const body = req.method === "GET" ? {} : await readJsonBody(req);

    if (req.method === "GET" && (subPath === "/" || subPath === "/health")) {
      return jsonResponse({
        ok: true,
        service: "finance-service",
        companyId: ctx.companyId,
        actorId: ctx.actor.id,
      });
    }

    if (req.method === "POST" && subPath === "/fund-requests/create") {
      return await handleCreateFundRequest(ctx, body);
    }

    const reviewMatch = subPath.match(/^\/fund-requests\/([^/]+)\/review$/);
    if (req.method === "POST" && reviewMatch) {
      return await handleReviewFundRequest(ctx, reviewMatch[1], body);
    }

    const purchasePayMatch = subPath.match(/^\/purchase-requests\/([^/]+)\/pay$/);
    if (req.method === "POST" && purchasePayMatch) {
      return await handlePurchasePayment(ctx, purchasePayMatch[1], body);
    }

    if (req.method === "POST" && subPath === "/expenses") {
      return await handleCreateExpense(ctx, body);
    }

    const expensePatchMatch = subPath.match(/^\/expenses\/([^/]+)$/);
    if (req.method === "PATCH" && expensePatchMatch) {
      return await handleUpdateExpense(ctx, expensePatchMatch[1], body);
    }

    return errorResponse(`Endpoint không tồn tại trên finance-service: ${req.method} ${subPath}`, 404);
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status);
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[finance-service] Unhandled error:", err);
    return errorResponse(msg || "Lỗi nội bộ finance-service", 500);
  }
});
