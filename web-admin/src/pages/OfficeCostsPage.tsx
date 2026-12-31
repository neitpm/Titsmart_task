import { printCurrentView } from '../utils/nativeFileUtils';
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, hasPermission, canManageItem, isDirector } from '../services/authStore';
import { useUIStore } from '../services/uiStore';
import { Modal } from '../components/common/Modal';
import { FileViewerItem } from '../components/common/FileViewerItem';
import { Toast } from '../components/common/Toast';
import { CustomSelect } from '../components/common/CustomSelect';
import { ImageUpload } from '../components/common/ImageUpload';
import { CostPlanSummaryTable } from './cost-plan/CostPlanSummaryTable';
import { OfficeCostsOverviewCharts } from './cost-plan/OfficeCostsOverviewCharts';
import { DirectFundTransferTab } from './cost-plan/DirectFundTransferTab';
import { ImportExportDropdown } from '../components/common/ImportExportDropdown';
import { StandardFilterToolbar } from '../components/common/StandardFilterToolbar';
import { AuditInfoCell } from '../components/common/AuditInfoCell';
import { parseInvoiceUrls, serializeInvoiceUrls } from '../utils/fileUploadHelper';
import { CompanyPaymentRequestModal } from '../components/fund/CompanyPaymentRequestModal';
import { FundRequestDetailModal } from '../components/fund/FundRequestDetailModal';
import {
  COMPANY_PAYMENT_THRESHOLD,
  FundRequest,
  getFundStatusMeta,
  subscribeFundRequestUpdated,
} from '../services/fundRequestService';
import { api } from '../services/apiSupabase';
import { getUserRankLevel, isTechnicalAdminUser } from '../utils/taskPermission';

const formatDateForInput = (d?: string) => {
  if (!d) return '';
  const str = String(d).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.substring(0, 10);
  }
  if (str.includes('/')) {
    const parts = str.split('/');
    if (parts.length === 3) {
      const d = parts[0].padStart(2, '0');
      const m = parts[1].padStart(2, '0');
      const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
      return `${y}-${m}-${d}`;
    }
  }
  try {
    const dt = new Date(str);
    if (!isNaN(dt.getTime())) {
      return dt.toISOString().split('T')[0];
    }
  } catch {}
  return str;
};

const normalizeImportText = (value: any) => String(value || '')
  .trim()
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\u0111/g, 'd');

