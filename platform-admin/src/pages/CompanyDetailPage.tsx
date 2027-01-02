import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { platformApi } from '../services/platformApi';
import {
  CompanyAdminAccount,
  CompanyModuleItem,
  CompanySubscriptionItem,
  PlatformCompany,
  SubscriptionInvoiceItem,
} from '../types/platform';
import { formatCurrencyVND, formatDateVN, StatusBadge } from '../components/StatusBadge';
import { PlatformSelect } from '../components/PlatformSelect';
import { ModuleToggleSwitch } from '../components/ModuleToggleSwitch';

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
  const [editLogoUrl, setEditLogoUrl] = useState('');
  const [editHotline, setEditHotline] = useState('');
  const [editBrandingEmail, setEditBrandingEmail] = useState('');
  const [editAddress, setEditAddress] = useState('');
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

      setEditName((res.branding?.company_name || res.company.name || '').slice(0, 25));
      setEditSlogan((res.branding?.company_slogan ?? res.company.slogan ?? '').slice(0, 28));
      setEditLogoUrl(res.branding?.company_logo || res.company.logo_url || '');
      setEditHotline(res.branding?.hotline || res.company.hotline || '');
      setEditBrandingEmail(res.branding?.email || res.company.admin_email || '');
      setEditAddress(res.branding?.address || res.company.address || '');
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

  const handleEditLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setEditLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSaving(true);
    setMessage(null);
    try {
      await platformApi.updateCompanyStatus(id, {
        name: editName.trim().slice(0, 25),
        slogan: editSlogan.trim().slice(0, 28),
        logo_url: editLogoUrl.trim() || null,
        hotline: editHotline.trim() || null,
        email: editBrandingEmail.trim().toLowerCase() || null,
        address: editAddress.trim() || null,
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
    return <div className="p-8 text-center text-xs text-[#52525B]">Đang tải chi tiết công ty...</div>;
  }

  if (!company) {
    return (
      <div className="p-8 text-center space-y-3">
        <div className="text-sm font-bold text-[#BA1A1A]">Không tìm thấy công ty.</div>
        <Link to="/companies" className="text-xs font-semibold text-[#2D4A6E] hover:text-[#932616]">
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
            aria-label="Quay lại danh sách công ty"
            className="w-9 h-9 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] flex items-center justify-center text-[#18181B]"
          >
            <span className="material-symbols-outlined text-[18px]">arrow_back</span>
          </Link>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-headline text-xl font-bold text-[#18181B]">{company.name}</h2>
              <span className="px-2 py-0.5 rounded bg-white border border-[#D4D4D8] font-mono text-xs font-semibold text-[#2D4A6E]">
                {company.code}
              </span>
              <StatusBadge status={company.effective_status} />
            </div>
            <p className="text-xs text-[#52525B] mt-0.5">
              Admin: <span className="font-mono">{company.admin_email}</span> · Nhân sự:{' '}
              <strong className="font-mono tabular-nums text-[#18181B]">{userCount}</strong> /{' '}
              <span className="font-mono tabular-nums">{company.max_users}</span> · HSD:{' '}
              <span className="font-mono tabular-nums">{formatDateVN(company.expiry_date)}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleToggleLock()}
          className={`h-9 px-4 rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 border ${
            company.effective_status === 'locked'
              ? 'bg-[#15803D] hover:bg-[#166534] text-white border-[#15803D]'
              : 'bg-white hover:bg-[#F9FAFB] text-[#BA1A1A] border-[#D4D4D8]'
          }`}
        >
          <span className="material-symbols-outlined text-[16px]">
            {company.effective_status === 'locked' ? 'lock_open' : 'lock'}
          </span>
          <span>{company.effective_status === 'locked' ? 'Mở khóa Công ty' : 'Khóa Công ty'}</span>
        </button>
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

      {/* Tabs gạch chân liền mạch */}
      <div className="flex items-center gap-1 border-b border-[#D4D4D8] overflow-x-auto">
        {(
          [
            { key: 'info', label: 'Thông tin & Hạn dùng', icon: 'domain' },
            { key: 'modules', label: `Cấp Module (${selectedModules.length}/10)`, icon: 'inventory_2' },
            { key: 'admin', label: 'Tài khoản Company Admin', icon: 'key' },
            { key: 'subscriptions', label: `Lịch sử gia hạn (${subscriptions.length})`, icon: 'history' },
          ] as const
        ).map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? 'border-[#932616] text-[#932616]'
                  : 'border-transparent text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">{t.icon}</span>
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Thông tin & Hạn dùng */}
      {activeTab === 'info' && (
        <form onSubmit={handleSaveInfo} className="bg-white border border-[#D4D4D8] rounded-lg p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-[#18181B]">Tên công ty hiển thị</label>
                <span className="text-[11px] font-mono text-[#71717A] tabular-nums">{editName.length}/25</span>
              </div>
              <input
                required
                maxLength={25}
                value={editName}
                onChange={(e) => setEditName(e.target.value.slice(0, 25))}
                className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] outline-none focus:border-[#932616]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-[#18181B]">Slogan</label>
                <span className="text-[11px] font-mono text-[#71717A] tabular-nums">{editSlogan.length}/28</span>
              </div>
              <input
                maxLength={28}
                value={editSlogan}
                onChange={(e) => setEditSlogan(e.target.value.slice(0, 28))}
                className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] outline-none focus:border-[#932616]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-1">Hotline</label>
              <input
                value={editHotline}
                onChange={(e) => setEditHotline(e.target.value)}
                placeholder="090xxxxxxx"
                className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] outline-none focus:border-[#932616]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-1">Email thương hiệu</label>
              <input
                type="email"
                value={editBrandingEmail}
                onChange={(e) => setEditBrandingEmail(e.target.value)}
                placeholder="contact@congty.vn"
                className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] outline-none focus:border-[#932616]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#18181B] mb-1">Địa chỉ</label>
              <input
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                placeholder="Địa chỉ trụ sở..."
                className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] outline-none focus:border-[#932616]"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-[#18181B] mb-1">Logo công ty (URL hoặc tải ảnh)</label>
              <div className="flex items-center gap-2">
                {editLogoUrl && (
                  <img src={editLogoUrl} alt="Logo preview" className="w-9 h-9 rounded-lg border border-slate-200 object-contain bg-white shrink-0 p-0.5" />
                )}
                <input
                  value={editLogoUrl}
                  onChange={(e) => setEditLogoUrl(e.target.value)}
                  placeholder="https://... hoặc chọn ảnh bên phải"
                  className="flex-1 h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] outline-none focus:border-[#932616]"
                />
                <label className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#18181B] inline-flex items-center cursor-pointer shrink-0">
                  Chọn ảnh
                  <input type="file" accept="image/*" onChange={handleEditLogoFileChange} className="hidden" />
                </label>
                {editLogoUrl && (
                  <button
                    type="button"
                    onClick={() => setEditLogoUrl('')}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 cursor-pointer shrink-0"
                  >
                    Xóa logo
                  </button>
                )}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-1">Gói dịch vụ</label>
              <PlatformSelect
                value={editPlan}
                onChange={setEditPlan}
                options={[
                  { value: 'trial', label: 'Trial' },
                  { value: 'standard', label: 'Standard' },
                  { value: 'professional', label: 'Professional' },
                  { value: 'enterprise', label: 'Enterprise' },
                ]}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-1">Giới hạn User</label>
              <input
                type="number"
                min={1}
                value={editMaxUsers}
                onChange={(e) => setEditMaxUsers(Number(e.target.value) || 1)}
                className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] outline-none focus:border-[#932616]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-1">Hạn sử dụng</label>
              <input
                type="date"
                value={editExpiresAt}
                onChange={(e) => setEditExpiresAt(e.target.value)}
                className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] outline-none focus:border-[#932616]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-1">Trạng thái thuê bao</label>
              <PlatformSelect
                value={editStatus}
                onChange={setEditStatus}
                options={[
                  { value: 'active', label: 'Đang chạy (active)' },
                  { value: 'expired', label: 'Hết hạn (expired)' },
                  { value: 'locked', label: 'Khóa tạm ngưng (locked)' },
                ]}
              />
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-[#E4E4E7]">
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[16px]">save</span>
              <span>{saving ? 'Đang lưu...' : 'Lưu thông tin'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Tab 2: Cấp Module (Bảng phẳng 4 cột + Preset gói) */}
      {activeTab === 'modules' && (
        <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#D4D4D8] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h3 className="font-headline text-sm font-bold text-[#18181B]">
                Cấp phép 10 Module từ Sàn cho {company.name}
              </h3>
              <p className="text-xs text-[#52525B] mt-0.5">
                Các module bị tắt tại đây sẽ bị khóa ở trang /admin của Company Admin với nhãn &ldquo;Chưa đăng ký gói&rdquo;.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedModules(modules.filter((m) => m.is_core).map((m) => m.module_id))
                }
                className="h-8 px-2.5 rounded-md border border-[#D4D4D8] bg-white text-xs font-semibold text-[#18181B] hover:bg-[#F9FAFB] cursor-pointer"
              >
                Chỉ Cốt lõi
              </button>
              <button
                type="button"
                onClick={() => {
                  const basic = new Set(['dashboard', 'projects', 'tasks', 'personal']);
                  setSelectedModules(
                    modules
                      .filter((m) => m.is_core || basic.has(m.module_id))
                      .map((m) => m.module_id)
                  );
                }}
                className="h-8 px-2.5 rounded-md border border-[#D4D4D8] bg-white text-xs font-semibold text-[#18181B] hover:bg-[#F9FAFB] cursor-pointer"
              >
                Gói Cơ bản
              </button>
              <button
                type="button"
                onClick={() => {
                  const standard = new Set([
                    'dashboard',
                    'projects',
                    'tasks',
                    'finance',
                    'materials',
                    'documents',
                    'personal',
                  ]);
                  setSelectedModules(
                    modules
                      .filter((m) => m.is_core || standard.has(m.module_id))
                      .map((m) => m.module_id)
                  );
                }}
                className="h-8 px-2.5 rounded-md border border-[#D4D4D8] bg-white text-xs font-semibold text-[#18181B] hover:bg-[#F9FAFB] cursor-pointer"
              >
                Gói Chuẩn
              </button>
              <button
                type="button"
                onClick={() => setSelectedModules(modules.map((m) => m.module_id))}
                className="h-8 px-2.5 rounded-md border border-[#D4D4D8] bg-white text-xs font-semibold text-[#18181B] hover:bg-[#F9FAFB] cursor-pointer"
              >
                Đủ 10 module
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveModules()}
                className="h-8 px-4 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[16px]">save</span>
                <span>{saving ? 'Đang lưu...' : 'Lưu cấp phép Module'}</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F9FAFB] border-b border-[#D4D4D8] text-[11px] font-bold uppercase text-[#52525B]">
                <tr>
                  <th className="py-2.5 px-5">Module &amp; Mô tả</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Mã kỹ thuật</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Trạng thái</th>
                  <th className="py-2.5 px-5 text-right whitespace-nowrap">Cấp phép</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {modules.map((m) => {
                  const isCore = Boolean(m.is_core);
                  const checked = isCore || selectedModules.includes(m.module_id);
                  const toggleRow = () => {
                    if (isCore) return;
                    setSelectedModules((prev) =>
                      prev.includes(m.module_id)
                        ? prev.filter((x) => x !== m.module_id)
                        : [...prev, m.module_id]
                    );
                  };
                  return (
                    <tr
                      key={m.module_id}
                      onClick={toggleRow}
                      className={`transition-colors ${
                        isCore ? 'bg-[#F9FAFB]/60' : 'hover:bg-[#F9FAFB] cursor-pointer'
                      }`}
                    >
                      <td className="py-3 px-5">
                        <div className="text-xs font-semibold text-[#18181B]">{m.name}</div>
                        <div className="text-[11px] text-[#52525B] mt-0.5">{m.description}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-mono text-[11px] font-medium text-[#2D4A6E]">
                          {m.module_id}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {isCore ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#52525B]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#52525B]" />
                            Cốt lõi
                          </span>
                        ) : checked ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15803D]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
                            Đang cấp
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#52525B]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#A1A1AA]" />
                            Chưa cấp
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <ModuleToggleSwitch
                          checked={checked}
                          disabled={isCore}
                          ariaLabel={`Cấp phép module ${m.name}`}
                          onChange={toggleRow}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Tài khoản Company Admin */}
      {activeTab === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#D4D4D8] bg-[#F9FAFB]">
              <h3 className="font-headline text-sm font-bold text-[#18181B]">
                Danh sách Tài khoản Company Admin
              </h3>
            </div>
            <div className="divide-y divide-[#E4E4E7]">
              {admins.map((a) => (
                <div key={a.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#18181B]">{a.name}</div>
                    <div className="font-mono text-[11px] text-[#52525B] truncate">
                      {a.email} · @{a.username}
                    </div>
                  </div>
                  <StatusBadge status={a.is_locked || a.is_active === false ? 'locked' : 'active'} />
                </div>
              ))}
              {admins.length === 0 && (
                <div className="p-4 text-xs text-[#52525B] text-center">
                  Chưa có tài khoản Company Admin nào được liên kết.
                </div>
              )}
            </div>
          </div>

          <form
            onSubmit={handleResetPassword}
            className="bg-white border border-[#D4D4D8] rounded-lg p-5 space-y-4"
          >
            <h3 className="font-headline text-sm font-bold text-[#18181B]">
              Đặt lại Mật khẩu Company Admin
            </h3>
            {admins.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  Chọn tài khoản
                </label>
                <PlatformSelect
                  value={selectedAdminId}
                  onChange={setSelectedAdminId}
                  options={admins.map((a) => ({
                    value: a.id,
                    label: `${a.name} (${a.email})`,
                  }))}
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-[#18181B] mb-1">
                Mật khẩu mới <span className="text-[#BA1A1A]">*</span>
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
                className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] outline-none focus:border-[#932616]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[16px]">key</span>
              <span>{saving ? 'Đang cập nhật...' : 'Đặt lại Mật khẩu'}</span>
            </button>
          </form>
        </div>
      )}

      {/* Tab 4: Lịch sử gia hạn & Hóa đơn VietQR */}
      {activeTab === 'subscriptions' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#D4D4D8] rounded-lg p-4 flex flex-wrap items-end gap-3">
            <div className="w-40">
              <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
                Kỳ hạn hóa đơn
              </label>
              <PlatformSelect
                value={String(invoiceMonths)}
                onChange={(val) => {
                  const m = Number(val) || 12;
                  setInvoiceMonths(m);
                  setInvoiceAmount(m * 1200000);
                }}
                options={[
                  { value: '1', label: '1 tháng' },
                  { value: '3', label: '3 tháng' },
                  { value: '6', label: '6 tháng' },
                  { value: '12', label: '12 tháng' },
                ]}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52525B] mb-1">
                Số tiền (VNĐ)
              </label>
              <input
                type="number"
                min={0}
                step={10000}
                value={invoiceAmount}
                onChange={(e) => setInvoiceAmount(Number(e.target.value) || 0)}
                className="h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] outline-none focus:border-[#932616]"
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
              className="h-9 px-4 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[16px]">qr_code_2</span>
              <span>Tạo hóa đơn gia hạn (VietQR)</span>
            </button>
          </div>

          {previewInvoice && (
            <div className="bg-white border border-[#D4D4D8] rounded-lg p-4 flex flex-col sm:flex-row items-center gap-4">
              {previewInvoice.vietqr_url && (
                <img
                  src={previewInvoice.vietqr_url}
                  alt={previewInvoice.invoice_code}
                  className="w-40 h-40 object-contain bg-[#F9FAFB] rounded-md border border-[#E4E4E7] p-1"
                />
              )}
              <div className="text-xs space-y-1 flex-1">
                <div className="font-headline font-bold text-sm text-[#18181B]">
                  Hóa đơn <span className="font-mono text-[#2D4A6E]">{previewInvoice.invoice_code}</span> —{' '}
                  <span className="font-mono tabular-nums text-[#932616]">
                    {formatCurrencyVND(previewInvoice.amount_vnd)}
                  </span>
                </div>
                <div className="text-[#52525B]">
                  Nội dung chuyển khoản:{' '}
                  <strong className="font-mono text-[#18181B]">{previewInvoice.invoice_code}</strong>
                </div>
                <div className="text-[#52525B]">
                  Trạng thái: <strong className="uppercase text-[#18181B]">{previewInvoice.status}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewInvoice(null)}
                className="h-8 px-3 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#18181B] cursor-pointer"
              >
                Ẩn QR
              </button>
            </div>
          )}

          <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#D4D4D8] bg-[#F9FAFB] text-xs font-bold text-[#18181B]">
              Hóa đơn VietQR của công ty ({companyInvoices.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F9FAFB] text-[#52525B] font-semibold border-b border-[#E4E4E7]">
                  <tr>
                    <th className="py-2.5 px-4">Mã HĐ</th>
                    <th className="py-2.5 px-4">Kỳ hạn</th>
                    <th className="py-2.5 px-4 text-right">Số tiền</th>
                    <th className="py-2.5 px-4">Trạng thái</th>
                    <th className="py-2.5 px-4">Mã GD</th>
                    <th className="py-2.5 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {companyInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#F9FAFB]">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-[#2D4A6E]">
                        {inv.invoice_code}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{inv.period_months} tháng</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#18181B]">
                        {formatCurrencyVND(inv.amount_vnd)}
                      </td>
                      <td className="py-2.5 px-4">
                        {inv.status === 'paid' ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
                            {inv.payment_source === 'sepay_webhook' ? 'Đã thu tự động' : 'Thu thủ công'}
                          </span>
                        ) : inv.status === 'pending' ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#B45309]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#B45309]" />
                            Chờ thanh toán
                          </span>
                        ) : inv.status === 'cancelled' ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#52525B]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#52525B]" />
                            Đã hủy
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#BA1A1A]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#BA1A1A]" />
                            Quá hạn TT
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#52525B]">{inv.payment_reference || '—'}</td>
                      <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                        {inv.vietqr_url && (
                          <button
                            type="button"
                            onClick={() => setPreviewInvoice(inv)}
                            className="h-7 px-2.5 rounded border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-[11px] font-semibold text-[#18181B] cursor-pointer"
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
                              className="h-7 px-2.5 rounded bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[14px]">check_circle</span>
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
                              className="h-7 px-2.5 rounded border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-[#BA1A1A] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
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
                      <td colSpan={6} className="py-5 text-center text-[#52525B]">
                        Chưa có hóa đơn gia hạn nào.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#D4D4D8] bg-[#F9FAFB] text-xs font-bold text-[#18181B]">
              Lịch sử gia hạn gói ({subscriptions.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F9FAFB] text-[#52525B] font-semibold border-b border-[#E4E4E7]">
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
                <tbody className="divide-y divide-[#E4E4E7]">
                  {subscriptions.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F9FAFB]">
                      <td className="py-3 px-4 font-mono tabular-nums">{formatDateVN(s.created_at)}</td>
                      <td className="py-3 px-4 uppercase font-mono font-semibold text-[#2D4A6E]">
                        {s.plan_name}
                      </td>
                      <td className="py-3 px-4">{s.billing_cycle}</td>
                      <td className="py-3 px-4 text-center font-mono tabular-nums">{s.max_users}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#15803D]">
                        {formatCurrencyVND(s.price_vnd)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        {formatDateVN(s.starts_at)} &rarr; {formatDateVN(s.expires_at)}
                      </td>
                      <td className="py-3 px-4 text-[#52525B]">{s.note || '-'}</td>
                    </tr>
                  ))}
                  {subscriptions.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-[#52525B]">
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
