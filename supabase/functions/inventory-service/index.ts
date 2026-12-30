import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { errorResponse, handleCors, jsonResponse } from "../_shared/http.ts";
import { AuthContext, HttpError, requireAuthContext } from "../_shared/authContext.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSubPath(reqUrl: string): string {
  const rawPath = new URL(reqUrl).pathname;
  const marker = "/inventory-service";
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

function generateMaterialCode(name: string): string {
  const slug = String(name || "MAT")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toUpperCase()
    .slice(0, 24);
  return `TSM-${slug || "MAT"}-${Date.now().toString().slice(-4)}`;
}

async function isNegativeStockAllowed(ctx: AuthContext): Promise<boolean> {
  try {
    const { data: logs } = await ctx.adminClient
      .from("activity_logs")
      .select("action")
      .eq("icon", "COMPANY_APP_SETTINGS")
      .eq("company_id", ctx.companyId)
      .order("timestamp", { ascending: false })
      .limit(1);

    if (logs && logs.length > 0 && logs[0]?.action) {
      const cfg =
        typeof logs[0].action === "string"
          ? JSON.parse(logs[0].action)
          : (logs[0].action as Record<string, unknown>);
      return cfg?.allowNegativeStock === true;
    }
  } catch {
    // default strict: do not allow negative stock
  }
  return false;
}

async function findMaterialInCompany(
  ctx: AuthContext,
  opts: {
    materialId?: string;
    materialCode?: string;
    materialName?: string;
    projectCode?: string;
  }
): Promise<Record<string, unknown> | null> {
  if (opts.materialId && UUID_RE.test(opts.materialId)) {
    const { data: row } = await ctx.adminClient
      .from("materials")
      .select("*")
      .eq("id", opts.materialId)
      .maybeSingle();
    if (row) {
      if (row.company_id && String(row.company_id) !== ctx.companyId) {
        throw new HttpError("Không được phép thao tác vật tư của doanh nghiệp khác.", 403);
      }
      return row as Record<string, unknown>;
    }
  }

  if (opts.materialCode) {
    let q = ctx.adminClient
      .from("materials")
      .select("*")
      .eq("company_id", ctx.companyId)
      .eq("code", opts.materialCode);
    if (opts.projectCode) q = q.eq("project_code", opts.projectCode);
    const { data: list } = await q.limit(1);
    if (list && list.length > 0) return list[0] as Record<string, unknown>;
  }

  if (opts.materialName) {
    let q = ctx.adminClient
      .from("materials")
      .select("*")
      .eq("company_id", ctx.companyId)
      .eq("name", opts.materialName);
    if (opts.projectCode) q = q.eq("project_code", opts.projectCode);
    const { data: list } = await q.limit(1);
    if (list && list.length > 0) return list[0] as Record<string, unknown>;
  }

  return null;
}

function buildNotesWithAssetTag(body: Record<string, unknown>): string {
  const rawNotes = String(body.notes || "").replace(/\[ASSET_INFO:[^\]]+\]/gi, "").trim();
  const hasAsset =
    Boolean(body.isAsset) || Boolean(body.receiverId) || Boolean(body.custodyStatus);
  if (!hasAsset) return rawNotes;

  const assetObj = {
    receiverId: String(body.receiverId || ""),
    isAsset: Boolean(body.isAsset),
    custodyStatus: String(body.custodyStatus || "IN_USE"),
    ownership: String(body.ownership || "COMPANY_OWNED"),
    returnDate: String(body.returnDate || ""),
    returnTxId: String(body.returnTransactionId || ""),
  };
  const tag = `[ASSET_INFO:${JSON.stringify(assetObj)}]`;
  return rawNotes ? `${rawNotes} ${tag}` : tag;
}