export const OfficeCostsPage: React.FC = () => {
  const { user } = useAuthStore();
  const isOpsErp = useUIStore((s) => s.appThemeMode) === 'ops_erp';
  const expenses = useRealtimeStore(state => state.expenses);
  const projects = useRealtimeStore(state => state.projects);
  const engineers = useRealtimeStore(state => state.engineers);
  const fetchAccounting = useRealtimeStore(state => state.fetchAccounting);
  const fetchProjects = useRealtimeStore(state => state.fetchProjects);
  const fetchEngineers = useRealtimeStore(state => state.fetchEngineers);
  const [fundRequests, setFundRequests] = useState<FundRequest[]>([]);
  const loadFundRequests = useCallback(async () => {
    try {
      const list = await api.fundRequests.getAll({ page: 1, pageSize: 200 });
      setFundRequests(Array.isArray(list) ? list : []);
    } catch {
      // ignore fetch error
    }
  }, []);
  const addExpense = useRealtimeStore(state => state.addExpense);
  const addExpensesBatch = useRealtimeStore(state => state.addExpensesBatch);
  const updateExpense = useRealtimeStore(state => state.updateExpense);
  const deleteExpense = useRealtimeStore(state => state.deleteExpense);

  const currentProjExpenses = useMemo(() => expenses.filter(e => e.projectCode === 'OFFICE' || e.projectCode === 'VAN_PHONG' || e.projectCode === 'CHI_PHI_VAN_PHONG' || e.projectCode === 'COMPANY').sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()), [expenses]);

  const [toast, setToast] = useState<{ show: boolean; message: string; type: 'success' | 'warning' | 'info' }>({ show: false, message: '', type: 'success' });
  const triggerToast = (message: string, type: 'success' | 'warning' | 'info' = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast(prev => ({ ...prev, show: false })), 3000);
  };

  const [isNewExpenseOpen, setIsNewExpenseOpen] = useState(false);
  const [isPaymentReqOpen, setIsPaymentReqOpen] = useState(false);
  const [detailFundReq, setDetailFundReq] = useState<FundRequest | null>(null);
  const [editingExpense, setEditingExpense] = useState<any | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ isOpen: boolean; id: string; title: string } | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [previewFiles, setPreviewFiles] = useState<string[]>([]);
  const [previewFileIndex, setPreviewFileIndex] = useState<number>(0);

  const openPreview = (fileOrFiles: string | string[] | null | undefined, initialIdx = 0) => {
    if (!fileOrFiles) return;
    const list = Array.isArray(fileOrFiles) ? fileOrFiles : parseInvoiceUrls(fileOrFiles);
    if (list.length === 0) return;
    setPreviewFiles(list);
    const validIdx = Math.max(0, Math.min(initialIdx, list.length - 1));
    setPreviewFileIndex(validIdx);
    setPreviewImage(list[validIdx] || null);
  };
  const [loading, setLoading] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();
  const rawOfficeTab = searchParams.get('tab');
  const activeOfficeTab: 'overview' | 'expenses' | 'requests' =
    rawOfficeTab === 'expenses' || rawOfficeTab === 'ledger'
      ? 'expenses'
      : rawOfficeTab === 'requests'
      ? 'requests'
      : 'overview';
  const setOfficeTab = useCallback(
    (nextTab: 'overview' | 'expenses' | 'requests') => {
      const next = new URLSearchParams(searchParams);
      next.set('tab', nextTab);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );
  const [requestsSubMode, setRequestsSubMode] = useState<'requests' | 'direct'>('requests');
  const [reqFilterSource, setReqFilterSource] = useState<'ALL' | 'OFFICE' | 'PAYROLL'>('ALL');
  const [reqFilterStatus, setReqFilterStatus] = useState<'ALL' | 'PENDING' | 'COMPLETED' | 'REJECTED'>('ALL');
  const [reqSearchQuery, setReqSearchQuery] = useState('');
  const [highlightExpenseId, setHighlightExpenseId] = useState<string | null>(null);
  const [highlightKeyword, setHighlightKeyword] = useState<string | null>(null);
  const [isHighlightActive, setIsHighlightActive] = useState<boolean>(false);

  const [expenseFilterSpender, setExpenseFilterSpender] = useState('all');
  const [expenseFilterContent, setExpenseFilterContent] = useState('all');
  const [expenseFilterUnit, setExpenseFilterUnit] = useState('all');
  const [expenseFilterDateFrom, setExpenseFilterDateFrom] = useState('');
  const [expenseFilterDateTo, setExpenseFilterDateTo] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showExportMenu, setShowExportMenu] = useState(false);

  const [newExpenseData, setNewExpenseData] = useState({
    date: new Date().toISOString().split('T')[0],
    content: 'Văn phòng phẩm',
    description: '',
    spenderName: '',
    unit: '',
    quantity: 1,
    unitPrice: '' as any,
    taxAmount: '' as any,
    incomeAmount: '' as any,
    notes: '',
    invoiceUrl: ''
  });

  const [additionalItems, setAdditionalItems] = useState<any[]>([]);

  const expenseContentTypes = useMemo(() => {
    const types = new Set<string>();
    types.add('Quỹ');
    types.add('Văn phòng phẩm');
    types.add('Vật tư/ thiết bị');
    types.add('Chi phí ăn ở/đi lại');
    types.add('Chi phí điện/nước/mạng');
    types.add('Chi phí vận chuyển');
    currentProjExpenses.forEach(e => { if (e.content) types.add(e.content.trim()); });
    return Array.from(types).sort();
  }, [currentProjExpenses]);

  useEffect(() => {
    void fetchAccounting(false);
    if (!projects || projects.length === 0) void fetchProjects();
    if (!engineers || engineers.length === 0) void fetchEngineers();
    void loadFundRequests();
    return subscribeFundRequestUpdated(() => {
      void loadFundRequests();
      void fetchAccounting(true);
    });
  }, [loadFundRequests, fetchAccounting, fetchProjects, fetchEngineers]);

  const companyFundRequests = useMemo(() => {
    return (fundRequests || [])
      .filter((fr) =>
        fr.sourceType === 'OFFICE' ||
        fr.sourceType === 'PAYROLL' ||
        fr.projectCode === 'OFFICE' ||
        fr.projectCode === 'COMPANY'
      )
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [fundRequests]);

  const pendingCompanyReqCount = useMemo(
    () => companyFundRequests.filter((fr) => fr.status !== 'COMPLETED' && fr.status !== 'REJECTED').length,
    [companyFundRequests]
  );

  const canRequestOfficePayment = useMemo(
    () =>
      !isTechnicalAdminUser(user) &&
      (hasPermission(user, 'EDIT_EXPENSES') ||
        hasPermission(user, 'MANAGE_OFFICE_COSTS' as any) ||
        hasPermission(user, 'CHECK_FUND_REQUEST') ||
        hasPermission(user, 'EDIT_PAYMENTS') ||
        hasPermission(user, 'VIEW_FINANCE') ||
        isDirector(user) ||
        getUserRankLevel(user) <= 2),
    [user]
  );

  const canCreateOfficeExpense = useMemo(
    () =>
      !isTechnicalAdminUser(user) &&
      (hasPermission(user, 'EDIT_EXPENSES') ||
        hasPermission(user, 'MANAGE_OFFICE_COSTS' as any) ||
        isDirector(user)),
    [user]
  );

  const canDirectFundOffice = useMemo(
    () =>
      !isTechnicalAdminUser(user) &&
      (hasPermission(user, 'PROCESS_FUND_TRANSFER') ||
        hasPermission(user, 'EDIT_EXPENSES') ||
        hasPermission(user, 'MANAGE_OFFICE_COSTS' as any) ||
        isDirector(user) ||
        getUserRankLevel(user) <= 1),
    [user]
  );

  const officeOverviewStats = useMemo(() => {
    let totalFund = 0;
    let totalSpent = 0;
    for (const e of currentProjExpenses) {
      totalFund += Number(e.incomeAmount || 0);
      totalSpent += Number(e.totalAmount || 0);
    }
    const pendingReqs = companyFundRequests.filter(
      (fr) => fr.status !== 'COMPLETED' && fr.status !== 'REJECTED'
    );
    const pendingAmt = pendingReqs.reduce((s, fr) => s + Number(fr.amount || 0), 0);
    return {
      totalFund,
      totalSpent,
      remainingFund: totalFund - totalSpent,
      pendingCount: pendingReqs.length,
      pendingAmt,
    };
  }, [currentProjExpenses, companyFundRequests]);

  const filteredCompanyFundRequests = useMemo(() => {
    const q = reqSearchQuery.trim().toLowerCase();
    return companyFundRequests.filter((fr) => {
      if (reqFilterSource === 'OFFICE' && fr.sourceType === 'PAYROLL') return false;
      if (reqFilterSource === 'PAYROLL' && fr.sourceType !== 'PAYROLL') return false;
      if (reqFilterStatus === 'PENDING' && (fr.status === 'COMPLETED' || fr.status === 'REJECTED')) {
        return false;
      }
      if (reqFilterStatus === 'COMPLETED' && fr.status !== 'COMPLETED') return false;
      if (reqFilterStatus === 'REJECTED' && fr.status !== 'REJECTED') return false;
      if (q) {
        const hay = `${fr.code || ''} ${fr.requestCode || ''} ${fr.purpose || ''} ${fr.note || ''} ${fr.requesterName || ''} ${fr.sourceRef || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [companyFundRequests, reqFilterSource, reqFilterStatus, reqSearchQuery]);

  const handleOpenDirectFundModal = () => {
    setOfficeTab('requests');
    setRequestsSubMode('direct');
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('titsmart-open-direct-fund'));
    }, 60);
  };

  const handleOpenFundDetail = async (fr: FundRequest) => {
    setDetailFundReq(fr);
  };

  const expenseSpenderNames = useMemo(() => {
    const names = new Set<string>();
    names.add('CÔNG TY');
    engineers.forEach(e => { if (e.name) names.add(e.name.trim()); });
    currentProjExpenses.forEach(e => { if (e.spenderName) names.add(e.spenderName.trim()); });
    return Array.from(names).sort();
  }, [currentProjExpenses, engineers]);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const filteredExpenses = useMemo(() => {
    return currentProjExpenses.filter(e => {
      if (expenseFilterSpender !== 'all' && e.spenderName !== expenseFilterSpender) return false;
      if (expenseFilterContent !== 'all' && e.content !== expenseFilterContent) return false;
      if (expenseFilterUnit !== 'all' && e.unit !== expenseFilterUnit) return false;
      if (expenseFilterDateFrom && (!e.date || e.date < expenseFilterDateFrom)) return false;
      if (expenseFilterDateTo && (!e.date || e.date > expenseFilterDateTo)) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return (e.content?.toLowerCase().includes(q) || e.description?.toLowerCase().includes(q) || e.notes?.toLowerCase().includes(q));
      }
      return true;
    });
  }, [currentProjExpenses, expenseFilterSpender, expenseFilterContent, expenseFilterUnit, expenseFilterDateFrom, expenseFilterDateTo, searchQuery]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [expenseFilterSpender, expenseFilterContent, expenseFilterUnit, expenseFilterDateFrom, expenseFilterDateTo, searchQuery]);

  const totalPages = Math.ceil(filteredExpenses.length / pageSize) || 1;
  const paginatedExpenses = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredExpenses.slice(start, start + pageSize);
  }, [filteredExpenses, currentPage, pageSize]);

  useEffect(() => {
    const idParam = searchParams.get('id') || searchParams.get('expenseId');
    const highlightParam = searchParams.get('highlight') || searchParams.get('search');
    if (idParam) {
      setHighlightExpenseId(idParam);
      setIsHighlightActive(true);
    }
    if (highlightParam) {
      setHighlightKeyword(highlightParam.toLowerCase().trim());
      setIsHighlightActive(true);
    }
  }, [searchParams]);

  useEffect(() => {
    if (isHighlightActive && (highlightExpenseId || highlightKeyword)) {
      const timer = setTimeout(() => {
        const elem = document.querySelector('.highlighted-expense-row');
        if (elem) {
          elem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 400);
      const fadeTimer = setTimeout(() => setIsHighlightActive(false), 9000);
      return () => {
        clearTimeout(timer);
        clearTimeout(fadeTimer);
      };
    }
  }, [isHighlightActive, highlightExpenseId, highlightKeyword, filteredExpenses]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showOfficeActionMenu, setShowOfficeActionMenu] = useState(false);
  const officeActionBtnRef = useRef<HTMLButtonElement>(null);
  const officeActionMenuRef = useRef<HTMLDivElement>(null);
  const [officeActionCoords, setOfficeActionCoords] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!showOfficeActionMenu) return;
    const updatePos = () => {
      if (!officeActionBtnRef.current) return;
      const rect = officeActionBtnRef.current.getBoundingClientRect();
      const menuWidth = 224;
      let left = rect.right - menuWidth;
      if (left < 8) left = 8;
      if (left + menuWidth > window.innerWidth - 8) {
        left = window.innerWidth - 8 - menuWidth;
      }
      setOfficeActionCoords({ top: rect.bottom + 6, left });
    };
    updatePos();
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        officeActionBtnRef.current?.contains(target) ||
        officeActionMenuRef.current?.contains(target)
      ) {
        return;
      }
      setShowOfficeActionMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowOfficeActionMenu(false);
    };
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [showOfficeActionMenu]);

  const handleExportExcel = async () => {
    const sortedForExport = [...filteredExpenses].sort((a, b) => {
      const dateA = a.date ? new Date(a.date).getTime() : 0;
      const dateB = b.date ? new Date(b.date).getTime() : 0;
      return dateA - dateB;
    });

    const data = sortedForExport.map((exp, index) => ({
      'STT': index + 1,
      'Ngày': exp.date || '',
      'Người chi': exp.spenderName || '',
      'Nội dung': exp.content || '',
      'Diễn giải': exp.description || '',
      'ĐVT': exp.unit || '',
      'Số lượng': Number(exp.quantity || 0),
      'Đơn giá (VNĐ)': Number(exp.unitPrice || 0),
      'Thuế VAT (%)': Number(exp.taxAmount || 0),
      'Thành tiền (VNĐ)': Number(exp.totalAmount || 0),
      'Thực thu (VNĐ)': Number(exp.incomeAmount || 0),
      'Tồn quỹ (VNĐ)': Number(exp.balanceFund || 0),
      'Ghi chú': exp.notes || '',
      'Hóa đơn': exp.invoiceUrl || ''
    }));

    if (data.length === 0) {
      triggerToast('Không có dữ liệu chi phí văn phòng để xuất!', 'warning');
      return;
    }

    await exportToStyledExcel({
      fileName: `Chi_Phi_Van_Phong_${new Date().toISOString().split('T')[0]}.xlsx`,
      sheetName: 'ChiPhiVanPhong',
      title: 'BÁO CÁO TỔNG HỢP CHI PHÍ VĂN PHÒNG',
      data,
    });
  };

  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });

        const parseExcelDate = (dateVal: any) => {
          if (!dateVal) return '';
          if (typeof dateVal === 'number') {
            try {
              const date = new Date(Math.round((dateVal - 25569) * 86400 * 1000));
              return date.toISOString().split('T')[0];
            } catch (e) {
              return String(dateVal);
            }
          }
          const str = String(dateVal).trim();
          if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
          if (/^\d{2}-\d{2}-\d{2}$/.test(str)) {
            const [p0, p1, p2] = str.split('-');
            if (Number(p0) >= 20 && Number(p0) <= 50) return `20${p0}-${p1}-${p2}`;
            return `20${p2}-${p1}-${p0}`;
          }
          if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
            const [d, m, y] = str.split('/');
            return `${y}-${m}-${d}`;
          }
          if (/^\d{2}\/\d{2}\/\d{2}$/.test(str)) {
            const [p0, p1, p2] = str.split('/');
            if (Number(p0) >= 20 && Number(p0) <= 50) return `20${p0}-${p1}-${p2}`;
            return `20${p2}-${p1}-${p0}`;
          }
          try {
            const dt = new Date(str);
            if (!isNaN(dt.getTime())) return dt.toISOString().split('T')[0];
          } catch {}
          return str;
        };

        const numVal = (val: any) => {
          if (val === null || val === undefined) return 0;
          if (typeof val === 'number') return val;
          const str = String(val).trim();
          if (str === '-' || str === '' || str === '—') return 0;
          if (/^-?\d{1,3}(\.\d{3})+$/.test(str)) {
            return parseFloat(str.replace(/\./g, ''));
          }
          if (/^-?\d{1,3}(,\d{3})+$/.test(str)) {
            return parseFloat(str.replace(/,/g, ''));
          }
          if (/^-?\d+(\.\d{3})*,\d+$/.test(str)) {
            return parseFloat(str.replace(/\./g, '').replace(',', '.'));
          }
          const cleaned = str.replace(/[^0-9.-]/g, '');
          const parsed = parseFloat(cleaned);
          return isNaN(parsed) ? 0 : parsed;
        };

        const findStartRow = (sheetRows: any[][]) => {
          for (let i = 0; i < Math.min(sheetRows.length, 25); i++) {
            const r = sheetRows[i];
            if (r && Array.isArray(r)) {
              const rowText = r.map(c => normalizeImportText(c)).join(' ');
              if (
                (rowText.includes('stt') || rowText.includes('ngay')) &&
                (rowText.includes('noi dung') || rowText.includes('thanh tien') || rowText.includes('dien giai') || rowText.includes('nguoi chi') || rowText.includes('nguoi pt'))
              ) {
                return i + 1;
              }
            }
          }
          return 1;
        };

        const sheetName = wb.SheetNames[0];
        const sheet = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
        const startRow = findStartRow(rows);
        const headerRow = rows[startRow - 1] || [];

        const findIdx = (keywords: string[], fallback: number = -1) => {
          for (let col = 0; col < 30; col++) {
            const cell = normalizeImportText(headerRow[col]);
            if (!cell) continue;
            if (keywords.some((k: string) => {
              const normK = normalizeImportText(k);
              return cell === normK || cell.includes(normK);
            })) {
              return col;
            }
          }
          return fallback;
        };

        const idxSTT = findIdx(['stt', 'tt'], -1);
        const idxDate = findIdx(['ngay', 'date'], 1);
        const idxSpender = findIdx(['nguoi chi', 'nguoi pt', 'nguoi phu trach', 'pt/ten', 'nguoi thuc hien', 'ten', 'spender'], -1);
        const idxContent = findIdx(['noi dung', 'khoan muc', 'hang muc'], -1);
        const idxDesc = findIdx(['dien giai', 'mo ta', 'chi tiet', 'noi dung / dien giai'], -1);
        const idxUnit = findIdx(['dvt', 'don vi tinh', 'don vi'], -1);
        const idxQty = findIdx(['so luong', 'sl', 'khoi luong'], -1);
        const idxPrice = findIdx(['don gia', 'don gia (d)', 'don gia(d)'], -1);
        const idxTax = findIdx(['thue vat', 'thue vat (%)', 'vat (%)', 'vat', 'thue'], -1);
        const idxTotal = findIdx(['thanh tien', 'thanh tien (d)', 'thanh tien(d)', 'tien chi', 'tong chi', 'chi'], -1);
        const idxIncome = findIdx(['thuc thu', 'thuc thu (d)', 'thuc thu(d)', 'thu', 'tam ung', 'cap quy', 'nap quy'], -1);
        const idxBalance = findIdx(['ton quy', 'ton', 'quy'], -1);
        const idxNotes = findIdx(['ghi chu', 'note'], -1);
        const idxInvoice = findIdx(['hoa don', 'h.don', 'h. don', 'link hoa don', 'link anh', 'chung tu', 'invoice', 'invoiceurl', 'file'], -1);

        const payloads: any[] = [];
        rows.slice(startRow).forEach((row, rIdx) => {
          const dateVal = idxDate >= 0 ? row[idxDate] : undefined;
          const rawContent = idxContent >= 0 ? row[idxContent] : undefined;
          const rawDesc = idxDesc >= 0 ? row[idxDesc] : undefined;

          if (!rawContent && !rawDesc && !dateVal) return;

          let content = '';
          let description = '';

          if (idxContent >= 0 && idxDesc >= 0 && idxContent !== idxDesc) {
            content = String(rawContent || '').trim();
            description = String(rawDesc || '').trim();
          } else {
            const combinedText = String(rawContent || rawDesc || '').trim();
            if (combinedText.includes('\n')) {
              const parts = combinedText.split('\n').map(s => s.trim()).filter(Boolean);
              content = parts[0] || 'Văn phòng phẩm';
              description = parts.slice(1).join(' ') || '';
            } else {
              content = combinedText || 'Văn phòng phẩm';
              description = '';
            }
          }

          if (content.toLowerCase() === 'nội dung' || content.toLowerCase() === 'tổng cộng') return;

          const spender = idxSpender >= 0 && row[idxSpender] ? String(row[idxSpender]).trim() : '';
          const unit = idxUnit >= 0 && row[idxUnit] ? String(row[idxUnit]).trim() : '';
          const qty = idxQty >= 0 ? numVal(row[idxQty]) : 1;
          const unitPrice = idxPrice >= 0 ? numVal(row[idxPrice]) : 0;
          const tax = idxTax >= 0 ? numVal(row[idxTax]) : 0;
          const totalAmount = idxTotal >= 0 ? numVal(row[idxTotal]) : (qty && unitPrice ? (qty * unitPrice + (tax ? qty * unitPrice * tax / 100 : 0)) : 0);
          const incomeAmount = idxIncome >= 0 ? numVal(row[idxIncome]) : 0;
          const balanceFund = idxBalance >= 0 ? numVal(row[idxBalance]) : 0;
          const notes = idxNotes >= 0 && row[idxNotes] ? String(row[idxNotes]).trim() : '';
          const invoiceUrl = idxInvoice >= 0 && row[idxInvoice] ? String(row[idxInvoice]).trim() : '';
          const stt = idxSTT >= 0 && row[idxSTT] ? String(row[idxSTT]).trim() : String(rIdx + 1);

          payloads.push({
            projectCode: 'OFFICE',
            stt: stt,
            date: parseExcelDate(dateVal),
            content: content,
            description: description,
            spenderName: spender,
            unit: unit,
            quantity: qty,
            unitPrice: unitPrice,
            taxAmount: tax,
            totalAmount: totalAmount,
            incomeAmount: incomeAmount,
            balanceFund: balanceFund,
            notes: notes,
            invoiceUrl: invoiceUrl
          });
        });

        if (payloads.length > 0) {
          await addExpensesBatch(payloads);
          triggerToast(`Đã nhập thành công ${payloads.length} dòng chi phí văn phòng!`, 'success');
        } else {
          triggerToast('Không tìm thấy dòng dữ liệu chi phí hợp lệ trong file.', 'warning');
        }
        if (fileInputRef.current) fileInputRef.current.value = '';
      } catch (err: any) {
        triggerToast('Lỗi đọc file: ' + err.message, 'warning');
      }
    };
    reader.readAsBinaryString(file);
  };

  const primaryActiveCls = isOpsErp
    ? 'bg-[#932616] text-white border-[#932616]'
    : 'bg-[#002060] text-white border-[#002060]';
  const secondaryActiveCls = isOpsErp
    ? 'bg-[#2D4A6E] text-white border-[#2D4A6E]'
    : 'bg-[#2563EB] text-white border-[#2563EB]';
  const accentTextCls = isOpsErp ? 'text-[#932616]' : 'text-[#002060]';
  const cardBorderCls = isOpsErp ? 'border-[#E4E4E7]' : 'border-slate-200';
  const ctrlBorderCls = isOpsErp ? 'border-[#D4D4D8]' : 'border-slate-300';
  const subtleBgCls = isOpsErp ? 'bg-[#F9FAFB]' : 'bg-slate-50';

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50 overflow-hidden relative">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleImportExcel}
        accept=".xlsx, .xls, .csv"
        className="hidden"
      />
      <section className="border-b border-slate-200 bg-white pl-3 pr-[104px] md:pr-20 py-3 md:py-0 md:h-12 flex items-center justify-between gap-4 z-50 shrink-0 shadow-sm relative">
        <div className="flex items-center gap-1.5 min-w-0">
          <MobileMenuTrigger />
          <span className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 shrink-0">
            Chi phí
          </span>
          <span className="material-symbols-outlined text-slate-500 text-[13px] shrink-0 select-none">
            arrow_forward_ios
          </span>
          <h2 className="text-xs sm:text-sm md:text-base font-bold text-slate-700 truncate min-w-0">
            {activeOfficeTab === 'overview'
              ? 'Tổng quan'
              : activeOfficeTab === 'expenses'
              ? `Sổ chi phí (${currentProjExpenses.length})`
              : `Phiếu thanh toán & Cấp quỹ (${pendingCompanyReqCount}/${companyFundRequests.length})`}
          </h2>
        </div>

        {activeOfficeTab !== 'overview' && (
        <div className="hidden md:flex items-center gap-2 shrink-0 no-drag-region electron-no-drag">
          <button
            ref={officeActionBtnRef}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowOfficeActionMenu((v) => !v);
            }}
            aria-expanded={showOfficeActionMenu}
            aria-haspopup="menu"
            className={`flex items-center justify-center gap-1.5 text-white px-3 h-[34px] text-xs font-bold active:scale-95 transition-all shadow-xs whitespace-nowrap cursor-pointer shrink-0 no-drag-region electron-no-drag ${
              isOpsErp
                ? 'bg-[#932616] hover:bg-[#7A1E11] rounded-lg'
                : 'bg-[#002060] hover:bg-[#00184A] rounded-none'
            }`}
            title="Chức năng chi phí & nhập/xuất dữ liệu"
          >
            <span>Chức năng</span>
            <span className="material-symbols-outlined text-[15px]">
              {showOfficeActionMenu ? 'expand_less' : 'expand_more'}
            </span>
          </button>

          {showOfficeActionMenu &&
            officeActionCoords &&
            createPortal(
              <div
                ref={officeActionMenuRef}
                role="menu"
                onMouseDown={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  top: `${officeActionCoords.top}px`,
                  left: `${officeActionCoords.left}px`,
                  zIndex: 9999999,
                }}
                className={`w-56 bg-white border border-slate-200 shadow-2xl py-1.5 animate-in fade-in zoom-in duration-100 no-drag-region electron-no-drag ${
                  isOpsErp ? 'rounded-xl' : 'rounded-none'
                }`}
              >
                {(canCreateOfficeExpense || canRequestOfficePayment || canDirectFundOffice) && (
                  <>
                    <div className="px-3 py-1 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      Nghiệp vụ chi phí
                    </div>
                    {canCreateOfficeExpense && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowOfficeActionMenu(false);
                          setIsNewExpenseOpen(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-bold text-[#002060] hover:bg-blue-50 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <span className="material-symbols-outlined text-[17px] text-[#002060]">add_circle</span>
                        <span>Thêm khoản chi</span>
                      </button>
                    )}
                    {canRequestOfficePayment && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowOfficeActionMenu(false);
                          setIsPaymentReqOpen(true);
                        }}
                        className={`w-full px-3 py-2 text-left text-xs font-bold hover:bg-blue-50 flex items-center gap-2 cursor-pointer transition-colors ${isOpsErp ? 'text-[#932616]' : 'text-blue-700'}`}
                      >
                        <span className={`material-symbols-outlined text-[17px] ${isOpsErp ? 'text-[#932616]' : 'text-blue-600'}`}>payments</span>
                        <span>Yêu cầu thanh toán</span>
                      </button>
                    )}
                    {canDirectFundOffice && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowOfficeActionMenu(false);
                          handleOpenDirectFundModal();
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <span className="material-symbols-outlined text-[17px] text-slate-600">account_balance_wallet</span>
                        <span>Cấp quỹ trực tiếp</span>
                      </button>
                    )}
                    <div className="my-1 border-t border-slate-100" />
                  </>
                )}

                <div className="px-3 py-1 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Nhập / Xuất file
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowOfficeActionMenu(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[17px] text-slate-600">upload_file</span>
                  <span>Nhập từ file (Excel / CSV)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowOfficeActionMenu(false);
                    void handleExportExcel();
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[17px] text-emerald-600">table_view</span>
                  <span>Xuất Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowOfficeActionMenu(false);
                    printCurrentView();
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[17px] text-rose-600">picture_as_pdf</span>
                  <span>In / Xuất PDF</span>
                </button>
              </div>,
              document.body
            )}
        </div>
        )}
      </section>

      {/* 3 Sub-tabs ở chế độ Công Trường ERP (Chế độ Chuẩn dùng Sidebar như các phân hệ khác) */}
      {isOpsErp && (
      <div className="hidden md:flex shrink-0 bg-white border-b border-[#D4D4D8] px-4 items-center gap-1 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setOfficeTab('overview')}
          className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
            activeOfficeTab === 'overview'
              ? 'border-[#932616] text-[#932616]'
              : 'border-transparent text-[#52525B] hover:text-[#18181B]'
          }`}
        >
          <span className="material-symbols-outlined text-[15px]">dashboard</span>
          <span>Tổng quan</span>
        </button>
        <button
          type="button"
          onClick={() => setOfficeTab('expenses')}
          className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
            activeOfficeTab === 'expenses'
              ? 'border-[#932616] text-[#932616]'
              : 'border-transparent text-[#52525B] hover:text-[#18181B]'
          }`}
        >
          <span className="material-symbols-outlined text-[15px]">receipt_long</span>
          <span>Sổ chi phí</span>
          <span className="px-1.5 py-0.5 text-[10px] font-mono bg-white border border-slate-300 text-slate-800 rounded-sm">
            {currentProjExpenses.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            setRequestsSubMode('requests');
            setOfficeTab('requests');
          }}
          className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
            activeOfficeTab === 'requests'
              ? 'border-[#932616] text-[#932616]'
              : 'border-transparent text-[#52525B] hover:text-[#18181B]'
          }`}
        >
          <span className="material-symbols-outlined text-[15px]">payments</span>
          <span>Phiếu thanh toán &amp; Cấp quỹ</span>
          <span className="px-1.5 py-0.5 text-[10px] font-mono bg-white border border-slate-300 text-slate-800 rounded-sm">
            {pendingCompanyReqCount}/{companyFundRequests.length}
          </span>
        </button>
      </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {activeOfficeTab === 'overview' && (
          <div className={`flex-1 min-w-0 overflow-y-auto overflow-x-hidden custom-scrollbar p-2.5 md:p-4 space-y-4 ${subtleBgCls} pb-20 md:pb-6`}>
            {/* 4 Thẻ KPI Tổng hợp nhanh */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
              <div className={`bg-white border ${cardBorderCls} p-3 min-w-0 overflow-hidden`}>
                <div className="text-[11px] font-semibold text-slate-500 uppercase truncate">Tổng quỹ đã cấp</div>
                <div className="mt-1 text-base md:text-lg font-extrabold font-mono text-slate-900 tabular-nums break-words">
                  {officeOverviewStats.totalFund.toLocaleString('vi-VN')} đ
                </div>
              </div>
              <div className={`bg-white border ${cardBorderCls} p-3 min-w-0 overflow-hidden`}>
                <div className="text-[11px] font-semibold text-slate-500 uppercase truncate">Tổng đã chi</div>
                <div className={`mt-1 text-base md:text-lg font-extrabold font-mono ${accentTextCls} tabular-nums break-words`}>
                  {officeOverviewStats.totalSpent.toLocaleString('vi-VN')} đ
                </div>
              </div>
              <div className={`bg-white border ${cardBorderCls} p-3 min-w-0 overflow-hidden`}>
                <div className="text-[11px] font-semibold text-slate-500 uppercase truncate">Còn tồn quỹ</div>
                <div
                  className={`mt-1 text-base md:text-lg font-extrabold font-mono tabular-nums break-words ${
                    officeOverviewStats.remainingFund >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {officeOverviewStats.remainingFund.toLocaleString('vi-VN')} đ
                </div>
              </div>
              <div
                onClick={() => {
                  setRequestsSubMode('requests');
                  setOfficeTab('requests');
                }}
                className={`bg-white border ${cardBorderCls} p-3 min-w-0 overflow-hidden ${isOpsErp ? 'hover:border-[#932616]' : 'hover:border-[#2563EB]'} cursor-pointer transition-colors`}
              >
                <div className="text-[11px] font-semibold text-slate-500 uppercase truncate">Phiếu chờ duyệt / UNC</div>
                <div className="mt-1 text-base md:text-lg font-extrabold font-mono text-slate-900 tabular-nums">
                  {officeOverviewStats.pendingCount} phiếu
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums truncate">
                  {officeOverviewStats.pendingAmt.toLocaleString('vi-VN')} đ
                </div>
              </div>
            </div>

            {/* DASHBOARD CHI PHÍ & TỒN QUỸ (CostPlanSummaryTable) */}
            <div className={`bg-white border ${cardBorderCls} min-w-0 max-w-full overflow-hidden`}>
              <CostPlanSummaryTable
                expenses={currentProjExpenses}
                labors={[]}
                projects={projects}
                currentProjectCode="OFFICE"
                fundRequests={companyFundRequests}
                selectedSpender={expenseFilterSpender}
                onSelectSpender={(name: string) => {
                  setExpenseFilterSpender(name || 'all');
                  if (name && name !== 'all') {
                    setOfficeTab('expenses');
                  }
                }}
                onOpenFundRequestModal={() => setIsPaymentReqOpen(true)}
                onReviewFundRequest={(fr: any) => handleOpenFundDetail(fr)}
                onAllocateFund={(name: string, amount?: number, date?: string) => {
                  if (name === 'KHAC') return;
                  let targetName = name;
                  if (name === '__PROJECT__') targetName = 'CÔNG TY';

                  const currentTotalFund = currentProjExpenses.reduce((acc, curr) => acc + (curr.incomeAmount || 0), 0);
                  const fundVal = amount !== undefined ? (amount > currentTotalFund ? amount - currentTotalFund : amount) : 0;
                  if (fundVal <= 0) return;

                  addExpense({
                    projectCode: 'OFFICE',
                    stt: String(currentProjExpenses.length + 1),
                    date: date || new Date().toISOString().split('T')[0],
                    content: 'Quỹ',
                    description: `Cấp quỹ cho ${targetName}`,
                    spenderName: targetName,
                    unit: '',
                    quantity: 0,
                    unitPrice: 0,
                    taxAmount: 0,
                    totalAmount: 0,
                    incomeAmount: fundVal,
                    balanceFund: 0,
                    notes: user?.name || user?.username || 'Cấp quỹ',
                  });
                  triggerToast(`Đã cấp quỹ ${fundVal.toLocaleString('vi-VN')} đ cho ${targetName}!`, 'success');
                }}
              />
            </div>

            {/* BIỂU ĐỒ CHI PHÍ & LUỒNG THANH TOÁN */}
            <OfficeCostsOverviewCharts
              expenses={currentProjExpenses}
              fundRequests={companyFundRequests}
            />
          </div>
        )}

        {activeOfficeTab === 'requests' && (
          <div className="flex-1 min-w-0 bg-white overflow-hidden flex flex-col min-h-0">
            <StandardFilterToolbar
              totalCount={filteredCompanyFundRequests.length}
              totalCountLabel="phiếu"
              searchQuery={reqSearchQuery}
              onSearchChange={setReqSearchQuery}
              searchPlaceholder="Tìm mã phiếu, nội dung, người đề xuất..."
              selectFilters={
                requestsSubMode === 'requests'
                  ? [
                      {
                        id: 'source',
                        label: 'Nguồn',
                        value: reqFilterSource,
                        onChange: (val) => setReqFilterSource(val as 'ALL' | 'OFFICE' | 'PAYROLL'),
                        options: [
                          { value: 'ALL', label: 'Tất cả nguồn' },
                          { value: 'OFFICE', label: 'Chi phí / Văn phòng' },
                          { value: 'PAYROLL', label: 'Lương tháng' },
                        ],
                      },
                      {
                        id: 'status',
                        label: 'Trạng thái',
                        value: reqFilterStatus,
                        onChange: (val) => setReqFilterStatus(val as 'ALL' | 'PENDING' | 'COMPLETED' | 'REJECTED'),
                        options: [
                          { value: 'ALL', label: 'Mọi trạng thái' },
                          { value: 'PENDING', label: 'Chờ duyệt / UNC' },
                          { value: 'COMPLETED', label: 'Hoàn tất' },
                          { value: 'REJECTED', label: 'Từ chối' },
                        ],
                      },
                    ]
                  : []
              }
              onResetFilters={() => {
                setReqFilterSource('ALL');
                setReqFilterStatus('ALL');
                setReqSearchQuery('');
              }}
              actionButtons={
                (canRequestOfficePayment || canDirectFundOffice) ? (
                  <div className="md:hidden flex items-center gap-1.5 shrink-0">
                    {canDirectFundOffice && (
                      <button
                        type="button"
                        onClick={handleOpenDirectFundModal}
                        className="h-9 px-2.5 bg-white border border-slate-300 text-slate-800 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                        title="Cấp quỹ trực tiếp"
                      >
                        <span className="material-symbols-outlined text-[15px]">account_balance_wallet</span>
                        <span>Quỹ</span>
                      </button>
                    )}
                    {canRequestOfficePayment && (
                      <button
                        type="button"
                        onClick={() => setIsPaymentReqOpen(true)}
                        className={`h-9 px-2.5 border text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer ${primaryActiveCls}`}
                        title="Yêu cầu thanh toán"
                      >
                        <span className="material-symbols-outlined text-[15px]">add</span>
                        <span>YCTT</span>
                      </button>
                    )}
                  </div>
                ) : undefined
              }
            >
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-none shrink-0">
                <button
                  type="button"
                  onClick={() => setRequestsSubMode('requests')}
                  className={`px-2.5 py-1 rounded-md font-semibold text-xs transition-all cursor-pointer ${
                    requestsSubMode === 'requests'
                      ? `bg-white shadow-2xs ${accentTextCls} font-bold`
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Phiếu thanh toán ({filteredCompanyFundRequests.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRequestsSubMode('direct')}
                  className={`px-2.5 py-1 rounded-md font-semibold text-xs transition-all cursor-pointer ${
                    requestsSubMode === 'direct'
                      ? `bg-white shadow-2xs ${accentTextCls} font-bold`
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Cấp quỹ trực tiếp
                </button>
              </div>
            </StandardFilterToolbar>

            {/* Mobile switcher (trên Desktop nằm trong StandardFilterToolbar) */}
            <div className="md:hidden px-2.5 py-1.5 bg-white border-b border-slate-200 flex items-center gap-1 shrink-0">
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-none w-full">
                <button
                  type="button"
                  onClick={() => setRequestsSubMode('requests')}
                  className={`flex-1 px-2.5 py-1 rounded-md font-semibold text-xs transition-all cursor-pointer ${
                    requestsSubMode === 'requests'
                      ? `bg-white shadow-2xs ${accentTextCls} font-bold`
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Phiếu thanh toán ({filteredCompanyFundRequests.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRequestsSubMode('direct')}
                  className={`flex-1 px-2.5 py-1 rounded-md font-semibold text-xs transition-all cursor-pointer ${
                    requestsSubMode === 'direct'
                      ? `bg-white shadow-2xs ${accentTextCls} font-bold`
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Cấp quỹ trực tiếp
                </button>
              </div>
            </div>

            {requestsSubMode === 'direct' ? (
              <div className="flex-1 overflow-auto bg-white custom-scrollbar pb-16 md:pb-0 min-h-0">
                <DirectFundTransferTab
                  user={user}
                  projects={projects}
                  engineers={engineers}
                  selectedProjectCode="OFFICE"
                  onBackToExpense={() => setOfficeTab('expenses')}
                />
              </div>
            ) : (
              <>
                {/* Desktop Full-Height Table */}
                <div className="hidden md:block flex-1 overflow-auto bg-white custom-scrollbar min-h-0">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 sticky top-0 z-10 text-[11px] uppercase select-none">
                      <tr>
                        <th className="py-2.5 px-3">Mã phiếu</th>
                        <th className="py-2.5 px-3">Nguồn</th>
                        <th className="py-2.5 px-3">Nội dung thanh toán</th>
                        <th className="py-2.5 px-3 text-right">Số tiền</th>
                        <th className="py-2.5 px-3">Luồng chi</th>
                        <th className="py-2.5 px-3">Người đề xuất</th>
                        <th className="py-2.5 px-3">Trạng thái</th>
                        <th className="py-2.5 px-3 text-center">Chứng từ / UNC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCompanyFundRequests.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-slate-500 font-medium">
                            Chưa có phiếu thanh toán hoặc cấp quỹ nào khớp bộ lọc.
                          </td>
                        </tr>
                      ) : (
                        filteredCompanyFundRequests.map((fr: FundRequest) => {
                          const statusMeta = getFundStatusMeta(fr.status);
                          const isSelfPaid = fr.paymentFlowType === 'SELF_PAID';
                          const uncFiles = parseInvoiceUrls(fr.transferDocUrl || '');
                          const attachFiles = parseInvoiceUrls((fr as any).attachmentUrl || '');
                          const sourceLabel =
                            fr.sourceType === 'PAYROLL'
                              ? 'Lương tháng'
                              : fr.sourceType === 'OFFICE'
                              ? 'Văn phòng'
                              : 'Công ty';
                          return (
                            <tr
                              key={fr.id}
                              onClick={() => handleOpenFundDetail(fr)}
                              className="hover:bg-slate-50 cursor-pointer transition-colors"
                            >
                              <td className={`py-2.5 px-3 font-mono font-bold ${accentTextCls} whitespace-nowrap`}>
                                {fr.code || fr.requestCode}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className="text-xs font-semibold text-slate-700">
                                  {sourceLabel}
                                </span>
                                {fr.sourceRef && (
                                  <span className="ml-1.5 text-[11px] font-mono text-slate-500">{fr.sourceRef}</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-800 max-w-[280px]">
                                <div className="font-semibold line-clamp-1" title={fr.purpose}>{fr.purpose || '-'}</div>
                                {fr.note && <div className="text-[11px] text-slate-500 line-clamp-1">{fr.note}</div>}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                {Number(fr.amount || 0).toLocaleString('vi-VN')} đ
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                                  <span className={`w-1.5 h-1.5 rounded-full ${isSelfPaid ? 'bg-emerald-600' : Number(fr.amount || 0) >= COMPANY_PAYMENT_THRESHOLD ? (isOpsErp ? 'bg-[#932616]' : 'bg-[#002060]') : 'bg-blue-600'}`} />
                                  {isSelfPaid ? 'Tự chi (< 5tr)' : 'Kế toán + UNC'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                                {fr.requesterName || '-'}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      fr.status === 'COMPLETED'
                                        ? 'bg-emerald-600'
                                        : fr.status === 'REJECTED'
                                        ? 'bg-rose-600'
                                        : 'bg-amber-500'
                                    }`}
                                  />
                                  {statusMeta.label}
                                </span>
                              </td>
                              <td
                                className="py-2.5 px-3 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {uncFiles.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => openPreview(uncFiles, 0)}
                                    className={`px-2 py-0.5 bg-white border ${ctrlBorderCls} text-[11px] font-bold ${accentTextCls} hover:bg-slate-50 cursor-pointer`}
                                  >
                                    Xem UNC ({uncFiles.length})
                                  </button>
                                ) : attachFiles.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => openPreview(attachFiles, 0)}
                                    className={`px-2 py-0.5 bg-white border ${ctrlBorderCls} text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer`}
                                  >
                                    Hồ sơ ({attachFiles.length})
                                  </button>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden flex-1 overflow-y-auto bg-slate-50 p-2 space-y-2 pb-20 custom-scrollbar">
                  {filteredCompanyFundRequests.length === 0 ? (
                    <div className="py-12 text-center text-slate-500 bg-white border border-slate-200 text-xs font-medium">
                      Chưa có phiếu thanh toán hoặc cấp quỹ nào khớp bộ lọc.
                    </div>
                  ) : (
                    filteredCompanyFundRequests.map((fr: FundRequest) => {
                      const statusMeta = getFundStatusMeta(fr.status);
                      const isSelfPaid = fr.paymentFlowType === 'SELF_PAID';
                      const uncFiles = parseInvoiceUrls(fr.transferDocUrl || '');
                      const sourceLabel =
                        fr.sourceType === 'PAYROLL'
                          ? 'Lương tháng'
                          : fr.sourceType === 'OFFICE'
                          ? 'Văn phòng'
                          : 'Công ty';
                      return (
                        <div
                          key={fr.id}
                          onClick={() => handleOpenFundDetail(fr)}
                          className={`bg-white border ${cardBorderCls} p-2.5 space-y-1.5 active:bg-slate-50`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className={`font-mono text-xs font-bold ${accentTextCls}`}>{fr.code || fr.requestCode}</span>
                              <span className="text-[11px] font-semibold text-slate-500">
                                · {sourceLabel}
                              </span>
                            </div>
                            <span className="font-mono text-xs font-extrabold text-slate-900 tabular-nums">
                              {Number(fr.amount || 0).toLocaleString('vi-VN')} đ
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-slate-900 line-clamp-2">{fr.purpose || '-'}</div>
                          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 text-[11px]">
                            <div className="flex items-center gap-2.5">
                              <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                                <span className={`w-1.5 h-1.5 rounded-full ${isSelfPaid ? 'bg-emerald-600' : (isOpsErp ? 'bg-[#932616]' : 'bg-[#002060]')}`} />
                                {isSelfPaid ? 'Tự chi' : 'Kế toán + UNC'}
                              </span>
                              <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    fr.status === 'COMPLETED'
                                      ? 'bg-emerald-600'
                                      : fr.status === 'REJECTED'
                                      ? 'bg-rose-600'
                                      : 'bg-amber-500'
                                  }`}
                                />
                                {statusMeta.label}
                              </span>
                            </div>
                            {uncFiles.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openPreview(uncFiles, 0);
                                }}
                                className={`px-2 py-0.5 bg-white border ${ctrlBorderCls} font-bold ${accentTextCls}`}
                              >
                                Xem UNC
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: SỔ CHI PHÍ (Full-height bảng chi tiết, tách hoàn toàn khỏi Tổng quan) */}
        {activeOfficeTab === 'expenses' && (
        <div className="flex-1 min-w-0 bg-white overflow-hidden flex flex-col min-h-0">
          {expenseFilterSpender !== 'all' && (
            <div className={`shrink-0 px-3 py-1.5 ${subtleBgCls} border-b ${cardBorderCls} flex items-center justify-between text-xs`}>
              <span className="text-slate-700">
                Đang lọc theo nhân sự: <strong className={accentTextCls}>{expenseFilterSpender}</strong>
              </span>
              <button
                type="button"
                onClick={() => setExpenseFilterSpender('all')}
                className={`px-2 py-0.5 bg-white border ${ctrlBorderCls} text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer`}
              >
                Bỏ lọc ×
              </button>
            </div>
          )}

          {/* Mobile Search + Action Row */}
          <div className="md:hidden flex items-center gap-2 p-2.5 bg-white border-b border-slate-200">
            <div className="relative flex-1 min-w-0">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">search</span>
              <input
                type="text"
                placeholder="Tìm kiếm..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-none pl-8 pr-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary focus:bg-white transition-all h-9"
              />
            </div>
            {canRequestOfficePayment && (
              <button
                onClick={() => setIsPaymentReqOpen(true)}
                title="Yêu cầu thanh toán"
                className={`flex items-center justify-center bg-white ${accentTextCls} border ${isOpsErp ? 'border-[#932616]' : 'border-[#002060]'} h-9 px-2.5 rounded-none hover:bg-slate-50 active:scale-95 transition-all text-[11px] font-bold gap-1 shrink-0`}
              >
                <span className="material-symbols-outlined text-base">payments</span>
                <span>YCTT</span>
              </button>
            )}
            {canCreateOfficeExpense && (
              <button
                onClick={() => setIsNewExpenseOpen(true)}
                title="Thêm khoản chi"
                className="flex items-center justify-center bg-primary text-white h-9 w-9 rounded-none hover:opacity-90 active:scale-95 transition-all shadow-xs shrink-0"
              >
                <span className="material-symbols-outlined text-lg">add</span>
              </button>
            )}
            
            {/* Mobile Export File Button */}
            <div className="shrink-0">
              <ImportExportDropdown
                onImportClick={() => fileInputRef.current?.click()}
                importLabel="Nhập từ file"
                onExportExcel={handleExportExcel}
                onExportCsv={handleExportExcel}
                onExportPdf={() => printCurrentView()}
                onExportWord={handleExportExcel}
                buttonLabel=""
                buttonClassName="!h-9 !px-2"
              />
            </div>
          </div>
          
          <div className="flex-1 overflow-auto custom-scrollbar relative pb-16 md:pb-0">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-tight">
                <tr>
                  <th className="px-2 py-1.5 w-[70px]">Ngày</th>
                  <th className="px-2 py-1.5 min-w-[90px]">Người chi</th>
                  <th className="px-2 py-1.5 min-w-[180px]">Nội dung / Diễn giải</th>
                  <th className="px-2 py-1.5 w-10 text-left">ĐVT</th>
                  <th className="px-2 py-1.5 w-10 text-right">SL</th>
                  <th className="px-2 py-1.5 text-right">Đơn giá</th>
                  <th className="px-2 py-1.5 text-right">VAT</th>
                  <th className="px-2 py-1.5 text-right min-w-[85px]">Thành tiền</th>
                  <th className="px-2 py-1.5 text-right min-w-[85px]">Thực thu</th>
                  <th className="px-2 py-1.5 text-center w-[50px]">H.Đơn</th>
                  <th className="px-2 py-1.5 min-w-[80px]">Ghi chú</th>
                  <th className="px-2 py-1.5 min-w-[120px] text-center">NGƯỜI CẬP NHẬT</th>
                  {hasPermission(user, 'EDIT_EXPENSES') && <th className="px-2 py-1.5 text-center w-[40px]"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[12px] text-slate-700 leading-tight">
                {paginatedExpenses.map((exp) => {
                  const canManage = canManageItem(user, exp, 'EDIT_EXPENSES');
                  const isHighlighted = isHighlightActive && (
                    (highlightExpenseId && String(exp.id) === String(highlightExpenseId)) ||
                    (highlightKeyword && (
                      exp.content?.toLowerCase().includes(highlightKeyword) ||
                      exp.description?.toLowerCase().includes(highlightKeyword) ||
                      exp.spenderName?.toLowerCase().includes(highlightKeyword)
                    ))
                  );

                  return (
                    <tr
                      key={exp.id}
                      className={`transition-colors align-middle ${
                        isHighlighted
                          ? 'highlighted-expense-row bg-amber-100/60 hover:bg-amber-100/80 border-l-4 border-l-amber-500 border-y border-amber-300/70 ring-1 ring-inset ring-amber-300/50 font-medium'
                          : 'hover:bg-slate-50/50'
                      } ${canManage ? 'cursor-pointer' : 'cursor-default'}`}
                      onClick={() => {
                        if (canManage) setEditingExpense(exp);
                        else triggerToast('Bạn không có quyền chỉnh sửa mục do người khác tạo', 'warning');
                      }}
                    >
                      <td className="px-2 py-1.5 font-semibold text-slate-900 whitespace-nowrap">{exp.date ? exp.date.substring(2) : '-'}</td>
                      <td className="px-2 py-1.5 font-semibold text-slate-800" title={exp.spenderName}>
                        <div className="line-clamp-2">{exp.spenderName || '-'}</div>
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="font-bold text-slate-900 line-clamp-1" title={exp.content}>{exp.content}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1" title={exp.description}>{exp.description}</div>
                      </td>
                      <td className="px-2 py-1.5 text-left">{exp.unit}</td>
                      <td className="px-2 py-1.5 text-right">{exp.quantity || '-'}</td>
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">{exp.unitPrice ? exp.unitPrice.toLocaleString('vi-VN') : '-'}</td>
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">{exp.taxAmount ? `${exp.taxAmount}%` : '-'}</td>
                      <td className="px-2 py-1.5 text-right font-bold text-rose-600 whitespace-nowrap">{exp.totalAmount ? exp.totalAmount.toLocaleString('vi-VN') : '-'}</td>
                      <td className="px-2 py-1.5 text-right font-bold text-emerald-600 whitespace-nowrap">{exp.incomeAmount ? exp.incomeAmount.toLocaleString('vi-VN') : '-'}</td>
                      <td className="px-2 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                        {(() => {
                          const urls = parseInvoiceUrls(exp.invoiceUrl);
                          if (urls.length === 0) return <span className="text-slate-300">-</span>;
                          if (urls.length === 1) {
                            return (
                              <button
                                type="button"
                                onClick={() => openPreview(urls, 0)}
                                className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline font-bold whitespace-nowrap"
                                title="Xem hóa đơn / chứng từ"
                              >
                                <span className="material-symbols-outlined text-[13px]">attachment</span>
                                <span>Xem</span>
                              </button>
                            );
                          }
                          return (
                            <button
                              type="button"
                              onClick={() => openPreview(urls, 0)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 text-[10px] font-bold whitespace-nowrap transition-colors"
                              title={`Xem ${urls.length} hóa đơn / chứng từ đính kèm`}
                            >
                              <span className="material-symbols-outlined text-[12px]">attachment</span>
                              <span>Xem ({urls.length})</span>
                            </button>
                          );
                        })()}
                      </td>
                      <td className="px-2 py-1.5 text-[10px] max-w-[100px] truncate" title={exp.notes}>{exp.notes || '-'}</td>
                      <td className="px-2 py-1.5">
                        <AuditInfoCell updatedBy={exp.updatedBy} updatedAt={exp.updatedAt} />
                      </td>
                      <td className="px-2 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                        {canManage ? (
                          <button
                            onClick={() => {
                              setDeleteConfirm({
                                isOpen: true,
                                id: exp.id,
                                title: exp.description || exp.content || 'Chi phí'
                              });
                            }}
                            title="Xóa chi phí"
                            className="text-slate-500 hover:text-rose-500 p-1 transition-colors"
                          >
                            <span className="material-symbols-outlined text-[16px] block">delete</span>
                          </button>
                        ) : (
                          <span className="text-slate-300 p-1 inline-block" title="Khóa: Chỉ người tạo hoặc Admin mới có quyền sửa/xóa">
                            <span className="material-symbols-outlined text-[15px] block text-slate-300">lock</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredExpenses.length === 0 && (
                  <tr>
                    <td colSpan={13} className="px-2 py-8 text-center text-slate-500">Không có dữ liệu chi phí nào</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination bar */}
          {filteredExpenses.length > 0 && (
            <div className="px-3 py-2 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>Hiển thị</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                >
                  <option value={20}>20 dòng/trang</option>
                  <option value={50}>50 dòng/trang</option>
                  <option value={100}>100 dòng/trang</option>
                </select>
                <span className="hidden sm:inline">| Tổng cộng <strong>{filteredExpenses.length}</strong> khoản chi</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  className="px-2 py-1 border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-xs transition-all"
                >
                  Trang trước
                </button>
                <span className="px-2 font-bold text-slate-800">
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  className="px-2 py-1 border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-xs transition-all"
                >
                  Trang sau
                </button>
              </div>
            </div>
          )}
        </div>
        )}

      </div>

      {/* NEW EXPENSE MODAL */}
      <Modal isOpen={isNewExpenseOpen} onClose={() => { setIsNewExpenseOpen(false); setAdditionalItems([]); }} title="Thêm Chi Phí Mới">
        <form onSubmit={async (e) => {
          e.preventDefault();
          setLoading(true);
          try {
            const qty = Number(newExpenseData.quantity || 1);
            const price = Number(newExpenseData.unitPrice || 0);
            const vat = Number(newExpenseData.taxAmount || 0);
            const rawTotal = qty * price;
            const vatAmt = vat > 0 ? (vat <= 100 ? (rawTotal * vat / 100) : vat) : 0;
            const total = Math.round(rawTotal + vatAmt);

            await addExpense({
              projectCode: 'OFFICE',
              stt: String(currentProjExpenses.length + 1),
              date: newExpenseData.date || new Date().toISOString().split('T')[0],
              content: newExpenseData.content || 'Văn phòng phẩm',
              description: newExpenseData.description,
              spenderName: newExpenseData.spenderName || user?.name || 'CÔNG TY',
              unit: newExpenseData.unit || '',
              quantity: qty,
              unitPrice: price,
              taxAmount: vat,
              totalAmount: total,
              incomeAmount: Number(newExpenseData.incomeAmount || 0),
              balanceFund: 0,
              notes: newExpenseData.notes || '',
              invoiceUrl: newExpenseData.invoiceUrl || ''
            });

            if (additionalItems.length > 0) {
              await Promise.all(additionalItems.map((item, idx) => {
                const itemQty = Number(item.quantity || 1);
                const itemPrice = Number(item.unitPrice || 0);
                const itemVat = Number(item.taxAmount || 0);
                const itemRaw = itemQty * itemPrice;
                const itemVatAmt = itemVat > 0 ? (itemVat <= 100 ? (itemRaw * itemVat / 100) : itemVat) : 0;
                return addExpense({
                  projectCode: 'OFFICE',
                  stt: String(currentProjExpenses.length + 1 + idx + 1),
                  date: newExpenseData.date || new Date().toISOString().split('T')[0],
                  content: newExpenseData.content || 'Văn phòng phẩm',
                  description: item.description || '',
                  spenderName: newExpenseData.spenderName || user?.name || 'CÔNG TY',
                  unit: item.unit || '',
                  quantity: itemQty,
                  unitPrice: itemPrice,
                  taxAmount: itemVat,
                  totalAmount: Math.round(itemRaw + itemVatAmt),
                  incomeAmount: Number(item.incomeAmount || 0),
                  balanceFund: 0,
                  notes: newExpenseData.notes || '',
                  invoiceUrl: newExpenseData.invoiceUrl || ''
                });
              }));
            }

            setIsNewExpenseOpen(false);
            setAdditionalItems([]);
            setNewExpenseData({...newExpenseData, description: '', unitPrice: 0, taxAmount: 0, incomeAmount: 0, notes: '', invoiceUrl: ''});
            triggerToast('Đã thêm thành công!', 'success');
          } catch (err: any) {
            console.error('Office expense create error:', err);
            triggerToast(`Lỗi khi lưu: ${err?.message || 'Không rõ nguyên nhân'}`, 'warning');
          }
          setLoading(false);
        }} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block font-bold mb-1">Ngày chi *</label><input type="date" required value={newExpenseData.date} onChange={(e) => setNewExpenseData({...newExpenseData, date: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
            <div>
              <label className="block font-bold mb-1">Người chi / Nguồn quỹ</label>
              <CustomSelect value={newExpenseData.spenderName} onChange={(e) => setNewExpenseData({...newExpenseData, spenderName: e.target.value})} searchable={true} allowCustomInput={true} className="w-full border rounded-none p-2 bg-white text-xs">
                {expenseSpenderNames.map((name, i) => (<option key={i} value={name}>{name}</option>))}
              </CustomSelect>
            </div>
            <div>
              <label className="block font-bold mb-1">Loại nội dung</label>
              <CustomSelect value={newExpenseData.content} onChange={(e) => setNewExpenseData({...newExpenseData, content: e.target.value})} searchable={true} allowCustomInput={true} className="w-full border rounded-none p-2 bg-white text-xs">
                {expenseContentTypes.map((type, i) => (<option key={i} value={type}>{type}</option>))}
              </CustomSelect>
            </div>
            <div><label className="block font-bold mb-1">Diễn giải/ Chi tiết *</label><input type="text" required value={newExpenseData.description} onChange={(e) => setNewExpenseData({...newExpenseData, description: e.target.value})} className="w-full border rounded-none p-2 font-bold bg-white" /></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block font-bold mb-1">ĐVT</label><input type="text" value={newExpenseData.unit} onChange={(e) => setNewExpenseData({...newExpenseData, unit: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
            <div><label className="block font-bold mb-1">Số lượng</label><input type="number" step="any" value={newExpenseData.quantity === 0 || (newExpenseData.quantity as any) === '0' ? '' : newExpenseData.quantity} onChange={(e) => setNewExpenseData({...newExpenseData, quantity: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 bg-white" placeholder="0" /></div>
            <div><label className="block font-bold mb-1">Đơn giá</label><input type="number" step="any" value={newExpenseData.unitPrice === 0 || (newExpenseData.unitPrice as any) === '0' ? '' : newExpenseData.unitPrice} onChange={(e) => setNewExpenseData({...newExpenseData, unitPrice: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 font-bold bg-white" placeholder="0" /></div>
          </div>

          {additionalItems.map((item, index) => (
            <div key={index} className="pt-3 mt-3 border-t border-slate-200 relative">
              <button type="button" onClick={() => setAdditionalItems(prev => prev.filter((_, i) => i !== index))} className="absolute right-0 top-3 text-rose-500 hover:text-rose-700 p-1">
                <span className="material-symbols-outlined text-sm">delete</span>
              </button>
              <div className="grid grid-cols-2 gap-3 pr-8">
                <div><label className="block font-bold mb-1 text-slate-500">Diễn giải/ Chi tiết *</label><input type="text" required value={item.description} onChange={(e) => { const newItems = [...additionalItems]; newItems[index].description = e.target.value; setAdditionalItems(newItems); }} className="w-full border rounded-none p-2 font-bold bg-white" /></div>
                <div className="grid grid-cols-3 gap-3">
                  <div><label className="block font-bold mb-1 text-slate-500">ĐVT</label><input type="text" value={item.unit} onChange={(e) => { const newItems = [...additionalItems]; newItems[index].unit = e.target.value; setAdditionalItems(newItems); }} className="w-full border rounded-none p-2 bg-white" /></div>
                  <div><label className="block font-bold mb-1 text-slate-500">Số lượng</label><input type="number" step="any" value={item.quantity === 0 || (item.quantity as any) === '0' ? '' : item.quantity} onChange={(e) => { const newItems = [...additionalItems]; newItems[index].quantity = e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any; setAdditionalItems(newItems); }} className="w-full border rounded-none p-2 bg-white" placeholder="0" /></div>
                  <div><label className="block font-bold mb-1 text-slate-500">Đơn giá</label><input type="number" step="any" value={item.unitPrice === 0 || (item.unitPrice as any) === '0' ? '' : item.unitPrice} onChange={(e) => { const newItems = [...additionalItems]; newItems[index].unitPrice = e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any; setAdditionalItems(newItems); }} className="w-full border rounded-none p-2 font-bold bg-white" placeholder="0" /></div>
                </div>
              </div>
            </div>
          ))}
          <div className="pt-2">
            <button type="button" onClick={() => setAdditionalItems([...additionalItems, { description: '', unit: '', quantity: 1, unitPrice: 0, taxAmount: 0, incomeAmount: 0 }])} className="flex items-center gap-1 text-primary hover:text-blue-700 font-bold text-xs bg-blue-50 px-3 py-1.5 rounded-none w-fit cursor-pointer">
              <span className="material-symbols-outlined text-[16px]">add</span> Thêm thiết bị khác
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div><label className="block font-bold mb-1">VAT (%)</label><input type="number" step="any" placeholder="VD: 8 hoặc 10" value={newExpenseData.taxAmount === 0 || (newExpenseData.taxAmount as any) === '0' ? '' : newExpenseData.taxAmount} onChange={(e) => setNewExpenseData({...newExpenseData, taxAmount: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 bg-white" /></div>
            <div><label className="block font-bold mb-1">Thực thu (đ)</label><input type="number" step="any" value={newExpenseData.incomeAmount === 0 || (newExpenseData.incomeAmount as any) === '0' ? '' : newExpenseData.incomeAmount} onChange={(e) => setNewExpenseData({...newExpenseData, incomeAmount: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 bg-white" placeholder="0" /></div>
            <div>
              <label className="block font-bold mb-1 text-slate-500">Tổng cộng (Tạm tính)</label>
              <div className="w-full border rounded-none p-2 bg-slate-50 font-black text-rose-600">
                {(() => {
                  const qty = Number(newExpenseData.quantity || 1);
                  const price = Number(newExpenseData.unitPrice || 0);
                  const baseTotal = qty * price;
                  const vatPercent = Number(newExpenseData.taxAmount || 0);
                  const vatMoney = (baseTotal * vatPercent) / 100;
                  return (baseTotal + vatMoney).toLocaleString('vi-VN');
                })()} đ
              </div>
            </div>
          </div>
          <div><label className="block font-bold mb-1">Ghi chú</label><input type="text" value={newExpenseData.notes} onChange={(e) => setNewExpenseData({...newExpenseData, notes: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
          <div>
            <ImageUpload
              label="Hóa đơn / Chứng từ chi (Hình ảnh hoặc PDF - Cho phép chọn nhiều tệp)"
              multiple={true}
              value={newExpenseData.invoiceUrl}
              onChange={(urls) => {
                const arr = Array.isArray(urls) ? urls : parseInvoiceUrls(urls);
                setNewExpenseData({ ...newExpenseData, invoiceUrl: serializeInvoiceUrls(arr) });
              }}
            />
          </div>
          <div className="pt-3 border-t flex justify-end gap-2"><button type="button" onClick={() => { setIsNewExpenseOpen(false); setAdditionalItems([]); }} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading} className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50">Lưu phiếu chi</button></div>
        </form>
      </Modal>

      {/* EDIT EXPENSE MODAL */}
      <Modal isOpen={!!editingExpense} onClose={() => { setEditingExpense(null); setAdditionalItems([]); }} title="Cập nhật Phiếu Chi">
        {editingExpense && (
          <form onSubmit={async (e) => {
            e.preventDefault();
            setLoading(true);
            try {
              const qty = Number(editingExpense.quantity || 1);
              const price = Number(editingExpense.unitPrice || 0);
              const vat = Number(editingExpense.taxAmount || 0);
              const rawTotal = qty * price;
              const vatAmt = vat > 0 ? (vat <= 100 ? (rawTotal * vat / 100) : vat) : 0;
              const total = Math.round(rawTotal + vatAmt);
              const cleanDate = formatDateForInput(editingExpense.date) || new Date().toISOString().split('T')[0];
              await updateExpense(editingExpense.id, {
                id: editingExpense.id,
                projectCode: 'OFFICE',
                stt: String(editingExpense.stt || ''),
                date: cleanDate,
                content: editingExpense.content || '',
                description: editingExpense.description || '',
                spenderName: editingExpense.spenderName || user?.name || 'CÔNG TY',
                unit: editingExpense.unit || '',
                quantity: qty,
                unitPrice: price,
                taxAmount: vat,
                totalAmount: total,
                incomeAmount: Number(editingExpense.incomeAmount || 0),
                balanceFund: Number(editingExpense.balanceFund || 0),
                notes: editingExpense.notes || '',
                invoiceUrl: editingExpense.invoiceUrl || ''
              });

              if (additionalItems.length > 0) {
                await Promise.all(additionalItems.map((item, idx) => {
                  const itemQty = Number(item.quantity || 1);
                  const itemPrice = Number(item.unitPrice || 0);
                  const itemVat = Number(item.taxAmount || 0);
                  const itemRaw = itemQty * itemPrice;
                  const itemVatAmt = itemVat > 0 ? (itemVat <= 100 ? (itemRaw * itemVat / 100) : itemVat) : 0;
                  return addExpense({
                    projectCode: 'OFFICE',
                    stt: String(currentProjExpenses.length + 1 + idx + 1),
                    date: cleanDate,
                    content: editingExpense.content || 'Văn phòng phẩm',
                    description: item.description || '',
                    spenderName: editingExpense.spenderName || user?.name || 'CÔNG TY',
                    unit: item.unit || '',
                    quantity: itemQty,
                    unitPrice: itemPrice,
                    taxAmount: itemVat,
                    totalAmount: Math.round(itemRaw + itemVatAmt),
                    incomeAmount: Number(item.incomeAmount || 0),
                    balanceFund: 0,
                    notes: editingExpense.notes || '',
                    invoiceUrl: editingExpense.invoiceUrl || ''
                  });
                }));
              }

              setEditingExpense(null);
              setAdditionalItems([]);
              triggerToast('Cập nhật thành công', 'success');
            } catch (err: any) {
              triggerToast(err?.message || 'Lỗi khi cập nhật chi phí', 'warning');
            }
            setLoading(false);
          }} className="space-y-3 text-xs">
            {/* Same layout as new expense */}
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-bold mb-1">Ngày chi *</label><input type="date" required value={formatDateForInput(editingExpense.date)} onChange={(e) => setEditingExpense({...editingExpense, date: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div>
                <label className="block font-bold mb-1">Người chi / Nguồn quỹ</label>
                <CustomSelect value={editingExpense.spenderName} onChange={(e) => setEditingExpense({...editingExpense, spenderName: e.target.value})} searchable={true} allowCustomInput={true} className="w-full border rounded-none p-2 bg-white text-xs">
                  {expenseSpenderNames.map((name, i) => (<option key={i} value={name}>{name}</option>))}
                </CustomSelect>
              </div>
              <div>
                <label className="block font-bold mb-1">Loại nội dung</label>
                <CustomSelect value={editingExpense.content} onChange={(e) => setEditingExpense({...editingExpense, content: e.target.value})} searchable={true} allowCustomInput={true} className="w-full border rounded-none p-2 bg-white text-xs">
                  {expenseContentTypes.map((type, i) => (<option key={i} value={type}>{type}</option>))}
                </CustomSelect>
              </div>
              <div><label className="block font-bold mb-1">Diễn giải/ Chi tiết *</label><input type="text" required value={editingExpense.description} onChange={(e) => setEditingExpense({...editingExpense, description: e.target.value})} className="w-full border rounded-none p-2 font-bold bg-white" /></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><label className="block font-bold mb-1">ĐVT</label><input type="text" value={editingExpense.unit} onChange={(e) => setEditingExpense({...editingExpense, unit: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div><label className="block font-bold mb-1">Số lượng</label><input type="number" step="any" value={editingExpense.quantity === 0 || (editingExpense.quantity as any) === '0' ? '' : editingExpense.quantity} onChange={(e) => setEditingExpense({...editingExpense, quantity: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 bg-white" placeholder="0" /></div>
              <div><label className="block font-bold mb-1">Đơn giá</label><input type="number" step="any" value={editingExpense.unitPrice === 0 || (editingExpense.unitPrice as any) === '0' ? '' : editingExpense.unitPrice} onChange={(e) => setEditingExpense({...editingExpense, unitPrice: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 font-bold bg-white" placeholder="0" /></div>
            </div>

            {additionalItems.map((item, index) => (
              <div key={index} className="pt-3 mt-3 border-t border-slate-200 relative">
                <button type="button" onClick={() => setAdditionalItems(prev => prev.filter((_, i) => i !== index))} className="absolute right-0 top-3 text-rose-500 hover:text-rose-700 p-1">
                  <span className="material-symbols-outlined text-sm">delete</span>
                </button>
                <div className="grid grid-cols-2 gap-3 pr-8">
                  <div><label className="block font-bold mb-1 text-slate-500">Diễn giải/ Chi tiết *</label><input type="text" required value={item.description} onChange={(e) => { const newItems = [...additionalItems]; newItems[index].description = e.target.value; setAdditionalItems(newItems); }} className="w-full border rounded-none p-2 font-bold bg-white" /></div>
                  <div className="grid grid-cols-3 gap-3">
                    <div><label className="block font-bold mb-1 text-slate-500">ĐVT</label><input type="text" value={item.unit} onChange={(e) => { const newItems = [...additionalItems]; newItems[index].unit = e.target.value; setAdditionalItems(newItems); }} className="w-full border rounded-none p-2 bg-white" /></div>
                    <div><label className="block font-bold mb-1 text-slate-500">Số lượng</label><input type="number" step="any" value={item.quantity === 0 || (item.quantity as any) === '0' ? '' : item.quantity} onChange={(e) => { const newItems = [...additionalItems]; newItems[index].quantity = e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any; setAdditionalItems(newItems); }} className="w-full border rounded-none p-2 bg-white" placeholder="0" /></div>
                    <div><label className="block font-bold mb-1 text-slate-500">Đơn giá</label><input type="number" step="any" value={item.unitPrice === 0 || (item.unitPrice as any) === '0' ? '' : item.unitPrice} onChange={(e) => { const newItems = [...additionalItems]; newItems[index].unitPrice = e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any; setAdditionalItems(newItems); }} className="w-full border rounded-none p-2 font-bold bg-white" placeholder="0" /></div>
                  </div>
                </div>
              </div>
            ))}
            <div className="pt-2">
              <button type="button" onClick={() => setAdditionalItems([...additionalItems, { description: '', unit: '', quantity: 1, unitPrice: 0, taxAmount: 0, incomeAmount: 0 }])} className="flex items-center gap-1 text-primary hover:text-blue-700 font-bold text-xs bg-blue-50 px-3 py-1.5 rounded-none w-fit cursor-pointer">
                <span className="material-symbols-outlined text-[16px]">add</span> Thêm thiết bị khác
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div><label className="block font-bold mb-1">VAT (%)</label><input type="number" step="any" placeholder="VD: 8 hoặc 10" value={editingExpense.taxAmount === 0 || (editingExpense.taxAmount as any) === '0' ? '' : editingExpense.taxAmount} onChange={(e) => setEditingExpense({...editingExpense, taxAmount: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div><label className="block font-bold mb-1">Thực thu (đ)</label><input type="number" step="any" value={editingExpense.incomeAmount === 0 || (editingExpense.incomeAmount as any) === '0' ? '' : editingExpense.incomeAmount} onChange={(e) => setEditingExpense({...editingExpense, incomeAmount: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 bg-white" placeholder="0" /></div>
            </div>
            <div><label className="block font-bold mb-1">Ghi chú</label><input type="text" value={editingExpense.notes} onChange={(e) => setEditingExpense({...editingExpense, notes: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
            <div>
              <ImageUpload
                label="Hóa đơn / Chứng từ chi (Hình ảnh hoặc PDF - Cho phép chọn nhiều tệp)"
                multiple={true}
                value={editingExpense.invoiceUrl}
                onChange={(urls) => {
                  const arr = Array.isArray(urls) ? urls : parseInvoiceUrls(urls);
                  setEditingExpense({ ...editingExpense, invoiceUrl: serializeInvoiceUrls(arr) });
                }}
              />
            </div>
            <div className="pt-3 border-t flex justify-end gap-2"><button type="button" onClick={() => { setEditingExpense(null); setAdditionalItems([]); }} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading} className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50">Lưu thay đổi</button></div>
          </form>
        )}
      </Modal>

      {/* Preview Image / Documents Modal */}
      {(!!previewImage || previewFiles.length > 0) && (
        <Modal
          isOpen={true}
          onClose={() => {
            setPreviewImage(null);
            setPreviewFiles([]);
            setPreviewFileIndex(0);
          }}
          title="Hóa Đơn / Chứng từ"
          size="full"
          defaultMaximized={true}
          icon="receipt_long"
        >
          <div className="flex flex-col flex-1 h-full min-h-0 bg-slate-50 p-2 sm:p-3 rounded-none border border-slate-200 gap-2">
            {(() => {
              const activeUrl = previewFiles.length > 0 ? previewFiles[previewFileIndex] : previewImage;
              if (!activeUrl) return null;

              return (
                <>
                  {previewFiles.length > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-white rounded-none border border-slate-200 shadow-2xs shrink-0 select-none">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-700">
                          Danh sách tệp ({previewFiles.length}):
                        </span>
                        <div className="flex items-center gap-1 overflow-x-auto max-w-[50vw]">
                          {previewFiles.map((fUrl, fIdx) => (
                            <button
                              key={fIdx}
                              type="button"
                              onClick={() => {
                                setPreviewFileIndex(fIdx);
                                setPreviewImage(fUrl);
                              }}
                              className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-all flex items-center gap-1 shrink-0 ${
                                previewFileIndex === fIdx
                                  ? 'bg-primary text-white shadow-xs'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[13px]">
                                {fUrl.toLowerCase().endsWith('.pdf') ? 'picture_as_pdf' : 'description'}
                              </span>
                              <span>Tệp {fIdx + 1}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          disabled={previewFileIndex <= 0}
                          onClick={() => {
                            const nextIdx = Math.max(0, previewFileIndex - 1);
                            setPreviewFileIndex(nextIdx);
                            setPreviewImage(previewFiles[nextIdx]);
                          }}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-30 disabled:pointer-events-none rounded-md text-xs font-bold text-slate-700 flex items-center gap-1 transition-colors"
                          title="Tệp trước"
                        >
                          <span className="material-symbols-outlined text-[15px]">arrow_back</span>
                          <span>Trước</span>
                        </button>
                        <span className="text-xs font-bold text-slate-600 px-1">
                          {previewFileIndex + 1} / {previewFiles.length}
                        </span>
                        <button
                          type="button"
                          disabled={previewFileIndex >= previewFiles.length - 1}
                          onClick={() => {
                            const nextIdx = Math.min(previewFiles.length - 1, previewFileIndex + 1);
                            setPreviewFileIndex(nextIdx);
                            setPreviewImage(previewFiles[nextIdx]);
                          }}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-30 disabled:pointer-events-none rounded-md text-xs font-bold text-slate-700 flex items-center gap-1 transition-colors"
                          title="Tệp kế tiếp"
                        >
                          <span>Sau</span>
                          <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex-1 flex flex-col min-h-0 h-full w-full">
                    <FileViewerItem url={activeUrl} index={previewFileIndex} />
                  </div>
                </>
              );
            })()}
          </div>
        </Modal>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deleteConfirm && (
        <Modal
          isOpen={deleteConfirm.isOpen}
          onClose={() => setDeleteConfirm(null)}
          title="Xác nhận xóa chi phí"
          icon="warning"
        >
          <div className="p-4 space-y-4">
            <p className="text-sm text-slate-700">
              Bạn có chắc chắn muốn xóa khoản chi phí <strong className="text-rose-600">"{deleteConfirm.title}"</strong> này không?
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 border rounded-none font-semibold hover:bg-slate-100 text-xs"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await deleteExpense(deleteConfirm.id);
                    triggerToast('Đã xóa chi phí thành công!', 'success');
                  } catch(e) {
                    triggerToast('Lỗi khi xóa chi phí', 'warning');
                  }
                  setDeleteConfirm(null);
                }}
                className="px-4 py-2 bg-rose-600 text-white rounded-none font-bold hover:bg-rose-700 text-xs shadow-xs"
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </Modal>
      )}

      <CompanyPaymentRequestModal
        isOpen={isPaymentReqOpen}
        onClose={() => setIsPaymentReqOpen(false)}
        defaultSourceType="OFFICE"
        onCreated={() => {
          triggerToast('Đã gửi yêu cầu thanh toán thành công!', 'success');
          void loadFundRequests();
        }}
      />

      <FundRequestDetailModal
        isOpen={Boolean(detailFundReq)}
        request={detailFundReq}
        currentUser={user}
        accountantOptions={engineers
          .filter((e) => !isTechnicalAdminUser(e))
          .map((e) => ({ id: e.id, name: e.name, title: e.title || e.role }))}
        onClose={() => setDetailFundReq(null)}
        onUpdated={(updated) => {
          setDetailFundReq(updated);
          void loadFundRequests();
        }}
      />

      <Toast show={toast.show} message={toast.message} type={toast.type} />
    </div>
  );
};
