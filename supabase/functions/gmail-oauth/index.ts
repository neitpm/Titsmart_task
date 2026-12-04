import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID') ?? '';
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '';

  // Handle Google OAuth GET callback (works for both Electron & Web)
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const code = url.searchParams.get('code');
    const stateUserId = url.searchParams.get('state');
    const errParam = url.searchParams.get('error');

    const htmlResponse = (title: string, msg: string, isOk: boolean) =>
      new Response(
        `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f8fafc;"><div style="background:#fff;padding:32px;border:1px solid #e2e8f0;border-radius:8px;max-width:420px;text-align:center;"><h2 style="margin:0 0 12px;color:${isOk ? '#002060' : '#dc2626'}">${title}</h2><p style="color:#475569;font-size:14px;line-height:1.5">${msg}</p></div></body></html>`,
        { status: isOk ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );

    if (errParam || !code || !stateUserId) {
      return htmlResponse('Đăng nhập thất bại', errParam || 'Thiếu mã xác thực từ Google.', false);
    }

    const redirectUri = `${supabaseUrl}/functions/v1/gmail-oauth`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return htmlResponse('Lỗi xác thực Google', tokenData.error_description || tokenData.error || 'Không đổi được token.', false);
    }

    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const userInfo = await userInfoRes.json();
    if (!userInfo?.email) {
      return htmlResponse('Lỗi', 'Không lấy được địa chỉ email từ Google.', false);
    }

    const adminSupabase = createClient(supabaseUrl, serviceRoleKey || supabaseAnonKey);
    const expiresAt = new Date(Date.now() + (Number(tokenData.expires_in || 3600) - 60) * 1000).toISOString();

    await adminSupabase.from('email_accounts').update({ is_active: false }).eq('user_id', stateUserId);
    const { error: upsertErr } = await adminSupabase.from('email_accounts').upsert(
      {
        user_id: stateUserId,
        email: userInfo.email,
        display_name: userInfo.name || userInfo.email,
        provider: 'gmail',
        auth_type: 'oauth',
        smtp_host: 'smtp.gmail.com',
        smtp_port: 465,
        imap_host: 'imap.gmail.com',
        imap_port: 993,
        oauth_access_token: tokenData.access_token,
        oauth_refresh_token: tokenData.refresh_token || null,
        oauth_expires_at: expiresAt,
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,email' }
    );

    if (upsertErr) {
      return htmlResponse('Lỗi lưu tài khoản', upsertErr.message, false);
    }

    return htmlResponse(
      'Kết nối Gmail thành công!',
      `Đã kết nối tài khoản <strong>${userInfo.email}</strong>. Bạn có thể đóng tab trình duyệt này và quay lại ứng dụng <strong>TITSMART</strong> (bấm <em>Đồng bộ hộp thư</em>).`,
      true
    );
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!clientId || !clientSecret) {
      return new Response(
        JSON.stringify({ error: 'Chưa cấu hình GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trên Supabase Edge Function Secrets.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { action, redirectUri, code } = await req.json();

    if (action === 'get_auth_url') {
      const callbackUri = `${supabaseUrl}/functions/v1/gmail-oauth`;
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: callbackUri,
        response_type: 'code',
        scope: 'https://mail.google.com/ https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile',
        access_type: 'offline',
        prompt: 'consent select_account',
        state: user.id,
      });
      return new Response(JSON.stringify({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'exchange_code') {
      if (!code || !redirectUri) {
        return new Response(JSON.stringify({ error: 'Thiếu mã xác thực (code) hoặc redirectUri.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        return new Response(JSON.stringify({ error: tokenData.error_description || tokenData.error || 'Không đổi được token Google.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const userInfo = await userInfoRes.json();
      if (!userInfo?.email) {
        return new Response(JSON.stringify({ error: 'Không lấy được địa chỉ email từ Google.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const expiresAt = new Date(Date.now() + (Number(tokenData.expires_in || 3600) - 60) * 1000).toISOString();

      // Deactivate previous accounts for this user so the newly selected email becomes active
      await supabase.from('email_accounts').update({ is_active: false }).eq('user_id', user.id);

      const { data: savedAcc, error: upsertErr } = await supabase
        .from('email_accounts')
        .upsert(
          {
            user_id: user.id,
            email: userInfo.email,
            display_name: userInfo.name || userInfo.email,
            provider: 'gmail',
            auth_type: 'oauth',
            smtp_host: 'smtp.gmail.com',
            smtp_port: 465,
            imap_host: 'imap.gmail.com',
            imap_port: 993,
            oauth_access_token: tokenData.access_token,
            oauth_refresh_token: tokenData.refresh_token || null,
            oauth_expires_at: expiresAt,
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,email' }
        )
        .select()
        .single();

      if (upsertErr) {
        return new Response(JSON.stringify({ error: upsertErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ success: true, account: savedAcc }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Invalid action' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Lỗi OAuth Google' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