async function executeSingleTransaction(
  ctx: AuthContext,
  body: Record<string, unknown>,
  allowNegative: boolean
): Promise<{ transaction: Record<string, unknown>; material: Record<string, unknown> | null }> {
  const type = String(body.type || "").trim().toUpperCase();
  if (type !== "IMPORT" && type !== "EXPORT") {
    throw new HttpError("Loại giao dịch kho không hợp lệ (chỉ hỗ trợ IMPORT hoặc EXPORT).", 400);
  }

  const quantity = Number(body.quantity ?? 0);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new HttpError("Số lượng giao dịch kho phải lớn hơn 0.", 400);
  }

  const materialIdRaw = String(body.materialId ?? body.material_id ?? "").trim();
  const materialCode = String(body.materialCode ?? body.material_code ?? "").trim();
  const materialName = String(body.materialName ?? body.material_name ?? "").trim();
  const projectCode = String(body.projectCode ?? body.project_code ?? "").trim();

  const currentMat = await findMaterialInCompany(ctx, {
    materialId: materialIdRaw || undefined,
    materialCode: materialCode || undefined,
    materialName: materialName || undefined,
    projectCode: projectCode || undefined,
  });

  if (type === "EXPORT") {
    if (!currentMat) {
      throw new HttpError(
        `Không tìm thấy vật tư "${materialName || materialCode || materialIdRaw}" trong kho để xuất.`,
        400
      );
    }
    const prevStock = Number(currentMat.current_stock ?? 0);
    if (!allowNegative && (prevStock <= 0 || quantity > prevStock)) {
      throw new HttpError(
        `Số lượng xuất vượt tồn kho hiện tại ("${currentMat.name || materialName}": còn ${prevStock} ${currentMat.unit || ""}, yêu cầu ${quantity}).`,
        400
      );
    }
  }

  const txId =
    body.id && UUID_RE.test(String(body.id)) ? String(body.id) : crypto.randomUUID();
  const dateStr = String(body.date || new Date().toISOString().split("T")[0]);
  const unitPrice = Number(body.unitPrice ?? body.unit_price ?? 0);
  const totalPrice =
    Number(body.totalPrice ?? body.total_price ?? 0) ||
    (unitPrice > 0 ? unitPrice * quantity : 0);
  const actorName = String(
    body.performedByName ?? body.createdByName ?? ctx.actor.name ?? ctx.actor.username
  );
  const notes = buildNotesWithAssetTag(body);

  const txPayload: Record<string, unknown> = {
    id: txId,
    company_id: ctx.companyId,
    type,
    date: dateStr,
    material_id: currentMat ? String(currentMat.id) : UUID_RE.test(materialIdRaw) ? materialIdRaw : undefined,
    material_code: materialCode || (currentMat ? String(currentMat.code || "") : undefined),
    material_name: materialName || (currentMat ? String(currentMat.name || "") : undefined),
    specs: body.specs ?? (currentMat ? currentMat.specs : undefined),
    category: body.category ?? (currentMat ? currentMat.category : undefined),
    unit: String(body.unit || (currentMat ? currentMat.unit : "cái") || "cái"),
    quantity,
    unit_price: unitPrice || undefined,
    total_price: totalPrice || undefined,
    source_or_project: String(
      body.sourceOrProject ?? body.source_or_project ?? projectCode ?? ""
    ),
    receiver_name: body.receiverName ?? body.receiver_name ?? undefined,
    performed_by_name: actorName,
    created_by_name: String(body.createdByName || actorName),
    notes: notes || undefined,
  };

  for (const k of Object.keys(txPayload)) {
    if (txPayload[k] === undefined || txPayload[k] === "") delete txPayload[k];
  }

  let { data: insertedTx, error: insErr } = await ctx.adminClient
    .from("inventory_transactions")
    .insert(txPayload)
    .select("*")
    .single();

  if (insErr) {
    const coreKeys = [
      "id",
      "company_id",
      "type",
      "date",
      "material_id",
      "material_code",
      "material_name",
      "unit",
      "quantity",
      "source_or_project",
      "notes",
      "created_at",
    ];
    const corePayload: Record<string, unknown> = {};
    for (const k of coreKeys) {
      if (txPayload[k] !== undefined) corePayload[k] = txPayload[k];
    }
    const retry = await ctx.adminClient
      .from("inventory_transactions")
      .insert(corePayload)
      .select("*")
      .single();
    insertedTx = retry.data;
    insErr = retry.error;
  }

  if (insErr || !insertedTx) {
    throw new HttpError(
      `Lỗi lưu giao dịch kho: ${insErr?.message || "Không xác định"}`,
      400
    );
  }

  let updatedMat: Record<string, unknown> | null = null;
  if (currentMat) {
    const prevStock = Number(currentMat.current_stock ?? 0);
    const newImport =
      Number(currentMat.total_import ?? 0) + (type === "IMPORT" ? quantity : 0);
    const newExport =
      Number(currentMat.total_export ?? 0) + (type === "EXPORT" ? quantity : 0);
    const nextStock = type === "IMPORT" ? prevStock + quantity : prevStock - quantity;

    const { data: matUpd, error: matErr } = await ctx.adminClient
      .from("materials")
      .update({
        total_import: newImport,
        total_export: newExport,
        current_stock: nextStock,
      })
      .eq("id", String(currentMat.id))
      .select("*")
      .maybeSingle();

    if (matErr) {
      const retryMat = await ctx.adminClient
        .from("materials")
        .update({ current_stock: nextStock })
        .eq("id", String(currentMat.id))
        .select("*")
        .maybeSingle();
      updatedMat = (retryMat.data as Record<string, unknown>) || {
        ...currentMat,
        total_import: newImport,
        total_export: newExport,
        current_stock: nextStock,
      };
    } else {
      updatedMat = (matUpd as Record<string, unknown>) || {
        ...currentMat,
        total_import: newImport,
        total_export: newExport,
        current_stock: nextStock,
      };
    }
  } else if (type === "IMPORT" && (materialName || materialCode)) {
    const projCodeFinal = projectCode || "COMPANY";
    const newMatPayload: Record<string, unknown> = {
      company_id: ctx.companyId,
      code: materialCode || generateMaterialCode(materialName),
      name: materialName || "Vật tư mới",
      specs: String(body.specs || ""),
      category: String(body.category || "Vật tư chung"),
      unit: String(body.unit || "cái"),
      unit_price: unitPrice,
      supplier: String(body.supplier || body.sourceOrProject || ""),
      project_code: projCodeFinal,
      project_name:
        String(body.projectName || "") ||
        (projCodeFinal === "COMPANY" ? "Kho Tổng (Kho Công Ty)" : projCodeFinal),
      volume: Number(body.volume || quantity),
      initial_stock: Number(body.initialStock || 0),
      total_import: quantity,
      total_export: 0,
      current_stock: Number(body.initialStock || 0) + quantity,
      status: "Đã có hàng",
      constr_status: "Chưa thi công",
    };

    const { data: createdMat } = await ctx.adminClient
      .from("materials")
      .insert(newMatPayload)
      .select("*")
      .maybeSingle();

    if (createdMat) {
      updatedMat = createdMat as Record<string, unknown>;
      await ctx.adminClient
        .from("inventory_transactions")
        .update({ material_id: createdMat.id })
        .eq("id", txId);
      insertedTx.material_id = createdMat.id;
    }
  }

  return { transaction: insertedTx as Record<string, unknown>, material: updatedMat };
}

