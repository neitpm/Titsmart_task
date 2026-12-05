import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ImapFlow } from 'npm:imapflow@1.0.162';
import { simpleParser } from 'npm:mailparser@3.7.1';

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

    const { limit = 20 } = await req.json().catch(() => ({}));

    const { data: acc, error: accErr } = await supabase
      .from('email_accounts')
      .select('*')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();

    if (accErr || !acc) {
      return new Response(JSON.stringify({ error: 'Chưa cấu hình tài khoản Gmail.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let oauthAccessToken = acc.oauth_access_token || '';
    if (acc.auth_type === 'oauth' && acc.oauth_refresh_token && (!acc.oauth_expires_at || new Date(acc.oauth_expires_at).getTime() <= Date.now())) {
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

    let syncedCount = 0;

    if (acc.auth_type === 'oauth') {
      // Use Gmail REST API directly (fast & 100% reliable on Deno Edge Runtime)
      const listRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${Math.min(Number(limit) || 20, 30)}&labelIds=INBOX`,
        { headers: { Authorization: `Bearer ${oauthAccessToken}` } }
      );
      const listData = await listRes.json();
      if (!listRes.ok) {
        return new Response(JSON.stringify({ error: listData?.error?.message || 'Lỗi gọi Gmail API' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const decodeBase64Url = (str?: string) => {
        if (!str) return '';
        const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
        const bin = atob(base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new TextDecoder('utf-8').decode(bytes);
      };

      const extractBody = (payload: any): { text: string; html: string } => {
        if (!payload) return { text: '', html: '' };
        if (payload.mimeType === 'text/plain' && payload.body?.data) {
          return { text: decodeBase64Url(payload.body.data), html: '' };
        }
        if (payload.mimeType === 'text/html' && payload.body?.data) {
          return { text: '', html: decodeBase64Url(payload.body.data) };
        }
        let text = '';
        let html = '';
        for (const part of payload.parts || []) {
          const res = extractBody(part);
          if (res.text && !text) text = res.text;
          if (res.html && !html) html = res.html;
        }
        return { text, html };
      };

      for (const m of listData.messages || []) {
        const messageId = `gmail-${m.id}`;
        const { data: existing } = await supabase
          .from('emails')
          .select('id')
          .eq('user_id', user.id)
          .eq('message_id', messageId)
          .maybeSingle();
        if (existing) continue;

        const msgRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=full`,
          { headers: { Authorization: `Bearer ${oauthAccessToken}` } }
        );
        if (!msgRes.ok) continue;
        const msgData = await msgRes.json();
        const headers = msgData.payload?.headers || [];
        const getHeader = (name: string) =>
          headers.find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

        const fromRaw = getHeader('From');
        const fromMatch = fromRaw.match(/^(?:"?([^"]*)"?\s)?<?([^<>]+@[^<>]+)>?$/);
        const fromName = fromMatch?.[1]?.trim() || fromRaw;
        const fromEmail = fromMatch?.[2]?.trim() || fromRaw;
        const toRaw = getHeader('To');
        const ccRaw = getHeader('Cc');
        const subject = getHeader('Subject') || '(Không có tiêu đề)';
        const dateStr = getHeader('Date');
        const { text, html } = extractBody(msgData.payload);
        const isRead = !(msgData.labelIds || []).includes('UNREAD');

        const { error: insertErr } = await supabase.from('emails').insert({
          account_id: acc.id,
          user_id: user.id,
          folder: 'inbox',
          message_id: messageId,
          from_email: fromEmail,
          from_name: fromName,
          to_emails: toRaw ? toRaw.split(',').map((s: string) => s.trim()).filter(Boolean) : [],
          cc_emails: ccRaw ? ccRaw.split(',').map((s: string) => s.trim()).filter(Boolean) : [],
          bcc_emails: [],
          subject,
          body_text: text || msgData.snippet || '',
          body_html: html || '',
          attachments: [],
          is_read: isRead,
          sent_at: dateStr ? new Date(dateStr).toISOString() : new Date(Number(msgData.internalDate || Date.now())).toISOString(),
        });
        if (!insertErr) syncedCount++;
      }

      await supabase
        .from('email_accounts')
        .update({ last_synced_at: new Date().toISOString() })
        .eq('id', acc.id);

      return new Response(JSON.stringify({ success: true, syncedCount }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const client = new ImapFlow({
      host: acc.imap_host || 'imap.gmail.com',
      port: Number(acc.imap_port || 993),
      secure: true,
      auth: acc.auth_type === 'oauth'
        ? {
            user: acc.email,
            accessToken: oauthAccessToken,
          }
        : {
            user: acc.email,
            pass: String(acc.app_password || '').replace(/\s+/g, ''),
          },
      logger: false,
    });

    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    let syncedCount = 0;

    try {
      const total = client.mailbox?.exists || 0;
      if (total > 0) {
        const startSeq = Math.max(1, total - Number(limit) + 1);
        for await (const msg of client.fetch(`${startSeq}:${total}`, { source: true, flags: true })) {
          const parsed = await simpleParser(msg.source);
          const messageId = parsed.messageId || `imap-${msg.uid}-${acc.id}`;

          const { data: existing } = await supabase
            .from('emails')
            .select('id')
            .eq('user_id', user.id)
            .eq('message_id', messageId)
            .maybeSingle();

          if (existing) continue;

          const fromAddr = parsed.from?.value?.[0];
          const toAddrs = (parsed.to && !Array.isArray(parsed.to) ? parsed.to.value : [])
            .map((v: any) => v.address)
            .filter(Boolean);
          const ccAddrs = (parsed.cc && !Array.isArray(parsed.cc) ? parsed.cc.value : [])
            .map((v: any) => v.address)
            .filter(Boolean);

          const isRead = msg.flags?.has('\\Seen') ?? false;

          const { error: insertErr } = await supabase.from('emails').insert({
            account_id: acc.id,
            user_id: user.id,
            folder: 'inbox',
            message_id: messageId,
            in_reply_to: parsed.inReplyTo || null,
            from_email: fromAddr?.address || '',
            from_name: fromAddr?.name || fromAddr?.address || '',
            to_emails: toAddrs,
            cc_emails: ccAddrs,
            bcc_emails: [],
            subject: parsed.subject || '(Không có tiêu đề)',
            body_text: parsed.text || '',
            body_html: typeof parsed.html === 'string' ? parsed.html : '',
            attachments: [],
            is_read: isRead,
            sent_at: parsed.date ? parsed.date.toISOString() : new Date().toISOString(),
          });

          if (!insertErr) syncedCount++;
        }
      }
    } finally {
      lock.release();
    }

    await client.logout();

    await supabase
      .from('email_accounts')
      .update({ last_synced_at: new Date().toISOString() })
      .eq('id', acc.id);

    return new Response(JSON.stringify({ success: true, syncedCount }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Lỗi đồng bộ hộp thư IMAP' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
