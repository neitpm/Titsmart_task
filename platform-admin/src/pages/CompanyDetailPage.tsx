import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  History,
  KeyRound,
  Lock,
  PackageCheck,
  QrCode,
  Save,
  Unlock,
} from 'lucide-react';
import { platformApi } from '../services/platformApi';
import {
  CompanyAdminAccount,
  CompanyModuleItem,
  CompanySubscriptionItem,
  PlatformCompany,
  SubscriptionInvoiceItem,
} from '../types/platform';
import { formatCurrencyVND, formatDateVN, StatusBadge } from '../components/StatusBadge';

type DetailTab = 'info' | 'modules' | 'admin' | 'subscriptions';

export const CompanyDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [activeTab, setActiveTab] = useState<DetailTab>('info');

  const [company, setCompany] = useState<PlatformCompany | null>(null);
  const [modules, setModules] = useState<CompanyModuleItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<CompanySubscriptionItem[]>([]);
  const [companyInvoices, setCompanyInvoices] = useState<SubscriptionInvoiceItem[]>([]);
  const [admins, setAdmins] = useState<CompanyAdminAccount[]>([]);
  const [userCount, setUserCount] = useState(0);
  const [invoiceMonths, setInvoiceMonths] = useState(12);
  const [invoiceAmount, setInvoiceAmount] = useState(14400000);
  const [previewInvoice, setPreviewInvoice] = useState<SubscriptionInvoiceItem | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Form Info & Expiry
  const [editName, setEditName] = useState('');
  const [editSlogan, setEditSlogan] = useState('');
  const [editPlan, setEditPlan] = useState('standard');
  const [editMaxUsers, setEditMaxUsers] = useState(25);
  const [editExpiresAt, setEditExpiresAt] = useState('');
  const [editStatus, setEditStatus] = useState('active');

  // Form Modules
  const [selectedModules, setSelectedModules] = useState<string[]>([]);

  // Form Reset password
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [selectedAdminId, setSelectedAdminId] = useState('');

  const loadDetail = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [res, invRes] = await Promise.all([
        platformApi.getCompanyDetail(id),
        platformApi.getBillingInvoices({ company_id: id }).catch(() => ({
          invoices: [],
          webhookLogs: [],
        })),
      ]);
      setCompany(res.company);
      setModules(res.modules || []);
      setSubscriptions(res.subscriptions || []);
      setCompanyInvoices(invRes.invoices || []);
      setAdmins(res.company_admins || []);
      setUserCount(res.user_count || 0);

      setEditName(res.company.name || '');
      setEditSlogan(res.company.slogan || '');
      setEditPlan(res.company.plan || 'standard');
      setEditMaxUsers(res.company.max_users || 25);
      setEditExpiresAt(res.company.expiry_date ? String(res.company.expiry_date).slice(0, 10) : '');
      setEditStatus(res.company.status || 'active');
      setSelectedModules((res.modules || []).filter((m) => m.is_enabled).map((m) => m.module_id));
      if (res.company_admins?.[0]?.id) {
        setSelectedAdminId(res.company_admins[0].id);
      }
    } catch (err: any) {
      setMessage({ text: err?.message || 'Không tải được chi tiết công ty.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [id]);

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSaving(true);
    setMessage(null);
    try {
      await platformApi.updateCompanyStatus(id, {
        name: editName.trim(),
        slogan: editSlogan.trim(),
        plan: editPlan,
        max_users: Number(editMaxUsers) || 25,
        expires_at: editExpiresAt || null,
        status: editStatus,
      });
      setMessage({ text: 'Đã cập nhật thông tin & hạn dùng công ty.', type: 'success' });
      await loadDetail();
    } catch (err: any) {
      setMessage({ text: err?.message || 'Lỗi cập nhật thông tin.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLock = async () => {
    if (!id || !company) return;
    const nextStatus = company.effective_status === 'locked' ? 'active' : 'locked';
    setSaving(true);
    setMessage(null);
    try {
      await platformApi.updateCompanyStatus(id, { status: nextStatus });
      setMessage({
        text: nextStatus === 'locked' ? 'Đã khóa truy cập công ty.' : 'Đã mở khóa công ty.',
        type: 'success',
      });
      await loadDetail();
    } catch (err: any) {
      setMessage({ text: err?.message || 'Lỗi đổi trạng thái.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveModules = async () => {
    if (!id) return;
    setSaving(true);
    setMessage(null);
    try {
      await platformApi.updateCompanyModules(id, {
        enabled_modules: Array.from(new Set([...selectedModules, 'personal'])),
        max_users: Number(editMaxUsers) || 25,
        expires_at: editExpiresAt || null,
      });
      setMessage({ text: 'Đã cập nhật danh sách Module cấp phép cho công ty.', type: 'success' });
      await loadDetail();
    } catch (err: any) {
      setMessage({ text: err?.message || 'Lỗi cập nhật module.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await platformApi.resetCompanyAdminPassword(id, {
        engineer_id: selectedAdminId || undefined,
        new_password: newAdminPassword,
      });
      setNewAdminPassword('');
      setMessage({ text: res.message || 'Đã reset mật khẩu Company Admin.', type: 'success' });
    } catch (err: any) {
      setMessage({ text: err?.message || 'Lỗi reset mật khẩu.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !company) {
    return <div className="p-8 text-center text-xs text-slate-500">Đang tải chi tiết công ty...</div>;
  }

  if (!company) {
    return (
      <div className="p-8 text-center space-y-3">
        <div className="text-sm font-bold text-rose-600">Không tìm thấy công ty.</div>
        <Link to="/companies" className="text-xs font-semibold text-[#002060] hover:underline">
          &larr; Quay lại danh sách công ty
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/companies"
            className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg font-extrabold text-slate-900">{company.name}</h2>
              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-[#002060]">
                {company.code}
              </span>
              <StatusBadge status={company.effective_status} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Admin: {company.admin_email} · Nhân sự: <b>{userCount}</b> / {company.max_users} · HSD:{' '}
              {formatDateVN(company.expiry_date)}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleToggleLock()}
          className={`h-9 px-4 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
            company.effective_status === 'locked'
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-rose-600 hover:bg-rose-700 text-white'
          }`}
        >
          {company.effective_status === 'locked' ? (
            <>
              <Unlock className="w-3.5 h-3.5" />
              <span>Mở khóa Công ty</span>
            </>
          ) : (
            <>
              <Lock className="w-3.5 h-3.5" />
              <span>Khóa Công ty</span>
            </>
          )}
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

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto">
        {(
          [
            { key: 'info', label: 'Thông tin & Hạn dùng', icon: Building2 },
            { key: 'modules', label: `Cấp Module (${selectedModules.length}/10)`, icon: PackageCheck },
            { key: 'admin', label: 'Tài khoản Company Admin', icon: KeyRound },
            { key: 'subscriptions', label: `Lịch sử gia hạn (${subscriptions.length})`, icon: History },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-4 py-2.5 text-xs font-bold border-b-2 inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-[#002060] text-[#002060]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Thông tin & Hạn dùng */}
      {activeTab === 'info' && (
        <form onSubmit={handleSaveInfo} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tên công ty</label>
              <input
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Slogan</label>
              <input
                value={editSlogan}
                onChange={(e) => setEditSlogan(e.target.value)}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Gói dịch vụ</label>
              <select
                value={editPlan}
                onChange={(e) => setEditPlan(e.target.value)}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
              >
                <option value="trial">Trial</option>
                <option value="standard">Standard</option>
                <option value="professional">Professional</option>
                <option value="enterprise">Enterprise</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Giới hạn User</label>
              <input
                type="number"
                min={1}
                value={editMaxUsers}
                onChange={(e) => setEditMaxUsers(Number(e.target.value) || 1)}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Hạn sử dụng</label>
              <input
                type="date"
                value={editExpiresAt}
                onChange={(e) => setEditExpiresAt(e.target.value)}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Trạng thái thuê bao</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value)}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
              >
                <option value="active">Đang chạy (active)</option>
                <option value="expired">Hết hạn (expired)</option>
                <option value="locked">Khóa tạm ngưng (locked)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Đang lưu...' : 'Lưu thông tin'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Tab 2: Cấp Module (10 module) */}
      {activeTab === 'modules' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Cấp phép 10 Module từ Sàn cho {company.name}
              </h3>
              <p className="text-xs text-slate-500">
                Các module bị tắt tại đây sẽ bị khóa ở trang /admin của Company Admin với nhãn &ldquo;Chưa đăng ký gói&rdquo;.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedModules(modules.map((m) => m.module_id))}
                className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cấp đủ 10 module
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveModules()}
                className="h-8 px-4 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Đang lưu...' : 'Lưu cấp phép Module'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {modules.map((m) => {
              const checked = m.is_core || selectedModules.includes(m.module_id);
              return (
                <label
                  key={m.module_id}
                  className={`flex items-start gap-3 p-3.5 rounded-xl border transition-colors ${
                    m.is_core
                      ? 'bg-slate-50 border-slate-200 cursor-not-allowed'
                      : checked
                      ? 'bg-blue-50/40 border-[#002060]/40 cursor-pointer'
                      : 'bg-white border-slate-200 hover:border-slate-300 cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={m.is_core}
                    onChange={() => {
                      if (m.is_core) return;
                      setSelectedModules((prev) =>
                        prev.includes(m.module_id)
                          ? prev.filter((x) => x !== m.module_id)
                          : [...prev, m.module_id]
                      );
                    }}
                    className="mt-0.5 w-4 h-4 accent-[#002060]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900">{m.name}</span>
                      <span className="text-[10px] font-mono text-slate-400">{m.module_id}</span>
                      {m.is_core ? (
                        <span className="px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 text-[10px] font-semibold">
                          Cốt lõi
                        </span>
                      ) : checked ? (
                        <span className="px-1.5 py-0.2 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
                          Đã cấp
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-500 text-[10px] font-semibold">
                          Chưa cấp
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">{m.description}</p>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 3: Tài khoản Company Admin (Reset mật khẩu) */}
      {activeTab === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Danh sách Tài khoản Company Admin</h3>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {admins.map((a) => (
                <div key={a.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900">{a.name}</div>
                    <div className="font-mono text-[11px] text-slate-500 truncate">
                      {a.email} · @{a.username}
                    </div>
                  </div>
                  <StatusBadge status={a.is_locked || a.is_active === false ? 'locked' : 'active'} />
                </div>
              ))}
              {admins.length === 0 && (
                <div className="p-4 text-xs text-slate-500 text-center">
                  Chưa có tài khoản Company Admin nào được liên kết.
                </div>
              )}
            </div>
          </div>

          <form onSubmit={handleResetPassword} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Đặt lại Mật khẩu Company Admin</h3>
            {admins.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Chọn tài khoản</label>
                <select
                  value={selectedAdminId}
                  onChange={(e) => setSelectedAdminId(e.target.value)}
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
                >
                  {admins.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.email})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mật khẩu mới <span className="text-rose-500">*</span>
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs outline-none focus:border-[#002060]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{saving ? 'Đang cập nhật...' : 'Đặt lại Mật khẩu'}</span>
            </button>
          </form>
        </div>
      )}

      {/* Tab 4: Lịch sử gia hạn & Hóa đơn VietQR */}
      {activeTab === 'subscriptions' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kỳ hạn hóa đơn</label>
              <select
                value={invoiceMonths}
                onChange={(e) => {
                  const m = Number(e.target.value) || 12;
                  setInvoiceMonths(m);
                  setInvoiceAmount(m * 1200000);
                }}
                className="h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
              >
                <option value={1}>1 tháng</option>
                <option value={3}>3 tháng</option>
                <option value={6}>6 tháng</option>
                <option value={12}>12 tháng</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Số tiền (VNĐ)</label>
              <input
                type="number"
                min={0}
                step={10000}
                value={invoiceAmount}
                onChange={(e) => setInvoiceAmount(Number(e.target.value) || 0)}
                className="h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                if (!id) return;
                setSaving(true);
                setMessage(null);
                try {
                  const res = await platformApi.createCompanyInvoice(id, {
                    period_months: invoiceMonths,
                    amount_vnd: invoiceAmount,
                    plan_name: editPlan,
                  });
                  setPreviewInvoice(res.invoice);
                  setMessage({
                    text: `Đã phát hành hóa đơn ${res.invoice.invoice_code} kèm VietQR.`,
                    type: 'success',
                  });
                  await loadDetail();
                } catch (err: any) {
                  setMessage({ text: err?.message || 'Lỗi tạo hóa đơn.', type: 'error' });
                } finally {
                  setSaving(false);
                }
              }}
              className="h-9 px-4 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Tạo hóa đơn gia hạn (VietQR)</span>
            </button>
          </div>

          {previewInvoice && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row items-center gap-4">
              {previewInvoice.vietqr_url && (
                <img
                  src={previewInvoice.vietqr_url}
                  alt={previewInvoice.invoice_code}
                  className="w-40 h-40 object-contain bg-white rounded-lg border border-slate-200 p-1"
                />
              )}
              <div className="text-xs space-y-1 flex-1">
                <div className="font-extrabold text-[#002060]">
                  Hóa đơn {previewInvoice.invoice_code} — {formatCurrencyVND(previewInvoice.amount_vnd)}
                </div>
                <div className="text-slate-600">
                  Nội dung chuyển khoản: <strong className="font-mono">{previewInvoice.invoice_code}</strong>
                </div>
                <div className="text-slate-600">
                  Trạng thái: <strong className="uppercase">{previewInvoice.status}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewInvoice(null)}
                className="h-8 px-3 rounded border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
              >
                Ẩn QR
              </button>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-800">
              Hóa đơn VietQR của công ty ({companyInvoices.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4">Mã HĐ</th>
                    <th className="py-3 px-4">Kỳ hạn</th>
                    <th className="py-3 px-4 text-right">Số tiền</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-4">Mã GD</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {companyInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-bold text-[#002060]">{inv.invoice_code}</td>
                      <td className="py-2.5 px-4">{inv.period_months} tháng</td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold">
                        {formatCurrencyVND(inv.amount_vnd)}
                      </td>
                      <td className="py-2.5 px-4">
                        {inv.status === 'paid'
                          ? inv.payment_source === 'sepay_webhook'
                            ? 'Đã thu tự động'
                            : 'Thu thủ công'
                          : inv.status === 'pending'
                            ? 'Chờ thanh toán'
                            : inv.status === 'cancelled'
                              ? 'Đã hủy'
                              : inv.status}
                      </td>
                      <td className="py-2.5 px-4 font-mono">{inv.payment_reference || '—'}</td>
                      <td className="py-2.5 px-4 text-right space-x-2">
                        {inv.vietqr_url && (
                          <button
                            type="button"
                            onClick={() => setPreviewInvoice(inv)}
                            className="h-7 px-2.5 rounded border border-slate-300 bg-white text-[11px] font-bold cursor-pointer"
                          >
                            Xem QR
                          </button>
                        )}
                        {inv.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={async () => {
                                setSaving(true);
                                try {
                                  const res = await platformApi.markInvoicePaid(inv.id);
                                  setMessage({
                                    text: `Đã xác nhận thu hóa đơn ${inv.invoice_code}, gia hạn đến ${formatDateVN(res.new_expiry_date)}.`,
                                    type: 'success',
                                  });
                                  await loadDetail();
                                } catch (err: any) {
                                  setMessage({ text: err?.message || 'Lỗi xác nhận thu.', type: 'error' });
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="h-7 px-2.5 rounded bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Xác nhận thu</span>
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={async () => {
                                if (!window.confirm(`Hủy hóa đơn ${inv.invoice_code}?`)) return;
                                setSaving(true);
                                try {
                                  await platformApi.cancelInvoice(inv.id);
                                  if (previewInvoice?.id === inv.id) {
                                    setPreviewInvoice(null);
                                  }
                                  setMessage({
                                    text: `Đã hủy hóa đơn ${inv.invoice_code}.`,
                                    type: 'success',
                                  });
                                  await loadDetail();
                                } catch (err: any) {
                                  setMessage({ text: err?.message || 'Lỗi hủy hóa đơn.', type: 'error' });
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="h-7 px-2.5 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>Hủy</span>
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                  {companyInvoices.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-5 text-center text-slate-500">
                        Chưa có hóa đơn gia hạn nào.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-800">
              Lịch sử gia hạn gói ({subscriptions.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Ngày ghi nhận</th>
                    <th className="py-3 px-4">Gói</th>
                    <th className="py-3 px-4">Chu kỳ</th>
                    <th className="py-3 px-4 text-center">Giới hạn User</th>
                    <th className="py-3 px-4 text-right">Số tiền (VNĐ)</th>
                    <th className="py-3 px-4">Hiệu lực</th>
                    <th className="py-3 px-4">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {subscriptions.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono">{formatDateVN(s.created_at)}</td>
                      <td className="py-3 px-4 uppercase font-bold text-[#002060]">{s.plan_name}</td>
                      <td className="py-3 px-4">{s.billing_cycle}</td>
                      <td className="py-3 px-4 text-center font-mono">{s.max_users}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">
                        {formatCurrencyVND(s.price_vnd)}
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {formatDateVN(s.starts_at)} &rarr; {formatDateVN(s.expires_at)}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{s.note || '-'}</td>
                    </tr>
                  ))}
                  {subscriptions.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        Chưa có lịch sử gia hạn nào.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