async function recalculateMaterialStock(
  ctx: AuthContext,
  materialId: string
): Promise<Record<string, unknown> | null> {
  const [{ data: matRow }, { data: txRows }] = await Promise.all([
    ctx.adminClient
      .from("materials")
      .select("*")
      .eq("id", materialId)
      .eq("company_id", ctx.companyId)
      .maybeSingle(),
    ctx.adminClient
      .from("inventory_transactions")
      .select("type, quantity")
      .eq("material_id", materialId)
      .eq("company_id", ctx.companyId),
  ]);

  if (!matRow || !Array.isArray(txRows)) return null;

  let totalImport = 0;
  let totalExport = 0;
  for (const r of txRows) {
    const q = Number(r.quantity || 0);
    if (String(r.type).toUpperCase() === "IMPORT") totalImport += q;
    else if (String(r.type).toUpperCase() === "EXPORT") totalExport += q;
  }

  const nextStock = Number(matRow.initial_stock || 0) + totalImport - totalExport;
  const { data: updated } = await ctx.adminClient
    .from("materials")
    .update({
      total_import: totalImport,
      total_export: totalExport,
      current_stock: nextStock,
    })
    .eq("id", materialId)
    .select("*")
    .maybeSingle();

  return (updated as Record<string, unknown>) || { ...matRow, total_import: totalImport, total_export: totalExport, current_stock: nextStock };
}

