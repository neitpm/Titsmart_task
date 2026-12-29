import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Lock,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react';
import { platformApi } from '../services/platformApi';
import { PlatformCompany, PlatformModuleCatalogItem } from '../types/platform';
import { formatDateVN, getDaysUntilExpiry, StatusBadge } from '../components/StatusBadge';
import { CreateCompanyModal } from '../components/CreateCompanyModal';

export const DashboardPage: React.FC = () => {
  const [companies, setCompanies] = useState<PlatformCompany[]>([]);
  const [allModules, setAllModules] = useState<PlatformModuleCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await platformApi.getCompanies();
      setCompanies(res.companies || []);
      setAllModules(res.all_modules || []);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải dữ liệu Dashboard sàn.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const stats = useMemo(() => {
    const totalCompanies = companies.length;
    const activeCompanies = companies.filter((c) => c.effective_status === 'active').length;
    const lockedCompanies = companies.filter((c) => c.effective_status === 'locked').length;
    const expiringSoon = companies.filter((c) => {
      if (c.effective_status === 'locked') return false;
      const days = getDaysUntilExpiry(c.expiry_date);
      return days !== null && days <= 7;
    });
    const totalUsers = companies.reduce((sum, c) => sum + Number(c.user_count || 0), 0);
    return {
      totalCompanies,
      activeCompanies,
      lockedCompanies,
      expiringSoon,
      totalUsers,
    };
  }, [companies]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Dashboard Điều Hành Sàn</h2>
          <p className="text-xs text-slate-500">
            Tổng quan sức khỏe thuê bao toàn nền tảng, số lượng người dùng và cảnh báo sắp hết hạn
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-9 px-3.5 rounded-lg bg-[#002060] hover:bg-[#001644] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo Công ty mới</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* 5 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Tổng công ty</span>
            <Building2 className="w-4 h-4 text-[#002060]" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-2 font-mono">
            {stats.totalCompanies}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Tenant đã khởi tạo</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Công ty đang chạy</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-2 font-mono">
            {stats.activeCompanies}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Hoạt động bình thường</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Sắp hết hạn (&le; 7 ngày)</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-amber-700 mt-2 font-mono">
            {stats.expiringSoon.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Gồm cả công ty quá hạn</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Đã khóa</span>
            <Lock className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-extrabold text-rose-700 mt-2 font-mono">
            {stats.lockedCompanies}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Tạm ngưng truy cập</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Tổng user toàn sàn</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#002060] mt-2 font-mono">
            {stats.totalUsers}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Tài khoản nhân sự &amp; Admin</div>
        </div>
      </div>

      {/* Công ty sắp hết hạn cần gia hạn */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Danh sách Công ty Sắp Hết Hạn / Cần Gia Hạn ({stats.expiringSoon.length})
            </h3>
          </div>
          <Link to="/companies" className="text-xs font-semibold text-[#002060] hover:underline">
            Xem tất cả công ty &rarr;
          </Link>
        </div>

        {stats.expiringSoon.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Hiện không có công ty nào sắp hết hạn trong vòng 7 ngày tới.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4">Mã &amp; Tên Công ty</th>
                  <th className="py-2.5 px-4">Admin liên hệ</th>
                  <th className="py-2.5 px-4">Gói</th>
                  <th className="py-2.5 px-4">Ngày hết hạn</th>
                  <th className="py-2.5 px-4">Còn lại</th>
                  <th className="py-2.5 px-4">Trạng thái</th>
                  <th className="py-2.5 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stats.expiringSoon.map((c) => {
                  const days = getDaysUntilExpiry(c.expiry_date);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{c.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{c.code}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-600">{c.admin_email}</td>
                      <td className="py-3 px-4 uppercase font-mono text-[11px] font-semibold text-slate-700">
                        {c.plan}
                      </td>
                      <td className="py-3 px-4 font-mono">{formatDateVN(c.expiry_date)}</td>
                      <td className="py-3 px-4 font-mono font-bold text-amber-700">
                        {days !== null && days < 0
                          ? `Quá hạn ${Math.abs(days)} ngày`
                          : `${days} ngày`}
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge status={c.effective_status} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Link
                          to={`/companies/${c.id}`}
                          className="inline-flex items-center px-3 py-1.5 rounded-lg bg-[#002060] text-white font-semibold hover:bg-[#001644]"
                        >
                          Gia hạn / Chi tiết
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Tổng quan nhanh các công ty */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <h3 className="text-sm font-bold text-slate-900">Các công ty mới nhất trên sàn</h3>
          <Link to="/billing" className="text-xs font-semibold text-[#002060] hover:underline">
            Lịch sử thanh toán &rarr;
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">Công ty</th>
                <th className="py-2.5 px-4">Gói / Hạn</th>
                <th className="py-2.5 px-4 text-center">User / Giới hạn</th>
                <th className="py-2.5 px-4 text-center">Module đang bật</th>
                <th className="py-2.5 px-4">Trạng thái</th>
                <th className="py-2.5 px-4 text-right">Quản lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companies.slice(0, 8).map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <div className="font-bold text-slate-900">{c.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {c.code} · {c.admin_email}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold uppercase text-slate-800">{c.plan}</div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      HSD: {formatDateVN(c.expiry_date)}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-center font-mono font-bold">
                    {c.user_count} / {c.max_users}
                  </td>
                  <td className="py-3 px-4 text-center font-mono font-bold text-[#002060]">
                    {c.enabled_modules.length} / {c.modules.length || 10}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={c.effective_status} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <Link
                      to={`/companies/${c.id}`}
                      className="text-xs font-bold text-[#002060] hover:underline"
                    >
                      Chi tiết &rarr;
                    </Link>
                  </td>
                </tr>
              ))}
              {!loading && companies.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Chưa có công ty nào trên hệ thống.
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
        onCreated={loadData}
      />
    </div>
  );
};
