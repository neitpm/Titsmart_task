import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useAuthStore, hasPermission, isDirector } from '../../services/authStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import {
  FundRequest,
  subscribeFundRequestUpdated,
} from '../../services/fundRequestService';
import { CompanyPaymentRequestModal } from '../fund/CompanyPaymentRequestModal';
import { FundRequestDetailModal } from '../fund/FundRequestDetailModal';
import { FileViewerItem } from '../common/FileViewerItem';
import { Modal } from '../common/Modal';
import { parseInvoiceUrls } from '../../utils/fileUploadHelper';
import { useTableColumnResize } from '../../services/useTableColumnResize';
import { ColumnResizeHandle } from '../common/ColumnResizeHandle';
import { StandardFilterToolbar } from '../common/StandardFilterToolbar';
import { RowActionMenu } from '../common/RowActionMenu';
import { api } from '../../services/apiSupabase';
import { MonthlyPayrollItem, Engineer, LeaveRequest, AttendanceAdjustmentRequest } from '../../types';
import { 
  generateMonthlyPayrollDraft, 
  calculateUserMonthlyAttendance,
  formatVND, 
  UserMonthlyTimesheetCalculation 
} from '../../utils/payrollCalculator';
import { DigitalSignatureModal } from './DigitalSignatureModal';
import { PayrollDisputeModal } from './PayrollDisputeModal';
import { PayrollSlipViewModal } from './PayrollSlipViewModal';
import { CustomSelect } from '../common/CustomSelect';
import { isTechnicalAdminUser } from '../../utils/taskPermission';

interface MonthlyPayrollTabProps {
  logs: any[];
  leaves: LeaveRequest[];
  adjustments: AttendanceAdjustmentRequest[];
  showToast: (msg: string, type: 'success' | 'error' | 'warning' | 'info') => void;
  isAdmin: boolean;
  canViewAll?: boolean;
  externalSearchQuery?: string;
  onRefresh?: () => Promise<void> | void;
  onCheckIn?: () => void;
}

