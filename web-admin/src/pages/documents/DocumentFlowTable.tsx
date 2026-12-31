import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { DocumentTrack } from '@/types';
import { useRealtimeStore } from '../../services/realtimeStore';
import {
  DocumentFlow,
  formatCurrency,
  formatDateDisplay,
  calculateDocumentDueInfo,
  INPUT_STATUSES,
  OUTPUT_STATUSES,
  INPUT_SUBTYPES,
  OUTPUT_SUBTYPES
} from './documentConstants';
import { CustomSelect } from '@/components/common/CustomSelect';
import { ColumnResizeHandle } from '@/components/common/ColumnResizeHandle';
import { useTableColumnResize } from '@/services/useTableColumnResize';
import { FileViewerItem } from '@/components/common/FileViewerItem';
import { AuditInfoCell } from '@/components/common/AuditInfoCell';
import { Modal } from '@/components/common/Modal';
import { StandardFilterToolbar } from '@/components/common/StandardFilterToolbar';
import { useUIStore } from '@/services/uiStore';

interface DocumentFlowTableProps {
  flow: DocumentFlow;
  documents: DocumentTrack[];
  highlightTerm?: string;
  isLockedProject?: boolean;
  onEdit: (doc: DocumentTrack) => void;
  onDelete: (doc: DocumentTrack) => void;
  onViewDetail?: (doc: DocumentTrack) => void;
  onOpenNew: () => void;
  onExportExcel: () => void;
  isAllowedToManage: boolean;
  onClassify?: (doc: DocumentTrack, targetFlow: 'input' | 'output') => void;
  onSummaryChange?: (summary: { totalValue: number; totalPaid: number; totalRemain: number; overdueCount: number; warningCount: number }) => void;
}

