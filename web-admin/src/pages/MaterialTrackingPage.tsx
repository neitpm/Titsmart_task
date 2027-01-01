import { printCurrentView } from '../utils/nativeFileUtils';
import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import { resolveProjectCode } from '../utils/projectRef';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { createPortal } from 'react-dom';
import { useParams, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import { useRealtimeStore } from '../services/realtimeStore';
import { api } from '../services/apiSupabase';
import { useAuthStore, hasPermission, isCompanyAdmin, isDirector } from '../services/authStore';
import { isHighestLevelPerson } from '../utils/taskPermission';
import { supabase } from '../lib/supabase';
import { useUIStore } from '../services/uiStore';
import { isModuleEnabledFromConfig } from '../utils/permissionCatalog';
import { Modal } from '../components/common/Modal';
import { StatusTransitionPill } from '../components/common/EnterpriseModalBlocks';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Toast } from '../components/common/Toast';
import LoadingSpinner from '../components/LoadingSpinner';
import { Material, InventoryTransaction } from '../types';
import { ImportExportDropdown } from '../components/common/ImportExportDropdown';
import { WarehouseActionDropdown } from '../components/common/WarehouseActionDropdown';
import { CustomSelect } from '@/components/common/CustomSelect';
import { MaterialHistoryModal } from './materials/MaterialHistoryModal';
import { MaterialOverviewTab } from '../components/materials/MaterialOverviewTab';
import { ExportSlipModal } from '../components/materials/ExportSlipModal';
import { PullToRefresh } from '../components/common/PullToRefresh';
import { useTableColumnResize } from '../services/useTableColumnResize';
import { ColumnResizeHandle } from '../components/common/ColumnResizeHandle';
import { RowActionMenu } from '../components/common/RowActionMenu';

const PURCHASE_STATUSES = ['Chưa đặt hàng', 'Đã đặt hàng', 'Đã có hàng', 'Hàng gia công'];
const CONSTRUCTION_STATUSES = ['Chưa thi công', 'Đang thi công', 'Đã thi công', 'VƯỚNG MẮC'];

const normalizeText = (value?: string) => (value || '').toLowerCase();

const normalizePurchaseStatus = (status?: string) => {
  if (!status || status === 'Not Ordered' || status.includes('Chưa')) return 'Chưa đặt hàng';
  if (status === 'Ordered') return 'Đã đặt hàng';
  if (status === 'On-site' || status.includes('lÃ³') || status.includes('có hàng')) return 'Đã có hàng';
  if (status.includes('gia')) return 'Hàng gia công';
  return status;
};

const cleanCodeString = (str: string, name?: string) => {
  if (!str) return '';
  let res = str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Bỏ dấu tiếng Việt
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "-") // Chuyển khoảng trắng, dấu tiếng Việt/ký tự đặc biệt thành dấu -
    .replace(/-+/g, "-") // Loại bỏ dấu - liên tiếp
    .replace(/^-|-$/g, ""); // Xóa dấu - ở đầu và cuối

  if (res.includes('SINGLEMODE') && res.includes('MULTIMODE')) {
    const uppercaseName = (name || '').toUpperCase();
    if (uppercaseName.includes('MULTIMODE')) {
      res = res.replace(/-(SINGLEMODE|MULTIMODE)(-\d+)?/gi, '') + '-MULTIMODE';
    } else if (uppercaseName.includes('SINGLEMODE')) {
      res = res.replace(/-(SINGLEMODE|MULTIMODE)(-\d+)?/gi, '') + '-SINGLEMODE';
    } else {
      res = res.replace(/-SINGLEMODE-MULTIMODE/gi, '-MULTIMODE')
               .replace(/-MULTIMODE-SINGLEMODE/gi, '-SINGLEMODE')
               .replace(/-(SINGLEMODE|MULTIMODE)(-\d+)?-(SINGLEMODE|MULTIMODE)(-\d+)?/gi, '-$1');
    }
  }
  return res;
};

const generateMaterialCode = (name: string, suffix?: string) => {
  const normalized = cleanCodeString(name);
  return `TSM-${normalized}${suffix ? `-${suffix}` : ''}`.substring(0, 100);
};

const normalizeConstructionStatus = (status?: string) => {
  if (!status || status.includes('ChÆ') || status.includes('Chưa')) return 'Chưa thi công';
  if (status.includes('VƯ') || status.includes('VÆ')) return 'VƯỚNG MẮC';
  if (status.includes('Đang') || status.includes('Ä ang')) return 'Đang thi công';
  if (status.includes('Đã') || status.includes('Ä Ã£')) return 'Đã thi công';
  return status;
};

const purchaseBadgeClass = (status: string) => {
  if (status === 'Đã có hàng') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'Đã đặt hàng') return 'bg-blue-50 text-blue-700 border-blue-200';
  if (status === 'Hàng gia công') return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-red-50 text-red-700 border-red-200';
};

const constructionBadgeClass = (status: string) => {
  if (status === 'Đã thi công') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'Đang thi công') return 'bg-blue-50 text-blue-700 border-blue-200';
  if (status === 'VƯỚNG MẮC') return 'bg-red-50 text-red-700 border-red-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
};

