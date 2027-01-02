import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { errorResponse, handleCors, jsonResponse } from "../_shared/http.ts";
import { AuthContext, HttpError, requireAuthContext } from "../_shared/authContext.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSubPath(reqUrl: string): string {
  const rawPath = new URL(reqUrl).pathname;
  const marker = "/hr-payroll-service";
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

function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

interface CheckInTarget {
  name: string;
  lat: number;
  lng: number;
  radius: number;
}

/** Tọa độ chính của dự án: thẻ [GEO:lat,lng,radius] trong notes, sau đó tới cột latitude/longitude. */
function getProjectCenter(proj: Record<string, unknown>): CheckInTarget | null {
  const geo = (String(proj.notes || "").match(/\[GEO:([^\]]+)\]/i) || [])[1];
  const [lat, lng, radius] = geo
    ? geo.split(",").map((v) => parseFloat(v))
    : [proj.latitude, proj.longitude, proj.radius_meters].map((v) =>
        v === null || v === undefined ? NaN : Number(v)
      );
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { name: String(proj.name || "dự án"), lat, lng, radius: radius > 0 ? radius : 500 };
}

async function getAttendanceConfig(ctx: AuthContext): Promise<Record<string, unknown>> {
  try {
    const { data } = await ctx.adminClient
      .from("activity_logs")
      .select("action")
      .eq("icon", "ATTENDANCE_CONFIG")
      .eq("company_id", ctx.companyId)
      .order("timestamp", { ascending: false })
      .limit(1);

    if (data && data.length > 0 && data[0]?.action) {
      return typeof data[0].action === "string"
        ? JSON.parse(data[0].action)
        : (data[0].action as Record<string, unknown>);
    }
  } catch {
    // ignore missing config
  }
  return {};
}

