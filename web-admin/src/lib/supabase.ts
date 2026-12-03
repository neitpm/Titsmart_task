import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';

const CLOUD_SUPABASE_URL = 'https://nvdonaaxbtqjfmxtlgzb.supabase.co';
const CLOUD_SUPABASE_ANON_KEY = 'sb_publishable_gzUeVF_f2jadDuuii66pCw_W_0xmqjg';

const LOCAL_LAN_IP = '10.0.2.2'; // IP đại diện cho Host PC trên Android Emulator
const LOCAL_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

let supabaseUrl = CLOUD_SUPABASE_URL;
let supabaseAnonKey = CLOUD_SUPABASE_ANON_KEY;

// Khi lập trình ở môi trường dev (development mode / dev:local) -> Kết nối DB Local
if (import.meta.env.DEV || import.meta.env.MODE === 'development') {
  const envUrl = import.meta.env.VITE_SUPABASE_URL;
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (Capacitor.isNativePlatform()) {
    // Trên máy ảo Android Emulator, 127.0.0.1 trỏ về chính cái điện thoại ảo nên bị 'Failed to fetch'.
    // Tự động thay 127.0.0.1 / localhost thành 10.0.2.2 để kết nối về Supabase trên PC.
    if (envUrl && !envUrl.includes('supabase.co')) {
      supabaseUrl = envUrl.replace('127.0.0.1', '10.0.2.2').replace('localhost', '10.0.2.2');
    } else {
      supabaseUrl = `http://${LOCAL_LAN_IP}:54321`;
    }
    supabaseAnonKey = envKey || LOCAL_ANON_KEY;
  } else if (envUrl && !envUrl.includes('supabase.co')) {
    supabaseUrl = envUrl;
    supabaseAnonKey = envKey || LOCAL_ANON_KEY;
  } else {
    supabaseUrl = 'http://127.0.0.1:54321';
    supabaseAnonKey = LOCAL_ANON_KEY;
  }
} else {
  // Khi phát hành bản chính thức (Production / Build release) -> Tự động kết nối Cloud Supabase
  supabaseUrl = (import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_URL.includes('supabase.co'))
    ? import.meta.env.VITE_SUPABASE_URL 
    : CLOUD_SUPABASE_URL;
  supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY && !import.meta.env.VITE_SUPABASE_ANON_KEY.startsWith('eyJ'))
    ? import.meta.env.VITE_SUPABASE_ANON_KEY 
    : CLOUD_SUPABASE_ANON_KEY;
}

export const isCloudSupabase = supabaseUrl.includes('supabase.co');

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: {
    timeout: 20000,
  }
});
