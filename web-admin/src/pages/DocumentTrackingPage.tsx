import { printCurrentView } from '../utils/nativeFileUtils';
import React, { useMemo, useState, useRef, useEffect } from 'react';
import { useParams, useSearchParams, useOutletContext } from 'react-router-dom';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { createPortal } from 'react-dom';
import { useRealtimeStore, getDocumentChildren, getDocumentRollup } from '../services/realtimeStore';
import { useUIStore } from '../services/uiStore';
import { useAuthStore, hasPermission, isDirector, isSystemAdmin } from '../services/authStore';
import { Toast } from '../components/common/Toast';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Modal } from '../components/common/Modal';
import { ImportExportDropdown } from '../components/common/ImportExportDropdown';
import { PullToRefresh } from '../components/common/PullToRefresh';
import { DocumentTrack } from '../types';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import * as XLSX from 'xlsx';

import {
  DocumentFlow,
  resolveDocumentFlow,
  formatCurrency,
  formatDateDisplay,
  calculateDocumentDueInfo
} from './documents/documentConstants';
import { DocumentOverviewTab } from './documents/DocumentOverviewTab';
import { DocumentFlowTable } from './documents/DocumentFlowTable';
import { DocumentFormModal } from './documents/DocumentFormModal';
import { DocumentDetailModal } from './documents/DocumentDetailModal';