async function handleAttendanceCheckIn(ctx: AuthContext, body: Record<string, unknown>) {
  const mode = String(body.mode || "check_in").trim().toLowerCase();

  // Check-out cho phiên đã tồn tại
  if (mode === "check_out") {
    const sessionId = String(body.id || body.sessionId || "").trim();
    if (!UUID_RE.test(sessionId)) {
      return errorResponse("ID phiên chấm công không hợp lệ.", 400);
    }

    const { data: row, error: fetchErr } = await ctx.adminClient
      .from("activity_logs")
      .select("*")
      .eq("id", sessionId)
      .eq("icon", "ATTENDANCE_SESSION")
      .maybeSingle();

    if (fetchErr || !row) {
      return errorResponse("Không tìm thấy phiên chấm công.", 404);
    }
    if (String(row.company_id || "") !== ctx.companyId) {
      return errorResponse("Không được phép cập nhật chấm công của doanh nghiệp khác.", 403);
    }

    const payloadData =
      typeof row.action === "string"
        ? JSON.parse(row.action)
        : (row.action as Record<string, unknown>);

    const isOwner = String(payloadData.userId || "") === ctx.actor.id;
    if (!isOwner && !ctx.hasPerm("MANAGE_ATTENDANCE") && !ctx.isDirectorOrLevel1) {
      return errorResponse("Bạn chỉ được chấm công ra cho chính mình.", 403);
    }

    payloadData.checkOutTime = new Date().toISOString();
    if (body.checkOutImage) payloadData.checkOutImage = body.checkOutImage;
    if (body.notes) {
      payloadData.notes = payloadData.notes
        ? `${payloadData.notes} | ${body.notes}`
        : body.notes;
    }
    if (body.checkOutLat !== undefined) payloadData.checkOutLat = body.checkOutLat;
    if (body.checkOutLng !== undefined) payloadData.checkOutLng = body.checkOutLng;
    if (body.checkOutLocationName) payloadData.checkOutLocationName = body.checkOutLocationName;
    if (body.checkOutDistanceMeters !== undefined) {
      payloadData.checkOutDistanceMeters = body.checkOutDistanceMeters;
    }
    if (body.checkOutWithinRadius !== undefined) {
      payloadData.checkOutWithinRadius = body.checkOutWithinRadius;
    }

    const { data: updated, error: updErr } = await ctx.adminClient
      .from("activity_logs")
      .update({ action: JSON.stringify(payloadData) })
      .eq("id", sessionId)
      .select("id")
      .single();

    if (updErr) {
      return errorResponse(`Lỗi chấm công ra: ${updErr.message}`, 400);
    }

    return jsonResponse({ data: { id: updated.id, ...payloadData } }, 200);
  }

  // Check-in mới
  const targetUserId = String(body.userId || ctx.actor.id).trim();
  if (
    targetUserId !== ctx.actor.id &&
    !ctx.hasPerm("MANAGE_ATTENDANCE") &&
    !ctx.isDirectorOrLevel1
  ) {
    return errorResponse("Bạn chỉ được phép tự chấm công cho chính mình.", 403);
  }

  const checkInLat =
    body.checkInLat !== undefined && body.checkInLat !== null ? Number(body.checkInLat) : null;
  const checkInLng =
    body.checkInLng !== undefined && body.checkInLng !== null ? Number(body.checkInLng) : null;

  const accuracyRaw = Number(body.checkInAccuracyMeters ?? NaN);
  const checkInAccuracyMeters =
    Number.isFinite(accuracyRaw) && accuracyRaw >= 0 ? Math.round(accuracyRaw) : null;
  const hasGps =
    checkInLat !== null &&
    checkInLng !== null &&
    Math.abs(checkInLat) <= 90 &&
    Math.abs(checkInLng) <= 180;

  const cfg = await getAttendanceConfig(ctx);
  // Chỉ chặn khi quản trị chọn "Bắt buộc trong bán kính"; chế độ khác chỉ gắn cờ để đối soát
  const isStrictGps = cfg.gpsRequirement === "strict" || cfg.strictGpsFence === true;
  const workLocationType = String(body.workLocationType || "office");
  const projectId = String(body.projectId || "").trim();
  const stationId = String(body.stationId || "").trim();

  let target: CheckInTarget | null = null;
  let station: Record<string, unknown> | null = null;

  if (projectId) {
    const { data: proj } = await ctx.adminClient
      .from("projects")
      .select("*")
      .eq("company_id", ctx.companyId)
      .eq(UUID_RE.test(projectId) ? "id" : "code", projectId)
      .limit(1)
      .maybeSingle();

    if (stationId) {
      if (proj && UUID_RE.test(stationId)) {
        const { data } = await ctx.adminClient
          .from("project_stations")
          .select("id, name, lat, lng, radius_m")
          .eq("id", stationId)
          .eq("project_id", proj.id)
          .eq("company_id", ctx.companyId)
          .eq("is_active", true)
          .maybeSingle();
        station = data;
      }
      if (!station) {
        return errorResponse("Trạm chấm công không thuộc dự án này hoặc đã ngừng sử dụng.", 400);
      }
      target = {
        name: String(station.name),
        lat: Number(station.lat),
        lng: Number(station.lng),
        radius: Number(station.radius_m),
      };
    } else if (proj) {
      target = getProjectCenter(proj);
      if (!target && isStrictGps) {
        const { count } = await ctx.adminClient
          .from("project_stations")
          .select("id", { count: "exact", head: true })
          .eq("project_id", proj.id)
          .eq("is_active", true);
        if (count) {
          return errorResponse(
            "Dự án chưa có tọa độ vị trí chính. Vui lòng chọn trạm chấm công.",
            400
          );
        }
      }
    }
  } else if (stationId) {
    return errorResponse("Thiếu dự án của trạm chấm công.", 400);
  }

  // Khoảng cách luôn do server tính, không tin số liệu client gửi lên
  let serverDistanceMeters: number | null = null;
  let serverWithinRadius: boolean | null = null;

  if (target && hasGps) {
    serverDistanceMeters = calculateDistanceMeters(
      checkInLat as number,
      checkInLng as number,
      target.lat,
      target.lng
    );
    serverWithinRadius = serverDistanceMeters <= target.radius;
  }

  if (target && isStrictGps && workLocationType !== "remote") {
    // Ghi công bù đã duyệt (không có GPS) chỉ dành cho người có quyền duyệt / quản lý chấm công
    const canRecordWithoutGps =
      ctx.isDirectorOrLevel1 ||
      ctx.hasPerm("MANAGE_ATTENDANCE") ||
      ctx.hasPerm("APPROVE_ATTENDANCE_ADJUSTMENT");
    if (!hasGps && !canRecordWithoutGps) {
      return errorResponse("Chưa có tọa độ GPS từ thiết bị. Vui lòng bật định vị và thử lại.", 400);
    }
    if (serverWithinRadius === false) {
      return errorResponse(
        `Bạn đang cách ${target.name} ${serverDistanceMeters}m, vượt bán kính cho phép ${target.radius}m.`,
        400
      );
    }
  }

  const checkInTime = String(body.checkInTime || new Date().toISOString());
  const targetUserName =
    targetUserId === ctx.actor.id
      ? ctx.actor.name
      : String(body.userName || ctx.actor.name);

  const payloadData: Record<string, unknown> = {
    userId: targetUserId,
    userName: targetUserName,
    projectId: body.projectId || null,
    projectName: body.projectName || null,
    stationId: station?.id || null,
    stationName: station?.name || null,
    checkInTime,
    checkOutTime: null,
    checkInImage: body.checkInImage || null,
    checkOutImage: null,
    notes: body.notes || null,
    attendanceType: body.attendanceType || "time",
    workLocationType,
    shiftId: body.shiftId || null,
    shiftName: body.shiftName || null,
    shiftStatus: body.shiftStatus || "normal",
    shiftLateMinutes: Number(body.shiftLateMinutes || 0),
    checkInLat,
    checkInLng,
    checkInLocationName: body.checkInLocationName || null,
    checkInAccuracyMeters,
    checkInDistanceMeters: serverDistanceMeters,
    checkInWithinRadius: serverWithinRadius,
    matchedBy: serverDistanceMeters === null ? null : station ? "station" : "center",
  };

  const { data: inserted, error: insErr } = await ctx.adminClient
    .from("activity_logs")
    .insert({
      company_id: ctx.companyId,
      user: targetUserName,
      project: String(body.projectName || ""),
      icon: "ATTENDANCE_SESSION",
      action: JSON.stringify(payloadData),
      timestamp: checkInTime,
    })
    .select("id")
    .single();

  if (insErr) {
    return errorResponse(`Lỗi lưu chấm công: ${insErr.message}`, 400);
  }

  return jsonResponse({ data: { id: inserted.id, ...payloadData } }, 200);
}

