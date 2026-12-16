import { doubleTapTouch } from '../../utils/touchUtils';
import React, { useMemo, useState } from 'react';
import { ProjectMaterialPlan, getStatusColorStyle, PURCHASE_STATUS_OPTIONS, CONSTRUCTION_STATUS_OPTIONS } from '../../types';
import { CustomSelect } from '@/components/common/CustomSelect';
import { compareTaskStt } from '../../utils/taskTreeUtils';
import { stripDiscussionThread } from '../../utils/taskDiscussion';
import { useTableColumnResize } from '../../services/useTableColumnResize';
import { ColumnResizeHandle } from '../../components/common/ColumnResizeHandle';

interface MaterialPlanTabProps {
  data: ProjectMaterialPlan[];
  onEdit: (plan: ProjectMaterialPlan) => void;
  onDelete: (id: string) => void;
  onUpdate: (id: string, plan: Partial<ProjectMaterialPlan>) => void | Promise<void>;
  onAddSubtask?: (plan: ProjectMaterialPlan, suggestedStt?: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  userRole?: string;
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
    // Sub-level with single dot (e.g. 33.1, 1.1)
    if (/^\d+\.\d+$/.test(stt)) return true;
    // Uppercase text header
    if (text === text.toUpperCase() && /[A-ZÀ-Ỹ]/.test(text)) return true;
  }
  return false;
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
    .split('[DOC-NOTE]')[0].split('|')
    .map(s => s.trim())
    .filter(s => Boolean(s) && !s.startsWith('{') && !s.includes('"senderId"') && s !== ']')
    .join(' | ');
};

const showNumber = (value?: number) => {
  const n = Number(value || 0);
  return n ? n.toLocaleString('vi-VN') : '';
};

const showProgress = (value?: string) => {
  if (!value) return '';
  const n = Number(value);
  if (Number.isFinite(n) && n > 0 && n <= 1) return `${Math.round(n * 100)}%`;
  return value;
};



const yesNo = (value?: boolean) => value ? 'Có' : '';

