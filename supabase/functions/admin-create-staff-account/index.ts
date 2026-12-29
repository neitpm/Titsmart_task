import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "http://127.0.0.1:54321";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");

    console.log("[admin-create-staff-account] Invoked with method:", req.method);

    if (!supabaseServiceKey) {
      console.error("[admin-create-staff-account] Missing SUPABASE_SERVICE_ROLE_KEY");
      return new Response(
        JSON.stringify({ error: "Missing SUPABASE_SERVICE_ROLE_KEY environment variable" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 1. Xác thực người gọi qua Authorization Header
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Missing Authorization header" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey || supabaseServiceKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user: callerUser }, error: callerError } = await userClient.auth.getUser();
    if (callerError || !callerUser) {
      return new Response(
        JSON.stringify({ error: "Unauthorized caller token" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 1.2 Kiểm tra quyền Quản trị viên chặt chẽ: BẮT BUỘC auth_user_id === callerUser.id
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const callerId = String(callerUser.id || '').trim();

    // Tra cứu bản ghi nhân sự duy nhất ứng với auth_user_id của caller (hoặc fallback qua email nếu chưa map auth_user_id)
    let { data: callerEng } = await adminClient
      .from("engineers")
      .select("id, role, permissions, auth_user_id, is_active, email, company_id, company_role")
      .eq("auth_user_id", callerId)
      .maybeSingle();

    if (!callerEng && callerUser.email) {
      const { data: engByEmail } = await adminClient
        .from("engineers")
        .select("id, role, permissions, auth_user_id, is_active, email, company_id, company_role")
        .ilike("email", callerUser.email)
        .maybeSingle();

      if (engByEmail) {
        callerEng = engByEmail;
        // Auto-link auth_user_id nếu chưa có
        if (!engByEmail.auth_user_id) {
          await adminClient
            .from("engineers")
            .update({ auth_user_id: callerId })
            .eq("id", engByEmail.id);
        }
      }
    }

    if (!callerEng) {
      return new Response(
        JSON.stringify({ 
          error: "Forbidden: Caller account is not mapped to an active personnel record (auth_user_id unlinked). Please contact system administrator." 
        }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (callerEng.is_active === false) {
      return new Response(
        JSON.stringify({ error: "Forbidden: Caller account has been deactivated." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Tiêu chuẩn phân quyền: Ban Giám Đốc, Admin, Company Admin hoặc tài khoản có quyền MANAGE_USERS
    const callerPermissions: string[] = Array.isArray(callerEng.permissions) ? callerEng.permissions : [];
    const roleStr = String(callerEng.role || '').toLowerCase();
    const companyRoleStr = String((callerEng as any).company_role || '').toLowerCase();
    const isDirectorRole = roleStr.includes("giám đốc") || roleStr === "director" || roleStr.includes("lãnh đạo");
    const isSystemAdminRole = roleStr === "admin" || roleStr === "quản trị viên" || companyRoleStr === "company_admin";
    const hasManageUsers = isSystemAdminRole || isDirectorRole || callerPermissions.includes("MANAGE_USERS");
    const callerCompanyId = (callerEng as any).company_id || (callerUser.app_metadata as any)?.company_id || "00000000-0000-0000-0000-000000000001";

    if (!hasManageUsers) {
      return new Response(
        JSON.stringify({ error: "Forbidden: Caller does not have MANAGE_USERS permission." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Phân tích payload đầu vào
    const body = await req.json();
    const {
      action = "create", // 'create' | 'sync'
      engineer_id,
      username,
      email,
      password,
      name,
      role = "Nhân viên",
      title = "Nhân viên",
      permissions = [],
      project_codes = [],
      phone = "",
      address = "",
      identity_number = "",
      emergency_phone = "",
      emergency_contact_name = "",
      must_change_password = true,
    } = body;

    const cleanUsername = String(username || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();

    if (!cleanEmail) {
      return new Response(
        JSON.stringify({ error: "Email is required for staff account provisioning" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. IDEMPOTENCY & RECONCILIATION: Kiểm tra bản ghi engineer hiện có trong cùng công ty
    let targetEngineer: any = null;
    if (engineer_id) {
      const { data } = await adminClient.from("engineers").select("*").eq("id", engineer_id).maybeSingle();
      if (data && data.company_id && data.company_id !== callerCompanyId) {
        return new Response(
          JSON.stringify({ error: "Forbidden: Cannot manage user from another company." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      targetEngineer = data;
    } else if (cleanUsername) {
      const { data } = await adminClient
        .from("engineers")
        .select("*")
        .eq("company_id", callerCompanyId)
        .ilike("username", cleanUsername)
        .maybeSingle();
      targetEngineer = data;
    }

    // Nếu đã có auth_user_id và user đó tồn tại hợp lệ trong auth.users
    if (targetEngineer && targetEngineer.auth_user_id) {
      const { data: existingAuth } = await adminClient.auth.admin.getUserById(targetEngineer.auth_user_id);
      if (existingAuth?.user) {
        // Cập nhật mật khẩu nếu có truyền vào
        if (password) {
          await adminClient.auth.admin.updateUserById(existingAuth.user.id, {
            password: password,
          });
        }
        // Cập nhật trạng thái ACTIVE nếu cần
        await adminClient
          .from("engineers")
          .update({
            account_status: "ACTIVE",
            is_active: true,
            sync_error: null,
            last_synced_at: new Date().toISOString(),
          })
          .eq("id", targetEngineer.id);

        return new Response(
          JSON.stringify({
            success: true,
            message: "Account already provisioned and active",
            engineer_id: targetEngineer.id,
            auth_user_id: existingAuth.user.id,
            account_status: "ACTIVE",
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // 4. KIỂM TRA TRÙNG LẶP / RECONCILIATION AUTH USER THEO EMAIL
    let authUserId: string | null = null;
    const { data: userList } = await adminClient.auth.admin.listUsers();
    const existingUser = userList?.users?.find(
      (u) => u.email?.toLowerCase() === cleanEmail
    );

    if (existingUser) {
      // Reconcile: User đã tồn tại trong Auth -> Tái sử dụng ID này và cập nhật mật khẩu nếu có truyền vào
      authUserId = existingUser.id;
      if (password) {
        await adminClient.auth.admin.updateUserById(authUserId, {
          password: password,
        });
      }
    } else {
      // Tạo user mới trong Auth với Admin API (gắn company_id vào app_metadata)
      const initialPassword = password || "123456";
      const targetCompanyRole = targetEngineer?.company_role || "staff";
      const { data: newAuthData, error: createAuthError } = await adminClient.auth.admin.createUser({
        email: cleanEmail,
        password: initialPassword,
        email_confirm: true,
        app_metadata: {
          company_id: callerCompanyId,
          company_role: targetCompanyRole,
        },
        user_metadata: {
          username: cleanUsername,
          name: name || targetEngineer?.name || cleanUsername,
          role,
          company_id: callerCompanyId,
        },
      });

      if (createAuthError || !newAuthData?.user) {
        return new Response(
          JSON.stringify({
            error: "Failed to create Supabase Auth user: " + (createAuthError?.message || "Unknown error"),
          }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      authUserId = newAuthData.user.id;
    }

    // 5. CẬP NHẬT HOẶC TẠO MỚI BẢNG ENGINEERS & COMPANY_USERS (DUAL-WRITE WITH SYNC_ERROR RESILIENCE)
    try {
      if (targetEngineer) {
        const { error: updateError } = await adminClient
          .from("engineers")
          .update({
            email: cleanEmail,
            company_id: targetEngineer.company_id || callerCompanyId,
            auth_user_id: authUserId,
            account_status: "ACTIVE",
            is_active: true,
            must_change_password: must_change_password,
            sync_error: null,
            last_synced_at: new Date().toISOString(),
          })
          .eq("id", targetEngineer.id);

        if (updateError) throw updateError;
      } else {
        const { data: newEng, error: insertError } = await adminClient
          .from("engineers")
          .insert({
            company_id: callerCompanyId,
            company_role: "staff",
            platform_role: "user",
            name: name || cleanUsername,
            username: cleanUsername,
            email: cleanEmail,
            role,
            title: title || role,
            phone,
            address,
            identity_number,
            emergency_phone,
            emergency_contact_name,
            permissions,
            project_codes,
            auth_user_id: authUserId,
            account_status: "ACTIVE",
            is_active: true,
            must_change_password: must_change_password,
            sync_error: null,
            last_synced_at: new Date().toISOString(),
          })
          .select()
          .single();

        if (insertError) throw insertError;
        targetEngineer = newEng;
      }

      if (targetEngineer?.id) {
        await adminClient.from("company_users").upsert(
          {
            company_id: targetEngineer.company_id || callerCompanyId,
            user_id: targetEngineer.id,
            email: cleanEmail,
            username: cleanUsername,
            company_role: targetEngineer.company_role || "staff",
            status: "active",
          },
          { onConflict: "company_id,email" }
        );
      }
    } catch (dbErr: any) {
      // XỬ LÝ LỖI DUAL-WRITE: Đánh dấu SYNC_ERROR, không để treo trạng thái
      if (targetEngineer?.id) {
        await adminClient
          .from("engineers")
          .update({
            account_status: "SYNC_ERROR",
            sync_error: dbErr?.message || "Failed to link auth_user_id in engineers table",
            last_synced_at: new Date().toISOString(),
          })
          .eq("id", targetEngineer.id);
      }

      return new Response(
        JSON.stringify({
          error: "Auth user created but database mapping encountered an error. Status marked as SYNC_ERROR.",
          details: dbErr?.message,
          auth_user_id: authUserId,
          account_status: "SYNC_ERROR",
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: "Staff account successfully provisioned and linked.",
        engineer_id: targetEngineer.id,
        auth_user_id: authUserId,
        email: cleanEmail,
        username: cleanUsername,
        account_status: "ACTIVE",
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[admin-create-staff-account] Unhandled exception:", err);
    return new Response(
      JSON.stringify({ 
        error: "Internal server error: " + (err?.message || "Unknown exception"),
        stack: err?.stack || undefined
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
