import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Modal } from '@/components/common/Modal';
import { CustomSelect } from '@/components/common/CustomSelect';
import { StatusTransitionPill } from '@/components/common/EnterpriseModalBlocks';
import { useUIStore } from '@/services/uiStore';
import { FileUpload } from '@/components/common/FileUpload';
import { DocumentTrack, DocumentChecklistItem } from '@/types';
import { useRealtimeStore, getDocumentChildren } from '@/services/realtimeStore';
import { useAuthStore } from '@/services/authStore';
import { pushToUsers } from '@/services/notificationDispatchService';
import { getMissingFields, isNonEmptyString } from '@/utils/formValidation';
import {
  DocumentFlow,
  INPUT_SUBTYPES,
  OUTPUT_SUBTYPES,
  INPUT_STATUSES,
  OUTPUT_STATUSES,
  UNCLASSIFIED_SUBTYPES,
  UNCLASSIFIED_STATUSES,
  generateDefaultChecklist,
  loadSavedPartners,
  savePartnerToHistory,
  loadChecklistTemplates,
  saveChecklistTemplate,
  SavedPartnerInfo,
  ChecklistTemplate
} from './documentConstants';

interface DocumentFormModalProps {
  isOpen: boolean;
  flow: DocumentFlow; // 'input' hoặc 'output'
  documentData: DocumentTrack | null; // null nếu là tạo mới
  parentDoc?: DocumentTrack | null; // Hồ sơ chính khi thêm/sửa Đợt con
  defaultProjectCode?: string; // Khóa sẵn nếu đang ở trong dự án
  lockedProject?: boolean;
  zIndexClass?: string;
  onClose: () => void;
  onSave: (data: Partial<DocumentTrack>) => Promise<void> | void;
  triggerToast?: (msg: string, type?: 'success' | 'info' | 'warning') => void;
}

