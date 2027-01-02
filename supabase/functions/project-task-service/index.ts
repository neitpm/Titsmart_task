import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { errorResponse, handleCors, jsonResponse } from "../_shared/http.ts";
import { AuthContext, HttpError, requireAuthContext } from "../_shared/authContext.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TASK_DB_COLUMNS = new Set([
  "id",
  "stt",
  "code",
  "name",
  "project_code",
  "project_name",
  "volume",
  "unit",
  "progress",
  "status",
  "purchase_status",
  "constr_status",
  "issue",
  "issue_status",
  "is_done",
  "parent_id",
  "notes",
  "assigner_id",
  "assigned_engineer_id",
  "assigned_engineer_name",
  "reviewer_id",
  "due_date",
  "priority",
  "is_section_header",
  "section_name",
  "created_at",
  "updated_by",
  "updated_at",
  "completed_at",
  "completed_volume",
  "extra_volume",
  "company_id",
]);

function getSubPath(reqUrl: string): string {
  const rawPath = new URL(reqUrl).pathname;
  const marker = "/project-task-service";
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

function toSnakeCaseKey(str: string): string {
  return str.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function toSnakeCaseObj(obj: Record<string, unknown>): Record<string, unknown> {
  const res: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    res[toSnakeCaseKey(key)] = val;
  }
  return res;
}

async function requireAnyModule(ctx: AuthContext, moduleCodes: string[]): Promise<void> {
  for (const code of moduleCodes) {
    const { data, error } = await ctx.adminClient.rpc("company_has_module", {
      p_company_id: ctx.companyId,
      p_module_code: code,
    });
    if (!error && data === true) return;
  }
  throw new HttpError(
    `Doanh nghiệp chưa được cấp hoặc đã hết hạn module '${moduleCodes.join("' / '")}'.`,
    403
  );
}

function requireAnyPerm(ctx: AuthContext, perms: string[], msg?: string): void {
  const allowed = perms.some((p) => ctx.hasPerm(p));
  if (!allowed) {
    throw new HttpError(msg || "Bạn không có quyền thực hiện thao tác này.", 403);
  }
}

function encodeProjectMetadata(
  notes: unknown,
  memberIds?: unknown[],
  category?: unknown,
  priority?: unknown,
  latitude?: number,
  longitude?: number,
  radiusMeters?: number
): string {
  const raw = String(notes || "");
  const existingPrio = (raw.match(/\[PRIORITY:([^\]]*)\]/i) || [])[1];
  const finalPrio = priority !== undefined ? String(priority ?? "") : existingPrio;

  const existingCat = (raw.match(/\[CATEGORY:([^\]]*)\]/i) || [])[1];
  const finalCat = category !== undefined ? String(category ?? "") : existingCat;

  const existingMems = (raw.match(/\[MEMBERS:([^\]]+)\]/i) || [])[1];
  const finalMems =
    memberIds !== undefined
      ? memberIds.map((m) => String(m || "").trim()).filter(Boolean)
      : existingMems
      ? existingMems.split(",").map((m) => m.trim()).filter(Boolean)
      : [];

  const existingGeo = (raw.match(/\[GEO:([^\]]+)\]/i) || [])[1];
  let finalGeo = existingGeo;
  if (
    latitude !== undefined &&
    longitude !== undefined &&
    !Number.isNaN(latitude) &&
    !Number.isNaN(longitude)
  ) {
    finalGeo = `${latitude},${longitude},${radiusMeters && !Number.isNaN(radiusMeters) ? radiusMeters : 500}`;
  }

  const cleanNotes = raw
    .replace(/\[MEMBERS:[^\]]+\]/gi, "")
    .replace(/\[CATEGORY:[^\]]*\]/gi, "")
    .replace(/\[PRIORITY:[^\]]*\]/gi, "")
    .replace(/\[GEO:[^\]]+\]/gi, "")
    .trim();

  const tags: string[] = [];
  if (finalPrio && finalPrio.trim()) tags.push(`[PRIORITY:${finalPrio.trim()}]`);
  if (finalCat && finalCat.trim()) tags.push(`[CATEGORY:${finalCat.trim()}]`);
  if (finalMems.length > 0) tags.push(`[MEMBERS:${finalMems.join(",")}]`);
  if (finalGeo && finalGeo.trim()) tags.push(`[GEO:${finalGeo.trim()}]`);

  if (tags.length === 0) return cleanNotes;
  const tagString = tags.join(" ");
  return cleanNotes ? `${cleanNotes} ${tagString}` : tagString;
}

const MAX_PROJECT_STATIONS = 100;

/**
 * Chuẩn hoá & kiểm tra mảng `stations` (điểm chấm công phụ) gửi kèm API Tạo / Sửa dự án.
 * Trả về undefined nếu client không gửi `stations`.
 */
function parseProjectStations(raw: unknown): Record<string, unknown>[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) throw new HttpError("Danh sách trạm chấm công không hợp lệ.", 400);
  if (raw.length > MAX_PROJECT_STATIONS) {
    throw new HttpError(`Mỗi dự án tối đa ${MAX_PROJECT_STATIONS} trạm chấm công.`, 400);
  }

  const toCoord = (v: unknown): number =>
    v === null || v === undefined || String(v).trim() === "" ? NaN : Number(v);

  return raw.map((item, idx) => {
    const st = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const name = String(st.name || "").trim();
    if (!name) throw new HttpError(`Trạm thứ ${idx + 1} chưa có tên.`, 400);

    const id = String(st.id || "").trim();
    if (id && !UUID_RE.test(id)) throw new HttpError(`ID của trạm "${name}" không hợp lệ.`, 400);

    const lat = toCoord(st.lat);
    const lng = toCoord(st.lng);
    if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) {
      throw new HttpError(`Trạm "${name}" chưa có tọa độ GPS hợp lệ.`, 400);
    }

    const radius = Math.round(Number(st.radiusM ?? 200));
    if (!(radius > 0)) throw new HttpError(`Bán kính của trạm "${name}" phải lớn hơn 0.`, 400);

    return {
      id: id || undefined,
      name,
      address: String(st.address || "").trim() || null,
      lat,
      lng,
      radius_m: radius,
      note: String(st.note || "").trim() || null,
      is_active: st.isActive !== false,
    };
  });
}

/**
 * Thêm mới / cập nhật trạm của dự án. Trạm không có trong mảng được giữ nguyên;
 * ngừng dùng trạm bằng isActive = false (không xoá cứng để bảo toàn lịch sử chấm công).
 */
async function saveProjectStations(
  ctx: AuthContext,
  projectId: string,
  stations: Record<string, unknown>[]
): Promise<void> {
  if (stations.length === 0) return;

  const ids = stations.map((s) => s.id).filter(Boolean) as string[];
  if (ids.length > 0) {
    const { data: owned, error } = await ctx.adminClient
      .from("project_stations")
      .select("id")
      .eq("project_id", projectId)
      .eq("company_id", ctx.companyId)
      .in("id", ids);
    if (error) throw new HttpError(`Lỗi đọc trạm chấm công: ${error.message}`, 400);
    if ((owned || []).length !== new Set(ids).size) {
      throw new HttpError("Có trạm không thuộc dự án này.", 400);
    }
  }

  const nowIso = new Date().toISOString();
  const { error } = await ctx.adminClient.from("project_stations").upsert(
    stations.map((s) => ({
      ...s,
      id: s.id || crypto.randomUUID(),
      project_id: projectId,
      company_id: ctx.companyId,
      updated_at: nowIso,
    })),
    { onConflict: "id" }
  );
  if (error) throw new HttpError(`Lỗi lưu trạm chấm công: ${error.message}`, 400);
}

