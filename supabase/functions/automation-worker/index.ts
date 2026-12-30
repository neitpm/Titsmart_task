import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";
import { errorResponse, handleCors, jsonResponse } from "../_shared/http.ts";
import { AuthContext, HttpError, requireAuthContext } from "../_shared/authContext.ts";

const ALLOWED_BUCKETS = new Set(["titsmart-images", "task-attachments"]);

function getSubPath(reqUrl: string): string {
  const rawPath = new URL(reqUrl).pathname;
  const marker = "/automation-worker";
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

function extractBucketRelativePath(urlOrPath: string, bucket: string): string | null {
  const trimmed = String(urlOrPath || "").trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return null;

  const marker = `${bucket}/`;
  const idx = trimmed.indexOf(marker);
  let path = "";
  if (idx !== -1) {
    path = trimmed.substring(idx + marker.length);
  } else if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    path = trimmed;
  } else {
    return null;
  }

  path = path.split("?")[0].split("#")[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // ignore decode errors
  }
  path = path.replace(/^\/+/, "").trim();
  if (!path || path.includes("..")) return null;
  return path;
}

serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    const subPath = getSubPath(req.url);
    const method = req.method.toUpperCase();

    // Hỗ trợ gọi nội bộ bằng SERVICE_ROLE_KEY nếu có companyId truyền kèm, mặc định xác thực JWT người dùng
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "http://127.0.0.1:54321";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const authHeader = req.headers.get("Authorization") || req.headers.get("authorization") || "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
    const isInternalServiceCall = Boolean(serviceRoleKey && bearer && bearer === serviceRoleKey);

    let ctx: AuthContext | null = null;
    const body = await readJsonBody(req);

    if (!isInternalServiceCall) {
      ctx = await requireAuthContext(req, { allowSystemAdmin: true });
    }

    const adminClient =
      ctx?.adminClient ||
      createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    const companyId = ctx?.companyId || String(body.companyId || "");

    if (!companyId) {
      return errorResponse("Thiếu thông tin companyId để cô lập dữ liệu.", 400);
    }

    // =========================================================================
    // 1. POST /notifications/dispatch
    //    Tra cứu DEVICE_PUSH_TOKEN trên Server (cô lập chặt theo company_id),
    //    ghi thông báo (nếu yêu cầu) và gửi Expo Push bất đồng bộ — không lộ token ra client.
    // =========================================================================
    if (subPath === "/notifications/dispatch" && method === "POST") {
      const rawTargets = Array.isArray(body.targetUsernamesOrIds)
        ? body.targetUsernamesOrIds
        : Array.isArray(body.targetUserIds)
        ? body.targetUserIds
        : [];
      const targets = Array.from(
        new Set(rawTargets.map((t) => String(t || "").trim()).filter(Boolean))
      );
      const title = String(body.title || "Thông báo mới").trim();
      const messageBody = String(body.body || body.message || "").trim();
      const extraData =
        body.data && typeof body.data === "object"
          ? body.data
          : body.extraData && typeof body.extraData === "object"
          ? body.extraData
          : {};

      let notificationId: string | null = null;
      if (body.createNotificationRecord === true && title) {
        const metaSuffix =
          body.link || ctx?.actor.id || ctx?.actor.name
            ? `\u200B[[META:${encodeURIComponent(
                JSON.stringify({
                  l: String(body.link || ""),
                  s: String(body.senderId || ctx?.actor.id || ""),
                  n: String(body.senderName || ctx?.actor.name || ""),
                })
              )}]]`
            : "";

        const { data: insertedNotif } = await adminClient
          .from("notifications")
          .insert({
            title,
            message: `${messageBody}${metaSuffix}`,
            type: String(body.type || "system_notification"),
            icon: String(body.icon || "notifications"),
            read: false,
            timestamp: new Date().toISOString(),
            company_id: companyId,
          })
          .select("id")
          .maybeSingle();
        if (insertedNotif?.id) {
          notificationId = String(insertedNotif.id);
        }
      }

      if (targets.length === 0) {
        return jsonResponse({
          success: true,
          dispatchedExpoCount: 0,
          matchedWebPushCount: 0,
          notificationId,
        });
      }

      // Chỉ đối chiếu nhân sự thuộc đúng companyId để tránh rò rỉ token giữa các công ty
      const { data: companyEngineers } = await adminClient
        .from("engineers")
        .select("id, username, name")
        .eq("company_id", companyId);

      const allowedEngineerKeys = new Set<string>();
      const targetMatchedKeys = new Set<string>(targets);
      for (const eng of companyEngineers || []) {
        const eid = String(eng.id || "").trim();
        const euser = String(eng.username || "").trim();
        const ename = String(eng.name || "").trim();
        if (eid) allowedEngineerKeys.add(eid);
        if (euser) allowedEngineerKeys.add(euser);
        if (ename) allowedEngineerKeys.add(ename);

        if (targets.includes(eid) || targets.includes(euser) || targets.includes(ename)) {
          if (eid) targetMatchedKeys.add(eid);
          if (euser) targetMatchedKeys.add(euser);
          if (ename) targetMatchedKeys.add(ename);
        }
      }

      const { data: tokenLogs } = await adminClient
        .from("activity_logs")
        .select("user, action, project, company_id")
        .eq("icon", "DEVICE_PUSH_TOKEN")
        .or(`company_id.eq.${companyId},company_id.is.null`);

      const expoTokensToSend: string[] = [];
      let matchedWebPushCount = 0;

      for (const rec of tokenLogs || []) {
        try {
          if (rec.company_id && String(rec.company_id) !== companyId) continue;

          const parsed =
            typeof rec.action === "string"
              ? JSON.parse(rec.action)
              : (rec.action as Record<string, unknown>);
          const recUser = String(rec.user || "").trim();
          const parsedUsername = String(parsed?.username || "").trim();
          const parsedUserId = String(parsed?.user_id || "").trim();

          // Đảm bảo token thực sự thuộc user của companyId hiện tại
          const belongsToCompany =
            String(rec.company_id || "") === companyId ||
            allowedEngineerKeys.has(recUser) ||
            allowedEngineerKeys.has(parsedUsername) ||
            allowedEngineerKeys.has(parsedUserId);
          if (!belongsToCompany) continue;

          const matchesTarget =
            targetMatchedKeys.has(recUser) ||
            targetMatchedKeys.has(parsedUsername) ||
            targetMatchedKeys.has(parsedUserId);
          if (!matchesTarget) continue;

          const token = String(parsed?.token || rec.project || "").trim();
          if (
            token &&
            (token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken[")) &&
            !expoTokensToSend.includes(token)
          ) {
            expoTokensToSend.push(token);
          }

          if (parsed?.push_subscription) {
            matchedWebPushCount += 1;
          }
        } catch {
          // ignore malformed log entries
        }
      }

      let expoOk = true;
      if (expoTokensToSend.length > 0) {
        const messages = expoTokensToSend.map((pushToken) => ({
          to: pushToken,
          sound: String(body.sound || "default"),
          title,
          body: messageBody,
          data: extraData,
          channelId: String(body.channelId || "titsmart_tasks"),
          priority: "high",
        }));

        try {
          const pushRes = await fetch("https://exp.host/--/api/v2/push/send", {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Accept-encoding": "gzip, deflate",
              "Content-Type": "application/json",
            },
            body: JSON.stringify(messages),
          });
          expoOk = pushRes.ok;
        } catch {
          expoOk = false;
        }
      }

      return jsonResponse({
        success: true,
        expoOk,
        dispatchedExpoCount: expoTokensToSend.length,
        matchedWebPushCount,
        notificationId,
      });
    }

    // =========================================================================
    // 2. POST /storage/purge-files
    // =========================================================================
    if (subPath === "/storage/purge-files" && method === "POST") {
      if (ctx) {
        const allowed =
          ctx.isDirectorOrLevel1 ||
          ctx.hasPerm("DELETE_PROJECTS") ||
          ctx.hasPerm("MANAGE_FIELD_LOGS") ||
          ctx.hasPerm("EDIT_TASKS") ||
          ctx.hasPerm("DELETE_TASKS") ||
          ctx.hasPerm("EDIT_EXPENSES") ||
          ctx.hasPerm("MANAGE_DOCUMENTS") ||
          ctx.hasPerm("DELETE_DOCUMENTS") ||
          ctx.hasPerm("EDIT_MATERIALS") ||
          ctx.hasPerm("MANAGE_COMPANY_PORTAL");
        if (!allowed) {
          return errorResponse("Bạn không có quyền dọn dẹp tệp Storage.", 403);
        }
      }

      const bucket = String(body.bucket || "titsmart-images").trim();
      if (!ALLOWED_BUCKETS.has(bucket)) {
        return errorResponse(`Bucket '${bucket}' không nằm trong danh sách cho phép.`, 400);
      }

      const rawItems = [
        ...(Array.isArray(body.paths) ? body.paths : []),
        ...(Array.isArray(body.urls) ? body.urls : []),
      ];

      const cleanPaths: string[] = [];
      for (const item of rawItems) {
        const rel = extractBucketRelativePath(String(item || ""), bucket);
        if (rel && !cleanPaths.includes(rel)) {
          cleanPaths.push(rel);
        }
      }

      if (cleanPaths.length === 0) {
        return jsonResponse({ success: true, bucket, removedCount: 0, paths: [] });
      }

      let removedCount = 0;
      for (let i = 0; i < cleanPaths.length; i += 100) {
        const chunk = cleanPaths.slice(i, i + 100);
        const { error: rmErr } = await adminClient.storage.from(bucket).remove(chunk);
        if (rmErr) {
          return errorResponse(rmErr.message || "Không thể xóa file khỏi Storage.", 400);
        }
        removedCount += chunk.length;
      }

      return jsonResponse({
        success: true,
        bucket,
        removedCount,
        paths: cleanPaths,
      });
    }

    // =========================================================================
    // 3. POST /reports/summary
    // =========================================================================
    if (subPath === "/reports/summary" && method === "POST") {
      if (ctx) {
        const allowed =
          ctx.isDirectorOrLevel1 ||
          ctx.hasPerm("EXPORT_DATA") ||
          ctx.hasPerm("VIEW_PROJECTS") ||
          ctx.hasPerm("VIEW_FINANCE") ||
          ctx.hasPerm("VIEW_TASKS");
        if (!allowed) {
          return errorResponse("Bạn không có quyền tổng hợp báo cáo.", 403);
        }
      }

      const projectCode = String(body.projectCode || "").trim();

      let projQ = adminClient
        .from("projects")
        .select("id, code, status, contract_value")
        .eq("company_id", companyId);
      let taskQ = adminClient
        .from("tasks")
        .select("id, status, is_done, progress, project_code")
        .eq("company_id", companyId);
      let expQ = adminClient
        .from("expenses")
        .select("id, amount, type, project_code")
        .eq("company_id", companyId);
      let matQ = adminClient
        .from("materials")
        .select("id, current_stock, project_code")
        .eq("company_id", companyId);
      let issueQ = adminClient
        .from("issues")
        .select("id, status, priority, project_code")
        .eq("company_id", companyId);
      let flQ = adminClient
        .from("field_logs")
        .select("id, project_code")
        .eq("company_id", companyId);

      if (projectCode) {
        projQ = projQ.eq("code", projectCode);
        taskQ = taskQ.eq("project_code", projectCode);
        expQ = expQ.eq("project_code", projectCode);
        matQ = matQ.eq("project_code", projectCode);
        issueQ = issueQ.eq("project_code", projectCode);
        flQ = flQ.eq("project_code", projectCode);
      }

      const [projRes, taskRes, expRes, matRes, issueRes, flRes] = await Promise.all([
        projQ,
        taskQ,
        expQ,
        matQ,
        issueQ,
        flQ,
      ]);

      const tasks = taskRes.data || [];
      const doneTasks = tasks.filter(
        (t: Record<string, unknown>) => t.is_done === true || t.status === "Hoàn thành"
      ).length;
      const pendingAcceptTasks = tasks.filter(
        (t: Record<string, unknown>) => t.status === "Chờ nghiệm thu"
      ).length;

      const expenses = expRes.data || [];
      let totalExpense = 0;
      let totalFundIn = 0;
      for (const e of expenses) {
        const amt = Number((e as Record<string, unknown>).amount || 0);
        if (String((e as Record<string, unknown>).type || "").toUpperCase() === "FUND") {
          totalFundIn += amt;
        } else {
          totalExpense += amt;
        }
      }

      const issues = issueRes.data || [];
      const openIssues = issues.filter(
        (i: Record<string, unknown>) => String(i.status || "").toUpperCase() !== "RESOLVED"
      ).length;

      return jsonResponse({
        companyId,
        projectCode: projectCode || null,
        projectsCount: (projRes.data || []).length,
        tasksSummary: {
          total: tasks.length,
          done: doneTasks,
          pendingAcceptance: pendingAcceptTasks,
        },
        expensesSummary: {
          totalCount: expenses.length,
          totalExpense,
          totalFundIn,
        },
        materialsCount: (matRes.data || []).length,
        issuesSummary: {
          total: issues.length,
          open: openIssues,
          resolved: issues.length - openIssues,
        },
        fieldLogsCount: (flRes.data || []).length,
        generatedAt: new Date().toISOString(),
      });
    }

    return errorResponse(`Endpoint không tồn tại trong automation-worker: ${method} ${subPath}`, 404);
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status);
    }
    const message = err instanceof Error ? err.message : "Lỗi nội bộ automation-worker.";
    return errorResponse(message, 500);
  }
});
