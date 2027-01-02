import { DocumentTrack } from '@/types';

export type DocumentFlow = 'input' | 'output' | 'unclassified';

export const UNCLASSIFIED_SUBTYPES = [
  'Hồ sơ chưa phân loại',
  'Hợp đồng / Thỏa thuận chung',
  'Chứng từ tạm / Bàn giao tạm',
  'Biên bản / Công văn',
  'Hồ sơ đang chờ xác nhận',
  'Khác'
];

export const UNCLASSIFIED_STATUSES = [
  'Chưa xác định',
  'Chờ phân loại',
  'Đang đối soát',
  'Đang bổ sung hồ sơ',
  'Khác'
];

export const INPUT_SUBTYPES = [
  'Báo giá nhà cung cấp',
  'Đơn đặt hàng (PO)',
  'Hợp đồng mua/thuê/thầu phụ',
  'Biên bản giao hàng / Nghiệm thu đầu vào',
  'Hóa đơn nhà cung cấp (VAT)',
  'Đề nghị thanh toán',
  'Phiếu chi / Ủy nhiệm chi',
  'Chứng từ tạm ứng / Hoàn ứng',
  'Khác'
];

export const OUTPUT_SUBTYPES = [
  'Hợp đồng CĐT / Khách hàng',
  'Dự toán / Báo giá / Phụ lục',
  'Hồ sơ khối lượng',
  'Biên bản nghiệm thu',
  'Hồ sơ thanh toán từng đợt',
  'Hóa đơn xuất (VAT)',
  'Đề nghị thanh toán gửi khách hàng',
  'Chứng từ khách đã chuyển tiền',
  'Khác'
];

export const INPUT_STATUSES = [
  'Nháp',
  'Đang bổ sung hồ sơ',
  'Chờ duyệt',
  'Chờ thanh toán',
  'Thanh toán một phần',
  'Đã thanh toán – chờ ký xác nhận',
  'Đã thanh toán',
  'Đang đối soát',
  'Đã quyết toán',
  'Hủy'
];

export const OUTPUT_STATUSES = [
  'Nháp',
  'Đang lập hồ sơ',
  'Chờ gửi',
  'Đã gửi',
  'Chờ khách hàng xác nhận',
  'Được chấp thuận',
  'Đã xuất hóa đơn',
  'Thu một phần',
  'Đã thu – chờ ký xác nhận',
  'Đã thu đủ',
  'Đang đối soát',
  'Quá hạn'
];

// Tạo danh sách Checklist chuẩn cho từng loại hồ sơ (tách riêng Hồ sơ chính và Đợt hồ sơ con)
export const generateDefaultChecklist = (
  flow: DocumentFlow,
  _subType?: string,
  isBatchChild = false
): import('@/types').DocumentChecklistItem[] => {
  if (isBatchChild) {
    if (flow === 'input') {
      return [
        { id: 'chk-b-in-1', itemType: 'DE_NGHI', title: 'Đề nghị thanh toán đợt / Tờ trình duyệt chi', isRequired: true, status: 'CHUA_CO' },
        { id: 'chk-b-in-2', itemType: 'NGHIEM_THU', title: 'Biên bản giao hàng / Nghiệm thu đợt', isRequired: true, status: 'CHUA_CO' },
        { id: 'chk-b-in-3', itemType: 'HOA_DON', title: 'Hóa đơn tài chính (VAT) đợt', isRequired: true, status: 'CHUA_CO' },
        { id: 'chk-b-in-4', itemType: 'UNC_PHIEU_CHI', title: 'Ủy nhiệm chi (UNC) / Phiếu chi đợt', isRequired: true, status: 'CHUA_CO' },
        { id: 'chk-b-in-5', itemType: 'CHU_KY', title: 'Chữ ký / Biên lai xác nhận bên nhận tiền', isRequired: true, status: 'CHUA_CO' }
      ];
    }
    if (flow === 'output') {
      return [
        { id: 'chk-b-out-1', itemType: 'KHOI_LUONG', title: 'Hồ sơ khối lượng hoàn thành đợt', isRequired: true, status: 'CHUA_CO' },
        { id: 'chk-b-out-2', itemType: 'NGHIEM_THU', title: 'Biên bản nghiệm thu đợt', isRequired: true, status: 'CHUA_CO' },
        { id: 'chk-b-out-3', itemType: 'HOA_DON_XUAT', title: 'Hóa đơn GTGT đợt', isRequired: true, status: 'CHUA_CO' },
        { id: 'chk-b-out-4', itemType: 'DE_NGHI_THU', title: 'Đề nghị thanh toán đợt', isRequired: true, status: 'CHUA_CO' },
        { id: 'chk-b-out-5', itemType: 'SAO_KE_TIEN_VE', title: 'Sao kê ngân hàng / UNC đợt', isRequired: true, status: 'CHUA_CO' },
        { id: 'chk-b-out-6', itemType: 'BIEN_BAN_DOI_CHIEU', title: 'Biên bản đối chiếu công nợ đợt', isRequired: true, status: 'CHUA_CO' }
      ];
    }
    return [
      { id: 'chk-b-unc-1', itemType: 'GIAY_TO', title: 'Chứng từ phát sinh đợt', isRequired: true, status: 'CHUA_CO' },
      { id: 'chk-b-unc-2', itemType: 'BIEN_BAN', title: 'Biên bản bàn giao / Xác nhận đợt', isRequired: false, status: 'CHUA_CO' }
    ];
  }

  if (flow === 'input') {
    return [
      { id: 'chk-1', itemType: 'HOP_DONG', title: 'Báo giá / Hợp đồng nguyên tắc / Đơn đặt hàng (PO)', isRequired: true, status: 'CHUA_CO' },
      { id: 'chk-2', itemType: 'PHAP_LY', title: 'Bảo lãnh / Hồ sơ pháp lý hợp đồng', isRequired: false, status: 'CHUA_CO' },
      { id: 'chk-3', itemType: 'QUYET_TOAN', title: 'Biên bản thanh lý / Quyết toán tổng', isRequired: false, status: 'CHUA_CO' }
    ];
  } else if (flow === 'output') {
    return [
      { id: 'chk-out-1', itemType: 'HOP_DONG', title: 'Hợp đồng kinh tế / Phụ lục ký với CĐT', isRequired: true, status: 'CHUA_CO' },
      { id: 'chk-out-2', itemType: 'PHAP_LY', title: 'Bảo lãnh / Hồ sơ pháp lý hợp đồng', isRequired: false, status: 'CHUA_CO' },
      { id: 'chk-out-3', itemType: 'QUYET_TOAN', title: 'Biên bản thanh lý / Quyết toán tổng', isRequired: false, status: 'CHUA_CO' }
    ];
  } else {
    return [
      { id: 'chk-unc-1', itemType: 'GIAY_TO', title: 'Giấy tờ / Hồ sơ gốc cần xác minh', isRequired: true, status: 'CHUA_CO' },
      { id: 'chk-unc-2', itemType: 'BIEN_BAN', title: 'Biên bản làm việc / Giao nhận', isRequired: false, status: 'CHUA_CO' }
    ];
  }
};

