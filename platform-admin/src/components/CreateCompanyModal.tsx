import React, { useState } from 'react';
import { MODULE_CATALOG_FALLBACK, PlatformModuleCatalogItem } from '../types/platform';
import { platformApi } from '../services/platformApi';
import { PlatformSelect } from './PlatformSelect';
import { ModuleToggleSwitch } from './ModuleToggleSwitch';

interface CreateCompanyModalProps {
  isOpen: boolean;
  onClose: () => void;
  allModules: PlatformModuleCatalogItem[];
  onCreated: () => Promise<void> | void;
}

const PLAN_DEFAULTS: Record<string, { maxUsers: number; priceVnd: number }> = {
  trial: { maxUsers: 10, priceVnd: 0 },
  standard: { maxUsers: 25, priceVnd: 12000000 },
  professional: { maxUsers: 60, priceVnd: 24000000 },
  enterprise: { maxUsers: 200, priceVnd: 48000000 },
};

export const CreateCompanyModal: React.FC<CreateCompanyModalProps> = ({
  isOpen,
  onClose,
  allModules,
  onCreated,
}) => {
  const catalog = allModules.length > 0 ? allModules : MODULE_CATALOG_FALLBACK;

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [slogan, setSlogan] = useState('PROJECT MANAGER');
  const [logoUrl, setLogoUrl] = useState('');
  const [hotline, setHotline] = useState('');
  const [address, setAddress] = useState('');
  const [brandingEmail, setBrandingEmail] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [plan, setPlan] = useState('standard');
  const [maxUsers, setMaxUsers] = useState(25);
  const [priceVnd, setPriceVnd] = useState(12000000);
  const [billingCycle, setBillingCycle] = useState('yearly');
  const [expiresAt, setExpiresAt] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });

  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [enabledModules, setEnabledModules] = useState<string[]>(() =>
    catalog.map((m) => m.id)
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handlePlanChange = (nextPlan: string) => {
    setPlan(nextPlan);
    const preset = PLAN_DEFAULTS[nextPlan];
    if (preset) {
      setMaxUsers(preset.maxUsers);
      setPriceVnd(preset.priceVnd);
    }
  };

  const toggleModule = (modId: string, isCore?: boolean) => {
    if (isCore) return;
    setEnabledModules((prev) =>
      prev.includes(modId) ? prev.filter((x) => x !== modId) : [...prev, modId]
    );
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await platformApi.createCompany({
        code: code.trim().toUpperCase(),
        name: name.trim().slice(0, 25),
        slogan: (slogan.trim() || 'PROJECT MANAGER').slice(0, 28),
        logo_url: logoUrl.trim() || undefined,
        hotline: hotline.trim() || adminPhone.trim() || undefined,
        address: address.trim() || undefined,
        email: brandingEmail.trim().toLowerCase() || adminEmail.trim().toLowerCase() || undefined,
        tax_code: taxCode.trim() || undefined,
        plan,
        max_users: Number(maxUsers) || 25,
        price_vnd: Number(priceVnd) || 0,
        billing_cycle: billingCycle,
        expires_at: expiresAt || null,
        admin_name: adminName.trim() || `Admin ${code.trim().toUpperCase()}`,
        admin_email: adminEmail.trim().toLowerCase(),
        admin_username: adminUsername.trim() || undefined,
        admin_password: adminPassword,
        admin_phone: adminPhone.trim() || undefined,
        enabled_modules: Array.from(new Set([...enabledModules, 'personal'])),
      });
      await onCreated();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Không thể tạo công ty mới.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white border border-[#D4D4D8] rounded-lg w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#D4D4D8] flex items-center justify-between bg-[#F9FAFB]">
          <div>
            <h2 className="font-headline text-sm font-bold text-[#18181B] uppercase">
              Tạo Công ty Khách hàng Mới &amp; Cấp Gói Module
            </h2>
            <p className="text-xs text-[#52525B] mt-0.5">
              Khởi tạo đồng thời Tenant, tài khoản Company Admin đầu tiên và 10 phân hệ được phép sử dụng
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="h-8 w-8 rounded-md border border-[#D4D4D8] bg-white text-[#52525B] hover:text-[#18181B] flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-6">
          {error && (
            <div className="p-3 rounded-md bg-white border border-[#D4D4D8] border-l-4 border-l-[#BA1A1A] text-xs font-semibold text-[#BA1A1A]">
              {error}
            </div>
          )}

          {/* Thông tin công ty & Gói */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#2D4A6E] flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px]">domain</span>
              <span>1. Thông tin Công ty &amp; Thuê bao</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  Mã công ty <span className="text-[#BA1A1A]">*</span>
                </label>
                <input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="VD: CONGTY_02"
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono uppercase text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-[#18181B]">
                    Tên công ty hiển thị <span className="text-[#BA1A1A]">*</span>
                  </label>
                  <span className="text-[11px] font-mono text-[#71717A] tabular-nums">{name.length}/25</span>
                </div>
                <input
                  required
                  maxLength={25}
                  value={name}
                  onChange={(e) => setName(e.target.value.slice(0, 25))}
                  placeholder="VD: CÔNG TY TNHH ABC"
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-[#18181B]">Slogan / Khẩu hiệu</label>
                  <span className="text-[11px] font-mono text-[#71717A] tabular-nums">{slogan.length}/28</span>
                </div>
                <input
                  maxLength={28}
                  value={slogan}
                  onChange={(e) => setSlogan(e.target.value.slice(0, 28))}
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Logo công ty (URL hoặc tải ảnh)</label>
                <div className="flex items-center gap-2">
                  {logoUrl && (
                    <img src={logoUrl} alt="Logo preview" className="w-9 h-9 rounded-lg border border-slate-200 object-contain bg-white shrink-0 p-0.5" />
                  )}
                  <input
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://... hoặc chọn ảnh bên phải"
                    className="flex-1 h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] focus:border-[#932616] outline-none"
                  />
                  <label className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#18181B] inline-flex items-center cursor-pointer shrink-0">
                    Chọn ảnh
                    <input type="file" accept="image/*" onChange={handleLogoFileChange} className="hidden" />
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Hotline</label>
                <input
                  value={hotline}
                  onChange={(e) => setHotline(e.target.value)}
                  placeholder="090xxxxxxx"
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Email thương hiệu</label>
                <input
                  type="email"
                  value={brandingEmail}
                  onChange={(e) => setBrandingEmail(e.target.value)}
                  placeholder="contact@congty.vn"
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Địa chỉ</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Địa chỉ trụ sở..."
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Mã số thuế</label>
                <input
                  value={taxCode}
                  onChange={(e) => setTaxCode(e.target.value)}
                  placeholder="010xxxxxxx"
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Gói dịch vụ</label>
                <PlatformSelect
                  value={plan}
                  onChange={handlePlanChange}
                  options={[
                    { value: 'trial', label: 'Trial (Dùng thử)' },
                    { value: 'standard', label: 'Standard (Tiêu chuẩn)' },
                    { value: 'professional', label: 'Professional (Chuyên nghiệp)' },
                    { value: 'enterprise', label: 'Enterprise (Doanh nghiệp lớn)' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Giới hạn User</label>
                <input
                  type="number"
                  min={1}
                  value={maxUsers}
                  onChange={(e) => setMaxUsers(Number(e.target.value) || 1)}
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Hạn sử dụng</label>
                <input
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Giá gói (VNĐ)</label>
                <input
                  type="number"
                  min={0}
                  step={100000}
                  value={priceVnd}
                  onChange={(e) => setPriceVnd(Number(e.target.value) || 0)}
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono tabular-nums text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
            </div>
          </section>

          {/* Tài khoản Company Admin đầu tiên */}
          <section className="space-y-3 pt-4 border-t border-[#E4E4E7]">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#2D4A6E] flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px]">manage_accounts</span>
              <span>2. Tài khoản Company Admin đầu tiên (Vào /admin của Công ty)</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Họ tên Admin</label>
                <input
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="VD: Nguyễn Văn Quản Trị"
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  Email đăng nhập <span className="text-[#BA1A1A]">*</span>
                </label>
                <input
                  required
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@congty2.vn"
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  Mật khẩu <span className="text-[#BA1A1A]">*</span>
                </label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">
                  Username (để trống sẽ tự sinh)
                </label>
                <input
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="admin_ct2"
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Số điện thoại</label>
                <input
                  value={adminPhone}
                  onChange={(e) => setAdminPhone(e.target.value)}
                  placeholder="09xxxxxxxx"
                  className="w-full h-9 px-3 border border-[#D4D4D8] rounded-md text-xs font-mono text-[#18181B] focus:border-[#932616] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18181B] mb-1">Chu kỳ thanh toán</label>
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
            </div>
          </section>

          {/* Danh sách 10 module phẳng */}
          <section className="space-y-3 pt-4 border-t border-[#E4E4E7]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#2D4A6E] flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px]">inventory_2</span>
                <span>
                  3. Cấp phép Module cho Công ty ({enabledModules.length}/{catalog.length})
                </span>
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setEnabledModules(['dashboard', 'projects', 'tasks', 'personal'])}
                  className="h-7 px-2.5 rounded border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] font-semibold text-[#18181B] cursor-pointer"
                >
                  Cơ bản
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEnabledModules([
                      'dashboard',
                      'projects',
                      'tasks',
                      'finance',
                      'materials',
                      'documents',
                      'personal',
                    ])
                  }
                  className="h-7 px-2.5 rounded border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] font-semibold text-[#18181B] cursor-pointer"
                >
                  Chuẩn
                </button>
                <button
                  type="button"
                  onClick={() => setEnabledModules(catalog.map((m) => m.id))}
                  className="h-7 px-2.5 rounded border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] font-semibold text-[#18181B] cursor-pointer"
                >
                  Đủ 10 module
                </button>
              </div>
            </div>

            <div className="border border-[#D4D4D8] rounded-md overflow-hidden divide-y divide-[#E4E4E7]">
              {catalog.map((mod) => {
                const isCore = Boolean(mod.is_core);
                const checked = isCore || enabledModules.includes(mod.id);
                return (
                  <div
                    key={mod.id}
                    onClick={() => toggleModule(mod.id, isCore)}
                    className={`flex items-center justify-between gap-4 px-3.5 py-2.5 transition-colors ${
                      isCore ? 'bg-[#F9FAFB]/60' : 'bg-white hover:bg-[#F9FAFB] cursor-pointer'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#18181B]">{mod.name}</span>
                        <span className="text-[11px] font-mono text-[#2D4A6E]">{mod.id}</span>
                        {isCore ? (
                          <span className="text-[11px] font-semibold text-[#52525B]">Bắt buộc</span>
                        ) : checked ? (
                          <span className="text-[11px] font-semibold text-[#15803D]">Đang cấp</span>
                        ) : (
                          <span className="text-[11px] font-semibold text-[#52525B]">Chưa cấp</span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#52525B] mt-0.5 leading-snug">{mod.description}</p>
                    </div>
                    <ModuleToggleSwitch
                      checked={checked}
                      disabled={isCore}
                      ariaLabel={`Cấp phép module ${mod.name}`}
                      onChange={() => toggleModule(mod.id, isCore)}
                    />
                  </div>
                );
              })}
            </div>
          </section>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#E4E4E7]">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#18181B] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-5 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">check</span>
              <span>{submitting ? 'Đang khởi tạo...' : 'Tạo Công ty & Cấp tài khoản'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
