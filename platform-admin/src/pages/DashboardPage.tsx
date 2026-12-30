import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { platformApi } from '../services/platformApi';
import {
  CleanupLogsResult,
  PlatformCompany,
  PlatformDbHealth,
  PlatformModuleCatalogItem,
} from '../types/platform';
import { formatDateVN, getDaysUntilExpiry, StatusBadge } from '../components/StatusBadge';
import { CreateCompanyModal } from '../components/CreateCompanyModal';

export const DashboardPage: React.FC = () => {
  const [companies, setCompanies] = useState<PlatformCompany[]>([]);
  const [allModules, setAllModules] = useState<PlatformModuleCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [dbHealth, setDbHealth] = useState<PlatformDbHealth | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const [cleanupResult, setCleanupResult] = useState<CleanupLogsResult | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    setHealthError(null);
    try {
      const [compRes, healthRes] = await Promise.allSettled([
        platformApi.getCompanies(),
        platformApi.getSystemHealth(),
      ]);

      if (compRes.status === 'fulfilled') {
        setCompanies(compRes.value.companies || []);
        setAllModules(compRes.value.all_modules || []);
      } else {
        throw compRes.reason;
      }

      if (healthRes.status === 'fulfilled') {
        setDbHealth(healthRes.value);
      } else {
        setHealthError(
          healthRes.reason?.message ||
            'Chưa có dữ liệu sức khỏe DB (cần chạy migration 20261230_perf_composite_indexes_and_health.sql).'
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Không thể tải dữ liệu Dashboard sàn.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmCleanup = async () => {
    setCleanupRunning(true);
    setHealthError(null);
    try {
      const res = await platformApi.cleanupOldLogs(180);
      setCleanupResult(res.result);
      setCleanupModalOpen(false);
      await loadData();
    } catch (err: any) {
      setHealthError(err?.message || 'Không thể dọn log cũ.');
    } finally {
      setCleanupRunning(false);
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
          <h2 className="font-headline text-xl font-bold text-[#18181B]">
            XD SAAs — Điều hành Đa Doanh nghiệp
          </h2>
          <p className="text-xs text-[#52525B] mt-0.5">
            Tổng quan sức khỏe thuê bao toàn nền tảng, nhân sự đang hoạt động và cảnh báo hết hạn
          </p>
        </div>
        <div className="flex items-center gap-2">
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
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-9 px-3.5 rounded-md bg-[#932616] hover:bg-[#781D10] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[17px]">add</span>
            <span>Tạo Công ty mới</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-white border border-[#D4D4D8] border-l-4 border-l-[#BA1A1A] text-xs font-semibold text-[#BA1A1A]">
          {error}
        </div>
      )}

      {/* 5 KPI Cards phẳng */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-[#D4D4D8] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#52525B]">
            <span>Tổng công ty</span>
            <span className="material-symbols-outlined text-[18px] text-[#2D4A6E]">domain</span>
          </div>
          <div className="font-headline text-3xl font-bold text-[#18181B] mt-2 tabular-nums">
            {stats.totalCompanies}
          </div>
          <div className="text-[11px] text-[#52525B] mt-1">Tenant đã khởi tạo</div>
        </div>

        <div className="bg-white border border-[#D4D4D8] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#52525B]">
            <span>Đang hoạt động</span>
            <span className="material-symbols-outlined text-[18px] text-[#15803D]">check_circle</span>
          </div>
          <div className="font-headline text-3xl font-bold text-[#15803D] mt-2 tabular-nums">
            {stats.activeCompanies}
          </div>
          <div className="text-[11px] text-[#52525B] mt-1">Vận hành bình thường</div>
        </div>

        <div className="bg-white border border-[#D4D4D8] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#52525B]">
            <span>Sắp hết hạn (&le; 7d)</span>
            <span className="material-symbols-outlined text-[18px] text-[#B45309]">warning</span>
          </div>
          <div className="font-headline text-3xl font-bold text-[#B45309] mt-2 tabular-nums">
            {stats.expiringSoon.length}
          </div>
          <div className="text-[11px] text-[#52525B] mt-1">Gồm cả công ty quá hạn</div>
        </div>

        <div className="bg-white border border-[#D4D4D8] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#52525B]">
            <span>Đã khóa</span>
            <span className="material-symbols-outlined text-[18px] text-[#BA1A1A]">lock</span>
          </div>
          <div className="font-headline text-3xl font-bold text-[#BA1A1A] mt-2 tabular-nums">
            {stats.lockedCompanies}
          </div>
          <div className="text-[11px] text-[#52525B] mt-1">Tạm ngưng truy cập</div>
        </div>

        <div className="bg-white border border-[#D4D4D8] rounded-lg p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#52525B]">
            <span>Tổng user toàn sàn</span>
            <span className="material-symbols-outlined text-[18px] text-[#2D4A6E]">group</span>
          </div>
          <div className="font-headline text-3xl font-bold text-[#2D4A6E] mt-2 tabular-nums">
            {stats.totalUsers}
          </div>
          <div className="text-[11px] text-[#52525B] mt-1">Nhân sự &amp; Company Admin</div>
        </div>
      </div>

      {/* Công ty sắp hết hạn cần gia hạn */}
      <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-[#D4D4D8] flex items-center justify-between bg-[#F9FAFB]">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-[#B45309]">warning</span>
            <h3 className="font-headline text-sm font-bold text-[#18181B]">
              Danh sách Công ty Sắp Hết Hạn / Cần Gia Hạn ({stats.expiringSoon.length})
            </h3>
          </div>
          <Link to="/companies" className="text-xs font-semibold text-[#2D4A6E] hover:text-[#932616]">
            Xem tất cả công ty &rarr;
          </Link>
        </div>

        {stats.expiringSoon.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#52525B]">
            Hiện không có công ty nào sắp hết hạn trong vòng 7 ngày tới.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F9FAFB] text-[#52525B] font-semibold border-b border-[#E4E4E7]">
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
              <tbody className="divide-y divide-[#E4E4E7]">
                {stats.expiringSoon.map((c) => {
                  const days = getDaysUntilExpiry(c.expiry_date);
                  return (
                    <tr key={c.id} className="hover:bg-[#F9FAFB]">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#18181B]">{c.name}</div>
                        <div className="text-[11px] font-mono tabular-nums text-[#2D4A6E]">{c.code}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#52525B]">{c.admin_email}</td>
                      <td className="py-3 px-4 uppercase font-mono text-[11px] font-semibold text-[#18181B]">
                        {c.plan}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">{formatDateVN(c.expiry_date)}</td>
                      <td className="py-3 px-4 font-mono tabular-nums font-bold text-[#B45309]">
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
                          className="inline-flex items-center px-3 py-1.5 rounded-md bg-[#932616] text-white font-semibold hover:bg-[#781D10]"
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

      {/* Các công ty mới nhất trên sàn */}
      <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-[#D4D4D8] flex items-center justify-between bg-[#F9FAFB]">
          <h3 className="font-headline text-sm font-bold text-[#18181B]">
            Các công ty mới nhất trên sàn
          </h3>
          <Link to="/billing" className="text-xs font-semibold text-[#2D4A6E] hover:text-[#932616]">
            Lịch sử thanh toán &rarr;
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F9FAFB] text-[#52525B] font-semibold border-b border-[#E4E4E7]">
              <tr>
                <th className="py-2.5 px-4">Công ty</th>
                <th className="py-2.5 px-4">Gói / Hạn</th>
                <th className="py-2.5 px-4 text-center">User / Giới hạn</th>
                <th className="py-2.5 px-4 text-center">Module đang bật</th>
                <th className="py-2.5 px-4">Trạng thái</th>
                <th className="py-2.5 px-4 text-right">Quản lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7]">
              {companies.slice(0, 8).map((c) => (
                <tr key={c.id} className="hover:bg-[#F9FAFB]">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#18181B]">{c.name}</div>
                    <div className="text-[11px] font-mono tabular-nums text-[#52525B]">
                      <span className="text-[#2D4A6E] font-semibold">{c.code}</span> · {c.admin_email}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold uppercase text-[#18181B]">{c.plan}</div>
                    <div className="text-[11px] text-[#52525B] font-mono tabular-nums">
                      HSD: {formatDateVN(c.expiry_date)}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-center font-mono tabular-nums font-semibold text-[#18181B]">
                    {c.user_count} / {c.max_users}
                  </td>
                  <td className="py-3 px-4 text-center font-mono tabular-nums font-semibold text-[#2D4A6E]">
                    {c.enabled_modules.length} / {c.modules.length || 10}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={c.effective_status} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <Link
                      to={`/companies/${c.id}`}
                      className="text-xs font-semibold text-[#2D4A6E] hover:text-[#932616]"
                    >
                      Chi tiết &rarr;
                    </Link>
                  </td>
                </tr>
              ))}
              {!loading && companies.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#52525B]">
                    Chưa có công ty nào trên hệ thống.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sức khỏe Database & Storage */}
      <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-[#D4D4D8] flex flex-wrap items-center justify-between gap-3 bg-[#F9FAFB]">
          <div>
            <h3 className="font-headline text-sm font-bold text-[#18181B] flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px] text-[#2D4A6E]">database</span>
              <span>Sức khỏe Database &amp; Storage</span>
            </h3>
            <p className="text-[11px] text-[#52525B] mt-0.5">
              Theo dõi dung lượng các bảng dữ liệu lớn và Supabase Storage (giữ nguyên cấu hình &amp; chữ ký lương)
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {dbHealth && (
              <span className="text-[11px] font-mono tabular-nums text-[#52525B] bg-white border border-[#D4D4D8] rounded px-2.5 py-1">
                DB: <strong className="text-[#18181B]">{dbHealth.total_db_mb} MB</strong> · Storage:{' '}
                <strong className="text-[#18181B]">{dbHealth.total_storage_mb} MB</strong>
              </span>
            )}
            <button
              type="button"
              onClick={() => setCleanupModalOpen(true)}
              className="h-8 px-3 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-[#BA1A1A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">delete_sweep</span>
              <span>Dọn log cũ (&gt; 180 ngày)</span>
            </button>
          </div>
        </div>

        {cleanupResult && (
          <div className="px-5 py-3 bg-white border-b border-[#E4E4E7] border-l-4 border-l-[#15803D] text-xs text-[#15803D] font-semibold">
            Đã dọn sạch <span className="font-mono tabular-nums">{cleanupResult.total_deleted}</span> bản ghi cũ (&gt;{' '}
            <span className="font-mono tabular-nums">{cleanupResult.keep_days}</span> ngày):{' '}
            <span className="font-mono tabular-nums">{cleanupResult.deleted_notifications}</span> thông báo,{' '}
            <span className="font-mono tabular-nums">{cleanupResult.deleted_activity_logs}</span> log hoạt động,{' '}
            <span className="font-mono tabular-nums">{cleanupResult.deleted_webhook_logs}</span> webhook log.
          </div>
        )}

        {healthError ? (
          <div className="p-4 text-xs text-[#B45309] bg-white border-t border-[#E4E4E7] border-l-4 border-l-[#B45309] font-semibold">
            {healthError}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#E4E4E7]">
            <div className="p-4">
              <div className="text-xs font-semibold text-[#18181B] mb-2.5 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-[#2D4A6E]">table_chart</span>
                <span>Top bảng dữ liệu lớn nhất</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[#52525B] border-b border-[#E4E4E7]">
                    <tr>
                      <th className="py-1.5 pr-2 font-semibold">Bảng</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Số dòng (~)</th>
                      <th className="py-1.5 pl-2 text-right font-semibold">Dung lượng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {(dbHealth?.tables || []).slice(0, 8).map((t) => (
                      <tr key={t.table_name}>
                        <td className="py-1.5 pr-2 font-mono text-[#2D4A6E]">{t.table_name}</td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums text-[#52525B]">
                          {Number(t.row_estimate || 0).toLocaleString('vi-VN')}
                        </td>
                        <td className="py-1.5 pl-2 text-right font-mono tabular-nums font-semibold text-[#18181B]">
                          {t.total_mb} MB
                        </td>
                      </tr>
                    ))}
                    {(!dbHealth || dbHealth.tables.length === 0) && (
                      <tr>
                        <td colSpan={3} className="py-4 text-center text-[#52525B]">
                          Chưa có dữ liệu thống kê bảng.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs font-semibold text-[#18181B] mb-2.5 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-[#2D4A6E]">hard_drive</span>
                <span>Dung lượng Storage theo Bucket</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[#52525B] border-b border-[#E4E4E7]">
                    <tr>
                      <th className="py-1.5 pr-2 font-semibold">Bucket</th>
                      <th className="py-1.5 px-2 text-right font-semibold">Số file</th>
                      <th className="py-1.5 pl-2 text-right font-semibold">Dung lượng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {(dbHealth?.storage || []).map((b) => (
                      <tr key={b.bucket_id}>
                        <td className="py-1.5 pr-2 font-mono text-[#2D4A6E]">{b.bucket_id}</td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums text-[#52525B]">
                          {Number(b.file_count || 0).toLocaleString('vi-VN')}
                        </td>
                        <td className="py-1.5 pl-2 text-right font-mono tabular-nums font-semibold text-[#18181B]">
                          {b.total_mb} MB
                        </td>
                      </tr>
                    ))}
                    {(!dbHealth || dbHealth.storage.length === 0) && (
                      <tr>
                        <td colSpan={3} className="py-4 text-center text-[#52525B]">
                          Chưa có file nào trong Supabase Storage.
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

      <CreateCompanyModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        allModules={allModules}
        onCreated={loadData}
      />

      {cleanupModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-[#D4D4D8] max-w-md w-full overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D4D4D8] bg-[#F9FAFB] flex items-center justify-between">
              <h4 className="font-headline text-sm font-bold text-[#18181B]">
                Xác nhận dọn log cũ (&gt; 180 ngày)
              </h4>
              <button
                type="button"
                aria-label="Đóng"
                disabled={cleanupRunning}
                onClick={() => setCleanupModalOpen(false)}
                className="h-7 w-7 rounded border border-[#D4D4D8] bg-white text-[#52525B] hover:text-[#18181B] flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            </div>
            <div className="p-5 space-y-2.5 text-xs">
              <p className="text-[#18181B]">
                Hệ thống sẽ xóa các thông báo, webhook log và nhật ký hoạt động thông thường cũ hơn 180 ngày.
              </p>
              <p className="text-[11px] text-[#15803D] font-semibold">
                An toàn: Tuyệt đối giữ nguyên cấu hình công ty, phân quyền cấp bậc, xác nhận ký số bảng lương và push token.
              </p>
            </div>
            <div className="px-5 py-3 border-t border-[#E4E4E7] bg-[#F9FAFB] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={cleanupRunning}
                onClick={() => setCleanupModalOpen(false)}
                className="h-9 px-3.5 rounded-md border border-[#D4D4D8] bg-white text-xs font-semibold text-[#18181B] hover:bg-[#F3F4F6] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={cleanupRunning}
                onClick={() => void handleConfirmCleanup()}
                className="h-9 px-4 rounded-md bg-[#BA1A1A] hover:bg-[#932616] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {cleanupRunning ? 'Đang dọn...' : 'Xác nhận dọn log'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