async function handleExportSlips(ctx: AuthContext, body: Record<string, unknown>) {
  const allowed =
    ctx.isDirectorOrLevel1 ||
    ctx.hasPerm("MANAGE_INVENTORY") ||
    ctx.hasPerm("EDIT_MATERIALS") ||
    ctx.hasPerm("UPDATE_MATERIAL_STATUS");
  if (!allowed) {
    return errorResponse("Bạn không có quyền lập phiếu xuất kho.", 403);
  }

  const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
  if (items.length === 0) {
    return errorResponse("Phiếu xuất kho phải có ít nhất 1 dòng vật tư.", 400);
  }

  const allowNegative = await isNegativeStockAllowed(ctx);
  const slipNo = String(body.slipNo || `PXK-${Date.now().toString().slice(-6)}`);
  const exportDate = String(body.exportDate || new Date().toISOString().split("T")[0]);
  const receiverName = String(body.receiverName || "");
  const sourceOrProject = String(
    body.sourceOrProject || body.projectName || body.projectCode || ""
  );

  // Kiểm tra tồn kho đồng loạt trước khi ghi dòng nào (chống âm kho toàn phiếu)
  const requestedTotals = new Map<string, { qty: number; mat: Record<string, unknown> }>();
  for (const row of items) {
    const qty = Number(row.quantity ?? 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      return errorResponse("Số lượng xuất của từng dòng vật tư phải lớn hơn 0.", 400);
    }
    const mat = await findMaterialInCompany(ctx, {
      materialId: String(row.materialId || ""),
      materialCode: String(row.materialCode || row.code || ""),
      materialName: String(row.materialName || row.name || ""),
      projectCode: String(body.projectCode || ""),
    });
    if (!mat) {
      return errorResponse(
        `Không tìm thấy vật tư "${row.materialName || row.name || row.code}" trong kho của doanh nghiệp.`,
        400
      );
    }
    const matId = String(mat.id);
    const cur = requestedTotals.get(matId) || { qty: 0, mat };
    cur.qty += qty;
    requestedTotals.set(matId, cur);
  }

  if (!allowNegative) {
    for (const { qty, mat } of requestedTotals.values()) {
      const avail = Number(mat.current_stock ?? 0);
      if (avail <= 0 || qty > avail) {
        return errorResponse(
          `Số lượng xuất vượt tồn kho hiện tại ("${mat.name}": còn ${avail} ${mat.unit || ""}, yêu cầu ${qty}).`,
          400
        );
      }
    }
  }

  const results = [];
  for (const row of items) {
    const res = await executeSingleTransaction(
      ctx,
      {
        ...row,
        type: "EXPORT",
        date: row.date || exportDate,
        projectCode: body.projectCode || row.projectCode,
        sourceOrProject: row.sourceOrProject || sourceOrProject,
        receiverName: row.receiverName || receiverName,
        notes:
          row.notes ||
          `[${slipNo}] Người nhận: ${receiverName || "-"} | ${body.reason || "Xuất kho"}`,
      },
      allowNegative
    );
    results.push(res);
  }

  return jsonResponse({ slipNo, results }, 200);
}

