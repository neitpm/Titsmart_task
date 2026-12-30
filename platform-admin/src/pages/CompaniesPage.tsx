import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { platformApi } from '../services/platformApi';
import { PlatformCompany, PlatformModuleCatalogItem } from '../types/platform';
import { formatDateVN, StatusBadge } from '../components/StatusBadge';
import { CreateCompanyModal } from '../components/CreateCompanyModal';
import { PlatformSelect } from '../components/PlatformSelect';

export const CompaniesPage: React.FC = () => {
  const [companies, setCompanies] = useState<PlatformCompany[]>([]);
  const [allModules, setAllModules] = useState<PlatformModuleCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'expired' | 'locked'>('ALL');
  const [planFilter, setPlanFilter] = useState<string>('ALL');
  const [createOpen, setCreateOpen] = useState(false);

  const loadCompanies = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await platformApi.getCompanies();
      setCompanies(res.companies || []);
      setAllModules(res.all_modules || []);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải danh sách công ty.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCompanies();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (statusFilter !== 'ALL' && c.effective_status !== statusFilter) return false;
      if (planFilter !== 'ALL' && String(c.plan || '').toLowerCase() !== planFilter) return false;
      if (q) {
        const hay = `${c.code} ${c.name} ${c.admin_email} ${c.plan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [companies, search, statusFilter, planFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-headline text-xl font-bold text-[#18181B]">
            Quản lý Công ty Khách hàng
          </h2>
          <p className="text-xs text-[#52525B] mt-0.5">
            Danh sách các doanh nghiệp trên XD SAAs, hạn thuê bao, giới hạn user và phân hệ được cấp
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadCompanies()}
            className="h-9 px-3 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#18181B] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span className={`material-symbols-outlined text-[16px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-9 px-4 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[17px]">add</span>
            <span>Tạo Công ty mới</span>
          </button>
        </div>
      </div>

      {/* Toolbar lọc */}
      <div className="bg-white border border-[#D4D4D8] rounded-lg p-3 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <span className="material-symbols-outlined text-[18px] text-[#52525B] absolute left-3 top-1/2 -translate-y-1/2">
            search
          </span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã công ty, tên công ty, email admin..."
            className="w-full h-9 pl-9 pr-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] outline-none focus:border-[#932616]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PlatformSelect
            value={planFilter}
            onChange={setPlanFilter}
            className="w-44"
            options={[
              { value: 'ALL', label: 'Tất cả gói cước' },
              { value: 'trial', label: 'Trial' },
              { value: 'standard', label: 'Standard' },
              { value: 'professional', label: 'Professional' },
              { value: 'enterprise', label: 'Enterprise' },
            ]}
          />
          <PlatformSelect
            value={statusFilter}
            onChange={(v) => setStatusFilter(v as 'ALL' | 'active' | 'expired' | 'locked')}
            className="w-48"
            options={[
              { value: 'ALL', label: `Tất cả trạng thái (${companies.length})` },
              { value: 'active', label: 'Đang chạy' },
              { value: 'expired', label: 'Hết hạn' },
              { value: 'locked', label: 'Đã khóa' },
            ]}
          />
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-white border border-[#D4D4D8] border-l-4 border-l-[#BA1A1A] text-xs font-semibold text-[#BA1A1A]">
          {error}
        </div>
      )}

      {/* Bảng công ty */}
      <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F9FAFB] text-[#52525B] font-semibold border-b border-[#E4E4E7]">
              <tr>
                <th className="py-3 px-4">Mã</th>
                <th className="py-3 px-4">Tên công ty</th>
                <th className="py-3 px-4">Email Company Admin</th>
                <th className="py-3 px-4">Gói cước</th>
                <th className="py-3 px-4 text-center">User / Tối đa</th>
                <th className="py-3 px-4 text-center">Module</th>
                <th className="py-3 px-4">Hạn sử dụng</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7]">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-[#F9FAFB]">
                  <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#2D4A6E]">
                    {c.code}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#18181B]">{c.name}</div>
                    {c.slogan && <div className="text-[11px] text-[#52525B]">{c.slogan}</div>}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#52525B]">{c.admin_email}</td>
                  <td className="py-3 px-4 uppercase font-mono font-semibold text-[#18181B]">
                    {c.plan}
                  </td>
                  <td className="py-3 px-4 text-center font-mono tabular-nums font-semibold text-[#18181B]">
                    {c.user_count} / {c.max_users}
                  </td>
                  <td className="py-3 px-4 text-center font-mono tabular-nums font-semibold text-[#2D4A6E]">
                    {c.enabled_modules.length}/10
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">{formatDateVN(c.expiry_date)}</td>
                  <td className="py-3 px-4">
                    <StatusBadge status={c.effective_status} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <Link
                      to={`/companies/${c.id}`}
                      className="inline-flex items-center px-3 py-1.5 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#932616] hover:text-white hover:border-[#932616] font-semibold text-[#18181B] transition-colors"
                    >
                      Cấu hình &rarr;
                    </Link>
                  </td>
                </tr>
              ))}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-[#52525B]">
                    Không tìm thấy công ty nào phù hợp bộ lọc.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <CreateCompanyModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        allModules={allModules}
        onCreated={loadCompanies}
      />
    </div>
  );
};