async function handleLeaveOrAdjustmentReview(
  ctx: AuthContext,
  kind: "LEAVE" | "ADJUSTMENT",
  body: Record<string, unknown>
) {
  const recordId = String(body.id || "").trim();
  if (!UUID_RE.test(recordId)) {
    return errorResponse("ID đơn không hợp lệ.", 400);
  }

  const targetIcon = kind === "LEAVE" ? "LEAVE_REQUEST" : "ADJUSTMENT_REQUEST";
  const { data: row, error: fetchErr } = await ctx.adminClient
    .from("activity_logs")
    .select("*")
    .eq("id", recordId)
    .eq("icon", targetIcon)
    .maybeSingle();

  if (fetchErr || !row) {
    return errorResponse(
      kind === "LEAVE" ? "Không tìm thấy đơn xin nghỉ phép." : "Không tìm thấy yêu cầu bù công.",
      404
    );
  }

  if (String(row.company_id || "") !== ctx.companyId) {
    return errorResponse("Không được phép duyệt đơn của doanh nghiệp khác.", 403);
  }

  const payloadData =
    typeof row.action === "string"
      ? JSON.parse(row.action)
      : (row.action as Record<string, unknown>);

  const status = String(body.status || "").trim();
  if (!["APPROVED_STEP1", "APPROVED", "REJECTED"].includes(status)) {
    return errorResponse(`Trạng thái duyệt không hợp lệ: ${status}`, 400);
  }

  const step = body.step === 1 || status === "APPROVED_STEP1" ? 1 : 2;
  const isSelf = String(payloadData.userId || "") === ctx.actor.id;

  if (kind === "LEAVE") {
    if (status === "APPROVED_STEP1" || (status === "REJECTED" && step === 1)) {
      const canStep1 =
        ctx.isDirectorOrLevel1 ||
        ctx.hasPerm("APPROVE_LEAVE_STEP1") ||
        ctx.hasPerm("APPROVE_LEAVE_FINAL");
      if (!canStep1 || (isSelf && !ctx.isDirectorOrLevel1)) {
        return errorResponse("Bạn không có quyền duyệt cấp 1 đơn nghỉ phép này.", 403);
      }
    } else {
      const canFinal = ctx.isDirectorOrLevel1 || ctx.hasPerm("APPROVE_LEAVE_FINAL");
      if (!canFinal || (isSelf && !ctx.isDirectorOrLevel1)) {
        return errorResponse("Bạn không có quyền phê duyệt cuối đơn nghỉ phép này.", 403);
      }
    }
  } else {
    const canAdj =
      ctx.isDirectorOrLevel1 || ctx.hasPerm("APPROVE_ATTENDANCE_ADJUSTMENT");
    if (!canAdj || (isSelf && !ctx.isDirectorOrLevel1)) {
      return errorResponse(
        "Bạn không có quyền duyệt điều chỉnh / chấm công bù (APPROVE_ATTENDANCE_ADJUSTMENT).",
        403
      );
    }
  }

  const nowIso = new Date().toISOString();
  payloadData.status = status;

  if (step === 1) {
    payloadData.step1ReviewerId = ctx.actor.id;
    payloadData.step1ReviewerName = ctx.actor.name;
    payloadData.step1ReviewNote = String(body.reviewNote || "");
    payloadData.step1ReviewedAt = nowIso;
  } else {
    payloadData.step2ReviewerId = ctx.actor.id;
    payloadData.step2ReviewerName = ctx.actor.name;
    payloadData.step2ReviewNote = String(body.reviewNote || "");
    payloadData.step2ReviewedAt = nowIso;
  }

  payloadData.reviewerId = ctx.actor.id;
  payloadData.reviewerName = ctx.actor.name;
  if (body.reviewNote) payloadData.reviewNote = body.reviewNote;
  payloadData.updatedAt = nowIso;
  payloadData.updatedBy = ctx.actor.name;

  const { data: updated, error: updErr } = await ctx.adminClient
    .from("activity_logs")
    .update({ action: JSON.stringify(payloadData) })
    .eq("id", recordId)
    .select("id")
    .single();

  if (updErr) {
    return errorResponse(`Lỗi cập nhật đơn: ${updErr.message}`, 400);
  }

  return jsonResponse({ data: { id: updated.id, ...payloadData } }, 200);
}

