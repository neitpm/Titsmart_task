import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, ScrollText, Search } from 'lucide-react';
import { platformApi } from '../services/platformApi';
import { PlatformAuditLogItem } from '../types/platform';

const ACTION_LABELS: Record<string, string> = {
  CREATE_COMPANY: 'Tạo công ty mới',
  UPDATE_COMPANY_MODULES: 'Cập nhật module công ty',
  UPDATE_COMPANY_STATUS: 'Đổi trạng thái / thông tin công ty',
  RENEW_SUBSCRIPTION: 'Gia hạn thuê bao',
  RESET_COMPANY_ADMIN_PASSWORD: 'Đặt lại mật khẩu Company Admin',
};

export const AuditPage: React.FC = () => {
  const [logs, setLogs] = useState<PlatformAuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const loadLogs = async () => {
    setLoading(true);
    try {
      const res = await platformApi.getAuditLogs();
      setLogs(res.logs || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((l) =>
      `${l.action} ${l.target_company_code || ''} ${l.actor_email || ''} ${JSON.stringify(l.details || {})}`
        .toLowerCase()
        .includes(q)
    );
  }, [logs, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <ScrollText className="w-5 h-5 text-[#002060]" />
            <span>Nhật ký Thao tác Super Admin (Platform Audit)</span>
          </h2>
          <p className="text-xs text-slate-500">
            Theo dõi toàn bộ lịch sử tạo tenant, cấp/khóa module, gia hạn và reset mật khẩu quản trị
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo hành động, mã công ty, email Super Admin hoặc chi tiết..."
            className="w-full h-9 pl-9 pr-3 border border-slate-200 rounded-lg text-xs outline-none focus:border-[#002060]"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 w-40">Thời gian</th>
                <th className="py-3 px-4">Người thực hiện</th>
                <th className="py-3 px-4">Hành động</th>
                <th className="py-3 px-4">Công ty</th>
                <th className="py-3 px-4">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50 align-top">
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                    {new Date(l.created_at).toLocaleString('vi-VN')}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-800">{l.actor_name || 'Super Admin'}</div>
                    <div className="text-[11px] font-mono text-slate-500">{l.actor_email}</div>
                  </td>
                  <td className="py-3 px-4">
                    <span className="inline-block px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[#002060] font-semibold">
                      {ACTION_LABELS[l.action] || l.action}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono font-bold text-slate-800">
                    {l.target_company_code || '-'}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-600 max-w-md break-all">
                    {JSON.stringify(l.details || {})}
                  </td>
                </tr>
              ))}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Chưa có nhật ký thao tác nào.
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
