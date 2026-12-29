import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import { PlatformAdminProfile } from '../types/platform';
import { platformApi } from './platformApi';

interface PlatformAuthState {
  admin: PlatformAdminProfile | null;
  loading: boolean;
  initialized: boolean;
  error: string | null;
  initSession: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
}

async function resolveVerifiedPlatformAdmin(): Promise<PlatformAdminProfile | null> {
  const { data: userRes } = await supabase.auth.getUser();
  const authUser = userRes?.user;
  if (!authUser) return null;

  // 1. Thử xác minh qua bảng platform_admins (RLS chỉ trả đúng dòng của chính Super Admin)
  const { data: directRow } = await supabase
    .from('platform_admins')
    .select('*')
    .eq('is_active', true)
    .or(`auth_user_id.eq.${authUser.id},email.ilike.${authUser.email || ''}`)
    .maybeSingle();

  if (directRow && directRow.is_active) {
    return directRow as PlatformAdminProfile;
  }

  // 2. Fallback xác minh qua Edge Function platform-admin-api (/me)
  try {
    const me = await platformApi.getMe();
    if (me?.admin?.is_active) {
      return me.admin;
    }
  } catch {
    return null;
  }
  return null;
}

export const usePlatformAuthStore = create<PlatformAuthState>((set) => ({
  admin: null,
  loading: false,
  initialized: false,
  error: null,

  initSession: async () => {
    set({ loading: true });
    try {
      const { data: sessionRes } = await supabase.auth.getSession();
      if (!sessionRes?.session) {
        set({ admin: null, loading: false, initialized: true });
        return;
      }
      const verified = await resolveVerifiedPlatformAdmin();
      if (!verified) {
        await supabase.auth.signOut().catch(() => {});
        set({ admin: null, loading: false, initialized: true });
        return;
      }
      set({ admin: verified, loading: false, initialized: true, error: null });
    } catch {
      set({ admin: null, loading: false, initialized: true });
    }
  },

  signIn: async (email, password) => {
    set({ loading: true, error: null });
    try {
      const cleanEmail = email.trim().toLowerCase();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error || !data?.session || !data?.user) {
        const msg = error?.message || 'Email hoặc mật khẩu không chính xác.';
        set({ loading: false, error: msg });
        return { ok: false, error: msg };
      }

      const verified = await resolveVerifiedPlatformAdmin();
      if (!verified || !verified.is_active) {
        await supabase.auth.signOut().catch(() => {});
        const msg = 'Từ chối truy cập: Tài khoản này không có quyền Super Admin trên platform_admins.';
        set({ admin: null, loading: false, error: msg });
        return { ok: false, error: msg };
      }

      set({ admin: verified, loading: false, initialized: true, error: null });
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || 'Không thể đăng nhập hệ thống Platform.';
      set({ admin: null, loading: false, error: msg });
      return { ok: false, error: msg };
    }
  },

  signOut: async () => {
    await supabase.auth.signOut().catch(() => {});
    set({ admin: null, error: null });
  },
}));
