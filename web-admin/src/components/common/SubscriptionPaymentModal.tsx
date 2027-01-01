import React, { useCallback, useEffect, useState } from 'react';
import { QrCode, RefreshCw, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  fetchInvoiceStatusById,
  getOrCreateCompanyRenewalInvoice,
  PlatformPendingInvoice,
} from '../../services/platformEntitlements';

interface SubscriptionPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialInvoice?: PlatformPendingInvoice | null;
  companyName?: string;
  expiryDate?: string | null;
  onPaymentSuccess: () => Promise<void> | void;
}

const CYCLE_OPTIONS = [
  { months: 1, label: '1 tháng' },
  { months: 3, label: '3 tháng' },
  { months: 6, label: '6 tháng' },
  { months: 12, label: '12 tháng' },
];

export const SubscriptionPaymentModal: React.FC<SubscriptionPaymentModalProps> = ({
  isOpen,
  onClose,
  initialInvoice,
  companyName,
  expiryDate,
  onPaymentSuccess,
}) => {
  const [selectedMonths, setSelectedMonths] = useState<number>(initialInvoice?.period_months || 12);
  const [invoice, setInvoice] = useState<PlatformPendingInvoice | null>(initialInvoice || null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [paidConfirmed, setPaidConfirmed] = useState(false);

  const loadInvoiceForCycle = useCallback(async (months?: number) => {
    setLoading(true);
    setError(null);
    try {
      const inv = await getOrCreateCompanyRenewalInvoice(months);
      setInvoice(inv);
      setSelectedMonths(inv.period_months || months || 12);
      if (inv.status === 'paid') {
        setPaidConfirmed(true);
        await onPaymentSuccess();
      }
    } catch (err: any) {
      setError(err?.message || 'Không tải được thông tin thanh toán VietQR.');
    } finally {
      setLoading(false);
    }
  }, [onPaymentSuccess]);

  useEffect(() => {
    if (!isOpen) return;
    setPaidConfirmed(false);
    setError(null);
    if (initialInvoice && initialInvoice.status === 'pending') {
      setInvoice(initialInvoice);
      setSelectedMonths(initialInvoice.period_months || 12);
    } else {
      void loadInvoiceForCycle();
    }
  }, [isOpen, initialInvoice, loadInvoiceForCycle]);

  const checkInvoiceStatus = useCallback(async () => {
    if (!invoice?.id || paidConfirmed) return;
    setChecking(true);
    try {
      const latest = await fetchInvoiceStatusById(invoice.id);
      if (latest) {
        setInvoice(latest);
        if (latest.status === 'paid') {
          setPaidConfirmed(true);
          await onPaymentSuccess();
        }
      }
    } catch {
      // Ignore silent background polling errors
    } finally {
      setChecking(false);
    }
  }, [invoice?.id, paidConfirmed, onPaymentSuccess]);

  // Poll every 5s + subscribe Supabase Realtime while modal is open and invoice is pending
  useEffect(() => {
    if (!isOpen || !invoice?.id || paidConfirmed) return;

    const timer = window.setInterval(() => {
      void checkInvoiceStatus();
    }, 5000);

    const channel = supabase
      .channel(`invoice-watch-${invoice.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'subscription_invoices',
          filter: `id=eq.${invoice.id}`,
        },
        (payload) => {
          const nextRow = payload.new as PlatformPendingInvoice | undefined;
          if (nextRow) {
            setInvoice(nextRow);
            if (nextRow.status === 'paid') {
              setPaidConfirmed(true);
              void onPaymentSuccess();
            }
          }
        }
      )
      .subscribe();

    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [isOpen, invoice?.id, paidConfirmed, checkInvoiceStatus, onPaymentSuccess]);

  if (!isOpen) return null;

  const copyText = (key: string, value: string) => {
    if (!value) return;
    void navigator.clipboard.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <div className="fixed inset-0 z-[10600] bg-slate-900/45 flex items-center justify-center p-4 font-sans">
      <div className="max-w-xl w-full bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
        <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <QrCode size={18} strokeWidth={2} className="text-primary shrink-0" />
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-slate-900 truncate">Thanh toán Gia hạn Dịch vụ qua VietQR</h3>
              <p className="text-[11px] text-slate-500 truncate">
                {companyName || 'TITSMART'}
                {expiryDate ? ` · Hạn hiện tại: ${new Date(expiryDate).toLocaleDateString('vi-VN')}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0 transition-colors"
          >
            <X size={18} strokeWidth={2} />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-700 max-h-[85vh] overflow-y-auto">
          {/* Chọn kỳ hạn */}
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
              Chọn kỳ hạn gia hạn
            </div>
            <div className="grid grid-cols-4 gap-2">
              {CYCLE_OPTIONS.map((opt) => {
                const active = selectedMonths === opt.months;
                return (
                  <button
                    key={opt.months}
                    type="button"
                    disabled={loading || paidConfirmed}
                    onClick={() => void loadInvoiceForCycle(opt.months)}
                    className={`h-9 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'border-primary bg-primary text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
              {error}
            </div>
          )}

          {paidConfirmed && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-3">
              <span className="material-symbols-outlined text-2xl text-emerald-600">check_circle</span>
              <div>
                <div className="font-extrabold text-sm">Thanh toán thành công!</div>
                <div className="text-xs text-emerald-700">
                  Hệ thống đã tự động ghi nhận giao dịch và gia hạn gói dịch vụ cho công ty bạn.
                </div>
              </div>
            </div>
          )}

          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500">
              <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              <span>Đang tạo mã hóa đơn VietQR...</span>
            </div>
          ) : invoice ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col items-center justify-center min-h-[240px]">
                {invoice.vietqr_url ? (
                  <img
                    src={invoice.vietqr_url}
                    alt={invoice.invoice_code}
                    className="max-h-60 object-contain rounded"
                  />
                ) : (
                  <div className="text-center text-slate-500 px-3">
                    Super Admin chưa cấu hình tài khoản ngân hàng VietQR. Vui lòng liên hệ bộ phận hỗ trợ TITSMART.
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[11px] uppercase font-bold text-slate-500">Số tiền thanh toán</div>
                  <div className="text-lg font-black font-sans tabular-nums text-primary">
                    {Math.round(Number(invoice.amount_vnd || 0)).toLocaleString('vi-VN')} VNĐ
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] uppercase font-bold text-amber-800">
                      Nội dung chuyển khoản (Bắt buộc đúng mã)
                    </div>
                    <div className="text-sm font-black font-sans tabular-nums text-amber-950">{invoice.invoice_code}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText('code', invoice.invoice_code)}
                    className="h-7 px-2.5 rounded bg-white border border-amber-300 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer shrink-0"
                  >
                    {copiedKey === 'code' ? 'Đã chép' : 'Copy'}
                  </button>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Ngân hàng:</span>
                    <span className="font-bold text-slate-900">{invoice.bank_id || 'MB'}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Số tài khoản:</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-sans tabular-nums font-bold text-slate-900">{invoice.account_no || '—'}</span>
                      {invoice.account_no && (
                        <button
                          type="button"
                          onClick={() => copyText('acc', invoice.account_no || '')}
                          className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                        >
                          {copiedKey === 'acc' ? 'Đã chép' : 'Copy'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Chủ TK:</span>
                    <span className="font-semibold text-slate-800 truncate max-w-[160px]">
                      {invoice.account_name || 'CONG TY CO PHAN TITSMART'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>Hệ thống tự động kiểm tra giao dịch mỗi 5 giây...</span>
                </div>
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between pt-2 border-t border-slate-200">
            <button
              type="button"
              disabled={!invoice || checking || paidConfirmed}
              onClick={() => void checkInvoiceStatus()}
              className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <RefreshCw size={14} strokeWidth={2} className={checking ? 'animate-spin' : ''} />
              <span>{checking ? 'Đang kiểm tra...' : 'Kiểm tra thanh toán ngay'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
