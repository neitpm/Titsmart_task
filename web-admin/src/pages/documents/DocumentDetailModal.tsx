import React, { useState, useMemo } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  CreditCard,
  Eye,
  History,
  Hourglass,
  Layers,
  Paperclip,
  PenLine,
  Plus,
  Pencil,
  Receipt,
  Save,
  SlidersHorizontal,
  Trash2,
  Unlink,
  Upload,
  Wallet,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { CustomSelect } from '@/components/common/CustomSelect';
import { BeforeAfterDiffCard, StatusTransitionPill } from '@/components/common/EnterpriseModalBlocks';
import { useUIStore } from '@/services/uiStore';
import { FileUpload } from '@/components/common/FileUpload';
import { uploadAttachment } from '@/utils/fileUploadHelper';
import {
  DocumentTrack,
  DocumentVersion,
  DocumentPaymentInstallment,
  DocumentChecklistItem
} from '@/types';
import { useAuthStore, isDirector, isCompanyAdmin } from '@/services/authStore';
import { getUserRankLevel } from '@/utils/taskPermission';
import { useRealtimeStore, getDocumentChildren, getDocumentRollup } from '@/services/realtimeStore';
import { pushToUsers } from '@/services/notificationDispatchService';
import { DocumentFormModal } from './DocumentFormModal';
import {
  DocumentFlow,
  formatCurrency,
  formatDateDisplay,
  formatDateTimeDisplay,
  calculateDocumentDueInfo,
  generateDefaultChecklist
} from './documentConstants';

interface DocumentDetailModalProps {
  isOpen: boolean;
  documentData: DocumentTrack;
  onClose: () => void;
  onUpdate: (updatedDoc: Partial<DocumentTrack>, versionReason?: string) => Promise<void> | void;
  triggerToast?: (msg: string, type?: 'success' | 'info' | 'warning') => void;
}

