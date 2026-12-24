import { openExternalUrl } from '../utils/nativeFileUtils';
import React, { useEffect, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { CustomSelect } from '../components/common/CustomSelect';
import {
  deleteEmailAccount,
  disconnectMyEmailAccount,
  EmailAccount,
  EmailRecord,
  exchangeGmailOAuthCode,
  getGmailOAuthUrl,
  listMyEmailAccounts,
  listMyEmails,
  markEmailAsRead,
  moveEmailToFolder,
  saveMyEmailAccount,
  sendEmailViaFunction,
  setActiveEmailAccount,
  syncMyInbox,
  testEmailConnection,
} from '../services/emailService';

type FolderType = EmailRecord['folder'];

const FOLDERS: Array<{ key: FolderType; label: string; icon: string }> = [
  { key: 'inbox', label: 'Hộp thư đến', icon: 'inbox' },
  { key: 'sent', label: 'Đã gửi', icon: 'send' },
  { key: 'draft', label: 'Thư nháp', icon: 'drafts' },
  { key: 'trash', label: 'Thùng rác', icon: 'delete' },
];

export const EmailPage: React.FC = () => {
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [account, setAccount] = useState<EmailAccount | null>(null);
  const [activeFolder, setActiveFolder] = useState<FolderType>('inbox');
  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [selectedEmail, setSelectedEmail] = useState<EmailRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterUnread, setFilterUnread] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Compose Modal
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [toInput, setToInput] = useState('');
  const [ccInput, setCcInput] = useState('');
  const [bccInput, setBccInput] = useState('');
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [subjectInput, setSubjectInput] = useState('');
  const [bodyInput, setBodyInput] = useState('');
  const [sending, setSending] = useState(false);

  // Settings Modal
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [cfgEmail, setCfgEmail] = useState('');
  const [cfgName, setCfgName] = useState('');
  const [cfgPassword, setCfgPassword] = useState('');
  const [cfgMailHost, setCfgMailHost] = useState('');
  const [cfgSmtpPort, setCfgSmtpPort] = useState('465');
  const [cfgImapPort, setCfgImapPort] = useState('993');
  const [testing, setTesting] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAccountAndEmails = async (folder: FolderType) => {
    setLoading(true);
    try {
      const accList = await listMyEmailAccounts();
      setAccounts(accList);
      const activeAcc = accList.find((a) => a.is_active) || accList[0] || null;
      setAccount(activeAcc);
      if (activeAcc) {
        setCfgEmail(activeAcc.email || '');
        setCfgName(activeAcc.display_name || '');
        setCfgPassword(activeAcc.app_password || '');
        setCfgMailHost(activeAcc.smtp_host || activeAcc.imap_host || '');
        setCfgSmtpPort(String(activeAcc.smtp_port || 465));
        setCfgImapPort(String(activeAcc.imap_port || 993));
      }
      const list = await listMyEmails(folder, activeAcc?.id);
      setEmails(list);
      setSelectedEmail(list[0] || null);
    } finally {
      setLoading(false);
    }
  };

  const [isWaitingOAuth, setIsWaitingOAuth] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [errorModalMsg, setErrorModalMsg] = useState<string | null>(null);
  const [deleteConfirmAccount, setDeleteConfirmAccount] = useState<{ id: string; email: string } | null>(null);

  const renderPagination = () => {
    if (totalEmailPages <= 1) return null;
    return (
      <div className="px-3 py-2 border-t border-slate-200 bg-white flex items-center justify-between text-xs shrink-0">
        <button
          type="button"
          disabled={emailPage <= 1}
          onClick={() => setEmailPage(p => Math.max(1, p - 1))}
          className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold flex items-center gap-0.5 disabled:opacity-40 cursor-pointer transition-colors"
        >
          <span className="material-symbols-outlined text-[15px]">chevron_left</span>
          Trước
        </button>
        <span className="px-2.5 py-0.5 rounded-full bg-[#002060] text-white font-bold text-[11px]">
          {emailPage} / {totalEmailPages}
        </span>
        <button
          type="button"
          disabled={emailPage >= totalEmailPages}
          onClick={() => setEmailPage(p => Math.min(totalEmailPages, p + 1))}
          className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold flex items-center gap-0.5 disabled:opacity-40 cursor-pointer transition-colors"
        >
          Sau
          <span className="material-symbols-outlined text-[15px]">chevron_right</span>
        </button>
      </div>
    );
  };

  const renderEmailBody = (email: EmailRecord) => (
    <div className="space-y-4">
      <div className="text-xs text-slate-800 leading-relaxed font-sans prose prose-sm max-w-none">
        {email.body_html ? (
          <div
            dangerouslySetInnerHTML={{
              __html: DOMPurify.sanitize(email.body_html),
            }}
          />
        ) : (
          <div className="whitespace-pre-wrap">{email.body_text}</div>
        )}
      </div>

      {Array.isArray(email.attachments) && email.attachments.length > 0 && (
        <div className="pt-3 border-t border-slate-200 space-y-2">
          <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px] text-slate-500">attach_file</span>
            <span>Tệp đính kèm ({email.attachments.length})</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {email.attachments.map((att, idx) => (
              <button
                key={`${att.url}-${idx}`}
                type="button"
                onClick={() => openExternalUrl(att.url)}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-xs text-slate-700 hover:text-[#002060] transition-colors cursor-pointer"
                title={att.name}
              >
                <span className="material-symbols-outlined text-[16px] text-amber-500 shrink-0">description</span>
                <span className="font-semibold truncate max-w-[200px]">{att.name || `Tệp ${idx + 1}`}</span>
                {typeof att.size === 'number' && att.size > 0 && (
                  <span className="text-[10px] text-slate-400 shrink-0">
                    ({att.size >= 1024 * 1024 ? `${(att.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(att.size / 1024))} KB`})
                  </span>
                )}
                <span className="material-symbols-outlined text-[15px] text-slate-400 shrink-0">open_in_new</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  useEffect(() => {
    if (!isWaitingOAuth) return;
    const prevCount = accounts.length;
    const prevActiveId = account?.id;

    const checkOAuthConnected = async () => {
      const accList = await listMyEmailAccounts();
      const activeAcc = accList.find((a) => a.is_active) || accList[0] || null;
      if (accList.length > prevCount || (activeAcc && activeAcc.id !== prevActiveId)) {
        setIsWaitingOAuth(false);
        setIsSettingsOpen(false);
        setAccounts(accList);
        setAccount(activeAcc);
        if (activeAcc) {
          setSyncing(true);
          await syncMyInbox(25);
          setSyncing(false);
        }
        await loadAccountAndEmails(activeFolder);
      }
    };

    const timer = setInterval(() => void checkOAuthConnected(), 2000);
    const onFocus = () => void checkOAuthConnected();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [isWaitingOAuth, accounts.length, account?.id, activeFolder]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthCode = params.get('code');
    if (oauthCode) {
      const redirectUri = `${window.location.origin}/email`;
      window.history.replaceState({}, '', '/email');
      void (async () => {
        setLoading(true);
        const res = await exchangeGmailOAuthCode(oauthCode, redirectUri);
        if (res.error) {
          setStatusMsg({ type: 'err', text: res.error });
          setIsSettingsOpen(true);
        }
        await loadAccountAndEmails(activeFolder);
      })();
      return;
    }
    void loadAccountAndEmails(activeFolder);
  }, [activeFolder]);

  const EMAIL_PAGE_SIZE = 30;
  const [emailPage, setEmailPage] = useState(1);

  const filteredEmails = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return emails.filter((e) => {
      if (filterUnread && e.is_read) return false;
      if (!q) return true;
      return (
        e.subject?.toLowerCase().includes(q) ||
        e.from_email?.toLowerCase().includes(q) ||
        e.to_emails?.some((t) => t.toLowerCase().includes(q)) ||
        e.body_text?.toLowerCase().includes(q)
      );
    });
  }, [emails, searchQuery, filterUnread]);

  const handleSyncInbox = async () => {
    if (!account) {
      setStatusMsg({ type: 'err', text: 'Vui lòng cấu hình Gmail trước khi đồng bộ.' });
      setIsSettingsOpen(true);
      return;
    }
    setSyncing(true);
    const res = await syncMyInbox(200);
    setSyncing(false);
    if (!res.success) {
      setErrorModalMsg(res.error || 'Đồng bộ hộp thư thất bại.');
      return;
    }
    await loadAccountAndEmails(activeFolder);
  };

  const totalEmailPages = Math.max(1, Math.ceil(filteredEmails.length / EMAIL_PAGE_SIZE));
  const paginatedEmails = useMemo(() => {
    const safePage = Math.min(emailPage, totalEmailPages);
    const start = (safePage - 1) * EMAIL_PAGE_SIZE;
    return filteredEmails.slice(start, start + EMAIL_PAGE_SIZE);
  }, [filteredEmails, emailPage, totalEmailPages]);

  useEffect(() => {
    setEmailPage(1);
  }, [activeFolder, filterUnread, searchQuery]);

  const handleSelectEmail = async (em: EmailRecord) => {
    setSelectedEmail(em);
    if (!em.is_read) {
      setEmails((prev) => prev.map((item) => (item.id === em.id ? { ...item, is_read: true } : item)));
      await markEmailAsRead(em.id, true);
    }
  };

  const openReply = (em: EmailRecord, replyAll = false) => {
    const replyTo = em.from_email === account?.email ? em.to_emails : [em.from_email];
    setToInput(replyTo.join(', '));
    if (replyAll && em.cc_emails?.length) {
      setCcInput(em.cc_emails.filter((c) => c !== account?.email).join(', '));
      setShowCcBcc(true);
    } else {
      setCcInput('');
      setShowCcBcc(false);
    }
    setBccInput('');
    setSubjectInput(em.subject?.toLowerCase().startsWith('re:') ? em.subject : `Re: ${em.subject || ''}`);
    setBodyInput(`\n\n--- Thư gốc từ ${em.from_name || em.from_email} (${new Date(em.sent_at).toLocaleString('vi-VN')}) ---\n${em.body_text || ''}`);
    setIsComposeOpen(true);
  };

  const openForward = (em: EmailRecord) => {
    setToInput('');
    setCcInput('');
    setBccInput('');
    setShowCcBcc(false);
    setSubjectInput(em.subject?.toLowerCase().startsWith('fwd:') ? em.subject : `Fwd: ${em.subject || ''}`);
    setBodyInput(`\n\n--- Thư chuyển tiếp từ ${em.from_name || em.from_email} (${new Date(em.sent_at).toLocaleString('vi-VN')}) ---\n${em.body_text || ''}`);
    setIsComposeOpen(true);
  };

  const handleTestConnection = async () => {
    if (!cfgEmail.trim() || !cfgPassword.trim() || !cfgMailHost.trim()) {
      setStatusMsg({ type: 'err', text: 'Vui lòng nhập đầy đủ Email, Mật khẩu và Máy chủ Mail (IMAP/SMTP).' });
      return;
    }
    setTesting(true);
    setStatusMsg(null);
    const res = await testEmailConnection({
      email: cfgEmail,
      appPassword: cfgPassword,
      smtpHost: cfgMailHost.trim(),
      smtpPort: Number(cfgSmtpPort) || 465,
    });
    setTesting(false);
    setStatusMsg({ type: res.success ? 'ok' : 'err', text: res.message });
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfgEmail.trim() || !cfgPassword.trim() || !cfgMailHost.trim()) {
      setStatusMsg({ type: 'err', text: 'Vui lòng nhập đầy đủ Email, Mật khẩu và Máy chủ Mail (IMAP/SMTP).' });
      return;
    }
    setSavingCfg(true);
    setStatusMsg(null);
    const host = cfgMailHost.trim();
    const { data, error } = await saveMyEmailAccount({
      email: cfgEmail,
      display_name: cfgName,
      app_password: cfgPassword,
      smtp_host: host,
      smtp_port: Number(cfgSmtpPort) || 465,
      imap_host: host,
      imap_port: Number(cfgImapPort) || 993,
    });
    setSavingCfg(false);
    if (error) {
      setStatusMsg({ type: 'err', text: error });
      return;
    }
    setAccount(data);
    setStatusMsg({ type: 'ok', text: 'Đã lưu cấu hình Gmail thành công!' });
    setTimeout(() => setIsSettingsOpen(false), 700);
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const toList = toInput.split(',').map((s) => s.trim()).filter(Boolean);
    if (toList.length === 0) {
      setErrorModalMsg('Vui lòng nhập ít nhất 1 địa chỉ người nhận.');
      return;
    }
    setSending(true);
    const res = await sendEmailViaFunction({
      to: toList,
      cc: ccInput.split(',').map((s) => s.trim()).filter(Boolean),
      bcc: bccInput.split(',').map((s) => s.trim()).filter(Boolean),
      subject: subjectInput.trim(),
      bodyText: bodyInput,
      bodyHtml: bodyInput.replace(/\n/g, '<br/>'),
    });
    setSending(false);
    if (!res.success) {
      setErrorModalMsg(res.error || 'Gửi email thất bại.');
      return;
    }
    setIsComposeOpen(false);
    setToInput('');
    setCcInput('');
    setBccInput('');
    setSubjectInput('');
    setBodyInput('');
    setActiveFolder('sent');
    await loadAccountAndEmails('sent');
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* MOBILE VIEW */}
      <div className="md:hidden flex flex-col flex-1 min-h-0 bg-slate-50 overflow-hidden select-none">
        {/* Mobile Header with pr-14 for Floating Notification Bell */}
        <div className="w-full h-11 bg-white border-b border-slate-200 pl-3 pr-14 flex items-center justify-between gap-2 shrink-0 select-none">
          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <MobileMenuTrigger />
            <span className="page-title text-sm font-extrabold text-slate-900 border-l-4 border-[#002060] pl-2 whitespace-nowrap">
              HỘP THƯ EMAIL
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!account) {
                setStatusMsg({ type: 'err', text: 'Vui lòng cấu hình Gmail trước khi gửi thư.' });
                setIsSettingsOpen(true);
                return;
              }
              setIsComposeOpen(true);
            }}
            className="h-8 w-8 rounded-md bg-[#002060] text-white font-bold flex items-center justify-center shrink-0 cursor-pointer active:opacity-90 shadow-2xs"
            title="Soạn thư mới"
          >
            <span className="material-symbols-outlined text-[18px]">edit_square</span>
          </button>
        </div>

        {/* Account Selection & Action Buttons Strip */}
        <div className="w-full px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-1.5 shrink-0">
          <div className="min-w-0 flex-1">
            {accounts.length > 0 ? (
              <CustomSelect
                value={account?.id || ''}
                onChange={async (e: any) => {
                  const nextId = e.target.value;
                  if (!nextId) return;
                  await setActiveEmailAccount(nextId);
                  await loadAccountAndEmails(activeFolder);
                }}
                searchable={false}
                className="h-8 w-full max-w-[170px] bg-white border border-slate-200 rounded-md px-2 text-[11px] font-bold text-slate-700 outline-none focus:border-[#002060]"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.email}
                  </option>
                ))}
              </CustomSelect>
            ) : (
              <span className="text-[11px] text-slate-500 font-medium">Chưa cấu hình tài khoản</span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCfgEmail('');
                setCfgName('');
                setCfgPassword('');
                setCfgMailHost('');
                setCfgSmtpPort('465');
                setCfgImapPort('993');
                setStatusMsg(null);
                setIsSettingsOpen(true);
              }}
              className="h-8 px-2 rounded-md border border-slate-200 bg-white text-slate-700 text-[11px] font-bold shadow-2xs active:opacity-90 cursor-pointer"
              title="Thêm tài khoản Gmail"
            >
              + Thêm
            </button>

            {account && (
              <button
                type="button"
                onClick={() => setDeleteConfirmAccount({ id: account.id, email: account.email })}
                className="h-8 px-2 rounded-md border border-slate-200 bg-white text-rose-600 text-[11px] font-bold shadow-2xs active:opacity-90 cursor-pointer"
                title="Xóa tài khoản đang chọn"
              >
                Xóa
              </button>
            )}

            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncInbox()}
              className="h-8 w-8 rounded-md border border-slate-200 bg-white text-slate-700 flex items-center justify-center shadow-2xs active:opacity-90 cursor-pointer disabled:opacity-50"
              title="Đồng bộ hòm thư"
            >
              <span className={`material-symbols-outlined text-[16px] ${syncing ? 'animate-spin text-primary' : ''}`}>sync</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusMsg(null);
                setIsSettingsOpen(true);
              }}
              className="h-8 w-8 rounded-md border border-slate-200 bg-white text-slate-700 flex items-center justify-center shadow-2xs active:opacity-90 cursor-pointer"
              title="Cài đặt Gmail"
            >
              <span className="material-symbols-outlined text-[16px]">settings</span>
            </button>
          </div>
        </div>

        {/* 4 Folders Underline Bar (No horizontal scroll, Grid 4 columns) */}
        <div className="grid grid-cols-4 w-full bg-white border-b border-slate-200 shrink-0 select-none">
          {FOLDERS.map((f) => {
            const active = activeFolder === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setActiveFolder(f.key);
                  setSelectedEmail(null);
                }}
                className={`flex flex-col items-center justify-center py-2 px-1 gap-0.5 text-[10.5px] leading-tight text-center border-b-2 border-r border-slate-200 last:border-r-0 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#002060] text-[#002060] font-bold bg-blue-50/30'
                    : 'border-transparent text-slate-500 hover:text-slate-900 font-semibold bg-white'
                }`}
              >
                <span className="material-symbols-outlined text-[16px] shrink-0">{f.icon}</span>
                <span className="truncate w-full">{f.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search & Filter Bar (Only when viewing list) */}
        {!selectedEmail && (
          <div className="w-full px-3 py-2 bg-white border-b border-slate-200 space-y-2 shrink-0">
            <div className="relative w-full">
              <span className="material-symbols-outlined text-sm text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tiêu đề, người gửi/nhận..."
                className="w-full pl-8 pr-3 h-9 bg-slate-50 border border-slate-200 rounded-md text-xs font-medium focus:outline-none focus:border-[#002060] focus:bg-white transition-all"
              />
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setFilterUnread(false)}
                className={`px-2.5 py-1 rounded-md border font-bold text-xs transition-colors cursor-pointer ${
                  !filterUnread ? 'bg-blue-50 text-[#002060] border-blue-200' : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                Tất cả ({filteredEmails.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterUnread(true)}
                className={`px-2.5 py-1 rounded-md border font-bold text-xs transition-colors cursor-pointer ${
                  filterUnread ? 'bg-blue-50 text-[#002060] border-blue-200' : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                Chưa đọc
              </button>
            </div>
          </div>
        )}

        {/* If Mobile Detail Email is open */}
        {selectedEmail ? (
          <div className="flex-1 overflow-y-auto bg-white p-4 space-y-3 custom-scrollbar pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
            {/* Back Button */}
            <button
              type="button"
              onClick={() => setSelectedEmail(null)}
              className="flex items-center gap-1 text-xs font-bold text-[#002060] hover:underline cursor-pointer mb-2"
            >
              <span className="material-symbols-outlined text-base">arrow_back</span>
              <span>Quay lại danh sách thư</span>
            </button>

            {/* Email Header Info */}
            <div className="border-b border-slate-200 pb-3 space-y-2">
              <h2 className="text-sm font-extrabold text-slate-900 leading-snug">
                {selectedEmail.subject || '(Không có tiêu đề)'}
              </h2>

              <div className="text-xs text-slate-600 space-y-1">
                <div>
                  <span className="font-semibold text-slate-800">Từ:</span> {selectedEmail.from_name ? `${selectedEmail.from_name} <${selectedEmail.from_email}>` : selectedEmail.from_email}
                </div>
                <div>
                  <span className="font-semibold text-slate-800">Đến:</span> {selectedEmail.to_emails.join(', ')}
                </div>
                {selectedEmail.cc_emails?.length > 0 && (
                  <div>
                    <span className="font-semibold text-slate-800">CC:</span> {selectedEmail.cc_emails.join(', ')}
                  </div>
                )}
                <div className="text-[11px] text-slate-400 font-mono">
                  {new Date(selectedEmail.sent_at).toLocaleString('vi-VN')}
                </div>
              </div>
            </div>

            {/* Full Mobile Action Buttons: Trả lời, Trả lời tất cả, Chuyển tiếp, Xóa */}
            <div className="flex items-center flex-wrap gap-1.5 pb-3 border-b border-slate-100">
              <button
                type="button"
                onClick={() => openReply(selectedEmail, false)}
                className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer active:opacity-90 shadow-2xs"
              >
                <span className="material-symbols-outlined text-sm">reply</span>
                <span>Trả lời</span>
              </button>
              <button
                type="button"
                onClick={() => openReply(selectedEmail, true)}
                className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer active:opacity-90 shadow-2xs"
              >
                <span className="material-symbols-outlined text-sm">reply_all</span>
                <span>Trả lời tất cả</span>
              </button>
              <button
                type="button"
                onClick={() => openForward(selectedEmail)}
                className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer active:opacity-90 shadow-2xs"
              >
                <span className="material-symbols-outlined text-sm">forward</span>
                <span>Chuyển tiếp</span>
              </button>
              {activeFolder !== 'trash' && (
                <button
                  type="button"
                  onClick={async () => {
                    await moveEmailToFolder(selectedEmail.id, 'trash');
                    setSelectedEmail(null);
                    await loadAccountAndEmails(activeFolder);
                  }}
                  className="h-8 px-2.5 rounded-md border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer active:opacity-90 shadow-2xs"
                >
                  <span className="material-symbols-outlined text-sm">delete</span>
                  <span>Xóa</span>
                </button>
              )}
            </div>

            {/* Email Body Content */}
            {renderEmailBody(selectedEmail)}
          </div>
        ) : (
          /* Mobile Email List View (Flush Zero-Margin) */
          <div className="flex-1 flex flex-col min-h-0 bg-white">
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 bg-white custom-scrollbar pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
              {loading && <div className="p-8 text-center text-xs text-slate-400">Đang tải thư...</div>}
              {!loading && filteredEmails.length === 0 && (
                <div className="p-12 text-center text-slate-400 text-xs italic">
                  Chưa có thư nào trong mục này.
                </div>
              )}
              {!loading &&
                paginatedEmails.map((em) => {
                  const senderName = activeFolder === 'sent' ? `Đến: ${em.to_emails.join(', ')}` : em.from_name || em.from_email;

                  return (
                    <div
                      key={em.id}
                      onClick={() => void handleSelectEmail(em)}
                      className={`w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer ${
                        !em.is_read ? 'border-l-4 border-l-[#002060] bg-blue-50/20' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <div className="w-6 h-6 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px] flex items-center justify-center uppercase shrink-0">
                            {senderName ? senderName.charAt(0) : 'E'}
                          </div>
                          <h4 className={`text-xs truncate ${!em.is_read ? 'font-black text-slate-900' : 'font-bold text-slate-700'}`}>
                            {senderName}
                          </h4>
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {new Date(em.sent_at).toLocaleDateString('vi-VN')}
                        </span>
                      </div>

                      <div className={`text-xs truncate mt-1 ${!em.is_read ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}>
                        {em.subject || '(Không có tiêu đề)'}
                      </div>

                      <div className="text-[11px] text-slate-500 truncate leading-snug mt-0.5">
                        {em.body_text}
                      </div>
                    </div>
                  );
                })}
            </div>
            {renderPagination()}
          </div>
        )}
      </div>

      {/* DESKTOP 3-COLUMN VIEW */}
      <div className="hidden md:flex flex-col flex-1 min-h-0 overflow-hidden">
        {/* Top Bar */}
        <div className="bg-white border-b border-slate-200 pl-5 pr-14 py-2.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-1 h-5 bg-[#002060] rounded" />
            <h1 className="text-sm font-black text-slate-900 uppercase tracking-tight">HỘP THƯ EMAIL</h1>
            <span className="text-xs text-slate-400">|</span>
            {accounts.length > 0 ? (
              <div className="flex items-center gap-1.5 relative">
                <button
                  type="button"
                  onClick={() => setIsAccountMenuOpen((v) => !v)}
                  className="px-2.5 py-1 bg-white border border-slate-200 hover:border-slate-300 rounded text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="truncate max-w-[220px]">{account?.email}</span>
                  <span className="material-symbols-outlined text-[15px] text-slate-400">expand_more</span>
                </button>
                {isAccountMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setIsAccountMenuOpen(false)} />
                    <div className="absolute left-0 top-full mt-1 w-64 bg-white border border-slate-200 rounded shadow-lg z-40 py-1">
                      {accounts.map((acc) => {
                        const isCurrent = acc.id === account?.id;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={async () => {
                              setIsAccountMenuOpen(false);
                              if (isCurrent) return;
                              await setActiveEmailAccount(acc.id);
                              await loadAccountAndEmails(activeFolder);
                            }}
                            className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 cursor-pointer ${
                              isCurrent ? 'bg-blue-50 text-[#002060] font-bold' : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="truncate">{acc.email}</span>
                            {isCurrent && <span className="material-symbols-outlined text-[15px] text-[#002060]">check</span>}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              <button
                type="button"
                onClick={() => {
                  setCfgEmail('');
                  setCfgName('');
                  setCfgPassword('');
                  setCfgMailHost('');
                  setCfgSmtpPort('465');
                  setCfgImapPort('993');
                  setStatusMsg(null);
                  setIsSettingsOpen(true);
                }}
                className="px-2 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded text-[11px] font-semibold cursor-pointer"
                title="Thêm tài khoản Gmail mới"
              >
                + Thêm Gmail
              </button>
              {account && (
                <button
                  type="button"
                  onClick={() => setDeleteConfirmAccount({ id: account.id, email: account.email })}
                  className="px-2 py-1 bg-white border border-slate-200 hover:bg-red-50 hover:text-red-600 text-slate-500 rounded text-[11px] font-semibold cursor-pointer"
                  title="Xóa tài khoản đang chọn"
                >
                  Xóa
                </button>
              )}
            </div>
          ) : (
            <span className="text-xs text-slate-500 font-medium">Chưa cấu hình tài khoản</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncInbox()}
            className="px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <span className={`material-symbols-outlined text-[15px] ${syncing ? 'animate-spin' : ''}`}>sync</span>
            {syncing ? 'Đang đồng bộ...' : 'Đồng bộ hộp thư'}
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusMsg(null);
              setIsSettingsOpen(true);
            }}
            className="px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px]">settings</span>
            Cài đặt Gmail
          </button>
          <button
            type="button"
            onClick={() => {
              if (!account) {
                setStatusMsg({ type: 'err', text: 'Vui lòng cấu hình Gmail trước khi gửi thư.' });
                setIsSettingsOpen(true);
                return;
              }
              setIsComposeOpen(true);
            }}
            className="px-3 py-1.5 bg-[#002060] hover:bg-[#001744] text-white rounded text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <span className="material-symbols-outlined text-[15px]">edit_square</span>
            Soạn thư
          </button>
        </div>
      </div>

      {/* 3-Column Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Col 1: Folders */}
        <div className="w-48 bg-white border-r border-slate-200 p-2.5 space-y-1 shrink-0">
          {FOLDERS.map((f) => {
            const active = activeFolder === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setActiveFolder(f.key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  active ? 'bg-blue-50 text-[#002060] font-bold' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="material-symbols-outlined text-[17px]">{f.icon}</span>
                <span>{f.label}</span>
              </button>
            );
          })}
        </div>

        {/* Col 2: Email List */}
        <div className="w-80 bg-white border-r border-slate-200 flex flex-col min-h-0 shrink-0">
          <div className="p-2.5 border-b border-slate-200 space-y-2">
            <div className="relative">
              <span className="material-symbols-outlined text-[16px] text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2">search</span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tiêu đề, người nhận..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs focus:outline-none focus:border-primary"
              />
            </div>
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setFilterUnread(false)}
                className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${!filterUnread ? 'bg-blue-50 text-[#002060]' : 'text-slate-500 hover:bg-slate-100'}`}
              >
                Tất cả
              </button>
              <button
                type="button"
                onClick={() => setFilterUnread(true)}
                className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${filterUnread ? 'bg-blue-50 text-[#002060]' : 'text-slate-500 hover:bg-slate-100'}`}
              >
                Chưa đọc
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading && <div className="p-4 text-center text-xs text-slate-400">Đang tải...</div>}
            {!loading && filteredEmails.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-400">Chưa có thư nào trong mục này.</div>
            )}
            {!loading &&
              paginatedEmails.map((em) => {
                const isSel = selectedEmail?.id === em.id;
                return (
                  <div
                    key={em.id}
                    onClick={() => void handleSelectEmail(em)}
                    className={`p-3 cursor-pointer transition-colors ${
                      isSel ? 'bg-blue-50/70 border-l-2 border-l-[#002060]' : !em.is_read ? 'bg-blue-50/25 hover:bg-slate-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="text-xs font-bold text-slate-800 truncate">
                        {activeFolder === 'sent' ? `Đến: ${em.to_emails.join(', ')}` : em.from_name || em.from_email}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {new Date(em.sent_at).toLocaleDateString('vi-VN')}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-700 truncate">{em.subject || '(Không có tiêu đề)'}</div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">{em.body_text}</div>
                  </div>
                );
              })}
          </div>
          {renderPagination()}
        </div>

        {/* Col 3: Detail */}
        <div className="flex-1 bg-white flex flex-col min-w-0 overflow-y-auto p-5">
          {!selectedEmail ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-xs">
              <span className="material-symbols-outlined text-[40px] mb-2 text-slate-300">mark_email_read</span>
              Chọn một thư để xem nội dung chi tiết
            </div>
          ) : (
            <div className="space-y-4">
              <div className="border-b border-slate-200 pb-3">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base font-bold text-slate-900">{selectedEmail.subject || '(Không có tiêu đề)'}</h2>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openReply(selectedEmail, false)}
                      className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[14px]">reply</span>
                      Trả lời
                    </button>
                    <button
                      type="button"
                      onClick={() => openReply(selectedEmail, true)}
                      className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[14px]">reply_all</span>
                      Trả lời tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() => openForward(selectedEmail)}
                      className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[14px]">forward</span>
                      Chuyển tiếp
                    </button>
                    {activeFolder !== 'trash' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await moveEmailToFolder(selectedEmail.id, 'trash');
                          await loadAccountAndEmails(activeFolder);
                        }}
                        className="px-2 py-1 bg-white border border-slate-200 hover:bg-red-50 hover:text-red-600 text-slate-500 rounded text-[11px] font-semibold flex items-center cursor-pointer"
                        title="Chuyển vào thùng rác"
                      >
                        <span className="material-symbols-outlined text-[14px]">delete</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-2 text-xs text-slate-600 space-y-1">
                  <div>
                    <span className="font-semibold text-slate-800">Từ:</span> {selectedEmail.from_name ? `${selectedEmail.from_name} <${selectedEmail.from_email}>` : selectedEmail.from_email}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">Đến:</span> {selectedEmail.to_emails.join(', ')}
                  </div>
                  {selectedEmail.cc_emails?.length > 0 && (
                    <div>
                      <span className="font-semibold text-slate-800">CC:</span> {selectedEmail.cc_emails.join(', ')}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-400">
                    {new Date(selectedEmail.sent_at).toLocaleString('vi-VN')}
                  </div>
                </div>
              </div>
              {renderEmailBody(selectedEmail)}
            </div>
          )}
        </div>
      </div>
      </div>

      {/* Compose Modal */}
      {isComposeOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={handleSendEmail} className="bg-white rounded-md shadow-xl w-full max-w-2xl overflow-hidden border border-slate-200">
            <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-1 h-4 bg-[#002060] rounded" />
                <span className="text-xs font-black text-slate-900 uppercase tracking-wide">Soạn Email mới</span>
              </div>
              <button type="button" onClick={() => setIsComposeOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">Người nhận (cách nhau bởi dấu phẩy) *</label>
                  <button type="button" onClick={() => setShowCcBcc((v) => !v)} className="text-primary font-semibold hover:underline cursor-pointer">
                    {showCcBcc ? 'Ẩn CC/BCC' : 'Thêm CC/BCC'}
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={toInput}
                  onChange={(e) => setToInput(e.target.value)}
                  placeholder="vd: khachhang@gmail.com, doita@company.vn"
                  className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                />
              </div>
              {showCcBcc && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={ccInput}
                    onChange={(e) => setCcInput(e.target.value)}
                    placeholder="CC: ..."
                    className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                  />
                  <input
                    type="text"
                    value={bccInput}
                    onChange={(e) => setBccInput(e.target.value)}
                    placeholder="BCC: ..."
                    className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tiêu đề</label>
                <input
                  type="text"
                  value={subjectInput}
                  onChange={(e) => setSubjectInput(e.target.value)}
                  placeholder="Nhập tiêu đề email..."
                  className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nội dung</label>
                <textarea
                  rows={8}
                  value={bodyInput}
                  onChange={(e) => setBodyInput(e.target.value)}
                  placeholder="Nhập nội dung email..."
                  className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary resize-y"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button type="button" onClick={() => setIsComposeOpen(false)} className="px-3 py-1.5 border border-slate-200 rounded text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">
                Hủy
              </button>
              <button type="submit" disabled={sending} className="px-4 py-1.5 bg-[#002060] text-white rounded text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[15px]">send</span>
                {sending ? 'Đang gửi...' : 'Gửi Email'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Gmail Settings Modal */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveConfig} className="bg-white rounded-md shadow-xl w-full max-w-md overflow-hidden border border-slate-200">
            <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-1 h-4 bg-[#002060] rounded" />
                <span className="text-xs font-black text-slate-900 uppercase tracking-wide">Cấu hình Gmail</span>
              </div>
              <button type="button" onClick={() => setIsSettingsOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">Kết nối nhanh bằng Google (OAuth 2.0)</span>
                  {account && (
                    <button
                      type="button"
                      onClick={async () => {
                        await disconnectMyEmailAccount();
                        setAccount(null);
                        setCfgEmail('');
                        setCfgName('');
                        setCfgPassword('');
                        setStatusMsg({ type: 'ok', text: 'Đã ngắt kết nối. Bạn có thể chọn hoặc nhập mail khác.' });
                      }}
                      className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                    >
                      Ngắt kết nối / Đổi mail khác
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await getGmailOAuthUrl('');
                    if (res.error || !res.url) {
                      setStatusMsg({ type: 'err', text: res.error || 'Không tạo được link đăng nhập Google.' });
                      return;
                    }
                    await openExternalUrl(res.url);
                    setIsWaitingOAuth(true);
                    setStatusMsg({ type: 'ok', text: 'Đang chờ bạn xác nhận trên trình duyệt... App sẽ tự động cập nhật ngay khi xong.' });
                  }}
                  className="w-full py-2 px-3 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 rounded font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px] text-[#002060]">login</span>
                  Đăng nhập bằng Google (Không cần mật khẩu ứng dụng)
                </button>
              </div>
              <div className="relative flex py-1 items-center">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-2 text-[10px] font-semibold text-slate-400 uppercase">Hoặc kết nối Email công ty (IMAP/SMTP)</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email công ty *</label>
                  <input
                    type="email"
                    required
                    value={cfgEmail}
                    onChange={(e) => setCfgEmail(e.target.value)}
                    placeholder="tenban@congty.com"
                    className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tên hiển thị</label>
                  <input
                    type="text"
                    value={cfgName}
                    onChange={(e) => setCfgName(e.target.value)}
                    placeholder="Nguyễn Văn A - TITSMART"
                    className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mật khẩu email *</label>
                <input
                  type="password"
                  required
                  value={cfgPassword}
                  onChange={(e) => setCfgPassword(e.target.value)}
                  placeholder="Nhập mật khẩu hộp thư"
                  className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Máy chủ Mail (IMAP/SMTP) *</label>
                  <input
                    type="text"
                    required
                    value={cfgMailHost}
                    onChange={(e) => setCfgMailHost(e.target.value)}
                    placeholder="mail90168.maychuemail.com"
                    className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Cổng SMTP</label>
                  <input
                    type="number"
                    value={cfgSmtpPort}
                    onChange={(e) => setCfgSmtpPort(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Cổng IMAP</label>
                  <input
                    type="number"
                    value={cfgImapPort}
                    onChange={(e) => setCfgImapPort(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
              {statusMsg && (
                <div className={`p-2 rounded text-[11px] font-semibold ${statusMsg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                  {statusMsg.text}
                </div>
              )}
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={testing}
                onClick={handleTestConnection}
                className="px-3 py-1.5 bg-white border border-slate-300 rounded text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                {testing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setIsSettingsOpen(false)} className="px-3 py-1.5 border border-slate-200 rounded text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer">
                  Đóng
                </button>
                <button type="submit" disabled={savingCfg} className="px-4 py-1.5 bg-[#002060] text-white rounded text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer">
                  {savingCfg ? 'Đang lưu...' : 'Lưu cấu hình'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* In-app Delete Account Confirm Modal */}
      {deleteConfirmAccount && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200/80">
            <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[20px] text-rose-600">delete_forever</span>
                <span className="text-sm font-bold text-slate-800">Xác nhận xóa tài khoản</span>
              </div>
              <button type="button" onClick={() => setDeleteConfirmAccount(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-lg hover:bg-slate-200/60 transition-colors">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="p-5 text-[13px] text-slate-700 leading-relaxed">
              Bạn có chắc chắn muốn xóa tài khoản <strong className="text-slate-900">{deleteConfirmAccount.email}</strong> khỏi phần mềm?
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmAccount(null)}
                className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-lg text-xs font-bold hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = deleteConfirmAccount.id;
                  setDeleteConfirmAccount(null);
                  await deleteEmailAccount(targetId);
                  await loadAccountAndEmails(activeFolder);
                }}
                className="px-4 py-2 bg-rose-600 text-white rounded-lg text-xs font-bold hover:bg-rose-700 transition-colors cursor-pointer"
              >
                Xóa tài khoản
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-app Error Modal */}
      {errorModalMsg && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200/80">
            <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[20px] text-rose-600">error</span>
                <span className="text-sm font-bold text-slate-800">Thông báo lỗi</span>
              </div>
              <button type="button" onClick={() => setErrorModalMsg(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-lg hover:bg-slate-200/60 transition-colors">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="p-5 text-[13px] text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
              {errorModalMsg}
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setErrorModalMsg(null)}
                className="px-4 py-2 bg-[#002060] text-white rounded-lg text-xs font-bold hover:bg-[#00184a] transition-colors cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