async function handlePatchTransaction(
  ctx: AuthContext,
  txId: string,
  body: Record<string, unknown>
) {
  const allowed =
    ctx.isDirectorOrLevel1 ||
    ctx.hasPerm("MANAGE_INVENTORY") ||
    ctx.hasPerm("EDIT_MATERIALS");
  if (!allowed) {
    return errorResponse("Bạn không có quyền chỉnh sửa giao dịch kho.", 403);
  }

  if (!UUID_RE.test(txId)) {
    return errorResponse("ID giao dịch kho không hợp lệ.", 400);
  }

  const { data: oldTx, error: fetchErr } = await ctx.adminClient
    .from("inventory_transactions")
    .select("*")
    .eq("id", txId)
    .maybeSingle();

  if (fetchErr || !oldTx) {
    return errorResponse("Không tìm thấy giao dịch kho.", 404);
  }

  if (String(oldTx.company_id || "") !== ctx.companyId) {
    return errorResponse("Không được phép sửa giao dịch của doanh nghiệp khác.", 403);
  }

  const nextType = String(body.type || oldTx.type || "EXPORT").toUpperCase();
  const nextQty =
    body.quantity !== undefined ? Number(body.quantity) : Number(oldTx.quantity || 0);
  if (!Number.isFinite(nextQty) || nextQty <= 0) {
    return errorResponse("Số lượng giao dịch phải lớn hơn 0.", 400);
  }

  // Kiểm tra trước để chắc chắn không làm âm kho khi sửa số lượng/loại giao dịch
  const allowNegative = await isNegativeStockAllowed(ctx);
  if (
    oldTx.material_id &&
    !allowNegative &&
    (body.quantity !== undefined || body.type !== undefined)
  ) {
    const [{ data: matRow }, { data: allTxs }] = await Promise.all([
      ctx.adminClient
        .from("materials")
        .select("id, name, unit, initial_stock")
        .eq("id", oldTx.material_id)
        .maybeSingle(),
      ctx.adminClient
        .from("inventory_transactions")
        .select("id, type, quantity")
        .eq("material_id", oldTx.material_id)
        .eq("company_id", ctx.companyId),
    ]);

    if (matRow && Array.isArray(allTxs)) {
      let imp = 0;
      let exp = 0;
      for (const r of allTxs) {
        const isCurrent = String(r.id) === txId;
        const t = isCurrent ? nextType : String(r.type || "").toUpperCase();
        const q = isCurrent ? nextQty : Number(r.quantity || 0);
        if (t === "IMPORT") imp += q;
        else if (t === "EXPORT") exp += q;
      }
      const projectedStock = Number(matRow.initial_stock || 0) + imp - exp;
      if (projectedStock < 0) {
        return errorResponse(
          `Không thể cập nhật vì sẽ làm tồn kho "${matRow.name}" bị âm (${projectedStock}).`,
          400
        );
      }
    }
  }

  const updates: Record<string, unknown> = {};
  if (body.type !== undefined) updates.type = nextType;
  if (body.date !== undefined) updates.date = body.date;
  if (body.quantity !== undefined) updates.quantity = nextQty;
  if (body.unit !== undefined) updates.unit = body.unit;
  if (body.specs !== undefined) updates.specs = body.specs;
  if (body.sourceOrProject !== undefined || body.source_or_project !== undefined) {
    updates.source_or_project = body.sourceOrProject ?? body.source_or_project;
  }
  if (body.receiverName !== undefined || body.receiver_name !== undefined) {
    updates.receiver_name = body.receiverName ?? body.receiver_name;
  }
  if (body.unitPrice !== undefined || body.unit_price !== undefined) {
    updates.unit_price = Number(body.unitPrice ?? body.unit_price ?? 0);
  }
  if (body.quantity !== undefined || body.unitPrice !== undefined || body.unit_price !== undefined) {
    const unitPrice = Number(updates.unit_price ?? oldTx.unit_price ?? 0);
    if (unitPrice > 0) updates.total_price = unitPrice * nextQty;
  }

  if (
    body.notes !== undefined ||
    body.isAsset !== undefined ||
    body.receiverId !== undefined ||
    body.custodyStatus !== undefined ||
    body.returnDate !== undefined
  ) {
    updates.notes = buildNotesWithAssetTag({
      ...body,
      notes: body.notes ?? oldTx.notes ?? "",
    });
  }

  const { data: updatedTx, error: updErr } = await ctx.adminClient
    .from("inventory_transactions")
    .update(updates)
    .eq("id", txId)
    .select("*")
    .single();

  if (updErr) {
    return errorResponse(`Lỗi cập nhật giao dịch kho: ${updErr.message}`, 400);
  }

  let updatedMat: Record<string, unknown> | null = null;
  if (oldTx.material_id && (body.quantity !== undefined || body.type !== undefined)) {
    updatedMat = await recalculateMaterialStock(ctx, String(oldTx.material_id));
  }

  return jsonResponse({ data: updatedTx, material: updatedMat }, 200);
}