async function findExistingPayrollRow(
  ctx: AuthContext,
  userId: string,
  month: number,
  year: number,
  payrollId?: string
): Promise<{ id: string; action: Record<string, unknown> } | null> {
  if (payrollId && UUID_RE.test(payrollId)) {
    const { data: byId } = await ctx.adminClient
      .from("activity_logs")
      .select("id, company_id, action")
      .eq("id", payrollId)
      .eq("icon", "PAYROLL_CONFIRMATION")
      .maybeSingle();
    if (byId && String(byId.company_id || "") === ctx.companyId) {
      const action =
        typeof byId.action === "string"
          ? JSON.parse(byId.action)
          : (byId.action as Record<string, unknown>);
      return { id: String(byId.id), action };
    }
  }

  const { data: rows } = await ctx.adminClient
    .from("activity_logs")
    .select("id, action")
    .eq("icon", "PAYROLL_CONFIRMATION")
    .eq("company_id", ctx.companyId)
    .order("timestamp", { ascending: false })
    .limit(500);

  for (const r of rows || []) {
    try {
      const act =
        typeof r.action === "string"
          ? JSON.parse(r.action)
          : (r.action as Record<string, unknown>);
      if (
        String(act?.userId || "") === String(userId) &&
        Number(act?.month) === Number(month) &&
        Number(act?.year) === Number(year)
      ) {
        return { id: String(r.id), action: act };
      }
    } catch {
      // skip invalid JSON
    }
  }

  return null;
}

