import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.13';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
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

    const body = await req.json();
    const { action = 'send', accountId, email, appPassword, smtpHost, smtpPort, to, cc, bcc, subject, bodyText, bodyHtml, attachments, projectCode, documentId, taskId } = body;

    let accountEmail = email;
    let accountPassword = appPassword;
    let host = smtpHost || 'smtp.gmail.com';
    let port = Number(smtpPort || 465);
    let displayName = '';
    let resolvedAccountId = accountId;

    let authType = 'app_password';
    let oauthAccessToken = '';
    if (action === 'send' || (!accountEmail && accountId)) {
      const query = supabase.from('email_accounts').select('*').eq('user_id', user.id);
      if (accountId) {
        query.eq('id', accountId);
      } else {
        query.eq('is_active', true).limit(1);
      }
      const { data: acc, error: accErr } = await query.maybeSingle();
      if (accErr || !acc) {
        return new Response(JSON.stringify({ error: 'Chưa cấu hình tài khoản Email. Vui lòng vào Cài đặt để kết nối Gmail.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      resolvedAccountId = acc.id;
      accountEmail = acc.email;
      accountPassword = acc.app_password;
      host = acc.smtp_host || 'smtp.gmail.com';
      port = Number(acc.smtp_port || 465);
      displayName = acc.display_name || '';
      authType = acc.auth_type || 'app_password';
      oauthAccessToken = acc.oauth_access_token || '';

      if (authType === 'oauth' && acc.oauth_refresh_token && (!acc.oauth_expires_at || new Date(acc.oauth_expires_at).getTime() <= Date.now())) {
        const clientId = Deno.env.get('GOOGLE_CLIENT_ID') ?? '';
        const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '';
        const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: acc.oauth_refresh_token,
            grant_type: 'refresh_token',
          }),
        });
        const refreshData = await refreshRes.json();
        if (refreshRes.ok && refreshData.access_token) {
          oauthAccessToken = refreshData.access_token;
          await supabase.from('email_accounts').update({
            oauth_access_token: oauthAccessToken,
            oauth_expires_at: new Date(Date.now() + (Number(refreshData.expires_in || 3600) - 60) * 1000).toISOString(),
          }).eq('id', acc.id);
        }
      }
    }

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: authType === 'oauth'
        ? {
            type: 'OAuth2',
            user: String(accountEmail || '').trim(),
            accessToken: oauthAccessToken,
          }
        : {
            user: String(accountEmail || '').trim(),
            pass: String(accountPassword || '').replace(/\s+/g, ''),
          },
    });

    if (action === 'test') {
      await transporter.verify();
      return new Response(JSON.stringify({ success: true, message: 'Kết nối Gmail SMTP thành công!' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const toList: string[] = Array.isArray(to) ? to : String(to || '').split(',').map((s) => s.trim()).filter(Boolean);
    const ccList: string[] = Array.isArray(cc) ? cc : String(cc || '').split(',').map((s) => s.trim()).filter(Boolean);
    const bccList: string[] = Array.isArray(bcc) ? bcc : String(bcc || '').split(',').map((s) => s.trim()).filter(Boolean);

    if (toList.length === 0) {
      return new Response(JSON.stringify({ error: 'Vui lòng nhập ít nhất 1 người nhận.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const info = await transporter.sendMail({
      from: displayName ? `"${displayName}" <${accountEmail}>` : accountEmail,
      to: toList.join(', '),
      cc: ccList.length > 0 ? ccList.join(', ') : undefined,
      bcc: bccList.length > 0 ? bccList.join(', ') : undefined,
      subject: subject || '(Không có tiêu đề)',
      text: bodyText || '',
      html: bodyHtml || undefined,
      attachments: Array.isArray(attachments)
        ? attachments.map((att: { name: string; url: string }) => ({ filename: att.name, path: att.url }))
        : undefined,
    });

    const { data: savedEmail, error: insertErr } = await supabase
      .from('emails')
      .insert({
        account_id: resolvedAccountId,
        user_id: user.id,
        folder: 'sent',
        message_id: info.messageId || null,
        from_email: accountEmail,
        from_name: displayName || accountEmail,
        to_emails: toList,
        cc_emails: ccList,
        bcc_emails: bccList,
        subject: subject || '(Không có tiêu đề)',
        body_text: bodyText || '',
        body_html: bodyHtml || '',
        attachments: Array.isArray(attachments) ? attachments : [],
        is_read: true,
        project_code: projectCode || null,
        document_id: documentId || null,
        task_id: taskId || null,
        sent_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (insertErr) {
      console.error('Failed to save sent email:', insertErr);
    }

    return new Response(JSON.stringify({ success: true, messageId: info.messageId, email: savedEmail }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Lỗi gửi email' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
