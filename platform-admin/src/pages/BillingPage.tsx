import React, { useEffect, useMemo, useState } from 'react';
import { platformApi } from '../services/platformApi';
import {
  CompanySubscriptionItem,
  PaymentWebhookLogItem,
  PlatformBillingSettings,
  PlatformCompany,
  SubscriptionInvoiceItem,
} from '../types/platform';
import { formatCurrencyVND, formatDateVN, StatusBadge } from '../components/StatusBadge';
import { PlatformSelect } from '../components/PlatformSelect';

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
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<string>('ALL');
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

  const companyOptions = useMemo(
    () =>
      companies.map((c) => ({
        value: c.id,
        label: `[${c.code}] ${c.name}`,
        subLabel: c.admin_email,
      })),
    [companies]
  );

  const filteredInvoices = useMemo(() => {
    if (invoiceStatusFilter === 'ALL') return invoices;
    return invoices.filter((inv) => inv.status === invoiceStatusFilter);
  }, [invoices, invoiceStatusFilter]);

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
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D] whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
          {inv.payment_source === 'sepay_webhook' ? 'Đã thu tự động' : 'Thu thủ công'}
        </span>
      );
    }
    if (inv.status === 'cancelled') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52525B] whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-[#52525B]" />
          Đã hủy
        </span>
      );
    }
    if (inv.status === 'expired') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#BA1A1A] whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-[#BA1A1A]" />
          Quá hạn TT
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309] whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-[#B45309]" />
        Chờ thanh toán
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-headline text-xl font-bold text-[#18181B]">
            Gói cước, VietQR &amp; Thu phí Tự động
          </h2>
          <p className="text-xs text-[#52525B] mt-0.5">
            Cấu hình tài khoản nhận VietQR / SePay, phát hành hóa đơn tự động mở khóa và theo dõi thuê bao toàn sàn
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={runningCron}
            onClick={() => void handleRunCron()}
            className="h-9 px-3 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#B45309] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]">play_arrow</span>
            <span>{runningCron ? 'Đang kiểm tra...' : 'Chạy nhắc hạn & quá hạn'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="h-9 px-3 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#18181B] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span className={`material-symbols-outlined text-[16px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`p-3 rounded-md bg-white border border-[#D4D4D8] border-l-4 text-xs font-semibold ${
            message.type === 'success'
              ? 'border-l-[#15803D] text-[#15803D]'
              : 'border-l-[#BA1A1A] text-[#BA1A1A]'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* 1. Cấu hình Tài khoản nhận VietQR & SePay */}
      <form
        onSubmit={handleSaveBillingSettings}
        className="bg-white border border-[#D4D4D8] rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E4E4E7]">
          <div className="flex items-center gap-2 font-headline text-sm font-bold text-[#18181B]">
            <span className="material-symbols-outlined text-[18px] text-[#2D4A6E]">tune</span>
            <span>Cấu hình VietQR &amp; SePay Webhook</span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-[11px] text-[#52525B] w-full lg:w-auto min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-1 sm:flex-initial">
              <span className="material-symbols-outlined text-[16px] text-[#2D4A6E] shrink-0">webhook</span>
              <code className="px-2 py-1 bg-[#F9FAFB] rounded border border-[#D4D4D8] font-mono text-[#18181B] w-full sm:max-w-[320px] min-w-0 break-all sm:truncate">
                {webhookUrl}
              </code>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(webhookUrl);
                setCopiedWebhook(true);
                setTimeout(() => setCopiedWebhook(false), 1800);
              }}
              className="px-2.5 py-1 rounded border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] font-semibold text-[#18181B] inline-flex items-center justify-center gap-1 cursor-pointer shrink-0 self-start sm:self-auto"
            >
              <span className="material-symbols-outlined text-[14px]">content_copy</span>
              <span>{copiedWebhook ? 'Đã chép' : 'Copy URL'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">
              Ngân hàng (Mã VietQR)
            </label>
            <PlatformSelect
              value={billingSettings.bank_id}
              onChange={(val) => setBillingSettings((prev) => ({ ...prev, bank_id: val }))}
              options={BANK_OPTIONS.map((b) => ({
                value: b.code,
                label: `${b.code} — ${b.label}`,
              }))}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">
              Số tài khoản nhận tiền
            </label>
            <input
              value={billingSettings.account_no}
              onChange={(e) => setBillingSettings((prev) => ({ ...prev, account_no: e.target.value }))}
              placeholder="VD: 0987654321"
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">
              Tên chủ tài khoản
            </label>
            <input
              value={billingSettings.account_name}
              onChange={(e) => setBillingSettings((prev) => ({ ...prev, account_name: e.target.value }))}
              placeholder="CONG TY CO PHAN TITSMART"
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs uppercase text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">
              SePay API Key / Webhook Secret
            </label>
            <input
              type="password"
              value={billingSettings.sepay_webhook_secret}
              onChange={(e) =>
                setBillingSettings((prev) => ({ ...prev, sepay_webhook_secret: e.target.value }))
              }
              placeholder="Khớp header Authorization: Apikey <secret>"
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">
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
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">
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
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingBilling}
            className="h-9 px-4 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]">save</span>
            <span>{savingBilling ? 'Đang lưu...' : 'Lưu cấu hình VietQR'}</span>
          </button>
        </div>
      </form>

      {/* 2. Tạo Hóa đơn Gia hạn (VietQR) */}
      <form
        onSubmit={handleCreateInvoice}
        className="bg-white border border-[#D4D4D8] rounded-lg p-5 space-y-4"
      >
        <div className="flex items-center gap-2 font-headline text-sm font-bold text-[#18181B] pb-3 border-b border-[#E4E4E7]">
          <span className="material-symbols-outlined text-[18px] text-[#932616]">qr_code_2</span>
          <span>Tạo Hóa đơn Gia hạn (VietQR tự động)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">Công ty</label>
            <PlatformSelect
              searchable
              value={invoiceCompanyId}
              onChange={setInvoiceCompanyId}
              options={companyOptions}
              placeholder="Chọn công ty..."
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">Thời hạn gia hạn</label>
            <PlatformSelect
              value={String(invoicePeriodMonths)}
              onChange={(val) => {
                const m = Number(val) || 12;
                setInvoicePeriodMonths(m);
                setInvoiceAmountVnd(m * 1200000);
              }}
              options={[
                { value: '1', label: '1 tháng' },
                { value: '3', label: '3 tháng' },
                { value: '6', label: '6 tháng' },
                { value: '12', label: '12 tháng (1 năm)' },
              ]}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">
              Số tiền hóa đơn (VNĐ)
            </label>
            <input
              type="number"
              min={0}
              step={10000}
              required
              value={invoiceAmountVnd}
              onChange={(e) => setInvoiceAmountVnd(Number(e.target.value) || 0)}
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">Ghi chú</label>
            <input
              value={invoiceNote}
              onChange={(e) => setInvoiceNote(e.target.value)}
              placeholder="VD: Gia hạn gói Standard..."
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creatingInvoice || !invoiceCompanyId}
            className="h-9 px-5 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]">qr_code_2</span>
            <span>{creatingInvoice ? 'Đang phát hành...' : 'Tạo hóa đơn & Sinh mã VietQR'}</span>
          </button>
        </div>
      </form>

      {/* 3. Bảng Hóa đơn Thuê bao */}
      <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-[#D4D4D8] bg-[#F9FAFB] flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-headline text-sm font-bold text-[#18181B]">
            Danh sách Hóa đơn Gia hạn ({filteredInvoices.length})
          </h3>
          <PlatformSelect
            value={invoiceStatusFilter}
            onChange={setInvoiceStatusFilter}
            className="w-48"
            options={[
              { value: 'ALL', label: `Tất cả trạng thái (${invoices.length})` },
              { value: 'pending', label: 'Chờ thanh toán' },
              { value: 'paid', label: 'Đã thu tiền' },
              { value: 'cancelled', label: 'Đã hủy' },
              { value: 'expired', label: 'Quá hạn TT' },
            ]}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F9FAFB] text-[#52525B] font-semibold border-b border-[#E4E4E7]">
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
            <tbody className="divide-y divide-[#E4E4E7]">
              {filteredInvoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-[#F9FAFB]">
                  <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#2D4A6E]">
                    {inv.invoice_code}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#18181B]">{inv.company?.name || inv.company_id}</div>
                    <div className="text-[11px] font-mono text-[#52525B]">{inv.company?.code}</div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">{inv.period_months} tháng</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#18181B]">
                    {formatCurrencyVND(inv.amount_vnd)}
                  </td>
                  <td className="py-3 px-4">{renderInvoiceStatus(inv)}</td>
                  <td className="py-3 px-4 font-mono text-[#52525B]">{inv.payment_reference || '—'}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-[#52525B]">
                    {inv.paid_at ? formatDateVN(inv.paid_at) : formatDateVN(inv.due_date)}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                    {inv.vietqr_url && (
                      <button
                        type="button"
                        onClick={() => setQrModalInvoice(inv)}
                        className="h-7 px-2.5 rounded border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-[11px] font-semibold text-[#18181B] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[14px]">qr_code_2</span>
                        <span>Xem QR</span>
                      </button>
                    )}
                    {inv.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={markingId === inv.id}
                          onClick={() => void handleMarkInvoicePaid(inv)}
                          className="h-7 px-2.5 rounded bg-[#15803D] hover:bg-[#166534] text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <span className="material-symbols-outlined text-[14px]">check_circle</span>
                          <span>{markingId === inv.id ? 'Đang xử lý...' : 'Xác nhận đã thu'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={markingId === inv.id}
                          onClick={() => void handleCancelInvoice(inv)}
                          className="h-7 px-2.5 rounded border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-[11px] font-semibold text-[#BA1A1A] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <span>Hủy</span>
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && filteredInvoices.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#52525B]">
                    Chưa có hóa đơn VietQR nào phù hợp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Form ghi nhận gia hạn thủ công trực tiếp */}
      <form onSubmit={handleRenew} className="bg-white border border-[#D4D4D8] rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2 font-headline text-sm font-bold text-[#18181B] pb-3 border-b border-[#E4E4E7]">
          <span className="material-symbols-outlined text-[18px] text-[#2D4A6E]">add_card</span>
          <span>Ghi nhận Gia hạn Trực tiếp (Không qua hóa đơn)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">Công ty</label>
            <PlatformSelect
              searchable
              value={companyId}
              onChange={(cid) => {
                setCompanyId(cid);
                const found = companies.find((c) => c.id === cid);
                if (found) {
                  setPlanName(found.plan || 'standard');
                  setMaxUsers(found.max_users || 25);
                }
              }}
              options={companyOptions}
              placeholder="Chọn công ty..."
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">Gói cước</label>
            <PlatformSelect
              value={planName}
              onChange={setPlanName}
              options={[
                { value: 'trial', label: 'Trial' },
                { value: 'standard', label: 'Standard' },
                { value: 'professional', label: 'Professional' },
                { value: 'enterprise', label: 'Enterprise' },
              ]}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">Chu kỳ</label>
            <PlatformSelect
              value={billingCycle}
              onChange={setBillingCycle}
              options={[
                { value: 'monthly', label: 'Hàng tháng' },
                { value: 'quarterly', label: 'Hàng quý' },
                { value: 'yearly', label: 'Hàng năm' },
              ]}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">
              Số tiền thanh toán (VNĐ)
            </label>
            <input
              type="number"
              min={0}
              step={100000}
              value={priceVnd}
              onChange={(e) => setPriceVnd(Number(e.target.value) || 0)}
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">Giới hạn User mới</label>
            <input
              type="number"
              min={1}
              value={maxUsers}
              onChange={(e) => setMaxUsers(Number(e.target.value) || 1)}
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18181B] mb-1">Gia hạn đến ngày</label>
            <input
              type="date"
              required
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-semibold text-[#18181B] mb-1">
              Ghi chú giao dịch / Số hóa đơn
            </label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Đã nhận CK VCB gia hạn 12 tháng gói Standard..."
              className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] outline-none focus:border-[#932616]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !companyId}
            className="h-9 px-5 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]">credit_card</span>
            <span>{submitting ? 'Đang xử lý...' : 'Xác nhận Gia hạn & Mở khóa'}</span>
          </button>
        </div>
      </form>

      {/* 5. Bảng lịch sử thuê bao & Webhook logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-[#D4D4D8] bg-[#F9FAFB]">
            <h3 className="font-headline text-sm font-bold text-[#18181B]">
              Lịch sử Gói cước &amp; Gia hạn ({subscriptions.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F9FAFB] text-[#52525B] font-semibold border-b border-[#E4E4E7]">
                <tr>
                  <th className="py-3 px-4">Công ty</th>
                  <th className="py-3 px-4">Gói</th>
                  <th className="py-3 px-4 text-right">Số tiền</th>
                  <th className="py-3 px-4">Hiệu lực</th>
                  <th className="py-3 px-4">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {subscriptions.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#18181B]">{s.companies?.name || s.company_id}</div>
                      <div className="text-[11px] font-mono text-[#2D4A6E]">{s.companies?.code}</div>
                    </td>
                    <td className="py-3 px-4 uppercase font-mono font-semibold text-[#2D4A6E]">
                      {s.plan_name}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#15803D]">
                      {formatCurrencyVND(s.price_vnd)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      {formatDateVN(s.starts_at)} &rarr; {formatDateVN(s.expires_at)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={s.status} />
                    </td>
                  </tr>
                ))}
                {!loading && subscriptions.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#52525B]">
                      Chưa có bản ghi thanh toán nào.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-[#D4D4D8] bg-[#F9FAFB]">
            <h3 className="font-headline text-sm font-bold text-[#18181B]">
              Nhật ký Webhook SePay gần đây ({webhookLogs.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F9FAFB] text-[#52525B] font-semibold border-b border-[#E4E4E7]">
                <tr>
                  <th className="py-3 px-4">Thời gian</th>
                  <th className="py-3 px-4">Mã HĐ</th>
                  <th className="py-3 px-4 text-right">Số tiền</th>
                  <th className="py-3 px-4">Kết quả</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {webhookLogs.map((w) => (
                  <tr key={w.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4 font-mono tabular-nums text-[11px]">
                      {formatDateVN(w.created_at)}
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#2D4A6E]">
                      {w.extracted_invoice_code || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrencyVND(w.transfer_amount || 0)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#18181B]">{w.processing_status}</div>
                      {w.processing_message && (
                        <div className="text-[11px] text-[#52525B] truncate max-w-[200px]">
                          {w.processing_message}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {!loading && webhookLogs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[#52525B]">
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
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-lg border border-[#D4D4D8] overflow-hidden">
            <div className="px-5 py-3.5 bg-[#F9FAFB] border-b border-[#D4D4D8] flex items-center justify-between">
              <div>
                <h4 className="font-headline text-sm font-bold text-[#18181B]">
                  Mã VietQR — <span className="font-mono text-[#932616]">{qrModalInvoice.invoice_code}</span>
                </h4>
                <p className="text-[11px] text-[#52525B]">
                  {qrModalInvoice.company?.name || qrModalInvoice.company_id}
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setQrModalInvoice(null)}
                className="h-7 w-7 rounded border border-[#D4D4D8] bg-white text-[#52525B] hover:text-[#18181B] flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              {qrModalInvoice.vietqr_url ? (
                <div className="flex justify-center bg-[#F9FAFB] border border-[#E4E4E7] rounded-md p-3">
                  <img
                    src={qrModalInvoice.vietqr_url}
                    alt={qrModalInvoice.invoice_code}
                    className="max-h-72 object-contain"
                  />
                </div>
              ) : (
                <div className="p-4 rounded-md bg-white border border-[#D4D4D8] border-l-4 border-l-[#B45309] text-[#B45309] font-semibold">
                  Chưa cấu hình Số tài khoản nhận tiền ở mục Cấu hình VietQR phía trên.
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 border-t border-b border-[#E4E4E7] py-3">
                <div>
                  <span className="text-[#52525B]">Số tiền:</span>
                  <div className="font-mono tabular-nums font-bold text-[#18181B]">
                    {formatCurrencyVND(qrModalInvoice.amount_vnd)}
                  </div>
                </div>
                <div>
                  <span className="text-[#52525B]">Nội dung CK:</span>
                  <div className="font-mono font-bold text-[#932616]">{qrModalInvoice.invoice_code}</div>
                </div>
                <div>
                  <span className="text-[#52525B]">Ngân hàng:</span>
                  <div className="font-semibold text-[#18181B]">
                    {qrModalInvoice.bank_id || billingSettings.bank_id}
                  </div>
                </div>
                <div>
                  <span className="text-[#52525B]">STK:</span>
                  <div className="font-mono font-semibold text-[#18181B]">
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
                    className="h-9 px-4 rounded-md bg-[#15803D] hover:bg-[#166534] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">check_circle</span>
                    <span>Xác nhận đã thu thủ công</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQrModalInvoice(null)}
                  className="h-9 px-4 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] font-semibold text-[#18181B] cursor-pointer"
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