async function handleDeleteTransaction(ctx: AuthContext, txId: string) {
  const allowed =
    ctx.isDirectorOrLevel1 ||
    ctx.hasPerm("MANAGE_INVENTORY") ||
    ctx.hasPerm("EDIT_MATERIALS");
  if (!allowed) {
    return errorResponse("Bạn không có quyền xóa giao dịch kho.", 403);
  }

  if (!UUID_RE.test(txId)) {
    return errorResponse("ID giao dịch kho không hợp lệ.", 400);
  }

  const { data: oldTx, error: fetchErr } = await ctx.adminClient
    .from("inventory_transactions")
    .select("*")
    .eq("id", txId)
    .maybeSingle();

  if (fetchErr || !oldTx) {
    return errorResponse("Không tìm thấy giao dịch kho.", 404);
  }

  if (String(oldTx.company_id || "") !== ctx.companyId) {
    return errorResponse("Không được phép xóa giao dịch của doanh nghiệp khác.", 403);
  }

  const allowNegative = await isNegativeStockAllowed(ctx);
  if (oldTx.material_id && !allowNegative && String(oldTx.type).toUpperCase() === "IMPORT") {
    const [{ data: matRow }, { data: allTxs }] = await Promise.all([
      ctx.adminClient
        .from("materials")
        .select("id, name, initial_stock")
        .eq("id", oldTx.material_id)
        .maybeSingle(),
      ctx.adminClient
        .from("inventory_transactions")
        .select("id, type, quantity")
        .eq("material_id", oldTx.material_id)
        .eq("company_id", ctx.companyId),
    ]);
    if (matRow && Array.isArray(allTxs)) {
      let imp = 0;
      let exp = 0;
      for (const r of allTxs) {
        if (String(r.id) === txId) continue;
        const q = Number(r.quantity || 0);
        if (String(r.type).toUpperCase() === "IMPORT") imp += q;
        else if (String(r.type).toUpperCase() === "EXPORT") exp += q;
      }
      const projected = Number(matRow.initial_stock || 0) + imp - exp;
      if (projected < 0) {
        return errorResponse(
          `Không thể xóa phiếu nhập này vì tồn kho "${matRow.name}" sẽ bị âm (${projected}).`,
          400
        );
      }
    }
  }

  const { error: delErr } = await ctx.adminClient
    .from("inventory_transactions")
    .delete()
    .eq("id", txId);

  if (delErr) {
    return errorResponse(`Lỗi xóa giao dịch kho: ${delErr.message}`, 400);
  }

  if (oldTx.material_id) {
    await recalculateMaterialStock(ctx, String(oldTx.material_id));
  }

  return jsonResponse({ success: true, id: txId }, 200);
}

async function handleAssetAssign(ctx: AuthContext, body: Record<string, unknown>) {
  const allowed =
    ctx.isDirectorOrLevel1 ||
    ctx.hasPerm("MANAGE_INVENTORY") ||
    ctx.hasPerm("EDIT_MATERIALS") ||
    ctx.hasPerm("UPDATE_MATERIAL_STATUS");
  if (!allowed) {
    return errorResponse("Bạn không có quyền cấp phát tài sản.", 403);
  }

  const allowNegative = await isNegativeStockAllowed(ctx);
  const items = Array.isArray(body.items) && body.items.length > 0
    ? (body.items as Record<string, unknown>[])
    : [body];

  const results = [];
  for (const item of items) {
    const res = await executeSingleTransaction(
      ctx,
      {
        ...item,
        type: "EXPORT",
        date: item.date || body.date || new Date().toISOString().split("T")[0],
        sourceOrProject:
          item.sourceOrProject || body.sourceOrProject || body.project || "Tại công trình",
        receiverId: item.receiverId || body.receiverId || "",
        receiverName: item.receiverName || body.receiverName || "",
        isAsset: true,
        custodyStatus: "IN_USE",
        ownership: item.ownership || body.ownership || "COMPANY_OWNED",
        notes: item.notes || body.notes || "Cấp phát tài sản công ty",
      },
      allowNegative
    );
    results.push(res);
  }

  return jsonResponse({ data: results.length === 1 ? results[0] : results }, 200);
}

