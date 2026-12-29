import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { platformApi } from '../services/platformApi';
import { PlatformCompany, PlatformModuleCatalogItem } from '../types/platform';
import { formatDateVN, StatusBadge } from '../components/StatusBadge';
import { CreateCompanyModal } from '../components/CreateCompanyModal';

export const CompaniesPage: React.FC = () => {
  const [companies, setCompanies] = useState<PlatformCompany[]>([]);
  const [allModules, setAllModules] = useState<PlatformModuleCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'expired' | 'locked'>('ALL');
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
      if (q) {
        const hay = `${c.code} ${c.name} ${c.admin_email} ${c.plan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [companies, search, statusFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Quản lý Công ty Khách hàng</h2>
          <p className="text-xs text-slate-500">
            Danh sách các doanh nghiệp trên sàn SaaS, hạn thuê bao, giới hạn user và phân hệ được cấp
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadCompanies()}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-9 px-4 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo Công ty mới</span>
          </button>
        </div>
      </div>

      {/* Toolbar lọc */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã công ty, tên công ty, email admin..."
            className="w-full h-9 pl-9 pr-3 border border-slate-200 rounded-lg text-xs outline-none focus:border-[#002060]"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { key: 'ALL', label: `Tất cả (${companies.length})` },
              { key: 'active', label: 'Đang chạy' },
              { key: 'expired', label: 'Hết hạn' },
              { key: 'locked', label: 'Đã khóa' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer border ${
                statusFilter === tab.key
                  ? 'bg-[#002060] text-white border-[#002060]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* Bảng công ty */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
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
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono font-bold text-[#002060]">{c.code}</td>
                  <td className="py-3 px-4">
                    <div className="font-bold text-slate-900">{c.name}</div>
                    {c.slogan && <div className="text-[11px] text-slate-500">{c.slogan}</div>}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-700">{c.admin_email}</td>
                  <td className="py-3 px-4 uppercase font-semibold text-slate-700">{c.plan}</td>
                  <td className="py-3 px-4 text-center font-mono font-bold">
                    {c.user_count} / {c.max_users}
                  </td>
                  <td className="py-3 px-4 text-center font-mono font-bold text-[#002060]">
                    {c.enabled_modules.length}/10
                  </td>
                  <td className="py-3 px-4 font-mono">{formatDateVN(c.expiry_date)}</td>
                  <td className="py-3 px-4">
                    <StatusBadge status={c.effective_status} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <Link
                      to={`/companies/${c.id}`}
                      className="inline-flex items-center px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-[#002060] hover:text-white hover:border-[#002060] font-semibold text-slate-700 transition-colors"
                    >
                      Cấu hình &rarr;
                    </Link>
                  </td>
                </tr>
              ))}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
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