function extractStorageUrlsFromRaw(raw: unknown): string[] {
  if (!raw) return [];
  const str = typeof raw === "string" ? raw : JSON.stringify(raw);
  const regex = /https?:\/\/[^\s"'\\]+titsmart-images\/[^\s"'\\]+/g;
  const matches = str.match(regex);
  if (!matches) return [];
  const results: string[] = [];
  for (const m of matches) {
    const clean = m.replace(/[",)\]]+$/, "");
    if (!results.includes(clean)) results.push(clean);
  }
  return results;
}

function extractStoragePath(url: string): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return null;

  const bucketMarker = "titsmart-images/";
  const idx = trimmed.indexOf(bucketMarker);
  let path = "";
  if (idx !== -1) {
    path = trimmed.substring(idx + bucketMarker.length);
  } else if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://") && trimmed.includes("/")) {
    path = trimmed;
  } else {
    return null;
  }
  path = path.split("?")[0].split("#")[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // ignore decode error
  }
  return path.trim() || null;
}

async function purgeStorageUrls(
  adminClient: AuthContext["adminClient"],
  urls: string[]
): Promise<number> {
  const paths: string[] = [];
  for (const u of urls) {
    const p = extractStoragePath(u);
    if (p && !paths.includes(p)) paths.push(p);
  }
  if (paths.length === 0) return 0;

  let removed = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100);
    const { error } = await adminClient.storage.from("titsmart-images").remove(chunk);
    if (!error) removed += chunk.length;
  }
  return removed;
}

function encodeTaskNotesTags(
  data: Record<string, unknown>,
  baseNotes: unknown,
  isUpdate: boolean
): string {
  let notes = String(baseNotes ?? "");

  if (data.assignedEngineerName !== undefined || data.assignedEngineerId !== undefined) {
    notes = notes.replace(/\[ASSIGNED_USERS:[^\]]*\]/g, "").trim();
    const engNameStr = String(data.assignedEngineerName || "");
    if (engNameStr.includes("|")) {
      const parts = engNameStr.split("|");
      const names = parts[0] || "";
      const ids = parts[1] || String(data.assignedEngineerId || "");
      if (ids || names) {
        notes = (notes ? `${notes}\n` : "") + `[ASSIGNED_USERS:${ids}:::${names}]`;
      }
    } else if (data.assignedEngineerId && engNameStr) {
      notes =
        (notes ? `${notes}\n` : "") +
        `[ASSIGNED_USERS:${String(data.assignedEngineerId)}:::${engNameStr}]`;
    }
  }

  if (Array.isArray(data.followerIds)) {
    const fIds = data.followerIds.map((x) => String(x || "").trim()).filter(Boolean);
    const fNames = Array.isArray(data.followerNames)
      ? data.followerNames.map((x) => String(x || "").trim())
      : [];
    notes = notes.replace(/\[FOLLOWERS:[^\]]*\]/g, "").trim();
    if (fIds.length > 0) {
      notes = (notes ? `${notes}\n` : "") + `[FOLLOWERS:${fIds.join(",")}:::${fNames.join(",")}]`;
    }
  }

  if (data.assignerId !== undefined || data.assignerName !== undefined) {
    const aId = String(data.assignerId || "");
    const aName = String(data.assignerName || "");
    notes = notes.replace(/\[ASSIGNER:[^\]]*\]/g, "").trim();
    if (aId || aName) {
      notes = (notes ? `${notes}\n` : "") + `[ASSIGNER:${aId}:::${aName}]`;
    }
  }

  if (data.startDate !== undefined) {
    notes = notes.replace(/\[START_DATE:[^\]]*\]/g, "").trim();
    if (data.startDate) {
      notes = (notes ? `${notes}\n` : "") + `[START_DATE:${String(data.startDate).slice(0, 10)}]`;
    }
  }

  if (data.dueDate !== undefined) {
    notes = notes.replace(/\[DUE_DATE:[^\]]*\]/g, "").trim();
    if (data.dueDate) {
      notes = (notes ? `${notes}\n` : "") + `[DUE_DATE:${String(data.dueDate).slice(0, 10)}]`;
    }
  } else if (!isUpdate && data.due_date) {
    if (!notes.includes("[DUE_DATE:")) {
      notes = (notes ? `${notes}\n` : "") + `[DUE_DATE:${String(data.due_date).slice(0, 10)}]`;
    }
  }

  return notes;
}

function sanitizeTaskPayload(
  data: Record<string, unknown>,
  companyId: string,
  baseNotes?: string,
  isUpdate = false
): Record<string, unknown> {
  const payload = toSnakeCaseObj(data);
  payload.company_id = companyId;

  if (payload.parent_id === "") payload.parent_id = null;
  if (payload.assigned_engineer_id === "") payload.assigned_engineer_id = null;
  if (payload.assigner_id === "") payload.assigner_id = null;
  if (payload.reviewer_id === "") payload.reviewer_id = null;
  if (payload.progress !== undefined && Number(payload.progress) > 1 && Number(payload.progress) <= 100) {
    // Keep convention: progress stored as 0..1 unless caller intentionally passed 0..1
    payload.progress = Number(payload.progress) / 100;
  }

  const shouldEncodeNotes =
    data.notes !== undefined ||
    data.assignedEngineerName !== undefined ||
    data.assignedEngineerId !== undefined ||
    Array.isArray(data.followerIds) ||
    data.assignerId !== undefined ||
    data.assignerName !== undefined ||
    data.startDate !== undefined ||
    data.dueDate !== undefined;

  if (shouldEncodeNotes) {
    payload.notes = encodeTaskNotesTags(
      data,
      payload.notes !== undefined ? payload.notes : baseNotes,
      isUpdate
    );
  }

  for (const key of Object.keys(payload)) {
    if (!TASK_DB_COLUMNS.has(key)) {
      delete payload[key];
    }
  }
  return payload;
}

function extractTaskAssigneeIds(task: Record<string, unknown>): string[] {
  const ids = new Set<string>();
  if (task.assigned_engineer_id) {
    ids.add(String(task.assigned_engineer_id).trim());
  }
  const nameRaw = String(task.assigned_engineer_name || "");
  if (nameRaw.includes("|")) {
    const parts = nameRaw.split("|")[1] || "";
    parts.split(",").forEach((s) => {
      const t = s.trim();
      if (t) ids.add(t);
    });
  }
  const notesRaw = String(task.notes || "");
  const m = notesRaw.match(/\[ASSIGNED_USERS:([^\]]+)\]/i);
  if (m && m[1]) {
    const idPart = m[1].split(":::")[0] || "";
    idPart.split(",").forEach((s) => {
      const t = s.trim();
      if (t) ids.add(t);
    });
  }
  return Array.from(ids).filter(Boolean);
}

async function ensureCompanyPlaceholderProject(
  adminClient: AuthContext["adminClient"],
  companyId: string,
  projCode: string
): Promise<void> {
  if (!projCode) return;
  const { data: existing } = await adminClient
    .from("projects")
    .select("id")
    .eq("code", projCode)
    .eq("company_id", companyId)
    .maybeSingle();
  if (existing) return;

  await adminClient.from("projects").insert({
    code: projCode,
    name: projCode === "COMPANY" ? "Nội bộ Công ty / Văn phòng" : projCode,
    status: "active",
    location: "Văn phòng Công ty",
    client: "Nội bộ",
    company_id: companyId,
  });
}