export const DocumentFormModal: React.FC<DocumentFormModalProps> = ({
  isOpen,
  flow,
  documentData,
  parentDoc = null,
  defaultProjectCode,
  lockedProject = false,
  zIndexClass,
  onClose,
  onSave,
  triggerToast
}) => {
  const { user } = useAuthStore();
  const projects = useRealtimeStore(s => s.projects);
  const engineers = useRealtimeStore(s => s.engineers);
  const fetchProjects = useRealtimeStore(s => s.fetchProjects);
  const fetchEngineers = useRealtimeStore(s => s.fetchEngineers);
  const documentTracks = useRealtimeStore(s => s.documentTracks);
  const expenses = useRealtimeStore(s => s.expenses);

  const effectiveParent = useMemo(() => {
    if (parentDoc) return parentDoc;
    if (documentData?.parentId) {
      return documentTracks.find((d) => d.id === documentData.parentId) || null;
    }
    return null;
  }, [parentDoc, documentData?.parentId, documentTracks]);

  const isBatchMode = Boolean(effectiveParent);
  const nextBatchNo = useMemo(() => {
    if (!effectiveParent) return 1;
    const children = getDocumentChildren(documentTracks, effectiveParent.id);
    const maxNo = children.reduce((m, c) => Math.max(m, Number(c.batchNo || 0)), 0);
    return maxNo + 1;
  }, [effectiveParent, documentTracks]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');

  // Danh sách hồ sơ cũ để gợi ý sao chép dữ liệu khi tạo mới (ưu tiên cùng flowType hoặc tất cả)
  const templateDocuments = useMemo(() => {
    return documentTracks
      .filter(d => d.flowType === flow || (!d.flowType && flow === 'input'))
      .sort((a, b) => new Date(b.createdAt || b.sendDate || 0).getTime() - new Date(a.createdAt || a.sendDate || 0).getTime());
  }, [documentTracks, flow]);

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (!templateId) return;
    const doc = documentTracks.find(d => d.id === templateId);
    if (!doc) return;

    // Kế thừa các thông tin chính từ hồ sơ cũ để tiện nhập nhanh
    if (doc.projectCode) setProjectCode(lockedProject ? (defaultProjectCode || projectCode) : doc.projectCode);
    if (doc.subType) setSubType(doc.subType);
    if (doc.company) setPartnerName(doc.company);
    if (doc.receiverName) setReceiverName(doc.receiverName);
    if (doc.phone) setPhone(doc.phone);
    if (doc.address) setAddress(doc.address);
    if (doc.contractName) setContractName(doc.contractName);
    if (doc.vatRate !== undefined) setVatRate(doc.vatRate);
    if (doc.beforeTaxAmount) {
      setBeforeTaxAmount(doc.beforeTaxAmount);
      setVatAmount(doc.vatAmount || 0);
      setTotalAmount(doc.totalAmount || 0);
    }
    if (doc.docStatus) setDocStatus(doc.docStatus);
    triggerToast?.(`Đã kế thừa thông tin từ hồ sơ "${doc.contractNo || doc.contractName}"`, 'info');
  };

  // Danh sách gợi ý từ lịch sử hồ sơ và dữ liệu hệ thống (cho phép vừa chọn vừa gõ mới)
  const receiverOptions = useMemo(() => {
    const set = new Set<string>();
    engineers.forEach(eng => {
      if (eng.name?.trim()) set.add(eng.name.trim());
    });
    documentTracks.forEach(doc => {
      if (doc.receiverName?.trim()) set.add(doc.receiverName.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [engineers, documentTracks]);

  // Gợi ý Mã / Số hồ sơ nội bộ từ lịch sử hồ sơ
  const contractNoOptions = useMemo(() => {
    const set = new Set<string>();
    documentTracks.forEach(doc => {
      if (doc.contractNo?.trim()) set.add(doc.contractNo.trim());
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a, 'vi'));
  }, [documentTracks]);

  // Gợi ý Đối tác / Nhà cung cấp / Khách hàng từ dữ liệu cũ
  const partnerOptions = useMemo(() => {
    const set = new Set<string>();
    documentTracks.forEach(doc => {
      if (doc.company?.trim()) set.add(doc.company.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [documentTracks]);

  // Gợi ý Trích yếu / Tên nội dung hồ sơ từ dữ liệu cũ
  const contractNameOptions = useMemo(() => {
    const set = new Set<string>();
    documentTracks.forEach(doc => {
      if (doc.contractName?.trim()) set.add(doc.contractName.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [documentTracks]);

  // Gợi ý Số điện thoại từ lịch sử hồ sơ & nhân sự
  const phoneOptions = useMemo(() => {
    const set = new Set<string>();
    engineers.forEach(eng => {
      if (eng.phone?.trim()) set.add(eng.phone.trim());
    });
    documentTracks.forEach(doc => {
      if (doc.phone?.trim()) set.add(doc.phone.trim());
    });
    return Array.from(set);
  }, [engineers, documentTracks]);

  // Gợi ý Địa chỉ từ lịch sử hồ sơ & địa điểm dự án
  const addressOptions = useMemo(() => {
    const set = new Set<string>();
    projects.forEach(p => {
      if ((p as any).address?.trim()) set.add((p as any).address.trim());
      if ((p as any).location?.trim()) set.add((p as any).location.trim());
    });
    documentTracks.forEach(doc => {
      if (doc.address?.trim()) set.add(doc.address.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [projects, documentTracks]);
  const [contractNo, setContractNo] = useState('');
  const [contractName, setContractName] = useState('');
  const [projectCode, setProjectCode] = useState(defaultProjectCode || 'COMPANY');
  const [subType, setSubType] = useState('');
  const [partnerName, setPartnerName] = useState(''); // NCC hoặc Khách hàng/CĐT
  const [receiverName, setReceiverName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [assignedToId, setAssignedToId] = useState('');

  // Ngày tháng (chú ý: HẠN KHÔNG ĐƯỢC TỰ ĐỘNG LẤY NGÀY HÔM NAY)
  const [sendDate, setSendDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [receiveDate, setReceiveDate] = useState('');
  const [dueDate, setDueDate] = useState<string>(''); // Bắt đầu rỗng
  const [remindDays, setRemindDays] = useState<number>(3);
  const [actualPaymentDate, setActualPaymentDate] = useState('');

  // Giá trị tài chính
  const [beforeTaxAmount, setBeforeTaxAmount] = useState<number>(0);
  const [vatRate, setVatRate] = useState<number>(10);
  const [vatAmount, setVatAmount] = useState<number>(0);
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [acceptedAmount, setAcceptedAmount] = useState<number>(0); // Hồ sơ khối lượng nghiệm thu
  const [paidAmount, setPaidAmount] = useState<number>(0);
  const [isSettled, setIsSettled] = useState<boolean>(false);
  const [actualRevenue, setActualRevenue] = useState<number>(0);

  // Số hóa đơn & chứng từ
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [paymentRefId, setPaymentRefId] = useState('');

  // Trạng thái
  const [docStatus, setDocStatus] = useState('');
  const [notes, setNotes] = useState('');
  const [fileUrls, setFileUrls] = useState<string[]>([]);
  const [checklist, setChecklist] = useState<DocumentChecklistItem[]>(() =>
    documentData?.checklist && documentData.checklist.length > 0
      ? documentData.checklist
      : generateDefaultChecklist(flow, undefined, isBatchMode)
  );
  const [savedPartners, setSavedPartners] = useState<SavedPartnerInfo[]>(() => loadSavedPartners(flow));
  const [checklistTemplates, setChecklistTemplates] = useState<ChecklistTemplate[]>(() => loadChecklistTemplates(flow));
  const [templateName, setTemplateName] = useState('');

  useEffect(() => {
    if (isOpen) {
      if (projects.length === 0) void fetchProjects();
      if (engineers.length === 0) void fetchEngineers();
      setSavedPartners(loadSavedPartners(flow));
      setChecklistTemplates(loadChecklistTemplates(flow));
      if (documentData?.checklist && documentData.checklist.length > 0) {
        setChecklist(documentData.checklist);
      } else if (!documentData) {
        setChecklist(generateDefaultChecklist(flow, undefined, isBatchMode));
      }
    }
  }, [isOpen, flow, documentData, isBatchMode]);

  // Tùy chọn subtype & status dựa theo flow
  const subTypeOptions = flow === 'input' ? INPUT_SUBTYPES : (flow === 'output' ? OUTPUT_SUBTYPES : UNCLASSIFIED_SUBTYPES);
  const baseStatusOptions = flow === 'input' ? INPUT_STATUSES : (flow === 'output' ? OUTPUT_STATUSES : UNCLASSIFIED_STATUSES);
  const statusOptions = Array.from(new Set([...baseStatusOptions, 'Chờ duyệt', 'Đã duyệt', 'Hoàn thành']));

  // Tự động tính tiền VAT và Tổng tiền khi đổi trước thuế hoặc % VAT
  const handleBeforeTaxChange = (val: number) => {
    setBeforeTaxAmount(val);
    const computedVat = Math.round((val * vatRate) / 100);
    setVatAmount(computedVat);
    setTotalAmount(val + computedVat);
  };

  const handleVatRateChange = (rate: number) => {
    setVatRate(rate);
    const computedVat = Math.round((beforeTaxAmount * rate) / 100);
    setVatAmount(computedVat);
    setTotalAmount(beforeTaxAmount + computedVat);
  };

  const handleTotalAmountChange = (val: number) => {
    setTotalAmount(val);
    // Nếu trước thuế chưa nhập, tự suy ngược nếu cần
    if (beforeTaxAmount === 0 && val > 0) {
      const bTax = Math.round(val / (1 + vatRate / 100));
      setBeforeTaxAmount(bTax);
      setVatAmount(val - bTax);
    }
  };

  // Đồng bộ khi mở modal hoặc đổi documentData
  useEffect(() => {
    if (!isOpen) {
      setDuplicateWarning(null);
      return;
    }

    if (documentData) {
      setSelectedTemplateId('');
      setContractNo(documentData.contractNo || '');
      setContractName(documentData.contractName || '');
      setProjectCode(defaultProjectCode || documentData.projectCode || 'COMPANY');
      setSubType(documentData.subType || (flow === 'input' ? 'Hóa đơn nhà cung cấp (VAT)' : (flow === 'output' ? 'Hợp đồng CĐT / Khách hàng' : 'Hồ sơ chưa phân loại')));
      setPartnerName(documentData.company || '');
      setReceiverName(documentData.receiverName || '');
      setPhone(documentData.phone || '');
      setAddress(documentData.address || '');
      setAssignedToId(documentData.assignedToId || '');

      setSendDate(documentData.sendDate || new Date().toISOString().split('T')[0]);
      setReceiveDate(documentData.receiveDate || '');
      // KHÔNG BAO GIỜ gán ngày hôm nay nếu dueDate là null/rỗng
      setDueDate(documentData.dueDate ? documentData.dueDate.split('T')[0] : '');
      setRemindDays(documentData.remindDays ?? 3);
      setActualPaymentDate(documentData.actualPaymentDate ? documentData.actualPaymentDate.split('T')[0] : '');

      const tAmount = documentData.totalAmount ?? documentData.contractValue ?? 0;
      const bTax = documentData.beforeTaxAmount ?? (documentData.contractValue ? Math.round(documentData.contractValue / 1.1) : 0);
      setBeforeTaxAmount(bTax);
      setVatRate(documentData.vatRate ?? 10);
      setVatAmount(documentData.vatAmount ?? Math.max(0, tAmount - bTax));
      setTotalAmount(tAmount);
      setAcceptedAmount(documentData.acceptedAmount ?? tAmount);
      setPaidAmount(documentData.paidAmount ?? documentData.prepayAmount ?? 0);
      setIsSettled(Boolean(documentData.isSettled));
      setActualRevenue(documentData.actualRevenue ?? 0);

      setInvoiceNo(documentData.invoiceNo || '');
      setInvoiceDate(documentData.invoiceDate ? documentData.invoiceDate.split('T')[0] : '');
      setPaymentRefId(documentData.paymentRefId || '');

      setDocStatus(documentData.docStatus || (flow === 'unclassified' ? 'Chưa xác định' : 'Nháp'));
      setNotes((documentData.notes || '').replace(/\[STATUS:[^\]]+\]/g, '').trim());
      setFileUrls(documentData.fileUrls || []);
    } else {
      // TẠO MỚI: QUY TẮC BẮT BUỘC
      // - Hạn thanh toán / Hạn phải thu: ĐỂ TRỐNG (null/empty string), KHÔNG tự điền hôm nay
      setSelectedTemplateId('');
      setContractNo(
        effectiveParent
          ? `${effectiveParent.contractNo || 'HS'}-D${nextBatchNo}`
          : `HS-${Date.now().toString().slice(-6)}`
      );
      setContractName('');
      setProjectCode(effectiveParent?.projectCode || defaultProjectCode || 'COMPANY');
      setSubType(
        effectiveParent?.subType ||
          (flow === 'input'
            ? 'Hóa đơn nhà cung cấp (VAT)'
            : flow === 'output'
            ? 'Hợp đồng CĐT / Khách hàng'
            : 'Hồ sơ chưa phân loại')
      );
      setPartnerName(effectiveParent?.company || '');
      setReceiverName(effectiveParent?.receiverName || user?.name || '');
      setPhone(effectiveParent?.phone || '');
      setAddress(effectiveParent?.address || '');
      setAssignedToId(effectiveParent?.assignedToId || '');

      setSendDate(new Date().toISOString().split('T')[0]); // Ngày chứng từ
      setReceiveDate('');
      setDueDate(''); // TUYỆT ĐỐI ĐỂ TRỐNG
      setRemindDays(3);
      setActualPaymentDate('');

      setBeforeTaxAmount(0);
      setVatRate(10);
      setVatAmount(0);
      setTotalAmount(0);
      setAcceptedAmount(0);
      setPaidAmount(0);
      setIsSettled(false);
      setActualRevenue(0);

      setInvoiceNo('');
      setInvoiceDate('');
      setPaymentRefId('');

      setDocStatus(flow === 'unclassified' ? 'Chưa xác định' : 'Nháp');
      setNotes('');
      setFileUrls([]);
    }
    setDuplicateWarning(null);
  }, [isOpen, documentData, defaultProjectCode, flow, user?.name, effectiveParent, nextBatchNo]);

  // Kiểm tra trùng số hóa đơn / số hợp đồng trong cùng nhà cung cấp hoặc khách hàng
  useEffect(() => {
    const num = (invoiceNo || contractNo).trim().toLowerCase();
    const partner = partnerName.trim().toLowerCase();
    if (!num || !partner) {
      setDuplicateWarning(null);
      return;
    }

    const isDuplicate = documentTracks.some(d => {
      if (documentData && d.id === documentData.id) return false;
      const dPartner = (d.company || '').trim().toLowerCase();
      const dNo = (d.invoiceNo || d.contractNo || '').trim().toLowerCase();
      return dPartner === partner && dNo === num;
    });

    if (isDuplicate) {
      setDuplicateWarning(`Cảnh báo: Số chứng từ/hóa đơn "${invoiceNo || contractNo}" đã tồn tại cho đối tác "${partnerName}".`);
    } else {
      setDuplicateWarning(null);
    }
  }, [invoiceNo, contractNo, partnerName, documentTracks, documentData]);

  // Còn phải trả / Còn phải thu
  const remaining = flow === 'output' && isSettled ? 0 : Math.max(0, totalAmount - paidAmount);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    if (!contractName.trim()) {
      triggerToast?.('Vui lòng nhập tên hoặc trích yếu hồ sơ!', 'warning');
      return;
    }

    if (duplicateWarning) {
      const confirmDup = window.confirm(`${duplicateWarning}\nBạn có chắc chắn muốn tiếp tục lưu không?`);
      if (!confirmDup) return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      // Xác định trạng thái thanh toán tự động nếu người dùng chưa chọn thủ công
      let pStatus = 'Chưa thanh toán';
      if (flow === 'input') {
        if (paidAmount >= totalAmount && totalAmount > 0) pStatus = 'Đã thanh toán';
        else if (paidAmount > 0) pStatus = 'Thanh toán một phần';
        else pStatus = 'Chưa thanh toán';
      } else if (flow === 'output') {
        if (isSettled) pStatus = 'Đã quyết toán';
        else if (paidAmount >= totalAmount && totalAmount > 0) pStatus = 'Đã thu đủ';
        else if (paidAmount > 0) pStatus = 'Thu một phần';
        else pStatus = 'Chưa thu';
      } else {
        if (paidAmount >= totalAmount && totalAmount > 0) pStatus = 'Đã đối soát';
        else if (paidAmount > 0) pStatus = 'Một phần';
        else pStatus = 'Chưa phân loại';
      }

      // Chuẩn hóa ngày hạn: Nếu rỗng thì truyền null
      const normalizedDueDate = dueDate && dueDate.trim() ? dueDate.trim() : null;

      const effectiveFlow = effectiveParent?.flowType || flow;
      const assignedEng = assignedToId ? engineers.find((x: any) => x.id === assignedToId) : null;
      const nextAssignedName = assignedEng ? (assignedEng.name || assignedEng.username) : null;
      const assigneeChanged = (assignedToId || null) !== (documentData?.assignedToId || null);
      const nextAssignedAt = assignedToId
        ? (assigneeChanged || !documentData?.assignedAt ? new Date().toISOString() : documentData.assignedAt)
        : null;
      const payload: Partial<DocumentTrack> = {
        flowType: effectiveFlow,
        subType: (effectiveParent ? effectiveParent.subType : subType.trim()) || undefined,
        contractNo: contractNo.trim(),
        contractName: contractName.trim(),
        projectCode: (effectiveParent ? effectiveParent.projectCode : projectCode.trim()) || 'COMPANY',
        company: effectiveParent ? (effectiveParent.company || '') : partnerName.trim(),
        ...(effectiveParent ? { parentId: effectiveParent.id } : {}),
        ...(!documentData && effectiveParent ? { batchNo: nextBatchNo } : {}),
        assignedToId: assignedToId || null,
        assignedToName: nextAssignedName,
        assignedAt: nextAssignedAt,
        receiverName: receiverName.trim(),
        phone: phone.trim(),
        address: address.trim(),
        sendDate: sendDate || new Date().toISOString().split('T')[0],
        receiveDate: receiveDate ? receiveDate.trim() : undefined,
        // QUY TẮC: Nếu người dùng không nhập hạn thì lưu null
        dueDate: normalizedDueDate,
        remindDays: normalizedDueDate ? (remindDays || 3) : undefined,
        actualPaymentDate: actualPaymentDate ? actualPaymentDate.trim() : null,

        // Tài chính
        beforeTaxAmount: Number(beforeTaxAmount) || 0,
        vatRate: Number(vatRate) || 0,
        vatAmount: Number(vatAmount) || 0,
        totalAmount: Number(totalAmount) || 0,
        contractValue: Number(totalAmount) || 0, // Tương thích trường cũ
        acceptedAmount: flow === 'output' ? (Number(acceptedAmount) || 0) : undefined,
        isSettled: flow === 'output' ? isSettled : false,
        actualRevenue:
          flow === 'output'
            ? Number(actualRevenue) > 0
              ? Number(actualRevenue)
              : isSettled
              ? Number(paidAmount) || 0
              : undefined
            : undefined,
        paidAmount: Number(paidAmount) || 0,
        prepayAmount: Number(paidAmount) || 0, // Tương thích trường cũ
        remainingAmount: remaining,
        ...(!documentData && Number(paidAmount) > 0 ? {
          installments: [{
            id: `inst-init-${Date.now()}`,
            installmentNo: 1,
            title: 'Thanh toán ban đầu khi lập hồ sơ',
            amount: Number(paidAmount),
            date: sendDate || new Date().toISOString().split('T')[0],
            paymentMethod: 'Chuyển khoản',
            confirmationStatus: 'DA_XAC_NHAN' as const,
          }] as any,
        } : {}),

        // Hóa đơn & liên kết
        invoiceNo: invoiceNo.trim() || undefined,
        invoiceDate: invoiceDate ? invoiceDate.trim() : null,
        paymentRefId: paymentRefId.trim() || undefined,

        // Trạng thái
        docStatus: docStatus.trim() || (flow === 'unclassified' ? 'Chưa xác định' : 'Nháp'),
        paymentStatus: pStatus,
        isCompleted: pStatus.includes('Đã thanh toán') || pStatus.includes('Đã thu đủ') || docStatus === 'Hoàn thành',
        side: flow === 'input' ? 'Bên trả' : (flow === 'output' ? 'Bên nhận' : 'Chưa phân loại'),
        notes: notes.trim(),
        fileUrls: fileUrls,
        checklist: checklist.filter((c) => c.title.trim()).map((c, idx) => ({
          ...c,
          id: c.id || `chk-${Date.now()}-${idx}`,
          title: c.title.trim(),
          status: c.status || 'CHUA_CO',
        })),
      };

      savePartnerToHistory({
        flow,
        partnerName: partnerName.trim(),
        partnerAddress: address.trim() || undefined,
        partnerPhone: phone.trim() || undefined,
        partnerContact: receiverName.trim() || undefined,
      });

      await onSave(payload);
      if (assignedToId && nextAssignedName && assigneeChanged) {
        void Promise.resolve(
          pushToUsers(
            [assignedToId],
            `Hồ sơ được giao: ${contractNo.trim() || contractName.trim()}`,
            `${user?.name || 'Quản lý'} đã giao hồ sơ "${contractName.trim()}" cho bạn.`,
            { type: 'info', category: 'document', link: '/document-tracking' }
          )
        ).catch(() => {});
      }
      onClose();
    } catch (err: any) {
      triggerToast?.('Lỗi khi lưu hồ sơ: ' + (err.message || 'Xin thử lại'), 'warning');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const partnerLabel = flow === 'input' 
    ? 'Nhà cung cấp / Bên thụ hưởng *' 
    : (flow === 'output' ? 'Khách hàng / Chủ đầu tư *' : 'Đối tác / Bên liên quan');
  const modalTitle = isBatchMode
    ? documentData
      ? `Sửa Đợt ${documentData.batchNo || ''} — ${effectiveParent?.contractName || 'Hồ sơ chính'}`
      : `Thêm Đợt ${nextBatchNo} — ${effectiveParent?.contractName || 'Hồ sơ chính'}`
    : documentData
    ? (flow === 'input' 
        ? 'Sửa Hồ sơ đầu vào (Công ty phải trả)' 
        : (flow === 'output' 
            ? 'Sửa Hồ sơ đầu ra (Bên khác phải trả)' 
            : 'Sửa Hồ sơ chưa phân loại / Không xác định'))
    : (flow === 'input' 
        ? 'Tạo Hồ sơ đầu vào mới (Công ty phải trả)' 
        : (flow === 'output' 
            ? 'Tạo Hồ sơ đầu ra mới (Thu tiền từ CĐT/Khách)' 
            : 'Tạo Hồ sơ không xác định (Chưa phân loại)'));

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={modalTitle} icon={flow === 'input' ? 'upload_file' : (flow === 'output' ? 'download_for_offline' : 'help_outline')} size="xl" zIndexClass={zIndexClass}>
      <form onSubmit={handleSubmit} className="space-y-2.5 text-xs">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/80">
            <StatusTransitionPill
              fromLabel={documentData ? 'Cập nhật hồ sơ' : 'Hồ sơ mới'}
              toLabel="Lưu & Ban hành"
              tone="blue"
            />
            {documentData?.contractNo && (
              <span className="font-sans tabular-nums text-[11px] text-slate-600">{documentData.contractNo}</span>
            )}
          </div>
        )}
        {/* Thông báo kế thừa nếu đang thêm/sửa Đợt hồ sơ */}
        {isBatchMode && effectiveParent && (
          <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span>
              Thuộc hồ sơ chính: <strong className="text-slate-900">[{effectiveParent.contractNo || 'N/A'}] {effectiveParent.contractName}</strong>
            </span>
            <span className="text-slate-500">Kế thừa từ hồ sơ chính (Luồng, Dự án, Loại chứng từ, Đối tác)</span>
          </div>
        )}

        {/* Cảnh báo trùng lặp nếu có */}
        {duplicateWarning && (
          <div /* allow-badge-border */ className="p-2.5 rounded bg-amber-50 border border-amber-200 text-amber-800 flex items-center gap-2">
            <span className="material-symbols-outlined text-amber-600 text-base">warning</span>
            <span className="font-medium text-[11px]">{duplicateWarning}</span>
          </div>
        )}

        {/* Khối 1: Thông tin chung & Đối tác */}
        <div className="bg-slate-50/70 p-2.5 rounded-lg border border-slate-200 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 border-b border-slate-200/80">
            <div className="font-bold text-slate-800 text-[13px] flex items-center gap-1.5">
              <span className="material-symbols-outlined text-primary text-[18px]">badge</span>
              <span>Thông tin hồ sơ & Đối tác</span>
            </div>

            {/* Chọn từ hồ sơ trước để kế thừa / sao chép nhanh dữ liệu */}
            {!documentData && !isBatchMode && (
              <div /* allow-badge-border */ className="flex items-center gap-1.5 bg-blue-50/80 border border-blue-200/90 px-2 py-1 rounded-md text-[11px]">
                <span className="material-symbols-outlined text-blue-600 text-[15px]">content_copy</span>
                <span className="font-semibold text-blue-800 whitespace-nowrap">Sao chép từ hồ sơ cũ:</span>
                <CustomSelect
                  searchable
                  value={selectedTemplateId}
                  onChange={e => handleSelectTemplate(e.target.value)}
                  className="bg-white border border-blue-300 rounded px-2 py-0.5 text-slate-800 font-medium focus:ring-1 focus:ring-blue-500 w-[260px] text-[11px]"
                >
                  <option value="">-- Chọn hồ sơ mẫu để điền nhanh --</option>
                  {templateDocuments.slice(0, 30).map(d => (
                    <option key={d.id} value={d.id}>
                      [{d.contractNo || 'N/A'}] {d.company ? `${d.company} - ` : ''}{d.contractName}
                    </option>
                  ))}
                </CustomSelect>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Dự án
                {isBatchMode && <span className="ml-1 font-normal text-[10px] text-slate-400">(Kế thừa từ hồ sơ chính)</span>}
              </label>
              {lockedProject || isBatchMode ? (
                <div className="w-full px-3 py-2 border border-slate-200 bg-slate-100 rounded text-slate-500 font-medium">
                  {projects.find(p => p.code === projectCode)?.name || (projectCode === 'COMPANY' ? 'Công ty / Chung' : projectCode)}
                </div>
              ) : (
                <CustomSelect
                  searchable
                  value={projectCode}
                  onChange={e => setProjectCode(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary text-xs"
                >
                  <option value="COMPANY">Công ty / Chung</option>
                  {projects.map(p => (
                    <option key={p.id} value={p.code}>
                      {p.name}
                    </option>
                  ))}
                </CustomSelect>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Loại chứng từ / hồ sơ *
                {isBatchMode && <span className="ml-1 font-normal text-[10px] text-slate-400">(Kế thừa từ hồ sơ chính)</span>}
              </label>
              {isBatchMode ? (
                <div className="w-full px-3 py-2 border border-slate-200 bg-slate-100 rounded text-slate-500 font-medium">
                  {subType || 'Chưa phân loại'}
                </div>
              ) : (
                <CustomSelect
                  searchable
                  allowCustomInput
                  placeholder="Chọn hoặc nhập loại chứng từ..."
                  value={subType}
                  onChange={e => setSubType(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary font-medium text-slate-800"
                >
                  {subTypeOptions.map(opt => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </CustomSelect>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Mã / Số hồ sơ nội bộ *</label>
              <CustomSelect
                searchable
                allowCustomInput
                placeholder="Chọn mã cũ hoặc gõ mới (VD: HD-0012, PO-883)..."
                value={contractNo}
                onChange={e => setContractNo(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary text-slate-900"
              >
                {contractNoOptions.map(no => (
                  <option key={no} value={no}>{no}</option>
                ))}
              </CustomSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Giao cho nhân sự phụ trách</label>
              <CustomSelect
                searchable
                value={assignedToId}
                onChange={(e) => setAssignedToId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded-lg focus:ring-1 focus:ring-primary text-xs"
              >
                <option value="">-- Chưa giao --</option>
                {engineers.map((eng: any) => (
                  <option key={eng.id} value={eng.id}>
                    {eng.name || eng.username}{eng.title ? ` (${eng.title})` : ''}
                  </option>
                ))}
              </CustomSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Trích yếu / Tên nội dung hồ sơ *</label>
              <CustomSelect
                searchable
                allowCustomInput
                placeholder={flow === 'input' ? 'Chọn hoặc gõ trích yếu (VD: Mua vật tư tủ điện, Thi công kéo cáp...)' : 'Chọn hoặc gõ trích yếu (VD: Nghiệm thu đợt 2 gói thầu PCCC, Tạm ứng...)'}
                value={contractName}
                onChange={e => setContractName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary font-bold text-slate-900"
              >
                {contractNameOptions.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </CustomSelect>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1 gap-2">
                <label className="block font-semibold text-slate-700">
                  {partnerLabel}
                  {isBatchMode && <span className="ml-1 font-normal text-[10px] text-slate-400">(Kế thừa từ hồ sơ chính)</span>}
                </label>
                {!isBatchMode && savedPartners.length > 0 && (
                  <CustomSelect
                    value=""
                    onChange={(e) => {
                      const picked = savedPartners.find((p) => p.id === e.target.value);
                      if (picked) {
                        setPartnerName(picked.partnerName);
                        if (picked.partnerAddress) setAddress(picked.partnerAddress);
                        if (picked.partnerPhone) setPhone(picked.partnerPhone);
                        if (picked.partnerContact) setReceiverName(picked.partnerContact);
                      }
                    }}
                    className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white text-primary text-xs font-semibold max-w-[160px] sm:max-w-[230px] shrink-0"
                  >
                    <option value="">-- Chọn nhanh đối tác đã lưu --</option>
                    {savedPartners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.partnerName}{p.partnerAddress ? ` (${p.partnerAddress})` : ''}
                      </option>
                    ))}
                  </CustomSelect>
                )}
              </div>
              {isBatchMode ? (
                <div className="w-full px-3 py-2 border border-slate-200 bg-slate-100 rounded text-slate-500 font-medium">
                  {partnerName || 'Chưa có đối tác'}
                </div>
              ) : (
                <CustomSelect
                  searchable
                  allowCustomInput
                  placeholder={flow === 'input' ? 'Chọn từ NCC cũ hoặc gõ tên mới...' : 'Chọn từ CĐT/Khách hàng cũ hoặc gõ mới...'}
                  value={partnerName}
                  onChange={e => {
                    const val = e.target.value;
                    setPartnerName(val);
                    // Tự động điền nhanh số điện thoại và địa chỉ nếu đối tác này từng có thông tin trong hồ sơ trước
                    const prevPartnerDoc = documentTracks.find(d => (d.company || '').trim().toLowerCase() === val.trim().toLowerCase());
                    if (prevPartnerDoc) {
                      if (prevPartnerDoc.phone && !phone) setPhone(prevPartnerDoc.phone);
                      if (prevPartnerDoc.address && !address) setAddress(prevPartnerDoc.address);
                      if (prevPartnerDoc.receiverName && !receiverName) setReceiverName(prevPartnerDoc.receiverName);
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary font-medium text-slate-900"
                >
                  {partnerOptions.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </CustomSelect>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Người phụ trách / liên hệ</label>
              <CustomSelect
                searchable
                allowCustomInput
                placeholder="Chọn hoặc nhập người liên hệ..."
                value={receiverName}
                onChange={e => {
                  const val = e.target.value;
                  setReceiverName(val);
                  // Tự động điền số điện thoại nếu người này đã có trong danh bạ
                  const matchedEng = engineers.find(eng => eng.name?.trim().toLowerCase() === val.trim().toLowerCase());
                  if (matchedEng?.phone && !phone) setPhone(matchedEng.phone);
                }}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary font-medium text-slate-800"
              >
                {receiverOptions.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </CustomSelect>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Số điện thoại</label>
              <CustomSelect
                searchable
                allowCustomInput
                placeholder="Chọn số cũ hoặc gõ 09xx..."
                value={phone}
                onChange={e => setPhone(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary font-sans tabular-nums"
              >
                {phoneOptions.map(ph => (
                  <option key={ph} value={ph}>{ph}</option>
                ))}
              </CustomSelect>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Địa chỉ đối tác / công trình</label>
              <CustomSelect
                searchable
                allowCustomInput
                placeholder="Chọn địa chỉ cũ hoặc gõ mới..."
                value={address}
                onChange={e => setAddress(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary text-slate-800"
              >
                {addressOptions.map(addr => (
                  <option key={addr} value={addr}>{addr}</option>
                ))}
              </CustomSelect>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Số hóa đơn VAT / Phiếu gốc</label>
              <input
                type="text"
                value={invoiceNo}
                onChange={e => setInvoiceNo(e.target.value)}
                placeholder="VD: 0001234..."
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary text-blue-900"
              />
            </div>
          </div>
        </div>

        {/* Khối 2: Giá trị tài chính & Thuế */}
        <div /* allow-badge-border */ className="bg-blue-50/40 p-3 rounded border border-blue-100 space-y-3">
          <div className="font-bold text-slate-800 text-[13px] flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-blue-700 text-[18px]">payments</span>
              <span>Giá trị tài chính & Thuế</span>
            </div>
            <div className="text-[12px] font-bold text-slate-700">
              {flow === 'input' ? 'Còn phải trả: ' : (flow === 'output' ? 'Còn phải thu: ' : 'Chưa đối soát: ')}
              <span className={`px-2 py-0.5 rounded ${remaining > 0 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}`}>
                {remaining.toLocaleString('vi-VN')} đ
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Giá trị trước thuế</label>
              <input
                type="number"
                min="0"
                step="any"
                value={beforeTaxAmount || ''}
                onChange={e => handleBeforeTaxChange(Number(e.target.value))}
                placeholder="0"
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary text-right"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Thuế suất VAT (%)</label>
              <CustomSelect
                value={vatRate}
                searchable
                allowCustomInput
                placeholder="Nhập % VAT..."
                onChange={e => {
                  const parsed = parseFloat(String(e.target.value).replace(/[^\d.]/g, ''));
                  handleVatRateChange(Number.isFinite(parsed) ? parsed : 0);
                }}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary"
              >
                <option value={0}>0%</option>
                <option value={5}>5%</option>
                <option value={8}>8%</option>
                <option value={10}>10%</option>
              </CustomSelect>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tiền VAT</label>
              <input
                type="number"
                min="0"
                step="any"
                readOnly
                value={vatAmount || 0}
                className="w-full px-3 py-2 border border-slate-200 bg-slate-100 text-slate-600 rounded text-right cursor-not-allowed outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-blue-900 mb-1">
                {flow === 'output' ? 'Doanh thu dự toán (Sau VAT)' : 'Tổng tiền (gồm VAT)'}
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={totalAmount ? totalAmount : ''}
                onChange={e => handleTotalAmountChange(e.target.value === '' ? 0 : Number(e.target.value))}
                placeholder="0 (chưa có thể nhập sau)"
                className="w-full px-3 py-2 border border-blue-300 focus:border-blue-500 bg-white rounded focus:ring-1 focus:ring-primary font-bold text-right text-blue-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {flow === 'output' ? (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Giá trị đã nghiệm thu</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={acceptedAmount || ''}
                  onChange={e => setAcceptedAmount(Number(e.target.value))}
                  placeholder="0"
                  className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary text-right"
                />
              </div>
            ) : null}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {flow === 'input' ? 'Số tiền đã thanh toán' : (flow === 'output' ? 'Số tiền đã thu' : 'Số tiền đã thanh toán / đã thu')}
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={paidAmount || ''}
                onChange={e => setPaidAmount(Number(e.target.value))}
                placeholder="0"
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary text-right text-emerald-700 font-bold"
              />
            </div>
          </div>

          {flow === 'output' && (
            <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isSettled}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsSettled(checked);
                    if (checked && (!actualRevenue || actualRevenue === 0) && paidAmount > 0) {
                      setActualRevenue(paidAmount);
                    }
                  }}
                  className="w-4 h-4 accent-[#002060] rounded cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-800">
                  Đã chốt xong hợp đồng (chỉ thu phần thực tế)
                </span>
              </label>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Doanh thu thực tế (VNĐ)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={actualRevenue || ''}
                  onChange={e => setActualRevenue(e.target.value === '' ? 0 : Number(e.target.value))}
                  placeholder={paidAmount ? `${paidAmount}` : '0'}
                  className="w-full px-3 py-2 border border-emerald-300 bg-white rounded focus:ring-1 focus:ring-emerald-600 text-right font-bold text-emerald-800"
                />
              </div>
            </div>
          )}
        </div>

        {/* Khối 3: Ngày tháng & Quy tắc Hạn (QUAN TRỌNG: KHÔNG ĐƯỢC TỰ ĐỘNG LẤY NGÀY HÔM NAY) */}
        <div /* allow-badge-border */ className="bg-amber-50/40 p-3 rounded border border-amber-200/70 space-y-3">
          <div className="font-bold text-slate-800 text-[13px] flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-amber-700 text-[18px]">calendar_clock</span>
              <span>Thời hạn & Ngày chứng từ</span>
            </div>
            <span className="text-[11px] text-slate-500 font-normal italic">
              * Hạn thanh toán không bắt buộc. Để trống sẽ không bị báo quá hạn.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Ngày chứng từ / Ngày lập</label>
              <input
                type="date"
                value={sendDate}
                onChange={e => setSendDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block font-bold text-amber-900 mb-1 flex items-center justify-between">
                <span>{flow === 'input' ? 'Hạn thanh toán' : (flow === 'output' ? 'Hạn phải thu' : 'Thời hạn (nếu có)')}</span>
                {dueDate && (
                  <button
                    type="button"
                    onClick={() => setDueDate('')}
                    className="text-[11px] text-rose-600 hover:underline font-semibold cursor-pointer"
                  >
                    Xóa hạn (Để trống)
                  </button>
                )}
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
                placeholder="Chưa xác định hạn"
                className="w-full px-3 py-2 border border-amber-300 bg-white rounded focus:ring-1 focus:ring-amber-500 font-bold text-amber-900"
              />
              {!dueDate && (
                <div className="text-[11px] text-slate-500 mt-1">
                  Đang để trống: <b>Chưa xác định hạn</b> (Không nhắc hạn)
                </div>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {flow === 'input' ? 'Ngày thanh toán thực tế' : (flow === 'output' ? 'Ngày nhận tiền thực tế' : 'Ngày chi trả / nhận tiền thực tế')}
              </label>
              <input
                type="date"
                value={actualPaymentDate}
                onChange={e => setActualPaymentDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>
        </div>

        {/* Khối 4: Trạng thái & File đính kèm */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Trạng thái quy trình *</label>
            <CustomSelect
              searchable
              allowCustomInput
              placeholder="Chọn hoặc nhập trạng thái..."
              value={docStatus}
              onChange={e => setDocStatus(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary font-bold text-slate-800"
            >
              {statusOptions.map(st => (
                <option key={st} value={st}>{st}</option>
              ))}
            </CustomSelect>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Ghi chú thêm</label>
            <input
              type="text"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Ghi chú nội bộ..."
              className="w-full px-3 py-2 border border-slate-200 bg-white rounded focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        {/* Bộ chứng từ đính kèm (Checklist động) */}
        <div className="border border-slate-200 rounded bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
            <span className="font-bold text-slate-700 text-xs uppercase">Bộ chứng từ yêu cầu ({checklist.length})</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {checklistTemplates.length > 0 && (
                <CustomSelect
                  value=""
                  onChange={(e) => {
                    const tpl = checklistTemplates.find((t) => t.id === e.target.value);
                    if (tpl) {
                      setChecklist(
                        tpl.items.map((it, idx) => ({
                          id: `chk-tpl-${Date.now()}-${idx}`,
                          itemType: it.itemType || 'CUSTOM',
                          title: it.title,
                          isRequired: it.isRequired,
                          status: 'CHUA_CO',
                        }))
                      );
                    }
                  }}
                  className="h-8 w-auto min-w-[190px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
                >
                  <option value="">Áp dụng mẫu chứng từ...</option>
                  {checklistTemplates.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({t.items.length} mục)</option>
                  ))}
                </CustomSelect>
              )}
              <input
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="Tên mẫu..."
                className="text-[11px] px-2 py-1 border border-slate-200 rounded bg-white w-28"
              />
              <button
                type="button"
                disabled={!templateName.trim() || checklist.length === 0}
                onClick={() => {
                  const next = saveChecklistTemplate(templateName, flow, checklist);
                  setChecklistTemplates(next);
                  setTemplateName('');
                  triggerToast?.('Đã lưu mẫu chứng từ', 'success');
                }}
                className="px-2 py-1 border border-slate-200 rounded bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
              >
                Lưu thành mẫu
              </button>
              <button
                type="button"
                onClick={() =>
                  setChecklist((prev) => [
                    ...prev,
                    { id: `chk-${Date.now()}`, itemType: 'CUSTOM', title: '', isRequired: false, status: 'CHUA_CO' },
                  ])
                }
                className="px-2 py-1 rounded bg-[#002060] text-white text-[11px] font-semibold hover:bg-[#00184a] cursor-pointer"
              >
                + Thêm mục chứng từ
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-200 max-h-52 overflow-y-auto">
            {checklist.length === 0 ? (
              <div className="p-3 text-center text-slate-500 text-[11px]">Chưa có mục chứng từ nào. Bấm "+ Thêm mục chứng từ" để thêm.</div>
            ) : (
              checklist.map((item, idx) => (
                <div key={item.id || idx} className="flex items-center gap-2 px-3 py-1.5 bg-white">
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      setChecklist((prev) => prev.map((c, i) => (i === idx ? { ...c, title: val } : c)));
                    }}
                    placeholder="Nhập tên chứng từ..."
                    className="flex-1 min-w-0 px-2 py-1 text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-[#002060]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setChecklist((prev) => prev.map((c, i) => (i === idx ? { ...c, isRequired: !c.isRequired } : c)))
                    }
                    className={`shrink-0 px-2 py-1 text-[11px] font-semibold rounded border cursor-pointer ${
                      item.isRequired
                        // allow-badge-border
                        ? 'border-rose-200 bg-rose-50 text-rose-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {item.isRequired ? 'Bắt buộc' : 'Tùy chọn'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setChecklist((prev) => prev.filter((_, i) => i !== idx))}
                    className="shrink-0 w-6 h-6 flex items-center justify-center rounded border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                    title="Xóa mục"
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Đính kèm tài liệu */}
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Tệp đính kèm (PDF, Word, Ảnh hóa đơn...)</label>
          <FileUpload
            value={fileUrls}
            onChange={(val) => setFileUrls(Array.isArray(val) ? val : (val ? [val] : []))}
            multiple
          />
        </div>

        {/* Nút hành động */}
        {(() => {
          const isAutoOrYcmhEdit = Boolean(
            documentData &&
              (/YCMH[-_]/i.test(
                `${contractNo} ${contractName} ${documentData.contractNo || ''} ${documentData.contractName || ''} ${documentData.notes || ''}`
              ) ||
                Boolean(documentData.paymentRefId) ||
                /đơn hàng|mua hàng|ycmh|tự động/i.test(
                  `${documentData.subType || ''} ${documentData.notes || ''}`
                ) ||
                !isNonEmptyString(documentData.address))
          );
          const docVal = getMissingFields([
            { label: 'Loại hồ sơ', valid: isNonEmptyString(subType) },
            { label: 'Dự án', valid: isNonEmptyString(projectCode) },
            { label: 'Số hợp đồng / Chứng từ', valid: isNonEmptyString(contractNo) },
            { label: 'Tên đối tác / Đơn vị', valid: isNonEmptyString(partnerName) },
            ...(!isAutoOrYcmhEdit ? [{ label: 'Địa chỉ', valid: isNonEmptyString(address) }] : []),
          ]);
          return (
            <div className="flex items-center justify-end gap-2 pt-2.5 border-t border-slate-200">
              {!docVal.canSubmit && (
                <span className="text-[11px] text-[#DC2626] mr-auto">{docVal.summaryText}</span>
              )}
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-100 text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={!docVal.canSubmit || isSubmitting}
                className="h-8 px-3 bg-primary text-white rounded-lg text-xs font-semibold hover:bg-primary/90 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-[16px]">save</span>
                <span>{isSubmitting ? 'Đang lưu...' : 'Lưu hồ sơ'}</span>
              </button>
            </div>
          );
        })()}
      </form>
    </Modal>
  );
};
