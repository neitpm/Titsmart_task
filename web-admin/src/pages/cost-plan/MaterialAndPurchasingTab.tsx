import { doubleTapTouch } from '../../utils/touchUtils';
import { printCurrentView } from '../../utils/nativeFileUtils';
import { openExternalUrl } from '../../utils/nativeFileUtils';
import React, { useMemo, useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useRealtimeStore } from '../../services/realtimeStore';
import { pushToUsers } from '../../services/notificationDispatchService';
import { ProjectMaterialPlan, ProjectPurchasing, getStatusColorStyle, getTextColorStyle, PURCHASE_STATUS_OPTIONS, CONSTRUCTION_STATUS_OPTIONS } from '../../types';
import { CustomSelect } from '@/components/common/CustomSelect';
import { compareTaskStt, formatSectionTitle, stripSectionSttPrefix } from '../../utils/taskTreeUtils';
import { decodeModels, encodeModels, ModelEntry } from './DocumentCertificateTab';
import { FastDocModal } from './FastDocModal';
import { Modal, MODAL_Z_INDEX } from '../../components/common/Modal';
import { DocumentCertificateTab } from './DocumentCertificateTab';
import { AuditInfoCell } from '../../components/common/AuditInfoCell';
import { stripDiscussionThread } from '../../utils/taskDiscussion';
import { Toast } from '../../components/common/Toast';
import { useUIStore } from '../../services/uiStore';
import { ImportExportDropdown } from '../../components/common/ImportExportDropdown';
import { PurchaseRequestModal } from '../../components/purchasing/PurchaseRequestModal';
import { PurchaseRequestListModal } from '../../components/purchasing/PurchaseRequestListModal';
import { PurchasePaymentModal } from '../../components/purchasing/PurchasePaymentModal';
import { confirmPurchaseGoodsReceiptRpc, emitPurchaseRequestUpdated, mergePurchaseRequestIfNewer, subscribePurchaseRequestUpdated } from '../../services/purchaseRequestService';
import { PurchaseOrderConfirmationData } from '../../components/purchasing/ConfirmPurchaseOrderModal';
import { GoodsReceiptConfirmationData } from '../../components/purchasing/ConfirmGoodsReceiptModal';
import { api } from '../../services/apiSupabase';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../services/authStore';
import { PurchaseRequest } from '../../types';
import { useTableColumnResize } from '../../services/useTableColumnResize';
import { ColumnResizeHandle } from '../../components/common/ColumnResizeHandle';
import { StandardFilterToolbar } from '../../components/common/StandardFilterToolbar';

interface MaterialAndPurchasingTabProps {
  activeSubTab?: 'TECH' | 'ORDER' | 'DOCS' | 'FINANCE';
  data: ProjectMaterialPlan[];
  purchasingData: ProjectPurchasing[];
  onEditMaterial: (plan: ProjectMaterialPlan) => void;
  onEditPurchasing: (plan: ProjectPurchasing, subTab: 'FINANCE') => void;
  onUpdateMaterial: (id: string, plan: Partial<ProjectMaterialPlan>) => void | Promise<void>;
  onUpdatePurchasing: (id: string, plan: Partial<ProjectPurchasing>) => void | Promise<void>;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  userRole?: string;
  selectedProject: string;
  onAddMaterial: (plan: any) => void;
  onExportExcel?: () => void;
  onImportClick?: () => void;
}

const TEXT = {
  search: 'Tìm theo nội dung công việc, vật tư, ghi chú...',
  statusFilter: 'Lọc trạng thái:',
  all: 'Tất cả',
  notStarted: 'Chưa thi công',
  doing: 'Đang thi công',
  done: 'Đã hoàn thành',
  empty: 'Không có hạng mục nào phù hợp với bộ lọc đã chọn',
  edit: 'Chỉnh sửa',
  confirmDelete: 'Xóa hạng mục kế hoạch vật tư này?',
};

const formatCurrency = (val: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);

const isParentRow = (plan: any) => {
  if (plan?.isSec || plan?.isSectionHeader) return true;
  if (String(plan?.notes || '').toLowerCase().includes('[section]')) return true;
  const stt = String(plan?.stt || '').trim();
  if (/^[A-Z]{1,2}$/i.test(stt)) return true;
  if (/^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i.test(stt)) return true;

  const vol = Number(plan?.contractVolume ?? plan?.volume ?? 0);
  const unitVal = String(plan?.unit || '').trim();
  const text = String(plan?.jobContent || plan?.content || plan?.name || '').trim();

  // If ends with colon (e.g. "TỦ BAO GỒM:") and has no volume/unit, it's definitely a section/group header
  if (text.endsWith(':') && (vol === 0 || !vol) && (unitVal === '' || unitVal === '-')) return true;

  // If has no volume and no unit
  if ((vol === 0 || !vol) && (unitVal === '' || unitVal === '-')) {
    // Top-level without dot (e.g. 33, 34)
    if (!stt.includes('.')) return true;
    // Sub-level with single dot (e.g. A.1, A.I, I.1, 33.1, 1.1)
    if (/^([A-Z]{1,2}|[IVXLCDM]+|\d+)\.([IVXLCDM]+|\d+)$/i.test(stt)) return true;
    // Uppercase text header
    if (text === text.toUpperCase() && /[A-ZÀ-Ỹ]/.test(text)) return true;
  }
  return false;
};

const isRootSectionRow = (plan: ProjectMaterialPlan) => {
  const stt = String(plan.stt || '').trim().toUpperCase();
  if (stt.includes('.')) return false;
  return /^[A-Z]{1,2}$/.test(stt) || /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i.test(stt) || (isParentRow(plan) && !plan.parentId);
};

const cleanNotes = (value?: string) => {
  return stripDiscussionThread(String(value || ''))
    .replace(/\[order:[\d.]+\]/g, '')
    .replace(/\[section\]/gi, '')
    .replace(/\[contractor\]/gi, '')
    .replace(/\[tech-status:[^\]]+\]/gi, '')
    .replace(/\[STATUS:[^\]]+\]/gi, '')
    .replace(/\[owner\]/gi, '').replace(/\[doc-track\]/gi, '').replace(/\[doc-track\s*]/gi, '')
    .replace(/Nhà thầu cung cấp/gi, '')
    .replace(/Chủ đầu tư cung cấp/gi, '')
    .replace(/Import từ phụ lục dự án/gi, '')
    .replace(/Đồng bộ từ phụ lục khi tạo dự án/gi, '')
    .split('[DOC-NOTE]')[0]
    .split('|')
    .map(s => s.trim())
    .filter(s => Boolean(s) && !s.startsWith('{') && !s.includes('"senderId"') && s !== ']')
    .join(' | ');
};

const getIssueContentText = (val?: string) => {
  const parts = String(val || '').split('[DOC-DATA]');
  // If there's no [DOC-DATA], and the string is valid JSON, then it's all JSON (no text).
  if (parts.length === 1) {
    try {
      JSON.parse(parts[0]);
      return ''; // It's all JSON, so text is empty
    } catch (e) {
      return parts[0]; // Not JSON, so it's all text
    }
  }
  return parts[0];
};

const getIssueContentData = (val?: string) => {
  const parts = String(val || '').split('[DOC-DATA]');
  if (parts.length > 1) return parts[1];
  try {
    JSON.parse(parts[0]);
    return parts[0];
  } catch (e) {
    return '';
  }
};

const getTechNote = (val?: string) => stripDiscussionThread(String(val || '')).split('[DOC-NOTE]')[0];
const getDocNoteFull = (val?: string) => {
  const parts = stripDiscussionThread(String(val || '')).split('[DOC-NOTE]');
  return parts.length > 1 ? parts[1] : '';
};
const getDocNote = (val?: string) => getDocNoteFull(val).split('[DOC-FILENAME]')[0].trim();
const getDocFileName = (val?: string) => {
  const parts = getDocNoteFull(val).split('[DOC-FILENAME]');
  return parts.length > 1 ? parts[1].trim() : '';
};
const cleanTechNotes = (val?: string) => cleanNotes(getTechNote(val));
const cleanDocNotes = (val?: string) => cleanNotes(getDocNote(val));


const showNumber = (value?: number) => {
  const n = Number(value || 0);
  return n ? n.toLocaleString('vi-VN') : '';
};

const showPercent = (value?: number) => {
  if (value === null || value === undefined) return '-';
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return `${Math.round(n * 100) / 100}%`;
};

const hasDocFiles = (plan: ProjectMaterialPlan, type: 'CO' | 'CQ' | 'PCCC' | 'STAMP'): boolean => {
  if (!plan.issueContent || !plan.issueContent.includes('[DOC-DATA]')) return false;
  try {
    const models = decodeModels(plan.issueContent);
    return models.some(m => m.docs.some(d => {
      // Allow empty files to show the badge
      // if (!d.fileUrls || d.fileUrls.length === 0) return false;
      const lower = (d.text || '').toLowerCase();
      if (type === 'CO') return lower.includes('co') || lower.includes('c/o');
      if (type === 'CQ') return lower.includes('cq') || lower.includes('c/q');
      if (type === 'PCCC') return lower.includes('pccc') || lower.includes('phòng cháy');
      if (type === 'STAMP') return lower.includes('tem') || lower.includes('kiểm định') || lower.includes('stamp') || lower.includes('tkd');
      return false;
    }));
  } catch { return false; }
};

const getCustomDocs = (plan: ProjectMaterialPlan): string[] => {
  if (!plan.issueContent || !plan.issueContent.includes('[DOC-DATA]')) return [];
  try {
    const models = decodeModels(plan.issueContent);
    const customTypes = new Set<string>();
    models.forEach(m => {
      m.docs.forEach(d => {
        // Allow empty files to show the badge
        // if (!d.fileUrls || d.fileUrls.length === 0) return;
        const lower = (d.text || '').toLowerCase();
        const isCO = lower.includes('co') || lower.includes('c/o');
        const isCQ = lower.includes('cq') || lower.includes('c/q');
        const isPCCC = lower.includes('pccc') || lower.includes('phòng cháy');
        const isSTAMP = lower.includes('tem') || lower.includes('kiểm định') || lower.includes('stamp') || lower.includes('tkd');
        if (!isCO && !isCQ && !isPCCC && !isSTAMP && d.text) {
          customTypes.add(d.text);
        }
      });
    });
    return Array.from(customTypes);
  } catch { return []; }
};

const renderAutoFilesByType = (plan: ProjectMaterialPlan, type: string, onFileClick?: (url: string, title: string) => void) => {
  if (!plan.issueContent || !plan.issueContent.includes('[DOC-DATA]')) return null;
  try {
    const models = decodeModels(plan.issueContent);
    const links: React.ReactNode[] = [];
    let counter = 0;
    models.forEach(m => {
      m.docs.forEach(d => {
        // Allow empty files to show the badge
        // if (!d.fileUrls || d.fileUrls.length === 0) return;
        const lower = (d.text || '').toLowerCase();
        let docTypeMatches = false;
        if (type === 'CO' && (lower.includes('co') || lower.includes('c/o'))) docTypeMatches = true;
        else if (type === 'CQ' && (lower.includes('cq') || lower.includes('c/q'))) docTypeMatches = true;
        else if (type === 'PCCC' && (lower.includes('pccc') || lower.includes('phòng cháy'))) docTypeMatches = true;
        else if (type === 'STAMP' && (lower.includes('tem') || lower.includes('kiểm định') || lower.includes('stamp') || lower.includes('tkd'))) docTypeMatches = true;
        else if (!['CO', 'CQ', 'PCCC', 'STAMP'].includes(type) && d.text === type) docTypeMatches = true;
        
        if (docTypeMatches && d.fileUrls) {
          d.fileUrls.forEach(url => {
             counter++;
             links.push(
               <button
                 key={`f-${counter}`}
                 type="button"
                 onClick={(e) => { e.stopPropagation(); onFileClick ? onFileClick(url, d.text || type) : void openExternalUrl(url); }}
                 className="text-blue-500 hover:text-blue-700 transition-colors flex items-center justify-center cursor-pointer"
                 title={d.text || type}
               >
                 <span className="material-symbols-outlined text-[16px]">description</span>
               </button>
             );
          });
        }
      });
    });
    return links.length > 0 ? <div className="flex flex-wrap items-center gap-1.5">{links}</div> : null;
  } catch (e) { return null; }
};


const MultiDocSelect = ({ plan, onBadgeClick, onFileClick, disabled }: { plan: any, onBadgeClick: (plan: any, type: string) => void, onFileClick: (url: string, title: string) => void, disabled: boolean }) => {
  const [isOpen, setIsOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOptionClick = (type: string) => {
    setIsOpen(false);
    onBadgeClick(plan, type);
  };

  return (
    <div className="relative w-full h-full group/docs" ref={containerRef}>
      <div 
        className={`flex flex-row flex-wrap gap-x-3 gap-y-2 p-1.5 pr-6 w-full items-start justify-center min-h-[34px] h-full ${disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-slate-50'}`}
        onClick={() => !disabled && setIsOpen(!isOpen)}
      >
        {plan.docCo && (
          <div className="flex flex-col items-center gap-1">
            <button type="button" onClick={(e) => { e.stopPropagation(); onBadgeClick(plan, 'CO'); }} className="px-1.5 py-0.5 text-[11px] font-bold rounded border bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200 cursor-pointer transition">CO</button>
            {renderAutoFilesByType(plan, 'CO', onFileClick)}
          </div>
        )}
        {plan.docCq && (
          <div className="flex flex-col items-center gap-1">
            <button type="button" onClick={(e) => { e.stopPropagation(); onBadgeClick(plan, 'CQ'); }} className="px-1.5 py-0.5 text-[11px] font-bold rounded border bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200 cursor-pointer transition">CQ</button>
            {renderAutoFilesByType(plan, 'CQ', onFileClick)}
          </div>
        )}
        {plan.docFireInspection && (
          <div className="flex flex-col items-center gap-1">
            <button type="button" onClick={(e) => { e.stopPropagation(); onBadgeClick(plan, 'PCCC'); }} className="px-1.5 py-0.5 text-[11px] font-bold rounded border bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200 cursor-pointer transition">PCCC</button>
            {renderAutoFilesByType(plan, 'PCCC', onFileClick)}
          </div>
        )}
        {hasDocFiles(plan, 'STAMP') && (
          <div className="flex flex-col items-center gap-1">
            <button type="button" onClick={(e) => { e.stopPropagation(); onBadgeClick(plan, 'STAMP'); }} className="px-1.5 py-0.5 text-[11px] font-bold rounded border bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200 cursor-pointer transition">TKD</button>
            {renderAutoFilesByType(plan, 'STAMP', onFileClick)}
          </div>
        )}
        
        {getCustomDocs(plan).map(customType => (
          <div key={customType} className="flex flex-col items-center gap-1">
            <button type="button" onClick={(e) => { e.stopPropagation(); onBadgeClick(plan, customType); }} className="px-1.5 py-0.5 text-[11px] font-bold rounded border bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200 cursor-pointer transition max-w-[60px] truncate" title={customType}>{customType}</button>
            {renderAutoFilesByType(plan, customType, onFileClick)}
          </div>
        ))}
        
        {!plan.docCo && !plan.docCq && !plan.docFireInspection && !hasDocFiles(plan, 'STAMP') && getCustomDocs(plan).length === 0 && (
          <span className="text-slate-500 text-xs italic">--</span>
        )}

        {/* Dropdown Chevron */}
        {!disabled && (
          <div className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-500 group-hover/docs:text-slate-600 transition-colors">
            <div className="p-0.5 hover:bg-slate-200 rounded flex items-center justify-center">
              <span className="material-symbols-outlined text-[16px]">expand_more</span>
            </div>
          </div>
        )}
      </div>
      
      {isOpen && !disabled && (
        <div className="absolute top-full right-0 mt-1 w-36 bg-white rounded-none shadow-xl border border-slate-200 py-1.5 z-50 text-left">
          <div className="px-2 py-1.5 border-b border-slate-100 mb-1">
            <input
              type="text"
              placeholder="Nhập tên chứng từ..."
              className="w-full text-xs px-2 py-1 border rounded focus:outline-none focus:border-primary"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && e.currentTarget.value.trim()) {
                  e.stopPropagation();
                  handleOptionClick(e.currentTarget.value.trim());
                }
              }}
            />
          </div>
          <button type="button" onClick={(e) => { e.stopPropagation(); handleOptionClick('CO'); }} className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-slate-50 cursor-pointer text-xs text-slate-700 text-left">
            <span className="material-symbols-outlined text-[14px] text-slate-500">upload_file</span> CO
          </button>
          <button type="button" onClick={(e) => { e.stopPropagation(); handleOptionClick('CQ'); }} className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-slate-50 cursor-pointer text-xs text-slate-700 text-left">
            <span className="material-symbols-outlined text-[14px] text-slate-500">upload_file</span> CQ
          </button>
          <button type="button" onClick={(e) => { e.stopPropagation(); handleOptionClick('PCCC'); }} className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-slate-50 cursor-pointer text-xs text-slate-700 text-left">
            <span className="material-symbols-outlined text-[14px] text-slate-500">upload_file</span> PCCC
          </button>
          <button type="button" onClick={(e) => { e.stopPropagation(); handleOptionClick('STAMP'); }} className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-slate-50 cursor-pointer text-xs text-slate-700 text-left">
            <span className="material-symbols-outlined text-[14px] text-slate-500">upload_file</span> TKD
          </button>
        </div>
      )}
    </div>
  );
};

