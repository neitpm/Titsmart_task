import { createClient } from '@supabase/supabase-js';

const FALLBACK_CONFIG_URL = 'https://missing-env.supabase.invalid';
const FALLBACK_CONFIG_KEY = 'missing-vite-supabase-anon-key';

const envUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const envKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const supabaseConfigError: string | null =
  import.meta.env.MODE !== 'development' && (!envUrl || !envKey)
    ? 'Thiếu biến môi trường VITE_SUPABASE_URL hoặc VITE_SUPABASE_ANON_KEY trong môi trường production (.env.production / Netlify Environment Variables).'
    : null;

if (supabaseConfigError) {
  console.error(`[XD SAAs Config] ${supabaseConfigError}`);
}

export const supabaseUrl = (
  envUrl || (import.meta.env.MODE === 'development' ? 'http://127.0.0.1:54321' : FALLBACK_CONFIG_URL)
).replace(/\/+$/, '');

export const supabaseAnonKey =
  envKey ||
  (import.meta.env.MODE === 'development'
    ? 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
    : FALLBACK_CONFIG_KEY);

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'titsmart_platform_admin_auth',
  },
});
