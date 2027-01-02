import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Layers, GitMerge, X } from 'lucide-react';
import { DocumentTrack } from '@/types';
import { useRealtimeStore, getDocumentChildren, getDocumentRollup } from '../../services/realtimeStore';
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
import { RowActionMenu } from '@/components/common/RowActionMenu';
import { useUIStore } from '@/services/uiStore';

interface DocumentFlowTableProps {
  flow: DocumentFlow;
  documents: DocumentTrack[];
  highlightTerm?: string;
  isLockedProject?: boolean;
  onEdit: (doc: DocumentTrack) => void;
  onDelete: (doc: DocumentTrack) => void;
  onViewDetail?: (doc: DocumentTrack) => void;
  onAddBatch?: (parentDoc: DocumentTrack) => void;
  onDetachBatch?: (batchDoc: DocumentTrack) => Promise<void> | void;
  onMergeIntoParent?: (sourceDocs: DocumentTrack[], targetParent: DocumentTrack) => Promise<void> | void;
  triggerToast?: (msg: string, type?: 'success' | 'info' | 'warning') => void;
  onOpenNew: () => void;
  onExportExcel: () => void;
  isAllowedToManage: boolean;
  onClassify?: (doc: DocumentTrack, targetFlow: 'input' | 'output') => void;
  onSummaryChange?: (summary: { totalValue: number; totalPaid: number; totalRemain: number; overdueCount: number; warningCount: number }) => void;
}

