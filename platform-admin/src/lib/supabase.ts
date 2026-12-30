import { createClient } from '@supabase/supabase-js';

const envUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const envKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const supabaseUrl = (
  envUrl || (import.meta.env.MODE === 'development' ? 'http://127.0.0.1:54321' : '')
).replace(/\/+$/, '');

export const supabaseAnonKey =
  envKey ||
  (import.meta.env.MODE === 'development'
    ? 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
    : '');

if (!supabaseUrl || !supabaseAnonKey) {
  const msg =
    '[XD SAAs Config] Thiếu VITE_SUPABASE_URL hoặc VITE_SUPABASE_ANON_KEY trong môi trường production (.env.production / .env.local).';
  console.error(msg);
  throw new Error(msg);
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'titsmart_platform_admin_auth',
  },
});