export const MonthlyPayrollTab: React.FC<MonthlyPayrollTabProps> = ({
  logs,
  leaves,
  adjustments,
  showToast,
  isAdmin,
  canViewAll = false,
  externalSearchQuery,
  onRefresh,
  onCheckIn,
}) => {
  const hasViewAllPermission = Boolean(canViewAll || isAdmin);
  const { user } = useAuthStore();
  const engineers = useRealtimeStore(state => state.engineers);
  const [fundRequests, setFundRequests] = useState<FundRequest[]>([]);
  const loadFundRequests = useCallback(async () => {
    try {
      const list = await api.fundRequests.getAll({ page: 1, pageSize: 200 });
      setFundRequests(Array.isArray(list) ? list : []);
    } catch {
      // ignore fetch error
    }
  }, []);
  const canRequestPayrollPayment = Boolean(
    isDirector(user) ||
      isAdmin ||
      hasPermission(user, 'MANAGE_PAYROLL') ||
      hasPermission(user, 'EDIT_PAYMENTS') ||
      hasPermission(user, 'VIEW_FINANCE')
  );
  const [showActionMenu, setShowActionMenu] = useState(false);
  const actionMenuRef = useRef<HTMLDivElement>(null);
  const [payrollHeaderSlot, setPayrollHeaderSlot] = useState<HTMLElement | null>(null);
  const [payrollFilterSlot, setPayrollFilterSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const el = document.getElementById('payroll-header-actions');
    if (el && el !== payrollHeaderSlot) {
      setPayrollHeaderSlot(el);
    }
    const fEl = document.getElementById('payroll-filter-slot');
    if (fEl && fEl !== payrollFilterSlot) {
      setPayrollFilterSlot(fEl);
    }
  });
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (actionMenuRef.current && !actionMenuRef.current.contains(e.target as Node)) {
        setShowActionMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Bộ lọc Tháng & Năm (Mặc định tháng hiện tại)
  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());

  // Chế độ xem: 'my' (Cá nhân tôi) | 'all' (Toàn bộ nhân sự - Admin)
  const [viewScope, setViewScope] = useState<'my' | 'all'>('my');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('me');

  // Trạng thái bảo mật ẩn/hiện số tiền lương
  const [showSalaryAmounts, setShowSalaryAmounts] = useState<boolean>(true);
  const [openMonthMenu, setOpenMonthMenu] = useState<boolean>(false);
  const [openYearMenu, setOpenYearMenu] = useState<boolean>(false);

  // Dữ liệu bảng lương đã lưu từ cloud
  const [savedPayrolls, setSavedPayrolls] = useState<MonthlyPayrollItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // Modals
  const [signingItem, setSigningItem] = useState<MonthlyPayrollItem | null>(null);
  const [disputingItem, setDisputingItem] = useState<MonthlyPayrollItem | null>(null);
  const [viewingSlipItem, setViewingSlipItem] = useState<MonthlyPayrollItem | null>(null);
  const [selectedPayrollUserIds, setSelectedPayrollUserIds] = useState<string[]>([]);
  const [paymentModalConfig, setPaymentModalConfig] = useState<{
    isOpen: boolean;
    amount: number;
    purpose: string;
    payrollItemIds: string[];
  }>({ isOpen: false, amount: 0, purpose: '', payrollItemIds: [] });
  const [detailFundReq, setDetailFundReq] = useState<FundRequest | null>(null);
  const [uncPreviewUrls, setUncPreviewUrls] = useState<string[]>([]);
  const [uncPreviewIdx, setUncPreviewIdx] = useState(0);

  // Quản lý kéo thay đổi độ rộng cột bảng lương
  const defaultPayrollColWidths = useMemo(() => ({
    col_stt: 42,
    col_code: 78,
    col_name: 165,
    col_title: 110,
    col_actual_days: 92,
    col_field_days: 84,
    col_gross: 110,
    col_deduction: 100,
    col_net: 115,
    col_sign_status: 105,
    col_signature: 75,
    col_actions: 48,
  }), []);

  const { widths: colWidths, startResize, resetWidths } = useTableColumnResize({
    tableId: 'table_payroll_monthly_v2',
    defaultWidths: defaultPayrollColWidths,
  });

  // Admin filter & search
  const [adminSearch, setAdminSearch] = useState<string>('');

  useEffect(() => {
    if (externalSearchQuery !== undefined) {
      setAdminSearch(externalSearchQuery);
    }
  }, [externalSearchQuery]);
  const [adminStatusFilter, setAdminStatusFilter] = useState<'all' | 'signed' | 'pending' | 'disputed'>('all');
  const [adminRoleFilter, setAdminRoleFilter] = useState<string>('all');
  const [adminNameFilter, setAdminNameFilter] = useState<string>('all');

  // Nạp dữ liệu bảng lương đã lưu theo tháng/năm
  const fetchSavedPayrolls = async () => {
    setIsLoading(true);
    try {
      const data = await api.payroll.getAll(selectedMonth, selectedYear);
      setSavedPayrolls(data || []);
    } catch (err) {
      console.error('[Payroll] Lỗi tải dữ liệu bảng lương:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSavedPayrolls();
  }, [selectedMonth, selectedYear]);

  useEffect(() => {
    void loadFundRequests();
    const unsub = subscribeFundRequestUpdated(() => {
      void loadFundRequests();
    });
    return () => unsub();
  }, [loadFundRequests]);

  useEffect(() => {
    setSelectedPayrollUserIds([]);
  }, [selectedMonth, selectedYear]);

  // Thông tin kỹ sư của người dùng hiện tại
  const currentEngineer = useMemo(() => {
    return engineers.find(e => 
      e.id === user?.id || 
      (user?.name && e.name && e.name.trim().toLowerCase() === user.name.trim().toLowerCase())
    );
  }, [engineers, user]);

  // Kỹ sư/nhân sự được chọn để xem bảng chấm công
  const selectedEngineer = useMemo(() => {
    if (selectedEmployeeId === 'me' || !selectedEmployeeId) return currentEngineer;
    return engineers.find(e => e.id === selectedEmployeeId || (e as any).username === selectedEmployeeId);
  }, [engineers, selectedEmployeeId, currentEngineer]);

  const activeUserObj = useMemo(() => {
    if (selectedEmployeeId === 'me' || !selectedEngineer) return user;
    return {
      id: selectedEngineer.id,
      name: selectedEngineer.name,
      username: selectedEngineer.username,
      title: selectedEngineer.title,
    };
  }, [user, selectedEngineer, selectedEmployeeId]);

  // Tính toán bảng lương cá nhân cho user/nhân sự đang chọn
  const myPayrollItem = useMemo(() => {
    if (!activeUserObj) return null;
    const existing = savedPayrolls.find(p => String(p.userId) === String(activeUserObj.id));
    return generateMonthlyPayrollDraft({
      user: { id: activeUserObj.id, name: activeUserObj.name || activeUserObj.username || 'User', username: activeUserObj.username, title: activeUserObj.title },
      engineer: selectedEngineer,
      month: selectedMonth,
      year: selectedYear,
      logs,
      leaves,
      adjustments,
      existingPayroll: existing,
    });
  }, [activeUserObj, selectedEngineer, selectedMonth, selectedYear, logs, leaves, adjustments, savedPayrolls]);

  // Tính toán chi tiết chấm công từng ngày trong tháng của user/nhân sự đang chọn
  const myTimesheet = useMemo<UserMonthlyTimesheetCalculation | null>(() => {
    if (!activeUserObj) return null;
    return calculateUserMonthlyAttendance({
      userId: activeUserObj.id,
      userName: activeUserObj.name || activeUserObj.username || 'User',
      month: selectedMonth,
      year: selectedYear,
      logs,
      leaves,
      adjustments,
    });
  }, [activeUserObj, selectedMonth, selectedYear, logs, leaves, adjustments]);

  // Danh sách bảng lương của toàn bộ nhân viên (Dành cho người có quyền xem tất cả)
  const allEmployeesPayroll = useMemo(() => {
    if (!hasViewAllPermission) return [];

    // Danh sách hợp nhất tất cả nhân viên từ danh mục engineers (loại bỏ tài khoản admin kỹ thuật)
    const activeEngineers = engineers.filter(e => !isTechnicalAdminUser(e) && e.name && e.name.trim());

    return activeEngineers.map(eng => {
      const existing = savedPayrolls.find(p => 
        String(p.userId) === String(eng.id) || 
        (p.userName && p.userName.trim().toLowerCase() === eng.name.trim().toLowerCase())
      );
      return generateMonthlyPayrollDraft({
        user: { id: eng.id, name: eng.name, username: eng.username, title: eng.title },
        engineer: eng,
        month: selectedMonth,
        year: selectedYear,
        logs,
        leaves,
        adjustments,
        existingPayroll: existing,
      });
    });
  }, [hasViewAllPermission, engineers, savedPayrolls, selectedMonth, selectedYear, logs, leaves, adjustments]);

  // Thống kê tiến độ ký của toàn công ty
  const adminStats = useMemo(() => {
    const total = allEmployeesPayroll.length;
    const signed = allEmployeesPayroll.filter(p => p.signatureStatus === 'signed').length;
    const disputed = allEmployeesPayroll.filter(p => p.signatureStatus === 'disputed').length;
    const pending = total - signed - disputed;
    const percent = total > 0 ? Math.round((signed / total) * 100) : 0;
    return { total, signed, disputed, pending, percent };
  }, [allEmployeesPayroll]);

  // Lọc bảng lương cho Admin
  const filteredAdminPayroll = useMemo(() => {
    return allEmployeesPayroll.filter(item => {
      if (adminStatusFilter !== 'all' && item.signatureStatus !== adminStatusFilter) return false;
      if (adminRoleFilter !== 'all' && (item.role || '') !== adminRoleFilter) return false;
      if (adminNameFilter !== 'all' && (item.userName || '') !== adminNameFilter) return false;
      if (adminSearch.trim()) {
        const q = adminSearch.toLowerCase();
        const matchName = item.userName.toLowerCase().includes(q);
        const matchCode = (item.userCode || '').toLowerCase().includes(q);
        const matchTitle = (item.userTitle || '').toLowerCase().includes(q);
        return matchName || matchCode || matchTitle;
      }
      return true;
    });
  }, [allEmployeesPayroll, adminStatusFilter, adminRoleFilter, adminNameFilter, adminSearch]);

  const payrollPeriodRef = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
  const periodLabel = `${String(selectedMonth).padStart(2, '0')}/${selectedYear}`;

  const periodPayrollRequests = useMemo(() => {
    return fundRequests.filter((fr) => {
      if (fr.sourceType !== 'PAYROLL') return false;
      if (fr.status === 'REJECTED') return false;
      if (fr.sourceRef) return fr.sourceRef === payrollPeriodRef;
      return String(fr.purpose || '').includes(periodLabel);
    });
  }, [fundRequests, payrollPeriodRef, periodLabel]);

  const getEmployeePayrollRequest = (userId: string): FundRequest | null => {
    const specific = periodPayrollRequests.find(
      (fr) => Array.isArray(fr.payrollItemIds) && fr.payrollItemIds.includes(String(userId))
    );
    if (specific) return specific;
    const periodWide = periodPayrollRequests.find(
      (fr) => !Array.isArray(fr.payrollItemIds) || fr.payrollItemIds.length === 0
    );
    return periodWide || null;
  };

  const handleOpenPayrollPaymentModal = () => {
    const sourcePool = allEmployeesPayroll.length > 0
      ? allEmployeesPayroll
      : (myPayrollItem ? [myPayrollItem] : []);
    const selectedSet = new Set(selectedPayrollUserIds);
    const chosen = selectedSet.size > 0
      ? sourcePool.filter((it) => selectedSet.has(String(it.userId)))
      : sourcePool.filter((it) => !getEmployeePayrollRequest(String(it.userId)) && (it.netSalary || 0) > 0);
    const targets = chosen.length > 0 ? chosen : sourcePool.filter((it) => (it.netSalary || 0) > 0);
    const totalNet = targets.reduce((sum, it) => sum + Math.max(0, Number(it.netSalary || 0)), 0);
    setPaymentModalConfig({
      isOpen: true,
      amount: Math.round(totalNet),
      purpose: `Chi trả lương Tháng ${periodLabel} (${targets.length} nhân sự)`,
      payrollItemIds: targets.map((it) => String(it.userId)),
    });
  };

  const renderPayrollPayStatus = (req: FundRequest | null, compact = false) => {
    if (!req) {
      return (
        <span className="text-[11px] text-slate-400 font-medium">Chưa đề nghị</span>
      );
    }
    const uncUrls = parseInvoiceUrls(req.transferDocUrl);
    if (req.status === 'COMPLETED' || req.status === 'TRANSFERRED_WAITING_CONFIRMATION') {
      return (
        <div className="inline-flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDetailFundReq(req);
            }}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 hover:underline whitespace-nowrap cursor-pointer"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
            <span>Đã thanh toán</span>
          </button>
          {uncUrls.length > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setUncPreviewUrls(uncUrls);
                setUncPreviewIdx(0);
              }}
              className="px-1.5 py-0.5 rounded border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-[11px] font-bold text-[#932616] cursor-pointer"
            >
              Xem UNC
            </button>
          )}
        </div>
      );
    }
    const isWaitTransfer =
      req.status === 'APPROVED_WAITING_ACCOUNTING' || req.status === 'ACCOUNTING_PROCESSING';
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setDetailFundReq(req);
        }}
        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold hover:underline whitespace-nowrap cursor-pointer ${
          isWaitTransfer ? 'text-[#2D4A6E]' : 'text-amber-700'
        } ${compact ? 'text-[11px]' : ''}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${isWaitTransfer ? 'bg-[#2D4A6E]' : 'bg-amber-600'}`} />
        <span>{isWaitTransfer ? 'Chờ kế toán chuyển' : 'Chờ duyệt chi'}</span>
      </button>
    );
  };

  const handleUpdatePayrollItem = (updated: MonthlyPayrollItem) => {
    setSavedPayrolls(prev => {
      const idx = prev.findIndex(p => p.id === updated.id || (p.userId === updated.userId && p.month === updated.month && p.year === updated.year));
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = updated;
        return copy;
      }
      return [updated, ...prev];
    });
  };

  return (
    <div className="w-full flex flex-col">
      {/* HEADER: BỘ LỌC THỜI GIAN & CHẾ ĐỘ XEM */}
      <div className="bg-white px-3 sm:px-4 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0 sticky top-0 z-20">
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center gap-1 text-xs">
            <span className="material-symbols-outlined text-[17px] text-primary">calendar_month</span>
            <div className="relative">
              <button
                type="button"
                onClick={() => { setOpenMonthMenu(v => !v); setOpenYearMenu(false); }}
                className="h-9 md:h-8 px-2.5 border border-transparent bg-transparent hover:bg-slate-100 rounded-md font-semibold text-[#002060] inline-flex items-center gap-1 cursor-pointer text-xs whitespace-nowrap transition-colors"
              >
                <span>Tháng {selectedMonth}</span>
                <span className="material-symbols-outlined text-[15px] text-slate-500">expand_more</span>
              </button>
              {openMonthMenu && (
                <div className="absolute left-0 top-full mt-1 w-28 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-md shadow-sm z-40 py-1">
                  {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => { setSelectedMonth(m); setOpenMonthMenu(false); }}
                      className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between cursor-pointer ${
                        selectedMonth === m ? 'bg-blue-50 text-[#002060] font-bold' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>Tháng {m}</span>
                      {selectedMonth === m && <span className="material-symbols-outlined text-[14px]">check</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => { setOpenYearMenu(v => !v); setOpenMonthMenu(false); }}
                className="h-9 md:h-8 px-2.5 border border-transparent bg-transparent hover:bg-slate-100 rounded-md font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer text-xs whitespace-nowrap transition-colors"
              >
                <span>Năm {selectedYear}</span>
                <span className="material-symbols-outlined text-[15px] text-slate-500">expand_more</span>
              </button>
              {openYearMenu && (
                <div className="absolute left-0 top-full mt-1 w-28 bg-white border border-slate-200 rounded-md shadow-sm z-40 py-1">
                  {[2024, 2025, 2026, 2027].map(y => (
                    <button
                      key={y}
                      type="button"
                      onClick={() => { setSelectedYear(y); setOpenYearMenu(false); }}
                      className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between cursor-pointer ${
                        selectedYear === y ? 'bg-blue-50 text-[#002060] font-bold' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>Năm {y}</span>
                      {selectedYear === y && <span className="material-symbols-outlined text-[14px]">check</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSalaryAmounts(prev => !prev)}
            className="ui-btn-toolbar bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-md border border-slate-200 transition cursor-pointer"
            title={showSalaryAmounts ? 'Ẩn số tiền lương bảo mật' : 'Hiển thị số tiền lương'}
          >
            <span className="material-symbols-outlined text-[16px]">
              {showSalaryAmounts ? 'visibility_off' : 'visibility'}
            </span>
            <span className="hidden sm:inline">{showSalaryAmounts ? 'Ẩn số tiền' : 'Hiện số tiền'}</span>
          </button>

          {onRefresh && (
            <button
              type="button"
              onClick={async () => {
                await onRefresh();
                await fetchSavedPayrolls();
                showToast('Đã làm mới dữ liệu chấm công & lương thành công!', 'info');
              }}
              className="ui-btn-toolbar bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-md border border-slate-200 transition cursor-pointer"
              title="Tải lại dữ liệu mới nhất từ máy chủ"
            >
              <span className={`material-symbols-outlined text-[15px] ${isLoading ? 'animate-spin text-primary' : ''}`}>
                refresh
              </span>
              <span className="hidden sm:inline">Làm mới</span>
            </button>
          )}
        </div>

        {/* Chuyển đổi giữa Chế độ cá nhân & Chế độ xem toàn bộ nhân sự + Yêu cầu thanh toán lương */}
        <div className="flex flex-wrap items-center gap-1.5">
          {canRequestPayrollPayment && (
            <button
              type="button"
              onClick={handleOpenPayrollPaymentModal}
              className="ui-btn-toolbar bg-[#932616] hover:bg-[#781D10] text-white rounded-md font-bold cursor-pointer"
            >
              <span className="material-symbols-outlined text-[14px]">payments</span>
              <span>
                {selectedPayrollUserIds.length > 0
                  ? `Yêu cầu thanh toán lương (${selectedPayrollUserIds.length})`
                  : 'Yêu cầu thanh toán lương'}
              </span>
            </button>
          )}

          {hasViewAllPermission && (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="ui-segment-wrap">
                <button
                  type="button"
                  onClick={() => { setViewScope('my'); setSelectedEmployeeId('me'); }}
                  className={`ui-segment-btn transition-all cursor-pointer ${
                    viewScope === 'my' && selectedEmployeeId === 'me'
                      ? 'bg-white text-primary shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Của tôi
                </button>
                <button
                  type="button"
                  onClick={() => setViewScope('all')}
                  className={`ui-segment-btn transition-all cursor-pointer ${
                    viewScope === 'all'
                      ? 'bg-primary text-white shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tất cả ({adminStats.total})
                </button>
              </div>

              {/* Selector chọn nhân sự cụ thể */}
              {(viewScope === 'all' || selectedEmployeeId !== 'me') && (
                <CustomSelect
                  variant="toolbar"
                  value={viewScope === 'all' ? 'all' : selectedEmployeeId}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'all') {
                      setViewScope('all');
                    } else {
                      setSelectedEmployeeId(val);
                      setViewScope('my');
                    }
                  }}
                  searchable={true}
                  className="max-w-[195px]"
                >
                  <option value="all">Tất cả nhân sự ({adminStats.total})</option>
                  {engineers.filter((eng) => !isTechnicalAdminUser(eng)).map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.name} ({eng.title || 'NV'})
                    </option>
                  ))}
                </CustomSelect>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ===================== VIEW 1: BẢNG LƯƠNG & CHẤM CÔNG CÁ NHÂN ===================== */}
      {viewScope === 'my' && myPayrollItem && (
        <div className="w-full flex flex-col pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:pb-0">
          {/* BANNER TRẠNG THÁI KÝ XÁC NHẬN */}
          <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className={`px-2 py-1 rounded text-xs font-bold border inline-flex items-center justify-center gap-1 shrink-0 ${
                  myPayrollItem.signatureStatus === 'signed'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : myPayrollItem.signatureStatus === 'disputed'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-blue-50 text-blue-800 border-blue-200'
                }`}
                title={
                  myPayrollItem.signatureStatus === 'signed'
                    ? 'Đã ký xác nhận'
                    : myPayrollItem.signatureStatus === 'disputed'
                    ? 'Đang phản hồi'
                    : 'Chờ ký xác nhận'
                }
              >
                <span className="material-symbols-outlined text-[18px]">
                  {myPayrollItem.signatureStatus === 'signed'
                    ? 'verified'
                    : myPayrollItem.signatureStatus === 'disputed'
                    ? 'help_outline'
                    : 'edit_note'}
                </span>
                <span className="hidden sm:inline">
                  {myPayrollItem.signatureStatus === 'signed'
                    ? 'Đã ký xác nhận'
                    : myPayrollItem.signatureStatus === 'disputed'
                    ? 'Đang phản hồi'
                    : 'Chờ ký xác nhận'}
                </span>
              </span>

              <div>
                <p className="text-xs text-slate-700 leading-normal">
                  {myPayrollItem.signatureStatus === 'signed' ? (
                    <>
                      Đã ký xác nhận điện tử lúc{' '}
                      <span className="font-semibold text-slate-900">{myPayrollItem.signedAt ? new Date(myPayrollItem.signedAt).toLocaleString('vi-VN') : ''}</span>. Bảng công và phiếu thanh toán lương Tháng {selectedMonth}/{selectedYear} đã được chốt.
                    </>
                  ) : myPayrollItem.signatureStatus === 'disputed' ? (
                    <>
                      Nội dung thắc mắc: <span className="font-medium text-slate-900">"{myPayrollItem.disputeNote}"</span>. Bộ phận kế toán đang xử lý đối soát số liệu.
                    </>
                  ) : (
                    <>
                      Vui lòng kiểm tra đối chiếu ngày công ({myPayrollItem.actualWorkingDays} công) và số tiền thực lĩnh Tháng {selectedMonth}/{selectedYear} trước khi ký xác nhận.
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Nút hành động (Portal lên header vị trí nút Chấm công) */}
            {(() => {
              const activeSlot = (payrollHeaderSlot && document.body.contains(payrollHeaderSlot))
                ? payrollHeaderSlot
                : (typeof document !== 'undefined' ? document.getElementById('payroll-header-actions') : null);
              const menuEl = (
                <div className="relative shrink-0 no-drag-region electron-no-drag" ref={actionMenuRef}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowActionMenu(v => !v);
                    }}
                    className="ui-btn-toolbar bg-primary text-white rounded-md font-bold hover:bg-primary-dark active:scale-95 transition-all shadow-xs cursor-pointer no-drag-region electron-no-drag"
                  >
                    <span>Chức năng</span>
                    <span className="material-symbols-outlined text-[14px]">expand_more</span>
                  </button>
                  {showActionMenu && (
                    <div
                      onMouseDown={(e) => e.stopPropagation()}
                      className="absolute right-0 top-full mt-1.5 z-[99999] w-52 rounded-none border border-slate-200 bg-white p-1.5 shadow-2xl animate-in fade-in zoom-in duration-100 no-drag-region electron-no-drag"
                    >
                      {onCheckIn && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowActionMenu(false);
                            onCheckIn();
                          }}
                          className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-primary hover:bg-blue-50 cursor-pointer transition-colors"
                        >
                          <span className="material-symbols-outlined text-[18px] text-primary">fingerprint</span>
                          <span>Chấm công</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowActionMenu(false);
                          setViewingSlipItem(myPayrollItem);
                        }}
                        className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <span className="material-symbols-outlined text-[18px] text-slate-600">print</span>
                        <span>Xem & In phiếu A4</span>
                      </button>
                      {myPayrollItem.signatureStatus !== 'signed' && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowActionMenu(false);
                              setDisputingItem(myPayrollItem);
                            }}
                            className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-amber-700 hover:bg-amber-50 cursor-pointer transition-colors"
                          >
                            <span className="material-symbols-outlined text-[18px] text-amber-600">chat_bubble_outline</span>
                            <span>Phản hồi</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowActionMenu(false);
                              setSigningItem(myPayrollItem);
                            }}
                            className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-indigo-700 hover:bg-indigo-50 cursor-pointer transition-colors border-t border-slate-100 mt-1 pt-1.5"
                          >
                            <span className="material-symbols-outlined text-[18px] text-indigo-600">draw</span>
                            <span>Ký xác nhận</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
              return activeSlot ? createPortal(menuEl, activeSlot) : null;
            })()}
          </div>

          {/* 4 CARD CHỈ SỐ TỔNG QUAN (PHONG CÁCH CHUẨN ERP DOANH NGHIỆP, NỔI BẬT SẮC NÉT) */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-0 p-0 divide-x divide-y md:divide-y-0 divide-slate-200 bg-white border-b border-slate-200">
            {/* 1. Công thực tế */}
            <div className="bg-white p-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Ngày công thực tế</span>
                <span className="material-symbols-outlined text-slate-500 text-[18px]">event_available</span>
              </div>
              <div className="flex items-baseline gap-1.5 my-0.5">
                <span className="text-2xl font-black text-slate-900">{myPayrollItem.actualWorkingDays}</span>
                <span className="text-xs text-slate-500 font-medium">/ {myPayrollItem.standardWorkingDays} công</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5">
                <span>{myPayrollItem.paidLeaveDays} phép năm</span>
                <span className="text-slate-300">•</span>
                <span>{myPayrollItem.sundayWorkingDays} chủ nhật</span>
              </div>
            </div>

            {/* 2. Công trường & Đi ngoài */}
            <div className="bg-white p-3.5 rounded-none border border-slate-200 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Công trường / Đi ngoài</span>
                <span className="material-symbols-outlined text-slate-500 text-[18px]">engineering</span>
              </div>
              <div className="flex items-baseline gap-1.5 my-0.5">
                <span className="text-2xl font-black text-slate-900">{myPayrollItem.fieldWorkDays}</span>
                <span className="text-xs text-slate-500 font-medium">ngày công trường</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Công tác ngoài: <strong className="text-slate-700">{myPayrollItem.remoteWorkDays}</strong> ngày
              </div>
            </div>

            {/* 3. Tăng ca OT */}
            <div className="bg-white p-3.5 rounded-none border border-slate-200 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Giờ làm thêm (OT)</span>
                <span className="material-symbols-outlined text-slate-500 text-[18px]">schedule</span>
              </div>
              <div className="flex items-baseline gap-1.5 my-0.5">
                <span className="text-2xl font-black text-slate-900">
                  {myPayrollItem.otHoursNormal + myPayrollItem.otHoursSunday + myPayrollItem.otHoursHoliday}
                </span>
                <span className="text-xs text-slate-500 font-medium">giờ làm thêm</span>
              </div>
              <div className="text-[11px] text-slate-600 mt-1 font-medium">
                Tiền OT: <strong className="text-slate-900">{showSalaryAmounts ? formatVND(myPayrollItem.otPay) : '•••••• đ'}</strong>
              </div>
            </div>

            {/* 4. Thực lĩnh (Net Salary) - Nổi bật sang trọng theo chuẩn tài chính */}
            <div className="bg-blue-50/60 p-3.5 rounded-none border border-blue-200/90 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-blue-900 mb-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-900">Thực lĩnh tháng</span>
                <span className="material-symbols-outlined text-primary text-[18px]">payments</span>
              </div>
              <div className="my-0.5">
                <span className="text-2xl font-black text-primary tracking-tight font-sans tabular-nums">
                  {showSalaryAmounts ? formatVND(myPayrollItem.netSalary) : '•••••••• đ'}
                </span>
              </div>
              <div className="text-[11px] text-blue-900/80 mt-1 font-medium">
                Tổng thu nhập: <strong className="text-blue-950">{showSalaryAmounts ? formatVND(myPayrollItem.grossIncome) : '•••••• đ'}</strong>
              </div>
            </div>
          </div>

          {/* CHI TIẾT 2 CỘT: BẢNG LƯƠNG & BẢNG NHẬT KÝ CHẤM CÔNG */}
          <div className="grid grid-cols-1 lg:grid-cols-12 bg-white border-b border-slate-200">
            {/* CỘT TRÁI: BẢNG NHẬT KÝ CHẤM CÔNG TỪNG NGÀY TRONG THÁNG (7 COLS) */}
            <div className="lg:col-span-7 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
              <div className="p-3 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-base">calendar_today</span>
                  <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wide">
                    Nhật ký chấm công Tháng {selectedMonth}/{selectedYear}
                  </h3>
                </div>
                <span className="text-[11px] text-slate-500 font-medium">
                  {myTimesheet?.days.length} ngày trong tháng
                </span>
              </div>

              {/* Mobile Timesheet Log List (Flush Zero-Margin) */}
              <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
                {myTimesheet?.days.map((d) => {
                  const isToday = new Date().toDateString() === new Date(selectedYear, selectedMonth - 1, d.dayNumber).toDateString();
                  return (
                    <div
                      key={d.dayNumber}
                      className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 ${
                        d.isSunday ? 'bg-slate-50/70' : isToday ? 'bg-blue-50/30' : 'bg-white'
                      }`}
                    >
                      {/* Left: Date + Location */}
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className={`px-2 py-0.5 rounded-sm text-xs font-bold border shrink-0 ${
                          d.isSunday ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-100 text-slate-800 border-slate-200'
                        }`}>
                          {String(d.dayNumber).padStart(2, '0')}/{String(selectedMonth).padStart(2, '0')} ({d.dayOfWeek})
                        </span>
                        <span className="text-xs text-slate-600 truncate font-medium">
                          {d.projectName || (d.workLocationType === 'office' ? 'Văn phòng' : '—')}
                        </span>
                      </div>

                      {/* Right: Check-in/out times + OT Badge */}
                      <div className="flex items-center gap-2 shrink-0 text-xs tabular-nums font-semibold text-slate-800">
                        <span>
                          Vào {d.checkInTime ? new Date(d.checkInTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '—'} • Ra {d.checkOutTime ? new Date(d.checkOutTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                        </span>
                        {d.otHours > 0 && (
                          <span className="px-1.5 py-0.5 rounded-sm bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold shrink-0">
                            OT: {d.otHours}h
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto max-h-[520px] overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0 border-b border-slate-200 z-10 text-[11px]">
                    <tr>
                      <th className="p-2.5 text-center w-12">Ngày</th>
                      <th className="p-2.5 text-center w-12">Thứ</th>
                      <th className="p-2.5 text-center">Giờ vào</th>
                      <th className="p-2.5 text-center">Giờ ra</th>
                      <th className="p-2.5">Địa điểm / Dự án</th>
                      <th className="p-2.5 text-center">OT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {myTimesheet?.days.map(d => {
                      const isToday = new Date().toDateString() === new Date(selectedYear, selectedMonth - 1, d.dayNumber).toDateString();
                      return (
                        <tr
                          key={d.dayNumber}
                          className={`hover:bg-slate-50 transition-colors ${
                            d.isSunday
                              ? 'bg-slate-50/70 text-slate-500'
                              : isToday
                              ? 'bg-blue-50/30 font-medium'
                              : ''
                          }`}
                        >
                          <td className="p-2 text-center font-semibold text-slate-800">{d.dayNumber}</td>
                          <td className={`p-2 text-center font-medium ${d.isSunday ? 'text-slate-500' : 'text-slate-600'}`}>
                            {d.dayOfWeek}
                          </td>
                          <td className="p-2 text-center text-slate-700 font-sans tabular-nums text-[11px]">
                            {d.checkInTime ? new Date(d.checkInTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                          </td>
                          <td className="p-2 text-center text-slate-700 font-sans tabular-nums text-[11px]">
                            {d.checkOutTime ? new Date(d.checkOutTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                          </td>
                          <td className="p-2 text-slate-600 max-w-[140px] truncate" title={d.projectName || d.notes}>
                            {d.projectName || (d.workLocationType === 'office' ? 'Văn phòng' : '—')}
                          </td>
                          <td className="p-2 text-center font-medium text-slate-700">
                            {d.otHours > 0 ? `+${d.otHours}h` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* CỘT PHẢI: BẢNG CHI TIẾT TÍNH LƯƠNG & CHỮ KÝ (5 COLS) */}
            <div className="lg:col-span-5 bg-white p-0 space-y-0">
              <div className="bg-white overflow-hidden">
                <div className="p-3 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-base">receipt_long</span>
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      Chi tiết thu nhập & khấu trừ
                    </h3>
                  </div>
                </div>

                <div className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600">Lương cơ bản theo HĐ:</span>
                    <span className="font-semibold text-slate-800">
                      {showSalaryAmounts ? formatVND(myPayrollItem.baseSalary) : '•••••• đ'}
                    </span>
                  </div>

                  <div className="flex justify-between py-1 border-b border-slate-100 font-semibold text-slate-900">
                    <span>Lương theo công thực tế ({myPayrollItem.actualWorkingDays} công):</span>
                    <span>{showSalaryAmounts ? formatVND(myPayrollItem.salaryByWorkDays) : '•••••• đ'}</span>
                  </div>

                  {myPayrollItem.paidLeaveSalary > 0 && (
                    <div className="flex justify-between py-1 border-b border-slate-100 text-slate-700">
                      <span>Lương ngày phép ({myPayrollItem.paidLeaveDays} ngày):</span>
                      <span>{showSalaryAmounts ? formatVND(myPayrollItem.paidLeaveSalary) : '•••••• đ'}</span>
                    </div>
                  )}

                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600">Phụ cấp ăn trưa:</span>
                    <span className="font-medium text-slate-800">
                      {showSalaryAmounts ? formatVND(myPayrollItem.allowanceLunch) : '•••••• đ'}
                    </span>
                  </div>

                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600">Phụ cấp xăng xe / đi lại:</span>
                    <span className="font-medium text-slate-800">
                      {showSalaryAmounts ? formatVND(myPayrollItem.allowanceFuel) : '•••••• đ'}
                    </span>
                  </div>

                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600">Phụ cấp điện thoại:</span>
                    <span className="font-medium text-slate-800">
                      {showSalaryAmounts ? formatVND(myPayrollItem.allowancePhone) : '•••••• đ'}
                    </span>
                  </div>

                  {myPayrollItem.allowanceField > 0 && (
                    <div className="flex justify-between py-1 border-b border-slate-100 text-slate-700 font-medium">
                      <span>Phụ cấp công trường ({myPayrollItem.fieldWorkDays} ngày):</span>
                      <span>{showSalaryAmounts ? formatVND(myPayrollItem.allowanceField) : '•••••• đ'}</span>
                    </div>
                  )}

                  {myPayrollItem.otPay > 0 && (
                    <div className="flex justify-between py-1 border-b border-slate-100 text-slate-700 font-semibold">
                      <span>Tiền làm thêm giờ (OT):</span>
                      <span>{showSalaryAmounts ? formatVND(myPayrollItem.otPay) : '•••••• đ'}</span>
                    </div>
                  )}

                  <div className="flex justify-between py-1.5 border-b border-slate-200 font-bold text-slate-900 pt-2">
                    <span>TỔNG THU NHẬP (GROSS):</span>
                    <span>{showSalaryAmounts ? formatVND(myPayrollItem.grossIncome) : '•••••• đ'}</span>
                  </div>

                  {/* Khấu trừ */}
                  <div className="pt-2 text-slate-500 font-semibold text-[11px] uppercase">Khấu trừ:</div>
                  <div className="flex justify-between py-0.5 text-slate-600">
                    <span>BHXH, BHYT, BHTN (10.5%):</span>
                    <span className="text-red-600 font-medium">-{showSalaryAmounts ? formatVND(myPayrollItem.deductionSocialInsurance) : '•••••• đ'}</span>
                  </div>
                  {myPayrollItem.deductionAdvance > 0 && (
                    <div className="flex justify-between py-0.5 text-slate-600">
                      <span>Tạm ứng trong tháng:</span>
                      <span className="text-red-600 font-medium">-{showSalaryAmounts ? formatVND(myPayrollItem.deductionAdvance) : '•••••• đ'}</span>
                    </div>
                  )}
                  {myPayrollItem.deductionTax > 0 && (
                    <div className="flex justify-between py-0.5 text-slate-600">
                      <span>Thuế TNCN tạm tính:</span>
                      <span className="text-red-600 font-medium">-{showSalaryAmounts ? formatVND(myPayrollItem.deductionTax) : '•••••• đ'}</span>
                    </div>
                  )}

                  {/* THỰC LĨNH BOX (CHUẨN CHỨNG TỪ KẾ TOÁN) */}
                  <div className="p-3 bg-slate-100 border border-slate-200 rounded-md flex items-baseline justify-between mt-3">
                    <div>
                      <span className="text-xs font-bold text-slate-900 block">THỰC LĨNH TIỀN LƯƠNG</span>
                      <span className="text-[11px] text-slate-500">Chuyển khoản tài khoản ngân hàng</span>
                    </div>
                    <span className="text-xl font-bold text-slate-900 tracking-tight font-sans tabular-nums">
                      {showSalaryAmounts ? formatVND(myPayrollItem.netSalary) : '•••••••• đ'}
                    </span>
                  </div>
                </div>
              </div>

              {/* KHUNG CHỮ KÝ ĐÃ KÝ */}
              {myPayrollItem.signatureStatus === 'signed' && (
                <div className="bg-white rounded-none border border-emerald-300 p-3.5 shadow-xs flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {myPayrollItem.signatureImage && (
                      <img
                        src={myPayrollItem.signatureImage}
                        alt="Chữ ký"
                        className="h-12 max-w-[120px] object-contain border border-slate-200 rounded p-1 bg-slate-50"
                      />
                    )}
                    <div>
                      <span className="text-xs font-bold text-slate-900 block">{myPayrollItem.userName}</span>
                      <span className="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
                        <span className="material-symbols-outlined text-[13px]">verified</span>
                        Đã ký số: {myPayrollItem.signedAt ? new Date(myPayrollItem.signedAt).toLocaleDateString('vi-VN') : ''}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setViewingSlipItem(myPayrollItem)}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded text-xs transition cursor-pointer"
                  >
                    Xem phiếu
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================== VIEW 2: QUẢN TRỊ VIÊN XEM TOÀN BỘ NHÂN SỰ ===================== */}
      {viewScope === 'all' && hasViewAllPermission && (
        <div className="w-full flex flex-col">
          {/* STATS BARS DÀNH CHO ADMIN (4 CỘT NO-SLOP UI) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-white">
            <div className="bg-white px-3 py-2.5">
              <span className="text-[11px] font-semibold text-slate-500 uppercase block">Tổng số nhân sự</span>
              <span className="text-[22px] font-bold tabular-nums text-[#0F172A] leading-tight block mt-0.5">{adminStats.total}</span>
              <span className="text-[11px] text-slate-500 block mt-0.5">Tháng {selectedMonth}/{selectedYear}</span>
            </div>

            <div className="bg-white px-3 py-2.5">
              <span className="text-[11px] font-semibold text-slate-500 uppercase block">Đã ký xác nhận</span>
              <span className="text-[22px] font-bold tabular-nums text-[#0F172A] leading-tight block mt-0.5">{adminStats.signed}</span>
              <span className="text-[11px] text-emerald-700 font-medium block mt-0.5">
                Đạt {adminStats.percent}% tiến độ
              </span>
            </div>

            <div className="bg-white px-3 py-2.5">
              <span className="text-[11px] font-semibold text-slate-500 uppercase block">Chờ ký xác nhận</span>
              <span className="text-[22px] font-bold tabular-nums text-[#0F172A] leading-tight block mt-0.5">{adminStats.pending}</span>
              <span className="text-[11px] text-slate-500 block mt-0.5">Chưa thực hiện ký</span>
            </div>

            <div className="bg-white px-3 py-2.5">
              <span className="text-[11px] font-semibold text-slate-500 uppercase block">Có khiếu nại / phản hồi</span>
              <span className={`text-[22px] font-bold tabular-nums leading-tight block mt-0.5 ${adminStats.disputed > 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'}`}>{adminStats.disputed}</span>
              <span className={`text-[11px] font-medium block mt-0.5 ${adminStats.disputed > 0 ? 'text-[#DC2626]' : 'text-slate-500'}`}>Cần kế toán đối soát</span>
            </div>
          </div>

          {/* THANH TÌM KIẾM & BỘ LỌC ADMIN (PORTAL LÊN HEADER) */}
          {(() => {
            const filterSlot = (payrollFilterSlot && document.body.contains(payrollFilterSlot))
              ? payrollFilterSlot
              : (typeof document !== 'undefined' ? document.getElementById('payroll-filter-slot') : null);
            const filterEl = (
              <StandardFilterToolbar
                searchQuery={adminSearch}
                onSearchChange={setAdminSearch}
                searchPlaceholder="Tìm theo tên, chức danh..."
                selectFilters={[
                  {
                    id: 'status',
                    label: 'Trạng thái ký',
                    value: adminStatusFilter,
                    onChange: (val) => setAdminStatusFilter(val as any),
                    options: [
                      { value: 'all', label: 'Tất cả' },
                      { value: 'signed', label: 'Đã ký' },
                      { value: 'pending', label: 'Chờ ký' },
                      { value: 'disputed', label: 'Có khiếu nại' },
                    ],
                  },
                  {
                    id: 'name',
                    label: 'Họ và tên',
                    value: adminNameFilter,
                    onChange: setAdminNameFilter,
                    options: [
                      { value: 'all', label: 'Tất cả nhân sự' },
                      ...Array.from(new Set(allEmployeesPayroll.map(p => p.userName).filter(Boolean))).map(n => ({ value: n as string, label: n as string })),
                    ],
                  },
                  {
                    id: 'role',
                    label: 'Chức danh',
                    value: adminRoleFilter,
                    onChange: setAdminRoleFilter,
                    options: [
                      { value: 'all', label: 'Tất cả chức danh' },
                      ...Array.from(new Set(allEmployeesPayroll.map(p => p.role).filter(Boolean))).map(r => ({ value: r as string, label: r as string })),
                    ],
                  },
                ]}
                onResetFilters={() => {
                  setAdminSearch('');
                  setAdminStatusFilter('all');
                  setAdminRoleFilter('all');
                  setAdminNameFilter('all');
                }}
              />
            );
            return filterSlot ? createPortal(filterEl, filterSlot) : (
              <div className="bg-white border-b border-slate-200 px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2 shrink-0">
                {filterEl}
              </div>
            );
          })()}

          {/* BẢNG TỔNG HỢP TOÀN BỘ NHÂN SỰ */}
          {/* Mobile Admin Payroll Cards View (Flush Edge-to-Edge) */}
          <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))]">
            {filteredAdminPayroll.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-500 bg-white">
                <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
                  group_off
                </span>
                <span className="text-xs font-medium">Không tìm thấy nhân viên nào phù hợp với bộ lọc.</span>
              </div>
            ) : (
              filteredAdminPayroll.map((item, idx) => (
                <div
                  key={item.userId}
                  onClick={() => {
                    setSelectedEmployeeId(item.userId);
                    setViewScope('my');
                  }}
                  className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
                >
                  {/* Row 1: Checkbox + STT + Name & Role + Status Badge */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      {canRequestPayrollPayment && (
                        <input
                          type="checkbox"
                          checked={selectedPayrollUserIds.includes(String(item.userId))}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const uid = String(item.userId);
                            setSelectedPayrollUserIds((prev) =>
                              e.target.checked ? [...prev, uid] : prev.filter((id) => id !== uid)
                            );
                          }}
                          className="w-4 h-4 accent-[#932616] shrink-0 cursor-pointer"
                        />
                      )}
                      <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-600 font-bold text-[11px] flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 leading-snug truncate">
                        {item.userName}
                      </h4>
                      <span className="text-[11px] text-slate-500 font-medium truncate shrink-0">
                        ({item.userTitle || 'Kỹ sư'})
                      </span>
                    </div>

                    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                      item.signatureStatus === 'signed'
                        ? 'text-emerald-700'
                        : item.signatureStatus === 'disputed'
                        ? 'text-rose-700'
                        : 'text-amber-700'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${
                        item.signatureStatus === 'signed'
                          ? 'bg-emerald-600'
                          : item.signatureStatus === 'disputed'
                          ? 'bg-rose-600'
                          : 'bg-amber-500'
                      }`} />
                      {item.signatureStatus === 'signed' ? 'Đã ký' : item.signatureStatus === 'disputed' ? 'Khiếu nại' : 'Chờ ký'}
                    </span>
                  </div>

                  {/* Row 2: Work Days & Field Days */}
                  <div className="flex items-center justify-between gap-2 mt-1.5 text-xs text-slate-600 font-medium tabular-nums">
                    <span>Công thực tế: <b className="text-slate-900 font-bold">{item.actualWorkingDays}/{item.standardWorkingDays}</b></span>
                    <span>Công trường: <b className="text-amber-700 font-bold">{item.fieldWorkDays} ngày</b></span>
                  </div>

                  {/* Row 3: Payment status + Net Salary */}
                  <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-slate-100 text-xs font-bold tabular-nums">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {renderPayrollPayStatus(getEmployeePayrollRequest(String(item.userId)), true)}
                    </div>
                    <span className="text-[#002060] text-sm font-black font-sans tabular-nums shrink-0">
                      {showSalaryAmounts ? formatVND(item.netSalary) : '•••••••• đ'}
                    </span>
                  </div>
                </div>
              ))
            )}

            {filteredAdminPayroll.length > 0 && (
              <div className="p-3 bg-slate-50 border-t border-slate-200 text-xs font-bold text-slate-800 flex items-center justify-between">
                <span>TỔNG CỘNG ({filteredAdminPayroll.length} NHÂN SỰ)</span>
                <span className="text-emerald-700 font-sans tabular-nums text-sm">
                  {showSalaryAmounts ? formatVND(filteredAdminPayroll.reduce((s, i) => s + i.netSalary, 0)) : '•••••••• đ'}
                </span>
              </div>
            )}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block bg-white overflow-x-auto table-scrollbar custom-scrollbar">
            <div className="overflow-x-auto table-scrollbar custom-scrollbar">
              <table className="w-full text-xs text-left table-fixed min-w-[1320px]">
                <colgroup>
                  {canRequestPayrollPayment && <col style={{ width: 38 }} />}
                  <col style={{ width: colWidths.col_stt }} />
                  <col style={{ width: colWidths.col_name }} />
                  <col style={{ width: colWidths.col_title }} />
                  <col style={{ width: colWidths.col_actual_days }} />
                  <col style={{ width: colWidths.col_field_days }} />
                  <col style={{ width: colWidths.col_gross }} />
                  <col style={{ width: colWidths.col_deduction }} />
                  <col style={{ width: colWidths.col_net }} />
                  <col style={{ width: colWidths.col_sign_status }} />
                  <col style={{ width: 170 }} />
                  <col style={{ width: colWidths.col_signature }} />
                  <col style={{ width: Math.max(colWidths.col_actions || 136, 136) }} />
                </colgroup>
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold uppercase border-b border-slate-200 text-[11px]">
                  <tr>
                    {canRequestPayrollPayment && (
                      <th className="py-2 px-2 text-center w-9">
                        <input
                          type="checkbox"
                          checked={
                            filteredAdminPayroll.length > 0 &&
                            filteredAdminPayroll.every((it) => selectedPayrollUserIds.includes(String(it.userId)))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedPayrollUserIds(filteredAdminPayroll.map((it) => String(it.userId)));
                            } else {
                              setSelectedPayrollUserIds([]);
                            }
                          }}
                          className="w-3.5 h-3.5 accent-[#932616] cursor-pointer"
                          title="Chọn tất cả"
                        />
                      </th>
                    )}
                    <th className="py-2 px-3 text-center w-12 relative">STT<ColumnResizeHandle onMouseDown={(e) => startResize('col_stt', e)} /></th>
                    <th className="py-2 px-3 relative">Họ và tên<ColumnResizeHandle onMouseDown={(e) => startResize('col_name', e)} /></th>
                    <th className="py-2 px-3 relative">Chức danh<ColumnResizeHandle onMouseDown={(e) => startResize('col_title', e)} /></th>
                    <th className="py-2 px-3 text-right relative">Công thực tế<ColumnResizeHandle onMouseDown={(e) => startResize('col_actual_days', e)} /></th>
                    <th className="py-2 px-3 text-right relative">Công trường<ColumnResizeHandle onMouseDown={(e) => startResize('col_field_days', e)} /></th>
                    <th className="py-2 px-3 text-right relative">Tổng thu nhập<ColumnResizeHandle onMouseDown={(e) => startResize('col_gross', e)} /></th>
                    <th className="py-2 px-3 text-right relative">Khấu trừ<ColumnResizeHandle onMouseDown={(e) => startResize('col_deduction', e)} /></th>
                    <th className="py-2 px-3 text-right font-extrabold text-[#002060] relative">Thực lĩnh<ColumnResizeHandle onMouseDown={(e) => startResize('col_net', e)} /></th>
                    <th className="py-2 px-3 text-center relative">Tình trạng ký<ColumnResizeHandle onMouseDown={(e) => startResize('col_sign_status', e)} /></th>
                    <th className="py-2 px-3 text-center">Chi lương</th>
                    <th className="py-2 px-3 text-center relative">Chữ ký<ColumnResizeHandle onMouseDown={(e) => startResize('col_signature', e)} /></th>
                    <th className="py-2 px-2 text-center w-[56px] relative">Thao tác<ColumnResizeHandle onMouseDown={(e) => startResize('col_actions', e)} /></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredAdminPayroll.map((item, idx) => {
                    const payReq = getEmployeePayrollRequest(String(item.userId));
                    return (
                    <tr key={item.userId} className="hover:bg-slate-50 transition-colors">
                      {canRequestPayrollPayment && (
                        <td className="py-2 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={selectedPayrollUserIds.includes(String(item.userId))}
                            onChange={(e) => {
                              const uid = String(item.userId);
                              setSelectedPayrollUserIds((prev) =>
                                e.target.checked ? [...prev, uid] : prev.filter((id) => id !== uid)
                              );
                            }}
                            className="w-3.5 h-3.5 accent-[#932616] cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="py-2 px-3 text-center text-slate-500 font-medium tabular-nums">{idx + 1}</td>
                      <td className="py-2 px-3 font-bold text-slate-900">{item.userName}</td>
                      <td className="py-2 px-3 text-slate-600">{item.userTitle || 'Kỹ sư'}</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-800 tabular-nums">
                        {item.actualWorkingDays} <span className="text-[11px] text-slate-500">/{item.standardWorkingDays}</span>
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-amber-700 tabular-nums">{item.fieldWorkDays}</td>
                      <td className="py-2 px-3 text-right text-slate-700 font-medium tabular-nums">
                        {showSalaryAmounts ? formatVND(item.grossIncome) : '•••••• đ'}
                      </td>
                      <td className="py-2 px-3 text-right text-red-600 font-medium tabular-nums">
                        -{showSalaryAmounts ? formatVND(item.totalDeductions) : '•••••• đ'}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-emerald-700 text-xs tabular-nums">
                        {showSalaryAmounts ? formatVND(item.netSalary) : '•••••• đ'}
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                          item.signatureStatus === 'signed'
                            ? 'text-emerald-700'
                            : item.signatureStatus === 'disputed'
                            ? 'text-rose-700'
                            : 'text-slate-600'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${
                            item.signatureStatus === 'signed'
                              ? 'bg-emerald-600'
                              : item.signatureStatus === 'disputed'
                              ? 'bg-rose-600'
                              : 'bg-slate-400'
                          }`} />
                          {item.signatureStatus === 'signed' ? 'Đã ký' : item.signatureStatus === 'disputed' ? 'Khiếu nại' : 'Chờ ký'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        {renderPayrollPayStatus(payReq)}
                      </td>
                      <td className="py-2 px-3 text-center">
                        {item.signatureImage ? (
                          <img
                            src={item.signatureImage}
                            alt="Signature"
                            className="h-7 max-w-[80px] object-contain mx-auto border border-slate-200 rounded bg-white p-0.5"
                          />
                        ) : (
                          <span className="text-slate-300 text-xs">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center w-[56px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          items={[
                            {
                              key: 'timesheet',
                              label: 'Xem bảng chấm công',
                              icon: 'calendar_month',
                              onClick: () => {
                                setSelectedEmployeeId(item.userId);
                                setViewScope('my');
                              },
                            },
                          ]}
                        />
                      </td>
                    </tr>
                    );
                  })}
                  {filteredAdminPayroll.length === 0 && (
                    <tr>
                      <td colSpan={canRequestPayrollPayment ? 13 : 12} className="p-8 text-center text-slate-500 text-xs">
                        Không tìm thấy nhân viên nào phù hợp với bộ lọc.
                      </td>
                    </tr>
                  )}
                </tbody>
                {filteredAdminPayroll.length > 0 && (
                  <tfoot className="bg-slate-50 font-bold border-t border-slate-300 text-xs">
                    <tr>
                      <td colSpan={canRequestPayrollPayment ? 6 : 5} className="py-2 px-3 text-right text-slate-700 uppercase text-[11px]">
                        Tổng cộng ({filteredAdminPayroll.length} nhân sự):
                      </td>
                      <td className="py-2 px-3 text-right text-slate-900 tabular-nums">
                        {showSalaryAmounts
                          ? formatVND(filteredAdminPayroll.reduce((sum, it) => sum + (it.grossIncome || 0), 0))
                          : '•••••• đ'}
                      </td>
                      <td className="py-2 px-3 text-right text-red-600 tabular-nums">
                        -{showSalaryAmounts
                          ? formatVND(filteredAdminPayroll.reduce((sum, it) => sum + (it.totalDeductions || 0), 0))
                          : '•••••• đ'}
                      </td>
                      <td className="py-2 px-3 text-right text-emerald-700 tabular-nums">
                        {showSalaryAmounts
                          ? formatVND(filteredAdminPayroll.reduce((sum, it) => sum + (it.netSalary || 0), 0))
                          : '•••••• đ'}
                      </td>
                      <td colSpan={4} />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KÝ XÁC NHẬN */}
      {signingItem && (
        <DigitalSignatureModal
          isOpen={!!signingItem}
          onClose={() => setSigningItem(null)}
          payrollItem={signingItem}
          onSuccess={(updated) => {
            handleUpdatePayrollItem(updated);
            setSigningItem(null);
          }}
          showToast={showToast}
        />
      )}

      {/* MODAL PHẢN HỒI KHIẾU NẠI */}
      {disputingItem && (
        <PayrollDisputeModal
          isOpen={!!disputingItem}
          onClose={() => setDisputingItem(null)}
          payrollItem={disputingItem}
          onSuccess={(updated) => {
            handleUpdatePayrollItem(updated);
            setDisputingItem(null);
          }}
          showToast={showToast}
        />
      )}

      {/* MODAL XEM PHIẾU LƯƠNG & BẢNG CÔNG A4 */}
      {viewingSlipItem && (
        <PayrollSlipViewModal
          isOpen={!!viewingSlipItem}
          onClose={() => setViewingSlipItem(null)}
          payrollItem={viewingSlipItem}
          onUpdatePayroll={(updated) => {
            handleUpdatePayrollItem(updated);
            setViewingSlipItem(updated);
          }}
          showToast={showToast}
          canSign={viewingSlipItem.userId === user?.id || isAdmin}
        />
      )}

      {/* MODAL TẠO YÊU CẦU THANH TOÁN LƯƠNG */}
      <CompanyPaymentRequestModal
        isOpen={paymentModalConfig.isOpen}
        onClose={() => setPaymentModalConfig((prev) => ({ ...prev, isOpen: false }))}
        defaultSourceType="PAYROLL"
        defaultAmount={paymentModalConfig.amount}
        defaultPurpose={paymentModalConfig.purpose}
        defaultSourceRef={payrollPeriodRef}
        payrollItemIds={paymentModalConfig.payrollItemIds}
        onCreated={async () => {
          setSelectedPayrollUserIds([]);
          await loadFundRequests();
          showToast('Đã tạo yêu cầu thanh toán lương thành công!', 'success');
        }}
      />

      {/* MODAL CHI TIẾT PHIẾU CHI LƯƠNG (DUYỆT / CHUYỂN KHOẢN / UP UNC) */}
      <FundRequestDetailModal
        isOpen={Boolean(detailFundReq)}
        onClose={() => setDetailFundReq(null)}
        request={detailFundReq}
        currentUser={user}
        accountantOptions={engineers
          .filter((e) => !isTechnicalAdminUser(e))
          .map((e) => ({ id: e.id, name: e.name, title: e.title || e.role }))}
        onUpdated={(updated) => {
          setDetailFundReq(updated);
          void loadFundRequests();
        }}
      />

      {/* MODAL XEM CHỨNG TỪ UNC */}
      {uncPreviewUrls.length > 0 && (
        <Modal
          isOpen={true}
          onClose={() => setUncPreviewUrls([])}
          title="Chứng từ Ủy nhiệm chi (UNC) — Thanh toán lương"
          size="full"
          defaultMaximized={true}
          icon="receipt_long"
        >
          <div className="flex flex-col flex-1 h-full min-h-0 bg-slate-50 p-2 sm:p-3 gap-2">
            {uncPreviewUrls.length > 1 && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 shrink-0">
                {uncPreviewUrls.map((u, idx) => (
                  <button
                    key={`${u}-${idx}`}
                    type="button"
                    onClick={() => setUncPreviewIdx(idx)}
                    className={`px-2.5 py-1 text-xs font-bold rounded cursor-pointer ${
                      uncPreviewIdx === idx ? 'bg-[#932616] text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    UNC #{idx + 1}
                  </button>
                ))}
              </div>
            )}
            <div className="flex-1 min-h-0">
              <FileViewerItem url={uncPreviewUrls[uncPreviewIdx] || uncPreviewUrls[0]} index={uncPreviewIdx} />
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