const stripBatchPrefixes = (name: string): string => {
  return (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/^(dntt|de nghi thanh toan|tam ung|nghiem thu|thanh toan|quyet toan|dot\s*\d+)\s*[-:–]?\s*/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

export const DocumentFlowTable: React.FC<DocumentFlowTableProps> = ({
  flow,
  documents,
  highlightTerm = '',
  isLockedProject = false,
  onEdit,
  onDelete,
  onViewDetail,
  onAddBatch,
  onDetachBatch,
  onMergeIntoParent,
  triggerToast,
  onOpenNew,
  onExportExcel,
  isAllowedToManage,
  onClassify,
  onSummaryChange
}) => {
  const isUnclassified = flow === 'unclassified';
  const appViewMode = useUIStore(s => s.appViewMode);
  const [expandedParentIds, setExpandedParentIds] = useState<Record<string, boolean>>({});
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [mergeModalSources, setMergeModalSources] = useState<DocumentTrack[] | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [isMerging, setIsMerging] = useState(false);
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Record<string, boolean>>({});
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
    col_code: 105,
    col_type: 120,
    col_name: 210,
    col_partner: 170,
    col_project: 130,
    col_invoice_no: 105,
    col_pre_tax: 108,
    col_vat: 95,
    col_total: 112,
    col_paid: 112,
    col_remaining: 112,
    col_send_date: 90,
    col_due_date: 105,
    col_actual_date: 92,
    col_status: 105,
    col_files: 54,
    col_audit: 110,
    col_actions: 48
  }), []);

  const { widths: colWidths, startResize, resetWidths } = useTableColumnResize({
    tableId: `table_doc_flow_${flow}_v2`,
    defaultWidths: defaultColWidths
  });

  const docIdSet = useMemo(() => new Set(documents.map(d => d.id)), [documents]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, DocumentTrack[]>();
    documents.forEach(d => {
      if (d.parentId && docIdSet.has(d.parentId)) {
        const list = map.get(d.parentId) || [];
        list.push(d);
        map.set(d.parentId, list);
      }
    });
    map.forEach((list, k) => {
      map.set(k, getDocumentChildren(list, k));
    });
    return map;
  }, [documents, docIdSet]);

  const topLevelDocs = useMemo(
    () => documents.filter(d => !d.parentId || !docIdSet.has(d.parentId)),
    [documents, docIdSet]
  );

  const docMatchesFilters = useMemo(() => {
    return (doc: DocumentTrack) => {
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

      if (filterSubType !== 'all' && doc.subType !== filterSubType) {
        return false;
      }

      if (filterStatus !== 'all' && doc.docStatus !== filterStatus) {
        return false;
      }

      if (filterDueCategory !== 'all') {
        const dueInfo = calculateDocumentDueInfo(doc);
        if (filterDueCategory === 'no_due' && dueInfo.hasDueDate) return false;
        if (filterDueCategory === 'warning' && dueInfo.status !== 'warning' && dueInfo.status !== 'due_today') return false;
        if (filterDueCategory === 'overdue' && dueInfo.status !== 'overdue') return false;
        if (filterDueCategory === 'completed' && dueInfo.status !== 'completed') return false;
      }

      if (filterDateFrom || filterDateTo) {
        const d = doc.sendDate || (doc.createdAt ? doc.createdAt.split('T')[0] : '');
        if (filterDateFrom && d < filterDateFrom) return false;
        if (filterDateTo && d > filterDateTo) return false;
      }

      if (filterPartner !== 'all') {
        if ((doc.company || '').trim() !== filterPartner) return false;
      }

      if (filterHasFiles !== 'all') {
        const docHasFiles = Boolean(doc.fileUrls && doc.fileUrls.length > 0);
        if (filterHasFiles === 'has_file' && !docHasFiles) return false;
        if (filterHasFiles === 'no_file' && docHasFiles) return false;
      }

      if (filterCreator !== 'all') {
        const creator = (doc.createdByName || doc.createdById || '').trim();
        if (creator !== filterCreator) return false;
      }

      return true;
    };
  }, [searchTerm, filterSubType, filterStatus, filterDueCategory, filterDateFrom, filterDateTo, filterPartner, filterHasFiles, filterCreator]);

  // Lọc dữ liệu theo hồ sơ chính (hiện hồ sơ chính nếu chính nó hoặc bất kỳ đợt con nào khớp)
  const filteredDocs = useMemo(() => {
    return topLevelDocs.filter(parent => {
      if (docMatchesFilters(parent)) return true;
      const children = childrenByParent.get(parent.id) || [];
      return children.some(c => docMatchesFilters(c));
    });
  }, [topLevelDocs, childrenByParent, docMatchesFilters]);

  const hasSearchOrSubFilter = Boolean(
    searchTerm.trim() ||
    filterSubType !== 'all' ||
    filterStatus !== 'all' ||
    filterDueCategory !== 'all' ||
    filterDateFrom ||
    filterDateTo ||
    filterPartner !== 'all' ||
    filterHasFiles !== 'all' ||
    filterCreator !== 'all'
  );

  // Thống kê nhanh thanh số liệu dưới toolbar (cộng dồn từ hồ sơ chính, không cộng trùng đợt con)
  const stats = useMemo(() => {
    let totalValue = 0;
    let totalActualRevenue = 0;
    let totalPaid = 0;
    let totalRemain = 0;
    let overdueCount = 0;
    let warningCount = 0;
    let noDueCount = 0;

    filteredDocs.forEach(d => {
      const rollup = getDocumentRollup(d, documents);
      const val = rollup.contractAmount;
      const paid = rollup.paid;
      const actualRev = rollup.actualRevenue;
      const remain = rollup.remaining;

      totalValue += val;
      totalActualRevenue += actualRev;
      totalPaid += paid;
      totalRemain += remain;

      const dueDoc = rollup.effectiveDueDate ? { ...d, dueDate: rollup.effectiveDueDate } : d;
      const dueInfo = calculateDocumentDueInfo(dueDoc);
      if (!dueInfo.hasDueDate) noDueCount++;
      else if (dueInfo.status === 'overdue') overdueCount++;
      else if (dueInfo.status === 'warning' || dueInfo.status === 'due_today') warningCount++;
    });

    return { totalValue, totalActualRevenue, totalPaid, totalRemain, overdueCount, warningCount, noDueCount };
  }, [filteredDocs, documents]);

  // Gợi ý gộp thông minh: hồ sơ độc lập có tên kiểu "DNTT ..." cùng dự án & đối tác với một hồ sơ chính khác
  const smartMergeSuggestions = useMemo(() => {
    if (!isAllowedToManage || !onMergeIntoParent) return [];
    const results: Array<{ source: DocumentTrack; target: DocumentTrack }> = [];
    const usedSourceIds = new Set<string>();

    topLevelDocs.forEach(src => {
      if ((childrenByParent.get(src.id) || []).length > 0) return;
      const rawName = (src.contractName || '').trim();
      const stripped = stripBatchPrefixes(rawName);
      if (!stripped || stripped.length < 4 || stripped === stripBatchPrefixes(`x ${rawName}`).slice(2)) {
        // Chỉ gợi ý nếu thực sự có tiền tố đợt/DNTT hoặc tên ngắn hơn hồ sơ chính cùng cụm
      }
      const hasPrefix = /^(dntt|đntt|đề nghị thanh toán|tạm ứng|nghiệm thu|thanh toán|quyết toán|đợt\s*\d+)/i.test(rawName);
      if (!hasPrefix) return;

      const srcProj = (src.projectCode || 'COMPANY').trim().toUpperCase();
      const srcPartner = (src.company || '').trim().toLowerCase();

      const candidate = topLevelDocs.find(tgt => {
        if (tgt.id === src.id || usedSourceIds.has(tgt.id)) return false;
        if ((tgt.projectCode || 'COMPANY').trim().toUpperCase() !== srcProj) return false;
        const tgtPartner = (tgt.company || '').trim().toLowerCase();
        if (srcPartner && tgtPartner && srcPartner !== tgtPartner) return false;
        const tgtNorm = stripBatchPrefixes(tgt.contractName || '');
        if (!tgtNorm) return false;
        return tgtNorm === stripped || tgtNorm.includes(stripped) || stripped.includes(tgtNorm);
      });

      if (candidate && !dismissedSuggestions[`${src.id}->${candidate.id}`]) {
        usedSourceIds.add(src.id);
        results.push({ source: src, target: candidate });
      }
    });
    return results;
  }, [topLevelDocs, childrenByParent, isAllowedToManage, onMergeIntoParent, dismissedSuggestions]);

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
                className={`h-8 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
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
                  variant="toolbar"
                  value={f.value}
                  onChange={(e) => f.onChange(e.target.value)}
                  className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                >
                  {f.options.map((opt: any) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </CustomSelect>
              </div>
            ))}
            <div className="col-span-2">
              <label className="block font-semibold text-slate-600 mb-1">Khoảng ngày</label>
              <div className="flex items-center gap-1.5 border border-transparent rounded-md px-2.5 h-8 bg-slate-50 overflow-hidden">
                <span className="text-slate-500 text-[11px] shrink-0">Từ</span>
                <input
                  type="date"
                  value={filterDateFrom}
                  onChange={(e) => setFilterDateFrom(e.target.value)}
                  className="bg-transparent border-none outline-none text-xs flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
                />
                <span className="text-slate-300 shrink-0">|</span>
                <span className="text-slate-500 text-[11px] shrink-0">Đến</span>
                <input
                  type="date"
                  value={filterDateTo}
                  onChange={(e) => setFilterDateTo(e.target.value)}
                  className="bg-transparent border-none outline-none text-xs flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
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
            <div className="text-[11px] font-semibold text-slate-500">Tổng Sau VAT</div>
            <div className="text-xs font-extrabold tabular-nums text-slate-900 mt-0.5">{formatCurrency(stats.totalValue)}</div>
          </div>
          <div className="text-center">
            <div className="text-[11px] font-semibold text-slate-500">{flow === 'input' ? 'Đã thanh toán' : (flow === 'output' ? 'Đã thu' : 'Đã TT')}</div>
            <div className="text-xs font-extrabold tabular-nums text-emerald-700 mt-0.5">{formatCurrency(stats.totalPaid)}</div>
          </div>
          <div className="text-center">
            <div className="text-[11px] font-semibold text-slate-500">{flow === 'input' ? 'Còn phải trả' : (flow === 'output' ? 'Còn phải thu' : 'Còn lại')}</div>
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
              const children = childrenByParent.get(doc.id) || [];
              const hasChildren = children.length > 0;
              const rollup = getDocumentRollup(doc, documents);
              const val = rollup.contractAmount;
              const paid = rollup.paid;
              const actualRev = rollup.actualRevenue;
              const remain = rollup.remaining;
              const dueDoc = rollup.effectiveDueDate ? { ...doc, dueDate: rollup.effectiveDueDate } : doc;
              const dueInfo = calculateDocumentDueInfo(dueDoc);
              const isExpanded =
                hasChildren &&
                (Boolean(expandedParentIds[doc.id]) ||
                  (hasSearchOrSubFilter && children.some(c => docMatchesFilters(c))));

              return (
                <React.Fragment key={doc.id}>
                <div
                  onClick={() => onViewDetail ? onViewDetail(doc) : onEdit(doc)}
                  className={`w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative ${
                    isDocHighlighted(doc) ? 'bg-amber-50/70 border-l-4 border-l-amber-500' : ''
                  }`}
                >
                  {/* Row 1: Name + Status Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-1.5 min-w-0 flex-1">
                      <span className="material-symbols-outlined text-base text-[#002060] shrink-0 mt-0.5">description</span>
                      <h4 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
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
                      <span>Mã: <b className="text-[#002060] font-sans tabular-nums font-bold">{doc.contractNo || doc.code || '—'}</b></span>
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

                    {hasChildren && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedParentIds(prev => ({ ...prev, [doc.id]: !isExpanded }));
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer shrink-0"
                      >
                        <Layers className="w-3 h-3" />
                        <span>{children.length} đợt</span>
                        {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                      </button>
                    )}
                  </div>

                  {/* Row 3: Amount & Due Date */}
                  <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 mt-2 pt-1.5 border-t border-slate-100 text-xs font-medium tabular-nums">
                    <span>{flow === 'output' ? 'DT Dự toán' : 'Tổng'}: <b className="text-slate-900 font-bold">{formatCurrency(val)}</b></span>
                    {hasChildren && (
                      <>
                        <span>•</span>
                        <span>Đã lập: <b className="text-slate-700 font-semibold">{formatCurrency(rollup.issued)}</b></span>
                      </>
                    )}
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
                    <span className="inline-flex items-center gap-1 shrink-0 ml-auto text-[11px] text-slate-500">
                      <span className="material-symbols-outlined text-[13px] text-slate-500">calendar_today</span>
                      <span>{formatDateDisplay(dueDoc.dueDate || doc.expectedDate || doc.sendDate)}</span>
                    </span>
                  </div>

                  {/* Row 3B: Người lập / Cập nhật / Giao cho */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[11px] text-slate-500 font-sans tabular-nums">
                    <span>
                      Lập: <b className="text-slate-700 font-semibold">{doc.createdByName || '-'}</b>
                      {doc.createdAt ? (() => {
                        const d = new Date(doc.createdAt);
                        return isNaN(d.getTime()) ? '' : ` · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                      })() : ''}
                    </span>
                    {doc.updatedAt && doc.updatedAt !== doc.createdAt && (
                      <span>
                        CN: <b className="text-slate-700 font-semibold">{doc.updatedBy || doc.createdByName || '-'}</b>
                        {(() => {
                          const d = new Date(doc.updatedAt);
                          return isNaN(d.getTime()) ? '' : ` · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                        })()}
                      </span>
                    )}
                    <span>
                      {doc.assignedToName ? (
                        <>Giao cho: <b className="text-slate-700 font-semibold">{doc.assignedToName}</b></>
                      ) : (
                        <span className="text-slate-400">Chưa giao</span>
                      )}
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
                          // allow-badge-border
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
                        {onAddBatch && (
                          <button
                            type="button"
                            onClick={() => onAddBatch(doc)}
                            className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-primary text-xs font-semibold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                          >
                            <span className="material-symbols-outlined text-sm">add_circle</span>
                            <span>Thêm đợt</span>
                          </button>
                        )}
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
                          // allow-badge-border
                          className="h-8 px-2.5 rounded-md border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">delete</span>
                          <span>Xóa</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Các thẻ Đợt hồ sơ con trên Mobile khi mở rộng */}
                {isExpanded && children.map((child, cIdx) => {
                  const cVal = child.approvedAmount ?? child.totalAmount ?? child.contractValue ?? 0;
                  const cPaid = child.paidAmount ?? child.prepayAmount ?? 0;
                  const cRemain = child.isSettled ? 0 : Math.max(0, cVal - cPaid);
                  return (
                    <div
                      key={child.id}
                      onClick={() => onViewDetail ? onViewDetail(child) : onEdit(child)}
                      className={`w-full pl-6 pr-3 py-2.5 bg-slate-50/80 border-t border-slate-100 active:bg-slate-100 transition-colors cursor-pointer ${
                        isDocHighlighted(child) ? 'bg-amber-50/70 border-l-4 border-l-amber-500' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-semibold text-primary tabular-nums">
                            ↳ Đợt {child.batchNo ?? cIdx + 1} · {child.contractNo || '-'}
                          </div>
                          <div className="text-xs font-bold text-slate-900 line-clamp-2 mt-0.5">
                            {child.contractName || 'Đợt hồ sơ'}
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                          {child.docStatus || 'Nháp'}
                        </span>
                      </div>

                      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 mt-1.5 text-[11px] font-medium tabular-nums text-slate-600">
                        <span>Giá trị: <b className="text-slate-900">{formatCurrency(cVal)}</b></span>
                        <span>•</span>
                        <span>{flow === 'output' ? 'Đã thu' : 'Đã TT'}: <b className="text-emerald-700">{formatCurrency(cPaid)}</b></span>
                        <span>•</span>
                        <span>Còn: <b className="text-[#002060]">{formatCurrency(cRemain)}</b></span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[11px] text-slate-500 font-sans tabular-nums">
                        <span>
                          Lập: <b className="text-slate-700 font-semibold">{child.createdByName || '-'}</b>
                          {child.createdAt ? (() => {
                            const d = new Date(child.createdAt);
                            return isNaN(d.getTime()) ? '' : ` · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                          })() : ''}
                        </span>
                        {child.updatedAt && child.updatedAt !== child.createdAt && (
                          <span>
                            CN: <b className="text-slate-700 font-semibold">{child.updatedBy || child.createdByName || '-'}</b>
                            {(() => {
                              const d = new Date(child.updatedAt);
                              return isNaN(d.getTime()) ? '' : ` · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                            })()}
                          </span>
                        )}
                        <span>
                          {child.assignedToName ? (
                            <>Giao cho: <b className="text-slate-700 font-semibold">{child.assignedToName}</b></>
                          ) : (
                            <span className="text-slate-400">Chưa giao</span>
                          )}
                        </span>
                      </div>

                      <div className="flex items-center flex-wrap gap-2 mt-2" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => onViewDetail ? onViewDetail(child) : onEdit(child)}
                          className="h-7 px-2 rounded border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Chi tiết
                        </button>
                        {isAllowedToManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => onEdit(child)}
                              className="h-7 px-2 rounded border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold cursor-pointer"
                            >
                              Sửa
                            </button>
                            {onDetachBatch && (
                              <button
                                type="button"
                                onClick={() => onDetachBatch(child)}
                                className="h-7 px-2 rounded border border-slate-200 bg-white text-amber-700 text-[11px] font-semibold cursor-pointer"
                              >
                                Tách
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDelete(child)}
                              className="h-7 px-2 rounded border border-rose-200 bg-white text-rose-700 text-[11px] font-semibold cursor-pointer"
                            >
                              Xóa
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
                </React.Fragment>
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
                  <div key={col.key} className="bg-white rounded-lg border border-slate-200 flex flex-col max-h-[70vh]">
                    <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between bg-slate-50 rounded-t-lg">
                      <span className="text-xs font-bold text-slate-700">{col.title}</span>
                      <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">{colDocs.length}</span>
                    </div>
                    <div className="p-2 space-y-2 overflow-y-auto flex-1">
                      {colDocs.map(doc => (
                        <div key={doc.id} onClick={() => onViewDetail?.(doc)} className="p-2.5 rounded border border-slate-200 hover:border-primary bg-white cursor-pointer transition-colors">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-[11px] font-bold text-slate-500 font-sans tabular-nums">{doc.docNumber || doc.docCode || '—'}</span>
                            <span className="text-[11px] font-bold text-slate-700 font-sans tabular-nums">{formatCurrency(doc.totalValue || 0)}</span>
                          </div>
                          <div className="text-xs font-semibold text-slate-800 line-clamp-2 mb-1">{doc.docName || 'Chưa có tên'}</div>
                          <div className="text-[11px] text-slate-500 truncate">{doc.partnerName || 'Chưa có đối tác'}</div>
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
                <div key={doc.id} onClick={() => onViewDetail?.(doc)} className="p-3 rounded-lg border border-slate-200 bg-white hover:border-primary cursor-pointer transition-colors">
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
          <div>
            {/* Thanh gợi ý gộp thông minh */}
            {smartMergeSuggestions.length > 0 && (
              <div /* allow-badge-border */ className="px-3 py-2 bg-amber-50/70 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-amber-900">
                  <GitMerge className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    Gợi ý gộp <strong>{smartMergeSuggestions[0].source.contractName}</strong> ({smartMergeSuggestions[0].source.contractNo}) vào hồ sơ chính{' '}
                    <strong>{smartMergeSuggestions[0].target.contractName}</strong> ({smartMergeSuggestions[0].target.contractNo})?
                    {smartMergeSuggestions.length > 1 && (
                      <span className="text-amber-700 ml-1">(+{smartMergeSuggestions.length - 1} cặp khác)</span>
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const s = smartMergeSuggestions[0];
                      setMergeModalSources([s.source]);
                      setMergeTargetId(s.target.id);
                    }}
                    className="h-7 px-2.5 rounded-md bg-primary text-white text-[11px] font-semibold hover:opacity-95 cursor-pointer"
                  >
                    Gộp ngay
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const s = smartMergeSuggestions[0];
                      setDismissedSuggestions(prev => ({ ...prev, [`${s.source.id}->${s.target.id}`]: true }));
                    }}
                    className="h-7 px-2 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-[11px] cursor-pointer"
                  >
                    Bỏ qua
                  </button>
                </div>
              </div>
            )}

            {/* Thanh thao tác gộp hàng loạt khi tích nhiều hồ sơ */}
            {selectedDocIds.length > 0 && isAllowedToManage && onMergeIntoParent && (
              <div /* allow-badge-border */ className="px-3 py-1.5 bg-blue-50/80 border-b border-blue-200 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#002060]">
                  Đã chọn {selectedDocIds.length} hồ sơ độc lập
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const picked = topLevelDocs.filter(d => selectedDocIds.includes(d.id));
                      if (picked.length === 0) return;
                      setMergeModalSources(picked);
                      setMergeTargetId('');
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-primary text-white text-[11px] font-semibold hover:opacity-95 cursor-pointer"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                    <span>Gộp vào hồ sơ chính</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDocIds([])}
                    className="h-7 px-2 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-[11px] cursor-pointer"
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>
            )}

          <table className="w-full text-xs text-left border-collapse min-w-[1680px]">
            <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 uppercase text-[11px] whitespace-nowrap sticky top-0 z-20 shadow-2xs">
              <tr>
                {isAllowedToManage && onMergeIntoParent && (
                  <th className="py-2 px-1.5 text-center w-[32px]">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả hồ sơ độc lập"
                      checked={
                        filteredDocs.some(d => (childrenByParent.get(d.id) || []).length === 0) &&
                        filteredDocs
                          .filter(d => (childrenByParent.get(d.id) || []).length === 0)
                          .every(d => selectedDocIds.includes(d.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedDocIds(
                            filteredDocs
                              .filter(d => (childrenByParent.get(d.id) || []).length === 0)
                              .map(d => d.id)
                          );
                        } else {
                          setSelectedDocIds([]);
                        }
                      }}
                      className="rounded border-slate-300 cursor-pointer"
                    />
                  </th>
                )}
                <th style={{ width: colWidths.col_stt }} className="py-2 px-1.5 text-center relative">
                  STT
                  <ColumnResizeHandle colKey="col_stt" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_audit }} className="py-2 px-2 text-center relative">
                  Người tạo
                  <ColumnResizeHandle colKey="col_audit" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_code }} className="py-2 px-2 relative">
                  Mã hồ sơ
                  <ColumnResizeHandle colKey="col_code" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_type }} className="py-2 px-2 relative">
                  Loại chứng từ
                  <ColumnResizeHandle colKey="col_type" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_name }} className="py-2 px-2.5 relative">
                  Trích yếu / Nội dung
                  <ColumnResizeHandle colKey="col_name" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_partner }} className="py-2 px-2 relative">
                  {partnerHeader}
                  <ColumnResizeHandle colKey="col_partner" onResizeStart={startResize} />
                </th>
                {!isLockedProject && (
                  <th style={{ width: colWidths.col_project }} className="py-2 px-2 relative">
                    Dự án
                    <ColumnResizeHandle colKey="col_project" onResizeStart={startResize} />
                  </th>
                )}
                <th style={{ width: colWidths.col_invoice_no }} className="py-2 px-2 relative">
                  Số HĐ / Chứng từ
                  <ColumnResizeHandle colKey="col_invoice_no" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_pre_tax }} className="py-2 px-2 text-right relative">
                  Trước VAT
                  <ColumnResizeHandle colKey="col_pre_tax" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_vat }} className="py-2 px-2 text-right relative">
                  VAT
                  <ColumnResizeHandle colKey="col_vat" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_total }} className="py-2 px-2 text-right relative">
                  {flow === 'output' ? 'DT Dự toán (Sau VAT)' : `${totalHeader} (Sau VAT)`}
                  <ColumnResizeHandle colKey="col_total" onResizeStart={startResize} />
                </th>
                {flow !== 'input' && (
                  <th className="py-2 px-2 text-right whitespace-nowrap">
                    DT Thực tế
                  </th>
                )}
                <th style={{ width: colWidths.col_paid }} className="py-2 px-2 text-right relative">
                  {paidHeader}
                  <ColumnResizeHandle colKey="col_paid" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_remaining }} className="py-2 px-2 text-right relative">
                  {remainHeader}
                  <ColumnResizeHandle colKey="col_remaining" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_send_date }} className="py-2 px-2 text-center relative">
                  Ngày lập
                  <ColumnResizeHandle colKey="col_send_date" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_due_date }} className="py-2 px-2 text-center relative">
                  {dueHeader}
                  <ColumnResizeHandle colKey="col_due_date" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_actual_date }} className="py-2 px-2 text-center relative">
                  {actualHeader}
                  <ColumnResizeHandle colKey="col_actual_date" onResizeStart={startResize} />
                </th>
                <th style={{ width: colWidths.col_status }} className="py-2 px-2 text-center relative">
                  Trạng thái
                  <ColumnResizeHandle colKey="col_status" onResizeStart={startResize} />
                </th>
                <th className="py-2 px-1.5 text-center w-[48px]">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={19} className="py-12 text-center text-slate-500">
                    <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
                      folder_open
                    </span>
                    <span className="font-medium">Chưa có hồ sơ nào phù hợp với điều kiện tìm kiếm.</span>
                  </td>
                </tr>
              ) : (
                filteredDocs.map((doc, idx) => {
                  const children = childrenByParent.get(doc.id) || [];
                  const hasChildren = children.length > 0;
                  const rollup = getDocumentRollup(doc, documents);
                  const val = rollup.contractAmount;
                  const vatRate = doc.vatRate ?? 10;
                  const beforeTax = rollup.beforeTax;
                  const vatAmount = rollup.vat;
                  const paid = rollup.paid;
                  const actualRev = rollup.actualRevenue;
                  const remain = rollup.remaining;
                  const dueDoc = rollup.effectiveDueDate ? { ...doc, dueDate: rollup.effectiveDueDate } : doc;
                  const dueInfo = calculateDocumentDueInfo(dueDoc);
                  const isExpanded =
                    hasChildren &&
                    (Boolean(expandedParentIds[doc.id]) ||
                      (hasSearchOrSubFilter && children.some(c => docMatchesFilters(c))));

                  return (
                    <React.Fragment key={doc.id}>
                    <tr
                      className={`transition-colors ${
                        isDocHighlighted(doc)
                          ? 'bg-amber-50/80 ring-1 ring-inset ring-amber-300 hover:bg-amber-100/70'
                          : 'hover:bg-blue-50/40'
                      }`}
                    >
                      {isAllowedToManage && onMergeIntoParent && (
                        <td className="py-1.5 px-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                          {!hasChildren ? (
                            <input
                              type="checkbox"
                              checked={selectedDocIds.includes(doc.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedDocIds(prev => [...prev, doc.id]);
                                } else {
                                  setSelectedDocIds(prev => prev.filter(id => id !== doc.id));
                                }
                              }}
                              className="rounded border-slate-300 cursor-pointer"
                            />
                          ) : (
                            <span className="text-slate-300 text-[10px]">—</span>
                          )}
                        </td>
                      )}

                      {/* # STT + Nút mở rộng đợt con */}
                      <td className="py-1.5 px-1.5 text-center text-slate-500 font-sans tabular-nums">
                        <div className="inline-flex items-center justify-center gap-0.5">
                          {hasChildren && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedParentIds(prev => ({ ...prev, [doc.id]: !isExpanded }));
                              }}
                              title={isExpanded ? 'Thu gọn các đợt' : `Xem ${children.length} đợt hồ sơ`}
                              className="p-0.5 rounded hover:bg-slate-200/70 text-slate-600 cursor-pointer"
                            >
                              {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            </button>
                          )}
                          <span>{idx + 1}</span>
                        </div>
                      </td>

                      {/* Người tạo / Cập nhật / Đã giao */}
                      <td className="py-1.5 px-2 text-left">
                        <AuditInfoCell
                          updatedBy={doc.createdByName || doc.updatedBy}
                          updatedAt={doc.createdAt || doc.sendDate}
                          projectCode={doc.projectCode}
                          itemTitle={doc.contractName}
                        />
                        {doc.updatedAt && doc.updatedAt !== doc.createdAt && (
                          <div className="text-[10px] text-slate-500 truncate mt-0.5 font-sans tabular-nums">
                            CN: {doc.updatedBy || doc.createdByName || '-'} · {(() => {
                              const d = new Date(doc.updatedAt);
                              return isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                            })()}
                          </div>
                        )}
                        <div className="text-[10px] truncate mt-0.5">
                          {doc.assignedToName ? (
                            <span className="text-slate-700 font-medium">
                              Giao cho: {doc.assignedToName}
                              {doc.assignedAt ? (() => {
                                const d = new Date(doc.assignedAt);
                                return isNaN(d.getTime()) ? '' : ` · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                              })() : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400">Chưa giao</span>
                          )}
                        </div>
                      </td>

                      {/* Mã hồ sơ */}
                      <td className="py-1.5 px-2 font-sans tabular-nums font-bold text-slate-800">
                        <div>{doc.contractNo || '-'}</div>
                        {hasChildren && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedParentIds(prev => ({ ...prev, [doc.id]: !isExpanded }));
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                          >
                            <Layers className="w-3 h-3" />
                            <span>{children.length} đợt</span>
                          </button>
                        )}
                      </td>

                      {/* Loại chứng từ */}
                      <td className="py-1.5 px-2">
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
                      <td className="py-1.5 px-2.5 font-semibold text-slate-900 max-w-[240px] truncate" title={doc.contractName}>
                        {doc.contractName}
                        {doc.notes && (
                          <div className="text-[11px] text-slate-500 font-normal leading-tight truncate" title={doc.notes}>
                            {doc.notes}
                          </div>
                        )}
                      </td>

                      {/* Đối tác */}
                      <td className="py-1.5 px-2 font-medium text-slate-700 max-w-[200px] truncate" title={doc.company}>
                        {doc.company || '-'}
                        {doc.receiverName && (
                          <div className="text-[11px] text-slate-500 leading-tight">LH: {doc.receiverName}</div>
                        )}
                      </td>

                      {/* Dự án nếu ở cấp toàn công ty */}
                      {!isLockedProject && (
                        <td className="py-1.5 px-2 text-slate-600 font-medium">
                          {doc.projectCode === 'COMPANY' ? '🏢 Công ty' : ((useRealtimeStore.getState().projects || []).find((p: any) => p.code === doc.projectCode || p.id === doc.projectCode)?.name || doc.projectCode || '-')}
                        </td>
                      )}

                      {/* Số HĐ / Chứng từ */}
                      <td className="py-1.5 px-2 font-sans tabular-nums text-slate-700">
                        {doc.invoiceNo || '-'}
                      </td>

                      {/* Trước VAT */}
                      <td className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap text-slate-700">
                        {formatCurrency(beforeTax)}
                      </td>

                      {/* Thuế & Tiền VAT */}
                      <td className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap text-slate-600 text-[11px]">
                        <div>{formatCurrency(vatAmount)}</div>
                        <div className="text-[11px] text-slate-500">({vatRate}%)</div>
                      </td>

                      {/* Tổng tiền sau VAT / DT Dự toán */}
                      <td
                        className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap font-bold text-slate-900"
                        title={hasChildren ? `Cộng dồn từ ${children.length} đợt (Đã lập: ${formatCurrency(rollup.issued)})` : undefined}
                      >
                        <div>{formatCurrency(val)}</div>
                        {hasChildren && (
                          <div className="text-[11px] font-medium text-slate-500 leading-tight">
                            Đã lập: {formatCurrency(rollup.issued)}
                          </div>
                        )}
                      </td>

                      {/* DT Thực tế */}
                      {flow !== 'input' && (
                        <td className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap font-bold text-blue-700">
                          {doc.flowType === 'input' ? '-' : formatCurrency(actualRev)}
                        </td>
                      )}

                      {/* Đã thanh toán / Đã thu */}
                      <td className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap font-semibold">
                        <div className="text-emerald-700 font-bold leading-tight">
                          {formatCurrency(paid)}
                        </div>
                        {doc.signatureStatus === 'CHO_KY_XAC_NHAN' && (
                          <div className="text-[11px] text-amber-700 font-sans font-medium flex items-center justify-end gap-1 leading-tight">
                            <span className="material-symbols-outlined text-[13px] text-amber-600">hourglass_top</span>
                            <span>Chờ ký</span>
                          </div>
                        )}
                        {doc.signatureStatus === 'DA_KY' && paid > 0 && (
                          <div className="text-[11px] text-emerald-600 font-sans font-semibold flex items-center justify-end gap-0.5 leading-tight">
                            <span>✓ Đã ký nhận</span>
                          </div>
                        )}
                      </td>

                      {/* Còn phải trả / Còn phải thu */}
                      <td className={`py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap font-bold ${remain > 0 ? 'text-amber-800' : 'text-slate-500'}`}>
                        <div>{formatCurrency(remain)}</div>
                        {doc.isSettled && (
                          <span className="inline-flex items-center justify-end gap-1 text-[11px] font-semibold text-emerald-700 whitespace-nowrap leading-tight">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                            Đã chốt HĐ
                          </span>
                        )}
                      </td>

                      {/* Ngày lập */}
                      <td className="py-1.5 px-2 text-center font-sans tabular-nums text-slate-600">
                        {formatDateDisplay(doc.sendDate)}
                      </td>

                      {/* Hạn thanh toán theo quy tắc chuẩn: Nếu không có hạn -> hiện 'Chưa xác định hạn' */}
                      <td className="py-1.5 px-2 text-center">
                        {dueInfo.hasDueDate ? (
                          <div className="flex flex-col items-center">
                            <span className="font-sans tabular-nums text-[11px] text-slate-800 whitespace-nowrap">
                              {formatDateDisplay(dueDoc.dueDate)}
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
                      <td className="py-1.5 px-2 text-center font-sans tabular-nums text-slate-600">
                        {formatDateDisplay(doc.actualPaymentDate)}
                      </td>

                      {/* Trạng thái */}
                      <td className="py-1.5 px-2 text-center">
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
                      <td className="py-1.5 px-1.5 text-center w-[48px]" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          items={[
                            {
                              key: 'detail',
                              label: 'Xem chi tiết',
                              icon: 'visibility',
                              onClick: () => {
                                if (onViewDetail) onViewDetail(doc);
                                else onEdit(doc);
                              },
                            },
                            {
                              key: 'add_batch',
                              label: 'Thêm đợt hồ sơ',
                              icon: 'add_circle',
                              hidden: !(isAllowedToManage && onAddBatch),
                              onClick: () => onAddBatch?.(doc),
                            },
                            {
                              key: 'merge_parent',
                              label: 'Gộp vào hồ sơ chính',
                              icon: 'merge',
                              hidden: !(isAllowedToManage && onMergeIntoParent && !hasChildren),
                              onClick: () => {
                                setMergeModalSources([doc]);
                                setMergeTargetId('');
                              },
                            },
                            {
                              key: 'to_input',
                              label: 'Chuyển sang Đầu vào',
                              icon: 'south_west',
                              hidden: !(isUnclassified && isAllowedToManage && onClassify),
                              onClick: () => onClassify?.(doc, 'input'),
                            },
                            {
                              key: 'to_output',
                              label: 'Chuyển sang Đầu ra',
                              icon: 'north_east',
                              hidden: !(isUnclassified && isAllowedToManage && onClassify),
                              onClick: () => onClassify?.(doc, 'output'),
                            },
                            {
                              key: 'edit',
                              label: 'Chỉnh sửa hồ sơ',
                              icon: 'edit',
                              hidden: !isAllowedToManage,
                              onClick: () => onEdit(doc),
                            },
                            {
                              key: 'delete',
                              label: 'Xóa hồ sơ',
                              icon: 'delete',
                              danger: true,
                              hidden: !isAllowedToManage,
                              onClick: () => onDelete(doc),
                            },
                          ]}
                        />
                      </td>
                    </tr>

                    {/* Các dòng Đợt hồ sơ con khi mở rộng */}
                    {isExpanded && children.map((child, cIdx) => {
                      const cVal = child.approvedAmount ?? child.totalAmount ?? child.contractValue ?? 0;
                      const cVatRate = child.vatRate ?? 10;
                      const cBefore = child.beforeTaxAmount ?? (cVal > 0 ? Math.round(cVal / (1 + cVatRate / 100)) : 0);
                      const cVat = child.vatAmount ?? Math.max(0, cVal - cBefore);
                      const cPaid = child.paidAmount ?? child.prepayAmount ?? 0;
                      const cActualRev = child.isSettled
                        ? Number(child.actualRevenue ?? cPaid)
                        : child.actualRevenue != null
                        ? Number(child.actualRevenue)
                        : child.acceptedAmount && child.acceptedAmount > 0
                        ? Number(child.acceptedAmount)
                        : cPaid;
                      const cRemain = child.isSettled ? 0 : Math.max(0, cVal - cPaid);
                      const cDueInfo = calculateDocumentDueInfo(child);

                      return (
                        <tr
                          key={child.id}
                          className={`bg-slate-50/70 transition-colors ${
                            isDocHighlighted(child)
                              ? 'bg-amber-50/80 ring-1 ring-inset ring-amber-300'
                              : 'hover:bg-blue-50/30'
                          }`}
                        >
                          {isAllowedToManage && onMergeIntoParent && <td className="py-1.5 px-1.5" />}
                          <td className="py-1.5 px-1.5 text-center text-slate-400 font-sans tabular-nums text-[11px]">
                            ↳ {child.batchNo ?? cIdx + 1}
                          </td>
                          <td className="py-1.5 px-2 text-left">
                            <AuditInfoCell
                              updatedBy={child.createdByName || child.updatedBy}
                              updatedAt={child.createdAt || child.sendDate}
                              projectCode={child.projectCode}
                              itemTitle={child.contractName}
                            />
                            {child.updatedAt && child.updatedAt !== child.createdAt && (
                              <div className="text-[10px] text-slate-500 truncate mt-0.5 font-sans tabular-nums">
                                CN: {child.updatedBy || child.createdByName || '-'} · {(() => {
                                  const d = new Date(child.updatedAt);
                                  return isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                                })()}
                              </div>
                            )}
                            <div className="text-[10px] truncate mt-0.5">
                              {child.assignedToName ? (
                                <span className="text-slate-700 font-medium">
                                  Giao cho: {child.assignedToName}
                                  {child.assignedAt ? (() => {
                                    const d = new Date(child.assignedAt);
                                    return isNaN(d.getTime()) ? '' : ` · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                                  })() : ''}
                                </span>
                              ) : (
                                <span className="text-slate-400">Chưa giao</span>
                              )}
                            </div>
                          </td>
                          <td className="py-1.5 px-2 font-sans tabular-nums text-slate-700">
                            <span className="text-[11px] font-semibold text-primary mr-1">Đợt {child.batchNo ?? cIdx + 1}</span>
                            <span className="text-slate-600">{child.contractNo || '-'}</span>
                          </td>
                          <td className="py-1.5 px-2 text-slate-500 text-[11px] whitespace-nowrap">
                            {child.subType || doc.subType || '-'}
                          </td>
                          <td className="py-1.5 px-2.5 pl-5 font-medium text-slate-800 max-w-[240px] truncate" title={child.contractName}>
                            {child.contractName}
                            {child.notes && (
                              <div className="text-[11px] text-slate-500 font-normal leading-tight truncate" title={child.notes}>
                                {child.notes}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-slate-600 max-w-[200px] truncate">
                            {child.company || doc.company || '-'}
                          </td>
                          {!isLockedProject && (
                            <td className="py-1.5 px-2 text-slate-500 text-[11px]">
                              {child.projectCode === 'COMPANY' ? '🏢 Công ty' : ((useRealtimeStore.getState().projects || []).find((p: any) => p.code === child.projectCode || p.id === child.projectCode)?.name || child.projectCode || '-')}
                            </td>
                          )}
                          <td className="py-1.5 px-2 font-sans tabular-nums text-slate-600">
                            {child.invoiceNo || '-'}
                          </td>
                          <td className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap text-slate-600">
                            {formatCurrency(cBefore)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap text-slate-500 text-[11px]">
                            <div>{formatCurrency(cVat)}</div>
                            <div className="text-[11px] text-slate-400">({cVatRate}%)</div>
                          </td>
                          <td className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap font-semibold text-slate-800">
                            {formatCurrency(cVal)}
                          </td>
                          {flow !== 'input' && (
                            <td className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap font-semibold text-blue-700">
                              {child.flowType === 'input' ? '-' : formatCurrency(cActualRev)}
                            </td>
                          )}
                          <td className="py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap font-semibold text-emerald-700">
                            {formatCurrency(cPaid)}
                          </td>
                          <td className={`py-1.5 px-2 text-right font-sans tabular-nums whitespace-nowrap font-semibold ${cRemain > 0 ? 'text-amber-800' : 'text-slate-400'}`}>
                            {formatCurrency(cRemain)}
                          </td>
                          <td className="py-1.5 px-2 text-center font-sans tabular-nums text-slate-600">
                            {formatDateDisplay(child.sendDate)}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            {cDueInfo.hasDueDate ? (
                              <div className="flex flex-col items-center">
                                <span className="font-sans tabular-nums text-[11px] text-slate-700 whitespace-nowrap">
                                  {formatDateDisplay(child.dueDate)}
                                </span>
                                <span className={`whitespace-nowrap text-[11px] font-semibold ${
                                  cDueInfo.status === 'overdue'
                                    ? 'text-rose-700'
                                    : cDueInfo.status === 'due_today' || cDueInfo.status === 'warning'
                                      ? 'text-amber-700'
                                      : cDueInfo.status === 'completed'
                                        ? 'text-emerald-700'
                                        : 'text-slate-500'
                                }`}>
                                  {cDueInfo.text}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-center font-sans tabular-nums text-slate-600">
                            {formatDateDisplay(child.actualPaymentDate)}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
                              {child.docStatus || 'Nháp'}
                            </span>
                          </td>
                          <td className="py-1.5 px-1.5 text-center w-[48px]" onClick={(e) => e.stopPropagation()}>
                            <RowActionMenu
                              items={[
                                {
                                  key: 'detail',
                                  label: 'Xem chi tiết',
                                  icon: 'visibility',
                                  onClick: () => {
                                    if (onViewDetail) onViewDetail(child);
                                    else onEdit(child);
                                  },
                                },
                                {
                                  key: 'edit',
                                  label: 'Chỉnh sửa đợt',
                                  icon: 'edit',
                                  hidden: !isAllowedToManage,
                                  onClick: () => onEdit(child),
                                },
                                {
                                  key: 'detach',
                                  label: 'Tách ra hồ sơ độc lập',
                                  icon: 'link_off',
                                  hidden: !(isAllowedToManage && onDetachBatch),
                                  onClick: () => onDetachBatch?.(child),
                                },
                                {
                                  key: 'delete',
                                  label: 'Xóa đợt',
                                  icon: 'delete',
                                  danger: true,
                                  hidden: !isAllowedToManage,
                                  onClick: () => onDelete(child),
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
          </div>
          )}
        </div>
      </div>

      <Modal
        isOpen={Boolean(mergeModalSources && mergeModalSources.length > 0)}
        onClose={() => {
          if (isMerging) return;
          setMergeModalSources(null);
          setMergeTargetId('');
        }}
        title="Gộp vào hồ sơ chính"
        icon="merge"
        size="md"
      >
        {mergeModalSources && mergeModalSources.length > 0 && (() => {
          const sourceIdSet = new Set(mergeModalSources.map(s => s.id));
          const candidateParents = topLevelDocs.filter(d => !sourceIdSet.has(d.id));
          const selectedParent = candidateParents.find(d => d.id === mergeTargetId) || null;
          return (
            <div className="space-y-3 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-700">
                  Hồ sơ sẽ chuyển thành đợt con ({mergeModalSources.length}):
                </div>
                <ul className="space-y-0.5 text-slate-600 max-h-28 overflow-y-auto">
                  {mergeModalSources.map(s => (
                    <li key={s.id} className="truncate">
                      • <strong>[{s.contractNo || 'N/A'}]</strong> {s.contractName}
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Chọn Hồ sơ chính đích *</label>
                <CustomSelect
                  searchable
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 bg-white rounded-lg text-xs"
                >
                  <option value="">-- Chọn hồ sơ chính --</option>
                  {candidateParents.map(p => (
                    <option key={p.id} value={p.id}>
                      [{p.contractNo || 'N/A'}] {p.contractName}{p.company ? ` — ${p.company}` : ''}
                    </option>
                  ))}
                </CustomSelect>
                <p className="mt-1 text-[11px] text-slate-500">
                  Chỉ cập nhật liên kết đợt con (giữ nguyên số tiền, tệp đính kèm và lịch sử thanh toán của từng đợt).
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isMerging}
                  onClick={() => {
                    setMergeModalSources(null);
                    setMergeTargetId('');
                  }}
                  className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={isMerging || !selectedParent}
                  onClick={async () => {
                    if (!selectedParent || !onMergeIntoParent) return;
                    const targetFlow = selectedParent.flowType || flow;
                    const targetProj = (selectedParent.projectCode || 'COMPANY').trim().toUpperCase();
                    const badFlow = mergeModalSources.find(s => (s.flowType || flow) !== targetFlow);
                    if (badFlow) {
                      triggerToast?.(`Không thể gộp "${badFlow.contractName}" vì khác luồng (Đầu vào / Đầu ra) với hồ sơ chính.`, 'warning');
                      return;
                    }
                    const badProj = mergeModalSources.find(s => (s.projectCode || 'COMPANY').trim().toUpperCase() !== targetProj);
                    if (badProj) {
                      triggerToast?.(`Không thể gộp "${badProj.contractName}" vì khác dự án với hồ sơ chính.`, 'warning');
                      return;
                    }
                    const diffPartner = mergeModalSources.find(s => {
                      const sp = (s.company || '').trim().toLowerCase();
                      const tp = (selectedParent.company || '').trim().toLowerCase();
                      return sp && tp && sp !== tp;
                    });
                    if (diffPartner) {
                      const ok = window.confirm(
                        `Đối tác của "${diffPartner.contractName}" (${diffPartner.company}) khác với hồ sơ chính (${selectedParent.company}). Khi gộp, đợt con sẽ kế thừa đối tác từ hồ sơ chính. Tiếp tục?`
                      );
                      if (!ok) return;
                    }
                    setIsMerging(true);
                    try {
                      await onMergeIntoParent(mergeModalSources, selectedParent);
                      setSelectedDocIds([]);
                      setMergeModalSources(null);
                      setMergeTargetId('');
                      setExpandedParentIds(prev => ({ ...prev, [selectedParent.id]: true }));
                    } catch (err: any) {
                      triggerToast?.('Lỗi khi gộp hồ sơ: ' + (err?.message || 'Xin thử lại'), 'warning');
                    } finally {
                      setIsMerging(false);
                    }
                  }}
                  className="h-8 px-3.5 rounded-lg bg-primary text-white font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {isMerging ? 'Đang gộp...' : 'Xác nhận gộp'}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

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