export const DocumentTrackingPage: React.FC = () => {
  const documentTracks = useRealtimeStore(s => s.documentTracks);
  const projects = useRealtimeStore(s => s.projects);
  const addDocumentTrack = useRealtimeStore(s => s.addDocumentTrack);
  const updateDocumentTrack = useRealtimeStore(s => s.updateDocumentTrack);
  const deleteDocumentTrack = useRealtimeStore(s => s.deleteDocumentTrack);
  const fetchDocumentTracks = useRealtimeStore(s => s.fetchDocumentTracks);
  const fetchProjects = useRealtimeStore(s => s.fetchProjects);
  const fetchEngineers = useRealtimeStore(s => s.fetchEngineers);
  const fetchAccounting = useRealtimeStore(s => s.fetchAccounting);
  const logActivity = useRealtimeStore(s => s.logActivity);

  const { user } = useAuthStore();
  const isOpsErp = useUIStore(s => s.appThemeMode) === 'ops_erp';
  const { projectId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const outletContext = useOutletContext<any>();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Phân quyền tài chính / hồ sơ đồng bộ chặt với RLS DB
  const canCreateDocs =
    hasPermission(user, 'CREATE_DOCUMENTS') ||
    hasPermission(user, 'MANAGE_DOCUMENTS') ||
    isDirector(user) ||
    isSystemAdmin(user);
  const canEditDocs =
    hasPermission(user, 'EDIT_DOCUMENTS') ||
    hasPermission(user, 'MANAGE_DOCUMENTS') ||
    isDirector(user) ||
    isSystemAdmin(user);
  const canDeleteDocs =
    hasPermission(user, 'DELETE_DOCUMENTS') ||
    hasPermission(user, 'MANAGE_DOCUMENTS') ||
    isDirector(user) ||
    isSystemAdmin(user);
  const isAllowedToManage = canCreateDocs || canEditDocs || canDeleteDocs;

  // Xác định dự án hiện tại (nếu ở trong trang chi tiết dự án)
  const resolvedProjectCode = useMemo(() => {
    if (!projectId) return '';
    const proj = projects.find(p => p.id === projectId || p.code === projectId);
    return proj ? proj.code : projectId;
  }, [projectId, projects]);

  const isLockedProject = Boolean(resolvedProjectCode);

  // Luôn tải danh sách hồ sơ mới nhất từ DB khi mở/F5 trang (tránh kẹt cache localStorage cũ)
  useEffect(() => {
    void fetchDocumentTracks();
    if (useRealtimeStore.getState().projects.length === 0) void fetchProjects();
    if (useRealtimeStore.getState().engineers.length === 0) void fetchEngineers();
  }, [fetchDocumentTracks, fetchProjects, fetchEngineers, resolvedProjectCode]);
  const [showAddDocMenu, setShowAddDocMenu] = useState(false);
  const [showMobileAddDocMenu, setShowMobileAddDocMenu] = useState(false);
  const addDocMenuRef = useRef<HTMLDivElement>(null);
  const mobileAddDocMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (addDocMenuRef.current && !addDocMenuRef.current.contains(target)) {
        setShowAddDocMenu(false);
      }
      if (mobileAddDocMenuRef.current && !mobileAddDocMenuRef.current.contains(target)) {
        setShowMobileAddDocMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [flowSummary, setFlowSummary] = useState<{ totalValue: number; totalPaid: number; totalRemain: number; overdueCount: number; warningCount: number } | null>(null);
  // Lọc theo dự án ở cấp toàn công ty
  const [filterProjectCode, setFilterProjectCode] = useState<string>(() => {
    const projectParam = searchParams.get('project');
    return resolvedProjectCode || (projectParam && projectParam !== 'COMPANY' ? projectParam : 'all');
  });

  useEffect(() => {
    if (resolvedProjectCode) {
      setFilterProjectCode(resolvedProjectCode);
    } else {
      const projectParam = searchParams.get('project');
      if (projectParam) {
        setFilterProjectCode(projectParam === 'COMPANY' ? 'all' : projectParam);
      }
    }
  }, [resolvedProjectCode, searchParams]);

  const highlightParam = (searchParams.get('highlight') || '').trim();

  // Hồ sơ lịch sử chưa có flowType phải được xác nhận trước khi vào Đầu vào/Đầu ra.
  const [activeMainTab, setActiveMainTab] = useState<'overview' | 'unclassified' | 'input' | 'output'>(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'input' || tabParam === 'output' || tabParam === 'unclassified') return tabParam;
    return 'overview';
  });

  const handleSelectMainTab = (tab: 'overview' | 'unclassified' | 'input' | 'output') => {
    setActiveMainTab(tab);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('highlight');
    if (tab === 'overview') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', tab);
    }
    setSearchParams(nextParams, { replace: true });
  };

  // Modal tạo / sửa
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalFlow, setModalFlow] = useState<DocumentFlow>('input');
  const [editingDoc, setEditingDoc] = useState<DocumentTrack | null>(null);
  const [modalParentDoc, setModalParentDoc] = useState<DocumentTrack | null>(null);
  const [classificationDialog, setClassificationDialog] = useState<{
    doc: DocumentTrack;
    targetFlow: 'input' | 'output';
  } | null>(null);
  const [classificationReason, setClassificationReason] = useState('Phân loại lại hồ sơ lịch sử');
  const [isClassifying, setIsClassifying] = useState(false);

  // Modal xem chi tiết 4 tab (Tổng quan, Đợt thanh toán, Checklist, Phiên bản)
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedDetailDoc, setSelectedDetailDoc] = useState<DocumentTrack | null>(null);

  // Modal xác nhận xóa
  const [confirmConfig, setConfirmConfig] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
    isDestructive: false,
    confirmText: 'Xác nhận'
  });

  // Toast
  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' as 'success' | 'info' | 'warning' });
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToastState({ show: true, message, type });
    setTimeout(() => setToastState({ show: false, message: '', type: 'success' }), 3000);
  };

  // Portal gắn nút header khi ở trong dự án
  const [portalNode, setPortalNode] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setPortalNode(document.getElementById('project-header-actions'));
  }, []);

  // Lọc danh sách theo dự án hiện tại (nếu có khóa hoặc đang chọn)
  const projectScopedDocs = useMemo(() => {
    return documentTracks.filter(doc => {
      if (isLockedProject) {
        return doc.projectCode === resolvedProjectCode;
      }
      if (filterProjectCode !== 'all') {
        if (filterProjectCode === 'COMPANY') {
          return !doc.projectCode || doc.projectCode === 'COMPANY';
        }
        return doc.projectCode === filterProjectCode;
      }
      return true;
    });
  }, [documentTracks, isLockedProject, resolvedProjectCode, filterProjectCode]);

  // Phân tách thành 2 luồng: Đầu vào & Đầu ra
  const inputDocs = useMemo(() => {
    return projectScopedDocs.filter(d => resolveDocumentFlow(d) === 'input');
  }, [projectScopedDocs]);

  const outputDocs = useMemo(() => {
    return projectScopedDocs.filter(d => resolveDocumentFlow(d) === 'output');
  }, [projectScopedDocs]);

  const unclassifiedDocs = useMemo(() => {
    return projectScopedDocs.filter(d => resolveDocumentFlow(d) === 'unclassified');
  }, [projectScopedDocs]);

  const highlightedDoc = useMemo(() => {
    if (!highlightParam) return null;
    const q = highlightParam.toLowerCase();
    const pool = projectScopedDocs.length > 0 ? projectScopedDocs : documentTracks;
    return (
      pool.find(
        d =>
          (d.contractNo || '').trim().toLowerCase() === q ||
          (d.contractName || '').trim().toLowerCase() === q
      ) ||
      pool.find(
        d =>
          (d.contractNo || '').toLowerCase().includes(q) ||
          (d.contractName || '').toLowerCase().includes(q)
      ) ||
      null
    );
  }, [highlightParam, projectScopedDocs, documentTracks]);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'input' || tabParam === 'output' || tabParam === 'unclassified') {
      setActiveMainTab(tabParam);
      return;
    }
    if (highlightParam && highlightedDoc) {
      setActiveMainTab(resolveDocumentFlow(highlightedDoc));
      return;
    }
    setActiveMainTab('overview');
  }, [searchParams, highlightParam, highlightedDoc]);

  // Handlers mở modal tạo mới
  const handleOpenNew = (flow: DocumentFlow) => {
    if (!canCreateDocs) {
      triggerToast('Bạn chưa được cấp quyền Tạo mới hồ sơ (CREATE_DOCUMENTS).', 'warning');
      return;
    }
    setModalFlow(flow);
    setEditingDoc(null);
    setModalParentDoc(null);
    setIsModalOpen(true);
  };

  const handleAddBatch = (parentDoc: DocumentTrack) => {
    if (!canCreateDocs) {
      triggerToast('Bạn chưa được cấp quyền Tạo mới hồ sơ (CREATE_DOCUMENTS).', 'warning');
      return;
    }
    setModalFlow(resolveDocumentFlow(parentDoc));
    setEditingDoc(null);
    setModalParentDoc(parentDoc);
    setIsModalOpen(true);
  };

  const handleDetachBatch = async (batchDoc: DocumentTrack) => {
    if (!canEditDocs) {
      triggerToast('Bạn chưa được cấp quyền Sửa hồ sơ (EDIT_DOCUMENTS).', 'warning');
      return;
    }
    if (!window.confirm(`Tách "${batchDoc.contractName}" thành hồ sơ độc lập?`)) return;
    try {
      await updateDocumentTrack(batchDoc.id, { parentId: null, batchNo: null });
      logActivity(`Tách đợt thành hồ sơ độc lập: ${batchDoc.contractNo || batchDoc.contractName}`, batchDoc.projectCode || 'COMPANY');
      triggerToast('Đã tách thành hồ sơ độc lập.', 'success');
    } catch (err: any) {
      triggerToast('Lỗi khi tách đợt: ' + (err.message || 'Xin thử lại'), 'warning');
    }
  };

  const handleMergeIntoParent = async (sourceDocs: DocumentTrack[], targetParent: DocumentTrack) => {
    if (!canEditDocs) {
      const msg = 'Bạn chưa được cấp quyền Sửa hồ sơ (EDIT_DOCUMENTS).';
      triggerToast(msg, 'warning');
      throw new Error(msg);
    }
    const existingChildren = getDocumentChildren(documentTracks, targetParent.id);
    let nextNo = existingChildren.reduce((m, c) => Math.max(m, Number(c.batchNo || 0)), 0) + 1;
    const targetFlow = resolveDocumentFlow(targetParent);
    for (const src of sourceDocs) {
      await updateDocumentTrack(src.id, {
        parentId: targetParent.id,
        batchNo: nextNo,
        flowType: targetFlow,
        projectCode: targetParent.projectCode || 'COMPANY',
        company: targetParent.company || src.company,
        subType: targetParent.subType || src.subType,
      });
      nextNo += 1;
    }
    logActivity(
      `Gộp ${sourceDocs.length} hồ sơ vào hồ sơ chính [${targetParent.contractNo || targetParent.contractName}]`,
      targetParent.projectCode || 'COMPANY'
    );
    triggerToast(`Đã gộp ${sourceDocs.length} hồ sơ vào "${targetParent.contractName}".`, 'success');
  };

  const handleEditDoc = (doc: DocumentTrack) => {
    if (!canEditDocs) {
      triggerToast('Bạn chưa được cấp quyền Sửa hồ sơ (EDIT_DOCUMENTS).', 'warning');
      return;
    }
    const flow = resolveDocumentFlow(doc);
    setModalFlow(flow);
    setEditingDoc(doc);
    setModalParentDoc(null);
    setIsModalOpen(true);
  };

  const handleClassifyDoc = (doc: DocumentTrack, targetFlow: 'input' | 'output') => {
    if (!canEditDocs) {
      triggerToast('Bạn chưa được cấp quyền Sửa hồ sơ (EDIT_DOCUMENTS).', 'warning');
      return;
    }
    setClassificationReason('Phân loại lại hồ sơ lịch sử');
    setClassificationDialog({ doc, targetFlow });
  };

  const submitClassification = async () => {
    if (!classificationDialog) return;
    const { doc, targetFlow } = classificationDialog;
    const targetLabel = targetFlow === 'input' ? 'Hồ sơ đầu vào (phải trả)' : 'Hồ sơ đầu ra (phải thu)';
    const reason = classificationReason.trim() || 'Phân loại lại hồ sơ lịch sử';

    try {
      setIsClassifying(true);
      const actor = user?.name || user?.username || 'Người dùng';
      await updateDocumentTrack(doc.id, {
        flowType: targetFlow,
        side: targetFlow === 'input' ? 'Bên trả' : 'Bên nhận'
      });
      logActivity(
        `Phân loại hồ sơ ${doc.contractNo || doc.contractName}: Chưa phân loại → ${targetFlow === 'input' ? 'Đầu vào' : 'Đầu ra'}. Lý do: ${reason}`,
        doc.projectCode || 'COMPANY'
      );
      triggerToast(`Đã chuyển hồ sơ sang ${targetLabel}.`, 'success');
      setClassificationDialog(null);
    } catch (err: any) {
      triggerToast(`Không thể phân loại hồ sơ: ${err?.message || 'Xin thử lại'}`, 'warning');
    } finally {
      setIsClassifying(false);
    }
  };

  const handleViewDetailDoc = (doc: DocumentTrack) => {
    setSelectedDetailDoc(doc);
    setIsDetailModalOpen(true);
  };

  const handleUpdateFromDetail = async (updatedData: Partial<DocumentTrack>, versionReason?: string) => {
    if (!selectedDetailDoc) return;
    if (!canEditDocs) {
      triggerToast('Bạn chưa được cấp quyền Sửa hồ sơ (EDIT_DOCUMENTS).', 'warning');
      throw new Error('Bạn chưa được cấp quyền Sửa hồ sơ (EDIT_DOCUMENTS).');
    }
    await updateDocumentTrack(selectedDetailDoc.id, updatedData);
    // Cập nhật state detail hiện tại để modal render mượt mà
    setSelectedDetailDoc(prev => prev ? ({ ...prev, ...updatedData }) : null);
    logActivity(`Cập nhật hồ sơ [${selectedDetailDoc.contractNo}]: ${versionReason || 'Điều chỉnh đợt chi / checklist / phiên bản'}`, selectedDetailDoc.projectCode || 'COMPANY');
  };

  const handleDeleteDoc = (doc: DocumentTrack) => {
    if (!canDeleteDocs) {
      triggerToast('Bạn chưa được cấp quyền Xóa hồ sơ (DELETE_DOCUMENTS).', 'warning');
      return;
    }
    const childBatches = getDocumentChildren(documentTracks, doc.id);
    const hasBatches = childBatches.length > 0;
    setConfirmConfig({
      isOpen: true,
      title: hasBatches ? `Xóa hồ sơ chính & ${childBatches.length} đợt con` : 'Xóa hồ sơ',
      message: hasBatches
        ? `Hồ sơ "${doc.contractNo || doc.contractName}" đang có ${childBatches.length} đợt con. Xóa cả ${childBatches.length} đợt? Thao tác này không thể hoàn tác.`
        : `Bạn có chắc chắn muốn xóa hồ sơ "${doc.contractNo || doc.contractName}" không? Thao tác này không thể hoàn tác.`,
      isDestructive: true,
      confirmText: hasBatches ? `Xóa cả ${childBatches.length} đợt` : 'Xóa vĩnh viễn',
      onConfirm: async () => {
        try {
          await deleteDocumentTrack(doc.id, hasBatches ? { deleteChildren: true } : undefined);
          logActivity(`Đã xóa hồ sơ: ${doc.contractNo || doc.contractName}`, doc.projectCode || 'COMPANY');
          triggerToast('Đã xóa hồ sơ thành công!', 'success');
        } catch (err: any) {
          triggerToast('Lỗi khi xóa hồ sơ: ' + (err.message || 'Xin thử lại'), 'warning');
        } finally {
          setConfirmConfig(prev => ({ ...prev, isOpen: false }));
        }
      }
    });
  };

  const handleSaveDoc = async (data: Partial<DocumentTrack>) => {
    if (editingDoc) {
      if (!canEditDocs) {
        const msg = 'Bạn chưa được cấp quyền Sửa hồ sơ (EDIT_DOCUMENTS).';
        triggerToast(msg, 'warning');
        throw new Error(msg);
      }
      await updateDocumentTrack(editingDoc.id, data);
      logActivity(`Cập nhật hồ sơ: ${data.contractNo || editingDoc.contractNo}`, data.projectCode || 'COMPANY');
      triggerToast('Đã cập nhật hồ sơ thành công!', 'success');
    } else {
      if (!canCreateDocs) {
        const msg = 'Bạn chưa được cấp quyền Tạo mới hồ sơ (CREATE_DOCUMENTS).';
        triggerToast(msg, 'warning');
        throw new Error(msg);
      }
      await addDocumentTrack(data as any);
      logActivity(`Tạo hồ sơ mới: ${data.contractNo || data.contractName}`, data.projectCode || 'COMPANY');
      triggerToast('Đã thêm hồ sơ mới thành công!', 'success');
    }
  };

  // Xuất Excel theo luồng hiện tại (1 dòng tổng hợp cho hồ sơ chính + các dòng đợt con ngay dưới)
  const handleExportCurrentExcel = async () => {
    const targetDocs = activeMainTab === 'input' ? inputDocs : (activeMainTab === 'output' ? outputDocs : (activeMainTab === 'unclassified' ? unclassifiedDocs : projectScopedDocs));
    const flowTitle = activeMainTab === 'input' ? 'HO_SO_DAU_VAO' : (activeMainTab === 'output' ? 'HO_SO_DAU_RA' : (activeMainTab === 'unclassified' ? 'HO_SO_CHUA_PHAN_LOAI' : 'HO_SO_TONG_HOP'));

    const targetIdSet = new Set(targetDocs.map(d => d.id));
    const topParents = targetDocs.filter(d => !d.parentId || !targetIdSet.has(d.parentId));
    const orderedRows: Array<{ doc: DocumentTrack; parentRef?: DocumentTrack; childCount?: number }> = [];
    topParents.forEach(parent => {
      const children = getDocumentChildren(targetDocs, parent.id);
      orderedRows.push({ doc: parent, childCount: children.length });
      children.forEach(child => {
        orderedRows.push({ doc: child, parentRef: parent });
      });
    });

    const data = orderedRows.map(({ doc: t, parentRef, childCount }, idx) => {
      const flow = resolveDocumentFlow(t);
      const isParentWithChildren = !parentRef && (childCount || 0) > 0;
      const rollup = isParentWithChildren ? getDocumentRollup(t, targetDocs) : null;
      const val = rollup ? rollup.contractAmount : (t.totalAmount ?? t.contractValue ?? 0);
      const paid = rollup ? rollup.paid : (t.paidAmount ?? t.prepayAmount ?? 0);
      const remain = rollup ? rollup.remaining : Math.max(0, val - paid);
      const dueDoc = rollup?.effectiveDueDate ? { ...t, dueDate: rollup.effectiveDueDate } : t;
      const dueInfo = calculateDocumentDueInfo(dueDoc);

      return {
        'STT': idx + 1,
        'Hồ sơ chính': parentRef ? (parentRef.contractNo || parentRef.contractName || '') : 'Hồ sơ chính',
        'Đợt': parentRef ? `Đợt ${t.batchNo ?? ''}` : (isParentWithChildren ? `Tổng (${childCount} đợt)` : '-'),
        'Luồng hồ sơ': flow === 'input' ? 'Đầu vào (Phải trả)' : (flow === 'output' ? 'Đầu ra (Phải thu)' : 'Chưa phân loại'),
        'Mã hồ sơ': t.contractNo || '',
        'Loại chứng từ': t.subType || '',
        'Trích yếu / Nội dung': parentRef ? `  ↳ ${t.contractName || ''}` : (t.contractName || ''),
        'Đối tác / Công ty': t.company || '',
        'Người liên hệ': t.receiverName || '',
        'Số điện thoại': t.phone || '',
        'Dự án': projects.find(p => p.code === t.projectCode)?.name || t.projectCode || '',
        'Số hóa đơn/chứng từ': t.invoiceNo || '',
        'Tổng tiền (VNĐ)': val,
        'Đã thanh toán / Đã thu (VNĐ)': paid,
        'Còn nợ / Còn phải thu (VNĐ)': remain,
        'Ngày lập / Ngày gửi': formatDateDisplay(t.sendDate),
        'Hạn thanh toán': dueInfo.hasDueDate ? formatDateDisplay(dueDoc.dueDate) : 'Chưa xác định hạn',
        'Tình trạng hạn': dueInfo.text,
        'Ngày thực tế': formatDateDisplay(t.actualPaymentDate),
        'Trạng thái quy trình': t.docStatus || '',
        'Trạng thái thanh toán': t.paymentStatus || '',
        'Ghi chú': t.notes || ''
      };
    });

    if (data.length === 0) {
      triggerToast('Không có dữ liệu hồ sơ để xuất!', 'warning');
      return;
    }

    await exportToStyledExcel({
      fileName: `${flowTitle}_${new Date().toISOString().split('T')[0]}.xlsx`,
      sheetName: 'DanhSachHoSo',
      title: activeMainTab === 'input'
        ? 'BẢNG THEO DÕI HỒ SƠ ĐẦU VÀO (CÔNG TY PHẢI TRẢ TIỀN)'
        : (activeMainTab === 'output'
          ? 'BẢNG THEO DÕI HỒ SƠ ĐẦU RA (THU TIỀN TỪ KHÁCH HÀNG / CĐT)'
          : (activeMainTab === 'unclassified' ? 'BẢNG HỒ SƠ CHƯA PHÂN LOẠI – CẦN XÁC NHẬN LUỒNG' : 'BẢNG THEO DÕI TOÀN BỘ HỒ SƠ DỰ ÁN & CÔNG TY')),
      data
    });
  };

  // Nhập file Excel (giữ lại khả năng tương thích)
  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1 });

        let importCount = 0;
        rows.slice(1).forEach((row) => {
          if (!row || !row[2]) return;
          addDocumentTrack({
            contractNo: String(row[1] || `HD-${Date.now().toString().slice(-6)}`),
            contractName: String(row[2] || 'Hồ sơ nhập'),
            projectCode: resolvedProjectCode || String(row[3] || 'COMPANY'),
            company: String(row[4] || ''),
            receiverName: String(row[5] || ''),
            phone: String(row[6] || ''),
            sendDate: new Date().toISOString().split('T')[0],
            dueDate: null, // MẶC ĐỊNH LƯU NULL, KHÔNG TỰ ĐIỀN HÔM NAY
            totalAmount: Number(row[10]) || 0,
            contractValue: Number(row[10]) || 0,
            paidAmount: Number(row[11]) || 0,
            prepayAmount: Number(row[11]) || 0,
            docStatus: String(row[12] || 'Nháp'),
            flowType: activeMainTab === 'output' ? 'output' : (activeMainTab === 'input' ? 'input' : 'unclassified')
          } as any);
          importCount++;
        });

        triggerToast(`Đã nhập thành công ${importCount} hồ sơ từ file Excel!`, 'success');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } catch (err: any) {
        triggerToast('Lỗi phân tích Excel: ' + err.message, 'warning');
      }
    };
    reader.readAsBinaryString(file);
  };

  const renderDocumentHeaderActions = (options?: {
    menuRightClass?: string;
    wrapperPaddingClass?: string;
  }) => {
    const menuRightClass = options?.menuRightClass || 'right-0';
    const wrapperPaddingClass = options?.wrapperPaddingClass || '';

    return (
      <>
        <ImportExportDropdown
          onImportClick={() => fileInputRef.current?.click()}
          importLabel="Nhập Excel"
          onExportExcel={handleExportCurrentExcel}
          onExportCsv={handleExportCurrentExcel}
          onExportPdf={() => printCurrentView()}
          onExportWord={handleExportCurrentExcel}
        />

        {canCreateDocs && (
          <div className={`relative shrink-0 ${wrapperPaddingClass} no-drag-region electron-no-drag`} ref={addDocMenuRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowAddDocMenu(v => !v);
              }}
              className="h-8 px-3 rounded-lg bg-primary text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:opacity-95 transition-opacity cursor-pointer shrink-0 no-drag-region electron-no-drag"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              <span>Thêm hồ sơ mới</span>
              <span className="material-symbols-outlined text-[14px]">expand_more</span>
            </button>
            {showAddDocMenu && (
              <div
                onMouseDown={(e) => e.stopPropagation()}
                className={`absolute ${menuRightClass} top-full mt-1.5 z-[99999] w-56 rounded-xl border border-slate-200 bg-white p-1 shadow-md animate-in fade-in zoom-in duration-100 no-drag-region electron-no-drag`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowAddDocMenu(false);
                    handleOpenNew('input' as DocumentFlow);
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-amber-700 hover:bg-amber-50 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px] text-amber-600">file_download</span>
                  <span>Hồ sơ đầu vào (Phải trả)</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowAddDocMenu(false);
                    handleOpenNew('output' as DocumentFlow);
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-emerald-700 hover:bg-emerald-50 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px] text-emerald-600">file_upload</span>
                  <span>Hồ sơ đầu ra (Phải thu)</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowAddDocMenu(false);
                    handleOpenNew('unclassified' as DocumentFlow);
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors border-t border-slate-100 mt-1 pt-1.5"
                >
                  <span className="material-symbols-outlined text-[18px] text-slate-500">help_outline</span>
                  <span>Hồ sơ không xác định</span>
                </button>
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  return (
    <div className="flex flex-col flex-1 h-full bg-slate-50 relative overflow-hidden text-slate-800">
      {/* 1. HEADER SECTION (Cấp Công ty hoặc Cấp Dự án) */}
      {!isLockedProject ? (
        <section className="border-b border-slate-200 bg-white pl-3 pr-28 md:px-6 md:pr-14 py-2 md:h-13 flex flex-wrap items-center justify-between gap-3 shadow-2xs z-30 relative no-drag-region electron-no-drag">
          <div className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
            <MobileMenuTrigger />
            <span className="page-title text-xs sm:text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 shrink-0">
              QUẢN LÝ HỒ SƠ
            </span>
            <span className="text-slate-500 font-normal text-xs sm:text-sm shrink-0">&gt;</span>
            <span className="text-xs sm:text-sm md:text-base font-bold text-slate-700 truncate min-w-0">
              {activeMainTab === 'unclassified'
                ? 'Chưa phân loại'
                : activeMainTab === 'input'
                  ? 'Hồ sơ đầu vào'
                  : activeMainTab === 'output'
                    ? 'Hồ sơ đầu ra'
                    : 'Tổng quan'}
            </span>

            {/* Tóm tắt tổng tiền & cảnh báo hạn nằm ngay trên thanh tiêu đề */}
            {activeMainTab !== 'overview' && flowSummary && (
              <div className="hidden lg:flex items-center gap-2 ml-3 pl-3 border-l border-slate-200 text-xs text-slate-600 font-medium whitespace-nowrap">
                {flowSummary.overdueCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                    {flowSummary.overdueCount} quá hạn
                  </span>
                )}
                {flowSummary.warningCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    {flowSummary.warningCount} sắp đến hạn
                  </span>
                )}
                <span>Tổng: <b className="text-slate-900 font-bold">{formatCurrency(flowSummary.totalValue)}</b></span>
                {activeMainTab !== 'unclassified' && (
                  <>
                    <span>| {activeMainTab === 'input' ? 'Đã thanh toán' : 'Đã thu'}: <b className="text-emerald-700 font-sans tabular-nums">{formatCurrency(flowSummary.totalPaid)}</b></span>
                    <span>| {activeMainTab === 'input' ? 'Còn phải trả' : 'Còn phải thu'}: <b className="text-amber-700 font-sans tabular-nums">{formatCurrency(flowSummary.totalRemain)}</b></span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="hidden md:flex items-center gap-1.5 shrink-0 ml-auto">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImportExcel}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />

            <div id="doc-header-toolbar" className="hidden md:flex items-center gap-2" />

            {activeMainTab !== 'overview' &&
              renderDocumentHeaderActions({ menuRightClass: 'right-12', wrapperPaddingClass: 'pr-12' })}
          </div>
        </section>
      ) : (
        /* Khi ở trong chi tiết dự án: gắn nút lên thanh project-header-actions (Chỉ ở Desktop >= 768px) */
        portalNode && typeof window !== 'undefined' && window.innerWidth >= 768 ? createPortal(
          <div className="flex items-center gap-2">
            <div id="doc-header-toolbar" className="hidden md:flex items-center gap-2" />

            {activeMainTab !== 'overview' && renderDocumentHeaderActions()}
          </div>,
          portalNode
        ) : null
      )}

      {isOpsErp && (
        <div className="hidden md:flex ui-tab-bar px-4 border-[#D4D4D8] shrink-0">
          {([
            { key: 'overview', label: 'Tổng quan', icon: 'analytics' },
            { key: 'output', label: 'Đầu ra', icon: 'outbound' },
            { key: 'input', label: 'Đầu vào', icon: 'move_to_inbox' },
            { key: 'unclassified', label: 'Chưa phân loại', icon: 'help_outline' },
          ] as const).map((t) => {
            const isTabActive = activeMainTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleSelectMainTab(t.key)}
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

      {/* MOBILE SINGLE ROW SUB-TOOLBAR (Shown for non-overview tabs) */}
      {activeMainTab !== 'overview' && (
        <section className="md:hidden w-full bg-white border-b border-slate-200 px-3 py-2 flex items-center justify-between gap-1.5 relative z-30 shrink-0 select-none">
          {/* 1. Search Input */}
          <div className="relative flex-1 min-w-0">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">
              search
            </span>
            <input
              type="text"
              placeholder="Tìm mã, trích yếu, số HĐ..."
              value={searchParams.get('q') || ''}
              onChange={(e) => {
                const q = e.target.value;
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  if (q) next.set('q', q);
                  else next.delete('q');
                  return next;
                });
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-md pl-8 pr-7 py-1 text-xs font-medium focus:outline-none focus:border-[#002060] focus:bg-white transition-all h-9"
            />
            {searchParams.get('q') && (
              <button
                type="button"
                onClick={() => {
                  setSearchParams((prev) => {
                    const next = new URLSearchParams(prev);
                    next.delete('q');
                    return next;
                  });
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            )}
          </div>

          {/* 2. Filter Button */}
          <button
            type="button"
            onClick={() => {
              // Focus search or filter
            }}
            className="h-9 px-2.5 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:opacity-90 transition-all shadow-2xs"
          >
            <span className="material-symbols-outlined text-sm">tune</span>
            <span>Lọc</span>
          </button>

          {/* Hidden File Input for Excel Import */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImportExcel}
            accept=".xlsx,.xls,.csv"
            className="hidden"
          />

          {/* 3. Import / Export Dropdown (Icon Only) */}
          <ImportExportDropdown
            onImportClick={() => fileInputRef.current?.click()}
            importLabel="Nhập Excel"
            onExportExcel={handleExportCurrentExcel}
            onExportCsv={handleExportCurrentExcel}
            onExportPdf={() => printCurrentView()}
            onExportWord={handleExportCurrentExcel}
            buttonLabel=""
            buttonClassName="!h-9 !px-2 rounded-md border border-slate-200 bg-white shadow-2xs"
          />

          {/* 4. Add Document Button (Icon + Chevron) */}
          {canCreateDocs && (
            <div className="relative shrink-0" ref={mobileAddDocMenuRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMobileAddDocMenu(v => !v);
                }}
                className="h-8 px-2.5 rounded-lg bg-primary text-white text-xs font-semibold inline-flex items-center justify-center gap-0.5 shrink-0 hover:opacity-95 transition-opacity cursor-pointer"
                title="Thêm hồ sơ mới"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                <span className="material-symbols-outlined text-[14px]">expand_more</span>
              </button>

              {showMobileAddDocMenu && (
                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  className="absolute right-0 top-full mt-1.5 z-[99999] w-60 rounded-xl border border-slate-200 bg-white p-1 shadow-md animate-in fade-in zoom-in duration-100"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowMobileAddDocMenu(false);
                      handleOpenNew('input' as DocumentFlow);
                    }}
                    className="w-full flex items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-bold text-amber-700 hover:bg-amber-50 cursor-pointer transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px] text-amber-600">file_download</span>
                    <span>Hồ sơ đầu vào (Phải trả)</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowMobileAddDocMenu(false);
                      handleOpenNew('output' as DocumentFlow);
                    }}
                    className="w-full flex items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-bold text-emerald-700 hover:bg-emerald-50 cursor-pointer transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px] text-emerald-600">file_upload</span>
                    <span>Hồ sơ đầu ra (Phải thu)</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowMobileAddDocMenu(false);
                      handleOpenNew('unclassified' as DocumentFlow);
                    }}
                    className="w-full flex items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors border-t border-slate-100 mt-1 pt-1.5"
                  >
                    <span className="material-symbols-outlined text-[18px] text-slate-500">help_outline</span>
                    <span>Hồ sơ không xác định</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}



      {/* 3. NỘI DUNG – hiển thị theo tab từ sidebar hoặc overview */}
      {activeMainTab === 'overview' ? (
        <PullToRefresh onRefresh={async () => { await Promise.all([fetchDocumentTracks(), fetchAccounting(true)]); }} className="flex-1 w-full min-w-0 overflow-y-auto overflow-x-hidden">
          <div className="p-0 w-full min-w-0">
            <DocumentOverviewTab
              inputDocs={inputDocs}
              outputDocs={outputDocs}
              isLockedProject={isLockedProject}
              lockedProjectCode={resolvedProjectCode}
              externalSearchQuery={(searchParams.get('q') || '').trim()}
              onSelectTab={(tab) => handleSelectMainTab(tab)}
              onViewDetail={handleViewDetailDoc}
            />
          </div>
        </PullToRefresh>
      ) : (
        <div className="flex-1 overflow-hidden flex flex-col min-h-0">
          <DocumentFlowTable
            onSummaryChange={setFlowSummary}
            flow={activeMainTab as DocumentFlow}
            documents={activeMainTab === 'input' ? inputDocs : (activeMainTab === 'output' ? outputDocs : unclassifiedDocs)}
            highlightTerm={highlightParam || (searchParams.get('q') || '').trim()}
            isLockedProject={isLockedProject}
            onEdit={handleEditDoc}
            onDelete={handleDeleteDoc}
            onViewDetail={handleViewDetailDoc}
            onAddBatch={handleAddBatch}
            onDetachBatch={handleDetachBatch}
            onMergeIntoParent={handleMergeIntoParent}
            triggerToast={triggerToast}
            onOpenNew={() => handleOpenNew(activeMainTab as DocumentFlow)}
            onExportExcel={handleExportCurrentExcel}
            isAllowedToManage={isAllowedToManage}
            onClassify={handleClassifyDoc}
          />
        </div>
      )}

      {/* 4. MODAL CHI TIẾT 4 TAB (TỔNG QUAN, ĐỢT CHI, CHECKLIST, PHIÊN BẢN) */}
      {isDetailModalOpen && selectedDetailDoc && (
        <DocumentDetailModal
          isOpen={isDetailModalOpen}
          documentData={selectedDetailDoc}
          onClose={() => {
            setIsDetailModalOpen(false);
            setSelectedDetailDoc(null);
          }}
          onUpdate={handleUpdateFromDetail}
          triggerToast={triggerToast}
        />
      )}

      {/* 5. MODAL FORM TẠO/SỬA HỒ SƠ */}
      {isModalOpen && (
        <DocumentFormModal
          isOpen={isModalOpen}
          flow={modalFlow}
          documentData={editingDoc}
          parentDoc={modalParentDoc}
          defaultProjectCode={resolvedProjectCode || (filterProjectCode !== 'all' ? filterProjectCode : 'COMPANY')}
          lockedProject={isLockedProject}
          onClose={() => {
            setIsModalOpen(false);
            setModalParentDoc(null);
          }}
          onSave={handleSaveDoc}
          triggerToast={triggerToast}
        />
      )}

      <Modal
        isOpen={!!classificationDialog}
        onClose={() => !isClassifying && setClassificationDialog(null)}
        title="Xác nhận phân loại hồ sơ"
        icon="rule"
        size="md"
      >
        {classificationDialog && (() => {
          const { doc, targetFlow } = classificationDialog;
          const hasFinancialActivity = Number(doc.paidAmount ?? doc.prepayAmount ?? 0) > 0;
          const targetLabel = targetFlow === 'input' ? 'Hồ sơ đầu vào (phải trả)' : 'Hồ sơ đầu ra (phải thu)';
          const renderDocumentHeaderActions = (options?: {
    menuRightClass?: string;
    wrapperPaddingClass?: string;
  }) => {
    const menuRightClass = options?.menuRightClass || 'right-0';
    const wrapperPaddingClass = options?.wrapperPaddingClass || '';

    return (
      <>
        <ImportExportDropdown
          onImportClick={() => fileInputRef.current?.click()}
          importLabel="Nhập Excel"
          onExportExcel={handleExportCurrentExcel}
          onExportCsv={handleExportCurrentExcel}
          onExportPdf={() => printCurrentView()}
          onExportWord={handleExportCurrentExcel}
        />

        {canCreateDocs && (
          <div className={`relative shrink-0 ${wrapperPaddingClass} no-drag-region electron-no-drag`} ref={addDocMenuRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowAddDocMenu(v => !v);
              }}
              className="h-8 px-3 rounded-lg bg-primary text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:opacity-95 transition-opacity cursor-pointer shrink-0 no-drag-region electron-no-drag"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              <span>Thêm hồ sơ mới</span>
              <span className="material-symbols-outlined text-[14px]">expand_more</span>
            </button>
            {showAddDocMenu && (
              <div
                onMouseDown={(e) => e.stopPropagation()}
                className={`absolute ${menuRightClass} top-full mt-1.5 z-[99999] w-56 rounded-xl border border-slate-200 bg-white p-1 shadow-md animate-in fade-in zoom-in duration-100 no-drag-region electron-no-drag`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowAddDocMenu(false);
                    handleOpenNew('input' as DocumentFlow);
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-amber-700 hover:bg-amber-50 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px] text-amber-600">file_download</span>
                  <span>Hồ sơ đầu vào (Phải trả)</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowAddDocMenu(false);
                    handleOpenNew('output' as DocumentFlow);
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-emerald-700 hover:bg-emerald-50 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px] text-emerald-600">file_upload</span>
                  <span>Hồ sơ đầu ra (Phải thu)</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowAddDocMenu(false);
                    handleOpenNew('unclassified' as DocumentFlow);
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors border-t border-slate-100 mt-1 pt-1.5"
                >
                  <span className="material-symbols-outlined text-[18px] text-slate-500">help_outline</span>
                  <span>Hồ sơ không xác định</span>
                </button>
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  return (
            <div className="space-y-4">
              <div className="text-sm text-slate-700 leading-6">
                Xác nhận chuyển <strong>{doc.contractNo || doc.contractName || 'hồ sơ này'}</strong> sang <strong className="text-primary">{targetLabel}</strong>.
              </div>
              {hasFinancialActivity && (
                <div className="border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Hồ sơ đã có phát sinh tiền. Thao tác này chỉ đổi luồng hiển thị, không điều chỉnh số tiền hoặc các đợt thanh toán.
                </div>
              )}
              <label className="block text-xs font-bold text-slate-700">
                Lý do phân loại
                <textarea
                  value={classificationReason}
                  onChange={event => setClassificationReason(event.target.value)}
                  rows={3}
                  disabled={isClassifying}
                  className="mt-1.5 w-full resize-y rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:bg-slate-100"
                  placeholder="Nhập lý do để lưu vào nhật ký hoạt động"
                />
              </label>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setClassificationDialog(null)}
                  disabled={isClassifying}
                  className="rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >Hủy</button>
                <button
                  type="button"
                  onClick={submitClassification}
                  disabled={isClassifying}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-60"
                >{isClassifying ? 'Đang lưu...' : 'Xác nhận phân loại'}</button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* 5. MODAL XÁC NHẬN XÓA */}
      <ConfirmModal
        isOpen={confirmConfig.isOpen}
        title={confirmConfig.title}
        message={confirmConfig.message}
        onConfirm={confirmConfig.onConfirm}
        onClose={() => setConfirmConfig(prev => ({ ...prev, isOpen: false }))}
        isDestructive={confirmConfig.isDestructive}
        confirmText={confirmConfig.confirmText}
      />

      {/* 6. TOAST THÔNG BÁO */}
      <Toast
        show={toastState.show}
        message={toastState.message}
        type={toastState.type}
        onClose={() => setToastState(prev => ({ ...prev, show: false }))}
      />
    </div>
  );
};
