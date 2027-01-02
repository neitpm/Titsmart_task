import { printCurrentView } from '../utils/nativeFileUtils';
import { getMissingFields, isNonEmptyString, isPositiveNumber } from '../utils/formValidation';
import React, { useMemo, useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import { cleanNotes } from '../utils/cleanNotesUtils';
import { pushToUsers } from '../services/notificationDispatchService';
import { useParams, useOutletContext, useSearchParams } from 'react-router-dom';
import { useRealtimeStore, broadcastRealtimeSync } from '../services/realtimeStore';
import { useAuthStore, isSystemAdmin, isDirector, isCompanyAdmin, hasPermission } from '../services/authStore';
import { useUIStore } from '../services/uiStore';
import { isModuleEnabledFromConfig } from '../utils/permissionCatalog';
import { CostPlanSummaryTable } from './cost-plan/CostPlanSummaryTable';
import { Modal } from '../components/common/Modal';
import { Toast } from '../components/common/Toast';
import { ImageUpload } from '../components/common/ImageUpload';
import { ProjectMaterialPlan, ProjectPurchasing, ProjectExpense, LaborPayroll , calculateAutoProgressRatio, PURCHASE_STATUS_OPTIONS } from '../types';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell } from 'recharts';
import { MaterialAndPurchasingTab } from './cost-plan/MaterialAndPurchasingTab';
import { StandardFilterToolbar } from '../components/common/StandardFilterToolbar';
import { PaymentRequestTab } from './cost-plan/PaymentRequestTab';
import { DirectFundTransferTab } from './cost-plan/DirectFundTransferTab';
import { useRoleLevelStore } from '../services/roleLevelStore';
import { FinancialPerformanceTab } from './cost-plan/FinancialPerformanceTab';
import { ProjectCostOverviewTab } from './cost-plan/ProjectCostOverviewTab';
import { supabase } from '../lib/supabase';
import { api } from '../services/apiSupabase';

import { DocumentCertificateTab } from './cost-plan/DocumentCertificateTab';
import { RowActionMenu } from '../components/common/RowActionMenu';
import { CustomSelect } from '@/components/common/CustomSelect';
import { ImportExportDropdown } from '../components/common/ImportExportDropdown';
import { PullToRefresh } from '../components/common/PullToRefresh';
import { FileViewerItem } from '../components/common/FileViewerItem';
import { parseInvoiceUrls, serializeInvoiceUrls } from '../utils/fileUploadHelper';
import { isHighestLevelPerson, isTechnicalAdminUser, getHighestRankLeader } from '../utils/taskPermission';
import { numberToVietnameseWords } from '../utils/currencyToWords';
import {
  emitFundRequestUpdated,
  mergeFundRequestIfNewer,
  subscribeFundRequestUpdated,
} from '../services/fundRequestService';

const formatCurrency = (val: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);


const romanToNumber = (value?: string) => {
  const romanMap: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  const normalized = String(value || '').trim().toUpperCase();
  if (!/^[IVXLCDM]+$/.test(normalized)) return null;
  let total = 0;
  for (let index = 0; index < normalized.length; index += 1) {
    const current = romanMap[normalized[index]] || 0;
    const next = romanMap[normalized[index + 1]] || 0;
    total += current < next ? -current : current;
  }
  return total;
};

const toRoman = (num: number): string => {
  if (num <= 0) return 'I';
  const lookup: [string, number][] = [
    ['M', 1000], ['CM', 900], ['D', 500], ['CD', 400],
    ['C', 100], ['XC', 90], ['L', 50], ['XL', 40],
    ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]
  ];
  let roman = '';
  let n = num;
  for (const [letter, value] of lookup) {
    while (n >= value) {
      roman += letter;
      n -= value;
    }
  }
  return roman;
};

const sttSortValue = (value?: string) => {
  const raw = String(value || '').trim();
  const numeric = Number(raw.replace(',', '.'));
  if (Number.isFinite(numeric)) return numeric;
  const roman = romanToNumber(raw);
  if (roman !== null) return roman;
  const firstNumber = raw.match(/\d+/)?.[0];
  return firstNumber ? Number(firstNumber) : Number.MAX_SAFE_INTEGER;
};

const parseDateValue = (dStr?: string) => {
  if (!dStr) return 0;
  const s = String(dStr).trim();
  const parts = s.split(/[-/]/);
  if (parts.length === 3) {
    let p0 = parseInt(parts[0], 10);
    let p1 = parseInt(parts[1], 10);
    let p2 = parseInt(parts[2], 10);
    if (p0 > 1000) return new Date(p0, p1 - 1, p2).getTime();
    if (p2 > 1000) return new Date(p2, p1 - 1, p0).getTime();
    if (p0 > 31) return new Date(2000 + p0, p1 - 1, p2).getTime();
    if (p2 > 31) return new Date(2000 + p2, p1 - 1, p0).getTime();
    
    const currentYear = new Date().getFullYear() % 100;
    if (Math.abs(p0 - currentYear) <= Math.abs(p2 - currentYear)) {
      return new Date(2000 + p0, p1 - 1, p2).getTime();
    } else {
      return new Date(2000 + p2, p1 - 1, p0).getTime();
    }
  }
  return new Date(s).getTime() || 0;
};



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

const normalizePlanKey = (stt?: string, content?: string, _parentId?: string) =>
  `${String(stt || '').trim()}|${String(content || '').trim().toLowerCase()}`;

const isSectionMarker = (stt?: string, notes?: string, text?: string, vol?: number, unit?: string) => {
  const cleanStt = String(stt || '').trim().toUpperCase();
  const cleanNotes = String(notes || '').toLowerCase();
  if (cleanNotes.includes('[section]')) return true;
  if (romanToNumber(stt) !== null || /^[A-Z]{1,2}$/.test(cleanStt)) return true;
  
  const content = String(text || '').trim();
  const volume = Number(vol ?? 0);
  const cleanUnit = String(unit || '').trim();
  if (content.endsWith(':') && volume === 0 && (cleanUnit === '' || cleanUnit === '-')) return true;

  if (volume === 0 && (cleanUnit === '' || cleanUnit === '-')) {
    if (!cleanStt.includes('.') && /^\d+$/.test(cleanStt)) return true;
    if (/^\d+\.\d+$/.test(cleanStt)) return true;
    if (content && content === content.toUpperCase() && /[A-ZÀ-Ỹ]/.test(content)) return true;
  }
  return false;
};

const isAutoSyncedMaterialPlan = (plan?: ProjectMaterialPlan) => {
  const notes = String(plan?.notes || '').toLowerCase();
  return notes.includes('[section]') || notes.includes('đồng bộ') || notes.includes('dong bo');
};

const isContractorMaterialPlan = (plan: ProjectMaterialPlan) => true;

const getSectionForMaterialPlan = (plan: ProjectMaterialPlan, allPlans: ProjectMaterialPlan[], visited = new Set<string>()) => {
  if (visited.has(plan.id)) return null;
  visited.add(plan.id);

  if (isSectionMarker(plan.stt, plan.notes)) return plan;

  if (plan.parentId) {
    const parent = allPlans.find(p => p.id === plan.parentId);
    if (parent) {
      if (isSectionMarker(parent.stt, parent.notes)) return parent;
      return getSectionForMaterialPlan(parent, allPlans, visited);
    }
  }

  const orderTagValue = (notes?: string): number | null => {
    const m = String(notes || '').match(/\[order:([\d.]+)\]/);
    return m ? parseFloat(m[1]) : null;
  };

  const myPos = orderTagValue(plan.notes);
  if (myPos === null) return null;

  const sections = allPlans.filter(p => isSectionMarker(p.stt, p.notes));
  let bestSec = null;
  let bestSecPos = -1;

  sections.forEach(sec => {
    const secPos = orderTagValue(sec.notes);
    if (secPos !== null && secPos <= myPos && secPos > bestSecPos) {
      bestSecPos = secPos;
      bestSec = sec;
    }
  });

  return bestSec;
};

const isEffectiveContractorPlan = (plan: ProjectMaterialPlan, allPlans: ProjectMaterialPlan[]) => {
  return true;
};

// In-memory cache for fund requests across component mounts
let cachedFundRequests: any[] = [];

const normalizeStr = (s: any): string => {
  return String(s || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
};

export const ProjectCostPlanPage: React.FC = () => {
  const projects = useRealtimeStore(s => s.projects);
  const materialPlans = useRealtimeStore(s => s.materialPlans);
  const purchasingPlans = useRealtimeStore(s => s.purchasingPlans);
  const expenses = useRealtimeStore(s => s.expenses);
  const laborPayrolls = useRealtimeStore(s => s.laborPayrolls);
  const tasks = useRealtimeStore(s => s.tasks);
  const engineers = useRealtimeStore(s => s.engineers);
  const addTask = useRealtimeStore(s => s.addTask);
  const addTasksBatch = useRealtimeStore(s => s.addTasksBatch);
  const addMaterialPlan = useRealtimeStore(s => s.addMaterialPlan);
  const addMaterialPlansBatch = useRealtimeStore(s => s.addMaterialPlansBatch);
  const updateMaterialPlan = useRealtimeStore(s => s.updateMaterialPlan);
  const deleteMaterialPlan = useRealtimeStore(s => s.deleteMaterialPlan);
  const addPurchasingPlan = useRealtimeStore(s => s.addPurchasingPlan);
  const addPurchasingsBatch = useRealtimeStore(s => s.addPurchasingsBatch);
  const updatePurchasingPlan = useRealtimeStore(s => s.updatePurchasingPlan);
  const deletePurchasingPlan = useRealtimeStore(s => s.deletePurchasingPlan);
  const addExpense = useRealtimeStore(s => s.addExpense);
  const addExpensesBatch = useRealtimeStore(s => s.addExpensesBatch);
  const updateExpense = useRealtimeStore(s => s.updateExpense);
  const deleteExpense = useRealtimeStore(s => s.deleteExpense);
  const addLaborPayroll = useRealtimeStore(s => s.addLaborPayroll);
  const updateLaborPayroll = useRealtimeStore(s => s.updateLaborPayroll);
  const deleteLaborPayroll = useRealtimeStore(s => s.deleteLaborPayroll);
  const activityLogs = useRealtimeStore(s => s.activityLogs);
  const deleteTask = useRealtimeStore(s => s.deleteTask);
  const updateTask = useRealtimeStore(s => s.updateTask);
  const fetchAccounting = useRealtimeStore(s => s.fetchAccounting);
  const logActivity = useRealtimeStore(s => s.logActivity);
  const addNotification = useRealtimeStore(s => s.addNotification);
  const notifications = useRealtimeStore(s => s.notifications);
  const tablePaginationMode = useUIStore(s => s.tablePaginationMode);
  const tablePageSize = useUIStore(s => s.tablePageSize);
  const isOpsErp = useUIStore(s => s.appThemeMode) === 'ops_erp';

  useEffect(() => {
    // Luôn tải lại chi phí / kế toán khi vào trang để đảm bảo dữ liệu mới nhất
    fetchAccounting(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const user = useAuthStore(state => state.user);

  // Danh sách các định danh & tên của người dùng hiện tại để nhận diện chính xác
  const myLinkedEng = useMemo(() => {
    if (!user || !Array.isArray(engineers)) return undefined;
    const uId = normalizeStr(user.id);
    const uName = normalizeStr(user.name);
    const uUsername = normalizeStr(user.username);
    return engineers.find(e => {
      const eId = normalizeStr(e.id);
      const eName = normalizeStr(e.name);
      const eUsername = normalizeStr(e.username);
      return (uId && eId === uId) || (uUsername && eUsername === uUsername) || (uName && eName === uName);
    });
  }, [user, engineers]);

  const myUserIdentifiers = useMemo(() => {
    if (!user) return { ids: new Set<string>(), names: new Set<string>() };
    const ids = new Set<string>();
    const names = new Set<string>();

    if (user.id) ids.add(String(user.id).trim().toLowerCase());
    if (user.username) {
      ids.add(String(user.username).trim().toLowerCase());
      names.add(normalizeStr(user.username));
    }
    if (user.name) names.add(normalizeStr(user.name));
    if ((user as any).email) {
      ids.add(String((user as any).email).trim().toLowerCase());
      names.add(normalizeStr((user as any).email));
    }
    if (myLinkedEng) {
      if (myLinkedEng.id) ids.add(String(myLinkedEng.id).trim().toLowerCase());
      if (myLinkedEng.username) ids.add(String(myLinkedEng.username).trim().toLowerCase());
      if (myLinkedEng.name) names.add(normalizeStr(myLinkedEng.name));
      if ((myLinkedEng as any).email) ids.add(String((myLinkedEng as any).email).trim().toLowerCase());
      if ((myLinkedEng as any).auth_user_id) ids.add(String((myLinkedEng as any).auth_user_id).trim().toLowerCase());
    }
    // Nếu là admin hệ thống, luôn nhận diện định danh 'admin'
    if (isSystemAdmin(user)) {
      ids.add('admin');
      names.add('admin');
    }
    return { ids, names };
  }, [user, myLinkedEng]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const syncingIdsRef = useRef<Set<string>>(new Set());






  // Pending tasks waiting for user confirmation before being created
  const [pendingTaskItems, setPendingTaskItems] = useState<Array<any>>([]);
  const [debugText, setDebugText] = useState<string>('');
  const [showCreateTaskConfirm, setShowCreateTaskConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const isSubmittingRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    id: string;
    type: 'material' | 'purchasing' | 'expense' | 'labor';
    title: string;
    itemName: string;
    warningMessage?: string;
    linkedExpenseId?: string;
    linkedExpenseLabel?: string;
    deleteLinkedExpense?: boolean;
  } | null>(null);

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

  const [showExpenseExportMenu, setShowExpenseExportMenu] = useState(false);

  const [fundRequestRejectModal, setFundRequestRejectModal] = useState<{
    isOpen: boolean;
    req: any;
    reason: string;
    actionType: 'REJECT' | 'REJECT_CHECKER' | 'NEED_MORE_INFO';
  }>({
    isOpen: false,
    req: null,
    reason: '',
    actionType: 'REJECT'
  });

  const [fundRequestTransferModal, setFundRequestTransferModal] = useState<{
    isOpen: boolean;
    req: any;
    actualAmount: string;
    transferDate: string;
    txCode: string;
    docUrl: string;
    note: string;
  }>({
    isOpen: false,
    req: null,
    actualAmount: '',
    transferDate: new Date().toISOString().split('T')[0],
    txCode: '',
    docUrl: '',
    note: ''
  });

  const [fundRequestApproveModal, setFundRequestApproveModal] = useState<{
    isOpen: boolean;
    req: any;
    selectedAccountantId: string;
    selectedAccountantName: string;
    note: string;
  }>({
    isOpen: false,
    req: null,
    selectedAccountantId: '',
    selectedAccountantName: '',
    note: ''
  });

  const [fundRequestConfirmModal, setFundRequestConfirmModal] = useState<{
    isOpen: boolean;
    req: any;
    receiptStatus: 'FULL' | 'PARTIAL' | 'NOT_RECEIVED';
    actualReceivedAmount: string;
    note: string;
  }>({
    isOpen: false,
    req: null,
    receiptStatus: 'FULL',
    actualReceivedAmount: '',
    note: ''
  });

  const [fundRequestHistoryModal, setFundRequestHistoryModal] = useState<{
    isOpen: boolean;
    req: any;
  }>({
    isOpen: false,
    req: null
  });

  const handleUpdatePurchasingPlanSync = async (id: string, updates: Partial<ProjectPurchasing>) => {
    const existing = purchasingPlans.find(p => p.id === id || p.materialPlanId === id);
    if (!existing) {
      const fakePurchasings = currentProjPurchasing.filter(p => !purchasingPlans.some(pp => pp.id === p.id));
      if (fakePurchasings.length > 0) {
        try {
          const payloads = fakePurchasings.map(p => ({
            projectCode: p.projectCode,
            materialPlanId: p.materialPlanId || (p.id === id ? id : undefined),
            stt: p.stt,
            content: p.content,
            unit: p.unit,
            volumeContract: p.volumeContract,
            volumeOrder: p.id === id && updates.volumeOrder !== undefined ? updates.volumeOrder : p.volumeOrder,
            unitPrice: p.id === id && updates.unitPrice !== undefined ? updates.unitPrice : p.unitPrice,
            vatRate: p.id === id && updates.vatRate !== undefined ? updates.vatRate : p.vatRate,
            vatAmount: p.id === id && updates.vatAmount !== undefined ? updates.vatAmount : p.vatAmount,
            totalAmount: p.id === id && updates.totalAmount !== undefined ? updates.totalAmount : p.totalAmount,
            prepayPercent: p.id === id && updates.prepayPercent !== undefined ? updates.prepayPercent : p.prepayPercent,
            prepayAmount: p.id === id && updates.prepayAmount !== undefined ? updates.prepayAmount : p.prepayAmount,
            remainingAmount: p.id === id && updates.remainingAmount !== undefined ? updates.remainingAmount : p.remainingAmount,
            orderStatus: p.id === id && updates.orderStatus !== undefined ? updates.orderStatus : p.orderStatus,
            contractStatus: p.id === id && updates.contractStatus !== undefined ? updates.contractStatus : p.contractStatus,
            paymentDate: p.paymentDate,
            deliveryDate: (p as any).deliveryDate,
            invoiceStatus: p.id === id && updates.invoiceStatus !== undefined ? updates.invoiceStatus : p.invoiceStatus,
            paymentNotes: p.id === id && (updates as any).paymentNotes !== undefined ? (updates as any).paymentNotes : (p as any).paymentNotes,
            actualAmount: p.id === id && (updates as any).actualAmount !== undefined ? (updates as any).actualAmount : (p as any).actualAmount,
            costPaymentMethod: p.id === id && updates.costPaymentMethod !== undefined ? updates.costPaymentMethod : p.costPaymentMethod,
            costNotes: p.id === id && (updates as any).costNotes !== undefined ? (updates as any).costNotes : (p as any).costNotes,
            notes: p.id === id && updates.notes !== undefined ? updates.notes : p.notes,
          }));
          await addPurchasingsBatch(payloads);
          triggerToast('Đã tự động khởi tạo dữ liệu Mua hàng', 'success');
        } catch (e) {
          triggerToast('Lỗi khi khởi tạo dữ liệu Mua hàng!', 'warning');
        }
      }
      return;
    }

    const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const normStt = (s?: string) => String(s || '').trim().toLowerCase().replace(/\.+$/, '').replace(/\s+/g, '');
    const latestMaterials = useRealtimeStore.getState().materialPlans || materialPlans;
    const latestTasks = useRealtimeStore.getState().tasks || tasks;

    const matchingMaterial = latestMaterials.find(m =>
      (existing.materialPlanId && m.id === existing.materialPlanId) ||
      (
        String(m.projectCode || '').trim().toLowerCase() === String(existing.projectCode || '').trim().toLowerCase() &&
        normStt(m.stt) === normStt(existing.stt) &&
        norm(m.jobContent) === norm(existing.content)
      )
    ) || (() => {
      const targetProj = String(existing.projectCode || '').trim().toLowerCase();
      const targetName = norm(existing.content);
      const byName = latestMaterials.filter(
        m => String(m.projectCode || '').trim().toLowerCase() === targetProj && norm(m.jobContent) === targetName
      );
      return byName.length === 1 ? byName[0] : undefined;
    })();

    const findMatchingTask = (projectCode?: string, stt?: string, name?: string) => {
      const targetProj = String(projectCode || '').trim().toLowerCase();
      const targetStt = normStt(stt);
      const targetName = norm(name);
      if (!targetProj || !targetName) return undefined;

      const exact = latestTasks.find(
        t =>
          !t.isSectionHeader &&
          String(t.projectCode || '').trim().toLowerCase() === targetProj &&
          normStt(t.stt) === targetStt &&
          norm(t.name) === targetName
      );
      if (exact) return exact;

      const byName = latestTasks.filter(
        t =>
          !t.isSectionHeader &&
          String(t.projectCode || '').trim().toLowerCase() === targetProj &&
          norm(t.name) === targetName
      );
      return byName.length === 1 ? byName[0] : undefined;
    };

    if (matchingMaterial) {
      syncingIdsRef.current.add(matchingMaterial.id);
    }

    try {
      await updatePurchasingPlan(id, updates);

      if (
        updates.stt !== undefined ||
        updates.content !== undefined ||
        updates.unit !== undefined ||
        updates.volumeContract !== undefined ||
        updates.orderStatus !== undefined
      ) {
        if (matchingMaterial) {
          triggerToast(`Đã đồng bộ sang Kế hoạch vật tư: ${matchingMaterial.jobContent}`, 'success');
          await updateMaterialPlan(matchingMaterial.id, {
            stt: updates.stt !== undefined ? updates.stt : matchingMaterial.stt,
            jobContent: updates.content !== undefined ? updates.content : matchingMaterial.jobContent,
            unit: updates.unit !== undefined ? updates.unit : matchingMaterial.unit,
            contractVolume: updates.volumeContract !== undefined ? updates.volumeContract : matchingMaterial.contractVolume,
            orderedStatus: updates.orderStatus !== undefined ? updates.orderStatus : matchingMaterial.orderedStatus
          });
        } else if (updates.stt !== undefined || updates.content !== undefined || updates.unit !== undefined || updates.volumeContract !== undefined) {
          triggerToast(`Không tìm thấy mục tương ứng trong Kế hoạch vật tư! (STT: ${existing.stt}, Nội dung: ${existing.content})`, 'warning');
        }

        const matchingTask = findMatchingTask(existing.projectCode, existing.stt, existing.content);
        if (matchingTask) {
          const nextPurchaseStatus = updates.orderStatus !== undefined ? updates.orderStatus : (matchingTask.purchaseStatus || 'Chưa đặt hàng');
          const nextConstrStatus = matchingTask.constrStatus || 'Chưa thi công';
          const nextProgress = calculateAutoProgressRatio(nextPurchaseStatus, nextConstrStatus);

          await updateTask(matchingTask.id, {
            stt: updates.stt !== undefined ? updates.stt : matchingTask.stt,
            name: updates.content !== undefined ? updates.content : matchingTask.name,
            unit: updates.unit !== undefined ? updates.unit : matchingTask.unit,
            volume: updates.volumeContract !== undefined ? updates.volumeContract : matchingTask.volume,
            purchaseStatus: nextPurchaseStatus,
            progress: nextProgress,
            isDone: nextProgress >= 1,
            status: nextProgress >= 1 ? 'Hoàn thành' : nextProgress > 0 ? 'Đang làm' : 'Chưa làm'
          });
        }
      }
    } finally {
      if (matchingMaterial) {
        syncingIdsRef.current.delete(matchingMaterial.id);
      }
    }
  };

  const normalizeSectionName = (name?: string) =>
    String(name || '')
      .trim()
      .toLowerCase()
      .replace(/^(?:[ivxlcdm]+|\d+(?:\.\d+)*)\s*[-–.:|]?\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();

  const isSectionMarker = (stt?: string, notes?: string) => {
    const s = String(stt || '').trim();
    const n = String(notes || '').toLowerCase();
    return n.includes('[section]') || /^[IVXLCDM]+$/i.test(s) || /^[A-Z]{1,2}$/i.test(s);
  };

  const normalizePlainName = (name?: string) =>
    String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');

  const normalizeSttKey = (stt?: string) =>
    String(stt || '').trim().toLowerCase().replace(/\s+/g, ' ');

  const scorePlanRowForKeep = (r: any, childParentIds: Set<string>): number => {
    let score = 0;
    if (childParentIds.has(r.id)) score += 100;
    if (r.parentId) score += 20;
    const ordSt = String(r.orderedStatus || r.orderStatus || '').trim().toLowerCase();
    if (ordSt && ordSt !== 'chưa đặt hàng' && ordSt !== 'chua dat hang') score += 50;
    if (Number(r.orderedVolume || r.volumeOrder || 0) > 0) score += 30;
    if (Number(r.totalAmount || 0) > 0) score += 20;
    if (r.docCo || r.docCq || r.docFireInspection || r.dispatchToSite) score += 15;
    return score;
  };

  const deduplicatePlanRows = <T extends { id: string; parentId?: string; projectCode?: string; stt?: string; notes?: string }>(
    rows: T[],
    getName: (row: T) => string | undefined
  ): T[] => {
    const childParentIds = new Set(rows.map((r) => r.parentId).filter(Boolean) as string[]);
    const keptByKey = new Map<string, T>();
    const droppedIdToKeptId = new Map<string, string>();

    rows.forEach((row) => {
      const pCode = String(row.projectCode || '').trim().toLowerCase();
      const isSec = isSectionMarker(row.stt, row.notes);
      let key = '';
      if (isSec) {
        const normName = normalizeSectionName(getName(row));
        if (!normName) return;
        key = `SEC:::${pCode}:::${normName}`;
      } else {
        const normStt = normalizeSttKey(row.stt);
        const normPlain = normalizePlainName(getName(row));
        if (!normStt && !normPlain) return;
        key = `ROW:::${pCode}:::${normStt}:::${normPlain}`;
      }

      const existing = keptByKey.get(key);
      if (!existing) {
        keptByKey.set(key, row);
      } else {
        const existingScore = scorePlanRowForKeep(existing, childParentIds);
        const currentScore = scorePlanRowForKeep(row, childParentIds);
        if (currentScore > existingScore) {
          droppedIdToKeptId.set(existing.id, row.id);
          keptByKey.set(key, row);
        } else {
          droppedIdToKeptId.set(row.id, existing.id);
        }
      }
    });

    if (droppedIdToKeptId.size === 0) return rows;
    return rows
      .filter((r) => !droppedIdToKeptId.has(r.id))
      .map((r) => (r.parentId && droppedIdToKeptId.has(r.parentId) ? { ...r, parentId: droppedIdToKeptId.get(r.parentId) } : r));
  };

  const handleUpdateMaterialPlanSync = async (id: string, updates: Partial<ProjectMaterialPlan>) => {
    syncingIdsRef.current.add(id);
    const latestStorePlans = useRealtimeStore.getState().materialPlans || materialPlans;
    const existing = latestStorePlans.find(p => p.id === id);

    if (!existing) {
      const existingKeys = new Set(
        latestStorePlans.map(mp => `${String(mp.projectCode || '').trim().toLowerCase()}:::${String(mp.stt || '').trim()}:::${normalizeSectionName(mp.jobContent)}`)
      );
      // Find all fake plans currently shown to auto-initialize them (excluding items already in latest store)
      const fakePlans = currentProjMaterialPlans.filter(p => {
        if (latestStorePlans.some(mp => mp.id === p.id)) return false;
        const k = `${String(p.projectCode || '').trim().toLowerCase()}:::${String(p.stt || '').trim()}:::${normalizeSectionName(p.jobContent)}`;
        return !existingKeys.has(k);
      });
      if (fakePlans.length > 0) {
        try {
          const payloads = fakePlans.map(p => ({
            projectCode: p.projectCode,
            parentId: undefined, // Usually sections aren't deeply linked yet in fake plans
            stt: p.stt,
            jobContent: p.jobContent,
            unit: p.unit,
            contractVolume: p.contractVolume,
            techSpecModel: p.techSpecModel,
            techSpecOrigin: p.techSpecOrigin,
            techSpecStatus: p.id === id && updates.techSpecStatus !== undefined ? updates.techSpecStatus : p.techSpecStatus,
            orderedVolume: p.id === id && updates.orderedVolume !== undefined ? updates.orderedVolume : p.orderedVolume,
            orderedStatus: p.id === id && updates.orderedStatus !== undefined ? updates.orderedStatus : p.orderedStatus,
            expectedDate: p.expectedDate,
            issueContent: p.issueContent,
            issueStatus: p.issueStatus,
            supplyScope: p.supplyScope,
            notes: p.id === id && updates.notes !== undefined ? updates.notes : p.notes,
          }));
          await addMaterialPlansBatch(payloads);
          triggerToast('Đã tự động khởi tạo dữ liệu Kế hoạch vật tư', 'success');
        } catch (e) {
          triggerToast('Lỗi khi khởi tạo Kế hoạch vật tư!', 'warning');
        }
      }
      syncingIdsRef.current.delete(id);
      return;
    }

    try {
      await updateMaterialPlan(id, updates);
      if (!existing) return;

      const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const normStt = (s?: string) => String(s || '').trim().toLowerCase().replace(/\.+$/, '').replace(/\s+/g, '');
      const latestPurchasingPlans = useRealtimeStore.getState().purchasingPlans || purchasingPlans;
      const latestTasks = useRealtimeStore.getState().tasks || tasks;

      // Đồng bộ STT, tên, đơn vị, khối lượng, trạng thái đặt hàng, tình trạng kỹ thuật sang Purchasing + Task
      if (
        updates.stt !== undefined ||
        updates.jobContent !== undefined ||
        updates.unit !== undefined ||
        updates.contractVolume !== undefined ||
        updates.orderedStatus !== undefined ||
        updates.techSpecStatus !== undefined
      ) {
        const targetProj = String(existing.projectCode || '').trim().toLowerCase();
        const matchingPurchasing =
          latestPurchasingPlans.find(
            p =>
              p.materialPlanId === id ||
              (String(p.projectCode || '').trim().toLowerCase() === targetProj &&
                normStt(p.stt) === normStt(existing.stt) &&
                norm(p.content) === norm(existing.jobContent))
          ) ||
          (() => {
            const byName = latestPurchasingPlans.filter(
              p =>
                String(p.projectCode || '').trim().toLowerCase() === targetProj &&
                norm(p.content) === norm(existing.jobContent)
            );
            return byName.length === 1 ? byName[0] : undefined;
          })();
        if (matchingPurchasing) {
          await updatePurchasingPlan(matchingPurchasing.id, {
            stt: updates.stt !== undefined ? updates.stt : matchingPurchasing.stt,
            content: updates.jobContent !== undefined ? updates.jobContent : matchingPurchasing.content,
            unit: updates.unit !== undefined ? updates.unit : matchingPurchasing.unit,
            volumeContract: updates.contractVolume !== undefined ? updates.contractVolume : matchingPurchasing.volumeContract,
            orderStatus: updates.orderedStatus !== undefined ? updates.orderedStatus : matchingPurchasing.orderStatus
          });
        }

        const targetStt = normStt(existing.stt);
        const targetName = norm(existing.jobContent);
        const matchingTask =
          latestTasks.find(
            t =>
              !t.isSectionHeader &&
              String(t.projectCode || '').trim().toLowerCase() === targetProj &&
              normStt(t.stt) === targetStt &&
              norm(t.name) === targetName
          ) ||
          (() => {
            const byName = latestTasks.filter(
              t =>
                !t.isSectionHeader &&
                String(t.projectCode || '').trim().toLowerCase() === targetProj &&
                norm(t.name) === targetName
            );
            return byName.length === 1 ? byName[0] : undefined;
          })();
        if (matchingTask) {
          const nextPurchaseStatus = updates.orderedStatus !== undefined ? updates.orderedStatus : (matchingTask.purchaseStatus || 'Chưa đặt hàng');
          const nextConstrStatus = matchingTask.constrStatus || 'Chưa thi công';
          const nextProgress = calculateAutoProgressRatio(nextPurchaseStatus, nextConstrStatus);

          let nextStatus = matchingTask.status;
          if (nextProgress >= 1) {
            nextStatus = 'Hoàn thành';
          } else if (matchingTask.status === 'Chờ nhận việc' || matchingTask.status === 'Có thắc mắc') {
            nextStatus = matchingTask.status; // Giữ nguyên trạng thái chờ nhận việc / có thắc mắc
          } else if (matchingTask.status === 'Đang làm') {
            nextStatus = 'Đang làm';
          } else if (nextConstrStatus && nextConstrStatus !== 'Chưa thi công') {
            nextStatus = 'Đang làm';
          } else {
            // Task chưa nhận việc hoặc chưa thi công, dù có hàng vẫn chỉ là Chờ nhận việc (nếu có người) hoặc Chưa làm
            nextStatus = matchingTask.assignedEngineerId ? 'Chờ nhận việc' : 'Chưa làm';
          }

          let nextNotes = matchingTask.notes || '';
          if (updates.techSpecStatus !== undefined) {
            const clean = nextNotes.replace(/\[tech-status:[^\]]+\]/gi, '').trim();
            nextNotes = updates.techSpecStatus ? (clean ? `${clean}\n[tech-status:${updates.techSpecStatus}]` : `[tech-status:${updates.techSpecStatus}]`) : clean;
          }

          await updateTask(matchingTask.id, {
            stt: updates.stt !== undefined ? updates.stt : matchingTask.stt,
            name: updates.jobContent !== undefined ? updates.jobContent : matchingTask.name,
            unit: updates.unit !== undefined ? updates.unit : matchingTask.unit,
            volume: updates.contractVolume !== undefined ? updates.contractVolume : matchingTask.volume,
            purchaseStatus: nextPurchaseStatus,
            techSpecStatus: updates.techSpecStatus !== undefined ? updates.techSpecStatus : matchingTask.techSpecStatus,
            notes: nextNotes,
            progress: nextProgress,
            isDone: nextProgress >= 1,
            status: nextStatus
          });
        }
      }
    } finally {
      syncingIdsRef.current.delete(id);
    }
  };

  const isAutoFundExpense = (exp: any) =>
    Boolean(
      exp?.fundRequestId ||
      String(exp?.notes || '').includes('[FUND_ID:') ||
      String(exp?.content || '').toLowerCase().includes('cấp quỹ hoàn tất')
    );

  const canManageExpensePerm = Boolean(
    user && (isHighestLevelPerson(user) || hasPermission(user, 'EDIT_EXPENSES' as any) || hasPermission(user, 'MANAGE_FINANCE' as any))
  );

  const canEditExpenseRow = (exp: any) => {
    if (!user) return false;
    if (isAutoFundExpense(exp)) return isHighestLevelPerson(user);
    return canManageExpensePerm || exp?.createdById === user.id;
  };

  const canDeleteExpenseRow = (exp: any) => {
    if (!user) return false;
    if (isAutoFundExpense(exp)) return isHighestLevelPerson(user);
    return canManageExpensePerm || exp?.createdById === user.id;
  };

  const openExpenseDeleteConfirm = (exp: any) => {
    const contentLower = String(exp.content || '').trim().toLowerCase();
    const descLower = String(exp.description || '').trim().toLowerCase();
    const notesLower = String(exp.notes || '').trim().toLowerCase();
    const isOutgoingTransfer =
      contentLower.startsWith('chuyển quỹ đến') || contentLower.startsWith('chuyen quy den');
    const isIncomingTransfer =
      descLower.includes('nhận chuyển quỹ từ') ||
      descLower.includes('nhận rút quỹ hoàn trả từ') ||
      notesLower.includes('nhận rút quỹ hoàn trả từ') ||
      notesLower.startsWith('nhận từ ');

    const warnings: string[] = [];
    let linkedExpenseId: string | undefined;
    let linkedExpenseLabel: string | undefined;

    if (isOutgoingTransfer || isIncomingTransfer) {
      warnings.push(
        'Đây là giao dịch chuyển / rút quỹ giữa 2 dự án. Nếu chỉ xóa 1 bên, tồn quỹ giữa dự án nguồn và dự án đích sẽ bị lệch 1 chiều.'
      );
      const amount = isOutgoingTransfer ? Number(exp.totalAmount || 0) : Number(exp.incomeAmount || 0);
      if (amount > 0) {
        const counterpart = expenses.find((other) => {
          if (other.id === exp.id) return false;
          if (String(other.projectCode || '').trim().toLowerCase() === String(exp.projectCode || '').trim().toLowerCase()) return false;
          if (other.date !== exp.date) return false;
          const oContent = String(other.content || '').trim().toLowerCase();
          const oDesc = String(other.description || '').trim().toLowerCase();
          const oNotes = String(other.notes || '').trim().toLowerCase();
          if (isOutgoingTransfer) {
            const matchIn =
              Number(other.incomeAmount || 0) === amount &&
              (oDesc.includes('nhận chuyển quỹ từ') || oDesc.includes('nhận rút quỹ hoàn trả từ') || oNotes.includes('nhận rút quỹ hoàn trả từ') || oNotes.startsWith('nhận từ '));
            return matchIn;
          }
          const matchOut =
            Number(other.totalAmount || 0) === amount &&
            (oContent.startsWith('chuyển quỹ đến') || oContent.startsWith('chuyen quy den'));
          return matchOut;
        });
        if (counterpart) {
          const otherProj = projects.find((p) => p.code === counterpart.projectCode);
          linkedExpenseId = counterpart.id;
          linkedExpenseLabel = `${otherProj?.name || counterpart.projectCode} (${counterpart.date || ''})`;
        }
      }
    }

    if (exp.fundRequestId || String(exp.notes || '').includes('[FUND_ID:')) {
      warnings.push(
        'Khoản này đang gắn với Đề nghị cấp quỹ. Khi xóa, trạng thái giải ngân của đề nghị cấp quỹ tương ứng sẽ tự động hoàn lại.'
      );
    }

    setDeleteConfirm({
      isOpen: true,
      id: exp.id,
      type: 'expense',
      title: 'Xóa phiếu chi / giao dịch quỹ',
      itemName: `khoản "${exp.content}"`,
      warningMessage: warnings.length > 0 ? warnings.join(' ') : undefined,
      linkedExpenseId,
      linkedExpenseLabel,
      deleteLinkedExpense: !!linkedExpenseId,
    });
  };

  const confirmDeleteAction = async () => {
    if (!deleteConfirm || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    const { id, type, linkedExpenseId, deleteLinkedExpense } = deleteConfirm;
    const normText = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

    try {
      if (type === 'material') {
        const plan =
          materialPlans.find((p) => p.id === id) ||
          currentProjMaterialPlans.find((p) => p.id === id);
        const targetProj = plan?.projectCode || selectedProject || resolvedProjectCode || projectId || '';
        const validCodes = getValidProjectCodeSet(targetProj);
        const targetName = normText(plan?.jobContent);
        const targetStt = normText(plan?.stt);
        const targetKey = plan ? normalizePlanKey(plan.stt, plan.jobContent, plan.parentId) : '';

        const matchProject = (code?: string) => {
          const c = String(code || '').trim().toLowerCase();
          return !targetProj || validCodes.has(c);
        };

        // 1. Xóa các bản ghi tương ứng trong tasks (bao gồm trường hợp dòng được tổng hợp từ tasks)
        const matchingTasks = tasks.filter((t) => {
          if (t.id === id) return true;
          if (!plan || !matchProject(t.projectCode)) return false;
          const tName = normText(t.name);
          const tStt = normText(t.stt);
          if (targetStt && tStt === targetStt && targetName && tName === targetName) return true;
          if (targetName && tName === targetName) return true;
          return Boolean(targetKey && normalizePlanKey(t.stt, t.name, t.parentId) === targetKey);
        });
        for (const t of matchingTasks) {
          await deleteTask(t.id);
        }

        // 2. Xóa các bản ghi liên kết trong purchasingPlans
        const matchingPurchasings = purchasingPlans.filter((p) => {
          if (p.materialPlanId === id) return true;
          if (!plan || !matchProject(p.projectCode)) return false;
          const pName = normText(p.content);
          const pStt = normText(p.stt);
          if (targetStt && pStt === targetStt && targetName && pName === targetName) return true;
          return Boolean(targetKey && normalizePlanKey(p.stt, p.content, p.parentId) === targetKey);
        });
        for (const p of matchingPurchasings) {
          await deletePurchasingPlan(p.id);
        }

        // 3. Xóa bản ghi (và bản sao trùng nếu có) trong materialPlans
        const matchingMaterials = materialPlans.filter((m) => {
          if (m.id === id) return true;
          if (!plan || !matchProject(m.projectCode)) return false;
          const mName = normText(m.jobContent);
          const mStt = normText(m.stt);
          if (targetStt && mStt === targetStt && targetName && mName === targetName) return true;
          return Boolean(targetKey && normalizePlanKey(m.stt, m.jobContent, m.parentId) === targetKey);
        });
        for (const m of matchingMaterials) {
          await deleteMaterialPlan(m.id);
        }

        triggerToast(`Đã xóa "${deleteConfirm?.itemName || 'hạng mục'}" thành công!`, 'success');
      } else if (type === 'purchasing') {
        const pPlan = purchasingPlans.find((p) => p.id === id);
        const targetProj = pPlan?.projectCode || selectedProject || resolvedProjectCode || projectId || '';
        const validCodes = getValidProjectCodeSet(targetProj);
        const targetName = normText(pPlan?.content);
        const targetStt = normText(pPlan?.stt);
        const targetKey = pPlan ? normalizePlanKey(pPlan.stt, pPlan.content, pPlan.parentId) : '';
        const matchProject = (code?: string) => {
          const c = String(code || '').trim().toLowerCase();
          return !targetProj || validCodes.has(c);
        };

        const matchingTasks = tasks.filter((t) => {
          if (!pPlan || !matchProject(t.projectCode)) return false;
          const tName = normText(t.name);
          const tStt = normText(t.stt);
          if (targetStt && tStt === targetStt && targetName && tName === targetName) return true;
          return Boolean(targetKey && normalizePlanKey(t.stt, t.name, t.parentId) === targetKey);
        });
        for (const t of matchingTasks) {
          await deleteTask(t.id);
        }

        const matchingMaterials = materialPlans.filter((m) => {
          if (pPlan?.materialPlanId && m.id === pPlan.materialPlanId) return true;
          if (!pPlan || !matchProject(m.projectCode)) return false;
          const mName = normText(m.jobContent);
          const mStt = normText(m.stt);
          if (targetStt && mStt === targetStt && targetName && mName === targetName) return true;
          return Boolean(targetKey && normalizePlanKey(m.stt, m.jobContent, m.parentId) === targetKey);
        });
        for (const m of matchingMaterials) {
          await deleteMaterialPlan(m.id);
        }

        await deletePurchasingPlan(id);
        triggerToast(`Đã xóa "${deleteConfirm?.itemName || 'mục'}" thành công!`, 'success');
      } else if (type === 'expense') {
        await deleteExpense(id);
        if (linkedExpenseId && deleteLinkedExpense) {
          await deleteExpense(linkedExpenseId);
        }
        triggerToast(`Đã xóa "${deleteConfirm?.itemName || 'mục'}" thành công!`, 'success');
      } else if (type === 'labor') {
        await deleteLaborPayroll(id);
        triggerToast(`Đã xóa "${deleteConfirm?.itemName || 'nhân công'}" thành công!`, 'success');
      }
      setDeleteConfirm(null);
    } catch (err: any) {
      triggerToast(err?.message || 'Lỗi khi xóa!', 'warning');
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' as 'success' | 'info' | 'warning' });
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToastState({ show: true, message, type });
    setTimeout(() => setToastState({ show: false, message: '', type: 'success' }), 3000);
  };

  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Check if it's not an excel or csv file
    if (file.name.endsWith('.pdf') || file.name.endsWith('.doc') || file.name.endsWith('.docx')) {
      triggerToast('Tính năng bóc tách tự động bằng AI OCR cho file PDF/Word đang được triển khai. Vui lòng sử dụng file Excel hoặc CSV để hệ thống phân tích tốc độ cao!', 'info');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });

        const normalizeImportText = (value: any) => String(value || '')
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/\u0111/g, 'd');

        const workbookPreviewText = wb.SheetNames
          .map((name) => {
            const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[name], { header: 1 }).slice(0, 12);
            return [name, ...rows.flat().map((cell) => String(cell || ''))].join(' ');
          })
          .join(' ');
        const normalizedWorkbookPreview = normalizeImportText(workbookPreviewText);

  // ------------------------------------------------------------------
        // Smart validation: nhận diện file hợp lệ theo nhiều tiêu chí
        // ------------------------------------------------------------------
        const normalizeSheetName = (n: string) => normalizeImportText(n);

        // 1. Kiểm tra nếu file là File Chi Phí (Chi phí văn phòng, Chi phí công trình, Chi phí dự án)
        const isExpenseWorkbook =
          normalizeImportText(file.name).includes('chi phi') ||
          wb.SheetNames.some(n => {
            const norm = normalizeSheetName(n);
            return norm.includes('chiphivanphong') || norm.includes('chi phi van phong') || norm.includes('chiphi') || (norm.includes('chi phi') && !norm.includes('nhan su'));
          });

        // 2. Kiểm tra tên file hoặc nội dung có dấu hiệu là phụ lục hợp đồng
        const isAppendixWorkbook = !isExpenseWorkbook && (
          normalizedWorkbookPreview.includes('phu luc 01') ||
          normalizedWorkbookPreview.includes('phu luc hop dong') ||
          normalizedWorkbookPreview.includes('bang chi tiet gia tri hop dong') ||
          normalizeImportText(file.name).includes('pl01') ||
          normalizeImportText(file.name).includes('hopdong') ||
          normalizeImportText(file.name).includes('hop dong') ||
          normalizeImportText(file.name).includes('phu luc') ||
          file.name.toLowerCase().endsWith('.csv') ||
          // Sheet tên có PL01 hoặc phụ lục
          wb.SheetNames.some(n => normalizeSheetName(n).includes('pl01') || normalizeSheetName(n).includes('phu luc')) ||
          // Nội dung có cột STT + nội dung/hạng mục/công việc/thiết bị
          (normalizedWorkbookPreview.includes('stt') && (
            normalizedWorkbookPreview.includes('noi dung') ||
            normalizedWorkbookPreview.includes('hang muc') ||
            normalizedWorkbookPreview.includes('cong viec') ||
            normalizedWorkbookPreview.includes('thiet bi') ||
            normalizedWorkbookPreview.includes('mo ta')
          )));

        // 3. Sheet tên có từ khoá kế hoạch / chi phí
        const costKeywords = ['KẾ HOẠCH', 'KE HOACH', 'MUA SẮM', 'MUA SAM', 'CHI PHÍ', 'CHI PHI',
          'CÔNG NHẬT', 'CONG NHAT', 'LƯƠNG', 'LUONG', 'SHEET1', 'PL', 'PHU LUC'];
        const hasCostSheets = wb.SheetNames.some(name =>
          costKeywords.some(keyword => name.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(keyword))
        );

        // 4. Từ khoá bị cấm (file nhân sự, kho)
        const forbiddenKeywords = ['TỒN KHO', 'NHẬP KHO', 'XUẤT KHO', 'TON KHO', 'NHAP KHO', 'XUAT KHO', 'NHÂN SỰ', 'NHAN SU', 'HỒ SƠ GỬI'];
        const hasForbiddenSheets = wb.SheetNames.some(name =>
          forbiddenKeywords.some(keyword => name.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(
            keyword.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          ))
        );

        // 5. Chặn file cấm tuyệt đối
        if (hasForbiddenSheets) {
          triggerToast('File này chứa dữ liệu Nhân sự/Kho — không phù hợp để nhập vào Kế hoạch Chi phí!', 'warning');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        // 6. Nếu không nhận ra cấu trúc nào hết → từ chối
        if (!isAppendixWorkbook && !hasCostSheets && !isExpenseWorkbook) {
          triggerToast('Không nhận diện được cấu trúc file. Vui lòng dùng file Excel/CSV có cột STT, Nội dung, Khối lượng, Đơn giá!', 'warning');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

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

        const baselineKey = (stt: string, content: string) =>
          `${stt.trim()}|${normalizeImportText(content).replace(/\\s+/g, ' ')}`;

        // Dùng getState() để lấy dữ liệu MỚI NHẤT từ store, tránh stale closure
        const freshState = useRealtimeStore.getState();

        const materialBaselineMap = new Map(
          freshState.materialPlans
            .filter((plan) => plan.projectCode === selectedProject)
            .map((plan) => [baselineKey(plan.stt || '', plan.jobContent || ''), plan])
        );

        const purchasingBaselineMap = new Map(
          freshState.purchasingPlans
            .filter((plan) => plan.projectCode === selectedProject)
            .map((plan) => [baselineKey(plan.stt || '', plan.content || ''), plan])
        );

        const taskBaselineMap = new Map(
          freshState.tasks
            .filter((t) => t.projectCode === selectedProject)
            .map((t) => [baselineKey(t.stt || '', t.name || ''), t])
        );

        const importAppendixWorkbook = () => {
          let appendixMaterialCount = 0;
          let appendixPurchasingCount = 0;
          const purchasingPayloads: any[] = [];
          const materialPayloads: any[] = [];
          const debugLogs: string[] = [];

          const findAppendixHeaderRow = (rows: any[][]) => {
            for (let i = 0; i < Math.min(rows.length, 30); i++) {
              const normalizedRow = (rows[i] || []).map(normalizeImportText);
              const hasStt = normalizedRow.some((cell) => cell === 'stt' || cell === 'stt.');
              const hasContent = normalizedRow.some((cell) => cell.includes('noi dung') || cell.includes('mo ta cong viec'));
              const hasVolume = normalizedRow.some((cell) => cell.includes('khoi luong'));
              const hasUnitPrice = normalizedRow.some((cell) => cell.includes('don gia'));
              if (hasStt && hasContent && hasVolume && hasUnitPrice) return i;
            }
            return -1;
          };
          const getColumnIndex = (headerRow: any[], candidates: string[], fallback: number, startIndex: number = 0) => {
            const normalizedHeader = headerRow.map(normalizeImportText);
            const found = normalizedHeader.findIndex((cell, index) => index >= startIndex && candidates.some((candidate) => cell.includes(candidate)));
            return found >= 0 ? found : fallback;
          };

          const pendingTasks: any[] = [];
          let globalOrder = 0; // thứ tự tuyệt đối trong file, dùng để sort sau
          let currentSectionSupplyScope: 'contractor' | 'owner' | 'unknown' = 'unknown'; // Theo dõi supplyScope của section hiện tại cho các hạng mục con
          let currentSectionName = 'Mục chung';

          let currentMainSectionId: string | undefined = undefined;
          let currentLetterStt = '';
          let currentRomanStt = '';
          let currentSubSectionId: string | undefined = undefined;
          const sttIdMap = new Map<string, string>();

          const isMainSectionName = (name: string): boolean => {
            const norm = name.toLowerCase();
            return norm.startsWith("phần ");
          };

          wb.SheetNames.forEach((sheetName) => {
            const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[sheetName], { header: 1, defval: '' });
            const headerRowIndex = findAppendixHeaderRow(rows);
            debugLogs.push(`[DEBUG] Sheet:${sheetName} | headerRowIndex:${headerRowIndex}`);
            if (headerRowIndex === -1) return;

            const headerRow = rows[headerRowIndex] || [];
            const sttCol = getColumnIndex(headerRow, ['stt'], 0);
            const contentCol = getColumnIndex(headerRow, ['noi dung', 'mo ta cong viec'], 1);
            const volumeCol = getColumnIndex(headerRow, ['khoi luong'], 2);
            const unitCol = getColumnIndex(headerRow, ['don vi tinh', 'dvt'], 3);
            debugLogs.push(`[DEBUG] cols -> sttCol:${sttCol}, contentCol:${contentCol}, volumeCol:${volumeCol}, unitCol:${unitCol}`);
            const modelCol = getColumnIndex(headerRow, ['ma hieu', 'model', 'ky hieu'], -1);
            const originCol = getColumnIndex(headerRow, ['nguon san xuat', 'xuat xu', 'hang san xuat'], -1);
            const unitPriceCol = getColumnIndex(headerRow, ['don gia', 'dongia', 'don gia mua'], modelCol >= 0 ? 6 : 4);
            const preTaxCol = getColumnIndex(headerRow, ['thanh tien truoc thue', 'thanh tien', 'thanhtien'], unitPriceCol + 1);
            const vatRateCol = getColumnIndex(headerRow, ['thue vat', 'vat'], preTaxCol >= 0 ? preTaxCol + 1 : 6);
            const vatAmountCol = vatRateCol + 1;
            const totalCol = getColumnIndex(headerRow, ['tong tien', 'thanh tien sau thue', 'thanh tien gom vat', 'thanh tien hop dong'], preTaxCol >= 0 ? preTaxCol + 1 : 7);
            const notesCol = getColumnIndex(headerRow, ['ghi chu'], totalCol + 1);

            const hasPrices = unitPriceCol !== -1 || totalCol !== -1;

            const parsedRows = rows.slice(headerRowIndex + 1);
            parsedRows.forEach((row, index) => {
              const actualContent = row[contentCol] !== undefined ? String(row[contentCol]) : String(row[sttCol] || '');
              let content = actualContent.trim();
              if (!content) return;

              const stt = String(row[sttCol] || '').trim();
              // Clean leading STT prefix from content if content starts with STT e.g. "114 - PHẦN CÀI ĐẶT..." -> "PHẦN CÀI ĐẶT..."
              if (stt) {
                const sttPattern = new RegExp(`^${stt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–—.]?\\s*`, 'i');
                content = content.replace(sttPattern, '').trim();
              }
              const volumeContract = numVal(row[volumeCol]);
              const unitPrice = numVal(row[unitPriceCol]);
              const totalBeforeVat = numVal(row[preTaxCol]) || volumeContract * unitPrice;
              let vatRate = numVal(row[vatRateCol]);
              if (vatRate > 0 && vatRate <= 1) vatRate = vatRate * 100;
              const vatAmount = numVal(row[vatAmountCol]) || (totalBeforeVat * (vatRate / 100));
              const totalAmount = numVal(row[totalCol]) || (totalBeforeVat + vatAmount);
              const normalizedContent = normalizeImportText(content);
              const isCompanyReference = normalizedContent.includes('tong cong ty') || normalizedContent.includes('tong cong trinh') || normalizedContent.includes('kho tong cong ty');
              const isSummaryRow = !isCompanyReference && (
                normalizedContent === 'tong cong' ||
                normalizedContent.startsWith('tong cong ') ||
                normalizedContent.endsWith(' tong cong') ||
                normalizedContent.includes('tong cong tien') ||
                normalizedContent.includes('tong cong truoc thue') ||
                normalizedContent.includes('tong cong sau thue') ||
                normalizedContent.includes('tong gia tri') ||
                normalizedContent.includes('tong tien') ||
                normalizedContent.includes('cong tien') ||
                (!stt && normalizedContent === 'cong')
              );
              if (isSummaryRow) return;

              const romanRegex = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX|MUC\s+[A-Z0-9]+)$/i;
              const isRoman = romanRegex.test(stt);
              const cleanStt = String(stt || '').trim().replace(/\.$/, '');
              const startsWithPhan = content.trim().toUpperCase().startsWith('PHẦN ');
              const cleanUnitVal = String(row[unitCol] || '').replace(/^[-–—_.\s]+$/, '').trim();
              const hasNoVolumeAndUnit = (volumeContract === 0 || !volumeContract) && (!cleanUnitVal || cleanUnitVal === '');

              // Major Section (Level 1 Root): A, B, C, D, E or Roman I, II, III... or "PHẦN ..." when has no volume & unit
              const isLetterSection = /^[A-Z]{1,2}$/i.test(cleanStt);
              const isMajorSection = (isLetterSection || isRoman || startsWithPhan || isMainSectionName(content)) && hasNoVolumeAndUnit;
              // Sub-Section (Level 2/3): Section header under a major section with no volume & unit (e.g. "1", "2.8")
              const isSubSection = !isMajorSection && hasNoVolumeAndUnit && (/^\d+(\.\d+)*$/.test(cleanStt) || startsWithPhan || isMainSectionName(content));
              const isSection = isMajorSection || isSubSection;

              if (stt.startsWith('26') || stt.startsWith('27')) {
                debugLogs.push(`[DEBUG] Row:${index + headerRowIndex + 2} | STT:${stt} | isSec:${isSection} | isMaj:${isMajorSection} | vol:${volumeContract} | unit:${cleanUnitVal} | hasNoVolUnit:${hasNoVolumeAndUnit} | content:${content.substring(0,30)}`);
              }

              let effectiveStt = stt;
              if (isLetterSection && !isRoman && hasNoVolumeAndUnit) {
                currentLetterStt = cleanStt;
                currentRomanStt = '';
                effectiveStt = cleanStt;
              } else if (isRoman && hasNoVolumeAndUnit) {
                currentRomanStt = cleanStt;
                effectiveStt = currentLetterStt ? `${currentLetterStt}.${cleanStt}` : cleanStt;
              } else if (cleanStt) {
                const prefixParts = [currentLetterStt, currentRomanStt].filter(Boolean);
                effectiveStt = prefixParts.length > 0 ? `${prefixParts.join('.')}.${cleanStt}` : cleanStt;
              }
              if (isSection) {
                currentSectionSupplyScope = "unknown";
                currentSectionName = `${stt ? stt + '. ' : ''}${content}`;
              }

              const rowSupplyScope = "unknown";
              const supplyScope = isSection ? currentSectionSupplyScope : (rowSupplyScope !== 'unknown' ? rowSupplyScope : currentSectionSupplyScope);

              const rowId = crypto.randomUUID();
              let parentId: string | undefined = undefined;

              if (isMajorSection) {
                currentMainSectionId = rowId;
                currentSubSectionId = undefined;
                parentId = undefined;
              } else if (isSubSection) {
                if (cleanStt.includes('.')) {
                  const parts = cleanStt.split('.');
                  parts.pop();
                  const parentStt = parts.join('.');
                  const scopedKey = `${currentMainSectionId || 'root'}:::${parentStt}`;
                  parentId = sttIdMap.get(scopedKey) || sttIdMap.get(parentStt) || currentSubSectionId || currentMainSectionId;
                } else {
                  parentId = currentMainSectionId;
                }
                currentSubSectionId = rowId;
              } else {
                let isSubFolder = false;
                const nextRow = parsedRows[index + 1];
                if (nextRow) {
                  const nextStt = String(nextRow[sttCol] || '').trim();
                  if (nextStt && nextStt.startsWith(cleanStt + '.')) {
                    isSubFolder = true;
                  }
                }
                if (isSubFolder) {
                  parentId = currentSubSectionId || currentMainSectionId;
                  currentSubSectionId = rowId;
                } else {
                  let foundDottedParent = false;
                  if (cleanStt.includes('.')) {
                    const parts = cleanStt.split('.');
                    parts.pop();
                    const parentStt = parts.join('.');
                    const scopedKey = `${currentMainSectionId || 'root'}:::${parentStt}`;
                    if (sttIdMap.has(scopedKey)) {
                      parentId = sttIdMap.get(scopedKey);
                      foundDottedParent = true;
                    } else if (sttIdMap.has(parentStt)) {
                      parentId = sttIdMap.get(parentStt);
                      foundDottedParent = true;
                    }
                  }
                  if (!foundDottedParent) {
                    parentId = currentSubSectionId || currentMainSectionId;
                  }
                }
              }

              if (cleanStt) {
                sttIdMap.set(`${currentMainSectionId || 'root'}:::${cleanStt}`, rowId);
                sttIdMap.set(cleanStt, rowId);
              }

              // Lưu thứ tự tuyệt đối vào notes dạng [order:NNN] để sort đúng sau khi load
              const orderTag = `[order:${String(++globalOrder).padStart(5, '0')}]`;
              const rowKey = baselineKey(effectiveStt, content);
              const baseNote = [isSection ? '[section]' : '', supplyScope === 'contractor' ? '[contractor]' : '', supplyScope === 'owner' ? '[owner]' : '', orderTag, String(row[notesCol] || ''), sheetName].filter(Boolean).join(' | ');
              const existingMaterial = materialBaselineMap.get(rowKey);
              if (existingMaterial) {
                updateMaterialPlan(existingMaterial.id, {
                  parentId: parentId,
                  stt: effectiveStt,
                  jobContent: content,
                  unit: String(row[unitCol] || ''),
                  contractVolume: volumeContract,
                  techSpecModel: modelCol >= 0 ? String(row[modelCol] || '') : '',
                  techSpecOrigin: originCol >= 0 ? String(row[originCol] || '') : '',
                  supplyScope,
                  notes: existingMaterial.notes || baseNote,
                });
              } else {
                materialPayloads.push({
                  id: rowId,
                  parentId: parentId,
                  projectCode: selectedProject,
                  stt: effectiveStt,
                  jobContent: content,
                  unit: String(row[unitCol] || ''),
                  contractVolume: volumeContract,
                  techSpecModel: modelCol >= 0 ? String(row[modelCol] || '') : '',
                  techSpecOrigin: originCol >= 0 ? String(row[originCol] || '') : '',
                  progressStatus: 'Chưa thi công',
                  orderedVolume: 0,
                  orderedStatus: 'Chưa đặt hàng',
                  expectedDate: '',
                  issueContent: '',
                  supplyScope,
                  notes: baseNote,
                });
                materialBaselineMap.set(rowKey, { id: rowId, projectCode: selectedProject, stt: effectiveStt, jobContent: content, unit: String(row[unitCol] || ''), contractVolume: volumeContract } as ProjectMaterialPlan);
              }
              appendixMaterialCount++;

              const pushToPurchasing = true;

              if (pushToPurchasing) {
                const computedVatAmount = vatAmount || (vatRate ? totalBeforeVat * vatRate / 100 : 0);
                const totalWithVat = totalAmount || totalBeforeVat + computedVatAmount;

                const existingPurchasing = purchasingBaselineMap.get(rowKey);
                if (existingPurchasing) {
                  updatePurchasingPlan(existingPurchasing.id, {
                    parentId: parentId,
                    stt: effectiveStt,
                    content,
                    unit: String(row[unitCol] || ''),
                    volumeContract,
                    unitPrice,
                    vatRate,
                    vatAmount: computedVatAmount,
                    totalAmount: totalWithVat,
                    remainingAmount: Math.max(0, totalWithVat - (existingPurchasing.prepayAmount || 0)),
                    notes: existingPurchasing.notes || baseNote,
                  });
                } else {
                  purchasingPayloads.push({
                    id: rowId,
                    parentId: parentId,
                    projectCode: selectedProject,
                    stt: effectiveStt,
                    content,
                    unit: String(row[unitCol] || ''),
                    volumeContract,
                    volumeOrder: 0,
                    unitPrice,
                    vatRate,
                    vatAmount: computedVatAmount,
                    totalAmount: totalWithVat,
                    prepayPercent: 0,
                    prepayAmount: 0,
                    remainingAmount: totalWithVat,
                    orderStatus: 'Chưa đặt hàng',
                    contractStatus: 'Đã có phụ lục',
                    invoiceStatus: 'Chưa xuất',
                    notes: baseNote,
                  });
                  purchasingBaselineMap.set(rowKey, { id: rowId, projectCode: selectedProject, stt: effectiveStt, content, unit: String(row[unitCol] || ''), volumeContract, volumeOrder: 0, unitPrice, vatRate, vatAmount: computedVatAmount, totalAmount: totalWithVat, prepayPercent: 0, prepayAmount: 0, remainingAmount: totalWithVat, orderStatus: '', contractStatus: '', invoiceStatus: '' } as ProjectPurchasing);
                }
                appendixPurchasingCount++;
              }

              const existingTask = taskBaselineMap.get(rowKey);
              if (!existingTask) {
                const projName = projects.find(p => p.code === selectedProject)?.name || selectedProject;
                pendingTasks.push({
                  id: rowId,
                  parentId: parentId,
                  stt: effectiveStt,
                  code: rowId,
                  name: content,
                  projectCode: selectedProject,
                  projectName: projName,
                  volume: isSection ? 0 : volumeContract,
                  unit: isSection ? '' : String(row[unitCol] || ''),
                  progress: 0,
                  status: 'Chưa làm',
                  purchaseStatus: isSection ? '' : 'Chưa đặt hàng',
                  constrStatus: isSection ? '' : 'Chưa thi công',
                  isDone: false,
                  isSectionHeader: isSection,
                  sectionName: currentSectionName,
                  notes: baseNote
                });
                taskBaselineMap.set(rowKey, { id: '', projectCode: selectedProject, stt: effectiveStt, name: content } as any);
              }
            });
          });

          setDebugText(debugLogs.join('\n'));
          return { appendixMaterialCount, appendixPurchasingCount, pendingTasks, purchasingPayloads, materialPayloads };
        };

        if (isAppendixWorkbook) {
          const { appendixMaterialCount, appendixPurchasingCount, pendingTasks, purchasingPayloads, materialPayloads } = importAppendixWorkbook();
          if (purchasingPayloads.length > 0) await addPurchasingsBatch(purchasingPayloads);
          if (materialPayloads.length > 0) await addMaterialPlansBatch(materialPayloads);

          if (appendixMaterialCount === 0 && appendixPurchasingCount === 0) {
            triggerToast('Không tìm thấy bảng phụ lục PL01 hợp lệ trong file Excel này.', 'warning');
          } else {
            // Tự động tạo Tasks ngay — không cần hỏi
            if (pendingTasks.length > 0) {
              // Debug logging via store logActivity
              logActivity(`Nhập PL01: ${appendixMaterialCount} vật tư, ${appendixPurchasingCount} mua hàng, ${pendingTasks.length} công việc`, selectedProject);

              addTasksBatch(pendingTasks);
              triggerToast(
                `Đã nhập phụ lục PL01 cho dự án ${selectedProject}: ${appendixMaterialCount} dòng vật tư, ${appendixPurchasingCount} dòng mua hàng, ${pendingTasks.length} công việc đã được đồng bộ tự động.`,
                'success'
              );
            } else {
              triggerToast(
                `Đã nhập phụ lục PL01 cho dự án ${selectedProject}: ${appendixMaterialCount} dòng hạng mục, ${appendixPurchasingCount} dòng giá trị hợp đồng.`,
                'success'
              );
            }
          }
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        const materialSheetName = wb.SheetNames.find(s => {
          const norm = normalizeSheetName(s);
          return norm.includes('ke hoach') || norm.includes('kehoach') || norm.includes('vat tu');
        });
        const purchasingSheetName = wb.SheetNames.find(s => {
          const norm = normalizeSheetName(s);
          return norm.includes('mua sam') || norm.includes('muasam') || norm.includes('hang hoa');
        });
        const expenseSheetName = wb.SheetNames.find(s => {
          const norm = normalizeSheetName(s);
          return norm.includes('chi phi') || norm.includes('chiphi') || norm.includes('chiphivanphong') || norm.includes('chiphicongtrinh') || norm.includes('thu chi') || norm.includes('dong tien') || norm.includes('cashflow') || norm.includes('quy');
        }) || (wb.SheetNames.length === 1 && !materialSheetName && !purchasingSheetName ? wb.SheetNames[0] : undefined);
        const laborSheetName = wb.SheetNames.find(s => {
          const norm = normalizeSheetName(s);
          return norm.includes('trang tinh6') || norm.includes('cong nhat') || norm.includes('tt cong') || norm.includes('luong');
        });

        let matImportCount = 0;
        let purImportCount = 0;
        let expImportCount = 0;
        let labImportCount = 0;

        const findStartRow = (sheetRows: any[][]) => {
          for (let i = 0; i < Math.min(sheetRows.length, 20); i++) {
            const r = sheetRows[i];
            if (r && (r.includes('STT') || r.includes('stt') || r.includes('Stt') || r.some((cell: any) => String(cell).toLowerCase() === 'stt' || String(cell).toLowerCase() === 'ngày' || String(cell).toLowerCase() === 'ngay'))) {
              return i + 1;
            }
          }
          return 1;
        };

        // 1. Parse Material Plan
        if (materialSheetName) {
          const sheet = wb.Sheets[materialSheetName];
          const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
          const startRow = findStartRow(rows);
          if (startRow !== -1) {
            const headerRow1 = rows[startRow - 2] || [];
            const headerRow2 = rows[startRow - 1] || [];
            const headerRow3 = rows[startRow] || [];

            const findIdx = (keywords: string[], fallback: number) => {
              for (let col = 0; col < 30; col++) {
                const combined = [headerRow1[col], headerRow2[col], headerRow3[col]]
                  .map(c => String(c || '').trim().toLowerCase())
                  .join(' ');

                if (keywords.some((k: string) => combined.includes(k))) {
                  return col;
                }
              }
              return fallback;
            };

            const idxSTT = findIdx(['stt'], 0);
            const idxContent = findIdx(['nội dung', 'công việc'], 1);
            const idxUnit = findIdx(['đvt', 'đơn vị', 'đơn vi', 'đơn vị tính'], 2);
            const idxVol = findIdx(['khối lượng', 'khối lượng hđ', 'khối lượng hợp đồng', 'kl hđ', 'klhd'], 3);
            const idxModel = findIdx(['mã hiệu', 'chào hàng', 'ký mã hiệu'], 4);
            const idxOrigin = findIdx(['xuất xứ', 'nguồn sản xuất', 'đáp ứng', 'hãng sản xuất'], 5);
            const idxProg = findIdx(['tình trạng', 'tiến độ'], 6);
            const idxOrdVol = findIdx(['kl đặt hàng', 'khối lượng đặt'], 8);
            const idxOrdStat = findIdx(['tt đặt hàng', 'trạng thái đặt'], 9);
            const idxExpDate = findIdx(['ngày có hàng', 'dự kiến'], 10);
            const idxIssue = findIdx(['vướng mắc', 'tồn đọng - nội dung'], 11);
            const idxCO = findIdx(['chứng từ co'], 13);
            const idxCQ = findIdx(['chứng từ cq'], 14);
            const idxFire = findIdx(['kiểm định pccc'], 15);
            const idxDispatch = findIdx(['đã gửi tới ct', 'luân chuyển'], 16);
            const idxDispatchDate = findIdx(['ngày luân chuyển'], 17);
            const idxNotes = findIdx(['ghi chú'], 18);

            rows.slice(startRow).forEach(row => {
              const jobContent = row[idxContent];
              if (!jobContent) return;

              const stt = String(row[idxSTT] || '');
              const contentStr = String(jobContent);
              const rKey = baselineKey(stt, contentStr);
              const existing = materialBaselineMap.get(rKey);

              const updateData = {
                progressStatus: String(row[idxProg] || row[idxProg+1] || 'Chưa thi công'),
                orderedVolume: numVal(row[idxOrdVol]),
                orderedStatus: String(row[idxOrdStat] || 'Chưa đặt hàng'),
                expectedDate: parseExcelDate(row[idxExpDate]),
                issueContent: String(row[idxIssue] || ''),
                docCo: String(row[idxCO] || '').toLowerCase().includes('x') || row[idxCO] === true || String(row[idxCO] || '') === '1',
                docCq: String(row[idxCQ] || '').toLowerCase().includes('x') || row[idxCQ] === true || String(row[idxCQ] || '') === '1',
                docFireInspection: String(row[idxFire] || '').toLowerCase().includes('x') || row[idxFire] === true || String(row[idxFire] || '') === '1',
                dispatchToSite: String(row[idxDispatch] || '').toLowerCase().includes('x') || row[idxDispatch] === true || String(row[idxDispatch] || '') === '1',
                dispatchDate: parseExcelDate(row[idxDispatchDate]),
                notes: String(row[idxNotes] || ''),
                techSpecModel: String(row[idxModel] || ''),
                techSpecOrigin: String(row[idxOrigin] || '')
              };

              if (existing) {
                updateMaterialPlan(existing.id, {
                  ...existing,
                  ...updateData
                });
              } else {
                addMaterialPlan({
                  projectCode: selectedProject,
                  stt: stt,
                  jobContent: contentStr,
                  unit: String(row[idxUnit] || ''),
                  contractVolume: numVal(row[idxVol]),
                  ...updateData
                });
              }
              matImportCount++;
            });
          }
        }

        // 2. Parse Purchasing
        if (purchasingSheetName) {
          const sheet = wb.Sheets[purchasingSheetName];
          const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
          const startRow = findStartRow(rows);
          if (startRow !== -1) {
            rows.slice(startRow).forEach(row => {
              const content = row[1];
              if (!content) return;
              if (!/[a-zA-ZÀ-ỹ]/.test(content)) return;

              const stt = String(row[0] || '');
              const contentStr = String(content);
              const rKey = baselineKey(stt, contentStr);
              const existing = purchasingBaselineMap.get(rKey);

              const updateData = {
                volumeOrder: numVal(row[4]),
                unitPrice: numVal(row[5]),
                vatRate: numVal(row[6]),
                vatAmount: numVal(row[7]),
                totalAmount: numVal(row[8]),
                prepayPercent: numVal(row[9]),
                prepayAmount: numVal(row[10]),
                remainingAmount: numVal(row[11]),
                orderStatus: String(row[12] || 'Chưa đặt hàng'),
                contractStatus: String(row[13] || 'Chưa ký'),
                paymentDate: parseExcelDate(row[14]),
                invoiceStatus: String(row[15] || 'Chưa xuất'),
                notes: String(row[16] || '')
              };

              if (existing) {
                updatePurchasingPlan(existing.id, {
                  ...existing,
                  ...updateData
                });
              } else {
                addPurchasingPlan({
                  projectCode: selectedProject,
                  stt: stt,
                  content: contentStr,
                  unit: String(row[2] || ''),
                  volumeContract: numVal(row[3]),
                  ...updateData
                });
              }
              purImportCount++;
            });
          }
        }

        // 3. Parse Expense
        if (expenseSheetName) {
          const sheet = wb.Sheets[expenseSheetName];
          const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
          const startRow = findStartRow(rows);
          if (startRow !== -1) {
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

            const expensePayloads: any[] = [];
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
                  content = parts[0] || 'Vật tư/ thiết bị';
                  description = parts.slice(1).join(' ') || '';
                } else {
                  content = combinedText || 'Vật tư/ thiết bị';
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

              expensePayloads.push({
                projectCode: selectedProject,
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
              expImportCount++;
            });

            if (expensePayloads.length > 0) {
              await addExpensesBatch(expensePayloads);
            }
          }
        }

        // 4. Parse Labor
        if (laborSheetName) {
          const sheet = wb.Sheets[laborSheetName];
          const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
          const startRow = findStartRow(rows);
          if (startRow !== -1) {
            rows.slice(startRow).forEach(row => {
              const content = row[2];
              if (!content) return;
              if (!/[a-zA-ZÀ-ỹ]/.test(content)) return;
              addLaborPayroll({
                projectCode: selectedProject,
                stt: String(row[0] || ''),
                date: String(row[1] || ''),
                content: String(content),
                description: String(row[3] || ''),
                unit: String(row[4] || ''),
                quantity: numVal(row[5]),
                unitPrice: numVal(row[6]),
                totalAmount: numVal(row[7]),
                bankAccount: String(row[8] || ''),
                bankInfo: String(row[9] || ''),
                idCardFrontUrl: String(row[10] || ''),
                idCardBackUrl: String(row[11] || ''),
                paymentStatus: String(row[12] || 'Chưa thanh toán'),
                notes: String(row[13] || '')
              });
              labImportCount++;
            });
          }
        }

        let summaryMessage = `Đã nhập dữ liệu dự án ${selectedProject} thành công! \n`;
        if (matImportCount > 0) summaryMessage += `- ${matImportCount} dòng Kế hoạch vật tư \n`;
        if (purImportCount > 0) summaryMessage += `- ${purImportCount} dòng Mua sắm hàng hóa \n`;
        if (expImportCount > 0) summaryMessage += `- ${expImportCount} dòng Chi phí công trình \n`;
        if (labImportCount > 0) summaryMessage += `- ${labImportCount} dòng Lương công nhật`;

        triggerToast(summaryMessage, 'success');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } catch (err: any) {
        triggerToast('Lỗi phân tích file Excel: ' + err.message, 'warning');
      }
    };
    reader.readAsBinaryString(file);
  };

  const { projectId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') || 'TECH';
  const initialSpender = searchParams.get('spender') || 'all';

  // Active Project Code
  const projectOptions = useMemo(() => {
    // Collect all project codes from projects list (bỏ qua mã hệ thống COMPANY)
    const codes = new Set(projects.filter(p => p.code !== 'COMPANY').map(p => p.code));
    // Also add codes from materialPlans and expenses if not present
    materialPlans.forEach(p => p.projectCode && p.projectCode !== 'COMPANY' && codes.add(p.projectCode));
    expenses.forEach(p => {
      const c = p.projectCode || (p as any).project_code;
      if (c && c !== 'COMPANY') codes.add(c);
    });
    return Array.from(codes);
  }, [projects, materialPlans, expenses]);

  const [selectedProject, setSelectedProject] = useState<string>('');

  const resolvedProjectCode = useMemo(() => {
    const rawParam = projectId || searchParams.get('project');
    if (!rawParam) return '';
    const cleanId = decodeURIComponent(rawParam).trim().toLowerCase();
    const proj = projects.find(p => 
      (p.id && p.id.toLowerCase() === cleanId) || 
      (p.code && p.code.toLowerCase() === cleanId) ||
      (p.name && p.name.toLowerCase() === cleanId)
    );
    return proj ? (proj.code || proj.id) : rawParam;
  }, [projectId, searchParams, projects]);

  useEffect(() => {
    if (resolvedProjectCode) {
      setSelectedProject(resolvedProjectCode);
    } else if (projectOptions.length > 0) {
      if (!selectedProject || !projectOptions.includes(selectedProject)) {
        setSelectedProject(projectOptions[0]);
      }
    } else {
      setSelectedProject('');
    }
  }, [resolvedProjectCode, projectOptions, selectedProject]);

  const navigationConfig = useUIStore((s) => s.navigationConfig);
  const [activeTab, setActiveTab] = useState<any>(initialTab);
  const outletContext = useOutletContext<{ setSubTitle?: (title: string) => void }>();

  // Đồng bộ tab từ URL searchParams & tự chuyển nếu tab bị Admin tắt
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    const mapped = tabParam && ['OVERVIEW', 'TECH', 'ORDER', 'DOCS', 'FINANCE', 'EXPENSE', 'PAYMENT_REQUEST', 'FUND_REQUEST', 'PROFIT', 'FINANCIAL_PERFORMANCE'].includes(tabParam)
      ? (tabParam === 'FINANCIAL_PERFORMANCE' ? 'PROFIT' : (tabParam === 'ORDER' ? 'TECH' : tabParam))
      : 'TECH';
    const checkKey = mapped === 'PAYMENT_REQUEST' || mapped === 'FUND_REQUEST' ? 'EXPENSE' : mapped;
    if (isModuleEnabledFromConfig(navigationConfig, 'finance', checkKey)) {
      setActiveTab(mapped);
    } else {
      const fallback = (['TECH', 'OVERVIEW', 'DOCS', 'FINANCE', 'EXPENSE', 'PROFIT'].find((k) =>
        isModuleEnabledFromConfig(navigationConfig, 'finance', k)
      ) || 'TECH');
      setActiveTab(fallback);
    }
    const spenderParam = searchParams.get('spender');
    if (spenderParam) {
      setExpenseFilterSpender(spenderParam);
    }
    // Mở popup Duyệt cấp quỹ nếu có tham số openFundRequests=true
    if (searchParams.get('openFundRequests') === 'true' || searchParams.get('fundRequests') === 'open') {
      setActiveTab('EXPENSE');
      setFundRequestListOpen(true);
    }
  }, [searchParams]);

  useEffect(() => {
    if (outletContext?.setSubTitle) {
      if (activeTab === 'OVERVIEW') outletContext.setSubTitle('Tổng quan chi phí');
      else if (activeTab === 'TECH') outletContext.setSubTitle('Đặt hàng');
      else if (activeTab === 'DOCS') outletContext.setSubTitle('Chứng từ');
      else if (activeTab === 'FINANCE') outletContext.setSubTitle('Thanh toán');
      else if (activeTab === 'EXPENSE') outletContext.setSubTitle('Chi phí');
      else if (activeTab === 'PAYMENT_REQUEST') outletContext.setSubTitle('Cấp quỹ trực tiếp');
      else if (activeTab === 'FUND_REQUEST') outletContext.setSubTitle('Yêu cầu xuất quỹ');
      else if (activeTab === 'PROFIT' || activeTab === 'FINANCIAL_PERFORMANCE') outletContext.setSubTitle('Hiệu quả tài chính');
      else outletContext.setSubTitle('');
    }

    // Clear subtitle when component unmounts (e.g. switching to another main tab)
    return () => {
      if (outletContext?.setSubTitle) {
        outletContext.setSubTitle('');
      }
    };
  }, [activeTab, outletContext?.setSubTitle]);
  const [expenseSubTab, setExpenseSubTab] = useState<'SUMMARY' | 'DETAIL' | 'LABOR' | 'FUND_REQUEST'>('SUMMARY');
  const [expenseViewMode, setExpenseViewMode] = useState<'grid' | 'cards'>('grid');
  // Lấy id yêu cầu cần highlight/chọn nếu có từ URL
  const targetFundId = searchParams.get('fundId') || searchParams.get('highlightFundId');
  const [fundRequests, setFundRequests] = useState<any[]>(() => {
    return Array.isArray(cachedFundRequests) ? cachedFundRequests : [];
  });
  const [fundRequestOpen, setFundRequestOpen] = useState(false);
  const [isSubmittingFundReq, setIsSubmittingFundReq] = useState(false);
  const [fundRequestListOpen, setFundRequestListOpen] = useState(false);
  const [fundRequestsLoading, setFundRequestsLoading] = useState(false);

  const [fundRequestPage, setFundRequestPage] = useState(1);
  const [fundRequestHasMore, setFundRequestHasMore] = useState(false);
  const [fundRequestTotalCount, setFundRequestTotalCount] = useState<number | null>(null);
  const FUND_REQUEST_PAGE_SIZE = 20;

  const fetchFundRequests = async (page = 1, append = false) => {
    try {
      setFundRequestsLoading(true);
      const data: any = await api.fundRequests.getAll({ page, pageSize: FUND_REQUEST_PAGE_SIZE });
      if (Array.isArray(data)) {
        const total = typeof (data as any).totalCount === 'number' ? (data as any).totalCount : data.length;
        setFundRequestTotalCount(total);
        setFundRequestHasMore(page * FUND_REQUEST_PAGE_SIZE < total);
        setFundRequestPage(page);

        if (append) {
          const merged = [...cachedFundRequests];
          data.forEach(item => {
            if (!merged.some(m => m.id === item.id)) merged.push(item);
          });
          cachedFundRequests = merged;
          setFundRequests(merged);
        } else {
          cachedFundRequests = data;
          setFundRequests(data);
        }
      }
    } catch (e) {
      console.error('Failed to fetch fund requests', e);
    } finally {
      setFundRequestsLoading(false);
    }
  };

  useEffect(() => {
    fetchFundRequests(1, false);
  }, [selectedProject, fundRequestListOpen]);

  // Realtime chuẩn một kênh duy nhất: fund-request-updated -> chỉ tải lại đúng requestId
  useEffect(() => {
    const unsub = subscribeFundRequestUpdated(async (detail) => {
      if (!detail.requestId) return;
      try {
        const fresh = await api.fundRequests.getById(detail.requestId);
        if (fresh) {
          setFundRequests((prev) => {
            const next = mergeFundRequestIfNewer(prev, fresh);
            cachedFundRequests = next;
            return next;
          });
          if (String(fresh.status || '').toUpperCase() === 'COMPLETED') {
            void useRealtimeStore.getState().fetchAccounting(true);
          }
        }
      } catch {}
    });
    return () => unsub();
  }, []);

  const [reviewedFundActions, setReviewedFundActions] = useState<Record<string, { status: string; reason?: string; time: string; reviewer: string; docUrl?: string }>>(() => {
    try {
      const saved = localStorage.getItem('titsmart_reviewed_fund_actions');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('titsmart_reviewed_fund_actions', JSON.stringify(reviewedFundActions));
    } catch {}
  }, [reviewedFundActions]);

  // Tự động kết hợp dữ liệu yêu cầu cấp quỹ từ Supabase (api.fundRequests) và notifications cũ
  const allFundRequests = useMemo(() => {
    const list = [...fundRequests];
    const existingIds = new Set(list.map(r => r.id));

    // Lọc từ notifications các thông báo yêu cầu cấp quỹ cũ (CHỈ CHO THÔNG BÁO TẠO MỚI)
    (notifications || []).forEach(notif => {
      const typeStr = String(notif.type || '');
      const tLow = String(notif.title || '').toLowerCase();
      const mLow = String(notif.message || '').toLowerCase();

      // TUYỆT ĐỐI chỉ dựng dữ liệu cho notification tạo đơn ban đầu:
      // - title bắt đầu bằng "yêu cầu cấp quỹ mới:"
      // - message chứa "vừa gửi yêu cầu cấp quỹ"
      // Các notification của các bước sau (đã kiểm tra, lãnh đạo duyệt, kế toán tiếp nhận, đã chuyển khoản, xác nhận nhận tiền, từ chối, bổ sung...)
      // TUYỆT ĐỐI không bao giờ được dựng thành yêu cầu mới.
      const isLegacyCreationNotification =
        tLow.startsWith('yêu cầu cấp quỹ mới:') &&
        (mLow.includes('vừa gửi yêu cầu cấp quỹ') || mLow.includes('người tạo:') || mLow.includes('số tiền:')) &&
        !tLow.includes('đã kiểm tra') &&
        !tLow.includes('đã duyệt') &&
        !tLow.includes('phê duyệt') &&
        !tLow.includes('tiếp nhận') &&
        !tLow.includes('chuyển khoản') &&
        !tLow.includes('hoàn tất') &&
        !tLow.includes('từ chối') &&
        !tLow.includes('bổ sung');

      if (isLegacyCreationNotification) {
        // Trích xuất fundRequestId hoặc requestId nếu có trong metadata/link/type
        let notifFundId = '';
        if (notif.link && notif.link.includes('fundId=')) {
          const m = notif.link.match(/fundId=([^&]+)/);
          if (m && m[1]) notifFundId = decodeURIComponent(m[1]);
        }
        if (!notifFundId && typeStr.startsWith('fund_request_req:::')) {
          const p = typeStr.split(':::');
          if (p[1]) notifFundId = p[1];
        }

        // Nếu notification mang fundRequestId của một request đã có trong list -> BỎ QUA NGAY
        if (notifFundId && existingIds.has(notifFundId)) {
          return;
        }

        const notifId = notifFundId || `notif-fund-${notif.id}`;

        // Kiểm tra xem đơn đã tồn tại trong list chưa (theo id, hoặc trùng creator + amount + project)
        const amountMatch = notif.message.match(/(?:cấp quỹ|số tiền:)\s*([0-9.,]+)\s*đ/i);
        const rawAmountStr = amountMatch ? amountMatch[1].replace(/[.,]/g, '') : '0';
        const numericAmount = Number(rawAmountStr) || 0;

        const isAlreadyInList = list.some(r => {
          if (r.id === notifId) return true;
          if (notifFundId && (r.id === notifFundId || r.notificationId === notifFundId)) return true;
          const matchSender = (r.creatorName && notif.senderName && r.creatorName.trim().toLowerCase() === notif.senderName.trim().toLowerCase());
          const matchAmount = Math.abs(Number(r.amount || 0) - numericAmount) < 1;
          const matchDate = r.createdAt && notif.timestamp && Math.abs(new Date(r.createdAt).getTime() - new Date(notif.timestamp).getTime()) < 300000;
          return matchSender && matchAmount && matchDate;
        });

        if (!existingIds.has(notifId) && !isAlreadyInList) {
          let revId = '';
          let revName = '';
          if (typeStr.includes(':::')) {
            const parts = typeStr.split(':::');
            revId = parts[1] || '';
            revName = parts[2] || '';
          }

          const typeMatch = notif.message.match(/\(([^)]+)\)\s*cần (kiểm tra|duyệt)/i) || notif.message.match(/\(([^)]+)\)\./i);
          const purposeMatch = notif.message.match(/Mục đích:\s*([^]+)/i);
          const creatorMatch = notif.message.match(/Người tạo:\s*([^]+?)\s+lúc/i) || notif.message.match(/^([^]+?)\s+vừa gửi yêu cầu/i);

          const titleProjName = notif.title.replace(/^Yêu cầu cấp quỹ mới:\s*/i, '').replace(/^Yêu cầu cấp quỹ đã được duyệt:\s*/i, '').trim();
          const cleanTitleProj = titleProjName.toLowerCase();
          const matchedProj = projects.find(p => 
            (p.name && (p.name.toLowerCase() === cleanTitleProj || p.name.toLowerCase().includes(cleanTitleProj) || cleanTitleProj.includes(p.name.toLowerCase()))) || 
            (p.code && (p.code.toLowerCase() === cleanTitleProj || p.code.toLowerCase().includes(cleanTitleProj)))
          );
          const pCode = matchedProj?.code || matchedProj?.id || (selectedProject || 'COMPANY');

          list.push({
            id: notifId,
            notificationId: notif.id,
            projectCode: pCode,
            projectName: titleProjName || 'Dự án',
            amount: numericAmount,
            type: typeMatch ? typeMatch[1] : 'Tạm ứng',
            purpose: purposeMatch ? purposeMatch[1].trim() : 'Cấp quỹ dự án',
            neededDate: String(notif.timestamp || '').slice(0, 10) || new Date().toISOString().split('T')[0],
            creatorId: notif.senderId || '',
            creatorName: creatorMatch ? creatorMatch[1].trim() : (notif.senderName || 'Nhân sự'),
            reviewerId: revId,
            reviewerName: revName,
            status: 'PENDING_CHECK',
            createdAt: notif.timestamp || new Date().toISOString()
          });
          existingIds.add(notifId);
        }
      }
    });

    // Áp dụng trạng thái: Nếu bản ghi từ Database đã có status khác PENDING_CHECK / PENDING (tức đã có dữ liệu thực tế từ Supabase)
    // thì TUYỆT ĐỐI ƯU TIÊN dữ liệu từ Database, không để reviewedFundActions trong local storage đè sai lệch dữ liệu.
    return list.map(req => {
      // Chỉ dùng action tạm cho các bản ghi notification cũ chưa có trong DB thực tế
      const isLegacyNotif = String(req.id || '').startsWith('notif-');
      const action = isLegacyNotif ? (reviewedFundActions[req.id] || (req.notificationId ? reviewedFundActions[req.notificationId] : undefined)) : undefined;
      if (action) {
        return {
          ...req,
          status: action.status,
          rejectReason: action.reason || req.rejectReason,
          reviewedAt: action.time || req.reviewedAt,
          reviewedBy: action.reviewer || req.reviewedBy,
          transferDocUrl: action.docUrl || req.transferDocUrl
        };
      }

      // Tự động nhận diện trạng thái mới nhất từ các notifications tức thì (kể cả khi DB đang re-fetch)
      let dynamicStatus = req.status;
      let dynamicChecker = req.checkerName;
      let dynamicReviewer = req.reviewerName;

      // TUYỆT ĐỐI KHÔNG ghi đè trạng thái nếu bản ghi đã có status chính thức từ DB (khác PENDING / rỗng)
      if (!dynamicStatus || dynamicStatus === 'PENDING_CHECK' || dynamicStatus === 'WAITING_CHECK') {
        const relatedNotifs = (notifications || []).filter(n => {
          if (!n) return false;
          if (n.link && (n.link.includes(`fundId=${encodeURIComponent(req.id)}`) || n.link.includes(`fundId=${req.id}`))) return true;
          if (n.type && n.type.includes(req.id)) return true;
          return false;
        });

        for (const n of relatedNotifs) {
          const t = String(n.title || '').toLowerCase();
          const m = String(n.message || '').toLowerCase();
          if (t.includes('đã chuyển') || t.includes('chuyển tiền thành công') || m.includes('đã chuyển khoản')) {
            dynamicStatus = 'TRANSFERRED_WAITING_CONFIRMATION';
          } else if (t.includes('đã duyệt') || t.includes('đã được duyệt') || m.includes('đã duyệt cấp quỹ')) {
            dynamicStatus = 'APPROVED_WAITING_ACCOUNTING';
            if (n.senderName) dynamicReviewer = n.senderName;
          } else if (t.includes('đã kiểm tra') || m.includes('đã kiểm tra')) {
            dynamicStatus = 'CHECKED_WAITING_APPROVAL';
            if (n.senderName) dynamicChecker = n.senderName;
          } else if (t.includes('hoàn tất') || t.includes('nhận đủ tiền')) {
            dynamicStatus = 'COMPLETED';
          } else if (t.includes('từ chối') || m.includes('từ chối')) {
            dynamicStatus = 'REJECTED';
          } else if (t.includes('bổ sung') || m.includes('bổ sung')) {
            dynamicStatus = 'NEED_MORE_INFO';
          }
        }
      }

      // Đối chiếu tự động với bảng Chi phí / Quỹ: chỉ đánh dấu COMPLETED nếu khoản chi phí này có liên kết trực tiếp bằng fundRequestId hoặc [FUND_ID:...]
      const isApprovedInExpenses = expenses.some(exp => {
        if (exp.fundRequestId && (exp.fundRequestId === req.id || (req.notificationId && exp.fundRequestId === req.notificationId))) {
          return true;
        }
        if (exp.notes && (exp.notes.includes(`[FUND_ID:${req.id}]`) || (req.notificationId && exp.notes.includes(`[FUND_ID:${req.notificationId}]`)))) {
          return true;
        }
        return false;
      });

      if (isApprovedInExpenses) {
        return {
          ...req,
          status: 'COMPLETED',
          checkerName: dynamicChecker || req.checkerName,
          reviewerName: dynamicReviewer || req.reviewerName,
          confirmedAt: req.neededDate || new Date().toISOString(),
          reviewedAt: req.neededDate || new Date().toISOString(),
          reviewedBy: req.reviewedBy || 'Quản trị viên'
        };
      }

      return {
        ...req,
        status: dynamicStatus,
        checkerName: dynamicChecker || req.checkerName,
        reviewerName: dynamicReviewer || req.reviewerName
      };
    });
  }, [fundRequests, notifications, projects, selectedProject, reviewedFundActions, expenses]);
  const [showExpenseActionMenu, setShowExpenseActionMenu] = useState(false);
  const expenseActionMenuRef = useRef<HTMLDivElement>(null);
  const expenseExportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (expenseActionMenuRef.current && !expenseActionMenuRef.current.contains(e.target as Node)) {
        setShowExpenseActionMenu(false);
      }
      if (expenseExportMenuRef.current && !expenseExportMenuRef.current.contains(e.target as Node)) {
        setShowExpenseExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);
  const [fundRequestForm, setFundRequestForm] = useState({
    amount: '',
    type: 'Tạm ứng',
    purpose: '',
    neededDate: new Date().toISOString().split('T')[0],
    checkerId: '',
    checkerName: '',
    checkerTitle: '',
    reviewerId: '',
    reviewerName: '',
    reviewerTitle: '',
    accountantId: '',
    accountantName: '',
    note: ''
  });
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = React.useDeferredValue(searchQuery);
  const [isSubmittingPlan, setIsSubmittingPlan] = useState(false);
  const isSubmittingPlanRef = useRef(false);
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Expense Tab Filters
  const [expenseFilterCategory, setExpenseFilterCategory] = useState<string>('all');
  const [expenseFilterDateFrom, setExpenseFilterDateFrom] = useState('');
  const [expenseFilterDateTo, setExpenseFilterDateTo] = useState('');
  const [isExpenseFilterSheetOpen, setIsExpenseFilterSheetOpen] = useState(false);
  const [expenseFilterContent, setExpenseFilterContent] = useState('all');
  const [expenseFilterSpender, setExpenseFilterSpender] = useState('all');
  const [expenseFilterCreator, setExpenseFilterCreator] = useState('all');
  const [expenseFilterStatus, setExpenseFilterStatus] = useState('all');
  const [expenseFilterUnit, setExpenseFilterUnit] = useState('all');
  const [expensePage, setExpensePage] = useState(1);
  const [expensePageSize, setExpensePageSize] = useState(tablePageSize || 25);
  const [expenseVisibleLimit, setExpenseVisibleLimit] = useState(tablePageSize || 25);

  useEffect(() => {
    setExpensePageSize(tablePageSize || 25);
    setExpenseVisibleLimit(tablePageSize || 25);
  }, [tablePageSize]);

  // Labor Tab Filters
  const [laborFilterDateFrom, setLaborFilterDateFrom] = useState('');
  const [laborFilterDateTo, setLaborFilterDateTo] = useState('');
  const [laborFilterContent, setLaborFilterContent] = useState('all');
  const [laborFilterUnit, setLaborFilterUnit] = useState('all');

  useEffect(() => {
    setSearchQuery('');
    setStatusFilter('ALL');
  }, [activeTab]);

  // Khi chuyển dự án khác: reset bộ lọc người phụ trách và bộ lọc chi phí
  useEffect(() => {
    setExpenseFilterSpender('all');
    setExpenseFilterContent('all');
    setExpenseFilterUnit('all');
    setExpenseFilterDateFrom('');
    setExpenseFilterDateTo('');
    setSearchQuery('');
  }, [selectedProject]);

  // Modals state
  const [editingPlan, setEditingPlan] = useState<ProjectMaterialPlan | null>(null);
  const [isNewPlanOpen, setIsNewPlanOpen] = useState(false);
  const [sectionPlanIdForNew, setSectionPlanIdForNew] = useState<string | null>(null);
  const [parentPlanIdForNew, setParentPlanIdForNew] = useState<string | null>(null);
  const [isCreatingSectionHeader, setIsCreatingSectionHeader] = useState(false);
  const [editingPurchasing, setEditingPurchasing] = useState<ProjectPurchasing | null>(null);
  const [isNewPurchasingOpen, setIsNewPurchasingOpen] = useState(false);
  const [sectionPurchasingIdForNew, setSectionPurchasingIdForNew] = useState<string | null>(null);
  const [parentPurchasingIdForNew, setParentPurchasingIdForNew] = useState<string | null>(null);
  const [editingExpense, setEditingExpense] = useState<ProjectExpense | null>(null);
  const [isNewExpenseOpen, setIsNewExpenseOpen] = useState(false);
  const [additionalItems, setAdditionalItems] = useState<any[]>([]);
  const [editingLabor, setEditingLabor] = useState<LaborPayroll | null>(null);
  const [isNewLaborOpen, setIsNewLaborOpen] = useState(false);
  const [triggerAddDoc, setTriggerAddDoc] = useState(false);

  // State Modal cấp/nạp quỹ (thay thế window.prompt bị Electron/Web chặn)
  const [allocateModal, setAllocateModal] = useState<{
    isOpen: boolean;
    name: string;
    currentFund: number;
    amountInput: string;
    notesInput: string;
  } | null>(null);

  // State xác nhận rút quỹ hoàn bù từ dự án khác
  const [refundPrompt, setRefundPrompt] = useState<{
    isOpen: boolean;
    spenderName: string;
    expenseAmount: number;
    candidateProjects: Array<{ projectCode: string; projectName: string; balance: number }>;
    selectedSourceProject: string;
    isConfirmedWithSpender: boolean;
    pendingAction: () => Promise<void>;
  } | null>(null);

  // ----------------------------------------------------
  // FILTER DATA BY SELECTED PROJECT
  // ----------------------------------------------------
  // NOTE: both datasets are passed to the tabs AS-IS (project filter only). The
  // backend already returns them in Excel order (sections interleaved with their
  // items); re-sorting here (sections first, then items) or rebuilding the
  // purchasing rows from material plans breaks the hierarchy and duplicates
  // section rows. MaterialPlanTab / PurchasingTab handle grouping themselves.
  const currentProjMaterialPlans = useMemo(() => {
    const currentProjObj = projects.find(p => p.code === selectedProject || p.id === selectedProject);
    const validCodes = new Set([selectedProject, currentProjObj?.code, currentProjObj?.id].filter(Boolean));
    const projTasks = tasks.filter(t => validCodes.has(t.projectCode));
    const taskMap = new Map(projTasks.map(t => [t.id, t]));
    const taskSttNameMap = new Map(projTasks.map(t => [`${t.stt?.trim()}|${t.name?.trim().toLowerCase()}`, t]));

    const dbPlans = materialPlans.filter((plan) => validCodes.has(plan.projectCode) && plan.jobContent?.trim());
    if (dbPlans.length > 0) {
      const planSttSet = new Set(dbPlans.map(p => String(p.stt || '').trim()));
      const mappedPlans: ProjectMaterialPlan[] = dbPlans.map(plan => {
        const matchingTask = taskMap.get(plan.id) || taskSttNameMap.get(`${plan.stt?.trim()}|${plan.jobContent?.trim().toLowerCase()}`);
        return {
          ...plan,
          stt: matchingTask?.stt || plan.stt,
          jobContent: matchingTask?.name || plan.jobContent,
          unit: matchingTask?.unit || plan.unit,
          contractVolume: matchingTask?.volume !== undefined ? Number(matchingTask.volume) : plan.contractVolume,
          unitPrice: (plan as any).unitPrice || (matchingTask as any)?.unitPrice || 0,
          vatRate: (plan as any).vatRate !== undefined ? (plan as any).vatRate : ((matchingTask as any)?.vatRate !== undefined ? (matchingTask as any).vatRate : 10),
          vatAmount: (plan as any).vatAmount || (matchingTask as any)?.vatAmount || 0,
          totalAmount: (plan as any).totalAmount || (matchingTask as any)?.totalAmount || 0,
        };
      });

      // Include any section headers from tasks that are missing from material_plans
      let orderCounter = mappedPlans.length;
      projTasks.forEach(task => {
        const tStt = String(task.stt || '').trim();
        if (tStt && !planSttSet.has(tStt)) {
          planSttSet.add(tStt);
          mappedPlans.push({
            id: task.id,
            parentId: task.parentId,
            projectCode: task.projectCode,
            stt: task.stt || '',
            jobContent: task.name,
            unit: task.unit || '',
            contractVolume: task.volume || 0,
            unitPrice: (task as any).unitPrice || 0,
            vatRate: (task as any).vatRate !== undefined ? (task as any).vatRate : 10,
            vatAmount: (task as any).vatAmount || 0,
            totalAmount: (task as any).totalAmount || 0,
            techSpecModel: (task as any).techSpecModel || '',
            techSpecOrigin: (task as any).techSpecOrigin || '',
            progressStatus: task.constrStatus || '',
            orderedVolume: 0,
            orderedStatus: task.purchaseStatus || '',
            expectedDate: '',
            issueContent: task.issue || '',
            issueStatus: task.issueStatus || '',
            docCo: false,
            docCq: false,
            docFireInspection: false,
            supplyScope: 'contractor',
            notes: `[order:${String(++orderCounter).padStart(5, '0')}] | ${task.isSectionHeader ? '[section]' : ''} | ${task.notes || ''}`.trim(),
            updatedBy: task.updatedBy,
            updatedAt: task.updatedAt,
          } as ProjectMaterialPlan);
        }
      });

      return deduplicatePlanRows(mappedPlans, (r) => r.jobContent);
    }

    let orderCounter = 0;
    return deduplicatePlanRows(projTasks.map(task => {
      const isSection = task.isSectionHeader;
      const orderTag = `[order:${String(++orderCounter).padStart(5, '0')}]`;
      const existingMat = materialPlans.find(m => m.id === task.id || (m.projectCode === task.projectCode && m.stt === task.stt && m.jobContent === task.name));

      return {
        id: task.id,
        parentId: task.parentId,
        projectCode: task.projectCode,
        stt: task.stt || '',
        jobContent: task.name,
        unit: task.unit || '',
        contractVolume: task.volume || 0,
        unitPrice: (existingMat as any)?.unitPrice || (task as any).unitPrice || 0,
        vatRate: (existingMat as any)?.vatRate !== undefined ? (existingMat as any).vatRate : ((task as any).vatRate !== undefined ? (task as any).vatRate : 10),
        vatAmount: (existingMat as any)?.vatAmount || (task as any).vatAmount || 0,
        totalAmount: (existingMat as any)?.totalAmount || (task as any).totalAmount || 0,
        techSpecModel: existingMat?.techSpecModel || (task as any).techSpecModel || '',
        techSpecOrigin: existingMat?.techSpecOrigin || (task as any).techSpecOrigin || '',
        progressStatus: existingMat?.progressStatus || task.constrStatus || '',
        orderedVolume: existingMat?.orderedVolume || 0,
        orderedStatus: existingMat?.orderedStatus || task.purchaseStatus || 'Chưa đặt hàng',
        expectedDate: existingMat?.expectedDate || '',
        issueContent: existingMat?.issueContent || task.issue || '',
        issueStatus: existingMat?.issueStatus || task.issueStatus || '',
        docCo: existingMat?.docCo || false,
        docCq: existingMat?.docCq || false,
        docFireInspection: existingMat?.docFireInspection || false,
        supplyScope: existingMat?.supplyScope || 'contractor',
        notes: [orderTag, isSection ? '[section]' : '', existingMat?.notes || task.notes].filter(Boolean).join(' | '),
        updatedBy: existingMat?.updatedBy || task.updatedBy,
        updatedAt: existingMat?.updatedAt || task.updatedAt,
      } as ProjectMaterialPlan;
    }), (r) => r.jobContent);
  }, [materialPlans, tasks, selectedProject, projects]);

  const currentProjPurchasing = useMemo(() => {
    const currentProjObj = projects.find(p => p.code === selectedProject || p.id === selectedProject);
    const validCodes = new Set([selectedProject, currentProjObj?.code, currentProjObj?.id].filter(Boolean));
    const projTasks = tasks.filter(t => validCodes.has(t.projectCode));
    const taskMap = new Map(projTasks.map(t => [t.id, t]));
    const taskSttNameMap = new Map(projTasks.map(t => [`${t.stt?.trim()}|${t.name?.trim().toLowerCase()}`, t]));

    const dbPurchasing = purchasingPlans.filter((plan) => validCodes.has(plan.projectCode) && plan.content?.trim());
    if (dbPurchasing.length > 0) {
      const purSttSet = new Set(dbPurchasing.map(p => String(p.stt || '').trim()));
      const mappedPurchasing = dbPurchasing.map(plan => {
        const matchingTask = taskMap.get(plan.id) || taskSttNameMap.get(`${plan.stt?.trim()}|${plan.content?.trim().toLowerCase()}`);
        const price = plan.unitPrice || (matchingTask as any)?.unitPrice || 0;
        const vatR =
          plan.vatRate !== undefined && plan.vatRate !== null
            ? Number(plan.vatRate)
            : ((matchingTask as any)?.vatRate !== undefined && (matchingTask as any)?.vatRate !== null
              ? Number((matchingTask as any).vatRate)
              : 10);
        const effVol = plan.volumeOrder || plan.volumeContract || 0;
        const vatA =
          vatR === 0
            ? 0
            : (plan.vatAmount || (matchingTask as any)?.vatAmount || Math.round(effVol * price * vatR / 100));
        const tot =
          vatR === 0
            ? (plan.totalAmount && plan.totalAmount === Math.round(effVol * price) ? plan.totalAmount : Math.round(effVol * price))
            : (plan.totalAmount || (matchingTask as any)?.totalAmount || (Math.round(effVol * price) + vatA));

        return {
          ...plan,
          stt: matchingTask?.stt || plan.stt,
          content: matchingTask?.name || plan.content,
          unit: matchingTask?.unit || plan.unit,
          volumeContract: matchingTask?.volume !== undefined ? Number(matchingTask.volume) : plan.volumeContract,
          unitPrice: price,
          vatRate: vatR,
          vatAmount: vatA,
          totalAmount: tot,
          remainingAmount: plan.remainingAmount || (tot - (plan.prepayAmount || 0)),
        };
      });

      // Include any section headers from tasks that are missing from purchasing_plans
      let orderCounter = mappedPurchasing.length;
      projTasks.forEach(task => {
        const tStt = String(task.stt || '').trim();
        if (tStt && !purSttSet.has(tStt)) {
          purSttSet.add(tStt);
          mappedPurchasing.push({
            id: task.id,
            parentId: task.parentId,
            projectCode: task.projectCode,
            stt: task.stt || '',
            content: task.name,
            unit: task.unit || '',
            volumeContract: task.volume || 0,
            volumeOrder: task.volume || 0,
            unitPrice: (task as any).unitPrice || 0,
            vatRate: (task as any).vatRate !== undefined ? (task as any).vatRate : 10,
            vatAmount: (task as any).vatAmount || 0,
            totalAmount: (task as any).totalAmount || 0,
            prepayPercent: 0,
            prepayAmount: 0,
            remainingAmount: (task as any).totalAmount || 0,
            orderStatus: task.purchaseStatus || '',
            contractStatus: '',
            invoiceStatus: '',
            notes: `[order:${String(++orderCounter).padStart(5, '0')}] | ${task.isSectionHeader ? '[section]' : ''} | ${task.notes || ''}`.trim(),
          } as ProjectPurchasing);
        }
      });

      return deduplicatePlanRows(mappedPurchasing, (r) => r.content);
    }

    let orderCounter = 0;
    return deduplicatePlanRows(projTasks.map(task => {
      const isSection = task.isSectionHeader;
      const orderTag = `[order:${String(++orderCounter).padStart(5, '0')}]`;
      const existingPur = purchasingPlans.find(p => p.id === task.id || (p.projectCode === task.projectCode && p.stt === task.stt && p.content === task.name));

      const unitPrice = existingPur?.unitPrice || (task as any).unitPrice || 0;
      const vatRate = existingPur?.vatRate !== undefined ? existingPur.vatRate : ((task as any).vatRate !== undefined ? (task as any).vatRate : 10);
      const vatAmount = existingPur?.vatAmount || (task as any).vatAmount || (task.volume * unitPrice * vatRate / 100);
      const totalAmount = existingPur?.totalAmount || (task as any).totalAmount || (task.volume * unitPrice + vatAmount);

      return {
        id: task.id,
        parentId: task.parentId,
        projectCode: task.projectCode,
        stt: task.stt || '',
        content: task.name,
        unit: task.unit || '',
        volumeContract: task.volume || 0,
        volumeOrder: existingPur?.volumeOrder || task.volume || 0,
        unitPrice: unitPrice,
        vatRate: vatRate,
        vatAmount: vatAmount,
        totalAmount: totalAmount,
        prepayPercent: existingPur?.prepayPercent || 0,
        prepayAmount: existingPur?.prepayAmount || 0,
        remainingAmount: existingPur?.remainingAmount || totalAmount,
        orderStatus: existingPur?.orderStatus || task.purchaseStatus || 'Chưa đặt hàng',
        contractStatus: existingPur?.contractStatus || 'Đã có phụ lục',
        invoiceStatus: existingPur?.invoiceStatus || 'Chưa xuất',
        notes: [orderTag, isSection ? '[section]' : '', existingPur?.notes || task.notes].filter(Boolean).join(' | '),
        updatedBy: existingPur?.updatedBy || task.updatedBy,
        updatedAt: existingPur?.updatedAt || task.updatedAt,
      } as ProjectPurchasing;
    }), (r) => r.content);
  }, [purchasingPlans, tasks, selectedProject, projects]);

  const isSyncingPurchasingRef = useRef(false);

  // Tự động đồng bộ các hạng mục do nhà thầu cung cấp sang tab Mua hàng (chạy ngầm, debounce 500ms, không lặp useEffect)
  useEffect(() => {
    if (!selectedProject || currentProjMaterialPlans.length === 0) return;
    if (isSubmittingPlanRef.current || isSyncingPurchasingRef.current) return;

    let isCancelled = false;
    const normText = (s?: string) =>
      String(s || '')
        .trim()
        .toLowerCase()
        .replace(/^(?:[ivxlcdm]+|\d+(?:\.\d+)*)\s*[-–.:|]\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
    const normStt = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

    const syncMissing = async () => {
      if (isCancelled || isSyncingPurchasingRef.current) return;
      isSyncingPurchasingRef.current = true;

      try {
        const contractorPlans = currentProjMaterialPlans;
        const validCodes = getValidProjectCodeSet(selectedProject || resolvedProjectCode || projectId || '');
        const latestPurchasing = (useRealtimeStore.getState().purchasingPlans || []).filter(p => {
          const pCode = String(p.projectCode || (p as any).project_code || '').trim().toLowerCase();
          return pCode ? validCodes.has(pCode) : false;
        });

        const purchasingKeySet = new Set<string>();
        const purchasingSectionNameSet = new Set<string>();
        latestPurchasing.forEach(p => {
          if (p.materialPlanId) purchasingKeySet.add(p.materialPlanId);
          purchasingKeySet.add(`${normStt(p.stt)}|${normText(p.content)}`);
          if (normText(p.content)) {
            const isSec = String(p.notes || '').toLowerCase().includes('[section]') || /^[ivxlcdm]+$/i.test(String(p.stt || '').trim());
            if (isSec) purchasingSectionNameSet.add(normText(p.content));
          }
        });

        const missingPlans = contractorPlans.filter(plan => {
          if (syncingIdsRef.current.has(plan.id)) return false;
          const keyByMatId = plan.id;
          const keyBySttContent = `${normStt(plan.stt)}|${normText(plan.jobContent)}`;
          const isPlanSection = String(plan.notes || '').toLowerCase().includes('[section]') || /^[ivxlcdm]+$/i.test(String(plan.stt || '').trim());
          if (isPlanSection && purchasingSectionNameSet.has(normText(plan.jobContent))) {
            return false;
          }
          return !purchasingKeySet.has(keyByMatId) && !purchasingKeySet.has(keyBySttContent);
        });

        if (missingPlans.length === 0) return;

        const matMap = new Map(currentProjMaterialPlans.map(m => [m.id, m]));
        const purchasingSttContentMap = new Map(latestPurchasing.map(p => [`${normStt(p.stt)}|${normText(p.content)}`, p]));

        const findPurchasingParentId = (matParentId?: string): string | undefined => {
          if (!matParentId) return undefined;
          const parentMat = matMap.get(matParentId);
          if (!parentMat) return undefined;
          const match = purchasingSttContentMap.get(`${normStt(parentMat.stt)}|${normText(parentMat.jobContent)}`);
          return match ? match.id : undefined;
        };

        for (const plan of missingPlans) {
          if (isCancelled) break;

          syncingIdsRef.current.add(plan.id);
          const parentId = findPurchasingParentId(plan.parentId);

          try {
            await addPurchasingPlan({
              projectCode: selectedProject,
              materialPlanId: plan.id,
              stt: plan.stt || '',
              content: plan.jobContent || '',
              unit: plan.unit || 'bộ',
              volumeContract: plan.contractVolume || 1,
              volumeOrder: 0,
              unitPrice: 0,
              vatRate: 0,
              vatAmount: 0,
              totalAmount: 0,
              prepayPercent: 0,
              prepayAmount: 0,
              remainingAmount: 0,
              orderStatus: 'Chưa đặt hàng',
              contractStatus: 'Đã có phụ lục',
              invoiceStatus: 'Chưa xuất',
              notes: plan.notes || '',
              parentId: parentId
            });
            // Yield to event loop (giữ nguyên plan.id trong syncingIdsRef khi thành công)
            await new Promise(r => setTimeout(r, 10));
          } catch (e) {
            syncingIdsRef.current.delete(plan.id);
            console.error('Auto sync error:', e);
          }
        }
      } finally {
        isSyncingPurchasingRef.current = false;
      }
    };

    const timer = setTimeout(() => {
      syncMissing();
    }, 500);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [selectedProject, currentProjMaterialPlans]);
  const laborWorkerNames = useMemo(() => {
    const names = new Set<string>();
    laborPayrolls.forEach(l => { if (l.workerName?.trim()) names.add(l.workerName.trim()); });
    return Array.from(names);
  }, [laborPayrolls]);

  const laborContents = useMemo(() => {
    const contents = new Set<string>();
    laborPayrolls.forEach(l => { if (l.content?.trim()) contents.add(l.content.trim()); });
    return Array.from(contents);
  }, [laborPayrolls]);

  const laborDescriptions = useMemo(() => {
    const desc = new Set<string>();
    laborPayrolls.forEach(l => { if (l.description?.trim()) desc.add(l.description.trim()); });
    return Array.from(desc);
  }, [laborPayrolls]);

  const laborUnits = useMemo(() => {
    const units = new Set<string>();
    laborPayrolls.forEach(l => { if (l.unit?.trim()) units.add(l.unit.trim()); });
    return Array.from(units);
  }, [laborPayrolls]);

  const laborBankAccounts = useMemo(() => {
    const accounts = new Set<string>();
    laborPayrolls.forEach(l => { if (l.bankAccount?.trim()) accounts.add(l.bankAccount.trim()); });
    return Array.from(accounts);
  }, [laborPayrolls]);

  const laborBankInfos = useMemo(() => {
    const infos = new Set<string>();
    laborPayrolls.forEach(l => { if (l.bankInfo?.trim()) infos.add(l.bankInfo.trim()); });
    return Array.from(infos);
  }, [laborPayrolls]);

  const getValidProjectCodeSet = (projCodeOrId: string) => {
    const clean = (projCodeOrId || '').trim().toLowerCase();
    const cleanNorm = clean.replace(/[_\-\s]+/g, ' ').trim();
    const projObj = projects.find(p => 
      (p.code && p.code.toLowerCase() === clean) || 
      (p.id && p.id.toLowerCase() === clean) ||
      (p.name && p.name.toLowerCase() === clean) ||
      (p.name && p.name.toLowerCase().replace(/[_\-\s]+/g, ' ').trim() === cleanNorm) ||
      (p.code && p.code.toLowerCase().replace(/[_\-\s]+/g, ' ').trim() === cleanNorm)
    );

    const objCodeLower = (projObj?.code || '').trim().toLowerCase();
    const isOffice =
      clean === 'chi_phi_van_phong' ||
      clean === 'office' ||
      clean === 'van_phong' ||
      clean === 'company' ||
      objCodeLower === 'chi_phi_van_phong' ||
      objCodeLower === 'office' ||
      objCodeLower === 'van_phong' ||
      objCodeLower === 'company';

    const validCodes = [
      projCodeOrId,
      projObj?.code,
      projObj?.id,
      projObj?.name,
      projObj?.code?.toLowerCase().replace(/[_\-\s]+/g, '_'),
      projObj?.name?.toLowerCase().replace(/[_\-\s]+/g, '_'),
      ...(isOffice ? ['CHI_PHI_VAN_PHONG', 'OFFICE', 'VAN_PHONG', 'COMPANY', 'chi_phi_van_phong', 'office'] : [])
    ].filter(Boolean).map(s => String(s).trim().toLowerCase());

    return new Set(validCodes);
  };

  const currentProjExpenses = useMemo(() => {
    const validCodes = getValidProjectCodeSet(selectedProject || resolvedProjectCode || projectId || '');
    const sortedOldestFirst = expenses.filter(p => {
      const pCode = String(p.projectCode || (p as any).project_code || '').trim().toLowerCase();
      if (!pCode) return false;
      return validCodes.has(pCode);
    }).sort((a, b) => {
      return sttSortValue(a.stt) - sttSortValue(b.stt);
    });
    let currentBalance = 0;
    const computed = sortedOldestFirst.map(exp => {
      currentBalance = currentBalance + Number(exp.incomeAmount || 0) - Number(exp.totalAmount || 0);
      return { ...exp, autoBalance: currentBalance };
    });
    return computed;
  }, [expenses, selectedProject, resolvedProjectCode, projectId, projects]);

  const expenseDateOptions = useMemo(() => ['all', ...Array.from(new Set(currentProjExpenses.map(p => p.date).filter(Boolean)))], [currentProjExpenses]);
  const expenseContentOptions = useMemo(() => ['all', ...Array.from(new Set(currentProjExpenses.map(p => p.content).filter(Boolean)))], [currentProjExpenses]);
  const expenseUnitOptions = useMemo(() => ['all', ...Array.from(new Set(currentProjExpenses.map(p => p.unit).filter(Boolean)))], [currentProjExpenses]);

  const filteredProjExpenses = useMemo(() => {
    return currentProjExpenses.filter(exp => {
      const q = (deferredSearchQuery || '').trim().toLowerCase();
      const matchSearch = !q ||
        (exp.content || '').toLowerCase().includes(q) ||
        (exp.description || '').toLowerCase().includes(q) ||
        (exp.notes || '').toLowerCase().includes(q);

      const matchColumn =
        (!expenseFilterDateFrom || (exp.date && exp.date >= expenseFilterDateFrom)) &&
        (!expenseFilterDateTo || (exp.date && exp.date <= expenseFilterDateTo)) &&
        (expenseFilterContent === 'all' || exp.content === expenseFilterContent) &&
        (expenseFilterUnit === 'all' || exp.unit === expenseFilterUnit) &&
        (expenseFilterSpender === 'all' || (exp.spenderName || '').trim() === expenseFilterSpender) &&
        (expenseFilterCreator === 'all' || ((exp as any).createdByName || (exp as any).creatorName || '').trim() === expenseFilterCreator) &&
        (expenseFilterStatus === 'all' || ((exp as any).status || 'Đã duyệt') === expenseFilterStatus);

      return matchSearch && matchColumn;
    });
  }, [currentProjExpenses, deferredSearchQuery, expenseFilterDateFrom, expenseFilterDateTo, expenseFilterContent, expenseFilterUnit, expenseFilterSpender, expenseFilterCreator, expenseFilterStatus]);

  const currentProjLabor = useMemo(() => {
    const validCodes = getValidProjectCodeSet(selectedProject || resolvedProjectCode || projectId || '');
    return laborPayrolls.filter(p => {
      const pCode = String(p.projectCode || (p as any).project_code || '').trim().toLowerCase();
      if (!pCode) return false;
      return validCodes.has(pCode);
    }).sort((a, b) => sttSortValue(a.stt) - sttSortValue(b.stt));
  }, [laborPayrolls, selectedProject, resolvedProjectCode, projectId, projects]);

  const laborDateOptions = useMemo(() => ['all', ...Array.from(new Set(currentProjLabor.map(p => p.date).filter(Boolean)))], [currentProjLabor]);
  const laborContentOptions = useMemo(() => ['all', ...Array.from(new Set(currentProjLabor.map(p => p.content).filter(Boolean)))], [currentProjLabor]);
  const laborUnitOptions = useMemo(() => ['all', ...Array.from(new Set(currentProjLabor.map(p => p.unit).filter(Boolean)))], [currentProjLabor]);



  const filteredProjLabor = useMemo(() => {
    return currentProjLabor.filter(lab => {
      const q = (deferredSearchQuery || '').trim().toLowerCase();
      const matchSearch = !q ||
        (lab.content || '').toLowerCase().includes(q) ||
        (lab.description || '').toLowerCase().includes(q) ||
        (lab.workerName || '').toLowerCase().includes(q);

      const matchColumn =
        (!laborFilterDateFrom || (lab.date && lab.date >= laborFilterDateFrom)) &&
        (!laborFilterDateTo || (lab.date && lab.date <= laborFilterDateTo)) &&
        (laborFilterContent === 'all' || lab.content === laborFilterContent) &&
        (laborFilterUnit === 'all' || lab.unit === laborFilterUnit);

      return matchSearch && matchColumn;
    });
  }, [currentProjLabor, deferredSearchQuery, laborFilterDateFrom, laborFilterDateTo, laborFilterContent, laborFilterUnit]);

  const expenseSpenderNames = useMemo(() => {
    const names = new Set<string>();
    names.add('DỰ ÁN');
    names.add('Công ty');
    expenses.forEach(exp => {
      if (exp.spenderName?.trim()) names.add(exp.spenderName.trim());
    });
    if (Array.isArray(engineers)) {
      engineers.forEach(eng => {
        if (eng.name?.trim()) names.add(eng.name.trim());
      });
    }
    return Array.from(names);
  }, [expenses, engineers]);

  const allProjCashFlowWithBalance = useMemo(() => {
    const e = currentProjExpenses.map(exp => ({ ...exp, isLabor: false as const }));
    const l = currentProjLabor.map(lab => ({ ...lab, isLabor: true as const }));

    const combined = [...e, ...l].sort((a, b) => {
      const dateA = parseDateValue(a.date);
      const dateB = parseDateValue(b.date);
      if (dateA !== dateB) return dateA - dateB; // Sắp xếp tăng dần để tính toán
      const createdA = new Date((a as any).createdAt || 0).getTime();
      const createdB = new Date((b as any).createdAt || 0).getTime();
      if (createdA !== createdB) return createdA - createdB;
      return sttSortValue(a.stt) - sttSortValue(b.stt);
    });

    let currentBalance = 0;
    return combined.map(record => {
      if (!record.isLabor) {
        currentBalance = currentBalance + Number((record as any).incomeAmount || 0) - Number(record.totalAmount || 0);
      } else {
        currentBalance = currentBalance - Number(record.totalAmount || 0);
      }
      return { ...record, autoBalance: currentBalance };
    });
  }, [currentProjExpenses, currentProjLabor]);

  const combinedCashFlow = useMemo(() => {
    const filteredExpenseIds = new Set(filteredProjExpenses.map(e => e.id));
    const filteredLaborIds = new Set(filteredProjLabor.map(l => l.id));
    return allProjCashFlowWithBalance
      .filter(record => (record.isLabor ? filteredLaborIds.has(record.id) : filteredExpenseIds.has(record.id)))
      .reverse(); // Đảo ngược để hiển thị mới nhất lên đầu
  }, [allProjCashFlowWithBalance, filteredProjExpenses, filteredProjLabor]);

  const effectiveExpensePageSize = expensePageSize || tablePageSize || 25;
  const expenseTotalPages = Math.max(1, Math.ceil(combinedCashFlow.length / effectiveExpensePageSize));
  const paginatedCashFlow = useMemo(() => {
    if (tablePaginationMode === 'infinite') {
      return combinedCashFlow.slice(0, expenseVisibleLimit);
    }
    const start = (expensePage - 1) * effectiveExpensePageSize;
    return combinedCashFlow.slice(start, start + effectiveExpensePageSize);
  }, [combinedCashFlow, expensePage, effectiveExpensePageSize, tablePaginationMode, expenseVisibleLimit]);

  useEffect(() => {
    setExpensePage(1);
    setExpenseVisibleLimit(tablePageSize || 25);
  }, [selectedProject, expenseFilterSpender, expenseFilterContent, expenseFilterUnit, expenseFilterDateFrom, expenseFilterDateTo, searchQuery, expensePageSize, tablePageSize]);

  useEffect(() => {
    if (expensePage > expenseTotalPages) setExpensePage(expenseTotalPages);
  }, [expensePage, expenseTotalPages]);

  useEffect(() => {
    if (tablePaginationMode !== 'infinite' || activeTab !== 'EXPENSE') return;
    const handleScroll = () => {
      const scrollY = window.scrollY;
      const windowHeight = window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;
      if (docHeight - (scrollY + windowHeight) < 400) {
        setExpenseVisibleLimit(prev => (prev < combinedCashFlow.length ? Math.min(combinedCashFlow.length, prev + (tablePageSize || 25)) : prev));
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [tablePaginationMode, activeTab, combinedCashFlow.length, tablePageSize]);

  const expenseContentTypes = useMemo(() => {
    const contents = new Set<string>();
    expenses.forEach(exp => {
      if (exp.content?.trim()) contents.add(exp.content.trim());
    });
    ['Vật tư/ thiết bị', 'Tạm ứng', 'Tiền xe', 'Tiền ăn', 'Tiền xăng', 'Mời thợ/vận hành ăn uống', 'Khác'].forEach(t => contents.add(t));
    return Array.from(contents);
  }, [expenses]);

  // ----------------------------------------------------
  // COMPUTED METRICS
  // ----------------------------------------------------
  const projectMetrics = useMemo(() => {
    const materialRows = currentProjMaterialPlans.filter((p) => !isSectionMarker(p.stt, p.notes));
    const purchasingRows = currentProjPurchasing.filter((p) => !isSectionMarker(p.stt, p.notes));
    const normalizeStatusText = (value?: string) => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\u0111/g, 'd').replace(/đ/g, 'd');
    const calcPurchasingTotal = (p: ProjectPurchasing) => {
      const vatAmount = Number(p.vatAmount || 0) || (Number(p.volumeOrder || 0) * Number(p.unitPrice || 0) * Number(p.vatRate || 0)) / 100;
      return Number(p.totalAmount || 0) || (Number(p.volumeOrder || 0) * Number(p.unitPrice || 0)) + vatAmount;
    };
    const totalPurchasing = purchasingRows.reduce((sum, p) => sum + calcPurchasingTotal(p), 0);
    const paidPurchasing = purchasingRows.reduce((sum, p) => sum + Number(p.prepayAmount || 0), 0);
    const orderedCount = materialRows.filter((p) => normalizeStatusText(p.orderedStatus).includes('da co hang') || normalizeStatusText(p.orderedStatus).includes('da nhan')).length;
    // Loại trừ dòng "Chuyển quỹ đến..." khỏi tổng chi thực tế (không phải chi tiêu, chỉ chuyển nội bộ)
    const isExpTransferOut = (e: { content?: string }) =>
      String(e.content || '').trim().toLowerCase().startsWith('chuyển quỹ đến') ||
      String(e.content || '').trim().toLowerCase().startsWith('chuyen quy den');
    const totalExp = currentProjExpenses.filter(e => !isExpTransferOut(e)).reduce((sum, e) => sum + Number(e.totalAmount || 0), 0);
    const totalLab = currentProjLabor.reduce((sum, l) => sum + Number(l.totalAmount || 0), 0);
    const totalSpent = totalExp + totalLab;
    const fund = currentProjExpenses.reduce((sum, e) => sum + Number(e.incomeAmount || 0), 0);
    const latestCashFlow = allProjCashFlowWithBalance[allProjCashFlowWithBalance.length - 1];
    const balance = latestCashFlow
      ? Number(latestCashFlow.autoBalance ?? 0)
      : fund - totalSpent;
    const missingCo = materialRows.filter(p => !p.docCo).length;
    const missingCq = materialRows.filter(p => !p.docCq).length;
    const missingFireInspection = materialRows.filter(p => !p.docFireInspection).length;
    const progressValues = materialRows.map((p) => {
      const orderStatus = normalizeStatusText(p.orderedStatus);
      let progress = 0;
      if (orderStatus.includes('da dat')) progress = Math.max(progress, 50);
      if (orderStatus.includes('dang giao')) progress = Math.max(progress, 70);
      if (orderStatus.includes('da co hang') || orderStatus.includes('da nhan')) progress = Math.max(progress, 80);
      if (p.docCo || p.docCq || p.docFireInspection) progress += 10;
      if (p.dispatchToSite) progress += 10;
      return Math.min(progress, 100);
    });
    const progressPercent = progressValues.length > 0 ? Math.round(progressValues.reduce((sum, value) => sum + value, 0) / progressValues.length) : 0;

    return {
      totalPurchasing,
      paidPurchasing,
      totalSpent,
      totalExp,
      totalLab,
      fund,
      balance,
      missingCo,
      missingCq,
      missingFireInspection,
      orderedCount,
      progressPercent,
      totalProjectCost: totalPurchasing + totalExp + totalLab,
    };
  }, [selectedProject, currentProjMaterialPlans, currentProjPurchasing, currentProjExpenses, currentProjLabor, allProjCashFlowWithBalance]);

  // Chart Data
  const chartData = useMemo(() => {
    return [
      { name: 'Mua sắm VTTB', value: projectMetrics.totalPurchasing },
      { name: 'Chi phí thi công', value: projectMetrics.totalExp },
      { name: 'Chi lương công nhật', value: projectMetrics.totalLab },
    ];
  }, [projectMetrics]);

  const COLORS = ['#0284c7', '#e11d48', '#f59e0b'];

  const handleExpenseTransferFund = async ({ fromProjectCode, fromSpender, toProjectCode, toSpender, amount, date, notes, fromNotes, toNotes }: any) => {
    try {
      const sourceProjectCode = fromProjectCode || selectedProject;
      const toProjObj = projects.find(p => p.code === toProjectCode);
      const toProjName = toProjObj ? toProjObj.name : toProjectCode;
      const fromProjObj = projects.find(p => p.code === sourceProjectCode);
      const fromProjName = fromProjObj ? fromProjObj.name : sourceProjectCode;

      // 1. Dòng Xuất/Chi giảm quỹ tại Dự án nguồn
      const createdSource = await addExpense({
        projectCode: sourceProjectCode,
        spenderName: fromSpender || 'DỰ ÁN',
        content: `Chuyển quỹ đến ${toProjName}`,
        description: fromNotes || `Chuyển quỹ cho ${toSpender} (${toProjName})${notes ? ` - ${notes}` : ''}`,
        date: date || new Date().toISOString().split('T')[0],
        quantity: 1,
        unit: '',
        unitPrice: amount,
        taxAmount: 0,
        totalAmount: amount,
        incomeAmount: 0,
        balanceFund: 0,
        notes: fromNotes || `Chuyển quỹ đến ${toProjectCode}: ${user?.name || user?.username || ''}`
      } as any);

      // 2. Dòng Nạp/Thu tăng quỹ tại Dự án đích (rollback dòng nguồn nếu dòng đích lỗi)
      try {
        await addExpense({
          projectCode: toProjectCode,
          spenderName: toSpender || fromSpender || 'DỰ ÁN',
          content: toSpender === 'DỰ ÁN' ? 'Quỹ Công Trình' : 'Cấp quỹ',
          description: toNotes || `Nhận chuyển quỹ từ ${fromProjName} (${fromSpender})${notes ? ` - ${notes}` : ''}`,
          date: date || new Date().toISOString().split('T')[0],
          quantity: 0,
          unit: '',
          unitPrice: 0,
          taxAmount: 0,
          totalAmount: 0,
          incomeAmount: amount,
          balanceFund: amount,
          notes: toNotes || `Nhận từ ${sourceProjectCode}: ${user?.name || user?.username || ''}`
        } as any);
      } catch (destErr) {
        if (createdSource && (createdSource as any).id) {
          try {
            await deleteExpense((createdSource as any).id);
          } catch {}
        }
        throw destErr;
      }

      logActivity('Chuyển quỹ', `${fromProjName} -> ${toProjName}: ${amount.toLocaleString('vi-VN')} đ`);
      triggerToast(`Đã chuyển quỹ ${amount.toLocaleString('vi-VN')} đ sang dự án ${toProjName} thành công!`, 'success');
    } catch (error: any) {
      triggerToast(error.message || 'Lỗi khi thực hiện chuyển quỹ!', 'warning');
      throw error;
    }
  };

  const handleExpenseAllocateFund = (name: string, amount?: number, date?: string) => {
    if (name === 'KHÁC') return;

    const targetName = name === '__PROJECT__' ? 'DỰ ÁN' : (name || 'DỰ ÁN');
    const personExpenses = currentProjExpenses.filter(e => e.spenderName === targetName);
    const currentTotalFund = personExpenses.reduce((acc, curr) => acc + (curr.incomeAmount || 0), 0);

    // Mở Modal giao diện chuẩn React và điền sẵn số tiền đề xuất (nếu có bấm từ nút Bù quỹ)
    setAllocateModal({
      isOpen: true,
      name: targetName,
      currentFund: currentTotalFund,
      amountInput: amount && amount > 0 ? Math.round(amount).toLocaleString('vi-VN') : '',
      notesInput: amount && amount > 0 ? `Cấp bù số tiền âm cho ${targetName}` : `Cấp nạp quỹ cho ${targetName}`
    });
  };

  // ----------------------------------------------------
  // EXPORT TO EXCEL
  // ----------------------------------------------------
  const handleExportExcel = async () => {
    let data: any[] = [];
    let sheetName = '';

    if ((activeTab === 'TECH' || activeTab === 'DOCS' || activeTab === 'FINANCE')) {
      data = currentProjMaterialPlans.map(p => {
        const norm = (s?: string) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
        const pRecord = currentProjPurchasing.find(
          x => x.materialPlanId === p.id || (norm(x.stt) === norm(p.stt) && norm(x.content) === norm(p.jobContent))
        );
        return {
          "STT": p.stt,
          "Nội dung công việc": p.jobContent,
          "ĐVT": p.unit,
          "Khối lượng HĐ": p.contractVolume,
          "Mã hiệu": p.techSpecModel || "",
          "Xuất xứ": p.techSpecOrigin || "",
          "Tình trạng": p.progressStatus || "",
          "KL Đặt hàng": p.orderedVolume || 0,
          "TT Đặt hàng": p.orderedStatus || "",
          "Ngày có hàng (dự kiến)": p.expectedDate || "",
          "Vướng mắc/Tồn đọng - Nội dung": p.issueContent || "",
          "Vướng mắc/Tồn đọng - TT xử lý": p.issueStatus || "",
          "Chứng từ CO": p.docCo ? "Có" : "Chưa có",
          "Chứng từ CQ": p.docCq ? "Có" : "Chưa có",
          "Kiểm định PCCC": p.docFireInspection ? "Có" : "Chưa có",
          "Đã gửi tới CT": p.dispatchToSite ? "Có" : "Chưa gửi",
          "Ngày luân chuyển": p.dispatchDate || "",
          "KL Đặt hàng mua": pRecord?.volumeOrder || 0,
          "Đơn giá bán": pRecord?.unitPrice || 0,
          "VAT %": pRecord?.vatRate || 0,
          "Tiền VAT": pRecord?.vatAmount || 0,
          "Thành tiền bán": pRecord?.totalAmount || 0,
          "Trạng thái ĐH mua": pRecord?.orderStatus || "",
          "Tình trạng hợp đồng": pRecord?.contractStatus || "",
          "% tạm ứng": pRecord ? Math.round(pRecord.prepayPercent * 100) : 0,
          "Đã tạm ứng / Thanh toán": pRecord?.prepayAmount || 0,
          "Còn phải trả NCC": pRecord ? ((pRecord.totalAmount || 0) - (pRecord.prepayAmount || 0)) : 0,
          "Hạn thanh toán": pRecord?.paymentDate || "",
          "Hóa đơn VAT": pRecord?.invoiceStatus || "",
          "Ghi chú": cleanNotes(p.notes) || ""
        };
      });
      sheetName = "VatTuVaMuaHang";
    } else if (activeTab === 'EXPENSE') {
      const sortedExpenses = [...currentProjExpenses].sort((a, b) => {
        const timeA = a.date ? new Date(a.date).getTime() : 0;
        const timeB = b.date ? new Date(b.date).getTime() : 0;
        return timeB - timeA;
      });
      data = sortedExpenses.map((e, index) => ({
        'STT': e.stt || (index + 1),
        'Ngày': e.date || '',
        'Người chi': e.spenderName || '',
        'Nội dung': e.content || '',
        'Diễn giải': e.description || '',
        'ĐVT': e.unit || '',
        'Số lượng': e.quantity || 0,
        'Đơn giá (đ)': e.unitPrice || 0,
        'Thuế VAT (%)': e.taxAmount || 0,
        'Thành tiền (đ)': e.totalAmount || 0,
        'Thực thu (đ)': e.incomeAmount || 0,
        'Tồn quỹ': e.autoBalance ?? e.balanceFund ?? 0,
        'Ghi chú': cleanNotes(e.notes) || '',
        'Hóa đơn': e.invoiceUrl || ''
      }));
      sheetName = 'ChiPhiCongTrinh';
    } else if (activeTab === 'LABOR') {
      data = currentProjLabor.map(l => ({
        'STT': l.stt,
        'Ngày': l.date,
        'Nội dung': l.content,
        'Diễn giải': l.description,
        'ĐVT': l.unit,
        'Số lượng': l.quantity,
        'Đơn giá': l.unitPrice,
        'Thành tiền': l.totalAmount,
        'Số tài khoản': l.bankAccount,
        'Tên thụ hưởng': l.bankInfo || '',
        'CCCD Mặt trước': l.idCardFrontUrl || '',
        'CCCD Mặt sau': l.idCardBackUrl || '',
        'Tình trạng': l.paymentStatus,
        'Ghi chú': cleanNotes(l.notes) || ''
      }));
      sheetName = 'LuongCongNhat';
    } else if (activeTab === 'DOCUMENTS') {
      data = currentProjMaterialPlans.filter(p => !isSectionMarker(p.stt, p.notes)).map(p => ({
        'TT': p.stt,
        'Danh mục hàng hóa': p.jobContent,
        'ĐV': p.unit,
        'SL': p.contractVolume,
        'Model/xuất xứ': [p.techSpecModel, p.techSpecOrigin].filter(Boolean).join(' / '),
        'Chứng từ': ['CO: ' + (p.docCo ? 'Có' : 'Chưa có'), 'CQ: ' + (p.docCq ? 'Có' : 'Chưa có'), 'Tem KĐ: ' + (p.docStamp ? 'Có' : 'Chưa có'), 'Kiểm định PCCC: ' + (p.docFireInspection ? 'Có' : 'Chưa có')].join('; '),
        'Ghi chú': cleanNotes(p.notes) || ''
      }));
      sheetName = 'TheoDoiChungTu';
    } else {
      return; // No export for Overview
    }

    if (data.length === 0) {
      triggerToast('Không có dữ liệu để xuất Excel!', 'warning');
      return;
    }

    const projName = projects.find(p => p.code === selectedProject)?.name || selectedProject;
    await exportToStyledExcel({
      fileName: `${selectedProject}_${sheetName}_${new Date().toISOString().split('T')[0]}.xlsx`,
      sheetName,
      title: `BÁO CÁO CHI PHÍ DỰ ÁN - ${projName.toUpperCase()}`,
      data,
    });
  };

  // Form states for creating items
  const [newPlanData, setNewPlanData] = useState<Partial<ProjectMaterialPlan> & { isContractor?: boolean }>({
    stt: '', jobContent: '', unit: '', contractVolume: 1, techSpecModel: '', techSpecOrigin: '', progressStatus: 'Chưa thi công', orderedVolume: 0, orderedStatus: 'Chưa đặt hàng', expectedDate: '', issueContent: '', docCo: false, docCq: false, docFireInspection: false, dispatchToSite: false, notes: '', isContractor: true
  });
  const [newPurchasingData, setNewPurchasingData] = useState<Partial<ProjectPurchasing>>({
    stt: '', content: '', unit: '', volumeContract: 1, volumeOrder: 0, unitPrice: 0, vatRate: 10, prepayPercent: 0, orderStatus: 'Chưa đặt hàng', contractStatus: 'Chưa ký', paymentDate: '', invoiceStatus: 'Chưa xuất', notes: ''
  });
  const [newExpenseData, setNewExpenseData] = useState<Partial<ProjectExpense>>({
    stt: '', date: new Date().toISOString().split('T')[0], content: 'Vật tư/ thiết bị', description: '', unit: '', quantity: 1, unitPrice: 0, notes: '', invoiceUrl: ''
  });
  const [newLaborData, setNewLaborData] = useState<Partial<LaborPayroll>>({
    stt: '', date: new Date().toISOString().split('T')[0], content: 'TT tiền công', description: 'Lương thợ điện', unit: '', quantity: 1, unitPrice: 500000, bankAccount: '', bankInfo: '', idCardFrontUrl: '', idCardBackUrl: '', paymentStatus: 'Chưa thanh toán', notes: ''
  });
  const [historyExpense, setHistoryExpense] = useState<any | null>(null);

  return (
    <PullToRefresh onRefresh={fetchAccounting} className="flex flex-col flex-1 overflow-y-auto pb-16 md:pb-0">
      {debugText && (
        <div className="bg-red-50 border-b-2 border-red-500 p-4 text-xs font-sans tabular-nums text-red-950 whitespace-pre-wrap select-all z-[9999] relative">
          <div className="font-bold text-sm mb-2">DEBUG IMPORT REPORT (VUI LÒNG CHỤP HÌNH GỬI TÔI):</div>
          {debugText}
        </div>
      )}
      {/* Hidden file input for Excel import */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleImportExcel}
        accept=".xlsx,.xls,.csv,.pdf,.doc,.docx"
        className="hidden"
      />

      {/* HEADER SECTION */}
      {!projectId && (
        <section className="sticky top-0 z-10 border-b border-slate-200 bg-white shadow-sm pl-3 pr-16 md:pr-20 py-2 md:py-0 md:h-12 flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
          <div className="flex items-center gap-4">
            <h1 className="text-lg font-black text-slate-900 border-l-4 border-primary pl-2 uppercase font-['Inter']">MUA HÀNG & CHI PHÍ</h1>
          </div>

          {/* Project Selector & Actions */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Dự án:</span>
              <CustomSelect
                variant="toolbar"
                value={selectedProject}
                onChange={(e) => setSelectedProject(e.target.value)}
                className="max-w-[240px]"
              >
                {projectOptions.length === 0 ? (
                  <option value="">-- Chưa có dự án --</option>
                ) : (
                  projectOptions.map(code => {
                    const proj = projects.find(p => p.code === code);
                    return <option key={code} value={code}>{proj?.name || code}</option>;
                  })
                )}
              </CustomSelect>
            </div>
          </div>
        </section>
      )}

      {isOpsErp && (
        <div className="hidden md:flex ui-tab-bar px-3 border border-[#D4D4D8] rounded-md mb-2 shrink-0">
          {([
            { key: 'OVERVIEW', label: 'Tổng quan chi phí', icon: 'analytics' },
            { key: 'TECH', label: 'Đặt hàng', icon: 'shopping_cart' },
            { key: 'DOCS', label: 'Chứng từ', icon: 'description' },
            { key: 'FINANCE', label: 'Thanh toán', icon: 'payments' },
            { key: 'EXPENSE', label: 'Chi phí', icon: 'account_balance_wallet' },
            { key: 'PROFIT', label: 'Hiệu quả tài chính', icon: 'trending_up' },
          ] as const)
            .filter((t) => isModuleEnabledFromConfig(navigationConfig, 'finance', t.key))
            .map((t) => {
            const isTabActive =
              activeTab === t.key ||
              (t.key === 'PROFIT' && activeTab === 'FINANCIAL_PERFORMANCE');
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setActiveTab(t.key);
                  setSearchParams((prev) => {
                    const next = new URLSearchParams(prev);
                    next.set('tab', t.key);
                    return next;
                  });
                }}
                className={`ui-tab-btn ${
                  isTabActive
                    ? 'border-[#932616] text-[#932616] font-bold'
                    : 'border-transparent text-[#52525B] hover:text-[#18181B]'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]">{t.icon}</span>
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* TAB CONTENTS */}
      <div className="bg-white border-b border-slate-200 shadow-2xs overflow-hidden flex-1 flex flex-col">

        {/* OVERVIEW TAB */}
        {activeTab === 'OVERVIEW' && (
          <ProjectCostOverviewTab
            selectedProjectCode={selectedProject}
            onNavigateTab={(tabKey) => {
              setActiveTab(tabKey);
              setSearchParams(prev => {
                const next = new URLSearchParams(prev);
                next.set('tab', tabKey);
                return next;
              });
            }}
          />
        )}
        {/* FINANCIAL PERFORMANCE & PROFITABILITY TAB */}
        {(activeTab === 'PROFIT' || activeTab === 'FINANCIAL_PERFORMANCE') && (
          <FinancialPerformanceTab selectedProjectCode={selectedProject} />
        )}

        {/* MATERIAL PLAN TAB */}
        {(activeTab === 'TECH' || activeTab === 'DOCS' || activeTab === 'FINANCE') && (
          <MaterialAndPurchasingTab
            activeSubTab={activeTab}
            selectedProject={selectedProject}
            onAddMaterial={addMaterialPlan}
            data={currentProjMaterialPlans}
            purchasingData={currentProjPurchasing}
            onUpdateMaterial={handleUpdateMaterialPlanSync}
            onUpdatePurchasing={handleUpdatePurchasingPlanSync}
            onEditMaterial={(plan) => setEditingPlan(plan ? { ...plan, notes: cleanNotes(plan.notes) } : null)}
            onEditPurchasing={setEditingPurchasing}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            userRole={user?.role}
            onExportExcel={handleExportExcel}
          />
        )}

        {/* DOCUMENTS TAB */}



        {/* EXPENSE & PAYMENT REQUEST TAB (Gộp vào 1 tab Chi phí) */}
        {(activeTab === 'EXPENSE' || activeTab === 'PAYMENT_REQUEST' || activeTab === 'FUND_REQUEST') && (
          <div className="h-full overflow-y-auto overflow-x-hidden custom-scrollbar bg-white flex flex-col pb-16 md:pb-0" id="expense-unified-view">
            {/* NỘI DUNG 1: YÊU CẦU THANH TOÁN / XUẤT QUỸ */}
            {activeTab === 'FUND_REQUEST' ? (
              <div className="bg-white border-b border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <div className="text-xs font-bold text-[#002060] flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[16px]">account_balance_wallet</span>
                      <span>Danh sách Phiếu yêu cầu xuất quỹ</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFundRequestOpen(true)}
                      className="px-2.5 py-1 rounded bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[14px]">add</span>
                      <span>Tạo yêu cầu cấp quỹ</span>
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-2 w-10 text-center">STT</th>
                          <th className="px-3 py-2 w-28">Mã phiếu</th>
                          <th className="px-3 py-2 w-24 text-center">Ngày lập</th>
                          <th className="px-3 py-2 w-32 text-right">Số tiền</th>
                          <th className="px-3 py-2 w-24">Loại quỹ</th>
                          <th className="px-3 py-2">Mục đích sử dụng</th>
                          <th className="px-3 py-2 w-32">Người gửi</th>
                          <th className="px-3 py-2 w-36">KT / Duyệt</th>
                          <th className="px-3 py-2 w-32 text-center">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(() => {
                          const validCodes = getValidProjectCodeSet(selectedProject || resolvedProjectCode || projectId || '');
                          const projFunds = (fundRequests || []).filter((fr: any) =>
                            validCodes.has(String(fr.projectCode || '').trim().toLowerCase())
                          );
                          if (projFunds.length === 0) {
                            return (
                              <tr>
                                <td colSpan={9} className="p-8 text-center text-slate-500 italic">
                                  Chưa có phiếu yêu cầu xuất quỹ nào cho dự án này.
                                </td>
                              </tr>
                            );
                          }
                          return projFunds.map((fr: any, idx: number) => {
                            const st = String(fr.status || '');
                            const stLabel =
                              st === 'PENDING_CHECK'
                                ? 'Chờ kiểm tra'
                                : st === 'CHECKED_WAITING_APPROVAL'
                                ? 'Chờ duyệt'
                                : st === 'APPROVED_WAITING_TRANSFER'
                                ? 'Chờ chuyển khoản'
                                : st === 'COMPLETED'
                                ? 'Đã hoàn tất'
                                : st === 'REJECTED'
                                ? 'Từ chối'
                                : st || '-';
                            const stBadge =
                              st === 'COMPLETED'
                                ? 'bg-white text-emerald-700 border-emerald-300'
                                : st === 'REJECTED'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-slate-50 text-slate-800 border-slate-200';
                            return (
                              <tr key={fr.id || idx} className="hover:bg-slate-50/70">
                                <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                                <td className="px-3 py-2 font-sans tabular-nums font-bold text-[#002060]">{fr.code || '-'}</td>
                                <td className="px-3 py-2 text-center text-slate-600">
                                  {fr.createdAt ? new Date(fr.createdAt).toLocaleDateString('vi-VN') : '-'}
                                </td>
                                <td className="px-3 py-2 text-right font-bold text-slate-800">
                                  {Number(fr.amount || 0).toLocaleString('vi-VN')} đ
                                </td>
                                <td className="px-3 py-2 text-slate-700">{fr.type || 'Tạm ứng'}</td>
                                <td className="px-3 py-2 text-slate-800">{fr.purpose || fr.reason || '-'}</td>
                                <td className="px-3 py-2 text-slate-700">{fr.creatorName || '-'}</td>
                                <td className="px-3 py-2 text-[11px] text-slate-600">
                                  KT: {fr.checkerName || '-'} • Duyệt: {fr.reviewerName || '-'}
                                </td>
                                <td className="px-3 py-2 text-center">
                                  <span className={`inline-block px-2 py-0.5 rounded border text-[11px] font-bold ${stBadge}`}>
                                    {stLabel}
                                  </span>
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>
            ) : activeTab === 'PAYMENT_REQUEST' ? (
              <DirectFundTransferTab
                user={user}
                projects={projects}
                engineers={engineers}
                selectedProjectCode={selectedProject}
                onBackToExpense={() => {
                  setActiveTab('EXPENSE');
                  setSearchParams(prev => {
                    const next = new URLSearchParams(prev);
                    next.set('tab', 'EXPENSE');
                    return next;
                  });
                }}
              />
            ) : false ? (
              <PaymentRequestTab
                user={user}
                projects={projects}
                engineers={engineers}
                selectedProjectCode={selectedProject}
                onSelectProjectCode={(code) => setSelectedProject(code)}
                onOpenFundRequestModal={() => setFundRequestOpen(true)}
                autoOpenCreateModal={searchParams.get('create') === 'true'}
                onCloseCreateModal={() => {
                  setSearchParams(prev => {
                    const next = new URLSearchParams(prev);
                    next.delete('create');
                    return next;
                  });
                }}
                onCreateExpenseFromPayment={(payment) => {
                  setNewExpenseData({
                    stt: '',
                    date: payment.paidAt?.slice(0, 10) || new Date().toISOString().split('T')[0],
                    content: payment.content || 'Chi phí thanh toán NCC',
                    description: `Thanh toán ${payment.code} cho ${payment.recipientName}`,
                    unit: 'Gói',
                    quantity: 1,
                    unitPrice: payment.totalAmount,
                    notes: `[YCTT:${payment.code}] Ghi nhận từ yêu cầu thanh toán đã chi`,
                    invoiceUrl: payment.paymentDocUrl || ''
                  });
                  setIsNewExpenseOpen(true);
                  setActiveTab('EXPENSE');
                }}
              />
            ) : (
              <>
            {/* 1. BỘ LỌC & CÔNG CỤ (PORTAL LÊN HEADER) */}
            {(() => {
              const filterToolbar = (
                <StandardFilterToolbar
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  selectFilters={[
                    {
                      id: 'spender',
                      label: 'Người PT/Chi',
                      value: expenseFilterSpender,
                      onChange: setExpenseFilterSpender,
                      options: [
                        { value: 'all', label: '-- Tất cả người chi --' },
                        ...expenseSpenderNames.map((name) => ({ value: name, label: name })),
                      ],
                    },
                    {
                      id: 'creator',
                      label: 'Người lập',
                      value: expenseFilterCreator,
                      onChange: setExpenseFilterCreator,
                      options: [
                        { value: 'all', label: 'Tất cả' },
                        ...Array.from(new Set(currentProjExpenses.map((e: any) => (e.createdByName || e.creatorName || '').trim()).filter(Boolean))).map((name) => ({ value: name as string, label: name as string })),
                      ],
                    },
                    {
                      id: 'unit',
                      label: 'ĐVT',
                      value: expenseFilterUnit,
                      onChange: setExpenseFilterUnit,
                      options: [
                        { value: 'all', label: 'Tất cả' },
                        ...Array.from(new Set(currentProjExpenses.map((e) => (e.unit || '').trim()).filter(Boolean))).map((u) => ({ value: u, label: u })),
                      ],
                    },
                    {
                      id: 'status',
                      label: 'Tình trạng',
                      value: expenseFilterStatus,
                      onChange: setExpenseFilterStatus,
                      options: [
                        { value: 'all', label: 'Tất cả' },
                        ...Array.from(new Set(currentProjExpenses.map((e: any) => e.status || 'Đã duyệt'))).map((st) => ({ value: st as string, label: st as string })),
                      ],
                    },
                  ]}
                  dateRange={{
                    label: 'Ngày chi',
                    fromDate: expenseFilterDateFrom,
                    toDate: expenseFilterDateTo,
                    onFromChange: setExpenseFilterDateFrom,
                    onToChange: setExpenseFilterDateTo,
                  }}
                  onResetFilters={() => {
                    setSearchQuery('');
                    setExpenseFilterDateFrom('');
                    setExpenseFilterDateTo('');
                    setExpenseFilterSpender('all');
                    setExpenseFilterCreator('all');
                    setExpenseFilterUnit('all');
                    setExpenseFilterStatus('all');
                  }}
                />
              );
              const expenseActions = (
                <div className="hidden md:flex items-center gap-1.5 shrink-0">
                  {filterToolbar}
                  {/* Menu Xuất file */}
                  <ImportExportDropdown
                        onExportExcel={handleExportExcel}
                        onExportCsv={handleExportExcel}
                        onExportPdf={() => printCurrentView()}
                        onExportWord={handleExportExcel}
                        buttonClassName="!h-8 !px-2 sm:!px-2.5"
                      />

                <div className="relative shrink-0 no-drag-region electron-no-drag" ref={expenseActionMenuRef}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowExpenseActionMenu(v => !v);
                    }}
                    className="ui-btn-toolbar bg-primary text-white rounded-md font-bold hover:bg-primary-dark active:scale-95 transition-all shadow-xs cursor-pointer no-drag-region electron-no-drag"
                    title="Thêm chi phí hoặc yêu cầu cấp quỹ"
                  >
                    <span className="inline">Chức năng</span>
                    <span className="material-symbols-outlined text-[14px]">expand_more</span>
                  </button>
                  {showExpenseActionMenu && (
                    <div
                      onMouseDown={(e) => e.stopPropagation()}
                      className="absolute right-0 top-full mt-1.5 z-[99999] w-52 rounded-none border border-slate-200 bg-white p-1.5 shadow-2xl animate-in fade-in zoom-in duration-100 no-drag-region electron-no-drag"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowExpenseActionMenu(false);
                          setIsNewExpenseOpen(true);
                        }}
                        className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-primary cursor-pointer transition-colors"
                      >
                        <span className="material-symbols-outlined text-[18px] text-primary">receipt_long</span>
                        <span>Thêm phiếu chi</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowExpenseActionMenu(false);
                          setFundRequestOpen(true);
                        }}
                        className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-blue-700 hover:bg-blue-50 cursor-pointer transition-colors border-t border-slate-100 mt-1 pt-1.5"
                      >
                        <span className="material-symbols-outlined text-[18px] text-blue-600">account_balance_wallet</span>
                        <span>Tạo yêu cầu cấp quỹ</span>
                      </button>
                      {(() => {
                        const levels = useRoleLevelStore.getState().levels || [];
                        const minLvl = levels.length > 0 ? Math.min(...levels.map((l: any) => Number(l.level || 99))) : 1;
                        const matchedLevel = levels.find((l: any) => l.id === (user as any)?.roleLevelId || l.name === user?.role || l.name === (user as any)?.title);
                        const userLvl = Number((user as any)?.roleLevel ?? (user as any)?.level ?? matchedLevel?.level ?? 99);
                        const isHighest = isHighestLevelPerson(user) || isCompanyAdmin(user) || isDirector(user) || (minLvl < 99 && userLvl <= minLvl);
                        if (!isHighest) return null;
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowExpenseActionMenu(false);
                              setActiveTab('PAYMENT_REQUEST');
                              setSearchParams(prev => {
                                const next = new URLSearchParams(prev);
                                next.set('tab', 'PAYMENT_REQUEST');
                                return next;
                              });
                              window.setTimeout(() => {
                                window.dispatchEvent(new CustomEvent('titsmart-open-direct-fund'));
                              }, 60);
                            }}
                            className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-[#002060] hover:bg-blue-50 cursor-pointer transition-colors border-t border-slate-100 mt-1 pt-1.5"
                          >
                            <span className="material-symbols-outlined text-[18px] text-[#002060]">account_balance_wallet</span>
                            <span>Cấp quỹ trực tiếp</span>
                          </button>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>
            );
            const headerEl = typeof document !== 'undefined' ? document.getElementById('project-header-actions') : null;
            const isExpenseActive = activeTab === 'EXPENSE' && typeof window !== 'undefined' && (window.location.pathname.includes('/cost-plan') || window.location.hash.includes('/cost-plan'));
            if (headerEl && isExpenseActive) {
              return createPortal(expenseActions, headerEl);
            }
            return (
              <div className="flex border-b border-slate-200 bg-slate-50 px-2 sm:px-3 md:px-5 py-2 gap-2 md:gap-3 sticky top-0 z-30 items-center justify-end text-xs text-slate-600 shadow-xs">
                {expenseActions}
              </div>
            );
          })()}

          {/* MOBILE EXPENSE VIEW (Master Spec Redesign) */}
          <div className="md:hidden flex-1 overflow-hidden flex flex-col bg-slate-50">
            {/* Single 1-Line Mobile Expense Toolbar Edge-to-Edge */}
            <div className="bg-white border-b border-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
              <div className="relative flex-1 min-w-0">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">
                  search
                </span>
                <input
                  type="text"
                  placeholder="Tìm khoản chi, diễn giải..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-none pl-8 pr-2 h-8 text-[11px] font-medium focus:outline-none focus:border-primary focus:bg-white transition-all"
                />
              </div>

              {/* Filter Trigger Button */}
              <button
                type="button"
                onClick={() => setIsExpenseFilterSheetOpen(true)}
                className="h-8 px-2.5 rounded-none border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-all shadow-2xs relative"
                title="Bộ lọc chi phí"
              >
                <span className="material-symbols-outlined text-sm">tune</span>
                <span>Lọc</span>
                {(expenseFilterCategory !== 'all' || expenseFilterDateFrom || expenseFilterDateTo) && (
                  <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0 absolute top-1 right-1" />
                )}
              </button>

              {/* Add Button */}
              <div className="relative shrink-0" ref={expenseActionMenuRef}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowExpenseActionMenu(v => !v);
                  }}
                  className="h-8 px-2.5 bg-[#002060] text-white rounded-none text-xs font-bold flex items-center gap-1 shadow-2xs shrink-0 active:scale-95 transition-all cursor-pointer"
                >
                  <span className="material-symbols-outlined text-sm">add</span>
                  <span>Thêm</span>
                  <span className="material-symbols-outlined text-xs">expand_more</span>
                </button>
                {showExpenseActionMenu && (
                  <div
                    onMouseDown={(e) => e.stopPropagation()}
                    className="absolute right-0 top-full mt-1 z-[99999] w-52 rounded-none border border-slate-200 bg-white p-1.5 shadow-2xl animate-in fade-in zoom-in duration-100"
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowExpenseActionMenu(false);
                        setIsNewExpenseOpen(true);
                      }}
                      className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-primary cursor-pointer transition-colors"
                    >
                      <span className="material-symbols-outlined text-base text-primary">receipt_long</span>
                      <span>Thêm phiếu chi</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowExpenseActionMenu(false);
                        setFundRequestOpen(true);
                      }}
                      className="w-full flex items-center gap-2 rounded-none px-3 py-2 text-left text-xs font-bold text-blue-700 hover:bg-blue-50 cursor-pointer transition-colors border-t border-slate-100 mt-1 pt-1.5"
                    >
                      <span className="material-symbols-outlined text-base text-blue-600">account_balance_wallet</span>
                      <span>Tạo yêu cầu cấp quỹ</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto pb-24 custom-scrollbar">
              {/* DASHBOARD CHI PHÍ & TỒN QUỸ TRÊN MOBILE */}
              <div className="w-full border-b border-slate-200 bg-slate-50/50">
                <CostPlanSummaryTable
                  expenses={currentProjExpenses}
                  labors={currentProjLabor}
                  projects={projects}
                  currentProjectCode={selectedProject}
                  selectedSpender={expenseFilterSpender}
                  onSelectSpender={setExpenseFilterSpender}
                  onTransferFund={handleExpenseTransferFund}
                  onAllocateFund={handleExpenseAllocateFund}
                  fundRequests={fundRequests}
                  onOpenFundRequestModal={() => setFundRequestOpen(true)}
                  viewMode={expenseViewMode}
                  onViewModeChange={setExpenseViewMode}
                  onReviewFundRequest={(fr) => {
                    window.dispatchEvent(new CustomEvent('open-fund-request-review', { detail: { fundRequest: fr, engineers } }));
                  }}
                />
              </div>

              {expenseViewMode === 'grid' && (
              <div className="p-2 space-y-2.5">
              {paginatedCashFlow.length === 0 ? (
                <div className="py-12 text-center text-slate-500 bg-white rounded-none border border-slate-200 shadow-2xs">
                  <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
                    receipt_long
                  </span>
                  <span className="text-xs font-medium">Chưa có khoản chi nào trong khoảng thời gian này.</span>
                </div>
              ) : (
                paginatedCashFlow.map((record) => {
                  const exp = record as any;
                  const isLabor = record.isLabor;
                  const amount = isLabor ? Number((exp as any).net_pay || exp.totalNetPay || 0) : Number(exp.totalAmount || 0);
                  const incomeAmt = isLabor ? 0 : Number(exp.incomeAmount || 0);
                  const isIncomeRow = incomeAmt > 0 && Number(amount || 0) === 0;
                  const allowEdit = isLabor ? canManageExpensePerm : canEditExpenseRow(exp);
                  const allowDelete = isLabor ? canManageExpensePerm : canDeleteExpenseRow(exp);

                  return (
                    <div
                      key={(isLabor ? 'lab_' : 'exp_') + exp.id}
                      onClick={() => {
                        if (!allowEdit) return;
                        if (isLabor) setEditingLabor({ ...exp, date: exp.date || new Date().toISOString().split('T')[0] });
                        else setEditingExpense(exp);
                      }}
                      className={`bg-white border border-slate-200 rounded-none p-3 shadow-2xs space-y-2 transition-all relative ${
                        allowEdit ? 'active:scale-98 cursor-pointer' : ''
                      }`}
                    >
                      {/* Row 1: Tên mục chi & Icon */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <span className="material-symbols-outlined text-lg text-primary shrink-0">receipt</span>
                          <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                            {exp.content || exp.description || (isLabor ? 'Chi phí nhân công' : 'Khoản chi')}
                          </h4>
                        </div>
                        <span className={`text-xs font-black font-sans tabular-nums shrink-0 ${isIncomeRow ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {isIncomeRow ? `+${formatCurrency(incomeAmt)}` : `-${formatCurrency(amount)}`}
                        </span>
                      </div>

                      {/* Row 2: Ngày chi & Người chi */}
                      <div className="flex items-center justify-between text-[11px] text-slate-600 bg-slate-50 p-1.5 rounded-none border border-slate-100 font-sans tabular-nums">
                        <span>📅 {exp.date ? exp.date.substring(0, 10).split('-').reverse().join('/') : '—'}</span>
                        <span className="truncate max-w-[140px]">👤 {exp.spenderName || exp.createdByName || '—'}</span>
                      </div>

                      {/* Row 3: Diễn giải / Ghi chú */}
                      {exp.description && (
                        <div className="text-[11px] text-slate-500 line-clamp-1 italic">
                          Ghi chú: {exp.description}
                        </div>
                      )}

                      {/* Row 4: File đính kèm hóa đơn nếu có */}
                      {exp.invoiceUrl && (
                        <div className="flex items-center gap-1 text-[11px] text-primary font-bold pt-0.5" onClick={(e) => e.stopPropagation()}>
                          <span className="material-symbols-outlined text-xs">attach_file</span>
                          <a href={exp.invoiceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline truncate max-w-[200px]">
                            Xem hóa đơn đính kèm
                          </a>
                        </div>
                      )}

                      {/* Row 5: Action buttons (Sửa / Xóa) */}
                      {(allowEdit || allowDelete) && (
                        <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                          {allowEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isLabor) setEditingLabor({ ...exp, date: exp.date || new Date().toISOString().split('T')[0] });
                                else setEditingExpense(exp);
                              }}
                              className="h-7 px-2.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[13px]">edit</span>
                              <span>Sửa</span>
                            </button>
                          )}
                          {allowDelete && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isLabor) {
                                  setDeleteConfirm({ isOpen: true, id: exp.id, type: 'labor', title: 'Xóa nhân công', itemName: `nhân công "${exp.workerName}"` });
                                } else {
                                  openExpenseDeleteConfirm(exp);
                                }
                              }}
                              className="h-7 px-2.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[13px]">delete</span>
                              <span>Xóa</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              </div>
              )}
            </div>
          </div>

          {/* KHỐI TỔNG QUAN TỒN QUỸ & TỔNG CHI PHÍ (Desktop Only) */}
            <div className="hidden md:block shrink-0 w-full overflow-x-auto border-b border-slate-200 bg-slate-50/50">
              <CostPlanSummaryTable
                expenses={currentProjExpenses}
                labors={currentProjLabor}
                projects={projects}
                currentProjectCode={selectedProject}
                selectedSpender={expenseFilterSpender}
                onSelectSpender={setExpenseFilterSpender}
                onTransferFund={handleExpenseTransferFund}
                onAllocateFund={handleExpenseAllocateFund}
                fundRequests={fundRequests}
                onOpenFundRequestModal={() => setFundRequestOpen(true)}
                viewMode={expenseViewMode}
                onViewModeChange={setExpenseViewMode}
                onReviewFundRequest={(fr) => {
                  window.dispatchEvent(new CustomEvent('open-fund-request-review', { detail: { fundRequest: fr, engineers } }));
                }}
              />
            </div>

            {/* 2. CHI TIẾT PHIẾU CHI (Desktop Only Table) */}
            {expenseViewMode === 'grid' && (
            <div className="hidden md:flex bg-white border-t border-slate-200 overflow-hidden flex-1 flex-col">
              <div 
                onScroll={(e) => {
                  if (tablePaginationMode === 'infinite') {
                    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
                    if (scrollHeight - (scrollTop + clientHeight) < 350) {
                      setExpenseVisibleLimit(prev => (prev < combinedCashFlow.length ? Math.min(combinedCashFlow.length, prev + (tablePageSize || 25)) : prev));
                    }
                  }
                }}
                className="overflow-x-auto overflow-y-auto custom-scrollbar flex-1 max-h-[70vh]"
              >
                <table className="w-full text-left border-collapse min-w-[1100px]">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-tight">
                  <tr>

                    <th className="px-2 py-1.5 w-[70px]">Ngày</th>
                    <th className="px-2 py-1.5 min-w-[90px]">Người PT</th>
                    <th className="px-2 py-1.5 min-w-[115px] whitespace-nowrap">Người lập</th>
                    <th className="px-2 py-1.5 min-w-[180px]">Nội dung / Diễn giải</th>
                    <th className="px-2 py-1.5 w-10 text-left">ĐVT</th>
                    <th className="px-2 py-1.5 w-10 text-right">SL</th>
                    <th className="px-2 py-1.5 text-right">Đơn giá</th>
                    <th className="px-2 py-1.5 text-right">VAT</th>
                    <th className="px-2 py-1.5 text-right min-w-[85px]">Thành tiền</th>
                    <th className="px-2 py-1.5 text-right min-w-[85px]">Thực thu</th>
                    <th className="px-2 py-1.5 text-right min-w-[85px]">Tồn quỹ</th>
                    <th className="px-2 py-1.5 min-w-[110px]">TK & Người nhận</th>
                    <th className="px-2 py-1.5 w-[70px]">Tình trạng</th>
                    <th className="px-2 py-1.5 text-center min-w-[70px] whitespace-nowrap">H.Đơn / CCCD</th>
                    <th className="px-2 py-1.5 min-w-[80px]">Ghi chú</th>
                    <th className="px-2 py-1.5 text-center w-[56px]">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[12px] text-slate-700 leading-tight">
                    {paginatedCashFlow.map((record) => {
                      if (!record.isLabor) {
                        const exp = record as any;
                        const allowEdit = canEditExpenseRow(exp);
                        const allowDelete = canDeleteExpenseRow(exp);
                        return (
                          <tr key={'exp_'+exp.id} className={`hover:bg-slate-50/50 transition-colors align-middle ${allowEdit ? 'cursor-pointer' : ''}`} onClick={() => allowEdit && setEditingExpense(exp)}>

                            <td className="px-2 py-1.5 font-semibold text-slate-900 whitespace-nowrap">{exp.date ? exp.date.substring(2) : '-'}</td>
                            <td className="px-2 py-1.5 font-semibold text-slate-800" title={exp.spenderName}>
                              <div className="line-clamp-2">{exp.spenderName || '-'}</div>
                            </td>
                            <td className="px-2 py-1.5 text-slate-600 text-[11px] whitespace-nowrap" title={exp.createdByName || exp.updatedBy || 'Chính chủ'}>
                              {exp.createdByName || exp.updatedBy || '-'}
                            </td>
                            <td className="px-2 py-1.5">
                              <div className="font-bold text-slate-900 line-clamp-1" title={exp.content}>{exp.content}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1" title={exp.description}>{exp.description}</div>
                            </td>
                            <td className="px-2 py-1.5 text-left">{exp.unit}</td>
                            <td className="px-2 py-1.5 text-right">{exp.quantity || '-'}</td>
                            <td className="px-2 py-1.5 text-right whitespace-nowrap">{exp.unitPrice ? exp.unitPrice.toLocaleString('vi-VN') : '-'}</td>
                            <td className="px-2 py-1.5 text-right whitespace-nowrap">{exp.taxAmount ? exp.taxAmount.toLocaleString('vi-VN') : '-'}</td>
                            <td className="px-2 py-1.5 text-right font-bold text-rose-600 whitespace-nowrap">{exp.totalAmount ? exp.totalAmount.toLocaleString('vi-VN') : '-'}</td>
                            <td className="px-2 py-1.5 text-right font-bold text-emerald-600 whitespace-nowrap">{exp.incomeAmount ? exp.incomeAmount.toLocaleString('vi-VN') : '-'}</td>
                            <td className="px-2 py-1.5 text-right font-bold text-slate-700 whitespace-nowrap">{(exp.autoBalance ?? 0).toLocaleString('vi-VN')}</td>
                            <td className="px-2 py-1.5 text-slate-500">-</td>
                            <td className="px-2 py-1.5 text-slate-500">-</td>
                            <td className="px-2 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                              {(() => {
                                const urls = parseInvoiceUrls(exp.invoiceUrl);
                                if (urls.length === 0) return <span className="text-slate-300">-</span>;
                                if (urls.length === 1) {
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => openPreview(urls, 0)}
                                      className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-bold whitespace-nowrap"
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
                                    className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-bold whitespace-nowrap"
                                    title={`Xem ${urls.length} hóa đơn / chứng từ đính kèm`}
                                  >
                                    <span className="material-symbols-outlined text-[13px]">attachment</span>
                                    <span>Xem ({urls.length})</span>
                                  </button>
                                );
                              })()}
                            </td>
                            <td className="px-2 py-1.5 text-[11px] max-w-[100px] truncate" title={cleanNotes(exp.notes)}>{cleanNotes(exp.notes) || '-'}</td>
                            <td className="px-2 py-1.5 text-center w-[56px]" onClick={(e) => e.stopPropagation()}>
                              <RowActionMenu
                                items={[
                                  {
                                    key: 'history',
                                    label: 'Xem lịch sử',
                                    icon: 'history',
                                    onClick: () => setHistoryExpense(exp),
                                  },
                                  {
                                    key: 'edit',
                                    label: 'Chỉnh sửa khoản chi',
                                    icon: 'edit',
                                    hidden: !allowEdit,
                                    onClick: () => setEditingExpense(exp),
                                  },
                                  {
                                    key: 'delete',
                                    label: 'Xóa khoản chi này',
                                    icon: 'delete',
                                    danger: true,
                                    hidden: !allowDelete,
                                    onClick: () => openExpenseDeleteConfirm(exp),
                                  },
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      } else {
                        const lab = record as any;
                        return (
                          <tr key={'lab_'+lab.id} className="hover:bg-blue-50/50 bg-blue-50/20 transition-colors align-middle cursor-pointer" onClick={() => setEditingLabor({...lab, date: lab.date || new Date().toISOString().split('T')[0]})}>

                            <td className="px-2 py-1.5 font-semibold text-blue-900 whitespace-nowrap">{lab.date ? lab.date.substring(2) : '-'}</td>
                            <td className="px-2 py-1.5 font-bold text-blue-800" title={lab.workerName}>
                              <div className="line-clamp-2">{lab.workerName || '-'}</div>
                            </td>
                            <td className="px-2 py-1.5 text-slate-600 text-[11px] whitespace-nowrap" title={lab.updatedBy || 'Chính chủ'}>
                              {lab.updatedBy || '-'}
                            </td>
                            <td className="px-2 py-1.5">
                              <div className="font-bold text-blue-900 line-clamp-1" title={lab.content}>{lab.content}</div>
                              <div className="text-[11px] text-blue-600 mt-0.5 line-clamp-1" title={lab.description}>{lab.description}</div>
                            </td>
                            <td className="px-2 py-1.5 text-left">{lab.unit}</td>
                            <td className="px-2 py-1.5 text-right">{lab.quantity || '-'}</td>
                            <td className="px-2 py-1.5 text-right whitespace-nowrap">{lab.unitPrice ? lab.unitPrice.toLocaleString('vi-VN') : '-'}</td>
                            <td className="px-2 py-1.5 text-right text-slate-500">-</td>
                            <td className="px-2 py-1.5 text-right font-bold text-rose-600 whitespace-nowrap">{lab.totalAmount ? lab.totalAmount.toLocaleString('vi-VN') : '-'}</td>
                            <td className="px-2 py-1.5 text-right text-slate-500">-</td>
                            <td className="px-2 py-1.5 text-right font-bold text-slate-700 whitespace-nowrap">{(lab.autoBalance ?? 0).toLocaleString('vi-VN')}</td>
                            <td className="px-2 py-1.5">
                              <div className="font-bold text-slate-900 line-clamp-1" title={lab.bankInfo}>{lab.bankInfo}</div>
                              <div className="font-sans tabular-nums text-[11px] text-slate-500 mt-0.5 whitespace-nowrap">{lab.bankAccount}</div>
                            </td>
                            <td className="px-2 py-1.5 text-[11px]" title={lab.paymentStatus}>
                              <span className={`inline-flex px-1 py-0.5 rounded text-[11px] whitespace-nowrap font-bold border ${
                                lab.paymentStatus === 'Đã thanh toán'
                                  ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                                  : 'bg-amber-50 text-amber-600 border-amber-200'
                              }`}>
                                {lab.paymentStatus === 'Đã thanh toán' ? 'Đã T.Toán' : 'Chưa T.Toán'}
                              </span>
                            </td>
                            <td className="px-2 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                              <div className="flex flex-col gap-0.5">
                                {lab.idCardFrontUrl ? (
                                  <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); openPreview(lab.idCardFrontUrl!); }} className="text-[11px] text-blue-600 hover:underline font-bold whitespace-nowrap">M.trước</button>
                                ) : null}
                                {lab.idCardBackUrl ? (
                                  <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); openPreview(lab.idCardBackUrl!); }} className="text-[11px] text-blue-600 hover:underline font-bold whitespace-nowrap">M.sau</button>
                                ) : null}
                                {!lab.idCardFrontUrl && !lab.idCardBackUrl && <span className="text-slate-300">-</span>}
                              </div>
                            </td>
                            <td className="px-2 py-1.5 text-[11px] max-w-[100px] truncate" title={lab.notes}>{lab.notes || '-'}</td>
                            <td className="px-2 py-1.5 text-center w-[56px]" onClick={(e) => e.stopPropagation()}>
                              <RowActionMenu
                                items={[
                                  {
                                    key: 'history',
                                    label: 'Xem lịch sử',
                                    icon: 'history',
                                    onClick: () => setHistoryExpense(lab),
                                  },
                                  {
                                    key: 'edit',
                                    label: 'Chỉnh sửa nhân công',
                                    icon: 'edit',
                                    hidden: !canManageExpensePerm,
                                    onClick: () => setEditingLabor({ ...lab, date: lab.date || new Date().toISOString().split('T')[0] }),
                                  },
                                  {
                                    key: 'delete',
                                    label: 'Xóa nhân công',
                                    icon: 'delete',
                                    danger: true,
                                    hidden: !canManageExpensePerm,
                                    onClick: () => setDeleteConfirm({ isOpen: true, id: lab.id, type: 'labor', title: 'Xóa nhân công', itemName: `nhân công "${lab.workerName}"` }),
                                  },
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      }
                    })}
                    {combinedCashFlow.length === 0 && (
                      <tr><td colSpan={16} className="p-8 text-center text-slate-500">Chưa có giao dịch phiếu chi nào.</td></tr>
                    )}
                  </tbody>
            </table>
            </div>

            {/* Pagination Controls for Cash Flow / Expenses */}
            {combinedCashFlow.length > 0 && (
              tablePaginationMode === 'infinite' ? null : (
                <div className="flex flex-wrap items-center justify-center gap-4 px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-600 rounded-b-xl select-none">
                  <div className="flex items-center gap-2">
                    <span>Hiển thị {combinedCashFlow.length === 0 ? 0 : (expensePage - 1) * effectiveExpensePageSize + 1}-{Math.min(expensePage * effectiveExpensePageSize, combinedCashFlow.length)} / {combinedCashFlow.length} khoản mục</span>
                    <CustomSelect
                      searchable={false}
                      value={String(expensePageSize)}
                      onChange={(e) => {
                        setExpensePageSize(Number(e.target.value));
                        setExpensePage(1);
                      }}
                      className="w-28 !py-1 !px-2 text-xs text-slate-700 bg-white border border-slate-200 rounded"
                    >
                      <option value="25">25 / trang</option>
                      <option value="50">50 / trang</option>
                      <option value="100">100 / trang</option>
                      <option value="200">200 / trang</option>
                    </CustomSelect>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={expensePage <= 1}
                      onClick={() => setExpensePage(1)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-50 font-medium"
                    >
                      Đầu
                    </button>
                    <button
                      type="button"
                      disabled={expensePage <= 1}
                      onClick={() => setExpensePage(p => Math.max(1, p - 1))}
                      className="rounded border border-slate-300 bg-white px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-50 font-medium"
                    >
                      Trước
                    </button>
                    <span className="px-2 font-semibold text-slate-700">
                      Trang {expensePage} / {expenseTotalPages}
                    </span>
                    <button
                      type="button"
                      disabled={expensePage >= expenseTotalPages}
                      onClick={() => setExpensePage(p => Math.min(expenseTotalPages, p + 1))}
                      className="rounded border border-slate-300 bg-white px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-50 font-medium"
                    >
                      Sau
                    </button>
                    <button
                      type="button"
                      disabled={expensePage >= expenseTotalPages}
                      onClick={() => setExpensePage(expenseTotalPages)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-50 font-medium"
                    >
                      Cuối
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
          )}
          </>
        )}
      </div>
      )}
      </div>

      {/* Xem ảnh / chứng từ / CCCD Modal */}
      {(!!previewImage || previewFiles.length > 0) && (
        <Modal
          isOpen={true}
          onClose={() => {
            setPreviewImage(null);
            setPreviewFiles([]);
            setPreviewFileIndex(0);
          }}
          title="Xem hình ảnh hóa đơn / chứng từ / CCCD"
          size="full"
          defaultMaximized={true}
          icon="receipt_long"
          zIndexClass="z-[10050]"
        >
          <div className="flex flex-col flex-1 h-full min-h-0 bg-slate-50 p-2 sm:p-3 rounded-none border border-slate-200 gap-2">
            {(() => {
              const activeUrl = previewFiles.length > 0 ? previewFiles[previewFileIndex] : previewImage;
              if (!activeUrl) return null;

              return (
                <>
                  {/* Carousel Bar if multiple files */}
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

                  {/* Main Viewer */}
                  <div className="flex-1 flex flex-col min-h-0 h-full w-full">
                    <FileViewerItem url={activeUrl} index={previewFileIndex} />
                  </div>
                </>
              );
            })()}
          </div>
        </Modal>
      )}

      {/* Confirm dialog: Xóa hạng mục */}
      <Modal isOpen={!!deleteConfirm} onClose={() => setDeleteConfirm(null)} title={deleteConfirm?.title || 'Xác nhận xóa'}>
        <div className="py-4">
          <p className="mb-4 text-sm font-medium text-slate-700">Bạn chắc chắn muốn xóa {deleteConfirm?.itemName}?</p>
          {deleteConfirm?.warningMessage && (
            <div className="mb-4 p-3 rounded-none border border-amber-200 bg-amber-50 text-xs text-amber-900 leading-relaxed">
              {deleteConfirm.warningMessage}
            </div>
          )}
          {deleteConfirm?.linkedExpenseId && (
            <label className="mb-6 flex items-start gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={!!deleteConfirm.deleteLinkedExpense}
                onChange={(e) => setDeleteConfirm((prev) => prev ? { ...prev, deleteLinkedExpense: e.target.checked } : prev)}
                className="mt-0.5 rounded border-slate-300 text-[#002060] focus:ring-[#002060]"
              />
              <span>
                Xóa đồng thời giao dịch đối ứng ở dự án liên quan: <strong className="text-slate-900">{deleteConfirm.linkedExpenseLabel}</strong>
              </span>
            </label>
          )}
          {!deleteConfirm?.warningMessage && !deleteConfirm?.linkedExpenseId && <div className="mb-4" />}
          <div className="flex justify-end gap-3 border-t pt-4">
            <button onClick={() => setDeleteConfirm(null)} className="px-4 py-2 border border-slate-300 text-slate-700 bg-white rounded hover:bg-slate-50 transition-colors font-medium">Hủy</button>
            <button onClick={confirmDeleteAction} className="px-4 py-2 bg-[#e53935] text-white rounded hover:bg-red-700 transition-colors font-bold">Xóa</button>
          </div>
        </div>
      </Modal>

      {/* 1. Modal Kế Hoạch Vật Tư */}
      <Modal isOpen={isNewPlanOpen} onClose={() => { setIsNewPlanOpen(false); setParentPlanIdForNew(null); setSectionPlanIdForNew(null); setIsCreatingSectionHeader(false); setNewPlanData({stt: '', jobContent: '', unit: 'bộ', contractVolume: 1, techSpecModel: '', techSpecOrigin: '', progressStatus: 'Chưa thi công', orderedVolume: 0, orderedStatus: 'Chưa đặt hàng', expectedDate: '', issueContent: '', docCo: false, docCq: false, docFireInspection: false, dispatchToSite: false, notes: '', isContractor: true}); }} title={isCreatingSectionHeader ? 'Thêm Đầu mục lớn — Kế hoạch Vật tư' : 'Thêm Hạng mục — Kế hoạch Vật tư'} size="xl">
        <form onSubmit={async (e) => {
          e.preventDefault();
          const parentId = isCreatingSectionHeader ? null : (parentPlanIdForNew || sectionPlanIdForNew || null);

          // Auto STT: La Mã cho đầu mục lớn, số thứ tự cho hạng mục nhỏ
          const autoStt = newPlanData.stt || '';

          const isContractor = !!newPlanData.isContractor;
          const baseNote = (() => {
            const tags = [];
            if (isCreatingSectionHeader && !parentId) tags.push('[section]');
            if (isContractor) tags.push('[contractor]');
            if (newPlanData.notes) tags.push(newPlanData.notes);
            return tags.join(' | ');
          })();

          setIsSubmittingPlan(true);
          isSubmittingPlanRef.current = true;
          try {
            const createdMaterialId = await addMaterialPlan({
            projectCode: selectedProject,
            stt: autoStt,
            jobContent: newPlanData.jobContent || '',
            unit: isCreatingSectionHeader ? '' : (newPlanData.unit || 'bộ'),
            contractVolume: isCreatingSectionHeader ? 0 : Number(newPlanData.contractVolume || 1),
            techSpecModel: isCreatingSectionHeader ? '' : (newPlanData.techSpecModel || ''),
            techSpecOrigin: isCreatingSectionHeader ? '' : (newPlanData.techSpecOrigin || ''),
            progressStatus: isCreatingSectionHeader ? '' : (newPlanData.progressStatus || 'Chưa thi công'),
            orderedVolume: 0,
            orderedStatus: isCreatingSectionHeader ? '' : (newPlanData.orderedStatus || 'Chưa đặt hàng'),
            expectedDate: newPlanData.expectedDate || undefined,
            issueContent: newPlanData.issueContent || '',
            docCo: !!newPlanData.docCo,
            docCq: !!newPlanData.docCq,
            docFireInspection: !!newPlanData.docFireInspection,
            dispatchToSite: !!newPlanData.dispatchToSite,
            supplyScope: isContractor ? 'contractor' : 'unknown',
            notes: baseNote,
            parentId: parentId || undefined
          });

          // Đồng bộ sang tab Mua hàng nếu là nhà thầu (Bao gồm cả đầu mục lớn để làm cha)
          if (isContractor) {
            if (createdMaterialId) syncingIdsRef.current.add(createdMaterialId);
            try {
              const contractVol = isCreatingSectionHeader ? 0 : Number(newPlanData.contractVolume || 1);
              let purchasingParentId = undefined;
              if (parentId) {
                const findPurchasingMatch = (matId: string): string | undefined => {
                  const exactMatch = currentProjPurchasing.find(p => p.materialPlanId === matId);
                  if (exactMatch) return exactMatch.id;

                  const matNode = currentProjMaterialPlans.find(p => p.id === matId);
                  if (!matNode) return undefined;

                  const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
                  const matchingPurchasing = currentProjPurchasing.find(
                    p => norm(p.stt) === norm(matNode.stt) && norm(p.content) === norm(matNode.jobContent)
                  );
                  if (matchingPurchasing) return matchingPurchasing.id;

                  if (matNode.parentId) return findPurchasingMatch(matNode.parentId);
                  return undefined;
                };
                purchasingParentId = findPurchasingMatch(parentId);
              }

              await addPurchasingPlan({
                projectCode: selectedProject,
                materialPlanId: createdMaterialId,
                stt: autoStt,
                content: newPlanData.jobContent || '',
                unit: isCreatingSectionHeader ? '' : (newPlanData.unit || 'bộ'),
                volumeContract: contractVol,
                volumeOrder: 0,
                unitPrice: 0,
                vatRate: 10,
                vatAmount: 0,
                totalAmount: 0,
                prepayPercent: 0,
                prepayAmount: 0,
                remainingAmount: 0,
                orderStatus: isCreatingSectionHeader ? '' : 'Chưa đặt hàng',
                contractStatus: isCreatingSectionHeader ? '' : 'Chưa ký',
                invoiceStatus: isCreatingSectionHeader ? '' : 'Chưa xuất',
                notes: baseNote,
                parentId: purchasingParentId || undefined
              });
            } finally {
              setTimeout(() => {
                if (createdMaterialId) syncingIdsRef.current.delete(createdMaterialId);
              }, 500);
            }
          }

          // Đồng bộ sang tab Quản lý Tiến độ (TaskManagement)
          const projName = projects.find(p => p.code === selectedProject)?.name || selectedProject;
          const currentSectionName = (() => {
            if (isCreatingSectionHeader) return newPlanData.jobContent || '';
            if (parentId) {
              let currentObj = currentProjMaterialPlans.find(p => p.id === parentId);
              let safeCount = 0;
              while (currentObj && !isSectionMarker(currentObj.stt, currentObj.notes) && currentObj.parentId && safeCount < 50) {
                currentObj = currentProjMaterialPlans.find(p => p.id === currentObj!.parentId);
                safeCount++;
              }
              return currentObj?.jobContent || '';
            }
            const sectionId = sectionPlanIdForNew;
            if (sectionId) {
              const sec = currentProjMaterialPlans.find(p => p.id === sectionId);
              return sec?.jobContent || '';
            }
            return '';
          })();

          let taskParentId = undefined;
          if (parentId) {
            const parentObj = currentProjMaterialPlans.find(p => p.id === parentId);
            if (parentObj) {
              // Tìm Task ID tương ứng với parentObj (vì parentId hiện tại là ID của MaterialPlan)
              // Cần ưu tiên task nằm trong cùng sectionName
              const isParentSec = isSectionMarker(parentObj.stt, parentObj.notes);
              const pTask = tasks.find(t =>
                t.projectCode === selectedProject &&
                t.name === parentObj.jobContent &&
                (isParentSec ? t.isSectionHeader : (!t.isSectionHeader && t.sectionName === currentSectionName))
              ) || tasks.find(t => t.projectCode === selectedProject && t.name === parentObj.jobContent);

              if (pTask) {
                taskParentId = pTask.id;
              }
            }
          }

          addTask({
            stt: autoStt,
            code: '',
            name: newPlanData.jobContent || '',
            projectCode: selectedProject,
            projectName: projName,
            volume: isCreatingSectionHeader ? 0 : Number(newPlanData.contractVolume || 1),
            unit: isCreatingSectionHeader ? '' : (newPlanData.unit || 'bộ'),
            progress: 0,
            status: 'Chưa làm',
            purchaseStatus: isCreatingSectionHeader ? '' : 'Chưa đặt hàng',
            constrStatus: isCreatingSectionHeader ? '' : 'Chưa thi công',
            isDone: false,
            isSectionHeader: isCreatingSectionHeader,
            sectionName: currentSectionName,
            notes: baseNote,
            parentId: taskParentId
          });

          } finally {
            setIsSubmittingPlan(false);
            isSubmittingPlanRef.current = false;
          }

          // Reset form
          setNewPlanData({stt: '', jobContent: '', unit: 'bộ', contractVolume: 1, techSpecModel: '', techSpecOrigin: '', progressStatus: 'Chưa thi công', orderedVolume: 0, orderedStatus: 'Chưa đặt hàng', expectedDate: '', issueContent: '', docCo: false, docCq: false, docFireInspection: false, dispatchToSite: false, notes: '', isContractor: true});

          setIsNewPlanOpen(false);
          setParentPlanIdForNew(null);
          setSectionPlanIdForNew(null);
          setIsCreatingSectionHeader(false);
          triggerToast('Đã thêm Hạng mục thành công!', 'success');
        }} className="space-y-3.5 text-xs">

          {/* Banner chế độ hiện tại */}
          {isCreatingSectionHeader ? (
            <div className="flex items-center gap-2 rounded-none bg-blue-50 border border-blue-200 px-3 py-2">
              <span className="material-symbols-outlined text-base text-primary">folder_open</span>
              <span className="font-bold text-primary">Chế độ: Thêm Đầu mục lớn (nhóm cha)</span>
            </div>
          ) : parentPlanIdForNew ? (
            <div className="flex items-center gap-2 rounded-none bg-emerald-50 border border-emerald-200 px-3 py-2">
              <span className="material-symbols-outlined text-base text-emerald-600">subdirectory_arrow_right</span>
              <span className="font-bold text-emerald-700">
                Đang thêm mục con của:{' '}
                <span className="text-slate-800">
                  {(() => {
                    const p = currentProjMaterialPlans.find(x => x.id === parentPlanIdForNew);
                    return p ? `${p.stt ? p.stt + '. ' : ''}${p.jobContent}` : '—';
                  })()}
                </span>
              </span>
            </div>
          ) : null}

          {!isCreatingSectionHeader && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Thuộc Đầu mục cha</label>
                <div className="flex items-center gap-2.5 w-full">
                  <CustomSelect
                    value={sectionPlanIdForNew || ''}
                    onChange={(e) => {
                      setSectionPlanIdForNew(e.target.value || null);
                      setParentPlanIdForNew(null);
                    }}
                    required={!isCreatingSectionHeader}
                    className="flex-1 min-w-0 px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-blue-50/70 font-bold text-primary truncate"
                  >
                    <option value="" disabled>-- Chọn Đầu mục cha --</option>
                    {currentProjMaterialPlans.filter(p => isSectionMarker(p.stt, p.notes)).map(sec => (
                      <option key={sec.id} value={sec.id} title={sec.jobContent}>
                        {sec.stt ? `${sec.stt}. ` : ''}{sec.jobContent}
                      </option>
                    ))}
                  </CustomSelect>
                  <button
                    type="button"
                    onClick={() => { setIsCreatingSectionHeader(true); setSectionPlanIdForNew(null); setParentPlanIdForNew(null); setNewPlanData(prev => ({ ...prev, stt: '' })); }}
                    className="flex-shrink-0 w-8 h-8 flex items-center justify-center border border-blue-300 bg-blue-50 text-primary rounded-md text-sm font-bold hover:bg-blue-100 transition-all"
                    title="Tạo Đầu mục lớn mới"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Thuộc Hạng mục cha (tuỳ chọn)</label>
                <CustomSelect
                  value={parentPlanIdForNew || ''}
                  onChange={(e) => setParentPlanIdForNew(e.target.value || null)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white font-bold truncate"
                  disabled={!sectionPlanIdForNew}
                >
                  <option value="">-- Không có --</option>
                  {sectionPlanIdForNew && currentProjMaterialPlans
                    .filter(p => p.parentId === sectionPlanIdForNew)
                    .map(t => (
                      <option key={t.id} value={t.id} title={t.jobContent}>
                        {t.stt ? `${t.stt}. ` : ''}{t.jobContent}
                      </option>
                    ))}
                </CustomSelect>
              </div>
            </div>
          )}

          <div className="grid grid-cols-4 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                STT
              </label>
              <input
                type="text"
                required
                placeholder="Nhập STT"
                value={newPlanData.stt || ''}
                onChange={(e) => setNewPlanData({...newPlanData, stt: e.target.value})}
                className="w-full border border-slate-200 rounded-none px-3 py-2 bg-white focus:ring-2 focus:ring-primary focus:outline-none font-sans tabular-nums"
              />
            </div>
            <div className="col-span-3">
              <label className="block font-bold text-slate-700 mb-1">
                {isCreatingSectionHeader ? 'Tên Đầu mục lớn *' : 'Tên vật tư / hạng mục *'}
              </label>
              <input
                type="text"
                required
                placeholder={isCreatingSectionHeader ? 'VD: HỆ THỐNG ĐIỆN CHIẾU SÁNG' : 'VD: Máy bơm điện Q=54m3/h; H=30mH2O'}
                value={newPlanData.jobContent}
                onChange={(e) => setNewPlanData({...newPlanData, jobContent: e.target.value})}
                className="w-full border border-slate-200 rounded-none px-3 py-2 font-bold bg-white focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </div>
          </div>
          {!isCreatingSectionHeader && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block font-bold mb-1">Đơn vị tính</label><input type="text" value={newPlanData.unit} onChange={(e) => setNewPlanData({...newPlanData, unit: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
                <div><label className="block font-bold mb-1">Khối lượng HĐ</label><input type="number" step="any" value={newPlanData.contractVolume} onChange={(e) => setNewPlanData({...newPlanData, contractVolume: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block font-bold mb-1">Mã hiệu / Quy cách</label><input type="text" value={newPlanData.techSpecModel} onChange={(e) => setNewPlanData({...newPlanData, techSpecModel: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
                <div><label className="block font-bold mb-1">Nguồn sản xuất / Xuất xứ</label><input type="text" value={newPlanData.techSpecOrigin} onChange={(e) => setNewPlanData({...newPlanData, techSpecOrigin: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Tiến độ thi công</label>
                  <CustomSelect value={newPlanData.progressStatus} onChange={(e) => setNewPlanData({...newPlanData, progressStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                    <option value="Chưa thi công">Chưa thi công</option>
                    <option value="Đang thi công">Đang thi công</option>
                    <option value="Đã hoàn thành">Đã hoàn thành</option>
                  </CustomSelect>
                </div>
                <div>
                  <label className="block font-bold mb-1">Trạng thái đặt hàng</label>
                  <CustomSelect value={newPlanData.orderedStatus} onChange={(e) => setNewPlanData({...newPlanData, orderedStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                    <option value="Chưa đặt hàng">Chưa đặt hàng</option>
                    <option value="Đã đặt hàng">Đã đặt hàng</option>
                    <option value="Đã nhận đủ">Đã nhận đủ</option>
                  </CustomSelect>
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Ngày cấp hàng dự kiến</label>
                <input type="date" value={newPlanData.expectedDate || ''} onChange={(e) => setNewPlanData({...newPlanData, expectedDate: e.target.value})} className="w-full border rounded-none p-2 bg-white" />
              </div>
              <div className="grid grid-cols-4 gap-3 bg-slate-50 p-2 rounded-none border">
                <div className="flex items-center gap-2.5"><input type="checkbox" checked={newPlanData.docCo} onChange={(e) => setNewPlanData({...newPlanData, docCo: e.target.checked})} /> <span className="font-bold">Chứng từ CO</span></div>
                <div className="flex items-center gap-2.5"><input type="checkbox" checked={newPlanData.docStamp} onChange={(e) => setNewPlanData({...newPlanData, docStamp: e.target.checked})} /> <span className="font-bold">Tem KĐ</span></div>
                <div className="flex items-center gap-2.5"><input type="checkbox" checked={newPlanData.docCq} onChange={(e) => setNewPlanData({...newPlanData, docCq: e.target.checked})} /> <span className="font-bold">Chứng từ CQ</span></div>
                <div className="flex items-center gap-2.5"><input type="checkbox" checked={newPlanData.dispatchToSite} onChange={(e) => setNewPlanData({...newPlanData, dispatchToSite: e.target.checked})} /> <span className="font-bold">Đã gửi tới CT</span></div>
              </div>
            </>
          )}

          <div><label className="block font-bold mb-1">Ghi chú</label><input type="text" value={newPlanData.notes} onChange={(e) => setNewPlanData({...newPlanData, notes: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
          <div className="pt-3 border-t flex justify-end gap-2"><button type="button" onClick={() => { setIsNewPlanOpen(false); setParentPlanIdForNew(null); setIsCreatingSectionHeader(false); setNewPlanData({stt: '', jobContent: '', unit: 'bộ', contractVolume: 1, techSpecModel: '', techSpecOrigin: '', progressStatus: 'Chưa thi công', orderedVolume: 0, orderedStatus: 'Chưa đặt hàng', expectedDate: '', issueContent: '', docCo: false, docCq: false, docFireInspection: false, dispatchToSite: false, notes: '', isContractor: true}); }} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading}  className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50">{isCreatingSectionHeader ? 'Lưu Đầu Mục' : 'Thêm Hạng Mục'}</button></div>
        </form>
      </Modal>

      {/* Edit Plan Modal */}
      {(() => {
        const isParent = editingPlan && (editingPlan.notes?.toLowerCase().includes('[section]') || /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i.test((editingPlan.stt || '').trim()));
        return (
          <Modal isOpen={!!editingPlan} onClose={() => { setEditingPlan(null); setIsCreatingSectionHeader(false); }} title={isParent ? "Chỉnh sửa Đầu mục cha" : "Cập nhật Kế hoạch Vật tư"}>
            {editingPlan && (
          <form onSubmit={async (e) => {
            e.preventDefault();
            try {
              await updateMaterialPlan(editingPlan.id, editingPlan);
              const isContractor = isEffectiveContractorPlan(editingPlan, currentProjMaterialPlans);
              const key = normalizePlanKey(editingPlan.stt, editingPlan.jobContent, editingPlan.parentId);
              const matchingPurchasing = purchasingPlans.find(p =>
                p.projectCode === editingPlan.projectCode &&
                (p.materialPlanId === editingPlan.id || normalizePlanKey(p.stt, p.content, p.parentId) === key)
              );

              if (isContractor) {
                if (matchingPurchasing) {
                  await updatePurchasingPlan(matchingPurchasing.id, {
                    stt: editingPlan.stt,
                    content: editingPlan.jobContent,
                    unit: editingPlan.unit,
                    volumeContract: editingPlan.contractVolume || matchingPurchasing.volumeContract,
                    materialPlanId: editingPlan.id,
                  });
                } else {
                  await addPurchasingPlan({
                    projectCode: editingPlan.projectCode,
                    materialPlanId: editingPlan.id,
                    stt: editingPlan.stt,
                    content: editingPlan.jobContent,
                    unit: editingPlan.unit || '',
                    volumeContract: editingPlan.contractVolume || 1,
                    volumeOrder: 0,
                    unitPrice: 0,
                    vatRate: 0,
                    vatAmount: 0,
                    totalAmount: 0,
                    prepayPercent: 0,
                    prepayAmount: 0,
                    remainingAmount: 0,
                    orderStatus: 'Chưa đặt hàng',
                    contractStatus: 'Đã có phụ lục',
                    invoiceStatus: 'Chưa xuất',
                    notes: editingPlan.notes || '',
                    parentId: editingPlan.parentId || undefined
                  });
                }
              } else {
                if (matchingPurchasing) {
                  await deletePurchasingPlan(matchingPurchasing.id);
                }
              }
              setEditingPlan(null);
              triggerToast('Đã cập nhật Kế hoạch Vật tư thành công!', 'success');
            } catch (err: any) {
              triggerToast(err.message || 'Lỗi khi cập nhật kế hoạch vật tư!', 'warning');
            }
          }} className="space-y-3 text-xs">
            {isParent ? (
              <>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold mb-1">STT / Mã</label>
                    <input type="text" disabled readOnly value={editingPlan.stt} className="w-full border border-slate-200 rounded-lg px-3 py-2 bg-slate-50 font-sans tabular-nums font-bold text-slate-500 cursor-not-allowed" />
                    <span className="mt-1 block text-[11px] text-slate-400">Đồng bộ từ tab Tiến độ</span>
                  </div>
                  <div className="col-span-2"><label className="block font-bold mb-1">Dự án</label><input type="text" disabled value={projects.find(p => p.code === selectedProject)?.name || editingPlan.projectCode} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-bold text-slate-500 cursor-not-allowed" /></div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nội dung Công việc</label>
                  <textarea rows={4} disabled readOnly value={editingPlan.jobContent} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-bold text-slate-500 cursor-not-allowed" />
                  <span className="mt-1 block text-[11px] text-slate-400">Đồng bộ từ tab Tiến độ</span>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold mb-1">STT</label>
                    <input type="text" disabled readOnly value={editingPlan.stt} className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50 text-slate-500 cursor-not-allowed" />
                    <span className="mt-1 block text-[11px] text-slate-400">Đồng bộ từ tab Tiến độ</span>
                  </div>
                  <div className="col-span-2">
                    <label className="block font-bold mb-1">Nội dung / Tên vật tư</label>
                    <textarea rows={3} disabled readOnly value={editingPlan.jobContent} className="w-full border border-slate-200 rounded-lg p-2 font-bold bg-slate-50 text-slate-500 cursor-not-allowed" />
                    <span className="mt-1 block text-[11px] text-slate-400">Đồng bộ từ tab Tiến độ</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="block font-bold mb-1">ĐVT</label><input type="text" value={editingPlan.unit} onChange={(e) => setEditingPlan({...editingPlan, unit: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
                  <div><label className="block font-bold mb-1">Khối lượng HĐ</label><input type="number" step="any" value={editingPlan.contractVolume} onChange={(e) => setEditingPlan({...editingPlan, contractVolume: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="block font-bold mb-1">Mã hiệu / Quy cách</label><input type="text" value={editingPlan.techSpecModel} onChange={(e) => setEditingPlan({...editingPlan, techSpecModel: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
                  <div><label className="block font-bold mb-1">Nguồn gốc</label><input type="text" value={editingPlan.techSpecOrigin} onChange={(e) => setEditingPlan({...editingPlan, techSpecOrigin: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Tiến độ</label>
                    <CustomSelect value={editingPlan.progressStatus} onChange={(e) => setEditingPlan({...editingPlan, progressStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                      <option value="Chưa thi công">Chưa thi công</option>
                      <option value="Đang thi công">Đang thi công</option>
                      <option value="Đã hoàn thành">Đã hoàn thành</option>
                    </CustomSelect>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Trạng thái đặt</label>
                    <CustomSelect value={editingPlan.orderedStatus} onChange={(e) => setEditingPlan({...editingPlan, orderedStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                      <option value="Chưa đặt hàng">Chưa đặt hàng</option>
                      <option value="Đã đặt hàng">Đã đặt hàng</option>
                      <option value="Đã nhận đủ">Đã nhận đủ</option>
                    </CustomSelect>
                  </div>
                </div>
                <div>
                  <label className="block font-bold mb-1">Ngày cấp hàng dự kiến</label>
                  <input type="date" value={editingPlan.expectedDate || ''} onChange={(e) => setEditingPlan({...editingPlan, expectedDate: e.target.value})} className="w-full border rounded-none p-2 bg-white" />
                </div>
                <div className="grid grid-cols-4 gap-3 bg-slate-50 p-2 rounded-none border">
                  <div className="flex items-center gap-2.5"><input type="checkbox" checked={editingPlan.docCo} onChange={(e) => setEditingPlan({...editingPlan, docCo: e.target.checked})} /> <span className="font-bold">CO</span></div>
                  <div className="flex items-center gap-2.5"><input type="checkbox" checked={editingPlan.docStamp} onChange={(e) => setEditingPlan({...editingPlan, docStamp: e.target.checked})} /> <span className="font-bold">Tem KĐ</span></div>
                  <div className="flex items-center gap-2.5"><input type="checkbox" checked={editingPlan.docCq} onChange={(e) => setEditingPlan({...editingPlan, docCq: e.target.checked})} /> <span className="font-bold">CQ</span></div>
                  <div className="flex items-center gap-2.5"><input type="checkbox" checked={editingPlan.dispatchToSite} onChange={(e) => setEditingPlan({...editingPlan, dispatchToSite: e.target.checked})} /> <span className="font-bold">Đã gửi CT</span></div>
                </div>
                <div><label className="block font-bold mb-1">Ghi chú</label><input type="text" value={editingPlan.notes} onChange={(e) => setEditingPlan({...editingPlan, notes: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
              </>
            )}
            <div className="pt-3 border-t flex justify-end gap-2"><button type="button" onClick={() => { setEditingPlan(null); setIsCreatingSectionHeader(false); }} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading}  className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50">Cập nhật</button></div>
          </form>
        )}
      </Modal>
        );
      })()}

      {/* 2. Modal Mua Sắm Hàng Hóa */}
      <Modal isOpen={isNewPurchasingOpen} onClose={() => { setIsNewPurchasingOpen(false); setParentPurchasingIdForNew(null); setSectionPurchasingIdForNew(null); setIsCreatingSectionHeader(false); setNewPurchasingData({stt: '', content: '', unit: 'bộ', volumeContract: 0, volumeOrder: 0, unitPrice: 0, vatRate: 10, prepayPercent: 0, orderStatus: 'Chưa đặt hàng', contractStatus: 'Chưa ký', paymentDate: '', invoiceStatus: 'Chưa xuất', notes: ''}); }} title={isCreatingSectionHeader ? 'Thêm Đầu mục lớn — Mua sắm Hàng hóa' : 'Thêm Hạng mục — Mua sắm Hàng hóa'} size="xl">
        <form onSubmit={async (e) => {
          e.preventDefault();
          const parentId = isCreatingSectionHeader ? null : (parentPurchasingIdForNew || sectionPurchasingIdForNew || null);
          const contractVol = Number(newPurchasingData.volumeContract || 0);
          const orderVol = Number(newPurchasingData.volumeOrder || 0);
          const unitPrice = Number(newPurchasingData.unitPrice || 0);
          const vat =
            newPurchasingData.vatRate !== undefined &&
            newPurchasingData.vatRate !== null &&
            String(newPurchasingData.vatRate).trim() !== ''
              ? Number(newPurchasingData.vatRate)
              : 10;
          const prepayPct = Number(newPurchasingData.prepayPercent || 0);

          const effectiveVol = orderVol > 0 ? orderVol : contractVol;
          const rawTotal = effectiveVol * unitPrice;
          const taxAmt = rawTotal * (vat / 100);
          const totalAmt = rawTotal + taxAmt;
          const prepayAmt = totalAmt * prepayPct;
          const remainingAmt = totalAmt - prepayAmt;

          // Auto STT: La Mã cho đầu mục lớn, số thứ tự cho hạng mục nhỏ
          const autoStt = newPurchasingData.stt || '';

          // Đồng bộ ngược lại sang tab Kế hoạch Vật tư (luôn là nhà thầu)
          let materialParentId = undefined;
          if (parentId) {
            const parentPurchasing = currentProjPurchasing.find(p => p.id === parentId);
            if (parentPurchasing) {
              const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
              const matchingMaterial = currentProjMaterialPlans.find(
                p => norm(p.stt) === norm(parentPurchasing.stt) && norm(p.jobContent) === norm(parentPurchasing.content)
              );
              if (matchingMaterial) materialParentId = matchingMaterial.id;
            }
          }

          // Determine scope
          let resolvedSupplyScope = 'unknown';
          let currentObj = parentId ? currentProjPurchasing.find(p => p.id === parentId) : null;
          let tempObj = currentObj;
          let safeCount2 = 0;
          while (tempObj && safeCount2 < 50) {
            if (String(tempObj.notes || '').toLowerCase().includes('[contractor]')) {
              resolvedSupplyScope = 'contractor';
              break;
            } else if (String(tempObj.notes || '').toLowerCase().includes('[owner]')) {
              resolvedSupplyScope = 'owner';
              break;
            }
            if (tempObj.parentId) {
              tempObj = currentProjPurchasing.find(p => p.id === tempObj!.parentId);
            } else {
              break;
            }
            safeCount2++;
          }
          const isContractor = resolvedSupplyScope === 'contractor' || (resolvedSupplyScope === 'unknown');

          setIsSubmittingPlan(true);
          isSubmittingPlanRef.current = true;
          try {
            await addMaterialPlan({
              projectCode: selectedProject,
            stt: autoStt,
            jobContent: newPurchasingData.content || '',
            unit: newPurchasingData.unit || 'bộ',
            contractVolume: contractVol,
            techSpecModel: '',
            techSpecOrigin: '',
            progressStatus: 'Chưa thi công',
            orderedVolume: orderVol,
            orderedStatus: newPurchasingData.orderStatus || 'Chưa đặt hàng',
            expectedDate: '',
            issueContent: '',
            docCo: false,
            docCq: false,
            docFireInspection: false,
            dispatchToSite: false,
            supplyScope: 'contractor',
            notes: isCreatingSectionHeader && !parentId ? '[section] | [contractor]' : `[contractor] ${newPurchasingData.notes || ''}`.trim(),
            parentId: materialParentId || undefined
          });

          // Đồng bộ sang tab Quản lý Tiến độ (TaskManagement)
          const projName = projects.find(p => p.code === selectedProject)?.name || selectedProject;
          const currentSectionName = (() => {
            if (isCreatingSectionHeader) return newPurchasingData.content || '';
            if (parentId) {
              let currentObj = currentProjPurchasing.find(p => p.id === parentId);
              let safeCount = 0;
              while (currentObj && !isSectionMarker(currentObj.stt, currentObj.notes) && currentObj.parentId && safeCount < 50) {
                currentObj = currentProjPurchasing.find(p => p.id === currentObj!.parentId);
                safeCount++;
              }
              return currentObj?.content || '';
            }
            const sectionId = sectionPurchasingIdForNew;
            if (sectionId) {
              const sec = currentProjPurchasing.find(p => p.id === sectionId);
              return sec?.content || '';
            }
            return '';
          })();
          let taskParentId = undefined;
          if (parentId) {
            const parentPurchasing = currentProjPurchasing.find(p => p.id === parentId);
            if (parentPurchasing) {
              const isParentSec = isSectionMarker(parentPurchasing.stt, '');
              const pTask = tasks.find(t =>
                t.projectCode === selectedProject &&
                t.name === parentPurchasing.content &&
                (isParentSec ? t.isSectionHeader : (!t.isSectionHeader && t.sectionName === currentSectionName))
              ) || tasks.find(t => t.projectCode === selectedProject && t.name === parentPurchasing.content);

              if (pTask) {
                taskParentId = pTask.id;
              }
            }
          }

          // Await so that the `isSubmittingPlanRef` stays true until both are done
          await addTask({
            stt: autoStt,
            code: '',
            name: newPurchasingData.content || '',
            projectCode: selectedProject,
            projectName: projName,
            volume: contractVol,
            unit: newPurchasingData.unit || 'bộ',
            progress: 0,
            status: 'Chưa làm',
            purchaseStatus: newPurchasingData.orderStatus || 'Chưa đặt hàng',
            constrStatus: 'Chưa thi công',
            isDone: false,
            isSectionHeader: isCreatingSectionHeader,
            sectionName: currentSectionName,
            notes: `[contractor] ${newPurchasingData.notes || ''}`.trim(),
            parentId: taskParentId
          });

          await addPurchasingPlan({
            projectCode: selectedProject,
            stt: autoStt,
            content: newPurchasingData.content || '',
            unit: newPurchasingData.unit || 'bộ',
            volumeContract: contractVol,
            volumeOrder: orderVol,
            unitPrice: unitPrice,
            vatRate: vat,
            vatAmount: taxAmt,
            totalAmount: totalAmt,
            prepayPercent: prepayPct,
            prepayAmount: prepayAmt,
            remainingAmount: remainingAmt,
            orderStatus: newPurchasingData.orderStatus || 'Chưa đặt hàng',
            contractStatus: newPurchasingData.contractStatus || 'Chưa ký',
            ...(newPurchasingData.paymentDate ? { paymentDate: newPurchasingData.paymentDate } : {}),
            invoiceStatus: newPurchasingData.invoiceStatus || 'Chưa xuất',
            notes: isCreatingSectionHeader && !parentId ? '[section]' : newPurchasingData.notes || '',
            parentId: parentId || undefined
          });

          } finally {
            setIsSubmittingPlan(false);
            isSubmittingPlanRef.current = false;
          }

          // Reset form
          setNewPurchasingData({stt: '', content: '', unit: 'bộ', volumeContract: 1, volumeOrder: 0, unitPrice: 0, vatRate: 10, prepayPercent: 0, orderStatus: 'Chưa đặt hàng', contractStatus: 'Chưa ký', paymentDate: '', invoiceStatus: 'Chưa xuất', notes: ''});

          setIsNewPurchasingOpen(false);
          setParentPurchasingIdForNew(null);
          setSectionPurchasingIdForNew(null);
          setIsCreatingSectionHeader(false);
          triggerToast('Đã thêm Hạng mục thành công!', 'success');
        }} className="space-y-3.5 text-xs">

          {/* Banner chế độ hiện tại */}
          {isCreatingSectionHeader ? (
            <div className="flex items-center gap-2 rounded-none bg-blue-50 border border-blue-200 px-3 py-2">
              <span className="material-symbols-outlined text-base text-primary">folder_open</span>
              <span className="font-bold text-primary">Chế độ: Thêm Đầu mục lớn (nhóm cha)</span>
            </div>
          ) : parentPurchasingIdForNew ? (
            <div className="flex items-center gap-2 rounded-none bg-emerald-50 border border-emerald-200 px-3 py-2">
              <span className="material-symbols-outlined text-base text-emerald-600">subdirectory_arrow_right</span>
              <span className="font-bold text-emerald-700">
                Đang thêm mục con của:{' '}
                <span className="text-slate-800">
                  {(() => {
                    const p = currentProjPurchasing.find(x => x.id === parentPurchasingIdForNew);
                    return p ? `${p.stt ? p.stt + '. ' : ''}${p.content}` : '—';
                  })()}
                </span>
              </span>
            </div>
          ) : null}

          {!isCreatingSectionHeader && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Thuộc Đầu mục cha</label>
                <div className="flex items-center gap-2.5 w-full">
                  <CustomSelect
                    value={sectionPurchasingIdForNew || ''}
                    onChange={(e) => {
                      setSectionPurchasingIdForNew(e.target.value || null);
                      setParentPurchasingIdForNew(null);
                    }}
                    required={!isCreatingSectionHeader}
                    className="flex-1 min-w-0 px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-blue-50/70 font-bold text-primary truncate"
                  >
                    <option value="" disabled>-- Chọn Đầu mục cha --</option>
                    {currentProjPurchasing.filter(p => isSectionMarker(p.stt, p.notes)).map(sec => (
                      <option key={sec.id} value={sec.id} title={sec.content}>
                        {sec.stt ? `${sec.stt}. ` : ''}{sec.content}
                      </option>
                    ))}
                  </CustomSelect>
                  <button
                    type="button"
                    onClick={() => { setIsCreatingSectionHeader(true); setSectionPurchasingIdForNew(null); setParentPurchasingIdForNew(null); setNewPurchasingData(prev => ({ ...prev, stt: '' })); }}
                    className="flex-shrink-0 w-8 h-8 flex items-center justify-center border border-blue-300 bg-blue-50 text-primary rounded-md text-sm font-bold hover:bg-blue-100 transition-all"
                    title="Tạo Đầu mục lớn mới"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Thuộc Hạng mục cha (tuỳ chọn)</label>
                <CustomSelect
                  value={parentPurchasingIdForNew || ''}
                  onChange={(e) => setParentPurchasingIdForNew(e.target.value || null)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white font-bold truncate"
                  disabled={!sectionPurchasingIdForNew}
                >
                  <option value="">-- Không có --</option>
                  {sectionPurchasingIdForNew && currentProjPurchasing
                    .filter(p => p.parentId === sectionPurchasingIdForNew)
                    .map(t => (
                      <option key={t.id} value={t.id} title={t.content}>
                        {t.stt ? `${t.stt}. ` : ''}{t.content}
                      </option>
                    ))}
                </CustomSelect>
              </div>
            </div>
          )}

          <div className="grid grid-cols-4 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                STT
              </label>
              <input
                type="text"
                required
                placeholder="Nhập STT"
                value={newPurchasingData.stt || ''}
                onChange={(e) => setNewPurchasingData({...newPurchasingData, stt: e.target.value})}
                className="w-full border border-slate-200 rounded-none px-3 py-2 bg-white focus:ring-2 focus:ring-primary focus:outline-none font-sans tabular-nums"
              />
            </div>
            <div className="col-span-3">
              <label className="block font-bold text-slate-700 mb-1">
                {isCreatingSectionHeader ? 'Tên Đầu mục lớn *' : 'Tên Hàng hóa / Hợp đồng *'}
              </label>
              <input
                type="text"
                required
                placeholder={isCreatingSectionHeader ? 'VD: HỆ THỐNG ĐIỆN CHIẾU SÁNG' : 'VD: Cáp điện 3x185mm2, hãng LS'}
                value={newPurchasingData.content}
                onChange={(e) => setNewPurchasingData({...newPurchasingData, content: e.target.value})}
                className="w-full border border-slate-200 rounded-none px-3 py-2 font-bold bg-white focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </div>
          </div>
          {!isCreatingSectionHeader && (
            <>
              <div className="grid grid-cols-4 gap-3">
                <div><label className="block font-bold mb-1">ĐVT</label><input type="text" value={newPurchasingData.unit} onChange={(e) => setNewPurchasingData({...newPurchasingData, unit: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
                <div><label className="block font-bold mb-1">KL Hợp đồng</label><input type="number" step="any" value={newPurchasingData.volumeContract} onChange={(e) => setNewPurchasingData({...newPurchasingData, volumeContract: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
                <div><label className="block font-bold mb-1">KL Đơn đặt</label><input type="number" step="any" value={newPurchasingData.volumeOrder} onChange={(e) => setNewPurchasingData({...newPurchasingData, volumeOrder: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
                <div><label className="block font-bold mb-1">Đơn giá (đ)</label><input type="number" step="any" value={newPurchasingData.unitPrice} onChange={(e) => setNewPurchasingData({...newPurchasingData, unitPrice: (e.target.value as any)})} className="w-full border rounded-none p-2 font-bold bg-white" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-2 rounded-none border">
                <div><label className="block font-bold mb-1">Thuế suất VAT (%)</label><input type="number" step="any" value={newPurchasingData.vatRate} onChange={(e) => setNewPurchasingData({...newPurchasingData, vatRate: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
                <div><label className="block font-bold mb-1">Tỷ lệ Tạm ứng (%)</label><input type="number" step="any" min="0" max="100" value={newPurchasingData.prepayPercent ? Math.round(newPurchasingData.prepayPercent * 100) : ''} onChange={(e) => setNewPurchasingData({...newPurchasingData, prepayPercent: (e.target.value as any) / 100})} className="w-full border rounded-none p-2 bg-white" /></div>
              </div>
              <div>
                <label className="block font-bold mb-1">Ngày dự kiến có hàng</label>
                <input type="date" value={newPurchasingData.paymentDate || ''} onChange={(e) => setNewPurchasingData({...newPurchasingData, paymentDate: e.target.value})} className="w-full border rounded-none p-2 bg-white" />
              </div>
              {(() => {
                const liveContractVol = Number(newPurchasingData.volumeContract || 0);
                const liveOrderVol = Number(newPurchasingData.volumeOrder || 0);
                const liveUnitPrice = Number(newPurchasingData.unitPrice || 0);
                const liveVatRate = Number(newPurchasingData.vatRate || 0);
                const livePrepayPercent = Number(newPurchasingData.prepayPercent || 0);

                const liveEffectiveVol = liveOrderVol > 0 ? liveOrderVol : liveContractVol;
                const liveRawTotal = liveEffectiveVol * liveUnitPrice;
                const liveVatAmount = liveRawTotal * (liveVatRate / 100);
                const liveTotalAmount = liveRawTotal + liveVatAmount;
                const livePrepayAmount = liveTotalAmount * livePrepayPercent;
                const liveRemainingAmount = liveTotalAmount - livePrepayAmount;

                return (
                  <div className="bg-slate-50 p-3 rounded-none border border-slate-200 space-y-1.5 text-[11px] font-sans tabular-nums text-slate-600 mt-2">
                    <div className="flex justify-between">
                      <span>Thành tiền (chưa VAT):</span>
                      <span className="font-bold text-slate-800">{liveRawTotal.toLocaleString('vi-VN')} đ</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Thuế VAT ({liveVatRate}%):</span>
                      <span className="font-bold text-slate-800">{liveVatAmount.toLocaleString('vi-VN')} đ</span>
                    </div>
                    <div className="flex justify-between border-t pt-1 font-sans text-[13px] font-bold text-slate-900">
                      <span>Tổng tiền (có VAT):</span>
                      <span className="text-primary">{liveTotalAmount.toLocaleString('vi-VN')} đ</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Tiền Tạm ứng ({Math.round(livePrepayPercent * 100)}%):</span>
                      <span className="font-bold text-rose-600">{livePrepayAmount.toLocaleString('vi-VN')} đ</span>
                    </div>
                    <div className="flex justify-between border-t pt-1 font-sans text-[13px] font-bold text-slate-900">
                      <span>Còn lại phải trả:</span>
                      <span className="text-emerald-600">{liveRemainingAmount.toLocaleString('vi-VN')} đ</span>
                    </div>
                  </div>
                );
              })()}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">TT Đặt hàng</label>
                  <CustomSelect value={newPurchasingData.orderStatus} onChange={(e) => setNewPurchasingData({...newPurchasingData, orderStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                    <option value="Chưa đặt hàng">Chưa đặt hàng</option>
                    <option value="Đã đặt hàng">Đã đặt hàng</option>
                    <option value="Đang giao hàng">Đang giao hàng</option>
                    <option value="Đã nhận hàng">Đã nhận hàng</option>
                  </CustomSelect>
                </div>
                <div>
                  <label className="block font-bold mb-1">Hợp đồng</label>
                  <CustomSelect value={newPurchasingData.contractStatus} onChange={(e) => setNewPurchasingData({...newPurchasingData, contractStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                    <option value="Chưa ký">Chưa ký</option>
                    <option value="Đang trình duyệt">Đang trình duyệt</option>
                    <option value="Đã ký">Đã ký</option>
                  </CustomSelect>
                </div>
                <div>
                  <label className="block font-bold mb-1">Hóa đơn</label>
                  <CustomSelect value={newPurchasingData.invoiceStatus} onChange={(e) => setNewPurchasingData({...newPurchasingData, invoiceStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                    <option value="Chưa xuất">Chưa xuất</option>
                    <option value="Đang kiểm tra">Đang kiểm tra</option>
                    <option value="Đã xuất">Đã xuất</option>
                  </CustomSelect>
                </div>
              </div>
            </>
          )}
          <div>
            <label className="block font-bold mb-1">Ghi chú</label>
            <input type="text" placeholder="Nhập ghi chú (nếu có)" value={newPurchasingData.notes} onChange={(e) => setNewPurchasingData({...newPurchasingData, notes: e.target.value})} className="w-full border rounded-none p-2 bg-white text-xs" />
          </div>
          <div className="pt-3 border-t flex justify-end gap-2"><button type="button" onClick={() => { setIsNewPurchasingOpen(false); setParentPurchasingIdForNew(null); setIsCreatingSectionHeader(false); setNewPurchasingData({stt: '', content: '', unit: 'bộ', volumeContract: 0, volumeOrder: 0, unitPrice: 0, vatRate: 10, prepayPercent: 0, orderStatus: 'Chưa đặt hàng', contractStatus: 'Chưa ký', paymentDate: '', invoiceStatus: 'Chưa xuất', notes: ''}); }} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading}  className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50">{isCreatingSectionHeader ? 'Lưu Đầu Mục' : 'Thêm Hạng Mục'}</button></div>
        </form>
      </Modal>

      {/* Edit Purchasing Modal */}
      <Modal isOpen={!!editingPurchasing} onClose={() => setEditingPurchasing(null)} title="Cập nhật Hợp đồng Mua sắm">
        {editingPurchasing && (
          <form onSubmit={async (e) => {
            e.preventDefault();
            try {
              const contractVol = Number(editingPurchasing.volumeContract || 1);
              const unitPrice = Number(editingPurchasing.unitPrice || 0);
              const vat =
                editingPurchasing.vatRate !== undefined &&
                editingPurchasing.vatRate !== null &&
                String(editingPurchasing.vatRate).trim() !== ''
                  ? Number(editingPurchasing.vatRate)
                  : 10;
              const prepayPct = Number(editingPurchasing.prepayPercent || 0);

              const rawTotal = contractVol * unitPrice;
              const taxAmt = Math.round(rawTotal * (vat / 100));
              const totalAmt = Math.round(rawTotal + taxAmt);
              const prepayAmt = Math.round(totalAmt * prepayPct);
              const remainingAmt = totalAmt - prepayAmt;

              await handleUpdatePurchasingPlanSync(editingPurchasing.id, {
                ...editingPurchasing,
                vatRate: vat,
                vatAmount: taxAmt,
                totalAmount: totalAmt,
                prepayAmount: prepayAmt,
                remainingAmount: remainingAmt
              });
              setEditingPurchasing(null);
              triggerToast('Đã cập nhật Mua sắm thành công!', 'success');
            } catch (err: any) {
              triggerToast(err.message || 'Lỗi khi cập nhật mua sắm!', 'warning');
            }
          }} className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-bold mb-1">STT</label>
                <input type="text" disabled readOnly value={editingPurchasing.stt} className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50 text-slate-500 cursor-not-allowed" />
                <span className="mt-1 block text-[11px] text-slate-400">Đồng bộ từ tab Tiến độ</span>
              </div>
              <div className="col-span-2">
                <label className="block font-bold mb-1">Hạng mục mua sắm</label>
                <input type="text" disabled readOnly value={editingPurchasing.content} className="w-full border border-slate-200 rounded-lg p-2 font-bold bg-slate-50 text-slate-500 cursor-not-allowed" />
                <span className="mt-1 block text-[11px] text-slate-400">Đồng bộ từ tab Tiến độ</span>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-3">
              <div><label className="block font-bold mb-1">ĐVT</label><input type="text" value={editingPurchasing.unit} onChange={(e) => setEditingPurchasing({...editingPurchasing, unit: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div><label className="block font-bold mb-1">KL Hợp đồng</label><input type="number" step="any" value={editingPurchasing.volumeContract} onChange={(e) => setEditingPurchasing({...editingPurchasing, volumeContract: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div><label className="block font-bold mb-1">KL Đơn đặt</label><input type="number" step="any" value={editingPurchasing.volumeOrder} onChange={(e) => setEditingPurchasing({...editingPurchasing, volumeOrder: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div><label className="block font-bold mb-1">Đơn giá (đ)</label><input type="number" step="any" value={editingPurchasing.unitPrice} onChange={(e) => setEditingPurchasing({...editingPurchasing, unitPrice: (e.target.value as any)})} className="w-full border rounded-none p-2 font-bold bg-white" /></div>
            </div>
            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-2 rounded-none border">
              <div><label className="block font-bold mb-1">Thuế suất VAT (%)</label><input type="number" step="any" value={editingPurchasing.vatRate} onChange={(e) => setEditingPurchasing({...editingPurchasing, vatRate: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div><label className="block font-bold mb-1">Tỷ lệ Tạm ứng (%)</label><input type="number" step="any" min="0" max="100" value={editingPurchasing.prepayPercent ? Math.round(editingPurchasing.prepayPercent * 100) : ''} onChange={(e) => setEditingPurchasing({...editingPurchasing, prepayPercent: (e.target.value as any) / 100})} className="w-full border rounded-none p-2 bg-white" /></div>
            </div>
            <div>
              <label className="block font-bold mb-1">Ngày dự kiến có hàng</label>
              <input type="date" value={editingPurchasing.paymentDate || ''} onChange={(e) => setEditingPurchasing({...editingPurchasing, paymentDate: e.target.value})} className="w-full border rounded-none p-2 bg-white" />
            </div>
            {(() => {
              const editContractVol = Number(editingPurchasing.volumeContract || 0);
              const editOrderVol = Number(editingPurchasing.volumeOrder || 0);
              const editUnitPrice = Number(editingPurchasing.unitPrice || 0);
              const editVatRate = Number(editingPurchasing.vatRate || 0);
              const editPrepayPercent = Number(editingPurchasing.prepayPercent || 0);

              const editEffectiveVol = editOrderVol > 0 ? editOrderVol : editContractVol;
              const editRawTotal = editEffectiveVol * editUnitPrice;
              const editVatAmount = editRawTotal * (editVatRate / 100);
              const editTotalAmount = editRawTotal + editVatAmount;
              const editPrepayAmount = editTotalAmount * editPrepayPercent;
              const editRemainingAmount = editTotalAmount - editPrepayAmount;

              return (
                <div className="bg-slate-50 p-3 rounded-none border border-slate-200 space-y-1.5 text-[11px] font-sans tabular-nums text-slate-600 mt-2">
                  <div className="flex justify-between">
                    <span>Thành tiền (chưa VAT):</span>
                    <span className="font-bold text-slate-800">{editRawTotal.toLocaleString('vi-VN')} đ</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Thuế VAT ({editVatRate}%):</span>
                    <span className="font-bold text-slate-800">{editVatAmount.toLocaleString('vi-VN')} đ</span>
                  </div>
                  <div className="flex justify-between border-t pt-1 font-sans text-[13px] font-bold text-slate-900">
                    <span>Tổng tiền (có VAT):</span>
                    <span className="text-primary">{editTotalAmount.toLocaleString('vi-VN')} đ</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tiền Tạm ứng ({Math.round(editPrepayPercent * 100)}%):</span>
                    <span className="font-bold text-rose-600">{editPrepayAmount.toLocaleString('vi-VN')} đ</span>
                  </div>
                  <div className="flex justify-between border-t pt-1 font-sans text-[13px] font-bold text-slate-900">
                    <span>Còn lại phải trả:</span>
                    <span className="text-emerald-600">{editRemainingAmount.toLocaleString('vi-VN')} đ</span>
                  </div>
                </div>
              );
            })()}
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-bold mb-1">TT Đặt hàng</label>
                <CustomSelect value={editingPurchasing.orderStatus} onChange={(e) => setEditingPurchasing({...editingPurchasing, orderStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                  <option value="Chưa đặt hàng">Chưa đặt hàng</option>
                  <option value="Đã đặt hàng">Đã đặt hàng</option>
                  <option value="Đang giao hàng">Đang giao hàng</option>
                  <option value="Đã nhận hàng">Đã nhận hàng</option>
                </CustomSelect>
              </div>
              <div>
                <label className="block font-bold mb-1">Hợp đồng</label>
                <CustomSelect value={editingPurchasing.contractStatus} onChange={(e) => setEditingPurchasing({...editingPurchasing, contractStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                  <option value="Chưa ký">Chưa ký</option>
                  <option value="Đang trình duyệt">Đang trình duyệt</option>
                  <option value="Đã ký">Đã ký</option>
                </CustomSelect>
              </div>
              <div>
                <label className="block font-bold mb-1">Hóa đơn</label>
                <CustomSelect value={editingPurchasing.invoiceStatus} onChange={(e) => setEditingPurchasing({...editingPurchasing, invoiceStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                  <option value="Chưa xuất">Chưa xuất</option>
                  <option value="Đang kiểm tra">Đang kiểm tra</option>
                  <option value="Đã xuất">Đã xuất</option>
                </CustomSelect>
              </div>
            </div>
            <div>
              <label className="block font-bold mb-1">Ghi chú</label>
              <input type="text" placeholder="Nhập ghi chú (nếu có)" value={editingPurchasing.notes} onChange={(e) => setEditingPurchasing({...editingPurchasing, notes: e.target.value})} className="w-full border rounded-none p-2 bg-white text-xs" />
            </div>
            <div className="pt-3 border-t flex justify-end gap-2"><button type="button" onClick={() => setEditingPurchasing(null)} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading}  className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50">Cập nhật</button></div>
          </form>
        )}
      </Modal>

      {/* Modal Cấp / Nạp / Bù Quỹ Giao Diện Chuẩn (Thay thế window.prompt) */}
      <Modal
        isOpen={!!allocateModal?.isOpen}
        onClose={() => setAllocateModal(null)}
        title={`CẤP / NẠP / BÙ QUỸ CHO ${allocateModal?.name.toUpperCase()}`}
        size="md"
        zIndexClass="z-[10050]"
        requireConfirmOnClose={false}
      >
        {allocateModal && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (isSubmittingRef.current) return;
              const num = parseInt(allocateModal.amountInput.replace(/[,.]/g, ''), 10);
              if (isNaN(num) || num <= 0) {
                triggerToast('Vui lòng nhập số tiền hợp lệ (> 0)', 'warning');
                return;
              }

              isSubmittingRef.current = true;
              setIsSubmitting(true);
              try {
                const targetName = allocateModal.name;
                const adjustmentContent = targetName === 'DỰ ÁN' ? 'Quỹ Công Trình' : 'Cấp quỹ';
                await addExpense({
                  projectCode: selectedProject,
                  spenderName: targetName,
                  content: adjustmentContent,
                  description: allocateModal.notesInput || `Nạp quỹ cho ${targetName}`,
                  date: new Date().toISOString().split('T')[0],
                  quantity: 0,
                  unitPrice: 0,
                  taxAmount: 0,
                  totalAmount: 0,
                  incomeAmount: num,
                  balanceFund: num,
                  notes: user?.name || user?.username || 'Cấp quỹ'
                } as any);

                triggerToast(`Đã nạp thêm ${num.toLocaleString('vi-VN')} đ cho ${targetName} thành công!`, 'success');
                setAllocateModal(null);
              } catch (err: any) {
                triggerToast(err.message || 'Lỗi khi nạp quỹ!', 'warning');
              } finally {
                isSubmittingRef.current = false;
                setIsSubmitting(false);
              }
            }}
            className="space-y-4 text-xs text-slate-700"
          >
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-none flex items-center justify-between">
              <div>
                <div className="text-[11px] text-blue-700 font-medium">Người nhận / Quỹ:</div>
                <div className="text-sm font-extrabold text-blue-900">{allocateModal.name}</div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-blue-700 font-medium">Tổng quỹ đã nhận hiện tại:</div>
                <div className="text-sm font-bold text-slate-800">{allocateModal.currentFund.toLocaleString('vi-VN')} đ</div>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Số tiền nạp thêm (VNĐ) *
              </label>
              <input
                type="text"
                required
                autoFocus
                placeholder="VD: 5.000.000 hoặc 5000000"
                value={allocateModal.amountInput}
                onChange={(e) => {
                  const raw = e.target.value.replace(/\D/g, '');
                  const formatted = raw ? Number(raw).toLocaleString('vi-VN') : '';
                  setAllocateModal({ ...allocateModal, amountInput: formatted });
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-none text-sm font-bold text-slate-900 focus:ring-2 focus:ring-primary focus:outline-none bg-white"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1">Ghi chú / Diễn giải</label>
              <input
                type="text"
                value={allocateModal.notesInput}
                onChange={(e) => setAllocateModal({ ...allocateModal, notesInput: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-none text-xs bg-white focus:ring-2 focus:ring-primary focus:outline-none"
              />
            </div>

            {(() => {
              const allocNum = parseInt((allocateModal.amountInput || '').replace(/[,.]/g, ''), 10);
              const allocValidation = getMissingFields([
                { label: 'Dự án', valid: isNonEmptyString(selectedProject) },
                { label: 'Người nhận quỹ', valid: isNonEmptyString(allocateModal.name) },
                { label: 'Số tiền > 0', valid: isPositiveNumber(allocNum) },
              ]);
              return (
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                  {!allocValidation.canSubmit && (
                    <span className="text-[11px] text-[#DC2626] mr-auto">{allocValidation.summaryText}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setAllocateModal(null)}
                    className="px-4 py-1.5 rounded-none border border-slate-300 font-semibold hover:bg-slate-100 text-slate-600"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={!allocValidation.canSubmit || isSubmitting}
                    className="px-5 py-1.5 rounded-none bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-xs"
                  >
                    {isSubmitting ? 'Đang xử lý...' : 'Xác nhận nạp quỹ'}
                  </button>
                </div>
              );
            })()}
          </form>
        )}
      </Modal>

      {/* Modal Xác nhận Rút quỹ hoàn bù từ dự án khác khi âm quỹ */}
      <Modal
        isOpen={!!refundPrompt?.isOpen}
        onClose={() => setRefundPrompt(null)}
        title="XÁC NHẬN ĐIỀU CHUYỂN HOÀN QUỸ LIÊN DỰ ÁN"
        zIndexClass="z-[10050]"
        requireConfirmOnClose={false}
      >
        {refundPrompt && (
          <div className="space-y-4 text-xs text-slate-700">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-none text-amber-900 flex items-start gap-2.5">
              <span className="material-symbols-outlined text-amber-600 text-[20px] shrink-0 mt-0.5">warning</span>
              <div>
                <div className="font-bold text-sm">Quỹ tại dự án này không đủ (Số dư sẽ bị ÂM)</div>
                <div className="mt-1 leading-relaxed">
                  Nhân sự <strong>{refundPrompt.spenderName}</strong> không đủ số dư để chi <strong>{refundPrompt.expenseAmount.toLocaleString('vi-VN')} đ</strong> tại dự án hiện tại (do trước đây đã điều chuyển quỹ đi).
                </div>
              </div>
            </div>

            {refundPrompt.candidateProjects.length > 0 ? (
              <div className="space-y-2 border border-slate-200 rounded-none p-3 bg-slate-50/60">
                <div className="font-bold text-slate-800">
                  Dự án khác của {refundPrompt.spenderName} đang còn số dư có thể trích hoàn lại:
                </div>
                <div className="space-y-1.5">
                  {refundPrompt.candidateProjects.map((cp) => (
                    <label
                      key={cp.projectCode}
                      className="flex items-center justify-between p-2 rounded-none bg-white border border-slate-200 cursor-pointer hover:border-blue-300"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="sourceProject"
                          value={cp.projectCode}
                          checked={refundPrompt.selectedSourceProject === cp.projectCode}
                          onChange={(e) =>
                            setRefundPrompt({ ...refundPrompt, selectedSourceProject: e.target.value })
                          }
                          className="text-primary focus:ring-primary"
                        />
                        <span className="font-bold text-slate-900">{cp.projectName}</span>
                        <span className="font-sans tabular-nums text-slate-500 text-[11px]">({cp.projectCode})</span>
                      </div>
                      <div className="font-bold text-emerald-700">
                        Còn tồn: {cp.balance.toLocaleString('vi-VN')} đ
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-slate-500 italic p-2 bg-slate-50 rounded-none">
                Không tìm thấy dự án nào khác của nhân sự này còn số dư.
              </div>
            )}

            {/* BẮT BUỘC LIÊN HỆ XÁC NHẬN TRƯỚC VỚI NGƯỜI ĐÓ */}
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-none space-y-2">
              <div className="font-bold text-blue-900 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-blue-600 text-[16px]">support_agent</span>
                <span>Yêu cầu xác nhận từ người phụ trách:</span>
              </div>
              <p className="text-[11px] text-blue-800 leading-normal">
                Quy định hệ thống: Người lập chi phí <strong>bắt buộc phải liên hệ trao đổi trực tiếp</strong> và được sự đồng ý của <strong>{refundPrompt.spenderName}</strong> trước khi trích rút quỹ từ dự án khác.
              </p>
              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={refundPrompt.isConfirmedWithSpender}
                  onChange={(e) =>
                    setRefundPrompt({ ...refundPrompt, isConfirmedWithSpender: e.target.checked })
                  }
                  className="rounded text-primary focus:ring-primary w-4 h-4"
                />
                <span className="font-bold text-slate-900 text-xs">
                  [✓] Tôi đã liên hệ trao đổi và được {refundPrompt.spenderName} đồng ý trích quỹ
                </span>
              </label>
            </div>

            {(() => {
              const refundValidation = getMissingFields([
                { label: 'Dự án nguồn', valid: isNonEmptyString(refundPrompt.selectedSourceProject) },
                { label: 'Số tiền > 0', valid: isPositiveNumber(refundPrompt.expenseAmount) },
                { label: 'Xác nhận với người phụ trách', valid: !!refundPrompt.isConfirmedWithSpender },
              ]);
              return (
                <div className="pt-2 border-t border-slate-200 space-y-2">
                  {!refundValidation.canSubmit && (
                    <div className="text-[11px] text-[#DC2626]">{refundValidation.summaryText}</div>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={async () => {
                        if (isSubmittingRef.current) return;
                        isSubmittingRef.current = true;
                        setIsSubmitting(true);
                        try {
                          // Vẫn lưu chi phí (chấp nhận ghi âm, không rút quỹ)
                          const action = refundPrompt.pendingAction;
                          setRefundPrompt(null);
                          if (action) await action();
                        } finally {
                          isSubmittingRef.current = false;
                          setIsSubmitting(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-none border border-slate-300 font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Chỉ ghi chi (chấp nhận số dư âm)
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting || !refundValidation.canSubmit}
                      onClick={async () => {
                        if (isSubmittingRef.current) return;
                        isSubmittingRef.current = true;
                        setIsSubmitting(true);
                        try {
                          const srcProj = refundPrompt.selectedSourceProject;
                          const amount = refundPrompt.expenseAmount;
                          const spender = refundPrompt.spenderName;
                          const candidate = refundPrompt.candidateProjects.find(p => p.projectCode === srcProj);
                          const srcProjName = candidate?.projectName || srcProj;
                          const balBefore = candidate?.balance || 0;
                          const balAfter = balBefore - amount;

                          const curProjObj = projects.find(p => p.code === selectedProject);
                          const curProjName = curProjObj?.name || selectedProject;

                          // 1. Thực hiện chuyển rút hoàn quỹ từ Dự án nguồn về Dự án hiện tại kèm chú thích chi tiết
                          const noteSrc = `Rút ${amount.toLocaleString('vi-VN')} đ hoàn trả sang ${curProjName} (Số dư lúc rút: ${balBefore.toLocaleString('vi-VN')} đ, còn lại: ${balAfter.toLocaleString('vi-VN')} đ). Người lập: ${user?.name || user?.username || 'Hệ thống'} (Đã xác nhận với ${spender})`;
                          const noteDest = `Nhận rút quỹ hoàn trả từ ${srcProjName} số tiền ${amount.toLocaleString('vi-VN')} đ (Số dư DA nguồn lúc rút: ${balBefore.toLocaleString('vi-VN')} đ, còn lại: ${balAfter.toLocaleString('vi-VN')} đ). Người lập: ${user?.name || user?.username || 'Hệ thống'}`;

                          await handleExpenseTransferFund({
                            fromProjectCode: srcProj,
                            fromSpender: spender,
                            toProjectCode: selectedProject,
                            toSpender: spender,
                            amount: amount,
                            date: new Date().toISOString().split('T')[0],
                            fromNotes: noteSrc,
                            toNotes: noteDest,
                            notes: noteSrc
                          });

                          // 2. Thực hiện lưu phiếu chi
                          const action = refundPrompt.pendingAction;
                          setRefundPrompt(null);
                          if (action) await action();

                          triggerToast(`Đã tự động rút ${amount.toLocaleString('vi-VN')} đ hoàn bù quỹ thành công!`, 'success');
                        } catch (err: any) {
                          triggerToast(err.message || 'Lỗi khi rút hoàn quỹ!', 'warning');
                        } finally {
                          isSubmittingRef.current = false;
                          setIsSubmitting(false);
                        }
                      }}
                      className="px-4 py-1.5 rounded-none bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-xs"
                    >
                      {isSubmitting ? 'Đang xử lý...' : 'Rút quỹ hoàn trả & Lưu'}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* 3. Modal Chi Phí Công Trình */}
      <Modal isOpen={isNewExpenseOpen} onClose={() => setIsNewExpenseOpen(false)} title="Tạo Phiếu Chi Công trình mới">
        <form onSubmit={async (e) => {
          e.preventDefault();
          const qty = Number(newExpenseData.quantity || 1);
          const price = Number(newExpenseData.unitPrice || 0);
          const vat = Number((newExpenseData as any).vatAmount || (newExpenseData as any).taxAmount || 0);
          const rawTotal = qty * price;
          const vatAmt = vat > 0 ? (vat <= 100 ? (rawTotal * vat / 100) : vat) : 0;
          const total = Math.round(rawTotal + vatAmt);

          const contentNorm = String(newExpenseData.content || '').trim().toLowerCase();
          if ((contentNorm === 'cấp quỹ' || contentNorm === 'cap quy' || contentNorm === 'cấp quỹ trực tiếp' || contentNorm === 'quỹ công trình') && total > 0) {
            triggerToast('Nội dung "Cấp quỹ" phải nhập số tiền vào ô Thực thu (Đơn giá / Thành tiền phải bằng 0).', 'warning');
            return;
          }

          const spender = (newExpenseData.spenderName || '').trim();
          // Kiểm tra xem số dư hiện tại của nhân sự này tại dự án có bị âm không
          const currentSpenderBal = currentProjExpenses
            .filter(e => (e.spenderName || '').trim() === spender)
            .reduce((acc, cur) => acc + Number(cur.incomeAmount || 0) - Number(cur.totalAmount || 0), 0);

          const willBeOver = spender && spender !== 'DỰ ÁN' && (currentSpenderBal - total < 0);

          // Tìm các dự án khác của người này còn tồn quỹ dương
          const candidateProjects: Array<{ projectCode: string; projectName: string; balance: number }> = [];
          if (willBeOver) {
            const byOtherProj: Record<string, number> = {};
            expenses.forEach(e => {
              const pCode = (e.projectCode || (e as any).project_code || '').trim();
              if (pCode && pCode !== selectedProject && (e.spenderName || '').trim() === spender) {
                const bal = Number(e.incomeAmount || 0) - ( (e.content || '').toLowerCase() === 'quỹ' ? 0 : Number(e.totalAmount || 0) );
                byOtherProj[pCode] = (byOtherProj[pCode] || 0) + bal;
              }
            });
            Object.entries(byOtherProj).forEach(([pCode, bal]) => {
              if (bal > 0) {
                const pObj = projects.find(p => p.code === pCode || p.id === pCode);
                candidateProjects.push({
                  projectCode: pCode,
                  projectName: pObj?.name || pCode,
                  balance: bal
                });
              }
            });
          }

          const executeSaveExpense = async () => {
            try {
              await addExpense({
                projectCode: selectedProject,
                stt: newExpenseData.stt || String(currentProjExpenses.length + 1),
                date: newExpenseData.date || new Date().toISOString().split('T')[0],
                content: newExpenseData.content || 'Vật tư/ thiết bị',
                description: newExpenseData.description || '',
                spenderName: newExpenseData.spenderName || '',
                unit: newExpenseData.unit || '',
                quantity: qty,
                unitPrice: price,
                taxAmount: vat,
                totalAmount: total,
                incomeAmount: Number((newExpenseData as any).incomeAmount || 0),
                balanceFund: Number((newExpenseData as any).balanceFund || 0),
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
                    projectCode: selectedProject,
                    stt: String(currentProjExpenses.length + 2 + idx),
                    date: newExpenseData.date || new Date().toISOString().split('T')[0],
                    content: newExpenseData.content || 'Vật tư/ thiết bị',
                    description: item.description || '',
                    spenderName: newExpenseData.spenderName || '',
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
              setNewExpenseData({stt: '', date: new Date().toISOString().split('T')[0], content: 'Vật tư/ thiết bị', description: '', spenderName: '', unit: '', quantity: 1, unitPrice: 0, notes: '', invoiceUrl: ''});
              setAdditionalItems([]);
              triggerToast('Đã thêm Chi phí thành công!', 'success');
            } catch (err: any) {
              triggerToast(err.message || 'Lỗi khi thêm chi phí!', 'warning');
            }
          };

          // Nếu làm âm quỹ, hiển thị popup xác nhận ngay (dù có hay chưa có DA khác dương)
          if (willBeOver) {
            setRefundPrompt({
              isOpen: true,
              spenderName: spender,
              expenseAmount: total,
              candidateProjects,
              selectedSourceProject: candidateProjects[0]?.projectCode || '',
              isConfirmedWithSpender: false,
              pendingAction: executeSaveExpense
            });
            return;
          }

          if (isSubmittingRef.current) return;
          try {
            isSubmittingRef.current = true;
            setIsSubmitting(true);
            await executeSaveExpense();
            return;
          } catch (err) {
            return;
          } finally {
            isSubmittingRef.current = false;
            setIsSubmitting(false);
          }
        }} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block font-bold mb-1">Ngày chi *</label><input type="date" required value={newExpenseData.date} onChange={(e) => setNewExpenseData({...newExpenseData, date: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
            <div>
              <label className="block font-bold mb-1">Người phụ trách / Nguồn quỹ</label>
              <CustomSelect value={newExpenseData.spenderName || ''} onChange={(e) => setNewExpenseData({...newExpenseData, spenderName: e.target.value})} searchable={true} allowCustomInput={true} className="w-full border rounded-none p-2 bg-white text-xs">
  {expenseSpenderNames.map((name, i) => (
    <option key={i} value={name}>{name}</option>
  ))}
</CustomSelect>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">Loại nội dung</label>
              <CustomSelect value={newExpenseData.content} onChange={(e) => setNewExpenseData({...newExpenseData, content: e.target.value})} searchable={true} allowCustomInput={true} className="w-full border rounded-none p-2 bg-white text-xs">
  {expenseContentTypes.map((type, i) => (
    <option key={i} value={type}>{type}</option>
  ))}
</CustomSelect>
            </div>
            <div><label className="block font-bold mb-1">Diễn giải/ Chi tiết *</label><input type="text" required placeholder="VD: Mua keo non, tắc kê đan..." value={newExpenseData.description} onChange={(e) => setNewExpenseData({...newExpenseData, description: e.target.value})} className="w-full border rounded-none p-2 font-bold bg-white" /></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block font-bold mb-1">ĐVT</label><input type="text" value={newExpenseData.unit} onChange={(e) => setNewExpenseData({...newExpenseData, unit: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
            <div><label className="block font-bold mb-1">Số lượng</label><input type="number" step="any" value={newExpenseData.quantity === 0 || (newExpenseData.quantity as any) === '0' ? '' : newExpenseData.quantity} onChange={(e) => setNewExpenseData({...newExpenseData, quantity: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 bg-white" placeholder="0" /></div>
            <div><label className="block font-bold mb-1">Đơn giá (đ)</label><input type="number" step="any" value={newExpenseData.unitPrice === 0 || (newExpenseData.unitPrice as any) === '0' ? '' : newExpenseData.unitPrice} onChange={(e) => setNewExpenseData({...newExpenseData, unitPrice: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any})} className="w-full border rounded-none p-2 font-bold bg-white" placeholder="0" /></div>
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
            <button type="button" onClick={() => setAdditionalItems([...additionalItems, { description: '', unit: '', quantity: 1, unitPrice: 0, taxAmount: 0, incomeAmount: 0 }])} className="flex items-center gap-1 text-primary hover:text-blue-700 font-bold text-xs bg-blue-50 px-3 py-1.5 rounded-none w-fit">
              <span className="material-symbols-outlined text-[16px]">add</span> Thêm thiết bị khác
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div><label className="block font-bold mb-1">VAT (%)</label><input type="number" step="any" value={(newExpenseData as any).vatAmount === 0 || (newExpenseData as any).vatAmount === '0' ? '' : (newExpenseData as any).vatAmount} onChange={(e) => setNewExpenseData({...newExpenseData, vatAmount: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any} as any)} className="w-full border rounded-none p-2 bg-white" placeholder="0" /></div>
            <div><label className="block font-bold mb-1">Thực thu (đ)</label><input type="number" step="any" value={(newExpenseData as any).incomeAmount === 0 || (newExpenseData as any).incomeAmount === '0' ? '' : (newExpenseData as any).incomeAmount} onChange={(e) => setNewExpenseData({...newExpenseData, incomeAmount: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any} as any)} className="w-full border rounded-none p-2 bg-white" placeholder="0" /></div>

          </div>
          {(() => {
            const liveQty = Number(newExpenseData.quantity || 0);
            const livePrice = Number(newExpenseData.unitPrice || 0);
            const liveVat = Number((newExpenseData as any).vatAmount || (newExpenseData as any).taxAmount || 0);
            const liveRaw = liveQty * livePrice;
            const liveVatAmt = liveVat > 0 ? (liveVat <= 100 ? (liveRaw * liveVat / 100) : liveVat) : 0;
            const liveTotal = Math.round(liveRaw + liveVatAmt);
            return (
              <div className="bg-slate-50 p-3 rounded-none border border-slate-200 flex justify-between text-[13px] font-bold">
                <span className="text-slate-600">Thành tiền tự động:</span>
                <span className="text-rose-600">{liveTotal.toLocaleString('vi-VN')} đ</span>
              </div>
            );
          })()}
          <div>
            <ImageUpload
              label="Ảnh Hóa đơn / Chứng từ (Cho phép chọn nhiều tệp)"
              multiple={true}
              value={newExpenseData.invoiceUrl}
              onChange={(urls) => {
                const arr = Array.isArray(urls) ? urls : parseInvoiceUrls(urls);
                setNewExpenseData({ ...newExpenseData, invoiceUrl: serializeInvoiceUrls(arr) });
              }}
            />
          </div>
          <div><label className="block font-bold mb-1">Ghi chú</label><input type="text" value={newExpenseData.notes} onChange={(e) => setNewExpenseData({...newExpenseData, notes: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
          {(() => {
            const liveQty = Number(newExpenseData.quantity || 0);
            const livePrice = Number(newExpenseData.unitPrice || 0);
            const liveVat = Number((newExpenseData as any).vatAmount || (newExpenseData as any).taxAmount || 0);
            const liveRaw = liveQty * livePrice;
            const liveVatAmt = liveVat > 0 ? (liveVat <= 100 ? (liveRaw * liveVat / 100) : liveVat) : 0;
            const liveTotal = Math.round(liveRaw + liveVatAmt);
            const cNorm = String(newExpenseData.content || '').trim().toLowerCase();
            const isFundType = cNorm === 'cấp quỹ' || cNorm === 'cap quy' || cNorm === 'cấp quỹ trực tiếp' || cNorm === 'quỹ công trình';
            const liveIncome = Number((newExpenseData as any).incomeAmount || 0);
            const newExpVal = getMissingFields([
              { label: 'Ngày chi', valid: isNonEmptyString(newExpenseData.date) },
              { label: 'Nội dung chi', valid: isNonEmptyString(newExpenseData.content) },
              { label: 'Người chi', valid: isNonEmptyString(newExpenseData.spenderName) },
              { label: isFundType ? 'Thực thu > 0' : 'Thành tiền > 0', valid: isFundType ? isPositiveNumber(liveIncome) : isPositiveNumber(liveTotal) },
            ]);
            return (
              <div className="pt-3 border-t flex items-center justify-end gap-2">
                {!newExpVal.canSubmit && (
                  <span className="text-[11px] text-[#DC2626] mr-auto">{newExpVal.summaryText}</span>
                )}
                <button type="button" onClick={() => { setIsNewExpenseOpen(false); setAdditionalItems([]); }} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button>
                <button type="submit" disabled={!newExpVal.canSubmit || loading || isSubmitting} className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50 disabled:cursor-not-allowed">{isSubmitting ? 'Đang xử lý...' : 'Lưu phiếu chi'}</button>
              </div>
            );
          })()}
        </form>
      </Modal>

      {/* Edit Expense Modal */}
      <Modal isOpen={!!editingExpense} onClose={() => setEditingExpense(null)} title="Cập nhật Phiếu Chi Công trình">
        {editingExpense && (
          <form onSubmit={async (e) => { 
            e.preventDefault();
            if (isSubmittingRef.current) return;
            isSubmittingRef.current = true;
            setIsSubmitting(true);
            try {
              const qty = Number(editingExpense.quantity || 1);
              const price = Number(editingExpense.unitPrice || 0);
              const vat = Number(editingExpense.taxAmount || 0);
              const rawTotal = qty * price;
              const vatAmt = vat > 0 ? (vat <= 100 ? (rawTotal * vat / 100) : vat) : 0;
              const total = Math.round(rawTotal + vatAmt);
              const editContentNorm = String(editingExpense.content || '').trim().toLowerCase();
              if ((editContentNorm === 'cấp quỹ' || editContentNorm === 'cap quy' || editContentNorm === 'cấp quỹ trực tiếp' || editContentNorm === 'quỹ công trình') && total > 0) {
                triggerToast('Nội dung "Cấp quỹ" phải nhập số tiền vào ô Thực thu (Đơn giá / Thành tiền phải bằng 0).', 'warning');
                return;
              }

              const cleanDate = formatDateForInput(editingExpense.date) || new Date().toISOString().split('T')[0];
              await updateExpense(editingExpense.id, {
                id: editingExpense.id,
                projectCode: editingExpense.projectCode || selectedProject,
                stt: String(editingExpense.stt || ''),
                date: cleanDate,
                content: editingExpense.content || '',
                description: editingExpense.description || '',
                spenderName: editingExpense.spenderName || '',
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
                    projectCode: selectedProject,
                    stt: String(currentProjExpenses.length + 1 + idx),
                    date: cleanDate,
                    content: editingExpense.content || 'Vật tư/ thiết bị',
                    description: item.description || '',
                    spenderName: editingExpense.spenderName || '',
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
              triggerToast('Đã cập nhật Chi phí thành công!', 'success');
            } catch (err: any) {
              triggerToast(err.message || 'Lỗi khi cập nhật chi phí!', 'warning');
            } finally {
              isSubmittingRef.current = false;
              setIsSubmitting(false);
            }
          }} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-bold mb-1">Ngày chi *</label><input type="date" required value={formatDateForInput(editingExpense.date)} onChange={(e) => setEditingExpense({...editingExpense, date: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div>
                <label className="block font-bold mb-1">Người phụ trách / Nguồn quỹ</label>
                <CustomSelect value={editingExpense.spenderName || ''} onChange={(e) => setEditingExpense({...editingExpense, spenderName: e.target.value})} searchable={true} allowCustomInput={true} className="w-full border rounded-none p-2 bg-white text-xs">
  {expenseSpenderNames.map((name, i) => (
    <option key={i} value={name}>{name}</option>
  ))}
</CustomSelect>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">Loại nội dung</label>
                <CustomSelect value={editingExpense.content} onChange={(e) => setEditingExpense({...editingExpense, content: e.target.value})} searchable={true} allowCustomInput={true} className="w-full border rounded-none p-2 bg-white text-xs">
  {expenseContentTypes.map((type, i) => (
    <option key={i} value={type}>{type}</option>
  ))}
</CustomSelect>
              </div>
              <div><label className="block font-bold mb-1">Diễn giải/ Chi tiết *</label><input type="text" required value={editingExpense.description} onChange={(e) => setEditingExpense({...editingExpense, description: e.target.value})} className="w-full border rounded-none p-2 font-bold bg-white" /></div>
            </div>
            {(() => {
              const isExpenseAmountLocked = Boolean(
                editingExpense.fundRequestId ||
                editingExpense.invoiceUrl ||
                /\[(FUND_ID|YCTT|YCMH):/i.test(String(editingExpense.notes || ''))
              );
              return (
                <>
                  {isExpenseAmountLocked && (
                    <div className="px-3 py-2 rounded-none bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                      Khoản chi đã liên kết phiếu Quỹ / YCTT / YCMH hoặc đã có chứng từ UNC/hóa đơn — khóa chỉnh sửa số lượng, đơn giá và số tiền.
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-3">
                    <div><label className="block font-bold mb-1">ĐVT</label><input type="text" value={editingExpense.unit} onChange={(e) => setEditingExpense({...editingExpense, unit: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
                    <div><label className="block font-bold mb-1">Số lượng</label><input type="number" step="any" disabled={isExpenseAmountLocked} readOnly={isExpenseAmountLocked} value={editingExpense.quantity === 0 || (editingExpense.quantity as any) === '0' ? '' : editingExpense.quantity} onChange={(e) => { if (!isExpenseAmountLocked) setEditingExpense({...editingExpense, quantity: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any}); }} className={`w-full border rounded-none p-2 ${isExpenseAmountLocked ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white'}`} placeholder="0" /></div>
                    <div><label className="block font-bold mb-1">Đơn giá</label><input type="number" step="any" disabled={isExpenseAmountLocked} readOnly={isExpenseAmountLocked} value={editingExpense.unitPrice === 0 || (editingExpense.unitPrice as any) === '0' ? '' : editingExpense.unitPrice} onChange={(e) => { if (!isExpenseAmountLocked) setEditingExpense({...editingExpense, unitPrice: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any}); }} className={`w-full border rounded-none p-2 font-bold ${isExpenseAmountLocked ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white'}`} placeholder="0" /></div>
                  </div>
                </>
              );
            })()}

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
            <button type="button" onClick={() => setAdditionalItems([...additionalItems, { description: '', unit: '', quantity: 1, unitPrice: 0, taxAmount: 0, incomeAmount: 0 }])} className="flex items-center gap-1 text-primary hover:text-blue-700 font-bold text-xs bg-blue-50 px-3 py-1.5 rounded-none w-fit">
              <span className="material-symbols-outlined text-[16px]">add</span> Thêm thiết bị khác
            </button>
          </div>

            {(() => {
              const isExpenseAmountLocked = Boolean(
                editingExpense.fundRequestId ||
                editingExpense.invoiceUrl ||
                /\[(FUND_ID|YCTT|YCMH):/i.test(String(editingExpense.notes || ''))
              );
              return (
                <div className="grid grid-cols-3 gap-3">
                  <div><label className="block font-bold mb-1">VAT (%)</label><input type="number" step="any" disabled={isExpenseAmountLocked} readOnly={isExpenseAmountLocked} value={editingExpense.taxAmount === 0 || (editingExpense.taxAmount as any) === '0' ? '' : editingExpense.taxAmount} onChange={(e) => { if (!isExpenseAmountLocked) setEditingExpense({...editingExpense, taxAmount: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any}); }} className={`w-full border rounded-none p-2 ${isExpenseAmountLocked ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white'}`} placeholder="0" /></div>
                  <div><label className="block font-bold mb-1">Thực thu (đ)</label><input type="number" step="any" disabled={isExpenseAmountLocked} readOnly={isExpenseAmountLocked} value={editingExpense.incomeAmount === 0 || (editingExpense.incomeAmount as any) === '0' ? '' : editingExpense.incomeAmount} onChange={(e) => { if (!isExpenseAmountLocked) setEditingExpense({...editingExpense, incomeAmount: e.target.value === '' ? '' as any : e.target.value.replace(/^0+(?=\d)/, '') as any}); }} className={`w-full border rounded-none p-2 ${isExpenseAmountLocked ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-white'}`} placeholder="0" /></div>
                </div>
              );
            })()}
            {(() => {
              const editQty = Number(editingExpense.quantity || 0);
              const editPrice = Number(editingExpense.unitPrice || 0);
              const editVat = Number(editingExpense.taxAmount || 0);
              const editRaw = editQty * editPrice;
              const editVatAmt = editVat > 0 ? (editVat <= 100 ? (editRaw * editVat / 100) : editVat) : 0;
              const editTotal = Math.round(editRaw + editVatAmt);
              return (
                <div className="bg-slate-50 p-3 rounded-none border border-slate-200 flex justify-between text-[13px] font-bold">
                  <span className="text-slate-600">Thành tiền tự động:</span>
                  <span className="text-rose-600">{editTotal.toLocaleString('vi-VN')} đ</span>
                </div>
              );
            })()}
            <div>
              <ImageUpload
                label="Ảnh Hóa đơn / Chứng từ (Cho phép chọn nhiều tệp)"
                multiple={true}
                value={editingExpense.invoiceUrl}
                onChange={(urls) => {
                  const arr = Array.isArray(urls) ? urls : parseInvoiceUrls(urls);
                  setEditingExpense({ ...editingExpense, invoiceUrl: serializeInvoiceUrls(arr) });
                }}
              />
            </div>
            <div><label className="block font-bold mb-1">Ghi chú</label><input type="text" value={editingExpense.notes} onChange={(e) => setEditingExpense({...editingExpense, notes: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
            {(() => {
              const eQty = Number(editingExpense.quantity || 0);
              const ePrice = Number(editingExpense.unitPrice || 0);
              const eVat = Number(editingExpense.taxAmount || 0);
              const eRaw = eQty * ePrice;
              const eVatAmt = eVat > 0 ? (eVat <= 100 ? (eRaw * eVat / 100) : eVat) : 0;
              const eTotal = Math.round(eRaw + eVatAmt);
              const eNorm = String(editingExpense.content || '').trim().toLowerCase();
              const isEditFundType = eNorm === 'cấp quỹ' || eNorm === 'cap quy' || eNorm === 'cấp quỹ trực tiếp' || eNorm === 'quỹ công trình';
              const eIncome = Number(editingExpense.incomeAmount || 0);
              const editExpVal = getMissingFields([
                { label: 'Ngày chi', valid: isNonEmptyString(editingExpense.date) },
                { label: 'Nội dung chi', valid: isNonEmptyString(editingExpense.content) },
                { label: 'Người chi', valid: isNonEmptyString(editingExpense.spenderName) },
                { label: isEditFundType ? 'Thực thu > 0' : 'Thành tiền > 0', valid: isEditFundType ? isPositiveNumber(eIncome) : isPositiveNumber(eTotal) },
              ]);
              return (
                <div className="pt-3 border-t flex items-center justify-end gap-2">
                  {!editExpVal.canSubmit && (
                    <span className="text-[11px] text-[#DC2626] mr-auto">{editExpVal.summaryText}</span>
                  )}
                  <button type="button" onClick={() => { setEditingExpense(null); setAdditionalItems([]); }} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button>
                  <button type="submit" disabled={!editExpVal.canSubmit || loading || isSubmitting} className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50 disabled:cursor-not-allowed">{isSubmitting ? 'Đang xử lý...' : 'Lưu thay đổi'}</button>
                </div>
              );
            })()}
          </form>
        )}
      </Modal>

      {/* 4. Modal Lương Công Nhật */}
      <Modal isOpen={isNewLaborOpen} onClose={() => setIsNewLaborOpen(false)} title="Thêm Phiếu thanh toán Lương Công nhật mới">
        <form onSubmit={async (e) => {
          e.preventDefault();
          try {
            const qty = Number(newLaborData.quantity || 1);
            const price = Number(newLaborData.unitPrice || 0);
            const total = qty * price;
            const cleanDate = formatDateForInput(newLaborData.date) || new Date().toISOString().split('T')[0];

            await addLaborPayroll({
              projectCode: selectedProject,
              stt: newLaborData.stt || String(currentProjLabor.length + 1),
              date: cleanDate,
              content: newLaborData.content || 'TT tiền công',
              description: newLaborData.description || 'Lương thợ điện',
              unit: newLaborData.unit || 'Công',
              quantity: qty,
              unitPrice: price,
              totalAmount: total,
              workerName: (newLaborData as any).workerName || '',
              bankAccount: newLaborData.bankAccount || '',
              bankInfo: newLaborData.bankInfo || '',
              idCardFrontUrl: newLaborData.idCardFrontUrl || '',
              idCardBackUrl: newLaborData.idCardBackUrl || '',
              paymentStatus: newLaborData.paymentStatus || 'Chưa thanh toán',
              notes: newLaborData.notes || ''
            });
            setIsNewLaborOpen(false);
            setNewLaborData({stt: '', date: new Date().toISOString().split('T')[0], content: 'TT tiền công', description: 'Lương thợ điện', unit: 'Công', quantity: 1, unitPrice: 500000, bankAccount: '', bankInfo: '', idCardFrontUrl: '', idCardBackUrl: '', paymentStatus: 'Chưa thanh toán', notes: ''});
            triggerToast('Đã thêm Lương công nhật thành công!', 'success');
          } catch (err: any) {
            triggerToast(err.message || 'Lỗi khi thêm lương công nhật!', 'warning');
          }
        }} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block font-bold mb-1">Ngày chấm công *</label><input type="date" required value={newLaborData.date || new Date().toISOString().split('T')[0]} onChange={(e) => setNewLaborData({...newLaborData, date: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
            <div><label className="block font-bold mb-1">Loại thanh toán</label><CustomSelect value={newLaborData.content} onChange={(e) => setNewLaborData({...newLaborData, content: e.target.value})} searchable={true} allowCustomInput={true} placeholder="" className="w-full border rounded-none p-2 bg-white text-xs">
    {laborContents.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}
  </CustomSelect></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block font-bold mb-1">Họ tên *</label><CustomSelect value={(newLaborData as any).workerName || ''} onChange={(e) => setNewLaborData({...newLaborData, workerName: e.target.value} as any)} searchable={true} allowCustomInput={true} placeholder="VD: Nguyễn Văn A" className="w-full border rounded-none p-2 bg-white font-bold text-xs">{laborWorkerNames.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}</CustomSelect></div>
            <div><label className="block font-bold mb-1">Diễn giải / Chức danh *</label><CustomSelect value={newLaborData.description} onChange={(e) => setNewLaborData({...newLaborData, description: e.target.value})} searchable={true} allowCustomInput={true} placeholder="VD: Lương thợ điện, Lương phụ hồ..." className="w-full border rounded-none p-2 bg-white text-xs">{laborDescriptions.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}</CustomSelect></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block font-bold mb-1">ĐVT</label><CustomSelect value={newLaborData.unit} onChange={(e) => setNewLaborData({...newLaborData, unit: e.target.value})} searchable={true} allowCustomInput={true} placeholder="" className="w-full border rounded-none p-2 bg-white text-xs">
    {laborUnits.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}
  </CustomSelect></div>
            <div><label className="block font-bold mb-1">Số công/Số lượng</label><input type="number" step="0.5" value={newLaborData.quantity} onChange={(e) => setNewLaborData({...newLaborData, quantity: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
            <div><label className="block font-bold mb-1">Đơn giá công nhật (đ)</label><input type="text" value={newLaborData.unitPrice?.toLocaleString('vi-VN') || ''} onChange={(e) => setNewLaborData({...newLaborData, unitPrice: Number(e.target.value.replace(/[^0-9]/g, ''))})} className="w-full border rounded-none p-2 font-bold bg-white text-right text-primary" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3 bg-slate-50 p-2 rounded-none border">
            <div><label className="block font-bold mb-1">Số tài khoản ngân hàng</label><CustomSelect value={newLaborData.bankAccount} onChange={(e) => setNewLaborData({...newLaborData, bankAccount: e.target.value})} searchable={true} allowCustomInput={true} placeholder="0919996466 - BIDV" className="w-full border rounded-none p-2 bg-white text-xs">
    {laborBankAccounts.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}
  </CustomSelect></div>
            <div><label className="block font-bold mb-1">Tên chủ tài khoản *</label><CustomSelect value={newLaborData.bankInfo} onChange={(e) => setNewLaborData({...newLaborData, bankInfo: e.target.value})} searchable={true} allowCustomInput={true} placeholder="VD: Nguyễn Chí Công" className="w-full border rounded-none p-2 bg-white font-bold text-xs">{laborBankInfos.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}</CustomSelect></div>
          </div>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <ImageUpload
                label="Ảnh CCCD (Tải lên cả 2 mặt)"
                multiple={true}
                value={[newLaborData.idCardFrontUrl, newLaborData.idCardBackUrl].filter(Boolean) as string[]}
                onChange={(urls) => {
                  const urlArray = Array.isArray(urls) ? urls : [urls];
                  setNewLaborData({...newLaborData, idCardFrontUrl: urlArray[0] || '', idCardBackUrl: urlArray[1] || ''});
                }}
              />
            </div>
          </div>
          <div>
            <label className="block font-bold mb-1">Tình trạng thanh toán</label>
            <CustomSelect value={newLaborData.paymentStatus} onChange={(e) => setNewLaborData({...newLaborData, paymentStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
              <option value="Chưa thanh toán">Chưa thanh toán</option>
              <option value="Đã thanh toán">Đã thanh toán</option>
            </CustomSelect>
          </div>
          <div className="pt-3 border-t flex justify-end gap-2"><button type="button" onClick={() => setIsNewLaborOpen(false)} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading}  className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50">Lưu</button></div>
        </form>
      </Modal>

      {/* Edit Labor Modal */}
      <Modal isOpen={!!editingLabor} onClose={() => setEditingLabor(null)} title="Cập nhật Thông tin Lương Công nhật">
        {editingLabor && (
          <form onSubmit={async (e) => {
            e.preventDefault();
            try {
              const qty = Number(editingLabor.quantity || 1);
              const price = Number(editingLabor.unitPrice || 0);
              const total = qty * price;
              const cleanDate = formatDateForInput(editingLabor.date) || new Date().toISOString().split('T')[0];

              await updateLaborPayroll(editingLabor.id, {
                ...editingLabor,
                date: cleanDate,
                workerName: editingLabor.workerName || '',
                totalAmount: total,
                notes: editingLabor.notes || ''
              });
              setEditingLabor(null);
              triggerToast('Đã cập nhật Lương công nhật thành công!', 'success');
            } catch (err: any) {
              triggerToast(err.message || 'Lỗi khi cập nhật lương công nhật!', 'warning');
            }
          }} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-bold mb-1">Ngày làm *</label><input type="date" required value={formatDateForInput(editingLabor.date) || new Date().toISOString().split('T')[0]} onChange={(e) => setEditingLabor({...editingLabor, date: e.target.value})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div><label className="block font-bold mb-1">Loại thanh toán</label><CustomSelect value={editingLabor.content} onChange={(e) => setEditingLabor({...editingLabor, content: e.target.value})} searchable={true} allowCustomInput={true} placeholder="" className="w-full border rounded-none p-2 bg-white text-xs">
    {laborContents.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}
  </CustomSelect></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-bold mb-1">Họ tên *</label><CustomSelect value={editingLabor.workerName || ''} onChange={(e) => setEditingLabor({...editingLabor, workerName: e.target.value})} searchable={true} allowCustomInput={true} placeholder="VD: Nguyễn Văn A" className="w-full border rounded-none p-2 bg-white font-bold text-xs">{laborWorkerNames.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}</CustomSelect></div>
              <div><label className="block font-bold mb-1">Diễn giải/ Chức vụ *</label><CustomSelect value={editingLabor.description} onChange={(e) => setEditingLabor({...editingLabor, description: e.target.value})} searchable={true} allowCustomInput={true} placeholder="VD: Lương thợ điện, Lương phụ hồ..." className="w-full border rounded-none p-2 bg-white text-xs">{laborDescriptions.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}</CustomSelect></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><label className="block font-bold mb-1">ĐVT</label><CustomSelect value={editingLabor.unit} onChange={(e) => setEditingLabor({...editingLabor, unit: e.target.value})} searchable={true} allowCustomInput={true} placeholder="" className="w-full border rounded-none p-2 bg-white text-xs">
    {laborUnits.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}
  </CustomSelect></div>
              <div><label className="block font-bold mb-1">Số công</label><input type="number" step="0.5" value={editingLabor.quantity} onChange={(e) => setEditingLabor({...editingLabor, quantity: (e.target.value as any)})} className="w-full border rounded-none p-2 bg-white" /></div>
              <div><label className="block font-bold mb-1">Đơn giá</label><input type="text" value={editingLabor.unitPrice?.toLocaleString('vi-VN') || ''} onChange={(e) => setEditingLabor({...editingLabor, unitPrice: Number(e.target.value.replace(/[^0-9]/g, ''))})} className="w-full border rounded-none p-2 font-bold bg-white text-right text-primary" /></div>
            </div>
            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-2 rounded-none border">
              <div><label className="block font-bold mb-1">Số tài khoản</label><CustomSelect value={editingLabor.bankAccount} onChange={(e) => setEditingLabor({...editingLabor, bankAccount: e.target.value})} searchable={true} allowCustomInput={true} placeholder="" className="w-full border rounded-none p-2 bg-white text-xs">{laborBankAccounts.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}</CustomSelect></div>
              <div><label className="block font-bold mb-1">Người nhận *</label><CustomSelect value={editingLabor.bankInfo} onChange={(e) => setEditingLabor({...editingLabor, bankInfo: e.target.value})} searchable={true} allowCustomInput={true} placeholder="" className="w-full border rounded-none p-2 bg-white font-bold text-xs">{laborBankInfos.map((opt, i) => (<option key={i} value={opt}>{opt}</option>))}</CustomSelect></div>
            </div>
            <div className="grid grid-cols-1 gap-3">
              <div>
                <ImageUpload
                  label="Ảnh CCCD (Tải lên cả 2 mặt)"
                  multiple={true}
                  value={[editingLabor.idCardFrontUrl, editingLabor.idCardBackUrl].filter(Boolean) as string[]}
                  onChange={(urls) => {
                    const urlArray = Array.isArray(urls) ? urls : [urls];
                    setEditingLabor({...editingLabor, idCardFrontUrl: urlArray[0] || '', idCardBackUrl: urlArray[1] || ''});
                  }}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">Tình trạng thanh toán</label>
                <CustomSelect value={editingLabor.paymentStatus} onChange={(e) => setEditingLabor({...editingLabor, paymentStatus: e.target.value})} className="w-full border rounded-none p-2 bg-white">
                  <option value="Chưa thanh toán">Chưa thanh toán</option>
                  <option value="Đã thanh toán">Đã thanh toán</option>
                </CustomSelect>
              </div>
              <div>
                <label className="block font-bold mb-1">Ghi chú</label>
                <input type="text" value={editingLabor.notes || ''} onChange={(e) => setEditingLabor({...editingLabor, notes: e.target.value})} className="w-full border rounded-none p-2 bg-white" placeholder="Ghi chú thêm..." />
              </div>
            </div>
            <div className="pt-3 border-t flex justify-end gap-2"><button type="button" onClick={() => setEditingLabor(null)} className="px-4 py-1.5 border rounded-none font-semibold hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading}  className="px-5 py-1.5 bg-primary text-white rounded-none font-bold disabled:opacity-50">Lưu cập nhật</button></div>
          </form>
        )}
      </Modal>
      <Toast show={toastState.show} message={toastState.message} type={toastState.type} />

      {/* Confirm dialog: tạo Công việc từ hạng mục PL01 */}
      {showCreateTaskConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fadeIn">
          <div className="bg-surface rounded-none shadow-2xl border border-outline-variant w-full max-w-md overflow-hidden flex flex-col">
            {/* Modal Header */}
            <div className="p-4 bg-surface-container-low border-b border-outline-variant flex justify-between items-center">
              <h3 className="text-lg font-bold text-primary flex items-center gap-2">
                <span className="material-symbols-outlined">add_task</span>
                Tạo Công việc từ hạng mục vừa nhập?
              </h3>
              <button
                onClick={() => { setShowCreateTaskConfirm(false); setPendingTaskItems([]); }}
                className="p-1 text-outline hover:text-on-surface hover:bg-surface-container-high rounded transition-colors"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 overflow-y-auto flex-1">
              <p className="text-body-md text-on-surface-variant leading-relaxed">
                Hệ thống vừa nhập <strong className="text-primary font-semibold">{pendingTaskItems.length} hạng mục</strong> từ phụ lục PL01 vào Kế hoạch Vật tư & Mua sắm.
              </p>
              <p className="text-body-md text-on-surface-variant leading-relaxed mt-2">
                Bạn có muốn tự động đồng bộ tạo <strong className="text-primary font-semibold">{pendingTaskItems.length} Công việc</strong> tương ứng trong tab <strong className="text-on-surface font-semibold">Quản lý Công việc</strong> không?
              </p>
            </div>

            {/* Modal Actions */}
            <div className="p-4 bg-surface-container-low border-t border-outline-variant flex justify-end gap-3">
              <button
                onClick={() => { setShowCreateTaskConfirm(false); setPendingTaskItems([]); }}
                className="px-4 py-2 border border-outline text-outline hover:text-on-surface hover:bg-surface-container-high rounded transition-colors font-medium text-sm"
              >
                Không, bỏ qua
              </button>
              <button
                onClick={() => {
                  addTasksBatch(pendingTaskItems);
                  setShowCreateTaskConfirm(false);
                  setPendingTaskItems([]);
                  triggerToast(`Đã tạo ${pendingTaskItems.length} Công việc từ phụ lục PL01!`, 'success');
                }}
                className="px-4 py-2 bg-secondary-container text-white hover:opacity-90 rounded transition-opacity font-bold text-sm flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-sm">done</span>
                Có, tạo Công việc
              </button>
            </div>
          </div>

        </div>
      )}

      <datalist id="expense-content-types">
        {expenseContentTypes.map((type, i) => (
          <option key={i} value={type} />
        ))}
      </datalist>

      <datalist id="spender-names">
        {expenseSpenderNames.map((name, i) => (
          <option key={i} value={name} />
        ))}
      </datalist>

      {historyExpense && (
        <Modal isOpen={!!historyExpense} onClose={() => setHistoryExpense(null)} title="LỊCH SỬ GIAO DỊCH / CHI PHÍ" size="xl">
          <div className="p-4 space-y-4">
            <div className="bg-slate-50 p-3.5 rounded-none border border-slate-200 text-xs flex flex-wrap gap-4 justify-between items-center">
              <div>
                <span className="text-slate-500 font-medium">Nội dung / Diễn giải: </span>
                <span className="font-bold text-slate-800">{historyExpense.content || historyExpense.workerName || '-'}</span>
                {historyExpense.description && <span className="text-slate-600 font-normal"> - {historyExpense.description}</span>}
              </div>
              <div>
                <span className="text-slate-500 font-medium">Người phụ trách / Nhận: </span>
                <span className="font-bold text-blue-700">{historyExpense.spenderName || historyExpense.workerName || 'DỰ ÁN'}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-blue-50/70 rounded-none border border-blue-100 text-center">
                <div className="text-slate-500 text-[11px] mb-1">Số lượng & ĐVT</div>
                <div className="font-bold text-blue-900 text-sm">{historyExpense.quantity || 1} {historyExpense.unit || ''}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-none border border-slate-200 text-center">
                <div className="text-slate-500 text-[11px] mb-1">Đơn giá</div>
                <div className="font-bold text-slate-800 text-sm">{(historyExpense.unitPrice || 0).toLocaleString('vi-VN')} đ</div>
              </div>
              <div className="p-3 bg-amber-50/70 rounded-none border border-amber-100 text-center">
                <div className="text-slate-500 text-[11px] mb-1">Thuế VAT</div>
                <div className="font-bold text-amber-800 text-sm">{historyExpense.taxAmount || 0}%</div>
              </div>
              <div className="p-3 bg-emerald-50/70 rounded-none border border-emerald-100 text-center">
                <div className="text-slate-500 text-[11px] mb-1">Thực thu / Nạp quỹ</div>
                <div className="font-bold text-emerald-700 text-sm">
                  {(historyExpense.incomeAmount || 0).toLocaleString('vi-VN')} đ
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded-none overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-10">STT</th>
                    <th className="p-2.5">Ngày</th>
                    <th className="p-2.5">Người PT</th>
                    <th className="p-2.5">Nội dung</th>
                    <th className="p-2.5 text-right">Thành tiền</th>
                    <th className="p-2.5 text-right">Thực thu</th>
                    <th className="p-2.5">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {currentProjExpenses
                    .filter(e => (historyExpense.spenderName && e.spenderName === historyExpense.spenderName) || (historyExpense.content && e.content === historyExpense.content))
                    .map((exp, idx) => (
                      <tr key={exp.id} className={exp.id === historyExpense.id ? 'bg-blue-50/50 font-semibold' : 'hover:bg-slate-50'}>
                        <td className="p-2.5 text-center text-slate-500">{idx + 1}</td>
                        <td className="p-2.5 whitespace-nowrap">{exp.date || '-'}</td>
                        <td className="p-2.5">{exp.spenderName || '-'}</td>
                        <td className="p-2.5 font-bold text-slate-800">{exp.content} <span className="font-normal text-slate-500">{exp.description}</span></td>
                        <td className="p-2.5 text-right text-rose-600 font-bold">{exp.totalAmount ? exp.totalAmount.toLocaleString('vi-VN') + ' đ' : '-'}</td>
                        <td className="p-2.5 text-right text-emerald-600 font-bold">{exp.incomeAmount ? exp.incomeAmount.toLocaleString('vi-VN') + ' đ' : '-'}</td>
                        <td className="p-2.5 text-slate-500 text-xs">{cleanNotes(exp.notes) || '-'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </Modal>
      )}
      <Modal isOpen={fundRequestOpen} onClose={() => setFundRequestOpen(false)} title="Tạo yêu cầu cấp quỹ" size="lg">
        <form className="p-4 space-y-3" onSubmit={async (event) => {
          event.preventDefault();
          const allowDirect = useUIStore.getState().allowDirectFundApproval;
          const allowDualRole = useUIStore.getState().allowDualCheckerReviewerRole;
          const defaultAccId = useUIStore.getState().defaultAccountantId || '';
          const defaultAccName = useUIStore.getState().defaultAccountantName || '';

          const selectedChecker = engineers.find(e => e.id === fundRequestForm.checkerId);
          const isCheckerHighest = isHighestLevelPerson(selectedChecker);

          // Kiểm tra Người kiểm tra nếu không bật duyệt trực tiếp
          if (!allowDirect && !fundRequestForm.checkerId) {
            triggerToast('Vui lòng chọn Người kiểm tra yêu cầu!', 'warning');
            return;
          }

          // Nếu người nhận/kiểm tra là người có cấp cao nhất thì không cần chọn Người duyệt cuối cùng
          if (!fundRequestForm.reviewerId && !isCheckerHighest) {
            triggerToast('Vui lòng chọn Người duyệt cuối cùng!', 'warning');
            return;
          }
          setIsSubmittingFundReq(true);
          try {
          // Ràng buộc Người kiểm tra và Người duyệt không được là cùng một người trừ khi bật cho phép kiêm nhiệm hoặc chọn thẳng người cấp cao nhất
          if (fundRequestForm.checkerId && fundRequestForm.reviewerId && fundRequestForm.checkerId === fundRequestForm.reviewerId && !allowDirect && !allowDualRole && !isCheckerHighest) {
            triggerToast('Người kiểm tra và Người duyệt cuối cùng không được là cùng một người!', 'warning');
            return;
          }

          const curProjectObj = projects.find(p => p.code === selectedProject);
          const pName = curProjectObj?.name || selectedProject || 'Dự án';
          const requesterName = user?.name || user?.username || 'Nhân sự';
          const numericAmount = Number(String(fundRequestForm.amount).replace(/\D/g, '')) || 0;
          if (numericAmount <= 0) {
            triggerToast('Vui lòng nhập số tiền đề nghị hợp lệ (> 0)!', 'warning');
            return;
          }
          const formattedAmount = numericAmount.toLocaleString('vi-VN');

          // Nếu chọn thẳng người cấp cao nhất hoặc duyệt trực tiếp thì chuyển thẳng sang Chờ duyệt (CHECKED_WAITING_APPROVAL)
          const initialStatus = (isCheckerHighest || (allowDirect && !fundRequestForm.checkerId)) ? 'CHECKED_WAITING_APPROVAL' : 'PENDING_CHECK';

          const highestLeader = getHighestRankLeader(engineers);
          const finalReviewerId = (isCheckerHighest && !fundRequestForm.reviewerId)
            ? (selectedChecker?.id || fundRequestForm.checkerId || highestLeader?.id || '')
            : (fundRequestForm.reviewerId || highestLeader?.id || '');
          const finalReviewerName = (isCheckerHighest && !fundRequestForm.reviewerName)
            ? (selectedChecker?.name || fundRequestForm.checkerName || highestLeader?.name || 'Lãnh đạo')
            : (fundRequestForm.reviewerName || highestLeader?.name || 'Lãnh đạo');
          const finalReviewerTitle = (isCheckerHighest && !fundRequestForm.reviewerTitle)
            ? (selectedChecker?.title || selectedChecker?.role || fundRequestForm.checkerTitle || highestLeader?.title || highestLeader?.role || 'Lãnh đạo')
            : (fundRequestForm.reviewerTitle || highestLeader?.title || highestLeader?.role || 'Lãnh đạo');

          let createdRequest: any;
          try {
            createdRequest = await api.fundRequests.create({
              projectCode: selectedProject || '',
              projectName: pName,
              amount: numericAmount,
              type: fundRequestForm.type,
              purpose: fundRequestForm.purpose,
              neededDate: fundRequestForm.neededDate,
              creatorId: user?.id,
              creatorName: requesterName,
              creatorTitle: (user as any)?.title || user?.role || 'Nhân sự',
              checkerId: fundRequestForm.checkerId,
              checkerName: fundRequestForm.checkerName,
              checkerTitle: fundRequestForm.checkerTitle || '',
              reviewerId: finalReviewerId,
              reviewerName: finalReviewerName,
              reviewerTitle: finalReviewerTitle || '',
              accountantId: '',
              accountantName: '',
              note: fundRequestForm.note || '',
              creatorSignature: (document.getElementById('creator-fund-sig-canvas') as HTMLCanvasElement | null)?.toDataURL('image/png') || undefined,
              status: initialStatus
            } as any);
          } catch (err: any) {
            console.error('Failed to create fund request:', err);
            triggerToast(err?.message || 'Không thể lưu yêu cầu cấp quỹ. Vui lòng thử lại.', 'warning');
            return;
          }

          cachedFundRequests = [createdRequest, ...cachedFundRequests.filter(r => r.id !== createdRequest.id)];
          setFundRequests((items) => [createdRequest, ...items.filter(r => r.id !== createdRequest.id)]);

          // Gửi thông báo đến Người kiểm tra (hoặc Người duyệt nếu chuyển thẳng cấp cao nhất / duyệt trực tiếp)
          if (addNotification) {
            const targetId = (initialStatus === 'PENDING_CHECK' && fundRequestForm.checkerId) ? fundRequestForm.checkerId : finalReviewerId;
            const targetName = (initialStatus === 'PENDING_CHECK' && fundRequestForm.checkerName) ? fundRequestForm.checkerName : finalReviewerName;
            const nowTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN');
            const targetProjectCode = selectedProject || createdRequest.projectCode || '';
            const projObj = projects.find((p) => p.code === targetProjectCode || p.id === targetProjectCode);
            const memberIds = Array.isArray((projObj as any)?.members) ? (projObj as any).members.map((m: any) => m.id || m.userId || m) : [];
            const allTargets = Array.from(new Set([
              fundRequestForm.checkerId,
              finalReviewerId,
              (projObj as any)?.managerId,
              (projObj as any)?.directorId,
              ...memberIds,
            ].filter(Boolean))) as string[];
            if (allTargets.length > 0) {
              pushToUsers(
                allTargets,
                `Yêu cầu cấp quỹ mới: ${pName}`,
                `${requesterName} đã gửi yêu cầu cấp quỹ ${numericAmount.toLocaleString('vi-VN')} đ (${fundRequestForm.purpose}).`,
                { projectCode: targetProjectCode, requestId: createdRequest.id }
              );
            }
            const linkUrl = targetProjectCode
              ? `/projects/${encodeURIComponent(targetProjectCode)}/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(createdRequest.id)}`
              : `/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(createdRequest.id)}`;

            await addNotification({
              title: `Yêu cầu cấp quỹ mới: ${pName}`,
              message: `Người tạo: ${requesterName} lúc ${nowTimeStr}. Số tiền: ${formattedAmount} đ (${fundRequestForm.type}). Trạng thái: ${initialStatus === 'PENDING_CHECK' ? 'Chờ kiểm tra' : 'Chờ duyệt'}. Mục đích: ${fundRequestForm.purpose}`,
              type: `fund_request_pending:::${targetId}:::${targetName}`,
              icon: 'payments',
              link: linkUrl,
              senderId: user?.id,
              senderName: requesterName
            }).catch(() => {});
          }

          // Ghi nhận vào Nhật ký hoạt động & Lịch sử thao tác hệ thống
          if (logActivity) {
            logActivity(
              `Đã tạo YÊU CẦU CẤP QUỸ ${formattedAmount} đ (${fundRequestForm.type}) - Kiểm tra: ${fundRequestForm.checkerName || 'Không có'} - Duyệt: ${fundRequestForm.reviewerName || 'Chưa rõ'}`,
              selectedProject || pName
            );
          }

          setFundRequestForm({
            amount: '',
            type: 'Tạm ứng',
            purpose: '',
            neededDate: new Date().toISOString().split('T')[0],
            checkerId: '',
            checkerName: '',
            checkerTitle: '',
            reviewerId: '',
            reviewerName: '',
            reviewerTitle: '',
            accountantId: '',
            accountantName: '',
            note: ''
          });
          setFundRequestOpen(false);
          broadcastRealtimeSync('activity_logs');
          // fund-request-updated is emitted by createFundRequestRpc / reviewFundRequestRpc
          try {
            supabase.channel('approval-center-rt-global').send({ type: 'broadcast', event: 'approval-updated', payload: {} });
          } catch {}
          triggerToast('Đã gửi yêu cầu cấp quỹ thành công!', 'success');
          } finally {
            setIsSubmittingFundReq(false);
          }
        }}>
          <div className="rounded-none bg-blue-50 border border-blue-100 p-3 text-xs text-blue-800">
            Dự án: <strong>{projects.find(p => p.code === selectedProject)?.name || selectedProject || 'Chưa chọn dự án'}</strong>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-800">Số tiền đề nghị *</label>
                {(() => {
                  const num = Number(String(fundRequestForm.amount || '').replace(/\D/g, ''));
                  return num > 0 ? (
                    <span className="text-xs font-black text-emerald-600">
                      {num.toLocaleString('vi-VN')} đ
                    </span>
                  ) : null;
                })()}
              </div>
              <div className="relative">
                <input
                  required
                  type="text"
                  inputMode="numeric"
                  placeholder="VD: 50.000.000 hoặc 5000000"
                  value={fundRequestForm.amount}
                  onChange={e => {
                    const raw = e.target.value.replace(/\D/g, '');
                    const formatted = raw ? Number(raw).toLocaleString('vi-VN') : '';
                    setFundRequestForm({ ...fundRequestForm, amount: formatted });
                  }}
                  className="w-full border rounded-none p-2 pr-8 text-sm font-bold text-slate-800 focus:ring-1 focus:ring-primary focus:border-primary"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 pointer-events-none">
                  đ
                </span>
              </div>
              {(() => {
                const num = Number(String(fundRequestForm.amount || '').replace(/\D/g, ''));
                if (!num || num <= 0) return null;
                const words = numberToVietnameseWords(num);
                const isVeryHigh = num >= 1_000_000_000; // >= 1 tỷ VNĐ
                return (
                  <div className="mt-1">
                    <div className="text-[11px] font-semibold text-slate-600 italic">
                      Bằng chữ: <span className="text-primary font-bold">{words}</span>
                    </div>
                    {isVeryHigh && (
                      <div className="mt-0.5 text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded flex items-center gap-1">
                        <span className="material-symbols-outlined text-[12px]">warning</span>
                        <span>CẢNH BÁO: Số tiền trên 1 TỶ ĐỒNG. Vui lòng kiểm tra lại để tránh nhầm lẫn!</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Ngày cần tiền *</label>
              <input
                required
                type="date"
                value={fundRequestForm.neededDate}
                onChange={e => setFundRequestForm({ ...fundRequestForm, neededDate: e.target.value })}
                className="w-full border rounded-none p-2 text-sm focus:ring-1 focus:ring-primary focus:border-primary"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">Loại quỹ</label>
            <CustomSelect
              value={fundRequestForm.type}
              onChange={e => setFundRequestForm({ ...fundRequestForm, type: e.target.value })}
              className="w-full border rounded-none p-2 text-sm"
            >
              <option>Tạm ứng</option>
              <option>Mua vật tư</option>
              <option>Nhân công</option>
              <option>Vận chuyển</option>
              <option>Khác</option>
            </CustomSelect>
          </div>

          {/* Chọn Người kiểm tra & Người duyệt (bắt buộc riêng biệt) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1 text-slate-800 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-amber-600">fact_check</span>
                  <span>Người kiểm tra {!useUIStore.getState().allowDirectFundApproval && '*'}</span>
                </span>
                {useUIStore.getState().allowDirectFundApproval && (
                  <span className="text-[11px] text-slate-500 font-normal">(Tùy chọn do duyệt trực tiếp)</span>
                )}
              </label>
              <CustomSelect
                value={fundRequestForm.checkerId}
                onChange={e => {
                  const targetId = e.target.value;
                  const eng = engineers.find(item => item.id === targetId);
                  const isEngHighest = isHighestLevelPerson(eng);
                  setFundRequestForm({
                    ...fundRequestForm,
                    checkerId: targetId,
                    checkerName: eng?.name || '',
                    checkerTitle: eng?.title || eng?.role || '',
                    ...(isEngHighest ? {
                      reviewerId: targetId,
                      reviewerName: eng?.name || '',
                      reviewerTitle: eng?.title || eng?.role || ''
                    } : {})
                  });
                }}
                searchable={true}
                className="w-full border rounded-none p-2 text-sm bg-white"
              >
                <option value="">-- Chọn người kiểm tra --</option>
                {engineers
                  .filter(eng => {
                    if (eng.isLocked || (eng as any).is_locked) return false;
                    // Loại bỏ hoàn toàn tài khoản admin kỹ thuật
                    if (isTechnicalAdminUser(eng)) return false;
                    // Không hiển thị người tạo (kiểm tra đầy đủ id, auth_user_id, username, name)
                    const isCreator = Boolean(
                      (user?.id && (eng.id === user.id || (eng as any).auth_user_id === user.id || (user.id.startsWith('user-') && eng.id === user.id.replace('user-', '')))) ||
                      (user?.username && eng.username && String(eng.username).trim().toLowerCase() === String(user.username).trim().toLowerCase()) ||
                      (user?.name && eng.name && normalizeStr(eng.name) === normalizeStr(user.name))
                    );
                    if (isCreator) return false;
                    return true;
                  })
                  .map(eng => {
                    const isHighest = isHighestLevelPerson(eng);
                    return (
                      <option key={eng.id} value={eng.id}>
                        {eng.name} ({eng.title || eng.role || 'Nhân sự'}{isHighest ? ' - Cấp cao nhất' : ''})
                      </option>
                    );
                  })}
              </CustomSelect>
            </div>

            <div>
              {(() => {
                const selectedChecker = engineers.find(item => item.id === fundRequestForm.checkerId);
                const isCheckerHighest = isHighestLevelPerson(selectedChecker);

                return (
                  <>
                    <label className="block text-xs font-bold mb-1 text-slate-800 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px] text-primary">verified_user</span>
                        <span>Người duyệt cuối cùng {isCheckerHighest ? <span className="text-slate-500 font-normal">(Không bắt buộc)</span> : <span className="text-rose-500">*</span>}</span>
                      </span>
                      {isCheckerHighest && (
                        <span className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
                          <span className="material-symbols-outlined text-[12px]">verified</span>
                          Đã chọn thẳng người có cấp cao nhất
                        </span>
                      )}
                    </label>
                    <CustomSelect
                      value={fundRequestForm.reviewerId}
                      onChange={e => {
                        const targetId = e.target.value;
                        const eng = engineers.find(item => item.id === targetId);
                        setFundRequestForm({
                          ...fundRequestForm,
                          reviewerId: targetId,
                          reviewerName: eng?.name || '',
                          reviewerTitle: eng?.title || eng?.role || ''
                        });
                      }}
                      searchable={true}
                      className={`w-full border rounded-none p-2 text-sm ${isCheckerHighest ? 'bg-slate-50' : 'bg-white'}`}
                    >
                      <option value="">{isCheckerHighest ? `-- Không cần chọn (Đã chuyển thẳng ${selectedChecker?.name || 'Cấp cao nhất'} duyệt) --` : '-- Chọn người duyệt --'}</option>
                      {engineers
                        .filter(eng => {
                          if (eng.isLocked || (eng as any).is_locked) return false;
                          // Loại bỏ hoàn toàn tài khoản admin kỹ thuật
                          if (isTechnicalAdminUser(eng)) return false;
                          // Không hiển thị người tạo
                          const isCreator = Boolean(
                            (user?.id && (eng.id === user.id || (eng as any).auth_user_id === user.id || (user.id.startsWith('user-') && eng.id === user.id.replace('user-', '')))) ||
                            (user?.username && eng.username && String(eng.username).trim().toLowerCase() === String(user.username).trim().toLowerCase()) ||
                            (user?.name && eng.name && normalizeStr(eng.name) === normalizeStr(user.name))
                          );
                          if (isCreator) return false;
                          // Không trùng người kiểm tra (trừ khi bật kiêm nhiệm hoặc người kiểm tra là cấp cao nhất)
                          const allowDual = useUIStore.getState().allowDualCheckerReviewerRole;
                          if (!allowDual && !isCheckerHighest && fundRequestForm.checkerId && eng.id === fundRequestForm.checkerId) return false;
                          // Loại trừ kế toán thuần túy (PROCESS_FUND_TRANSFER mà không có APPROVE_FUND_REQUEST)
                          const perms = eng.permissions || [];
                          const hasApprovePerm = perms.includes('APPROVE_FUND_REQUEST');
                          const isExec = String(eng.role || '').toLowerCase().includes('giám đốc') || String(eng.role || '').toLowerCase().includes('lãnh đạo') || String(eng.title || '').toLowerCase().includes('giám đốc');
                          const isPureAccountant = String(eng.role || '').toLowerCase().includes('kế toán') || String(eng.title || '').toLowerCase().includes('kế toán');
                          if (isPureAccountant && !hasApprovePerm) return false;
                          return hasApprovePerm || isExec || isHighestLevelPerson(eng);
                        })
                        .map(eng => {
                          const isHighest = isHighestLevelPerson(eng);
                          return (
                            <option key={eng.id} value={eng.id}>
                              {eng.name} ({eng.title || eng.role || 'Lãnh đạo'}{isHighest ? ' - Cấp cao nhất' : ''})
                            </option>
                          );
                        })}
                    </CustomSelect>
                  </>
                );
              })()}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">Mục đích sử dụng *</label>
            <textarea
              required
              value={fundRequestForm.purpose}
              onChange={e => setFundRequestForm({ ...fundRequestForm, purpose: e.target.value })}
              className="w-full border rounded-none p-2 text-sm min-h-20 focus:ring-1 focus:ring-primary focus:border-primary"
              placeholder="Nêu rõ khoản tiền dùng cho việc gì"
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">Ghi chú</label>
            <textarea
              value={fundRequestForm.note}
              onChange={e => setFundRequestForm({ ...fundRequestForm, note: e.target.value })}
              className="w-full border rounded-none p-2 text-sm min-h-16 focus:ring-1 focus:ring-primary focus:border-primary"
              placeholder="Ghi chú thêm nếu có..."
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-slate-700">Chữ ký người đề xuất</label>
              <button
                type="button"
                onClick={() => {
                  const canvas = document.getElementById('creator-fund-sig-canvas') as HTMLCanvasElement | null;
                  const ctx = canvas?.getContext('2d');
                  if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                }}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Vẽ lại
              </button>
            </div>
            <canvas
              id="creator-fund-sig-canvas"
              width={480}
              height={120}
              className="w-full h-28 border border-dashed border-slate-300 rounded-none bg-white cursor-crosshair touch-none"
              onPointerDown={(e) => {
                const canvas = e.currentTarget;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.strokeStyle = '#002060';
                ctx.lineWidth = 2.2;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(x, y);
                canvas.dataset.drawing = '1';
              }}
              onPointerMove={(e) => {
                const canvas = e.currentTarget;
                if (canvas.dataset.drawing !== '1') return;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.lineTo(x, y);
                ctx.stroke();
              }}
              onPointerUp={(e) => { e.currentTarget.dataset.drawing = '0'; }}
              onPointerLeave={(e) => { e.currentTarget.dataset.drawing = '0'; }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFundRequestOpen(false)}
              className="px-4 py-2 border rounded-none text-sm text-slate-600 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmittingFundReq}
              className="px-4 py-2 bg-primary hover:bg-primary-dark disabled:opacity-50 text-white rounded-none text-sm font-bold shadow-xs transition-colors"
            >
              {isSubmittingFundReq ? 'Đang gửi...' : 'Gửi yêu cầu'}
            </button>
          </div>
        </form>
        {isSubmittingFundReq && (
          <div className="fixed inset-0 z-[9999] bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-none shadow-2xl border border-slate-100 p-6 max-w-xs w-full text-center space-y-3">
              <div className="w-11 h-11 mx-auto rounded-full bg-blue-50 flex items-center justify-center">
                <div className="w-6 h-6 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
              </div>
              <div className="text-sm font-bold text-slate-800">Đang gửi yêu cầu cấp quỹ</div>
              <div className="text-xs text-slate-500">Vui lòng đợi trong giây lát, hệ thống đang lưu dữ liệu...</div>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL DUYỆT / QUẢN LÝ YÊU CẦU CẤP QUỸ */}
      <Modal
        isOpen={fundRequestListOpen}
        onClose={() => setFundRequestListOpen(false)}
        title="Danh sách Yêu cầu Cấp quỹ"
        icon="account_balance_wallet"
        size="2xl"
        requireConfirmOnClose={false}
      >
        <div className="p-4 space-y-3">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-none border border-slate-200">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-700">Dự án:</span>
              <CustomSelect
                value={selectedProject}
                onChange={e => setSelectedProject(e.target.value)}
                searchable={true}
                className="w-60 !py-1 !px-2.5 bg-white border border-slate-300 rounded-none text-xs font-semibold text-slate-800"
              >
                <option value="">-- Tất cả dự án --</option>
                {projects.map(p => (
                  <option key={p.code || p.id} value={p.code || p.id}>
                    {p.name || p.code}
                  </option>
                ))}
              </CustomSelect>
              {selectedProject && (
                <button
                  type="button"
                  onClick={() => setSelectedProject('')}
                  className="text-[11px] text-blue-600 hover:underline font-medium"
                >
                  Xem tất cả
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await fetchFundRequests(1, false);
                    triggerToast('Đã làm mới danh sách yêu cầu cấp quỹ!', 'info');
                  } catch (e: any) {
                    triggerToast('Lỗi làm mới: ' + (e?.message || 'Không rõ'), 'warning');
                  }
                }}
                disabled={fundRequestsLoading}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-none text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors disabled:opacity-50 cursor-pointer shadow-2xs"
                title="Tải lại danh sách yêu cầu mới nhất từ máy chủ"
              >
                <span className={`material-symbols-outlined text-[15px] ${fundRequestsLoading ? 'animate-spin' : ''}`}>sync</span>
                <span>Làm mới</span>
              </button>
              <span className="text-xs font-bold text-slate-700">
              {(() => {
                const isSystemAdminUser = isSystemAdmin(user);
                const isDirectorUser = isDirector(user);
                const canCheck = hasPermission(user, 'CHECK_FUND_REQUEST');
                const canApprove = hasPermission(user, 'APPROVE_FUND_REQUEST');
                const canTransfer = hasPermission(user, 'PROCESS_FUND_TRANSFER');
                const canConfirm = hasPermission(user, 'CONFIRM_FUND_RECEIPT');

                const userRoleStr = String(user?.role || '').toLowerCase();
                const userTitleStr = String((user as any)?.title || '').toLowerCase();
                const isAccountantRoleOrPerm = userRoleStr.includes('kế toán') || userTitleStr.includes('kế toán') || canTransfer;

                const reqCount = allFundRequests.filter(r => {
                  if (targetFundId && (r.id === targetFundId || r.notificationId === targetFundId)) {
                    return true;
                  }
                  if (selectedProject && r.projectCode && r.projectCode !== selectedProject) {
                    return false;
                  }
                  if (isSystemAdminUser || isDirectorUser) return true;

                  const rCreatorId = String(r.creatorId || '').trim().toLowerCase();
                  const rCreatorNorm = normalizeStr(r.creatorName);
                  const isCreator = Boolean(
                    (rCreatorId && myUserIdentifiers.ids.has(rCreatorId)) ||
                    (rCreatorNorm && myUserIdentifiers.names.has(rCreatorNorm))
                  );

                  const rCheckId = String(r.checkerId || '').trim().toLowerCase();
                  const rCheckNorm = normalizeStr(r.checkerName);
                  const isChecker = Boolean(
                    (rCheckId && myUserIdentifiers.ids.has(rCheckId)) ||
                    (rCheckNorm && myUserIdentifiers.names.has(rCheckNorm))
                  );

                  const rRevId = String(r.reviewerId || '').trim().toLowerCase();
                  const rRevNorm = normalizeStr(r.reviewerName);
                  const isReviewer = Boolean(
                    (rRevId && myUserIdentifiers.ids.has(rRevId)) ||
                    (rRevNorm && myUserIdentifiers.names.has(rRevNorm))
                  );

                  const rAccId = String(r.accountantId || '').trim().toLowerCase();
                  const rAccNorm = normalizeStr(r.accountantName);
                  const isAccountant = Boolean(
                    (rAccId && myUserIdentifiers.ids.has(rAccId)) ||
                    (rAccNorm && myUserIdentifiers.names.has(rAccNorm))
                  );

                  return isCreator || isChecker || isReviewer || isAccountant || isAccountantRoleOrPerm || canCheck || canApprove || canTransfer || canConfirm;
                }).length;
                return `Tổng cộng ${reqCount} yêu cầu`;
              })()}
            </span>
            </div>
          </div>

          {/* GIAO DIỆN DESKTOP: BẢNG CHI TIẾT */}
          <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-none">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-2.5">Ngày cần</th>
                  <th className="p-2.5">Người đề nghị</th>
                  <th className="p-2.5">Loại quỹ</th>
                  <th className="p-2.5 text-right">Số tiền</th>
                  <th className="p-2.5">Mục đích</th>
                  <th className="p-2.5">Người kiểm tra</th>
                  <th className="p-2.5">Người duyệt</th>
                  <th className="p-2.5">Kế toán xử lý</th>
                  <th className="p-2.5 text-center">Trạng thái</th>
                  <th className="p-2 text-center w-[56px]">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(() => {
                  const isSystemAdminUser = isSystemAdmin(user);
                  const isDirectorUser = isDirector(user);
                  const canCheckPerm = hasPermission(user, 'CHECK_FUND_REQUEST');
                  const canApprovePerm = hasPermission(user, 'APPROVE_FUND_REQUEST');
                  const canTransferPerm = hasPermission(user, 'PROCESS_FUND_TRANSFER');
                  const canConfirmPerm = hasPermission(user, 'CONFIRM_FUND_RECEIPT');
                  const allowDirectApproval = useUIStore.getState().allowDirectFundApproval;
                  const allowDualRole = useUIStore.getState().allowDualCheckerReviewerRole;

                  const visibleRequests = allFundRequests.filter(r => {
                    if (targetFundId && (r.id === targetFundId || r.notificationId === targetFundId)) {
                      return true;
                    }
                    if (selectedProject && r.projectCode && r.projectCode !== selectedProject) {
                      return false;
                    }
                    if (isSystemAdminUser || isDirectorUser) return true;

                    const rCreatorId = String(r.creatorId || '').trim().toLowerCase();
                    const rCreatorNorm = normalizeStr(r.creatorName);
                    const isCreator = Boolean(
                      (rCreatorId && myUserIdentifiers.ids.has(rCreatorId)) ||
                      (rCreatorNorm && myUserIdentifiers.names.has(rCreatorNorm))
                    );

                    const rCheckId = String(r.checkerId || '').trim().toLowerCase();
                    const rCheckNorm = normalizeStr(r.checkerName);
                    const isChecker = Boolean(
                      (rCheckId && myUserIdentifiers.ids.has(rCheckId)) ||
                      (rCheckNorm && myUserIdentifiers.names.has(rCheckNorm))
                    );

                    const rRevId = String(r.reviewerId || '').trim().toLowerCase();
                    const rRevNorm = normalizeStr(r.reviewerName);
                    const isReviewer = Boolean(
                      (rRevId && myUserIdentifiers.ids.has(rRevId)) ||
                      (rRevNorm && myUserIdentifiers.names.has(rRevNorm))
                    );

                    const rAccId = String(r.accountantId || '').trim().toLowerCase();
                    const rAccNorm = normalizeStr(r.accountantName);
                    const isAccountant = Boolean(
                      (rAccId && myUserIdentifiers.ids.has(rAccId)) ||
                      (rAccNorm && myUserIdentifiers.names.has(rAccNorm))
                    );

                    const userRoleStr = String(user?.role || '').toLowerCase();
                    const userTitleStr = String((user as any)?.title || '').toLowerCase();
                    const isAccountantRoleOrPerm = userRoleStr.includes('kế toán') || userTitleStr.includes('kế toán') || canTransferPerm;

                    // Phải có vai trò liên quan trực tiếp hoặc có permission nghiệp vụ phù hợp
                    return isCreator || isChecker || isReviewer || isAccountant || isAccountantRoleOrPerm || canCheckPerm || canApprovePerm || canTransferPerm || canConfirmPerm;
                  });

                  if (visibleRequests.length === 0) {
                    return (
                      <tr>
                        <td colSpan={10} className="p-8 text-center text-slate-500 italic">
                          Chưa có yêu cầu cấp quỹ nào liên quan đến bạn trong dự án này.
                        </td>
                      </tr>
                    );
                  }

                  return visibleRequests.map(req => {
                    const status = req.status || 'PENDING_CHECK';

                    const isPendingCheck = status === 'PENDING_CHECK' || status === 'PENDING';
                    const isNeedMoreInfo = status === 'NEED_MORE_INFO';
                    const isCheckedWaiting = status === 'CHECKED_WAITING_APPROVAL';
                    const isRejectedChecker = status === 'REJECTED_BY_CHECKER';
                    const isApprovedWaitingAcc = status === 'APPROVED_WAITING_ACCOUNTING';
                    const isAccountingProcessing = status === 'ACCOUNTING_PROCESSING';
                    const isTransferredWaiting = status === 'TRANSFERRED_WAITING_CONFIRMATION';
                    const isDiscrepancy = status === 'DISCREPANCY_PENDING_REVIEW';
                    const isCompleted = status === 'COMPLETED' || status === 'APPROVED';
                    const isRejected = status === 'REJECTED';

                    const rCreatorId = String(req.creatorId || '').trim().toLowerCase();
                    const rCreatorNorm = normalizeStr(req.creatorName);
                    const isCreator = Boolean(
                      (rCreatorId && myUserIdentifiers.ids.has(rCreatorId)) ||
                      (rCreatorNorm && myUserIdentifiers.names.has(rCreatorNorm))
                    );

                    const rCheckId = String(req.checkerId || '').trim().toLowerCase();
                    const rCheckNorm = normalizeStr(req.checkerName);
                    const isChecker = Boolean(
                      (rCheckId && myUserIdentifiers.ids.has(rCheckId)) ||
                      (rCheckNorm && myUserIdentifiers.names.has(rCheckNorm))
                    );

                    const rRevId = String(req.reviewerId || '').trim().toLowerCase();
                    const rRevNorm = normalizeStr(req.reviewerName);
                    const isReviewer = Boolean(
                      (rRevId && myUserIdentifiers.ids.has(rRevId)) ||
                      (rRevNorm && myUserIdentifiers.names.has(rRevNorm))
                    );

                    const rAccId = String(req.accountantId || '').trim().toLowerCase();
                    const rAccNorm = normalizeStr(req.accountantName);
                    const isAccountant = Boolean(
                      (rAccId && myUserIdentifiers.ids.has(rAccId)) ||
                      (rAccNorm && myUserIdentifiers.names.has(rAccNorm))
                    );

                    // Nhận diện tài khoản Kế toán thuần túy: có từ "kế toán" trong vai trò/chức danh hoặc có quyền transfer nhưng KHÔNG phải admin/lãnh đạo/người duyệt/người kiểm tra
                    const userRoleStr = String(user?.role || '').toLowerCase();
                    const userTitleStr = String((user as any)?.title || '').toLowerCase();
                    const isPureAccountant = !isSystemAdminUser && !isDirectorUser && !isReviewer && !isChecker && (
                      userRoleStr.includes('kế toán') || 
                      userTitleStr.includes('kế toán') || 
                      (canTransferPerm && !canApprovePerm)
                    );

                    // Phân quyền hành động nghiệp vụ chặt chẽ:
                    // ĐẶC BIỆT: Lãnh đạo cao nhất (Giám đốc / Admin hệ thống) luôn có quyền tối cao (override),
                    // có thể thực hiện thay ở bất kỳ bước nào (Kiểm tra, Duyệt, Kế toán chuyển tiền/tải UNC, hoặc Xác nhận)
                    // để dự án không bị đình trệ khi nhân sự/kế toán nghỉ hoặc vắng mặt.
                    const isHighLeader = isDirectorUser || isSystemAdminUser;

                    const canDoCheck = isHighLeader || (!isCreator && !isPureAccountant && (isChecker || canCheckPerm));
                    const canDoApprove = isHighLeader || (!isCreator && !isPureAccountant && (!isChecker || allowDualRole) && (isReviewer || canApprovePerm));
                    const isAccountantRoleOrPerm = userRoleStr.includes('kế toán') || userTitleStr.includes('kế toán') || canTransferPerm;

                    // Phân cấp Kế toán: Kế toán trưởng có toàn quyền xử lý tất cả đơn, còn Kế toán viên chỉ xử lý đơn chỉ định cho mình hoặc đơn kế toán chung
                    const isChiefAccountant = isHighLeader || (
                      userRoleStr.includes('kế toán trưởng') ||
                      userTitleStr.includes('kế toán trưởng') ||
                      userRoleStr.includes('trưởng phòng kế toán') ||
                      userTitleStr.includes('trưởng phòng kế toán') ||
                      userRoleStr.includes('phó phòng kế toán') ||
                      userTitleStr.includes('phó phòng kế toán')
                    );

                    // Đơn chưa chỉ định đích danh (để trống hoặc ghi Kế toán chung)
                    const isGeneralAccountantRequest = !req.accountantId || 
                      !req.accountantName || 
                      normalizeStr(req.accountantName).includes('kế toán chung') || 
                      normalizeStr(req.accountantName).includes('bộ phận kế toán');

                    // Kế toán chỉ được thao tác chuyển khoản/tải UNC khi có quyền PROCESS_FUND_TRANSFER (trừ lãnh đạo cấp cao nhất)
                    const canDoTransfer = isHighLeader || (canTransferPerm && (isChiefAccountant || isAccountant || isGeneralAccountantRequest));
                    const canDoConfirm = isHighLeader || isCreator;

                    const curProjObj = projects.find(p => p.code === (req.projectCode || selectedProject));
                    const pName = curProjObj?.name || req.projectName || req.projectCode || 'Dự án';
                    const numericAmount = Number(req.amount || 0);
                    const reviewerName = user?.name || user?.username || 'Quản lý';

                    return (
                      <tr key={req.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="p-2.5 font-sans tabular-nums text-slate-700 whitespace-nowrap">
                          {req.neededDate || '-'}
                        </td>
                        <td className="p-2.5 font-bold text-slate-800 whitespace-nowrap">
                          {req.creatorName}
                        </td>
                        <td className="p-2.5 font-semibold text-slate-700 whitespace-nowrap">
                          {req.type}
                        </td>
                        <td className="p-2.5 text-right font-black text-blue-600 whitespace-nowrap text-sm">
                          {numericAmount.toLocaleString('vi-VN')} đ
                        </td>
                        <td className="p-2.5 text-slate-700 max-w-xs break-words" title={req.note ? `Ghi chú: ${req.note}` : undefined}>
                          <div className="font-medium">{req.purpose}</div>
                          {req.note && <div className="text-[11px] text-slate-500 italic">Ghi chú: {req.note}</div>}
                          {req.rejectReason && <div className="text-[11px] text-rose-600 font-semibold mt-0.5">Lý do từ chối: {req.rejectReason}</div>}
                          {req.moreInfoReason && <div className="text-[11px] text-cyan-700 font-semibold mt-0.5">Yêu cầu bổ sung: {req.moreInfoReason}</div>}
                        </td>
                        <td className="p-2.5 font-medium text-slate-700 whitespace-nowrap">
                          {req.checkerName || (allowDirectApproval ? 'Bỏ qua (Duyệt TT)' : 'Chưa chỉ định')}
                        </td>
                        <td className="p-2.5 font-semibold text-slate-800 whitespace-nowrap">
                          {req.reviewerName || 'Chưa chỉ định'}
                        </td>
                        <td className="p-2.5 font-medium text-slate-700 whitespace-nowrap">
                          {req.accountantName || 'Kế toán chung'}
                        </td>
                        <td className="p-2.5 text-center whitespace-nowrap">
                          {isPendingCheck && (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-amber-700 border border-slate-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                              Chờ kiểm tra
                            </span>
                          )}
                          {isNeedMoreInfo && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-amber-700 border border-slate-200">
                              Cần bổ sung TT
                            </span>
                          )}
                          {isCheckedWaiting && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-blue-700 border border-slate-200">
                              Đã kiểm tra - Chờ duyệt
                            </span>
                          )}
                          {isRejectedChecker && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              Ktra từ chối
                            </span>
                          )}
                          {isApprovedWaitingAcc && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-slate-800 border border-slate-200">
                              Đã duyệt - Chờ chuyển tiền
                            </span>
                          )}
                          {isAccountingProcessing && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-slate-800 border border-slate-200">
                              Kế toán đang xử lý
                            </span>
                          )}
                          {isTransferredWaiting && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-slate-800 border border-slate-200">
                              Chờ xác nhận nhận tiền
                            </span>
                          )}
                          {isDiscrepancy && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              ⚠ Cần đối soát (Lệch tiền)
                            </span>
                          )}
                          {isCompleted && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-white text-emerald-700 border border-emerald-300">
                              ✓ Đã cấp tiền
                            </span>
                          )}
                          {isRejected && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              ✕ Lãnh đạo từ chối
                            </span>
                          )}
                        </td>
                        <td className="p-2 text-center w-[56px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <RowActionMenu
                            items={[
                              {
                                key: 'history',
                                label: 'Xem lịch sử luân chuyển',
                                icon: 'history',
                                onClick: () => setFundRequestHistoryModal({ isOpen: true, req }),
                              },
                              {
                                key: 'view_unc',
                                label: 'Xem chứng từ UNC',
                                icon: 'receipt_long',
                                hidden: !req.transferDocUrl,
                                onClick: () => openPreview(req.transferDocUrl),
                              },
                              {
                                key: 'check_ok',
                                label: 'Đã kiểm tra (Chuyển duyệt)',
                                icon: 'fact_check',
                                hidden: !(isPendingCheck && canDoCheck),
                                onClick: async () => {
                                  const nowIso = new Date().toISOString();
                                  const auditEntry = {
                                    action: 'XÁC NHẬN ĐÃ KIỂM TRA',
                                    actorId: user?.id || '',
                                    actorName: reviewerName,
                                    actorRole: 'Người kiểm tra',
                                    timestamp: nowIso,
                                    note: 'Hồ sơ, số tiền và mục đích hợp lệ. Chuyển Lãnh đạo phê duyệt.'
                                  };

                                  if (req.id && !req.id.startsWith('notif-') && !req.id.startsWith('fund-')) {
                                    try {
                                      await api.fundRequests.review(req.id, {
                                        status: 'CHECKED_WAITING_APPROVAL',
                                        checkedAt: nowIso,
                                        auditEntry
                                      });
                                    } catch (err: any) {
                                      console.error('Lỗi khi cập nhật kiểm tra:', err);
                                      triggerToast(err?.message || 'Lỗi máy chủ! Không thể xác nhận kiểm tra.', 'warning');
                                      return;
                                    }
                                  }

                                  setReviewedFundActions(prev => ({
                                    ...prev,
                                    [req.id]: { status: 'CHECKED_WAITING_APPROVAL', time: nowIso, reviewer: reviewerName },
                                    ...(req.notificationId ? { [req.notificationId]: { status: 'CHECKED_WAITING_APPROVAL', time: nowIso, reviewer: reviewerName } } : {})
                                  }));

                                  cachedFundRequests = cachedFundRequests.map(r => r.id === req.id ? {
                                    ...r,
                                    status: 'CHECKED_WAITING_APPROVAL',
                                    checkedAt: nowIso,
                                    history: [...(r.history || []), auditEntry]
                                  } : r);
                                  setFundRequests(prev => prev.map(r => r.id === req.id ? {
                                    ...r,
                                    status: 'CHECKED_WAITING_APPROVAL',
                                    checkedAt: nowIso,
                                    history: [...(r.history || []), auditEntry]
                                  } : r));

                                  if (addNotification && req.reviewerId) {
                                    const nowTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN');
                                    const pCodeParam = req.projectCode || selectedProject || '';
                                    const linkBase = pCodeParam
                                      ? `/projects/${encodeURIComponent(pCodeParam)}/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`
                                      : `/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`;

                                    await addNotification({
                                      title: `Yêu cầu cấp quỹ đã kiểm tra: ${pName}`,
                                      message: `Người kiểm tra: ${reviewerName} lúc ${nowTimeStr}. Nội dung: Đã kiểm tra hồ sơ hợp lệ. Số tiền: ${numericAmount.toLocaleString('vi-VN')} đ cho ${req.creatorName}. Trạng thái: Đã kiểm tra - Chờ duyệt. Vui lòng phê duyệt & chỉ định kế toán.`,
                                      type: `fund_request_pending:::${req.reviewerId}:::${req.reviewerName}`,
                                      icon: 'verified_user',
                                      link: linkBase,
                                      senderId: user?.id,
                                      senderName: reviewerName
                                    }).catch(() => {});
                                  }

                                  broadcastRealtimeSync('activity_logs');
                                  triggerToast('Đã xác nhận kiểm tra và gửi Lãnh đạo duyệt!', 'success');
                                },
                              },
                              {
                                key: 'need_info',
                                label: 'Yêu cầu bổ sung hồ sơ',
                                icon: 'post_add',
                                hidden: !(isPendingCheck && canDoCheck),
                                onClick: () => {
                                  setFundRequestRejectModal({
                                    isOpen: true,
                                    req,
                                    reason: '',
                                    actionType: 'NEED_MORE_INFO'
                                  });
                                },
                              },
                              {
                                key: 'reject_checker',
                                label: 'Từ chối (Kiểm tra)',
                                icon: 'cancel',
                                danger: true,
                                hidden: !(isPendingCheck && canDoCheck),
                                onClick: () => {
                                  setFundRequestRejectModal({
                                    isOpen: true,
                                    req,
                                    reason: '',
                                    actionType: 'REJECT_CHECKER'
                                  });
                                },
                              },
                              {
                                key: 'approve_leader',
                                label: 'Lãnh đạo phê duyệt',
                                icon: 'check_circle',
                                hidden: !((isCheckedWaiting || (isPendingCheck && allowDirectApproval)) && canDoApprove),
                                onClick: () => {
                                  const defaultAccId = useUIStore.getState().defaultAccountantId || '';
                                  const defaultAccName = useUIStore.getState().defaultAccountantName || '';
                                  const matchedAcc = engineers.find(e => e.id === (req.accountantId || defaultAccId));
                                  setFundRequestApproveModal({
                                    isOpen: true,
                                    req,
                                    selectedAccountantId: req.accountantId || defaultAccId || '',
                                    selectedAccountantName: req.accountantName || matchedAcc?.name || defaultAccName || '',
                                    note: ''
                                  });
                                },
                              },
                              {
                                key: 'reject_leader',
                                label: 'Từ chối yêu cầu',
                                icon: 'cancel',
                                danger: true,
                                hidden: !((isCheckedWaiting || (isPendingCheck && allowDirectApproval)) && canDoApprove),
                                onClick: () => {
                                  setFundRequestRejectModal({
                                    isOpen: true,
                                    req,
                                    reason: '',
                                    actionType: 'REJECT'
                                  });
                                },
                              },
                              {
                                key: 'acc_receive',
                                label: isDiscrepancy ? 'Tiếp nhận đối soát' : 'Kế toán tiếp nhận',
                                icon: 'pending_actions',
                                hidden: !((isApprovedWaitingAcc || isAccountingProcessing || isDiscrepancy) && canDoTransfer && (isApprovedWaitingAcc || isDiscrepancy)),
                                onClick: async () => {
                                  const nowIso = new Date().toISOString();
                                  const auditEntry = {
                                    action: isDiscrepancy ? 'KẾ TOÁN TIẾP NHẬN ĐỐI SOÁT' : 'KẾ TOÁN TIẾP NHẬN XỬ LÝ',
                                    actorId: user?.id || '',
                                    actorName: reviewerName,
                                    actorRole: 'Kế toán',
                                    timestamp: nowIso,
                                    note: isDiscrepancy
                                      ? 'Kế toán đã tiếp nhận hồ sơ đối soát chênh lệch và đang kiểm tra đối chiếu lại với ngân hàng.'
                                      : 'Kế toán đã tiếp nhận hồ sơ và đang làm thủ tục chuyển khoản ngân hàng.'
                                  };

                                  if (req.id && !req.id.startsWith('notif-') && !req.id.startsWith('fund-')) {
                                    try {
                                      await api.fundRequests.review(req.id, {
                                        status: 'ACCOUNTING_PROCESSING',
                                        accountantId: user?.id,
                                        accountantName: reviewerName,
                                        accountantReceivedAt: nowIso,
                                        auditEntry
                                      });
                                    } catch (err: any) {
                                      console.error('Lỗi khi tiếp nhận xử lý:', err);
                                      await fetchFundRequests(1, false);
                                      triggerToast(err?.message || 'Lỗi máy chủ! Không thể lưu trạng thái tiếp nhận.', 'warning');
                                      return;
                                    }
                                  }

                                  cachedFundRequests = cachedFundRequests.map(r => r.id === req.id ? {
                                    ...r,
                                    status: 'ACCOUNTING_PROCESSING',
                                    accountantId: user?.id,
                                    accountantName: reviewerName,
                                    accountantReceivedAt: nowIso,
                                    history: [...(r.history || []), auditEntry]
                                  } : r);
                                  setFundRequests(prev => prev.map(r => r.id === req.id ? {
                                    ...r,
                                    status: 'ACCOUNTING_PROCESSING',
                                    accountantId: user?.id,
                                    accountantName: reviewerName,
                                    accountantReceivedAt: nowIso,
                                    history: [...(r.history || []), auditEntry]
                                  } : r));

                                  triggerToast(isDiscrepancy ? 'Đã tiếp nhận hồ sơ đối soát!' : 'Đã tiếp nhận xử lý chuyển khoản!', 'info');
                                },
                              },
                              {
                                key: 'acc_transfer',
                                label: isDiscrepancy ? 'Chuyển bù & Tải UNC' : 'Đã chuyển & Tải UNC',
                                icon: 'upload_file',
                                hidden: !((isApprovedWaitingAcc || isAccountingProcessing || isDiscrepancy) && canDoTransfer),
                                onClick: () => {
                                  setFundRequestTransferModal({
                                    isOpen: true,
                                    req,
                                    actualAmount: req.actualReceivedAmount ? Number(req.actualReceivedAmount).toLocaleString('vi-VN') : req.amount ? Number(req.amount).toLocaleString('vi-VN') : '',
                                    transferDate: new Date().toISOString().split('T')[0],
                                    txCode: req.transactionCode || '',
                                    docUrl: req.transferDocUrl || '',
                                    note: isDiscrepancy ? 'Chuyển bổ sung / điều chỉnh chênh lệch' : ''
                                  });
                                },
                              },
                              {
                                key: 'confirm_receipt',
                                label: 'Xác nhận nhận tiền',
                                icon: 'payments',
                                hidden: !((isTransferredWaiting || isDiscrepancy) && canDoConfirm),
                                onClick: () => {
                                  setFundRequestConfirmModal({
                                    isOpen: true,
                                    req,
                                    receiptStatus: 'FULL',
                                    actualReceivedAmount: req.amount ? Number(req.amount).toLocaleString('vi-VN') : '',
                                    note: ''
                                  });
                                },
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>

          {/* GIAO DIỆN DI ĐỘNG (MOBILE CARD VIEW) - TỐI ƯU CẢM ỨNG 100% CHO ANDROID & IOS */}
          <div className="block md:hidden space-y-3">
            {(() => {
              const isSystemAdminUser = isSystemAdmin(user);
              const isDirectorUser = isDirector(user);
              const canCheckPerm = hasPermission(user, 'CHECK_FUND_REQUEST');
              const canApprovePerm = hasPermission(user, 'APPROVE_FUND_REQUEST');
              const canTransferPerm = hasPermission(user, 'PROCESS_FUND_TRANSFER');
              const canConfirmPerm = hasPermission(user, 'CONFIRM_FUND_RECEIPT');
              const allowDirectApproval = useUIStore.getState().allowDirectFundApproval;
              const allowDualRole = useUIStore.getState().allowDualCheckerReviewerRole;

              const visibleRequests = allFundRequests.filter(r => {
                if (targetFundId && (r.id === targetFundId || r.notificationId === targetFundId)) {
                  return true;
                }
                if (selectedProject && r.projectCode && r.projectCode !== selectedProject) {
                  return false;
                }
                if (isSystemAdminUser || isDirectorUser) return true;

                const rCreatorId = String(r.creatorId || '').trim().toLowerCase();
                const rCreatorNorm = normalizeStr(r.creatorName);
                const isCreator = Boolean(
                  (rCreatorId && myUserIdentifiers.ids.has(rCreatorId)) ||
                  (rCreatorNorm && myUserIdentifiers.names.has(rCreatorNorm))
                );

                const rCheckId = String(r.checkerId || '').trim().toLowerCase();
                const rCheckNorm = normalizeStr(r.checkerName);
                const isChecker = Boolean(
                  (rCheckId && myUserIdentifiers.ids.has(rCheckId)) ||
                  (rCheckNorm && myUserIdentifiers.names.has(rCheckNorm))
                );

                const rRevId = String(r.reviewerId || '').trim().toLowerCase();
                const rRevNorm = normalizeStr(r.reviewerName);
                const isReviewer = Boolean(
                  (rRevId && myUserIdentifiers.ids.has(rRevId)) ||
                  (rRevNorm && myUserIdentifiers.names.has(rRevNorm))
                );

                const rAccId = String(r.accountantId || '').trim().toLowerCase();
                const rAccNorm = normalizeStr(r.accountantName);
                const isAccountant = Boolean(
                  (rAccId && myUserIdentifiers.ids.has(rAccId)) ||
                  (rAccNorm && myUserIdentifiers.names.has(rAccNorm))
                );

                const userRoleStr = String(user?.role || '').toLowerCase();
                const userTitleStr = String((user as any)?.title || '').toLowerCase();
                const isAccountantRoleOrPerm = userRoleStr.includes('kế toán') || userTitleStr.includes('kế toán') || canTransferPerm;

                return isCreator || isChecker || isReviewer || isAccountant || isAccountantRoleOrPerm || canCheckPerm || canApprovePerm || canTransferPerm || canConfirmPerm;
              });

              if (visibleRequests.length === 0) {
                return (
                  <div className="p-6 text-center text-slate-500 italic bg-slate-50 rounded-none border border-dashed border-slate-200 text-xs">
                    Chưa có yêu cầu cấp quỹ nào liên quan đến bạn trong dự án này.
                  </div>
                );
              }

              return visibleRequests.map(req => {
                const status = req.status || 'PENDING_CHECK';
                const isPendingCheck = status === 'PENDING_CHECK' || status === 'PENDING';
                const isNeedMoreInfo = status === 'NEED_MORE_INFO';
                const isCheckedWaiting = status === 'CHECKED_WAITING_APPROVAL';
                const isRejectedChecker = status === 'REJECTED_BY_CHECKER';
                const isApprovedWaitingAcc = status === 'APPROVED_WAITING_ACCOUNTING';
                const isAccountingProcessing = status === 'ACCOUNTING_PROCESSING';
                const isTransferredWaiting = status === 'TRANSFERRED_WAITING_CONFIRMATION';
                const isDiscrepancy = status === 'DISCREPANCY_PENDING_REVIEW';
                const isCompleted = status === 'COMPLETED' || status === 'APPROVED';
                const isRejected = status === 'REJECTED';

                const rCreatorId = String(req.creatorId || '').trim().toLowerCase();
                const rCreatorNorm = normalizeStr(req.creatorName);
                const isCreator = Boolean(
                  (rCreatorId && myUserIdentifiers.ids.has(rCreatorId)) ||
                  (rCreatorNorm && myUserIdentifiers.names.has(rCreatorNorm))
                );

                const rCheckId = String(req.checkerId || '').trim().toLowerCase();
                const rCheckNorm = normalizeStr(req.checkerName);
                const isChecker = Boolean(
                  (rCheckId && myUserIdentifiers.ids.has(rCheckId)) ||
                  (rCheckNorm && myUserIdentifiers.names.has(rCheckNorm))
                );

                const rRevId = String(req.reviewerId || '').trim().toLowerCase();
                const rRevNorm = normalizeStr(req.reviewerName);
                const isReviewer = Boolean(
                  (rRevId && myUserIdentifiers.ids.has(rRevId)) ||
                  (rRevNorm && myUserIdentifiers.names.has(rRevNorm))
                );

                const rAccId = String(req.accountantId || '').trim().toLowerCase();
                const rAccNorm = normalizeStr(req.accountantName);
                const isAccountant = Boolean(
                  (rAccId && myUserIdentifiers.ids.has(rAccId)) ||
                  (rAccNorm && myUserIdentifiers.names.has(rAccNorm))
                );

                const userRoleStr = String(user?.role || '').toLowerCase();
                const userTitleStr = String((user as any)?.title || '').toLowerCase();
                const isPureAccountant = !isSystemAdminUser && !isDirectorUser && !isReviewer && !isChecker && (
                  userRoleStr.includes('kế toán') || 
                  userTitleStr.includes('kế toán') || 
                  (canTransferPerm && !canApprovePerm)
                );

                const isHighLeader = isDirectorUser || isSystemAdminUser;

                const canDoCheck = isHighLeader || (!isCreator && !isPureAccountant && (isChecker || canCheckPerm));
                const canDoApprove = isHighLeader || (!isCreator && !isPureAccountant && (!isChecker || allowDualRole) && (isReviewer || canApprovePerm));
                const isAccountantRoleOrPerm = userRoleStr.includes('kế toán') || userTitleStr.includes('kế toán') || canTransferPerm;

                // Phân cấp Kế toán: Kế toán trưởng có toàn quyền xử lý tất cả đơn, còn Kế toán viên chỉ xử lý đơn chỉ định cho mình hoặc đơn kế toán chung
                const isChiefAccountant = isHighLeader || (
                  userRoleStr.includes('kế toán trưởng') ||
                  userTitleStr.includes('kế toán trưởng') ||
                  userRoleStr.includes('trưởng phòng kế toán') ||
                  userTitleStr.includes('trưởng phòng kế toán') ||
                  userRoleStr.includes('phó phòng kế toán') ||
                  userTitleStr.includes('phó phòng kế toán')
                );

                // Đơn chưa chỉ định đích danh (để trống hoặc ghi Kế toán chung)
                const isGeneralAccountantRequest = !req.accountantId || 
                  !req.accountantName || 
                  normalizeStr(req.accountantName).includes('kế toán chung') || 
                  normalizeStr(req.accountantName).includes('bộ phận kế toán');

                // Kế toán chỉ được thao tác chuyển khoản/tải UNC khi có quyền PROCESS_FUND_TRANSFER (trừ lãnh đạo cấp cao nhất)
                const canDoTransfer = isHighLeader || (canTransferPerm && (isChiefAccountant || isAccountant || isGeneralAccountantRequest));
                const canDoConfirm = isHighLeader || isCreator;

                const curProjObj = projects.find(p => p.code === (req.projectCode || selectedProject));
                const pName = curProjObj?.name || req.projectName || req.projectCode || 'Dự án';
                const numericAmount = Number(req.amount || 0);
                const reviewerName = user?.name || user?.username || 'Quản lý';

                return (
                  <div key={`m-${req.id}`} className="bg-white rounded-none border border-slate-200 p-3.5 shadow-xs space-y-2.5">
                    {/* Header Card: Người tạo & Số tiền */}
                    <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                      <div>
                        <div className="font-bold text-slate-800 text-sm">{req.creatorName}</div>
                        <div className="text-[11px] text-slate-500">{req.neededDate ? `Ngày cần: ${req.neededDate}` : 'Chưa định ngày'} • {req.type}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-black text-blue-600 text-base">{numericAmount.toLocaleString('vi-VN')} đ</div>
                        <div>
                          {isPendingCheck && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-amber-700 border border-slate-200">
                              Chờ kiểm tra
                            </span>
                          )}
                          {isNeedMoreInfo && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-amber-700 border border-slate-200">
                              Cần bổ sung TT
                            </span>
                          )}
                          {isCheckedWaiting && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-blue-700 border border-slate-200">
                              Đã kiểm tra - Chờ duyệt
                            </span>
                          )}
                          {isRejectedChecker && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              Ktra từ chối
                            </span>
                          )}
                          {isApprovedWaitingAcc && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-slate-800 border border-slate-200">
                              Đã duyệt - Chờ chuyển
                            </span>
                          )}
                          {isAccountingProcessing && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-slate-800 border border-slate-200">
                              Kế toán đang xử lý
                            </span>
                          )}
                          {isTransferredWaiting && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-50 text-slate-800 border border-slate-200">
                              Chờ xác nhận nhận tiền
                            </span>
                          )}
                          {isDiscrepancy && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              ⚠ Cần đối soát (Lệch tiền)
                            </span>
                          )}
                          {isCompleted && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-white text-emerald-700 border border-emerald-300">
                              ✓ Đã cấp tiền
                            </span>
                          )}
                          {isRejected && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              ✕ Từ chối
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Mục đích & Ghi chú */}
                    <div className="text-xs text-slate-700">
                      <div className="font-semibold text-slate-900">{req.purpose}</div>
                      {req.note && <div className="text-[11px] text-slate-500 italic mt-0.5">Ghi chú: {req.note}</div>}
                      {req.rejectReason && <div className="text-[11px] text-rose-600 font-semibold mt-0.5">Lý do từ chối: {req.rejectReason}</div>}
                      {req.moreInfoReason && <div className="text-[11px] text-cyan-700 font-semibold mt-0.5">Yêu cầu bổ sung: {req.moreInfoReason}</div>}
                    </div>

                    {/* Chi tiết phân công: Kiểm tra - Duyệt - Kế toán */}
                    <div className="grid grid-cols-3 gap-1 bg-slate-50 p-2 rounded-none text-[11px] text-slate-600">
                      <div>
                        <span className="text-slate-500 block text-[11px] uppercase font-bold">Kiểm tra</span>
                        <span className="font-semibold truncate block">{req.checkerName || 'Chưa có'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px] uppercase font-bold">Duyệt</span>
                        <span className="font-semibold truncate block">{req.reviewerName || 'Chưa có'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px] uppercase font-bold">Kế toán</span>
                        <span className="font-semibold truncate block">{req.accountantName || 'Chung'}</span>
                      </div>
                    </div>

                    {/* Nút Thao tác trên điện thoại: To, Rõ, Dễ chạm */}
                    <div className="flex items-center justify-between gap-1.5 pt-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setFundRequestHistoryModal({ isOpen: true, req })}
                          className="px-2.5 py-1.5 rounded-none bg-slate-100 active:bg-slate-200 text-slate-700 font-bold text-xs"
                        >
                          Lịch sử
                        </button>
                        {req.transferDocUrl && (
                          <button
                            type="button"
                            onClick={() => openPreview(req.transferDocUrl)}
                            className="px-2.5 py-1.5 rounded-none bg-purple-50 active:bg-purple-100 text-purple-700 font-bold text-xs border border-purple-200"
                          >
                            Xem UNC
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {/* BƯỚC 1: KIỂM TRA */}
                        {isPendingCheck && canDoCheck && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                const nowIso = new Date().toISOString();
                                const auditEntry = {
                                  action: 'XÁC NHẬN ĐÃ KIỂM TRA',
                                  actorId: user?.id || '',
                                  actorName: reviewerName,
                                  actorRole: 'Người kiểm tra',
                                  timestamp: nowIso,
                                  note: 'Hồ sơ, số tiền và mục đích hợp lệ. Chuyển Lãnh đạo phê duyệt.'
                                };

                                if (req.id && !req.id.startsWith('notif-') && !req.id.startsWith('fund-')) {
                                  try {
                                    await api.fundRequests.review(req.id, {
                                      status: 'CHECKED_WAITING_APPROVAL',
                                      checkedAt: nowIso,
                                      auditEntry
                                    });
                                  } catch (err: any) {
                                    console.error('Lỗi khi cập nhật kiểm tra:', err);
                                    triggerToast(err?.message || 'Lỗi máy chủ! Không thể xác nhận kiểm tra.', 'warning');
                                    return;
                                  }
                                }

                                setReviewedFundActions(prev => ({
                                  ...prev,
                                  [req.id]: { status: 'CHECKED_WAITING_APPROVAL', time: nowIso, reviewer: reviewerName },
                                  ...(req.notificationId ? { [req.notificationId]: { status: 'CHECKED_WAITING_APPROVAL', time: nowIso, reviewer: reviewerName } } : {})
                                }));

                                cachedFundRequests = cachedFundRequests.map(r => r.id === req.id ? {
                                  ...r,
                                  status: 'CHECKED_WAITING_APPROVAL',
                                  checkedAt: nowIso,
                                  history: [...(r.history || []), auditEntry]
                                } : r);
                                setFundRequests(prev => prev.map(r => r.id === req.id ? {
                                  ...r,
                                  status: 'CHECKED_WAITING_APPROVAL',
                                  checkedAt: nowIso,
                                  history: [...(r.history || []), auditEntry]
                                } : r));

                                if (addNotification && req.reviewerId) {
                                  const nowTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN');
                                  const pCodeParam = req.projectCode || selectedProject || '';
                                  const linkBase = pCodeParam
                                    ? `/projects/${encodeURIComponent(pCodeParam)}/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`
                                    : `/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`;

                                  await addNotification({
                                    title: `Yêu cầu cấp quỹ đã kiểm tra: ${pName}`,
                                    message: `Người kiểm tra: ${reviewerName} lúc ${nowTimeStr}. Nội dung: Đã kiểm tra hồ sơ hợp lệ. Số tiền: ${numericAmount.toLocaleString('vi-VN')} đ cho ${req.creatorName}. Trạng thái: Đã kiểm tra - Chờ duyệt. Vui lòng phê duyệt & chỉ định kế toán.`,
                                    type: `fund_request_pending:::${req.reviewerId}:::${req.reviewerName}`,
                                    icon: 'verified_user',
                                    link: linkBase,
                                    senderId: user?.id,
                                    senderName: reviewerName
                                  }).catch(() => {});
                                }

                                triggerToast('Đã xác nhận kiểm tra và gửi Lãnh đạo duyệt!', 'success');
                              }}
                              className="px-3 py-1.5 rounded-none bg-indigo-600 active:bg-indigo-700 text-white font-bold text-xs shadow-xs"
                            >
                              Đã kiểm tra
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setFundRequestRejectModal({
                                  isOpen: true,
                                  req,
                                  reason: '',
                                  actionType: 'NEED_MORE_INFO'
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-none bg-cyan-50 active:bg-cyan-100 text-cyan-800 border border-cyan-200 font-bold text-xs"
                            >
                              Bổ sung
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setFundRequestRejectModal({
                                  isOpen: true,
                                  req,
                                  reason: '',
                                  actionType: 'REJECT_CHECKER'
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-none bg-rose-50 active:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs"
                            >
                              Từ chối
                            </button>
                          </>
                        )}

                        {/* BƯỚC 2: LÃNH ĐẠO DUYỆT */}
                        {(isCheckedWaiting || (isPendingCheck && allowDirectApproval)) && canDoApprove && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const defaultAccId = useUIStore.getState().defaultAccountantId || '';
                                const defaultAccName = useUIStore.getState().defaultAccountantName || '';
                                const matchedAcc = engineers.find(e => e.id === (req.accountantId || defaultAccId));
                                setFundRequestApproveModal({
                                  isOpen: true,
                                  req,
                                  selectedAccountantId: req.accountantId || defaultAccId || '',
                                  selectedAccountantName: req.accountantName || matchedAcc?.name || defaultAccName || '',
                                  note: ''
                                });
                              }}
                              className="px-3.5 py-1.5 rounded-none bg-emerald-600 active:bg-emerald-700 text-white font-bold text-xs shadow-xs"
                            >
                              Duyệt
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setFundRequestRejectModal({
                                  isOpen: true,
                                  req,
                                  reason: '',
                                  actionType: 'REJECT'
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-none bg-rose-50 active:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs"
                            >
                              Từ chối
                            </button>
                          </>
                        )}

                        {/* BƯỚC 3: KẾ TOÁN */}
                        {(isApprovedWaitingAcc || isAccountingProcessing) && canDoTransfer && (
                          <>
                            {isApprovedWaitingAcc && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const nowIso = new Date().toISOString();
                                  const auditEntry = {
                                    action: 'KẾ TOÁN TIẾP NHẬN XỬ LÝ',
                                    actorId: user?.id || '',
                                    actorName: reviewerName,
                                    actorRole: 'Kế toán',
                                    timestamp: nowIso,
                                    note: 'Kế toán đã tiếp nhận hồ sơ và đang làm thủ tục chuyển khoản ngân hàng.'
                                  };

                                  if (req.id && !req.id.startsWith('notif-') && !req.id.startsWith('fund-')) {
                                    try {
                                      // 1. Kiểm tra trạng thái thực tế từ server trước khi gọi RPC
                                      const latest = await api.fundRequests.getById(req.id);
                                      if (latest && latest.status !== 'APPROVED_WAITING_ACCOUNTING') {
                                        await fetchFundRequests(1, false);
                                        triggerToast(`Yêu cầu chưa được Lãnh đạo duyệt trên Database (Trạng thái thực tế: ${latest.status || 'Chờ kiểm tra'}). Đang làm mới danh sách...`, 'warning');
                                        return;
                                      }

                                      await api.fundRequests.review(req.id, {
                                        status: 'ACCOUNTING_PROCESSING',
                                        accountantId: user?.id,
                                        accountantName: reviewerName,
                                        accountantReceivedAt: nowIso,
                                        auditEntry
                                      });
                                    } catch (err: any) {
                                      console.error('Lỗi khi tiếp nhận xử lý:', err);
                                      await fetchFundRequests(1, false);
                                      triggerToast(err?.message || 'Lỗi máy chủ! Không thể lưu trạng thái tiếp nhận.', 'warning');
                                      return;
                                    }
                                  }

                                  cachedFundRequests = cachedFundRequests.map(r => r.id === req.id ? {
                                    ...r,
                                    status: 'ACCOUNTING_PROCESSING',
                                    accountantId: user?.id,
                                    accountantName: reviewerName,
                                    accountantReceivedAt: nowIso,
                                    history: [...(r.history || []), auditEntry]
                                  } : r);
                                  setFundRequests(prev => prev.map(r => r.id === req.id ? {
                                    ...r,
                                    status: 'ACCOUNTING_PROCESSING',
                                    accountantId: user?.id,
                                    accountantName: reviewerName,
                                    accountantReceivedAt: nowIso,
                                    history: [...(r.history || []), auditEntry]
                                  } : r));

                                  triggerToast('Đã tiếp nhận xử lý chuyển khoản!', 'info');
                                }}
                                className="px-2.5 py-1.5 rounded-none bg-amber-600 active:bg-amber-700 text-white font-bold text-xs"
                              >
                                Tiếp nhận
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setFundRequestTransferModal({
                                  isOpen: true,
                                  req,
                                  actualAmount: req.amount ? Number(req.amount).toLocaleString('vi-VN') : '',
                                  transferDate: new Date().toISOString().split('T')[0],
                                  txCode: '',
                                  docUrl: req.transferDocUrl || '',
                                  note: ''
                                });
                              }}
                              className="px-3 py-1.5 rounded-none bg-purple-600 active:bg-purple-700 text-white font-bold text-xs shadow-xs"
                            >
                              Tải UNC
                            </button>
                          </>
                        )}

                        {/* BƯỚC 4: NGƯỜI TẠO XÁC NHẬN */}
                        {isTransferredWaiting && canDoConfirm && (
                          <button
                            type="button"
                            onClick={() => {
                              setFundRequestConfirmModal({
                                isOpen: true,
                                req,
                                receiptStatus: 'FULL',
                                actualReceivedAmount: req.amount ? Number(req.amount).toLocaleString('vi-VN') : '',
                                note: ''
                              });
                            }}
                            className="px-3.5 py-1.5 rounded-none bg-emerald-600 active:bg-emerald-700 text-white font-bold text-xs shadow-xs"
                          >
                            Xác nhận nhận tiền
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              });
            })()}
          </div>

          <div className="flex items-center justify-between pt-2">
            <div>
              {fundRequestHasMore && (
                <button
                  type="button"
                  disabled={fundRequestsLoading}
                  onClick={() => fetchFundRequests(fundRequestPage + 1, true)}
                  className="px-3 py-1.5 border border-primary/40 rounded-none text-xs font-bold text-primary hover:bg-primary/5 transition-colors disabled:opacity-50"
                >
                  {fundRequestsLoading ? 'Đang tải thêm...' : `Xem thêm yêu cầu cũ (Trang ${fundRequestPage + 1})`}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setFundRequestListOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-none text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Đóng
            </button>
          </div>
        </div>
      </Modal>

      {/* MODAL TỪ CHỐI / BỔ SUNG YÊU CẦU CẤP QUỸ */}
      <Modal
        isOpen={fundRequestRejectModal.isOpen}
        onClose={() => setFundRequestRejectModal({ isOpen: false, req: null, reason: '', actionType: 'REJECT' })}
        title={
          fundRequestRejectModal.actionType === 'NEED_MORE_INFO'
            ? 'Yêu cầu bổ sung hồ sơ / thông tin'
            : fundRequestRejectModal.actionType === 'REJECT_CHECKER'
              ? 'Người kiểm tra từ chối yêu cầu'
              : 'Lãnh đạo từ chối yêu cầu cấp quỹ'
        }
        icon={fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'help' : 'cancel'}
        size="md"
      >
        <form
          className="p-4 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const req = fundRequestRejectModal.req;
            if (!req) return;

            const reason = fundRequestRejectModal.reason.trim() || (fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'Vui lòng bổ sung thêm thông tin' : 'Không được phê duyệt');
            const nowIso = new Date().toISOString();
            const reviewerName = user?.name || user?.username || 'Quản lý';

            let nextStatus: any = 'REJECTED';
            let actionTitle = 'TỪ CHỐI CẤP QUỸ';
            let notifTitle = 'Yêu cầu cấp quỹ bị từ chối';

            if (fundRequestRejectModal.actionType === 'NEED_MORE_INFO') {
              nextStatus = 'NEED_MORE_INFO';
              actionTitle = 'YÊU CẦU BỔ SUNG THÔNG TIN';
              notifTitle = 'Yêu cầu cấp quỹ cần bổ sung hồ sơ';
            } else if (fundRequestRejectModal.actionType === 'REJECT_CHECKER') {
              nextStatus = 'REJECTED_BY_CHECKER';
              actionTitle = 'NGƯỜI KIỂM TRA TỪ CHỐI';
              notifTitle = 'Người kiểm tra đã từ chối yêu cầu cấp quỹ';
            }

            const curProjObj = projects.find(p => p.code === (req.projectCode || selectedProject));
            const pName = curProjObj?.name || req.projectName || req.projectCode || 'Dự án';

            const auditEntry = {
              action: actionTitle,
              actorId: user?.id || '',
              actorName: reviewerName,
              actorRole: fundRequestRejectModal.actionType === 'NEED_MORE_INFO' || fundRequestRejectModal.actionType === 'REJECT_CHECKER' ? 'Người kiểm tra' : 'Lãnh đạo',
              timestamp: nowIso,
              note: reason
            };

            // 1. Gọi API Supabase trước
            if (req.id && !req.id.startsWith('notif-') && !req.id.startsWith('fund-')) {
              try {
                await api.fundRequests.review(req.id, {
                  status: nextStatus,
                  reviewerId: user?.id,
                  reviewerName,
                  rejectReason: nextStatus.startsWith('REJECT') ? reason : undefined,
                  moreInfoReason: nextStatus === 'NEED_MORE_INFO' ? reason : undefined,
                  auditEntry
                });
              } catch (err: any) {
                console.error('Lỗi khi từ chối/yêu cầu bổ sung:', err);
                triggerToast(err?.message || 'Lỗi máy chủ! Không thể thực hiện thao tác.', 'warning');
                return;
              }
            }

            // 2. API thành công -> Cập nhật State giao diện & Local Storage
            setReviewedFundActions(prev => ({
              ...prev,
              [req.id]: { status: nextStatus, reason, time: nowIso, reviewer: reviewerName },
              ...(req.notificationId ? { [req.notificationId]: { status: nextStatus, reason, time: nowIso, reviewer: reviewerName } } : {})
            }));

            cachedFundRequests = cachedFundRequests.map(r => r.id === req.id ? {
              ...r,
              status: nextStatus,
              rejectReason: nextStatus.startsWith('REJECT') ? reason : r.rejectReason,
              moreInfoReason: nextStatus === 'NEED_MORE_INFO' ? reason : r.moreInfoReason,
              history: [...(r.history || []), auditEntry]
            } : r);
            setFundRequests(prev => prev.map(r => r.id === req.id ? {
              ...r,
              status: nextStatus,
              rejectReason: nextStatus.startsWith('REJECT') ? reason : r.rejectReason,
              moreInfoReason: nextStatus === 'NEED_MORE_INFO' ? reason : r.moreInfoReason,
              history: [...(r.history || []), auditEntry]
            } : r));

            // 3. Gửi thông báo cho Người tạo và Người duyệt
            if (addNotification) {
              const nowTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN');
              const pCodeParam = req.projectCode || selectedProject || '';
              const linkBase = pCodeParam
                ? `/projects/${encodeURIComponent(pCodeParam)}/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`
                : `/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`;

              const targetRecipients = [
                { id: req.creatorId, name: req.creatorName },
                { id: req.reviewerId, name: req.reviewerName }
              ].filter(r => r.id || r.name);
              for (const rec of targetRecipients) {
                await addNotification({
                  title: `${notifTitle}: ${pName}`,
                  message: `Người thực hiện: ${reviewerName} lúc ${nowTimeStr}. Yêu cầu cấp quỹ của ${req.creatorName} số tiền ${Number(req.amount || 0).toLocaleString('vi-VN')} đ. Trạng thái: ${nextStatus === 'NEED_MORE_INFO' ? 'Cần bổ sung TT' : 'Từ chối'}. Nội dung: ${reason}`,
                  type: `fund_request_rejected:::${rec.id || ''}:::${rec.name || ''}`,
                  icon: fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'help' : 'cancel',
                  link: linkBase,
                  senderId: user?.id,
                  senderName: reviewerName
                }).catch(() => {});
              }
            }

            setFundRequestRejectModal({ isOpen: false, req: null, reason: '', actionType: 'REJECT' });
            broadcastRealtimeSync('activity_logs');
            // fund-request-updated is emitted by reviewFundRequestRpc
            triggerToast(fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'Đã gửi yêu cầu bổ sung!' : 'Đã từ chối yêu cầu cấp quỹ!', 'info');
          }}
        >
          <div className="text-xs text-slate-600">
            {fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'Gửi yêu cầu bổ sung thông tin tới: ' : 'Bạn đang từ chối yêu cầu cấp quỹ của '}
            <strong className="text-slate-900">{fundRequestRejectModal.req?.creatorName}</strong>{' '}
            số tiền{' '}
            <strong className={fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'text-cyan-700' : 'text-rose-600'}>
              {Number(fundRequestRejectModal.req?.amount || 0).toLocaleString('vi-VN')} đ
            </strong>
            .
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'Nội dung cần bổ sung *' : 'Lý do từ chối (bắt buộc) *'}
            </label>
            <textarea
              required
              rows={3}
              className="w-full border border-slate-300 rounded-none p-2.5 text-xs focus:ring-1 focus:ring-primary focus:border-primary outline-none"
              placeholder={fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'Nêu rõ tài liệu, hóa đơn hoặc thông tin nhân sự cần bổ sung...' : 'Nhập chi tiết lý do từ chối yêu cầu cấp quỹ...'}
              value={fundRequestRejectModal.reason}
              onChange={(e) => setFundRequestRejectModal(prev => ({ ...prev, reason: e.target.value }))}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-slate-700">Chữ ký người đề xuất</label>
              <button
                type="button"
                onClick={() => {
                  const canvas = document.getElementById('creator-fund-sig-canvas') as HTMLCanvasElement | null;
                  const ctx = canvas?.getContext('2d');
                  if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                }}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Vẽ lại
              </button>
            </div>
            <canvas
              id="creator-fund-sig-canvas"
              width={480}
              height={120}
              className="w-full h-28 border border-dashed border-slate-300 rounded-none bg-white cursor-crosshair touch-none"
              onPointerDown={(e) => {
                const canvas = e.currentTarget;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.strokeStyle = '#002060';
                ctx.lineWidth = 2.2;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(x, y);
                canvas.dataset.drawing = '1';
              }}
              onPointerMove={(e) => {
                const canvas = e.currentTarget;
                if (canvas.dataset.drawing !== '1') return;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.lineTo(x, y);
                ctx.stroke();
              }}
              onPointerUp={(e) => { e.currentTarget.dataset.drawing = '0'; }}
              onPointerLeave={(e) => { e.currentTarget.dataset.drawing = '0'; }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFundRequestRejectModal({ isOpen: false, req: null, reason: '', actionType: 'REJECT' })}
              className="px-3.5 py-1.5 border border-slate-300 rounded-none text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              className={`px-3.5 py-1.5 text-white rounded-none text-xs font-bold shadow-xs transition-colors ${
                fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'bg-cyan-600 hover:bg-cyan-700' : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {fundRequestRejectModal.actionType === 'NEED_MORE_INFO' ? 'Gửi yêu cầu bổ sung' : 'Xác nhận từ chối'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL LÃNH ĐẠO PHÊ DUYỆT & CHỌN KẾ TOÁN XỬ LÝ */}
      <Modal
        isOpen={fundRequestApproveModal.isOpen}
        onClose={() => setFundRequestApproveModal({ isOpen: false, req: null, selectedAccountantId: '', selectedAccountantName: '', note: '' })}
        title="Lãnh đạo Phê duyệt Cấp quỹ"
        icon="verified_user"
        size="md"
      >
        <form
          className="p-4 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const req = fundRequestApproveModal.req;
            if (!req) return;

            const isApproverHighest = isHighestLevelPerson(user);

            if (!fundRequestApproveModal.selectedAccountantId && !isApproverHighest) {
              triggerToast('Vui lòng chọn Kế toán phụ trách xử lý chuyển khoản!', 'warning');
              return;
            }

            const nowIso = new Date().toISOString();
            const reviewerName = user?.name || user?.username || 'Lãnh đạo';
            const curProjObj = projects.find(p => p.code === (req.projectCode || selectedProject));
            const pName = curProjObj?.name || req.projectName || req.projectCode || 'Dự án';
            const numericAmount = Number(req.amount || 0);

            const allowDirectApproval = useUIStore.getState().allowDirectFundApproval;
            const isDirect = allowDirectApproval && (req.status === 'PENDING_CHECK' || req.status === 'PENDING');

            const hasSpecificAccountant = Boolean(fundRequestApproveModal.selectedAccountantId);
            const assignedAccountantName = fundRequestApproveModal.selectedAccountantName || '';

            const auditEntry = {
              action: 'LÃNH ĐẠO PHÊ DUYỆT',
              actorId: user?.id || '',
              actorName: reviewerName,
              actorRole: 'Lãnh đạo / Người duyệt',
              timestamp: nowIso,
              note: fundRequestApproveModal.note
                ? `${fundRequestApproveModal.note} (${hasSpecificAccountant ? `Chỉ định kế toán: ${assignedAccountantName}` : 'Chuyển Bộ phận Kế toán'})`
                : (hasSpecificAccountant
                  ? `Phê duyệt cấp quỹ thành công. Chỉ định kế toán xử lý: ${assignedAccountantName}`
                  : `Phê duyệt cấp quỹ thành công. Chuyển Bộ phận Kế toán xử lý.`)
            };

            // 1. Gọi API cập nhật server trước
            if (req.id && !req.id.startsWith('notif-') && !req.id.startsWith('fund-')) {
              try {
                await api.fundRequests.review(req.id, {
                  status: 'APPROVED_WAITING_ACCOUNTING',
                  reviewerId: user?.id,
                  reviewerName,
                  reviewedAt: nowIso,
                  accountantId: fundRequestApproveModal.selectedAccountantId || null,
                  accountantName: assignedAccountantName || null,
                  isDirectApproval: isDirect,
                  auditEntry
                });
              } catch (err: any) {
                console.error('Lỗi khi phê duyệt cấp quỹ:', err);
                triggerToast(err?.message || 'Lỗi máy chủ! Không thể lưu trạng thái phê duyệt.', 'warning');
                return;
              }
            }

            // 2. API thành công -> Cập nhật State giao diện & Local Storage
            setReviewedFundActions(prev => ({
              ...prev,
              [req.id]: { status: 'APPROVED_WAITING_ACCOUNTING', time: nowIso, reviewer: reviewerName },
              ...(req.notificationId ? { [req.notificationId]: { status: 'APPROVED_WAITING_ACCOUNTING', time: nowIso, reviewer: reviewerName } } : {})
            }));

            cachedFundRequests = cachedFundRequests.map(r => r.id === req.id ? {
              ...r,
              status: 'APPROVED_WAITING_ACCOUNTING',
              reviewedAt: nowIso,
              reviewedBy: reviewerName,
              accountantId: fundRequestApproveModal.selectedAccountantId || '',
              accountantName: assignedAccountantName,
              history: [...(r.history || []), auditEntry]
            } : r);
            setFundRequests(prev => prev.map(r => r.id === req.id ? {
              ...r,
              status: 'APPROVED_WAITING_ACCOUNTING',
              reviewedAt: nowIso,
              reviewedBy: reviewerName,
              accountantId: fundRequestApproveModal.selectedAccountantId || '',
              accountantName: assignedAccountantName,
              history: [...(r.history || []), auditEntry]
            } : r));

            // 3. Bắn thông báo cho Kế toán được chọn (hoặc tất cả Kế toán) & Người tạo đơn
            if (addNotification) {
              const nowTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN');
              const pCodeParam = req.projectCode || selectedProject || '';
              const linkBase = pCodeParam
                ? `/projects/${encodeURIComponent(pCodeParam)}/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`
                : `/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`;

              if (hasSpecificAccountant) {
                // Gửi kế toán được chỉ định
                await addNotification({
                  title: `Lãnh đạo đã duyệt cấp quỹ: ${pName}`,
                  message: `Lãnh đạo: ${reviewerName} phê duyệt lúc ${nowTimeStr}. Số tiền: ${numericAmount.toLocaleString('vi-VN')} đ cho ${req.creatorName}. Trạng thái: Đã duyệt - Chờ chuyển tiền. Chỉ định bạn xử lý chuyển khoản & đính kèm UNC.`,
                  type: `fund_request_pending:::${fundRequestApproveModal.selectedAccountantId}:::${assignedAccountantName}`,
                  icon: 'account_balance',
                  link: linkBase,
                  senderId: user?.id,
                  senderName: reviewerName
                }).catch(() => {});
              } else {
                // Cấp cao nhất để trống kế toán -> Gửi cho tất cả nhân sự Kế toán
                const targetAccountants = engineers.filter(eng => {
                  if (eng.isLocked || (eng as any).is_locked) return false;
                  const perms = eng.permissions || [];
                  return perms.includes('PROCESS_FUND_TRANSFER') ||
                    String(eng.role || '').toLowerCase().includes('kế toán') ||
                    String(eng.title || '').toLowerCase().includes('kế toán');
                });
                for (const acc of targetAccountants) {
                  await addNotification({
                    title: `Lãnh đạo đã duyệt cấp quỹ: ${pName}`,
                    message: `Lãnh đạo: ${reviewerName} phê duyệt lúc ${nowTimeStr}. Số tiền: ${numericAmount.toLocaleString('vi-VN')} đ cho ${req.creatorName}. Trạng thái: Đã duyệt - Chờ chuyển tiền. Vui lòng tiếp nhận xử lý chuyển khoản & đính kèm UNC.`,
                    type: `fund_request_pending:::${acc.id}:::${acc.name}`,
                    icon: 'account_balance',
                    link: linkBase,
                    senderId: user?.id,
                    senderName: reviewerName
                  }).catch(() => {});
                }
              }

              // Gửi người tạo
              if (req.creatorId) {
                await addNotification({
                  title: `Yêu cầu cấp quỹ đã được Lãnh đạo phê duyệt: ${pName}`,
                  message: `Lãnh đạo: ${reviewerName} phê duyệt lúc ${nowTimeStr}. Số tiền: ${numericAmount.toLocaleString('vi-VN')} đ. Trạng thái: Đã duyệt - Chờ chuyển tiền. ${hasSpecificAccountant ? `Kế toán ${assignedAccountantName} đang xử lý chuyển tiền.` : 'Bộ phận Kế toán đang tiếp nhận xử lý chuyển tiền.'}`,
                  type: `fund_request_approved:::${req.creatorId}:::${req.creatorName}`,
                  icon: 'check_circle',
                  link: linkBase,
                  senderId: user?.id,
                  senderName: reviewerName
                }).catch(() => {});
              }
            }

            setFundRequestApproveModal({ isOpen: false, req: null, selectedAccountantId: '', selectedAccountantName: '', note: '' });
            broadcastRealtimeSync('activity_logs');
            // fund-request-updated is emitted by reviewFundRequestRpc
            triggerToast(hasSpecificAccountant
              ? `Đã duyệt yêu cầu cấp quỹ ${numericAmount.toLocaleString('vi-VN')} đ và chuyển kế toán ${assignedAccountantName}!`
              : `Đã duyệt yêu cầu cấp quỹ ${numericAmount.toLocaleString('vi-VN')} đ và chuyển Bộ phận Kế toán!`, 'success');
          }}
        >
          <div className="bg-slate-50 border border-slate-200 rounded-none p-3 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-500">Người đề nghị:</span>
              <strong className="text-slate-900">{fundRequestApproveModal.req?.creatorName}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Mục đích:</span>
              <strong className="text-slate-800">{fundRequestApproveModal.req?.purpose}</strong>
            </div>
            <div className="flex justify-between items-center pt-1 border-t border-slate-200">
              <span className="text-slate-500">Số tiền đề nghị:</span>
              <strong className="text-emerald-600 text-sm font-black">
                {Number(fundRequestApproveModal.req?.amount || 0).toLocaleString('vi-VN')} đ
              </strong>
            </div>
          </div>

          {(() => {
            const isApproverHighest = isHighestLevelPerson(user);
            return (
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[16px] text-purple-600">person_search</span>
                    <span>Chỉ định Kế toán xử lý chuyển khoản {isApproverHighest ? <span className="text-slate-500 font-normal">(Không bắt buộc)</span> : <span className="text-rose-500">*</span>}</span>
                  </span>
                  {isApproverHighest && (
                    <span className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
                      <span className="material-symbols-outlined text-[12px]">verified</span>
                      Cấp cao nhất - Tùy chọn chỉ định
                    </span>
                  )}
                </label>
                <CustomSelect
                  value={fundRequestApproveModal.selectedAccountantId}
                  onChange={e => {
                    const targetId = e.target.value;
                    const eng = engineers.find(item => item.id === targetId);
                    setFundRequestApproveModal(prev => ({
                      ...prev,
                      selectedAccountantId: targetId,
                      selectedAccountantName: eng?.name || ''
                    }));
                  }}
                  searchable={true}
                  className="w-full border rounded-none p-2.5 text-xs bg-white focus:ring-1 focus:ring-primary focus:border-primary"
                >
                  <option value="">{isApproverHighest ? '-- Để trống để tất cả Kế toán cùng nhận việc --' : '-- Chọn Kế toán xử lý --'}</option>
                  {engineers
                    .filter(eng => {
                      if (eng.isLocked || (eng as any).is_locked) return false;
                      // Loại bỏ hoàn toàn tài khoản admin kỹ thuật
                      if (isTechnicalAdminUser(eng)) return false;
                      const perms = eng.permissions || [];
                      const hasPerm = perms.includes('PROCESS_FUND_TRANSFER');
                      const isAccountantRole =
                        String(eng.role || '').toLowerCase().includes('kế toán') ||
                        String(eng.title || '').toLowerCase().includes('kế toán');
                      return hasPerm || isAccountantRole;
                    })
                    .map(eng => (
                      <option key={eng.id} value={eng.id}>
                        {eng.name} ({eng.title || eng.role || 'Kế toán'})
                      </option>
                    ))}
                </CustomSelect>
                <p className="text-[11px] text-slate-500 mt-1">
                  {isApproverHighest
                    ? 'Là cấp cao nhất, bạn có thể chỉ định 1 kế toán cụ thể hoặc để trống để tất cả kế toán cùng nhận việc và hỗ trợ chuyển khoản.'
                    : <>Chỉ các nhân sự có quyền <code>PROCESS_FUND_TRANSFER</code> hoặc vai trò Kế toán mới được phân công.</>}
                </p>
              </div>
            );
          })()}

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">
              Ghi chú / Chỉ đạo của Lãnh đạo
            </label>
            <textarea
              rows={2}
              className="w-full border border-slate-300 rounded-none p-2.5 text-xs focus:ring-1 focus:ring-primary focus:border-primary outline-none"
              placeholder="VD: Đã duyệt, chuyển tiền trước 11h hôm nay..."
              value={fundRequestApproveModal.note}
              onChange={(e) => setFundRequestApproveModal(prev => ({ ...prev, note: e.target.value }))}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-slate-700">Chữ ký người đề xuất</label>
              <button
                type="button"
                onClick={() => {
                  const canvas = document.getElementById('creator-fund-sig-canvas') as HTMLCanvasElement | null;
                  const ctx = canvas?.getContext('2d');
                  if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                }}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Vẽ lại
              </button>
            </div>
            <canvas
              id="creator-fund-sig-canvas"
              width={480}
              height={120}
              className="w-full h-28 border border-dashed border-slate-300 rounded-none bg-white cursor-crosshair touch-none"
              onPointerDown={(e) => {
                const canvas = e.currentTarget;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.strokeStyle = '#002060';
                ctx.lineWidth = 2.2;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(x, y);
                canvas.dataset.drawing = '1';
              }}
              onPointerMove={(e) => {
                const canvas = e.currentTarget;
                if (canvas.dataset.drawing !== '1') return;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.lineTo(x, y);
                ctx.stroke();
              }}
              onPointerUp={(e) => { e.currentTarget.dataset.drawing = '0'; }}
              onPointerLeave={(e) => { e.currentTarget.dataset.drawing = '0'; }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFundRequestApproveModal({ isOpen: false, req: null, selectedAccountantId: '', selectedAccountantName: '', note: '' })}
              className="px-3.5 py-1.5 border border-slate-300 rounded-none text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-none text-xs font-bold shadow-xs transition-colors"
            >
              Phê duyệt & Chuyển Kế toán
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL NGƯỜI TẠO XÁC NHẬN ĐÃ NHẬN TIỀN */}
      <Modal
        isOpen={fundRequestConfirmModal.isOpen}
        onClose={() => setFundRequestConfirmModal({ isOpen: false, req: null, receiptStatus: 'FULL', actualReceivedAmount: '', note: '' })}
        title="Xác nhận Kết quả Nhận tiền Cấp quỹ"
        icon="task_alt"
        size="md"
      >
        <form
          className="p-4 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const req = fundRequestConfirmModal.req;
            if (!req) return;

            const nowIso = new Date().toISOString();
            const reviewerName = user?.name || user?.username || 'Người nhận';
            const curProjObj = projects.find(p => p.code === (req.projectCode || selectedProject));
            const pName = curProjObj?.name || req.projectName || req.projectCode || 'Dự án';
            const targetAmount = Number(req.amount || 0);

            if (fundRequestConfirmModal.receiptStatus === 'FULL') {
              // 1. Nhận đủ -> Chuyển COMPLETED và nạp Expense quỹ duy nhất
              const alreadyHasExpense = expenses.some(exp =>
                (exp.fundRequestId && (exp.fundRequestId === req.id || (req.notificationId && exp.fundRequestId === req.notificationId))) ||
                (exp.notes && (exp.notes.includes(`[FUND_ID:${req.id}]`) || (req.notificationId && exp.notes.includes(`[FUND_ID:${req.notificationId}]`))))
              );

              const auditEntry = {
                action: 'XÁC NHẬN ĐÃ NHẬN TIỀN ĐẦY ĐỦ',
                actorId: user?.id || '',
                actorName: reviewerName,
                actorRole: 'Người nhận / Người tạo',
                timestamp: nowIso,
                note: fundRequestConfirmModal.note || `Đã nhận đủ ${targetAmount.toLocaleString('vi-VN')} đ vào tài khoản. Hoàn tất cấp quỹ.`
              };

              // GỌI RPC TRƯỚC (RPC REVIEW_FUND_REQUEST SẼ NẠP EXPENSE MỘT CÁCH NGUYÊN TỬ TRONG CÙNG TRANSACTION)
              if (req.id && !req.id.startsWith('notif-') && !req.id.startsWith('fund-')) {
                try {
                  await api.fundRequests.review(req.id, {
                    status: 'COMPLETED',
                    confirmedAt: nowIso,
                    auditEntry
                  });
                } catch (err: any) {
                  console.error('Lỗi khi xác nhận hoàn tất cấp quỹ:', err);
                  triggerToast(err?.message || 'Lỗi kết nối máy chủ! Không thể xác nhận nhận tiền.', 'warning');
                  return;
                }
              }

              // Làm mới danh sách chi phí từ máy chủ để hiển thị ngay dòng nạp quỹ vừa được RPC tạo ra một cách nguyên tử
              try {
                await fetchAccounting(true);
              } catch {}

              setReviewedFundActions(prev => ({
                ...prev,
                [req.id]: { status: 'COMPLETED', time: nowIso, reviewer: reviewerName },
                ...(req.notificationId ? { [req.notificationId]: { status: 'COMPLETED', time: nowIso, reviewer: reviewerName } } : {})
              }));

              cachedFundRequests = cachedFundRequests.map(r => r.id === req.id ? {
                ...r,
                status: 'COMPLETED',
                confirmedAt: nowIso,
                history: [...(r.history || []), auditEntry]
              } : r);
              setFundRequests(prev => prev.map(r => r.id === req.id ? {
                ...r,
                status: 'COMPLETED',
                confirmedAt: nowIso,
                history: [...(r.history || []), auditEntry]
              } : r));

              if (addNotification) {
                const nowTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN');
                const notifTargets = [
                  { id: req.accountantId, name: req.accountantName },
                  { id: req.reviewerId, name: req.reviewerName },
                  { id: req.checkerId, name: req.checkerName }
                ].filter(r => r.id || r.name);
                const pCodeParam = req.projectCode || selectedProject || '';
                const linkBase = pCodeParam
                  ? `/projects/${encodeURIComponent(pCodeParam)}/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`
                  : `/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`;

                for (const target of notifTargets) {
                  await addNotification({
                    title: `Cấp quỹ hoàn tất: ${pName}`,
                    message: `Người tạo: ${req.creatorName} đã xác nhận nhận đủ ${targetAmount.toLocaleString('vi-VN')} đ lúc ${nowTimeStr}. Trạng thái: Đã cấp tiền (Hoàn tất). Đã ghi nhận nạp quỹ dự án thành công.`,
                    type: `fund_request_completed:::${target.id || ''}:::${target.name || ''}`,
                    icon: 'task_alt',
                    link: linkBase,
                    senderId: user?.id,
                    senderName: reviewerName
                  }).catch(() => {});
                }
              }

              triggerToast(`Đã xác nhận nhận đủ tiền và nạp ${targetAmount.toLocaleString('vi-VN')} đ vào quỹ dự án!`, 'success');
            } else {
              // Nhận thiếu hoặc chưa nhận được tiền -> Chuyển sang trạng thái chính thức: DISCREPANCY_PENDING_REVIEW (Đang đối soát)
              const recAmount = Number(String(fundRequestConfirmModal.actualReceivedAmount || '').replace(/\D/g, '')) || 0;
              const statusDesc = fundRequestConfirmModal.receiptStatus === 'PARTIAL'
                ? `Nhận thiếu (Thực nhận: ${recAmount.toLocaleString('vi-VN')} đ / Đề nghị: ${targetAmount.toLocaleString('vi-VN')} đ)`
                : `Chưa nhận được tiền`;

              const auditEntry = {
                action: `CẢNH BÁO ĐỐI SOÁT: ${statusDesc.toUpperCase()}`,
                actorId: user?.id || '',
                actorName: reviewerName,
                actorRole: 'Người nhận / Người tạo',
                timestamp: nowIso,
                note: fundRequestConfirmModal.note
                  ? `${statusDesc}. Phản hồi: ${fundRequestConfirmModal.note}`
                  : `${statusDesc}. Yêu cầu kế toán kiểm tra lại lệnh chuyển khoản.`
              };

              if (req.id && !req.id.startsWith('notif-') && !req.id.startsWith('fund-')) {
                try {
                  await api.fundRequests.review(req.id, {
                    status: 'DISCREPANCY_PENDING_REVIEW',
                    actualReceivedAmount: recAmount,
                    auditEntry
                  });
                } catch (err: any) {
                  console.error('Lỗi khi ghi nhận đối soát:', err);
                  triggerToast(err?.message || 'Lỗi khi cập nhật trạng thái đối soát', 'warning');
                  return;
                }
              }

              cachedFundRequests = cachedFundRequests.map(r => r.id === req.id ? {
                ...r,
                status: 'DISCREPANCY_PENDING_REVIEW',
                actualReceivedAmount: recAmount,
                history: [...(r.history || []), auditEntry]
              } : r);
              setFundRequests(prev => prev.map(r => r.id === req.id ? {
                ...r,
                status: 'DISCREPANCY_PENDING_REVIEW',
                actualReceivedAmount: recAmount,
                history: [...(r.history || []), auditEntry]
              } : r));

              if (addNotification) {
                const nowTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN');
                const notifTargets = [
                  { id: req.accountantId, name: req.accountantName },
                  { id: req.reviewerId, name: req.reviewerName },
                  { id: req.checkerId, name: req.checkerName }
                ].filter(r => r.id || r.name);
                const pCodeParam = req.projectCode || selectedProject || '';
                const linkBase = pCodeParam
                  ? `/projects/${encodeURIComponent(pCodeParam)}/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`
                  : `/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`;

                for (const target of notifTargets) {
                  await addNotification({
                    title: `Cảnh báo đối soát cấp quỹ: ${pName}`,
                    message: `Người tạo: ${req.creatorName} phản hồi lúc ${nowTimeStr}: ${statusDesc}. Lý do/Ghi chú: ${fundRequestConfirmModal.note || 'Chưa ghi rõ'}. Trạng thái: Đã chuyển - Chờ đối soát. Vui lòng kiểm tra lại UNC.`,
                    type: `fund_request_issue:::${target.id || ''}:::${target.name || ''}`,
                    icon: 'warning',
                    link: linkBase,
                    senderId: user?.id,
                    senderName: reviewerName
                  }).catch(() => {});
                }
              }

              triggerToast(`Đã gửi cảnh báo đối soát đến Kế toán và Lãnh đạo!`, 'warning');
            }

            setFundRequestConfirmModal({ isOpen: false, req: null, receiptStatus: 'FULL', actualReceivedAmount: '', note: '' });
          }}
        >
          <div className="bg-slate-50 border border-slate-200 rounded-none p-3 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500">Mục đích cấp quỹ:</span>
              <strong className="text-slate-800">{fundRequestConfirmModal.req?.purpose}</strong>
            </div>
            <div className="flex justify-between items-center pt-1 border-t border-slate-200">
              <span className="text-slate-500">Số tiền đề nghị:</span>
              <strong className="text-blue-600 text-sm font-black">
                {Number(fundRequestConfirmModal.req?.amount || 0).toLocaleString('vi-VN')} đ
              </strong>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-2">
              Tình trạng nhận tiền thực tế *
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setFundRequestConfirmModal(prev => ({ ...prev, receiptStatus: 'FULL' }))}
                className={`p-2.5 rounded-none border text-xs font-bold text-center transition-all ${
                  fundRequestConfirmModal.receiptStatus === 'FULL'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-400/30'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                ✓ Đã nhận đủ
              </button>
              <button
                type="button"
                onClick={() => setFundRequestConfirmModal(prev => ({ ...prev, receiptStatus: 'PARTIAL' }))}
                className={`p-2.5 rounded-none border text-xs font-bold text-center transition-all ${
                  fundRequestConfirmModal.receiptStatus === 'PARTIAL'
                    ? 'border-amber-500 bg-amber-50 text-amber-800 ring-2 ring-amber-400/30'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                ⚠ Nhận thiếu
              </button>
              <button
                type="button"
                onClick={() => setFundRequestConfirmModal(prev => ({ ...prev, receiptStatus: 'NOT_RECEIVED' }))}
                className={`p-2.5 rounded-none border text-xs font-bold text-center transition-all ${
                  fundRequestConfirmModal.receiptStatus === 'NOT_RECEIVED'
                    ? 'border-rose-500 bg-rose-50 text-rose-800 ring-2 ring-rose-400/30'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                ✕ Chưa nhận được
              </button>
            </div>
          </div>

          {fundRequestConfirmModal.receiptStatus === 'PARTIAL' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-800">
                  Số tiền thực nhận (VNĐ) *
                </label>
                {(() => {
                  const num = Number(String(fundRequestConfirmModal.actualReceivedAmount || '').replace(/\D/g, ''));
                  return num > 0 ? (
                    <span className="text-xs font-black text-emerald-600">
                      {num.toLocaleString('vi-VN')} đ
                    </span>
                  ) : null;
                })()}
              </div>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  className="w-full border border-slate-300 rounded-none p-2.5 pr-8 text-xs font-bold text-slate-800 focus:ring-1 focus:ring-primary focus:border-primary outline-none"
                  placeholder="Nhập số tiền thực tế nhận được..."
                  value={fundRequestConfirmModal.actualReceivedAmount}
                  onChange={e => {
                    const raw = e.target.value.replace(/\D/g, '');
                    const formatted = raw ? Number(raw).toLocaleString('vi-VN') : '';
                    setFundRequestConfirmModal(prev => ({ ...prev, actualReceivedAmount: formatted }));
                  }}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 pointer-events-none">
                  đ
                </span>
              </div>
              {(() => {
                const num = Number(String(fundRequestConfirmModal.actualReceivedAmount || '').replace(/\D/g, ''));
                if (!num || num <= 0) return null;
                const words = numberToVietnameseWords(num);
                return (
                  <div className="mt-1 text-[11px] font-semibold text-slate-600 italic">
                    Bằng chữ: <span className="text-emerald-700 font-bold">{words}</span>
                  </div>
                );
              })()}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">
              Ghi chú phản hồi / Chi tiết đối soát
            </label>
            <textarea
              rows={2}
              className="w-full border border-slate-300 rounded-none p-2.5 text-xs focus:ring-1 focus:ring-primary focus:border-primary outline-none"
              placeholder={
                fundRequestConfirmModal.receiptStatus === 'FULL'
                  ? 'VD: Đã nhận đủ tiền lúc 10:15 qua tài khoản VCB...'
                  : 'VD: Tài khoản chưa thấy biến động số dư hoặc chỉ nhận được 3 triệu...'
              }
              value={fundRequestConfirmModal.note}
              onChange={(e) => setFundRequestConfirmModal(prev => ({ ...prev, note: e.target.value }))}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-slate-700">Chữ ký người đề xuất</label>
              <button
                type="button"
                onClick={() => {
                  const canvas = document.getElementById('creator-fund-sig-canvas') as HTMLCanvasElement | null;
                  const ctx = canvas?.getContext('2d');
                  if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                }}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Vẽ lại
              </button>
            </div>
            <canvas
              id="creator-fund-sig-canvas"
              width={480}
              height={120}
              className="w-full h-28 border border-dashed border-slate-300 rounded-none bg-white cursor-crosshair touch-none"
              onPointerDown={(e) => {
                const canvas = e.currentTarget;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.strokeStyle = '#002060';
                ctx.lineWidth = 2.2;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(x, y);
                canvas.dataset.drawing = '1';
              }}
              onPointerMove={(e) => {
                const canvas = e.currentTarget;
                if (canvas.dataset.drawing !== '1') return;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.lineTo(x, y);
                ctx.stroke();
              }}
              onPointerUp={(e) => { e.currentTarget.dataset.drawing = '0'; }}
              onPointerLeave={(e) => { e.currentTarget.dataset.drawing = '0'; }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFundRequestConfirmModal({ isOpen: false, req: null, receiptStatus: 'FULL', actualReceivedAmount: '', note: '' })}
              className="px-3.5 py-1.5 border border-slate-300 rounded-none text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              className={`px-4 py-1.5 text-white rounded-none text-xs font-bold shadow-xs transition-colors ${
                fundRequestConfirmModal.receiptStatus === 'FULL'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : fundRequestConfirmModal.receiptStatus === 'PARTIAL'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {fundRequestConfirmModal.receiptStatus === 'FULL' ? 'Xác nhận hoàn tất' : 'Gửi phản hồi đối soát'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL KẾ TOÁN UPLOAD CHỨNG TỪ UNC */}
      <Modal
        isOpen={fundRequestTransferModal.isOpen}
        onClose={() => setFundRequestTransferModal({ isOpen: false, req: null, actualAmount: '', transferDate: new Date().toISOString().split('T')[0], txCode: '', docUrl: '', note: '' })}
        title="Xác nhận Chuyển khoản & Đính kèm Chứng từ UNC"
        icon="payments"
        size="md"
      >
        <form
          className="p-4 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const req = fundRequestTransferModal.req;
            if (!req) return;

            if (!fundRequestTransferModal.docUrl) {
              triggerToast('Kế toán bắt buộc phải tải lên chứng từ Ủy nhiệm chi (UNC) / Bill chuyển tiền!', 'warning');
              return;
            }

            const nowIso = new Date().toISOString();
            const reviewerName = user?.name || user?.username || 'Kế toán';
            const curProjObj = projects.find(p => p.code === (req.projectCode || selectedProject));
            const pName = curProjObj?.name || req.projectName || req.projectCode || 'Dự án';
            // Luôn strip non-digit trước khi parse để tránh "1.000.000.000" → 1
            const rawActual = String(fundRequestTransferModal.actualAmount ?? '').replace(/[^0-9]/g, '')
              || String(req.amount ?? '').replace(/[^0-9]/g, '');
            const numericAmount = Number(rawActual) || 0;
            if (!numericAmount || isNaN(numericAmount) || numericAmount <= 0) {
              triggerToast('Vui lòng nhập số tiền thực chuyển hợp lệ lớn hơn 0!', 'warning');
              return;
            }

            const auditEntry = {
              action: 'KẾ TOÁN ĐÃ CHUYỂN TIỀN & ĐÍNH KÈM UNC',
              actorId: user?.id || '',
              actorName: reviewerName,
              actorRole: 'Kế toán',
              timestamp: nowIso,
              note: fundRequestTransferModal.note
                ? `${fundRequestTransferModal.note} (Số tiền: ${numericAmount.toLocaleString('vi-VN')} đ, Mã GD: ${fundRequestTransferModal.txCode || 'N/A'})`
                : `Đã thực hiện chuyển khoản ${numericAmount.toLocaleString('vi-VN')} đ thành công (Mã GD: ${fundRequestTransferModal.txCode || 'N/A'}).`,
              attachmentUrl: fundRequestTransferModal.docUrl
            };

            // 1. Gọi API Supabase trước
            if (req.id && !req.id.startsWith('notif-') && !req.id.startsWith('fund-')) {
              try {
                console.log('[TRANSFER DEBUG]', {
                  requestId: req.id,
                  rawActual: fundRequestTransferModal.actualAmount,
                  parsedAmount: numericAmount,
                  amountType: typeof numericAmount,
                  requestedAmount: req.amount,
                  transferDate: fundRequestTransferModal.transferDate,
                  docUrl: fundRequestTransferModal.docUrl
                });

                await api.fundRequests.review(req.id, {
                  status: 'TRANSFERRED_WAITING_CONFIRMATION',
                  transferredAt: nowIso,
                  actualTransferAmount: numericAmount,
                  transferDate: fundRequestTransferModal.transferDate || nowIso.split('T')[0],
                  transactionCode: fundRequestTransferModal.txCode || '',
                  transferDocUrl: fundRequestTransferModal.docUrl,
                  transferNote: fundRequestTransferModal.note,
                  accountantId: user?.id,
                  accountantName: reviewerName,
                  auditEntry
                });
              } catch (err: any) {
                console.error('Lỗi khi lưu thông tin chuyển khoản:', err);
                triggerToast(err?.message || 'Lỗi máy chủ! Không thể lưu trạng thái chuyển khoản.', 'warning');
                return;
              }
            }

            // 2. API thành công -> Cập nhật State & Local Storage
            setReviewedFundActions(prev => ({
              ...prev,
              [req.id]: { status: 'TRANSFERRED_WAITING_CONFIRMATION', time: nowIso, reviewer: reviewerName, docUrl: fundRequestTransferModal.docUrl },
              ...(req.notificationId ? { [req.notificationId]: { status: 'TRANSFERRED_WAITING_CONFIRMATION', time: nowIso, reviewer: reviewerName, docUrl: fundRequestTransferModal.docUrl } } : {})
            }));

            cachedFundRequests = cachedFundRequests.map(r => r.id === req.id ? {
              ...r,
              status: 'TRANSFERRED_WAITING_CONFIRMATION',
              transferredAt: nowIso,
              transferDocUrl: fundRequestTransferModal.docUrl,
              transferNote: fundRequestTransferModal.note,
              accountantId: user?.id,
              accountantName: reviewerName,
              history: [...(r.history || []), auditEntry]
            } : r);
            setFundRequests(prev => prev.map(r => r.id === req.id ? {
              ...r,
              status: 'TRANSFERRED_WAITING_CONFIRMATION',
              transferredAt: nowIso,
              transferDocUrl: fundRequestTransferModal.docUrl,
              transferNote: fundRequestTransferModal.note,
              accountantId: user?.id,
              accountantName: reviewerName,
              history: [...(r.history || []), auditEntry]
            } : r));

            // 3. Gửi thông báo cho Người tạo yêu cầu, Người duyệt và Người kiểm tra
            if (addNotification) {
              const nowTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN');
              const pCodeParam = req.projectCode || selectedProject || '';
              const linkBase = pCodeParam
                ? `/projects/${encodeURIComponent(pCodeParam)}/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`
                : `/cost-plan?tab=EXPENSE&openFundRequests=true&fundId=${encodeURIComponent(req.id)}`;

              const targetRecipients = [
                { id: req.creatorId, name: req.creatorName },
                { id: req.reviewerId, name: req.reviewerName },
                { id: req.checkerId, name: req.checkerName }
              ].filter(r => r.id || r.name);
              for (const rec of targetRecipients) {
                const isRecipientCreator = rec.id === req.creatorId || rec.name === req.creatorName;
                await addNotification({
                  title: `Kế toán đã chuyển khoản cấp quỹ: ${pName}`,
                  message: `Kế toán: ${reviewerName} đã chuyển ${numericAmount.toLocaleString('vi-VN')} đ (kèm UNC) lúc ${nowTimeStr}. Yêu cầu cấp quỹ của ${req.creatorName}. Trạng thái: Đã chuyển - Chờ xác nhận.${isRecipientCreator ? ' Vui lòng kiểm tra tài khoản và nhấn "Xác nhận nhận tiền".' : ''}`,
                  type: `fund_request_transferred:::${rec.id || ''}:::${rec.name || ''}`,
                  icon: 'receipt_long',
                  link: linkBase,
                  senderId: user?.id,
                  senderName: reviewerName
                }).catch(() => {});
              }
            }

            setFundRequestTransferModal({ isOpen: false, req: null, actualAmount: '', transferDate: new Date().toISOString().split('T')[0], txCode: '', docUrl: '', note: '' });
            triggerToast('Đã ghi nhận chuyển khoản và gửi thông báo xác nhận!', 'success');
          }}
        >
          <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-none border border-slate-200 space-y-1">
            <div className="flex justify-between">
              <span>Người nhận:</span>
              <strong className="text-slate-900">{fundRequestTransferModal.req?.creatorName}</strong>
            </div>
            <div className="flex justify-between">
              <span>Mục đích:</span>
              <strong className="text-slate-800">{fundRequestTransferModal.req?.purpose}</strong>
            </div>
            <div className="flex justify-between items-center pt-1 border-t border-slate-200">
              <span>Số tiền đề nghị:</span>
              <strong className="text-blue-600 font-bold text-sm">
                {Number(fundRequestTransferModal.req?.amount || 0).toLocaleString('vi-VN')} đ
              </strong>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-800">
                  Số tiền thực chuyển (VNĐ) *
                </label>
                {(() => {
                  const num = Number(String(fundRequestTransferModal.actualAmount || '').replace(/\D/g, ''));
                  return num > 0 ? (
                    <span className="text-xs font-black text-emerald-600">
                      {num.toLocaleString('vi-VN')} đ
                    </span>
                  ) : null;
                })()}
              </div>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  className="w-full border border-slate-300 rounded-none p-2 pr-8 text-xs font-bold text-slate-800 focus:ring-1 focus:ring-primary focus:border-primary outline-none"
                  placeholder="Nhập số tiền..."
                  value={fundRequestTransferModal.actualAmount}
                  onChange={e => {
                    const raw = e.target.value.replace(/\D/g, '');
                    const formatted = raw ? Number(raw).toLocaleString('vi-VN') : '';
                    setFundRequestTransferModal(prev => ({ ...prev, actualAmount: formatted }));
                  }}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 pointer-events-none">
                  đ
                </span>
              </div>
              {(() => {
                const num = Number(String(fundRequestConfirmModal.actualReceivedAmount || '').replace(/\D/g, ''));
                if (!num || num <= 0) return null;
                const words = numberToVietnameseWords(num);
                return (
                  <div className="mt-1 text-[11px] font-semibold text-slate-600 italic">
                    Bằng chữ: <span className="text-emerald-700 font-bold">{words}</span>
                  </div>
                );
              })()}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                Ngày chuyển tiền *
              </label>
              <input
                type="date"
                required
                className="w-full border border-slate-300 rounded-none p-2 text-xs focus:ring-1 focus:ring-primary focus:border-primary outline-none"
                value={fundRequestTransferModal.transferDate}
                onChange={e => setFundRequestTransferModal(prev => ({ ...prev, transferDate: e.target.value }))}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">
              Mã giao dịch ngân hàng / Số UNC
            </label>
            <input
              type="text"
              className="w-full border border-slate-300 rounded-none p-2 text-xs focus:ring-1 focus:ring-primary focus:border-primary outline-none"
              placeholder="VD: FT2409892348..."
              value={fundRequestTransferModal.txCode}
              onChange={e => setFundRequestTransferModal(prev => ({ ...prev, txCode: e.target.value }))}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">
              Chứng từ UNC / Hóa đơn chuyển tiền * (Bắt buộc)
            </label>
            <ImageUpload
              label="Chứng từ UNC / Bill ngân hàng"
              multiple={false}
              value={fundRequestTransferModal.docUrl}
              onChange={(url) => {
                const singleUrl = Array.isArray(url) ? url[0] : url;
                setFundRequestTransferModal(prev => ({ ...prev, docUrl: singleUrl || '' }));
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">
              Ghi chú chuyển khoản (Số tài khoản, ngân hàng thụ hưởng...)
            </label>
            <textarea
              rows={2}
              className="w-full border border-slate-300 rounded-none p-2 text-xs focus:ring-1 focus:ring-primary focus:border-primary outline-none"
              placeholder="VD: Đã chuyển qua Vietcombank vào TK cá nhân..."
              value={fundRequestTransferModal.note}
              onChange={(e) => setFundRequestTransferModal(prev => ({ ...prev, note: e.target.value }))}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-slate-700">Chữ ký người đề xuất</label>
              <button
                type="button"
                onClick={() => {
                  const canvas = document.getElementById('creator-fund-sig-canvas') as HTMLCanvasElement | null;
                  const ctx = canvas?.getContext('2d');
                  if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                }}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Vẽ lại
              </button>
            </div>
            <canvas
              id="creator-fund-sig-canvas"
              width={480}
              height={120}
              className="w-full h-28 border border-dashed border-slate-300 rounded-none bg-white cursor-crosshair touch-none"
              onPointerDown={(e) => {
                const canvas = e.currentTarget;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.strokeStyle = '#002060';
                ctx.lineWidth = 2.2;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(x, y);
                canvas.dataset.drawing = '1';
              }}
              onPointerMove={(e) => {
                const canvas = e.currentTarget;
                if (canvas.dataset.drawing !== '1') return;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.lineTo(x, y);
                ctx.stroke();
              }}
              onPointerUp={(e) => { e.currentTarget.dataset.drawing = '0'; }}
              onPointerLeave={(e) => { e.currentTarget.dataset.drawing = '0'; }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFundRequestTransferModal({ isOpen: false, req: null, actualAmount: '', transferDate: new Date().toISOString().split('T')[0], txCode: '', docUrl: '', note: '' })}
              className="px-3.5 py-1.5 border border-slate-300 rounded-none text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-none text-xs font-bold shadow-xs transition-colors"
            >
              Xác nhận đã chuyển khoản
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL XEM LỊCH SỬ AUDIT LOG TỪNG BƯỚC */}
      <Modal
        isOpen={fundRequestHistoryModal.isOpen}
        onClose={() => setFundRequestHistoryModal({ isOpen: false, req: null })}
        title="Lịch sử luân chuyển & Audit Log"
        icon="history"
        size="lg"
      >
        <div className="p-4 space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-none p-3 text-xs flex items-center justify-between">
            <div>
              <span className="text-slate-500 block">Đơn cấp quỹ:</span>
              <strong className="text-slate-900 text-sm">
                {fundRequestHistoryModal.req?.purpose || 'Cấp quỹ dự án'} ({Number(fundRequestHistoryModal.req?.amount || 0).toLocaleString('vi-VN')} đ)
              </strong>
            </div>
            <div className="text-right">
              <span className="text-slate-500 block">Người tạo:</span>
              <strong className="text-slate-800">{fundRequestHistoryModal.req?.creatorName}</strong>
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Tiến trình xử lý chi tiết</h4>
            {(() => {
              const hist = (fundRequestHistoryModal.req?.history || []) as any[];
              if (!hist || hist.length === 0) {
                return (
                  <div className="p-4 text-center text-xs text-slate-500 italic bg-white border border-dashed rounded-none">
                    Chưa có nhật ký ghi nhận cho yêu cầu này (Đơn được tạo trước phiên bản mới).
                  </div>
                );
              }

              const formatAuditActionTitle = (actionStr?: string): string => {
                if (!actionStr) return 'Cập nhật tiến trình';
                const upper = String(actionStr).trim().toUpperCase();
                const dict: Record<string, string> = {
                  'PENDING_CHECK': 'CHỜ KIỂM TRA',
                  'PENDING': 'CHỜ DUYỆT',
                  'CHECKED_WAITING_APPROVAL': 'ĐÃ KIỂM TRA - CHỜ DUYỆT',
                  'NEED_MORE_INFO': 'YÊU CẦU BỔ SUNG THÔNG TIN',
                  'REJECTED_BY_CHECKER': 'NGƯỜI KIỂM TRA TỪ CHỐI',
                  'APPROVED_WAITING_ACCOUNTING': 'LÃNH ĐẠO ĐÃ DUYỆT - CHUYỂN KẾ TOÁN',
                  'APPROVED': 'LÃNH ĐẠO ĐÃ DUYỆT',
                  'ACCOUNTING_PROCESSING': 'KẾ TOÁN ĐANG XỬ LÝ',
                  'TRANSFERRED_WAITING_CONFIRMATION': 'ĐÃ CHUYỂN KHOẢN - CHỜ XÁC NHẬN',
                  'COMPLETED': 'HOÀN TẤT CẤP QUỸ',
                  'REJECTED': 'LÃNH ĐẠO TỪ CHỐI'
                };
                return dict[upper] || actionStr;
              };

              return (
                <div className="relative border-l-2 border-slate-200 ml-3 space-y-4 py-2">
                  {hist.map((item, idx) => (
                    <div key={idx} className="relative pl-6">
                      <div className="absolute -left-2 top-1 w-3.5 h-3.5 rounded-full bg-primary border-2 border-white shadow-xs" />
                      <div className="bg-white border border-slate-200 rounded-none p-3 text-xs shadow-2xs space-y-1">
                        <div className="flex items-center justify-between font-bold text-slate-800">
                          <span className="text-primary">{formatAuditActionTitle(item.action)}</span>
                          <span className="font-sans tabular-nums text-[11px] text-slate-500 font-normal">
                            {new Date(item.timestamp).toLocaleString('vi-VN')}
                          </span>
                        </div>
                        <div className="text-slate-600">
                          Thực hiện bởi: <strong>{item.actorName}</strong> {item.actorRole && <span className="text-slate-500">({item.actorRole})</span>}
                        </div>
                        {item.note && (
                          <div className="text-slate-700 bg-slate-50 rounded-none p-2 mt-1 text-[11px] border border-slate-100">
                            {item.note}
                          </div>
                        )}
                        {item.attachmentUrl && (
                          <div className="mt-2 pt-1 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => openPreview(item.attachmentUrl)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-purple-50 text-purple-700 font-bold text-[11px] hover:bg-purple-100 border border-purple-200"
                            >
                              <span className="material-symbols-outlined text-[14px]">attach_file</span>
                              Xem chứng từ đính kèm
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setFundRequestHistoryModal({ isOpen: false, req: null })}
              className="px-4 py-2 border border-slate-300 rounded-none text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Đóng
            </button>
          </div>
        </div>
      </Modal>
      {/* MOBILE EXPENSE FILTER BOTTOM SHEET */}
      {isExpenseFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setIsExpenseFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-2xl z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc Sổ Chi Phí & Tồn Quỹ</span>
              </div>
              <button
                type="button"
                onClick={() => setIsExpenseFilterSheetOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Filter 1: Phân loại chi phí */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Phân loại chi phí</label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { key: 'all', label: 'Tất cả khoản chi' },
                  { key: 'vat_tu', label: 'Vật tư & Thiết bị' },
                  { key: 'nhan_cong', label: 'Lương & Nhân công' },
                  { key: 'khac', label: 'Chi phí khác' },
                ].map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setExpenseFilterCategory(st.key as any)}
                    className={`py-2 px-2.5 rounded-none text-xs font-bold border text-center transition-all cursor-pointer ${
                      expenseFilterCategory === st.key
                        ? 'bg-[#002060] text-white border-[#002060] shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Filter 2: Khoảng thời gian */}
            <div className="space-y-1.5 bg-slate-50 p-2.5 rounded-lg border border-transparent">
              <label className="text-xs font-bold text-slate-600 block">Khoảng thời gian chi</label>
              <div className="flex items-center gap-2 overflow-hidden">
                <input
                  type="date"
                  value={expenseFilterDateFrom}
                  onChange={(e) => setExpenseFilterDateFrom(e.target.value)}
                  className="flex-1 min-w-0 bg-white border border-transparent rounded-md p-2 text-xs font-semibold text-slate-800"
                />
                <span className="text-slate-500 font-bold shrink-0">→</span>
                <input
                  type="date"
                  value={expenseFilterDateTo}
                  onChange={(e) => setExpenseFilterDateTo(e.target.value)}
                  className="flex-1 min-w-0 bg-white border border-transparent rounded-md p-2 text-xs font-semibold text-slate-800"
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setExpenseFilterCategory('all');
                  setExpenseFilterDateFrom('');
                  setExpenseFilterDateTo('');
                  setSearchQuery('');
                  setIsExpenseFilterSheetOpen(false);
                }}
                className="flex-1 py-2.5 rounded-none border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
              >
                Xóa bộ lọc
              </button>
              <button
                type="button"
                onClick={() => setIsExpenseFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-none bg-[#002060] text-white font-bold text-xs shadow-2xs cursor-pointer"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}
    </PullToRefresh>
  );
};










