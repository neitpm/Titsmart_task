import { createClient } from '@supabase/supabase-js';

const CLOUD_SUPABASE_URL = 'https://nvdonaaxbtqjfmxtlgzb.supabase.co';
const CLOUD_SUPABASE_ANON_KEY = 'sb_publishable_gzUeVF_f2jadDuuii66pCw_W_0xmqjg';

export const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || CLOUD_SUPABASE_URL;
export const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || CLOUD_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'titsmart_platform_admin_auth',
  },
});
