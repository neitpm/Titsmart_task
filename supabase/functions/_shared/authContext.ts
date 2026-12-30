import { createClient, SupabaseClient, User } from "https://esm.sh/@supabase/supabase-js@2.39.7";

export const BUSINESS_PERMISSIONS = new Set<string>([
  "VIEW_USERS",
  "EDIT_USERS",
  "MANAGE_USERS",
  "MANAGE_PERMISSIONS",
  "VIEW_PROJECTS",
  "CREATE_PROJECTS",
  "EDIT_PROJECTS",
  "DELETE_PROJECTS",
  "VIEW_TASKS",
  "VIEW_ALL_TASKS",
  "IMPORT_TASKS",
  "EDIT_TASKS",
  "DELETE_TASKS",
  "ASSIGN_TASKS",
  "UPDATE_TASK_PROGRESS",
  "APPROVE_TASKS",
  "COMMENT_TASKS",
  "VIEW_WORK_PLAN",
  "MANAGE_WORK_PLAN",
  "VIEW_FIELD_LOGS",
  "MANAGE_FIELD_LOGS",
  "VIEW_ISSUES",
  "CREATE_ISSUES",
  "RESOLVE_ISSUES",
  "VIEW_MATERIALS",
  "IMPORT_MATERIALS",
  "EDIT_MATERIALS",
  "UPDATE_MATERIAL_STATUS",
  "MANAGE_INVENTORY",
  "VIEW_FINANCE",
  "EDIT_PRICES",
  "VIEW_PAYMENTS",
  "EDIT_PAYMENTS",
  "VIEW_EXPENSES",
  "EDIT_EXPENSES",
  "MANAGE_OFFICE_COSTS",
  "CHECK_FUND_REQUEST",
  "APPROVE_FUND_REQUEST",
  "PROCESS_FUND_TRANSFER",
  "CONFIRM_FUND_RECEIPT",
  "CREATE_PURCHASE_REQUEST",
  "APPROVE_PAYMENT_REQUEST",
  "VIEW_DOCUMENTS",
  "CREATE_DOCUMENTS",
  "EDIT_DOCUMENTS",
  "DELETE_DOCUMENTS",
  "MANAGE_DOCUMENTS",
  "VIEW_PROJECT_DIAGRAM",
  "MANAGE_PROJECT_DIAGRAM",
  "VIEW_ALL_ATTENDANCE",
  "MANAGE_ATTENDANCE",
  "MANAGE_PAYROLL",
  "SIGN_PAYROLL",
  "APPROVE_LEAVE_STEP1",
  "APPROVE_LEAVE_FINAL",
  "APPROVE_ATTENDANCE_ADJUSTMENT",
  "EXPORT_DATA",
]);

export const SYSTEM_PERMISSIONS = new Set<string>([
  "VIEW_USERS",
  "EDIT_USERS",
  "MANAGE_USERS",
  "MANAGE_PERMISSIONS",
  "VIEW_ACTIVITY_LOG",
  "MANAGE_SETTINGS",
  "MANAGE_COMPANY_PORTAL",
]);

export interface ActorProfile {
  id: string;
  auth_user_id: string | null;
  username: string;
  name: string;
  role: string;
  title: string;
  role_level: string;
  company_id: string;
  company_role: string;
  permissions: string[];
  is_locked: boolean;
  is_active: boolean;
}

export interface AuthContext {
  adminClient: SupabaseClient;
  userClient: SupabaseClient;
  authUser: User;
  jwt: string;
  actor: ActorProfile;
  companyId: string;
  isDirectorOrLevel1: boolean;
  isSystemAdmin: boolean;
  hasPerm: (perm: string) => boolean;
}

export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface RequireAuthOptions {
  requiredModule?: string;
  requiredAnyPermissions?: string[];
  allowSystemAdmin?: boolean;
}