export const MaterialAndPurchasingTab: React.FC<MaterialAndPurchasingTabProps> = ({
  data,
  purchasingData,
  onEditMaterial,
  onEditPurchasing,
  onUpdateMaterial,
  onUpdatePurchasing,
  searchQuery,
  setSearchQuery,
  statusFilter,
  setStatusFilter,
  userRole,
  selectedProject,
  activeSubTab,
  onExportExcel,
  onImportClick
}) => {
  const subTab = activeSubTab || 'TECH';
  const user = useAuthStore(state => state.user);
  const engineers = useRealtimeStore(state => state.engineers || []);
  const materials = useRealtimeStore(state => state.materials);
  const tasks = useRealtimeStore(state => state.tasks);
  const addNotification = useRealtimeStore(state => state.addNotification);
  const logActivity = useRealtimeStore(state => state.logActivity);

  // Quản lý Yêu cầu mua hàng (Purchase Requests)
  const [purchaseRequests, setPurchaseRequests] = useState<PurchaseRequest[]>([]);
  const [isPurchaseRequestModalOpen, setIsPurchaseRequestModalOpen] = useState(false);
  const [isPurchaseRequestListModalOpen, setIsPurchaseRequestListModalOpen] = useState(false);
  const [loadingPurchaseRequests, setLoadingPurchaseRequests] = useState(false);
  const [financePaymentTarget, setFinancePaymentTarget] = useState<{ req: PurchaseRequest; defaultAmount?: number } | null>(null);

  const fetchPurchaseRequests = async () => {
    try {
      setLoadingPurchaseRequests(true);
      const list = await api.purchaseRequests.getAll();
      setPurchaseRequests(list);
    } catch (err) {
      console.error('Lỗi khi nạp danh sách yêu cầu mua hàng:', err);
    } finally {
      setLoadingPurchaseRequests(false);
    }
  };

  useEffect(() => {
    fetchPurchaseRequests();
    const unsubCanonical = subscribePurchaseRequestUpdated(async (detail) => {
      if (!detail.requestId) return;
      try {
        const fresh = await api.purchaseRequests.getById(detail.requestId);
        if (fresh) {
          setPurchaseRequests((prev) => mergePurchaseRequestIfNewer(prev, fresh));
          const items = Array.isArray(fresh.items) ? fresh.items : [];
          for (const item of items) {
            const itemSt = (item as { status?: string }).status;
            let nextOrderedStatus: ProjectMaterialPlan['orderedStatus'] | undefined;
            if (item.remainingQuantity === 0 || itemSt === 'Đã nhận đủ' || fresh.status === 'RECEIVED' || fresh.status === 'COMPLETED') {
              nextOrderedStatus = 'Đã có hàng';
            } else if (fresh.status === 'PARTIAL_RECEIVED' || itemSt === 'Nhận một phần') {
              nextOrderedStatus = 'Nhận một phần';
            } else if (fresh.status === 'ORDERED') {
              nextOrderedStatus = 'Đã đặt hàng';
            }
            const targetMatId = item.materialPlanId || item.id;
            if (!nextOrderedStatus || !targetMatId) continue;
            await onUpdateMaterial(targetMatId, { orderedStatus: nextOrderedStatus });
          }
          if (fresh.status === 'RECEIVED' || fresh.status === 'COMPLETED' || fresh.status === 'PARTIAL_RECEIVED') {
            useRealtimeStore.getState().fetchMaterials(fresh.projectCode);
          }
        }
      } catch {}
    });
    return () => {
      unsubCanonical();
    };
  }, [selectedProject]);

  const broadcastPurchasingUpdate = () => {
    try {
      supabase.channel(`purchasing-rt-${selectedProject || 'all'}`).send({
        type: 'broadcast',
        event: 'purchasing_updated',
        payload: { project: selectedProject, ts: Date.now() },
      });
      supabase.channel(`materials-rt-${selectedProject || 'all'}`).send({
        type: 'broadcast',
        event: 'inventory_updated',
        payload: { project: selectedProject, ts: Date.now() },
      });
    } catch {}
  };
  const location = useLocation();
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' ? document.getElementById('project-header-actions') : null
  );
  const [showFunctionMenu, setShowFunctionMenu] = useState(false);
  const functionMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setHeaderSlot(document.getElementById('project-header-actions'));
    const handleClickOutside = (e: MouseEvent) => {
      if (functionMenuRef.current && !functionMenuRef.current.contains(e.target as Node)) {
        setShowFunctionMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  const [filterParent, setFilterParent] = useState('all');
  const [filterUnit, setFilterUnit] = useState('all');
  const [filterProgress, setFilterProgress] = useState('all');
  const [filterOrder, setFilterOrder] = useState('all');
  const [filterModel, setFilterModel] = useState('all');
  const [filterOrigin, setFilterOrigin] = useState('all');
  const [filterDocs, setFilterDocs] = useState('all');
  const [filterExpectedDateFrom, setFilterExpectedDateFrom] = useState('');
  const [filterExpectedDateTo, setFilterExpectedDateTo] = useState('');
  const [filterPaymentDateFrom, setFilterPaymentDateFrom] = useState('');
  const [filterPaymentDateTo, setFilterPaymentDateTo] = useState('');
  const [filterContractStatus, setFilterContractStatus] = useState('all');
  const [filterPaymentDate, setFilterPaymentDate] = useState('all');
  const [filterInvoiceStatus, setFilterInvoiceStatus] = useState('all');
  const [isScrolledHorizontally, setIsScrolledHorizontally] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const exportMenuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setIsExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);


  // Pre-computed map for fast O(1) purchasing lookup (eliminates lag on large datasets)
  const purchasingMatchMap = useMemo(() => {
    const map = new Map<string, ProjectPurchasing>();
    const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const scorePurchasing = (p: ProjectPurchasing) =>
      (Number(p.costPaidAmount || 0) > 0 ? 100 : 0) +
      (Number(p.totalAmount || 0) > 0 ? 50 : 0) +
      (Number(p.unitPrice || 0) > 0 ? 25 : 0) +
      (p.supplier ? 10 : 0) +
      (p.costPaymentDate ? 10 : 0) +
      (p.costPayerName ? 5 : 0);

    const setIfBetter = (key: string, candidate: ProjectPurchasing) => {
      if (!key) return;
      const existing = map.get(key);
      if (!existing || scorePurchasing(candidate) > scorePurchasing(existing)) {
        map.set(key, candidate);
      }
    };

    purchasingData.forEach(p => {
      if (p.id) setIfBetter(p.id, p);
      if (p.materialPlanId) setIfBetter(p.materialPlanId, p);
      const sttKey = `${norm(p.stt)}|${norm(p.content)}`;
      setIfBetter(sttKey, p);
    });
    return map;
  }, [purchasingData]);

  const findPurchasingMatch = (plan: ProjectMaterialPlan) => {
    if (purchasingMatchMap.has(plan.id)) return purchasingMatchMap.get(plan.id);
    const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const sttKey = `${norm(plan.stt)}|${norm(plan.jobContent || (plan as any).name)}`;
    return purchasingMatchMap.get(sttKey);
  };

  // Lookup map đồng bộ STT & Tên công việc từ tab Tiến độ (tasks) làm nguồn chuẩn
  const linkedTaskByPlanId = useMemo(() => {
    const map = new Map<string, any>();
    const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const normStt = (s?: string) => norm(s).replace(/\.+$/, '');
    const projTasks = (tasks || []).filter((t: any) => {
      if (!selectedProject) return true;
      const sel = norm(selectedProject);
      return norm(t.projectCode) === sel || norm((t as any).projectId) === sel;
    });
    if (projTasks.length === 0) return map;

    const byId = new Map<string, any>();
    const bySttAndName = new Map<string, any>();
    const byStt = new Map<string, any>();
    const sttCount = new Map<string, number>();

    projTasks.forEach((t: any) => {
      if (t.id) byId.set(t.id, t);
      const ns = normStt(t.stt);
      const nn = norm(t.name);
      if (ns && nn) bySttAndName.set(`${ns}|${nn}`, t);
      if (ns) {
        sttCount.set(ns, (sttCount.get(ns) || 0) + 1);
        if (!byStt.has(ns)) byStt.set(ns, t);
      }
    });

    (data || []).forEach((plan: any) => {
      const direct =
        (plan.taskId && byId.get(plan.taskId)) ||
        byId.get(plan.id) ||
        bySttAndName.get(`${normStt(plan.stt)}|${norm(plan.jobContent || plan.name || plan.content)}`);
      if (direct) {
        map.set(plan.id, direct);
        return;
      }
      const ns = normStt(plan.stt);
      if (ns && sttCount.get(ns) === 1 && byStt.get(ns)) {
        map.set(plan.id, byStt.get(ns));
      }
    });
    return map;
  }, [tasks, data, selectedProject]);

  const getSyncedDisplay = (plan: any) => {
    const linked = linkedTaskByPlanId.get(plan.id);
    const displayStt = (linked?.stt && String(linked.stt).trim()) || plan.stt || '';
    const displayContent =
      (linked?.name && String(linked.name).trim()) ||
      plan.jobContent ||
      plan.name ||
      plan.content ||
      '';
    return { displayStt, displayContent };
  };

  // Map mỗi vật tư với Yêu cầu mua hàng mới nhất gắn với nó
  const itemPurchaseRequestMap = useMemo(() => {
    const map = new Map<string, { request: PurchaseRequest; itemStatus: string; statusLabel: string }>();
    const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

    const mapRequestStatusToOrderStatus = (reqStatus: string): string => {
      switch (reqStatus) {
        case 'PENDING_CHECK':
          return 'Đang xem xét';
        case 'CHECKED_WAITING_APPROVAL':
          return 'Chờ duyệt';
        case 'APPROVED':
          return 'Đang đặt hàng';
        case 'ORDERED':
          return 'Đang giao hàng';
        case 'RECEIVED':
        case 'COMPLETED':
          return 'Đã có hàng';
        case 'PARTIAL_RECEIVED':
          return 'Nhận một phần';
        case 'REJECTED':
          return 'Chưa đặt hàng';
        default:
          return 'Đang đặt hàng';
      }
    };

    const getRequestStatusLabel = (reqStatus: string): string => {
      switch (reqStatus) {
        case 'PENDING_CHECK':
          return 'Chờ KT';
        case 'CHECKED_WAITING_APPROVAL':
          return 'Chờ duyệt mua';
        case 'APPROVED':
          return 'Đã duyệt mua';
        case 'ORDERED':
          return 'Đang giao hàng';
        case 'RECEIVED':
        case 'COMPLETED':
          return 'Đã có hàng';
        case 'PARTIAL_RECEIVED':
          return 'Nhận một phần';
        case 'REJECTED':
          return 'Bị từ chối';
        default:
          return reqStatus;
      }
    };

    // Sắp xếp các yêu cầu từ cũ đến mới để yêu cầu mới nhất sẽ ghi đè lên trước đó
    const sortedRequests = [...purchaseRequests].sort((a, b) => {
      const timeA = new Date(a.createdAt || 0).getTime();
      const timeB = new Date(b.createdAt || 0).getTime();
      return timeA - timeB;
    });

    sortedRequests.forEach(req => {
      if (!req.items || !Array.isArray(req.items)) return;
      const computedOrderStatus = mapRequestStatusToOrderStatus(req.status);
      const label = getRequestStatusLabel(req.status);

      req.items.forEach(it => {
        const itemCur = (it as any).currentStatus;
        const normalizedCur =
          itemCur === 'Đã nhận đủ'
            ? 'Đã có hàng'
            : itemCur === 'Nhận một phần'
              ? 'Nhận một phần'
              : itemCur;
        const resolvedStatus =
          normalizedCur && ['Chưa đặt hàng', 'Chờ duyệt', 'Đang đặt hàng', 'Đang giao hàng', 'Nhận một phần', 'Đã có hàng', 'Từ chối'].includes(normalizedCur)
            ? normalizedCur
            : computedOrderStatus;
        const info = {
          request: req,
          itemStatus: resolvedStatus,
          statusLabel: resolvedStatus === 'Đã có hàng' ? 'Đã có hàng' : resolvedStatus === 'Nhận một phần' ? 'Nhận một phần' : resolvedStatus === 'Từ chối' ? 'Từ chối' : resolvedStatus === 'Đang đặt hàng' ? 'Đã duyệt mua' : resolvedStatus === 'Chưa đặt hàng' ? 'Chưa đặt hàng' : resolvedStatus === 'Chờ duyệt' ? 'Chờ duyệt' : label,
        };
        if (it.materialPlanId) {
          map.set(it.materialPlanId, info);
        }
        if (it.id) {
          map.set(it.id, info);
        }
        if (it.stt || it.name) {
          const key = `${norm(it.stt)}|${norm(it.name)}`;
          map.set(key, info);
        }
      });
    });

    return map;
  }, [purchaseRequests]);

  const findItemPurchaseRequest = (plan: ProjectMaterialPlan) => {
    if (itemPurchaseRequestMap.has(plan.id)) return itemPurchaseRequestMap.get(plan.id);
    const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const key = `${norm(plan.stt)}|${norm(plan.jobContent || (plan as any).name)}`;
    return itemPurchaseRequestMap.get(key);
  };

  const parentOptions = useMemo(() => {
    const parents = data.filter(p => isParentRow(p));
    return [{ id: 'all', label: 'Tất cả' }, ...parents.map(p => ({ id: p.id, label: p.jobContent }))];
  }, [data]);
  
  const unitOptions = useMemo(() => ['all', ...Array.from(new Set(data.map(p => p.unit).filter(Boolean)))], [data]);
  const progressOptions = useMemo(() => ['all', ...Array.from(new Set([...CONSTRUCTION_STATUS_OPTIONS, ...data.map(p => p.progressStatus).filter(Boolean)]))], [data]);
  const orderOptions = useMemo(() => ['all', ...Array.from(new Set([...PURCHASE_STATUS_OPTIONS, ...data.map(p => p.orderedStatus).filter(Boolean)]))], [data]);
  const modelOptions = useMemo(() => ['all', ...Array.from(new Set(data.map(p => p.techSpecModel).filter(Boolean)))], [data]);
  const originOptions = useMemo(() => ['all', ...Array.from(new Set(data.map(p => p.techSpecOrigin).filter(Boolean)))], [data]);
  const expectedDateOptions = useMemo(() => ['all', ...Array.from(new Set(data.map(p => p.expectedDate).filter(Boolean)))], [data]);
  const contractStatusOptions = useMemo(() => ['all', ...Array.from(new Set(purchasingData.map(p => p.contractStatus).filter(Boolean)))], [purchasingData]);
  const paymentDateOptions = useMemo(() => ['all', ...Array.from(new Set(purchasingData.map(p => p.paymentDate).filter(Boolean)))], [purchasingData]);
  const invoiceStatusOptions = useMemo(() => ['all', ...Array.from(new Set(purchasingData.map(p => p.invoiceStatus).filter(Boolean)))], [purchasingData]);
  const docsOptions = [
    { id: 'all', label: 'Tất cả' },
    { id: 'has_any_doc', label: 'Có chứng từ' },
    { id: 'no_doc', label: 'Chưa có chứng từ' },
    { id: 'has_co', label: 'Có CO' },
    { id: 'missing_co', label: 'Thiếu CO' },
    { id: 'has_cq', label: 'Có CQ' },
    { id: 'missing_cq', label: 'Thiếu CQ' },
    { id: 'has_fire', label: 'Có PCCC' },
    { id: 'missing_fire', label: 'Thiếu PCCC' },
    { id: 'has_stamp', label: 'Có tem KĐ' },
    { id: 'missing_stamp', label: 'Thiếu tem KĐ' },
  ];


  const [editingCell, setEditingCell] = useState<{ id: string; field: string; isPurchasing: boolean } | null>(null);
  const [tempValue, setTempValue] = useState<any>('');
  const [triggerAddDoc, setTriggerAddDoc] = useState(false);
  const [docModalPlanId, setDocModalPlanId] = useState<string | null>(null);
  const [fastDocType, setFastDocType] = useState<string | null>(null);
  const [fastDocModels, setFastDocModels] = useState<ModelEntry[]>([]);
  const [previewFile, setPreviewFile] = useState<{ url: string; title: string } | null>(null);

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const [isMouseDown, setIsMouseDown] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeftState, setScrollLeftState] = useState(0);
  const [hasDragged, setHasDragged] = useState(false);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    // Ignore if clicking on interactive elements (input, select, button, etc.)
    const target = e.target as HTMLElement;
    if (target.closest('input, select, button, option, textarea, a')) return;
    
    if (!tableContainerRef.current) return;
    setIsMouseDown(true);
    setHasDragged(false);
    setStartX(e.pageX - tableContainerRef.current.offsetLeft);
    setScrollLeftState(tableContainerRef.current.scrollLeft);
  };

  const handleMouseLeaveOrUp = () => {
    setIsMouseDown(false);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isMouseDown || !tableContainerRef.current) return;
    e.preventDefault();
    const x = e.pageX - tableContainerRef.current.offsetLeft;
    const walk = (x - startX) * 1.5; // Drag speed multiplier
    if (Math.abs(walk) > 5) {
      setHasDragged(true);
    }
    tableContainerRef.current.scrollLeft = scrollLeftState - walk;
  };

  const tablePaginationMode = useUIStore(s => s.tablePaginationMode);
  const tablePageSize = useUIStore(s => s.tablePageSize);
  const appViewMode = useUIStore(s => s.appViewMode);

  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const [tablePage, setTablePage] = useState(1);
  const [visibleLimit, setVisibleLimit] = useState(tablePageSize || 25);

  useEffect(() => {
    setVisibleLimit(tablePageSize || 25);
  }, [tablePageSize]);

  // Keep track of data counts so we only reset pagination when items are added or deleted,
  // NOT when individual cells or statuses are edited/updated in-place!
  const prevDataCountRef = useRef(data.length);
  const prevPurchasingCountRef = useRef(purchasingData.length);

  useEffect(() => {
    const isCountChanged = data.length !== prevDataCountRef.current || purchasingData.length !== prevPurchasingCountRef.current;
    prevDataCountRef.current = data.length;
    prevPurchasingCountRef.current = purchasingData.length;

    // Only reset page if the filter/tab changed or if count of items changed
    if (isCountChanged) {
      setTablePage(1);
      setVisibleLimit(tablePageSize || 25);
    }
  }, [data.length, purchasingData.length]);

  useEffect(() => {
    // Reset page when user explicitly changes active subtab or search/filter
    setTablePage(1);
    setVisibleLimit(tablePageSize || 25);
  }, [activeSubTab, statusFilter, searchQuery, filterParent, filterUnit, filterProgress, filterOrder, filterModel, filterOrigin, filterDocs, filterExpectedDateFrom, filterExpectedDateTo, filterPaymentDateFrom, filterPaymentDateTo, filterContractStatus, filterPaymentDate, filterInvoiceStatus]);

  const toggleSection = (sectionKey: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev);
      if (next.has(sectionKey)) { next.delete(sectionKey); } else { next.add(sectionKey); }
      return next;
    });
  };

  const [toast, setToast] = useState<{ show: boolean; message: string; type?: 'success' | 'warning' | 'error' | 'info' }>({ show: false, message: '' });
  const showToast = (message: string, type: 'success' | 'warning' | 'error' | 'info' = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast(prev => ({ ...prev, show: false })), 3500);
  };

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isPurchasingMode, setIsPurchasingMode] = useState<boolean>(false);

  const toggleSelectRow = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); } else { next.add(id); }
      return next;
    });
  };

  // Quản lý độ rộng cột có thể kéo thả dùng chung
  const defaultColWidths = useMemo(() => ({
    col_content: subTab === 'FINANCE' ? 210 : 200,
    col_unit: 54,
    col_contract_qty: 46,
    col_model: 76,
    col_origin: 72,
    col_tech_status: 112,
    col_tech_brand: 52,
    col_tech_order_status: 112,
    col_tech_order_qty: 76,
    col_tech_expected_date: 108,
    col_tech_updated_by: 112,
    col_docs_content: 215,
    col_docs_status: 112,
    col_docs_updated_by: 112,
    col_fin_currency: 56,
    col_fin_exchange_rate: 80,
    col_fin_vat_pct: 46,
    col_fin_pretax: 92,
    col_fin_vat: 60,
    col_fin_aftertax: 98,
    col_fin_status: 112,
    col_fin_payment_date: 98,
    col_fin_supplier: 88,
    col_fin_contract_num: 96,
    col_fin_contract_val: 106,
    col_fin_deposit: 94,
    col_fin_deposit_date: 100,
    col_fin_debt: 84,
    col_fin_settle_date: 98,
    col_fin_invoice_status: 96,
    col_fin_updated_by: 110,
  }), [subTab]);

  const { widths: colWidths, startResize: startColResize, resetWidths: resetColWidths } = useTableColumnResize({
    tableId: `table_materials_${subTab}_v2`,
    defaultWidths: defaultColWidths,
  });

  const { filteredData, resolveParentId, getSectionIndexForItem } = useMemo(() => {
    const normSecName = (name?: string) =>
      String(name || '')
        .trim()
        .toLowerCase()
        .replace(/^(?:[ivxlcdm]+|\d+(?:\.\d+)*)\s*[-–.:|]?\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
    const normPlain = (name?: string) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');

    const childParentIds = new Set(data.map((r) => r.parentId).filter(Boolean) as string[]);
    const scoreRow = (r: any) => {
      let sc = 0;
      if (childParentIds.has(r.id)) sc += 100;
      if (r.parentId) sc += 20;
      const ordSt = String(r.orderedStatus || '').trim().toLowerCase();
      if (ordSt && ordSt !== 'chưa đặt hàng' && ordSt !== 'chua dat hang') sc += 50;
      if (Number(r.orderedVolume || 0) > 0) sc += 30;
      if (Number((r as any).totalAmount || 0) > 0) sc += 20;
      if (r.docCo || r.docCq || r.docFireInspection || r.dispatchToSite) sc += 15;
      return sc;
    };

    const keptByKey = new Map<string, any>();
    const droppedRowMap = new Map<string, string>();
    data.forEach((row) => {
      const pCode = String(row.projectCode || '').trim().toLowerCase();
      const s = String(row.stt || '').trim();
      const n = String(row.notes || '').toLowerCase();
      const isSec = n.includes('[section]') || /^[IVXLCDM]+$/i.test(s) || /^[A-Z]{1,2}$/i.test(s);
      let key = '';
      if (isSec) {
        const nn = normSecName(row.jobContent);
        if (!nn) return;
        key = `SEC:::${pCode}:::${nn}`;
      } else {
        const ns = s.toLowerCase().replace(/\s+/g, ' ');
        const np = normPlain(row.jobContent);
        if (!ns && !np) return;
        key = `ROW:::${pCode}:::${ns}:::${np}`;
      }
      const existing = keptByKey.get(key);
      if (!existing) {
        keptByKey.set(key, row);
      } else if (scoreRow(row) > scoreRow(existing)) {
        droppedRowMap.set(existing.id, row.id);
        keptByKey.set(key, row);
      } else {
        droppedRowMap.set(row.id, existing.id);
      }
    });

    let filtered = droppedRowMap.size > 0
      ? data
          .filter((r) => !droppedRowMap.has(r.id))
          .map((r) => (r.parentId && droppedRowMap.has(r.parentId) ? { ...r, parentId: droppedRowMap.get(r.parentId) } : r))
      : [...data];
    if (searchQuery) {
        const q = searchQuery.toLowerCase();
        filtered = filtered.filter(p => 
            p.jobContent?.toLowerCase().includes(q) || 
            p.unit?.toLowerCase().includes(q) || 
            p.notes?.toLowerCase().includes(q)
        );
    }
    if (filterModel && filterModel !== 'all') {
      filtered = filtered.filter(p => {
         if (isParentRow(p)) return true;
         return p.techSpecModel === filterModel;
      });
    }
    if (filterOrigin && filterOrigin !== 'all') {
      filtered = filtered.filter(p => {
         if (isParentRow(p)) return true;
         return p.techSpecOrigin === filterOrigin;
      });
    }
    if (filterProgress && filterProgress !== 'all') {
      filtered = filtered.filter(p => {
         if (isParentRow(p)) return true;
         return p.progressStatus === filterProgress;
      });
    }
    if (filterExpectedDateFrom || filterExpectedDateTo) {
      filtered = filtered.filter(p => {
         if (isParentRow(p)) return true;
         if (!p.expectedDate) return false;
         
         const fromCheck = filterExpectedDateFrom ? p.expectedDate >= filterExpectedDateFrom : true;
         const toCheck = filterExpectedDateTo ? p.expectedDate <= filterExpectedDateTo : true;
         return fromCheck && toCheck;
      });
    }
    if (filterContractStatus && filterContractStatus !== 'all') {
      filtered = filtered.filter(p => {
         if (isParentRow(p)) return true;
         const purch = findPurchasingMatch(p);
         return purch?.contractStatus === filterContractStatus;
      });
    }
    if (filterPaymentDateFrom || filterPaymentDateTo) {
      filtered = filtered.filter(p => {
         if (isParentRow(p)) return true;
         const purch = findPurchasingMatch(p);
         if (!purch?.paymentDate) return false;
         
         const fromCheck = filterPaymentDateFrom ? purch.paymentDate >= filterPaymentDateFrom : true;
         const toCheck = filterPaymentDateTo ? purch.paymentDate <= filterPaymentDateTo : true;
         return fromCheck && toCheck;
      });
    }
    if (filterInvoiceStatus && filterInvoiceStatus !== 'all') {
      filtered = filtered.filter(p => {
         if (isParentRow(p)) return true;
         const purch = findPurchasingMatch(p);
         return purch?.invoiceStatus === filterInvoiceStatus;
      });
    }
    if (filterDocs && filterDocs !== 'all') {
      filtered = filtered.filter(p => {
         if (isParentRow(p)) return true;
         const hasAny = Boolean(p.docCo || p.docCq || p.docFireInspection || hasDocFiles(p, 'STAMP') || getCustomDocs(p).length > 0);
         if (filterDocs === 'has_any_doc') return hasAny;
         if (filterDocs === 'no_doc') return !hasAny;
         if (filterDocs === 'has_co') return Boolean(p.docCo);
         if (filterDocs === 'missing_co') return !p.docCo;
         if (filterDocs === 'has_cq') return Boolean(p.docCq);
         if (filterDocs === 'missing_cq') return !p.docCq;
         if (filterDocs === 'has_fire') return Boolean(p.docFireInspection);
         if (filterDocs === 'missing_fire') return !p.docFireInspection;
         if (filterDocs === 'has_stamp') return hasDocFiles(p, 'STAMP');
         if (filterDocs === 'missing_stamp') return !hasDocFiles(p, 'STAMP');
         return true;
      });
    }
    if (statusFilter && statusFilter !== 'Tất cả' && statusFilter !== 'ALL') {
      filtered = filtered.filter(p => {
        if (isParentRow(p)) return true;
        if (statusFilter === 'Chưa thi công') return p.progressStatus === 'Chưa thi công' || !p.progressStatus;
        return p.progressStatus === statusFilter;
      });
    }

    const romanToInt = (s: string): number => {
      const map: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
      const upper = s.toUpperCase();
      let total = 0;
      for (let i = 0; i < upper.length; i++) {
        const cur = map[upper[i]] ?? 0;
        const nxt = map[upper[i + 1]] ?? 0;
        total += cur < nxt ? -cur : cur;
      }
      return total;
    };
    const numericSttParts = (stt?: string): number[] => {
      const text = String(stt || '').trim();
      if (!text) return [Infinity];
      return text.split(/[.\-]/).map(p => { const n = parseInt(p, 10); return isNaN(n) ? Infinity : n; });
    };

    const hasMajorSections = filtered.some(r => {
      const s = String(r.stt || '').trim().toUpperCase();
      return (/^[A-Z]{1,2}$/.test(s) && !s.includes('.')) || /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i.test(s);
    });

    const isRootSectionRow = (plan: ProjectMaterialPlan) => {
      const stt = String(plan.stt || '').trim().toUpperCase();
      if (stt.includes('.')) return false;
      // Root sections are letters (A, B) or Roman (I, II)
      if (/^[A-Z]{1,2}$/.test(stt) || /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i.test(stt)) {
        return true;
      }
      // If there are no major letter/Roman sections, then root numeric items without parent can be root
      if (!hasMajorSections && isParentRow(plan) && !plan.parentId) {
        return true;
      }
      return false;
    };

    const orderTagValue = (notes?: string): number | null => {
      const m = String(notes || '').match(/\[order:([\d.]+)\]/);
      return m ? parseFloat(m[1]) : null;
    };
    const originalOrderMap = new Map<string, number>(filtered.map((r, i) => [r.id, orderTagValue(r.notes) ?? i]));

    const sectionSortKey = (r: ProjectMaterialPlan): number[] => {
      const stt = String(r.stt || '').trim();
      if (/^[A-Z]{1,2}$/i.test(stt)) return [0, stt.charCodeAt(0)];
      if (/^[IVXLCDM]+$/i.test(stt)) return [1, romanToInt(stt)];
      return [2, ...numericSttParts(stt)];
    };
    const sectionOrder = new Map<string, number>();
    [...filtered]
      .filter(r => isRootSectionRow(r))
      .sort((a, b) => {
        const orderA = orderTagValue(a.notes);
        const orderB = orderTagValue(b.notes);
        if (orderA !== null && orderB !== null && orderA !== orderB) return orderA - orderB;
        const ka = sectionSortKey(a), kb = sectionSortKey(b);
        for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
          const diff = (ka[i] ?? -1) - (kb[i] ?? -1);
          if (diff !== 0) return diff;
        }
        return 0;
      })
      .forEach((r, i) => sectionOrder.set(r.id, i));

    const resolveParentId = (plan: ProjectMaterialPlan): string | undefined => {
      if (plan.parentId && filtered.some(r => r.id === plan.parentId)) return plan.parentId;
      if (plan.stt && plan.stt.includes('.')) {
        const parts = plan.stt.split('.');
        parts.pop();
        const parentStt = parts.join('.');
        const myPos = originalOrderMap.get(plan.id) ?? Infinity;
        const candidates = filtered.filter(r => r.stt === parentStt && (originalOrderMap.get(r.id) ?? 0) <= myPos);
        if (candidates.length > 0) return candidates[candidates.length - 1].id;
      }
      if (plan.parentId) return plan.parentId;
      // Fallback for items without parent: find closest section header preceding this item
      const myPos = originalOrderMap.get(plan.id) ?? Infinity;
      let bestSecId: string | undefined = undefined;
      let bestSecPos = -1;
      filtered.forEach(r => {
        if (isRootSectionRow(r) || isParentRow(r)) {
          const secPos = originalOrderMap.get(r.id) ?? Infinity;
          if (secPos <= myPos && secPos > bestSecPos) {
            bestSecPos = secPos;
            bestSecId = r.id;
          }
        }
      });
      return bestSecId;
    };

    if (filterParent !== 'all') {
      filtered = filtered.filter(p => {
        if (p.id === filterParent) return true;
        let currentParentId = resolveParentId(p);
        let safety = 0;
        while (currentParentId && safety < 100) {
          safety++;
          if (currentParentId === filterParent) return true;
          const parentItem = data.find(x => x.id === currentParentId);
          currentParentId = parentItem ? (parentItem.parentId || undefined) : undefined;
        }
        return false;
      });
    }
    if (filterUnit !== 'all') {
      filtered = filtered.filter(p => p.unit === filterUnit || isParentRow(p));
    }
    if (filterProgress !== 'all') {
      filtered = filtered.filter(p => p.progressStatus === filterProgress || isParentRow(p));
    }
    if (filterOrder !== 'all') {
      filtered = filtered.filter(p => p.orderedStatus === filterOrder || isParentRow(p));
    }


    const sectionIndexCache = new Map<string, number>();
    const getSectionIndexForItem = (plan: ProjectMaterialPlan, visited = new Set<string>()): number => {
      if (sectionIndexCache.has(plan.id)) return sectionIndexCache.get(plan.id)!;
      if (visited.has(plan.id)) return Infinity;
      visited.add(plan.id);

      if (isRootSectionRow(plan)) {
        const res = sectionOrder.get(plan.id) ?? Infinity;
        sectionIndexCache.set(plan.id, res);
        return res;
      }
      
      const resolvedParentId = resolveParentId(plan);
      if (resolvedParentId) {
        if (sectionOrder.has(resolvedParentId)) {
          const res = sectionOrder.get(resolvedParentId)!;
          sectionIndexCache.set(plan.id, res);
          return res;
        }
        
        const parentItem = filtered.find(r => r.id === resolvedParentId);
        if (parentItem) {
          const parentSecIdx = getSectionIndexForItem(parentItem, visited);
          if (parentSecIdx !== Infinity) {
            sectionIndexCache.set(plan.id, parentSecIdx);
            return parentSecIdx;
          }
        }
      }

      const myPos = originalOrderMap.get(plan.id) ?? Infinity;
      let bestSecIdx = Infinity;
      let bestSecPos = -1;
      filtered.forEach(r => {
        if (isRootSectionRow(r)) {
          const secPos = originalOrderMap.get(r.id) ?? Infinity;
          if (secPos <= myPos && secPos > bestSecPos) {
            bestSecPos = secPos;
            bestSecIdx = sectionOrder.get(r.id) ?? -1;
          }
        }
      });
      const finalRes = bestSecIdx === -1 ? Infinity : bestSecIdx;
      sectionIndexCache.set(plan.id, finalRes);
      return finalRes;
    };

    const compareSttHierarchy = (sttA?: string, sttB?: string): number => {
      const partsA = (sttA || '').split(/[.\-]/).map(p => parseInt(p, 10));
      const partsB = (sttB || '').split(/[.\-]/).map(p => parseInt(p, 10));
      const len = Math.max(partsA.length, partsB.length);
      for (let i = 0; i < len; i++) {
        const valA = isNaN(partsA[i]) ? 0 : partsA[i];
        const valB = isNaN(partsB[i]) ? 0 : partsB[i];
        if (valA !== valB) return valA - valB;
      }
      return 0;
    };

    const sortedFiltered = [...filtered].sort((a, b) => {
      const sttComp = compareTaskStt(a.stt, b.stt);
      if (sttComp !== 0) return sttComp;
      const orderA = orderTagValue(a.notes);
      const orderB = orderTagValue(b.notes);
      if (orderA !== null && orderB !== null && orderA !== orderB) return orderA - orderB;
      const posA = originalOrderMap.get(a.id) ?? 0;
      const posB = originalOrderMap.get(b.id) ?? 0;
      if (posA !== posB) return posA - posB;
      const contentComp = (a.jobContent || '').localeCompare(b.jobContent || '', 'vi', { numeric: true, sensitivity: 'base' });
      if (contentComp !== 0) return contentComp;
      return String(a.id).localeCompare(String(b.id));
    });
    return { filteredData: sortedFiltered, resolveParentId, getSectionIndexForItem };
  }, [data, searchQuery, statusFilter, filterParent, filterUnit, filterProgress, filterOrder, filterModel, filterOrigin, filterDocs, filterExpectedDateFrom, filterExpectedDateTo, filterPaymentDateFrom, filterPaymentDateTo, filterContractStatus, filterPaymentDate, filterInvoiceStatus, purchasingMatchMap]);

  const FINISHED_PR_STATUSES = React.useMemo(
    () => new Set(['REJECTED', 'CANCELLED', 'RECEIVED', 'COMPLETED', 'RETURNED']),
    []
  );
  const FINISHED_ITEM_STATUSES = React.useMemo(
    () => new Set(['Từ chối', 'Đã có hàng', 'Đã nhận đủ']),
    []
  );
  const ACTIVE_ITEM_STATUSES = React.useMemo(
    () => new Set(['Chờ duyệt', 'Đang xem xét', 'Đã đặt hàng', 'Đang đặt hàng', 'Đang giao', 'Đang giao hàng']),
    []
  );

  const getPurchaseLockInfo = React.useCallback((plan: any, pRecord?: any) => {
    const linkedPR = findItemPurchaseRequest(plan);
    const curStatus = String(
      linkedPR?.itemStatus ||
      plan?.orderedStatus ||
      pRecord?.orderedStatus ||
      pRecord?.orderStatus ||
      pRecord?.purchaseStatus ||
      ''
    ).trim();

    const hasActivePR = purchaseRequests.some((pr) => {
      const prSt = String(pr.status || '').trim().toUpperCase();
      if (FINISHED_PR_STATUSES.has(prSt)) return false;
      return (pr.items || []).some((it: any) => {
        const matchId = it.materialPlanId === plan.id || it.id === plan.id;
        if (!matchId) return false;
        const itSt = String(it.currentStatus || '').trim();
        return !FINISHED_ITEM_STATUSES.has(itSt);
      });
    });

    const isReceivedBefore = curStatus === 'Đã có hàng' || curStatus === 'Đã nhận đủ';
    if (!hasActivePR && isReceivedBefore) {
      return { isLocked: false, isAdditionalPurchase: true, curStatus };
    }
    // Chỉ khóa checkbox khi vật tư thực sự nằm trong 1 phiếu YCMH đang xử lý (tránh kẹt các mục đặt thủ công không có YCMH)
    const isLocked = Boolean(hasActivePR);
    return { isLocked, isAdditionalPurchase: false, curStatus };
  }, [purchaseRequests, findItemPurchaseRequest, FINISHED_PR_STATUSES, FINISHED_ITEM_STATUSES, ACTIVE_ITEM_STATUSES]);

  const selectableItems = useMemo(() => filteredData.filter((p: ProjectMaterialPlan) => !isParentRow(p)), [filteredData]);
  const purchasableItems = useMemo(
    () =>
      selectableItems.filter((p: ProjectMaterialPlan) => {
        const pRecord = purchasingMatchMap.get(p.id);
        return !getPurchaseLockInfo(p, pRecord).isLocked;
      }),
    [selectableItems, purchasingMatchMap, getPurchaseLockInfo]
  );
  const isAllSelected = useMemo(
    () => purchasableItems.length > 0 && purchasableItems.every(p => selectedIds.has(p.id)),
    [purchasableItems, selectedIds]
  );

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(purchasableItems.map(p => p.id)));
    }
  };

  const handlePurchaseRequest = async () => {
    // Nếu chưa ở chế độ chọn mua hàng, click nút sẽ bật chế độ chọn vật tư
    if (!isPurchasingMode) {
      setIsPurchasingMode(true);
      showToast('Đã bật chế độ chọn vật tư. Vui lòng tích chọn các mục cần mua hàng rồi nhấn xác nhận!', 'info');
      return;
    }

    // Nếu đã ở chế độ chọn mua hàng nhưng chưa tích chọn mục nào
    if (selectedIds.size === 0) {
      showToast('Vui lòng tích chọn ít nhất 1 mục vật tư để gửi yêu cầu mua hàng!', 'warning');
      return;
    }

    // Mở popup tạo yêu cầu mua hàng đa cấp với các mục đã chọn
    setIsPurchaseRequestModalOpen(true);
  };

  const handleCreatePurchaseRequestSubmit = async (formData: any) => {
    try {
      const created = await api.purchaseRequests.create({
        projectCode: selectedProject || 'COMPANY',
        projectName: selectedProject || 'Dự án',
        creatorId: user?.id,
        creatorName: user?.name || user?.username || 'Nhân sự',
        creatorTitle: (user as any)?.title || user?.role || 'Kỹ thuật',
        checkerId: formData.checkerId,
        checkerName: formData.checkerName,
        checkerTitle: formData.checkerTitle,
        reviewerId: formData.reviewerId,
        reviewerName: formData.reviewerName,
        reviewerTitle: formData.reviewerTitle,
        neededDate: formData.neededDate,
        priority: formData.priority,
        reason: formData.reason,
        note: formData.note,
        status: 'PENDING_CHECK',
        items: formData.items
      });

      // Ghi nhật ký & thông báo
      const targetItems = selectableItems.filter(p => selectedIds.has(p.id));
      const itemNames = targetItems.map(p => `${p.stt} - ${p.jobContent}`).slice(0, 3).join(', ');
      const moreCount = targetItems.length > 3 ? ` và ${targetItems.length - 3} mục khác` : '';
      if (logActivity) {
        logActivity(
          `Lập Yêu cầu mua hàng [${created.code}] (${targetItems.length} mục): ${itemNames}${moreCount} - Chờ ${formData.checkerName || 'Chỉ huy trưởng'} kiểm tra`,
          selectedProject || 'Dự án'
        );
      }

      if (addNotification) {
        const projObj = (useRealtimeStore.getState().projects || []).find(p => p.code === selectedProject || p.id === selectedProject);
        const projTitle = projObj?.name || selectedProject || 'Dự án';
        const notifTitle = `Yêu cầu mua hàng mới: ${projTitle}`;
        const notifMsg = `${user?.name || user?.username} đã lập yêu cầu mua hàng ${created.code} (${targetItems.length} mục vật tư). Cần bạn kiểm tra phê duyệt.`;
        const notifLink = `/projects/${encodeURIComponent(projObj?.id || selectedProject || '')}/cost-plan?tab=TECH&highlight=${encodeURIComponent(created.code)}`;
        await addNotification({
          title: notifTitle,
          message: notifMsg,
          type: 'material_update',
          icon: 'shopping_cart',
          link: notifLink,
        });
        const recipientIds = [formData.checkerId, formData.reviewerId].filter((id): id is string => Boolean(id));
        if (recipientIds.length > 0) {
          await pushToUsers(recipientIds, notifTitle, notifMsg, {
            type: 'material_update',
            icon: 'shopping_cart',
            link: notifLink,
          });
        }
      }

      setPurchaseRequests(prev => [created, ...prev]);
      broadcastPurchasingUpdate();
      setSelectedIds(new Set());
      setIsPurchasingMode(false);
      showToast(`Đã gửi yêu cầu mua hàng ${created.code} thành công! Đang chờ kiểm tra và phê duyệt.`, 'success');
    } catch (err: any) {
      console.error('Lỗi khi lập yêu cầu mua hàng:', err);
      showToast(err.message || 'Lỗi khi gửi yêu cầu mua hàng!', 'error');
    }
  };

  const handleApprovePurchaseByChecker = async (req: PurchaseRequest, note?: string) => {
    try {
      const nowIso = new Date().toISOString();
      const actorName = user?.name || user?.username || 'Người kiểm tra';
      const nextItems = (req.items || []).map((it: any) =>
        ['', 'Chưa đặt hàng', 'Chờ kiểm tra'].includes(it.currentStatus || '')
          ? { ...it, currentStatus: 'Chờ duyệt', updatedBy: actorName, updatedAt: nowIso }
          : it
      );
      const updated = await api.purchaseRequests.update(req.id, {
        version: req.version,
        status: 'CHECKED_WAITING_APPROVAL',
        items: nextItems,
      }, {
        action: 'Xác nhận kiểm tra kỹ thuật',
        actorId: user?.id,
        actorName: user?.name || user?.username || 'Người kiểm tra',
        actorRole: (user as any)?.title || user?.role || 'Kỹ thuật',
        timestamp: nowIso,
        note: note || 'Kỹ thuật đạt chuẩn, đề xuất Lãnh đạo phê duyệt mua hàng'
      });

      if (logActivity) {
        logActivity(
          `Kiểm tra đạt chuẩn Yêu cầu mua hàng [${req.code}] - Chờ ${req.reviewerName || 'Lãnh đạo'} duyệt`,
          req.projectCode || selectedProject || 'Dự án'
        );
      }

      if (addNotification) {
        await addNotification({
          title: `Yêu cầu mua hàng đã kiểm tra: ${req.projectCode || selectedProject}`,
          message: `${user?.name || user?.username} đã xác nhận kiểm tra đơn ${req.code}. Chờ Lãnh đạo duyệt mua.`,
          type: 'material_update'
        });
      }

      setPurchaseRequests(prev => prev.map(r => r.id === req.id ? updated : r));
      emitPurchaseRequestUpdated({ requestId: req.id, projectCode: req.projectCode, status: 'CHECKED_WAITING_APPROVAL', version: updated?.version });
      showToast(`Đã xác nhận kiểm tra đơn ${req.code} thành công! Đã chuyển tiếp Lãnh đạo phê duyệt.`, 'success');
    } catch (err: any) {
      showToast('Lỗi khi duyệt kiểm tra: ' + err.message, 'error');
      throw err;
    }
  };

  const handleApprovePurchaseByReviewer = async (req: PurchaseRequest, note?: string) => {
    try {
      const nowIso = new Date().toISOString();
      const actorName = user?.name || user?.username || 'Lãnh đạo';
      const nextItems = (req.items || []).map((it: any) =>
        !['Đã có hàng', 'Từ chối'].includes(it.currentStatus || '')
          ? { ...it, currentStatus: 'Đang đặt hàng', updatedBy: actorName, updatedAt: nowIso }
          : it
      );
      const updated = await api.purchaseRequests.update(req.id, {
        version: req.version,
        status: 'APPROVED',
        items: nextItems,
      }, {
        action: 'Lãnh đạo phê duyệt mua hàng',
        actorId: user?.id,
        actorName: user?.name || user?.username || 'Lãnh đạo',
        actorRole: (user as any)?.title || user?.role || 'Lãnh đạo',
        timestamp: nowIso,
        note: note || 'Đã đồng ý phê duyệt mua hàng theo đề xuất'
      });

      // Tự động cập nhật trạng thái các vật tư liên quan thành "Đang đặt hàng" khi Lãnh đạo phê duyệt
      if (req.items && req.items.length > 0) {
        for (const item of req.items) {
          if (item.id) {
            await onUpdateMaterial(item.id, { orderedStatus: 'Đang đặt hàng' });
          }
        }
      }

      if (logActivity) {
        logActivity(
          `Lãnh đạo duyệt Yêu cầu mua hàng [${req.code}] (${req.items?.length || 0} mục) - Chuyển bộ phận Đặt hàng`,
          req.projectCode || selectedProject || 'Dự án'
        );
      }

      if (addNotification) {
        await addNotification({
          title: `Đã duyệt Yêu cầu mua hàng: ${req.code}`,
          message: `Lãnh đạo đã phê duyệt mua hàng cho đơn ${req.code} (${req.items?.length || 0} mục vật tư).`,
          type: 'material_update'
        });
      }

      setPurchaseRequests(prev => prev.map(r => r.id === req.id ? updated : r));
      emitPurchaseRequestUpdated({ requestId: req.id, projectCode: req.projectCode, status: 'APPROVED', version: updated?.version });
      showToast(`Đã phê duyệt mua hàng đơn ${req.code}! Trạng thái vật tư đã chuyển sang "Đang đặt hàng".`, 'success');
    } catch (err: any) {
      showToast('Lỗi khi phê duyệt mua hàng: ' + err.message, 'error');
      throw err;
    }
  };

  const handleRejectPurchase = async (req: PurchaseRequest, note?: string) => {
    try {
      const nowIso = new Date().toISOString();
      const actorName = user?.name || user?.username || 'Người duyệt';
      const nextItems = (req.items || []).map((it: any) =>
        it.currentStatus !== 'Đã có hàng'
          ? { ...it, currentStatus: 'Từ chối', updatedBy: actorName, updatedAt: nowIso }
          : it
      );
      const updated = await api.purchaseRequests.update(req.id, {
        version: req.version,
        status: 'REJECTED',
        items: nextItems,
      }, {
        action: 'Từ chối yêu cầu mua hàng',
        actorId: user?.id,
        actorName: user?.name || user?.username || 'Người duyệt',
        actorRole: (user as any)?.title || user?.role || 'Lãnh đạo',
        timestamp: nowIso,
        note: note || 'Từ chối yêu cầu mua hàng'
      });

      if (logActivity) {
        logActivity(
          `Từ chối Yêu cầu mua hàng [${req.code}]: ${note || 'Không duyệt'}`,
          req.projectCode || selectedProject || 'Dự án'
        );
      }

      // Cập nhật trạng thái vật tư thành "Chưa đặt hàng" khi bị từ chối
      if (req.items && req.items.length > 0) {
        for (const item of req.items) {
          if (item.id) {
            await onUpdateMaterial(item.id, { orderedStatus: 'Từ chối' });
          }
        }
      }

      setPurchaseRequests(prev => prev.map(r => r.id === req.id ? updated : r));
      showToast(`Đã từ chối đơn yêu cầu mua hàng ${req.code}!`, 'warning');
    } catch (err: any) {
      showToast('Lỗi khi từ chối yêu cầu: ' + err.message, 'error');
    }
  };

  const handleConfirmGoodsReceipt = async (req: PurchaseRequest, receiptData: GoodsReceiptConfirmationData) => {
    try {
      const receivedItems = receiptData.items.filter(it => it.selected && Number(it.receivedQuantity || 0) > 0);
      if (receivedItems.length === 0) {
        showToast?.('Vui lòng chọn ít nhất 1 vật tư có số lượng thực nhận > 0', 'warning');
        return;
      }
      const payloadItems = receivedItems.map(it => ({
        id: it.id,
        receivedQuantity: Number(it.receivedQuantity || 0),
        specs: it.specs || '',
        note: it.note || '',
      }));

      await confirmPurchaseGoodsReceiptRpc({
        requestId: req.id,
        expectedVersion: req.version,
        receivedDate: receiptData.receivedDate,
        warehouseMode: receiptData.warehouseMode || 'project_direct',
        note: receiptData.receiverNote || `Đã nhận hàng ngày ${receiptData.receivedDate}`,
        items: payloadItems,
      });

      for (const item of receivedItems) {
        if (item.id) {
          try {
            await onUpdateMaterial(item.id, {
              orderedStatus: 'Đã có hàng',
              notes: [item.specs, item.note].filter(Boolean).join(' | ') || undefined,
            });
          } catch (_) {}
        }
        const qty = Number(item.receivedQuantity || 0);
        if (qty > 0) {
          const uniq = `${item.id?.slice(0, 6) || 'VT'}-${Date.now().toString().slice(-4)}`;
          const companyId = (user as any)?.companyId || (user as any)?.company_id || '00000000-0000-0000-0000-000000000001';
          const pPlan = data.find(d => d.id === item.id) as any;
          const pPurch = purchasingData.find(p => p.materialPlanId === item.id) as any;
          const unitPrice = Number(pPurch?.unitPrice || pPlan?.unitPrice || 0);
          const totalAmount = qty * unitPrice;
          const supplierName = pPurch?.supplier || pPlan?.supplier || '';
          const basePayload = {
            name: item.name,
            unit: item.unit || 'Cái',
            initialStock: 0,
            totalImport: qty,
            totalExport: 0,
            currentStock: qty,
            status: 'Đã có hàng',
            specs: item.specs || '',
            unitPrice,
            supplier: supplierName,
            companyId,
            notes: [item.note, `Từ YCMH: ${req.code}`].filter(Boolean).join(' | '),
          };
          const { useRealtimeStore } = await import('../../services/realtimeStore');
          const store = useRealtimeStore.getState();

          // Nhập vào Kho dự án + ghi giao dịch Nhập kho (Tổng kho sẽ tự hiển thị theo dự án)
          try {
            console.log('[Nhận hàng -> Nhập kho] adding material:', { ...basePayload, code: `${req.code}-${uniq}`, projectCode: req.projectCode });
            const matCode = `VT-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
            const projMat = await store.addMaterial({
              ...basePayload,
              code: matCode,
              projectCode: req.projectCode,
              projectName: req.projectName || req.projectCode,
            } as any);
            console.log('[Nhận hàng -> Nhập kho] addMaterial result:', projMat);
            const resolvedMatId =
              (projMat as any)?.id ||
              useRealtimeStore.getState().materials.find((m) => m.code === matCode)?.id ||
              '';
            const txPayload = {
              materialId: resolvedMatId,
              materialCode: matCode,
              materialName: item.name,
              sourceOrProject: req.projectCode,
              type: 'IMPORT',
              quantity: qty,
              unit: item.unit || 'Cái',
              unitPrice,
              totalAmount,
              supplier: supplierName,
              specs: item.specs || '',
              date: receiptData.receivedDate,
              companyId,
              notes: [item.specs, item.note, `Nhập từ YCMH: ${req.code}`].filter(Boolean).join(' | '),
            };
            console.log('[Nhận hàng -> Nhập kho] adding inventoryTransaction:', txPayload);
            const txRes = await store.addInventoryTransaction(txPayload as any);
            console.log('[Nhận hàng -> Nhập kho] addInventoryTransaction result:', txRes);
          } catch (err) { console.error('[Nhận hàng -> Nhập kho] Project warehouse import error:', err); }
        }
      }

      await fetchPurchaseRequests();
      broadcastPurchasingUpdate();
      try {
        const { useRealtimeStore } = await import('../../services/realtimeStore');
        await Promise.all([
          useRealtimeStore.getState().fetchMaterials(),
          useRealtimeStore.getState().fetchTasks(),
        ]);
      } catch (_) {}
      showToast?.('Đã xác nhận nhận hàng, cập nhật trạng thái "Đã có hàng" và nhập Kho dự án + Kho chung!', 'success');
    } catch (err: any) {
      console.error('handleConfirmGoodsReceipt error:', err);
      showToast?.(`Lỗi khi xác nhận nhận hàng & nhập kho: ${err?.message || err?.details || 'Không rõ nguyên nhân'}`, 'error');
    }
  };

  const handleMarkPurchaseOrdered = async (req: PurchaseRequest, confirmData?: PurchaseOrderConfirmationData) => {
    try {
      const nowIso = new Date().toISOString();
      const updatedAuditNote = confirmData?.supplierNote 
        ? `Đã đặt hàng NCC - Ghi chú: ${confirmData.supplierNote}` 
        : 'Đã hoàn tất đặt hàng với nhà cung cấp';

      // Tạo map khối lượng thực mua, đơn giá, VAT và ngày có hàng theo từng item
      const itemConfirmMap = new Map<string, {
        selected?: boolean;
        actualVolume: number;
        unitPrice?: number;
        preVatAmount?: number;
        vatRate?: number;
        vatAmount?: number;
        totalAmount?: number;
        paidAmount?: number;
        expectedDate?: string;
        supplierNote?: string;
        docType?: string;
        attachmentUrl?: string;
        attachmentName?: string;
      }>();
      if (confirmData?.items && confirmData.items.length > 0) {
        confirmData.items.forEach(ci => {
          itemConfirmMap.set(ci.id, ci);
        });
      }

      const updatedReqItems = (req.items || []).map(it => {
        const ci = itemConfirmMap.get(it.id);
        if ((confirmData?.items && confirmData.items.length > 0 && !ci) || (ci && ci.selected === false)) {
          return { ...it, currentStatus: (it as any).currentStatus || 'Chưa đặt hàng' };
        }
        const orderedQty = Number(ci?.actualVolume ?? it.quantity ?? 0);
        const supName = ci?.supplierNote || (it as any).supplierName || (it as any).supplierNote || '';
        return {
          ...it,
          currentStatus: 'Đang giao hàng',
          actualVolume: orderedQty,
          orderedQuantity: orderedQty,
          remainingQuantity: orderedQty,
          supplierName: supName,
          unitPrice: Number(ci?.unitPrice ?? (it as any).unitPrice ?? 0),
          vatPercent: Number(ci?.vatRate ?? (it as any).vatPercent ?? 0),
          totalAmount: Number(ci?.totalAmount ?? (it as any).totalAmount ?? 0),
          paidAmount: Number(ci?.paidAmount ?? (it as any).paidAmount ?? 0),
          expectedDate: ci?.expectedDate || (it as any).expectedDate,
          supplierNote: supName,
          note: supName,
          docType: ci?.docType || (it as any).docType,
          attachmentUrl: ci?.attachmentUrl || (it as any).attachmentUrl,
          attachmentName: ci?.attachmentName || (it as any).attachmentName,
        };
      });

      const updated = await api.purchaseRequests.update(req.id, {
        version: req.version,
        status: 'ORDERED',
        items: updatedReqItems,
      }, {
        action: 'Đã đặt hàng với nhà cung cấp',
        actorId: user?.id,
        actorName: user?.name || user?.username || 'Bộ phận mua hàng',
        actorRole: (user as any)?.title || user?.role || 'Mua hàng',
        timestamp: nowIso,
        note: updatedAuditNote
      });

      // Cập nhật trạng thái vật tư thành "Đang giao hàng" và đồng bộ KHỐI LƯỢNG THỰC MUA vào tiến độ hàng hóa
      if (req.items && req.items.length > 0) {
        for (const item of req.items) {
          if (item.id) {
            const confirmedItem = itemConfirmMap.get(item.id);
            if ((confirmData?.items && confirmData.items.length > 0 && !confirmedItem) || (confirmedItem && confirmedItem.selected === false)) continue;
            const actualVolume = confirmedItem ? confirmedItem.actualVolume : Number(item.quantity || 0);
            const expDate = confirmedItem?.expectedDate || confirmData?.expectedDate || req.neededDate;

            // 1. Cập nhật vào Kế hoạch vật tư (Tiến độ hàng hóa)
            const materialUpdatePayload: Partial<ProjectMaterialPlan> = {
              orderedStatus: 'Đang giao hàng',
              orderedVolume: actualVolume
            };
            if (expDate) {
              materialUpdatePayload.expectedDate = expDate;
            }
            await onUpdateMaterial(item.id, materialUpdatePayload);

            // 2. Đồng bộ sang tab Thanh toán (FINANCE / ProjectPurchasing) nếu có liên kết
            const pRecord = findPurchasingMatch({ id: item.id, stt: item.stt, jobContent: item.name } as any) || purchasingData.find(
              (p) => (p.materialPlanId && p.materialPlanId === item.id) || (p.stt === item.stt && p.projectCode === req.projectCode)
            );
            if (pRecord && onUpdatePurchasing) {
              const pUpdates: Partial<ProjectPurchasing> = {
                orderStatus: 'Đang giao hàng',
                volumeOrder: actualVolume
              };
              // Tính lại thành tiền bán nếu có đơn giá
              if (pRecord.unitPrice && pRecord.unitPrice > 0) {
                const totalAmount = actualVolume * pRecord.unitPrice;
                pUpdates.totalAmount = totalAmount;
                if (pRecord.prepayPercent) {
                  pUpdates.prepayAmount = Math.round((totalAmount * pRecord.prepayPercent) / 100);
                  pUpdates.remainingAmount = totalAmount - pUpdates.prepayAmount;
                }
              }
              await onUpdatePurchasing(pRecord.id, pUpdates);
            }
          }
        }
      }

      if (logActivity) {
        logActivity(
          `Xác nhận đặt hàng & cập nhật khối lượng thực mua cho đơn [${req.code}]`,
          req.projectCode || selectedProject || 'Dự án'
        );
      }

      setPurchaseRequests(prev => prev.map(r => r.id === req.id ? updated : r));
      showToast(`Đã cập nhật đơn ${req.code} và đồng bộ khối lượng thực mua vào Tiến độ hàng hóa!`, 'success');
    } catch (err: any) {
      showToast('Lỗi khi cập nhật đặt hàng: ' + err.message, 'error');
      throw err;
    }
  };

  const handleDeleteDoc = (planId: string, docType: string) => {
    const plan = data.find(p => p.id === planId);
    if (!plan) return;
    const models = decodeModels(plan.issueContent);
    // Remove all docs matching this type
    const newModels = models.map(m => ({
      ...m,
      docs: m.docs.filter(d => {
        const lower = (d.text || '').toLowerCase();
        if (docType === 'CO' && (lower.includes('co') || lower.includes('c/o'))) return false;
        if (docType === 'CQ' && (lower.includes('cq') || lower.includes('c/q'))) return false;
        if (docType === 'PCCC' && (lower.includes('pccc') || lower.includes('phòng cháy'))) return false;
        if (docType === 'STAMP' && (lower.includes('tem') || lower.includes('kiểm định') || lower.includes('stamp') || lower.includes('tkd'))) return false;
        if (!['CO', 'CQ', 'PCCC', 'STAMP'].includes(docType) && d.text === docType) return false;
        return true;
      })
    }));
    handleFastDocSubmit(newModels);
    setFastDocType(null);
  };

  const handleDocBadgeClick = (plan: any, type: string) => {
    setFastDocModels(decodeModels(plan.issueContent));
    setDocModalPlanId(plan.id);
    setFastDocType(type);
  };

  const handleFastDocSubmit = (newModels: ModelEntry[]) => {
    if (!docModalPlanId) return;
    const plan = data.find(p => p.id === docModalPlanId);
    if (!plan) return;

    const hasFileFor = (keywords: string[]) => newModels.some(m => m.docs.some(d => {
      const lowerText = d.text.toLowerCase();
      return keywords.some(k => lowerText.includes(k)) && d.fileUrls && d.fileUrls.length > 0;
    }));

    const docCo = hasFileFor(['c/o', 'co']);
    const docCq = hasFileFor(['c/q', 'cq']);
    const docFireInspection = hasFileFor(['pccc', 'phòng cháy']);
    const docStamp = hasFileFor(['tem', 'kiểm định', 'stamp', 'tkd']);

    const payload = {
      ...plan,
      issueContent: `${getIssueContentText(plan.issueContent)} [DOC-DATA] ${encodeModels(newModels)}`,
      docCo,
      docCq,
      docFireInspection,
    };
    
    onUpdateMaterial(plan.id, payload);
    setFastDocType(null);
  };

  const startEditing = (id: string, field: string, value: any, isPurchasing = false) => {
    if (userRole === 'engineer') return;
    setEditingCell({ id, field, isPurchasing });
    
    let finalTemp = value === undefined || value === null ? '' : value;
    if (field === 'issueContent') finalTemp = getIssueContentText(value);
    setTempValue(finalTemp);
  };

  const saveEditing = (plan: ProjectMaterialPlan, pRecord?: ProjectPurchasing) => {
    if (!editingCell) return;
    const { id, field, isPurchasing } = editingCell;

    // Kiểm tra nếu giá trị không hề thay đổi thì thoát ngay, không cập nhật gì
    if (isPurchasing) {
      const activeRecord = pRecord;
      if (activeRecord) {
        const origVal = (activeRecord as any)[field];
        if (field === 'notes') {
          const cleanCur = String(origVal || '').replace(/(\[order:[\d.]+\]|\[section\]|\[contractor\]|\[owner\])/gi, '').trim();
          const cleanNew = String(tempValue || '').trim();
          if (cleanCur === cleanNew) { setEditingCell(null); return; }
        } else if (['volumeOrder', 'unitPrice', 'vatRate', 'prepayPercent', 'prepayAmount', 'costPaidAmount'].includes(field as string)) {
          if (
            origVal !== undefined &&
            origVal !== null &&
            Number(tempValue === '' ? 0 : tempValue) === Number(origVal)
          ) {
            setEditingCell(null);
            return;
          }
        } else {
          if (String(tempValue ?? '').trim() === String(origVal ?? '').trim()) { setEditingCell(null); return; }
        }
      }
    } else {
      if (field === 'notes') {
        const cleanCur = String(cleanTechNotes(plan.notes) || '').trim();
        const cleanNew = String(tempValue || '').trim();
        if (cleanCur === cleanNew) { setEditingCell(null); return; }
      } else {
        const origVal = (plan as any)[field];
        if (String(tempValue ?? '').trim() === String(origVal ?? '').trim()) { setEditingCell(null); return; }
      }
    }

    let finalValue = tempValue;

    if (isPurchasing) {
      const activeRecord = pRecord || {
        id: plan.id,
        materialPlanId: plan.id,
        projectCode: plan.projectCode,
        stt: plan.stt,
        content: plan.jobContent,
        unit: plan.unit,
        volumeContract: plan.contractVolume || 0,
        volumeOrder: plan.contractVolume || 0,
        unitPrice: (plan as any).unitPrice || 0,
        vatRate: (plan as any).vatRate !== undefined ? (plan as any).vatRate : 10,
        vatAmount: 0,
        totalAmount: (plan as any).totalAmount || 0,
        prepayPercent: 0,
        prepayAmount: 0,
        remainingAmount: 0,
        orderStatus: 'Chưa đặt hàng',
        contractStatus: 'Đã có phụ lục',
        invoiceStatus: 'Chưa xuất'
      } as ProjectPurchasing;

      if (field === 'notes') {
        const finalNotes = String(activeRecord.notes || '');
        const existingTags = finalNotes.match(/(\[order:[\d.]+\]|\[section\]|\[contractor\]|\[owner\])/gi) || [];
        finalValue = [...existingTags, typeof tempValue === 'string' ? tempValue.trim() : tempValue].filter(Boolean).join(' | ');
      } else if (field === 'volumeOrder' || field === 'unitPrice' || field === 'vatRate' || field === 'prepayPercent' || field === 'prepayAmount' || field === 'costPaidAmount') {
        finalValue = Number(tempValue || 0);
      }
      
      let updatePayload: Partial<ProjectPurchasing> = { [field]: finalValue };
      
      // Auto-calculate VAT & Total
      if (field === 'volumeOrder' || field === 'unitPrice' || field === 'vatRate') {
        const vol =
          field === 'volumeOrder'
            ? Number(finalValue)
            : (activeRecord.volumeOrder !== undefined && Number(activeRecord.volumeOrder) > 0
                ? Number(activeRecord.volumeOrder)
                : Number(plan.contractVolume || activeRecord.volumeContract || 0));
        const price = field === 'unitPrice' ? Number(finalValue) : Number(activeRecord.unitPrice || 0);
        const rate =
          field === 'vatRate'
            ? Number(finalValue)
            : (activeRecord.vatRate !== undefined && activeRecord.vatRate !== null
                ? Number(activeRecord.vatRate)
                : 10);

        const vat = Math.round(vol * price * rate / 100);
        const total = Math.round(vol * price * (1 + rate / 100));

        updatePayload.vatAmount = vat;
        updatePayload.totalAmount = total;
        updatePayload.remainingAmount = total - (activeRecord.prepayAmount || 0);
      } else if (field === 'prepayAmount') {
        const prepay = Number(finalValue);
        const total = activeRecord.totalAmount || 0;
        updatePayload.remainingAmount = total - prepay;
        if (total > 0) {
          updatePayload.prepayPercent = Number(((prepay / total) * 100).toFixed(2));
        }
      } else if (field === 'prepayPercent') {
        const pct = Number(finalValue);
        const total = activeRecord.totalAmount || 0;
        const prepay = Math.round(total * pct / 100);
        updatePayload.prepayAmount = prepay;
        updatePayload.remainingAmount = total - prepay;
      }

      onUpdatePurchasing(activeRecord.id, updatePayload);
    } else {
      let finalNotes = String(plan.notes || '');
      const currentTech = getTechNote(finalNotes);
      const currentDoc = getDocNote(finalNotes);
      const currentFile = getDocFileName(finalNotes);

      if (field === 'notes') {
        const existingTags = finalNotes.match(/(\[order:[\d.]+\]|\[section\]|\[contractor\]|\[owner\])/gi) || [];
        const techStatusTag = finalNotes.match(/\[tech-status:[^\]]+\]/gi)?.[0] || '';
        const threadIdx = finalNotes.indexOf('[THREAD:');
        const threadTag = threadIdx !== -1 ? finalNotes.slice(threadIdx).trim() : '';

        let updatedNote = [...existingTags, typeof tempValue === 'string' ? tempValue.trim() : tempValue].filter(Boolean).join(' | ');
        if (techStatusTag) updatedNote = `${updatedNote} ${techStatusTag}`.trim();
        if (threadTag) updatedNote = `${updatedNote} ${threadTag}`.trim();
        
        if (subTab === 'DOCS') {
           finalValue = `${currentTech} [DOC-NOTE] ${updatedNote} [DOC-FILENAME] ${currentFile}`;
        } else {
           finalValue = `${updatedNote} [DOC-NOTE] ${currentDoc} [DOC-FILENAME] ${currentFile}`;
        }
      } else if (field === 'fileName') {
        finalValue = `${currentTech} [DOC-NOTE] ${currentDoc} [DOC-FILENAME] ${typeof tempValue === 'string' ? tempValue.trim() : tempValue}`;
        
      } else if (field === 'contractVolume' || field === 'orderedVolume') {
        finalValue = Number(tempValue || 0);
      } else if (field === 'docCo' || field === 'docCq' || field === 'docFireInspection' || field === 'dispatchToSite') {
        finalValue = tempValue === true || tempValue === 'true' || tempValue === 'Có';
      } else if (field === 'issueContent') {
        const existingDocData = getIssueContentData(plan.issueContent);
        const newText = typeof tempValue === 'string' ? tempValue.trim() : tempValue;
        finalValue = existingDocData ? `${newText} [DOC-DATA] ${existingDocData}` : newText;
      }
      onUpdateMaterial(id, { [field === 'fileName' ? 'notes' : field]: finalValue });
    }
    setEditingCell(null);
  };

  const groupedData = useMemo(() => {
    // Synthesize missing parent section headers if any child items exist (e.g. 33.1 without 33)
    const sttSet = new Set(filteredData.map(t => `${t.projectCode || ''}:::${String(t.stt || '').trim()}`));
    const missingParents: any[] = [];
    filteredData.forEach(t => {
      if (missingParents.length >= 30) return;
      const stt = String(t.stt || '').trim();
      if (stt.includes('.')) {
        const parts = stt.split('.');
        parts.pop();
        const parentStt = parts.join('.');
        const parentKey = `${t.projectCode || ''}:::${parentStt}`;
        if (parentStt && !sttSet.has(parentKey)) {
          sttSet.add(parentKey);
          let synthName = '';
          const parentItem: any = data.find((d: any) => d.projectCode === t.projectCode && String(d.stt || '').trim() === parentStt) ||
            tasks.find((d: any) => d.projectCode === t.projectCode && String(d.stt || '').trim() === parentStt);
          if (parentItem && (parentItem.content || parentItem.jobContent || parentItem.name)) {
            synthName = parentItem.content || parentItem.jobContent || parentItem.name || '';
          } else if ((t as any).sectionName && (t as any).sectionName.trim()) {
            synthName = (t as any).sectionName;
          } else {
            const siblingWithSection: any = data.find((d: any) => d.projectCode === t.projectCode && (String(d.stt || '').startsWith(parentStt + '.') || String(d.stt || '').trim() === parentStt) && (d.sectionName || d.content || d.jobContent || d.name)) ||
              tasks.find((d: any) => d.projectCode === t.projectCode && (String(d.stt || '').startsWith(parentStt + '.') || String(d.stt || '').trim() === parentStt) && (d.sectionName || (d as any).content || (d as any).jobContent || d.name));
            if (siblingWithSection && siblingWithSection.sectionName && siblingWithSection.sectionName.trim()) {
              synthName = siblingWithSection.sectionName;
            } else {
              synthName = `HẠNG MỤC ${parentStt}`;
            }
          }

          missingParents.push({
            id: `synth_mat_${parentStt}`,
            stt: parentStt,
            jobContent: synthName,
            content: synthName,
            name: synthName,
            projectCode: t.projectCode,
            parentId: t.parentId,
            isSec: true,
            notes: '[section]'
          });
        }
      }
    });

    // Build tree globally exactly like TaskManagementPage
    const map = new Map<string, any>();
    const roots: any[] = [];

    const fullTasks = [...missingParents, ...filteredData];

    // Initialize map
    fullTasks.forEach((t) => map.set(t.id, { ...t, children: [] }));

    const sttToItemMap = new Map<string, any>();
    fullTasks.forEach((t) => {
      if (t.stt) sttToItemMap.set(`${t.projectCode || ''}:::${String(t.stt).trim()}`, t);
    });

    // Resolve parent: dùng đúng logic của tab Tiến độ (TaskManagementPage) để hai tab luôn đồng bộ
    const orderTagOf = (notes?: string): number => {
      const m = String(notes || '').match(/\[order:([\d.]+)\]/);
      return m ? parseFloat(m[1]) : -1; // dòng tổng hợp (không có thẻ) đứng đầu như bên Tiến độ
    };
    const orderedFull = [...fullTasks]
      .map((t, i) => ({ t, i }))
      .sort((a, b) => {
        const sttDiff = compareTaskStt(a.t.stt, b.t.stt);
        if (sttDiff !== 0) return sttDiff;
        const d = orderTagOf(a.t.notes) - orderTagOf(b.t.notes);
        return d !== 0 ? d : a.i - b.i;
      })
      .map((x) => x.t);

    const isMajorSection = (node: any) => {
      const stt = String(node?.stt || '').trim();
      const romanRegex = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i;
      return /^[A-Z]{1,2}$/i.test(stt) || romanRegex.test(stt);
    };

    const resolveParentIdGlobal = (item: any, idx: number) => {
      // 0. Mục lớn (A, B, I, II...) luôn là gốc
      if (isMajorSection(item)) return undefined;

      const stt = String(item.stt || '').trim();

      // 1. STT có dấu chấm: tìm ngược lên dòng cha gần nhất trong cùng dự án, không vượt qua mục lớn
      if (stt.includes('.')) {
        const parts = stt.split('.');
        while (parts.length > 1) {
          parts.pop();
          const parentStt = parts.join('.');
          const isSubParent = parentStt.includes('.');
          for (let j = idx - 1; j >= 0; j--) {
            const prev = orderedFull[j];
            if ((prev.projectCode || '') !== (item.projectCode || '')) continue;
            if (isMajorSection(prev)) break;
            if (prev.id !== item.id && (isSubParent || isParentRow(prev)) && String(prev.stt || '').trim() === parentStt) {
              return prev.id;
            }
          }
          const synthParent = missingParents.find(
            (mp) => (mp.projectCode || '') === (item.projectCode || '') && String(mp.stt || '').trim() === parentStt
          );
          if (synthParent && map.has(synthParent.id)) return synthParent.id;
        }
      }

      // 1.5. Nếu STT có dấu chấm (vd: 2.1, 3.2), ưu tiên ghép vào dòng cha có STT tiền tố tương ứng (vd: 2, 3) trước khi dùng parentId lưu sẵn
      if (stt.includes('.')) {
        const parentStt = stt.slice(0, stt.lastIndexOf('.')).trim();
        const isSubParent = parentStt.includes('.');
        const itemSec = String(item.sectionName || '').trim().toLowerCase();
        if (itemSec) {
          const matchedBySec = orderedFull.find((x: any) =>
            (x.projectCode || '') === (item.projectCode || '') &&
            x.id !== item.id &&
            (isSubParent || isParentRow(x)) &&
            String(x.stt || '').trim() === parentStt &&
            map.has(x.id) &&
            (String(x.jobContent || x.name || '').trim().toLowerCase().includes(itemSec) ||
              itemSec.includes(String(x.jobContent || x.name || '').trim().toLowerCase()) ||
              String(x.sectionName || '').trim().toLowerCase() === itemSec)
          );
          if (matchedBySec) return matchedBySec.id;
        }
        for (let j = idx - 1; j >= 0; j--) {
          const prev = orderedFull[j];
          if ((prev.projectCode || '') !== (item.projectCode || '')) continue;
          if (isMajorSection(prev)) break;
          if (prev.id !== item.id && (isSubParent || isParentRow(prev)) && String(prev.stt || '').trim() === parentStt && map.has(prev.id)) {
            return prev.id;
          }
        }
        // Nếu parentStt đã có tiền tố chữ/La Mã (vd: A.5, I.2) thì tìm toàn cục trong cùng dự án (duy nhất, không thể nhầm sang C.5)
        if (/^[A-Z]/i.test(parentStt)) {
          const exactScopedParent = orderedFull.find((x: any) =>
            (x.projectCode || '') === (item.projectCode || '') &&
            x.id !== item.id &&
            String(x.stt || '').trim() === parentStt &&
            map.has(x.id)
          );
          if (exactScopedParent) return exactScopedParent.id;
        }
      }

      // 2. parentId lưu sẵn nếu hợp lệ và không mâu thuẫn
      if (item.parentId && item.parentId !== item.id && map.has(item.parentId)) {
        const parent = map.get(item.parentId);
        if ((parent?.projectCode || '') === (item.projectCode || '')) {
          if (isMajorSection(parent)) return item.parentId;
          const isItemInt = /^\d+$/.test(stt);
          const isParentInt = /^\d+$/.test(String(parent?.stt || '').trim());
          if (!(isItemInt && isParentInt && stt !== String(parent?.stt || '').trim())) {
            return item.parentId;
          }
        }
      }

      // 3. Khớp sectionName với một dòng tiêu đề cùng dự án
      if (item.sectionName && String(item.sectionName).trim().length > 0) {
        const secName = String(item.sectionName).trim().toLowerCase();
        const secHeader = orderedFull.find((x: any) =>
          (x.projectCode || '') === (item.projectCode || '') &&
          x.id !== item.id &&
          isParentRow(x) &&
          (String(x.jobContent || x.name || '').trim().toLowerCase() === secName ||
            String(x.sectionName || '').trim().toLowerCase() === secName ||
            (x.stt && secName.startsWith(String(x.stt).trim().toLowerCase() + ' -')) ||
            (x.stt && secName.startsWith(String(x.stt).trim().toLowerCase() + '.')))
        );
        if (secHeader && map.has(secHeader.id)) return secHeader.id;
      }

      // 4. Dự phòng: mục lớn gần nhất phía trước trong cùng dự án
      for (let j = idx - 1; j >= 0; j--) {
        const prev = orderedFull[j];
        if ((prev.projectCode || '') === (item.projectCode || '') && isMajorSection(prev)) return prev.id;
      }
      return undefined;
    };

    orderedFull.forEach((t: any, idx: number) => {
      const resolvedParentId = resolveParentIdGlobal(t, idx);
      if (resolvedParentId && map.has(resolvedParentId)) {
        map.get(resolvedParentId)!.children.push(map.get(t.id));
      } else {
        roots.push(map.get(t.id));
      }
    });

    let currentSectionKey = '';
    const flattened: any[] = [];

    const flattenTree = (nodes: any[], currentDepth: number = 0, prefix: string = '', visited = new Set<string>()) => {
      if (currentDepth > 15) return; // Safety guard against OOM crash

      const sortedNodes = [...nodes].sort((a, b) => {
        const sttCompare = compareTaskStt(a.stt, b.stt);
        if (sttCompare !== 0) return sttCompare;
        const orderTagValue = (notes?: string): number | null => {
          const m = String(notes || '').match(/\[order:([\d.]+)\]/);
          return m ? parseFloat(m[1]) : null;
        };
        const orderA = orderTagValue(a.notes);
        const orderB = orderTagValue(b.notes);
        if (orderA !== null && orderB !== null && orderA !== orderB) {
          return orderA - orderB;
        }
        const nameComp = (a.jobContent || a.name || '').localeCompare(b.jobContent || b.name || '', 'vi', { numeric: true, sensitivity: 'base' });
        if (nameComp !== 0) return nameComp;
        return String(a.id).localeCompare(String(b.id));
      });

      sortedNodes.forEach((node, idx) => {
        if (!node || !node.id || visited.has(node.id)) return;
        visited.add(node.id);

        const isSec = node.isSec || isParentRow(node);
        if (isSec) {
          currentSectionKey = node.id;
        }

        let displayDepth = currentDepth;
        if (currentDepth === 0 && !isSec && currentSectionKey !== '') {
          displayDepth = 1;
        }

        const currentNum = (idx + 1).toString();
        const computedStt = node.stt || (displayDepth === 1 ? currentNum : (displayDepth > 1 ? `${prefix}.${currentNum}` : currentNum));

        flattened.push({
          ...node,
          isSec: isSec,
          depth: displayDepth,
          computedStt,
          _sectionKey: currentSectionKey || 'Khác'
        });
        if (node.children && node.children.length > 0) {
          flattenTree(node.children, currentDepth + 1, computedStt, visited);
        }
      });
    };

    flattenTree(roots, 0, '');
    return flattened;
  }, [filteredData]);

  const maxSttWidth = React.useMemo(() => {
    let maxLen = 3; // Minimum length 3 for "STT" header
    groupedData.forEach(t => {
      const rawVal = String((t as any).computedStt || t.stt || '').trim();
      const match = rawVal.match(/^[\d.]+/);
      const cleanVal = match ? match[0] : rawVal.split(/[\s\-]/)[0];
      if (cleanVal.length > maxLen) maxLen = cleanVal.length;
    });
    // Khi bật chế độ chọn mua hàng (có checkbox), cần thêm khoảng 22px để hiển thị cả checkbox và số STT không bị che
    const extraForCheckbox = (subTab === 'TECH' && isPurchasingMode) ? 24 : 0;
    const calculated = Math.round(maxLen * 6.8 + 12 + extraForCheckbox);
    return Math.max((subTab === 'TECH' && isPurchasingMode) ? 58 : 34, Math.min(85, calculated));
  }, [groupedData, isPurchasingMode, subTab]);

  const totals = useMemo(() => {
    let sell = 0;
    let cost = 0;
    let costPaid = 0;

    data.forEach((plan) => {
      const vol = Number(plan.contractVolume || 0);
      const unitVal = String(plan.unit || '').trim();
      if (vol === 0 && unitVal === '') return;

      const pRecord = findPurchasingMatch(plan);

      const matchedPR = findItemPurchaseRequest(plan);
      const matchedPRItem = (matchedPR?.request?.items || []).find(
        (it: any) => it.materialPlanId === plan.id || it.id === plan.id || (it.stt && it.stt === plan.stt)
      );
      const effectiveVol = pRecord?.volumeOrder || plan.contractVolume || 0;
      const effectivePrice = pRecord?.unitPrice || (plan as any).unitPrice || 0;
      const effectiveVat = pRecord?.vatRate !== undefined && pRecord?.vatRate !== null ? Number(pRecord.vatRate) : ((plan as any).vatRate !== undefined && (plan as any).vatRate !== null ? Number((plan as any).vatRate) : 10);
      const effectiveVatAmt = effectiveVat === 0 ? 0 : (pRecord?.vatAmount || Math.round(effectiveVol * effectivePrice * effectiveVat / 100));
      const effectiveTotal = pRecord?.totalAmount || (plan as any).totalAmount || (Math.round(effectiveVol * effectivePrice) + effectiveVatAmt);

      const rawPlanPaid = Number(pRecord?.costPaidAmount || 0) > 0 ? Number(pRecord?.costPaidAmount) : Number(pRecord?.prepayAmount || 0);
      const costPaidAmt = Math.max(rawPlanPaid, Number((matchedPRItem as any)?.paidAmount || 0));
      const costAmt = costPaidAmt;

      sell += effectiveTotal;
      cost += costAmt;
      costPaid += costPaidAmt;
    });

    return {
      sell,
      cost,
      costPaid,
      profit: sell - costPaid,
    };
  }, [data, purchasingData]);

  const uncollapsedRows = useMemo(() => {
    return groupedData.filter(plan => plan.isSec || !collapsedSections.has(plan._sectionKey || ''));
  }, [groupedData, collapsedSections]);

  const colSpanCount = useMemo(() => {
    if (subTab === 'TECH') return 10;
    if (subTab === 'DOCS') return 7;
    if (subTab === 'FINANCE') return 21;
    return 10;
  }, [subTab]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {fastDocType && (
        <FastDocModal
          title={`Cập nhật chứng từ ${fastDocType}`}
          docType={fastDocType as any}
          initialModels={fastDocModels}
          onClose={() => setFastDocType(null)}
          onSubmit={handleFastDocSubmit}
          onDelete={() => docModalPlanId && fastDocType && handleDeleteDoc(docModalPlanId, fastDocType)}
        />
      )}

      {/* File Preview Modal */}
      {previewFile && (
        <Modal
          isOpen={!!previewFile}
          onClose={() => setPreviewFile(null)}
          title={previewFile.title}
          icon="description"
          size="lg"
          zIndexClass={MODAL_Z_INDEX.NESTED}
          noPadding
          headerContent={
            <a
              href={previewFile.url}
              download
              className="mr-2 flex items-center gap-1 rounded-none bg-[#002060] px-2.5 py-1 text-xs font-bold text-white shadow-2xs hover:bg-blue-900 transition"
            >
              <span className="material-symbols-outlined text-sm">download</span>
              Tải về
            </a>
          }
        >
          <div className="h-[75vh] bg-slate-100">
            {previewFile.url.match(/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i) ? (
              <div className="flex items-center justify-center h-full p-4">
                <img src={previewFile.url} alt={previewFile.title} className="max-w-full max-h-full object-contain rounded-none shadow" />
              </div>
            ) : (
              <iframe
                src={previewFile.url}
                className="w-full h-full border-0"
                title={previewFile.title}
              />
            )}
          </div>
        </Modal>
      )}

      <datalist id="issueStatus-options">
        <option value="Chưa xử lý" />
        <option value="Đang xử lý" />
        <option value="Đã xử lý" />
        <option value="Cần xác nhận" />
      </datalist>
      <datalist id="issueContent-options">
        <option value="Chưa chốt phương án kỹ thuật" />
        <option value="Sai khác so với thiết kế" />
        <option value="Thiết kế thay đổi" />
        <option value="Hàng về chậm" />
        <option value="Nhà máy trễ tiến độ" />
        <option value="Chờ phê duyệt" />
      </datalist>

      <datalist id="issueStatus-options">
        <option value="Chưa xử lý" />
        <option value="Đang xử lý" />
        <option value="Đã xử lý" />
        <option value="Cần xác nhận" />
      </datalist>
      <datalist id="issueContent-options">
        <option value="Chưa chốt phương án kỹ thuật" />
        <option value="Sai khác so với thiết kế" />
        <option value="Thiết kế thay đổi" />
        <option value="Hàng về chậm" />
        <option value="Nhà máy trễ tiến độ" />
        <option value="Chờ phê duyệt" />
      </datalist>

      {(() => {
        const toolbarEl = (
          <StandardFilterToolbar
          totalCount={selectableItems.length}
          totalCountLabel="vật tư"
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onResetColumnWidths={resetColWidths}
          selectFilters={[
            {
              id: 'parent',
              label: 'Đầu mục',
              value: filterParent,
              onChange: setFilterParent,
              options: parentOptions.map(opt => ({ value: opt.id, label: opt.label })),
              minWidth: 'min-w-[70px]',
              maxWidth: 'max-w-[120px]',
            },
            {
              id: 'unit',
              label: 'ĐVT',
              value: filterUnit,
              onChange: setFilterUnit,
              options: unitOptions.map(u => ({ value: u, label: u === 'all' ? 'Tất cả' : u })),
              minWidth: 'min-w-[50px]',
              maxWidth: 'max-w-[85px]',
            },
            ...((subTab === 'TECH' || subTab === 'FINANCE') ? [{
              id: 'order',
              label: 'Tình trạng',
              value: filterOrder,
              onChange: setFilterOrder,
              options: orderOptions.map(o => ({ value: o, label: o === 'all' ? 'Tất cả' : o })),
              minWidth: 'min-w-[70px]',
              maxWidth: 'max-w-[110px]',
            }] : []),
            ...(subTab === 'TECH' ? [{
              id: 'progress',
              label: 'Trạng thái đặt hàng',
              value: filterProgress,
              onChange: setFilterProgress,
              options: progressOptions.map(p => ({ value: p, label: p === 'all' ? 'Tất cả' : p })),
              minWidth: 'min-w-[70px]',
              maxWidth: 'max-w-[110px]',
            }] : []),
            ...(subTab === 'FINANCE' ? [{
              id: 'model',
              label: 'Mã hiệu / Model',
              value: filterModel,
              onChange: setFilterModel,
              options: modelOptions.map(m => ({ value: m, label: m === 'all' ? 'Tất cả mã hiệu' : m })),
              minWidth: 'min-w-[85px]',
              maxWidth: 'max-w-[130px]',
            }, {
              id: 'origin',
              label: 'Xuất xứ',
              value: filterOrigin,
              onChange: setFilterOrigin,
              options: originOptions.map(o => ({ value: o, label: o === 'all' ? 'Tất cả xuất xứ' : o })),
              minWidth: 'min-w-[80px]',
              maxWidth: 'max-w-[125px]',
            }, {
              id: 'contractStatus',
              label: 'Tình trạng HĐ',
              value: filterContractStatus,
              onChange: setFilterContractStatus,
              options: contractStatusOptions.map(c => ({ value: c, label: c === 'all' ? 'Tất cả' : c })),
              minWidth: 'min-w-[70px]',
              maxWidth: 'max-w-[110px]',
            }, {
              id: 'invoiceStatus',
              label: 'Hóa đơn VAT',
              value: filterInvoiceStatus,
              onChange: setFilterInvoiceStatus,
              options: invoiceStatusOptions.map(i => ({ value: i, label: i === 'all' ? 'Tất cả' : i })),
              minWidth: 'min-w-[70px]',
              maxWidth: 'max-w-[110px]',
            }] : []),
            ...(subTab === 'DOCS' ? [
              {
                id: 'docs',
                label: 'Chứng từ',
                value: filterDocs,
                onChange: setFilterDocs,
                options: docsOptions.map(d => ({ value: d.id, label: d.label })),
                minWidth: 'min-w-[85px]',
                maxWidth: 'max-w-[145px]',
              },
              {
                id: 'model',
                label: 'Mã hiệu / Model',
                value: filterModel,
                onChange: setFilterModel,
                options: modelOptions.map(m => ({ value: m, label: m === 'all' ? 'Tất cả mã hiệu' : m })),
                minWidth: 'min-w-[85px]',
                maxWidth: 'max-w-[130px]',
              },
              {
                id: 'origin',
                label: 'Xuất xứ',
                value: filterOrigin,
                onChange: setFilterOrigin,
                options: originOptions.map(o => ({ value: o, label: o === 'all' ? 'Tất cả xuất xứ' : o })),
                minWidth: 'min-w-[80px]',
                maxWidth: 'max-w-[125px]',
              }
            ] : []),
          ]}
          dateRange={
            subTab === 'TECH'
              ? {
                  label: 'Ngày có hàng',
                  fromDate: filterExpectedDateFrom,
                  toDate: filterExpectedDateTo,
                  onFromChange: setFilterExpectedDateFrom,
                  onToChange: setFilterExpectedDateTo,
                }
              : subTab === 'FINANCE'
              ? {
                  label: 'Ngày thanh toán',
                  fromDate: filterPaymentDateFrom,
                  toDate: filterPaymentDateTo,
                  onFromChange: setFilterPaymentDateFrom,
                  onToChange: setFilterPaymentDateTo,
                }
              : undefined
          }
          onResetFilters={() => {
            setSearchQuery('');
            setFilterParent('all');
            setFilterUnit('all');
            setFilterOrder('all');
            setFilterProgress('all');
            setFilterExpectedDateFrom('');
            setFilterExpectedDateTo('');
            setFilterContractStatus('all');
            setFilterPaymentDateFrom('');
            setFilterPaymentDateTo('');
            setFilterInvoiceStatus('all');
            setFilterDocs('all');
            setFilterModel('all');
            setFilterOrigin('all');
          }}
          actionButtons={
            <>
              {/* Nút Yêu cầu mua hàng (khi ở tab Đặt hàng - TECH) */}
              {subTab === 'TECH' && (
                <div className="flex items-center gap-1 shrink-0">
                  {!isPurchasingMode ? (
                    <div className="relative shrink-0 no-drag-region electron-no-drag" ref={functionMenuRef}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowFunctionMenu(v => !v);
                        }}
                        className="flex items-center justify-center gap-1 bg-primary text-white px-2.5 sm:px-3 h-8 rounded-none text-xs font-bold hover:bg-primary-dark active:scale-95 transition-all shadow-xs whitespace-nowrap cursor-pointer shrink-0 no-drag-region electron-no-drag"
                      >
                        <span>Chức năng</span>
                        <span className="material-symbols-outlined text-[14px]">expand_more</span>
                      </button>
                      {showFunctionMenu && (
                        <div
                          onMouseDown={(e) => e.stopPropagation()}
                          className="absolute right-0 top-full mt-1.5 z-[99999] w-52 rounded-none border border-slate-200 bg-white p-1.5 shadow-2xl animate-in fade-in zoom-in duration-100 no-drag-region electron-no-drag"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowFunctionMenu(false);
                              setIsPurchasingMode(true);
                              setSelectedIds(new Set());
                            }}
                            className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-primary cursor-pointer transition-colors"
                          >
                            <span className="material-symbols-outlined text-[18px] text-primary">add_shopping_cart</span>
                            <span>Tạo phiếu mua hàng</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowFunctionMenu(false);
                              setIsPurchaseRequestListModalOpen(true);
                            }}
                            className="w-full flex items-center justify-between gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-blue-700 hover:bg-blue-50 cursor-pointer transition-colors"
                          >
                            <span className="flex items-center gap-2">
                              <span className="material-symbols-outlined text-[18px] text-blue-600">receipt_long</span>
                              <span>Phiếu mua hàng</span>
                            </span>
                            {(() => {
                              const projReqs = selectedProject ? purchaseRequests.filter(r => r.projectCode === selectedProject) : purchaseRequests;
                              return projReqs.length > 0 ? (
                                <span className="px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[11px] font-extrabold">{projReqs.length}</span>
                              ) : null;
                            })()}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedIds.size === 0) {
                            showToast('Vui lòng tick chọn ít nhất 1 vật tư để gửi yêu cầu mua hàng!', 'warning');
                            return;
                          }
                          setIsPurchaseRequestModalOpen(true);
                        }}
                        className={`flex items-center gap-1.5 h-8 px-2.5 rounded-none border text-xs font-bold transition-all shadow-xs shrink-0 whitespace-nowrap cursor-pointer ${
                          selectedIds.size > 0
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                            : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
                        }`}
                        title={selectedIds.size > 0 ? `Gửi yêu cầu mua hàng cho ${selectedIds.size} mục đã chọn` : 'Tích chọn các mục bên dưới rồi nhấn nút này để gửi yêu cầu'}
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          {selectedIds.size > 0 ? 'shopping_cart_checkout' : 'checklist'}
                        </span>
                        <span>{selectedIds.size > 0 ? `Xác nhận mua hàng (${selectedIds.size})` : 'Chọn mua hàng...'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPurchasingMode(false);
                          setSelectedIds(new Set());
                        }}
                        className="h-8 px-2 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-semibold cursor-pointer shadow-xs"
                        title="Hủy chế độ chọn mua hàng"
                      >
                        Hủy
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          }
          importExportComponent={
            onExportExcel ? (
              <ImportExportDropdown
                onExportExcel={onExportExcel}
                onExportCsv={onExportExcel}
                onExportPdf={() => printCurrentView()}
                onExportWord={onExportExcel}
                buttonClassName="!h-8 !text-[11px]"
              />
            ) : undefined
          }
        />
        );
        const loc = typeof window !== 'undefined' ? (location.pathname + window.location.hash) : location.pathname;
        const isCostPlanRoute = loc.includes('/cost-plan');
        return (headerSlot && isCostPlanRoute) ? createPortal(toolbarEl, headerSlot) : (
          <div className="flex flex-col border-b border-slate-200 sticky top-0 z-40 bg-slate-50">
            {toolbarEl}
          </div>
        );
      })()}

      {/* MOBILE MATERIAL & DOCS CARD LIST (Master Spec Redesign) */}
      <div className="md:hidden flex-1 overflow-y-auto bg-slate-50 p-2 space-y-2.5 pb-16 custom-scrollbar">
        {/* If subTab === 'DOCS', render Top Alert Chips Row */}
        {subTab === 'DOCS' && (
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-white border border-slate-200 rounded-none shadow-2xs">
            <div className="p-2 rounded-none bg-rose-50 border border-rose-200 text-center">
              <span className="text-[11px] font-bold text-rose-700 block uppercase">Thiếu CO</span>
              <span className="text-sm font-black text-rose-700 font-sans tabular-nums">
                {filteredData.filter(p => p.coStatus === 'Thiếu' || p.coStatus === 'Chưa có' || !p.coStatus).length}
              </span>
            </div>
            <div className="p-2 rounded-none bg-amber-50 border border-amber-200 text-center">
              <span className="text-[11px] font-bold text-amber-700 block uppercase">Thiếu CQ</span>
              <span className="text-sm font-black text-amber-700 font-sans tabular-nums">
                {filteredData.filter(p => p.cqStatus === 'Thiếu' || p.cqStatus === 'Chưa có' || !p.cqStatus).length}
              </span>
            </div>
            <div className="p-2 rounded-none bg-blue-50 border border-blue-200 text-center">
              <span className="text-[11px] font-bold text-primary block uppercase">Thiếu PCCC</span>
              <span className="text-sm font-black text-primary font-sans tabular-nums">
                {filteredData.filter(p => p.pcccStatus === 'Thiếu' || p.pcccStatus === 'Chưa có' || !p.pcccStatus).length}
              </span>
            </div>
          </div>
        )}

        {filteredData.length === 0 ? (
          <div className="py-12 text-center text-slate-500 bg-white rounded-none border border-slate-200 shadow-2xs">
            <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
              description
            </span>
            <span className="text-xs font-medium">Không tìm thấy hạng mục nào phù hợp.</span>
          </div>
        ) : (
          filteredData.map((p) => {
            const isSection = isParentRow(p);
            if (isSection) {
              const isCollapsed = collapsedSections.has(p._sectionKey || '');
              return (
                <div
                  key={p.id}
                  onClick={() => p._sectionKey && toggleSection(p._sectionKey)}
                  className="h-9 px-3 bg-[#F1F5F9] border border-slate-200 rounded-none flex items-center justify-between font-bold text-xs text-primary cursor-pointer active:bg-slate-200 transition-colors select-none mt-2 first:mt-0"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`material-symbols-outlined text-base transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`}>
                      expand_more
                    </span>
                    <span className="truncate">{formatSectionTitle(p.stt, p.jobContent || p.content || (p as any).name)}</span>
                  </div>
                </div>
              );
            }

            // Hide children if section is collapsed
            if (collapsedSections.has(p._sectionKey || '')) return null;

            if (subTab === 'DOCS') {
              return (
                <div
                  key={p.id}
                  onClick={() => onEditMaterial(p)}
                  className="bg-white border border-slate-200 rounded-none p-3 shadow-2xs space-y-2 active:scale-98 transition-all cursor-pointer relative"
                >
                  {/* Row 1: STT + Tên vật tư */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span className="font-sans tabular-nums font-bold text-xs text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                        {p.stt || '1.1'}
                      </span>
                      <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2" title={p.jobContent || (p as any).name}>
                        {p.jobContent || (p as any).name}
                      </h4>
                    </div>
                  </div>

                  {/* Row 2: Model & Nhà cung cấp */}
                  <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600 bg-slate-50 p-1.5 rounded-none border border-slate-100 font-sans tabular-nums">
                    <span>Model: <b>{p.model || '—'}</b></span>
                    <span>•</span>
                    <span className="truncate">NCC: <b>{p.supplier || '—'}</b></span>
                  </div>

                  {/* Row 3: CO / CQ / PCCC Status Badges */}
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                      p.coStatus === 'Đủ' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-600 border-rose-200'
                    }`}>
                      CO: {p.coStatus || 'Thiếu'}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                      p.cqStatus === 'Đủ' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}>
                      CQ: {p.cqStatus || 'Thiếu'}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                      p.pcccStatus === 'Đủ' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-blue-50 text-primary border-blue-200'
                    }`}>
                      PCCC: {p.pcccStatus || 'Thiếu'}
                    </span>
                  </div>

                  {/* Row 4: Action Buttons (Cập nhật CO/CQ) */}
                  <div className="flex items-center gap-2 pt-1 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => handleDocBadgeClick(p, 'CO')}
                      className="flex-1 py-1.5 rounded-none bg-blue-50 border border-blue-200 text-primary font-bold text-[11px] hover:bg-blue-100 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm">description</span>
                      <span>Hồ sơ CO</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDocBadgeClick(p, 'CQ')}
                      className="flex-1 py-1.5 rounded-none bg-amber-50 border border-amber-200 text-amber-800 font-bold text-[11px] hover:bg-amber-100 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm">verified</span>
                      <span>Hồ sơ CQ</span>
                    </button>
                  </div>
                </div>
              );
            }

            if (subTab === 'FINANCE') {
              const pRecord = findPurchasingMatch(p);
              const totalAmt = pRecord?.totalAmount || (p.contractVolume || 0) * (p.unitPrice || 0);
              const paidAmt = pRecord?.costPaidAmount || 0;
              const isPaidFull = paidAmt >= totalAmt && totalAmt > 0;

              return (
                <div
                  key={p.id}
                  onClick={() => onEditPurchasing(pRecord || ({ materialPlanId: p.id, stt: p.stt, projectCode: p.projectCode } as any), 'FINANCE')}
                  className="bg-white border border-slate-200 rounded-none p-3 shadow-2xs space-y-2 active:scale-98 transition-all cursor-pointer relative"
                >
                  {/* Row 1: Đợt & Tên HĐ/Vật tư */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span className="font-sans tabular-nums font-bold text-xs text-primary bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200 shrink-0">
                        {p.stt || '1.1'}
                      </span>
                      <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2" title={p.jobContent || (p as any).name}>
                        {p.jobContent || (p as any).name}
                      </h4>
                    </div>
                    <span className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 border ${
                      isPaidFull
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : paidAmt > 0
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}>
                      {isPaidFull ? 'Đã TT' : paidAmt > 0 ? 'Thanh toán 1 phần' : 'Chưa TT'}
                    </span>
                  </div>

                  {/* Row 2: Giá trị & Đã thanh toán */}
                  <div className="flex items-center justify-between text-xs bg-slate-50 p-2 rounded-none border border-slate-100 font-sans tabular-nums">
                    <div className="flex items-center gap-1 text-slate-700">
                      <span className="material-symbols-outlined text-sm text-primary">payments</span>
                      <span>Tổng: <b>{formatCurrency(totalAmt)}</b></span>
                    </div>
                    <div className="text-emerald-700 font-bold">
                      Đã TT: <b>{formatCurrency(paidAmt)}</b>
                    </div>
                  </div>

                  {/* Row 3: Hạn thanh toán & Người ký */}
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                    <div className="flex items-center gap-1 font-sans tabular-nums text-[11px]">
                      <span className="material-symbols-outlined text-xs text-slate-500">event</span>
                      <span>Hạn: {pRecord?.expectedPaymentDate ? pRecord.expectedPaymentDate.split('-').reverse().join('/') : '—'}</span>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-600 truncate max-w-[140px]">
                      Ký: {pRecord?.signerName || 'Chờ ký duyệt'}
                    </span>
                  </div>

                  {/* Row 4: Timeline Ký duyệt (Vertical Stepper mini) */}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px] font-semibold text-slate-500">
                    <div className="flex items-center gap-1">
                      <span className={`w-2 h-2 rounded-full ${pRecord ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                      <span>Kế toán tạo</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className={`w-2 h-2 rounded-full ${pRecord?.signerName ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                      <span>Giám đốc ký</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className={`w-2 h-2 rounded-full ${isPaidFull ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                      <span>Đã chi tiền</span>
                    </div>
                  </div>
                </div>
              );
            }

            const orderStatus = p.orderedStatus || 'Chưa đặt hàng';
            const isOrderedDone = orderStatus === 'Đã có hàng' || orderStatus === 'Đã giao' || orderStatus === 'Hoàn thành';
            const isItemSelected = isPurchasingMode && selectedIds.has(p.id);

            return (
              <div
                key={p.id}
                onClick={() => {
                  if (subTab === 'TECH' && isPurchasingMode) {
                    toggleSelectRow(p.id);
                  } else {
                    onEditMaterial(p);
                  }
                }}
                className={`rounded-none p-3 shadow-2xs space-y-2 active:scale-98 transition-all cursor-pointer relative ${
                  isItemSelected
                    ? 'bg-blue-50/80 border-2 border-primary ring-2 ring-primary/20'
                    : 'bg-white border border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Row 1: STT + Tên vật tư + Trạng thái */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    {subTab === 'TECH' && isPurchasingMode && (
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.id)}
                        onChange={() => toggleSelectRow(p.id)}
                        className="w-4 h-4 text-primary rounded border-slate-300 focus:ring-primary shrink-0 mt-0.5 cursor-pointer"
                      />
                    )}
                    <span className="font-sans tabular-nums font-bold text-[11px] text-slate-500 shrink-0">
                      {p.stt || '1.1'}
                    </span>
                    <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2" title={p.jobContent || (p as any).name}>
                      {p.jobContent || (p as any).name}
                    </h4>
                  </div>

                  <div className="shrink-0">
                    <span
                      className={`inline-flex items-center text-[11px] font-bold ${
                        isOrderedDone
                          ? 'text-emerald-700'
                          : orderStatus.includes('Đang')
                          ? 'text-amber-700'
                          : orderStatus === 'Từ chối'
                          ? 'text-rose-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {orderStatus}
                    </span>
                  </div>
                </div>

                {/* Row 2: ĐVT & Khối lượng KH */}
                <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600 font-sans tabular-nums bg-slate-50 p-1.5 rounded-none border border-slate-100">
                  <span>ĐVT: <b>{p.unit || '-'}</b></span>
                  <span>•</span>
                  <span>KH: <b>{p.contractVolume ? p.contractVolume.toLocaleString('vi-VN') : '-'}</b></span>
                  {p.supplier && (
                    <>
                      <span>•</span>
                      <span className="truncate">NCC: <b>{p.supplier}</b></span>
                    </>
                  )}
                </div>

                {/* Row 3: Hạn hàng về & Ghi chú */}
                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                  <div className="flex items-center gap-1 font-sans tabular-nums text-[11px]">
                    <span className="material-symbols-outlined text-xs text-slate-500">event</span>
                    <span>Dự kiến: {p.expectedDate ? p.expectedDate.split('-').reverse().join('/') : '—'}</span>
                  </div>
                  {p.coStatus && (
                    <span className={`px-1.5 py-0.2 rounded text-[11px] font-bold border ${
                      p.coStatus === 'Đủ' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-600 border-rose-200'
                    }`}>
                      CO: {p.coStatus}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* DESKTOP MATERIAL PLAN TABLE */}
      <div
        ref={tableContainerRef}
        onMouseDown={handleMouseDown}
        onMouseLeave={handleMouseLeaveOrUp}
        onMouseUp={handleMouseLeaveOrUp}
        onMouseMove={handleMouseMove}
        className={`hidden md:block w-full max-w-full min-h-0 flex-1 overflow-x-auto table-scrollbar custom-scrollbar select-none ${isMouseDown ? 'cursor-grabbing' : 'cursor-grab'}`}
        onScroll={(e) => {
          setIsScrolledHorizontally(e.currentTarget.scrollLeft > 10);
          if (tablePaginationMode === 'infinite') {
            const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
            if (scrollHeight - (scrollTop + clientHeight) < 350) {
              const uncollapsedRows = groupedData.filter(plan => plan.isSec || !collapsedSections.has(plan._sectionKey || ''));
              setVisibleLimit(prev => (prev < uncollapsedRows.length ? Math.min(uncollapsedRows.length, prev + (tablePageSize || 25)) : prev));
            }
          }
        }}
      >
        {appViewMode === 'kanban' ? (
          <div className="p-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50/70 min-h-[400px]">
            {[
              { key: 'none', title: 'Chưa đặt hàng', match: (p: any) => !p.orderedStatus || p.orderedStatus === 'Chưa đặt hàng' },
              { key: 'ordering', title: 'Đang đặt hàng', match: (p: any) => p.orderedStatus === 'Đang đặt hàng' },
              { key: 'ordered', title: 'Đã đặt / Đang giao', match: (p: any) => p.orderedStatus === 'Đã đặt hàng' || p.orderedStatus === 'Đang giao' || p.orderedStatus === 'Đang giao hàng' },
              { key: 'done', title: 'Đã có hàng', match: (p: any) => p.orderedStatus === 'Đã có hàng' || p.orderedStatus === 'Đã nhận đủ' },
            ].map(col => {
              const colItems = data.filter((p: any) => !p.isSectionHeader && col.match(p));
              return (
                <div key={col.key} className="bg-white rounded-none border border-slate-200 flex flex-col max-h-[70vh]">
                  <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between bg-slate-50 rounded-t-lg">
                    <span className="text-xs font-bold text-slate-700">{col.title}</span>
                    <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">{colItems.length}</span>
                  </div>
                  <div className="p-2 space-y-2 overflow-y-auto flex-1">
                    {colItems.map((p: any) => (
                      <div key={p.id} className="p-2.5 rounded border border-slate-200 bg-white">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-bold text-slate-500 font-sans tabular-nums">{p.stt || '—'}</span>
                          <span className="text-[11px] font-bold text-primary">{p.contractVolume || 0} {p.unit || ''}</span>
                        </div>
                        <div className="text-xs font-semibold text-slate-800 line-clamp-2 mb-1">{p.jobContent || '—'}</div>
                        <div className="text-[11px] text-slate-500 truncate">{p.supplier || 'Chưa có NCC'}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (appViewMode === 'grid' || appViewMode === 'compact_grid') ? (
          <div className={`p-3 grid gap-3 ${appViewMode === 'compact_grid' ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
            {data.filter((p: any) => !p.isSectionHeader).map((p: any) => (
              <div key={p.id} className="p-3 rounded-none border border-slate-200 bg-white">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[11px] font-bold text-slate-500 font-sans tabular-nums">{p.stt || '—'}</span>
                  <span className="text-[11px] font-bold text-primary">{p.contractVolume || 0} {p.unit || ''}</span>
                </div>
                <div className="text-xs font-bold text-slate-800 line-clamp-2 mb-2">{p.jobContent || '—'}</div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="truncate">{p.supplier || '—'}</span>
                  <span className="shrink-0 font-semibold">{p.orderedStatus || 'Chưa đặt hàng'}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
        <table className={`w-full table-fixed border-collapse text-left text-xs ${subTab === 'FINANCE' ? 'min-w-[2150px]' : subTab === 'DOCS' ? 'min-w-[950px]' : 'min-w-[1050px] md:min-w-[1150px]'}`} style={{ "--stt-width": `${maxSttWidth}px` } as React.CSSProperties}>
          <colgroup>
            <col style={{ width: "var(--stt-width)" }} />
            <col style={{ width: colWidths.col_content }} />
            <col style={{ width: colWidths.col_unit }} />
            <col style={{ width: colWidths.col_contract_qty }} />
            <col style={{ width: colWidths.col_model }} />
            <col style={{ width: colWidths.col_origin }} />
            {subTab === 'TECH' && (
              <>
                <col style={{ width: colWidths.col_tech_status }} />
                <col style={{ width: colWidths.col_tech_brand }} />
                <col style={{ width: colWidths.col_tech_order_status }} />
                <col style={{ width: colWidths.col_tech_order_qty }} />
                <col style={{ width: colWidths.col_tech_expected_date }} />
                <col style={{ width: colWidths.col_tech_updated_by }} />
              </>
            )}
            {subTab === 'DOCS' && (
              <>
                <col style={{ width: colWidths.col_docs_content }} />
                <col style={{ width: colWidths.col_docs_status }} />
                <col style={{ width: colWidths.col_docs_updated_by }} />
              </>
            )}
            {subTab === 'FINANCE' && (
              <>
                <col style={{ width: colWidths.col_fin_currency }} />
                <col style={{ width: colWidths.col_fin_exchange_rate }} />
                <col style={{ width: colWidths.col_fin_vat_pct }} />
                <col style={{ width: colWidths.col_fin_pretax }} />
                <col style={{ width: colWidths.col_fin_vat }} />
                <col style={{ width: colWidths.col_fin_aftertax }} />
                <col style={{ width: colWidths.col_fin_status }} />
                <col style={{ width: colWidths.col_fin_payment_date }} />
                <col style={{ width: colWidths.col_fin_supplier }} />
                <col style={{ width: colWidths.col_fin_contract_num }} />
                <col style={{ width: colWidths.col_fin_contract_val }} />
                <col style={{ width: colWidths.col_fin_deposit }} />
                <col style={{ width: colWidths.col_fin_deposit_date }} />
                <col style={{ width: colWidths.col_fin_debt }} />
                <col style={{ width: colWidths.col_fin_settle_date }} />
                <col style={{ width: colWidths.col_fin_invoice_status }} />
                <col style={{ width: colWidths.col_fin_updated_by }} />
              </>
            )}
          </colgroup>
          <thead className="sticky top-0 z-30 border-b border-slate-300 bg-slate-50 text-[11px] font-extrabold uppercase tracking-tight text-slate-600">
            <tr className="bg-slate-50">
              <th style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)", borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="py-2 px-1 text-center font-extrabold whitespace-nowrap bg-slate-50 tracking-tighter">
                {subTab === 'TECH' && isPurchasingMode ? (
                  <div className="flex items-center justify-center gap-1">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      onChange={toggleSelectAll}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-primary cursor-pointer"
                      title={isAllSelected ? "Bỏ chọn tất cả" : "Chọn tất cả vật tư"}
                    />
                    <span>STT</span>
                  </div>
                ) : (
                  <span>STT</span>
                )}
              </th>
              <th style={{ borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8', minWidth: 180, width: colWidths.col_content }} className="sticky left-0 z-30 bg-slate-50 bg-clip-padding px-2 py-2 font-extrabold text-left min-w-[180px] shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] relative group/th">
                <span>NỘI DUNG</span>
                <ColumnResizeHandle colKey="col_content" onResizeStart={startColResize} />
              </th>
              {(subTab === 'TECH' || subTab === 'DOCS' || subTab === 'FINANCE') && (
                <>
                  <th style={{ minWidth: 55, width: colWidths.col_unit, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight relative group/th">
                    <span>ĐVT</span>
                    <ColumnResizeHandle colKey="col_unit" onResizeStart={startColResize} />
                  </th>
                  <th style={{ minWidth: 45, width: colWidths.col_contract_qty, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight relative group/th">
                    <span>KL HĐ</span>
                    <ColumnResizeHandle colKey="col_contract_qty" onResizeStart={startColResize} />
                  </th>
                  <th style={{ width: colWidths.col_model, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight relative group/th">
                    <span>MÃ HIỆU</span>
                    <ColumnResizeHandle colKey="col_model" onResizeStart={startColResize} />
                  </th>
                  <th style={{ width: colWidths.col_origin, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight relative group/th">
                    <span>XUẤT XỨ</span>
                    <ColumnResizeHandle colKey="col_origin" onResizeStart={startColResize} />
                  </th>
                </>
              )}
              
              {subTab === 'TECH' && (
                <>
                  <th style={{ width: 135, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">
                    <div className="flex flex-col items-center gap-1">
                      <span>TÌNH TRẠNG</span>
                      <CustomSelect
                        value=""
                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                          const val = e.target.value;
                          if (!val) return;
                          const targetVal = val === 'Chưa xác định' ? '' : val;
                          const targetList = selectableItems;
                          if (targetList.length === 0) return;
                          targetList.forEach((plan: ProjectMaterialPlan) => {
                            const rawNotes = String(plan.notes || '');
                            let currentTech = getTechNote(rawNotes).replace(/\[tech-status:[^\]]+\]/gi, '').trim();
                            if (targetVal) currentTech = `${currentTech} [tech-status:${targetVal}]`.trim();
                            const docNote = getDocNoteFull(rawNotes);
                            const orderTagMatch = rawNotes.match(/\[order:[\d.]+\]/);
                            const orderTag = orderTagMatch && !currentTech.includes(orderTagMatch[0]) ? ` ${orderTagMatch[0]}` : '';
                            const newNotes = (docNote ? `${currentTech} [DOC-NOTE]${docNote}` : currentTech) + orderTag;
                            onUpdateMaterial(plan.id, { techSpecStatus: targetVal, notes: newNotes.trim() });
                          });
                          showToast(`Đã gán Tình trạng "${val}" thành công cho ${targetList.length} vật tư!`, 'success');
                          e.target.value = '';
                        }}
                        className="h-6 w-full border border-emerald-400 rounded px-1 py-0 bg-emerald-50 text-emerald-800 text-[11px] font-bold shadow-xs hover:bg-emerald-100 transition-colors normal-case cursor-pointer"
                      >
                        <option value="" className="bg-white text-slate-700 font-normal">-- Gán nhanh --</option>
                        {['Chưa xác định', 'Đáp ứng', 'Chưa đáp ứng', 'Đang xem xét'].map(opt => (
                          <option key={opt} value={opt} className={getStatusColorStyle(opt)}>{opt}</option>
                        ))}
                      </CustomSelect>
                    </div>
                  </th>
                  <th style={{ width: 55, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">KL ĐẶT HÀNG</th>
                  <th style={{ width: 135, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">
                    <span>TT ĐẶT HÀNG</span>
                  </th>
                  <th style={{ width: 85, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">NGÀY CÓ HÀNG</th>
                  <th style={{ minWidth: 100, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">GHI CHÚ</th>
                  <th style={{ width: 135, borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">NGƯỜI CẬP NHẬT</th>
                </>
              )}

              {subTab === 'DOCS' && (
                <>
                  <th style={{ width: 250, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">CHỨNG TỪ HÀNG HÓA</th>
                  <th style={{ minWidth: 100, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">GHI CHÚ</th>
                  <th style={{ width: 135, borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">NGƯỜI CẬP NHẬT</th>
                </>
              )}

              {subTab === 'FINANCE' && (
                <>
                  <th style={{ width: 65, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">KL ĐH</th>
                  <th style={{ width: 90, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">ĐƠN GIÁ BÁN</th>
                  <th style={{ width: 50, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">VAT %</th>
                  <th style={{ width: 100, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">THÀNH TIỀN BÁN</th>
                  <th style={{ width: 140, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">NHÀ CUNG CẤP (GIÁ VỐN)</th>
                  <th style={{ width: 120, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">ĐÃ THANH TOÁN (GIÁ VỐN) (đ)</th>
                  <th style={{ width: 95, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">NGÀY THANH TOÁN</th>
                  <th style={{ width: 110, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">HÌNH THỨC TT</th>
                  <th style={{ width: 120, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">NGƯỜI THANH TOÁN</th>
                  <th style={{ width: 105, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">LỢI NHUẬN (đ)</th>
                  <th style={{ width: 125, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">TÌNH TRẠNG HĐ</th>
                  <th style={{ width: 90, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">HẠN THANH TOÁN</th>
                  <th style={{ width: 120, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">HÓA ĐƠN VAT</th>
                  <th style={{ width: 110, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">GHI CHÚ</th>
                  <th style={{ width: 130, borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">NGƯỜI CẬP NHẬT</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 font-medium text-slate-700">
            {groupedData.length === 0 ? (
              <tr><td colSpan={colSpanCount + 2} className="p-8 text-center text-slate-500 whitespace-nowrap">{TEXT.empty}</td></tr>
            ) : (
              (() => {
                const uncollapsedRows = groupedData.filter(plan => plan.isSec || !collapsedSections.has(plan._sectionKey || ''));
                if (tablePaginationMode === 'infinite') {
                  return uncollapsedRows.slice(0, visibleLimit);
                }
                const effectivePageSize = tablePageSize || 25;
                const start = (tablePage - 1) * effectivePageSize;
                return uncollapsedRows.slice(start, start + effectivePageSize);
              })()
                .map((plan, index) => {
                  const parent = plan.isSec || isParentRow(plan);
                  const depth = plan.depth || 0;
                  const pRecord = parent ? undefined : findPurchasingMatch(plan);
                  const { displayStt, displayContent } = getSyncedDisplay(plan);

                  if (parent) {
                    const isCollapsed = collapsedSections.has(plan._sectionKey || '');
                    return (
                      <tr key={plan.id} className="group bg-[#eff6ff] border-t-2 border-b border-blue-200 font-bold text-primary">
                        <td style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)" }} className="bg-[#eff6ff] border-r border-blue-200 py-1 sm:py-2 px-1 text-center font-sans tabular-nums font-extrabold text-[11px] sm:text-[11px] text-primary whitespace-nowrap tracking-tighter" title={String(displayStt)}>
                          {subTab === 'TECH' && isPurchasingMode ? (
                            <div className="flex items-center justify-center gap-1">
                              <input
                                type="checkbox"
                                checked={(() => {
                                  const sectionChildren = purchasableItems.filter((p: ProjectMaterialPlan) => p.parentId === plan.id || (p.stt && plan.stt && p.stt.startsWith(plan.stt + '.')));
                                  return sectionChildren.length > 0 && sectionChildren.every((p: ProjectMaterialPlan) => selectedIds.has(p.id));
                                })()}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  const sectionChildren = purchasableItems.filter((p: ProjectMaterialPlan) => p.parentId === plan.id || (p.stt && plan.stt && p.stt.startsWith(plan.stt + '.')));
                                  const allChildrenSelected = sectionChildren.length > 0 && sectionChildren.every((p: ProjectMaterialPlan) => selectedIds.has(p.id));
                                  setSelectedIds(prev => {
                                    const next = new Set(prev);
                                    sectionChildren.forEach((child: ProjectMaterialPlan) => {
                                      if (allChildrenSelected) { next.delete(child.id); } else { next.add(child.id); }
                                    });
                                    return next;
                                  });
                                }}
                                className="w-3.5 h-3.5 rounded border-slate-300 text-primary cursor-pointer flex-shrink-0"
                                title="Tích chọn / Bỏ chọn tất cả vật tư thuộc mục này"
                              />
                              <span>{displayStt}</span>
                            </div>
                          ) : (
                            <span>{displayStt}</span>
                          )}
                        </td>
                        <td className="sticky left-0 z-10 bg-[#eff6ff] border-r border-blue-200 py-1 sm:py-1.5 px-1.5 sm:px-2 uppercase tracking-tight font-extrabold text-[11px] sm:text-xs text-primary whitespace-normal min-w-[150px] sm:min-w-[180px] shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] relative" title={displayContent}>
                          <div className="flex items-center gap-1 min-w-0 w-full overflow-hidden">
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); toggleSection(plan._sectionKey || ''); }}
                              className="flex-shrink-0 w-4 h-4 flex items-center justify-center rounded hover:bg-blue-200 transition-colors cursor-pointer"
                              title={isCollapsed ? 'Mở rộng đầu mục' : 'Thu gọn đầu mục'}
                            >
                              <span className={`material-symbols-outlined text-[13px] sm:text-[15px] text-primary transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`}>expand_more</span>
                            </button>
                            <span className="material-symbols-outlined text-[13px] sm:text-[15px] flex-shrink-0">{isCollapsed ? 'folder' : 'folder_open'}</span>
                            <span className="flex-1 min-w-0 truncate md:whitespace-normal md:overflow-visible break-words leading-tight text-[11px] sm:text-xs" title={displayContent}>
                              {stripSectionSttPrefix(displayStt, displayContent)}
                            </span>
                          </div>
                        </td>
                        <td colSpan={colSpanCount} className="bg-blue-50/90 py-1 sm:py-2 px-1.5 sm:px-2 text-slate-500 truncate text-[11px] sm:text-[11px]" title={cleanNotes(plan.notes)}>
                          {cleanNotes(plan.notes)}
                        </td>
                      </tr>
                    );
                  }

                  let rowBg = 'bg-white';
                  let stickyBg = 'bg-white';
                  let fontStyle = 'font-medium text-slate-800 text-[11px] sm:text-[12px] leading-snug';
                  let sttStyle = 'font-bold text-slate-500 text-[11px] sm:text-xs';
                  
                  if (depth === 1) {
                    rowBg = 'bg-white';
                    stickyBg = 'bg-white';
                    fontStyle = 'font-semibold text-slate-900 text-[11px] sm:text-[12px] leading-snug';
                    sttStyle = 'font-bold text-slate-600 text-[11px] sm:text-xs';
                  } else if (depth === 2) {
                    fontStyle = 'font-medium text-slate-800 text-[11px] sm:text-[12px] leading-snug';
                    sttStyle = 'font-semibold text-slate-500 text-[11px] sm:text-[11px]';
                  } else if (depth >= 3) {
                    fontStyle = 'font-normal text-slate-700 text-[11px] sm:text-xs leading-snug';
                    sttStyle = 'font-medium text-slate-500 text-[11px] sm:text-[11px]';
                  }
                  
                  const rowClass = `group transition-colors border-b border-slate-50 ${rowBg} hover:bg-slate-100`;
                  const paddingLeft = depth > 0 ? `${(depth - 1) * 0.3}rem` : '0';

                  const openPlanRow = () => {
                      if (subTab === 'FINANCE') {
                        if (pRecord) onEditPurchasing(pRecord, 'FINANCE');
                      } else {
                        onEditMaterial(plan);
                      }
                    };
                  return (
                    <tr key={plan.id} onDoubleClick={openPlanRow} onTouchEnd={doubleTapTouch(openPlanRow)} className={rowClass}>
                      {/* STT (Đồng bộ từ tab Tiến độ, chỉ đọc) */}
                      <td style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)" }} className={`py-0.5 sm:py-1 px-1 ${stickyBg} group-hover:bg-slate-100 border-r border-slate-200 text-center font-sans tabular-nums whitespace-nowrap tracking-tighter ${sttStyle}`}>
                        <div className="flex items-center justify-center gap-1">
                          {subTab === 'TECH' && isPurchasingMode && (() => {
                            const { isLocked: isLockedForPurchase, isAdditionalPurchase, curStatus } = getPurchaseLockInfo(plan, pRecord);
                            return (
                              <input
                                type="checkbox"
                                disabled={isLockedForPurchase}
                                checked={!isLockedForPurchase && selectedIds.has(plan.id)}
                                onChange={(e) => { e.stopPropagation(); if (!isLockedForPurchase) toggleSelectRow(plan.id); }}
                                className={`w-3.5 h-3.5 rounded border-slate-300 text-primary flex-shrink-0 ${isLockedForPurchase ? 'opacity-35 cursor-not-allowed' : 'cursor-pointer'}`}
                                title={
                                  isLockedForPurchase
                                    ? `Đã ở trạng thái "${curStatus || 'Đang xử lý'}", không thể tích chọn mua thêm`
                                    : isAdditionalPurchase
                                    ? 'Đã có hàng — Tích chọn để tạo yêu cầu mua bổ sung'
                                    : 'Tích chọn để yêu cầu mua hàng'
                                }
                              />
                            );
                          })()}
                          <span className="px-0.5 py-0 flex-1 whitespace-nowrap tracking-tighter text-center select-text" title={String(displayStt || (depth > 0 ? plan.computedStt : plan.stt))}>{displayStt || (depth > 0 ? plan.computedStt : plan.stt)}</span>
                        </div>
                      </td>

                          {/* NỘI DUNG (Đồng bộ từ tab Tiến độ, chỉ đọc) */}
                          <td className={`sticky left-0 z-10 ${stickyBg} group-hover:bg-slate-100 border-r border-slate-200 py-0.5 sm:py-1 px-1 sm:px-2 align-middle text-left overflow-hidden min-w-[150px] sm:min-w-[180px] ${fontStyle} shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] relative`}>
                            <div className="flex items-center gap-0.5 sm:gap-1 w-full min-w-0 overflow-hidden" style={{ paddingLeft }}>
                              {depth > 1 && (
                                <span className="material-symbols-outlined flex-shrink-0 text-slate-500 text-[11px] sm:text-[12px]">
                                  subdirectory_arrow_right
                                </span>
                              )}
                              <span className="flex-1 py-0.5 w-full min-w-0 line-clamp-2 sm:line-clamp-none break-words leading-tight select-text" title={displayContent}>
                                {displayContent}
                              </span>
                            </div>
                          </td>

                          {/* DYNAMIC RIGHT COLUMNS BASED ON SUBTAB */}
                          {(subTab === 'TECH' || subTab === 'DOCS' || subTab === 'FINANCE') && (
                            <>
                              <td className="bg-white group-hover:bg-slate-50 border-r border-slate-200 p-0 text-center font-semibold text-[11px] align-middle text-slate-700">
                                {editingCell?.id === plan.id && editingCell?.field === 'unit' && !editingCell.isPurchasing ? (
                                  <input
                                    type="text"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white focus:outline-primary px-1 py-1 box-border outline-none shadow-sm border-none h-[28px] rounded"
                                  />
                                ) : (
                                  <div onClick={() => startEditing(plan.id, 'unit', plan.unit)} className="w-full min-h-[32px] cursor-pointer hover:bg-slate-100 flex items-center justify-center" title={plan.unit || 'Click để nhập'}>
                                    {plan.unit || <span className="text-slate-300">-</span>}
                                  </div>
                                )}
                              </td>
                              <td className="bg-white group-hover:bg-slate-50 border-r border-slate-200 p-0 text-center font-semibold text-[11px] align-middle text-slate-700">
                                {editingCell?.id === plan.id && editingCell?.field === 'contractVolume' && !editingCell.isPurchasing ? (
                                  <input
                                    type="text"
                                    value={tempValue}
                                    onChange={(e) => {
                                      const val = e.target.value.replace(/[^0-9.-]/g, '');
                                      setTempValue(val);
                                    }}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white text-slate-700 font-semibold focus:outline-primary px-1 py-1 box-border outline-none shadow-sm border-none h-[28px] rounded"
                                  />
                                ) : (
                                  <div onClick={() => startEditing(plan.id, 'contractVolume', plan.contractVolume)} className="w-full min-h-[32px] cursor-pointer hover:bg-slate-100 flex items-center justify-center" title={showNumber(plan.contractVolume) || 'Click để nhập'}>
                                    {showNumber(plan.contractVolume) || <span className="text-slate-300">-</span>}
                                  </div>
                                )}
                              </td>
                              <td className="bg-white group-hover:bg-slate-50 border-r border-slate-200 p-0 text-center text-[11px] align-middle">
                                {editingCell?.id === plan.id && editingCell?.field === 'techSpecModel' && !editingCell.isPurchasing ? (
                                  <input
                                    type="text"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white text-slate-700 focus:outline-primary px-1 py-1 box-border outline-none shadow-sm border-none h-[28px] rounded"
                                  />
                                ) : ((() => {
                                  const inventoryMatch = plan.techSpecModel ? materials.find(m => plan.techSpecModel.toLowerCase().includes(m.code?.toLowerCase() || 'NO_MATCH') || (m.code && m.code.toLowerCase().includes(plan.techSpecModel.toLowerCase()))) : null;
                                  return (
                                    <div onClick={() => startEditing(plan.id, 'techSpecModel', plan.techSpecModel)} className="w-full min-h-[32px] cursor-pointer hover:bg-slate-100 flex flex-col items-center justify-center break-words px-1 py-0.5 text-slate-600 relative group/cell" title={plan.techSpecModel || 'Click để nhập mã'}>
                                      <div className="text-center text-slate-700 w-full">
                                        {plan.techSpecModel || <span className="text-slate-300 font-normal">-</span>}
                                      </div>
                                      {inventoryMatch && (
                                        <div className="mt-0.5 opacity-80 group-hover/cell:opacity-100 transition-opacity">
                                          <span className="text-[11px] bg-green-100 text-green-700 px-1 py-0.5 rounded shadow-sm border border-green-200 font-bold whitespace-nowrap" title={`Tồn kho: ${inventoryMatch.currentStock || 0} ${inventoryMatch.unit || ''}`}>
                                            Kho: {inventoryMatch.currentStock || 0}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })()
                                  )}
                              </td>
                              <td className="bg-white group-hover:bg-slate-50 border-r border-slate-200 p-0 text-center text-[11px] align-middle">
                                {editingCell?.id === plan.id && editingCell?.field === 'techSpecOrigin' && !editingCell.isPurchasing ? (
                                  <input
                                    type="text"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white text-slate-700 focus:outline-primary px-1 py-1 box-border outline-none shadow-sm border-none h-[28px] rounded"
                                  />
                                ) : (
                                  <div onClick={() => startEditing(plan.id, 'techSpecOrigin', plan.techSpecOrigin)} className="w-full min-h-[32px] cursor-pointer hover:bg-slate-100 flex items-center justify-center break-words px-1 text-slate-600" title={plan.techSpecOrigin || 'Click để nhập'}>
                                    {plan.techSpecOrigin || <span className="text-slate-300">-</span>}
                                  </div>
                                )}
                              </td>
                            </>
                          )}

                          {subTab === 'TECH' && (
                            <>
                              {/* TÌNH TRẠNG */}
                              <td className="w-[125px] p-0 align-middle text-slate-600 border-r border-slate-200">
                                <div className="p-1">
                                   {(() => {
                                     const currentStatus = plan.techSpecStatus || 'Chưa xác định';
                                     const style = getStatusColorStyle(currentStatus);
                                     return (
                                       <CustomSelect
                                         value={currentStatus}
                                         onChange={(e) => { 
                                           const val = e.target.value === 'Chưa xác định' ? '' : e.target.value;
                                           const rawNotes = String(plan.notes || '');
                                           let currentTech = getTechNote(rawNotes).replace(/\[tech-status:[^\]]+\]/gi, '').trim();
                                           if (val) currentTech = `${currentTech} [tech-status:${val}]`.trim();
                                           const docNote = getDocNoteFull(rawNotes);
                                           // Preserve any existing [order:...] tag from rawNotes so the row sorting never changes
                                           const orderTagMatch = rawNotes.match(/\[order:[\d.]+\]/);
                                           const orderTag = orderTagMatch && !currentTech.includes(orderTagMatch[0]) ? ` ${orderTagMatch[0]}` : '';
                                           const newNotes = (docNote ? `${currentTech} [DOC-NOTE]${docNote}` : currentTech) + orderTag;
                                           onUpdateMaterial(plan.id, { techSpecStatus: val, notes: newNotes.trim() });
                                         }}
                                         className={`w-full min-w-0 rounded border px-1 py-0.5 text-[11px] font-bold focus:ring-2 focus:ring-primary focus:outline-none focus:bg-white transition-colors ${style}`}
                                       >
                                         {['Chưa xác định', 'Đáp ứng', 'Chưa đáp ứng', 'Đang xem xét'].map(opt => (
                                           <option key={opt} value={opt} className={getStatusColorStyle(opt)}>{opt}</option>
                                         ))}
                                       </CustomSelect>
                                     );
                                   })()}
                                </div>
                              </td>
                            

                              {/* KL ĐẶT HÀNG */}
                              <td className="p-0 align-middle text-center font-sans tabular-nums font-semibold text-slate-900 border-r border-slate-200 whitespace-normal break-words leading-tight">
                                {editingCell?.id === plan.id && editingCell?.field === 'orderedVolume' && !editingCell.isPurchasing ? (
                                  <input
                                    type="number" step="any"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none shadow-sm border-none rounded"
                                  />
                                ) : (
                                  <span onClick={() => startEditing(plan.id, 'orderedVolume', plan.orderedVolume)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5" title={showNumber(plan.orderedVolume)}>{showNumber(plan.orderedVolume)}</span>
                                )}
                              </td>
                              {/* TT ĐẶT HÀNG */}
                              <td className="p-0 align-middle text-center border-r border-slate-200">
                                <div className="p-1">
                                  {(() => {
                                    const linkedPR = findItemPurchaseRequest(plan);
                                    // Nếu mục này đã được lập yêu cầu mua hàng, hiển thị huy hiệu tự động cập nhật theo yêu cầu mua hàng
                                    if (linkedPR) {
                                      const autoStatus = linkedPR.itemStatus;
                                      const isRejected = autoStatus === 'Từ chối';
                                      return (
                                        <div
                                          onClick={() => setIsPurchaseRequestListModalOpen(true)}
                                          className={`inline-flex items-center justify-center gap-1.5 w-full min-w-0 px-1 py-0.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer hover:underline ${
                                            isRejected ? 'text-rose-700' : getTextColorStyle(autoStatus)
                                          }`}
                                          title={`Tự động đồng bộ theo Yêu cầu mua hàng [${linkedPR.request.code}]: ${linkedPR.statusLabel}. Click để xem danh sách yêu cầu mua hàng.`}
                                        >
                                          {isRejected ? (
                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0" />
                                          ) : (
                                            <span className="material-symbols-outlined text-[12px] text-amber-600 shrink-0">receipt_long</span>
                                          )}
                                          <span className="truncate">{autoStatus}</span>
                                        </div>
                                      );
                                    }

                                    const currentStatus = plan.orderedStatus || 'Chưa đặt hàng';
                                    const textStyle = getTextColorStyle(currentStatus);
                                    const canManualReceive = ['Đã đặt hàng', 'Đang đặt hàng', 'Đang giao', 'Đang giao hàng', 'Nhận một phần'].includes(currentStatus);
                                    return (
                                      <div className="inline-flex items-center justify-center gap-1.5 w-full min-w-0 px-1 py-0.5">
                                        <span
                                          title={canManualReceive ? 'Mục đặt thủ công (chưa gắn phiếu YCMH) — có thể bấm Nhận hàng hoặc tích chọn để tạo YCMH' : 'Trạng thái đặt hàng'}
                                          className={`text-[11px] font-bold select-none truncate ${textStyle}`}
                                        >
                                          {currentStatus}
                                        </span>
                                        {canManualReceive && userRole !== 'engineer' && (
                                          <button
                                            type="button"
                                            onClick={async (e) => {
                                              e.stopPropagation();
                                              try {
                                                await onUpdateMaterial(plan.id, { orderedStatus: 'Đã có hàng' });
                                                if (pRecord && onUpdatePurchasing) {
                                                  await onUpdatePurchasing(pRecord.id, { ...pRecord, orderStatus: 'Đã có hàng' });
                                                }
                                                showToast(`Đã xác nhận nhận hàng "${plan.jobContent || (plan as any).name}" → Đã có hàng`, 'success');
                                              } catch (err: any) {
                                                showToast(err?.message || 'Không thể cập nhật trạng thái nhận hàng', 'error');
                                              }
                                            }}
                                            title="Xác nhận đã nhận đủ hàng (thủ công)"
                                            className="px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-bold shrink-0 cursor-pointer whitespace-nowrap"
                                          >
                                            Nhận hàng
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </div>
                              </td>
                              {/* NGÀY CÓ HÀNG */}
                              <td className="p-0 align-middle text-center font-sans tabular-nums text-slate-600 truncate border-r border-slate-200">
                                {editingCell?.id === plan.id && editingCell?.field === 'expectedDate' && !editingCell.isPurchasing ? (
                                  <input
                                    type="date"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white text-slate-600 focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none shadow-sm border-none rounded"
                                  />
                                ) : (
                                  <span onClick={() => startEditing(plan.id, 'expectedDate', plan.expectedDate)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5">{plan.expectedDate || ''}</span>
                                )}
                              </td>
                              
</>
)}

                          {subTab === 'DOCS' && (
                            <>
                              {/* CHỨNG TỪ HÀNG HÓA (Combined CO, CQ, PCCC, Tem KĐ) */}
                              <td className="w-[240px] p-0 align-middle border-r border-slate-200 relative group/docs">
                                <MultiDocSelect plan={plan} onBadgeClick={handleDocBadgeClick} onFileClick={(url: string, title: string) => setPreviewFile({ url, title })} disabled={userRole === 'engineer'} />
                              </td>
                              
                            </>
                          )}

                          {subTab === 'FINANCE' && (
                            <>
                              {/* KL ĐH */}
                              <td className="p-0 align-middle text-center font-sans tabular-nums text-slate-600 border-r border-slate-200 leading-tight">
                                {editingCell?.id === plan.id && editingCell?.field === 'volumeOrder' && editingCell?.isPurchasing ? (
                                  <input
                                    type="number" step="any"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none border-none rounded"
                                  />
                                ) : ((() => {
                                  const effectiveVol = pRecord?.volumeOrder !== undefined && pRecord.volumeOrder > 0 ? pRecord.volumeOrder : plan.contractVolume;
                                  return (
                                    <span onClick={() => startEditing(plan.id, 'volumeOrder', effectiveVol, true)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5" title={showNumber(effectiveVol)}>{showNumber(effectiveVol) || '-'}</span>
                                  );
                                })())}
                              </td>
                              {/* ĐƠN GIÁ BÁN */}
                              <td className="p-0 align-middle text-right font-sans tabular-nums text-slate-600 border-r border-slate-200 leading-tight">
                                {editingCell?.id === plan.id && editingCell?.field === 'unitPrice' && editingCell?.isPurchasing ? (
                                  <input
                                    type="number" step="any"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-right bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none border-none rounded"
                                  />
                                ) : ((() => {
                                  const effectivePrice = pRecord?.unitPrice || (plan as any).unitPrice || 0;
                                  return (
                                    <span onClick={() => startEditing(plan.id, 'unitPrice', effectivePrice, true)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-end px-1.5 py-1.5" title={showNumber(effectivePrice)}>{showNumber(effectivePrice) || '-'}</span>
                                  );
                                })())}
                              </td>
                              {/* VAT % */}
                              <td className="p-0 align-middle text-center font-sans tabular-nums text-slate-600 border-r border-slate-200 leading-tight">
                                {editingCell?.id === plan.id && editingCell?.field === 'vatRate' && editingCell?.isPurchasing ? (
                                  <input
                                    type="number" step="any"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none border-none rounded"
                                  />
                                ) : ((() => {
                                  const effectiveVat = pRecord?.vatRate !== undefined ? pRecord.vatRate : ((plan as any).vatRate !== undefined ? (plan as any).vatRate : 10);
                                  return (
                                    <span onClick={() => startEditing(plan.id, 'vatRate', effectiveVat, true)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 whitespace-nowrap overflow-hidden text-ellipsis" title={showNumber(effectiveVat)}>{showPercent(effectiveVat)}</span>
                                  );
                                })())}
                              </td>
                              {/* THÀNH TIỀN BÁN */}
                              <td className="p-1.5 align-middle text-right font-sans tabular-nums font-bold text-slate-800 border-r border-slate-200 leading-tight">
                                {(() => {
                                  const effectiveVol = pRecord?.volumeOrder || plan.contractVolume || 0;
                                  const effectivePrice = pRecord?.unitPrice || (plan as any).unitPrice || 0;
                                  const baseAmt = effectiveVol * effectivePrice;
                                  const effectiveVat =
                                    pRecord?.vatRate !== undefined && pRecord?.vatRate !== null
                                      ? Number(pRecord.vatRate)
                                      : ((plan as any).vatRate !== undefined && (plan as any).vatRate !== null
                                        ? Number((plan as any).vatRate)
                                        : 10);
                                  const savedTotal = Number(pRecord?.totalAmount ?? (plan as any).totalAmount ?? 0);
                                  const computedWithVat = Math.round(baseAmt * (1 + effectiveVat / 100));
                                  const effectiveTotal =
                                    baseAmt > 0
                                      ? computedWithVat
                                      : savedTotal;
                                  return showNumber(effectiveTotal) || '-';
                                })()}
                              </td>
                              {/* NHÀ CUNG CẤP (GIÁ VỐN) */}
                              <td className="p-0 align-middle text-center text-xs text-slate-700 border-r border-slate-200 leading-tight">
                                {editingCell?.id === plan.id && editingCell?.field === 'supplier' && editingCell?.isPurchasing ? (
                                  <input
                                    type="text"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    placeholder="Nhà cung cấp..."
                                    className="w-full text-center bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none border-none rounded"
                                  />
                                ) : (
                                  <span onClick={() => pRecord && startEditing(plan.id, 'supplier', pRecord.supplier || '', true)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 text-slate-800" title={pRecord?.supplier || 'Click để nhập'}>{pRecord?.supplier || <span className="text-slate-300 font-normal">-</span>}</span>
                                )}
                              </td>

                              {/* ĐÃ THANH TOÁN (GIÁ VỐN) */}
                              <td className="p-0 align-middle text-right font-sans tabular-nums text-slate-600 border-r border-slate-200 leading-tight">
                                {editingCell?.id === plan.id && editingCell?.field === 'costPaidAmount' && editingCell?.isPurchasing ? (
                                  <input
                                    type="number" step="any"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-right bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none border-none rounded"
                                  />
                                ) : (
                                  <div className="flex items-center justify-end gap-1 px-1 min-h-[32px]">
                                    {(() => {
                                      const matchedPR = purchaseRequests.find((pr) =>
                                        ['ORDERED', 'PARTIAL_RECEIVED', 'RECEIVED', 'DOCUMENT_RECONCILIATION', 'COMPLETED'].includes(pr.status) &&
                                        (pr.items || []).some((it: any) => it.materialPlanId === plan.id || it.id === plan.id || (it.stt && it.stt === plan.stt))
                                      );
                                      const matchedItem = matchedPR
                                        ? (matchedPR.items || []).find((it: any) => it.materialPlanId === plan.id || it.id === plan.id || (it.stt && it.stt === plan.stt))
                                        : undefined;
                                      const effectivePaidAmt = Math.max(
                                        Number(pRecord?.costPaidAmount || 0),
                                        Number((matchedItem as any)?.paidAmount || 0)
                                      );
                                      const prTotal = matchedPR
                                        ? (matchedPR.items || []).reduce((s, it: any) => s + Number(it.totalAmount ?? Number(it.unitPrice || 0) * Number(it.orderedQuantity || it.quantity || 0)), 0)
                                        : 0;
                                      const prPaid = matchedPR ? Number(matchedPR.paidAmount || 0) : 0;
                                      const rem = prTotal > 0 ? Math.max(0, prTotal - prPaid) : 0;
                                      const canShowYctt = Boolean(
                                        matchedPR &&
                                        matchedPR.paymentStatus !== 'PENDING_ACCOUNTANT' &&
                                        !(prTotal > 0 && rem <= 0) &&
                                        effectivePaidAmt === 0
                                      );
                                      return (
                                        <>
                                          <span
                                            onClick={() => pRecord && startEditing(plan.id, 'costPaidAmount', effectivePaidAmt || pRecord.costPaidAmount, true)}
                                            className="cursor-pointer hover:bg-slate-100 flex-1 text-right px-1 py-1 text-blue-700 font-semibold rounded"
                                            title={effectivePaidAmt > 0 ? `${showNumber(effectivePaidAmt)} đ (Click để chỉnh sửa)` : 'Click để nhập số tiền đã thanh toán'}
                                          >
                                            {effectivePaidAmt > 0 ? showNumber(effectivePaidAmt) : '-'}
                                          </span>
                                          {canShowYctt && matchedPR && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setFinancePaymentTarget({ req: matchedPR, defaultAmount: rem > 0 ? rem : undefined });
                                              }}
                                              title={`Tạo Yêu cầu thanh toán cho [${matchedPR.code}]`}
                                              className="px-1.5 py-0.5 rounded bg-white hover:bg-slate-50 text-emerald-700 border border-slate-200 text-[11px] font-bold shrink-0 cursor-pointer"
                                            >
                                              YCTT
                                            </button>
                                          )}
                                        </>
                                      );
                                    })()}
                                  </div>
                                )}
                              </td>

                              {/* NGÀY THANH TOÁN */}
                              <td className="p-0 align-middle text-center text-xs text-slate-700 border-r border-slate-200 leading-tight">
                                {editingCell?.id === plan.id && editingCell?.field === 'costPaymentDate' && editingCell?.isPurchasing ? (
                                  <input
                                    type="date"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none border-none rounded"
                                  />
                                ) : (
                                  <span onClick={() => pRecord && startEditing(plan.id, 'costPaymentDate', pRecord.costPaymentDate || '', true)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 text-slate-800" title={pRecord?.costPaymentDate || 'Click để chọn ngày'}>{pRecord?.costPaymentDate || <span className="text-slate-300 font-normal">-</span>}</span>
                                )}
                              </td>

                              {/* HÌNH THỨC TT */}
                              <td className="p-0 align-middle text-center text-xs text-slate-700 border-r border-slate-200 leading-tight">
                                {editingCell?.id === plan.id && editingCell?.field === 'costPaymentMethod' && editingCell?.isPurchasing ? (
                                  <CustomSelect
                                    value={tempValue || 'Chuyển khoản'}
                                    onChange={(e) => {
                                      setTempValue(e.target.value);
                                      if (pRecord) onUpdatePurchasing(pRecord.id, { ...pRecord, costPaymentMethod: e.target.value });
                                      setEditingCell(null);
                                    }}
                                    className="w-full text-center bg-white text-slate-900 font-semibold text-xs px-1 py-1 h-[28px] rounded border"
                                  >
                                    <option value="Chuyển khoản">Chuyển khoản</option>
                                    <option value="Tiền mặt">Tiền mặt</option>
                                    <option value="Ví điện tử">Ví điện tử</option>
                                    <option value="Khác">Khác</option>
                                  </CustomSelect>
                                ) : (
                                  <span onClick={() => pRecord && startEditing(plan.id, 'costPaymentMethod', pRecord.costPaymentMethod || '', true)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 text-slate-800" title={pRecord?.costPaymentMethod || 'Click để chọn'}>{pRecord?.costPaymentMethod || <span className="text-slate-300 font-normal">-</span>}</span>
                                )}
                              </td>

                              {/* NGƯỜI THANH TOÁN */}
                              <td className="p-0 align-middle text-center text-xs text-slate-700 border-r border-slate-200 leading-tight">
                                {editingCell?.id === plan.id && editingCell?.field === 'costPayerName' && editingCell?.isPurchasing ? (
                                  <input
                                    type="text"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    placeholder="Tên người thanh toán..."
                                    className="w-full text-center bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none border-none rounded"
                                  />
                                ) : (
                                  <span onClick={() => pRecord && startEditing(plan.id, 'costPayerName', pRecord.costPayerName || '', true)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 text-slate-800" title={pRecord?.costPayerName || 'Click để nhập'}>{pRecord?.costPayerName || <span className="text-slate-300 font-normal">-</span>}</span>
                                )}
                              </td>
                              {/* LỢI NHUẬN (= Thành tiền bán - Giá vốn) */}
                              <td className="p-1.5 align-middle text-right font-sans tabular-nums font-bold text-emerald-700 border-r border-slate-200 leading-tight">
                                {(() => {
                                  const effectiveVol = pRecord?.volumeOrder || plan.contractVolume || 0;
                                  const effectivePrice = pRecord?.unitPrice || (plan as any).unitPrice || 0;
                                  const effectiveVat = pRecord?.vatRate !== undefined && pRecord?.vatRate !== null ? Number(pRecord.vatRate) : ((plan as any).vatRate !== undefined && (plan as any).vatRate !== null ? Number((plan as any).vatRate) : 10);
                                  const effectiveVatAmt = effectiveVat === 0 ? 0 : (pRecord?.vatAmount || Math.round(effectiveVol * effectivePrice * effectiveVat / 100));
                                  const effectiveTotal = pRecord?.totalAmount || (plan as any).totalAmount || (Math.round(effectiveVol * effectivePrice) + effectiveVatAmt);
                                  const costAmount = Number(pRecord?.costPaidAmount || 0) > 0 ? Number(pRecord?.costPaidAmount) : Number(pRecord?.prepayAmount || 0);
                                  const profit = effectiveTotal - costAmount;
                                  return (
                                    <span className={profit < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                                      {showNumber(profit) || '0'}
                                    </span>
                                  );
                                })()}
                              </td>

                              {/* TÌNH TRẠNG HĐ */}
                              <td className="p-1 align-middle text-center border-r border-slate-200">
                                <CustomSelect
                                  value={pRecord?.contractStatus || 'Chưa ký'}
                                  onChange={(e) => { if (pRecord) onUpdatePurchasing(pRecord.id, { ...pRecord, contractStatus: e.target.value }) }}
                                  className={`w-full min-w-0 rounded border px-1 py-0.5 text-[11px] font-bold focus:ring-2 focus:ring-primary focus:outline-none focus:bg-white transition-colors ${getStatusColorStyle(pRecord?.contractStatus || 'Chưa ký')}`}
                                >
                                  <option value="Chưa ký" className={getStatusColorStyle('Chưa ký')}>Chưa ký</option>
                                  <option value="Đã ký" className={getStatusColorStyle('Đã ký')}>Đã ký</option>
                                  <option value="Đang thương thảo" className={getStatusColorStyle('Đang thương thảo')}>Đang thương thảo</option>
                                </CustomSelect>
                              </td>
                              {/* HẠN THANH TOÁN */}
                              <td className="p-0 align-middle text-center font-sans tabular-nums text-slate-600 truncate border-r border-slate-200">
                                {editingCell?.id === plan.id && editingCell?.field === 'paymentDate' && editingCell?.isPurchasing ? (
                                  <input
                                    type="date"
                                    value={tempValue}
                                    onChange={(e) => setTempValue(e.target.value)}
                                    onBlur={() => saveEditing(plan, pRecord)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                    autoFocus
                                    className="w-full text-center bg-white text-slate-600 focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none border-none rounded"
                                  />
                                ) : (
                                  <span onClick={() => pRecord && startEditing(plan.id, 'paymentDate', pRecord.paymentDate, true)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5">{pRecord?.paymentDate || ''}</span>
                                )}
                              </td>
                              {/* HÓA ĐƠN VAT */}
                              <td className="p-1 align-middle text-center border-r border-slate-200">
                                <CustomSelect
                                  value={pRecord?.invoiceStatus || 'Chưa xuất HĐ'}
                                  onChange={(e) => { if (pRecord) onUpdatePurchasing(pRecord.id, { ...pRecord, invoiceStatus: e.target.value }) }}
                                  className={`w-full min-w-0 border-0 bg-transparent rounded px-1 py-0.5 text-[11px] font-semibold hover:bg-slate-100/70 focus:outline-none focus:bg-white transition-colors ${getTextColorStyle(pRecord?.invoiceStatus || 'Chưa xuất HĐ')}`}
                                >
                                  <option value="Chưa xuất HĐ" className={getTextColorStyle('Chưa xuất HĐ')}>Chưa xuất HĐ</option>
                                  <option value="Đã xuất HĐ" className={getTextColorStyle('Đã xuất HĐ')}>Đã xuất HĐ</option>
                                  <option value="Ko có HĐ" className={getTextColorStyle('Ko có HĐ')}>Ko có HĐ</option>
                                  <option value="Nhân công" className={getTextColorStyle('Nhân công')}>Nhân công</option>
                                </CustomSelect>
                              </td>
                            </>
                          )}

                          {subTab === 'TECH' ? (
                            <td className="bg-white group-hover:bg-slate-50 border-r border-slate-200 py-1 px-1.5 align-middle text-slate-500 text-[11px] truncate">
                              {editingCell?.id === plan.id && editingCell?.field === 'notes' ? (
                                <input
                                  type="text"
                                  value={tempValue}
                                  onChange={(e) => setTempValue(e.target.value)}
                                  onBlur={() => saveEditing(plan, pRecord)}
                                  onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                  autoFocus
                                  placeholder="Nhập ghi chú..."
                                  className="w-full bg-white text-slate-700 focus:outline-primary text-[11px] px-1 py-0.5 box-border outline-none border border-slate-200 rounded"
                                />
                              ) : (
                                <div onClick={() => startEditing(plan.id, 'notes', cleanTechNotes(plan.notes))} className="cursor-pointer hover:bg-slate-100 flex items-center gap-1 w-full truncate" title={plan.issueContent ? `Vướng mắc: ${getIssueContentText(plan.issueContent)} | ${cleanTechNotes(plan.notes)}` : cleanTechNotes(plan.notes)}>
                                  {plan.issueContent && (
                                    <span className="text-rose-600 font-semibold truncate flex items-center gap-0.5 shrink-0">
                                      <span className="material-symbols-outlined text-[12px]">warning</span>
                                      {getIssueContentText(plan.issueContent)}
                                    </span>
                                  )}
                                  {cleanTechNotes(plan.notes) ? (
                                    <span className="text-slate-600 truncate">{cleanTechNotes(plan.notes)}</span>
                                  ) : !plan.issueContent ? (
                                    <span className="text-slate-300 italic">-</span>
                                  ) : null}
                                </div>
                              )}
                            </td>
                          ) : (
                            <td className="bg-white group-hover:bg-slate-50 border-r border-slate-200 p-0 align-middle text-slate-500">
                              {editingCell?.id === plan.id && editingCell?.field === 'notes' && editingCell.isPurchasing === (subTab === 'FINANCE') ? (
                                <input
                                  type="text"
                                  value={tempValue}
                                  onChange={(e) => setTempValue(e.target.value)}
                                  onBlur={() => saveEditing(plan, pRecord)}
                                  onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan, pRecord); if (e.key === 'Escape') setEditingCell(null); }}
                                  autoFocus
                                  className="w-full bg-white text-slate-500 focus:outline-primary text-xs px-1.5 py-1.5 h-[28px] box-border outline-none shadow-sm border-none rounded"
                                />
                              ) : (
                                <div onClick={() => {
                                  if (subTab === 'FINANCE') {
                                    if (pRecord) startEditing(plan.id, 'notes', cleanNotes(pRecord.notes) || '', true);
                                  } else {
                                    startEditing(plan.id, 'notes', cleanDocNotes(plan.notes), false);
                                  }
                                }} className="w-full min-h-[32px] cursor-pointer hover:bg-slate-100 flex items-center px-1.5 py-1.5" title={subTab === 'FINANCE' ? cleanNotes(pRecord?.notes) : cleanDocNotes(plan.notes)}>
                                  <span className="truncate flex-1">{subTab === 'FINANCE' ? cleanNotes(pRecord?.notes) : cleanDocNotes(plan.notes)}</span>
                                </div>
                              )}
                            </td>
                          )}

                          <td className="bg-white group-hover:bg-slate-50 border-l border-slate-200 p-1.5 align-middle text-slate-500 min-w-[120px]">
                            {(() => {
                              const prAudits: any[] = [];
                              const planName = String(plan.jobContent || '').trim();
                              for (const req of purchaseRequests) {
                                const matchItem = (req.items || []).find(
                                  (it: any) =>
                                    it.materialPlanId === plan.id ||
                                    it.planId === plan.id ||
                                    it.id === plan.id ||
                                    (planName && (String(it.materialName || '').trim() === planName || String(it.name || '').trim() === planName))
                                );
                                if (matchItem) {
                                  if (Array.isArray((matchItem as any).auditHistory)) {
                                    prAudits.push(...(matchItem as any).auditHistory);
                                  }
                                  if (Array.isArray((req as any).auditHistory)) {
                                    prAudits.push(...(req as any).auditHistory);
                                  }
                                }
                              }
                              const mergedHistory = [
                                ...(Array.isArray((plan as any).auditHistory) ? (plan as any).auditHistory : []),
                                ...(Array.isArray((pRecord as any)?.auditHistory) ? (pRecord as any).auditHistory : []),
                                ...prAudits,
                              ];
                              return (
                                <AuditInfoCell 
                                  updatedBy={subTab === 'FINANCE' ? (pRecord?.updatedBy || plan.updatedBy) : (plan.updatedBy || pRecord?.updatedBy)} 
                                  updatedAt={subTab === 'FINANCE' ? (pRecord?.updatedAt || plan.updatedAt) : (plan.updatedAt || pRecord?.updatedAt)} 
                                  projectCode={plan.projectCode}
                                  itemTitle={plan.jobContent || (pRecord as any)?.content}
                                  auditHistory={mergedHistory.length > 0 ? mergedHistory : undefined}
                                />
                              );
                            })()}
                          </td>
                      </tr>
                      );
                    })
            )}
          </tbody>
          {subTab === 'FINANCE' && (
            <tfoot className="sticky bottom-0 z-30 border-t-2 border-slate-400 bg-slate-100 font-extrabold text-slate-800 shadow-[0_-3px_10px_rgba(0,0,0,0.12)] text-[11px]">
              <tr className="bg-slate-100">
                <td style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)", borderRight: '1px solid #94a3b8' }} className="bg-slate-100 px-0 py-2 text-center font-black">
                  ∑
                </td>
                <td style={{ borderRight: '1px solid #94a3b8' }} className="sticky left-0 z-20 bg-slate-100 px-2 py-2 text-left font-black uppercase text-primary min-w-[180px] shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">
                  TỔNG DỰ ÁN
                </td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-right font-sans tabular-nums font-black text-slate-900 px-1.5">{showNumber(totals.sell) || '0'}</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-right font-sans tabular-nums font-black text-slate-900 px-1.5">{showNumber(totals.costPaid) || '0'}</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-right font-sans tabular-nums font-black px-1.5">
                  <span className={totals.profit < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                    {showNumber(totals.profit) || '0'}
                  </span>
                </td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="border-r border-slate-300 p-1 text-center">-</td>
                <td className="p-1 text-center">-</td>
              </tr>
            </tfoot>
          )}
        </table>
        )}
      </div>

      {/* Pagination Controls */}
      {(() => {
        const uncollapsedRows = groupedData.filter(plan => plan.isSec || !collapsedSections.has(plan._sectionKey || ''));
        const totalRows = uncollapsedRows.length;
        if (totalRows === 0) return null;

        if (tablePaginationMode === 'infinite') {
          return null;
        }

        const effectivePageSize = tablePageSize || 25;
        const totalPages = Math.max(1, Math.ceil(totalRows / effectivePageSize));
        return (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-2 text-xs text-slate-600 shrink-0 select-none">
            <div className="flex items-center gap-2">
              <span className="font-medium whitespace-nowrap">Hiển thị {(tablePage - 1) * effectivePageSize + 1}-{Math.min(tablePage * effectivePageSize, totalRows)} / {totalRows} mục</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={tablePage <= 1}
                onClick={() => setTablePage(1)}
                className="rounded-none border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
              >
                Đầu
              </button>
              <button
                type="button"
                disabled={tablePage <= 1}
                onClick={() => setTablePage(p => Math.max(1, p - 1))}
                className="rounded-none border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
              >
                Trước
              </button>
              <span className="px-3 font-semibold text-slate-700 whitespace-nowrap">
                Trang {tablePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={tablePage >= totalPages}
                onClick={() => setTablePage(p => Math.min(totalPages, p + 1))}
                className="rounded-none border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
              >
                Sau
              </button>
              <button
                type="button"
                disabled={tablePage >= totalPages}
                onClick={() => setTablePage(totalPages)}
                className="rounded-none border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
              >
                Cuối
              </button>
            </div>
          </div>
        );
      })()}

      <Toast
        show={toast.show}
        message={toast.message}
        type={toast.type}
        onClose={() => setToast(prev => ({ ...prev, show: false }))}
      />

      {/* Modal Lập Yêu cầu mua hàng đa cấp */}
      {isPurchaseRequestModalOpen && (
        <PurchaseRequestModal
          isOpen={isPurchaseRequestModalOpen}
          onClose={() => setIsPurchaseRequestModalOpen(false)}
          selectedItems={selectableItems.filter(p => selectedIds.has(p.id))}
          projectCode={selectedProject || 'COMPANY'}
          projectName={selectedProject || 'Dự án'}
          engineers={engineers}
          currentUser={user}
          onSubmit={handleCreatePurchaseRequestSubmit}
        />
      )}

      {/* Modal Danh sách duyệt Yêu cầu mua hàng đa cấp */}
      {isPurchaseRequestListModalOpen && (
        <PurchaseRequestListModal
          isOpen={isPurchaseRequestListModalOpen}
          onClose={() => setIsPurchaseRequestListModalOpen(false)}
          requests={selectedProject
            ? purchaseRequests.filter((r: any) => {
                const sel = String(selectedProject).trim().toUpperCase();
                return (
                  String(r.projectCode || '').trim().toUpperCase() === sel ||
                  String(r.projectId || '').trim().toUpperCase() === sel
                );
              })
            : purchaseRequests}
          currentUser={user}
          loading={loadingPurchaseRequests}
          onRefresh={fetchPurchaseRequests}
          onApproveByChecker={handleApprovePurchaseByChecker}
          onApproveByReviewer={handleApprovePurchaseByReviewer}
          onReject={handleRejectPurchase}
          onMarkOrdered={handleMarkPurchaseOrdered}
        />
      )}

      {financePaymentTarget && (
        <PurchasePaymentModal
          isOpen={!!financePaymentTarget}
          onClose={() => setFinancePaymentTarget(null)}
          purchaseRequest={financePaymentTarget.req}
          defaultAmount={financePaymentTarget.defaultAmount}
          currentUser={user}
          onCompleted={async (_updatedReq, flowType) => {
            await fetchPurchaseRequests();
            showToast(
              flowType === 'SELF_UNDER_5M'
                ? 'Đã tự thanh toán (< 5 triệu) và đồng bộ về tab Mua hàng!'
                : 'Đã gửi Yêu cầu thanh toán (≥ 5 triệu) lên Trung tâm Phê duyệt cho Kế toán!',
              'success'
            );
          }}
        />
      )}
    </div>
  );
};