async function isPayrollPaidLocked(
  ctx: AuthContext,
  userId: string,
  month: number,
  year: number
): Promise<boolean> {
  const periodRef = `${year}-${String(month).padStart(2, "0")}`;
  const { data: frRows } = await ctx.adminClient
    .from("fund_requests")
    .select("id, status, source_ref, payroll_item_ids")
    .eq("company_id", ctx.companyId)
    .eq("source_type", "PAYROLL")
    .eq("source_ref", periodRef)
    .eq("status", "COMPLETED");

  for (const fr of frRows || []) {
    const ids = Array.isArray(fr.payroll_item_ids)
      ? fr.payroll_item_ids.map((x: unknown) => String(x))
      : [];
    if (ids.length === 0 || ids.includes(String(userId))) {
      return true;
    }
  }
  return false;
}

async function upsertPayrollRow(
  ctx: AuthContext,
  existingId: string | null,
  payloadData: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const userName = String(payloadData.userName || "Nhân sự");
  const projectKey = `PAYROLL_${payloadData.year}_${payloadData.month}`;
  const timestamp = String(payloadData.updatedAt || new Date().toISOString());

  if (existingId && UUID_RE.test(existingId)) {
    const { data, error } = await ctx.adminClient
      .from("activity_logs")
      .update({
        user: userName,
        user_name: userName,
        project: projectKey,
        action: JSON.stringify(payloadData),
        timestamp,
      })
      .eq("id", existingId)
      .select("id")
      .single();
    if (error) {
      throw new HttpError(`Lỗi cập nhật bảng lương: ${error.message}`, 400);
    }
    return { ...payloadData, id: data.id, cloudId: data.id };
  }

  const { data, error } = await ctx.adminClient
    .from("activity_logs")
    .insert({
      company_id: ctx.companyId,
      user: userName,
      user_name: userName,
      project: projectKey,
      icon: "PAYROLL_CONFIRMATION",
      action: JSON.stringify(payloadData),
      timestamp,
    })
    .select("id")
    .single();

  if (error) {
    throw new HttpError(`Lỗi lưu bảng lương: ${error.message}`, 400);
  }
  return { ...payloadData, id: data.id, cloudId: data.id };
}

async function handlePayrollSave(ctx: AuthContext, body: Record<string, unknown>) {
  if (!ctx.hasPerm("MANAGE_PAYROLL") && !ctx.isDirectorOrLevel1) {
    return errorResponse("Chỉ nhân sự có quyền MANAGE_PAYROLL hoặc Giám đốc mới được chốt/lưu bảng lương.", 403);
  }

  const item = (body.item && typeof body.item === "object"
    ? body.item
    : body) as Record<string, unknown>;
  const userId = String(item.userId || "").trim();
  const month = Number(item.month || 0);
  const year = Number(item.year || 0);
  if (!userId || !month || !year) {
    return errorResponse("Thiếu thông tin userId, month hoặc year của bảng lương.", 400);
  }

  const existing = await findExistingPayrollRow(
    ctx,
    userId,
    month,
    year,
    item.id ? String(item.id) : undefined
  );

  const incomingNet = Number(item.netSalary ?? 0);
  if (existing) {
    const prevNet = Number(existing.action.netSalary ?? 0);
    if (existing.action.signatureStatus === "signed" && incomingNet !== prevNet) {
      return errorResponse(
        "Bảng lương đã được nhân sự ký số xác nhận, không được sửa số tiền thực lĩnh!",
        400
      );
    }
    if (incomingNet !== prevNet && (await isPayrollPaidLocked(ctx, userId, month, year))) {
      return errorResponse(
        "Bảng lương kỳ này đã gắn phiếu chi lương đã thanh toán, không được sửa số tiền thực lĩnh!",
        400
      );
    }
  }

  const nowIso = new Date().toISOString();
  const payloadData: Record<string, unknown> = {
    ...item,
    updatedAt: nowIso,
    updatedBy: String(body.updatedBy || ctx.actor.name),
  };

  const saved = await upsertPayrollRow(ctx, existing?.id || null, payloadData);
  return jsonResponse({ data: saved }, 200);
}

