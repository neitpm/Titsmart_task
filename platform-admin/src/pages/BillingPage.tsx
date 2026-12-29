import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  CreditCard,
  Play,
  PlusCircle,
  QrCode,
  RefreshCw,
  Save,
  Settings2,
  Webhook,
  X,
} from 'lucide-react';
import { platformApi } from '../services/platformApi';
import {
  CompanySubscriptionItem,
  PaymentWebhookLogItem,
  PlatformBillingSettings,
  PlatformCompany,
  SubscriptionInvoiceItem,
} from '../types/platform';
import { formatCurrencyVND, formatDateVN, StatusBadge } from '../components/StatusBadge';

const BANK_OPTIONS = [
  { code: 'MB', label: 'MB Bank (Ngân hàng Quân đội)' },
  { code: 'VCB', label: 'Vietcombank' },
  { code: 'TCB', label: 'Techcombank' },
  { code: 'ACB', label: 'ACB' },
  { code: 'BIDV', label: 'BIDV' },
  { code: 'ICB', label: 'VietinBank' },
  { code: 'VPB', label: 'VPBank' },
  { code: 'TPB', label: 'TPBank' },
];

export const BillingPage: React.FC = () => {
  const [companies, setCompanies] = useState<PlatformCompany[]>([]);
  const [subscriptions, setSubscriptions] = useState<CompanySubscriptionItem[]>([]);
  const [invoices, setInvoices] = useState<SubscriptionInvoiceItem[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<PaymentWebhookLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [savingBilling, setSavingBilling] = useState(false);
  const [runningCron, setRunningCron] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // VietQR & SePay configuration
  const [billingSettings, setBillingSettings] = useState<PlatformBillingSettings>({
    id: 'default',
    bank_id: 'MB',
    account_no: '',
    account_name: 'CONG TY CO PHAN TITSMART',
    sepay_webhook_secret: '',
    grace_period_days: 3,
    reminder_days_before: 7,
  });
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Create invoice form
  const [invoiceCompanyId, setInvoiceCompanyId] = useState('');
  const [invoicePeriodMonths, setInvoicePeriodMonths] = useState(12);
  const [invoiceAmountVnd, setInvoiceAmountVnd] = useState(14400000);
  const [invoiceNote, setInvoiceNote] = useState('');
  const [creatingInvoice, setCreatingInvoice] = useState(false);

  // Preview QR modal
  const [qrModalInvoice, setQrModalInvoice] = useState<SubscriptionInvoiceItem | null>(null);

  // Direct manual subscription record
  const [companyId, setCompanyId] = useState('');
  const [planName, setPlanName] = useState('standard');
  const [maxUsers, setMaxUsers] = useState(25);
  const [priceVnd, setPriceVnd] = useState(12000000);
  const [billingCycle, setBillingCycle] = useState('yearly');
  const [expiresAt, setExpiresAt] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [note, setNote] = useState('');

  const webhookUrl = `${
    import.meta.env.VITE_SUPABASE_URL || 'https://nvdonaaxbtqjfmxtlgzb.supabase.co'
  }/functions/v1/sepay-webhook`;

  const loadData = async () => {
    setLoading(true);
    try {
      const [compRes, subRes, settingsRes, invRes] = await Promise.all([
        platformApi.getCompanies(),
        platformApi.getSubscriptions(),
        platformApi.getBillingSettings(),
        platformApi.getBillingInvoices(),
      ]);
      const list = compRes.companies || [];
      setCompanies(list);
      setSubscriptions(subRes.subscriptions || []);
      if (settingsRes.settings) {
        setBillingSettings(settingsRes.settings);
      }
      setInvoices(invRes.invoices || []);
      setWebhookLogs(invRes.webhookLogs || []);
      if (!companyId && list[0]?.id) {
        setCompanyId(list[0].id);
      }
      if (!invoiceCompanyId && list[0]?.id) {
        setInvoiceCompanyId(list[0].id);
      }
    } catch (err: any) {
      setMessage({ text: err?.message || 'Không tải được dữ liệu gói cước & hóa đơn.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleSaveBillingSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBilling(true);
    setMessage(null);
    try {
      const res = await platformApi.updateBillingSettings(billingSettings);
      if (res.settings) setBillingSettings(res.settings);
      setMessage({ text: 'Đã lưu cấu hình VietQR & SePay Webhook.', type: 'success' });
    } catch (err: any) {
      setMessage({ text: err?.message || 'Không lưu được cấu hình VietQR.', type: 'error' });
    } finally {
      setSavingBilling(false);
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceCompanyId) return;
    setCreatingInvoice(true);
    setMessage(null);
    try {
      const company = companies.find((c) => c.id === invoiceCompanyId);
      const res = await platformApi.createCompanyInvoice(invoiceCompanyId, {
        period_months: invoicePeriodMonths,
        amount_vnd: Number(invoiceAmountVnd) || 0,
        plan_name: company?.plan || 'standard',
        note: invoiceNote.trim() || undefined,
      });
      setInvoiceNote('');
      setMessage({
        text: `Đã tạo hóa đơn ${res.invoice.invoice_code} (${formatCurrencyVND(res.invoice.amount_vnd)}).`,
        type: 'success',
      });
      setQrModalInvoice({
        ...res.invoice,
        company: company
          ? { id: company.id, code: company.code, name: company.name }
          : undefined,
      });
      await loadData();
    } catch (err: any) {
      setMessage({ text: err?.message || 'Không tạo được hóa đơn VietQR.', type: 'error' });
    } finally {
      setCreatingInvoice(false);
    }
  };

  const handleMarkInvoicePaid = async (inv: SubscriptionInvoiceItem) => {
    setMarkingId(inv.id);
    setMessage(null);
    try {
      const res = await platformApi.markInvoicePaid(inv.id);
      setMessage({
        text: `Đã xác nhận thu tiền hóa đơn ${inv.invoice_code} — gia hạn đến ${formatDateVN(res.new_expiry_date)}.`,
        type: 'success',
      });
      if (qrModalInvoice?.id === inv.id) {
        setQrModalInvoice(null);
      }
      await loadData();
    } catch (err: any) {
      setMessage({ text: err?.message || 'Không xác nhận thu tiền được.', type: 'error' });
    } finally {
      setMarkingId(null);
    }
  };

  const handleCancelInvoice = async (inv: SubscriptionInvoiceItem) => {
    if (!window.confirm(`Hủy hóa đơn ${inv.invoice_code}?`)) return;
    setMarkingId(inv.id);
    setMessage(null);
    try {
      await platformApi.cancelInvoice(inv.id);
      setMessage({
        text: `Đã hủy hóa đơn ${inv.invoice_code}.`,
        type: 'success',
      });
      if (qrModalInvoice?.id === inv.id) {
        setQrModalInvoice(null);
      }
      await loadData();
    } catch (err: any) {
      setMessage({ text: err?.message || 'Không hủy được hóa đơn.', type: 'error' });
    } finally {
      setMarkingId(null);
    }
  };

  const handleRunCron = async () => {
    setRunningCron(true);
    setMessage(null);
    try {
      const res = await platformApi.runSubscriptionCron();
      setMessage({
        text: `Đã chạy kiểm tra hạn (${res.checked_date}): gửi ${res.reminders_count} nhắc hạn, tự khóa ${res.expired_count} công ty quá hạn.`,
        type: 'success',
      });
      await loadData();
    } catch (err: any) {
      setMessage({ text: err?.message || 'Không chạy được cron kiểm tra hạn.', type: 'error' });
    } finally {
      setRunningCron(false);
    }
  };

  const handleRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId) return;
    setSubmitting(true);
    setMessage(null);
    try {
      await platformApi.updateCompanyStatus(companyId, {
        status: 'active',
        plan: planName,
        max_users: Number(maxUsers) || 25,
        price_vnd: Number(priceVnd) || 0,
        billing_cycle: billingCycle,
        expires_at: expiresAt || null,
        note: note.trim() || 'Gia hạn / thanh toán thuê bao',
        record_subscription: true,
      });
      setNote('');
      setMessage({ text: 'Đã ghi nhận thanh toán & gia hạn thuê bao thành công.', type: 'success' });
      await loadData();
    } catch (err: any) {
      setMessage({ text: err?.message || 'Lỗi ghi nhận thanh toán.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const renderInvoiceStatus = (inv: SubscriptionInvoiceItem) => {
    if (inv.status === 'paid') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          {inv.payment_source === 'sepay_webhook' ? 'Đã thu tự động' : 'Thu thủ công'}
        </span>
      );
    }
    if (inv.status === 'cancelled') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
          Đã hủy
        </span>
      );
    }
    if (inv.status === 'expired') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          Quá hạn TT
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
        Chờ thanh toán
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Gói cước, VietQR &amp; Thu phí Tự động</h2>
          <p className="text-xs text-slate-500">
            Cấu hình tài khoản nhận VietQR / SePay, phát hành hóa đơn tự động mở khóa và theo dõi thuê bao toàn sàn
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={runningCron}
            onClick={() => void handleRunCron()}
            className="h-9 px-3 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-900 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{runningCron ? 'Đang kiểm tra...' : 'Chạy nhắc hạn & quá hạn'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`p-3 rounded-lg border text-xs font-semibold ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* 1. Cấu hình Tài khoản nhận VietQR & SePay */}
      <form
        onSubmit={handleSaveBillingSettings}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Settings2 className="w-4 h-4 text-[#002060]" />
            <span>Cấu hình VietQR &amp; SePay Webhook</span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <Webhook className="w-3.5 h-3.5 text-slate-400" />
            <code className="px-2 py-0.5 bg-slate-100 rounded border border-slate-200 font-mono text-slate-700 max-w-[320px] truncate">
              {webhookUrl}
            </code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(webhookUrl);
                setCopiedWebhook(true);
                setTimeout(() => setCopiedWebhook(false), 1800);
              }}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>{copiedWebhook ? 'Đã chép' : 'Copy URL'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Ngân hàng (Mã VietQR)</label>
            <select
              value={billingSettings.bank_id}
              onChange={(e) => setBillingSettings((prev) => ({ ...prev, bank_id: e.target.value }))}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
            >
              {BANK_OPTIONS.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.code} — {b.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Số tài khoản nhận tiền</label>
            <input
              value={billingSettings.account_no}
              onChange={(e) => setBillingSettings((prev) => ({ ...prev, account_no: e.target.value }))}
              placeholder="VD: 0987654321"
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tên chủ tài khoản</label>
            <input
              value={billingSettings.account_name}
              onChange={(e) => setBillingSettings((prev) => ({ ...prev, account_name: e.target.value }))}
              placeholder="CONG TY CO PHAN TITSMART"
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs uppercase outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              SePay API Key / Webhook Secret
            </label>
            <input
              type="password"
              value={billingSettings.sepay_webhook_secret}
              onChange={(e) =>
                setBillingSettings((prev) => ({ ...prev, sepay_webhook_secret: e.target.value }))
              }
              placeholder="Khớp header Authorization: Apikey <secret>"
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nhắc hạn trước (ngày)
            </label>
            <input
              type="number"
              min={1}
              max={60}
              value={billingSettings.reminder_days_before}
              onChange={(e) =>
                setBillingSettings((prev) => ({
                  ...prev,
                  reminder_days_before: Number(e.target.value) || 7,
                }))
              }
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Gia hạn ân hạn trước khi khóa (ngày)
            </label>
            <input
              type="number"
              min={0}
              max={90}
              value={billingSettings.grace_period_days}
              onChange={(e) =>
                setBillingSettings((prev) => ({
                  ...prev,
                  grace_period_days: Number(e.target.value) || 0,
                }))
              }
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingBilling}
            className="h-9 px-4 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingBilling ? 'Đang lưu...' : 'Lưu cấu hình VietQR'}</span>
          </button>
        </div>
      </form>

      {/* 2. Tạo Hóa đơn Gia hạn (VietQR) */}
      <form
        onSubmit={handleCreateInvoice}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <QrCode className="w-4 h-4 text-[#002060]" />
          <span>Tạo Hóa đơn Gia hạn (VietQR tự động)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Công ty</label>
            <select
              required
              value={invoiceCompanyId}
              onChange={(e) => setInvoiceCompanyId(e.target.value)}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  [{c.code}] {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Thời hạn gia hạn</label>
            <select
              value={invoicePeriodMonths}
              onChange={(e) => {
                const m = Number(e.target.value) || 12;
                setInvoicePeriodMonths(m);
                setInvoiceAmountVnd(m * 1200000);
              }}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
            >
              <option value={1}>1 tháng</option>
              <option value={3}>3 tháng</option>
              <option value={6}>6 tháng</option>
              <option value={12}>12 tháng (1 năm)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Số tiền hóa đơn (VNĐ)</label>
            <input
              type="number"
              min={0}
              step={10000}
              required
              value={invoiceAmountVnd}
              onChange={(e) => setInvoiceAmountVnd(Number(e.target.value) || 0)}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú</label>
            <input
              value={invoiceNote}
              onChange={(e) => setInvoiceNote(e.target.value)}
              placeholder="VD: Gia hạn gói Standard..."
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creatingInvoice || !invoiceCompanyId}
            className="h-9 px-5 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <QrCode className="w-4 h-4" />
            <span>{creatingInvoice ? 'Đang phát hành...' : 'Tạo hóa đơn & Sinh mã VietQR'}</span>
          </button>
        </div>
      </form>

      {/* 3. Bảng Hóa đơn Thuê bao */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Danh sách Hóa đơn Gia hạn ({invoices.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Mã HĐ</th>
                <th className="py-3 px-4">Công ty</th>
                <th className="py-3 px-4">Kỳ hạn</th>
                <th className="py-3 px-4 text-right">Số tiền</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Mã GD ngân hàng</th>
                <th className="py-3 px-4">Hạn TT / Ngày thu</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono font-bold text-[#002060]">{inv.invoice_code}</td>
                  <td className="py-3 px-4">
                    <div className="font-bold text-slate-900">{inv.company?.name || inv.company_id}</div>
                    <div className="text-[11px] font-mono text-slate-500">{inv.company?.code}</div>
                  </td>
                  <td className="py-3 px-4 font-mono">{inv.period_months} tháng</td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                    {formatCurrencyVND(inv.amount_vnd)}
                  </td>
                  <td className="py-3 px-4">{renderInvoiceStatus(inv)}</td>
                  <td className="py-3 px-4 font-mono text-slate-600">{inv.payment_reference || '—'}</td>
                  <td className="py-3 px-4 font-mono text-slate-600">
                    {inv.paid_at ? formatDateVN(inv.paid_at) : formatDateVN(inv.due_date)}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                    {inv.vietqr_url && (
                      <button
                        type="button"
                        onClick={() => setQrModalInvoice(inv)}
                        className="h-7 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <QrCode className="w-3 h-3" />
                        <span>Xem QR</span>
                      </button>
                    )}
                    {inv.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={markingId === inv.id}
                          onClick={() => void handleMarkInvoicePaid(inv)}
                          className="h-7 px-2.5 rounded bg-emerald-700 hover:bg-emerald-800 text-[11px] font-bold text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{markingId === inv.id ? 'Đang xử lý...' : 'Xác nhận đã thu'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={markingId === inv.id}
                          onClick={() => void handleCancelInvoice(inv)}
                          className="h-7 px-2.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <span>Hủy</span>
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && invoices.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Chưa có hóa đơn VietQR nào được phát hành.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Form ghi nhận gia hạn thủ công trực tiếp */}
      <form onSubmit={handleRenew} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <PlusCircle className="w-4 h-4 text-[#002060]" />
          <span>Ghi nhận Gia hạn Trực tiếp (Không qua hóa đơn)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Công ty</label>
            <select
              required
              value={companyId}
              onChange={(e) => {
                const cid = e.target.value;
                setCompanyId(cid);
                const found = companies.find((c) => c.id === cid);
                if (found) {
                  setPlanName(found.plan || 'standard');
                  setMaxUsers(found.max_users || 25);
                }
              }}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  [{c.code}] {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Gói cước</label>
            <select
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
            >
              <option value="trial">Trial</option>
              <option value="standard">Standard</option>
              <option value="professional">Professional</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Chu kỳ</label>
            <select
              value={billingCycle}
              onChange={(e) => setBillingCycle(e.target.value)}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
            >
              <option value="monthly">Hàng tháng</option>
              <option value="quarterly">Hàng quý</option>
              <option value="yearly">Hàng năm</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Số tiền thanh toán (VNĐ)</label>
            <input
              type="number"
              min={0}
              step={100000}
              value={priceVnd}
              onChange={(e) => setPriceVnd(Number(e.target.value) || 0)}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Giới hạn User mới</label>
            <input
              type="number"
              min={1}
              value={maxUsers}
              onChange={(e) => setMaxUsers(Number(e.target.value) || 1)}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Gia hạn đến ngày</label>
            <input
              type="date"
              required
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú giao dịch / Số hóa đơn</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Đã nhận CK VCB gia hạn 12 tháng gói Standard..."
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !companyId}
            className="h-9 px-5 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <CreditCard className="w-4 h-4" />
            <span>{submitting ? 'Đang xử lý...' : 'Xác nhận Gia hạn & Mở khóa'}</span>
          </button>
        </div>
      </form>

      {/* 5. Bảng lịch sử thuê bao & Webhook logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-bold text-slate-900">
              Lịch sử Gói cước &amp; Gia hạn ({subscriptions.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Công ty</th>
                  <th className="py-3 px-4">Gói</th>
                  <th className="py-3 px-4 text-right">Số tiền</th>
                  <th className="py-3 px-4">Hiệu lực</th>
                  <th className="py-3 px-4">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {subscriptions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{s.companies?.name || s.company_id}</div>
                      <div className="text-[11px] font-mono text-slate-500">{s.companies?.code}</div>
                    </td>
                    <td className="py-3 px-4 uppercase font-bold text-[#002060]">{s.plan_name}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">
                      {formatCurrencyVND(s.price_vnd)}
                    </td>
                    <td className="py-3 px-4 font-mono">
                      {formatDateVN(s.starts_at)} &rarr; {formatDateVN(s.expires_at)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={s.status} />
                    </td>
                  </tr>
                ))}
                {!loading && subscriptions.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Chưa có bản ghi thanh toán nào.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-bold text-slate-900">
              Nhật ký Webhook SePay gần đây ({webhookLogs.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Thời gian</th>
                  <th className="py-3 px-4">Mã HĐ</th>
                  <th className="py-3 px-4 text-right">Số tiền</th>
                  <th className="py-3 px-4">Kết quả</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {webhookLogs.map((w) => (
                  <tr key={w.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-[11px]">{formatDateVN(w.created_at)}</td>
                    <td className="py-3 px-4 font-mono font-bold">{w.extracted_invoice_code || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono">
                      {formatCurrencyVND(w.transfer_amount || 0)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-800">{w.processing_status}</div>
                      {w.processing_message && (
                        <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                          {w.processing_message}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {!loading && webhookLogs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Chưa nhận callback nào từ SePay Webhook.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal Preview VietQR */}
      {qrModalInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#002060] text-white flex items-center justify-between">
              <div>
                <h4 className="text-sm font-extrabold">Mã VietQR — {qrModalInvoice.invoice_code}</h4>
                <p className="text-[11px] text-slate-200">
                  {qrModalInvoice.company?.name || qrModalInvoice.company_id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrModalInvoice(null)}
                className="p-1 rounded hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              {qrModalInvoice.vietqr_url ? (
                <div className="flex justify-center bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <img
                    src={qrModalInvoice.vietqr_url}
                    alt={qrModalInvoice.invoice_code}
                    className="max-h-72 object-contain"
                  />
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800">
                  Chưa cấu hình Số tài khoản nhận tiền ở mục Cấu hình VietQR phía trên.
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 bg-slate-50 rounded-xl p-3 border border-slate-200">
                <div>
                  <span className="text-slate-500">Số tiền:</span>
                  <div className="font-mono font-bold text-slate-900">
                    {formatCurrencyVND(qrModalInvoice.amount_vnd)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Nội dung CK:</span>
                  <div className="font-mono font-bold text-[#002060]">{qrModalInvoice.invoice_code}</div>
                </div>
                <div>
                  <span className="text-slate-500">Ngân hàng:</span>
                  <div className="font-semibold">{qrModalInvoice.bank_id || billingSettings.bank_id}</div>
                </div>
                <div>
                  <span className="text-slate-500">STK:</span>
                  <div className="font-mono font-semibold">
                    {qrModalInvoice.account_no || billingSettings.account_no || 'Chưa thiết lập'}
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                {qrModalInvoice.status === 'pending' && (
                  <button
                    type="button"
                    disabled={markingId === qrModalInvoice.id}
                    onClick={() => void handleMarkInvoicePaid(qrModalInvoice)}
                    className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Xác nhận đã thu thủ công</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQrModalInvoice(null)}
                  className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