function normalizePermissions(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((p) => String(p || "").trim()).filter(Boolean);
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((p) => String(p || "").trim()).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function checkIsSystemAdmin(actor: ActorProfile): boolean {
  const username = actor.username.toLowerCase();
  const role = actor.role.toLowerCase();
  const cRole = actor.company_role.toLowerCase();
  return (
    cRole === "company_admin" ||
    username === "admin" ||
    role === "admin" ||
    role === "system_admin" ||
    role === "quản trị viên" ||
    role.includes("quản trị hệ thống")
  );
}

function checkIsDirectorOrLevel1(actor: ActorProfile): boolean {
  const lvl = actor.role_level.toLowerCase();
  if (lvl === "level1" || lvl === "1" || lvl === "cap_1" || lvl === "cấp 1") {
    return true;
  }
  const roleText = `${actor.role} ${actor.title}`.toLowerCase();
  if (
    (roleText.includes("giám đốc") ||
      roleText.includes("chủ tịch") ||
      roleText.includes("ban lãnh đạo") ||
      roleText === "director") &&
    !roleText.includes("tổ trưởng")
  ) {
    return true;
  }
  return false;
}

async function resolveEngineerProfile(
  adminClient: SupabaseClient,
  authUser: User
): Promise<ActorProfile | null> {
  const uid = authUser.id;
  const email = String(authUser.email || "").trim().toLowerCase();

  let row: Record<string, unknown> | null = null;

  const byAuthUid = await adminClient
    .from("engineers")
    .select("*")
    .eq("auth_user_id", uid)
    .maybeSingle();
  if (byAuthUid.data) {
    row = byAuthUid.data as Record<string, unknown>;
  }

  if (!row) {
    const byId = await adminClient
      .from("engineers")
      .select("*")
      .eq("id", uid)
      .maybeSingle();
    if (byId.data) {
      row = byId.data as Record<string, unknown>;
    }
  }

  if (!row && email) {
    const byEmail = await adminClient
      .from("engineers")
      .select("*")
      .ilike("email", email)
      .maybeSingle();
    if (byEmail.data) {
      row = byEmail.data as Record<string, unknown>;
    }
  }

  if (!row) return null;

  const isLocked = row.is_locked === true || String(row.status || "").toLowerCase() === "locked";
  const isActive = row.is_active === undefined || row.is_active === null ? true : Boolean(row.is_active);

  return {
    id: String(row.id || ""),
    auth_user_id: row.auth_user_id ? String(row.auth_user_id) : null,
    username: String(row.username || ""),
    name: String(row.name || row.username || "Nhân sự"),
    role: String(row.role || ""),
    title: String(row.title || row.role || ""),
    role_level: String(row.role_level || ""),
    company_id: String(row.company_id || "00000000-0000-0000-0000-000000000001"),
    company_role: String(row.company_role || ""),
    permissions: normalizePermissions(row.permissions),
    is_locked: isLocked,
    is_active: isActive,
  };
}

export async function requireAuthContext(
  req: Request,
  options: RequireAuthOptions = {}
): Promise<AuthContext> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "http://127.0.0.1:54321";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

  if (!serviceRoleKey) {
    throw new HttpError("Thiếu cấu hình SUPABASE_SERVICE_ROLE_KEY trên server.", 500);
  }

  const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
  if (!authHeader || !/^Bearer\s+/i.test(authHeader)) {
    throw new HttpError("Thiếu Authorization Bearer token.", 401);
  }

  const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!jwt) {
    throw new HttpError("Token xác thực trống.", 401);
  }

  const userClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user: authUser },
    error: authErr,
  } = await userClient.auth.getUser(jwt);

  if (authErr || !authUser) {
    throw new HttpError("Phiên đăng nhập không hợp lệ hoặc đã hết hạn.", 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const actor = await resolveEngineerProfile(adminClient, authUser);
  if (!actor) {
    throw new HttpError("Không tìm thấy hồ sơ nhân sự hợp lệ cho phiên đăng nhập.", 403);
  }

  if (actor.is_locked || !actor.is_active) {
    throw new HttpError("Tài khoản đã bị khóa hoặc ngừng hoạt động.", 403);
  }

  const companyId = actor.company_id;
  const isSysAdmin = checkIsSystemAdmin(actor);
  const isDirectorOrLevel1 = checkIsDirectorOrLevel1(actor);

  if (options.requiredModule) {
    const { data: hasModule, error: modErr } = await adminClient.rpc("company_has_module", {
      p_company_id: companyId,
      p_module_code: options.requiredModule,
    });

    if (modErr) {
      throw new HttpError(
        `Không kiểm tra được gói module '${options.requiredModule}': ${modErr.message}`,
        500
      );
    }

    if (hasModule !== true) {
      throw new HttpError(
        `Doanh nghiệp chưa được cấp hoặc đã hết hạn module '${options.requiredModule}'.`,
        403
      );
    }
  }

  const hasPerm = (perm: string): boolean => {
    const normPerm = String(perm || "").trim();
    if (!normPerm) return false;
    if (isSysAdmin) {
      if (options.allowSystemAdmin && SYSTEM_PERMISSIONS.has(normPerm)) return true;
      return actor.permissions.includes(normPerm);
    }
    if (isDirectorOrLevel1 && BUSINESS_PERMISSIONS.has(normPerm)) {
      return true;
    }
    return actor.permissions.includes(normPerm);
  };

  if (options.requiredAnyPermissions && options.requiredAnyPermissions.length > 0) {
    const allowed = options.requiredAnyPermissions.some((p) => hasPerm(p));
    if (!allowed) {
      throw new HttpError("Bạn không có quyền thực hiện thao tác này.", 403);
    }
  }

  return {
    adminClient,
    userClient,
    authUser,
    jwt,
    actor,
    companyId,
    isDirectorOrLevel1,
    isSystemAdmin: isSysAdmin,
    hasPerm,
  };
}
