import React, { useMemo, useState, useRef, useEffect } from 'react';
import { useParams, useSearchParams, useOutletContext } from 'react-router-dom';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { createPortal } from 'react-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, hasPermission, canManageItem, isDirector, isSystemAdmin } from '../services/authStore';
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
import { CustomSelect } from '@/components/common/CustomSelect';

export const DocumentTrackingPage: React.FC = () => {
  const documentTracks = useRealtimeStore(s => s.documentTracks);
  const projects = useRealtimeStore(s => s.projects);
  const addDocumentTrack = useRealtimeStore(s => s.addDocumentTrack);
  const updateDocumentTrack = useRealtimeStore(s => s.updateDocumentTrack);
  const deleteDocumentTrack = useRealtimeStore(s => s.deleteDocumentTrack);
  const fetchAccounting = useRealtimeStore(s => s.fetchAccounting);
  const logActivity = useRealtimeStore(s => s.logActivity);

  const { user } = useAuthStore();
  const { projectId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const outletContext = useOutletContext<any>();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Phân quyền tài chính / hồ sơ
  const isAllowedToManage = hasPermission(user, 'MANAGE_DOCUMENTS') || hasPermission(user, 'CREATE_DOCUMENTS') || isDirector(user) || isSystemAdmin(user);

  // Xác định dự án hiện tại (nếu ở trong trang chi tiết dự án)
  const resolvedProjectCode = useMemo(() => {
    if (!projectId) return '';
    const proj = projects.find(p => p.id === projectId || p.code === projectId);
    return proj ? proj.code : projectId;
  }, [projectId, projects]);

  const isLockedProject = Boolean(resolvedProjectCode);

  const [flowSummary, setFlowSummary] = useState<{ totalValue: number; totalPaid: number; totalRemain: number; overdueCount: number; warningCount: number } | null>(null);
  // Lọc theo dự án ở cấp toàn công ty
  const [filterProjectCode, setFilterProjectCode] = useState<string>(() => {
    return resolvedProjectCode || searchParams.get('project') || 'all';
  });

  useEffect(() => {
    if (resolvedProjectCode) {
      setFilterProjectCode(resolvedProjectCode);
    }
  }, [resolvedProjectCode]);

  // Hồ sơ lịch sử chưa có flowType phải được xác nhận trước khi vào Đầu vào/Đầu ra.
  const [activeMainTab, setActiveMainTab] = useState<'overview' | 'unclassified' | 'input' | 'output'>(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'input' || tabParam === 'output' || tabParam === 'unclassified') return tabParam;
    return 'overview';
  });

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'input' || tabParam === 'output' || tabParam === 'unclassified') {
      setActiveMainTab(tabParam);
    } else if (tabParam === 'overview') {
      setActiveMainTab('overview');
    }
  }, [searchParams]);

  const handleSelectMainTab = (tab: 'overview' | 'unclassified' | 'input' | 'output') => {
    setActiveMainTab(tab);
    const nextParams = new URLSearchParams(searchParams);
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

  // Handlers mở modal tạo mới
  const handleOpenNew = (flow: DocumentFlow) => {
    setModalFlow(flow);
    setEditingDoc(null);
    setIsModalOpen(true);
  };

  const handleEditDoc = (doc: DocumentTrack) => {
    const flow = resolveDocumentFlow(doc);
    setModalFlow(flow);
    setEditingDoc(doc);
    setIsModalOpen(true);
  };

  const handleClassifyDoc = (doc: DocumentTrack, targetFlow: 'input' | 'output') => {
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
        flowClassificationReason: reason,
        flowClassifiedAt: new Date().toISOString(),
        flowClassifiedBy: actor,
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
    await updateDocumentTrack(selectedDetailDoc.id, updatedData);
    // Cập nhật state detail hiện tại để modal render mượt mà
    setSelectedDetailDoc(prev => prev ? ({ ...prev, ...updatedData }) : null);
    logActivity(`Cập nhật hồ sơ [${selectedDetailDoc.contractNo}]: ${versionReason || 'Điều chỉnh đợt chi / checklist / phiên bản'}`, selectedDetailDoc.projectCode || 'COMPANY');
  };

  const handleDeleteDoc = (doc: DocumentTrack) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Xóa hồ sơ',
      message: `Bạn có chắc chắn muốn xóa hồ sơ "${doc.contractNo || doc.contractName}" không? Thao tác này không thể hoàn tác.`,
      isDestructive: true,
      confirmText: 'Xóa vĩnh viễn',
      onConfirm: async () => {
        try {
          await deleteDocumentTrack(doc.id);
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
      await updateDocumentTrack(editingDoc.id, data);
      logActivity(`Cập nhật hồ sơ: ${data.contractNo || editingDoc.contractNo}`, data.projectCode || 'COMPANY');
      triggerToast('Đã cập nhật hồ sơ thành công!', 'success');
    } else {
      await addDocumentTrack(data as any);
      logActivity(`Tạo hồ sơ mới: ${data.contractNo || data.contractName}`, data.projectCode || 'COMPANY');
      triggerToast('Đã thêm hồ sơ mới thành công!', 'success');
    }
  };

  // Xuất Excel theo luồng hiện tại
  const handleExportCurrentExcel = async () => {
    const targetDocs = activeMainTab === 'input' ? inputDocs : (activeMainTab === 'output' ? outputDocs : (activeMainTab === 'unclassified' ? unclassifiedDocs : projectScopedDocs));
    const flowTitle = activeMainTab === 'input' ? 'HO_SO_DAU_VAO' : (activeMainTab === 'output' ? 'HO_SO_DAU_RA' : (activeMainTab === 'unclassified' ? 'HO_SO_CHUA_PHAN_LOAI' : 'HO_SO_TONG_HOP'));

    const data = targetDocs.map((t, idx) => {
      const flow = resolveDocumentFlow(t);
      const val = t.totalAmount ?? t.contractValue ?? 0;
      const paid = t.paidAmount ?? t.prepayAmount ?? 0;
      const remain = Math.max(0, val - paid);
      const dueInfo = calculateDocumentDueInfo(t);

      return {
        'STT': idx + 1,
        'Luồng hồ sơ': flow === 'input' ? 'Đầu vào (Phải trả)' : (flow === 'output' ? 'Đầu ra (Phải thu)' : 'Chưa phân loại'),
        'Mã hồ sơ': t.contractNo || '',
        'Loại chứng từ': t.subType || '',
        'Trích yếu / Nội dung': t.contractName || '',
        'Đối tác / Công ty': t.company || '',
        'Người liên hệ': t.receiverName || '',
        'Số điện thoại': t.phone || '',
        'Dự án': projects.find(p => p.code === t.projectCode)?.name || t.projectCode || '',
        'Số hóa đơn/chứng từ': t.invoiceNo || '',
        'Tổng tiền (VNĐ)': val,
        'Đã thanh toán / Đã thu (VNĐ)': paid,
        'Còn nợ / Còn phải thu (VNĐ)': remain,
        'Ngày lập / Ngày gửi': formatDateDisplay(t.sendDate),
        'Hạn thanh toán': dueInfo.hasDueDate ? formatDateDisplay(t.dueDate) : 'Chưa xác định hạn',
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

  return (
    <div className="flex flex-col flex-1 h-full bg-slate-50 relative overflow-hidden text-slate-800">
      {/* 1. HEADER SECTION (Cấp Công ty hoặc Cấp Dự án) */}
      {!isLockedProject ? (
        <section className="border-b border-slate-200 bg-white px-3 md:px-5 py-2 md:h-13 flex flex-wrap items-center justify-between gap-3 shadow-2xs z-30">
          <div className="flex items-center gap-2">
            <MobileMenuTrigger />
            <div className="w-1 h-5 bg-[#002060] rounded-full shrink-0" />
            <h1 className="text-base md:text-lg text-slate-900 uppercase font-extrabold tracking-wide flex items-center gap-2">
              <span>QUẢN LÝ HỒ SƠ</span>
              <span className="text-slate-400 font-normal text-sm">&gt;</span>
              <span className="text-sm font-semibold text-slate-600 normal-case tracking-normal">
                {activeMainTab === 'unclassified'
                  ? 'Chưa phân loại'
                  : activeMainTab === 'input'
                    ? 'Hồ sơ đầu vào'
                    : activeMainTab === 'output'
                      ? 'Hồ sơ đầu ra'
                      : 'Tổng quan'}
              </span>
            </h1>

            {/* Lọc dự án ở cấp công ty */}
            <div className="hidden sm:flex items-center gap-1.5 ml-4 pl-4 border-l border-slate-200 text-xs">
              <span className="text-slate-500 font-medium">Dự án:</span>
              <CustomSelect
                value={filterProjectCode}
                onChange={e => setFilterProjectCode(e.target.value)}
                className="w-48 text-xs px-2.5 py-1 border border-slate-200 rounded-lg bg-slate-50 focus:bg-white"
              >
                <option value="all">Toàn bộ công ty & Dự án</option>
                <option value="COMPANY">Hồ sơ Văn phòng / Chung</option>
                {projects.map(p => (
                  <option key={p.id} value={p.code}>
                    [{p.code}] {p.name}
                  </option>
                ))}
              </CustomSelect>
            </div>

            {/* Tóm tắt tổng tiền & cảnh báo hạn nằm ngay trên thanh tiêu đề */}
            {activeMainTab !== 'overview' && flowSummary && (
              <div className="hidden lg:flex items-center gap-2 ml-3 pl-3 border-l border-slate-200 text-xs text-slate-600 font-medium whitespace-nowrap">
                {flowSummary.overdueCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                    {flowSummary.overdueCount} quá hạn
                  </span>
                )}
                {flowSummary.warningCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    {flowSummary.warningCount} sắp đến hạn
                  </span>
                )}
                <span>Tổng: <b className="text-slate-900 font-bold">{formatCurrency(flowSummary.totalValue)}</b></span>
                {activeMainTab !== 'unclassified' && (
                  <>
                    <span>| {activeMainTab === 'input' ? 'Đã thanh toán' : 'Đã thu'}: <b className="text-emerald-700 font-mono">{formatCurrency(flowSummary.totalPaid)}</b></span>
                    <span>| {activeMainTab === 'input' ? 'Còn phải trả' : 'Còn phải thu'}: <b className="text-amber-700 font-mono">{formatCurrency(flowSummary.totalRemain)}</b></span>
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

            <ImportExportDropdown
              onImportClick={() => fileInputRef.current?.click()}
              importLabel="Nhập Excel"
              onExportExcel={handleExportCurrentExcel}
              onExportCsv={handleExportCurrentExcel}
              onExportPdf={() => window.print()}
              onExportWord={handleExportCurrentExcel}
            />

            {isAllowedToManage && (
              <button
                type="button"
                onClick={() => handleOpenNew(activeMainTab === 'output' ? 'output' : 'input')}
                className="h-8 px-3 rounded-lg bg-primary text-white font-bold text-xs shadow-2xs cursor-pointer active:scale-95 transition-all shrink-0 flex items-center gap-1"
                title="Thêm hồ sơ mới"
              >
                <span className="material-symbols-outlined text-base">add</span>
                <span>Thêm hồ sơ</span>
              </button>
            )}
          </div>
        </section>
      ) : (
        /* Khi ở trong chi tiết dự án: gắn nút lên thanh project-header-actions */
        portalNode ? createPortal(
          <div className="flex items-center gap-2">
            <ImportExportDropdown
              onImportClick={() => fileInputRef.current?.click()}
              importLabel="Nhập Excel"
              onExportExcel={handleExportCurrentExcel}
              onExportCsv={handleExportCurrentExcel}
              onExportPdf={() => window.print()}
              onExportWord={handleExportCurrentExcel}
            />

            {isAllowedToManage && (
              <div className="flex items-center">
                <CustomSelect
                  value=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'input' || val === 'output' || val === 'unclassified') {
                      handleOpenNew(val as DocumentFlow);
                    }
                  }}
                  className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-700 font-semibold focus:border-primary focus:ring-1 focus:ring-primary shadow-xs cursor-pointer min-w-[140px]"
                >
                  <option value="" disabled>+ Thêm hồ sơ mới...</option>
                  <option value="input">Hồ sơ đầu vào (Phải trả)</option>
                  <option value="output">Hồ sơ đầu ra (Phải thu)</option>
                  <option value="unclassified">Hồ sơ không xác định</option>
                </CustomSelect>
              </div>
            )}
          </div>,
          portalNode
        ) : null
      )}

      {/* MOBILE SEARCH & ACTION BAR (SUB-TOOLBAR LIKE USER'S DESIGN) */}
      {!isLockedProject && (
        <section className="md:hidden border-b border-slate-200 bg-white px-3 py-2 flex items-center justify-between gap-2 relative z-20 shrink-0">
          <div className="flex items-center gap-2 justify-between w-full">
            <div className="relative flex-1 min-w-0">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">
                search
              </span>
              <input
                type="text"
                placeholder="Tìm hồ sơ..."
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
                className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-primary focus:bg-white transition-all h-8"
              />
            </div>

            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImportExcel}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />

            {/* Icon Button 1: Add Document */}
            {isAllowedToManage && (
              <button
                type="button"
                onClick={() => handleOpenNew(activeMainTab === 'output' ? 'output' : 'input')}
                className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-bold flex items-center gap-0.5 shrink-0 cursor-pointer active:scale-95 transition-all shadow-xs"
                title="Thêm hồ sơ mới"
              >
                <span className="material-symbols-outlined text-[16px]">swap_horiz</span>
                <span className="material-symbols-outlined text-xs">expand_more</span>
              </button>
            )}

            {/* Icon Button 2: Import / Export */}
            <div className="shrink-0">
              <ImportExportDropdown
                onImportClick={() => fileInputRef.current?.click()}
                importLabel="Nhập Excel"
                onExportExcel={handleExportCurrentExcel}
                onExportCsv={handleExportCurrentExcel}
                onExportPdf={() => window.print()}
                onExportWord={handleExportCurrentExcel}
                buttonLabel=""
                buttonClassName="!h-8 !px-2 rounded-lg border border-slate-200 bg-white"
              />
            </div>
          </div>
        </section>
      )}



      {/* 3. NỘI DUNG – hiển thị theo tab từ sidebar hoặc overview */}
      {activeMainTab === 'overview' ? (
        <PullToRefresh onRefresh={async () => { await fetchAccounting(); }} className="flex-1 overflow-y-auto">
          <div className="p-0">
            <DocumentOverviewTab
              inputDocs={inputDocs}
              outputDocs={outputDocs}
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
            isLockedProject={isLockedProject}
            onEdit={handleEditDoc}
            onDelete={handleDeleteDoc}
            onViewDetail={handleViewDetailDoc}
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
          defaultProjectCode={resolvedProjectCode || (filterProjectCode !== 'all' ? filterProjectCode : 'COMPANY')}
          lockedProject={isLockedProject}
          onClose={() => setIsModalOpen(false)}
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