async function handlePayrollSign(ctx: AuthContext, body: Record<string, unknown>) {
  const canSign =
    ctx.isDirectorOrLevel1 ||
    ctx.hasPerm("SIGN_PAYROLL") ||
    ctx.hasPerm("MANAGE_PAYROLL");
  if (!canSign) {
    return errorResponse("Bạn không có quyền ký số bảng lương (SIGN_PAYROLL).", 403);
  }

  const itemObj =
    body.payrollItem && typeof body.payrollItem === "object"
      ? (body.payrollItem as Record<string, unknown>)
      : null;
  const payrollId = String(body.payrollId || itemObj?.id || "").trim();
  const userId = String(body.userId || itemObj?.userId || "").trim();
  const month = Number(body.month || itemObj?.month || 0);
  const year = Number(body.year || itemObj?.year || 0);

  const existing = userId && month && year
    ? await findExistingPayrollRow(ctx, userId, month, year, payrollId || undefined)
    : payrollId
    ? await findExistingPayrollRow(ctx, "", 0, 0, payrollId)
    : null;

  const baseItem = existing?.action || itemObj;
  if (!baseItem) {
    return errorResponse("Không tìm thấy bản ghi bảng lương để ký xác nhận.", 404);
  }

  const targetOwnerId = String(baseItem.userId || userId);
  if (
    targetOwnerId !== ctx.actor.id &&
    !ctx.hasPerm("MANAGE_PAYROLL") &&
    !ctx.isDirectorOrLevel1
  ) {
    return errorResponse("Bạn chỉ được phép ký số xác nhận bảng lương của chính mình.", 403);
  }

  const signatureImage = String(body.signatureImage || "").trim();
  if (!signatureImage) {
    return errorResponse("Thiếu hình ảnh chữ ký số xác nhận.", 400);
  }

  const nowIso = new Date().toISOString();
  const updatedItem: Record<string, unknown> = {
    ...baseItem,
    signatureStatus: "signed",
    signatureImage,
    signatureType: body.signatureType === "quick" ? "quick" : "draw",
    signedByName: String(body.signedByName || ctx.actor.name),
    signedByUserId: ctx.actor.id,
    signedAt: nowIso,
    updatedAt: nowIso,
    updatedBy: String(body.signedByName || ctx.actor.name),
  };

  const saved = await upsertPayrollRow(ctx, existing?.id || null, updatedItem);
  return jsonResponse({ data: saved }, 200);
}

