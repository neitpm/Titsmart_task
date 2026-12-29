import React, { useState } from 'react';
import { X, Building2, UserCog, PackageCheck, Check } from 'lucide-react';
import { MODULE_CATALOG_FALLBACK, PlatformModuleCatalogItem } from '../types/platform';
import { platformApi } from '../services/platformApi';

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await platformApi.createCompany({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        slogan: slogan.trim() || 'PROJECT MANAGER',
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#002060] text-white flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 uppercase">
                Tạo Công ty Khách hàng Mới &amp; Cấp Gói Module
              </h2>
              <p className="text-xs text-slate-500">
                Khởi tạo đồng thời Tenant, tài khoản Company Admin đầu tiên và 10 phân hệ được phép sử dụng
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-6">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {/* Thông tin công ty & Gói */}
          <section className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#002060]" />
              <span>1. Thông tin Công ty &amp; Thuê bao</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mã công ty <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="VD: CONGTY_02"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono uppercase focus:ring-2 focus:ring-[#002060]/20 focus:border-[#002060] outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên công ty <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="VD: Công ty TNHH Xây dựng & Cơ điện ABC"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-[#002060]/20 focus:border-[#002060] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Slogan / Khẩu hiệu</label>
                <input
                  value={slogan}
                  onChange={(e) => setSlogan(e.target.value)}
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mã số thuế</label>
                <input
                  value={taxCode}
                  onChange={(e) => setTaxCode(e.target.value)}
                  placeholder="010xxxxxxx"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Gói dịch vụ</label>
                <select
                  value={plan}
                  onChange={(e) => handlePlanChange(e.target.value)}
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white outline-none"
                >
                  <option value="trial">Trial (Dùng thử)</option>
                  <option value="standard">Standard (Tiêu chuẩn)</option>
                  <option value="professional">Professional (Chuyên nghiệp)</option>
                  <option value="enterprise">Enterprise (Doanh nghiệp lớn)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Giới hạn User</label>
                <input
                  type="number"
                  min={1}
                  value={maxUsers}
                  onChange={(e) => setMaxUsers(Number(e.target.value) || 1)}
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Hạn sử dụng</label>
                <input
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Giá gói (VNĐ)</label>
                <input
                  type="number"
                  min={0}
                  step={100000}
                  value={priceVnd}
                  onChange={(e) => setPriceVnd(Number(e.target.value) || 0)}
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
                />
              </div>
            </div>
          </section>

          {/* Tài khoản Company Admin đầu tiên */}
          <section className="space-y-3 pt-2 border-t border-slate-200">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <UserCog className="w-3.5 h-3.5 text-[#002060]" />
              <span>2. Tài khoản Company Admin đầu tiên (Vào /admin của Công ty)</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Họ tên Admin</label>
                <input
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="VD: Nguyễn Văn Quản Trị"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email đăng nhập <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@congty2.vn"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mật khẩu <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Username (để trống sẽ tự sinh)
                </label>
                <input
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="admin_ct2"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Số điện thoại</label>
                <input
                  value={adminPhone}
                  onChange={(e) => setAdminPhone(e.target.value)}
                  placeholder="09xxxxxxxx"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Chu kỳ thanh toán</label>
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
            </div>
          </section>

          {/* Tick chọn 10 module */}
          <section className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <PackageCheck className="w-3.5 h-3.5 text-[#002060]" />
                <span>3. Cấp phép Module cho Công ty ({enabledModules.length}/{catalog.length})</span>
              </h3>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setEnabledModules(catalog.map((m) => m.id))}
                  className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700"
                >
                  Chọn tất cả
                </button>
                <button
                  type="button"
                  onClick={() => setEnabledModules(['dashboard', 'projects', 'tasks', 'personal'])}
                  className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700"
                >
                  Gói Cơ bản (4 module)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {catalog.map((mod) => {
                const isCore = Boolean(mod.is_core);
                const checked = isCore || enabledModules.includes(mod.id);
                return (
                  <label
                    key={mod.id}
                    className={`flex items-start gap-3 p-3 rounded-lg border transition-colors ${
                      isCore
                        ? 'bg-slate-50 border-slate-200 cursor-not-allowed'
                        : checked
                        ? 'bg-blue-50/40 border-[#002060]/40 cursor-pointer'
                        : 'bg-white border-slate-200 hover:border-slate-300 cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isCore}
                      onChange={() => toggleModule(mod.id, isCore)}
                      className="mt-0.5 w-4 h-4 accent-[#002060] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">{mod.name}</span>
                        <span className="text-[10px] font-mono text-slate-400">{mod.id}</span>
                        {isCore && (
                          <span className="px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 text-[10px] font-semibold">
                            Bắt buộc
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{mod.description}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-5 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{submitting ? 'Đang khởi tạo...' : 'Tạo Công ty & Cấp tài khoản'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
