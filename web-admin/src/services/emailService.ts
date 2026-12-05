import { supabase } from '../lib/supabase';

export interface EmailAccount {
  id: string;
  user_id: string;
  email: string;
  display_name?: string;
  provider: string;
  smtp_host: string;
  smtp_port: number;
  imap_host: string;
  imap_port: number;
  app_password?: string;
  is_active: boolean;
  last_synced_at?: string;
}

export interface EmailRecord {
  id: string;
  account_id: string;
  user_id: string;
  folder: 'inbox' | 'sent' | 'draft' | 'trash';
  message_id?: string;
  from_email: string;
  from_name?: string;
  to_emails: string[];
  cc_emails: string[];
  bcc_emails: string[];
  subject: string;
  body_text?: string;
  body_html?: string;
  attachments: Array<{ name: string; url: string; size?: number }>;
  is_read: boolean;
  project_code?: string;
  document_id?: string;
  task_id?: string;
  sent_at: string;
}

export async function listMyEmailAccounts(): Promise<EmailAccount[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data, error } = await supabase
    .from('email_accounts')
    .select('*')
    .eq('user_id', user.id)
    .order('is_active', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) {
    console.error('listMyEmailAccounts error:', error);
    return [];
  }
  return (data || []) as EmailAccount[];
}

export async function setActiveEmailAccount(accountId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('email_accounts').update({ is_active: false }).eq('user_id', user.id);
  await supabase.from('email_accounts').update({ is_active: true }).eq('id', accountId).eq('user_id', user.id);
}

export async function deleteEmailAccount(accountId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('email_accounts').delete().eq('id', accountId).eq('user_id', user.id);
}

export async function getMyEmailAccount(): Promise<EmailAccount | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('email_accounts')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error('getMyEmailAccount error:', error);
    return null;
  }
  return data as EmailAccount | null;
}

export async function saveMyEmailAccount(payload: {
  email: string;
  display_name?: string;
  app_password: string;
  smtp_host?: string;
  smtp_port?: number;
  imap_host?: string;
  imap_port?: number;
}): Promise<{ data: EmailAccount | null; error: string | null }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { data: null, error: 'Chưa đăng nhập' };

  const { data, error } = await supabase
    .from('email_accounts')
    .upsert(
      {
        user_id: user.id,
        email: payload.email.trim(),
        display_name: payload.display_name?.trim() || '',
        provider: 'gmail',
        smtp_host: payload.smtp_host || 'smtp.gmail.com',
        smtp_port: payload.smtp_port || 465,
        imap_host: payload.imap_host || 'imap.gmail.com',
        imap_port: payload.imap_port || 993,
        app_password: payload.app_password.trim(),
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,email' }
    )
    .select()
    .single();

  if (error) return { data: null, error: error.message };
  return { data: data as EmailAccount, error: null };
}

async function extractEdgeFunctionError(error: any, fallback: string): Promise<string> {
  try {
    const res = error?.context;
    if (res && typeof res.text === 'function') {
      const raw = await (typeof res.clone === 'function' ? res.clone() : res).text();
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          const msg = parsed?.error || parsed?.message || parsed?.msg;
          if (msg) return String(msg);
        } catch {
          const status = res.status ? ` (HTTP ${res.status})` : '';
          return `${raw.slice(0, 200)}${status}`;
        }
      }
      if (res.status) {
        return `Lỗi máy chủ Edge Function (HTTP ${res.status})`;
      }
    }
  } catch {}
  return error?.message || fallback;
}

export async function testEmailConnection(params: {
  email: string;
  appPassword: string;
  smtpHost?: string;
  smtpPort?: number;
}): Promise<{ success: boolean; message: string }> {
  const { data, error } = await supabase.functions.invoke('send-email', {
    body: {
      action: 'test',
      email: params.email.trim(),
      appPassword: params.appPassword.trim(),
      smtpHost: params.smtpHost || 'smtp.gmail.com',
      smtpPort: params.smtpPort || 465,
    },
  });
  if (error) {
    return { success: false, message: await extractEdgeFunctionError(error, 'Lỗi kết nối') };
  }
  if (data?.error) return { success: false, message: data.error };
  return { success: true, message: data?.message || 'Kết nối thành công!' };
}

export async function sendEmailViaFunction(params: {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  attachments?: Array<{ name: string; url: string }>;
  projectCode?: string;
  documentId?: string;
  taskId?: string;
}): Promise<{ success: boolean; error?: string; email?: EmailRecord }> {
  const { data, error } = await supabase.functions.invoke('send-email', {
    body: { action: 'send', ...params },
  });
  if (error) {
    return { success: false, error: await extractEdgeFunctionError(error, 'Thao tác thất bại') };
  }
  if (data?.error) return { success: false, error: data.error };
  return { success: true, email: data?.email };
}

export async function listMyEmails(folder: EmailRecord['folder'], accountId?: string): Promise<EmailRecord[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  let query = supabase
    .from('emails')
    .select('*')
    .eq('user_id', user.id)
    .eq('folder', folder)
    .order('sent_at', { ascending: false })
    .limit(100);
  if (accountId) {
    query = query.eq('account_id', accountId);
  }
  const { data, error } = await query;
  if (error) {
    console.error('listMyEmails error:', error);
    return [];
  }
  return (data || []) as EmailRecord[];
}

export async function syncMyInbox(limit = 20): Promise<{ success: boolean; syncedCount?: number; error?: string }> {
  const { data, error } = await supabase.functions.invoke('sync-emails', {
    body: { limit },
  });
  if (error) {
    return { success: false, error: await extractEdgeFunctionError(error, 'Thao tác thất bại') };
  }
  if (data?.error) return { success: false, error: data.error };
  return { success: true, syncedCount: data?.syncedCount ?? 0 };
}

export async function markEmailAsRead(emailId: string, isRead = true): Promise<void> {
  await supabase.from('emails').update({ is_read: isRead }).eq('id', emailId);
}

export async function moveEmailToFolder(emailId: string, folder: EmailRecord['folder']): Promise<void> {
  await supabase.from('emails').update({ folder }).eq('id', emailId);
}

export async function getGmailOAuthUrl(redirectUri: string): Promise<{ url?: string; error?: string }> {
  const { data, error } = await supabase.functions.invoke('gmail-oauth', {
    body: { action: 'get_auth_url', redirectUri },
  });
  if (error) {
    try {
      const ctx = await (error as any).context?.json?.();
      if (ctx?.error) return { error: ctx.error };
    } catch {}
    return { error: error.message };
  }
  if (data?.error) return { error: data.error };
  return { url: data?.url };
}

export async function exchangeGmailOAuthCode(code: string, redirectUri: string): Promise<{ account?: EmailAccount; error?: string }> {
  const { data, error } = await supabase.functions.invoke('gmail-oauth', {
    body: { action: 'exchange_code', code, redirectUri },
  });
  if (error) {
    try {
      const ctx = await (error as any).context?.json?.();
      if (ctx?.error) return { error: ctx.error };
    } catch {}
    return { error: error.message };
  }
  if (data?.error) return { error: data.error };
  return { account: data?.account };
}

export async function disconnectMyEmailAccount(): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('email_accounts').update({ is_active: false }).eq('user_id', user.id);
}