async function handlePayrollDispute(ctx: AuthContext, body: Record<string, unknown>) {
  const mode = String(body.mode || "submit").trim().toLowerCase();
  const itemObj =
    body.payrollItem && typeof body.payrollItem === "object"
      ? (body.payrollItem as Record<string, unknown>)
      : null;
  const payrollId = String(body.payrollId || itemObj?.id || "").trim();
  const userId = String(body.userId || itemObj?.userId || "").trim();
  const month = Number(body.month || itemObj?.month || 0);
  const year = Number(body.year || itemObj?.year || 0);

  const existing = userId && month && year
    ? await findExistingPayrollRow(ctx, userId, month, year, payrollId || undefined)
    : payrollId
    ? await findExistingPayrollRow(ctx, "", 0, 0, payrollId)
    : null;

  const baseItem = existing?.action || itemObj;
  if (!baseItem) {
    return errorResponse("Không tìm thấy bản ghi bảng lương.", 404);
  }

  const targetOwnerId = String(baseItem.userId || userId);
  const nowIso = new Date().toISOString();

  if (mode === "resolve") {
    if (!ctx.hasPerm("MANAGE_PAYROLL") && !ctx.isDirectorOrLevel1) {
      return errorResponse("Chỉ Quản lý bảng lương / Giám đốc mới được xử lý khiếu nại lương.", 403);
    }

    const updatedPayrollData =
      body.updatedPayrollData && typeof body.updatedPayrollData === "object"
        ? (body.updatedPayrollData as Record<string, unknown>)
        : {};

    const updatedItem: Record<string, unknown> = {
      ...baseItem,
      ...updatedPayrollData,
      signatureStatus: "pending",
      adminResolutionNote: String(body.adminResolutionNote || ""),
      disputeResolvedAt: nowIso,
      updatedAt: nowIso,
      updatedBy: String(body.approvedBy || ctx.actor.name),
    };

    const saved = await upsertPayrollRow(ctx, existing?.id || null, updatedItem);
    return jsonResponse({ data: saved }, 200);
  }

  // Nhân sự gửi khiếu nại bảng lương
  if (
    targetOwnerId !== ctx.actor.id &&
    !ctx.hasPerm("MANAGE_PAYROLL") &&
    !ctx.isDirectorOrLevel1
  ) {
    return errorResponse("Bạn chỉ được phép gửi khiếu nại cho bảng lương của chính mình.", 403);
  }

  const disputeNote = String(body.disputeNote || "").trim();
  if (!disputeNote) {
    return errorResponse("Vui lòng nhập nội dung thắc mắc / khiếu nại bảng lương.", 400);
  }

  const updatedItem: Record<string, unknown> = {
    ...baseItem,
    signatureStatus: "disputed",
    disputeNote,
    disputedAt: nowIso,
    updatedAt: nowIso,
    updatedBy: String(body.userName || ctx.actor.name),
  };

  const saved = await upsertPayrollRow(ctx, existing?.id || null, updatedItem);
  return jsonResponse({ data: saved }, 200);
}

serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    const subPath = getSubPath(req.url);
    const ctx = await requireAuthContext(req, { requiredModule: "hr" });
    const body = req.method === "GET" ? {} : await readJsonBody(req);

    if (req.method === "GET" && (subPath === "/" || subPath === "/health")) {
      return jsonResponse({
        ok: true,
        service: "hr-payroll-service",
        companyId: ctx.companyId,
        actorId: ctx.actor.id,
      });
    }

    if (req.method === "POST" && subPath === "/attendance/check-in") {
      return await handleAttendanceCheckIn(ctx, body);
    }

    if (req.method === "POST" && subPath === "/leave/review") {
      return await handleLeaveOrAdjustmentReview(ctx, "LEAVE", body);
    }

    if (req.method === "POST" && subPath === "/adjustment/review") {
      return await handleLeaveOrAdjustmentReview(ctx, "ADJUSTMENT", body);
    }

    if (req.method === "POST" && subPath === "/payroll/save") {
      return await handlePayrollSave(ctx, body);
    }

    if (req.method === "POST" && subPath === "/payroll/sign") {
      return await handlePayrollSign(ctx, body);
    }

    if (req.method === "POST" && subPath === "/payroll/dispute") {
      return await handlePayrollDispute(ctx, body);
    }

    return errorResponse(
      `Endpoint không tồn tại trên hr-payroll-service: ${req.method} ${subPath}`,
      404
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status);
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[hr-payroll-service] Unhandled error:", err);
    return errorResponse(msg || "Lỗi nội bộ hr-payroll-service", 500);
  }
});