export const formatDateTimeDisplay = (dateStr?: string | null) => {
  if (!dateStr) return '-';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${hh}:${min} ${dd}/${mm}/${d.getFullYear()}`;
  } catch {
    return String(dateStr);
  }
};

export const formatCurrency = (val?: number | null) => {
  if (val === undefined || val === null || isNaN(val)) return '0 đ';
  return Number(val).toLocaleString('vi-VN') + ' đ';
};

export interface SavedPartnerInfo {
  id: string;
  flow: DocumentFlow;
  partnerName: string;
  partnerAddress?: string;
  partnerTaxCode?: string;
  partnerPhone?: string;
  partnerContact?: string;
  partnerBankAccount?: string;
  partnerBankName?: string;
  updatedAt: string;
}

const PARTNER_HISTORY_KEY = 'titsmart_doc_partner_history';

export const loadSavedPartners = (flow?: DocumentFlow): SavedPartnerInfo[] => {
  try {
    const raw = localStorage.getItem(PARTNER_HISTORY_KEY);
    if (!raw) return [];
    const list: SavedPartnerInfo[] = JSON.parse(raw);
    return flow ? list.filter((p) => p.flow === flow) : list;
  } catch {
    return [];
  }
};

export const savePartnerToHistory = (partner: Omit<SavedPartnerInfo, 'id' | 'updatedAt'>) => {
  const name = (partner.partnerName || '').trim();
  if (!name) return;
  try {
    const all = loadSavedPartners();
    const key = `${partner.flow}::${name.toLowerCase()}::${(partner.partnerTaxCode || '').trim().toLowerCase()}`;
    const existingIdx = all.findIndex(
      (p) => `${p.flow}::${p.partnerName.trim().toLowerCase()}::${(p.partnerTaxCode || '').trim().toLowerCase()}` === key
    );
    const entry: SavedPartnerInfo = {
      ...partner,
      partnerName: name,
      id: existingIdx >= 0 ? all[existingIdx].id : `partner-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    const next = existingIdx >= 0
      ? [entry, ...all.filter((_, i) => i !== existingIdx)]
      : [entry, ...all].slice(0, 50);
    localStorage.setItem(PARTNER_HISTORY_KEY, JSON.stringify(next));
  } catch {}
};

export interface ChecklistTemplate {
  id: string;
  name: string;
  flow: DocumentFlow;
  items: Array<{ itemType: string; title: string; isRequired: boolean }>;
  createdAt: string;
}

const CHECKLIST_TEMPLATES_KEY = 'titsmart_doc_checklist_templates';

export const loadChecklistTemplates = (flow?: DocumentFlow): ChecklistTemplate[] => {
  try {
    const raw = localStorage.getItem(CHECKLIST_TEMPLATES_KEY);
    if (!raw) return [];
    const list: ChecklistTemplate[] = JSON.parse(raw);
    return flow ? list.filter((t) => t.flow === flow) : list;
  } catch {
    return [];
  }
};