export const MaterialTrackingPage: React.FC = () => {
  const appViewMode = useUIStore(s => s.appViewMode);
  const isOpsErp = useUIStore(s => s.appThemeMode) === 'ops_erp';
  const { projectId } = useParams();
  const [portalNode, setPortalNode] = useState<HTMLElement | null>(null);
  const [materialsHeaderSlot, setMaterialsHeaderSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setPortalNode(document.getElementById('project-header-actions'));
  }, []);
  useEffect(() => {
    const el = document.getElementById('materials-header-toolbar');
    if (el && el !== materialsHeaderSlot) {
      setMaterialsHeaderSlot(el);
    }
  });
  const [showMobileExportMenu, setShowMobileExportMenu] = useState(false);
  const [showDesktopExportMenu, setShowDesktopExportMenu] = useState(false);
  const materials = useRealtimeStore(s => s.materials);
  const projects = useRealtimeStore(s => s.projects);
  const engineers = useRealtimeStore(s => s.engineers);
  const fetchEngineers = useRealtimeStore(s => s.fetchEngineers);
  const inventoryTransactions = useRealtimeStore(s => s.inventoryTransactions);
  const addMaterial = useRealtimeStore(s => s.addMaterial);
  const addMaterialsBatch = useRealtimeStore(s => s.addMaterialsBatch);
  const updateMaterial = useRealtimeStore(s => s.updateMaterial);
  const deleteMaterial = useRealtimeStore(s => s.deleteMaterial);
  const addInventoryTransaction = useRealtimeStore(s => s.addInventoryTransaction);
  const addInventoryTransactionsBatch = useRealtimeStore(s => s.addInventoryTransactionsBatch);
  const updateInventoryTransaction = useRealtimeStore(s => s.updateInventoryTransaction);
  const deleteInventoryTransaction = useRealtimeStore(s => s.deleteInventoryTransaction);
  const logActivity = useRealtimeStore(s => s.logActivity);
  const fetchMaterials = useRealtimeStore(s => s.fetchMaterials);
  const user = useAuthStore(s => s.user);
  const canManageInventory = Boolean(
    user && (isHighestLevelPerson(user) || hasPermission(user, 'MANAGE_INVENTORY') || hasPermission(user, 'EDIT_MATERIALS'))
  );

  const currentProject = projects.find(p => p.id === projectId || p.code === projectId);
  const projectCodeFilter = currentProject ? currentProject.code : (projectId || null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshMaterials = useCallback(
    () => fetchMaterials(resolveProjectCode(projectId, projects)),
    [fetchMaterials, projectId, projects]
  );

  useEffect(() => {
    const targetProjectCode = resolveProjectCode(projectId, projects);
    fetchMaterials(targetProjectCode);
    fetchEngineers();
    const channel = supabase
      .channel(`materials-rt-${targetProjectCode || 'all'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_transactions' }, () => fetchMaterials(targetProjectCode))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'materials' }, () => fetchMaterials(targetProjectCode))
      .on('broadcast', { event: 'inventory_updated' }, () => fetchMaterials(targetProjectCode))
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [projectId, projects, fetchMaterials, fetchEngineers]);

  const handleDeleteTransactionAndRevertStock = (tx: InventoryTransaction) => {
    const actionLabel = tx.type === 'IMPORT' ? 'Nhập kho' : 'Xuất kho';
    setConfirmConfig({
      isOpen: true,
      title: `Xóa phiếu ${actionLabel} & hoàn trả tồn kho`,
      message: `Xóa phiếu ${actionLabel} "${tx.materialName || tx.materialCode || ''}" sẽ tự động hoàn trả / điều chỉnh lại số lượng ${Number(tx.quantity || 0).toLocaleString('vi-VN')} ${tx.unit || ''} trong tồn kho.`,
      icon: 'danger',
      isDestructive: true,
      confirmText: 'Xóa & hoàn tồn',
      onConfirm: async () => {
        try {
          await deleteInventoryTransaction(tx.id);
          logActivity(
            `Đã xóa phiếu ${actionLabel} "${tx.materialName || tx.materialCode}" (${tx.quantity} ${tx.unit || ''}) và hoàn trả tồn kho`,
            tx.sourceOrProject || 'Tổng kho'
          );
          triggerToast('Đã xóa phiếu và hoàn trả tồn kho thành công!', 'success');
        } catch (error: any) {
          triggerToast(error?.message || 'Lỗi khi xóa phiếu giao dịch!', 'warning');
        }
      },
    });
  };

  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' as 'success' | 'info' | 'warning' });
  const [loading, setLoading] = useState(false);
  const [isExportSlipOpen, setIsExportSlipOpen] = useState(false);
  const [isExportSlipListOpen, setIsExportSlipListOpen] = useState(false);
  const [slipListTab, setSlipListTab] = useState<'EXPORT' | 'IMPORT'>('EXPORT');
  const [slipSearch, setSlipSearch] = useState('');
  const [isSlipFilterOpen, setIsSlipFilterOpen] = useState(false);
  const [slipFilterProject, setSlipFilterProject] = useState('');
  const [slipFilterDateFrom, setSlipFilterDateFrom] = useState('');
  const [slipFilterDateTo, setSlipFilterDateTo] = useState('');
  const [confirmDeleteSlip, setConfirmDeleteSlip] = useState<any | null>(null);
  const [editingTx, setEditingTx] = useState<InventoryTransaction | null>(null);
  const [editTxDate, setEditTxDate] = useState('');
  const [editTxQty, setEditTxQty] = useState<number>(0);
  const [editTxNotes, setEditTxNotes] = useState('');
  const [isSavingEditTx, setIsSavingEditTx] = useState(false);

  const openEditTransactionModal = (tx: InventoryTransaction) => {
    setEditingTx(tx);
    setEditTxDate(tx.date ? String(tx.date).slice(0, 10) : new Date().toISOString().split('T')[0]);
    setEditTxQty(Number(tx.quantity || 0));
    setEditTxNotes((tx.notes || '').replace(/\[ASSET_INFO:[\s\S]*?\]/g, '').replace(/\[STATUS:[\s\S]*?\]/g, '').trim());
  };

  const handleSaveEditTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    if (editTxQty <= 0) {
      triggerToast('Số lượng phải lớn hơn 0!', 'warning');
      return;
    }
    const mat = materials.find((m) => m.id === editingTx.materialId);
    const oldQty = Number(editingTx.quantity || 0);
    const oldEffect = editingTx.type === 'IMPORT' ? oldQty : -oldQty;
    const newEffect = editingTx.type === 'IMPORT' ? editTxQty : -editTxQty;
    const projectedStock = Number(mat?.currentStock ?? (mat as any)?.stockQuantity ?? (mat as any)?.quantity ?? 0) - oldEffect + newEffect;
    if (projectedStock < 0) {
      triggerToast(`Không thể cập nhật: tồn kho "${editingTx.materialName || editingTx.materialCode}" sẽ bị âm (${projectedStock})!`, 'warning');
      return;
    }
    setIsSavingEditTx(true);
    try {
      await updateInventoryTransaction(editingTx.id, {
        date: editTxDate,
        quantity: editTxQty,
        notes: editTxNotes.trim(),
      });
      logActivity(
        `Đã sửa phiếu ${editingTx.type === 'IMPORT' ? 'Nhập kho' : 'Xuất kho'} "${editingTx.materialName || editingTx.materialCode}" (SL: ${oldQty} → ${editTxQty})`,
        editingTx.sourceOrProject || 'Tổng kho'
      );
      triggerToast('Đã cập nhật phiếu kho và tồn kho thành công!', 'success');
      setEditingTx(null);
    } catch (err: any) {
      triggerToast(err?.message || 'Lỗi khi cập nhật phiếu kho!', 'warning');
    } finally {
      setIsSavingEditTx(false);
    }
  };
  const [isAssetReqOpen, setIsAssetReqOpen] = useState(false);
  const [isAssetReqListOpen, setIsAssetReqListOpen] = useState(false);
  const [assetReqMaterialId, setAssetReqMaterialId] = useState('');
  const [assetReqQty, setAssetReqQty] = useState(1);
  const [assetReqItems, setAssetReqItems] = useState<Array<{ materialId: string; quantity: number }>>([{ materialId: '', quantity: 1 }]);
  const [assetReqProject, setAssetReqProject] = useState('');
  const [assetReqReceiverId, setAssetReqReceiverId] = useState('');
  const [assetReqCheckerId, setAssetReqCheckerId] = useState('');
  const [assetReqApproverId, setAssetReqApproverId] = useState('');
  const [assetReqNote, setAssetReqNote] = useState('');
  const [assetReqSignature, setAssetReqSignature] = useState('');
  const assetSigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingAssetSig = useRef(false);
  const [returnSignature, setReturnSignature] = useState('');
  const returnSigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingReturnSig = useRef(false);
  const [assetRequests, setAssetRequests] = useState<any[]>(() => {
    try {
      const raw = localStorage.getItem('titsmart_asset_requests');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [viewingExportSlip, setViewingExportSlip] = useState<any | null>(null);
  const isSubmittingRef = useRef(false);
  const [loadingMessage, setLoadingMessage] = useState('');

  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToastState({ show: true, message, type });
    setTimeout(() => setToastState({ show: false, message: '', type: 'success' }), 3000);
  };

  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = async (evt) => {
        try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });

        const inventoryKeywords = ['TỒN', 'NHẬP', 'XUẤT', 'TON', 'NHAP', 'XUAT'];
        const hasInventorySheets = wb.SheetNames.length === 1 || wb.SheetNames.some(name => 
          inventoryKeywords.some(keyword => name.toUpperCase().includes(keyword))
        );
        if (!hasInventorySheets) {
          triggerToast('File này không phải là file Quản lý Kho (thiếu các sheet Tồn/Nhập/Xuất)!', 'warning');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        const parseExcelDate = (dateVal: any) => {
          if (!dateVal) return '';
          if (typeof dateVal === 'string') return dateVal;
          try {
            const date = new Date((dateVal - 25569) * 86400 * 1000);
            return date.toISOString().split('T')[0];
          } catch (e) {
            return String(dateVal);
          }
        };

        const numVal = (val: any) => {
          if (val === null || val === undefined) return 0;
          if (typeof val === 'number') return val;
          const cleaned = String(val).replace(/[^0-9.-]/g, '');
          const parsed = parseFloat(cleaned);
          return isNaN(parsed) ? 0 : parsed;
        };

        let targetSheetName = '';
        if (activeTab === 'OVERVIEW') {
          targetSheetName = wb.SheetNames.find(s => s.includes('TỒN') || s.includes('TonKho') || s.includes('Overview')) || wb.SheetNames[0];
        } else if (activeTab === 'IMPORT') {
          targetSheetName = wb.SheetNames.find(s => s.includes('NHẬP') || s.includes('NhapKho') || s.includes('Import')) || wb.SheetNames[0];
        } else if (activeTab === 'EXPORT') {
          targetSheetName = wb.SheetNames.find(s => s.includes('XUẤT') || s.includes('XuatKho') || s.includes('Export')) || wb.SheetNames[0];
        }

        if (!targetSheetName) {
          triggerToast('Không tìm thấy sheet phù hợp trong file Excel!', 'warning');
          return;
        }

        const ws = wb.Sheets[targetSheetName];
        const rawData = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 });
        let startRowIndex = -1;
        for (let i = 0; i < Math.min(rawData.length, 15); i++) {
          const r = rawData[i] || [];
          if (r.some((cell: any) => String(cell).toUpperCase() === 'STT')) {
            startRowIndex = i + 1;
            break;
          }
        }

        if (startRowIndex === -1) {
          triggerToast('Không tìm thấy dòng tiêu đề (STT) trong file Excel!', 'warning');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        const dataRows = rawData.slice(startRowIndex).filter((row: any[]) => row && row.length > 1 && (row[0] || row[1] || row[2] || row[3]));

        if (dataRows.length === 0) {
          triggerToast('File không có dữ liệu!', 'warning');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        let importCount = 0;

        if (activeTab === 'OVERVIEW') {
          let lastCategory = '';
          let lastName = '';
          
          const materialsToAdd: any[] = [];

          const usedCodes = new Set<string>();
          materials.forEach(m => usedCodes.add(m.code));

          dataRows.forEach((row) => {
            const category = row[1] || lastCategory;
            const name = row[2] || lastName;
            
            if (!name && !row[3]) return; // Skip completely empty rows
            
            lastCategory = category;
            lastName = name;
            
            let finalName = String(name).trim();
            const specs = String(row[4] || '').trim();
            
            const sttVal = numVal(row[0]) || (importCount + materialsToAdd.length + 1);
            
            const unit = String(row[6] || '').trim();
            
            let rawCode = String(row[3] || '').trim();
            let finalCode = rawCode ? cleanCodeString(rawCode, finalName) : '';
            if (!finalCode) {
              let suffixNum = 0;
              let codeBase = specs ? `${finalName}-${specs}` : finalName;
              finalCode = generateMaterialCode(codeBase);
              while (usedCodes.has(finalCode)) {
                suffixNum++;
                finalCode = generateMaterialCode(codeBase, String(suffixNum));
              }
            } else {
              // If user provided a code, but it's a duplicate (e.g. same code for Singlemode and Multimode), combine Code + Name to differentiate
              if (usedCodes.has(finalCode)) {
                let codeWithName = cleanCodeString(`${finalCode}-${finalName}`, finalName);
                finalCode = codeWithName;
                
                // If it's STILL a duplicate even after adding name, then append a number suffix
                let suffixNum = 0;
                let originalUserCode = finalCode;
                while (usedCodes.has(finalCode)) {
                  suffixNum++;
                  finalCode = `${originalUserCode}-${suffixNum}`;
                }
              }
            }
            usedCodes.add(finalCode);
            
            materialsToAdd.push({
              stt: sttVal,
              code: finalCode,
              name: finalName,
              category: String(category || 'Vật tư chung'),
              englishName: finalName,
              projectCode: currentProject ? currentProject.code : (selectedAddProject || 'COMPANY'),
              projectName: currentProject ? currentProject.name : (projects.find(p => p.code === selectedAddProject)?.name || 'Kho Tổng (Kho Công Ty)'),
              specs: specs,
              unit: unit || '',
              initialStock: numVal(row[7] || 0),
              currentStock: numVal(row[8] || numVal(row[7] || 0)),
              totalImport: numVal(row[9] || 0),
              totalExport: numVal(row[10] || 0),
              notes: String(row[11] || ''),
              volume: numVal(row[7] || 0),
              status: 'Đã có hàng',
            });
          });

          // Add the entire batch sequentially in the exact top-to-bottom order from Excel
          const doImport = async () => {
            setLoading(true);
            setLoadingMessage('Đang nhập dữ liệu vào kho, vui lòng chờ...');
            try {
              const createdMats = await addMaterialsBatch(materialsToAdd);
              
              if (createdMats && createdMats.length > 0) {
                const importTransactions = createdMats
                  .filter(m => (m.currentStock || m.initialStock || 0) > 0)
                  .map(m => ({
                    type: 'IMPORT' as 'IMPORT',
                    date: new Date().toISOString().split('T')[0],
                    materialId: m.id,
                    materialCode: m.code,
                    materialName: m.name,
                    specs: m.specs || '',
                    quantity: m.currentStock || m.initialStock || 0,
                    unit: m.unit || '',
                    sourceOrProject: 'Tồn đầu kỳ / Import',
                    notes: 'Nhập tự động từ file Tồn Kho Tổng Hợp'
                  }));
                
                if (importTransactions.length > 0) {
                  await addInventoryTransactionsBatch(importTransactions);
                }
              }

              importCount += materialsToAdd.length;
              triggerToast(`Đã nhập thành công ${importCount} vật tư vào Tồn Kho!`, 'success');
              if (fileInputRef.current) fileInputRef.current.value = '';
            } finally {
              setLoading(false);
              setLoadingMessage('');
      isSubmittingRef.current = false;
    }
  };
          await doImport();
          return; // Exit here for OVERVIEW so it doesn't trigger the toast at the bottom
        } else {
          const isImport = activeTab === 'IMPORT';
          const headerString = rawData[startRowIndex-1]?.join(' ') || '';
          const hasKeyword = headerString.includes('mã') || headerString.includes('số lượng') || headerString.includes('ngày') || (isImport ? headerString.includes('nguồn') : headerString.includes('người nhận') || headerString.includes('dự án'));
          if (!hasKeyword) {
            triggerToast(`File không đúng cấu trúc Nhật ký ${isImport ? 'Nhập' : 'Xuất'} kho!`, 'warning');
            return;
          }

          dataRows.forEach((row) => {
            const matCode = String(row[2] || '');
            if (!matCode) return;

            const mat = materials.find(m => m.code.toUpperCase() === matCode.toUpperCase());
            const matId = mat ? mat.id : `mat-temp-${Date.now()}-${importCount}`;
            const matName = mat ? mat.name : String(row[3] || 'Vật tư chưa đăng ký');

            addInventoryTransaction({
              type: isImport ? 'IMPORT' : 'EXPORT',
              date: parseExcelDate(row[1]),
              materialId: matId,
              materialCode: matCode,
              materialName: matName,
              specs: String(row[4] || ''),
              unit: String(row[5] || ''),
              quantity: numVal(row[6]),
              sourceOrProject: String(row[7] || ''),
              receiverName: isImport ? '' : String(row[8] || ''),
              notes: String(row[9] || '')
            });
            importCount++;
          });
        }

        triggerToast(`Đã nhập thành công ${importCount} dòng dữ liệu vào Nhật ký ${activeTab === 'IMPORT' ? 'Nhập Kho' : 'Xuất Kho'}!`, 'success');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } catch (err: any) {
        triggerToast('Lỗi phân tích Excel: ' + err.message, 'warning');
      }
    };
    reader.readAsBinaryString(file);
    }
  };

  const [searchParams, setSearchParams] = useSearchParams();
  const [highlightedSlipNo, setHighlightedSlipNo] = useState<string>('');
  const [showFilterPopover, setShowFilterPopover] = useState(false);

  useEffect(() => {
    if (searchParams.get('openSlipList') === '1') {
      const hl = searchParams.get('highlightSlip') || '';
      setHighlightedSlipNo(hl);
      setIsExportSlipListOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('openSlipList');
      next.delete('highlightSlip');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const getInitialTab = (): 'OVERVIEW' | 'STOCK' | 'TRANSACTIONS' | 'IMPORT' | 'EXPORT' | 'ASSETS' => {
    const t = searchParams.get('tab')?.toUpperCase();
    if (t === 'TRANSACTIONS' || t === 'NHAP_XUAT') return 'TRANSACTIONS';
    if (t === 'IMPORT' || t === 'NHAP_KHO' || t === 'NHAP') return 'IMPORT';
    if (t === 'EXPORT' || t === 'XUAT_KHO' || t === 'XUAT') return 'EXPORT';
    if (t === 'STOCK' || t === 'INVENTORY' || t === 'TON_KHO') return 'STOCK';
    if (t === 'ASSETS' || t === 'CUSTODY' || t === 'CAP_PHAT') return 'ASSETS';
    return 'OVERVIEW';
  };

  const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'STOCK' | 'TRANSACTIONS' | 'IMPORT' | 'EXPORT' | 'ASSETS'>(getInitialTab);

  // Column widths for Inventory Stock Table
  const defaultStockColWidths = useMemo(() => ({
    col_project: 125,
    col_category: 105,
    col_date: 90,
    col_name: 190,
    col_code: 105,
    col_specs: 145,
    col_unit: 56,
    col_initial: 80,
    col_import: 80,
    col_export: 80,
    col_stock: 85,
    col_unit_price: 98,
    col_stock_value: 112,
    col_notes: 110,
    col_actions: 48,
  }), []);

  const { widths: colWidths, startResize: startColResize } = useTableColumnResize({
    tableId: 'table_inventory_stock_v2',
    defaultWidths: defaultStockColWidths,
  });

  const navigationConfig = useUIStore((s) => s.navigationConfig);

  useEffect(() => {
    const t = searchParams.get('tab')?.toUpperCase();
    const resolveEnabledTab = (preferred: string): any => {
      if (isModuleEnabledFromConfig(navigationConfig, 'materials', preferred)) return preferred;
      return (['OVERVIEW', 'STOCK', 'TRANSACTIONS', 'IMPORT', 'EXPORT', 'ASSETS'].find((k) =>
        isModuleEnabledFromConfig(navigationConfig, 'materials', k)
      ) || 'OVERVIEW') as any;
    };
    let nextTab = 'OVERVIEW';
    if (t === 'TRANSACTIONS' || t === 'NHAP_XUAT') nextTab = 'TRANSACTIONS';
    else if (t === 'IMPORT' || t === 'NHAP_KHO' || t === 'NHAP') nextTab = 'IMPORT';
    else if (t === 'EXPORT' || t === 'XUAT_KHO' || t === 'XUAT') nextTab = 'EXPORT';
    else if (t === 'STOCK' || t === 'INVENTORY' || t === 'TON_KHO') nextTab = 'STOCK';
    else if (t === 'ASSETS' || t === 'CUSTODY' || t === 'CAP_PHAT') nextTab = 'ASSETS';
    const safeTab = resolveEnabledTab(nextTab);
    if (activeTab !== safeTab) setActiveTab(safeTab);
  }, [searchParams, navigationConfig]);

  const [isPlaceOrderModalOpen, setIsPlaceOrderModalOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<Material | null>(null);
  
  const [transactionType, setTransactionType] = useState<'IMPORT' | 'EXPORT'>('IMPORT');
  const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false);
  const [selectedAddProject, setSelectedAddProject] = useState('');
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferMaterial, setTransferMaterial] = useState<any>(null);
  const [transferTargetProject, setTransferTargetProject] = useState('');
  const [transferQuantity, setTransferQuantity] = useState(0);

  // Merge Duplicate Material state
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [mergeSourceMaterial, setMergeSourceMaterial] = useState<Material | null>(null);
  const [mergeTargetMaterialId, setMergeTargetMaterialId] = useState('');

  // Filter state
  const [filterDate, setFilterDate] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterProject, setFilterProject] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterName, setFilterName] = useState('');
  const [filterUnit, setFilterUnit] = useState('');
  const [filterCreator, setFilterCreator] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState('');
  const [txKindFilter, setTxKindFilter] = useState<'ALL' | 'MATERIAL' | 'CCDC'>('ALL');
  const [filterReceiver, setFilterReceiver] = useState('');
  const [filterStockStatus, setFilterStockStatus] = useState<'ALL' | 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = React.useDeferredValue(searchQuery);
  // Đồng bộ & Khôi phục lại toàn bộ danh mục vật tư từ Nhật ký nhập kho (Recreate missing materials from import transactions)
  const handleSyncCodeFromImportLogs = async () => {
    if (loading || isSubmittingRef.current) return;
    const confirmRun = window.confirm(
      'Hệ thống sẽ đồng bộ & khôi phục toàn bộ vật tư từ Nhật Ký Nhập Kho. Tự động thêm phân loại (Multimode / Singlemode...) vào cả Tên và Mã vật tư. Bạn có chắc chắn muốn thực hiện?'
    );
    if (!confirmRun) return;

    isSubmittingRef.current = true;
    setLoading(true);
    setLoadingMessage('Đang đồng bộ & khôi phục toàn bộ vật tư từ Nhật ký nhập kho...');

    try {
      const usedCodes = new Set<string>();
      let updatedCount = 0;
      let restoredCount = 0;

      // Group import transactions by materialName + specs + materialCode
      const importGroups = new Map<string, { materialCode: string; materialName: string; specs: string; unit: string; totalQty: number; sourceOrProject: string }>();

      inventoryTransactions.filter(tx => tx.type === 'IMPORT').forEach(tx => {
        const key = `${tx.materialName || ''}___${tx.specs || ''}___${tx.materialCode || ''}`.toLowerCase();
        if (!importGroups.has(key)) {
          importGroups.set(key, {
            materialCode: tx.materialCode,
            materialName: tx.materialName,
            specs: tx.specs || '',
            unit: tx.unit || '',
            totalQty: tx.quantity || 0,
            sourceOrProject: tx.sourceOrProject || ''
          });
        } else {
          const grp = importGroups.get(key)!;
          grp.totalQty += (tx.quantity || 0);
        }
      });

      // 1. Update existing materials with clean codes by stripping duplicated MULTIMODE / SINGLEMODE suffix combinations
      for (const m of materials) {
        let originalCode = m.code || '';
        let cleanCode = originalCode;

        // Nếu mã chứa cả SINGLEMODE và MULTIMODE nối nhau (vd: FC-UPC-LC-UPC-10-MET-SINGLEMODE-MULTIMODE hoặc LC-PC-LC-PC-20-MET-MULTIMODE-1-SINGLEMODE)
        if (cleanCode.includes('SINGLEMODE') && cleanCode.includes('MULTIMODE')) {
          if ((m.name || '').toUpperCase().includes('MULTIMODE')) {
            cleanCode = cleanCode.replace(/-(SINGLEMODE|MULTIMODE)(-\d+)?/gi, '') + '-MULTIMODE';
          } else if ((m.name || '').toUpperCase().includes('SINGLEMODE')) {
            cleanCode = cleanCode.replace(/-(SINGLEMODE|MULTIMODE)(-\d+)?/gi, '') + '-SINGLEMODE';
          } else {
            cleanCode = cleanCode.replace(/-(SINGLEMODE|MULTIMODE)(-\d+)?/gi, '');
          }
        }

        // Xóa dấu -1, -2 lặp lại ở cuối mã nếu có
        cleanCode = cleanCode.replace(/-\d+$/, '');

        let name = m.name || '';
        const matchingTx = inventoryTransactions.find(tx => 
          tx.type === 'IMPORT' && 
          tx.materialName &&
          ((tx.materialCode && cleanCodeString(tx.materialCode) === cleanCodeString(originalCode)) ||
           (m.specs && tx.specs && tx.specs.trim().toLowerCase() === m.specs.trim().toLowerCase()))
        );

        if (matchingTx && matchingTx.materialName && (!m.name || m.name === 'Dây nhảy')) {
          name = matchingTx.materialName.trim();
        }

        const projectKey = m.projectCode || 'COMPANY';
        usedCodes.add(`${projectKey}:::${cleanCode.toLowerCase()}`);

        if (cleanCode !== m.code || name !== m.name) {
          await updateMaterial(m.id, { code: cleanCode, name });
          updatedCount++;
        }
      }

      // 1.5. Clean duplicate materials within the SAME project/warehouse
      const projectMaterialMap = new Map<string, Material[]>();
      for (const m of materials) {
        const pKey = `${m.projectCode || 'COMPANY'}:::${cleanCodeString(m.code).toLowerCase()}`;
        if (!projectMaterialMap.has(pKey)) {
          projectMaterialMap.set(pKey, []);
        }
        projectMaterialMap.get(pKey)!.push(m);
      }

      for (const [pKey, matList] of projectMaterialMap.entries()) {
        if (matList.length > 1) {
          // Keep the first material as primary, delete duplicate rows
          for (let i = 1; i < matList.length; i++) {
            const dup = matList[i];
            await deleteMaterial(dup.id);
          }
        }
      }

      // 2. Check if any import group (especially Multimode items) is missing and recreate it
      const maxStt = materials.reduce((max, m) => Math.max(max, m.stt || 0), 0);
      let currentStt = maxStt;

      for (const [key, grp] of importGroups.entries()) {
        const grpName = grp.materialName || 'Dây nhảy';
        const grpSpecs = grp.specs || '';
        
        const exists = materials.some(m => 
          (m.name.toLowerCase() === grpName.toLowerCase() && (m.specs || '').toLowerCase() === grpSpecs.toLowerCase()) ||
          (grp.materialCode && cleanCodeString(m.code, m.name).includes(cleanCodeString(grp.materialCode, grpName)) && m.name.toLowerCase() === grpName.toLowerCase())
        );

        if (!exists) {
          currentStt++;
          let rawCode = grp.materialCode || `${grpName}-${grpSpecs}`;
          let cleanCode = cleanCodeString(rawCode, grpName);

          if (!cleanCode.includes(cleanCodeString(grpName, grpName))) {
            cleanCode = cleanCodeString(`${cleanCode}-${grpName}`, grpName);
          }

          let suffixNum = 0;
          let baseCode = cleanCode;
          while (usedCodes.has(`COMPANY:::${cleanCode.toLowerCase()}`)) {
            suffixNum++;
            cleanCode = `${baseCode}-${suffixNum}`;
          }

          usedCodes.add(`COMPANY:::${cleanCode.toLowerCase()}`);

          await addMaterial({
            stt: currentStt,
            code: cleanCode,
            name: grpName,
            category: 'Dây nhảy',
            specs: grpSpecs,
            unit: grp.unit,
            volume: grp.totalQty,
            initialStock: grp.totalQty,
            currentStock: grp.totalQty,
            totalImport: grp.totalQty,
            totalExport: 0,
            projectCode: 'COMPANY',
            projectName: 'Kho Tổng (Kho Công Ty)',
            status: 'Đã có hàng'
          });
          restoredCount++;
        }
      }

      triggerToast(`Đã đồng bộ thành công! Cập nhật ${updatedCount} mã vật tư & Khôi phục mới ${restoredCount} vật tư từ Nhật Ký!`, 'success');
    } catch (err: any) {
      triggerToast('Lỗi khi đồng bộ: ' + (err.message || 'Xin thử lại'), 'warning');
    } finally {
      setLoading(false);
      setLoadingMessage('');
      isSubmittingRef.current = false;
    }
  };

  // Sticky header dynamic height
  const stickyHeaderRef = useRef<HTMLDivElement>(null);
  const [stickyHeight, setStickyHeight] = useState(0);

  useEffect(() => {
    const updateHeight = () => {
      if (stickyHeaderRef.current) {
        setStickyHeight(stickyHeaderRef.current.offsetHeight);
      }
    };
    
    // Initial check
    updateHeight();
    
    // Small delay to ensure rendering is complete
    const timeoutId = setTimeout(updateHeight, 100);
    
    window.addEventListener('resize', updateHeight);
    return () => {
      window.removeEventListener('resize', updateHeight);
      clearTimeout(timeoutId);
    };
  }, [activeTab]);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferMaterial || !transferTargetProject || transferQuantity <= 0 || loading || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setLoading(true);
    setLoadingMessage('Đang xử lý...');
    try {
    
    const targetProjectObj = projects.find(p => p.code === transferTargetProject);
    const targetProjectName = targetProjectObj ? targetProjectObj.name : 'Kho Tổng';
    const targetCode = targetProjectObj ? targetProjectObj.code : 'COMPANY';

    if (transferMaterial.projectCode === targetCode) {
      triggerToast('Không thể chuyển kho trong cùng một dự án!', 'warning');
      return;
    }

    const avail = transferMaterial.currentStock !== undefined ? Number(transferMaterial.currentStock) : Number(transferMaterial.initialStock || 0);
    if (avail <= 0 || transferQuantity > avail) {
      triggerToast(`Không đủ tồn kho! Hiện còn ${avail} ${transferMaterial.unit || ''}, không được chuyển âm.`, 'warning');
      return;
    }

    // 1. Export from current material
    const exportTx = {
      materialId: transferMaterial.id,
      materialCode: transferMaterial.code,
      materialName: transferMaterial.name,
      type: 'EXPORT' as const,
      quantity: transferQuantity,
      unit: transferMaterial.unit,
      date: new Date().toISOString().split('T')[0],
      sourceOrProject: `Chuyển đến ${targetProjectName}`,
      receiverName: '',
      notes: 'Chuyển kho',
      specs: transferMaterial.englishName || transferMaterial.specs,
      projectCode: transferMaterial.projectCode || 'COMPANY',
      projectName: transferMaterial.projectName || 'Kho Tổng (Kho Công Ty)',
      category: transferMaterial.category || 'Vật tư chung',
      unitPrice: transferMaterial.unitPrice || 0,
      initialStock: transferMaterial.initialStock || 0,
    };
    await addInventoryTransaction(exportTx as any);

    // 2. Find or create material in target project
    let targetMaterial = materials.find(m => m.code === transferMaterial.code && m.projectCode === targetCode);
    let targetMaterialId = targetMaterial?.id;

    if (!targetMaterial) {
      const maxStt = materials.reduce((max, m) => Math.max(max, m.stt || 0), 0);
      const newMat = {
        stt: maxStt + 1,
        code: transferMaterial.code, // Giữ nguyên mã gốc của vật tư khi chuyển kho, tuyệt đối không nối -1, -2
        name: transferMaterial.name,
        englishName: transferMaterial.englishName,
        projectCode: targetCode,
        projectName: targetProjectName,
        volume: 0,
        initialStock: 0,
        currentStock: 0,
        totalImport: 0,
        totalExport: 0,
        unit: transferMaterial.unit,
        unitPrice: transferMaterial.unitPrice,
        status: transferMaterial.status,
        constrStatus: transferMaterial.constrStatus,
        supplier: transferMaterial.supplier,
        category: transferMaterial.category,
        specs: transferMaterial.specs,
      };
      const createdMat = await addMaterial(newMat);
      if (createdMat) {
        targetMaterialId = createdMat.id;
      } else {
        triggerToast('Lỗi tạo vật tư', 'warning');
        return;
      }
    }

    // 3. Import to target material
    const importTx = {
      materialId: targetMaterialId as string,
      materialCode: transferMaterial.code,
      materialName: transferMaterial.name,
      type: 'IMPORT' as const,
      quantity: transferQuantity,
      unit: transferMaterial.unit,
      date: new Date().toISOString().split('T')[0],
      sourceOrProject: `Chuyển từ ${transferMaterial.projectName || 'Kho tổng'}`,
      receiverName: '',
      notes: 'Nhận từ chuyển kho',
      specs: transferMaterial.englishName || transferMaterial.specs,
      projectCode: targetCode,
      projectName: targetProjectName,
      category: transferMaterial.category || 'Vật tư chung',
      unitPrice: transferMaterial.unitPrice || 0,
      initialStock: targetMaterial?.initialStock || 0,
    };
    await addInventoryTransaction(importTx as any);
    logActivity('Chuyển kho', targetProjectName);
    triggerToast(`Đã chuyển \"${transferMaterial.name}\" thành công!`, 'success');
    setIsTransferModalOpen(false);
    } catch (error: any) {
      triggerToast(error.message || 'Lỗi khi chuyển kho!', 'warning');
    } finally {
      setLoading(false);
      setLoadingMessage('');
      isSubmittingRef.current = false;
    }
  };

  // Gộp vật tư trùng lặp (chuyển toàn bộ giao dịch từ vật tư thừa sang vật tư chính, sau đó xóa vật tư thừa)
  const handleMergeMaterials = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!mergeSourceMaterial || !mergeTargetMaterialId) {
      triggerToast('Vui lòng chọn vật tư chính để gộp vào!', 'warning');
      return;
    }
    const targetMat = materials.find(m => m.id === mergeTargetMaterialId);
    if (!targetMat) {
      triggerToast('Không tìm thấy vật tư đích!', 'warning');
      return;
    }

    if (loading || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setLoading(true);
    setLoadingMessage('Đang gộp dữ liệu vật tư...');

    try {
      // 1. Chuyển tất cả giao dịch kho của mergeSourceMaterial sang mergeTargetMaterialId
      const relatedTxs = inventoryTransactions.filter(tx => tx.materialId === mergeSourceMaterial.id);
      for (const tx of relatedTxs) {
        await updateInventoryTransaction(tx.id, {
          materialId: targetMat.id,
          materialCode: targetMat.code,
          materialName: targetMat.name,
          specs: targetMat.specs || targetMat.englishName || tx.specs,
          unit: targetMat.unit || tx.unit,
        });
      }

      // 2. Chuyển initialStock nếu có
      if (mergeSourceMaterial.initialStock && mergeSourceMaterial.initialStock > 0) {
        const newInit = (targetMat.initialStock || 0) + (mergeSourceMaterial.initialStock || 0);
        await updateMaterial(targetMat.id, { initialStock: newInit });
      }

      // 3. Xóa vật tư thừa (mergeSourceMaterial)
      await deleteMaterial(mergeSourceMaterial.id);

      // 4. Cập nhật lại dữ liệu
      await refreshMaterials();

      triggerToast(`Đã gộp thành công vào "${targetMat.name}" (${targetMat.code})!`, 'success');
      setIsMergeModalOpen(false);
      setMergeSourceMaterial(null);
      setMergeTargetMaterialId('');
    } catch (err: any) {
      console.error(err);
      triggerToast(err.message || 'Lỗi khi gộp vật tư!', 'warning');
    } finally {
      setLoading(false);
      setLoadingMessage('');
      isSubmittingRef.current = false;
    }
  };

  // New Material form state
  const [newMatCode, setNewMatCode] = useState('');
  const [matName, setMatName] = useState('');
  const [addCategory, setAddCategory] = useState('');
  const [description, setDescription] = useState('');
  const [volume, setVolume] = useState(1);
  const [unit, setUnit] = useState('');
  const [unitPrice, setUnitPrice] = useState(0);
  const [supplier, setSupplier] = useState('');
  const [purchaseStatus, setPurchaseStatus] = useState('Chưa đặt hàng');
  const [constrStatus, setConstrStatus] = useState('Chưa thi công');

  // Phát hiện vật tư trùng khi người dùng đang nhập form "Thêm Vật Tư Mới"
  const duplicateMaterialMatches = useMemo(() => {
    const cleanInputName = matName.trim().toLowerCase();
    if (!cleanInputName || cleanInputName.length < 2) return [];

    const cleanInputSpecs = description.trim().toLowerCase();
    const cleanGeneratedCode = generateMaterialCode(description ? `${matName}-${description}` : matName).toLowerCase();
    const cleanUserCode = newMatCode.trim().toLowerCase();

    return materials.filter(m => {
      const mName = (m.name || '').trim().toLowerCase();
      const mSpecs = (m.specs || m.englishName || '').trim().toLowerCase();
      const mCode = (m.code || '').trim().toLowerCase();

      // Trùng mã trực tiếp
      if (cleanUserCode && mCode === cleanUserCode) return true;
      // Trùng mã tự sinh (chưa có hậu tố số)
      if (cleanGeneratedCode && (mCode === cleanGeneratedCode || mCode.startsWith(`${cleanGeneratedCode}-`))) return true;

      // Trùng cả Tên và Quy cách
      if (mName === cleanInputName) {
        if (!cleanInputSpecs || !mSpecs) return true;
        if (mSpecs.includes(cleanInputSpecs) || cleanInputSpecs.includes(mSpecs)) return true;
      }
      return false;
    });
  }, [matName, description, newMatCode, materials]);

  // Edit Material form state
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editSpecs, setEditSpecs] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editSupplier, setEditSupplier] = useState('');
  const [editInitialStock, setEditInitialStock] = useState(0);
  const [editUnit, setEditUnit] = useState('');
  const [editUnitPrice, setEditUnitPrice] = useState(0);

  // Transaction form state
  const [txFilterProject, setTxFilterProject] = useState('all');
  const [txMaterialId, setTxMaterialId] = useState('');
  const [txQuantity, setTxQuantity] = useState(1);
  const [txUnitPrice, setTxUnitPrice] = useState<number>(0);
  const [txDate, setTxDate] = useState(new Date().toISOString().split('T')[0]);
  const [txSourceOrProject, setTxSourceOrProject] = useState('');
  const [txReceiverName, setTxReceiverName] = useState('');
  const [txReceiverId, setTxReceiverId] = useState('');
  const [txIsAsset, setTxIsAsset] = useState(false);
  const [txOwnership, setTxOwnership] = useState<'COMPANY_OWNED' | 'PROJECT_CONSUMED'>('COMPANY_OWNED');
  const [txNotes, setTxNotes] = useState('');

  // Asset return/transfer modal state
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [selectedAssetTx, setSelectedAssetTx] = useState<InventoryTransaction | null>(null);
  const [returnQuantity, setReturnQuantity] = useState(1);
  const [returnDate, setReturnDate] = useState(new Date().toISOString().split('T')[0]);
  const [returnNotes, setReturnNotes] = useState('');
  const [returnActionType, setReturnActionType] = useState<'WAREHOUSE' | 'TRANSFER_STAFF'>('WAREHOUSE');
  const [newCustodianId, setNewCustodianId] = useState('');

  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: string | React.ReactNode;
    onConfirm: () => void;
    icon?: string;
    confirmText?: string;
    cancelText?: string;
    isDestructive?: boolean;
  }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });

  const projectOptions = useMemo(() => {
    const byCode = new Map(projects.map((project) => [project.code, project]));
    materials.forEach((mat) => {
      if (!byCode.has(mat.projectCode)) {
        byCode.set(mat.projectCode, {
          id: mat.projectCode,
          code: mat.projectCode,
          name: mat.projectName,
          location: '',
          progressPercent: 0,
          status: 'active',
          totalTasks: 0,
          completedTasks: 0,
          issueTasksCount: 0,
          managerName: '',
        });
      }
    });
    return Array.from(byCode.values());
  }, [materials, projects]);

  const uniqueProjects = useMemo(() => {
    const list: { code: string; name: string }[] = [];
    const seen = new Set<string>();
    materials.forEach(m => {
      const code = m.projectCode || 'COMPANY';
      if (!seen.has(code)) {
        seen.add(code);
        const proj = projects.find(p => p.code === code);
        list.push({
          code,
          name: proj?.name || m.projectName || (code === 'COMPANY' ? 'Kho Tổng (Kho Công Ty)' : code)
        });
      }
    });
    projects.forEach(p => {
      if (p.code && !seen.has(p.code)) {
        seen.add(p.code);
        list.push({ code: p.code, name: p.name || p.code });
      }
    });
    return list.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [materials, projects]);

  const uniqueCategories = useMemo(() => Array.from(new Set(materials.map(m => m.category || 'Vật tư chung').filter(Boolean))).sort(), [materials]);
  const uniqueNames = useMemo(() => Array.from(new Set(materials.map(m => m.name || '').filter(Boolean))).sort(), [materials]);
  const uniqueUnits = useMemo(() => Array.from(new Set(materials.map(m => m.unit || '').filter(Boolean))).sort(), [materials]);

  const matchesProjectCode = (targetFilter: string, mat?: any, tx?: any): boolean => {
    if (!targetFilter) return true;
    const normTarget = targetFilter.trim().toUpperCase();
    const candidates = [
      mat?.projectCode,
      tx?.projectCode,
      tx?.sourceOrProject,
    ]
      .map((v) => String(v || '').trim().toUpperCase())
      .filter(Boolean);
    if (candidates.length === 0) return normTarget === 'COMPANY';
    return candidates.includes(normTarget);
  };

  const filteredMaterials = useMemo(() => {
    let result = materials.filter(m => {
      if (projectCodeFilter && !matchesProjectCode(projectCodeFilter, m)) return false;
      if (filterProject && !matchesProjectCode(filterProject, m)) return false;
      if (filterCategory && (m.category || 'Vật tư chung') !== filterCategory) return false;
      if (filterName && m.name !== filterName) return false;
      if (filterUnit && m.unit !== filterUnit) return false;

      if (filterDate) {
        const d = (m.updatedAt || (m as any).createdAt || (m as any).date || '').substring(0, 10);
        if (d !== filterDate) return false;
      }
      if (filterDateFrom || filterDateTo) {
        const d = (m.updatedAt || (m as any).createdAt || (m as any).date || '').substring(0, 10);
        if (d) {
          if (filterDateFrom && d < filterDateFrom) return false;
          if (filterDateTo && d > filterDateTo) return false;
        }
      }

      if (deferredSearchQuery.trim()) {
        const rawQ = deferredSearchQuery.toLowerCase().trim();
        const rawMatch = (m.code || '').toLowerCase().includes(rawQ) || 
                         (m.name || '').toLowerCase().includes(rawQ) || 
                         (m.specs || '').toLowerCase().includes(rawQ);
        
        if (!rawMatch) {
          // Normalize both query and material fields to plain words
          const cleanQuery = deferredSearchQuery.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
          const words = cleanQuery.split(/[^a-z0-9]+/i).filter(Boolean);
          
          const cleanMaterialText = `${m.code || ''} ${m.name || ''} ${m.specs || ''} ${m.category || ''}`
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
          
          const matchesAllWords = words.length > 0 && words.every(w => cleanMaterialText.includes(w));
          if (!matchesAllWords) return false;
        }
      }

      // OVERVIEW matches everything
      if (activeTab === 'IMPORT' && m.totalImport === 0) return false;
      if (activeTab === 'EXPORT' && m.totalExport === 0) return false;
      return true;
    });

    // Gắn ngày giao dịch gần nhất (hoặc ngày tạo/cập nhật) và sắp xếp MỚI NHẤT LÊN ĐẦU
    const withDates = result.map(m => {
      // Tìm giao dịch gần nhất của vật tư này trong inventoryTransactions
      const mTxList = inventoryTransactions.filter(tx => 
        (tx.materialId && tx.materialId === m.id) ||
        (tx.materialCode && m.code && tx.materialCode.toLowerCase() === m.code.toLowerCase())
      );
      let latestTxDate = '';
      if (mTxList.length > 0) {
        const sortedTx = [...mTxList].sort((a, b) => 
          new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime()
        );
        latestTxDate = sortedTx[0].date || sortedTx[0].createdAt || '';
      }

      const effectiveDate = latestTxDate || m.updatedAt || m.createdAt || (m as any).date || '';
      return {
        ...m,
        lastTransactionDate: latestTxDate || m.updatedAt || m.createdAt || '',
        _sortTime: effectiveDate ? new Date(effectiveDate).getTime() : 0
      };
    });

    // Sắp xếp vật tư MỚI NHẤT LÊN ĐẦU (Newest first)
    withDates.sort((a, b) => {
      if (b._sortTime !== a._sortTime) {
        return b._sortTime - a._sortTime;
      }
      const sttA = a.stt ?? Number.MAX_SAFE_INTEGER;
      const sttB = b.stt ?? Number.MAX_SAFE_INTEGER;
      return sttA - sttB;
    });

    return withDates;
  }, [materials, inventoryTransactions, activeTab, projectCodeFilter, filterProject, filterCategory, filterName, filterUnit, filterDate, filterDateFrom, filterDateTo, deferredSearchQuery]);

  const imports = useMemo(() => {
    return inventoryTransactions
      .filter(tx => {
        if (tx.type !== "IMPORT") return false;
        const mat = materials.find(m => m.id === tx.materialId || (tx.materialCode && m.code === tx.materialCode));
        if (projectCodeFilter && !matchesProjectCode(projectCodeFilter, mat, tx)) return false;
        if (filterProject && !matchesProjectCode(filterProject, mat, tx)) return false;
        if (filterCategory && ((mat?.category) || 'Vật tư chung') !== filterCategory) return false;
        if (filterName && (tx.materialName || mat?.name) !== filterName) return false;
        if (filterUnit && (tx.unit || mat?.unit) !== filterUnit) return false;
        if (filterCreator) {
          const creator = (tx.performedByName || tx.performedBy || tx.createdByName || tx.creatorName || '').toLowerCase();
          if (!creator.includes(filterCreator.toLowerCase())) return false;
        }
        if (txTypeFilter) {
          if (txTypeFilter === 'EXPORT_MAT' || txTypeFilter === 'EXPORT_CCDC') return false;
        }
        if (filterReceiver && (tx.receiverName || tx.supplierName || tx.performedBy || '') !== filterReceiver) return false;

        if (filterDate) {
          const d = (tx.date || tx.createdAt || '').substring(0, 10);
          if (d !== filterDate) return false;
        }
        if (filterDateFrom || filterDateTo) {
          const d = (tx.date || tx.createdAt || '').substring(0, 10);
          if (d) {
            if (filterDateFrom && d < filterDateFrom) return false;
            if (filterDateTo && d > filterDateTo) return false;
          }
        }

        if (deferredSearchQuery.trim()) {
          const rawQ = deferredSearchQuery.toLowerCase().trim();
          const rawMatch = (tx.materialCode || mat?.code || '').toLowerCase().includes(rawQ) || 
                           (tx.materialName || mat?.name || '').toLowerCase().includes(rawQ) || 
                           (tx.specs || mat?.specs || '').toLowerCase().includes(rawQ) ||
                           (tx.sourceOrProject || '').toLowerCase().includes(rawQ) ||
                           (tx.notes || '').toLowerCase().includes(rawQ);
          
          if (!rawMatch) {
            const cleanQuery = deferredSearchQuery.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            const words = cleanQuery.split(/[^a-z0-9]+/i).filter(Boolean);
            
            const cleanText = `${tx.materialCode || mat?.code || ''} ${tx.materialName || mat?.name || ''} ${tx.specs || mat?.specs || ''} ${tx.sourceOrProject || ''} ${tx.notes || ''}`
              .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            
            const matchesAllWords = words.length > 0 && words.every(w => cleanText.includes(w));
            if (!matchesAllWords) return false;
          }
        }
        return true;
      })
      .sort((a, b) => new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime());
  }, [inventoryTransactions, materials, projectCodeFilter, filterProject, filterCategory, filterName, filterUnit, filterDate, filterDateFrom, filterDateTo, deferredSearchQuery]);

  const exports = useMemo(() => {
    return inventoryTransactions
      .filter(tx => {
        if (tx.type !== "EXPORT") return false;
        const mat = materials.find(m => m.id === tx.materialId || (tx.materialCode && m.code === tx.materialCode));
        if (projectCodeFilter && !matchesProjectCode(projectCodeFilter, mat, tx)) return false;
        if (filterProject && !matchesProjectCode(filterProject, mat, tx)) return false;
        if (filterCategory && ((mat?.category) || 'Vật tư chung') !== filterCategory) return false;
        if (filterName && (tx.materialName || mat?.name) !== filterName) return false;
        if (filterUnit && (tx.unit || mat?.unit) !== filterUnit) return false;
        if (filterCreator) {
          const creator = (tx.performedByName || tx.performedBy || tx.createdByName || tx.creatorName || '').toLowerCase();
          if (!creator.includes(filterCreator.toLowerCase())) return false;
        }
        if (txTypeFilter) {
          if (txTypeFilter === 'EXPORT_MAT' || txTypeFilter === 'EXPORT_CCDC') return false;
        }
        if (filterReceiver && (tx.receiverName || tx.supplierName || tx.performedBy || '') !== filterReceiver) return false;

        if (filterDate) {
          const d = (tx.date || tx.createdAt || '').substring(0, 10);
          if (d !== filterDate) return false;
        }
        if (filterDateFrom || filterDateTo) {
          const d = (tx.date || tx.createdAt || '').substring(0, 10);
          if (d) {
            if (filterDateFrom && d < filterDateFrom) return false;
            if (filterDateTo && d > filterDateTo) return false;
          }
        }

        if (deferredSearchQuery.trim()) {
          const rawQ = deferredSearchQuery.toLowerCase().trim();
          const rawMatch = (tx.materialCode || mat?.code || '').toLowerCase().includes(rawQ) || 
                           (tx.materialName || mat?.name || '').toLowerCase().includes(rawQ) || 
                           (tx.specs || mat?.specs || '').toLowerCase().includes(rawQ) ||
                           (tx.sourceOrProject || '').toLowerCase().includes(rawQ) ||
                           (tx.receiverName || '').toLowerCase().includes(rawQ) ||
                           (tx.notes || '').toLowerCase().includes(rawQ);
          
          if (!rawMatch) {
            const cleanQuery = deferredSearchQuery.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            const words = cleanQuery.split(/[^a-z0-9]+/i).filter(Boolean);
            
            const cleanText = `${tx.materialCode || mat?.code || ''} ${tx.materialName || mat?.name || ''} ${tx.specs || mat?.specs || ''} ${tx.sourceOrProject || ''} ${tx.receiverName || ''} ${tx.notes || ''}`
              .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            
            const matchesAllWords = words.length > 0 && words.every(w => cleanText.includes(w));
            if (!matchesAllWords) return false;
          }
        }
        return true;
      })
      .sort((a, b) => new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime());
  }, [inventoryTransactions, materials, projectCodeFilter, filterProject, filterCategory, filterName, filterUnit, filterDate, filterDateFrom, filterDateTo, deferredSearchQuery]);

  const filteredTransactions = useMemo(() => {
    if (activeTab === 'IMPORT') return imports;
    if (activeTab === 'EXPORT') return exports;
    if (activeTab === 'ASSETS') {
      return inventoryTransactions
        .filter(tx => tx.type === 'EXPORT' && (tx.isAsset || tx.custodyStatus === 'IN_USE' || tx.custodyStatus === 'RETURNED'))
        .filter(tx => {
          if (deferredSearchQuery.trim()) {
            const q = deferredSearchQuery.toLowerCase().trim();
            const hay = `${tx.materialCode || ''} ${tx.materialName || ''} ${tx.specs || ''} ${tx.receiverName || ''} ${tx.sourceOrProject || ''} ${tx.notes || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime());
    }

    // Default (TRANSACTIONS - Nhập / Xuất kho): gộp imports & exports đã lọc và sắp xếp mới nhất xếp trước
    const all = [...imports, ...exports];
    return all.sort((a, b) => new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime());
  }, [activeTab, imports, exports, inventoryTransactions, searchQuery]);

  const summaryCards = [
    { label: 'Tổng vật tư', value: filteredMaterials.length, icon: 'inventory_2', tone: 'text-slate-700 bg-slate-100' },
    { label: 'Cần đặt hàng', value: filteredMaterials.filter((m) => normalizePurchaseStatus(m.status) === 'Chưa đặt hàng').length, icon: 'shopping_cart_checkout', tone: 'text-red-700 bg-red-50' },
    { label: 'Đang chờ hàng', value: filteredMaterials.filter((m) => normalizePurchaseStatus(m.status) === 'Đã đặt hàng').length, icon: 'local_shipping', tone: 'text-blue-700 bg-blue-50' },
    { label: 'Đã có hàng', value: filteredMaterials.filter((m) => normalizePurchaseStatus(m.status) === 'Đã có hàng').length, icon: 'warehouse', tone: 'text-emerald-700 bg-emerald-50' },
    { label: 'Lượt Nhập Kho', value: imports.length, icon: 'arrow_downward', tone: 'text-primary bg-blue-50' },
    { label: 'Lượt Xuất Kho', value: exports.length, icon: 'arrow_upward', tone: 'text-amber-700 bg-amber-50' },
  ];

  const openEditMaterial = (material: Material) => {
    setEditingMaterial(material);
    setEditName(material.name || '');
    setEditCode(material.code || '');
    setEditSpecs(material.specs || '');
    setEditCategory(material.category || '');
    setEditSupplier(material.supplier || '');
    setEditInitialStock(material.initialStock || 0);
    setEditUnit(material.unit || '');
    setEditUnitPrice(material.unitPrice || 0);
  };

  const handleSaveMaterial = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingMaterial || loading || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setLoading(true);
    setLoadingMessage('Đang xử lý...');
    try {

    // Recalculate current stock based on new initial stock and transactions
    const totalImp = editingMaterial.totalImport || 0;
    const totalExp = editingMaterial.totalExport || 0;
    const currentStock = editInitialStock + totalImp - totalExp;

    await updateMaterial(editingMaterial.id, {
      name: editName,
      code: editCode ? cleanCodeString(editCode) : '',
      specs: editSpecs,
      category: editCategory,
      supplier: editSupplier,
      initialStock: editInitialStock,
      currentStock,
      unit: editUnit,
      unitPrice: editUnitPrice,
    });
    setEditingMaterial(null);
      triggerToast(`Đã cập nhật \"${editName || editingMaterial.name}\" thành công!`, 'success');
    } catch (error: any) {
      triggerToast(error.message || 'Lỗi khi cập nhật!', 'warning');
    } finally {
      setLoading(false);
      setLoadingMessage('');
      isSubmittingRef.current = false;
    }
  };

  const handleExportExcel = async () => {
    let data: any[] = [];
    let filename = '';
    let title = '';
    let sheetName = 'VatTu';
    
    if (activeTab === 'OVERVIEW' || activeTab === 'STOCK') {
      data = filteredMaterials.map((material, idx) => {
        const currentStock = (material.initialStock || 0) + (material.totalImport || 0) - (material.totalExport || 0);
        const unitPrice = material.unitPrice || 0;
        const stockValue = currentStock * unitPrice;
        return {
          'STT': idx + 1,
          'Mã vật tư': material.code,
          'Tên vật tư / thiết bị': material.name,
          'Mô tả / quy cách': material.englishName || material.specs || '',
          'Tồn đầu kỳ': material.initialStock || 0,
          'Tổng nhập': material.totalImport || 0,
          'Tổng xuất': material.totalExport || 0,
          'Tồn hiện tại': currentStock,
          'Đơn giá (đ)': unitPrice,
          'Giá trị tồn (đ)': stockValue,
          'Đơn vị': material.unit,
          'Tình trạng mua hàng': normalizePurchaseStatus(material.status),
          'Tình trạng thi công': normalizeConstructionStatus(material.constrStatus),
          'Nhà cung cấp': material.supplier || '',
        };
      });
      filename = `Ton_Kho_Tong_Hop_${new Date().toISOString().split('T')[0]}.xlsx`;
      title = 'BÁO CÁO TỒN KHO TỔNG HỢP VẬT TƯ';
      sheetName = 'TonKhoTongHop';
    } else if (activeTab === 'IMPORT') {
      data = imports.map((tx, idx) => {
        const mat = materials.find(m => m.id === tx.materialId || (tx.materialCode && m.code === tx.materialCode));
        const unitPrice = tx.unitPrice !== undefined ? tx.unitPrice : (mat?.unitPrice || 0);
        const totalPrice = tx.totalPrice !== undefined ? tx.totalPrice : (tx.quantity * unitPrice);
        return {
          'STT': idx + 1,
          'Ngày Nhập': tx.date,
          'Mã Vật Tư': tx.materialCode,
          'Tên Vật Tư': tx.materialName,
          'Quy Cách / Thông Số': tx.specs || '',
          'ĐVT': tx.unit,
          'Số Lượng Nhập': tx.quantity,
          'Đơn Giá (đ)': unitPrice,
          'Thành Tiền (đ)': totalPrice,
          'Nguồn Nhập / Dự Án Dư': tx.sourceOrProject,
          'Ghi Chú': tx.notes || ''
        };
      });
      filename = `Nhat_Ky_Nhap_Kho_${new Date().toISOString().split('T')[0]}.xlsx`;
      title = 'NHẬT KÝ NHẬP KHO VẬT TƯ';
      sheetName = 'NhapKho';
    } else if (activeTab === 'EXPORT') {
      data = exports.map((tx, idx) => {
        const mat = materials.find(m => m.id === tx.materialId || (tx.materialCode && m.code === tx.materialCode));
        const unitPrice = tx.unitPrice !== undefined ? tx.unitPrice : (mat?.unitPrice || 0);
        const totalPrice = tx.totalPrice !== undefined ? tx.totalPrice : (tx.quantity * unitPrice);
        return {
          'STT': idx + 1,
          'Ngày Xuất': tx.date,
          'Mã Vật Tư': tx.materialCode,
          'Tên Vật Tư': tx.materialName,
          'Quy Cách / Thông Số': tx.specs || '',
          'ĐVT': tx.unit,
          'Số Lượng Xuất': tx.quantity,
          'Đơn Giá (đ)': unitPrice,
          'Thành Tiền (đ)': totalPrice,
          'Mã Dự Án / Tên Công Trình': tx.sourceOrProject,
          'Người Nhận Vật Tư': tx.receiverName || '',
          'Ghi Chú': tx.notes || ''
        };
      });
      filename = `Nhat_Ky_Xuat_Kho_${new Date().toISOString().split('T')[0]}.xlsx`;
      title = 'NHẬT KÝ XUẤT KHO VẬT TƯ';
      sheetName = 'XuatKho';
    } else if (activeTab === 'TRANSACTIONS') {
      const txList = [...(inventoryTransactions || [])]
        .filter((tx: any) => {
          if (projectCodeFilter) {
            const mat = (materials || []).find((m: any) => m.id === tx.materialId || m.code === tx.materialCode);
            if (!matchesProjectCode(projectCodeFilter, mat, tx)) return false;
          }
          if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            const hit =
              String(tx.materialName || '').toLowerCase().includes(q) ||
              String(tx.materialCode || '').toLowerCase().includes(q) ||
              String(tx.notes || '').toLowerCase().includes(q) ||
              String(tx.receiverName || '').toLowerCase().includes(q);
            if (!hit) return false;
          }
          if (filterDateFrom || filterDateTo) {
            const txDate = String(tx.date || tx.createdAt || '').slice(0, 10);
            if (filterDateFrom && txDate < filterDateFrom) return false;
            if (filterDateTo && txDate > filterDateTo) return false;
          }
          return true;
        })
        .sort((a: any, b: any) => String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')));

      data = txList.map((tx: any, idx: number) => {
        const mat = (materials || []).find((m: any) => m.id === tx.materialId || (tx.materialCode && m.code === tx.materialCode));
        const unitPrice = tx.unitPrice !== undefined ? Number(tx.unitPrice) : Number(mat?.unitPrice || 0);
        const qty = Number(tx.quantity || 0);
        const totalPrice = tx.totalPrice !== undefined ? Number(tx.totalPrice) : qty * unitPrice;
        return {
          'STT': idx + 1,
          'Loại phiếu': tx.type === 'IMPORT' ? 'Nhập' : tx.type === 'TRANSFER' ? 'Điều chuyển' : 'Xuất',
          'Ngày': tx.date || '',
          'Mã vật tư': tx.materialCode || '',
          'Tên vật tư': tx.materialName || '',
          'Quy cách': tx.specs || mat?.specs || '',
          'ĐVT': tx.unit || mat?.unit || '',
          'Số lượng': qty,
          'Đơn giá (đ)': unitPrice,
          'Thành tiền (đ)': totalPrice,
          'Kho / Dự án': tx.sourceOrProject || '',
          'Người nhận': tx.receiverName || '',
          'Người lập': tx.performedByName || tx.performedBy || tx.updatedBy || tx.createdByName || '',
          'Ghi chú': tx.notes || '',
        };
      });
      filename = `Nhat_Ky_Nhap_Xuat_Kho_${new Date().toISOString().split('T')[0]}.xlsx`;
      title = 'NHẬT KÝ NHẬP / XUẤT KHO VẬT TƯ';
      sheetName = 'NhapXuatKho';
    } else if (activeTab === 'ASSETS') {
      data = filteredTransactions.map((tx: any, idx: number) => {
        const isReturned = tx.custodyStatus === 'RETURNED' || Boolean(tx.returnDate);
        return {
          'STT': idx + 1,
          'Người lập': tx.performedByName || tx.performedBy || tx.createdByName || tx.creatorName || '',
          'Ngày giao': tx.date || '',
          'Mã thiết bị': tx.materialCode || '',
          'Tên tài sản / thiết bị': tx.materialName || '',
          'SL': tx.quantity || 0,
          'ĐVT': tx.unit || '',
          'Dự án / Nơi sử dụng': tx.sourceOrProject || '',
          'Nhân sự phụ trách': tx.receiverName || '',
          'Trạng thái': isReturned ? 'Đã thu hồi' : 'Đang sử dụng',
          'Ngày thu hồi': tx.returnDate || '',
          'Ghi chú': tx.notes || '',
        };
      });
      filename = `Danh_Sach_Cap_Phat_Tai_San_${new Date().toISOString().split('T')[0]}.xlsx`;
      title = 'DANH SÁCH CẤP PHÁT TÀI SẢN / THIẾT BỊ';
      sheetName = 'CapPhatTaiSan';
    }

    if (data.length === 0) {
      triggerToast('Không có dữ liệu để xuất Excel!', 'warning');
      return;
    }

    await exportToStyledExcel({
      fileName: filename,
      sheetName,
      title,
      data,
    });
  };

  const handleAddMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    if (!matName) {
      triggerToast('Vui lòng nhập tên vật tư!', 'warning');
      isSubmittingRef.current = false;
      return;
    }

    const maxStt = materials.reduce((max, m) => Math.max(max, m.stt || 0), 0);
    const nextStt = maxStt + 1;

    let rawUserCode = newMatCode.trim();
    let finalCode = rawUserCode ? cleanCodeString(rawUserCode) : '';
    const usedCodes = new Set(materials.map(m => (m.code || '').toLowerCase()));

    if (finalCode) {
      // Nếu mã người dùng tự nhập đã tồn tại trong hệ thống, chỉ thêm hậu tố số (-1, -2) thay vì đổi hẳn tên mã
      let baseUserCode = finalCode;
      let suffixNum = 0;
      while (usedCodes.has(finalCode.toLowerCase())) {
        suffixNum++;
        finalCode = `${baseUserCode}-${suffixNum}`;
      }
    } else {
      let suffixNum = 0;
      let codeBase = description ? `${matName}-${description}` : matName;
      finalCode = generateMaterialCode(codeBase);
      while (usedCodes.has(finalCode.toLowerCase())) {
        suffixNum++;
        finalCode = generateMaterialCode(codeBase, String(suffixNum));
      }
    }

    const newMat = {
      stt: nextStt,
      code: finalCode,
      name: matName.trim(),
      category: addCategory.trim() || 'Vật tư chung',
      englishName: description.trim() || matName.trim(),
      projectCode: currentProject ? currentProject.code : (selectedAddProject || 'COMPANY'),
      projectName: currentProject ? currentProject.name : (projects.find(p => p.code === selectedAddProject)?.name || 'Kho Tổng (Kho Công Ty)'),
      volume,
      initialStock: 0,
      currentStock: 0,
      totalImport: 0,
      totalExport: 0,
      unit,
      unitPrice,
      status: purchaseStatus,
      constrStatus,
      supplier,
      specs: description.trim(),
    };
    
    setLoading(true);
    setLoadingMessage('Đang xử lý...');
    try {
      const created = await addMaterial(newMat);
      if (created && isTransactionModalOpen) {
        if (txFilterProject !== 'all') {
          const createdProj = created.projectCode || 'COMPANY';
          if (txFilterProject !== createdProj) {
            setTxFilterProject(createdProj);
          }
        }
        setTxMaterialId(created.id as string);
        if (Number(created.unitPrice || 0) > 0) {
          setTxUnitPrice(Number(created.unitPrice));
        }
      }
      if (created && volume > 0 && !isTransactionModalOpen) {
        await addInventoryTransaction({
          materialId: created.id as string,
          materialCode: created.code,
          materialName: created.name,
          type: 'IMPORT' as const,
          quantity: volume,
          unit: created.unit,
          date: new Date().toISOString().split('T')[0],
          sourceOrProject: 'Nhà cung cấp / Mua mới',
          receiverName: '',
          notes: 'Nhập kho lần đầu',
          specs: created.englishName || created.specs,
          projectCode: created.projectCode || 'COMPANY',
          projectName: created.projectName || 'Kho Tổng (Kho Công Ty)',
          category: created.category || 'Vật tư chung',
          unitPrice: created.unitPrice || 0,
          supplier: created.supplier || 'Nhà cung cấp / Mua mới',
          volume: created.volume || volume,
        } as any);
    }

    setIsPlaceOrderModalOpen(false);
    setMatName('');
    setDescription('');
    setVolume(1);
    setUnit('');
    setUnitPrice(0);
    setSupplier('');
    setPurchaseStatus('Chưa đặt hàng');
    setConstrStatus('Chưa thi công');
    // Reset filters to ensure the newly created material is visible immediately
    setFilterCategory('');
    setFilterName('');
    setFilterUnit('');
    setSearchQuery('');
    if (!currentProject) setFilterProject('');
      triggerToast(`Đã thêm vật tư \"${matName}\" thành công!`, 'success');
    } catch (error: any) {
      triggerToast(error.message || 'Lỗi khi thêm vật tư!', 'warning');
    } finally {
      setLoading(false);
      setLoadingMessage('');
      isSubmittingRef.current = false;
    }
  };

  const handleOpenTransaction = (type: 'IMPORT' | 'EXPORT') => {
    setTransactionType(type);
    setTxMaterialId('');
    setTxQuantity(1);
    setTxUnitPrice(0);
    setTxDate(new Date().toISOString().split('T')[0]);
    setTxSourceOrProject('');
    setTxReceiverName('');
    setTxReceiverId('');
    setTxIsAsset(false);
    setTxOwnership('COMPANY_OWNED');
    setTxNotes('');
    setIsTransactionModalOpen(true);
  };

  const handleSubmitTransaction = (event: React.FormEvent) => {
    event.preventDefault();
    const material = materials.find(m => m.id === txMaterialId);
    if (!material) return;

    const commitTransaction = async () => {
      if (loading || isSubmittingRef.current) return;
      if (transactionType === 'EXPORT') {
        const avail = Number(material.currentStock ?? 0);
        if (avail <= 0 || Number(txQuantity) > avail) {
          alert(`Không thể xuất kho! Tồn kho hiện tại của "${material.name}" là ${avail} ${material.unit || ''}.`);
          return;
        }
      }
      isSubmittingRef.current = true;
      setLoading(true);
      setLoadingMessage('Đang xử lý...');
      try {
        const calculatedTotalPrice = Number(txQuantity || 0) * Number(txUnitPrice || 0);
        await addInventoryTransaction({
          type: transactionType,
          date: txDate,
          materialId: material.id,
          materialCode: material.code,
          materialName: material.name,
          specs: material.specs || material.englishName || '',
          unit: material.unit,
          quantity: txQuantity,
          unitPrice: txUnitPrice,
          totalPrice: calculatedTotalPrice,
          sourceOrProject: txSourceOrProject,
          receiverName: txReceiverName,
          receiverId: txReceiverId || undefined,
          isAsset: transactionType === 'EXPORT' ? txIsAsset : false,
          custodyStatus: transactionType === 'EXPORT' && txIsAsset ? 'IN_USE' : undefined,
          ownership: transactionType === 'EXPORT' ? txOwnership : undefined,
          notes: txNotes,
          // Truyền thêm để backend dùng khi vật tư chưa tồn tại trong DB
          projectCode: material.projectCode || 'COMPANY',
          projectName: material.projectName || 'Kho Tổng (Kho Công Ty)',
          initialStock: material.initialStock || 0,
          category: material.category || '',
          volume: material.volume || 0,
          supplier: material.supplier || '',
        } as any);
        setIsTransactionModalOpen(false);
        // Reset filters để đảm bảo vật tư và giao dịch hiển thị ngay lập tức
        setFilterCategory('');
        setFilterName('');
        setFilterUnit('');
        setSearchQuery('');
        if (!projectId) setFilterProject('');
        triggerToast(`Thêm nhật ký ${transactionType === 'IMPORT' ? 'Nhập' : 'Xuất'} cho "${material.name}" thành công!`, 'success');
      } catch (error: any) {
        triggerToast(error.message || 'Lỗi khi thêm nhật ký!', 'warning');
      } finally {
        setLoading(false);
        setLoadingMessage('');
        isSubmittingRef.current = false;
      }
    };

    if (transactionType === 'EXPORT') {
      const current = material.currentStock !== undefined ? material.currentStock : (material.initialStock || 0);
      if (txQuantity > current) {
        setConfirmConfig({
          isOpen: true,
          title: 'Cảnh báo xuất kho âm',
          message: `Số lượng xuất (${txQuantity}) lớn hơn Tồn kho hiện tại (${current}). Bạn có chắc chắn muốn tiếp tục xuất kho âm?`,
          icon: 'warning',
          isDestructive: true,
          confirmText: 'Xuất kho',
          onConfirm: commitTransaction,
        });
        return;
      }
    }

    commitTransaction();
  };

  const handleOpenAssetAction = (tx: InventoryTransaction) => {
    setSelectedAssetTx(tx);
    setReturnQuantity(tx.quantity || 1);
    setReturnDate(new Date().toISOString().split('T')[0]);
    setReturnNotes('');
    setReturnActionType('WAREHOUSE');
    setNewCustodianId('');
    setIsReturnModalOpen(true);
  };

  const handleConfirmAssetAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssetTx) return;

    setLoading(true);
    setLoadingMessage('Đang xử lý...');
    try {
      if (returnActionType === 'WAREHOUSE') {
        await api.materials.returnOrTransferAsset({
          transactionId: selectedAssetTx.id,
          actionType: 'WAREHOUSE',
          returnDate,
          returnQuantity,
          returnNotes,
          selectedAssetTx,
        });
        triggerToast(`Đã thu hồi thành công "${selectedAssetTx.materialName}" về kho!`, 'success');
      } else {
        const newEng = engineers.find(e => e.id === newCustodianId);
        const newEngName = newEng?.name || newEng?.username || 'Nhân sự mới';
        await api.materials.returnOrTransferAsset({
          transactionId: selectedAssetTx.id,
          actionType: 'TRANSFER',
          returnDate,
          returnNotes,
          newCustodianId,
          newEngName,
          selectedAssetTx,
        });
        triggerToast(`Đã bàn giao trách nhiệm quản lý cho "${newEngName}"!`, 'success');
      }
      await refreshMaterials();
      setIsReturnModalOpen(false);
      setSelectedAssetTx(null);
    } catch (err: any) {
      triggerToast('Lỗi: ' + (err.message || 'Không thể cập nhật tài sản'), 'warning');
    } finally {
      setLoading(false);
      setLoadingMessage('');
    }
  };

  // History Modal State
  const [historyMaterial, setHistoryMaterial] = useState<Material | null>(null);
  const handleOpenTransactionForMaterial = (mat: Material, type: 'IMPORT' | 'EXPORT') => {
    if (type === 'EXPORT') {
      setIsExportSlipOpen(true);
    } else {
      setHistoryMaterial(mat);
    }
  };
  const [isMaterialFilterSheetOpen, setIsMaterialFilterSheetOpen] = useState(false);

  return (
    <div className="flex flex-col flex-1 h-full bg-slate-50 relative overflow-hidden">
      {isExportSlipListOpen && (
        <>
        <Modal
          isOpen={isExportSlipListOpen}
          onClose={() => setIsExportSlipListOpen(false)}
          title={
            <div className="flex items-center justify-between gap-4 w-full min-w-[900px] pr-4">
              <span>Danh sách Phiếu Nhập / Xuất Kho</span>
              <div className="ml-auto flex items-center gap-4">
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setSlipListTab('IMPORT')}
                  className={`py-1 font-bold border-b-2 transition-colors cursor-pointer ${
                    slipListTab === 'IMPORT'
                      ? 'border-[#002060] text-[#002060]'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Phiếu Nhập Kho
                </button>
                <button
                  type="button"
                  onClick={() => setSlipListTab('EXPORT')}
                  className={`py-1 font-bold border-b-2 transition-colors cursor-pointer ${
                    slipListTab === 'EXPORT'
                      ? 'border-[#002060] text-[#002060]'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Phiếu Xuất Kho
                </button>
              </div>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsSlipFilterOpen((v) => !v)}
                    className={`px-2 py-1 rounded-none text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      (slipFilterProject || slipFilterDateFrom || slipFilterDateTo)
                        ? 'bg-blue-50 text-[#002060]'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">tune</span>
                    <span>Lọc</span>
                  </button>
                  {isSlipFilterOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-64 bg-white border border-slate-200 rounded-none p-3 z-50 space-y-2.5 text-left font-normal">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Dự án / Nguồn</label>
                        <input
                          type="text"
                          value={slipFilterProject}
                          onChange={(e) => setSlipFilterProject(e.target.value)}
                          placeholder="Nhập tên dự án..."
                          className="w-full px-2.5 py-1 text-xs border border-slate-200 rounded focus:outline-none focus:border-[#002060]"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Từ ngày</label>
                          <input
                            type="date"
                            value={slipFilterDateFrom}
                            onChange={(e) => setSlipFilterDateFrom(e.target.value)}
                            className="w-full px-2 py-1 text-[11px] border border-slate-200 rounded focus:outline-none focus:border-[#002060]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Đến ngày</label>
                          <input
                            type="date"
                            value={slipFilterDateTo}
                            onChange={(e) => setSlipFilterDateTo(e.target.value)}
                            className="w-full px-2 py-1 text-[11px] border border-slate-200 rounded focus:outline-none focus:border-[#002060]"
                          />
                        </div>
                      </div>
                      <div className="flex justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSlipFilterProject('');
                            setSlipFilterDateFrom('');
                            setSlipFilterDateTo('');
                          }}
                          className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          Xóa lọc
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsSlipFilterOpen(false)}
                          className="px-2.5 py-1 rounded text-[11px] font-semibold bg-[#002060] text-white cursor-pointer"
                        >
                          Đóng
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="relative w-56">
                  <span className="material-symbols-outlined text-[15px] text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2">search</span>
                  <input
                    type="text"
                    value={slipSearch}
                    onChange={(e) => setSlipSearch(e.target.value)}
                    placeholder="Tìm số phiếu, dự án, vật tư..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs font-normal border border-slate-200 !rounded-none bg-white focus:outline-none focus:border-[#002060]"
                  />
                </div>
              </div>
            </div>
          }
          size="xl"
          icon="receipt_long"
        >
          <div className="p-0">
            {slipListTab === 'IMPORT' ? (() => {
              const importTxs = inventoryTransactions.filter((t) => {
                if (t.type !== 'IMPORT') return false;
                if (slipFilterProject && !(t.sourceOrProject || '').toLowerCase().includes(slipFilterProject.toLowerCase())) return false;
                if (slipFilterDateFrom && t.date && t.date < slipFilterDateFrom) return false;
                if (slipFilterDateTo && t.date && t.date > slipFilterDateTo) return false;
                if (!slipSearch.trim()) return true;
                const q = slipSearch.toLowerCase();
                return `${t.materialName || ''} ${t.sourceOrProject || ''} ${t.performedByName || ''}`.toLowerCase().includes(q);
              });
              if (importTxs.length === 0) {
                return <div className="py-10 text-center text-xs text-slate-500 italic">Chưa có phiếu nhập kho nào.</div>;
              }
              return (
                <div className="overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-2.5 w-10 text-center">STT</th>
                        <th className="py-2 px-2.5">Ngày nhập</th>
                        <th className="py-2 px-2.5">Vật tư / Thiết bị</th>
                        <th className="py-2 px-2.5 text-right">SL</th>
                        <th className="py-2 px-2.5">ĐVT</th>
                        <th className="py-2 px-2.5">Nguồn nhập</th>
                        <th className="py-2 px-2.5">Người lập</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {importTxs.map((t: any, idx: number) => (
                        <tr
                          key={t.id || idx}
                          onClick={() => {
                            const slipNo = `PNK-NB/${new Date(t.date || Date.now()).getFullYear()}/${String(idx + 1).padStart(3, '0')}`;
                            setViewingExportSlip({
                              slipNo,
                              exportDate: t.date || new Date().toISOString().split('T')[0],
                              receiverName: t.sourceOrProject || '',
                              receiverDept: 'Nhà cung cấp / Nguồn nhập',
                              projectCode: '',
                              projectName: t.sourceOrProject || 'Kho Tổng',
                              reason: t.notes || 'Nhập kho vật tư, hàng hóa',
                              location: 'Kho Tổng - Công ty TNHH Titsmart',
                              goodsItems: [{
                                id: t.id || `imp-${idx}`,
                                materialId: t.materialId,
                                code: t.materialCode || '',
                                name: t.materialName || '',
                                unit: t.unit || 'Cái',
                                quantity: Number(t.quantity) || 1,
                                serialNumber: '',
                                note: t.notes || '',
                              }],
                              equipmentItems: [],
                            });
                            setIsExportSlipListOpen(false);
                            setIsExportSlipOpen(true);
                          }}
                          className="hover:bg-blue-50/40 cursor-pointer"
                        >
                          <td className="py-2 px-2.5 text-center text-slate-500">{idx + 1}</td>
                          <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">{t.date ? new Date(t.date).toLocaleDateString('vi-VN') : '-'}</td>
                          <td className="py-2 px-2.5 font-semibold text-slate-800">{t.materialName || '-'}</td>
                          <td className="py-2 px-2.5 text-right font-bold text-emerald-700">+{t.quantity}</td>
                          <td className="py-2 px-2.5 text-slate-500">{t.unit || '-'}</td>
                          <td className="py-2 px-2.5 text-slate-700">{t.sourceOrProject || '-'}</td>
                          <td className="py-2 px-2.5 text-slate-600">{t.performedByName || t.performedBy || t.createdByName || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })() : (() => {
              let slips: any[] = [];
              try {
                const raw = localStorage.getItem('titsmart_export_slips');
                slips = raw ? JSON.parse(raw) : [];
              } catch {}
              if (projectId) {
                const curProj = projects.find((p) => p.id === projectId || p.code === projectId);
                slips = slips.filter((s) => s.projectCode === projectId || (curProj && s.projectCode === curProj.code));
              }
              if (slipFilterProject) {
                const fp = slipFilterProject.toLowerCase();
                slips = slips.filter((s) => `${s.projectName || ''} ${s.projectCode || ''}`.toLowerCase().includes(fp));
              }
              if (slipFilterDateFrom) {
                slips = slips.filter((s) => !s.exportDate || s.exportDate >= slipFilterDateFrom);
              }
              if (slipFilterDateTo) {
                slips = slips.filter((s) => !s.exportDate || s.exportDate <= slipFilterDateTo);
              }
              if (slipSearch.trim()) {
                const q = slipSearch.toLowerCase();
                slips = slips.filter((s) => `${s.slipNo || ''} ${s.projectName || ''} ${s.receiverName || ''}`.toLowerCase().includes(q));
              }
              if (slips.length === 0) {
                return <div className="py-10 text-center text-xs text-slate-500 italic">Chưa có phiếu xuất kho nào được lưu.</div>;
              }
              return (
                <div className="overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-2.5 w-10 text-center">STT</th>
                        <th className="py-2 px-2.5">Số phiếu</th>
                        <th className="py-2 px-2.5">Ngày xuất</th>
                        <th className="py-2 px-2.5">Dự án</th>
                        <th className="py-2 px-2.5">Người nhận</th>
                        <th className="py-2 px-2.5 text-center">Số mục</th>
                        <th className="py-2 px-2.5 text-center">Chữ ký</th>
                        <th className="py-2 px-2.5 w-14 text-center">Xóa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {slips.map((s, idx) => (
                        <tr
                          key={s.slipNo || idx}
                          onClick={() => {
                            setIsExportSlipListOpen(false);
                            setViewingExportSlip(s);
                            setIsExportSlipOpen(true);
                          }}
                          className={
                            highlightedSlipNo && s.slipNo === highlightedSlipNo
                              ? 'bg-amber-100/80 border-l-4 border-l-amber-500 hover:bg-amber-100 cursor-pointer transition-colors'
                              : 'hover:bg-blue-50/40 cursor-pointer'
                          }
                        >
                          <td className="py-2 px-2.5 text-center text-slate-500">{idx + 1}</td>
                          <td className="py-2 px-2.5 font-sans tabular-nums font-bold text-[#002060]">{s.slipNo}</td>
                          <td className="py-2 px-2.5 text-slate-600">{s.exportDate ? new Date(s.exportDate).toLocaleDateString('vi-VN') : '-'}</td>
                          <td className="py-2 px-2.5 text-slate-700 font-medium">{s.projectName || s.projectCode || 'Kho Tổng'}</td>
                          <td className="py-2 px-2.5 text-slate-700">{s.receiverName || '-'}</td>
                          <td className="py-2 px-2.5 text-center font-bold">{(s.goodsItems?.length || 0) + (s.equipmentItems?.length || 0)}</td>
                          <td className="py-2 px-2.5 text-center">
                            {s.receiverSignature && s.keeperSignature ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">Đã ký đủ</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">Chờ ký</span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSlip(s)}
                              title="Xóa phiếu & hoàn trả tồn kho"
                              className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[15px]">delete</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        </Modal>

        <Modal
          isOpen={!!confirmDeleteSlip}
          onClose={() => setConfirmDeleteSlip(null)}
          title="Xác nhận xóa phiếu xuất kho"
          size="sm"
        >
          {confirmDeleteSlip && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">
                Bạn có chắc chắn muốn xóa phiếu xuất kho{' '}
                <span className="font-sans tabular-nums font-bold text-[#002060]">{confirmDeleteSlip.slipNo}</span>?
                Số lượng vật tư đã xuất trong phiếu sẽ được hoàn trả lại tồn kho.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSlip(null)}
                  className="px-3.5 py-2 rounded-none text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const s = confirmDeleteSlip;
                    setConfirmDeleteSlip(null);
                    const companyId = (useRealtimeStore.getState() as any)?.currentUser?.companyId || (useRealtimeStore.getState() as any)?.currentCompanyId || '00000000-0000-0000-0000-000000000001';
                    for (const item of [...(s.goodsItems || []), ...(s.equipmentItems || [])]) {
                      if (item.materialId && Number(item.quantity) > 0) {
                        await useRealtimeStore.getState().addInventoryTransaction({
                          materialId: item.materialId,
                          materialCode: item.code,
                          materialName: item.name,
                          type: 'IMPORT',
                          quantity: Number(item.quantity),
                          unit: item.unit || 'Cái',
                          date: new Date().toISOString().split('T')[0],
                          companyId,
                          sourceOrProject: `Hoàn kho do xóa phiếu ${s.slipNo}`,
                          notes: `Hoàn trả tồn kho khi xóa phiếu xuất [${s.slipNo}]`,
                        } as any);
                      }
                    }
                    try {
                      const raw = localStorage.getItem('titsmart_export_slips');
                      const all = raw ? JSON.parse(raw) : [];
                      localStorage.setItem('titsmart_export_slips', JSON.stringify(all.filter((x: any) => x.slipNo !== s.slipNo)));
                    } catch {}
                    await refreshMaterials();
                    setIsExportSlipListOpen(false);
                    setTimeout(() => setIsExportSlipListOpen(true), 50);
                  }}
                  className="px-3.5 py-2 rounded-none text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 transition-colors cursor-pointer"
                >
                  Xác nhận xóa
                </button>
              </div>
            </div>
          )}
        </Modal>
        </>
      )}
      {isExportSlipOpen && (
        <ExportSlipModal
          isOpen={isExportSlipOpen}
          onClose={() => {
            const wasViewing = !!viewingExportSlip;
            setIsExportSlipOpen(false);
            setViewingExportSlip(null);
            if (wasViewing) setIsExportSlipListOpen(true);
          }}
          materials={materials}
          projects={projects}
          currentProjectCode={projectCodeFilter}
          initialSlip={viewingExportSlip}
          mode={viewingExportSlip?.slipNo?.startsWith('PNK-') ? 'IMPORT' : 'EXPORT'}
          onSubmitExport={async (payload) => {
            const store = useRealtimeStore.getState();
            const companyId = (store as any)?.currentUser?.companyId || (store as any)?.currentCompanyId || '00000000-0000-0000-0000-000000000001';
            const allItems = [
              ...(payload.goodsItems || []).map((it: any) => ({ ...it, _isEquipment: false })),
              ...(payload.equipmentItems || []).map((it: any) => ({ ...it, _isEquipment: true })),
            ];
            const requestedByMat: Record<string, { qty: number; mat: any }> = {};
            for (const item of allItems) {
              if (item.quantity > 0) {
                const matchedMat = (store.materials || []).find((m: any) =>
                  (item.materialId && m.id === item.materialId) ||
                  (item.code && m.code === item.code) ||
                  (item.name && m.name === item.name)
                );
                if (matchedMat) {
                  if (!requestedByMat[matchedMat.id]) {
                    requestedByMat[matchedMat.id] = { qty: 0, mat: matchedMat };
                  }
                  requestedByMat[matchedMat.id].qty += Number(item.quantity);
                }
              }
            }
            for (const entry of Object.values(requestedByMat)) {
              const avail = Number(entry.mat.currentStock ?? 0);
              if (avail <= 0 || entry.qty > avail) {
                throw new Error(`Không thể xuất kho! "${entry.mat.name}" chỉ còn tồn ${avail} ${entry.mat.unit || ''}, yêu cầu xuất ${entry.qty}.`);
              }
            }
            const matchedEng = (engineers || []).find((e: any) => {
              const nm = (e.name || e.fullName || '').trim().toLowerCase();
              const rec = (payload.receiverName || '').trim().toLowerCase();
              return nm && rec && (nm === rec || nm.includes(rec) || rec.includes(nm));
            });
            const slipItems: any[] = [];
            for (const item of allItems) {
              if (item.quantity > 0) {
                const matchedMat = !item.materialId
                  ? (store.materials || []).find((m: any) =>
                      (item.code && m.code === item.code) ||
                      (item.name && m.name === item.name)
                    )
                  : null;
                const targetMaterialId = item.materialId || matchedMat?.id || '';
                if (!targetMaterialId) continue;
                const baseNote = `[${payload.slipNo}] Người nhận: ${payload.receiverName} | S/N: ${item.serialNumber || '-'} | ${item.note || payload.reason}`;
                const assetSuffix = item._isEquipment
                  ? ` [ASSET_INFO:${JSON.stringify({ receiverId: matchedEng?.id || '', isAsset: true, custodyStatus: 'IN_USE', ownership: 'COMPANY_OWNED', returnDate: '', returnTxId: '' })}]`
                  : '';
                slipItems.push({
                  materialId: targetMaterialId,
                  materialCode: item.code || matchedMat?.code || '',
                  materialName: item.name || matchedMat?.name || '',
                  specs: item.serialNumber || item.specs || matchedMat?.specs || '',
                  type: 'EXPORT',
                  quantity: item.quantity,
                  unit: item.unit || matchedMat?.unit || 'Cái',
                  date: payload.exportDate,
                  companyId,
                  sourceOrProject: payload.projectName || payload.projectCode || '',
                  receiverId: item._isEquipment ? (matchedEng?.id || '') : undefined,
                  receiverName: payload.receiverName || '',
                  isAsset: item._isEquipment || undefined,
                  custodyStatus: item._isEquipment ? 'IN_USE' : undefined,
                  notes: `${baseNote}${assetSuffix}`,
                });
              }
            }
            if (slipItems.length > 0) {
              await api.materials.createExportSlip({
                slipNo: payload.slipNo,
                exportDate: payload.exportDate,
                receiverName: payload.receiverName || '',
                projectCode: payload.projectCode,
                projectName: payload.projectName,
                reason: payload.reason,
                items: slipItems,
              });
            }
            await refreshMaterials();
          }}
        />
      )}
      {historyMaterial && (
        <MaterialHistoryModal
          isOpen={!!historyMaterial}
          material={historyMaterial}
          onClose={() => setHistoryMaterial(null)}
          transactions={inventoryTransactions}
        />
      )}
            {!projectId && (
        <>
          <header className="sticky top-0 z-30 border-b border-slate-200 bg-white px-3 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 shrink-0">
              <MobileMenuTrigger />
              <span className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 shrink-0">
                Tổng kho
              </span>
              <span className="material-symbols-outlined text-slate-500 text-[13px] shrink-0 select-none">
                arrow_forward_ios
              </span>
              <h2 className="text-sm md:text-base font-bold text-slate-700 shrink-0">
                {String(activeTab).toUpperCase() === 'OVERVIEW'
                  ? 'Tổng quan'
                  : String(activeTab).toUpperCase() === 'STOCK'
                  ? 'Tồn kho'
                  : String(activeTab).toUpperCase() === 'TRANSACTIONS'
                  ? 'Nhập / Xuất kho'
                  : String(activeTab).toUpperCase() === 'IMPORT'
                  ? 'Nhập kho'
                  : String(activeTab).toUpperCase() === 'EXPORT'
                  ? 'Xuất kho'
                  : 'Cấp phát tài sản'}
              </h2>
            </div>
            {(String(activeTab).toLowerCase() === 'transactions' || (!!projectId && String(activeTab).toLowerCase() === 'overview')) && (
              <div className="ml-auto mr-2 inline-flex items-center gap-4">
                {([
                  { id: 'ALL', label: 'Tất cả' },
                  { id: 'MATERIAL', label: 'Vật tư' },
                  { id: 'CCDC', label: 'Công cụ dụng cụ' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTxKindFilter(opt.id)}
                    className={`py-1 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                      txKindFilter === opt.id
                        ? 'border-[#002060] text-[#002060]'
                        : 'border-transparent text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            <div
              id="materials-header-toolbar"
              className={`hidden md:flex items-center gap-2 ${
                String(activeTab).toLowerCase() === 'transactions' ? '' : 'ml-auto'
              } ${
                ['overview', 'stock'].includes(String(activeTab).toLowerCase()) ? 'mr-12' : ''
              }`}
            />
            {String(activeTab).toLowerCase() === 'assets' && (
              <div className="hidden md:block mr-14 shrink-0">
                <CustomSelect
                  value=""
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'create') {
                      const curUser = (useRealtimeStore.getState() as any)?.currentUser;
                      setAssetReqMaterialId('');
                      setAssetReqQty(1);
                      setAssetReqProject('');
                      setAssetReqReceiverId(curUser?.id || '');
                      setAssetReqCheckerId('');
                      setAssetReqApproverId('');
                      setAssetReqNote('');
                      setAssetReqSignature('');
                      setIsAssetReqOpen(true);
                    }
                    if (v === 'list') {
                      setIsAssetReqListOpen(true);
                    }
                    if (v === 'export_excel') {
                      void handleExportExcel();
                    }
                  }}
                  placeholder="Thao tác"
                  className="!bg-[#002060] !text-white !border-[#002060] font-bold text-xs !h-8 !px-3 !rounded-md"
                >
                  <option value="create" className="font-bold text-[#002060]">Yêu cầu cấp phát tài sản</option>
                  <option value="list" className="font-bold text-slate-800">Danh sách phiếu yêu cầu ({assetRequests.length})</option>
                  <option value="export_excel" className="font-bold text-emerald-700">Xuất Excel</option>
                </CustomSelect>
              </div>
            )}
            {(String(activeTab).toLowerCase() === 'transactions' || (!!projectId && String(activeTab).toLowerCase() === 'overview')) && (
              <div className="hidden md:block mr-14 shrink-0">
                <WarehouseActionDropdown
                  buttonLabel="Thao tác"
                  onImportClick={() => {
                    setTransactionType('IMPORT');
                    setIsTransactionModalOpen(true);
                  }}
                  onExportClick={() => setIsExportSlipOpen(true)}
                  onSlipListClick={() => setIsExportSlipListOpen(true)}
                onExportExcelClick={handleExportExcel}
                />
              </div>
            )}
            {String(activeTab).toLowerCase() === 'import' && (
              <button
                type="button"
                onClick={() => {
                  setTransactionType('IMPORT');
                  setIsTransactionModalOpen(true);
                }}
                className="hidden md:inline-flex mr-12 ui-btn-toolbar rounded-md bg-[#002060] hover:bg-blue-900 text-white font-bold cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">input</span>
                Nhập kho
              </button>
            )}
            {String(activeTab).toLowerCase() === 'export' && (
              <div className="hidden md:flex mr-12 items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsExportSlipListOpen(true)}
                  className="ui-btn-toolbar rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                  Danh sách phiếu xuất
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewingExportSlip(null);
                    setIsExportSlipOpen(true);
                  }}
                  className="ui-btn-toolbar rounded-md bg-[#002060] hover:bg-blue-900 text-white font-bold cursor-pointer"
                  title="Lập & In Phiếu Xuất Kho (PXK-NB)"
                >
                  <span className="material-symbols-outlined text-[16px]">output</span>
                  Xuất kho
                </button>
              </div>
            )}
          </header>

          {isOpsErp && (
            <div className="hidden md:flex ui-tab-bar px-4 border-[#D4D4D8] shrink-0">
              {([
                { key: 'OVERVIEW', label: 'Tổng quan', icon: 'analytics' },
                { key: 'STOCK', label: 'Tồn kho', icon: 'inventory_2' },
                { key: 'TRANSACTIONS', label: 'Nhập / Xuất kho', icon: 'swap_horiz' },
                { key: 'ASSETS', label: 'Cấp phát tài sản', icon: 'handyman' },
              ] as const)
                .filter((t) => isModuleEnabledFromConfig(navigationConfig, 'materials', t.key))
                .map((t) => {
                const isTabActive = String(activeTab).toUpperCase() === t.key;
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

          {/* Mobile Search & Action Toolbar (Only when not on Overview) */}
          {String(activeTab).toUpperCase() !== 'OVERVIEW' && (
            <section className="md:hidden border-b border-slate-200 bg-white px-3 py-2 flex items-center justify-between gap-2 relative z-20 shrink-0">
            <div className="flex items-center gap-2 justify-between w-full">
              <div className="relative flex-1 min-w-0">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">search</span>
                <input
                  type="text"
                  placeholder="Tìm vật tư, mã..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-md pl-8 pr-2 h-9 text-xs focus:outline-none focus:border-[#002060] focus:bg-white transition-all font-medium"
                />
              </div>

              {/* Filter Trigger Button (Mobile Only) */}
              <button
                type="button"
                onClick={() => setIsMaterialFilterSheetOpen(true)}
                className="h-9 px-3 rounded-md border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:opacity-90 transition-all shadow-2xs"
              >
                <span className="material-symbols-outlined text-sm">tune</span>
                <span>Lọc</span>
                {(filterProject || filterCategory || filterStockStatus !== 'ALL') && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#002060] shrink-0" />
                )}
              </button>

              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleImportExcel} 
                accept=".xlsx,.xls,.csv" 
                className="hidden" 
              />

              {/* Mobile Warehouse Action Dropdown (Icon Only, No text) */}
              <WarehouseActionDropdown
                buttonLabel=""
                buttonClassName="!h-9 !px-2.5 !bg-[#002060] !border-[#002060] !rounded-md"
                onImportClick={() => {
                  setTransactionType('IMPORT');
                  setIsTransactionModalOpen(true);
                }}
                onExportClick={() => setIsExportSlipOpen(true)}
                onSlipListClick={() => setIsExportSlipListOpen(true)}
                onExportExcelClick={handleExportExcel}
              />
            </div>
          </section>
          )}
        </>
      )}

      {portalNode && typeof window !== 'undefined' && window.innerWidth >= 768 ? createPortal(
        <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
          {(String(activeTab).toLowerCase() === 'transactions' || String(activeTab).toLowerCase() === 'overview') && (
            <div className="mr-2 inline-flex items-center gap-3">
              {([
                { id: 'ALL', label: 'Tất cả' },
                { id: 'MATERIAL', label: 'Vật tư' },
                { id: 'CCDC', label: 'Công cụ dụng cụ' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTxKindFilter(opt.id)}
                  className={`py-1 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    txKindFilter === opt.id
                      ? 'border-[#002060] text-[#002060]'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          <div id="materials-header-toolbar" className="hidden md:flex items-center gap-1.5" />
          <input 
            type="file" 
            ref={fileInputRef} 
            onChange={handleImportExcel} 
            accept=".xlsx,.xls,.csv" 
            className="hidden" 
          />

          {/* Desktop full buttons */}
          <div className="hidden md:block">
            <ImportExportDropdown
              onExportExcel={handleExportExcel}
              onExportCsv={handleExportExcel}
              onExportPdf={() => printCurrentView()}
              onExportWord={handleExportExcel}
            />
          </div>
          <div className="hidden md:block">
            {String(activeTab).toLowerCase() === 'import' ? (
              <button
                type="button"
                onClick={() => handleOpenTransaction('IMPORT')}
                className="ui-btn-toolbar rounded-md bg-[#002060] hover:bg-blue-900 text-white font-bold cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">input</span>
                Nhập kho
              </button>
            ) : String(activeTab).toLowerCase() === 'export' ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsExportSlipListOpen(true)}
                  className="ui-btn-toolbar rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                  Danh sách phiếu xuất
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewingExportSlip(null);
                    setIsExportSlipOpen(true);
                  }}
                  className="ui-btn-toolbar rounded-md bg-[#002060] hover:bg-blue-900 text-white font-bold cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">output</span>
                  Xuất kho
                </button>
              </div>
            ) : (
              <WarehouseActionDropdown
                onImportClick={() => handleOpenTransaction('IMPORT')}
                onExportClick={() => {
                  setViewingExportSlip(null);
                  setIsExportSlipOpen(true);
                }}
                onSlipListClick={() => setIsExportSlipListOpen(true)}
                onExportExcelClick={handleExportExcel}
              />
            )}
          </div>
        </div>
      , portalNode) : null}

      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        <section className="bg-white flex flex-col flex-1 min-w-0 min-h-0">

        {/* TABS & FILTERS (Desktop Only) */}
        <div ref={stickyHeaderRef} className="hidden md:flex flex-col border-b border-slate-200 bg-white z-20">
          {/* MOBILE ACTION & SEARCH BAR (Chỉ hiển thị khi đang ở trong tab Kho của Dự án, vì trang Tổng kho độc lập đã có ở Header trên cùng) */}
          {projectId && (
            <div className="md:hidden flex items-center gap-1.5 p-2 border-t border-slate-100 bg-white">
              <div className="relative flex-1 min-w-0">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-sm">search</span>
                <input
                  type="text"
                  placeholder="Tìm vật tư..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-100 border border-transparent rounded-md pl-8 pr-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 focus:border-slate-300 focus:bg-white transition-all h-8"
                />
              </div>

              {/* Mobile Warehouse Action Dropdown */}
              <div className="shrink-0">
                <WarehouseActionDropdown
                  onImportClick={() => handleOpenTransaction('IMPORT')}
                  onExportClick={() => handleOpenTransaction('EXPORT')}
                  onSlipListClick={() => setIsExportSlipListOpen(true)}
                onExportExcelClick={handleExportExcel}
                  buttonLabel=""
                  buttonClassName="!h-8 !px-2"
                />
              </div>

              {/* Xuất file dropdown */}
              <div className="shrink-0">
                <ImportExportDropdown
                  onExportExcel={handleExportExcel}
                  onExportCsv={handleExportExcel}
                  onExportPdf={() => printCurrentView()}
                  onExportWord={handleExportExcel}
                  buttonLabel=""
                  buttonClassName="!h-8 !px-2"
                />
              </div>
            </div>
          )}
          
          {/* Lọc chi tiết & Tìm kiếm & Thao tác trên cùng 1 hàng */}
          {activeTab !== 'OVERVIEW' && (() => {
            const headerSlot = (materialsHeaderSlot && document.body.contains(materialsHeaderSlot))
              ? materialsHeaderSlot
              : (typeof document !== 'undefined' ? document.getElementById('materials-header-toolbar') : null);
            const barEl = (
              <div className={headerSlot ? 'hidden md:flex items-center gap-2 relative z-30' : 'hidden md:flex min-h-[42px] px-3 md:px-4 bg-white border-b border-slate-200 items-center gap-2.5 justify-between relative z-30'}>
            <div className="relative flex items-center gap-2 min-w-0">
              {(() => {
                const activeCount = [
                  !projectId ? filterProject : '',
                  filterCategory,
                  filterName,
                  filterUnit,
                  filterReceiver,
                  filterDateFrom,
                  filterDateTo,
                ].filter(Boolean).length;
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowFilterPopover((prev) => !prev)}
                      className={`ui-btn-toolbar rounded-md font-bold cursor-pointer transition-colors ${
                        activeCount > 0 || showFilterPopover
                          ? 'bg-blue-50 text-[#002060]'
                          : 'bg-transparent text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px]">tune</span>
                      Lọc
                      {activeCount > 0 && (
                        <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-[#002060] text-white text-[11px] font-bold">
                          {activeCount}
                        </span>
                      )}
                    </button>

                    {showFilterPopover && (
                      <div className="fixed inset-0 z-40" onClick={() => setShowFilterPopover(false)} />
                    )}

                    {showFilterPopover && (
                      <div className="absolute left-0 top-full mt-1.5 w-[320px] bg-white border border-slate-200 rounded-none shadow-xl p-3.5 z-50 space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                          <span className="text-xs font-extrabold text-slate-800">Bộ lọc chi tiết</span>
                          {activeCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!projectId) setFilterProject('');
                                setFilterCategory('');
                                setFilterName('');
                                setFilterUnit('');
                                setFilterCreator('');
                                setTxTypeFilter('');
                                setFilterDateFrom('');
                                setFilterDateTo('');
                              }}
                              className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                            >
                              Xóa bộ lọc
                            </button>
                          )}
                        </div>

                        {!projectId && (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Dự án</label>
                            <CustomSelect
                              variant="toolbar"
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                              value={filterProject}
                              onChange={(e) => setFilterProject(e.target.value)}
                            >
                              <option value="">Tất cả dự án</option>
                              {uniqueProjects.map((p) => (
                                <option key={p.code} value={p.code}>{p.name}</option>
                              ))}
                            </CustomSelect>
                          </div>
                        )}

                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Danh mục</label>
                          <CustomSelect
                            variant="toolbar"
                            className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            value={filterCategory}
                            onChange={(e) => setFilterCategory(e.target.value)}
                          >
                            <option value="">Tất cả danh mục</option>
                            {uniqueCategories.map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </CustomSelect>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Tên vật tư</label>
                          <CustomSelect
                            variant="toolbar"
                            className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            value={filterName}
                            onChange={(e) => setFilterName(e.target.value)}
                          >
                            <option value="">Tất cả vật tư</option>
                            {uniqueNames.map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </CustomSelect>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Người lập</label>
                          <CustomSelect
                            variant="toolbar"
                            value={filterCreator}
                            onChange={(e) => setFilterCreator(e.target.value)}
                            searchable
                            className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                          >
                            <option value="">Tất cả người lập</option>
                            {Array.from(new Set(inventoryTransactions.map(t => t.performedByName || t.performedBy || t.createdByName || t.creatorName).filter(Boolean))).map((c: any) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </CustomSelect>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Loại giao dịch</label>
                          <CustomSelect
                            variant="toolbar"
                            value={txTypeFilter}
                            onChange={(e) => setTxTypeFilter(e.target.value)}
                            className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                          >
                            <option value="">Tất cả loại</option>
                            <option value="IMPORT">Nhập kho</option>
                            <option value="EXPORT_MAT">Xuất vật tư (Tiêu hao)</option>
                            <option value="EXPORT_CCDC">Xuất công cụ dụng cụ (Thu hồi)</option>
                          </CustomSelect>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Đơn vị tính (ĐVT)</label>
                          <CustomSelect
                            variant="toolbar"
                            className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            value={filterUnit}
                            onChange={(e) => setFilterUnit(e.target.value)}
                          >
                            <option value="">Tất cả ĐVT</option>
                            {uniqueUnits.map((u) => (
                              <option key={u} value={u}>{u}</option>
                            ))}
                          </CustomSelect>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Người nhận / NCC</label>
                          <CustomSelect
                            variant="toolbar"
                            className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            value={filterReceiver}
                            onChange={(e) => setFilterReceiver(e.target.value)}
                          >
                            <option value="">Tất cả</option>
                            {Array.from(new Set(inventoryTransactions.map((tx: any) => tx.receiverName || tx.supplierName || tx.performedBy).filter(Boolean))).map((r: any) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </CustomSelect>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Khoảng ngày</label>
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
                    )}
                  </>
                );
              })()}
            </div>

            {/* Ô tìm kiếm vật tư nằm góc phải */}
            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <div className="relative w-48 lg:w-56">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">search</span>
                <input
                  type="text"
                  placeholder="Tìm vật tư..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-100 border border-transparent rounded-md pl-8 pr-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 focus:border-slate-300 focus:bg-white transition-all h-8"
                />
              </div>
            </div>
          </div>
            );
            return headerSlot ? createPortal(barEl, headerSlot) : barEl;
          })()}
        </div>

      {activeTab === 'OVERVIEW' ? (
        <MaterialOverviewTab
          materials={materials}
          transactions={inventoryTransactions}
          projects={projects}
          externalSearchQuery={searchQuery}
          externalScope={filterProject && filterProject !== 'all' ? filterProject : 'ALL'}
          externalCategory={filterCategory && filterCategory !== 'all' ? filterCategory : 'ALL'}
          onSelectTab={(tab, stockFilter) => {
            if (stockFilter) setFilterStockStatus(stockFilter);
            setActiveTab(tab);
            setSearchParams((prev) => {
              const next = new URLSearchParams(prev);
              next.set('tab', tab.toLowerCase());
              return next;
            });
          }}
          onOpenDetail={(mat) => setHistoryMaterial(mat)}
        />
      ) : (
        <>
          {/* MOBILE INVENTORY CARDS VIEW (Flush Zero-Margin Redesign) */}
          <div className="md:hidden flex-1 overflow-y-auto bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))] custom-scrollbar">
            {activeTab === 'STOCK' ? (
              filteredMaterials.length === 0 ? (
                <div className="py-12 px-4 text-center text-slate-500 bg-white">
                  <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
                    inventory_2
                  </span>
                  <span className="text-xs font-medium">Không tìm thấy vật tư nào trong kho.</span>
                </div>
              ) : (
                filteredMaterials.map((mat) => {
                  const stock = mat.quantityInStock || 0;
                  const imported = mat.totalImport || 0;
                  const exported = mat.totalExport || 0;

                  return (
                    <div
                      key={mat.id}
                      onClick={() => setHistoryMaterial(mat)}
                      className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
                    >
                      {/* Row 1: Icon & Name (Full Width) */}
                      <div className="flex items-start gap-2 min-w-0 w-full">
                        <span className="material-symbols-outlined text-[18px] text-[#002060] shrink-0 mt-0.5">inventory_2</span>
                        <h4 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2 w-full flex-1 min-w-0" title={mat.name}>
                          {mat.name}
                        </h4>
                      </div>

                      {/* Row 2: Metadata (Mã, Stock, Unit, Import, Export) */}
                      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] tabular-nums text-slate-600">
                        <span>Mã: <b className="font-sans tabular-nums text-[#002060]">{mat.code}</b></span>
                        <span>•</span>
                        <span>Tồn kho: <b className="text-emerald-700 font-bold">{stock.toLocaleString('vi-VN')} {mat.unit || 'cái'}</b></span>
                        <span>•</span>
                        <span>Nhập: <b className="text-blue-700">{imported.toLocaleString('vi-VN')}</b></span>
                        <span>•</span>
                        <span>Xuất: <b className="text-amber-700">{exported.toLocaleString('vi-VN')}</b></span>
                      </div>

                      {/* Row 3: Action Buttons (Nhập kho, Xuất kho, Sửa & Xóa) */}
                      <div className="flex flex-wrap items-center gap-2 mt-2.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => handleOpenTransactionForMaterial(mat, 'IMPORT')}
                          className="h-8 px-3 rounded-md bg-blue-50 border border-blue-200 text-[#002060] text-xs font-bold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">login</span>
                          <span>Nhập kho</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenTransactionForMaterial(mat, 'EXPORT')}
                          className="h-8 px-3 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">logout</span>
                          <span>Xuất kho</span>
                        </button>
                        {canManageInventory && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditMaterial(mat)}
                              className="h-8 px-2.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer"
                              title="Chỉnh sửa vật tư"
                            >
                              <span className="material-symbols-outlined text-sm">edit</span>
                              <span>Sửa</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmConfig({
                                  isOpen: true,
                                  title: 'Xóa vật tư',
                                  message: `Bạn có chắc chắn muốn xóa vật tư "${mat.name}" (${mat.code})? Tất cả dữ liệu liên quan sẽ bị xóa!`,
                                  icon: 'danger',
                                  isDestructive: true,
                                  confirmText: 'Xóa ngay',
                                  onConfirm: async () => {
                                    try {
                                      await deleteMaterial(mat.id);
                                      triggerToast(`Đã xóa vật tư "${mat.name}"`, 'success');
                                    } catch (error: any) {
                                      triggerToast(error.message || 'Lỗi khi xóa vật tư!', 'warning');
                                    }
                                  },
                                });
                              }}
                              className="h-8 px-2.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer"
                              title="Xóa vật tư"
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
              )
            ) : (
              /* TAB NHẬP / XUẤT / CẤP PHÁT TÀI SẢN TRANSACTIONS */
              filteredTransactions.length === 0 ? (
                <div className="py-12 px-4 text-center text-slate-500 bg-white">
                  <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
                    {activeTab === 'ASSETS' ? 'devices' : 'history'}
                  </span>
                  <span className="text-xs font-medium">
                    {activeTab === 'ASSETS' ? 'Chưa có tài sản/thiết bị nào được cấp phát.' : 'Chưa có giao dịch phiếu kho nào.'}
                  </span>
                </div>
              ) : activeTab === 'ASSETS' ? (
                filteredTransactions.map((tx) => {
                  const isReturned = tx.custodyStatus === 'RETURNED';
                  const cleanNote = (tx.notes || '').replace(/\[ASSET_INFO:[\s\S]*?\]/g, '').replace(/\[STATUS:[\s\S]*?\]/g, '').trim();
                  let resolvedReceiver = tx.receiverName;
                  if (!resolvedReceiver && tx.notes) {
                    const m = tx.notes.match(/\[ASSET_INFO:(\{[\s\S]*?\})\]/);
                    if (m) {
                      try {
                        const info = JSON.parse(m[1]);
                        if (info.receiverId) {
                          const eng = (engineers || []).find((e: any) => e.id === info.receiverId);
                          if (eng) resolvedReceiver = eng.name || eng.fullName;
                        }
                      } catch {}
                    }
                  }

                  return (
                    <div
                      key={tx.id}
                      className={`w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative ${isReturned ? 'bg-slate-50/70 opacity-80' : ''}`}
                    >
                      {/* Row 1: Code + Title + Status Badge */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-1.5 min-w-0 flex-1">
                          <span className="material-symbols-outlined text-base text-indigo-700 shrink-0 mt-0.5">devices</span>
                          <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                              {tx.materialName || tx.materialCode}
                            </h4>
                            {tx.materialCode && (
                              <div className="text-[11px] font-sans tabular-nums text-indigo-700 font-bold mt-0.5">
                                Mã TB: {cleanCodeString(tx.materialCode, tx.materialName)}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                          isReturned ? 'text-emerald-700' : 'text-amber-700'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${isReturned ? 'bg-emerald-600' : 'bg-amber-500'}`} />
                          {isReturned ? 'Đã trả kho' : 'Đang nắm giữ'}
                        </span>
                      </div>

                      {/* Row 2: Metadata (Person, Location/Project, Quantity, Date) */}
                      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800 shrink-0">
                          <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">person</span>
                          <span>{resolvedReceiver || 'Chưa chỉ định'}</span>
                        </span>

                        <span className="inline-flex items-center gap-1 min-w-0">
                          <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">location_on</span>
                          <span className="truncate max-w-[150px]">{tx.sourceOrProject || 'Tại công trình'}</span>
                        </span>

                        <span className="inline-flex items-center gap-1 shrink-0 font-sans tabular-nums font-bold text-indigo-700">
                          <span>SL: {tx.quantity?.toLocaleString('vi-VN')} {tx.unit}</span>
                        </span>

                        <span className="inline-flex items-center gap-1 shrink-0 text-slate-500">
                          <span className="material-symbols-outlined text-[13px] text-slate-500">calendar_today</span>
                          <span>{tx.date ? new Date(tx.date).toLocaleDateString("vi-VN") : "—"}</span>
                        </span>
                      </div>

                      {cleanNote && (
                        <div className="text-[11px] text-slate-500 italic mt-1 truncate">
                          Ghi chú: {cleanNote}
                        </div>
                      )}

                      {/* Row 3: Action Buttons */}
                      <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                        {!isReturned ? (
                          <button
                            type="button"
                            onClick={() => handleOpenAssetAction(tx)}
                            className="h-8 px-3 rounded-md bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                          >
                            <span className="material-symbols-outlined text-sm">swap_horiz</span>
                            <span>Hoàn trả / Chuyển giao</span>
                          </button>
                        ) : (
                          <span className="text-slate-500 text-[11px] italic">Đã xong</span>
                        )}

                        {canManageInventory && (
                          <button
                            type="button"
                            onClick={() => handleDeleteTransactionAndRevertStock(tx)}
                            className="h-8 px-2.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer ml-auto"
                            title="Xóa phiếu & hoàn trả tồn kho"
                          >
                            <span className="material-symbols-outlined text-sm">delete</span>
                            <span>Xóa</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                filteredTransactions.map((tx) => {
                  const cleanNote = (tx.notes || '').replace(/\[ASSET_INFO:[\s\S]*?\]/g, '').replace(/\[STATUS:[\s\S]*?\]/g, '').trim();

                  return (
                    <div
                      key={tx.id}
                      className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <span className={`material-symbols-outlined text-base mt-0.5 shrink-0 ${tx.type === 'IMPORT' ? 'text-blue-600' : 'text-amber-600'}`}>
                            {tx.type === 'IMPORT' ? 'login' : 'logout'}
                          </span>
                          <h4 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                            {tx.materialName || tx.materialCode}
                          </h4>
                        </div>
                        <span className={`px-1.5 py-0.5 rounded-sm text-[11px] font-bold border shrink-0 ${
                          tx.type === 'IMPORT' ? 'bg-blue-50 text-[#002060] border-blue-200' : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                          {tx.type === 'IMPORT' ? 'Phiếu Nhập' : 'Phiếu Xuất'}
                        </span>
                      </div>

                      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-600">
                        <span>SL: <b className="text-slate-900 font-extrabold tabular-nums">{tx.quantity?.toLocaleString('vi-VN')} {tx.unit}</b></span>
                        <span className="inline-flex items-center gap-1">
                          <span className="material-symbols-outlined text-[13px] text-slate-500">person</span>
                          <span>{tx.performedByName ? String(tx.performedByName).split('|')[0] : 'Kỹ sư'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="material-symbols-outlined text-[13px] text-slate-500">calendar_today</span>
                          <span>{tx.createdAt ? tx.createdAt.substring(0, 10).split('-').reverse().join('/') : '—'}</span>
                        </span>
                      </div>

                      {cleanNote && (
                        <div className="text-[11px] text-slate-500 italic mt-1 truncate">
                          Ghi chú: {cleanNote}
                        </div>
                      )}

                      {canManageInventory && (
                        <div className="flex items-center justify-end gap-1.5 mt-2 pt-1.5 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => openEditTransactionModal(tx)}
                            className="h-7 px-2.5 rounded bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="Sửa phiếu"
                          >
                            <span className="material-symbols-outlined text-[13px]">edit</span>
                            <span>Sửa</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTransactionAndRevertStock(tx)}
                            className="h-7 px-2.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="Xóa phiếu & hoàn trả tồn kho"
                          >
                            <span className="material-symbols-outlined text-[13px]">delete</span>
                            <span>Xóa & hoàn tồn</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )
            )}
          </div>

          {/* DESKTOP VIEW */}
          <div className="hidden md:flex flex-col flex-1 min-h-0 overflow-hidden">
            {activeTab === 'STOCK' && (
          <>
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 shrink-0">
              <div className="flex items-center gap-2">
                <span>Tìm thấy <b className="text-slate-900">{filteredMaterials.length}</b> mặt hàng</span>
              </div>
              <div className="flex items-center gap-3 font-medium">
                <div>Tổng giá trị tồn kho: <b className="text-emerald-700 font-sans tabular-nums font-bold">{filteredMaterials.reduce((sum, m) => sum + (m.currentStock ?? m.initialStock ?? 0) * (m.unitPrice || 0), 0).toLocaleString('vi-VN')} đ</b></div>
              </div>
            </div>
            <PullToRefresh onRefresh={async () => { await refreshMaterials(); }} className="overflow-auto table-scrollbar custom-scrollbar flex-1 pb-16 md:pb-0">
              {(appViewMode === 'grid' || appViewMode === 'compact_grid') ? (
                <div className={`p-3 grid gap-3 ${appViewMode === 'compact_grid' ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
                  {filteredMaterials.map((m: any) => (
                    <div key={m.id} className="p-3 rounded-none border border-slate-200 bg-white">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[11px] font-bold text-slate-500 font-sans tabular-nums">{m.code || '—'}</span>
                        <span className="text-[11px] font-bold text-primary">Tồn: {m.quantityInStock ?? 0} {m.unit || ''}</span>
                      </div>
                      <div className="text-xs font-bold text-slate-800 line-clamp-2 mb-2">{m.name}</div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>Nhập: {m.totalImport ?? 0}</span>
                        <span>Xuất: {m.totalExport ?? 0}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
              <table className="w-full text-left border-collapse table-fixed min-w-[1100px]">
                <colgroup>
                  {!projectId && <col style={{ width: colWidths.col_project }} />}
                  <col style={{ width: colWidths.col_category }} />
                  <col style={{ width: colWidths.col_date }} />
                  <col style={{ width: colWidths.col_name }} />
                  <col style={{ width: colWidths.col_code }} />
                  <col style={{ width: colWidths.col_specs }} />
                  <col style={{ width: colWidths.col_unit }} />
                  <col style={{ width: colWidths.col_initial }} />
                  <col style={{ width: colWidths.col_import }} />
                  <col style={{ width: colWidths.col_export }} />
                  <col style={{ width: colWidths.col_stock }} />
                  <col style={{ width: colWidths.col_unit_price }} />
                  <col style={{ width: colWidths.col_stock_value }} />
                  <col style={{ width: colWidths.col_notes }} />
                  <col style={{ width: colWidths.col_actions }} />
                </colgroup>
                 <thead 
                   style={{ top: 0 }}
                   className="bg-slate-50 border-b border-slate-200 text-[11px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider sticky z-10 shadow-[0_4px_6px_-1px_rgba(0,0,0,0.05)] before:absolute before:inset-0 before:border-b before:border-slate-200 select-none"
                 >
                 <tr>
                   {!projectId && (
                     <th className="p-1.5 md:p-2 bg-slate-50 relative group/th">
                       <span>Dự Án</span>
                       <ColumnResizeHandle colKey="col_project" onResizeStart={startColResize} />
                     </th>
                   )}
                   <th className="p-1.5 md:p-2 bg-slate-50 relative group/th">
                     <span>Danh mục</span>
                     <ColumnResizeHandle colKey="col_category" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 text-center bg-slate-50 relative group/th">
                     <span>Ngày</span>
                     <ColumnResizeHandle colKey="col_date" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 bg-slate-50 relative group/th">
                     <span>Tên Vật Tư</span>
                     <ColumnResizeHandle colKey="col_name" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 bg-slate-50 relative group/th">
                     <span>Mã Vật Tư</span>
                     <ColumnResizeHandle colKey="col_code" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 bg-slate-50 relative group/th">
                     <span>Thông Số Kỹ Thuật</span>
                     <ColumnResizeHandle colKey="col_specs" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 text-center bg-slate-50 relative group/th">
                     <span>ĐVT</span>
                     <ColumnResizeHandle colKey="col_unit" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 text-right bg-slate-50 relative group/th">
                     <span>Tồn Đầu</span>
                     <ColumnResizeHandle colKey="col_initial" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 text-right bg-slate-50 relative group/th">
                     <span>Nhập</span>
                     <ColumnResizeHandle colKey="col_import" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 text-right bg-slate-50 relative group/th">
                     <span>Xuất</span>
                     <ColumnResizeHandle colKey="col_export" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 text-right bg-slate-50 relative group/th">
                     <span>Tồn Kho</span>
                     <ColumnResizeHandle colKey="col_stock" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 text-right bg-slate-50 relative group/th">
                     <span>Đơn Giá (đ)</span>
                     <ColumnResizeHandle colKey="col_unit_price" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 text-right bg-slate-50 relative group/th">
                     <span>Giá Trị Tồn (đ)</span>
                     <ColumnResizeHandle colKey="col_stock_value" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 bg-slate-50 relative group/th">
                     <span>Ghi Chú</span>
                     <ColumnResizeHandle colKey="col_notes" onResizeStart={startColResize} />
                   </th>
                   <th className="p-1.5 md:p-2 text-center bg-slate-50 w-[56px]">Thao tác</th>
                 </tr>
               </thead>
               <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                  {filteredMaterials.map((material, index) => {
                    const purchase = normalizePurchaseStatus(material.status);
                    const currentStock = (material.initialStock || 0) + (material.totalImport || 0) - (material.totalExport || 0);
                    const unitPrice = material.unitPrice || 0;
                    const stockValue = currentStock * unitPrice;
                    return (
                      <tr key={material.id} onClick={() => openEditMaterial(material)} className="hover:bg-blue-50/50 transition-colors align-top cursor-pointer">
                        {!projectId && (() => {
                          const projName = (material.projectCode && material.projectCode !== 'COMPANY'
                            ? projects.find(p => p.code === material.projectCode)?.name
                            : undefined) || material.projectName || 'Kho Tổng';
                          return (
                            <td className="py-1.5 px-2">
                              <span className="px-1.5 py-0.5 rounded font-bold text-[11px] bg-slate-100 text-slate-600 inline-block" title={projName}>
                                {projName}
                              </span>
                            </td>
                          );
                        })()}
                        <td className="py-1.5 px-2 text-slate-600 text-xs">{material.category || 'Vật tư chung'}</td>
                        <td className="py-1.5 px-2 text-center text-slate-600 text-xs font-medium whitespace-nowrap">
                          {material.lastTransactionDate || material.updatedAt || material.createdAt 
                            ? new Date(material.lastTransactionDate || material.updatedAt || material.createdAt || '').toLocaleDateString('vi-VN') 
                            : '-'}
                        </td>
                        <td className="py-1.5 px-2.5">
                          <div className="font-bold text-slate-900 leading-tight">{material.name}</div>
                        </td>
                        <td className="py-1.5 px-2 font-sans tabular-nums text-slate-500 text-xs">{cleanCodeString(material.code, material.name)}</td>
                        <td className="py-1.5 px-2 text-slate-600 text-xs">
                          {material.specs || '-'}
                        </td>
                        <td className="py-1.5 px-1.5 text-center text-slate-600">{material.unit}</td>
                        <td className="py-1.5 px-2 text-right text-slate-500">{material.initialStock || 0}</td>
                        <td className="py-1.5 px-2 text-right text-emerald-600 font-bold">+{material.totalImport || 0}</td>
                        <td className="py-1.5 px-2 text-right text-amber-600 font-bold">-{material.totalExport || 0}</td>
                        <td className="py-1.5 px-2 text-right font-bold text-primary text-sm">{currentStock.toLocaleString('vi-VN')}</td>
                        <td className="py-1.5 px-2 text-right font-sans tabular-nums font-medium text-slate-700">{unitPrice > 0 ? unitPrice.toLocaleString('vi-VN') : '-'}</td>
                        <td className="py-1.5 px-2 text-right font-sans tabular-nums font-bold text-emerald-700">{stockValue > 0 ? stockValue.toLocaleString('vi-VN') : '0'}</td>
                        <td className="py-1.5 px-2 text-slate-600 text-xs max-w-xs truncate" title={material.notes || ''}>{material.notes || '-'}</td>
                        <td className="py-1.5 px-1.5 text-center w-[48px]" onClick={(event) => event.stopPropagation()}>
                          <RowActionMenu
                            items={[
                              {
                                key: 'history',
                                label: 'Xem lịch sử nhập/xuất',
                                icon: 'history',
                                onClick: () => setHistoryMaterial(material),
                              },
                              {
                                key: 'edit',
                                label: 'Chỉnh sửa',
                                icon: 'edit',
                                onClick: () => openEditMaterial(material),
                              },
                              {
                                key: 'transfer',
                                label: 'Chuyển kho',
                                icon: 'swap_horiz',
                                onClick: () => {
                                  setTransferMaterial(material);
                                  setTransferTargetProject('');
                                  setTransferQuantity(1);
                                  setIsTransferModalOpen(true);
                                },
                              },
                              {
                                key: 'delete',
                                label: 'Xóa vật tư',
                                icon: 'delete',
                                danger: true,
                                onClick: () => {
                                  setConfirmConfig({
                                    isOpen: true,
                                    title: 'Xóa vật tư',
                                    message: `Bạn có chắc chắn muốn xóa vật tư "${material.name}" (${material.code})? Tất cả dữ liệu liên quan sẽ bị xóa!`,
                                    icon: 'danger',
                                    isDestructive: true,
                                    confirmText: 'Xóa ngay',
                                    onConfirm: async () => {
                                      try {
                                        await deleteMaterial(material.id);
                                        triggerToast(`Đã xóa vật tư "${material.name}"`, 'success');
                                      } catch (error: any) {
                                        triggerToast(error.message || 'Lỗi khi xóa vật tư!', 'warning');
                                      }
                                    },
                                  });
                                },
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {filteredMaterials.length === 0 && <tr><td colSpan={13} className="p-8 text-center text-slate-500">Không có vật tư nào.</td></tr>}
                </tbody>
              </table>
              )}
            </PullToRefresh>
          </>
        )}

        {activeTab === 'TRANSACTIONS' && (() => {
          const allTxs = [...(inventoryTransactions || [])]
            .filter((tx: any) => {
              if (projectCodeFilter) {
                const mat = (materials || []).find((m: any) => m.id === tx.materialId || m.code === tx.materialCode);
                if (!matchesProjectCode(projectCodeFilter, mat, tx)) return false;
              }
              if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase();
                const hit = String(tx.materialName || '').toLowerCase().includes(q) ||
                  String(tx.materialCode || '').toLowerCase().includes(q) ||
                  String(tx.notes || '').toLowerCase().includes(q) ||
                  String(tx.receiverName || '').toLowerCase().includes(q);
                if (!hit) return false;
              }
              if (filterDateFrom || filterDateTo) {
                const txDate = String(tx.date || tx.createdAt || '').slice(0, 10);
                if (filterDateFrom && txDate < filterDateFrom) return false;
                if (filterDateTo && txDate > filterDateTo) return false;
              }
              return true;
            })
            .sort((a: any, b: any) => String(a.date || a.createdAt || '').localeCompare(String(b.date || b.createdAt || '')));

          const runningMap: Record<string, number> = {};
          const withBalance = allTxs.map((tx: any) => {
            const key = tx.materialId || tx.materialCode || tx.materialName || 'unknown';
            const prev = runningMap[key] || 0;
            const qty = Number(tx.quantity || 0);
            const next = tx.type === 'IMPORT' ? prev + qty : prev - qty;
            runningMap[key] = next;
            return { ...tx, _balanceAfter: next };
          }).reverse();

          return (
            <PullToRefresh onRefresh={async () => { await refreshMaterials(); }} className="w-full overflow-auto table-scrollbar custom-scrollbar flex-1 pb-16 md:pb-0">
              <table className="w-full text-left border-collapse min-w-[1000px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase sticky top-0 z-10">
                  <tr>
                    <th className="p-2.5 whitespace-nowrap">Người lập</th>
                    <th className="p-2.5 whitespace-nowrap">Ngày GD</th>
                    <th className="p-2.5 whitespace-nowrap">Loại</th>
                    <th className="p-2.5 whitespace-nowrap">Mã vật tư</th>
                    <th className="p-2.5 whitespace-nowrap">Tên vật tư</th>
                    <th className="p-2.5 whitespace-nowrap">Số seri / Thông số</th>
                    <th className="p-2.5 whitespace-nowrap">ĐVT</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Số lượng</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Còn lại</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Đơn giá (đ)</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Thành tiền (đ)</th>
                    <th className="p-2.5 whitespace-nowrap">Dự án</th>
                    <th className="p-2.5 whitespace-nowrap">Người nhận</th>
                    <th className="p-2.5 whitespace-nowrap">Ghi chú</th>
                    {canManageInventory && (
                      <th className="p-2 text-center w-[56px] whitespace-nowrap">Thao tác</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {withBalance.length === 0 ? (
                    <tr>
                      <td colSpan={canManageInventory ? 15 : 14} className="p-8 text-center text-slate-500">
                        Chưa có giao dịch nhập/xuất kho nào.
                      </td>
                    </tr>
                  ) : (
                    withBalance.filter((tx: any) => {
                      if (txKindFilter === 'ALL') return true;
                      const isCcdc = tx.isAsset || tx.custodyStatus === 'IN_USE' || tx.custodyStatus === 'RETURNED' || (tx.notes || '').includes('[ASSET_INFO:') || (tx.notes || '').includes('[CCDC]');
                      if (txKindFilter === 'CCDC') return tx.type === 'IMPORT' && isCcdc;
                      return !isCcdc;
                    }).map((tx: any, idx: number) => {
                      const isImp = tx.type === 'IMPORT';
                      const isAssetTx = !isImp && (tx.isAsset || tx.custodyStatus === 'IN_USE' || tx.custodyStatus === 'RETURNED' || (tx.notes || '').includes('[ASSET_INFO:'));
                      const cleanTxNote = (tx.notes || '').replace(/\[ASSET_INFO:[\s\S]*?\]/g, '').trim();
                      return (
                        <tr key={tx.id || idx} className="hover:bg-slate-50">
                          <td className="p-2.5 text-slate-600 whitespace-nowrap">{tx.performedByName || tx.performedBy || tx.createdByName || tx.creatorName || '-'}</td>
                          <td className="p-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                            {tx.date ? (Number.isNaN(new Date(tx.date).getTime()) ? tx.date : new Date(tx.date).toLocaleDateString('vi-VN')) : '-'}
                          </td>
                          <td className="p-2.5 whitespace-nowrap">
                            {isImp ? (
                              <span className="text-xs font-bold text-emerald-700">
                                Nhập kho
                              </span>
                            ) : isAssetTx ? (
                              <span className="text-xs font-bold text-indigo-700">
                                Xuất công cụ dụng cụ (Thu hồi)
                              </span>
                            ) : (
                              <span className="text-xs font-bold text-amber-700">
                                Xuất vật tư (Tiêu hao)
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 font-sans tabular-nums text-[11px] text-slate-500 whitespace-nowrap">{tx.materialCode || '-'}</td>
                          <td className="p-2.5 font-semibold text-slate-900">{tx.materialName || '-'}</td>
                          <td className="p-2.5 font-sans tabular-nums text-[11px] text-slate-600">{tx.specs || '-'}</td>
                          <td className="p-2.5 text-slate-600 whitespace-nowrap">{tx.unit || '-'}</td>
                          <td className={`p-2.5 text-right font-bold tabular-nums whitespace-nowrap ${isImp ? 'text-emerald-600' : 'text-amber-600'}`}>
                            {isImp ? `+${tx.quantity}` : `-${tx.quantity}`}
                          </td>
                          <td className="p-2.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {tx._balanceAfter}
                          </td>
                          <td className="p-2.5 text-right text-slate-600 tabular-nums whitespace-nowrap">
                            {Number(tx.unitPrice || 0) > 0 ? Number(tx.unitPrice).toLocaleString('vi-VN') : '-'}
                          </td>
                          <td className={`p-2.5 text-right font-semibold tabular-nums whitespace-nowrap ${isImp ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {Number(tx.totalAmount || (Number(tx.unitPrice || 0) * Number(tx.quantity || 0)) || 0).toLocaleString('vi-VN')}
                          </td>
                          <td className="p-2.5 text-slate-600">{tx.sourceOrProject || '-'}</td>
                          <td className="p-2.5 text-slate-600 whitespace-nowrap">{tx.receiverName || '-'}</td>
                          <td className="p-2.5 text-slate-500">{cleanTxNote || '-'}</td>
                          {canManageInventory && (
                            <td className="p-2 text-center w-[56px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <RowActionMenu
                                items={[
                                  {
                                    key: 'edit',
                                    label: 'Sửa phiếu nhập/xuất kho',
                                    icon: 'edit',
                                    onClick: () => openEditTransactionModal(tx),
                                  },
                                  {
                                    key: 'delete',
                                    label: 'Xóa phiếu & hoàn tồn',
                                    icon: 'delete',
                                    danger: true,
                                    onClick: () => handleDeleteTransactionAndRevertStock(tx),
                                  },
                                ]}
                              />
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </PullToRefresh>
          );
        })()}

        {activeTab === 'IMPORT' && (
          <PullToRefresh onRefresh={async () => { await refreshMaterials(); }} className="w-full overflow-auto table-scrollbar custom-scrollbar flex-1 pb-16 md:pb-0">
            <table className="w-full text-left border-collapse min-w-[950px]">
              <thead 
                style={{ top: 0 }}
                className="bg-slate-50 border-b border-slate-200 text-[11px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider sticky z-10 shadow-[0_4px_6px_-1px_rgba(0,0,0,0.05)] before:absolute before:inset-0 before:border-b before:border-slate-200"
              >
                <tr>
                  <th className="py-2 px-2 bg-slate-50 whitespace-nowrap">Ngày Nhập</th>
                  <th className="py-2 px-2 bg-slate-50 whitespace-nowrap">Mã Vật Tư</th>
                  <th className="py-2 px-2.5 min-w-32 md:min-w-56 bg-slate-50 whitespace-nowrap">Tên Vật Tư</th>
                  <th className="py-2 px-2 text-slate-500 bg-slate-50 whitespace-nowrap">Quy Cách</th>
                  <th className="py-2 px-2 text-right bg-slate-50 whitespace-nowrap">S.Lượng Nhập</th>
                  <th className="py-2 px-1.5 text-center bg-slate-50 whitespace-nowrap">ĐVT</th>
                  <th className="py-2 px-2 text-right bg-slate-50 whitespace-nowrap">Đơn Giá (đ)</th>
                  <th className="py-2 px-2 text-right bg-slate-50 whitespace-nowrap">Thành Tiền (đ)</th>
                  {!projectId && <th className="py-2 px-2 bg-slate-50 whitespace-nowrap">Thuộc Dự Án</th>}
                  <th className="py-2 px-2 bg-slate-50 whitespace-nowrap">Nguồn / Nhà Cung Cấp</th>
                  <th className="py-2 px-2 min-w-32 md:min-w-36 bg-slate-50 whitespace-nowrap">Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                {imports.map((tx, index) => {
                  const txMat = materials.find(m => m.id === tx.materialId);
                  const unitPrice = tx.unitPrice !== undefined ? tx.unitPrice : (txMat?.unitPrice || 0);
                  const totalPrice = tx.totalPrice !== undefined ? tx.totalPrice : (tx.quantity * unitPrice);
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-1.5 px-2 font-bold text-slate-900 whitespace-nowrap">{tx.date ? new Date(tx.date).toLocaleDateString("vi-VN") : "-"}</td>
                      <td className="py-1.5 px-2 font-sans tabular-nums text-slate-500">{cleanCodeString(tx.materialCode, tx.materialName)}</td>
                      <td className="py-1.5 px-2.5 font-bold text-slate-800">{tx.materialName}</td>
                      <td className="py-1.5 px-2 text-slate-500">{tx.specs || '-'}</td>
                      <td className="py-1.5 px-2 text-right font-bold text-emerald-600">+{tx.quantity.toLocaleString('vi-VN')}</td>
                      <td className="py-1.5 px-1.5 text-center text-slate-500">{tx.unit}</td>
                      <td className="py-1.5 px-2 text-right font-sans tabular-nums font-medium text-slate-700">{unitPrice > 0 ? unitPrice.toLocaleString('vi-VN') : '-'}</td>
                      <td className="py-1.5 px-2 text-right font-sans tabular-nums font-bold text-emerald-700">{totalPrice > 0 ? totalPrice.toLocaleString('vi-VN') : '0'}</td>
                      {!projectId && <td className="py-1.5 px-2 text-slate-600 font-medium">{(txMat?.projectName) || 'Kho Tổng'}</td>}
                      <td className="py-1.5 px-2 text-slate-600">{tx.sourceOrProject || '-'}</td>
                      <td className="py-1.5 px-2 text-slate-500 italic">{tx.notes || '-'}</td>
                    </tr>
                  );
                })}
                {imports.length === 0 && <tr><td colSpan={10} className="p-8 text-center text-slate-500">Chưa có giao dịch nhập kho nào.</td></tr>}
              </tbody>
            </table>
          </PullToRefresh>
        )}

        {activeTab === 'EXPORT' && (
          <PullToRefresh onRefresh={async () => { await refreshMaterials(); }} className="w-full overflow-auto table-scrollbar custom-scrollbar flex-1 pb-16 md:pb-0">
            <table className="w-full text-left border-collapse min-w-[950px]">
              <thead 
                style={{ top: 0 }}
                className="bg-slate-50 border-b border-slate-200 text-[11px] md:text-[11px] font-bold text-slate-500 uppercase tracking-wider sticky z-10 shadow-[0_4px_6px_-1px_rgba(0,0,0,0.05)] before:absolute before:inset-0 before:border-b before:border-slate-200"
              >
                <tr>
                  <th className="px-2.5 py-2 bg-slate-50 whitespace-nowrap">Ngày Xuất</th>
                  <th className="px-2.5 py-2 bg-slate-50 whitespace-nowrap">Mã Vật Tư</th>
                  <th className="px-2.5 py-2 min-w-32 md:min-w-64 bg-slate-50 whitespace-nowrap">Tên Vật Tư</th>
                  <th className="px-2.5 py-2 text-slate-500 bg-slate-50 whitespace-nowrap">Quy Cách</th>
                  <th className="px-2.5 py-2 text-right bg-slate-50 whitespace-nowrap">S.Lượng Xuất</th>
                  <th className="px-2.5 py-2 text-center bg-slate-50 whitespace-nowrap">ĐVT</th>
                  <th className="px-2.5 py-2 text-right bg-slate-50 whitespace-nowrap">Đơn Giá (đ)</th>
                  <th className="px-2.5 py-2 text-right bg-slate-50 whitespace-nowrap">Thành Tiền (đ)</th>
                  <th className="px-2.5 py-2 bg-slate-50 whitespace-nowrap">Dự Án Nhận</th>
                  <th className="px-2.5 py-2 bg-slate-50 whitespace-nowrap">Người Nhận</th>
                  <th className="px-2.5 py-2 min-w-32 md:min-w-40 bg-slate-50 whitespace-nowrap">Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                {exports.map((tx, index) => {
                  const txMat = materials.find(m => m.id === tx.materialId);
                  const unitPrice = tx.unitPrice !== undefined ? tx.unitPrice : (txMat?.unitPrice || 0);
                  const totalPrice = tx.totalPrice !== undefined ? tx.totalPrice : (tx.quantity * unitPrice);
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-1.5 px-2 font-bold text-slate-900">{tx.date ? new Date(tx.date).toLocaleDateString("vi-VN") : "-"}</td>
                      <td className="py-1.5 px-2 font-sans tabular-nums text-slate-500">{cleanCodeString(tx.materialCode, tx.materialName)}</td>
                      <td className="py-1.5 px-2.5 font-bold text-slate-800">{tx.materialName}</td>
                      <td className="py-1.5 px-2 text-slate-500">{tx.specs || '-'}</td>
                      <td className="py-1.5 px-2 text-right font-bold text-amber-600">-{tx.quantity.toLocaleString('vi-VN')}</td>
                      <td className="py-1.5 px-1.5 text-center text-slate-500">{tx.unit}</td>
                      <td className="py-1.5 px-2 text-right font-sans tabular-nums font-medium text-slate-700">{unitPrice > 0 ? unitPrice.toLocaleString('vi-VN') : '-'}</td>
                      <td className="py-1.5 px-2 text-right font-sans tabular-nums font-bold text-amber-700">{totalPrice > 0 ? totalPrice.toLocaleString('vi-VN') : '0'}</td>
                      <td className="py-1.5 px-2 font-bold text-slate-700">{tx.sourceOrProject || '-'}</td>
                      <td className="py-1.5 px-2 text-slate-600">{tx.receiverName || '-'}</td>
                      <td className="py-1.5 px-2 text-slate-500 italic">{tx.notes || '-'}</td>
                    </tr>
                  );
                })}
                {exports.length === 0 && <tr><td colSpan={11} className="p-8 text-center text-slate-500">Chưa có giao dịch xuất kho nào.</td></tr>}
              </tbody>
            </table>
          </PullToRefresh>
        )}

        {/* TAB 4: TÀI SẢN & CÔNG CỤ CẤP PHÁT CHO NHÂN SỰ / DỰ ÁN */}
        {activeTab === 'ASSETS' && (() => {
          const assetTxs = inventoryTransactions.filter(tx => {
            if (tx.type !== 'EXPORT' || !(tx.isAsset || tx.custodyStatus === 'IN_USE' || tx.custodyStatus === 'RETURNED')) return false;
            const mat = materials.find(m => m.id === tx.materialId || (tx.materialCode && m.code === tx.materialCode));
            if (projectId) {
              const curProj = projects.find(p => p.id === projectId || p.code === projectId);
              const pCode = curProj?.code || projectId;
              const pName = curProj?.name || '';
              const matchMat = mat?.projectCode === pCode || mat?.projectCode === projectId;
              const matchSource = tx.sourceOrProject === pCode || (pName && tx.sourceOrProject === pName);
              if (!matchSource && !(!tx.sourceOrProject && matchMat)) return false;
            }
            if (filterProject && tx.sourceOrProject !== filterProject && mat?.projectCode !== filterProject) return false;
            if (filterCategory && mat?.category !== filterCategory) return false;
            if (filterName && tx.materialName !== filterName) return false;
            if (filterUnit && (tx.unit || mat?.unit) !== filterUnit) return false;
        if (filterCreator) {
          const creator = (tx.performedByName || tx.performedBy || tx.createdByName || tx.creatorName || '').toLowerCase();
          if (!creator.includes(filterCreator.toLowerCase())) return false;
        }
        if (txTypeFilter) {
          const isCcdc = tx.isAsset || tx.custodyStatus === 'IN_USE' || tx.custodyStatus === 'RETURNED' || (tx.notes || '').includes('[ASSET_INFO:') || (tx.notes || '').includes('[CCDC]');
          if (txTypeFilter === 'IMPORT') return false;
          if (txTypeFilter === 'EXPORT_MAT' && isCcdc) return false;
          if (txTypeFilter === 'EXPORT_CCDC' && !isCcdc) return false;
        }
            if (filterDateFrom && tx.date && tx.date < filterDateFrom) return false;
            if (filterDateTo && tx.date && tx.date > filterDateTo) return false;
            if (searchQuery) {
              const q = searchQuery.toLowerCase();
              const hay = `${tx.materialName || ''} ${tx.materialCode || ''} ${tx.sourceOrProject || ''} ${tx.receiverName || ''}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });
          const inUseCount = assetTxs.filter(t => t.custodyStatus !== 'RETURNED').length;
          const returnedCount = assetTxs.filter(t => t.custodyStatus === 'RETURNED').length;

          return (
            <div className="flex-1 flex flex-col min-h-0">

              <PullToRefresh onRefresh={async () => { await refreshMaterials(); }} className="w-full overflow-auto table-scrollbar custom-scrollbar flex-1 pb-16 md:pb-0">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600 font-bold text-[11px] uppercase tracking-wider sticky top-0 shadow-2xs z-10 bg-slate-50">
                      <th className="py-2 px-2.5 whitespace-nowrap">Người lập</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">Ngày giao</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">Mã thiết bị</th>
                      <th className="py-2 px-3 min-w-[200px]">Tên tài sản / thiết bị</th>
                      <th className="py-2 px-2 text-right whitespace-nowrap">SL</th>
                      <th className="py-2 px-1.5 text-center whitespace-nowrap">ĐVT</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">Dự án / Nơi sử dụng</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">Nhân sự phụ trách</th>
                      <th className="py-2 px-2.5 text-center whitespace-nowrap">Trạng thái</th>
                      <th className="py-2 px-1.5 text-center w-[48px] whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                    {assetTxs.map((tx) => {
                      const isReturned = tx.custodyStatus === 'RETURNED';
                      const cleanNote = (tx.notes || '').replace(/\[ASSET_INFO:[\s\S]*?\]/g, '').trim();
                      let resolvedReceiver = tx.receiverName;
                      if (!resolvedReceiver && tx.notes) {
                        const m = tx.notes.match(/\[ASSET_INFO:(\{[\s\S]*?\})\]/);
                        if (m) {
                          try {
                            const info = JSON.parse(m[1]);
                            if (info.receiverId) {
                              const eng = (engineers || []).find((e: any) => e.id === info.receiverId);
                              if (eng) resolvedReceiver = eng.name || eng.fullName;
                            }
                          } catch {}
                        }
                      }
                      return (
                        <tr key={tx.id} className={`hover:bg-slate-50/80 transition-colors ${isReturned ? 'bg-slate-50/50 opacity-75' : ''}`}>
                          <td className="py-1.5 px-2.5 whitespace-nowrap text-slate-600">
                            {tx.performedByName || tx.performedBy || tx.createdByName || tx.creatorName || '-'}
                          </td>
                          <td className="py-1.5 px-2.5 font-semibold text-slate-800 whitespace-nowrap">{tx.date ? new Date(tx.date).toLocaleDateString("vi-VN") : "-"}</td>
                          <td className="py-1.5 px-2.5 font-sans tabular-nums text-indigo-700 font-semibold whitespace-nowrap">{cleanCodeString(tx.materialCode, tx.materialName)}</td>
                          <td className="py-1.5 px-3">
                            <div className="font-semibold text-slate-800 leading-tight">{tx.materialName}</div>
                            {tx.specs && <div className="text-[11px] text-slate-500 leading-tight">{tx.specs}</div>}
                            {cleanNote && <div className="text-[11px] text-slate-500 italic leading-tight">{cleanNote}</div>}
                          </td>
                          <td className="py-1.5 px-2 text-right font-bold text-indigo-700 whitespace-nowrap">{tx.quantity.toLocaleString('vi-VN')}</td>
                          <td className="py-1.5 px-1.5 text-center text-slate-500 whitespace-nowrap">{tx.unit}</td>
                          <td className="py-1.5 px-2.5 font-medium text-slate-800">{tx.sourceOrProject || 'Tại công trình'}</td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap">
                            <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                              <span className="material-symbols-outlined text-[15px] text-slate-500">person</span>
                              <span>{resolvedReceiver || 'Chưa chỉ định'}</span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                            {isReturned ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                Đã trả kho {tx.returnDate ? `(${new Date(tx.returnDate).toLocaleDateString('vi-VN')})` : ''}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                Đang nắm giữ
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-center w-[48px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            {!isReturned ? (
                              <RowActionMenu
                                items={[
                                  {
                                    key: 'asset_action',
                                    label: 'Hoàn trả / Chuyển giao',
                                    icon: 'swap_horiz',
                                    onClick: () => handleOpenAssetAction(tx),
                                  },
                                ]}
                              />
                            ) : (
                              <span className="text-slate-400 text-[11px]">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {assetTxs.length === 0 && (
                      <tr>
                        <td colSpan={10} className="p-8 text-center text-slate-500">
                          Chưa có tài sản hoặc thiết bị nào được cấp phát cho nhân viên / dự án. Khi xuất kho, hãy đánh dấu <b>"Cấp phát Thiết bị / Tài sản công ty"</b> để theo dõi hoàn trả tại đây.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </PullToRefresh>

              <Modal
                isOpen={isAssetReqListOpen}
                onClose={() => setIsAssetReqListOpen(false)}
                title="Danh sách phiếu yêu cầu cấp phát tài sản"
                size="xl"
              >
                <div>
                  {assetRequests.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 italic">Chưa có phiếu yêu cầu cấp phát tài sản nào.</div>
                  ) : (
                  <div className="border border-slate-200 rounded overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3">Ngày YC</th>
                          <th className="py-2 px-3">Thiết bị / Tài sản</th>
                          <th className="py-2 px-3 text-right">SL</th>
                          <th className="py-2 px-3">Dự án / Nơi sử dụng</th>
                          <th className="py-2 px-3">Người nhận</th>
                          <th className="py-2 px-3">KT / Duyệt</th>
                          <th className="py-2 px-3 text-center">Chữ ký</th>
                          <th className="py-2 px-3 text-center">Trạng thái</th>
                          <th className="py-2 px-2 text-center w-[56px]">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {assetRequests.map((req) => {
                          const curUser = (useRealtimeStore.getState() as any)?.currentUser;
                          const isHighestUser = isHighestLevelPerson(curUser) || isCompanyAdmin(curUser) || isDirector(curUser);
                          const isCheckStep = req.status === 'PENDING_CHECK' || req.status === 'PENDING';
                          const isApproveStep = req.status === 'CHECKED_WAITING_APPROVAL';
                          const canCheck = isCheckStep && (isHighestUser || !req.checkerId || req.checkerId === curUser?.id);
                          const canApprove = isApproveStep && (isHighestUser || !req.approverId || req.approverId === curUser?.id);
                          return (
                          <tr key={req.id} className="hover:bg-slate-50/70">
                            <td className="py-2 px-3 whitespace-nowrap">{req.createdAt ? new Date(req.createdAt).toLocaleDateString('vi-VN') : '-'}</td>
                            <td className="py-2 px-3 font-semibold text-slate-800">{req.materialName}</td>
                            <td className="py-2 px-3 text-right font-bold text-indigo-700">{req.quantity}</td>
                            <td className="py-2 px-3">{req.project || '-'}</td>
                            <td className="py-2 px-3">{req.receiverName || '-'}</td>
                            <td className="py-2 px-3 text-[11px] text-slate-600">
                              <div>KT: {req.checkerName || '-'}</div>
                              <div>Duyệt: {req.approverName || '-'}</div>
                            </td>
                            <td className="py-2 px-3 text-center">
                              {req.creatorSignature ? (
                                <img src={req.creatorSignature} alt="Chữ ký" className="h-7 mx-auto object-contain border border-slate-200 rounded bg-white px-1" />
                              ) : (
                                <span className="text-[11px] text-slate-500 italic">Chưa ký</span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-center">
                              {req.status === 'APPROVED' ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white text-emerald-700 border border-emerald-300">Đã cấp phát</span>
                              ) : req.status === 'REJECTED' ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">Từ chối</span>
                              ) : isApproveStep ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-50 text-blue-700 border border-slate-200">Chờ duyệt</span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-50 text-amber-700 border border-slate-200">Chờ kiểm tra</span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-center w-[56px] whitespace-nowrap">
                              {(canCheck || canApprove) ? (
                                <RowActionMenu
                                  items={[
                                    {
                                      key: 'check',
                                      label: 'Xác nhận kiểm tra',
                                      icon: 'fact_check',
                                      hidden: !canCheck,
                                      onClick: () => {
                                        const next = assetRequests.map((x) => x.id === req.id ? { ...x, status: 'CHECKED_WAITING_APPROVAL' } : x);
                                        setAssetRequests(next);
                                        try { localStorage.setItem('titsmart_asset_requests', JSON.stringify(next)); } catch {}
                                      },
                                    },
                                    {
                                      key: 'approve',
                                      label: 'Duyệt & Cấp phát',
                                      icon: 'check_circle',
                                      hidden: !canApprove,
                                      onClick: async () => {
                                        const companyId = curUser?.companyId || (useRealtimeStore.getState() as any)?.currentCompanyId || '00000000-0000-0000-0000-000000000001';
                                        await api.materials.assignAsset({
                                          materialId: req.materialId,
                                          materialCode: req.materialCode || '',
                                          materialName: req.materialName,
                                          type: 'EXPORT',
                                          quantity: Number(req.quantity) || 1,
                                          unit: req.unit || 'Cái',
                                          date: new Date().toISOString().split('T')[0],
                                          companyId,
                                          sourceOrProject: req.project || 'Tại công trình',
                                          receiverId: req.receiverId,
                                          receiverName: req.receiverName,
                                          isAsset: true,
                                          custodyStatus: 'IN_USE',
                                          notes: `${req.note ? req.note + ' ' : ''}[ASSET_INFO:${JSON.stringify({ receiverId: req.receiverId, isAsset: true, custodyStatus: 'IN_USE', ownership: 'COMPANY_OWNED', returnDate: '', returnTxId: '' })}]`,
                                        });
                                        const next = assetRequests.map((x) => x.id === req.id ? { ...x, status: 'APPROVED' } : x);
                                        setAssetRequests(next);
                                        try { localStorage.setItem('titsmart_asset_requests', JSON.stringify(next)); } catch {}
                                        await refreshMaterials();
                                      },
                                    },
                                    {
                                      key: 'reject',
                                      label: 'Từ chối',
                                      icon: 'cancel',
                                      danger: true,
                                      onClick: () => {
                                        const next = assetRequests.map((x) => x.id === req.id ? { ...x, status: 'REJECTED' } : x);
                                        setAssetRequests(next);
                                        try { localStorage.setItem('titsmart_asset_requests', JSON.stringify(next)); } catch {}
                                      },
                                    },
                                  ]}
                                />
                              ) : (
                                <span className="text-slate-400 text-[11px]">-</span>
                              )}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  )}
                </div>
              </Modal>

              <Modal
                isOpen={isAssetReqOpen}
                onClose={() => setIsAssetReqOpen(false)}
                title="Yêu cầu cấp phát tài sản / thiết bị"
                size="md"
              >
                <div className="space-y-2.5">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700">Thiết bị / Tài sản & Số lượng *</label>
                      <button
                        type="button"
                        onClick={() => setAssetReqItems((prev) => [...prev, { materialId: '', quantity: 1 }])}
                        className="text-[11px] font-semibold text-[#002060] hover:underline cursor-pointer"
                      >
                        + Thêm thiết bị
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                      {assetReqItems.map((row, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <CustomSelect
                              value={row.materialId}
                              onChange={(e) => {
                                const val = e.target.value;
                                setAssetReqItems((prev) => prev.map((it, i) => (i === idx ? { ...it, materialId: val } : it)));
                              }}
                              searchable
                              className="text-xs py-1.5 px-2.5 !rounded"
                            >
                              <option value="">-- Chọn thiết bị / tài sản trong kho --</option>
                              {materials.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} (Tồn: {m.currentStock ?? 0} {m.unit || 'Cái'})
                                </option>
                              ))}
                            </CustomSelect>
                          </div>
                          <input
                            type="number"
                            min={1}
                            value={row.quantity}
                            onChange={(e) => {
                              const qty = Math.max(1, Number(e.target.value) || 1);
                              setAssetReqItems((prev) => prev.map((it, i) => (i === idx ? { ...it, quantity: qty } : it)));
                            }}
                            className="w-20 shrink-0 px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#002060] tabular-nums"
                            title="Số lượng"
                          />
                          {assetReqItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setAssetReqItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="shrink-0 w-7 h-7 flex items-center justify-center rounded border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                              title="Xóa dòng"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân sự nhận *</label>
                    <CustomSelect
                      value={assetReqReceiverId}
                      onChange={(e) => setAssetReqReceiverId(e.target.value)}
                      searchable
                      className="text-xs py-1.5 px-2.5 !rounded"
                    >
                      <option value="">-- Chọn nhân sự --</option>
                      {(engineers || []).map((eng: any) => (
                        <option key={eng.id} value={eng.id}>
                          {eng.name || eng.fullName}
                        </option>
                      ))}
                    </CustomSelect>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Dự án / Nơi sử dụng *</label>
                    <input
                      type="text"
                      value={assetReqProject}
                      onChange={(e) => setAssetReqProject(e.target.value)}
                      placeholder="VD: Trạm biến áp 110kV..."
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#002060]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Người kiểm tra *</label>
                      <CustomSelect
                        value={assetReqCheckerId}
                        onChange={(e) => setAssetReqCheckerId(e.target.value)}
                        searchable
                        className="text-xs py-1.5 px-2.5 !rounded"
                      >
                        <option value="">-- Chọn người kiểm tra --</option>
                        {(engineers || []).map((eng: any) => (
                          <option key={eng.id} value={eng.id}>
                            {eng.name || eng.fullName}
                          </option>
                        ))}
                      </CustomSelect>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Người duyệt cuối cùng *</label>
                      <CustomSelect
                        value={assetReqApproverId}
                        onChange={(e) => setAssetReqApproverId(e.target.value)}
                        searchable
                        className="text-xs py-1.5 px-2.5 !rounded"
                      >
                        <option value="">-- Chọn người duyệt --</option>
                        {(engineers || []).map((eng: any) => (
                          <option key={eng.id} value={eng.id}>
                            {eng.name || eng.fullName}
                          </option>
                        ))}
                      </CustomSelect>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do / Ghi chú</label>
                    <input
                      type="text"
                      value={assetReqNote}
                      onChange={(e) => setAssetReqNote(e.target.value)}
                      placeholder="Ghi chú thêm (nếu có)"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#002060]"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700">Chữ ký người đề xuất *</label>
                      <button
                        type="button"
                        onClick={() => {
                          const canvas = assetSigCanvasRef.current;
                          if (canvas) {
                            const ctx = canvas.getContext('2d');
                            ctx?.clearRect(0, 0, canvas.width, canvas.height);
                          }
                          setAssetReqSignature('');
                        }}
                        className="text-[11px] text-slate-500 hover:text-[#002060] cursor-pointer"
                      >
                        Vẽ lại
                      </button>
                    </div>
                    <canvas
                      ref={assetSigCanvasRef}
                      width={440}
                      height={90}
                      onMouseDown={(e) => {
                        const canvas = assetSigCanvasRef.current;
                        if (!canvas) return;
                        isDrawingAssetSig.current = true;
                        const rect = canvas.getBoundingClientRect();
                        const ctx = canvas.getContext('2d');
                        if (ctx) {
                          ctx.strokeStyle = '#002060';
                          ctx.lineWidth = 2;
                          ctx.lineCap = 'round';
                          ctx.beginPath();
                          ctx.moveTo((e.clientX - rect.left) * (canvas.width / rect.width), (e.clientY - rect.top) * (canvas.height / rect.height));
                        }
                      }}
                      onMouseMove={(e) => {
                        if (!isDrawingAssetSig.current) return;
                        const canvas = assetSigCanvasRef.current;
                        if (!canvas) return;
                        const rect = canvas.getBoundingClientRect();
                        const ctx = canvas.getContext('2d');
                        if (ctx) {
                          ctx.lineTo((e.clientX - rect.left) * (canvas.width / rect.width), (e.clientY - rect.top) * (canvas.height / rect.height));
                          ctx.stroke();
                        }
                      }}
                      onMouseUp={() => {
                        if (!isDrawingAssetSig.current) return;
                        isDrawingAssetSig.current = false;
                        const canvas = assetSigCanvasRef.current;
                        if (canvas) setAssetReqSignature(canvas.toDataURL('image/png'));
                      }}
                      onMouseLeave={() => {
                        if (!isDrawingAssetSig.current) return;
                        isDrawingAssetSig.current = false;
                        const canvas = assetSigCanvasRef.current;
                        if (canvas) setAssetReqSignature(canvas.toDataURL('image/png'));
                      }}
                      className="w-full h-[90px] border border-slate-300 rounded bg-white cursor-crosshair"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsAssetReqOpen(false)}
                      className="px-3.5 py-2 rounded-none text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={!assetReqItems.some((it) => it.materialId) || !assetReqProject.trim() || !assetReqCheckerId || !assetReqApproverId || !assetReqSignature}
                      onClick={() => {
                        const validItems = assetReqItems.filter((it) => it.materialId && it.quantity > 0);
                        if (validItems.length === 0) return;
                        const eng = (engineers || []).find((e: any) => e.id === assetReqReceiverId);
                        const chk = (engineers || []).find((e: any) => e.id === assetReqCheckerId);
                        const app = (engineers || []).find((e: any) => e.id === assetReqApproverId);
                        const curUser = (useRealtimeStore.getState() as any)?.currentUser;
                        const nowIso = new Date().toISOString();
                        const baseTs = Date.now();
                        const createdReqs = validItems
                          .map((item, idx) => {
                            const mat = materials.find((m) => m.id === item.materialId);
                            if (!mat) return null;
                            return {
                              id: `ar-${baseTs}-${idx}`,
                              materialId: mat.id,
                              materialCode: mat.code,
                              materialName: mat.name,
                              unit: mat.unit || 'Cái',
                              quantity: item.quantity,
                              project: assetReqProject.trim(),
                              receiverId: assetReqReceiverId,
                              receiverName: eng ? (eng.name || eng.fullName) : '',
                              checkerId: assetReqCheckerId,
                              checkerName: chk ? (chk.name || chk.fullName) : '',
                              approverId: assetReqApproverId,
                              approverName: app ? (app.name || app.fullName) : '',
                              creatorId: curUser?.id || '',
                              creatorName: curUser?.name || curUser?.fullName || '',
                              creatorSignature: assetReqSignature,
                              note: assetReqNote.trim(),
                              status: 'PENDING_CHECK',
                              createdAt: nowIso,
                            };
                          })
                          .filter(Boolean);
                        if (createdReqs.length === 0) return;
                        const next = [...createdReqs, ...assetRequests];
                        setAssetRequests(next);
                        try { localStorage.setItem('titsmart_asset_requests', JSON.stringify(next)); } catch {}
                        setAssetReqItems([{ materialId: '', quantity: 1 }]);
                        setIsAssetReqOpen(false);
                      }}
                      className="px-3.5 py-2 rounded-none text-xs font-semibold text-white bg-[#002060] hover:bg-[#00184a] disabled:opacity-50 cursor-pointer"
                    >
                      Gửi yêu cầu
                    </button>
                  </div>
                </div>
              </Modal>
            </div>
          );
        })()}
      </div>
      </>
      )}
      </section>
      </div>

      {/* MOBILE MATERIAL FILTER BOTTOM SHEET */}
      {isMaterialFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setIsMaterialFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-2xl z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))]">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc Tổng kho Vật tư</span>
              </div>
              <button
                type="button"
                onClick={() => setIsMaterialFilterSheetOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Filter 0: Chế độ xem kho */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Chế độ xem kho</label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { key: 'OVERVIEW', label: 'Tồn kho' },
                  { key: 'IMPORT', label: 'Nhập kho' },
                  { key: 'EXPORT', label: 'Xuất kho' },
                  { key: 'ASSETS', label: 'Cấp phát tài sản' },
                ]
                  .filter((tb) => isModuleEnabledFromConfig(navigationConfig, 'materials', tb.key))
                  .map((tb) => (
                  <button
                    key={tb.key}
                    type="button"
                    onClick={() => setActiveTab(tb.key as any)}
                    className={`py-2 px-2.5 rounded-none text-xs font-bold border text-center transition-all cursor-pointer ${
                      activeTab === tb.key
                        ? 'bg-[#002060] text-white border-[#002060] shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {tb.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Filter 1: Chọn Kho / Dự án */}
            {!projectId && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Dự án / Kho</label>
                <CustomSelect
                  variant="toolbar"
                  value={filterProject}
                  onChange={(e) => setFilterProject(e.target.value)}
                  className="w-full h-9 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
                >
                  <option value="">Toàn bộ Dự án & Kho ({projects.length})</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.code}>[{p.code}] {p.name}</option>
                  ))}
                </CustomSelect>
              </div>
            )}

            {/* Filter 2: Chọn Phân loại Vật tư */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Phân loại Vật tư</label>
              <CustomSelect
                variant="toolbar"
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="w-full h-9 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <option value="">Tất cả Phân loại ({uniqueCategories.length})</option>
                {uniqueCategories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </CustomSelect>
            </div>

            {/* Filter 3: Trạng thái Tồn kho */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Trạng thái Tồn kho</label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { key: 'ALL', label: 'Tất cả' },
                  { key: 'IN_STOCK', label: 'Còn hàng' },
                  { key: 'LOW_STOCK', label: 'Sắp hết' },
                  { key: 'OUT_OF_STOCK', label: 'Đã hết hàng' },
                ].map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setFilterStockStatus(st.key as any)}
                    className={`py-2 px-2.5 rounded-none text-xs font-bold border text-center transition-all cursor-pointer ${
                      filterStockStatus === st.key
                        ? 'bg-[#002060] text-white border-[#002060] shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setFilterProject('');
                  setFilterCategory('');
                  setFilterStockStatus('ALL');
                  setSearchQuery('');
                  setIsMaterialFilterSheetOpen(false);
                }}
                className="flex-1 py-2.5 rounded-none border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
              >
                Xóa bộ lọc
              </button>
              <button
                type="button"
                onClick={() => setIsMaterialFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-none bg-[#002060] text-white font-bold text-xs shadow-2xs cursor-pointer"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CẬP NHẬT VẬT TƯ */}
      <Modal isOpen={!!editingMaterial} onClose={() => setEditingMaterial(null)} title="Cập nhật Thông tin Vật tư">
        {editingMaterial && (
          <form onSubmit={handleSaveMaterial} className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tên vật tư / thiết bị *</label>
              <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white font-bold" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Mã vật tư</label>
                <input type="text" value={editCode} onChange={(e) => setEditCode(e.target.value)} onBlur={() => setEditCode(cleanCodeString(editCode))} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white font-sans tabular-nums" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Danh mục vật tư</label>
                <input type="text" value={editCategory} onChange={(e) => setEditCategory(e.target.value)} placeholder="VD: Thiết bị, Cáp điện..." className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" />
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Mô tả / Quy cách</label>
              <input type="text" value={editSpecs} onChange={(e) => setEditSpecs(e.target.value)} placeholder="VD: 50 mét, chống nhiễu..." className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><label className="block font-bold text-slate-700 mb-1">Tồn đầu kỳ</label><input type="number" step="any" value={editInitialStock} onChange={(event) => setEditInitialStock(Number(event.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div>
              <div><label className="block font-bold text-slate-700 mb-1">Đơn vị</label><input type="text" value={editUnit} onChange={(event) => setEditUnit(event.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div>
              <div><label className="block font-bold text-slate-700 mb-1">Đơn giá</label><input type="number" step="any" value={editUnitPrice} onChange={(event) => setEditUnitPrice(Number(event.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div>
            </div>
            <div><label className="block font-bold text-slate-700 mb-1">Nhà cung cấp mặc định</label><input type="text" value={editSupplier} onChange={(event) => setEditSupplier(event.target.value)} placeholder="VD: Kho công ty, nhà cung cấp A..." className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div>
          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100"><button type="button" onClick={() => setEditingMaterial(null)} className="px-4 py-1.5 border border-slate-200 rounded-none font-semibold text-slate-600 hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading} className="px-5 py-1.5 bg-primary disabled:opacity-50 text-white rounded-none font-bold hover:opacity-90">Lưu cập nhật</button></div>
          </form>
        )}
      </Modal>

      {/* MODAL TẠO VẬT TƯ MỚI */}
      <Modal isOpen={isPlaceOrderModalOpen} onClose={() => setIsPlaceOrderModalOpen(false)} title="Thêm Vật Tư Mới" zIndexClass="z-[10050]">
        <form onSubmit={handleAddMaterial} className="space-y-3 text-xs">
          {useUIStore.getState().modalLayoutMode === 'enterprise' && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/80">
              <StatusTransitionPill fromLabel="Danh mục vật tư" toLabel="Thêm mới" tone="blue" />
            </div>
          )}
          {!projectId && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">Thuộc dự án *</label>
              <CustomSelect
                value={selectedAddProject}
                onChange={e => setSelectedAddProject(e.target.value)}
                className="w-full text-xs font-semibold"
                placeholder="-- Kho Tổng (Kho Công Ty) --"
              >
                <option value="">-- Kho Tổng (Kho Công Ty) --</option>
                {projects.map(p => (
                  <option key={p.code} value={p.code}>{p.code} - {p.name}</option>
                ))}
              </CustomSelect>
            </div>
          )}
          {/* CẢNH BÁO VẬT TƯ ĐÃ TỒN TẠI TRONG KHO */}
          {duplicateMaterialMatches.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-none space-y-2">
              <div className="flex items-start gap-2">
                <span className="material-symbols-outlined text-amber-600 text-lg flex-shrink-0 mt-0.5">warning</span>
                <div className="flex-1">
                  <h4 className="font-bold text-amber-900 text-xs">Phát hiện vật tư đã có trong kho!</h4>
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    Hệ thống tìm thấy vật tư tương tự đang có sẵn. Bạn có muốn chọn để <strong>Nhập thêm số lượng</strong> thay vì tạo thêm mã mới?
                  </p>
                </div>
              </div>
              <div className="space-y-1.5 pl-6">
                {duplicateMaterialMatches.slice(0, 3).map(dup => {
                  const currentStock = (dup.initialStock || 0) + (dup.totalImport || 0) - (dup.totalExport || 0);
                  const isCompany = dup.projectCode === 'COMPANY' || !dup.projectCode || dup.projectCode === 'all';
                  const loc = isCompany ? 'Kho Tổng' : (dup.projectName || dup.projectCode);
                  return (
                    <div key={dup.id} className="flex items-center justify-between p-2 bg-white border border-amber-200 rounded-none text-[11px]">
                      <div className="min-w-0 pr-2">
                        <div className="font-bold text-slate-800 truncate">[{dup.code}] {dup.name}</div>
                        <div className="text-slate-500 text-[11px] truncate">{dup.specs || 'Không có mô tả'} • <span className="font-semibold text-primary">{loc}</span> • Tồn kho: <strong className="text-emerald-700">{currentStock.toLocaleString('vi-VN')} {dup.unit}</strong></div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaceOrderModalOpen(false);
                          setTransactionType('IMPORT');
                          setTxFilterProject(isCompany ? 'COMPANY' : (dup.projectCode || 'all'));
                          setTxMaterialId(dup.id);
                          if (!isTransactionModalOpen) {
                            setTxQuantity(volume > 0 ? volume : 1);
                          }
                          setIsTransactionModalOpen(true);
                          triggerToast(`Đã chọn vật tư có sẵn: ${dup.name}`, 'info');
                        }}
                        className="flex-shrink-0 px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-md shadow-xs text-[11px] flex items-center gap-1 transition-colors"
                      >
                        <span className="material-symbols-outlined text-[13px]">input</span>
                        Nhập kho vật tư này
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div><label className="block font-bold text-slate-700 mb-1">Mã vật tư (Tùy chọn)</label><input type="text" placeholder="Bỏ trống để tự động tạo (VD: MAT-186)" value={newMatCode} onChange={(event) => setNewMatCode(event.target.value)} onBlur={() => setNewMatCode(cleanCodeString(newMatCode))} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white font-sans tabular-nums" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block font-bold text-slate-700 mb-1">Tên vật tư / thiết bị *</label><input type="text" required placeholder="VD: Cáp Cu/XLPE/PVC 2x2.5mm2" value={matName} onChange={(event) => setMatName(event.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white font-bold" /></div>
            <div><label className="block font-bold text-slate-700 mb-1">Danh mục vật tư</label><input type="text" placeholder="VD: Thiết bị, Cáp điện, Vật tư phụ..." value={addCategory} onChange={(event) => setAddCategory(event.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div>
          </div>
          <div><label className="block font-bold text-slate-700 mb-1">Mô tả / quy cách</label><input type="text" placeholder="VD: chống nhiễu, chống cháy..." value={description} onChange={(event) => setDescription(event.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div>
          <div><label className="block font-bold text-slate-700 mb-1">Nhà cung cấp mặc định</label><input type="text" placeholder="VD: Kho công ty" value={supplier} onChange={(event) => setSupplier(event.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div>
          <div className="grid grid-cols-3 gap-3"><div><label className="block font-bold text-slate-700 mb-1">Số lượng nhập ban đầu</label><input type="number" step="any" min="0" value={volume} onChange={(event) => setVolume(Number(event.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div><div><label className="block font-bold text-slate-700 mb-1">Đơn vị</label><input type="text" value={unit} onChange={(event) => setUnit(event.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div><div><label className="block font-bold text-slate-700 mb-1">Đơn giá</label><input type="number" step="any" value={unitPrice} onChange={(event) => setUnitPrice(Number(event.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div></div>
          <div className="pt-3 flex justify-between items-center border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setIsPlaceOrderModalOpen(false);
                setIsTransactionModalOpen(true);
              }}
              className="px-3 py-1.5 border border-blue-200 bg-blue-50 text-primary rounded-none font-bold hover:bg-blue-100 flex items-center gap-1 transition-colors"
            >
              <span className="material-symbols-outlined text-base">arrow_back</span>
              Quay lại Phiếu Nhập/Xuất Kho
            </button>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setIsPlaceOrderModalOpen(false)} className="px-4 py-1.5 border border-slate-200 rounded-none font-semibold text-slate-600 hover:bg-slate-100">Hủy</button>
              <button type="submit" disabled={loading} className="px-5 py-1.5 bg-primary disabled:opacity-50 text-white rounded-none font-bold hover:opacity-90">Tạo mới</button>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL GIAO DỊCH NHẬP/XUẤT KHO */}
      <Modal size="xl" isOpen={isTransactionModalOpen} onClose={() => setIsTransactionModalOpen(false)} title={transactionType === 'IMPORT' ? 'Tạo Phiếu Nhập Kho' : 'Tạo Phiếu Xuất Kho'}>
        <form onSubmit={handleSubmitTransaction} className="space-y-3 text-xs">
          {/* 1. Kho / Dự án & Chọn Vật tư */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className={transactionType === 'IMPORT' ? 'md:col-span-4' : 'md:col-span-5'}>
              <label className="block font-semibold text-slate-700 mb-1">Kho / Dự án</label>
              <CustomSelect
                value={txFilterProject}
                onChange={(e) => {
                  setTxFilterProject(e.target.value);
                  setTxMaterialId('');
                }}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-medium outline-none focus:border-[#002060]"
              >
                <option value="all">-- Tất cả Kho & Dự án --</option>
                <option value="COMPANY">Kho Tổng (Kho Công Ty)</option>
                {projects.map(p => (
                  <option key={p.code} value={p.code}>{p.name}</option>
                ))}
              </CustomSelect>
            </div>

            {transactionType === 'IMPORT' && (
              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Phân loại</label>
                <CustomSelect
                  value={txIsAsset ? 'CCDC' : 'MATERIAL'}
                  onChange={(e) => setTxIsAsset(e.target.value === 'CCDC')}
                  className="w-full px-2.5 py-1.5 text-xs !rounded"
                >
                  <option value="MATERIAL">Vật tư</option>
                  <option value="CCDC">Công cụ dụng cụ</option>
                </CustomSelect>
              </div>
            )}
            <div className={transactionType === 'IMPORT' ? 'md:col-span-5' : 'md:col-span-7'}>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Vật tư / Thiết bị *</label>
                {transactionType === 'IMPORT' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      if (!projectId && txFilterProject !== 'all') {
                        setSelectedAddProject(txFilterProject === 'COMPANY' ? '' : txFilterProject);
                      }
                      setIsPlaceOrderModalOpen(true);
                    }}
                    className="text-[11px] text-[#002060] font-semibold hover:underline flex items-center gap-0.5 cursor-pointer"
                    title="Tạo mã vật tư mới vào danh mục kho"
                  >
                    <span className="material-symbols-outlined text-[13px]">add_circle</span>
                    Thêm vật tư mới
                  </button>
                )}
              </div>
              <CustomSelect
                required
                searchable
                value={txMaterialId}
                onChange={(e) => {
                  const selectedId = e.target.value;
                  setTxMaterialId(selectedId);
                  const mat = materials.find(m => m.id === selectedId);
                  if (mat?.unitPrice !== undefined) {
                    setTxUnitPrice(mat.unitPrice || 0);
                  }
                }}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white outline-none focus:border-[#002060]"
              >
                <option value="">-- Chọn vật tư --</option>
                {materials
                  .filter(m => {
                    if (txFilterProject === 'all') return true;
                    if (txFilterProject === 'COMPANY') return m.projectCode === 'COMPANY' || !m.projectCode || m.projectCode === 'all';
                    return m.projectCode === txFilterProject;
                  })
                  .map(m => {
                    const isCompany = m.projectCode === 'COMPANY' || !m.projectCode || m.projectCode === 'all';
                    const locationLabel = isCompany ? 'Kho Tổng' : (projects.find(p => p.code === m.projectCode)?.name || m.projectName || m.projectCode);
                    const stockVal = m.currentStock !== undefined ? Number(m.currentStock) : Number(m.initialStock || 0);
                    const isOutOfStock = transactionType === 'EXPORT' && stockVal <= 0;
                    return (
                      <option key={m.id} value={m.id} disabled={isOutOfStock}>
                        [{m.code}] {m.name} {m.specs ? `- ${m.specs}` : ''} ({locationLabel}) - {isOutOfStock ? `Hết hàng · Tồn: ${stockVal}` : `Tồn: ${stockVal.toLocaleString('vi-VN')} ${m.unit}`}
                      </option>
                    );
                  })}
              </CustomSelect>
            </div>
          </div>

          {/* 2. Ngày, Số lượng, Đơn giá & Thành tiền */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Ngày {transactionType === 'IMPORT' ? 'nhập' : 'xuất'} *</label>
              <input type="date" required value={txDate} onChange={(e) => setTxDate(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white outline-none focus:border-[#002060]" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Số lượng *</label>
              {(() => {
                const selMat = materials.find(m => m.id === txMaterialId);
                const avail = selMat ? Number(selMat.currentStock ?? selMat.initialStock ?? 0) : 0;
                const isExportErr = transactionType === 'EXPORT' && !!selMat && (avail <= 0 || Number(txQuantity) <= 0 || Number(txQuantity) > avail);
                return (
                  <div>
                    <input
                      type="number"
                      step="any"
                      required
                      min="0.001"
                      value={txQuantity}
                      onChange={(e) => setTxQuantity(Number(e.target.value))}
                      className={`w-full px-2.5 py-1.5 border rounded bg-white font-medium outline-none focus:border-[#002060] ${isExportErr ? 'border-[#DC2626] bg-rose-50/40 text-[#DC2626]' : 'border-slate-300'}`}
                    />
                    {isExportErr && (
                      <div className="text-[11px] text-[#DC2626] mt-0.5 leading-tight">
                        Tồn kho không đủ (Hiện còn: {avail} {selMat?.unit || ''}, không được xuất âm)
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Đơn giá (đ)</label>
              <input type="number" step="any" min="0" value={txUnitPrice || ''} placeholder="0" onChange={(e) => setTxUnitPrice(Number(e.target.value))} className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-sans tabular-nums outline-none focus:border-[#002060]" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Thành tiền (đ)</label>
              <input
                type="text"
                readOnly
                value={`${(Number(txQuantity || 0) * Number(txUnitPrice || 0)).toLocaleString('vi-VN')} đ`}
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-slate-50 font-sans tabular-nums font-bold text-slate-800 text-right outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">{transactionType === 'IMPORT' ? 'Nguồn nhập hàng' : 'Dự án / Nơi xuất đến'} *</label>
            <input type="text" required placeholder={transactionType === 'IMPORT' ? "VD: Nhà cung cấp A, Dự án B trả về..." : "VD: Dự án Phước Tân..."} value={txSourceOrProject} onChange={(e) => setTxSourceOrProject(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white outline-none focus:border-[#002060]" />
          </div>
          {transactionType === 'EXPORT' && (
            <div className="space-y-3 p-3 bg-slate-50 border border-slate-200 rounded-none">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Nhân sự phụ trách / Tiếp nhận <span className="text-slate-500 font-normal">(Thuộc công ty)</span>
                </label>
                <CustomSelect
                  value={txReceiverId}
                  onChange={(e) => {
                    const selId = e.target.value;
                    setTxReceiverId(selId);
                    const eng = engineers.find(eng => eng.id === selId);
                    if (eng) {
                      setTxReceiverName(eng.name || eng.username || '');
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white text-xs"
                >
                  <option value="">-- Chọn nhân viên chịu trách nhiệm --</option>
                  {engineers.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.name || eng.username} - {eng.title || eng.role || 'Nhân sự'}
                    </option>
                  ))}
                </CustomSelect>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Hoặc Tên người nhận ngoài (nếu có)</label>
                <input 
                  type="text" 
                  placeholder="VD: Kỹ sư Nguyễn Văn A" 
                  value={txReceiverName} 
                  onChange={(e) => setTxReceiverName(e.target.value)} 
                  className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white text-xs" 
                />
              </div>

              {/* Tùy chọn Quản lý Tài sản Cấp phát */}
              <div className="pt-2 border-t border-slate-200/80 space-y-2">
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={txIsAsset}
                    onChange={(e) => setTxIsAsset(e.target.checked)}
                    className="w-4 h-4 rounded text-primary focus:ring-primary mt-0.5"
                  />
                  <div>
                    <span className="font-bold text-slate-800 text-xs">Cấp phát Thiết bị / Tài sản công ty (Cần theo dõi hoàn trả)</span>
                    <p className="text-[11px] text-slate-500">
                      Đánh dấu nếu đây là máy móc, công cụ dụng cụ, thiết bị bàn giao cho nhân sự/dự án sử dụng tạm thời. Quyền sở hữu vẫn thuộc 100% của Công ty.
                    </p>
                  </div>
                </label>

                {txIsAsset && (
                  <div className="pl-6 pt-1 flex items-center gap-4 text-xs">
                    <span className="font-bold text-slate-600">Quyền sở hữu:</span>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input 
                        type="radio" 
                        name="txOwnership" 
                        value="COMPANY_OWNED" 
                        checked={txOwnership === 'COMPANY_OWNED'}
                        onChange={() => setTxOwnership('COMPANY_OWNED')}
                        className="text-primary focus:ring-primary"
                      />
                      <span className="font-semibold text-emerald-700">Tài sản Công ty (Thu hồi khi xong việc)</span>
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}
          <div>
            <label className="block font-bold text-slate-700 mb-1">Ghi chú</label>
            <input type="text" placeholder="Ghi chú thêm (nếu có)" value={txNotes} onChange={(e) => setTxNotes(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white" />
          </div>
          {(() => {
            const selMat = materials.find(m => m.id === txMaterialId);
            const avail = selMat ? Number(selMat.currentStock ?? selMat.initialStock ?? 0) : 0;
            const exportBlocked = transactionType === 'EXPORT' && (!selMat || avail <= 0 || Number(txQuantity) <= 0 || Number(txQuantity) > avail);
            return (
              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                {exportBlocked && selMat && (
                  <span className="text-[11px] text-[#DC2626] mr-auto">
                    Không thể xuất quá tồn kho hiện có ({avail} {selMat.unit || ''}).
                  </span>
                )}
                <button type="button" onClick={() => setIsTransactionModalOpen(false)} className="px-4 py-1.5 border border-slate-200 rounded-none font-semibold text-slate-600 hover:bg-slate-100">Hủy</button>
                <button type="submit" disabled={loading || exportBlocked} className="px-5 py-1.5 bg-[#002060] hover:bg-blue-900 text-white disabled:opacity-50 disabled:cursor-not-allowed rounded-none font-bold cursor-pointer">
                  Lưu {transactionType === 'IMPORT' ? 'Nhập Kho' : 'Xuất Kho'}
                </button>
              </div>
            );
          })()}
        </form>
      </Modal>
            {/* MODAL CHUYỂN KHO */}
      <Modal isOpen={isTransferModalOpen} onClose={() => setIsTransferModalOpen(false)} title="Chuyển Kho Dự Án">
        <form onSubmit={handleTransfer} className="space-y-3 text-xs">
          <div className="p-3 bg-blue-50 border border-blue-100 rounded-none text-blue-800 mb-2">
            <div className="font-bold mb-1">Vật tư: [{transferMaterial?.code}] {transferMaterial?.name}</div>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <div>Kho hiện tại: <span className="font-bold">{transferMaterial?.projectName || 'Kho Tổng'}</span></div>
              <div>Tồn kho: <span className="font-bold text-primary">{(transferMaterial?.currentStock !== undefined ? transferMaterial.currentStock : (transferMaterial?.initialStock || 0)).toLocaleString('vi-VN')} {transferMaterial?.unit}</span></div>
            </div>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Chuyển đến kho / dự án *</label>
            <CustomSelect required value={transferTargetProject} onChange={(e) => setTransferTargetProject(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white">
              <option value="">-- Chọn kho / dự án đích --</option>
              {transferMaterial?.projectCode !== 'COMPANY' && <option value="COMPANY">Kho Tổng (Kho Công Ty)</option>}
              {projects.filter(p => p.code !== transferMaterial?.projectCode).map(p => (
                <option key={p.code} value={p.code}>{p.code} - {p.name}</option>
              ))}
            </CustomSelect>
          </div>
          {(() => {
            const avail = transferMaterial?.currentStock !== undefined ? Number(transferMaterial.currentStock) : Number(transferMaterial?.initialStock || 0);
            const transferInvalid = !transferMaterial || !transferTargetProject || avail <= 0 || Number(transferQuantity) <= 0 || Number(transferQuantity) > avail;
            return (
              <>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Số lượng chuyển *</label>
                  <input
                    type="number"
                    step="any"
                    required
                    min="1"
                    max={Math.max(0, avail)}
                    value={transferQuantity || ''}
                    onChange={(e) => setTransferQuantity(Number(e.target.value))}
                    className={`w-full px-3 py-2 border rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white ${avail <= 0 || Number(transferQuantity) > avail ? 'border-[#DC2626] bg-rose-50/40 text-[#DC2626]' : 'border-slate-200'}`}
                    placeholder="Nhập số lượng..."
                  />
                  {(avail <= 0 || Number(transferQuantity) > avail) && (
                    <div className="text-[11px] text-[#DC2626] mt-1">
                      Tồn kho không đủ (Hiện còn: {avail} {transferMaterial?.unit || ''}, không được chuyển âm).
                    </div>
                  )}
                </div>
                <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                  <button type="button" onClick={() => setIsTransferModalOpen(false)} className="px-4 py-1.5 border border-slate-200 rounded-none font-semibold text-slate-600 hover:bg-slate-100">Hủy</button>
                  <button type="submit" disabled={loading || transferInvalid} className="px-5 py-1.5 bg-primary disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-none font-bold hover:opacity-90 flex items-center gap-1">
                    <span className="material-symbols-outlined text-[16px]">swap_horiz</span>
                    Thực hiện chuyển
                  </button>
                </div>
              </>
            );
          })()}
        </form>
      </Modal>

      {/* MODAL GỘP VẬT TƯ TRÙNG LẶP */}
      <Modal isOpen={isMergeModalOpen} onClose={() => setIsMergeModalOpen(false)} title="Gộp Vật Tư Trùng Lặp">
        {mergeSourceMaterial && (
          <form onSubmit={handleMergeMaterials} className="space-y-4 text-xs">
            <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-none space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">Vật tư cần gộp (sẽ được chuyển và xóa):</span>
              <div className="font-bold text-slate-900 text-sm">[{mergeSourceMaterial.code}] {mergeSourceMaterial.name}</div>
              <div className="text-slate-600 text-[11px]">{mergeSourceMaterial.specs || 'Không có mô tả'} • {mergeSourceMaterial.projectName || 'Kho Tổng'}</div>
              <div className="text-indigo-800 font-semibold text-[11px]">
                Tồn hiện tại: {(((mergeSourceMaterial.initialStock || 0) + (mergeSourceMaterial.totalImport || 0) - (mergeSourceMaterial.totalExport || 0))).toLocaleString('vi-VN')} {mergeSourceMaterial.unit}
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Chọn vật tư chính để gộp vào *</label>
              <p className="text-[11px] text-slate-500 mb-2">Toàn bộ lịch sử nhập/xuất và số lượng tồn của vật tư trên sẽ được gộp sang vật tư chính bên dưới.</p>
              <CustomSelect
                required
                searchable
                value={mergeTargetMaterialId}
                onChange={(e) => setMergeTargetMaterialId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none bg-white font-medium"
              >
                <option value="">-- Chọn vật tư chính giữ lại --</option>
                {materials
                  .filter(m => m.id !== mergeSourceMaterial.id)
                  .map(m => {
                    const stock = (m.initialStock || 0) + (m.totalImport || 0) - (m.totalExport || 0);
                    return (
                      <option key={m.id} value={m.id}>
                        [{m.code}] {m.name} {m.specs ? `- ${m.specs}` : ''} ({m.projectName || 'Kho Tổng'}) - Tồn: {stock.toLocaleString('vi-VN')} {m.unit}
                      </option>
                    );
                  })}
              </CustomSelect>
            </div>

            <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
              <button type="button" onClick={() => setIsMergeModalOpen(false)} className="px-4 py-1.5 border border-slate-200 rounded-none font-semibold text-slate-600 hover:bg-slate-100">Hủy</button>
              <button type="submit" disabled={loading || !mergeTargetMaterialId} className="px-5 py-1.5 bg-indigo-600 disabled:opacity-50 text-white rounded-none font-bold hover:bg-indigo-700 flex items-center gap-1 shadow-xs">
                <span className="material-symbols-outlined text-[16px]">call_merge</span>
                Xác nhận gộp vật tư
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL HOÀN TRẢ / BÀN GIAO TÀI SẢN */}
      <Modal 
        isOpen={isReturnModalOpen} 
        onClose={() => { setIsReturnModalOpen(false); setSelectedAssetTx(null); }} 
        title="Hoàn Trả / Bàn Giao Tài Sản & Thiết Bị"
      >
        {selectedAssetTx && (
          <form onSubmit={handleConfirmAssetAction} className="space-y-4 text-xs">
            {/* Thông tin tài sản đang chọn */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded text-slate-800 space-y-1">
              <div className="font-bold text-xs text-[#002060]">
                [{selectedAssetTx.materialCode}] {selectedAssetTx.materialName}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] text-slate-600">
                <div>Số lượng: <b className="text-[#002060]">{selectedAssetTx.quantity} {selectedAssetTx.unit}</b></div>
                <div>Ngày xuất giao ban đầu: <b className="text-slate-800">{new Date(selectedAssetTx.date).toLocaleDateString('vi-VN')}</b></div>
                <div>Đang sử dụng tại: <b className="text-slate-800">{selectedAssetTx.sourceOrProject}</b></div>
                <div>Người chịu trách nhiệm hiện tại: <b className="text-slate-800">{(() => {
                  if (selectedAssetTx.receiverName) return selectedAssetTx.receiverName;
                  const m = (selectedAssetTx.notes || '').match(/\[ASSET_INFO:(\{[\s\S]*?\})\]/);
                  if (m) {
                    try {
                      const info = JSON.parse(m[1]);
                      const eng = (engineers || []).find((e: any) => e.id === info.receiverId);
                      if (eng) return eng.name || eng.fullName;
                    } catch {}
                  }
                  return 'Chưa rõ';
                })()}</b></div>
              </div>
            </div>

            {/* Chọn hành động */}
            <div>
              <label className="block font-bold text-slate-700 mb-1.5">Hình thức xử lý *</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setReturnActionType('WAREHOUSE')}
                  className={`p-2.5 rounded border text-left cursor-pointer transition-all flex items-start gap-2 ${
                    returnActionType === 'WAREHOUSE'
                      ? 'border-[#002060] bg-blue-50/60 text-[#002060]'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className={`material-symbols-outlined text-[18px] mt-0.5 ${returnActionType === 'WAREHOUSE' ? 'text-[#002060]' : 'text-slate-500'}`}>warehouse</span>
                  <div>
                    <div className="font-bold">Thu hồi về Kho Tổng</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setReturnActionType('TRANSFER_STAFF')}
                  className={`p-2.5 rounded border text-left cursor-pointer transition-all flex items-start gap-2 ${
                    returnActionType === 'TRANSFER_STAFF'
                      ? 'border-[#002060] bg-blue-50/60 text-[#002060]'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className={`material-symbols-outlined text-[18px] mt-0.5 ${returnActionType === 'TRANSFER_STAFF' ? 'text-[#002060]' : 'text-slate-500'}`}>group</span>
                  <div>
                    <div className="font-bold">Bàn giao Nhân sự khác</div>
                  </div>
                </button>
              </div>
            </div>

            {returnActionType === 'TRANSFER_STAFF' ? (
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Nhân sự nhận bàn giao mới *
                </label>
                <CustomSelect
                  required
                  value={newCustodianId}
                  onChange={(e) => setNewCustodianId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs !rounded"
                >
                  <option value="">-- Chọn nhân viên tiếp nhận bàn giao --</option>
                  {engineers.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.name || eng.username} - {eng.title || eng.role || 'Nhân sự'}
                    </option>
                  ))}
                </CustomSelect>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ngày hoàn trả *</label>
                  <input
                    type="date"
                    required
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded focus:border-[#002060] focus:outline-none bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Số lượng hoàn trả *</label>
                  <input
                    type="number"
                    step="any"
                    required
                    min="0.001"
                    max={selectedAssetTx.quantity}
                    value={returnQuantity}
                    onChange={(e) => setReturnQuantity(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded focus:border-[#002060] focus:outline-none bg-white text-xs font-semibold"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-700 mb-1">Ghi chú / Biên bản bàn giao</label>
              <input
                type="text"
                placeholder="VD: Thiết bị hoạt động tốt, có biên bản bàn giao số 01..."
                value={returnNotes}
                onChange={(e) => setReturnNotes(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded focus:border-[#002060] focus:outline-none bg-white text-xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-bold text-slate-700">Chữ ký xác nhận *</label>
                <button
                  type="button"
                  onClick={() => {
                    const canvas = returnSigCanvasRef.current;
                    if (canvas) {
                      const ctx = canvas.getContext('2d');
                      ctx?.clearRect(0, 0, canvas.width, canvas.height);
                    }
                    setReturnSignature('');
                  }}
                  className="text-[11px] text-slate-500 hover:text-[#002060] cursor-pointer"
                >
                  Vẽ lại
                </button>
              </div>
              <canvas
                ref={returnSigCanvasRef}
                width={440}
                height={90}
                onMouseDown={(e) => {
                  const canvas = returnSigCanvasRef.current;
                  if (!canvas) return;
                  isDrawingReturnSig.current = true;
                  const rect = canvas.getBoundingClientRect();
                  const ctx = canvas.getContext('2d');
                  if (ctx) {
                    ctx.strokeStyle = '#002060';
                    ctx.lineWidth = 2;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo((e.clientX - rect.left) * (canvas.width / rect.width), (e.clientY - rect.top) * (canvas.height / rect.height));
                  }
                }}
                onMouseMove={(e) => {
                  if (!isDrawingReturnSig.current) return;
                  const canvas = returnSigCanvasRef.current;
                  if (!canvas) return;
                  const rect = canvas.getBoundingClientRect();
                  const ctx = canvas.getContext('2d');
                  if (ctx) {
                    ctx.lineTo((e.clientX - rect.left) * (canvas.width / rect.width), (e.clientY - rect.top) * (canvas.height / rect.height));
                    ctx.stroke();
                  }
                }}
                onMouseUp={() => {
                  if (!isDrawingReturnSig.current) return;
                  isDrawingReturnSig.current = false;
                  const canvas = returnSigCanvasRef.current;
                  if (canvas) setReturnSignature(canvas.toDataURL('image/png'));
                }}
                onMouseLeave={() => {
                  if (!isDrawingReturnSig.current) return;
                  isDrawingReturnSig.current = false;
                  const canvas = returnSigCanvasRef.current;
                  if (canvas) setReturnSignature(canvas.toDataURL('image/png'));
                }}
                className="w-full h-[90px] border border-slate-300 rounded bg-white cursor-crosshair"
              />
            </div>

            <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => { setIsReturnModalOpen(false); setSelectedAssetTx(null); setReturnSignature(''); }}
                className="px-3.5 py-1.5 bg-slate-100 rounded font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={loading || !returnSignature || (returnActionType === 'TRANSFER_STAFF' && !newCustodianId)}
                className="px-4 py-1.5 bg-[#002060] hover:bg-[#00184a] disabled:opacity-50 text-white rounded font-semibold flex items-center gap-1 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">check</span>
                Xác nhận {returnActionType === 'WAREHOUSE' ? 'Thu hồi về kho' : 'Bàn giao nhân sự'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={!!editingTx}
        onClose={() => setEditingTx(null)}
        title={`Sửa phiếu ${editingTx?.type === 'IMPORT' ? 'Nhập kho (PNK)' : 'Xuất kho (PXK)'}`}
        icon="edit"
        size="md"
      >
        {editingTx && (
          <form onSubmit={handleSaveEditTransaction} className="p-4 space-y-3 text-xs">
            <div className="p-2.5 rounded bg-slate-50 border border-slate-200 font-semibold text-slate-800">
              Vật tư: {editingTx.materialName || editingTx.materialCode}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Ngày giao dịch</label>
                <input
                  type="date"
                  value={editTxDate}
                  onChange={(e) => setEditTxDate(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-300 rounded bg-white text-xs"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Số lượng ({editingTx.unit || 'ĐVT'}) *</label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={editTxQty || ''}
                  onChange={(e) => setEditTxQty(Number(e.target.value))}
                  className="w-full h-8 px-2.5 border border-slate-300 rounded bg-white text-xs font-bold text-right"
                />
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Ghi chú / Lý do</label>
              <input
                type="text"
                value={editTxNotes}
                onChange={(e) => setEditTxNotes(e.target.value)}
                placeholder="Nhập ghi chú..."
                className="w-full h-8 px-2.5 border border-slate-300 rounded bg-white text-xs"
              />
            </div>
            <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="px-3.5 py-1.5 bg-slate-100 rounded font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isSavingEditTx}
                className="px-4 py-1.5 bg-[#002060] hover:bg-blue-900 disabled:opacity-50 text-white rounded font-bold cursor-pointer"
              >
                {isSavingEditTx ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Toast show={toastState.show} message={toastState.message} type={toastState.type} />
      {/* Confirm Modal */}
      <ConfirmModal
        isOpen={confirmConfig.isOpen}
        onClose={() => setConfirmConfig({ ...confirmConfig, isOpen: false })}
        onConfirm={confirmConfig.onConfirm}
        title={confirmConfig.title}
        message={confirmConfig.message}
        icon={confirmConfig.icon}
        isDestructive={confirmConfig.isDestructive}
        confirmText={confirmConfig.confirmText}
        cancelText={confirmConfig.cancelText}
      />
      
      <LoadingSpinner loading={loading} message={loadingMessage} />

    </div>
  );
};
