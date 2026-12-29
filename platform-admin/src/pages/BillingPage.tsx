import React, { useEffect, useState } from 'react';
import { CreditCard, PlusCircle, RefreshCw } from 'lucide-react';
import { platformApi } from '../services/platformApi';
import { CompanySubscriptionItem, PlatformCompany } from '../types/platform';
import { formatCurrencyVND, formatDateVN, StatusBadge } from '../components/StatusBadge';

export const BillingPage: React.FC = () => {
  const [companies, setCompanies] = useState<PlatformCompany[]>([]);
  const [subscriptions, setSubscriptions] = useState<CompanySubscriptionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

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

  const loadData = async () => {
    setLoading(true);
    try {
      const [compRes, subRes] = await Promise.all([
        platformApi.getCompanies(),
        platformApi.getSubscriptions(),
      ]);
      const list = compRes.companies || [];
      setCompanies(list);
      setSubscriptions(subRes.subscriptions || []);
      if (!companyId && list[0]?.id) {
        setCompanyId(list[0].id);
      }
    } catch (err: any) {
      setMessage({ text: err?.message || 'Không tải được dữ liệu gói cước.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Gói cước &amp; Thanh toán Thuê bao</h2>
          <p className="text-xs text-slate-500">
            Ghi nhận gia hạn thời gian sử dụng, nâng cấp gói cước và doanh thu thuê bao từng công ty
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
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

      {/* Form ghi nhận gia hạn */}
      <form onSubmit={handleRenew} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <PlusCircle className="w-4 h-4 text-[#002060]" />
          <span>Ghi nhận Gia hạn / Thanh toán mới</span>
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

      {/* Bảng lịch sử thanh toán */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <h3 className="text-sm font-bold text-slate-900">
            Lịch sử Gói cước &amp; Thanh toán toàn sàn ({subscriptions.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Ngày tạo</th>
                <th className="py-3 px-4">Công ty</th>
                <th className="py-3 px-4">Gói</th>
                <th className="py-3 px-4 text-center">User</th>
                <th className="py-3 px-4 text-right">Số tiền</th>
                <th className="py-3 px-4">Hiệu lực</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {subscriptions.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono">{formatDateVN(s.created_at)}</td>
                  <td className="py-3 px-4">
                    <div className="font-bold text-slate-900">{s.companies?.name || s.company_id}</div>
                    <div className="text-[11px] font-mono text-slate-500">{s.companies?.code}</div>
                  </td>
                  <td className="py-3 px-4 uppercase font-bold text-[#002060]">{s.plan_name}</td>
                  <td className="py-3 px-4 text-center font-mono">{s.max_users}</td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">
                    {formatCurrencyVND(s.price_vnd)}
                  </td>
                  <td className="py-3 px-4 font-mono">
                    {formatDateVN(s.starts_at)} &rarr; {formatDateVN(s.expires_at)}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={s.status} />
                  </td>
                  <td className="py-3 px-4 text-slate-600">{s.note || '-'}</td>
                </tr>
              ))}
              {!loading && subscriptions.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Chưa có bản ghi thanh toán nào.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
