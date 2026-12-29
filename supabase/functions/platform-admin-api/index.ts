import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const COMPANY_ADMIN_PERMISSIONS = [
  "VIEW_USERS",
  "EDIT_USERS",
  "MANAGE_USERS",
  "MANAGE_PERMISSIONS",
  "VIEW_ACTIVITY_LOG",
  "MANAGE_SETTINGS",
  "MANAGE_COMPANY_PORTAL",
];

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getSubPath(reqUrl: string): string {
  const rawPath = new URL(reqUrl).pathname;
  const marker = "/platform-admin-api";
  const idx = rawPath.indexOf(marker);
  const sub = idx >= 0 ? rawPath.slice(idx + marker.length) : rawPath;
  const cleaned = sub.replace(/\/+$/, "");
  return cleaned || "/";
}

function computeEffectiveStatus(status?: string | null, expiryDate?: string | null): string {
  const norm = String(status || "active").toLowerCase();
  if (norm === "locked" || norm === "suspended") return "locked";
  if (norm === "expired") return "expired";
  if (expiryDate) {
    const today = new Date().toISOString().slice(0, 10);
    if (String(expiryDate).slice(0, 10) < today) return "expired";
  }
  return norm || "active";
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "http://127.0.0.1:54321";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

    if (!serviceRoleKey) {
      return jsonResponse({ error: "Thiếu biến môi trường SUPABASE_SERVICE_ROLE_KEY" }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "Thiếu Authorization Bearer token" }, 401);
    }

    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    const userClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    });

    const {
      data: { user: authUser },
      error: authErr,
    } = await userClient.auth.getUser(jwt);

    if (authErr || !authUser) {
      return jsonResponse({ error: "Token đăng nhập không hợp lệ hoặc đã hết hạn" }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const callerEmail = String(authUser.email || "").trim().toLowerCase();

    // Kiểm tra quyền Super Admin trong public.platform_admins
    let { data: platformAdmin } = await adminClient
      .from("platform_admins")
      .select("*")
      .eq("auth_user_id", authUser.id)
      .maybeSingle();

    if (!platformAdmin && callerEmail) {
      const { data: byEmail } = await adminClient
        .from("platform_admins")
        .select("*")
        .ilike("email", callerEmail)
        .maybeSingle();
      if (byEmail) {
        platformAdmin = byEmail;
        if (!byEmail.auth_user_id) {
          await adminClient
            .from("platform_admins")
            .update({ auth_user_id: authUser.id, updated_at: new Date().toISOString() })
            .eq("id", byEmail.id);
          platformAdmin.auth_user_id = authUser.id;
        }
      }
    }

    if (!platformAdmin || platformAdmin.is_active !== true) {
      return jsonResponse(
        { error: "Từ chối truy cập: Tài khoản không phải Super Admin đang hoạt động trong platform_admins." },
        403
      );
    }

    const writeAuditLog = async (
      action: string,
      targetCompanyId: string | null,
      targetCompanyCode: string | null,
      details: Record<string, unknown> = {}
    ) => {
      await adminClient.from("platform_audit_logs").insert({
        actor_id: platformAdmin.id,
        actor_email: platformAdmin.email,
        actor_name: platformAdmin.name,
        action,
        target_company_id: targetCompanyId,
        target_company_code: targetCompanyCode,
        details,
      });
    };

    const subPath = getSubPath(req.url);
    const method = req.method.toUpperCase();

    // ------------------------------------------------------------------------
    // GET /me
    // ------------------------------------------------------------------------
    if (method === "GET" && subPath === "/me") {
      return jsonResponse({ admin: platformAdmin });
    }

    // ------------------------------------------------------------------------
    // GET /modules
    // ------------------------------------------------------------------------
    if (method === "GET" && subPath === "/modules") {
      const { data: mods, error } = await adminClient
        .from("modules")
        .select("*")
        .order("sort_order", { ascending: true });
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ modules: mods || [] });
    }

    // ------------------------------------------------------------------------
    // GET /audit-logs
    // ------------------------------------------------------------------------
    if (method === "GET" && subPath === "/audit-logs") {
      const { data: logs, error } = await adminClient
        .from("platform_audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ logs: logs || [] });
    }

    // ------------------------------------------------------------------------
    // GET /subscriptions
    // ------------------------------------------------------------------------
    if (method === "GET" && subPath === "/subscriptions") {
      const { data: subs, error } = await adminClient
        .from("company_subscriptions")
        .select("*, companies(id, code, name, status, expiry_date, plan)")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ subscriptions: subs || [] });
    }

    // ------------------------------------------------------------------------
    // GET /companies
    // ------------------------------------------------------------------------
    if (method === "GET" && subPath === "/companies") {
      const [
        { data: companies, error: compErr },
        { data: allModules },
        { data: compModules },
        { data: engineers },
        { data: subscriptions },
      ] = await Promise.all([
        adminClient.from("companies").select("*").order("created_at", { ascending: false }),
        adminClient.from("modules").select("*").order("sort_order", { ascending: true }),
        adminClient.from("company_modules").select("*"),
        adminClient.from("engineers").select("id, company_id, company_role, role, username, email, name, is_locked, is_active"),
        adminClient.from("company_subscriptions").select("*").order("created_at", { ascending: false }),
      ]);

      if (compErr) return jsonResponse({ error: compErr.message }, 500);

      const enriched = (companies || []).map((c: any) => {
        const cMods = (compModules || []).filter((cm: any) => cm.company_id === c.id);
        const modList = (allModules || []).map((m: any) => {
          const hit = cMods.find((cm: any) => cm.module_id === m.id);
          const enabled = m.is_core ? true : Boolean(hit ? (hit.is_enabled ?? hit.enabled) : false);
          return {
            module_id: m.id,
            code: m.code || m.id,
            name: m.name,
            is_core: Boolean(m.is_core),
            is_enabled: enabled,
            starts_at: hit?.starts_at || null,
            expires_at: hit?.expires_at || null,
          };
        });

        const cUsers = (engineers || []).filter(
          (e: any) =>
            e.company_id === c.id ||
            (!e.company_id && c.id === "00000000-0000-0000-0000-000000000001")
        );
        const cSubs = (subscriptions || []).filter((s: any) => s.company_id === c.id);
        const effectiveStatus = computeEffectiveStatus(c.status, c.expiry_date);

        return {
          ...c,
          effective_status: effectiveStatus,
          user_count: cUsers.length,
          active_user_count: cUsers.filter((u: any) => !u.is_locked && u.is_active !== false).length,
          enabled_modules: modList.filter((m: any) => m.is_enabled).map((m: any) => m.code),
          modules: modList,
          latest_subscription: cSubs[0] || null,
        };
      });

      return jsonResponse({ companies: enriched, all_modules: allModules || [] });
    }

    // ------------------------------------------------------------------------
    // POST /companies (Tạo Công ty mới + Company Admin + Modules + Subscription)
    // ------------------------------------------------------------------------
    if (method === "POST" && subPath === "/companies") {
      const body = await req.json();
      const rawCode = String(body.code || "").trim().toUpperCase().replace(/\s+/g, "_");
      const name = String(body.name || "").trim();
      const slogan = String(body.slogan || "PROJECT MANAGER").trim();
      const taxCode = String(body.tax_code || "").trim() || null;
      const plan = String(body.plan || "standard").trim();
      const maxUsers = Math.max(1, Number(body.max_users || 25));
      const priceVnd = Math.max(0, Number(body.price_vnd || 0));
      const billingCycle = String(body.billing_cycle || "yearly");
      const expiresAt = body.expires_at ? String(body.expires_at).slice(0, 10) : null;
      const adminEmail = String(body.admin_email || "").trim().toLowerCase();
      const adminName = String(body.admin_name || "Quản trị viên công ty").trim();
      const adminPhone = String(body.admin_phone || "").trim();
      const adminPassword = String(body.admin_password || "");
      const requestedUsername = String(body.admin_username || "").trim();
      const adminUsername =
        requestedUsername ||
        `admin_${rawCode.toLowerCase().replace(/[^a-z0-9_]/g, "")}`;
      const enabledModuleCodes: string[] = Array.isArray(body.enabled_modules)
        ? body.enabled_modules.map((x: unknown) => String(x))
        : ["dashboard", "projects", "tasks", "personal"];

      if (!rawCode || !name) {
        return jsonResponse({ error: "Vui lòng nhập đầy đủ Mã công ty và Tên công ty." }, 400);
      }
      if (!adminEmail || !adminEmail.includes("@")) {
        return jsonResponse({ error: "Vui lòng nhập Email hợp lệ cho tài khoản Company Admin đầu tiên." }, 400);
      }
      if (!adminPassword || adminPassword.length < 6) {
        return jsonResponse({ error: "Mật khẩu Company Admin tối thiểu 6 ký tự." }, 400);
      }

      const { data: existingCompany } = await adminClient
        .from("companies")
        .select("id, code")
        .ilike("code", rawCode)
        .maybeSingle();
      if (existingCompany) {
        return jsonResponse({ error: `Mã công ty "${rawCode}" đã tồn tại.` }, 409);
      }

      const { data: existingEngEmail } = await adminClient
        .from("engineers")
        .select("id, email")
        .ilike("email", adminEmail)
        .maybeSingle();
      if (existingEngEmail) {
        return jsonResponse({ error: `Email "${adminEmail}" đã được sử dụng trong hệ thống.` }, 409);
      }

      const startDate = new Date().toISOString().slice(0, 10);
      const { data: createdCompany, error: createCompErr } = await adminClient
        .from("companies")
        .insert({
          code: rawCode,
          name,
          slogan,
          tax_code: taxCode,
          plan,
          status: "active",
          admin_email: adminEmail,
          admin_phone: adminPhone || null,
          max_users: maxUsers,
          start_date: startDate,
          expiry_date: expiresAt,
        })
        .select()
        .single();

      if (createCompErr || !createdCompany) {
        return jsonResponse({ error: createCompErr?.message || "Không thể tạo công ty mới" }, 500);
      }

      let createdAuthUserId: string | null = null;
      try {
        const { data: authRes, error: authCreateErr } = await adminClient.auth.admin.createUser({
          email: adminEmail,
          password: adminPassword,
          email_confirm: true,
          app_metadata: {
            company_id: createdCompany.id,
            company_role: "company_admin",
          },
          user_metadata: {
            username: adminUsername,
            name: adminName,
            role: "admin",
            company_id: createdCompany.id,
          },
        });

        if (authCreateErr || !authRes?.user) {
          throw new Error(authCreateErr?.message || "Không thể tạo Auth user cho Company Admin");
        }
        createdAuthUserId = authRes.user.id;

        const { data: createdEngineer, error: engErr } = await adminClient
          .from("engineers")
          .insert({
            company_id: createdCompany.id,
            company_role: "company_admin",
            platform_role: "user",
            name: adminName,
            username: adminUsername,
            email: adminEmail,
            phone: adminPhone || "",
            role: "admin",
            title: "Quản trị viên công ty",
            role_level: "level1",
            permissions: COMPANY_ADMIN_PERMISSIONS,
            project_codes: [],
            auth_user_id: createdAuthUserId,
            account_status: "ACTIVE",
            is_active: true,
            is_locked: false,
            must_change_password: false,
            last_synced_at: new Date().toISOString(),
          })
          .select()
          .single();

        if (engErr || !createdEngineer) {
          throw new Error(engErr?.message || "Không thể tạo hồ sơ Company Admin");
        }

        await adminClient.from("company_users").upsert(
          {
            company_id: createdCompany.id,
            user_id: createdEngineer.id,
            email: adminEmail,
            username: adminUsername,
            company_role: "company_admin",
            status: "active",
          },
          { onConflict: "company_id,email" }
        );

        await adminClient.from("company_branding").upsert(
          {
            company_id: createdCompany.id,
            company_name: name,
            company_slogan: slogan,
            email: adminEmail,
            hotline: adminPhone || null,
            updated_by: platformAdmin.name,
          },
          { onConflict: "company_id" }
        );

        const { data: allMods } = await adminClient
          .from("modules")
          .select("id, is_core")
          .order("sort_order", { ascending: true });

        const moduleRows = (allMods || []).map((m: any) => {
          const on = Boolean(m.is_core) || enabledModuleCodes.includes(m.id);
          return {
            company_id: createdCompany.id,
            module_id: m.id,
            enabled: on,
            is_enabled: on,
            starts_at: startDate,
            expires_at: expiresAt,
          };
        });

        if (moduleRows.length > 0) {
          const { error: modErr } = await adminClient
            .from("company_modules")
            .upsert(moduleRows, { onConflict: "company_id,module_id" });
          if (modErr) throw new Error(modErr.message);
        }

        await adminClient.from("company_subscriptions").insert({
          company_id: createdCompany.id,
          plan_name: plan,
          max_users: maxUsers,
          price_vnd: priceVnd,
          billing_cycle: billingCycle,
          starts_at: startDate,
          expires_at: expiresAt,
          status: "active",
          note: "Khởi tạo công ty mới trên Platform",
          created_by: platformAdmin.id,
        });

        await writeAuditLog("CREATE_COMPANY", createdCompany.id, createdCompany.code, {
          name,
          plan,
          max_users: maxUsers,
          expires_at: expiresAt,
          admin_email: adminEmail,
          admin_username: adminUsername,
          enabled_modules: moduleRows.filter((r: any) => r.is_enabled).map((r: any) => r.module_id),
        });

        return jsonResponse(
          {
            company: createdCompany,
            admin_user: createdEngineer,
            enabled_modules: moduleRows.filter((r: any) => r.is_enabled).map((r: any) => r.module_id),
          },
          201
        );
      } catch (rollbackErr: any) {
        if (createdAuthUserId) {
          await adminClient.auth.admin.deleteUser(createdAuthUserId).catch(() => {});
        }
        await adminClient.from("companies").delete().eq("id", createdCompany.id).catch(() => {});
        return jsonResponse({ error: rollbackErr?.message || "Lỗi khởi tạo công ty mới" }, 500);
      }
    }

    // ------------------------------------------------------------------------
    // Routes theo /companies/:id...
    // ------------------------------------------------------------------------
    const companyMatch = subPath.match(/^\/companies\/([^/]+)(\/.*)?$/);
    if (companyMatch) {
      const companyId = companyMatch[1];
      const actionPath = companyMatch[2] || "";

      const { data: targetCompany, error: findErr } = await adminClient
        .from("companies")
        .select("*")
        .eq("id", companyId)
        .maybeSingle();

      if (findErr || !targetCompany) {
        return jsonResponse({ error: "Không tìm thấy công ty" }, 404);
      }

      // GET /companies/:id
      if (method === "GET" && actionPath === "") {
        const [
          { data: allModules },
          { data: compModules },
          { data: subscriptions },
          { data: engineers },
          { data: auditLogs },
        ] = await Promise.all([
          adminClient.from("modules").select("*").order("sort_order", { ascending: true }),
          adminClient.from("company_modules").select("*").eq("company_id", companyId),
          adminClient
            .from("company_subscriptions")
            .select("*")
            .eq("company_id", companyId)
            .order("created_at", { ascending: false }),
          adminClient
            .from("engineers")
            .select("id, name, username, email, phone, role, title, company_role, auth_user_id, is_locked, is_active, created_at")
            .eq("company_id", companyId)
            .order("created_at", { ascending: true }),
          adminClient
            .from("platform_audit_logs")
            .select("*")
            .eq("target_company_id", companyId)
            .order("created_at", { ascending: false })
            .limit(100),
        ]);

        const modList = (allModules || []).map((m: any) => {
          const hit = (compModules || []).find((cm: any) => cm.module_id === m.id);
          const enabled = m.is_core ? true : Boolean(hit ? (hit.is_enabled ?? hit.enabled) : false);
          return {
            module_id: m.id,
            code: m.code || m.id,
            name: m.name,
            description: m.description,
            icon: m.icon,
            is_core: Boolean(m.is_core),
            is_enabled: enabled,
            starts_at: hit?.starts_at || null,
            expires_at: hit?.expires_at || null,
          };
        });

        const companyAdmins = (engineers || []).filter(
          (e: any) =>
            String(e.company_role || "").toLowerCase() === "company_admin" ||
            ["admin", "system_admin", "quản trị viên"].includes(String(e.role || "").toLowerCase())
        );

        return jsonResponse({
          company: {
            ...targetCompany,
            effective_status: computeEffectiveStatus(targetCompany.status, targetCompany.expiry_date),
          },
          modules: modList,
          subscriptions: subscriptions || [],
          company_admins: companyAdmins,
          user_count: (engineers || []).length,
          audit_logs: auditLogs || [],
        });
      }

      // PATCH /companies/:id/modules
      if (method === "PATCH" && actionPath === "/modules") {
        const body = await req.json();
        const { data: allMods } = await adminClient
          .from("modules")
          .select("id, is_core")
          .order("sort_order", { ascending: true });

        let enabledSet = new Set<string>();
        if (Array.isArray(body.enabled_modules)) {
          body.enabled_modules.forEach((m: unknown) => enabledSet.add(String(m)));
        } else if (body.modules && typeof body.modules === "object") {
          Object.entries(body.modules).forEach(([k, v]) => {
            if (v) enabledSet.add(String(k));
          });
        }

        const today = new Date().toISOString().slice(0, 10);
        const modExpires =
          body.expires_at !== undefined
            ? body.expires_at
              ? String(body.expires_at).slice(0, 10)
              : null
            : targetCompany.expiry_date;

        const upsertRows = (allMods || []).map((m: any) => {
          const on = Boolean(m.is_core) || enabledSet.has(m.id);
          return {
            company_id: companyId,
            module_id: m.id,
            enabled: on,
            is_enabled: on,
            starts_at: targetCompany.start_date || today,
            expires_at: modExpires,
            updated_at: new Date().toISOString(),
          };
        });

        const { error: upsertErr } = await adminClient
          .from("company_modules")
          .upsert(upsertRows, { onConflict: "company_id,module_id" });

        if (upsertErr) return jsonResponse({ error: upsertErr.message }, 500);

        const companyPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (body.max_users !== undefined) companyPatch.max_users = Math.max(1, Number(body.max_users));
        if (body.expires_at !== undefined) companyPatch.expiry_date = modExpires;
        if (body.plan !== undefined) companyPatch.plan = String(body.plan);

        if (Object.keys(companyPatch).length > 1) {
          await adminClient.from("companies").update(companyPatch).eq("id", companyId);
        }

        await writeAuditLog("UPDATE_COMPANY_MODULES", companyId, targetCompany.code, {
          enabled_modules: upsertRows.filter((r: any) => r.is_enabled).map((r: any) => r.module_id),
          max_users: companyPatch.max_users ?? targetCompany.max_users,
          expires_at: modExpires,
        });

        return jsonResponse({
          success: true,
          enabled_modules: upsertRows.filter((r: any) => r.is_enabled).map((r: any) => r.module_id),
        });
      }

      // PATCH /companies/:id/status (Khóa / Mở khóa / Gia hạn / Cập nhật gói)
      if (method === "PATCH" && actionPath === "/status") {
        const body = await req.json();
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (body.status !== undefined) patch.status = String(body.status).toLowerCase();
        if (body.name !== undefined) patch.name = String(body.name).trim();
        if (body.slogan !== undefined) patch.slogan = String(body.slogan).trim();
        if (body.plan !== undefined) patch.plan = String(body.plan).trim();
        if (body.max_users !== undefined) patch.max_users = Math.max(1, Number(body.max_users));
        if (body.expires_at !== undefined) {
          patch.expiry_date = body.expires_at ? String(body.expires_at).slice(0, 10) : null;
        }
        if (body.admin_phone !== undefined) patch.admin_phone = String(body.admin_phone || "").trim();

        const { data: updatedCompany, error: updErr } = await adminClient
          .from("companies")
          .update(patch)
          .eq("id", companyId)
          .select()
          .single();

        if (updErr || !updatedCompany) {
          return jsonResponse({ error: updErr?.message || "Không thể cập nhật trạng thái công ty" }, 500);
        }

        const isRenewal = Boolean(body.record_subscription || body.price_vnd !== undefined || body.expires_at);
        if (isRenewal && (body.record_subscription || body.price_vnd !== undefined || body.billing_cycle)) {
          await adminClient.from("company_subscriptions").insert({
            company_id: companyId,
            plan_name: String(patch.plan || updatedCompany.plan || "standard"),
            max_users: Number(patch.max_users || updatedCompany.max_users || 25),
            price_vnd: Math.max(0, Number(body.price_vnd || 0)),
            billing_cycle: String(body.billing_cycle || "yearly"),
            starts_at: String(body.starts_at || new Date().toISOString().slice(0, 10)),
            expires_at: (patch.expiry_date as string | null) ?? updatedCompany.expiry_date,
            status: "active",
            note: String(body.note || "Gia hạn / cập nhật gói từ Super Admin"),
            created_by: platformAdmin.id,
          });
        }

        await writeAuditLog(
          body.record_subscription ? "RENEW_SUBSCRIPTION" : "UPDATE_COMPANY_STATUS",
          companyId,
          targetCompany.code,
          patch
        );

        return jsonResponse({
          company: {
            ...updatedCompany,
            effective_status: computeEffectiveStatus(updatedCompany.status, updatedCompany.expiry_date),
          },
        });
      }

      // POST /companies/:id/reset-admin-password
      if (method === "POST" && actionPath === "/reset-admin-password") {
        const body = await req.json();
        const newPassword = String(body.new_password || "");
        const targetEngineerId = body.engineer_id ? String(body.engineer_id) : null;

        if (!newPassword || newPassword.length < 6) {
          return jsonResponse({ error: "Mật khẩu mới tối thiểu 6 ký tự." }, 400);
        }

        let adminQuery = adminClient
          .from("engineers")
          .select("id, email, username, name, auth_user_id, company_role, role")
          .eq("company_id", companyId);

        if (targetEngineerId) {
          adminQuery = adminQuery.eq("id", targetEngineerId);
        } else {
          adminQuery = adminQuery.or("company_role.eq.company_admin,role.eq.admin");
        }

        const { data: candidateAdmins, error: candErr } = await adminQuery.limit(1);
        if (candErr || !candidateAdmins || candidateAdmins.length === 0) {
          return jsonResponse({ error: "Không tìm thấy tài khoản Company Admin thuộc công ty này." }, 404);
        }

        const targetAdmin = candidateAdmins[0];
        let authUid = targetAdmin.auth_user_id;

        if (!authUid && targetAdmin.email) {
          const { data: listRes } = await adminClient.auth.admin.listUsers();
          const matchedAuth = listRes?.users?.find(
            (u: any) => String(u.email || "").toLowerCase() === String(targetAdmin.email || "").toLowerCase()
          );
          if (matchedAuth) {
            authUid = matchedAuth.id;
            await adminClient
              .from("engineers")
              .update({ auth_user_id: authUid })
              .eq("id", targetAdmin.id);
          }
        }

        if (!authUid) {
          const { data: createdAuth, error: createAuthErr } = await adminClient.auth.admin.createUser({
            email: targetAdmin.email,
            password: newPassword,
            email_confirm: true,
            app_metadata: { company_id: companyId, company_role: "company_admin" },
            user_metadata: { name: targetAdmin.name, username: targetAdmin.username, company_id: companyId },
          });
          if (createAuthErr || !createdAuth?.user) {
            return jsonResponse({ error: createAuthErr?.message || "Không thể đồng bộ Auth user" }, 500);
          }
          authUid = createdAuth.user.id;
          await adminClient
            .from("engineers")
            .update({ auth_user_id: authUid, account_status: "ACTIVE" })
            .eq("id", targetAdmin.id);
        } else {
          const { error: resetErr } = await adminClient.auth.admin.updateUserById(authUid, {
            password: newPassword,
          });
          if (resetErr) {
            return jsonResponse({ error: resetErr.message }, 500);
          }
        }

        await writeAuditLog("RESET_COMPANY_ADMIN_PASSWORD", companyId, targetCompany.code, {
          admin_id: targetAdmin.id,
          admin_email: targetAdmin.email,
        });

        return jsonResponse({
          success: true,
          message: `Đã đặt lại mật khẩu cho ${targetAdmin.email || targetAdmin.username}.`,
        });
      }
    }

    return jsonResponse({ error: `Endpoint không tồn tại: ${method} ${subPath}` }, 404);
  } catch (err: any) {
    console.error("[platform-admin-api] Unhandled error:", err);
    return jsonResponse({ error: err?.message || "Internal Server Error" }, 500);
  }
});