export const MaterialPlanTab: React.FC<MaterialPlanTabProps> = ({
  data, onEdit, onDelete, onUpdate, onAddSubtask, searchQuery, setSearchQuery, statusFilter, setStatusFilter, userRole
}) => {
  const [subTab, setSubTab] = useState<'TECH' | 'ORDER' | 'DOCS'>('TECH');
  const [filterParent, setFilterParent] = useState('all');
  const [filterUnit, setFilterUnit] = useState('all');
  const [filterProgress, setFilterProgress] = useState('all');
  const [filterOrder, setFilterOrder] = useState('all');
  const [filterConstruction, setFilterConstruction] = useState('all');

  const parentOptions = useMemo(() => {
    const parents = data.filter(p => {
      const stt = String(p.stt || '').trim();
      const notes = String(p.notes || '').toLowerCase();
      return notes.includes('[section]') || /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i.test(stt);
    });
    return [{ id: 'all', label: 'Tất cả' }, ...parents.map(p => ({ id: p.id, label: p.jobContent }))];
  }, [data]);
  
  const unitOptions = useMemo(() => ['all', ...Array.from(new Set(data.map(p => p.unit).filter(Boolean)))], [data]);
  const progressOptions = useMemo(() => ['all', ...Array.from(new Set(data.map(p => p.progressStatus).filter(Boolean)))], [data]);
  const orderOptions = useMemo(() => ['all', ...Array.from(new Set(data.map(p => p.orderedStatus).filter(Boolean)))], [data]);
  const constructionOptions = useMemo(() => ['all', ...Array.from(new Set(data.map(p => p.techSpecStatus).filter(Boolean)))], [data]);

  const [editingCell, setEditingCell] = useState<{ id: string; field: keyof ProjectMaterialPlan } | null>(null);
  const [tempValue, setTempValue] = useState<any>('');

  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const toggleSection = (sectionKey: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev);
      if (next.has(sectionKey)) { next.delete(sectionKey); } else { next.add(sectionKey); }
      return next;
    });
  };

  const { filteredData, resolveParentId, getSectionIndexForItem } = useMemo(() => {
    let filtered = [...data];
    if (searchQuery) {
        const q = searchQuery.toLowerCase();
        filtered = filtered.filter(p => 
            p.jobContent?.toLowerCase().includes(q) || 
            p.unit?.toLowerCase().includes(q) || 
            p.notes?.toLowerCase().includes(q)
        );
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
      if (/^[A-Z]{1,2}$/.test(stt) || /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i.test(stt)) {
        return true;
      }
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
          const diff = (ka[i] ?? Infinity) - (kb[i] ?? Infinity);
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
      // Fallback: find closest section header preceding this item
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
    if (filterConstruction !== 'all') {
      filtered = filtered.filter(p => p.techSpecStatus === filterConstruction || isParentRow(p));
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

    const sortedFiltered = filtered.sort((a, b) => {
      const sttCompare = compareTaskStt(a.stt, b.stt);
      if (sttCompare !== 0) return sttCompare;
      return (a.jobContent || '').localeCompare(b.jobContent || '', 'vi', { numeric: true, sensitivity: 'base' });
    });
    return { filteredData: sortedFiltered, resolveParentId, getSectionIndexForItem };
  }, [data, searchQuery, statusFilter, filterParent, filterUnit, filterProgress, filterOrder, filterConstruction]);

  const startEditing = (id: string, field: keyof ProjectMaterialPlan, value: any) => {
    if (userRole === 'engineer') return;
    setEditingCell({ id, field });
    if (field === 'progressStatus' || field === 'orderedStatus') {
      setTempValue(value || '');
    } else {
      setTempValue(value === undefined || value === null ? '' : value);
    }
  };

  const saveEditing = (plan: ProjectMaterialPlan) => {
    if (!editingCell) return;
    const { id, field } = editingCell;

    // Kiểm tra nếu giá trị không hề thay đổi thì thoát ngay, không cập nhật gì
    const origVal = (plan as any)[field];
    if (field === 'notes') {
      const cleanCur = String(plan.notes || '').replace(/(\[order:[\d.]+\]|\[section\]|\[contractor\]|\[owner\])/gi, '').trim();
      const cleanNew = String(tempValue || '').trim();
      if (cleanCur === cleanNew) { setEditingCell(null); return; }
    } else if (field === 'contractVolume' || field === 'orderedVolume') {
      if (Number(tempValue || 0) === Number(origVal || 0)) { setEditingCell(null); return; }
    } else if (field === 'docCo' || field === 'docCq' || field === 'docFireInspection' || field === 'dispatchToSite') {
      const boolNew = tempValue === true || tempValue === 'true' || tempValue === 'Có';
      if (boolNew === Boolean(origVal)) { setEditingCell(null); return; }
    } else {
      if (String(tempValue ?? '').trim() === String(origVal ?? '').trim()) { setEditingCell(null); return; }
    }

    let finalValue = tempValue;
    if (field === 'notes') {
      const existingTags = String(plan.notes || '').match(/(\[order:[\d.]+\]|\[section\]|\[contractor\]|\[owner\])/gi) || [];
      const threadIdx = String(plan.notes || '').indexOf('[THREAD:');
      const threadTag = threadIdx !== -1 ? String(plan.notes || '').slice(threadIdx).trim() : '';
      let updatedNote = [...existingTags, typeof tempValue === 'string' ? tempValue.trim() : tempValue].filter(Boolean).join(' | ');
      if (threadTag) updatedNote = `${updatedNote} ${threadTag}`.trim();
      finalValue = updatedNote;
    } else if (
      field === 'contractVolume' || field === 'orderedVolume') {
      finalValue = Number(tempValue || 0);
    } else if (field === 'progressStatus' || field === 'orderedStatus') {
      finalValue = tempValue;
    } else if (field === 'docCo' || field === 'docCq' || field === 'docFireInspection' || field === 'dispatchToSite') {
      finalValue = tempValue === true || tempValue === 'true' || tempValue === 'Có';
    }

    onUpdate(id, { [field]: finalValue });
    setEditingCell(null);
  };

  const defaultColWidths = useMemo(() => {
    if (subTab === 'TECH') {
      return {
        col_stt: 50,
        col_content: 200,
        col_unit: 65,
        col_contract_qty: 85,
        col_model: 90,
        col_origin: 80,
        col_progress: 120,
        col_tech_brand: 60,
        col_expected_date: 130,
        col_updated: 120,
        col_actions: 60,
      };
    }
    if (subTab === 'ORDER') {
      return {
        col_stt: 50,
        col_content: 200,
        col_unit: 65,
        col_contract_qty: 85,
        col_model: 90,
        col_origin: 80,
        col_order_qty: 65,
        col_order_status: 125,
        col_available_date: 90,
        col_issue_content: 110,
        col_issue_status: 80,
        col_notes: 110,
      };
    }
    // DOCS
    return {
      col_stt: 50,
      col_content: 200,
      col_unit: 65,
      col_contract_qty: 85,
      col_model: 90,
      col_origin: 80,
      col_co: 40,
      col_cq: 40,
      col_fire: 60,
      col_dispatch: 60,
      col_date: 60,
      col_notes: 110,
    };
  }, [subTab]);

  const { widths: colWidths, startResize } = useTableColumnResize({
    tableId: `table_material_plan_${subTab}`,
    defaultWidths: defaultColWidths as unknown as Record<string, number>,
  });

  const maxSttWidth = React.useMemo(() => {
    let maxLen = 3;
    data.forEach(t => {
      const rawVal = String((t as any).computedStt || t.stt || '').trim();
      const match = rawVal.match(/^[\d.]+/);
      const cleanVal = match ? match[0] : rawVal.split(/[\s\-]/)[0];
      if (cleanVal.length > maxLen) maxLen = cleanVal.length;
    });
    const calculated = Math.round(maxLen * 5.2 + 5);
    return Math.max(26, Math.min(45, calculated));
  }, [data]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
            <div className="flex flex-col border-b border-slate-200 sticky top-0 z-10 bg-slate-50">
        <div className="flex px-4 gap-4 border-b border-slate-200">
          <button
            onClick={() => setSubTab('TECH')}
            className={`app-tab-button flex items-center gap-2.5 px-3 py-3 border-b-2 transition-all whitespace-nowrap ${subTab === 'TECH' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'}`}
          >
            Kỹ thuật & tiến độ
          </button>
          <button
            onClick={() => setSubTab('ORDER')}
            className={`app-tab-button flex items-center gap-2.5 px-3 py-3 border-b-2 transition-all whitespace-nowrap ${subTab === 'ORDER' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'}`}
          >
            Đặt hàng & vướng mắc
          </button>
          <button
            onClick={() => setSubTab('DOCS')}
            className={`app-tab-button flex items-center gap-2.5 px-3 py-3 border-b-2 transition-all whitespace-nowrap ${subTab === 'DOCS' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'}`}
          >
            Chứng từ & giao hàng
          </button>
        </div>

        <div className="flex items-center gap-3 px-4 py-2 bg-white border-b border-slate-200 text-xs text-slate-600 flex-wrap">
          <div className="flex items-center gap-2.5 font-bold text-slate-500 whitespace-nowrap">
            <span className="material-symbols-outlined text-[16px]">filter_list</span>
          </div>
          
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium whitespace-nowrap">Đầu mục:</span>
              <CustomSelect
                value={filterParent}
                onChange={e => setFilterParent(e.target.value)}
                className="min-w-[70px] max-w-[100px] border border-slate-200 rounded px-1.5 py-0.5 bg-white text-xs"
              >
                {parentOptions.map(opt => {
                  let label = opt.label;
                  if (label && label.length > 30) label = label.slice(0, 30) + '...';
                  return <option key={opt.id} value={opt.id}>{opt.id === 'all' ? 'Tất cả' : label}</option>;
                })}
              </CustomSelect>
            </div>
            
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium whitespace-nowrap">ĐVT:</span>
              <CustomSelect
                value={filterUnit}
                onChange={e => setFilterUnit(e.target.value)}
                className="min-w-[50px] max-w-[90px] border border-slate-200 rounded px-1.5 py-0.5 bg-white text-xs"
              >
                {unitOptions.map(opt => (
                  <option key={opt} value={opt}>{opt === 'all' ? 'Tất cả' : opt}</option>
                ))}
              </CustomSelect>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium whitespace-nowrap">Tiến độ:</span>
              <CustomSelect
                value={filterProgress}
                onChange={e => setFilterProgress(e.target.value)}
                className="min-w-[70px] max-w-[100px] border border-slate-200 rounded px-1.5 py-0.5 bg-white text-xs"
              >
                {progressOptions.map(opt => (
                  <option key={opt} value={opt}>{opt === 'all' ? 'Tất cả' : opt}</option>
                ))}
              </CustomSelect>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium whitespace-nowrap">Mua hàng:</span>
              <CustomSelect
                value={filterOrder}
                onChange={e => setFilterOrder(e.target.value)}
                className="min-w-[70px] max-w-[100px] border border-slate-200 rounded px-1.5 py-0.5 bg-white text-xs"
              >
                {orderOptions.map(opt => (
                  <option key={opt} value={opt}>{opt === 'all' ? 'Tất cả' : opt}</option>
                ))}
              </CustomSelect>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium whitespace-nowrap">Tình trạng:</span>
              <CustomSelect
                value={filterConstruction}
                onChange={e => setFilterConstruction(e.target.value)}
                className="min-w-[70px] max-w-[100px] border border-slate-200 rounded px-1.5 py-0.5 bg-white text-xs"
              >
                {constructionOptions.map(opt => (
                  <option key={opt} value={opt}>{opt === 'all' ? 'Tất cả' : opt}</option>
                ))}
              </CustomSelect>
            </div>
          </div>
        </div>
      </div>

      <div className="w-full max-w-full min-h-0 flex-1 overflow-x-auto table-scrollbar custom-scrollbar">
        <table className="w-full table-fixed min-w-[1150px] border-collapse text-left text-xs" style={{ "--stt-width": `${maxSttWidth}px` } as React.CSSProperties}>
          <colgroup>
            <col style={{ width: colWidths.col_stt }} />
            <col style={{ width: colWidths.col_content }} />
            <col style={{ width: colWidths.col_unit }} />
            <col style={{ width: colWidths.col_contract_qty }} />
            <col style={{ width: colWidths.col_model }} />
            <col style={{ width: colWidths.col_origin }} />
            {subTab === 'TECH' && (
              <>
                <col style={{ width: colWidths.col_tech_brand }} />
                <col style={{ width: colWidths.col_expected_date }} />
                <col style={{ width: colWidths.col_updated }} />
                <col style={{ width: colWidths.col_progress }} />
              </>
            )}
            {subTab === 'ORDER' && (
              <>
                <col style={{ width: (colWidths as any).col_order_qty }} />
                <col style={{ width: (colWidths as any).col_order_status }} />
                <col style={{ width: (colWidths as any).col_available_date }} />
                <col style={{ width: (colWidths as any).col_issue_content }} />
                <col style={{ width: (colWidths as any).col_issue_status }} />
              </>
            )}
            {subTab === 'DOCS' && (
              <>
                <col style={{ width: (colWidths as any).col_co }} />
                <col style={{ width: (colWidths as any).col_cq }} />
                <col style={{ width: (colWidths as any).col_fire }} />
                <col style={{ width: (colWidths as any).col_dispatch }} />
                <col style={{ width: (colWidths as any).col_date }} />
              </>
            )}
            <col style={{ width: colWidths.col_actions ?? (colWidths as any).col_notes }} />
          </colgroup>
          <thead className="sticky top-0 z-30 border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-tight text-slate-600">
            <tr className="bg-slate-50">
              <th rowSpan={2} style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)", borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="sticky left-0 z-20 bg-slate-50 bg-clip-padding px-0.5 py-1 text-center font-extrabold whitespace-nowrap relative">STT<ColumnResizeHandle onMouseDown={(e) => startResize('col_stt', e)} /></th>
              <th rowSpan={2} style={{ minWidth: 280, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8'  , left: "var(--stt-width)" }} className="sticky z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] bg-slate-50 bg-clip-padding px-1.5 py-1 font-extrabold text-left relative" >NỘI DUNG<ColumnResizeHandle onMouseDown={(e) => startResize('col_content', e)} /></th>
              <th rowSpan={2} style={{ width: 65, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight relative">ĐVT<ColumnResizeHandle onMouseDown={(e) => startResize('col_unit', e)} /></th>
              <th rowSpan={2} style={{ width: 50, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight relative">KL HĐ<ColumnResizeHandle onMouseDown={(e) => startResize('col_contract_qty', e)} /></th>
              <th rowSpan={2} style={{ width: 100, borderRight: "1px solid #94a3b8", borderBottom: "1px solid #94a3b8" }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight relative">MÃ HIỆU<ColumnResizeHandle onMouseDown={(e) => startResize('col_model', e)} /></th>
              <th rowSpan={2} style={{ width: 100, borderRight: "1px solid #94a3b8", borderBottom: "1px solid #94a3b8" }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight relative">XUẤT XỨ<ColumnResizeHandle onMouseDown={(e) => startResize('col_origin', e)} /></th>

              {subTab === 'TECH' && (
                <>
                  <th colSpan={3} style={{ borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">TIÊU CHUẨN KỸ THUẬT</th>
                  <th rowSpan={2} style={{ width: 125, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">TIẾN ĐỘ</th>
                </>
              )}

              {subTab === 'ORDER' && (
                <>
                  <th rowSpan={2} style={{ width: 65, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">KL ĐẶT HÀNG</th>
                  <th rowSpan={2} style={{ width: 125, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">TT ĐẶT HÀNG</th>
                  <th rowSpan={2} style={{ width: 90, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">NGÀY CÓ HÀNG</th>
                  <th colSpan={2} style={{ borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">VƯỚNG MẮC/ TỒN ĐỌNG</th>
                </>
              )}

              {subTab === 'DOCS' && (
                <>
                  <th colSpan={3} style={{ borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">CHỨNG TỪ HÀNG HÓA</th>
                  <th colSpan={2} style={{ borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1.5 text-center leading-tight">LUÂN CHUYỂN VẬT TƯ</th>
                </>
              )}
              <th rowSpan={2} style={{ width: 110, borderBottom: '1px solid #94a3b8' }} className="sticky right-0 z-20 bg-slate-50 bg-clip-padding px-1.5 py-1.5 text-center leading-tight">GHI CHÚ</th>
            </tr>
            <tr className="bg-slate-50">
              {subTab === 'TECH' && (
                <>
                  <th style={{ width: 90, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">CHÀO HÀNG</th>
                  <th style={{ width: 90, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">ĐÁP ỨNG KỸ THUẬT</th>
                  <th style={{ width: 125, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">TÌNH TRẠNG</th>
                </>
              )}
              {subTab === 'ORDER' && (
                <>
                  <th style={{ width: 110, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">NỘI DUNG</th>
                  <th style={{ width: 80, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">TT XỬ LÝ</th>
                </>
              )}
              {subTab === 'DOCS' && (
                <>
                  <th style={{ width: 40, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">CO</th>
                  <th style={{ width: 40, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">CQ</th>
                  <th style={{ width: 60, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">KIỂM ĐỊNH PCCC</th>
                  <th style={{ width: 60, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">ĐÃ GỬI TỚI CT</th>
                  <th style={{ width: 60, borderRight: '1px solid #94a3b8', borderBottom: '1px solid #94a3b8' }} className="bg-slate-50 bg-clip-padding px-1 py-1 text-center leading-tight">NGÀY</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 font-medium text-slate-700">
            {(() => {
              // Build tree globally exactly like TaskManagementPage
              const map = new Map<string, any>();
              const roots: any[] = [];

              const fullTasks = [...filteredData];

              // Initialize map
              fullTasks.forEach((t) => map.set(t.id, { ...t, children: [] }));

              const sttToItemMap = new Map<string, any>();
              fullTasks.forEach((t) => {
                if (t.stt) sttToItemMap.set(`${t.projectCode || ''}:::${String(t.stt).trim()}`, t);
              });

              // Resolve parent globally
              const resolveParentIdGlobal = (item: any) => {
                if (item.parentId && item.parentId !== item.id && map.has(item.parentId)) return item.parentId;
                if (item.stt && String(item.stt).includes('.')) {
                  const parts = String(item.stt).split('.');
                  parts.pop();
                  const parentStt = parts.join('.');
                  const parentItem = sttToItemMap.get(`${item.projectCode || ''}:::${parentStt}`);
                  if (parentItem && parentItem.id !== item.id && map.has(parentItem.id)) return parentItem.id;
                }
                if (!isParentRow(item) && (item as any).sectionName && String((item as any).sectionName).trim().length > 0) {
                  const secHeader = fullTasks.find((x: any) => 
                    (x.projectCode || '') === (item.projectCode || '') &&
                    x.id !== item.id &&
                    isParentRow(x) &&
                    ((x.jobContent || x.name || '').trim().toLowerCase() === (item as any).sectionName.trim().toLowerCase() ||
                     (x.sectionName || '').trim().toLowerCase() === (item as any).sectionName.trim().toLowerCase())
                  );
                  if (secHeader && map.has(secHeader.id)) return secHeader.id;
                }
                return (item.parentId && item.parentId !== item.id) ? item.parentId : undefined;
              };

              fullTasks.forEach((t) => {
                const resolvedParentId = resolveParentIdGlobal(t);
                if (resolvedParentId && map.has(resolvedParentId)) {
                  map.get(resolvedParentId)!.children.push(map.get(t.id));
                } else {
                  roots.push(map.get(t.id));
                }
              });

              let currentSectionKey = '';
              const flattened: any[] = [];

              const flattenTree = (nodes: any[], currentDepth: number = 0, prefix: string = '', visited = new Set<string>()) => {
                nodes.sort((a, b) => {
                  const orderTagValue = (notes?: string): number | null => {
                    const m = String(notes || '').match(/\[order:([\d.]+)\]/);
                    return m ? parseFloat(m[1]) : null;
                  };
                  const orderA = orderTagValue(a.notes);
                  const orderB = orderTagValue(b.notes);
                  if (orderA !== null && orderB !== null && orderA !== orderB) {
                    return orderA - orderB;
                  }
                  const sttCompare = compareTaskStt(a.stt, b.stt);
                  if (sttCompare !== 0) return sttCompare;
                  return (a.jobContent || '').localeCompare(b.jobContent || '', 'vi', { numeric: true, sensitivity: 'base' });
                });

                nodes.forEach((node, idx) => {
                  if (visited.has(node.id)) return;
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

              if (flattened.length === 0) {
                return <tr><td colSpan={subTab === 'TECH' ? 9 : 10} className="p-8 text-center text-slate-400 whitespace-nowrap">{TEXT.empty}</td></tr>;
              }

              const colSpanCount = subTab === 'TECH' ? 8 : 9;

              return (
                <>
                  {flattened
                    .filter(plan => plan.isSec || !collapsedSections.has(plan._sectionKey || ''))
                    .map((plan, index) => {
                      const parent = plan.isSec || isParentRow(plan);
                      const depth = plan.depth || 0;
                      
                      const suggestedStt = '';

                      if (parent) {
                        const isCollapsed = collapsedSections.has(plan._sectionKey || '');
                    return (
                      <tr key={plan.id} className="bg-blue-50/90 border-t-2 border-b border-blue-200 font-bold text-primary">
                        <td style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)" }} className="sticky left-0 z-10 bg-blue-50/90 border-r border-blue-200 px-1 py-1 sm:py-1.5 text-center font-mono font-extrabold text-[10.5px] sm:text-xs text-primary whitespace-nowrap overflow-hidden text-ellipsis" title={String(plan.stt)}>
                          {plan.stt}
                        </td>
                        <td colSpan={colSpanCount} className="bg-blue-50/90 px-1.5 sm:px-2 py-1 sm:py-1.5 uppercase tracking-tight font-extrabold text-[11px] sm:text-xs text-primary whitespace-normal break-words" title={plan.jobContent}>
                          <div className="flex items-center gap-1 sm:gap-2 min-w-0 overflow-hidden whitespace-normal break-words">
                            <button
                              onClick={(e) => { e.stopPropagation(); toggleSection(plan._sectionKey || ''); }}
                              className="flex-shrink-0 w-4 h-4 sm:w-5 sm:h-5 flex items-center justify-center rounded hover:bg-blue-200 transition-colors"
                              title={isCollapsed ? 'Mở rộng đầu mục' : 'Thu gọn đầu mục'}
                            >
                              <span className={`material-symbols-outlined text-[13px] sm:text-base text-primary transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`}>expand_more</span>
                            </button>
                            <span className="material-symbols-outlined text-[13px] sm:text-base flex-shrink-0">{isCollapsed ? 'folder' : 'folder_open'}</span>
                            <span className="flex-1 cursor-pointer hover:underline truncate md:whitespace-normal md:overflow-visible break-words leading-tight text-[11px] sm:text-xs" onClick={(e) => { e.stopPropagation(); onEdit?.(plan); }}>
                              {plan.jobContent}
                            </span>
                            {onAddSubtask && (
                              <button onClick={(e) => { e.stopPropagation(); onAddSubtask(plan, suggestedStt); }} className="flex-shrink-0 p-0.5 rounded text-blue-300 hover:text-blue-700 hover:bg-blue-100 transition-colors inline-flex items-center" title="Thêm hạng mục mới">
                                <span className="material-symbols-outlined text-[13px] sm:text-[16px]">add_circle</span>
                              </button>
                            )}
                            {onDelete && (
                              <button onClick={(e) => { e.stopPropagation(); onDelete(plan.id); }} className="flex-shrink-0 p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-200 transition-colors inline-flex items-center" title="Xóa">
                                <span className="material-symbols-outlined text-[13px] sm:text-[16px]">delete</span>
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                }

              let rowBg = 'bg-white';
              let stickyBg = 'bg-white';
              let fontStyle = 'font-bold text-slate-900 text-[11px] sm:text-[12px] leading-snug';
              let sttStyle = 'font-bold text-slate-400 text-[10.5px] sm:text-xs';
              
              if (depth === 1) {
                rowBg = 'bg-white';
                stickyBg = 'bg-white';
                fontStyle = 'font-bold text-slate-900 text-[11px] sm:text-[12px] leading-snug';
                sttStyle = 'font-bold text-slate-600 text-[10.5px] sm:text-xs';
              } else if (depth === 2) {
                fontStyle = 'font-semibold text-slate-700 text-[11px] sm:text-[12px] leading-snug';
                sttStyle = 'font-semibold text-slate-400 text-[10px] sm:text-[11px]';
              } else if (depth >= 3) {
                fontStyle = 'font-medium text-slate-600 text-[10px] sm:text-[10.5px] leading-snug';
                sttStyle = 'font-medium text-slate-400 text-[9.5px] sm:text-[10.5px]';
              }
              
              const rowClass = `group transition-colors border-b border-slate-50 ${rowBg} hover:bg-slate-100`;
              const paddingLeft = `${depth * 0.6}rem`;

              return (
                <tr key={plan.id} onDoubleClick={() => onEdit(plan)} onTouchEnd={doubleTapTouch(() => onEdit(plan))} className={rowClass}>
                  {/* STT */}
                  <td style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)" }} className={`sticky left-0 z-10 ${stickyBg} group-hover:bg-slate-100 border-r border-slate-200 p-0 align-top text-center font-mono whitespace-nowrap overflow-hidden text-ellipsis ${sttStyle}`}>
                    {editingCell?.id === plan.id && editingCell?.field === 'stt' ? (
                      <input
                        type="text"
                        value={tempValue}
                        onChange={(e) => setTempValue(e.target.value)}
                        onBlur={() => saveEditing(plan)}
                        onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                        autoFocus
                        className="w-full text-center bg-white text-slate-900 font-bold focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                      />
                    ) : (
                      <span onClick={() => startEditing(plan.id, 'stt', plan.stt)} className="cursor-pointer hover:bg-slate-200/50 px-1 py-0.5 rounded block w-full truncate" title={String(depth > 0 ? plan.computedStt : plan.stt)}>{depth > 0 ? plan.computedStt : plan.stt}</span>
                    )}
                  </td>
                  {/* NỘI DUNG */}
                  <td className={`sticky z-10 ${stickyBg} group-hover:bg-slate-100 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-slate-200 py-0.5 sm:py-1 px-1 sm:px-1.5 align-top text-left overflow-hidden relative ${fontStyle}`} style={{ left: "var(--stt-width)" }}>
                    {editingCell?.id === plan.id && editingCell?.field === 'jobContent' ? (
                      <input
                        type="text"
                        value={tempValue}
                        onChange={(e) => setTempValue(e.target.value)}
                        onBlur={() => saveEditing(plan)}
                        onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                        autoFocus
                        className="w-full bg-white text-slate-900 font-bold focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                      />
                    ) : (
                      <div className="flex items-center gap-1 sm:gap-2 w-full min-w-0 overflow-hidden whitespace-nowrap" style={{ paddingLeft }}>
                        {depth > 1 && (
                          <span className="material-symbols-outlined flex-shrink-0 text-slate-400 text-[11px] sm:text-[13px] mr-0.5 translate-y-[1px]">
                            subdirectory_arrow_right
                          </span>
                        )}
                        <span onClick={() => startEditing(plan.id, 'jobContent', plan.jobContent)} className="cursor-pointer hover:bg-slate-100 flex-1 px-1 py-0.5 w-full line-clamp-2 sm:line-clamp-none break-words leading-tight" title={plan.jobContent}>
                          {plan.jobContent}
                        </span>
                        
                        <div className="absolute right-1 top-1/2 -translate-y-1/2 flex md:hidden md:group-hover:flex items-center bg-white/95 group-hover:bg-slate-100/95 backdrop-blur-xs pl-1.5 py-0.5 shadow-[-6px_0_10px_-2px_rgba(241,245,249,0.9)] z-20 transition-opacity">
                        {onAddSubtask && (
                          <button onClick={(e) => { e.stopPropagation(); onAddSubtask(plan, suggestedStt); }} className="ml-1 p-0.5 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-200 transition-colors inline-flex items-center flex-shrink-0" title="thêm hạng mục mới">
                            <span className="material-symbols-outlined text-[13px]">add_circle</span>
                          </button>
                        )}
                        {onDelete && (
                          <button onClick={(e) => { e.stopPropagation(); onDelete(plan.id); }} className="ml-1 p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-100 transition-colors inline-flex items-center flex-shrink-0" title="Xóa">
                            <span className="material-symbols-outlined text-[13px]">delete</span>
                          </button>
                        )}
                      </div>
                      </div>
                    )}
                  </td>
                  {/* ĐVT */}
                  <td className="p-0 align-top text-center font-mono text-slate-500 border-r border-slate-200 whitespace-normal break-words leading-tight">
                    {editingCell?.id === plan.id && editingCell?.field === 'unit' ? (
                      <input
                        type="text"
                        value={tempValue}
                        onChange={(e) => setTempValue(e.target.value)}
                        onBlur={() => saveEditing(plan)}
                        onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                        autoFocus
                        className="w-full text-center bg-white text-slate-900 focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                      />
                    ) : (
                      <span onClick={() => startEditing(plan.id, 'unit', plan.unit)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center whitespace-normal break-words leading-tight" title={plan.unit || ''}>{plan.unit || ''}</span>
                    )}
                  </td>
                  {/* KL HĐ */}
                  <td className="p-0 align-top text-center font-mono font-semibold text-slate-900 border-r border-slate-200 whitespace-normal break-words leading-tight">
                    {editingCell?.id === plan.id && editingCell?.field === 'contractVolume' ? (
                      <input
                        type="number" step="any"
                        value={tempValue}
                        onChange={(e) => setTempValue(e.target.value)}
                        onBlur={() => saveEditing(plan)}
                        onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                        autoFocus
                        className="w-full text-center bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                      />
                    ) : (
                      <span onClick={() => startEditing(plan.id, 'contractVolume', plan.contractVolume)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center" title={showNumber(plan.contractVolume)}>{showNumber(plan.contractVolume)}</span>
                    )}
                  </td>

                  {/* MÃ HIỆU */}
                  <td className="p-0 align-top text-center text-slate-600 border-r border-slate-200 whitespace-normal break-words leading-tight" title={plan.techSpecModel || ""}>
                    {editingCell?.id === plan.id && editingCell?.field === "techSpecModel" ? (
                      <input
                        type="text"
                        value={tempValue}
                        onChange={(e) => setTempValue(e.target.value)}
                        onBlur={() => saveEditing(plan)}
                        onKeyDown={(e) => { if (e.key === "Enter") saveEditing(plan); if (e.key === "Escape") setEditingCell(null); }}
                        autoFocus
                        className="w-full text-center bg-white text-slate-900 focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                      />
                    ) : (
                      <span onClick={() => startEditing(plan.id, "techSpecModel", plan.techSpecModel)} className="cursor-pointer hover:bg-slate-200/50 px-1 py-1 block w-full truncate max-w-[100px]">{plan.techSpecModel || "-"}</span>
                    )}
                  </td>
                  {/* XUẤT XỨ */}
                  <td className="p-0 align-top text-center text-slate-600 border-r border-slate-200 whitespace-normal break-words leading-tight" title={plan.techSpecOrigin || ""}>
                    {editingCell?.id === plan.id && editingCell?.field === "techSpecOrigin" ? (
                      <input
                        type="text"
                        value={tempValue}
                        onChange={(e) => setTempValue(e.target.value)}
                        onBlur={() => saveEditing(plan)}
                        onKeyDown={(e) => { if (e.key === "Enter") saveEditing(plan); if (e.key === "Escape") setEditingCell(null); }}
                        autoFocus
                        className="w-full text-center bg-white text-slate-900 focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                      />
                    ) : (
                      <span onClick={() => startEditing(plan.id, "techSpecOrigin", plan.techSpecOrigin)} className="cursor-pointer hover:bg-slate-200/50 px-1 py-1 block w-full truncate max-w-[100px]">{plan.techSpecOrigin || "-"}</span>
                    )}
                  </td>
                  {subTab === 'TECH' && (
                    <>
                      {/* CHÀO HÀNG */}
                      <td className="p-0 align-top text-slate-600 border-r border-slate-200">
                        {editingCell?.id === plan.id && editingCell?.field === 'techSpecModel' ? (
                          <input
                            type="text"
                            value={tempValue}
                            onChange={(e) => setTempValue(e.target.value)}
                            onBlur={() => saveEditing(plan)}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                            autoFocus
                            className="w-full bg-white text-slate-600 focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                          />
                        ) : (
                          <span onClick={() => startEditing(plan.id, 'techSpecModel', plan.techSpecModel)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center whitespace-normal break-words leading-tight" title={plan.techSpecModel || ''}>{plan.techSpecModel || ''}</span>
                        )}
                      </td>
                      {/* ĐÁP ỨNG KỸ THUẬT */}
                      <td className="p-0 align-top text-slate-600 border-r border-slate-200">
                        {editingCell?.id === plan.id && editingCell?.field === 'techSpecOrigin' ? (
                          <input
                            type="text"
                            value={tempValue}
                            onChange={(e) => setTempValue(e.target.value)}
                            onBlur={() => saveEditing(plan)}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                            autoFocus
                            className="w-full bg-white text-slate-600 focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                          />
                        ) : (
                          <span onClick={() => startEditing(plan.id, 'techSpecOrigin', plan.techSpecOrigin)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center whitespace-normal break-words leading-tight" title={plan.techSpecOrigin || ''}>{plan.techSpecOrigin || ''}</span>
                        )}
                      </td>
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
                                  const docNoteMatch = rawNotes.match(/\[DOC-NOTE\][\s\S]*/i);
                                  const docNote = docNoteMatch ? docNoteMatch[0] : '';
                                  let currentTech = rawNotes.split('[DOC-NOTE]')[0].replace(/\[tech-status:[^\]]+\]/gi, '').trim();
                                  if (val) currentTech = `${currentTech} [tech-status:${val}]`.trim();
                                  const newNotes = docNote ? `${currentTech} ${docNote}` : currentTech;
                                  onUpdate(plan.id, { techSpecStatus: val, notes: newNotes });
                                }}
                                className={`w-full min-w-0 rounded border px-1 py-0.5 text-[10px] font-bold focus:ring-2 focus:ring-primary focus:outline-none focus:bg-white transition-colors ${style}`}
                              >
                                {['Chưa xác định', 'Đáp ứng', 'Chưa đáp ứng', 'Đang xem xét'].map(opt => (
                                  <option key={opt} value={opt} className={getStatusColorStyle(opt)}>{opt}</option>
                                ))}
                              </CustomSelect>
                            );
                          })()}
                        </div>
                      </td>
                      {/* TIẾN ĐỘ */}
                      <td className="w-[125px] p-0 align-middle text-center font-mono font-bold text-slate-700 whitespace-nowrap border-r border-slate-200">
                        <div className="p-1">
                          {(() => {
                            const status = plan.progressStatus || '';
                            let style = 'border-slate-200 bg-slate-50 text-slate-500';
                            if (status === 'Đã hoàn thành') style = 'border-emerald-200 bg-emerald-50 text-emerald-700';
                            else if (status === 'Đang thi công') style = 'border-blue-200 bg-blue-50 text-blue-700';
                            return (
                              <CustomSelect
                                value={status}
                                onChange={(e) => { onUpdate(plan.id, { progressStatus: e.target.value }) }}
                                className={`w-full min-w-0 rounded border px-1 py-0.5 text-[10px] font-bold focus:ring-2 focus:ring-primary focus:outline-none focus:bg-white transition-colors ${style}`}
                              >
                                {CONSTRUCTION_STATUS_OPTIONS.map(opt => <option key={opt} value={opt} className={getStatusColorStyle(opt)}>{opt}</option>)}
                              </CustomSelect>
                            );
                          })()}
                        </div>
                      </td>
                    </>
                  )}

                  {subTab === 'ORDER' && (
                    <>
                      {/* KL ĐẶT HÀNG */}
                      <td className="p-0 align-top text-center font-mono font-semibold text-slate-900 border-r border-slate-200 whitespace-normal break-words leading-tight">
                        {editingCell?.id === plan.id && editingCell?.field === 'orderedVolume' ? (
                          <input
                            type="number" step="any"
                            value={tempValue}
                            onChange={(e) => setTempValue(e.target.value)}
                            onBlur={() => saveEditing(plan)}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                            autoFocus
                            className="w-full text-center bg-white text-slate-900 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                          />
                        ) : (
                          <span onClick={() => startEditing(plan.id, 'orderedVolume', plan.orderedVolume)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center" title={showNumber(plan.orderedVolume)}>{showNumber(plan.orderedVolume)}</span>
                        )}
                      </td>
                      {/* TT ĐẶT HÀNG */}
                      <td className="p-0 align-middle text-center border-r border-slate-200">
                        <div className="p-1">
                          {(() => {
                            const currentStatus = plan.orderedStatus || '';
                            const btnStyle = getStatusColorStyle(currentStatus);
                            return (
                              <CustomSelect
                                value={currentStatus}
                                onChange={(e) => { onUpdate(plan.id, { orderedStatus: e.target.value }) }}
                                className={`w-full min-w-0 rounded border px-1 py-0.5 text-[10px] font-bold focus:ring-2 focus:ring-primary focus:outline-none focus:bg-white transition-colors ${btnStyle}`}
                              >
                                {PURCHASE_STATUS_OPTIONS.map(opt => <option key={opt} value={opt} className={getStatusColorStyle(opt)}>{opt}</option>)}
                              </CustomSelect>
                            );
                          })()}
                        </div>
                      </td>
                      {/* NGÀY CÓ HÀNG */}
                      <td className="p-0 align-top text-center font-mono text-slate-600 truncate border-r border-slate-200">
                        {editingCell?.id === plan.id && editingCell?.field === 'expectedDate' ? (
                          <input
                            type="date"
                            value={tempValue}
                            onChange={(e) => setTempValue(e.target.value)}
                            onBlur={() => saveEditing(plan)}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                            autoFocus
                            className="w-full text-center bg-white text-slate-600 focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                          />
                        ) : (
                          <span onClick={() => startEditing(plan.id, 'expectedDate', plan.expectedDate)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center">{plan.expectedDate || ''}</span>
                        )}
                      </td>
                      {/* NỘI DUNG VƯỚNG MẮC */}
                      <td className="p-0 align-top font-semibold text-red-600 border-r border-slate-200">
                        {editingCell?.id === plan.id && editingCell?.field === 'issueContent' ? (
                          <input
                            type="text"
                            value={tempValue}
                            onChange={(e) => setTempValue(e.target.value)}
                            onBlur={() => saveEditing(plan)}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                            autoFocus
                            className="w-full bg-white text-red-600 font-semibold focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                          />
                        ) : (
                          <span onClick={() => startEditing(plan.id, 'issueContent', plan.issueContent)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center whitespace-normal break-words leading-tight" title={plan.issueContent || ''}>{plan.issueContent || ''}</span>
                        )}
                      </td>
                      {/* TT XỬ LÝ */}
                      <td className="p-0 align-top text-slate-600 border-r border-slate-200">
                        {editingCell?.id === plan.id && editingCell?.field === 'issueStatus' ? (
                          <input
                            type="text"
                            value={tempValue}
                            onChange={(e) => setTempValue(e.target.value)}
                            onBlur={() => saveEditing(plan)}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                            autoFocus
                            className="w-full bg-white text-slate-600 focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                          />
                        ) : (
                          <span onClick={() => startEditing(plan.id, 'issueStatus', plan.issueStatus)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center whitespace-normal break-words leading-tight" title={plan.issueStatus || ''}>{plan.issueStatus || ''}</span>
                        )}
                      </td>
                    </>
                  )}

                  {subTab === 'DOCS' && (
                    <>
                      {/* CO */}
                      <td className="p-0 align-top text-center border-r border-slate-200">
                        <button
                          type="button"
                          onClick={() => onUpdate(plan.id, { docCo: !plan.docCo })}
                          className="flex items-center justify-center w-full h-[38px] transition-colors"
                        >
                          <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" stroke={plan.docCo ? '#10b981' : '#cbd5e1'} strokeWidth="2">
                            <circle cx="12" cy="12" r="10" fill={plan.docCo ? '#d1fae5' : '#f8fafc'} />
                            <path d="M8 12l3 3 5-5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      </td>
                      {/* CQ */}
                      <td className="p-0 align-top text-center border-r border-slate-200">
                        <button
                          type="button"
                          onClick={() => onUpdate(plan.id, { docCq: !plan.docCq })}
                          className="flex items-center justify-center w-full h-[38px] transition-colors"
                        >
                          <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" stroke={plan.docCq ? '#10b981' : '#cbd5e1'} strokeWidth="2">
                            <circle cx="12" cy="12" r="10" fill={plan.docCq ? '#d1fae5' : '#f8fafc'} />
                            <path d="M8 12l3 3 5-5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      </td>
                      {/* KIỂM ĐỊNH PCCC */}
                      <td className="p-0 align-top text-center border-r border-slate-200">
                        <button
                          type="button"
                          onClick={() => onUpdate(plan.id, { docFireInspection: !plan.docFireInspection })}
                          className="flex items-center justify-center w-full h-[38px] transition-colors"
                        >
                          <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" stroke={plan.docFireInspection ? '#10b981' : '#cbd5e1'} strokeWidth="2">
                            <circle cx="12" cy="12" r="10" fill={plan.docFireInspection ? '#d1fae5' : '#f8fafc'} />
                            <path d="M8 12l3 3 5-5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      </td>
                      {/* ĐÃ GỬI TỚI CT */}
                      <td className="p-0 align-top text-center border-r border-slate-200">
                        <button
                          type="button"
                          onClick={() => onUpdate(plan.id, { dispatchToSite: !plan.dispatchToSite })}
                          className="flex items-center justify-center w-full h-[38px] transition-colors"
                        >
                          <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" stroke={plan.dispatchToSite ? '#10b981' : '#cbd5e1'} strokeWidth="2">
                            <circle cx="12" cy="12" r="10" fill={plan.dispatchToSite ? '#d1fae5' : '#f8fafc'} />
                            <path d="M8 12l3 3 5-5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      </td>
                      {/* NGÀY */}
                      <td className="p-0 align-top text-center font-mono text-slate-600 truncate border-r border-slate-200">
                        {editingCell?.id === plan.id && editingCell?.field === 'dispatchDate' ? (
                          <input
                            type="date"
                            value={tempValue}
                            onChange={(e) => setTempValue(e.target.value)}
                            onBlur={() => saveEditing(plan)}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                            autoFocus
                            className="w-full text-center bg-white text-slate-600 focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                          />
                        ) : (
                          <span onClick={() => startEditing(plan.id, 'dispatchDate', plan.dispatchDate)} className="cursor-pointer hover:bg-slate-100 flex items-center min-h-[32px] w-full justify-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center">{plan.dispatchDate || ''}</span>
                        )}
                      </td>
                    </>
                  )}

                  {/* GHI CHÚ */}
                  <td className="sticky right-0 z-10 bg-white group-hover:bg-slate-50 border-l border-slate-200 p-0 align-top text-slate-500">
                    {editingCell?.id === plan.id && editingCell?.field === 'notes' ? (
                      <input
                        type="text"
                        value={tempValue}
                        onChange={(e) => setTempValue(e.target.value)}
                        onBlur={() => saveEditing(plan)}
                        onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(plan); if (e.key === 'Escape') setEditingCell(null); }}
                        autoFocus
                        className="w-full bg-white text-slate-500 focus:outline-primary text-xs px-1.5 py-1.5 w-full h-[28px] box-border outline-none shadow-sm border-none rounded"
                      />
                    ) : (
                      <div onClick={() => startEditing(plan.id, 'notes', cleanNotes(plan.notes))} className="w-full min-h-[32px] cursor-pointer hover:bg-slate-100 flex items-center px-1.5 py-1.5 w-full h-full min-h-[32px] flex items-center" title={cleanNotes(plan.notes)}>
                        <span className="truncate flex-1">{cleanNotes(plan.notes)}</span>
                      </div>
                    )}
                  </td>
                  </tr>
                );
            })}</>
          )})()}
          </tbody>
        </table>
      </div>
    </div>
  );



};