async function resilientTaskWrite(
  adminClient: AuthContext["adminClient"],
  mode: "insert" | "update",
  payload: Record<string, unknown>,
  companyId: string,
  taskId?: string
): Promise<Record<string, unknown>> {
  const attemptPayload = { ...payload };
  let lastError: { message?: string; code?: string } | null = null;

  for (let attempt = 0; attempt < 7; attempt++) {
    const query =
      mode === "insert"
        ? adminClient.from("tasks").insert(attemptPayload).select().maybeSingle()
        : adminClient
            .from("tasks")
            .update(attemptPayload)
            .eq("id", taskId!)
            .or(`company_id.eq.${companyId},company_id.is.null`)
            .select()
            .maybeSingle();

    const { data, error } = await query;
    if (!error && data) {
      return data as Record<string, unknown>;
    }
    if (!error && !data && mode === "update") {
      throw new HttpError("Không tìm thấy công việc hoặc dữ liệu không thuộc công ty hiện tại.", 404);
    }
    lastError = error;
    const msg = String(error?.message || "");
    if (
      error?.code === "23503" ||
      msg.includes("foreign key constraint") ||
      msg.includes("tasks_project_code_fkey")
    ) {
      const projCode = String(attemptPayload.project_code || "COMPANY");
      try {
        await ensureCompanyPlaceholderProject(adminClient, companyId, projCode);
        continue;
      } catch {
        // fallthrough
      }
    }

    const colMatch = msg.match(/Could not find the '([^']+)' column/i);
    if (colMatch && colMatch[1] && colMatch[1] in attemptPayload) {
      delete attemptPayload[colMatch[1]];
      continue;
    }

    if (
      (error?.code === "PGRST204" || String(error?.code || "").includes("400") || msg.includes("column")) &&
      attempt === 0
    ) {
      delete attemptPayload.is_section_header;
      delete attemptPayload.section_name;
      delete attemptPayload.project_name;
      delete attemptPayload.assigned_engineer_name;
      delete attemptPayload.assigner_name;
      delete attemptPayload.reviewer_name;
      delete attemptPayload.updated_by;
      delete attemptPayload.updated_at;
      delete attemptPayload.completed_at;
      delete attemptPayload.completed_volume;
      delete attemptPayload.extra_volume;
      continue;
    }
    break;
  }

  throw new HttpError(lastError?.message || "Không thể ghi dữ liệu công việc.", 400);
}

async function createAndDispatchTaskNotification(
  ctx: AuthContext,
  opts: {
    title: string;
    message: string;
    type: string;
    icon: string;
    link?: string;
    targetIdentifiers: string[];
  }
): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const metaSuffix = opts.link || ctx.actor.id || ctx.actor.name
      ? `\u200B[[META:${encodeURIComponent(
          JSON.stringify({
            l: opts.link || "",
            s: ctx.actor.id,
            n: ctx.actor.name,
          })
        )}]]`
      : "";

    await ctx.adminClient.from("notifications").insert({
      title: opts.title,
      message: `${opts.message}${metaSuffix}`,
      type: opts.type,
      icon: opts.icon,
      read: false,
      timestamp: nowIso,
      company_id: ctx.companyId,
    });

    if (opts.targetIdentifiers.length > 0) {
      const { data: logs } = await ctx.adminClient
        .from("activity_logs")
        .select("user, action, project, company_id")
        .eq("icon", "DEVICE_PUSH_TOKEN")
        .eq("company_id", ctx.companyId);

      const expoTokens: string[] = [];
      for (const rec of logs || []) {
        try {
          const parsed = typeof rec.action === "string" ? JSON.parse(rec.action) : rec.action;
          const token = String(parsed?.token || rec.project || "");
          const matched =
            opts.targetIdentifiers.includes(String(rec.user || "")) ||
            opts.targetIdentifiers.includes(String(parsed?.username || "")) ||
            opts.targetIdentifiers.includes(String(parsed?.user_id || ""));
          if (
            matched &&
            (token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken[")) &&
            !expoTokens.includes(token)
          ) {
            expoTokens.push(token);
          }
        } catch {
          // ignore
        }
      }

      if (expoTokens.length > 0) {
        await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            expoTokens.map((to) => ({
              to,
              sound: "default",
              title: opts.title,
              body: opts.message,
              data: { link: opts.link || "" },
              channelId: "titsmart_tasks",
              priority: "high",
            }))
          ),
        }).catch(() => {});
      }
    }
  } catch {
    // non-fatal notification failure
  }
}

serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    const subPath = getSubPath(req.url);
    const method = req.method.toUpperCase();

    const ctx = await requireAuthContext(req, { allowSystemAdmin: true });

    // =========================================================================
    // 1. QUẢN LÝ DỰ ÁN (/projects, /projects/:id)
    // =========================================================================
    if (subPath === "/projects" && method === "POST") {
      await requireAnyModule(ctx, ["projects"]);
      requireAnyPerm(ctx, ["CREATE_PROJECTS"], "Bạn không có quyền tạo dự án mới (CREATE_PROJECTS).");

      const body = await readJsonBody(req);
      const code = String(body.code || "").trim();
      const name = String(body.name || "").trim();
      if (!code || !name) {
        return errorResponse("Mã dự án và Tên dự án không được để trống.", 400);
      }
      const stations = parseProjectStations(body.stations);

      const { data: dupProj } = await ctx.adminClient
        .from("projects")
        .select("id, code")
        .eq("company_id", ctx.companyId)
        .ilike("code", code)
        .limit(1);
      if (dupProj && dupProj.length > 0) {
        return errorResponse(`Mã dự án '${code}' đã tồn tại trong doanh nghiệp.`, 409);
      }

      const memberIds = Array.isArray(body.members)
        ? body.members
        : Array.isArray(body.memberIds)
        ? body.memberIds
        : [];
      const category = body.category || "";
      const priority = body.priority || "normal";
      const latitude =
        body.latitude !== undefined && !Number.isNaN(Number(body.latitude))
          ? Number(body.latitude)
          : undefined;
      const longitude =
        body.longitude !== undefined && !Number.isNaN(Number(body.longitude))
          ? Number(body.longitude)
          : undefined;
      const radiusMeters =
        body.radiusMeters !== undefined && !Number.isNaN(Number(body.radiusMeters))
          ? Number(body.radiusMeters)
          : 500;

      const payload = toSnakeCaseObj(body);
      payload.company_id = ctx.companyId;
      delete payload.members;
      delete payload.member_ids;
      delete payload.category;
      delete payload.priority;
      delete payload.latitude;
      delete payload.longitude;
      delete payload.radius_meters;
      delete payload.selected_engineer_ids;
      delete payload.stations;
      payload.notes = encodeProjectMetadata(
        payload.notes,
        memberIds,
        category,
        priority,
        latitude,
        longitude,
        radiusMeters
      );

      if (!payload.manager_id || typeof payload.manager_id !== "string" || payload.manager_id.length < 36) {
        payload.manager_id = null;
      }

      const attemptPayload = { ...payload };
      let created: Record<string, unknown> | null = null;
      let lastErr: { message?: string } | null = null;

      for (let attempt = 0; attempt < 5; attempt++) {
        const { data, error } = await ctx.adminClient
          .from("projects")
          .insert(attemptPayload)
          .select()
          .single();
        if (!error && data) {
          created = data as Record<string, unknown>;
          break;
        }
        lastErr = error;
        const msg = String(error?.message || "");
        const colMatch = msg.match(/Could not find the '([^']+)' column/i);
        if (colMatch && colMatch[1] && colMatch[1] in attemptPayload) {
          delete attemptPayload[colMatch[1]];
          continue;
        }
        if (
          error?.code === "PGRST204" ||
          String(error?.code || "").includes("400") ||
          msg.includes("column")
        ) {
          delete attemptPayload.updated_by;
          delete attemptPayload.updated_at;
          delete attemptPayload.diagram_url;
          continue;
        }
        break;
      }

      if (!created) {
        return errorResponse(lastErr?.message || "Không thể tạo dự án.", 400);
      }

      if (stations) {
        try {
          await saveProjectStations(ctx, String(created.id), stations);
        } catch (stationErr) {
          // Gỡ dự án vừa tạo để người dùng sửa và gửi lại được (không bị báo trùng mã)
          await ctx.adminClient
            .from("projects")
            .delete()
            .eq("id", String(created.id))
            .eq("company_id", ctx.companyId);
          throw stationErr;
        }
      }

      return jsonResponse({ project: created }, 201);
    }

    const projMatch = subPath.match(/^\/projects\/([^/]+)$/);
    if (projMatch && method === "PATCH") {
      const targetKey = decodeURIComponent(projMatch[1]);
      await requireAnyModule(ctx, ["projects"]);

      const body = await readJsonBody(req);
      const bodyKeys = Object.keys(body).filter((k) => body[k] !== undefined);
      const isDiagramOnly =
        bodyKeys.length > 0 &&
        bodyKeys.every((k) => ["diagramUrl", "diagram_url", "updatedBy", "updatedAt"].includes(k));
      const isGpsOnly =
        bodyKeys.length > 0 &&
        bodyKeys.every((k) =>
          ["latitude", "longitude", "radiusMeters", "radius_meters", "updatedBy", "updatedAt"].includes(k)
        );
      const isMembersOnly =
        bodyKeys.length > 0 &&
        bodyKeys.every((k) =>
          ["members", "memberIds", "member_ids", "selectedEngineerIds", "updatedBy", "updatedAt"].includes(k)
        );
      const isContractOnly =
        bodyKeys.length > 0 &&
        bodyKeys.every((k) => ["contractValue", "contract_value", "updatedBy", "updatedAt"].includes(k));

      if (isDiagramOnly) {
        requireAnyPerm(ctx, ["EDIT_PROJECTS", "MANAGE_PROJECT_DIAGRAM"]);
      } else if (isGpsOnly) {
        requireAnyPerm(ctx, ["EDIT_PROJECTS", "MANAGE_ATTENDANCE"]);
      } else if (isMembersOnly) {
        requireAnyPerm(ctx, ["EDIT_PROJECTS", "MANAGE_USERS", "EDIT_USERS"]);
      } else if (isContractOnly) {
        requireAnyPerm(ctx, ["EDIT_PROJECTS", "EDIT_PRICES", "VIEW_FINANCE"]);
      } else {
        requireAnyPerm(ctx, ["EDIT_PROJECTS"], "Bạn không có quyền chỉnh sửa dự án (EDIT_PROJECTS).");
      }

      const projLookup = UUID_RE.test(targetKey)
        ? ctx.adminClient.from("projects").select("*").eq("id", targetKey).maybeSingle()
        : ctx.adminClient
            .from("projects")
            .select("*")
            .eq("company_id", ctx.companyId)
            .eq("code", targetKey)
            .maybeSingle();

      const { data: existingProj } = await projLookup;
      if (!existingProj) {
        return errorResponse("Không tìm thấy dự án.", 404);
      }
      if (existingProj.company_id && String(existingProj.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép thao tác dự án của doanh nghiệp khác.", 403);
      }

      if (body.code && String(body.code).trim().toLowerCase() !== String(existingProj.code || "").trim().toLowerCase()) {
        const { data: dup } = await ctx.adminClient
          .from("projects")
          .select("id")
          .eq("company_id", ctx.companyId)
          .ilike("code", String(body.code).trim())
          .neq("id", existingProj.id)
          .limit(1);
        if (dup && dup.length > 0) {
          return errorResponse(`Mã dự án '${String(body.code).trim()}' đã tồn tại.`, 409);
        }
      }

      const stations = parseProjectStations(body.stations);
      if (stations) await saveProjectStations(ctx, String(existingProj.id), stations);

      const memberIds = Array.isArray(body.members)
        ? body.members
        : Array.isArray(body.memberIds)
        ? body.memberIds
        : Array.isArray(body.selectedEngineerIds)
        ? body.selectedEngineerIds
        : undefined;
      const category = body.category !== undefined ? body.category : undefined;
      const priority = body.priority !== undefined ? body.priority : undefined;
      const latitude =
        body.latitude !== undefined && !Number.isNaN(Number(body.latitude))
          ? Number(body.latitude)
          : undefined;
      const longitude =
        body.longitude !== undefined && !Number.isNaN(Number(body.longitude))
          ? Number(body.longitude)
          : undefined;
      const radiusMeters =
        body.radiusMeters !== undefined && !Number.isNaN(Number(body.radiusMeters))
          ? Number(body.radiusMeters)
          : undefined;

      const payload = toSnakeCaseObj(body);
      payload.company_id = ctx.companyId;
      delete payload.id;
      delete payload.members;
      delete payload.member_ids;
      delete payload.selected_engineer_ids;
      delete payload.stations;
      delete payload.category;
      delete payload.priority;
      delete payload.latitude;
      delete payload.longitude;
      delete payload.radius_meters;

      const hasMeta =
        memberIds !== undefined ||
        category !== undefined ||
        priority !== undefined ||
        latitude !== undefined ||
        longitude !== undefined ||
        radiusMeters !== undefined;

      if (hasMeta || body.notes !== undefined) {
        const existingRaw = String(existingProj.notes || "");
        const incomingNotes = payload.notes !== undefined ? String(payload.notes) : undefined;
        let baseNotes = existingRaw;
        if (incomingNotes !== undefined) {
          const hasTag = /\[(PRIORITY|CATEGORY|MEMBERS|GEO):/i.test(incomingNotes);
          if (hasTag) {
            baseNotes = incomingNotes;
          } else {
            const existingTags = existingRaw.match(/\[(PRIORITY|CATEGORY|MEMBERS|GEO):[^\]]*\]/gi) || [];
            const cleanIncoming = incomingNotes
              .replace(/\[MEMBERS:[^\]]+\]/gi, "")
              .replace(/\[CATEGORY:[^\]]*\]/gi, "")
              .replace(/\[PRIORITY:[^\]]*\]/gi, "")
              .replace(/\[GEO:[^\]]+\]/gi, "")
              .trim();
            baseNotes =
              existingTags.length > 0
                ? cleanIncoming
                  ? `${cleanIncoming} ${existingTags.join(" ")}`
                  : existingTags.join(" ")
                : cleanIncoming;
          }
        }
        payload.notes = encodeProjectMetadata(
          baseNotes,
          memberIds,
          category,
          priority,
          latitude,
          longitude,
          radiusMeters
        );
      }

      if ("managerId" in body || "manager_id" in body) {
        if (!payload.manager_id || typeof payload.manager_id !== "string" || payload.manager_id.length < 36) {
          payload.manager_id = null;
        }
      } else {
        delete payload.manager_id;
      }

      const attemptPayload = { ...payload };
      let updated: Record<string, unknown> | null = null;
      let lastErr: { message?: string } | null = null;

      for (let attempt = 0; attempt < 5; attempt++) {
        const { data, error } = await ctx.adminClient
          .from("projects")
          .update(attemptPayload)
          .eq("id", existingProj.id)
          .eq("company_id", ctx.companyId)
          .select()
          .single();
        if (!error && data) {
          updated = data as Record<string, unknown>;
          break;
        }
        lastErr = error;
        const msg = String(error?.message || "");
        const colMatch = msg.match(/Could not find the '([^']+)' column/i);
        if (colMatch && colMatch[1] && colMatch[1] in attemptPayload) {
          delete attemptPayload[colMatch[1]];
          continue;
        }
        if (
          error?.code === "PGRST204" ||
          String(error?.code || "").includes("400") ||
          msg.includes("column")
        ) {
          delete attemptPayload.updated_by;
          delete attemptPayload.updated_at;
          delete attemptPayload.diagram_url;
          continue;
        }
        break;
      }

      if (!updated) {
        return errorResponse(lastErr?.message || "Không thể cập nhật dự án.", 400);
      }

      return jsonResponse({ project: updated }, 200);
    }

    if (projMatch && method === "DELETE") {
      const targetKey = decodeURIComponent(projMatch[1]);
      await requireAnyModule(ctx, ["projects"]);
      requireAnyPerm(ctx, ["DELETE_PROJECTS"], "Bạn không có quyền xóa dự án (DELETE_PROJECTS).");

      const urlObj = new URL(req.url);
      let targetId = targetKey;
      let targetCode = String(urlObj.searchParams.get("projectCode") || "").trim();
      let targetName = String(urlObj.searchParams.get("projectName") || "").trim();

      if (UUID_RE.test(targetKey)) {
        const { data: p } = await ctx.adminClient
          .from("projects")
          .select("id, code, name, company_id")
          .eq("id", targetKey)
          .maybeSingle();
        if (p) {
          if (p.company_id && String(p.company_id) !== ctx.companyId) {
            return errorResponse("Không được phép xóa dự án của doanh nghiệp khác.", 403);
          }
          targetCode = targetCode || String(p.code || "");
          targetName = targetName || String(p.name || "");
        }
      } else if (targetKey.startsWith("derived-")) {
        targetCode = targetCode || targetKey.replace(/^derived-/, "");
      } else if (!targetCode) {
        targetCode = targetKey;
      }

      if (targetCode.toUpperCase() === "COMPANY" || targetKey.toUpperCase() === "COMPANY") {
        return errorResponse("Tuyệt đối không được xóa kho tổng COMPANY.", 400);
      }

      const codes = Array.from(new Set([targetCode, targetId].filter(Boolean)));
      const fileUrls: string[] = [];

      for (const code of codes) {
        const [expRes, flRes, dtRes, taskRes] = await Promise.allSettled([
          ctx.adminClient
            .from("expenses")
            .select("invoice_url")
            .eq("company_id", ctx.companyId)
            .eq("project_code", code),
          ctx.adminClient
            .from("field_logs")
            .select("photos")
            .eq("company_id", ctx.companyId)
            .eq("project_code", code),
          ctx.adminClient
            .from("document_tracks")
            .select("file_urls")
            .eq("company_id", ctx.companyId)
            .eq("project_code", code),
          ctx.adminClient
            .from("tasks")
            .select("notes")
            .eq("company_id", ctx.companyId)
            .eq("project_code", code),
        ]);
        if (expRes.status === "fulfilled" && expRes.value.data) {
          fileUrls.push(...extractStorageUrlsFromRaw(expRes.value.data));
        }
        if (flRes.status === "fulfilled" && flRes.value.data) {
          fileUrls.push(...extractStorageUrlsFromRaw(flRes.value.data));
        }
        if (dtRes.status === "fulfilled" && dtRes.value.data) {
          fileUrls.push(...extractStorageUrlsFromRaw(dtRes.value.data));
        }
        if (taskRes.status === "fulfilled" && taskRes.value.data) {
          fileUrls.push(...extractStorageUrlsFromRaw(taskRes.value.data));
        }
      }

      const purgedFilesCount = await purgeStorageUrls(ctx.adminClient, fileUrls);

      const deleteOps: PromiseLike<unknown>[] = [];
      for (const code of codes) {
        deleteOps.push(
          ctx.adminClient.from("tasks").delete().eq("company_id", ctx.companyId).eq("project_code", code)
        );
        if (code.toUpperCase() !== "COMPANY") {
          deleteOps.push(
            ctx.adminClient.from("materials").delete().eq("company_id", ctx.companyId).eq("project_code", code)
          );
        }
        deleteOps.push(
          ctx.adminClient.from("material_plans").delete().eq("company_id", ctx.companyId).eq("project_code", code),
          ctx.adminClient.from("purchasing_plans").delete().eq("company_id", ctx.companyId).eq("project_code", code),
          ctx.adminClient.from("expenses").delete().eq("company_id", ctx.companyId).eq("project_code", code),
          ctx.adminClient.from("labor_payrolls").delete().eq("company_id", ctx.companyId).eq("project_code", code),
          ctx.adminClient.from("field_logs").delete().eq("company_id", ctx.companyId).eq("project_code", code),
          ctx.adminClient.from("document_tracks").delete().eq("company_id", ctx.companyId).eq("project_code", code),
          ctx.adminClient.from("issues").delete().eq("company_id", ctx.companyId).eq("project_code", code)
        );
      }

      if (UUID_RE.test(targetId)) {
        deleteOps.push(
          ctx.adminClient.from("project_members").delete().eq("project_id", targetId),
          ctx.adminClient.from("activity_logs").delete().eq("company_id", ctx.companyId).eq("project_id", targetId)
        );
      }

      const sourceOrProjects = Array.from(new Set([...codes, targetName].filter(Boolean)));
      for (const sop of sourceOrProjects) {
        deleteOps.push(
          ctx.adminClient
            .from("inventory_transactions")
            .delete()
            .eq("company_id", ctx.companyId)
            .eq("source_or_project", sop)
        );
      }

      await Promise.allSettled(deleteOps);

      if (UUID_RE.test(targetId)) {
        await ctx.adminClient.from("projects").delete().eq("id", targetId).eq("company_id", ctx.companyId);
      }
      if (targetCode && targetCode.toUpperCase() !== "COMPANY") {
        await ctx.adminClient
          .from("projects")
          .delete()
          .eq("code", targetCode)
          .eq("company_id", ctx.companyId);
      }

      return jsonResponse({
        success: true,
        purgedFilesCount,
        deletedProjectCode: targetCode || targetId,
      });
    }

    // =========================================================================
    // 2. CÔNG VIỆC, IMPORT & NGHIỆM THU (/tasks/*)
    // =========================================================================
    if (subPath === "/tasks/import" && method === "POST") {
      await requireAnyModule(ctx, ["tasks", "projects"]);
      requireAnyPerm(ctx, ["IMPORT_TASKS", "EDIT_TASKS"], "Bạn không có quyền import công việc.");

      const body = await readJsonBody(req);
      const rawList = Array.isArray(body.tasks) ? (body.tasks as Record<string, unknown>[]) : [];
      if (rawList.length === 0) {
        return errorResponse("Danh sách công việc import trống.", 400);
      }

      const payloads = rawList.map((item) => sanitizeTaskPayload(item, ctx.companyId, undefined, false));

      const projectCodes = Array.from(
        new Set(payloads.map((p) => String(p.project_code || "").trim()).filter(Boolean))
      );
      if (projectCodes.includes("COMPANY")) {
        await ensureCompanyPlaceholderProject(ctx.adminClient, ctx.companyId, "COMPANY");
      }

      const { data: inserted, error } = await ctx.adminClient
        .from("tasks")
        .insert(payloads)
        .select();

      if (!error && inserted) {
        return jsonResponse({ tasks: inserted, count: inserted.length }, 201);
      }

      // Fallback strip optional columns cleanly
      const stripped = payloads.map((p) => {
        const clone = { ...p };
        delete clone.is_section_header;
        delete clone.section_name;
        delete clone.project_name;
        delete clone.assigned_engineer_name;
        delete clone.assigner_name;
        delete clone.reviewer_id;
        delete clone.assigner_id;
        delete clone.due_date;
        delete clone.priority;
        delete clone.created_at;
        delete clone.updated_by;
        delete clone.updated_at;
        delete clone.issue;
        delete clone.issue_status;
        return clone;
      });

      const { data: retryRes, error: retryErr } = await ctx.adminClient
        .from("tasks")
        .insert(stripped)
        .select();

      if (retryErr) {
        return errorResponse(retryErr.message || "Không thể import danh sách công việc.", 400);
      }
      return jsonResponse({ tasks: retryRes || [], count: (retryRes || []).length }, 201);
    }

    if (subPath === "/tasks" && method === "POST") {
      await requireAnyModule(ctx, ["tasks", "projects"]);
      requireAnyPerm(ctx, ["EDIT_TASKS", "ASSIGN_TASKS", "IMPORT_TASKS"]);

      const body = await readJsonBody(req);
      const taskData = (body.task && typeof body.task === "object" ? body.task : body) as Record<string, unknown>;
      if (!String(taskData.name || "").trim()) {
        return errorResponse("Tên công việc không được để trống.", 400);
      }

      const payload = sanitizeTaskPayload(taskData, ctx.companyId, undefined, false);
      const created = await resilientTaskWrite(ctx.adminClient, "insert", payload, ctx.companyId);
      return jsonResponse({ task: created }, 201);
    }

    const taskAssignMatch = subPath.match(/^\/tasks\/([^/]+)\/assign$/);
    if (taskAssignMatch && method === "POST") {
      const taskId = decodeURIComponent(taskAssignMatch[1]);
      await requireAnyModule(ctx, ["tasks", "projects"]);
      requireAnyPerm(ctx, ["ASSIGN_TASKS", "EDIT_TASKS"], "Bạn không có quyền giao việc (ASSIGN_TASKS).");

      const { data: existingTask } = await ctx.adminClient
        .from("tasks")
        .select("*")
        .eq("id", taskId)
        .maybeSingle();
      if (!existingTask) return errorResponse("Không tìm thấy công việc.", 404);
      if (existingTask.company_id && String(existingTask.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép thao tác công việc của doanh nghiệp khác.", 403);
      }

      const body = await readJsonBody(req);
      const updates =
        body.updates && typeof body.updates === "object"
          ? (body.updates as Record<string, unknown>)
          : body;

      const assignPayload = sanitizeTaskPayload(
        {
          ...updates,
          assignerId: updates.assignerId ?? ctx.actor.id,
          assignerName: updates.assignerName ?? ctx.actor.name,
          updatedBy: updates.updatedBy ?? ctx.actor.name,
          updatedAt: new Date().toISOString(),
        },
        ctx.companyId,
        String(existingTask.notes || ""),
        true
      );

      const updated = await resilientTaskWrite(
        ctx.adminClient,
        "update",
        assignPayload,
        ctx.companyId,
        taskId
      );

      if (body.sendNotification !== false) {
        const assigneeIds = extractTaskAssigneeIds(updated);
        if (assigneeIds.length > 0) {
          const notif = (body.notification && typeof body.notification === "object"
            ? body.notification
            : {}) as Record<string, unknown>;
          await createAndDispatchTaskNotification(ctx, {
            title: String(notif.title || "Bạn được giao công việc mới"),
            message: String(
              notif.message ||
                `${ctx.actor.name} đã giao công việc "${String(updated.name || "")}"${updated.project_name ? ` (${String(updated.project_name)})` : ""}.`
            ),
            type: String(notif.type || `task_assigned:::${assigneeIds.join(",")}:::Nhân sự`),
            icon: String(notif.icon || "assignment_ind"),
            link: String(notif.link || `/my-tasks?taskId=${encodeURIComponent(taskId)}`),
            targetIdentifiers: assigneeIds,
          });
        }
      }

      return jsonResponse({ task: updated }, 200);
    }

    const taskProgressMatch = subPath.match(/^\/tasks\/([^/]+)\/progress$/);
    if (taskProgressMatch && method === "POST") {
      const taskId = decodeURIComponent(taskProgressMatch[1]);
      await requireAnyModule(ctx, ["tasks", "projects"]);
      requireAnyPerm(
        ctx,
        ["UPDATE_TASK_PROGRESS", "EDIT_TASKS", "APPROVE_TASKS"],
        "Bạn không có quyền cập nhật tiến độ công việc (UPDATE_TASK_PROGRESS)."
      );

      const { data: existingTask } = await ctx.adminClient
        .from("tasks")
        .select("*")
        .eq("id", taskId)
        .maybeSingle();
      if (!existingTask) return errorResponse("Không tìm thấy công việc.", 404);
      if (existingTask.company_id && String(existingTask.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép thao tác công việc của doanh nghiệp khác.", 403);
      }

      const body = await readJsonBody(req);

      // Mode A: Volume daily progress report (matching submit_task_progress_report)
      if (body.reportedVolume !== undefined || body.p_reported_volume !== undefined) {
        const reportedVolume = Number(body.reportedVolume ?? body.p_reported_volume ?? 0);
        if (Number.isNaN(reportedVolume) || reportedVolume < 0) {
          return errorResponse("Khối lượng báo cáo không hợp lệ.", 400);
        }

        const markPendingAcceptance = body.markPendingAcceptance !== false;
        if (!markPendingAcceptance && !ctx.hasPerm("APPROVE_TASKS")) {
          return errorResponse(
            "Chỉ người có quyền APPROVE_TASKS mới được nghiệm thu hoàn thành công việc trực tiếp.",
            403
          );
        }

        const totalVolume = Math.max(Number(existingTask.volume || 0), 0);
        const rawProgress = Number(existingTask.progress || 0);
        const prevRatio = rawProgress > 1 ? rawProgress / 100 : rawProgress;
        const prevVolume =
          existingTask.completed_volume !== null && existingTask.completed_volume !== undefined
            ? Number(existingTask.completed_volume)
            : totalVolume > 0
            ? Number((prevRatio * totalVolume).toFixed(4))
            : 0;

        const newVolume = Math.max(0, prevVolume + reportedVolume);
        let ratio = prevRatio;
        let isOverVolume = false;
        let extraVolume = 0;

        if (totalVolume > 0) {
          ratio = Math.min(1, Number((newVolume / totalVolume).toFixed(4)));
          isOverVolume = newVolume > totalVolume;
          extraVolume = Math.max(0, newVolume - totalVolume);
        }

        const progressPercent = Number((ratio * 100).toFixed(2));
        let nextStatus = String(existingTask.status || "Chưa làm");
        let nextConstr = String(existingTask.constr_status || "Chưa làm");

        if (progressPercent >= 100) {
          nextStatus = markPendingAcceptance ? "Chờ nghiệm thu" : "Hoàn thành";
          nextConstr = markPendingAcceptance ? "Chờ nghiệm thu" : "Hoàn thành";
        } else if (newVolume > 0 || progressPercent > 0) {
          nextStatus = "Đang làm";
          nextConstr = "Đang làm";
        }

        const { data: reportRow, error: repErr } = await ctx.adminClient
          .from("task_progress_reports")
          .insert({
            task_id: String(existingTask.id),
            project_code: String(existingTask.project_code || "COMPANY"),
            report_date: String(body.reportDate || new Date().toISOString().slice(0, 10)),
            reported_volume: reportedVolume,
            cumulative_volume: newVolume,
            progress_percent: progressPercent,
            is_over_volume: isOverVolume,
            extra_volume: extraVolume,
            note: String(body.note || "").trim() || null,
            images: Array.isArray(body.images) ? body.images : [],
            reporter_id: String(body.reporterId || ctx.actor.id),
            reporter_name: String(body.reporterName || ctx.actor.name),
          })
          .select("id")
          .single();

        if (repErr) {
          return errorResponse(repErr.message || "Không thể ghi báo cáo sản lượng.", 400);
        }

        const updated = await resilientTaskWrite(
          ctx.adminClient,
          "update",
          {
            completed_volume: newVolume,
            extra_volume: extraVolume,
            progress: ratio,
            status: nextStatus,
            constr_status: nextConstr,
            is_done: nextStatus === "Hoàn thành",
            updated_by: ctx.actor.name,
            updated_at: new Date().toISOString(),
            ...(nextStatus === "Hoàn thành"
              ? { completed_at: existingTask.completed_at || new Date().toISOString() }
              : {}),
          },
          ctx.companyId,
          taskId
        );

        return jsonResponse({
          reportId: reportRow?.id,
          taskId,
          reportedVolume,
          cumulativeVolume: newVolume,
          totalVolume,
          progressRatio: ratio,
          progressPercent,
          isOverVolume,
          extraVolume,
          status: nextStatus,
          task: updated,
        });
      }

      // Mode B: Slider / status / report-done progress update
      let nextProgress =
        body.progress !== undefined ? Number(body.progress) : Number(existingTask.progress || 0);
      if (nextProgress > 1 && nextProgress <= 100) nextProgress = nextProgress / 100;
      nextProgress = Math.max(0, Math.min(1, Number.isNaN(nextProgress) ? 0 : nextProgress));

      const requestedStatus = String(body.status || "");
      const requestedDone = body.isDone === true || body.is_done === true;

      if ((requestedStatus === "Hoàn thành" || requestedDone) && !ctx.hasPerm("APPROVE_TASKS")) {
        return errorResponse(
          "Chỉ người có quyền APPROVE_TASKS mới được nghiệm thu hoàn thành công việc. Báo cáo 100% cần chuyển sang 'Chờ nghiệm thu'.",
          403
        );
      }

      const nextStatus =
        requestedStatus ||
        (nextProgress >= 1
          ? ctx.hasPerm("APPROVE_TASKS") && body.markPendingAcceptance === false
            ? "Hoàn thành"
            : "Chờ nghiệm thu"
          : nextProgress > 0
          ? "Đang làm"
          : String(existingTask.status || "Chưa làm"));

      const nextConstr =
        String(body.constrStatus || body.constr_status || "") ||
        (nextStatus === "Chờ nghiệm thu"
          ? "Chờ nghiệm thu"
          : nextStatus === "Hoàn thành"
          ? "Đã hoàn thành"
          : nextProgress > 0
          ? "Đang thi công"
          : "Chưa thi công");

      const progPayload = sanitizeTaskPayload(
        {
          ...body,
          progress: nextProgress,
          status: nextStatus,
          constrStatus: nextConstr,
          isDone: nextStatus === "Hoàn thành",
          updatedBy: body.updatedBy ?? ctx.actor.name,
          updatedAt: new Date().toISOString(),
        },
        ctx.companyId,
        String(existingTask.notes || ""),
        true
      );

      const updated = await resilientTaskWrite(
        ctx.adminClient,
        "update",
        progPayload,
        ctx.companyId,
        taskId
      );

      return jsonResponse({ task: updated }, 200);
    }

    const taskApproveMatch = subPath.match(/^\/tasks\/([^/]+)\/approve$/);
    if (taskApproveMatch && method === "POST") {
      const taskId = decodeURIComponent(taskApproveMatch[1]);
      await requireAnyModule(ctx, ["tasks", "projects"]);
      requireAnyPerm(
        ctx,
        ["APPROVE_TASKS"],
        "Bạn không có quyền nghiệm thu công việc (APPROVE_TASKS)."
      );

      const { data: existingTask } = await ctx.adminClient
        .from("tasks")
        .select("*")
        .eq("id", taskId)
        .maybeSingle();
      if (!existingTask) return errorResponse("Không tìm thấy công việc.", 404);
      if (existingTask.company_id && String(existingTask.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép nghiệm thu công việc của doanh nghiệp khác.", 403);
      }

      const assigneeIds = extractTaskAssigneeIds(existingTask as Record<string, unknown>);
      if (!ctx.isDirectorOrLevel1 && assigneeIds.includes(ctx.actor.id)) {
        return errorResponse("Người thực hiện công việc không được tự nghiệm thu công việc của mình.", 403);
      }

      const body = await readJsonBody(req);
      const rejectMode = body.reject === true || body.action === "reject";
      const nowIso = new Date().toISOString();

      const approvePayload = sanitizeTaskPayload(
        rejectMode
          ? {
              status: body.status || "Đang làm",
              constrStatus: body.constrStatus || "Đang thi công",
              progress: body.progress ?? 0.5,
              isDone: false,
              reviewerId: ctx.actor.id,
              updatedBy: ctx.actor.name,
              updatedAt: nowIso,
              ...(body.notes !== undefined ? { notes: body.notes } : {}),
            }
          : {
              status: "Hoàn thành",
              constrStatus: "Đã hoàn thành",
              progress: 1,
              isDone: true,
              completedAt: body.completedAt || nowIso.slice(0, 10),
              reviewerId: ctx.actor.id,
              updatedBy: ctx.actor.name,
              updatedAt: nowIso,
              ...(body.notes !== undefined ? { notes: body.notes } : {}),
            },
        ctx.companyId,
        String(existingTask.notes || ""),
        true
      );

      const updated = await resilientTaskWrite(
        ctx.adminClient,
        "update",
        approvePayload,
        ctx.companyId,
        taskId
      );

      return jsonResponse({ task: updated }, 200);
    }

    const taskMatch = subPath.match(/^\/tasks\/([^/]+)$/);
    if (taskMatch && method === "PATCH") {
      const taskId = decodeURIComponent(taskMatch[1]);
      await requireAnyModule(ctx, ["tasks", "projects"]);
      requireAnyPerm(ctx, [
        "EDIT_TASKS",
        "ASSIGN_TASKS",
        "UPDATE_TASK_PROGRESS",
        "APPROVE_TASKS",
        "COMMENT_TASKS",
        "MANAGE_WORK_PLAN",
      ]);

      const { data: existingTask } = await ctx.adminClient
        .from("tasks")
        .select("*")
        .eq("id", taskId)
        .maybeSingle();
      if (!existingTask) return errorResponse("Không tìm thấy công việc.", 404);
      if (existingTask.company_id && String(existingTask.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép chỉnh sửa công việc của doanh nghiệp khác.", 403);
      }

      const body = await readJsonBody(req);
      const tryingToApprove =
        (body.status === "Hoàn thành" || body.isDone === true || body.is_done === true) &&
        existingTask.status !== "Hoàn thành";
      if (tryingToApprove && !ctx.hasPerm("APPROVE_TASKS")) {
        return errorResponse("Chỉ người có quyền APPROVE_TASKS mới được nghiệm thu hoàn thành.", 403);
      }

      const payload = sanitizeTaskPayload(
        {
          ...body,
          updatedBy: body.updatedBy ?? ctx.actor.name,
          updatedAt: new Date().toISOString(),
        },
        ctx.companyId,
        String(existingTask.notes || ""),
        true
      );

      const updated = await resilientTaskWrite(
        ctx.adminClient,
        "update",
        payload,
        ctx.companyId,
        taskId
      );
      return jsonResponse({ task: updated }, 200);
    }

    if (taskMatch && method === "DELETE") {
      const taskId = decodeURIComponent(taskMatch[1]);
      await requireAnyModule(ctx, ["tasks", "projects"]);
      requireAnyPerm(ctx, ["DELETE_TASKS", "EDIT_TASKS"], "Bạn không có quyền xóa công việc.");

      const { data: existingTask } = await ctx.adminClient
        .from("tasks")
        .select("id, company_id, notes")
        .eq("id", taskId)
        .maybeSingle();
      if (!existingTask) return errorResponse("Không tìm thấy công việc.", 404);
      if (existingTask.company_id && String(existingTask.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép xóa công việc của doanh nghiệp khác.", 403);
      }

      const urls = extractStorageUrlsFromRaw(existingTask.notes);
      if (urls.length > 0) {
        await purgeStorageUrls(ctx.adminClient, urls);
      }

      const { error } = await ctx.adminClient
        .from("tasks")
        .delete()
        .eq("id", taskId)
        .eq("company_id", ctx.companyId);
      if (error) return errorResponse(error.message || "Không thể xóa công việc.", 400);

      return jsonResponse({ success: true }, 200);
    }

    // =========================================================================
    // 3. NHẬT KÝ HIỆN TRƯỜNG (/field-logs, /field-logs/:id)
    // =========================================================================
    if (subPath === "/field-logs" && method === "POST") {
      await requireAnyModule(ctx, ["projects", "tasks"]);
      requireAnyPerm(
        ctx,
        ["MANAGE_FIELD_LOGS", "UPDATE_TASK_PROGRESS", "EDIT_TASKS"],
        "Bạn không có quyền tạo nhật ký hiện trường (MANAGE_FIELD_LOGS)."
      );

      const body = await readJsonBody(req);
      const projectCode = String(body.projectCode || body.project_code || "").trim();
      if (!projectCode) {
        return errorResponse("Thiếu mã dự án (projectCode).", 400);
      }

      const payload: Record<string, unknown> = {
        project_code: projectCode,
        notes: String(body.note ?? body.notes ?? ""),
        photos: Array.isArray(body.images)
          ? body.images
          : Array.isArray(body.photos)
          ? body.photos
          : [],
        task_id: body.taskId || body.task_id || null,
        created_by: String(body.createdByName || body.createdById || ctx.actor.name),
        company_id: ctx.companyId,
      };
      if (body.timestamp) {
        payload.created_at = String(body.timestamp);
      }

      const { data: created, error } = await ctx.adminClient
        .from("field_logs")
        .insert(payload)
        .select()
        .single();

      if (error) {
        delete payload.created_by;
        const { data: fbCreated, error: fbErr } = await ctx.adminClient
          .from("field_logs")
          .insert(payload)
          .select()
          .single();
        if (fbErr) return errorResponse(fbErr.message || "Không thể tạo nhật ký hiện trường.", 400);
        return jsonResponse({ fieldLog: fbCreated }, 201);
      }
      return jsonResponse({ fieldLog: created }, 201);
    }

    const fieldLogMatch = subPath.match(/^\/field-logs\/([^/]+)$/);
    if (fieldLogMatch && method === "PATCH") {
      const logId = decodeURIComponent(fieldLogMatch[1]);
      await requireAnyModule(ctx, ["projects", "tasks"]);
      requireAnyPerm(
        ctx,
        ["MANAGE_FIELD_LOGS", "EDIT_TASKS"],
        "Bạn không có quyền cập nhật nhật ký hiện trường."
      );

      const { data: oldData } = await ctx.adminClient
        .from("field_logs")
        .select("*")
        .eq("id", logId)
        .maybeSingle();
      if (!oldData) return errorResponse("Không tìm thấy nhật ký hiện trường.", 404);
      if (oldData.company_id && String(oldData.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép sửa nhật ký của doanh nghiệp khác.", 403);
      }

      const body = await readJsonBody(req);
      const payload: Record<string, unknown> = {
        updated_by: String(body.updatedBy || ctx.actor.name),
        updated_at: new Date().toISOString(),
      };
      if (body.note !== undefined || body.notes !== undefined) {
        payload.notes = String(body.note ?? body.notes ?? "");
      }
      if (body.taskId !== undefined || body.task_id !== undefined) {
        payload.task_id = body.taskId || body.task_id || null;
      }
      if (body.timestamp !== undefined) {
        payload.created_at = String(body.timestamp);
      }

      if (Array.isArray(body.images) || Array.isArray(body.existingImages) || Array.isArray(body.photos)) {
        const nextPhotos = Array.isArray(body.photos)
          ? body.photos.map(String)
          : [
              ...(Array.isArray(body.existingImages) ? body.existingImages.map(String) : []),
              ...(Array.isArray(body.images) ? body.images.map(String) : []),
            ];
        payload.photos = nextPhotos;

        const oldPhotos = Array.isArray(oldData.photos) ? oldData.photos.map(String) : [];
        const removedUrls = oldPhotos.filter((u) => !nextPhotos.includes(u));
        if (removedUrls.length > 0) {
          await purgeStorageUrls(ctx.adminClient, removedUrls);
        }
      }

      const { data: updated, error } = await ctx.adminClient
        .from("field_logs")
        .update(payload)
        .eq("id", logId)
        .eq("company_id", ctx.companyId)
        .select()
        .single();

      if (error) {
        delete payload.updated_by;
        delete payload.updated_at;
        const { data: fbUpdated, error: fbErr } = await ctx.adminClient
          .from("field_logs")
          .update(payload)
          .eq("id", logId)
          .eq("company_id", ctx.companyId)
          .select()
          .single();
        if (fbErr) return errorResponse(fbErr.message || "Không thể cập nhật nhật ký.", 400);
        return jsonResponse({ fieldLog: fbUpdated }, 200);
      }
      return jsonResponse({ fieldLog: updated }, 200);
    }

    if (fieldLogMatch && method === "DELETE") {
      const logId = decodeURIComponent(fieldLogMatch[1]);
      await requireAnyModule(ctx, ["projects", "tasks"]);
      requireAnyPerm(
        ctx,
        ["MANAGE_FIELD_LOGS", "EDIT_TASKS"],
        "Bạn không có quyền xóa nhật ký hiện trường."
      );

      const { data: existing } = await ctx.adminClient
        .from("field_logs")
        .select("id, company_id, photos")
        .eq("id", logId)
        .maybeSingle();
      if (!existing) return errorResponse("Không tìm thấy nhật ký hiện trường.", 404);
      if (existing.company_id && String(existing.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép xóa nhật ký của doanh nghiệp khác.", 403);
      }

      const photos = Array.isArray(existing.photos) ? existing.photos.map(String) : [];
      if (photos.length > 0) {
        await purgeStorageUrls(ctx.adminClient, photos);
      }

      const { error } = await ctx.adminClient
        .from("field_logs")
        .delete()
        .eq("id", logId)
        .eq("company_id", ctx.companyId);
      if (error) return errorResponse(error.message || "Không thể xóa nhật ký hiện trường.", 400);

      return jsonResponse({ success: true, purgedPhotos: photos.length }, 200);
    }

    // =========================================================================
    // 4. SỰ CỐ CÔNG TRƯỜNG (/issues, /issues/:id)
    // =========================================================================
    if (subPath === "/issues" && method === "POST") {
      await requireAnyModule(ctx, ["tasks", "projects"]);
      requireAnyPerm(
        ctx,
        ["CREATE_ISSUES", "MANAGE_FIELD_LOGS", "EDIT_TASKS"],
        "Bạn không có quyền báo cáo sự cố (CREATE_ISSUES)."
      );

      const body = await readJsonBody(req);
      const payload = toSnakeCaseObj(body);
      payload.company_id = ctx.companyId;
      delete payload.id;

      const { data: created, error } = await ctx.adminClient
        .from("issues")
        .insert(payload)
        .select()
        .single();
      if (error) return errorResponse(error.message || "Không thể tạo sự cố mới.", 400);

      return jsonResponse({ issue: created }, 201);
    }

    const issueMatch = subPath.match(/^\/issues\/([^/]+)$/);
    if (issueMatch && method === "PATCH") {
      const issueId = decodeURIComponent(issueMatch[1]);
      await requireAnyModule(ctx, ["tasks", "projects"]);
      const body = await readJsonBody(req);

      const isResolve = String(body.status || "").toUpperCase() === "RESOLVED";
      if (isResolve) {
        requireAnyPerm(
          ctx,
          ["RESOLVE_ISSUES", "EDIT_TASKS"],
          "Bạn không có quyền đóng/hoàn thành xử lý sự cố (RESOLVE_ISSUES)."
        );
      } else {
        requireAnyPerm(ctx, ["RESOLVE_ISSUES", "CREATE_ISSUES", "EDIT_TASKS"]);
      }

      const { data: existing } = await ctx.adminClient
        .from("issues")
        .select("id, company_id")
        .eq("id", issueId)
        .maybeSingle();
      if (!existing) return errorResponse("Không tìm thấy sự cố.", 404);
      if (existing.company_id && String(existing.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép thao tác sự cố của doanh nghiệp khác.", 403);
      }

      const payload = toSnakeCaseObj(body);
      payload.company_id = ctx.companyId;
      delete payload.id;

      const { data: updated, error } = await ctx.adminClient
        .from("issues")
        .update(payload)
        .eq("id", issueId)
        .eq("company_id", ctx.companyId)
        .select()
        .single();
      if (error) return errorResponse(error.message || "Không thể cập nhật sự cố.", 400);

      return jsonResponse({ issue: updated }, 200);
    }

    if (issueMatch && method === "DELETE") {
      const issueId = decodeURIComponent(issueMatch[1]);
      await requireAnyModule(ctx, ["tasks", "projects"]);
      requireAnyPerm(ctx, ["RESOLVE_ISSUES", "EDIT_TASKS"], "Bạn không có quyền xóa sự cố.");

      const { data: existing } = await ctx.adminClient
        .from("issues")
        .select("id, company_id")
        .eq("id", issueId)
        .maybeSingle();
      if (!existing) return errorResponse("Không tìm thấy sự cố.", 404);
      if (existing.company_id && String(existing.company_id) !== ctx.companyId) {
        return errorResponse("Không được phép xóa sự cố của doanh nghiệp khác.", 403);
      }

      const { error } = await ctx.adminClient
        .from("issues")
        .delete()
        .eq("id", issueId)
        .eq("company_id", ctx.companyId);
      if (error) return errorResponse(error.message || "Không thể xóa sự cố.", 400);

      return jsonResponse({ success: true }, 200);
    }

    return errorResponse(`Endpoint không tồn tại trong project-task-service: ${method} ${subPath}`, 404);
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status);
    }
    const message = err instanceof Error ? err.message : "Lỗi nội bộ project-task-service.";
    return errorResponse(message, 500);
  }
});