export const saveChecklistTemplate = (
  name: string,
  flow: DocumentFlow,
  items: import('@/types').DocumentChecklistItem[]
): ChecklistTemplate[] => {
  const cleanName = name.trim();
  if (!cleanName || items.length === 0) return loadChecklistTemplates(flow);
  try {
    const all = loadChecklistTemplates();
    const newTpl: ChecklistTemplate = {
      id: `tpl-${Date.now()}`,
      name: cleanName,
      flow,
      items: items.map((it) => ({
        itemType: it.itemType || 'CUSTOM',
        title: it.title.trim(),
        isRequired: !!it.isRequired,
      })),
      createdAt: new Date().toISOString(),
    };
    const next = [newTpl, ...all.filter((t) => !(t.flow === flow && t.name.toLowerCase() === cleanName.toLowerCase()))];
    localStorage.setItem(CHECKLIST_TEMPLATES_KEY, JSON.stringify(next));
    return next.filter((t) => t.flow === flow);
  } catch {
    return loadChecklistTemplates(flow);
  }
};

export const formatDateDisplay = (dateStr?: string | null) => {
  if (!dateStr || !dateStr.trim()) return '-';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('vi-VN');
  } catch {
    return dateStr;
  }
};

/**
 * Tính hạn theo quy tắc:
 * - Hạn thanh toán / Hạn phải thu là tùy chọn (không bắt buộc).
 * - Nếu dueDate null/rỗng: Trả về { status: 'none', text: 'Chưa xác định hạn' }
 * - Chỉ khi có dueDate thực sự thì mới tính:
 *    + Quá hạn: diffDays < 0
 *    + Sắp đến hạn: diffDays <= remindDays
 *    + Còn hạn: diffDays > remindDays
 */
export const calculateDocumentDueInfo = (doc: DocumentTrack) => {
  // Nếu đã thanh toán đủ hoặc hoàn thành thì không báo hạn nữa
  const isCompletedOrPaid = doc.isCompleted || 
    doc.paymentStatus?.includes('Đã thanh toán') || 
    doc.paymentStatus?.includes('Đã thu đủ') ||
    doc.docStatus === 'Đã thanh toán' ||
    doc.docStatus === 'Đã thu đủ' ||
    doc.docStatus === 'Hủy';

  if (!doc.dueDate || !String(doc.dueDate).trim()) {
    return {
      status: 'none' as const,
      hasDueDate: false,
      daysLeft: null,
      text: 'Chưa xác định hạn',
      badgeClass: 'text-slate-400 bg-slate-100 border-slate-200'
    };
  }

  if (isCompletedOrPaid) {
    return {
      status: 'completed' as const,
      hasDueDate: true,
      daysLeft: null,
      text: 'Đã hoàn tất',
      badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200'
    };
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const due = new Date(doc.dueDate);
  if (isNaN(due.getTime())) {
    return {
      status: 'none' as const,
      hasDueDate: false,
      daysLeft: null,
      text: 'Chưa xác định hạn',
      badgeClass: 'text-slate-400 bg-slate-100 border-slate-200'
    };
  }
  due.setHours(0, 0, 0, 0);

  const diffTime = due.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  const remind = doc.remindDays ?? 3;

  if (diffDays < 0) {
    return {
      status: 'overdue' as const,
      hasDueDate: true,
      daysLeft: diffDays,
      text: `Quá hạn ${Math.abs(diffDays)} ngày`,
      badgeClass: 'text-rose-700 bg-rose-50 border-rose-200 font-bold'
    };
  } else if (diffDays === 0) {
    return {
      status: 'due_today' as const,
      hasDueDate: true,
      daysLeft: 0,
      text: 'Hạn hôm nay 🔔',
      badgeClass: 'text-amber-800 bg-white border-amber-300 font-bold'
    };
  } else if (diffDays <= remind) {
    return {
      status: 'warning' as const,
      hasDueDate: true,
      daysLeft: diffDays,
      text: `Còn ${diffDays} ngày`,
      badgeClass: 'text-slate-700 bg-slate-50 border-slate-200 font-medium'
    };
  }

  return {
    status: 'normal' as const,
    hasDueDate: true,
    daysLeft: diffDays,
    text: `Còn ${diffDays} ngày`,
    badgeClass: 'text-slate-600 bg-slate-50 border-slate-200'
  };
};

/** Phân loại luồng hồ sơ (fallback cho dữ liệu cũ) */
export const resolveDocumentFlow = (doc: DocumentTrack): DocumentFlow => {
  if (doc.flowType === 'input' || doc.flowType === 'output') return doc.flowType;
  // Dữ liệu lịch sử không có flowType phải được người có quyền xác nhận. Không dùng
  // side/docType để tự đoán vì dễ đảo chiều công nợ phải thu/phải trả.
  return 'unclassified';
};