export const DocumentDetailModal: React.FC<DocumentDetailModalProps> = ({
  isOpen,
  documentData,
  onClose,
  onUpdate,
  triggerToast
}) => {
  const { user } = useAuthStore();
  const engineers = useRealtimeStore(s => s.engineers);
  const documentTracks = useRealtimeStore(s => s.documentTracks);
  const addDocumentTrack = useRealtimeStore(s => s.addDocumentTrack);
  const updateDocumentTrack = useRealtimeStore(s => s.updateDocumentTrack);
  const deleteDocumentTrack = useRealtimeStore(s => s.deleteDocumentTrack);

  const [activeTab, setActiveTab] = useState<'overview' | 'batches' | 'installments' | 'checklist' | 'versions'>('overview');
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<DocumentTrack | null>(null);

  const isTopLevel = !documentData.parentId;
  const batches = useMemo(
    () => (isTopLevel ? getDocumentChildren(documentTracks, documentData.id) : []),
    [isTopLevel, documentTracks, documentData.id]
  );
  const rollup = useMemo(
    () => getDocumentRollup(documentData, documentTracks),
    [documentData, documentTracks]
  );

  // Dữ liệu nghĩa vụ tiền
  // V1 - Giá trị ban đầu KHÔNG BAO GIỜ bị ghi đè
  const initialProposedAmount = documentData.initialProposedAmount ?? documentData.totalAmount ?? documentData.contractValue ?? 0;
  const approvedAmount = documentData.approvedAmount ?? (documentData.totalAmount ?? documentData.contractValue ?? 0);
  const unapprovedAmount = Math.max(0, initialProposedAmount - approvedAmount);
  
  // Tính tổng tiền các đợt đã chi
  const installments: DocumentPaymentInstallment[] = useMemo(() => {
    return documentData.installments || [];
  }, [documentData.installments]);

  // Tổng tiền tất cả các đợt đã chuyển
  const totalInstallmentTransferred = useMemo(() => {
    if (installments.length > 0) {
      return installments.reduce((sum, inst) => sum + (inst.amount || 0), 0);
    }
    return documentData.paidAmount ?? documentData.prepayAmount ?? 0;
  }, [installments, documentData.paidAmount, documentData.prepayAmount]);

  // TIỀN ĐÃ KÝ XÁC NHẬN (CỘNG CHÍNH THỨC VÀO THỰC TẾ)
  const confirmedInstallmentPaid = useMemo(() => {
    if (installments.length > 0) {
      return installments
        .filter(i => i.confirmationStatus === 'DA_XAC_NHAN')
        .reduce((sum, inst) => sum + (inst.amount || 0), 0);
    }
    return documentData.signatureStatus === 'DA_KY' ? (documentData.paidAmount ?? 0) : 0;
  }, [installments, documentData.signatureStatus, documentData.paidAmount]);

  // TIỀN ĐANG CHỜ KÝ XÁC NHẬN
  const pendingConfirmationAmount = useMemo(() => {
    if (installments.length > 0) {
      return installments
        .filter(i => i.confirmationStatus === 'CHO_XAC_NHAN')
        .reduce((sum, inst) => sum + (inst.amount || 0), 0);
    }
    return documentData.signatureStatus === 'CHO_KY_XAC_NHAN' ? (documentData.paidAmount ?? 0) : 0;
  }, [installments, documentData.signatureStatus, documentData.paidAmount]);

  // Còn được thanh toán theo mức duyệt
  const remainingPayableUnderApproval = Math.max(0, approvedAmount - confirmedInstallmentPaid);
  // Đã quyết toán và còn phải quyết toán
  const settledAmount = documentData.settledAmount ?? 0;
  const pendingSettlementAmount = Math.max(0, confirmedInstallmentPaid - settledAmount);

  // Checklist chứng từ (tách riêng cho Hồ sơ chính vs Đợt hồ sơ con)
  const isBatchChild = Boolean(documentData.parentId);
  const showInstallmentsTab = isBatchChild || batches.length === 0;
  const checklist: DocumentChecklistItem[] = useMemo(() => {
    if (documentData.checklist && documentData.checklist.length > 0) {
      return documentData.checklist;
    }
    return generateDefaultChecklist(
      (documentData.flowType as DocumentFlow) || 'input',
      documentData.subType,
      isBatchChild
    );
  }, [documentData.checklist, documentData.flowType, documentData.subType, isBatchChild]);

  // Versions
  const versions: DocumentVersion[] = useMemo(() => {
    return documentData.versions || [];
  }, [documentData.versions]);

  // State thêm đợt thanh toán
  const [isAddingInstallment, setIsAddingInstallment] = useState(false);
  const [newInstTitle, setNewInstTitle] = useState('');
  const [newInstAmount, setNewInstAmount] = useState<number>(0);
  const [newInstDate, setNewInstDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [newInstTxCode, setNewInstTxCode] = useState('');
  const [newInstPayer, setNewInstPayer] = useState(user?.name || '');
  const [newInstFiles, setNewInstFiles] = useState<string[]>([]);
  const [newInstMethod, setNewInstMethod] = useState<'UNC' | 'TIEN_MAT' | 'CHUYEN_KHOAN'>('UNC');

  // State điều chỉnh phê duyệt / quyết toán
  const [isEditingApproval, setIsEditingApproval] = useState(false);
  const [previewFiles, setPreviewFiles] = useState<string[] | null>(null);
  const [previewFileIndex, setPreviewFileIndex] = useState(0);

  const notifyProjectUsers = (title: string, message: string) => {
    try {
      const { projects, engineers } = useRealtimeStore.getState();
      const proj = projects.find(p => p.code === documentData.projectCode || p.id === documentData.projectId);
      const targetIds = new Set<string>();
      if (proj?.managerId) targetIds.add(proj.managerId);
      if (Array.isArray(proj?.memberIds)) proj.memberIds.forEach((id: string) => targetIds.add(id));
      if (documentData.createdById) targetIds.add(documentData.createdById);
      engineers.filter(e => isDirector(e as any) || isCompanyAdmin(e as any) || getUserRankLevel(e) === 1).forEach(e => targetIds.add(e.id));
      if (user?.id) targetIds.delete(user.id);
      if (targetIds.size > 0) {
        pushToUsers(Array.from(targetIds), title, message, {
          type: 'info',
          category: 'document',
          link: `/projects/${proj?.id || documentData.projectCode}/documents`,
        });
      }
    } catch (e) {
      console.error('notifyProjectUsers error:', e);
    }
  };
  const [tempApprovedAmount, setTempApprovedAmount] = useState<number>(approvedAmount);
  const [tempSettledAmount, setTempSettledAmount] = useState<number>(settledAmount);
  const [approvalReason, setApprovalReason] = useState('');

  // 1. Thêm một đợt thanh toán
  const handleAddInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newInstAmount <= 0) {
      triggerToast?.('Vui lòng nhập số tiền hợp lệ (> 0)!', 'warning');
      return;
    }

    const nextNo = installments.length + 1;
    const newInstallment: DocumentPaymentInstallment = {
      id: `inst-${Date.now()}`,
      installmentNo: nextNo,
      title: newInstTitle.trim() || `Thanh toán đợt ${nextNo}`,
      amount: newInstAmount,
      paymentDate: newInstDate,
      paymentMethod: newInstMethod,
      transactionCode: newInstTxCode.trim(),
      payerOrReceiver: newInstPayer.trim(),
      proofFileUrls: newInstFiles,
      confirmationStatus: 'CHO_XAC_NHAN' // Tiền đã xuất/chuyển nhưng chờ bên nhận ký xác nhận
    };

    const updatedInstallments = [...installments, newInstallment];
    
    // TIỀN CHÍNH THỨC CỘNG VÀO: Chỉ tính các đợt ĐÃ XÁC NHẬN KÝ
    const confirmedTotal = updatedInstallments
      .filter(i => i.confirmationStatus === 'DA_XAC_NHAN')
      .reduce((s, i) => s + i.amount, 0);
    // Tổng số tiền đã chuyển (bao gồm cả chờ ký)
    const allTransferredTotal = updatedInstallments.reduce((s, i) => s + i.amount, 0);

    // Lưu version mới
    const currentVerNumber = (documentData.currentVersion ?? (versions.length || 1)) + 1;
    const newVersion: DocumentVersion = {
      versionNumber: currentVerNumber,
      title: `Ghi nhận đợt chi ${nextNo}: ${formatCurrency(newInstAmount)} (Chờ ký xác nhận)`,
      timestamp: new Date().toISOString(),
      changedById: user?.id,
      changedByName: user?.name || 'Kế toán / Thủ quỹ',
      reason: `Đã chi đợt ${nextNo} qua ${newInstMethod} - Mã GD: ${newInstTxCode || 'N/A'}. Số tiền tạm thời ghi nhận chờ bên nhận ký xác nhận trước khi cộng dồn chính thức.`,
      changesSummary: [
        { field: 'transferredAmount', label: 'Số tiền vừa chuyển', before: totalInstallmentTransferred, after: allTransferredTotal },
        { field: 'docStatus', label: 'Trạng thái', before: documentData.docStatus, after: 'Đã thanh toán – chờ ký xác nhận' }
      ],
      snapshot: {
        contractValue: documentData.contractValue,
        approvedAmount: approvedAmount,
        paidAmount: confirmedTotal, // Chỉ cộng vào paidAmount khi đã ký
        settledAmount: settledAmount,
        docStatus: 'Đã thanh toán – chờ ký xác nhận',
        paymentStatus: confirmedTotal >= approvedAmount ? 'Đã thanh toán' : (allTransferredTotal > 0 ? 'Thanh toán một phần' : 'Chưa thanh toán')
      }
    };

    await onUpdate({
      installments: updatedInstallments,
      // Lưu lại ngày thanh toán thực tế gần nhất
      actualPaymentDate: newInstDate,
      docStatus: 'Đã thanh toán – chờ ký xác nhận',
      paymentStatus: confirmedTotal >= approvedAmount ? 'Đã thanh toán' : 'Thanh toán một phần',
      signatureStatus: 'CHO_KY_XAC_NHAN',
      currentVersion: currentVerNumber,
      versions: [...versions, newVersion]
    }, `Đã chi đợt ${nextNo}: ${formatCurrency(newInstAmount)} (Chờ ký)`);

    setIsAddingInstallment(false);
    setNewInstTitle('');
    setNewInstAmount(0);
    setNewInstTxCode('');
    setNewInstFiles([]);
    triggerToast?.(`Đã ghi nhận đợt chi ${formatCurrency(newInstAmount)}! Hồ sơ chuyển sang: Đã thanh toán – chờ ký xác nhận`, 'success');
  };

  // 2. Ký xác nhận đợt thanh toán hoặc Báo sai lệch / Từ chối ký -> CỘNG TIỀN CHÍNH THỨC KHI KÝ
  const handleConfirmInstallment = async (instId: string, isConfirmed: boolean, note?: string) => {
    const targetInst = installments.find(i => i.id === instId);
    const updatedInstallments = installments.map(inst => {
      if (inst.id === instId) {
        return {
          ...inst,
          confirmationStatus: (isConfirmed ? 'DA_XAC_NHAN' : 'TU_CHOI') as any,
          confirmedBy: user?.name || 'Bên nhận',
          confirmedAt: new Date().toISOString(),
          discrepancyNote: note
        };
      }
      return inst;
    });

    // TÍNH TOÁN LẠI DÒNG TIỀN CHÍNH THỨC:
    // Chỉ các đợt đã được ký xác nhận mới được CỘNG CHÍNH THỨC vào paidAmount
    const newConfirmedPaidAmount = updatedInstallments
      .filter(i => i.confirmationStatus === 'DA_XAC_NHAN')
      .reduce((s, i) => s + i.amount, 0);

    const hasPendingSign = updatedInstallments.some(i => i.confirmationStatus === 'CHO_XAC_NHAN');
    const hasRejected = updatedInstallments.some(i => i.confirmationStatus === 'TU_CHOI');

    let nextStatus = documentData.docStatus;
    let nextSigStatus: any = 'DA_KY';

    if (hasRejected) {
      nextStatus = 'Đang đối soát';
      nextSigStatus = 'DANG_DOI_SOAT';
    } else if (hasPendingSign) {
      nextStatus = 'Đã thanh toán – chờ ký xác nhận';
      nextSigStatus = 'CHO_KY_XAC_NHAN';
    } else {
      nextStatus = newConfirmedPaidAmount >= (approvedAmount || 1) ? 'Đã thanh toán' : 'Thanh toán một phần';
      nextSigStatus = 'DA_KY';
    }

    const currentVerNumber = (documentData.currentVersion ?? (versions.length || 1)) + 1;
    const instAmount = targetInst?.amount || 0;
    const newVersion: DocumentVersion = {
      versionNumber: currentVerNumber,
      title: isConfirmed 
        ? `Đã ký nhận tiền đợt ${targetInst?.installmentNo || ''}: +${formatCurrency(instAmount)} (Cộng vào thực chi)` 
        : `Từ chối ký nhận / Báo sai lệch đợt ${targetInst?.installmentNo || ''}`,
      timestamp: new Date().toISOString(),
      changedById: user?.id,
      changedByName: user?.name || 'Bên nhận',
      reason: note || (isConfirmed ? `Bên nhận (${user?.name || 'Đối tác'}) đã ký xác nhận đã nhận đủ ${formatCurrency(instAmount)}. Tiền được cộng chính thức vào thực chi/thực thu.` : 'Bên nhận từ chối ký do sai lệch số tiền hoặc chưa nhận được tiền.'),
      changesSummary: [
        { field: 'paidAmount', label: 'Tổng tiền đã thanh toán (đã ký)', before: documentData.paidAmount || 0, after: newConfirmedPaidAmount },
        { field: 'confirmationStatus', label: 'Xác nhận đợt thanh toán', before: 'CHO_XAC_NHAN', after: isConfirmed ? 'DA_XAC_NHAN' : 'TU_CHOI' },
        { field: 'docStatus', label: 'Trạng thái hồ sơ', before: documentData.docStatus, after: nextStatus }
      ],
      snapshot: {
        contractValue: documentData.contractValue,
        approvedAmount: approvedAmount,
        paidAmount: newConfirmedPaidAmount,
        settledAmount: settledAmount,
        docStatus: nextStatus,
        paymentStatus: newConfirmedPaidAmount >= approvedAmount ? 'Đã thanh toán' : (newConfirmedPaidAmount > 0 ? 'Thanh toán một phần' : 'Chưa thanh toán')
      }
    };

    await onUpdate({
      installments: updatedInstallments,
      // CỘNG TIỀN CHÍNH THỨC VÀO PAIDAMOUNT
      paidAmount: newConfirmedPaidAmount,
      prepayAmount: newConfirmedPaidAmount,
      remainingAmount: documentData.isSettled ? 0 : Math.max(0, (documentData.totalAmount ?? approvedAmount) - newConfirmedPaidAmount),
      docStatus: nextStatus,
      paymentStatus: documentData.isSettled
        ? 'Đã quyết toán'
        : newConfirmedPaidAmount >= approvedAmount
        ? 'Đã thanh toán'
        : newConfirmedPaidAmount > 0
        ? 'Thanh toán một phần'
        : 'Chưa thanh toán',
      signatureStatus: nextSigStatus,
      isCompleted: nextSigStatus === 'DA_KY' && (Boolean(documentData.isSettled) || newConfirmedPaidAmount >= (documentData.totalAmount ?? approvedAmount)),
      currentVersion: currentVerNumber,
      versions: [...versions, newVersion]
    }, isConfirmed ? `Ký nhận tiền: +${formatCurrency(instAmount)} cộng vào thực tế` : 'Báo sai lệch tiền');

    triggerToast?.(
      isConfirmed 
        ? `Đã ký xác nhận thành công! Tiền +${formatCurrency(instAmount)} đã được CỘNG CHÍNH THỨC vào tổng thanh toán.` 
        : 'Đã chuyển hồ sơ sang trạng thái: Đang đối soát!', 
      isConfirmed ? 'success' : 'warning'
    );
  };

  // 3. Cập nhật trạng thái từng mục Checklist
  const handleUpdateChecklistItem = async (
    itemIndex: number,
    status: DocumentChecklistItem['status'],
    files?: string[],
    note?: string
  ) => {
    const updatedChecklist = [...checklist];
    updatedChecklist[itemIndex] = {
      ...updatedChecklist[itemIndex],
      status,
      fileUrls: files !== undefined ? files : updatedChecklist[itemIndex].fileUrls,
      feedbackNote: note !== undefined ? note : updatedChecklist[itemIndex].feedbackNote,
      checkedBy: user?.name,
      checkedAt: new Date().toISOString()
    };

    // Kiểm tra xem có checklist bắt buộc nào chưa hợp lệ không
    const missingReq = updatedChecklist.filter(c => c.isRequired && c.status !== 'HOP_LE');

    const prevItem = checklist[itemIndex];
    const isFileUpload = files !== undefined && files.length > (Array.isArray(prevItem?.fileUrls) ? prevItem.fileUrls.length : 0);
    const newVersion = {
      id: `ver-${Date.now()}`,
      versionNumber: versions.length + 2,
      title: isFileUpload
        ? `Tải lên tệp cho mục "${updatedChecklist[itemIndex].title}"`
        : `Cập nhật chứng từ "${updatedChecklist[itemIndex].title}"`,
      changedByName: user?.name || 'Hệ thống',
      timestamp: new Date().toISOString(),
      reason: note || (isFileUpload ? 'Đính kèm tệp chứng từ mới' : 'Cập nhật trạng thái kiểm soát chứng từ'),
      changesSummary: [
        {
          field: 'Trạng thái mục',
          oldVal: prevItem?.status || 'CHUA_CO',
          newVal: status,
        },
        ...(isFileUpload ? [{
          field: 'Số lượng tệp',
          oldVal: `${Array.isArray(prevItem?.fileUrls) ? prevItem.fileUrls.length : 0} tệp`,
          newVal: `${files?.length || 0} tệp`,
        }] : []),
      ],
      snapshot: undefined,
    };

    const checklistFileUrls = updatedChecklist.flatMap((c) =>
      Array.isArray(c.fileUrls) ? c.fileUrls : (typeof c.fileUrls === 'string' && c.fileUrls ? [c.fileUrls] : [])
    );
    const mergedDocFileUrls = Array.from(new Set([...(documentData.fileUrls || []), ...checklistFileUrls]));

    await onUpdate({
      checklist: updatedChecklist,
      fileUrls: mergedDocFileUrls,
      versions: [...versions, newVersion as unknown as DocumentVersion],
    });

    notifyProjectUsers(
      `Hồ sơ [${documentData.contractNo}]: ${newVersion.title}`,
      `${user?.name || 'Nhân sự'} đã ${isFileUpload ? 'tải lên tệp' : 'cập nhật trạng thái'} mục "${updatedChecklist[itemIndex].title}".`
    );

    triggerToast?.(`Đã cập nhật mục: ${updatedChecklist[itemIndex].title}`, 'success');
  };

  // 4. Lưu điều chỉnh phê duyệt / quyết toán
  const handleSaveApproval = async () => {
    if (!approvalReason.trim()) {
      triggerToast?.('Vui lòng nhập lý do phê duyệt / điều chỉnh giá trị!', 'warning');
      return;
    }

    const currentVerNumber = (documentData.currentVersion ?? (versions.length || 1)) + 1;
    const newVersion: DocumentVersion = {
      versionNumber: currentVerNumber,
      title: `Điều chỉnh phê duyệt / Quyết toán (V${currentVerNumber})`,
      timestamp: new Date().toISOString(),
      changedById: user?.id,
      changedByName: user?.name || 'Lãnh đạo / Kế toán',
      reason: approvalReason.trim(),
      changesSummary: [
        { field: 'approvedAmount', label: 'Số tiền được duyệt', before: approvedAmount, after: tempApprovedAmount },
        { field: 'settledAmount', label: 'Đã quyết toán', before: settledAmount, after: tempSettledAmount }
      ],
      snapshot: {
        contractValue: documentData.contractValue,
        approvedAmount: tempApprovedAmount,
        paidAmount: confirmedInstallmentPaid,
        settledAmount: tempSettledAmount,
        docStatus: tempApprovedAmount > 0 ? 'Chờ thanh toán' : documentData.docStatus,
        paymentStatus: documentData.paymentStatus
      }
    };

    await onUpdate({
      initialProposedAmount: initialProposedAmount, // Luôn giữ nguyên V1
      approvedAmount: tempApprovedAmount,
      unapprovedAmount: Math.max(0, initialProposedAmount - tempApprovedAmount),
      settledAmount: tempSettledAmount,
      pendingSettlementAmount: Math.max(0, confirmedInstallmentPaid - tempSettledAmount),
      remainingPayableUnderApproval: Math.max(0, tempApprovedAmount - confirmedInstallmentPaid),
      currentVersion: currentVerNumber,
      versions: [...versions, newVersion]
    }, approvalReason.trim());

    setIsEditingApproval(false);
    setApprovalReason('');
    triggerToast?.('Đã lưu phiên bản điều chỉnh thành công!', 'success');
  };

  const dueInfo = calculateDocumentDueInfo(documentData);

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Chi tiết Hồ sơ: [${documentData.contractNo}] ${documentData.contractName}`}
      icon="folder_managed"
      size="2xl"
      noPadding
      mobileSheet
      zIndexClass="z-[10050]"
      requireConfirmOnClose={false}
      headerContent={
        <div className="hidden md:flex items-center gap-1 text-xs ml-4">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-2.5 py-1.5 font-bold flex items-center gap-1 cursor-pointer transition border-b-2 ${
              activeTab === 'overview'
                ? 'border-primary text-primary'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <BarChart3 size={15} strokeWidth={1.85} />
            <span>Tổng quan & Đối chiếu tiền</span>
          </button>
          {isTopLevel && (
            <button
              type="button"
              onClick={() => setActiveTab('batches')}
              className={`px-3 py-2 font-bold flex items-center gap-1.5 cursor-pointer transition border-b-2 whitespace-nowrap shrink-0 ${
                activeTab === 'batches'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Các đợt hồ sơ ({batches.length})</span>
            </button>
          )}

          {showInstallmentsTab && (
            <button
              type="button"
              onClick={() => setActiveTab('installments')}
              className={`px-2.5 py-1.5 font-bold flex items-center gap-1 cursor-pointer transition border-b-2 ${
                activeTab === 'installments'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Wallet size={15} strokeWidth={1.85} />
              <span>Đợt thanh toán ({installments.length})</span>
              {installments.some(i => i.confirmationStatus === 'CHO_XAC_NHAN') && (
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('checklist')}
            className={`px-2.5 py-1.5 font-bold flex items-center gap-1 cursor-pointer transition border-b-2 ${
              activeTab === 'checklist'
                ? 'border-primary text-primary'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <CheckSquare size={15} strokeWidth={1.85} />
            <span>Chứng từ & Chữ ký</span>
            {checklist.some(c => c.isRequired && c.status !== 'HOP_LE' && c.status !== 'DA_TAI_LEN') && (
              <span className="px-1.5 py-0.2 rounded-full text-[11px] bg-rose-100 text-rose-700">
                Thiếu
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('versions')}
            className={`px-2.5 py-1.5 font-bold flex items-center gap-1 cursor-pointer transition border-b-2 ${
              activeTab === 'versions'
                ? 'border-primary text-primary'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <History size={15} strokeWidth={1.85} />
            <span>Lịch sử & Phiên bản (V{versions.length + 1})</span>
          </button>
        </div>
      }
    >
      <div className="space-y-0 text-xs">
        {/* THANH TAB 4 CHỨC NĂNG (Mobile Only) */}
        <div className="flex md:hidden items-center gap-1 border-b border-slate-200 px-2 bg-white overflow-x-auto custom-scrollbar whitespace-nowrap">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-3 py-2 font-bold flex items-center gap-1.5 cursor-pointer transition border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'overview'
                ? 'border-primary text-primary'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <BarChart3 size={15} strokeWidth={1.85} />
            <span>Tổng quan & Đối chiếu tiền</span>
          </button>

          {isTopLevel && (
            <button
              type="button"
              onClick={() => setActiveTab('batches')}
              className={`px-3 py-2 font-bold flex items-center gap-1.5 cursor-pointer transition border-b-2 whitespace-nowrap shrink-0 ${
                activeTab === 'batches'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Các đợt hồ sơ ({batches.length})</span>
            </button>
          )}

          {showInstallmentsTab && (
            <button
              type="button"
              onClick={() => setActiveTab('installments')}
              className={`px-3 py-2 font-bold flex items-center gap-1.5 cursor-pointer transition border-b-2 whitespace-nowrap shrink-0 ${
                activeTab === 'installments'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Wallet size={15} strokeWidth={1.85} />
              <span>Đợt thanh toán ({installments.length})</span>
              {installments.some(i => i.confirmationStatus === 'CHO_XAC_NHAN') && (
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('checklist')}
            className={`px-3 py-2 font-bold flex items-center gap-1.5 cursor-pointer transition border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'checklist'
                ? 'border-primary text-primary'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <CheckSquare size={15} strokeWidth={1.85} />
            <span>Chứng từ & Chữ ký</span>
            {checklist.some(c => c.isRequired && c.status !== 'HOP_LE' && c.status !== 'DA_TAI_LEN') && (
              <span className="px-1.5 py-0.2 rounded-full text-[11px] bg-rose-100 text-rose-700">
                Thiếu
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('versions')}
            className={`px-3 py-2 font-bold flex items-center gap-1.5 cursor-pointer transition border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'versions'
                ? 'border-primary text-primary'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <History size={15} strokeWidth={1.85} />
            <span>Lịch sử & Phiên bản (V{documentData.currentVersion ?? (versions.length || 1)})</span>
          </button>
        </div>

        {/* ==================== TAB: CÁC ĐỢT HỒ SƠ ==================== */}
        {activeTab === 'batches' && isTopLevel && (
          <div className="space-y-3">
            {/* Thanh tóm tắt cộng dồn */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">Giá trị hợp đồng</div>
                <div className="font-bold text-slate-900 font-sans tabular-nums">{formatCurrency(rollup.contractAmount)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Đã lập cộng dồn ({batches.length} đợt)</div>
                <div className="font-bold text-primary font-sans tabular-nums">{formatCurrency(rollup.issued)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">
                  {documentData.flowType === 'output' ? 'Đã thu cộng dồn' : 'Đã thanh toán cộng dồn'}
                </div>
                <div className="font-bold text-emerald-700 font-sans tabular-nums">{formatCurrency(rollup.paid)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Còn lại</div>
                <div className={`font-bold font-sans tabular-nums ${rollup.remaining > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {formatCurrency(rollup.remaining)}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] text-slate-500">
                Các đợt kế thừa Dự án, Loại chứng từ và Đối tác từ hồ sơ chính.
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingBatch(null);
                  setIsBatchModalOpen(true);
                }}
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-primary text-white text-xs font-semibold hover:opacity-95 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm đợt</span>
              </button>
            </div>

            {batches.length === 0 ? (
              <div className="p-6 text-center rounded-lg border border-dashed border-slate-200 text-slate-500 text-xs">
                Chưa có đợt hồ sơ nào. Bấm <strong>+ Thêm đợt</strong> để tách hoặc cập nhật từng đợt thanh toán / nghiệm thu ngay trong hồ sơ chính.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Đợt</th>
                      <th className="py-1.5 px-2.5">Tên đợt / Trích yếu</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Lập / Cập nhật</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Đã giao cho</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Số HĐ / CT</th>
                      <th className="py-1.5 px-2.5 text-right whitespace-nowrap">Trước VAT</th>
                      <th className="py-1.5 px-2.5 text-right whitespace-nowrap">VAT</th>
                      <th className="py-1.5 px-2.5 text-right whitespace-nowrap">Sau VAT</th>
                      <th className="py-1.5 px-2.5 text-right whitespace-nowrap">Đã TT</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Trạng thái</th>
                      <th className="py-1.5 px-2.5 text-right whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batches.map((b, bIdx) => {
                      const bTotal = Number(b.totalAmount ?? b.contractValue ?? 0);
                      const bBefore = Number(b.beforeTaxAmount ?? 0);
                      const bVat = Number(b.vatAmount ?? Math.max(0, bTotal - bBefore));
                      const bPaid = Number(b.paidAmount ?? b.prepayAmount ?? 0);
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="py-1.5 px-2.5 font-semibold text-slate-700 whitespace-nowrap font-sans tabular-nums">
                            Đợt {b.batchNo ?? bIdx + 1}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-900 font-medium min-w-[160px]">
                            {b.contractName}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap font-sans tabular-nums">
                            <div>{b.createdByName || '---'} · {formatDateTimeDisplay(b.createdAt || b.sendDate)}</div>
                            {b.updatedAt && b.updatedAt !== b.createdAt && (
                              <div className="text-[11px] text-slate-500">
                                CN: {b.updatedBy || b.createdByName || '---'} · {formatDateTimeDisplay(b.updatedAt)}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap text-slate-700">
                            {b.assignedToName ? (
                              <span className="font-medium text-slate-800">{b.assignedToName}</span>
                            ) : (
                              <span className="text-slate-400">Chưa giao</span>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap font-sans tabular-nums">
                            {b.invoiceNo || b.contractNo || '-'}
                          </td>
                          <td className="py-1.5 px-2.5 text-right text-slate-700 whitespace-nowrap font-sans tabular-nums">
                            {formatCurrency(bBefore)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right text-slate-600 whitespace-nowrap font-sans tabular-nums">
                            {formatCurrency(bVat)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900 whitespace-nowrap font-sans tabular-nums">
                            {formatCurrency(bTotal)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-semibold text-emerald-700 whitespace-nowrap font-sans tabular-nums">
                            {formatCurrency(bPaid)}
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap text-slate-700">
                            {b.paymentStatus || b.docStatus || 'Nháp'}
                          </td>
                          <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="Sửa đợt"
                                onClick={() => {
                                  setEditingBatch(b);
                                  setIsBatchModalOpen(true);
                                }}
                                className="p-1 rounded hover:bg-slate-100 text-slate-600 hover:text-primary cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Tách ra hồ sơ độc lập"
                                onClick={async () => {
                                  if (!window.confirm(`Tách "Đợt ${b.batchNo ?? bIdx + 1} - ${b.contractName}" ra thành hồ sơ độc lập?`)) return;
                                  try {
                                    await updateDocumentTrack(b.id, { parentId: null, batchNo: null });
                                    triggerToast?.('Đã tách đợt ra thành hồ sơ độc lập.', 'success');
                                  } catch (err: any) {
                                    triggerToast?.('Lỗi khi tách đợt: ' + (err?.message || 'Xin thử lại'), 'warning');
                                  }
                                }}
                                className="p-1 rounded hover:bg-slate-100 text-slate-600 hover:text-amber-700 cursor-pointer"
                              >
                                <Unlink className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Xóa đợt"
                                onClick={async () => {
                                  if (!window.confirm(`Xóa vĩnh viễn "Đợt ${b.batchNo ?? bIdx + 1} - ${b.contractName}"?`)) return;
                                  try {
                                    await deleteDocumentTrack(b.id);
                                    triggerToast?.('Đã xóa đợt hồ sơ.', 'success');
                                  } catch (err: any) {
                                    triggerToast?.('Lỗi khi xóa đợt: ' + (err?.message || 'Xin thử lại'), 'warning');
                                  }
                                }}
                                className="p-1 rounded hover:bg-rose-50 text-slate-600 hover:text-rose-700 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 1: TỔNG QUAN & ĐỐI CHIẾU NGHĨA VỤ TIỀN ==================== */}
        {activeTab === 'overview' && (
          <div className="space-y-0">
            {useUIStore.getState().modalLayoutMode === 'enterprise' && (
              <div className="p-3 bg-slate-50/70 border-b border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusTransitionPill
                    fromLabel={
                      (documentData as any).flowType === 'OUT'
                        ? 'Hồ sơ Đầu ra'
                        : (documentData as any).flowType === 'IN'
                          ? 'Hồ sơ Đầu vào'
                          : 'Hồ sơ & Hợp đồng'
                    }
                    toLabel={documentData.isSettled ? 'Đã chốt xong HĐ' : documentData.status || 'Đang theo dõi'}
                    tone={documentData.isSettled ? 'emerald' : 'blue'}
                  />
                  <span className="text-[11px] font-sans tabular-nums text-slate-500">{documentData.contractNo}</span>
                </div>
                <BeforeAfterDiffCard
                  title="Đối chiếu Giá trị Hợp đồng & Thực tế"
                  beforeLabel="Giá trị Dự toán / Hợp đồng"
                  beforeValue={formatCurrency(documentData.totalAmount || 0)}
                  beforeSub={`Giá trị duyệt: ${formatCurrency(documentData.approvedAmount ?? documentData.totalAmount ?? 0)}`}
                  afterLabel={documentData.isSettled ? 'Doanh thu Thực tế (Đã chốt)' : 'Đã thanh toán'}
                  afterValue={formatCurrency(
                    documentData.isSettled
                      ? Number(documentData.actualRevenue ?? documentData.paidAmount ?? 0)
                      : Number(documentData.paidAmount || 0)
                  )}
                  afterSub={`Còn lại: ${formatCurrency(
                    Math.max(
                      0,
                      (documentData.isSettled
                        ? Number(documentData.actualRevenue ?? documentData.totalAmount ?? 0)
                        : Number(documentData.totalAmount || 0)) - Number(documentData.paidAmount || 0)
                    )
                  )}`}
                  tone="emerald"
                />
              </div>
            )}
            {/* 0. THÔNG TIN ĐỐI TÁC & ĐỊA CHỈ */}
            <div className="bg-white border-b border-slate-200 grid grid-cols-1 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-xs">
              <div className="px-3 py-2 min-w-0">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Đối tác / Đơn vị</div>
                <div className="font-bold text-slate-800 truncate mt-0.5">{documentData.company || '---'}</div>
              </div>
              <div className="px-3 py-2 min-w-0 sm:col-span-2">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Địa chỉ</div>
                <div className="font-medium text-slate-700 break-words mt-0.5">{documentData.address || '---'}</div>
              </div>
              <div className="px-3 py-2 min-w-0">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Liên hệ / SĐT</div>
                <div className="font-medium text-slate-700 truncate mt-0.5">
                  {documentData.receiverName || '---'}{documentData.phone ? ` • ${documentData.phone}` : ''}
                </div>
              </div>
            </div>

            {/* 0B. THÔNG TIN LẬP / CẬP NHẬT / ĐÃ GIAO CHO AI / HẠN THANH TOÁN */}
            <div className="bg-slate-50/50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-xs">
              <div className="px-3 py-2 min-w-0">
                <div className="text-[11px] font-semibold text-slate-500">Người lập</div>
                <div className="font-semibold text-slate-800 truncate mt-0.5">
                  {documentData.createdByName || '---'}
                </div>
                <div className="text-[11px] text-slate-500 font-sans tabular-nums">
                  {formatDateTimeDisplay(documentData.createdAt || documentData.sendDate)}
                </div>
              </div>
              <div className="px-3 py-2 min-w-0">
                <div className="text-[11px] font-semibold text-slate-500">Cập nhật gần nhất</div>
                <div className="font-semibold text-slate-800 truncate mt-0.5">
                  {documentData.updatedBy || documentData.createdByName || 'Chưa cập nhật'}
                </div>
                <div className="text-[11px] text-slate-500 font-sans tabular-nums">
                  {formatDateTimeDisplay(documentData.updatedAt || documentData.createdAt)}
                </div>
              </div>
              <div className="px-3 py-2 min-w-0">
                <div className="text-[11px] font-semibold text-slate-500">Đã giao cho</div>
                <div className="mt-0.5">
                  <CustomSelect
                    variant="toolbar"
                    value={documentData.assignedToId || ''}
                    onChange={async (e) => {
                      const nextId = e.target.value || null;
                      const eng = engineers.find((x: any) => x.id === nextId);
                      const nextName = eng ? (eng.name || eng.username) : null;
                      const nowIso = new Date().toISOString();
                      await onUpdate(
                        {
                          assignedToId: nextId,
                          assignedToName: nextName,
                          assignedAt: nextId ? nowIso : null,
                        },
                        nextName ? `Giao hồ sơ cho ${nextName}` : 'Bỏ giao phụ trách hồ sơ'
                      );
                      if (nextId && nextName) {
                        void Promise.resolve(
                          pushToUsers(
                            [nextId],
                            `Hồ sơ được giao: ${documentData.contractNo || documentData.contractName}`,
                            `${user?.name || 'Quản lý'} đã giao hồ sơ "${documentData.contractName}" cho bạn.`,
                            { type: 'info', category: 'document', link: '/document-tracking' }
                          )
                        ).catch(() => {});
                      }
                      triggerToast?.(nextName ? `Đã giao hồ sơ cho ${nextName}` : 'Đã cập nhật người phụ trách', 'success');
                    }}
                    className="w-full px-1 -ml-1"
                  >
                    <option value="">Chưa giao</option>
                    {engineers.map((eng: any) => (
                      <option key={eng.id} value={eng.id}>
                        {eng.name || eng.username}
                      </option>
                    ))}
                  </CustomSelect>
                </div>
                {documentData.assignedAt && documentData.assignedToName && (
                  <div className="text-[11px] text-slate-500 font-sans tabular-nums">
                    {formatDateTimeDisplay(documentData.assignedAt)}
                  </div>
                )}
              </div>
              <div className="px-3 py-2 min-w-0">
                <div className="text-[11px] font-semibold text-slate-500">Hạn thanh toán</div>
                <div className={`font-semibold mt-0.5 font-sans tabular-nums ${dueInfo.status === 'overdue' ? 'text-rose-600' : 'text-slate-800'}`}>
                  {documentData.dueDate ? formatDateDisplay(documentData.dueDate) : 'Chưa đặt'}
                </div>
                {dueInfo.text && (
                  <div className="text-[11px] text-slate-500">{dueInfo.text}</div>
                )}
              </div>
            </div>

            {/* 1. KHỐI BẢNG CỐ ĐỊNH ĐỐI CHIẾU NGHĨA VỤ TIỀN */}
            <div className="bg-white border-b border-slate-200 overflow-hidden">
              <div className="bg-slate-50 px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase text-slate-900">
                  ĐỐI CHIẾU GIÁ TRỊ HỒ SƠ
                </span>
                <button
                  type="button"
                  onClick={() => setIsEditingApproval(!isEditingApproval)}
                  className="h-8 px-2.5 text-xs text-primary border border-primary/30 hover:bg-blue-50 rounded font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal size={14} strokeWidth={1.85} />
                  <span>{isEditingApproval ? 'Đóng điều chỉnh' : 'Cập nhật / Quyết toán'}</span>
                </button>
              </div>

              {/* Form duyệt điều chỉnh (nếu mở) */}
              {isEditingApproval && (
                <div /* allow-badge-border */ className="p-3 bg-blue-50/50 border-b border-blue-100 space-y-2.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Mức được duyệt (VNĐ):</label>
                      <input
                        type="number"
                        min="0"
                        value={tempApprovedAmount || ''}
                        onChange={e => setTempApprovedAmount(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-white font-sans tabular-nums text-right font-bold text-blue-900"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Đã quyết toán thực tế (VNĐ):</label>
                      <input
                        type="number"
                        min="0"
                        value={tempSettledAmount || ''}
                        onChange={e => setTempSettledAmount(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-white font-sans tabular-nums text-right font-bold text-emerald-800"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Lý do điều chỉnh (Bắt buộc để lưu Version):</label>
                    <input
                      type="text"
                      required
                      value={approvalReason}
                      onChange={e => setApprovalReason(e.target.value)}
                      placeholder="VD: Duyệt 80% theo hạn mức đợt 1; Trừ giảm trừ khối lượng..."
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsEditingApproval(false)}
                      className="px-3 py-1 border border-slate-200 rounded text-slate-600 hover:bg-slate-100"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveApproval}
                      className="px-4 py-1 bg-primary text-white rounded font-bold hover:bg-primary/90 flex items-center gap-1 cursor-pointer"
                    >
                      <Save size={14} strokeWidth={1.85} />
                      <span>Lưu phiên bản mới</span>
                    </button>
                  </div>
                </div>
              )}

              {/* BẢNG CHỈ TIÊU CHI TIẾT */}
              <div className="overflow-x-auto table-scrollbar custom-scrollbar w-full">
                <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Chỉ tiêu tài chính</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Giá trị (VNĐ)</th>
                    <th className="hidden md:table-cell py-2 px-2.5">Ý nghĩa đối soát & phân loại</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {/* Dòng 1: Giá trị ban đầu */}
                  <tr className="hover:bg-slate-50">
                    <td className="py-1.5 px-3 font-bold text-slate-900">
                      1. {documentData.flowType === 'output' ? 'Doanh thu dự toán / Hợp đồng ban đầu (V1)' : 'Giá trị đề nghị / hợp đồng ban đầu (V1)'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {formatCurrency(initialProposedAmount)}
                    </td>
                    <td className="hidden md:table-cell py-1.5 px-2.5 text-slate-500">
                      Số tiền đề nghị ban đầu (Cố định, không bị ghi đè khi duyệt giảm)
                    </td>
                  </tr>

                  {documentData.flowType === 'output' && (documentData.isSettled || documentData.actualRevenue != null) && (
                    <tr className="bg-emerald-50/30 hover:bg-emerald-50/50">
                      <td className="py-1.5 px-3 font-bold text-emerald-900">
                        ↳ Doanh thu thực tế {documentData.isSettled ? '(Đã chốt xong HĐ)' : ''}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-emerald-800 whitespace-nowrap">
                        {formatCurrency(documentData.actualRevenue ?? confirmedInstallmentPaid)}
                      </td>
                      <td className="hidden md:table-cell py-1.5 px-2.5 text-emerald-800">
                        {documentData.isSettled
                          ? 'Hợp đồng đã chốt quyết toán xong — công nợ còn lại = 0 đ'
                          : 'Giá trị doanh thu thực tế ghi nhận'}
                      </td>
                    </tr>
                  )}

                  {/* Dòng 2: Được duyệt */}
                  <tr className="bg-blue-50/20 hover:bg-blue-50/40">
                    <td className="py-1.5 px-3 font-semibold text-blue-900 pl-6">
                      ↳ Được duyệt thanh toán
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-blue-900 whitespace-nowrap">
                      {formatCurrency(approvedAmount)}
                    </td>
                    <td className="hidden md:table-cell py-1.5 px-2.5 text-blue-800">
                      Mức tối đa được phép chi trả / thu theo phê duyệt
                    </td>
                  </tr>

                  {/* Dòng 3: Chưa được duyệt */}
                  <tr className="bg-rose-50/20 hover:bg-rose-50/40">
                    <td className="py-1.5 px-3 font-semibold text-rose-800 pl-6">
                      ↳ Chưa được duyệt (Cắt giảm / Giữ lại)
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-rose-700 whitespace-nowrap">
                      {formatCurrency(unapprovedAmount)}
                    </td>
                    <td className="hidden md:table-cell py-1.5 px-2.5 text-rose-700">
                      Phần không được duyệt hoặc cần lập đề nghị bổ sung riêng
                    </td>
                  </tr>

                  {/* Dòng 4: Đã thanh toán / Tạm ứng */}
                  <tr className="bg-emerald-50/20 hover:bg-emerald-50/40">
                    <td className="py-1.5 px-3 font-bold text-emerald-900">
                      2. Tiền đã thanh toán & ký xác nhận chính thức
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-emerald-800 whitespace-nowrap">
                      {formatCurrency(confirmedInstallmentPaid)}
                    </td>
                    <td className="hidden md:table-cell py-1.5 px-2.5 text-emerald-800">
                      Đã ký nhận đủ tiền • <b>Được cộng chính thức vào chi phí/doanh thu thực tế</b>
                    </td>
                  </tr>

                  {/* Dòng 4.1: Tiền đã chuyển nhưng đang chờ ký */}
                  {pendingConfirmationAmount > 0 && (
                    <tr className="bg-amber-50/40 hover:bg-amber-50/60">
                      <td className="py-1.5 px-3 font-semibold text-amber-900 pl-6 flex items-center gap-1.5">
                        <Hourglass size={14} strokeWidth={1.85} className="text-amber-600 shrink-0" />
                        <span>↳ Tiền đã chuyển – Đang chờ bên nhận ký xác nhận</span>
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-amber-800 whitespace-nowrap">
                        {formatCurrency(pendingConfirmationAmount)}
                      </td>
                      <td className="hidden md:table-cell py-1.5 px-2.5 text-amber-800 font-medium italic">
                        Tiền đã xuất khỏi quỹ nhưng tạm giữ chờ chữ ký biên nhận để hoàn tất thủ tục
                      </td>
                    </tr>
                  )}

                  {/* Dòng 5: Còn được thanh toán theo mức duyệt */}
                  <tr className="bg-amber-50/20 hover:bg-amber-50/40">
                    <td className="py-1.5 px-3 font-bold text-amber-900 pl-6">
                      ↳ Còn được thanh toán theo mức duyệt
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-amber-900 whitespace-nowrap">
                      {formatCurrency(remainingPayableUnderApproval)}
                    </td>
                    <td className="hidden md:table-cell py-1.5 px-2.5 text-amber-800">
                      Hạn mức còn lại được chi tiếp trong phần Lãnh đạo đã phê duyệt
                    </td>
                  </tr>

                  {/* Dòng 6: Đã quyết toán */}
                  <tr className="hover:bg-slate-50">
                    <td className="py-1.5 px-3 font-bold text-slate-800">
                      3. Đã quyết toán thực tế
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-slate-800 whitespace-nowrap">
                      {formatCurrency(settledAmount)}
                    </td>
                    <td className="hidden md:table-cell py-1.5 px-2.5 text-slate-500">
                      Đã có đầy đủ hóa đơn chứng từ nghiệm thu quyết toán
                    </td>
                  </tr>

                  {/* Dòng 7: Còn phải quyết toán */}
                  <tr className="bg-slate-50/70 hover:bg-slate-100/70">
                    <td className="py-1.5 px-3 font-semibold text-slate-700 pl-6">
                      ↳ Còn phải quyết toán / Hoàn ứng
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-sans tabular-nums font-bold text-slate-700 whitespace-nowrap">
                      {formatCurrency(pendingSettlementAmount)}
                    </td>
                    <td className="hidden md:table-cell py-2 px-3.5 text-slate-600">
                      Tiền tạm ứng đã xuất nhưng chưa nộp đủ chứng từ quyết toán
                    </td>
                  </tr>
                </tbody>
              </table>
              </div>
            </div>

            {/* 2. CẢNH BÁO TRẠNG THÁI KÝ & THIẾU CHỨNG TỪ */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-0 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200">
              {/* Box A: Ký xác nhận */}
              <div className="p-3 bg-white space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <PenLine size={15} strokeWidth={1.85} className="text-primary" />
                    <span>Tình trạng ký nhận tiền</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    documentData.signatureStatus === 'DA_KY'
                      ? 'bg-emerald-100 text-emerald-800'
                      : (documentData.signatureStatus === 'DANG_DOI_SOAT'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800')
                  }`}>
                    {documentData.signatureStatus === 'DA_KY' ? 'Đã ký nhận' : (documentData.signatureStatus === 'DANG_DOI_SOAT' ? 'Đang đối soát' : 'Chờ ký xác nhận')}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Cần biên lai hoặc xác nhận của bên nhận để đóng hồ sơ.
                </p>
              </div>

              {/* Box B: Tình trạng chứng từ */}
              <div className="p-3 rounded-lg border bg-white space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <CheckSquare size={15} strokeWidth={1.85} className="text-amber-600" />
                    <span>Checklist chứng từ bắt buộc</span>
                  </span>
                  <span className="text-slate-500 font-medium">
                    {checklist.filter(c => c.status === 'HOP_LE' || c.status === 'DA_TAI_LEN').length} / {checklist.length} mục gốc
                    {isTopLevel && batches.length > 0 && (() => {
                      const bDone = batches.reduce((s, b) => s + (b.checklist || []).filter(c => c.status === 'HOP_LE' || c.status === 'DA_TAI_LEN').length, 0);
                      const bTotal = batches.reduce((s, b) => s + (b.checklist || []).length, 0);
                      return bTotal > 0 ? ` · Các đợt: ${bDone}/${bTotal}` : ` · ${batches.length} đợt con`;
                    })()}
                  </span>
                </div>
                <div className="flex items-center gap-1 text-[11px]">
                  {checklist.some(c => c.isRequired && c.status !== 'HOP_LE' && c.status !== 'DA_TAI_LEN') ? (
                    <span className="text-rose-700 font-bold flex items-center gap-1">
                      <AlertTriangle size={14} strokeWidth={2} className="text-amber-600 shrink-0" />
                      <span>Còn thiếu chứng từ bắt buộc (chưa thể đóng hồ sơ)</span>
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-bold flex items-center gap-1">
                      <CheckCircle2 size={14} strokeWidth={2} className="text-emerald-600 shrink-0" />
                      <span>Đã đầy đủ toàn bộ chứng từ bắt buộc</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: ĐỢT THANH TOÁN (INSTALLMENTS) ==================== */}
        {activeTab === 'installments' && (
          <div className="space-y-0">
            <div className="flex items-center justify-between bg-slate-50 p-3 border-b border-slate-200">
              <div>
                <div className="font-bold text-slate-800">
                  Danh sách các đợt chuyển / thu tiền ({installments.length} đợt)
                </div>
                <div className="text-[11px] text-slate-500">
                  Đã chuyển: <b className="font-sans tabular-nums text-slate-700">{formatCurrency(totalInstallmentTransferred)}</b> • Đã ký nhận (Cộng thực tế): <b className="font-sans tabular-nums text-emerald-800">{formatCurrency(confirmedInstallmentPaid)}</b> • Còn được chi theo duyệt: <b className="font-sans tabular-nums text-amber-900">{formatCurrency(remainingPayableUnderApproval)}</b>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddingInstallment(!isAddingInstallment)}
                className="h-9 px-3.5 bg-primary text-white rounded-lg font-semibold hover:opacity-95 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus size={15} strokeWidth={2} />
                <span>{isAddingInstallment ? 'Đóng tạo' : 'Tạo đợt thanh toán mới'}</span>
              </button>
            </div>

            {/* FORM THÊM ĐỢT THANH TOÁN */}
            {isAddingInstallment && (
              <form /* allow-badge-border */ onSubmit={handleAddInstallment} className="p-3.5 bg-blue-50/50 border border-blue-200 rounded-lg space-y-3">
                <div className="font-bold text-blue-900 text-[12px] flex items-center gap-1.5">
                  <Receipt size={15} strokeWidth={1.85} />
                  <span>Ghi nhận đợt chuyển tiền / Chi tiền thực tế</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Nội dung đợt chi *</label>
                    <input
                      type="text"
                      required
                      value={newInstTitle}
                      onChange={e => setNewInstTitle(e.target.value)}
                      placeholder={`VD: Thanh toán đợt ${installments.length + 1}...`}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-white font-medium"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Số tiền chi (VNĐ) *</label>
                    <input
                      type="number"
                      required
                      min="1"
                      value={newInstAmount || ''}
                      onChange={e => setNewInstAmount(Number(e.target.value))}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-white font-sans tabular-nums font-bold text-right text-emerald-800"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Ngày chuyển tiền thực tế *</label>
                    <input
                      type="date"
                      required
                      value={newInstDate}
                      onChange={e => setNewInstDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Hình thức thanh toán</label>
                    <CustomSelect
                      value={newInstMethod}
                      onChange={e => setNewInstMethod(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    >
                      <option value="UNC">Ủy nhiệm chi (UNC)</option>
                      <option value="CHUYEN_KHOAN">Chuyển khoản Internet Banking</option>
                      <option value="TIEN_MAT">Tiền mặt (Phiếu chi)</option>
                    </CustomSelect>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Mã giao dịch / Số UNC / Phiếu chi</label>
                    <input
                      type="text"
                      value={newInstTxCode}
                      onChange={e => setNewInstTxCode(e.target.value)}
                      placeholder="VD: FT24112700123"
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-white font-sans tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Người thực hiện chuyển</label>
                    <input
                      type="text"
                      value={newInstPayer}
                      onChange={e => setNewInstPayer(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Đính kèm chứng từ UNC / Phiếu chi có dấu</label>
                  <FileUpload
                    value={newInstFiles}
                    onChange={val => setNewInstFiles(Array.isArray(val) ? val : (val ? [val] : []))}
                    multiple
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1 border-t border-blue-100">
                  <button
                    type="button"
                    onClick={() => setIsAddingInstallment(false)}
                    className="px-3 py-1 border border-slate-200 rounded text-slate-600 hover:bg-slate-100"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 bg-emerald-600 text-white rounded font-bold hover:bg-emerald-700 flex items-center gap-1 cursor-pointer"
                  >
                    <Check size={15} strokeWidth={2} />
                    <span>Lưu đợt chi tiền</span>
                  </button>
                </div>
              </form>
            )}

            {/* DANH SÁCH CÁC ĐỢT CHI TIỀN */}
            {installments.length === 0 ? (
              <div className="py-8 text-center text-slate-500 bg-white border border-slate-200 rounded-lg">
                <CreditCard size={28} strokeWidth={1.5} className="mx-auto mb-1 text-slate-300" />
                Chưa có đợt thanh toán nào được ghi nhận. Bấm nút "Tạo đợt thanh toán mới" để nhập.
              </div>
            ) : (
              <div className="space-y-2.5">
                {installments.map((inst, idx) => (
                  <div
                    key={inst.id}
                    className="bg-white border border-slate-200 rounded-lg p-3.5 hover:border-slate-300 transition"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[11px] font-sans tabular-nums font-bold bg-slate-100 text-slate-800">
                          Đợt {inst.installmentNo || idx + 1}
                        </span>
                        <span className="font-bold text-slate-900">{inst.title}</span>
                        <span className="text-[11px] text-slate-500 font-sans tabular-nums">
                          • Ngày: {formatDateDisplay(inst.paymentDate)}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <span className="text-[11px] text-slate-500 block">Số tiền</span>
                          <span className="font-sans tabular-nums font-bold text-sm text-emerald-800">
                            {formatCurrency(inst.amount)}
                          </span>
                        </div>

                        {/* Badge trạng thái ký */}
                        <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                          inst.confirmationStatus === 'DA_XAC_NHAN'
                            ? 'bg-emerald-100 text-emerald-800'
                            : (inst.confirmationStatus === 'TU_CHOI'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800')
                        }`}>
                          {inst.confirmationStatus === 'DA_XAC_NHAN' ? (
                            <span className="inline-flex items-center gap-1">
                              <Check size={12} strokeWidth={2.2} />
                              <span>Đã ký nhận</span>
                            </span>
                          ) : inst.confirmationStatus === 'TU_CHOI' ? (
                            <span className="inline-flex items-center gap-1">
                              <AlertTriangle size={12} strokeWidth={2} className="text-rose-600 shrink-0" />
                              <span>Đang đối soát (Từ chối)</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Clock size={12} strokeWidth={2} />
                              <span>Chờ ký xác nhận</span>
                            </span>
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 flex flex-wrap items-center justify-between text-[11px] text-slate-500 gap-2">
                      <div className="flex items-center gap-3">
                        <span>Hình thức: <b>{inst.paymentMethod || 'UNC'}</b></span>
                        {inst.transactionCode && (
                          <span>Mã GD: <b className="font-sans tabular-nums text-slate-700">{inst.transactionCode}</b></span>
                        )}
                        {inst.payerOrReceiver && <span>Người chi: <b>{inst.payerOrReceiver}</b></span>}
                        {inst.confirmedBy && <span>Người ký nhận: <b>{inst.confirmedBy}</b></span>}
                      </div>

                      {/* Hành động xác nhận ký / Báo sai lệch */}
                      <div className="flex items-center gap-2">
                        {inst.confirmationStatus === 'CHO_XAC_NHAN' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const note = window.prompt('Nhập lý do sai lệch / từ chối ký:');
                                if (note !== null) handleConfirmInstallment(inst.id, false, note);
                              }}
                              // allow-badge-border
                              className="px-2.5 py-1 text-rose-700 border border-rose-200 hover:bg-rose-50 rounded font-semibold cursor-pointer"
                            >
                              Báo sai lệch / Từ chối
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmInstallment(inst.id, true)}
                              className="px-3 py-1 bg-emerald-600 text-white hover:bg-emerald-700 rounded font-bold cursor-pointer"
                            >
                              Ký xác nhận đã nhận đủ tiền
                            </button>
                          </>
                        )}
                        {inst.confirmationStatus === 'TU_CHOI' && inst.discrepancyNote && (
                          <span className="text-rose-700 font-medium">Lý do: {inst.discrepancyNote}</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 3: CHỨNG TỪ & CHỮ KÝ (CHECKLIST) ==================== */}
        {activeTab === 'checklist' && (
          <div className="space-y-2.5">
            <div className="bg-slate-50 px-3 py-2 rounded border border-slate-200 flex items-center justify-between gap-2">
              <div className="font-bold text-slate-800 text-xs">
                Danh mục kiểm soát chứng từ (Checklist)
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                  {checklist.filter(c => c.status === 'HOP_LE' || c.status === 'DA_TAI_LEN').length} / {checklist.length} Đã có
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const title = window.prompt('Nhập tên mục chứng từ mới:');
                    if (!title || !title.trim()) return;
                    const next = [
                      ...checklist,
                      {
                        id: `chk-${Date.now()}`,
                        itemType: 'CUSTOM',
                        title: title.trim(),
                        isRequired: false,
                        status: 'CHUA_CO' as const,
                      },
                    ];
                    await onUpdate({ checklist: next });
                  }}
                  className="px-2.5 py-1 rounded-md bg-primary text-white text-[11px] font-semibold hover:opacity-95 cursor-pointer"
                >
                  + Thêm mục
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100 bg-white border border-slate-200 rounded overflow-hidden">
              {checklist.map((item, idx) => (
                <div key={item.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/70">
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-800 text-xs">{idx + 1}. {item.title}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = checklist.map((c, i) => (i === idx ? { ...c, isRequired: !c.isRequired } : c));
                          await onUpdate({ checklist: next });
                        }}
                        className={`text-[11px] font-semibold cursor-pointer hover:underline ${
                          item.isRequired ? 'text-rose-600' : 'text-slate-500'
                        }`}
                        title="Bấm để đổi Bắt buộc / Tùy chọn"
                      >
                        {item.isRequired ? 'Bắt buộc' : 'Tùy chọn'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = checklist.filter((_, i) => i !== idx);
                          await onUpdate({ checklist: next });
                        }}
                        className="px-1 text-[11px] text-slate-500 hover:text-rose-600 cursor-pointer"
                        title="Xóa mục"
                      >
                        ✕
                      </button>
                      {(item as any).fileUrl && (
                        <a
                          href={(item as any).fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-blue-600 hover:underline font-semibold flex items-center gap-0.5"
                        >
                          <Paperclip size={13} strokeWidth={1.85} />
                          Xem file
                        </a>
                      )}
                    </div>
                    {item.feedbackNote && (
                      <div className="text-[11px] text-rose-700 mt-0.5">
                        Ghi chú: <b>{item.feedbackNote}</b>
                      </div>
                    )}
                    {item.checkedBy && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Kiểm tra bởi: {item.checkedBy} lúc {formatDateDisplay(item.checkedAt)}
                      </div>
                    )}
                  </div>

                  {/* Cụm tải file + đổi trạng thái */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(() => {
                      const currentFiles = Array.isArray(item.fileUrls)
                        ? item.fileUrls
                        : (typeof item.fileUrls === 'string' && item.fileUrls ? [item.fileUrls] : []);
                      return currentFiles.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewFiles(currentFiles);
                            setPreviewFileIndex(currentFiles.length - 1);
                          }}
                          // allow-badge-border
                          className="px-2.5 py-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Eye size={14} strokeWidth={1.85} />
                          Xem file{currentFiles.length > 1 ? ` (${currentFiles.length})` : ''}
                        </button>
                      ) : null;
                    })()}
                    <label className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0">
                      <Upload size={14} strokeWidth={1.85} />
                      Tải lên
                      <input
                        type="file"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const res = await uploadAttachment(file, 'documents');
                            const prevFiles = Array.isArray(item.fileUrls)
                              ? item.fileUrls
                              : (typeof item.fileUrls === 'string' && item.fileUrls ? [item.fileUrls] : []);
                            await handleUpdateChecklistItem(
                              idx,
                              'DA_TAI_LEN',
                              res?.url ? [...prevFiles, res.url] : prevFiles
                            );
                          } catch (err) {
                            console.error('Upload checklist file error:', err);
                          }
                        }}
                      />
                    </label>
                    <CustomSelect
                      value={item.status}
                      onChange={e => {
                        const newSt = e.target.value as any;
                        if (newSt === 'YEU_CAU_BO_SUNG') {
                          const note = window.prompt('Nhập lý do yêu cầu bổ sung chứng từ:');
                          handleUpdateChecklistItem(idx, newSt, undefined, note || '');
                        } else {
                          handleUpdateChecklistItem(idx, newSt);
                        }
                      }}
                      className={`text-xs px-2.5 py-1 rounded font-bold border ${
                        // allow-badge-border
                        item.status === 'HOP_LE'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                          : (item.status === 'YEU_CAU_BO_SUNG'
                            ? 'bg-rose-50 text-rose-800 border-rose-300'
                            : (item.status === 'DA_TAI_LEN' || item.status === 'CHO_KIEM_TRA'
                              ? 'bg-blue-50 text-blue-800 border-blue-300'
                              : 'bg-slate-50 text-slate-600 border-slate-300'))
                      }`}
                    >
                      <option value="CHUA_CO">Chưa có</option>
                      <option value="DA_TAI_LEN">Đã tải lên</option>
                      <option value="CHO_KIEM_TRA">Chờ kiểm tra</option>
                      <option value="HOP_LE">Hợp lệ</option>
                      <option value="YEU_CAU_BO_SUNG">Yêu cầu bổ sung</option>
                    </CustomSelect>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ==================== TAB 4: LỊCH SỬ & PHIÊN BẢN (VERSIONS) ==================== */}
        {activeTab === 'versions' && (
          <div className="space-y-3">
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
              <div className="font-bold text-slate-800">
                Nhật ký phiên bản & Đối chiếu trước / sau cập nhật
              </div>
              <div className="text-[11px] text-slate-500">
                Lịch sử bất biến (chỉ xem, không thể sửa/xóa) nhằm đối chiếu giá trị gốc và các lần duyệt/chi
              </div>
            </div>

            {versions.length === 0 ? (
              <div className="py-8 text-center text-slate-500 bg-white border border-slate-200 rounded-lg">
                <History size={28} strokeWidth={1.5} className="mx-auto mb-1 text-slate-300" />
                Hồ sơ đang ở phiên bản khởi tạo (V1). Mọi thay đổi về phê duyệt, đợt chi sẽ tự động tạo mốc V2, V3...
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border-t border-slate-200">
                {versions.map((ver, vIdx) => (
                  <div key={vIdx} className="bg-white px-3.5 py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900 text-xs">
                          Phiên bản V{vIdx + 2}: {ver.title}
                        </span>
                        <span className="text-[11px] text-slate-500 font-sans tabular-nums">
                          {formatDateTimeDisplay(ver.timestamp)}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-600">
                        Người thực hiện: <b>{ver.changedByName}</b>
                        {ver.reason && <span className="ml-2 text-slate-700 italic">• Lý do: "{ver.reason}"</span>}
                      </div>

                      {/* Chi tiết thay đổi trước -> sau */}
                      {ver.changesSummary && ver.changesSummary.length > 0 && (
                        <div className="mt-2 bg-slate-50 rounded-lg p-2 border border-slate-100 text-[11px] space-y-1">
                          {ver.changesSummary.map((ch, cIdx) => (
                            <div key={cIdx} className="flex items-center gap-2">
                              <span className="text-slate-500 min-w-[130px]">{ch.label}:</span>
                              <span className="font-sans tabular-nums text-rose-700 line-through">
                                {typeof ch.before === 'number' ? formatCurrency(ch.before) : String(ch.before ?? '-')}
                              </span>
                              <span className="text-slate-500">→</span>
                              <span className="font-sans tabular-nums font-bold text-emerald-700">
                                {typeof ch.after === 'number' ? formatCurrency(ch.after) : String(ch.after ?? '-')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Nút đóng */}
        <div className="flex justify-end pt-3 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg font-semibold cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </Modal>

    <Modal
      isOpen={!!previewFiles && previewFiles.length > 0}
      onClose={() => setPreviewFiles(null)}
      title="Xem tệp đính kèm"
      icon="visibility"
      size="xl"
      zIndexClass="z-[10030]"
    >
      {previewFiles && previewFiles.length > 0 && (() => {
        const activeUrl = previewFiles[previewFileIndex] || previewFiles[0];
        return (
          <div className="space-y-2">
            {previewFiles.length > 1 && (
              <div className="flex items-center gap-1.5 flex-wrap border-b border-slate-200 pb-2">
                {previewFiles.map((_, fIdx) => (
                  <button
                    key={fIdx}
                    type="button"
                    onClick={() => setPreviewFileIndex(fIdx)}
                    className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer transition ${
                      fIdx === previewFileIndex
                        ? 'bg-primary text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    File {fIdx + 1}
                  </button>
                ))}
              </div>
            )}
            {/\.(png|jpe?g|gif|webp|bmp|svg)(\?.*)?$/i.test(activeUrl) ? (
              <div className="flex justify-center items-center bg-slate-50 rounded p-2">
                <img src={activeUrl} alt="Tệp đính kèm" className="max-h-[72vh] object-contain" />
              </div>
            ) : (
              <iframe src={activeUrl} title="Xem tệp đính kèm" className="w-full h-[72vh] border-0 rounded" />
            )}
          </div>
        );
      })()}
    </Modal>
    <DocumentFormModal
      isOpen={isBatchModalOpen}
      flow={documentData.flowType || 'output'}
      documentData={editingBatch}
      parentDoc={documentData}
      lockedProject
      zIndexClass="z-[10050]"
      onClose={() => {
        setIsBatchModalOpen(false);
        setEditingBatch(null);
      }}
      onSave={async (data) => {
        if (editingBatch) {
          await updateDocumentTrack(editingBatch.id, data);
          triggerToast?.('Đã cập nhật đợt hồ sơ.', 'success');
        } else {
          await addDocumentTrack(data as any);
          triggerToast?.('Đã thêm đợt hồ sơ mới.', 'success');
        }
      }}
      triggerToast={triggerToast}
    />
    </>
  );
};
