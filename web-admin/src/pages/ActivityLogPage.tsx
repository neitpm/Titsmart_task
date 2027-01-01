import { printCurrentView } from '../utils/nativeFileUtils';
import React, { useState, useMemo } from 'react';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import { ImportExportDropdown } from '../components/common/ImportExportDropdown';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, isSystemAdmin, isDirector, hasPermission } from '../services/authStore';
import { Modal } from '../components/common/Modal';
import { PullToRefresh } from '../components/common/PullToRefresh';
import { getLogNavigatePath, formatAuditDetail } from '../components/common/AuditInfoCell';
import { useUIStore } from '../services/uiStore';
import { ViewModeToolbar, resolveViewMode, AppViewMode } from '../components/common/ViewModeToolbar';

const parseDateKey = (timestamp: string): string => {
  const value = (timestamp || '').trim();
  if (!value) return 'unknown';

  const iso = new Date(value);
  if (!Number.isNaN(iso.getTime())) {
    return iso.toISOString().split('T')[0];
  }

  const parts = value.split(' ');
  const datePart = parts.length > 1 ? parts[1] : parts[0];
  const [d, m, y] = datePart.split('/');
  if (y && m && d) return `${y.padStart(4, '0')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;

  const isoMatch = value.match(/(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];

  return 'unknown';
};

const formatDateLabel = (dateKey: string): string => {
  if (dateKey === 'unknown') return 'Không xác định';
  const today = new Date().toISOString().split('T')[0];
  const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
  if (dateKey === today) return 'Hôm nay';
  if (dateKey === yesterday) return 'Hôm qua';
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
};

const parseTime = (timestamp: string): string => {
  const value = (timestamp || '').trim();
  if (!value) return '';

  const iso = new Date(value);
  if (!Number.isNaN(iso.getTime())) {
    return iso.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }

  const parts = value.split(' ');
  if (parts.length > 1) return parts[0];
  return value;
};

// Helper to determine action type for styling
const getActionTypeInfo = (action: string) => {
  const text = action.toLowerCase();
  if (text.includes('xóa') || text.includes('delete') || text.includes('hủy')) {
    return { color: 'text-red-700', bg: 'bg-red-50' };
  }
  if (text.includes('tạo mới') || text.includes('thêm') || text.includes('add') || text.includes('create')) {
    return { color: 'text-emerald-700', bg: 'bg-emerald-50' };
  }
  if (text.includes('chỉnh sửa') || text.includes('cập nhật') || text.includes('update') || text.includes('edit')) {
    return { color: 'text-primary', bg: 'bg-blue-50' };
  }
  return { color: 'text-slate-700', bg: 'bg-slate-100' };
};

// Không hiển thị các bản ghi kỹ thuật của trình duyệt/push notification trong
// nhật ký nghiệp vụ. Những bản ghi này chứa device_id, token, user_agent...
// và không phải là thao tác người dùng cần theo dõi.
const isTechnicalSystemLog = (action?: string): boolean => {
  const text = String(action || '').trim().toLowerCase();
  if (!text.startsWith('{')) return false;
  return (
    text.includes('device_id') ||
    text.includes('push_subscription') ||
    text.includes('user_agent') ||
    text.includes('webdevice_')
  );
};

type ActivityModule = 'all' | 'tasks' | 'attendance' | 'expenses' | 'field_logs' | 'library' | 'inventory' | 'documents';

const getActivityModule = (action?: string): Exclude<ActivityModule, 'all'> => {
  const text = String(action || '').toLowerCase();
  if (text.includes('chấm công') || text.includes('nghỉ phép') || text.includes('vào ca') || text.includes('ra ca')) return 'attendance';
  if (text.includes('chi phí') || text.includes('cấp quỹ') || text.includes('phiếu chi') || text.includes('thanh toán') || text.includes('bảng lương')) return 'expenses';
  if (text.includes('nhật ký hiện trường')) return 'field_logs';
  if (text.includes('thư viện') || text.includes('bản vẽ') || text.includes('hình ảnh thư viện')) return 'library';
  if (text.includes('kho') || text.includes('tồn kho') || text.includes('vật tư')) return 'inventory';
  if (text.includes('hồ sơ') || text.includes('chứng từ') || text.includes('tài liệu')) return 'documents';
  return 'tasks';
};

const renderActionText = (text: string, fullDetail: boolean = false) => {
    if (!text) return text;
    
    // Check if it has |Detail:
    let mainText = text;
    let detailText = '';
    const detailIndex = text.indexOf(' |Detail:');
    if (detailIndex !== -1) {
      mainText = text.substring(0, detailIndex);
      detailText = text.substring(detailIndex + 9);
    }

    const splitIndex = mainText.indexOf(': ');
    let renderedMain;
    if (splitIndex !== -1) {
      const actionPart = mainText.substring(0, splitIndex + 1);
      const variablePart = mainText.substring(splitIndex + 2);
      renderedMain = (
        <>
          {actionPart} <span className="font-extrabold">{variablePart}</span>
        </>
      );
    } else {
      renderedMain = <>{mainText}</>;
    }

    const cleanDetail = formatAuditDetail(detailText);
    if (fullDetail && cleanDetail) {
      return (
        <div className="flex flex-col gap-2">
          <div>{renderedMain}</div>
          <div className="text-xs text-slate-600 bg-white p-3 rounded-none border border-slate-200 italic shadow-sm whitespace-pre-wrap">
            {cleanDetail}
          </div>
        </div>
      );
    }
    return renderedMain;
  };

export const ActivityLogPage: React.FC = () => {
  const navigate = useNavigate();

  // Chế độ xem theo chuẩn appViewMode chung và toolbar
  // Nhật ký KHÔNG dùng Kanban -> tự động fallback Kanban về 'table_detailed'
  const appViewMode = useUIStore(s => s.appViewMode);
  const setAppViewMode = useUIStore(s => s.setAppViewMode);
  const supportedActivityModes: AppViewMode[] = ['grid', 'compact_grid', 'table', 'table_detailed'];
  const viewMode = resolveViewMode(appViewMode, supportedActivityModes);
  const activityLogs = useRealtimeStore(state => state.activityLogs);
  const projects = useRealtimeStore(state => state.projects);
  const fetchActivityLogs = useRealtimeStore(state => state.fetchActivityLogs);
  const user = useAuthStore(state => state.user);
  const isAdmin = isSystemAdmin(user);

  React.useEffect(() => {
    if (isAdmin) {
      fetchActivityLogs();
    }
  }, [isAdmin]);

  const getProjectName = (projCodeOrName: string) => {
    if (!projCodeOrName) return projCodeOrName;
    const proj = projects.find(p => p.code === projCodeOrName || p.name === projCodeOrName);
    return proj ? proj.name : projCodeOrName;
  };
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLog, setSelectedLog] = useState<any>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [moduleFilter, setModuleFilter] = useState<ActivityModule>('all');

  if (!isAdmin) {
    return (
      <div className="flex flex-col flex-1 items-center justify-center min-h-[400px] text-slate-500 bg-slate-50">
        <span className="material-symbols-outlined text-5xl text-slate-300 mb-2">lock</span>
        <h3 className="font-bold text-base text-slate-700">Quyền truy cập bị hạn chế</h3>
        <p className="text-xs text-slate-500 mt-1">Chỉ có Quản trị viên (Admin) mới có quyền xem Nhật ký hoạt động hệ thống.</p>
      </div>
    );
  }

  const filteredLogs = useMemo(() => {
    return activityLogs.filter((log) => {
      if (isTechnicalSystemLog(log.action)) return false;
      if (moduleFilter !== 'all' && getActivityModule(log.action) !== moduleFilter) return false;
      let matchDate = true;
      const logDate = parseDateKey(log.timestamp || '');
      if (dateFrom && logDate !== 'unknown') matchDate = matchDate && logDate >= dateFrom;
      if (dateTo && logDate !== 'unknown') matchDate = matchDate && logDate <= dateTo;

      let matchSearch = true;
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        matchSearch = 
          (log.action || '').toLowerCase().includes(query) ||
          (log.user || '').toLowerCase().includes(query) ||
          (log.project || '').toLowerCase().includes(query);
      }

      return matchDate && matchSearch;
    });
  }, [activityLogs, dateFrom, dateTo, searchQuery, moduleFilter]);

  const handleExportExcel = async () => {
    const data = filteredLogs.map((log, index) => ({
      'STT': index + 1,
      'Thời gian': log.timestamp || '',
      'Nhân sự': log.user || '',
      'Dự án': getProjectName(log.project) || '',
      'Thao tác / Hành động': log.action || ''
    }));

    if (data.length === 0) {
      alert('Không có dữ liệu nhật ký hoạt động để xuất!');
      return;
    }

    await exportToStyledExcel({
      fileName: `Nhat_Ky_Hoat_Dong_${new Date().toISOString().split('T')[0]}.xlsx`,
      sheetName: 'NhatKyHoatDong',
      title: 'BÁO CÁO NHẬT KÝ HOẠT ĐỘNG HỆ THỐNG',
      data,
    });
  };

  const groupedLogs = useMemo(() => {
    return filteredLogs.reduce((acc: Record<string, typeof activityLogs>, log) => {
      const dateKey = parseDateKey(log.timestamp || '');
      const label = formatDateLabel(dateKey);
      const headerText = dateKey !== 'unknown' ? (() => {
        const [y, m, d] = dateKey.split('-');
        return `${d}/${m}/${y}`;
      })() : 'Không xác định';

      const finalLabel = label === headerText ? headerText : `${label} (${headerText})`;
      
      if (!acc[finalLabel]) acc[finalLabel] = [];
      acc[finalLabel].push(log);
      return acc;
    }, {});
  }, [filteredLogs]);

  const hasFilters = dateFrom !== '' || dateTo !== '' || searchQuery !== '' || moduleFilter !== 'all';

  const clearFilters = () => {
    setDateFrom('');
    setDateTo('');
    setSearchQuery('');
    setModuleFilter('all');
  };

  let globalIndex = 0;

  return (
    <div className="flex flex-col flex-1 min-h-full bg-slate-50 relative overflow-hidden">
      {/* HEADER SECTION */}
      <section className="sticky top-0 z-30 border-b border-slate-200 bg-white px-3 pr-16 md:pr-20 py-2 md:py-0 md:h-12 flex flex-col md:flex-row justify-between items-start md:items-center gap-2 md:gap-4 shrink-0 shadow-xs">
        <div className="flex items-center justify-between w-full md:w-auto h-8 md:h-auto pr-12 md:pr-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <MobileMenuTrigger />
            <h1 className="page-title text-base md:text-lg font-extrabold text-slate-900 border-l-4 border-primary pl-2 shrink-0">Nhật ký hoạt động</h1>
          </div>
          <span className="flex items-center justify-center px-2 py-0.5 rounded-none bg-blue-50 text-primary text-[11px] font-bold border border-blue-100 whitespace-nowrap md:hidden">
            {filteredLogs.length} thao tác
          </span>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full md:w-auto justify-end">
          <span className="hidden md:flex items-center px-2 h-8 text-primary text-xs font-bold whitespace-nowrap">
            {filteredLogs.length} thao tác
          </span>
          
          <div className="relative hidden md:block w-56 min-w-0">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">search</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm hành động, nhân sự..."
              className="w-full pl-8 pr-2 h-8 bg-slate-100 border border-transparent rounded-md text-xs focus:ring-1 focus:ring-primary/30 focus:border-slate-300 focus:bg-white focus:outline-none transition-all"
            />
          </div>

          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value as ActivityModule)}
            className="h-8 rounded-md border border-transparent bg-transparent hover:bg-slate-100 px-2.5 text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer"
            title="Lọc theo phân hệ"
          >
            <option value="all">Tất cả phân hệ</option>
            <option value="tasks">Công việc</option>
            <option value="attendance">Chấm công</option>
            <option value="expenses">Chi phí</option>
            <option value="field_logs">Nhật ký hiện trường</option>
            <option value="library">Thư viện</option>
            <option value="inventory">Kho</option>
            <option value="documents">Hồ sơ</option>
          </select>

          <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto">
            <div className="flex-1 sm:flex-none flex items-center justify-between bg-white border border-slate-200 rounded-none px-2 h-8 focus-within:ring-1 focus-within:ring-primary transition-all">
              <span className="text-[11px] font-bold text-slate-500 mr-1 shrink-0">Từ</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="bg-transparent text-[11px] font-semibold text-slate-700 focus:outline-none w-[100px] cursor-pointer"
              />
              <span className="text-slate-300 mx-1 font-light shrink-0">|</span>
              <span className="text-[11px] font-bold text-slate-500 mr-1 shrink-0">Đến</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="bg-transparent text-[11px] font-semibold text-slate-700 focus:outline-none w-[100px] cursor-pointer"
              />
            </div>

            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                title="Xóa lọc"
                className="ui-btn-toolbar border border-slate-200 bg-white rounded-md font-bold text-slate-700 hover:bg-slate-50 shadow-xs transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-sm">filter_alt_off</span>
                <span className="hidden sm:inline">Xóa lọc</span>
              </button>
            )}

            {/* Export File Dropdown Menu */}
            <ImportExportDropdown
              onExportExcel={handleExportExcel}
              onExportCsv={handleExportExcel}
              onExportPdf={() => printCurrentView()}
              onExportWord={handleExportExcel}
              buttonClassName="!h-8"
            />
          </div>
        </div>
      </section>

      {/* MOBILE ACTIVITY LOG LIST (Master Spec Redesign) */}
      <div className="md:hidden flex-1 overflow-y-auto bg-slate-50 p-2 space-y-3 pb-16 md:pb-0 custom-scrollbar">
        {/* Top Search & Filter Bar */}
        <div className="bg-white border border-slate-200 rounded-none p-2.5 shadow-2xs space-y-2">
          <div className="relative">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-sm">search</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm hành động, nhân sự, dự án..."
              className="w-full bg-slate-50 border border-slate-200 rounded-none pl-8 pr-3 py-1.5 text-xs font-medium focus:outline-none focus:border-primary focus:bg-white transition-all h-8"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
            <button
              type="button"
              onClick={() => { setDateFrom(''); setDateTo(''); }}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                !dateFrom && !dateTo ? 'bg-primary text-white shadow-2xs' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Tất cả
            </button>
            <button
              type="button"
              onClick={() => {
                const today = new Date().toISOString().split('T')[0];
                setDateFrom(today);
                setDateTo(today);
              }}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                dateFrom === new Date().toISOString().split('T')[0] ? 'bg-primary text-white shadow-2xs' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => {
                const d = new Date();
                d.setDate(d.getDate() - 7);
                setDateFrom(d.toISOString().split('T')[0]);
                setDateTo(new Date().toISOString().split('T')[0]);
              }}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                dateFrom && dateFrom !== new Date().toISOString().split('T')[0] ? 'bg-primary text-white shadow-2xs' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Tuần này
            </button>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="py-12 text-center text-slate-500 bg-white rounded-none border border-slate-200 shadow-2xs">
            <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
              history_toggle_off
            </span>
            <span className="text-xs font-medium">Chưa có nhật ký hoạt động nào.</span>
          </div>
        ) : (
          Object.entries(groupedLogs).map(([dateLabel, logs]) => (
            <div key={dateLabel} className="space-y-2">
              {/* Date Separator Header */}
              <div className="flex items-center gap-2 px-1 text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                <span className="material-symbols-outlined text-primary text-base">calendar_month</span>
                <span>{dateLabel}</span>
                <span className="px-1.5 py-0.2 rounded bg-slate-200 text-slate-600 text-[11px] font-sans tabular-nums">
                  {logs.length}
                </span>
              </div>

              {/* Log Items */}
              <div className="space-y-2">
                {logs.map((log) => {
                  const actionInfo = getActionTypeInfo(log.action);
                  const borderAccent = actionInfo.color.includes('emerald')
                    ? 'border-l-4 border-l-emerald-500'
                    : actionInfo.color.includes('red')
                      ? 'border-l-4 border-l-rose-500'
                      : actionInfo.color.includes('primary') || actionInfo.color.includes('blue')
                        ? 'border-l-4 border-l-[#00236F]'
                        : 'border-l-4 border-l-slate-400';

                  return (
                    <div
                      key={log.id}
                      onClick={() => setSelectedLog(log)}
                      className={`bg-white border border-slate-200 rounded-none p-3 shadow-2xs space-y-1.5 active:scale-98 transition-all cursor-pointer relative ${borderAccent}`}
                    >
                      {/* Row 1: Avatar + Name + Time */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-6 h-6 rounded-full bg-slate-100 text-slate-700 font-bold text-[11px] flex items-center justify-center uppercase shrink-0">
                            {log.user ? log.user.charAt(0) : 'U'}
                          </div>
                          <span className="text-xs font-bold text-slate-900 truncate">{log.user}</span>
                        </div>
                        <span className="text-[11px] font-sans tabular-nums text-slate-500 shrink-0">
                          🕐 {parseTime(log.timestamp || '')}
                        </span>
                      </div>

                      {/* Row 2: Action Description */}
                      <div className="text-xs font-semibold text-slate-800 leading-snug">
                        {renderActionText(log.action)}
                      </div>

                      {/* Row 3: Project Info */}
                      {log.project && log.project !== 'COMPANY' && log.project !== 'Hệ thống' && (
                        <div className="text-[11px] text-slate-500 font-medium font-sans tabular-nums pt-0.5 border-t border-slate-100 truncate">
                          📁 Dự án: <b>{getProjectName(log.project)}</b>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* TABLE SECTION (Desktop Only) */}
      <div className="hidden md:flex flex-1 w-full max-w-full overflow-hidden flex-col">
        <section className="flex-1 grid grid-cols-1 gap-0 overflow-hidden">
          <div className="bg-white border-b border-r border-slate-200 shadow-xs overflow-hidden flex flex-col h-full">
            <PullToRefresh onRefresh={fetchActivityLogs} className="flex-1 overflow-x-auto overflow-y-auto custom-scrollbar relative">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 z-20 bg-slate-50 text-slate-500 uppercase text-[11px] shadow-[0_1px_2px_rgba(0,0,0,0.05)] border-b border-slate-200">
                  <tr>
                    <th className="text-left py-2 px-2.5 bg-slate-50 w-36">Thời gian</th>
                    <th className="text-left py-2 px-2.5 bg-slate-50 w-44">Nhân sự</th>
                    
                    <th className="text-left py-2 px-2.5 bg-slate-50 w-56">Dự án</th>
                    <th className="text-left py-2 px-3 bg-slate-50">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-8 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center">
                          <span className="material-symbols-outlined text-4xl text-slate-300 mb-2">history_toggle_off</span>
                          <span className="font-semibold text-sm">Chưa có nhật ký hoạt động</span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    Object.entries(groupedLogs).map(([dateLabel, logs]) => (
                      <React.Fragment key={dateLabel}>
                        <tr className="bg-slate-50/80 border-t-2 border-slate-200 group">
                          <td colSpan={4} className="py-1.5 px-3">
                            <div className="flex items-center gap-2">
                              <span className="material-symbols-outlined text-primary/70 text-[18px]">calendar_month</span>
                              <span className="text-xs font-extrabold text-slate-700">{dateLabel}</span>
                              <span className="px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-bold text-slate-500 shadow-xs">
                                {logs.filter(log => log.icon !== 'ATTENDANCE_SESSION').length} thao tác
                              </span>
                            </div>
                          </td>
                        </tr>
                        {logs.filter(log => log.icon !== 'ATTENDANCE_SESSION').map((log) => {
                          globalIndex++;
                          const timeStr = parseTime(log.timestamp || '');
                          const actionInfo = getActionTypeInfo(log.action);

                          return (
                            <tr key={log.id} onClick={() => setSelectedLog(log)} className="cursor-pointer hover:bg-slate-50 transition-colors border-t border-slate-100">
                              <td className="py-1.5 px-2.5 whitespace-nowrap">
                                <span className="font-bold text-slate-600 flex items-center gap-2">
                                  <span className="material-symbols-outlined text-[14px]">schedule</span>
                                  {timeStr}
                                </span>
                              </td>
                              <td className="py-1.5 px-2.5 whitespace-nowrap">
                                <span className="inline-flex items-center gap-2 text-slate-700 font-bold">
                                  <span className="material-symbols-outlined text-[13px] text-slate-500">person</span>
                                  {log.user}
                                </span>
                              </td>
                              
                              <td className="py-1.5 px-2.5 font-semibold text-slate-700 whitespace-nowrap">
                                {log.project === 'COMPANY' || !log.project || log.project === 'Hệ thống' ? (
                                  <span className="text-slate-500">-</span>
                                ) : (
                                  <span className="inline-flex items-center gap-2 text-indigo-700 font-bold">
                                    <span className="material-symbols-outlined text-[13px]">business_center</span>
                                    {getProjectName(log.project || "")}
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-3">
                                <span className={`inline-block text-[13px] font-bold ${actionInfo.color} leading-relaxed`}>
                                  {renderActionText(log.action)}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </PullToRefresh>
          </div>
        </section>
      </div>

      <Modal isOpen={!!selectedLog} onClose={() => setSelectedLog(null)} title="Chi tiết Nhật ký hoạt động">
        {selectedLog && (
          <div className="space-y-4 text-sm mt-2">
            <div className="flex flex-col gap-2 border-b pb-3 border-slate-100">
              <span className="text-slate-500 font-bold text-[11px] uppercase tracking-wider">Thời gian</span>
              <span className="font-bold text-slate-800">
                  {(() => {
                    const d = new Date(selectedLog.timestamp);
                    if (!Number.isNaN(d.getTime())) {
                      const hh = String(d.getHours()).padStart(2, '0');
                      const mm = String(d.getMinutes()).padStart(2, '0');
                      const ss = String(d.getSeconds()).padStart(2, '0');
                      const dd = String(d.getDate()).padStart(2, '0');
                      const mo = String(d.getMonth() + 1).padStart(2, '0');
                      const yy = d.getFullYear();
                      return `${hh}:${mm}:${ss} ${dd}/${mo}/${yy}`;
                    }
                    return selectedLog.timestamp;
                  })()}
                </span>
            </div>
            <div className="flex flex-col gap-2 border-b pb-3 border-slate-100">
              <span className="text-slate-500 font-bold text-[11px] uppercase tracking-wider">Nhân sự</span>
              <span className="font-bold text-slate-800 flex items-center gap-2">
                <span className="material-symbols-outlined text-base text-slate-500">person</span>
                {selectedLog.user}
              </span>
            </div>
            
            {selectedLog.project && selectedLog.project !== 'COMPANY' && selectedLog.project !== 'Hệ thống' && (
              <div className="flex flex-col gap-2 border-b pb-3 border-slate-100">
                <span className="text-slate-500 font-bold text-[11px] uppercase tracking-wider">Dự án</span>
                <div className="mt-1">
                  <span className="inline-flex items-center gap-2.5 text-indigo-700 font-bold">
                    <span className="material-symbols-outlined text-[13px]">business_center</span>
                    {getProjectName(selectedLog.project || "")}
                  </span>
                </div>
              </div>
            )}
            <div className="flex flex-col gap-2">
              <span className="text-slate-500 font-bold text-[11px] uppercase tracking-wider">Thao tác / Nội dung chi tiết</span>
              <div className="mt-1 p-4 bg-slate-50 rounded-none border border-slate-200 text-slate-700 font-medium leading-relaxed">
                {renderActionText(selectedLog.action, true)}
              </div>
            </div>
            <div className="pt-4 mt-4 border-t flex items-center justify-end gap-2">
              {(() => {
                const navTarget = getLogNavigatePath(selectedLog.action, selectedLog.project);
                if (!navTarget) return null;
                return (
                  <button
                    onClick={() => {
                      const target = navTarget;
                      setSelectedLog(null);
                      navigate(target, { state: { reset: Date.now() } });
                    }}
                    className="px-4 py-2 bg-primary hover:bg-primary-dark text-white font-bold rounded-none transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer text-xs"
                  >
                    <span className="material-symbols-outlined text-[16px]">open_in_new</span>
                    Đi đến mục này
                  </button>
                );
              })()}
              <button onClick={() => setSelectedLog(null)} className="px-5 py-2 bg-slate-100 border border-slate-200 hover:bg-slate-200 text-slate-700 font-bold rounded-none transition-colors cursor-pointer text-xs">
                Đóng
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