async function handleAssetReturnTransfer(ctx: AuthContext, body: Record<string, unknown>) {
  const allowed =
    ctx.isDirectorOrLevel1 ||
    ctx.hasPerm("MANAGE_INVENTORY") ||
    ctx.hasPerm("EDIT_MATERIALS") ||
    ctx.hasPerm("UPDATE_MATERIAL_STATUS");
  if (!allowed) {
    return errorResponse("Bạn không có quyền hoàn trả hoặc chuyển giao tài sản.", 403);
  }

  const txId = String(body.transactionId || body.id || "").trim();
  if (!UUID_RE.test(txId)) {
    return errorResponse("ID phiếu cấp phát tài sản không hợp lệ.", 400);
  }

  const { data: assetTx, error: fetchErr } = await ctx.adminClient
    .from("inventory_transactions")
    .select("*")
    .eq("id", txId)
    .maybeSingle();

  if (fetchErr || !assetTx) {
    return errorResponse("Không tìm thấy phiếu cấp phát tài sản.", 404);
  }

  if (String(assetTx.company_id || "") !== ctx.companyId) {
    return errorResponse("Không được phép thao tác tài sản của doanh nghiệp khác.", 403);
  }

  const actionType = String(body.actionType || "WAREHOUSE").trim().toUpperCase();
  const returnDate = String(body.returnDate || new Date().toISOString().split("T")[0]);
  const returnNotes = String(body.returnNotes || "").trim();

  if (actionType === "WAREHOUSE") {
    const returnQty = Number(body.returnQuantity ?? assetTx.quantity ?? 1);
    if (!Number.isFinite(returnQty) || returnQty <= 0) {
      return errorResponse("Số lượng hoàn trả phải lớn hơn 0.", 400);
    }

    const returnRes = await executeSingleTransaction(
      ctx,
      {
        type: "IMPORT",
        date: returnDate,
        materialId: assetTx.material_id,
        materialCode: assetTx.material_code,
        materialName: assetTx.material_name,
        specs: assetTx.specs || "",
        unit: assetTx.unit || "cái",
        quantity: returnQty,
        unitPrice: Number(assetTx.unit_price || 0),
        sourceOrProject: `Thu hồi từ ${assetTx.receiver_name || "Nhân viên"} (${assetTx.source_or_project || "Kho"})`,
        receiverName: "Kho Tổng",
        notes: returnNotes
          ? `Hoàn trả tài sản: ${returnNotes}`
          : "Hoàn trả tài sản công ty về kho",
        isAsset: false,
      },
      true
    );

    const updatedNotes = buildNotesWithAssetTag({
      notes: `${String(assetTx.notes || "").replace(/\[ASSET_INFO:[^\]]+\]/gi, "").trim()} | Đã hoàn trả về kho ngày ${returnDate}`.replace(/^\|\s*/, ""),
      isAsset: true,
      custodyStatus: "RETURNED",
      returnDate,
      returnTransactionId: String(returnRes.transaction.id || ""),
    });

    const { data: updatedOrig, error: updErr } = await ctx.adminClient
      .from("inventory_transactions")
      .update({ notes: updatedNotes })
      .eq("id", txId)
      .select("*")
      .single();

    if (updErr) {
      return errorResponse(`Lỗi cập nhật trạng thái hoàn trả: ${updErr.message}`, 400);
    }

    return jsonResponse({
      actionType: "WAREHOUSE",
      originalTransaction: updatedOrig,
      returnTransaction: returnRes.transaction,
      material: returnRes.material,
    });
  }

  // TRANSFER sang nhân sự khác
  const newCustodianId = String(body.newCustodianId || "").trim();
  if (!newCustodianId) {
    return errorResponse("Vui lòng chọn nhân sự tiếp nhận bàn giao tài sản.", 400);
  }

  const { data: newEng } = await ctx.adminClient
    .from("engineers")
    .select("id, name, username")
    .eq("company_id", ctx.companyId)
    .eq("id", newCustodianId)
    .maybeSingle();

  if (!newEng) {
    return errorResponse("Không tìm thấy nhân sự nhận bàn giao trong công ty.", 404);
  }

  const newEngName = String(newEng.name || newEng.username || "Nhân sự mới");
  const cleanPrev = String(assetTx.notes || "").replace(/\[ASSET_INFO:[^\]]+\]/gi, "").trim();
  const transferNotes = buildNotesWithAssetTag({
    notes: `${cleanPrev ? cleanPrev + " | " : ""}Bàn giao từ ${assetTx.receiver_name || "-"} sang ${newEngName} ngày ${returnDate}${returnNotes ? ` (${returnNotes})` : ""}`,
    isAsset: true,
    receiverId: newCustodianId,
    custodyStatus: "IN_USE",
  });

  const { data: updatedOrig, error: updErr } = await ctx.adminClient
    .from("inventory_transactions")
    .update({
      receiver_name: newEngName,
      notes: transferNotes,
    })
    .eq("id", txId)
    .select("*")
    .single();

  if (updErr) {
    return errorResponse(`Lỗi bàn giao tài sản: ${updErr.message}`, 400);
  }

  return jsonResponse({
    actionType: "TRANSFER",
    originalTransaction: updatedOrig,
    newCustodianName: newEngName,
  });
}

serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    const subPath = getSubPath(req.url);
    const ctx = await requireAuthContext(req, { requiredModule: "materials" });
    const body = req.method === "GET" || req.method === "DELETE" ? {} : await readJsonBody(req);

    if (req.method === "GET" && (subPath === "/" || subPath === "/health")) {
      return jsonResponse({
        ok: true,
        service: "inventory-service",
        companyId: ctx.companyId,
        actorId: ctx.actor.id,
      });
    }

    if (req.method === "POST" && subPath === "/transactions") {
      const allowed =
        ctx.isDirectorOrLevel1 ||
        ctx.hasPerm("MANAGE_INVENTORY") ||
        ctx.hasPerm("EDIT_MATERIALS") ||
        ctx.hasPerm("UPDATE_MATERIAL_STATUS");
      if (!allowed) {
        return errorResponse("Bạn không có quyền nhập/xuất kho vật tư.", 403);
      }
      const allowNegative = await isNegativeStockAllowed(ctx);
      const { transaction, material } = await executeSingleTransaction(ctx, body, allowNegative);
      return jsonResponse({ data: transaction, material }, 200);
    }

    if (req.method === "POST" && subPath === "/export-slips") {
      return await handleExportSlips(ctx, body);
    }

    const txMatch = subPath.match(/^\/transactions\/([^/]+)$/);
    if (txMatch && req.method === "PATCH") {
      return await handlePatchTransaction(ctx, txMatch[1], body);
    }
    if (txMatch && req.method === "DELETE") {
      return await handleDeleteTransaction(ctx, txMatch[1]);
    }

    if (req.method === "POST" && subPath === "/assets/assign") {
      return await handleAssetAssign(ctx, body);
    }

    if (req.method === "POST" && subPath === "/assets/return-transfer") {
      return await handleAssetReturnTransfer(ctx, body);
    }

    return errorResponse(
      `Endpoint không tồn tại trên inventory-service: ${req.method} ${subPath}`,
      404
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status);
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[inventory-service] Unhandled error:", err);
    return errorResponse(msg || "Lỗi nội bộ inventory-service", 500);
  }
});