export const DocumentFlowTable: React.FC<DocumentFlowTableProps> = ({
  flow,
  documents,
  highlightTerm = '',
  isLockedProject = false,
  onEdit,
  onDelete,
  onViewDetail,
  onOpenNew,
  onExportExcel,
  isAllowedToManage,
  onClassify,
  onSummaryChange
}) => {
  const isUnclassified = flow === 'unclassified';
  const appViewMode = useUIStore(s => s.appViewMode);
  // Bộ lọc
  const [searchTerm, setSearchTerm] = useState(() => highlightTerm.trim());

  useEffect(() => {
    setSearchTerm(highlightTerm.trim());
  }, [highlightTerm]);

  const normalizedHighlight = highlightTerm.trim().toLowerCase();
  const isDocHighlighted = (doc: DocumentTrack) => {
    if (!normalizedHighlight) return false;
    return (
      (doc.contractNo || '').trim().toLowerCase() === normalizedHighlight ||
      (doc.contractName || '').trim().toLowerCase() === normalizedHighlight ||
      (doc.contractNo || '').toLowerCase().includes(normalizedHighlight) ||
      (doc.contractName || '').toLowerCase().includes(normalizedHighlight)
    );
  };
  const [filterSubType, setFilterSubType] = useState('all');
  const [openActionMenuDocId, setOpenActionMenuDocId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterDueCategory, setFilterDueCategory] = useState<'all' | 'no_due' | 'warning' | 'overdue' | 'completed'>('all');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterPartner, setFilterPartner] = useState('all');
  const [filterHasFiles, setFilterHasFiles] = useState<'all' | 'has_file' | 'no_file'>('all');
  const [filterCreator, setFilterCreator] = useState('all');
  const [showFilterPopover, setShowFilterPopover] = useState(false);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' ? document.getElementById('doc-header-toolbar') : null
  );
  useEffect(() => {
    const el = document.getElementById('doc-header-toolbar');
    if (el && el !== headerSlot) {
      setHeaderSlot(el);
    }
  });
  const [filePreviewDoc, setFilePreviewDoc] = useState<DocumentTrack | null>(null);
  const [activeFileIndex, setActiveFileIndex] = useState(0);

  // Danh sách đối tác và người tạo duy nhất để chọn trong bộ lọc
  const partnerOptions = useMemo(() => {
    const list = Array.from(new Set(documents.map(d => (d.company || '').trim()).filter(Boolean)));
    return ['all', ...list];
  }, [documents]);

  const creatorOptions = useMemo(() => {
    const list = Array.from(new Set(documents.map(d => (d.createdByName || d.createdById || '').trim()).filter(Boolean)));
    return ['all', ...list];
  }, [documents]);

  // Độ rộng cột tối ưu cho Laptop 15.6" (1366x768 / 1536x864)
  const defaultColWidths = useMemo(() => ({
    col_stt: 44,
    col_code: 115,
    col_type: 135,
    col_name: 220,
    col_partner: 190,
    col_project: 140,
    col_invoice_no: 110,
    col_pre_tax: 120,
    col_vat: 105,
    col_total: 125,
    col_paid: 125,
    col_remaining: 125,
    col_send_date: 98,
    col_due_date: 120,
    col_actual_date: 100,
    col_status: 110,
    col_files: 60,
    col_audit: 120,
    col_actions: 90
  }), []);

  const { widths: colWidths, startResize, resetWidths } = useTableColumnResize({
    tableId: `table_doc_flow_${flow}`,
    defaultWidths: defaultColWidths
  });

  // Lọc dữ liệu
  const filteredDocs = useMemo(() => {
    return documents.filter(doc => {
      // Tìm kiếm từ khóa
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const match =
          (doc.code || '').toLowerCase().includes(q) ||
          (doc.contractNo || '').toLowerCase().includes(q) ||
          (doc.contractName || '').toLowerCase().includes(q) ||
          (doc.title || '').toLowerCase().includes(q) ||
          (doc.company || '').toLowerCase().includes(q) ||
          (doc.subType || '').toLowerCase().includes(q) ||
          (doc.invoiceNo || '').toLowerCase().includes(q) ||
          (doc.receiverName || '').toLowerCase().includes(q) ||
          (doc.notes || '').toLowerCase().includes(q);
        if (!match) return false;
      }

      // Lọc theo loại chứng từ
      if (filterSubType !== 'all' && doc.subType !== filterSubType) {
        return false;
      }

      // Lọc theo trạng thái quy trình
      if (filterStatus !== 'all' && doc.docStatus !== filterStatus) {
        return false;
      }

      // Lọc theo quy tắc hạn
      if (filterDueCategory !== 'all') {
        const dueInfo = calculateDocumentDueInfo(doc);
        if (filterDueCategory === 'no_due' && dueInfo.hasDueDate) return false;
        if (filterDueCategory === 'warning' && dueInfo.status !== 'warning' && dueInfo.status !== 'due_today') return false;
        if (filterDueCategory === 'overdue' && dueInfo.status !== 'overdue') return false;
        if (filterDueCategory === 'completed' && dueInfo.status !== 'completed') return false;
      }

      // Lọc theo khoảng ngày (sendDate hoặc invoiceDate)
      if (filterDateFrom || filterDateTo) {
        const d = doc.sendDate || (doc.createdAt ? doc.createdAt.split('T')[0] : '');
        if (filterDateFrom && d < filterDateFrom) return false;
        if (filterDateTo && d > filterDateTo) return false;
      }

      // Lọc theo đối tác
      if (filterPartner !== 'all') {
        if ((doc.company || '').trim() !== filterPartner) return false;
      }

      // Lọc theo có file đính kèm hay không
      if (filterHasFiles !== 'all') {
        const docHasFiles = Boolean(doc.fileUrls && doc.fileUrls.length > 0);
        if (filterHasFiles === 'has_file' && !docHasFiles) return false;
        if (filterHasFiles === 'no_file' && docHasFiles) return false;
      }

      // Lọc theo người tạo
      if (filterCreator !== 'all') {
        const creator = (doc.createdByName || doc.createdById || '').trim();
        if (creator !== filterCreator) return false;
      }

      return true;
    });
  }, [documents, searchTerm, filterSubType, filterStatus, filterDueCategory, filterDateFrom, filterDateTo, filterPartner, filterHasFiles, filterCreator]);

  // Thống kê nhanh thanh số liệu dưới toolbar
  const stats = useMemo(() => {
    let totalValue = 0;
    let totalActualRevenue = 0;
    let totalPaid = 0;
    let totalRemain = 0;
    let overdueCount = 0;
    let warningCount = 0;
    let noDueCount = 0;

    filteredDocs.forEach(d => {
      const val = d.approvedAmount ?? d.totalAmount ?? d.contractValue ?? 0;
      const paid = d.paidAmount ?? d.prepayAmount ?? 0;
      const actualRev = d.isSettled
        ? Number(d.actualRevenue ?? paid)
        : d.actualRevenue != null
        ? Number(d.actualRevenue)
        : d.acceptedAmount && d.acceptedAmount > 0
        ? Number(d.acceptedAmount)
        : paid;
      const remain = d.isSettled ? 0 : Math.max(0, val - paid);

      totalValue += val;
      totalActualRevenue += actualRev;
      totalPaid += paid;
      totalRemain += remain;

      const dueInfo = calculateDocumentDueInfo(d);
      if (!dueInfo.hasDueDate) noDueCount++;
      else if (dueInfo.status === 'overdue') overdueCount++;
      else if (dueInfo.status === 'warning' || dueInfo.status === 'due_today') warningCount++;
    });

    return { totalValue, totalActualRevenue, totalPaid, totalRemain, overdueCount, warningCount, noDueCount };
  }, [filteredDocs]);

  const subTypeOptions = isUnclassified ? [] : (flow === 'input' ? INPUT_SUBTYPES : OUTPUT_SUBTYPES);
  const statusOptions = isUnclassified ? [] : (flow === 'input' ? INPUT_STATUSES : OUTPUT_STATUSES);
  const partnerHeader = isUnclassified ? 'Đối tác / bên liên quan' : (flow === 'input' ? 'Nhà cung cấp / Đối tác' : 'Khách hàng / Chủ đầu tư');
  const totalHeader = isUnclassified ? 'Tổng giá trị' : (flow === 'input' ? 'Tổng tiền phải trả' : 'Tổng tiền phải thu');
  const paidHeader = isUnclassified ? 'Đã phát sinh' : (flow === 'input' ? 'Đã thanh toán' : 'Đã thu');
  const remainHeader = isUnclassified ? 'Chưa đối chiếu' : (flow === 'input' ? 'Còn phải trả' : 'Còn phải thu');
  const dueHeader = isUnclassified ? 'Hạn (nếu có)' : (flow === 'input' ? 'Hạn thanh toán' : 'Hạn phải thu');
  const actualHeader = isUnclassified ? 'Ngày phát sinh' : (flow === 'input' ? 'Ngày chi TT' : 'Ngày thu TT');

  const hasActiveFilter =
    searchTerm ||
    filterSubType !== 'all' ||
    filterStatus !== 'all' ||
    filterDueCategory !== 'all' ||
    filterDateFrom ||
    filterDateTo ||
    filterPartner !== 'all' ||
    filterHasFiles !== 'all' ||
    filterCreator !== 'all';

  const selectFilters = useMemo(() => {
    const filters: any[] = [];

    if (!isUnclassified) {
      filters.push({
        id: 'subType',
        label: 'Loại hồ sơ',
        value: filterSubType,
        onChange: setFilterSubType,
        options: [
          { value: 'all', label: 'Tất cả loại hồ sơ' },
          ...subTypeOptions.map(t => ({ value: t, label: t }))
        ],
        minWidth: 'min-w-[130px]',
        maxWidth: 'max-w-[180px]',
      });
    }

    if (!isUnclassified) {
      filters.push({
        id: 'status',
        label: 'Trạng thái',
        value: filterStatus,
        onChange: setFilterStatus,
        options: [
          { value: 'all', label: 'Tất cả trạng thái' },
          ...statusOptions.map(st => ({ value: st, label: st }))
        ],
        minWidth: 'min-w-[120px]',
        maxWidth: 'max-w-[160px]',
      });
    }

    filters.push({
      id: 'dueCategory',
      label: 'Thời hạn',
      value: filterDueCategory,
      onChange: setFilterDueCategory,
      options: [
        { value: 'all', label: 'Tất cả thời hạn' },
        { value: 'no_due', label: 'Chưa xác định hạn' },
        { value: 'warning', label: 'Sắp đến hạn' },
        { value: 'overdue', label: 'Quá hạn' },
        { value: 'completed', label: 'Đã hoàn thành' },
      ],
      minWidth: 'min-w-[120px]',
      maxWidth: 'max-w-[170px]',
    });

    filters.push({
      id: 'partner',
      label: 'Đối tác',
      value: filterPartner,
      onChange: setFilterPartner,
      options: partnerOptions.map(p => ({ value: p, label: p === 'all' ? 'Tất cả đối tác' : p })),
      minWidth: 'min-w-[120px]',
      maxWidth: 'max-w-[180px]',
    });

    filters.push({
      id: 'hasFiles',
      label: 'Tệp đính kèm',
      value: filterHasFiles,
      onChange: setFilterHasFiles,
      options: [
        { value: 'all', label: 'Tất cả tệp' },
        { value: 'has_file', label: 'Có tệp đính kèm' },
        { value: 'no_file', label: 'Chưa có tệp' },
      ],
      minWidth: 'min-w-[110px]',
      maxWidth: 'max-w-[150px]',
    });

    filters.push({
      id: 'creator',
      label: 'Người tạo',
      value: filterCreator,
      onChange: setFilterCreator,
      options: creatorOptions.map(c => ({ value: c, label: c === 'all' ? 'Tất cả người tạo' : c })),
      minWidth: 'min-w-[110px]',
      maxWidth: 'max-w-[160px]',
    });

    return filters;
  }, [isUnclassified, subTypeOptions, statusOptions, filterSubType, filterStatus, filterDueCategory, partnerOptions, filterPartner, filterHasFiles, creatorOptions, filterCreator]);

  useEffect(() => {
    onSummaryChange?.(stats);
  }, [stats.totalValue, stats.totalPaid, stats.totalRemain, stats.overdueCount, stats.warningCount, onSummaryChange]);

  return (
    <div className="flex flex-col h-full w-full">
      {/* Toolbar chuẩn hóa theo phong cách toàn hệ thống */}
      {(() => {
        const activeSlot = (headerSlot && document.body.contains(headerSlot))
          ? headerSlot
          : (typeof document !== 'undefined' ? document.getElementById('doc-header-toolbar') : null);
        const toolbarEl = (
          <div className={`relative flex items-center bg-white ${activeSlot ? '' : 'border-b border-slate-200'}`}>
            <div className={`${activeSlot ? '' : 'pl-3'} shrink-0`}>
              <button
                type="button"
                onClick={() => setShowFilterPopover((v) => !v)}
                className={`h-8 px-2.5 rounded-none text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  hasActiveFilter || showFilterPopover
                    ? 'bg-blue-50 text-[#002060]'
                    : 'bg-transparent text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">tune</span>
                <span>Lọc</span>
                {hasActiveFilter && <span className="w-1.5 h-1.5 rounded-full bg-[#002060]" />}
              </button>
            </div>
            <div className="flex-1 min-w-0">
              <StandardFilterToolbar
            searchQuery={searchTerm}
            onSearchChange={setSearchTerm}
            searchPlaceholder="Tìm mã, trích yếu, số HĐ, đối tác..."
            onResetColumnWidths={resetWidths}
            onResetFilters={hasActiveFilter ? () => {
              setSearchTerm('');
              setFilterSubType('all');
              setFilterStatus('all');
              setFilterDueCategory('all');
              setFilterDateFrom('');
              setFilterDateTo('');
              setFilterPartner('all');
              setFilterHasFiles('all');
              setFilterCreator('all');
            } : undefined}
          />
        </div>
      {showFilterPopover && (
        <div className="absolute left-3 top-full mt-1 z-40 w-[520px] max-w-[95vw] bg-white border border-slate-200 rounded-md p-3 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="font-bold text-slate-800">Bộ lọc hồ sơ</span>
            <button type="button" onClick={() => setShowFilterPopover(false)} className="text-slate-500 hover:text-slate-600 cursor-pointer">
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {selectFilters.map((f) => (
              <div key={f.id}>
                <label className="block font-semibold text-slate-600 mb-1">{f.label}</label>
                <CustomSelect
                  value={f.value}
                  onChange={(e) => f.onChange(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-300 rounded bg-white text-slate-700"
                >
                  {f.options.map((opt: any) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </CustomSelect>
              </div>
            ))}
            <div className="col-span-2">
              <label className="block font-semibold text-slate-600 mb-1">Khoảng ngày</label>
              <div className="flex items-center gap-1.5 border border-slate-300 rounded px-2 h-8 bg-white">
                <span className="text-slate-500 text-[11px]">Từ</span>
                <input
                  type="date"
                  value={filterDateFrom}
                  onChange={(e) => setFilterDateFrom(e.target.value)}
                  className="bg-transparent border-none outline-none text-xs flex-1 text-slate-700 cursor-pointer"
                />
                <span className="text-slate-300">|</span>
                <span className="text-slate-500 text-[11px]">Đến</span>
                <input
                  type="date"
                  value={filterDateTo}
                  onChange={(e) => setFilterDateTo(e.target.value)}
                  className="bg-transparent border-none outline-none text-xs flex-1 text-slate-700 cursor-pointer"
                />
              </div>
            </div>
          </div>
        </div>
      )}
          </div>
        );
        return activeSlot ? createPortal(toolbarEl, activeSlot) : toolbarEl;
      })()}

      {/* 2. Bảng dữ liệu có thanh cuộn ngang có tay kéo và kéo giãn độ rộng cột */}
      <div className="bg-white flex-1 overflow-hidden flex flex-col">
        {/* MOBILE FINANCIAL SUMMARY STRIP */}
        <div className="md:hidden grid grid-cols-3 w-full bg-slate-50 border-b border-slate-200 divide-x divide-slate-200 text-xs py-2 px-3 shrink-0 select-none">
          <div className="text-center">
            <div className="text-[10px] font-semibold text-slate-500">Tổng Sau VAT</div>
            <div className="text-xs font-extrabold tabular-nums text-slate-900 mt-0.5">{formatCurrency(stats.totalValue)}</div>
          </div>
          <div className="text-center">
            <div className="text-[10px] font-semibold text-slate-500">{flow === 'input' ? 'Đã thanh toán' : (flow === 'output' ? 'Đã thu' : 'Đã TT')}</div>
            <div className="text-xs font-extrabold tabular-nums text-emerald-700 mt-0.5">{formatCurrency(stats.totalPaid)}</div>
          </div>
          <div className="text-center">
            <div className="text-[10px] font-semibold text-slate-500">{flow === 'input' ? 'Còn phải trả' : (flow === 'output' ? 'Còn phải thu' : 'Còn lại')}</div>
            <div className="text-xs font-extrabold tabular-nums text-[#002060] mt-0.5">{formatCurrency(stats.totalRemain)}</div>
          </div>
        </div>

        {/* MOBILE DOCUMENT ROW CARDS (Flush Zero-Margin Redesign with Full Actions) */}
        <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))] custom-scrollbar">
          {filteredDocs.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-500 bg-white">
              <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
                folder_open
              </span>
              <span className="text-xs font-medium">Chưa có hồ sơ nào phù hợp với điều kiện lọc.</span>
            </div>
          ) : (
            filteredDocs.map((doc) => {
              const val = doc.approvedAmount ?? doc.totalAmount ?? doc.contractValue ?? 0;
              const paid = doc.paidAmount ?? doc.prepayAmount ?? 0;
              const actualRev = doc.isSettled
                ? Number(doc.actualRevenue ?? paid)
                : doc.actualRevenue != null
                ? Number(doc.actualRevenue)
                : doc.acceptedAmount && doc.acceptedAmount > 0
                ? Number(doc.acceptedAmount)
                : paid;
              const remain = doc.isSettled ? 0 : Math.max(0, val - paid);
              const dueInfo = calculateDocumentDueInfo(doc);

              return (
                <div
                  key={doc.id}
                  onClick={() => onViewDetail ? onViewDetail(doc) : onEdit(doc)}
                  className={`w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative ${
                    isDocHighlighted(doc) ? 'bg-amber-50/70 border-l-4 border-l-amber-500' : ''
                  }`}
                >
                  {/* Row 1: Name + Status Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-1.5 min-w-0 flex-1">
                      <span className="material-symbols-outlined text-base text-[#002060] shrink-0 mt-0.5">description</span>
                      <h4 className="text-[13.5px] font-bold text-slate-900 leading-snug line-clamp-2">
                        {doc.contractName || doc.title || 'Hồ sơ chứng từ'}
                      </h4>
                    </div>
                    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                      dueInfo.status === 'completed'
                        ? 'text-emerald-700'
                        : dueInfo.status === 'overdue'
                          ? 'text-rose-700'
                          : 'text-amber-700'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${
                        dueInfo.status === 'completed'
                          ? 'bg-emerald-600'
                          : dueInfo.status === 'overdue'
                            ? 'bg-rose-600'
                            : 'bg-amber-500'
                      }`} />
                      {doc.docStatus || dueInfo.text || 'Đang xử lý'}
                    </span>
                  </div>

                  {/* Row 2: Metadata (Code, Partner, Project) */}
                  <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-600">
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">tag</span>
                      <span>Mã: <b className="text-[#002060] font-mono font-bold">{doc.contractNo || doc.code || '—'}</b></span>
                    </span>

                    {doc.company && (
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">business</span>
                        <span className="truncate max-w-[150px]">{doc.company}</span>
                      </span>
                    )}

                    <span className="inline-flex items-center gap-1 min-w-0">
                      <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">folder</span>
                      <span className="truncate">{String(doc.subType || doc.projectCode || 'Dự án').replace(/^\|+\s*/, '').trim() || 'Dự án'}</span>
                    </span>
                  </div>

                  {/* Row 3: Amount & Due Date */}
                  <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 mt-2 pt-1.5 border-t border-slate-100 text-xs font-medium tabular-nums">
                    <span>{flow === 'output' ? 'DT Dự toán' : 'Tổng'}: <b className="text-slate-900 font-bold">{formatCurrency(val)}</b></span>
                    {flow !== 'input' && doc.flowType !== 'input' && (
                      <>
                        <span>•</span>
                        <span>DT Thực tế: <b className="text-blue-700 font-bold">{formatCurrency(actualRev)}</b></span>
                      </>
                    )}
                    <span>•</span>
                    <span>{flow === 'output' ? 'Đã thu' : 'Đã TT'}: <b className="text-emerald-700 font-bold">{formatCurrency(paid)}</b></span>
                    <span>•</span>
                    <span>Còn lại: <b className="text-[#002060] font-extrabold">{formatCurrency(remain)}</b></span>
                    {doc.isSettled && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                        Đã chốt HĐ
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 shrink-0 ml-auto text-[10.5px] text-slate-500">
                      <span className="material-symbols-outlined text-[13px] text-slate-500">calendar_today</span>
                      <span>{formatDateDisplay(doc.dueDate || doc.expectedDate || doc.sendDate)}</span>
                    </span>
                  </div>

                  {/* Row 4: Full Action Buttons (Phân loại, Chi tiết, Sửa, Xóa) */}
                  <div className="flex items-center flex-wrap gap-2 mt-2.5" onClick={(e) => e.stopPropagation()}>
                    {isUnclassified && onClassify && (
                      <>
                        <button
                          type="button"
                          onClick={() => onClassify(doc, 'input')}
                          className="h-8 px-2.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 font-bold text-xs inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">login</span>
                          <span>Đầu vào</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onClassify(doc, 'output')}
                          className="h-8 px-2.5 rounded-md bg-blue-50 border border-blue-200 text-[#002060] font-bold text-xs inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">logout</span>
                          <span>Đầu ra</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => onViewDetail ? onViewDetail(doc) : onEdit(doc)}
                      className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                    >
                      <span className="material-symbols-outlined text-sm">visibility</span>
                      <span>Chi tiết</span>
                    </button>

                    {isAllowedToManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => onEdit(doc)}
                          className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">edit</span>
                          <span>Sửa</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onDelete(doc)}
                          className="h-8 px-2.5 rounded-md border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">delete</span>
                          <span>Xóa</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* DESKTOP DOCUMENT TABLE */}
        <div className="hidden md:block overflow-x-auto table-scrollbar custom-scrollbar w-full flex-1">
          {appViewMode === 'kanban' ? (
            <div className="p-3 grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50/70 min-h-[400px]">
              {[
                { key: 'draft', title: 'Chưa trình / Chưa ký', match: (d: DocumentTrack) => !d.status || String(d.status).toLowerCase().includes('chưa') || String(d.status).toLowerCase().includes('mới') },
                { key: 'pending', title: 'Đang trình / Chờ duyệt', match: (d: DocumentTrack) => String(d.status || '').toLowerCase().includes('chờ') || String(d.status || '').toLowerCase().includes('đang') },
                { key: 'done', title: 'Đã ký / Hoàn tất', match: (d: DocumentTrack) => String(d.status || '').toLowerCase().includes('đã') || String(d.status || '').toLowerCase().includes('hoàn') },
              ].map(col => {
                const colDocs = filteredDocs.filter(col.match);
                return (
                  <div key={col.key} className="bg-white rounded-none border border-slate-200 flex flex-col max-h-[70vh]">
                    <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between bg-slate-50 rounded-t-lg">
                      <span className="text-xs font-bold text-slate-700">{col.title}</span>
                      <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">{colDocs.length}</span>
                    </div>
                    <div className="p-2 space-y-2 overflow-y-auto flex-1">
                      {colDocs.map(doc => (
                        <div key={doc.id} onClick={() => onViewDetail?.(doc)} className="p-2.5 rounded border border-slate-200 hover:border-primary bg-white cursor-pointer transition-colors">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-[10px] font-bold text-slate-500 font-sans tabular-nums">{doc.docNumber || doc.docCode || '—'}</span>
                            <span className="text-[10px] font-bold text-slate-700 font-sans tabular-nums">{formatCurrency(doc.totalValue || 0)}</span>
                          </div>
                          <div className="text-xs font-semibold text-slate-800 line-clamp-2 mb-1">{doc.docName || 'Chưa có tên'}</div>
                          <div className="text-[10px] text-slate-500 truncate">{doc.partnerName || 'Chưa có đối tác'}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (appViewMode === 'grid' || appViewMode === 'compact_grid') ? (
            <div className={`p-3 grid gap-3 ${appViewMode === 'compact_grid' ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
              {filteredDocs.map(doc => (
                <div key={doc.id} onClick={() => onViewDetail?.(doc)} className="p-3 rounded-none border border-slate-200 bg-white hover:border-primary cursor-pointer transition-colors">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] font-bold text-slate-500 font-sans tabular-nums">{doc.docNumber || doc.docCode || '—'}</span>
                    <span className="text-[11px] font-bold text-primary font-sans tabular-nums">{formatCurrency(doc.totalValue || 0)}</span>
                  </div>
                  <div className="text-xs font-bold text-slate-800 line-clamp-2 mb-2">{doc.docName || 'Chưa có tên'}</div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="truncate">{doc.partnerName || '—'}</span>
                    <span className="shrink-0 font-semibold">{doc.status || 'Chưa trình'}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
          <table className="w-full text-xs text-left border-collapse min-w-[1680px]">
            <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 uppercase text-[11px] whitespace-nowrap sticky top-0 z-20 shadow-2xs">
              <tr>
                <th style={{ width: colWidths.col_stt }} className="p-2.5 text-center relative">
                  STT
                  <ColumnResizeHandle colKey="col_stt" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_audit }} className="p-2.5 text-center relative">
                  Người tạo
                  <ColumnResizeHandle colKey="col_audit" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_code }} className="p-2.5 relative">
                  Mã hồ sơ
                  <ColumnResizeHandle colKey="col_code" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_type }} className="p-2.5 relative">
                  Loại chứng từ
                  <ColumnResizeHandle colKey="col_type" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_name }} className="p-2.5 relative">
                  Trích yếu / Nội dung
                  <ColumnResizeHandle colKey="col_name" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_partner }} className="p-2.5 relative">
                  {partnerHeader}
                  <ColumnResizeHandle colKey="col_partner" onResizeStart={startResize} />
                </th>
                {!isLockedProject && (
                  <th style={{ width: colWidths.col_project }} className="p-2.5 relative">
                    Dự án
                    <ColumnResizeHandle colKey="col_project" onResizeStart={startResize} />
                  </th>
                )}
                <th style={{ width: colWidths.col_invoice_no }} className="p-2.5 relative">
                  Số HĐ / Chứng từ
                  <ColumnResizeHandle colKey="col_invoice_no" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_pre_tax }} className="p-2.5 text-right relative">
                  Trước VAT
                  <ColumnResizeHandle colKey="col_pre_tax" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_vat }} className="p-2.5 text-right relative">
                  VAT
                  <ColumnResizeHandle colKey="col_vat" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_total }} className="p-2.5 text-right relative">
                  {flow === 'output' ? 'DT Dự toán (Sau VAT)' : `${totalHeader} (Sau VAT)`}
                  <ColumnResizeHandle colKey="col_total" onResizeStart={startResize} />
                </th>
                {flow !== 'input' && (
                  <th className="p-2.5 text-right whitespace-nowrap">
                    DT Thực tế
                  </th>
                )}
                <th style={{ width: colWidths.col_paid }} className="p-2.5 text-right relative">
                  {paidHeader}
                  <ColumnResizeHandle colKey="col_paid" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_remaining }} className="p-2.5 text-right relative">
                  {remainHeader}
                  <ColumnResizeHandle colKey="col_remaining" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_send_date }} className="p-2.5 text-center relative">
                  Ngày lập
                  <ColumnResizeHandle colKey="col_send_date" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_due_date }} className="p-2.5 text-center relative">
                  {dueHeader}
                  <ColumnResizeHandle colKey="col_due_date" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_actual_date }} className="p-2.5 text-center relative">
                  {actualHeader}
                  <ColumnResizeHandle colKey="col_actual_date" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_status }} className="p-2.5 text-center relative">
                  Trạng thái
                  <ColumnResizeHandle colKey="col_status" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_actions }} className="p-2.5 text-center">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={18} className="py-12 text-center text-slate-500">
                    <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
                      folder_open
                    </span>
                    <span className="font-medium">Chưa có hồ sơ nào phù hợp với điều kiện tìm kiếm.</span>
                  </td>
                </tr>
              ) : (
                filteredDocs.map((doc, idx) => {
                  const val = doc.approvedAmount ?? doc.totalAmount ?? doc.contractValue ?? 0;
                  const vatRate = doc.vatRate ?? 10;
                  const beforeTax = doc.beforeTaxAmount ?? (val > 0 ? Math.round(val / (1 + vatRate / 100)) : 0);
                  const vatAmount = doc.vatAmount ?? Math.max(0, val - beforeTax);
                  const paid = doc.paidAmount ?? doc.prepayAmount ?? 0;
                  const actualRev = doc.isSettled
                    ? Number(doc.actualRevenue ?? paid)
                    : doc.actualRevenue != null
                    ? Number(doc.actualRevenue)
                    : doc.acceptedAmount && doc.acceptedAmount > 0
                    ? Number(doc.acceptedAmount)
                    : paid;
                  const remain = doc.isSettled ? 0 : Math.max(0, val - paid);
                  const dueInfo = calculateDocumentDueInfo(doc);
                  const openMenuUpward = filteredDocs.length >= 5 && idx >= filteredDocs.length - 2;

                  return (
                    <tr
                      key={doc.id}
                      className={`transition-colors ${
                        isDocHighlighted(doc)
                          ? 'bg-amber-50/80 ring-1 ring-inset ring-amber-300 hover:bg-amber-100/70'
                          : 'hover:bg-blue-50/40'
                      }`}
                    >
                      {/* # STT */}
                      <td className="p-2.5 text-center text-slate-500 font-sans tabular-nums">
                        {idx + 1}
                      </td>

                      {/* Người tạo / Audit */}
                      <td className="p-2.5 text-center">
                        <AuditInfoCell
                          updatedBy={doc.updatedBy || doc.createdByName}
                          updatedAt={doc.updatedAt || doc.createdAt}
                          projectCode={doc.projectCode}
                          itemTitle={doc.contractName}
                        />
                      </td>

                      {/* Mã hồ sơ */}
                      <td className="p-2.5 font-sans tabular-nums font-bold text-slate-800">
                        {doc.contractNo || '-'}
                      </td>

                      {/* Loại chứng từ */}
                      <td className="p-2.5">
                        {doc.subType ? (
                          <span className="whitespace-nowrap text-xs text-slate-700 font-medium">
                            {doc.subType}
                          </span>
                        ) : isUnclassified ? (
                          <span className="whitespace-nowrap text-xs text-slate-500 italic">
                            Chưa xác định
                          </span>
                        ) : (
                          <span className="whitespace-nowrap text-xs text-slate-700 font-medium">
                            {flow === 'input' ? 'Hóa đơn NCC' : 'Hợp đồng CĐT'}
                          </span>
                        )}
                      </td>

                      {/* Trích yếu / Nội dung */}
                      <td className="p-2.5 font-semibold text-slate-900 max-w-[260px] truncate" title={doc.contractName}>
                        {doc.contractName}
                        {doc.notes && (
                          <div className="text-[10px] text-slate-500 font-normal truncate" title={doc.notes}>
                            {doc.notes}
                          </div>
                        )}
                      </td>

                      {/* Đối tác */}
                      <td className="p-2.5 font-medium text-slate-700 max-w-[220px] truncate" title={doc.company}>
                        {doc.company || '-'}
                        {doc.receiverName && (
                          <div className="text-[10px] text-slate-500">LH: {doc.receiverName}</div>
                        )}
                      </td>

                      {/* Dự án nếu ở cấp toàn công ty */}
                      {!isLockedProject && (
                        <td className="p-2.5 text-slate-600 font-medium">
                          {doc.projectCode === 'COMPANY' ? '🏢 Công ty' : ((useRealtimeStore.getState().projects || []).find((p: any) => p.code === doc.projectCode || p.id === doc.projectCode)?.name || doc.projectCode || '-')}
                        </td>
                      )}

                      {/* Số HĐ / Chứng từ */}
                      <td className="p-2.5 font-sans tabular-nums text-slate-700">
                        {doc.invoiceNo || '-'}
                      </td>

                      {/* Trước VAT */}
                      <td className="p-2.5 text-right font-sans tabular-nums whitespace-nowrap text-slate-700">
                        {formatCurrency(beforeTax)}
                      </td>

                      {/* Thuế & Tiền VAT */}
                      <td className="p-2.5 text-right font-sans tabular-nums whitespace-nowrap text-slate-600 text-[11px]">
                        <div>{formatCurrency(vatAmount)}</div>
                        <div className="text-[10px] text-slate-500">({vatRate}%)</div>
                      </td>

                      {/* Tổng tiền sau VAT / DT Dự toán */}
                      <td className="p-2.5 text-right font-sans tabular-nums whitespace-nowrap font-bold text-slate-900">
                        {formatCurrency(val)}
                      </td>

                      {/* DT Thực tế */}
                      {flow !== 'input' && (
                        <td className="p-2.5 text-right font-sans tabular-nums whitespace-nowrap font-bold text-blue-700">
                          {doc.flowType === 'input' ? '-' : formatCurrency(actualRev)}
                        </td>
                      )}

                      {/* Đã thanh toán / Đã thu */}
                      <td className="p-2.5 text-right font-sans tabular-nums whitespace-nowrap font-semibold">
                        <div className="text-emerald-700 font-bold">
                          {formatCurrency(paid)}
                        </div>
                        {doc.signatureStatus === 'CHO_KY_XAC_NHAN' && (
                          <div className="text-[10px] text-amber-700 font-sans font-medium flex items-center justify-end gap-1 mt-0.5">
                            <span className="material-symbols-outlined text-[13px] text-amber-600">hourglass_top</span>
                            <span>Chờ ký</span>
                          </div>
                        )}
                        {doc.signatureStatus === 'DA_KY' && paid > 0 && (
                          <div className="text-[10px] text-emerald-600 font-sans font-semibold flex items-center justify-end gap-0.5 mt-0.5">
                            <span>✓ Đã ký nhận</span>
                          </div>
                        )}
                      </td>

                      {/* Còn phải trả / Còn phải thu */}
                      <td className={`p-2.5 text-right font-sans tabular-nums whitespace-nowrap font-bold ${remain > 0 ? 'text-amber-800' : 'text-slate-500'}`}>
                        <div>{formatCurrency(remain)}</div>
                        {doc.isSettled && (
                          <span className="inline-flex items-center justify-end gap-1 mt-0.5 text-[10.5px] font-semibold text-emerald-700 whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                            Đã chốt HĐ
                          </span>
                        )}
                      </td>

                      {/* Ngày lập */}
                      <td className="p-2.5 text-center font-sans tabular-nums text-slate-600">
                        {formatDateDisplay(doc.sendDate)}
                      </td>

                      {/* Hạn thanh toán theo quy tắc chuẩn: Nếu không có hạn -> hiện 'Chưa xác định hạn' */}
                      <td className="p-2.5 text-center">
                        {dueInfo.hasDueDate ? (
                          <div className="flex flex-col items-center">
                            <span className="font-sans tabular-nums text-[11px] text-slate-800 whitespace-nowrap">
                              {formatDateDisplay(doc.dueDate)}
                            </span>
                            <span className={`whitespace-nowrap text-[11px] font-semibold ${
                              dueInfo.status === 'overdue'
                                ? 'text-rose-700'
                                : dueInfo.status === 'due_today' || dueInfo.status === 'warning'
                                  ? 'text-amber-700'
                                  : dueInfo.status === 'completed'
                                    ? 'text-emerald-700'
                                    : 'text-slate-600 font-medium'
                            }`}>
                              {dueInfo.text}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>

                      {/* Ngày thực tế */}
                      <td className="p-2.5 text-center font-sans tabular-nums text-slate-600">
                        {formatDateDisplay(doc.actualPaymentDate)}
                      </td>

                      {/* Trạng thái */}
                      <td className="p-2.5 text-center">
                        {(() => {
                          const st = doc.docStatus || 'Nháp';
                          const stLow = st.toLowerCase();
                          const isDoneSt = stLow.includes('đã ký') || stLow.includes('hoàn thành') || stLow.includes('hoàn tất') || stLow.includes('đã thanh toán') || stLow.includes('đã thu');
                          const isWarnSt = stLow.includes('quá hạn') || stLow.includes('hủy');
                          const isWaitSt = stLow.includes('chưa ký') || stLow.includes('chờ') || stLow.includes('đang');
                          const textCls = isDoneSt
                            ? 'text-emerald-700'
                            : isWarnSt
                              ? 'text-rose-700'
                              : isWaitSt
                                ? 'text-amber-700'
                                : 'text-slate-600';
                          const dotCls = isDoneSt
                            ? 'bg-emerald-600'
                            : isWarnSt
                              ? 'bg-rose-600'
                              : isWaitSt
                                ? 'bg-amber-500'
                                : 'bg-slate-400';
                          return (
                            <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold ${textCls}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
                              {st}
                            </span>
                          );
                        })()}
                      </td>

                      {/* Thao tác */}
                      <td className="p-2.5 text-center">
                        <div className="relative inline-block">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenActionMenuDocId(openActionMenuDocId === doc.id ? null : doc.id);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:border-slate-300 rounded text-[11px] font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                          >
                            <span>Thao tác</span>
                            <span className="material-symbols-outlined text-[14px] text-slate-500">expand_more</span>
                          </button>
                          {openActionMenuDocId === doc.id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`absolute right-0 ${openMenuUpward ? 'bottom-full mb-1' : 'top-full mt-1'} z-50 w-44 bg-white rounded border border-slate-200 py-1 text-left`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuDocId(null);
                                  if (onViewDetail) onViewDetail(doc);
                                  else onEdit(doc);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[15px] text-blue-600">visibility</span>
                                <span>Xem chi tiết</span>
                              </button>
                              {isUnclassified && isAllowedToManage && onClassify && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionMenuDocId(null);
                                      onClassify(doc, 'input');
                                    }}
                                    className="w-full px-3 py-1.5 text-xs text-rose-700 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                                  >
                                    <span className="material-symbols-outlined text-[15px]">south_west</span>
                                    <span>Chuyển sang Đầu vào</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionMenuDocId(null);
                                      onClassify(doc, 'output');
                                    }}
                                    className="w-full px-3 py-1.5 text-xs text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
                                  >
                                    <span className="material-symbols-outlined text-[15px]">north_east</span>
                                    <span>Chuyển sang Đầu ra</span>
                                  </button>
                                </>
                              )}
                              {isAllowedToManage && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionMenuDocId(null);
                                    onEdit(doc);
                                  }}
                                  className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px] text-slate-600">edit</span>
                                  <span>Chỉnh sửa hồ sơ</span>
                                </button>
                              )}
                              {isAllowedToManage && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionMenuDocId(null);
                                    onDelete(doc);
                                  }}
                                  className="w-full px-3 py-1.5 text-xs text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">delete</span>
                                  <span>Xóa hồ sơ</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          )}
        </div>
      </div>

      <Modal
        isOpen={!!filePreviewDoc}
        onClose={() => setFilePreviewDoc(null)}
        title={`Tệp đính kèm${filePreviewDoc?.contractNo ? ` · ${filePreviewDoc.contractNo}` : ''}`}
        size="full"
        defaultMaximized={true}
        icon="attach_file"
      >
        <div className="flex flex-col flex-1 min-h-0 gap-3">
          {(filePreviewDoc?.fileUrls?.length || 0) > 1 && (
            <div className="flex flex-wrap gap-2 shrink-0 border-b border-slate-200 pb-3">
              {filePreviewDoc?.fileUrls?.map((url, index) => (
                <button
                  key={`${url}-${index}`}
                  type="button"
                  onClick={() => setActiveFileIndex(index)}
                  className={`px-3 py-1.5 text-xs font-semibold border rounded-md transition-colors cursor-pointer ${
                    activeFileIndex === index
                      ? 'bg-primary text-white border-primary'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Tệp {index + 1}
                </button>
              ))}
            </div>
          )}
          {filePreviewDoc?.fileUrls?.[activeFileIndex] && (
            <div className="flex-1 min-h-0">
              <FileViewerItem
                url={filePreviewDoc.fileUrls[activeFileIndex]}
                index={activeFileIndex}
              />
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
