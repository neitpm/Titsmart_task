import React, { useState, useMemo, useRef } from 'react';
import ExcelJS from 'exceljs';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { Modal } from '../common/Modal';
import { CustomSelect } from '../common/CustomSelect';
import { StatusTransitionPill } from '../common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { pushToUsers } from '../../services/notificationDispatchService';
import { Material, Project } from '../../types';
import { saveBlobFile } from '../../utils/nativeFileUtils';

export interface ExportSlipItem {
  id: string;
  materialId?: string;
  code: string;
  name: string;
  specs?: string;
  unit: string;
  quantity: number;
  serialNumber: string;
  note: string;
}

interface ExportSlipModalProps {
  isOpen: boolean;
  onClose: () => void;
  materials: Material[];
  projects: Project[];
  currentProjectCode?: string | null;
  initialSlip?: any | null;
  onSubmitExport?: (payload: {
    slipNo: string;
    exportDate: string;
    receiverName: string;
    receiverRole: string;
    projectCode: string;
    projectName: string;
    reason: string;
    location: string;
    goodsItems: ExportSlipItem[];
    equipmentItems: ExportSlipItem[];
  }) => Promise<void>;
  mode?: 'EXPORT' | 'IMPORT';
}

const createEmptyRow = (): ExportSlipItem => ({
  id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  code: '',
  name: '',
  unit: 'Cái',
  quantity: 1,
  serialNumber: '',
  note: '',
});

export const ExportSlipModal: React.FC<ExportSlipModalProps> = ({
  isOpen,
  onClose,
  materials,
  projects,
  currentProjectCode,
  initialSlip,
  onSubmitExport,
  mode: slipMode = 'EXPORT',
}) => {
  const today = new Date().toISOString().split('T')[0];
  const [slipNo] = useState(() => initialSlip?.slipNo || `PXK-NB/${new Date().getFullYear()}/${String(Math.floor(100 + Math.random() * 900))}`);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [receiverSignature, setReceiverSignature] = useState<string>(initialSlip?.receiverSignature || '');
  const [keeperSignature, setKeeperSignature] = useState<string>(initialSlip?.keeperSignature || '');
  const [signingRole, setSigningRole] = useState<'receiver' | 'keeper' | null>(null);
  const sigCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = React.useRef(false);
  const [exportDate, setExportDate] = useState(initialSlip?.exportDate || today);
  const [receiverName, setReceiverName] = useState(initialSlip?.receiverName || '');
  const [receiverRole, setReceiverRole] = useState(initialSlip?.receiverRole || '');
  const [selectedProjCode, setSelectedProjCode] = useState(initialSlip?.projectCode || currentProjectCode || '');
  const [reason, setReason] = useState(initialSlip?.reason || 'Xuất vật tư, hàng hóa, thiết bị phục vụ thi công dự án');
  const [location, setLocation] = useState(initialSlip?.location || '');

  const [goodsItems, setGoodsItems] = useState<ExportSlipItem[]>(
    initialSlip?.goodsItems?.length ? initialSlip.goodsItems : [createEmptyRow()]
  );
  const [equipmentItems, setEquipmentItems] = useState<ExportSlipItem[]>(
    initialSlip?.equipmentItems?.length ? initialSlip.equipmentItems : [createEmptyRow()]
  );
  const [mode, setMode] = useState<'edit' | 'preview'>(initialSlip ? 'preview' : 'edit');
  const [submitting, setSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [hasSubmittedExport, setHasSubmittedExport] = useState(Boolean(initialSlip));

  const engineers = useRealtimeStore((s) => s.engineers);
  const inventoryTransactions = useRealtimeStore((s) => s.inventoryTransactions || []);
  const selectedProj = useMemo(
    () => projects.find((p) => p.code === selectedProjCode || p.id === selectedProjCode),
    [projects, selectedProjCode]
  );

  const filteredMaterials = useMemo(() => {
    if (!selectedProjCode) return materials;
    return materials.filter(
      (m) =>
        m.projectCode === selectedProjCode ||
        (selectedProj?.code && m.projectCode === selectedProj.code) ||
        (selectedProj?.id && m.projectCode === selectedProj.id)
    );
  }, [materials, selectedProjCode, selectedProj]);

  const requestedQtyByMaterialId = useMemo(() => {
    const counts: Record<string, number> = {};
    [...goodsItems, ...equipmentItems].forEach((row) => {
      if (row.materialId) {
        counts[row.materialId] = (counts[row.materialId] || 0) + Number(row.quantity || 0);
      }
    });
    return counts;
  }, [goodsItems, equipmentItems]);

  const materialsById = useMemo(() => {
    const map = new Map<string, Material>();
    materials.forEach((m) => map.set(m.id, m));
    return map;
  }, [materials]);

  const getRowStockError = (row: ExportSlipItem): string | null => {
    if (slipMode !== 'EXPORT') return null;
    const hasContent = Boolean(row.materialId || row.name.trim());
    if (!hasContent) return null;
    const qty = Number(row.quantity || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      return 'Số lượng xuất phải > 0';
    }
    if (row.materialId) {
      const mat = materialsById.get(row.materialId);
      const avail = Number(mat?.currentStock ?? 0);
      const totalReq = requestedQtyByMaterialId[row.materialId] || 0;
      if (avail <= 0 || totalReq > avail) {
        return `Tồn kho không đủ (Hiện còn: ${avail} ${mat?.unit || row.unit || ''}, không được xuất âm)`;
      }
    }
    return null;
  };

  const hasAnyRowStockError = useMemo(() => {
    if (slipMode !== 'EXPORT') return false;
    return [...goodsItems, ...equipmentItems].some((r) => getRowStockError(r) !== null);
  }, [slipMode, goodsItems, equipmentItems, requestedQtyByMaterialId, materialsById]);

  const hasAtLeastOneValidRow = useMemo(() => {
    return (
      goodsItems.some((i) => i.name.trim() && Number(i.quantity) > 0) ||
      equipmentItems.some((i) => i.name.trim() && Number(i.quantity) > 0)
    );
  }, [goodsItems, equipmentItems]);

  const canSubmitSlip = hasAtLeastOneValidRow && !hasAnyRowStockError;

  const handleSelectMaterial = (rowId: string, matId: string, listType: 'goods' | 'equipment') => {
    const mat = materials.find((m) => m.id === matId);
    const updater = (prev: ExportSlipItem[]) =>
      prev.map((r) =>
        r.id === rowId
          ? {
              ...r,
              materialId: mat?.id,
              code: mat?.code || '',
              name: mat?.name || '',
              unit: mat?.unit || 'Cái',
            }
          : r
      );
    if (listType === 'goods') setGoodsItems(updater);
    else setEquipmentItems(updater);
  };

  const updateRow = (
    rowId: string,
    field: keyof ExportSlipItem,
    val: string | number,
    listType: 'goods' | 'equipment'
  ) => {
    const updater = (prev: ExportSlipItem[]) =>
      prev.map((r) => (r.id === rowId ? { ...r, [field]: val } : r));
    if (listType === 'goods') setGoodsItems(updater);
    else setEquipmentItems(updater);
  };

  const handleSaveAndPrint = async () => {
    const validGoods = goodsItems.filter((i) => i.name.trim() && i.quantity > 0);
    const validEquip = equipmentItems.filter((i) => i.name.trim() && i.quantity > 0);
    if (validGoods.length === 0 && validEquip.length === 0) {
      setAlertMessage('Vui lòng nhập ít nhất 1 mục Hàng hóa hoặc Máy móc, thiết bị!');
      return;
    }
    if (hasAnyRowStockError) {
      setAlertMessage('Có vật tư vượt quá tồn kho hiện tại hoặc số lượng <= 0. Vui lòng kiểm tra lại!');
      return;
    }
    setMode('preview');
  };

  const handleSaveSlip = async () => {
    if (isSubmittingRef.current) return;
    const validGoods = goodsItems.filter((i) => i.name.trim() && i.quantity > 0);
    const validEquip = equipmentItems.filter((i) => i.name.trim() && i.quantity > 0);
    if (validGoods.length === 0 && validEquip.length === 0) {
      setAlertMessage('Vui lòng nhập ít nhất 1 mục Hàng hóa hoặc Máy móc, thiết bị!');
      return;
    }
    if (hasAnyRowStockError) {
      setAlertMessage('Không đủ tồn kho để xuất! Vui lòng kiểm tra lại số lượng.');
      return;
    }
    if (onSubmitExport && !hasSubmittedExport) {
      isSubmittingRef.current = true;
      setSubmitting(true);
      try {
        await onSubmitExport({
          slipNo,
          exportDate,
          receiverName: receiverName.trim(),
          receiverRole: receiverRole.trim(),
          projectCode: selectedProj?.code || selectedProjCode || '',
          projectName: selectedProj?.name || '',
          reason: reason.trim(),
          location: location.trim(),
          goodsItems: validGoods,
          equipmentItems: validEquip,
        });
        setHasSubmittedExport(true);
        const recEng = engineers.find((x) => x.name === receiverName.trim());
        if (recEng) {
          const targets = [recEng.id, recEng.name].filter(Boolean) as string[];
          const msg = `Bạn có phiếu xuất kho [${slipNo}] (${validGoods.length + validEquip.length} mục) cần xác nhận nhận hàng.`;
          useRealtimeStore.getState().addNotification({
            title: `Phiếu xuất kho [${slipNo}]`,
            message: msg,
            type: `export_slip:::${recEng.id || ''}:::${recEng.name || ''}`,
            link: `/materials?tab=transactions&openSlipList=1&highlightSlip=${encodeURIComponent(slipNo)}`,
          } as any);
          pushToUsers(targets, `Phiếu xuất kho [${slipNo}]`, msg, { slipNo });
        }
      } catch (err: any) {
        setAlertMessage(err?.message || 'Có lỗi xảy ra khi xác nhận xuất kho!');
        return;
      } finally {
        isSubmittingRef.current = false;
        setSubmitting(false);
      }
    }
    try {
      const raw = localStorage.getItem('titsmart_export_slips');
      const list = raw ? JSON.parse(raw) : [];
      const slipRecord = {
        slipNo,
        exportDate,
        receiverName: receiverName.trim(),
        receiverRole: receiverRole.trim(),
        projectCode: selectedProj?.code || selectedProjCode || '',
        projectName: selectedProj?.name || '',
        reason: reason.trim(),
        location: location.trim(),
        goodsItems: validGoods,
        equipmentItems: validEquip,
        receiverSignature,
        keeperSignature,
        createdAt: initialSlip?.createdAt || new Date().toISOString(),
      };
      const nextList = [slipRecord, ...list.filter((s: any) => s.slipNo !== slipNo)];
      localStorage.setItem('titsmart_export_slips', JSON.stringify(nextList.slice(0, 100)));
    } catch {}
    onClose();
  };

  const dateObj = exportDate ? new Date(exportDate) : new Date();
  const dayStr = String(dateObj.getDate()).padStart(2, '0');
  const monthStr = String(dateObj.getMonth() + 1).padStart(2, '0');
  const yearStr = String(dateObj.getFullYear());

  const handleExportPdf = async () => {
    const printEl = document.getElementById('export-slip-print-area');
    if (!printEl) return;

    const canvas = await html2canvas(printEl, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
    });
    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 10;
    const imgWidth = pageWidth - margin * 2;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    let heightLeft = imgHeight;
    let position = margin;

    pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
    heightLeft -= pageHeight - margin * 2;

    while (heightLeft > 0) {
      position = heightLeft - imgHeight + margin;
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
      heightLeft -= pageHeight - margin * 2;
    }

    await saveBlobFile(pdf.output('blob'), `Phieu_xuat_kho_${slipNo || 'XK'}.pdf`);
  };

  const handleExportExcel = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Phiếu xuất kho');
    ws.columns = [
      { width: 6 },
      { width: 16 },
      { width: 32 },
      { width: 10 },
      { width: 12 },
      { width: 20 },
      { width: 24 },
    ];

    const baseFont: Partial<ExcelJS.Font> = { name: 'Times New Roman', size: 10 };
    const boldFont: Partial<ExcelJS.Font> = { name: 'Times New Roman', size: 10, bold: true };
    const borderThin: Partial<ExcelJS.Borders> = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    };

    ws.addRow(['ĐƠN VỊ: CÔNG TY TNHH TITSMART']).font = { ...boldFont, color: { argb: 'FF002060' } };
    ws.addRow(['Địa chỉ: 175/87/23 Đường số 2, Tổ 9, Kp1, phường Tăng Nhơn Phú, Tp. HCM']).font = baseFont;
    ws.addRow(['Bộ phận / Kho xuất: Kho Tổng – Kho Vật tư & Thiết bị Dự án']).font = baseFont;
    ws.addRow([]);

    try {
      const resp = await fetch('/logo-phieu-xuat-kho.png');
      if (resp.ok) {
        const imgBuf = await resp.arrayBuffer();
        const imageId = wb.addImage({ buffer: imgBuf, extension: 'png' });
        ws.addImage(imageId, {
          tl: { col: 5.3, row: 0 },
          ext: { width: 135, height: 62 },
        });
      }
    } catch {
      // ignore if logo fails to load
    }

    const titleRow = ws.addRow(['PHIẾU XUẤT KHO']);
    ws.mergeCells(titleRow.number, 1, titleRow.number, 7);
    titleRow.getCell(1).font = { name: 'Times New Roman', size: 14, bold: true, color: { argb: 'FF002060' } };
    titleRow.getCell(1).alignment = { horizontal: 'center' };

    const subRow = ws.addRow([`Ngày ${dayStr} tháng ${monthStr} năm ${yearStr}   |   Số: ${slipNo}`]);
    ws.mergeCells(subRow.number, 1, subRow.number, 7);
    subRow.getCell(1).font = { ...baseFont, italic: true };
    subRow.getCell(1).alignment = { horizontal: 'center' };

    ws.addRow([]);
    ws.addRow([`Họ và tên người nhận hàng: ${receiverName || '........................................'}`, '', '', '', `Bộ phận / Chức vụ: ${receiverRole || '................'}`]).font = baseFont;
    ws.addRow([`Dự án / Công trình: ${selectedProj?.name || '........................................'}`, '', '', '', `Địa điểm giao nhận: ${location || '................'}`]).font = baseFont;
    ws.addRow([`Lý do xuất kho: ${reason || '........................................'}`]).font = baseFont;
    ws.addRow([]);

    const headerRow = ws.addRow(['STT', 'Mã vật tư', 'Tên vật tư / Thiết bị', 'ĐVT', 'Số lượng', 'Serial / Quy cách', 'Ghi chú']);
    headerRow.eachCell((cell) => {
      cell.font = { ...boldFont, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002060' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = borderThin;
    });

    const addSection = (label: string, list: ExportSlipItem[]) => {
      const secRow = ws.addRow([label]);
      ws.mergeCells(secRow.number, 1, secRow.number, 7);
      secRow.getCell(1).font = boldFont;
      secRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      for (let c = 1; c <= 7; c++) secRow.getCell(c).border = borderThin;

      const valid = list.filter((i) => i.name.trim());
      if (valid.length === 0) {
        const emptyRow = ws.addRow(['(Không có)']);
        ws.mergeCells(emptyRow.number, 1, emptyRow.number, 7);
        emptyRow.getCell(1).font = { ...baseFont, italic: true };
        emptyRow.getCell(1).alignment = { horizontal: 'center' };
        for (let c = 1; c <= 7; c++) emptyRow.getCell(c).border = borderThin;
        return;
      }

      valid.forEach((item, idx) => {
        const r = ws.addRow([idx + 1, item.code, item.name, item.unit, item.quantity, item.serialNumber, item.note]);
        r.eachCell((cell, colNumber) => {
          cell.font = baseFont;
          cell.border = borderThin;
          cell.alignment = { horizontal: colNumber === 1 || colNumber === 4 ? 'center' : colNumber === 5 ? 'right' : 'left', vertical: 'middle' };
        });
      });
    };

    addSection('A. HÀNG HÓA (Vật tư tiêu hao / Phụ kiện)', goodsItems);
    addSection('B. CÔNG CỤ DỤNG CỤ (Tài sản cho mượn / Phải thu hồi)', equipmentItems);

    ws.addRow([]);
    const sigHeader = ws.addRow(['', 'Người nhận hàng', '', '', '', 'Thủ kho', '']);
    sigHeader.font = boldFont;
    sigHeader.getCell(2).alignment = { horizontal: 'center' };
    sigHeader.getCell(6).alignment = { horizontal: 'center' };
    const sigSub = ws.addRow(['', '(Ký, họ tên)', '', '', '', '(Ký, họ tên)', '']);
    sigSub.font = { ...baseFont, italic: true };
    sigSub.getCell(2).alignment = { horizontal: 'center' };
    sigSub.getCell(6).alignment = { horizontal: 'center' };

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await saveBlobFile(blob, `Phieu_xuat_kho_${slipNo || 'XK'}.xlsx`);
  };

  const getSerialPoolForRow = (row: ExportSlipItem): { available: string[]; hasHistory: boolean } => {
    const mat = row.materialId ? materialsById.get(row.materialId) : undefined;
    const matNameLower = String(row.name || mat?.name || '').trim().toLowerCase();
    const matCodeLower = String(row.code || mat?.code || '').trim().toLowerCase();
    if (!row.materialId && !matNameLower && !matCodeLower) return { available: [], hasHistory: false };

    const importedSet = new Set<string>();
    const exportedSet = new Set<string>();

    const splitTokens = (raw?: string) =>
      String(raw || '')
        .split(/[,;\n|]+/)
        .map((s) => s.trim())
        .filter((s) => s && s !== '-');

    if (mat?.specs) {
      splitTokens(mat.specs).forEach((s) => importedSet.add(s));
    }

    inventoryTransactions.forEach((tx: any) => {
      const sameMat =
        (row.materialId && tx.materialId === row.materialId) ||
        (matCodeLower && String(tx.materialCode || '').trim().toLowerCase() === matCodeLower) ||
        (matNameLower && String(tx.materialName || '').trim().toLowerCase() === matNameLower);
      if (!sameMat) return;
      const tokens = splitTokens(tx.specs);
      if (tx.type === 'IMPORT') {
        tokens.forEach((s) => importedSet.add(s));
      } else if (tx.type === 'EXPORT' && tx.custodyStatus !== 'RETURNED') {
        tokens.forEach((s) => exportedSet.add(s));
      }
    });

    const allImported = Array.from(importedSet);
    const available = allImported.filter((s) => !exportedSet.has(s));
    return { available, hasHistory: allImported.length > 0 };
  };

  const renderSerialInputs = (row: ExportSlipItem, listType: 'goods' | 'equipment') => {
    const serials = row.serialNumber ? row.serialNumber.split(/,\s*/) : [''];
    const hasSelectedMaterial = Boolean(row.materialId || row.name.trim());
    const { available: availableSerials, hasHistory } =
      slipMode === 'EXPORT' && hasSelectedMaterial
        ? getSerialPoolForRow(row)
        : { available: [], hasHistory: false };

    const updateSerials = (next: string[]) => {
      updateRow(row.id, 'serialNumber', next.join(', '), listType);
    };

    if (slipMode === 'EXPORT' && !hasSelectedMaterial) {
      return (
        <CustomSelect
          disabled
          value=""
          className="w-full h-8 rounded-lg border border-slate-200 px-2 bg-slate-100 text-slate-500 text-xs font-medium"
        >
          <option value="">-- Chọn vật tư trước --</option>
        </CustomSelect>
      );
    }

    if (slipMode === 'EXPORT' && hasHistory && availableSerials.length === 0 && !serials.some(Boolean)) {
      return (
        <CustomSelect
          disabled
          value=""
          className="w-full h-8 rounded-lg border border-slate-200 px-2 bg-slate-100 text-amber-700 text-xs font-medium"
        >
          <option value="">-- Đã xuất hết Serial --</option>
        </CustomSelect>
      );
    }

    return (
      <div className="space-y-1">
        {serials.map((sn, sIdx) => {
          const useDropdown = slipMode === 'EXPORT' && (availableSerials.length > 0 || hasHistory);
          const optionsForSlot = Array.from(
            new Set([...availableSerials, ...(sn.trim() ? [sn.trim()] : [])])
          );
          return (
            <div key={sIdx} className="flex items-center gap-1">
              {useDropdown ? (
                <CustomSelect
                  value={sn}
                  searchable
                  onChange={(e) => {
                    const next = [...serials];
                    next[sIdx] = e.target.value;
                    updateSerials(next);
                  }}
                  className="w-full border border-slate-200 rounded px-1.5 py-1 bg-white text-[11px] font-sans tabular-nums"
                >
                  <option value="">-- Chọn Serial Number --</option>
                  {optionsForSlot.map((opt) => {
                    const pickedInOtherSlot = serials.some((other, oi) => oi !== sIdx && other.trim() === opt);
                    return (
                      <option key={opt} value={opt} disabled={pickedInOtherSlot}>
                        {opt}
                      </option>
                    );
                  })}
                </CustomSelect>
              ) : (
                <input
                  type="text"
                  value={sn}
                  placeholder={serials.length > 1 ? `Serial ${sIdx + 1}` : 'Nhập S/N (nếu có)'}
                  onChange={(e) => {
                    const next = [...serials];
                    next[sIdx] = e.target.value;
                    updateSerials(next);
                  }}
                  className="w-full border border-slate-200 rounded px-1.5 py-1"
                />
              )}
              {sIdx === 0 ? (
                <button
                  type="button"
                  onClick={() => updateSerials([...serials, ''])}
                  title="Thêm Serial Number"
                  className="shrink-0 w-6 h-6 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[14px]">add</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => updateSerials(serials.filter((_, i) => i !== sIdx))}
                  title="Xóa Serial"
                  // allow-badge-border
                  className="shrink-0 w-6 h-6 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[14px]">close</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'edit' ? `Lập Phiếu Xuất Kho [${slipNo}]` : `Xem trước & In Phiếu Xuất Kho [${slipNo}]`}
      size="2xl"
      icon="outbox"
    >
      {mode === 'edit' ? (
        <div className="p-4 space-y-4 text-xs">
          {useUIStore.getState().modalLayoutMode === 'enterprise' && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/80">
              <StatusTransitionPill fromLabel="Lập phiếu xuất" toLabel="Duyệt & Xuất kho" tone="blue" />
              <span className="text-[11px] font-sans tabular-nums text-slate-600">
                {slipNo}{receiverName ? ` · Nhận: ${receiverName}` : ''}
              </span>
            </div>
          )}
          {/* Thông tin chung */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Họ và tên người nhận hàng</label>
              <div className="space-y-1">
                <CustomSelect
                  value={engineers.find((x) => x.name === receiverName)?.id || ''}
                  onChange={(e) => {
                    const eng = engineers.find((x) => x.id === e.target.value);
                    if (eng) {
                      setReceiverName(eng.name || '');
                      setReceiverRole((eng as any).title || (eng as any).position || eng.role || '');
                    }
                  }}
                  searchable
                  className="w-full border border-slate-300 rounded px-2 py-1 bg-white outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="">-- Chọn nhân sự --</option>
                  {engineers.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.name}
                    </option>
                  ))}
                </CustomSelect>
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Bộ phận / Chức vụ</label>
              <input
                type="text"
                value={receiverRole}
                onChange={(e) => setReceiverRole(e.target.value)}
                placeholder="VD: Kỹ sư thi công"
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Ngày xuất kho</label>
              <input
                type="date"
                value={exportDate}
                onChange={(e) => setExportDate(e.target.value)}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Dự án / Công trình</label>
              <CustomSelect
                value={selectedProjCode}
                onChange={(e) => {
                  const code = e.target.value;
                  setSelectedProjCode(code);
                  const proj = projects.find((p) => p.code === code || p.id === code);
                  const projLoc = proj?.location || (proj as any)?.address || (proj as any)?.siteAddress || '';
                  if (projLoc) setLocation(projLoc);
                }}
                searchable
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">-- Chọn dự án --</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </CustomSelect>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Địa điểm giao nhận / Công trường</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="VD: Công trường TBA 110kV..."
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Lý do xuất kho</label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          {/* Phần A: Hàng hóa */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#002060]">A. HÀNG HÓA (Vật tư xuất cho dự án)</span>
              <button
                type="button"
                onClick={() => setGoodsItems((p) => [...p, createEmptyRow()])}
                className="px-2.5 py-1 rounded bg-blue-50 text-[#002060] hover:bg-blue-100 font-bold cursor-pointer"
              >
                + Thêm dòng
              </button>
            </div>
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-1.5 px-2 w-8 text-center">STT</th>
                    <th className="py-1.5 px-2 min-w-[200px]">Chọn vật tư / Nội dung</th>
                    <th className="py-1.5 px-2 w-32">Mô tả / Quy cách</th>
                    <th className="py-1.5 px-2 w-28">Mã vật tư</th>
                    <th className="py-1.5 px-2 w-16 text-center">ĐVT</th>
                    <th className="py-1.5 px-2 w-20 text-right">Số lượng</th>
                    <th className="py-1.5 px-2 w-28">Serial Number</th>
                    <th className="py-1.5 px-2 min-w-[120px]">Ghi chú / Tình trạng</th>
                    <th className="py-1.5 px-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {goodsItems.map((row, idx) => (
                    <tr key={row.id}>
                      <td className="py-1.5 px-2 text-center text-slate-500">{idx + 1}</td>
                      <td className="py-1.5 px-2 space-y-1">
                        <CustomSelect
                          value={row.materialId || ''}
                          onChange={(e) => handleSelectMaterial(row.id, e.target.value, 'goods')}
                          searchable
                          className="w-full border border-slate-200 rounded px-1.5 py-1 bg-white"
                        >
                          <option value="">-- Chọn từ kho hoặc nhập tay --</option>
                          {filteredMaterials.map((m) => {
                            const stock = Number(m.currentStock ?? 0);
                            const isDisabled = slipMode === 'EXPORT' && stock <= 0;
                            return (
                              <option key={m.id} value={m.id} disabled={isDisabled}>
                                {m.code ? `[${m.code}] ` : ''}{m.name} {isDisabled ? `(Hết hàng · Tồn: ${stock})` : `(Tồn: ${stock} ${m.unit})`}
                              </option>
                            );
                          })}
                        </CustomSelect>
                        {!row.materialId && (
                          <input
                            type="text"
                            placeholder="Hoặc nhập tên hàng hóa..."
                            value={row.name}
                            onChange={(e) => updateRow(row.id, 'name', e.target.value, 'goods')}
                            className="w-full border border-slate-200 rounded px-2 py-1"
                          />
                        )}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.specs || ''}
                          placeholder="Quy cách..."
                          onChange={(e) => updateRow(row.id, 'specs', e.target.value, 'goods')}
                          className="w-full border border-slate-200 rounded px-1.5 py-1"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.code}
                          onChange={(e) => updateRow(row.id, 'code', e.target.value, 'goods')}
                          className="w-full border border-slate-200 rounded px-1.5 py-1 font-sans tabular-nums"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.unit}
                          onChange={(e) => updateRow(row.id, 'unit', e.target.value, 'goods')}
                          className="w-full border border-slate-200 rounded px-1.5 py-1 text-center"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        {(() => {
                          const rowErr = getRowStockError(row);
                          return (
                            <div>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={row.quantity}
                                onChange={(e) => updateRow(row.id, 'quantity', parseFloat(e.target.value) || 0, 'goods')}
                                className={`w-full border rounded px-1.5 py-1 text-right font-bold ${rowErr ? 'border-[#DC2626] bg-rose-50/40 text-[#DC2626]' : 'border-slate-200'}`}
                              />
                              {rowErr && (
                                <div className="text-[11px] text-[#DC2626] mt-0.5 leading-tight">{rowErr}</div>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-1.5 px-2">
                        {renderSerialInputs(row, 'goods')}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.note}
                          onChange={(e) => updateRow(row.id, 'note', e.target.value, 'goods')}
                          className="w-full border border-slate-200 rounded px-1.5 py-1"
                        />
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        {goodsItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setGoodsItems((p) => p.filter((x) => x.id !== row.id))}
                            className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[15px]">delete</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Phần B: Máy móc, thiết bị */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#002060]">
                B. CÔNG CỤ DỤNG CỤ <span className="font-normal italic text-slate-500">(Tài sản cho mượn thi công – Phải thu hồi)</span>
              </span>
              <button
                type="button"
                onClick={() => setEquipmentItems((p) => [...p, createEmptyRow()])}
                className="px-2.5 py-1 rounded bg-blue-50 text-[#002060] hover:bg-blue-100 font-bold cursor-pointer"
              >
                + Thêm dòng
              </button>
            </div>
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-1.5 px-2 w-8 text-center">STT</th>
                    <th className="py-1.5 px-2 min-w-[200px]">Tên máy móc / thiết bị</th>
                    <th className="py-1.5 px-2 w-28">Mã thiết bị</th>
                    <th className="py-1.5 px-2 w-16 text-center">ĐVT</th>
                    <th className="py-1.5 px-2 w-20 text-right">Số lượng</th>
                    <th className="py-1.5 px-2 w-28">Serial Number</th>
                    <th className="py-1.5 px-2 min-w-[120px]">Ghi chú / Tình trạng</th>
                    <th className="py-1.5 px-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {equipmentItems.map((row, idx) => (
                    <tr key={row.id}>
                      <td className="py-1.5 px-2 text-center text-slate-500">{idx + 1}</td>
                      <td className="py-1.5 px-2 space-y-1">
                        <CustomSelect
                          value={row.materialId || ''}
                          onChange={(e) => handleSelectMaterial(row.id, e.target.value, 'equipment')}
                          searchable
                          className="w-full border border-slate-200 rounded px-1.5 py-1 bg-white"
                        >
                          <option value="">-- Chọn từ kho hoặc nhập tay --</option>
                          {filteredMaterials.map((m) => {
                            const stock = Number(m.currentStock ?? 0);
                            const isDisabled = slipMode === 'EXPORT' && stock <= 0;
                            return (
                              <option key={m.id} value={m.id} disabled={isDisabled}>
                                {m.code ? `[${m.code}] ` : ''}{m.name} {isDisabled ? `(Hết hàng · Tồn: ${stock})` : `(Tồn: ${stock} ${m.unit})`}
                              </option>
                            );
                          })}
                        </CustomSelect>
                        <input
                          type="text"
                          placeholder="Nhập tên máy móc, thiết bị..."
                          value={row.name}
                          onChange={(e) => updateRow(row.id, 'name', e.target.value, 'equipment')}
                          className="w-full border border-slate-200 rounded px-2 py-1"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.code}
                          onChange={(e) => updateRow(row.id, 'code', e.target.value, 'equipment')}
                          className="w-full border border-slate-200 rounded px-1.5 py-1 font-sans tabular-nums"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.unit}
                          onChange={(e) => updateRow(row.id, 'unit', e.target.value, 'equipment')}
                          className="w-full border border-slate-200 rounded px-1.5 py-1 text-center"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        {(() => {
                          const rowErr = getRowStockError(row);
                          return (
                            <div>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={row.quantity}
                                onChange={(e) => updateRow(row.id, 'quantity', parseFloat(e.target.value) || 0, 'equipment')}
                                className={`w-full border rounded px-1.5 py-1 text-right font-bold ${rowErr ? 'border-[#DC2626] bg-rose-50/40 text-[#DC2626]' : 'border-slate-200'}`}
                              />
                              {rowErr && (
                                <div className="text-[11px] text-[#DC2626] mt-0.5 leading-tight">{rowErr}</div>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-1.5 px-2">
                        {renderSerialInputs(row, 'equipment')}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.note}
                          onChange={(e) => updateRow(row.id, 'note', e.target.value, 'equipment')}
                          className="w-full border border-slate-200 rounded px-1.5 py-1"
                        />
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        {equipmentItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setEquipmentItems((p) => p.filter((x) => x.id !== row.id))}
                            className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[15px]">delete</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            {hasAnyRowStockError && (
              <span className="text-[11px] text-[#DC2626] mr-auto">
                Vui lòng điều chỉnh số lượng xuất hợp lệ (&gt; 0 và ≤ tồn kho hiện có).
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!canSubmitSlip || submitting}
              onClick={handleSaveAndPrint}
              className="h-9 px-3.5 rounded-lg bg-primary hover:opacity-95 text-white font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? 'Đang xuất kho...' : 'Xác nhận xuất kho & In'}
            </button>
          </div>
        </div>
      ) : (
        <div className="p-4 space-y-4">
          {/* Bản xem trước chuẩn mẫu PDF A4 */}
          <div
            id="export-slip-print-area"
            className="bg-white border border-slate-300 p-6 text-slate-900 space-y-4"
            style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '10pt' }}
          >
            <div className="flex items-start justify-between">
              <div className="space-y-0.5 text-[11px]">
                <div className="font-bold text-[#002060]">ĐƠN VỊ: CÔNG TY TNHH TITSMART</div>
                <div>Địa chỉ: 175/87/23 Đường số 2, Tổ 9, Kp1, phường Tăng Nhơn Phú, Tp. HCM</div>
                <div>Bộ phận / Kho xuất: Kho Tổng – Kho Vật tư &amp; Thiết bị Dự án</div>
              </div>
              <div className="text-right flex flex-col items-end">
                <img src="./logo-phieu-xuat-kho.png" onError={(e) => { (e.currentTarget as HTMLImageElement).src = './logo.png'; }} alt="TITSMART" className="h-14 w-auto object-contain" />
              </div>
            </div>

            <div className="text-center space-y-0.5">
              <div className="text-lg font-extrabold text-[#002060]">PHIẾU XUẤT KHO</div>
              <div className="italic">Ngày {dayStr} tháng {monthStr} năm {yearStr}</div>
              <div className="font-bold text-rose-700">Số phiếu: {slipNo}</div>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs">
              <div>Họ và tên người nhận hàng: <b>{receiverName || '...................................................'}</b></div>
              <div>Bộ phận / Chức vụ: <b>{receiverRole || '...................................'}</b></div>
              <div>Tên dự án / Công trình: <b>{selectedProj?.name || '...................................................'}</b></div>
              <div>Mã dự án: <b>{selectedProj?.code || selectedProjCode || '...................................'}</b></div>
              <div className="col-span-2">Lý do xuất kho: <b>{reason || '................................................................'}</b></div>
              <div className="col-span-2">Địa điểm giao nhận / Công trường: <b>{location || '................................................................'}</b></div>
            </div>

            <table className="w-full border-collapse border border-slate-400 text-[11px]">
              <thead>
                <tr className="bg-[#1b365d] text-white text-center font-bold">
                  <th className="border border-slate-400 py-1.5 px-1.5 w-10 whitespace-nowrap">STT</th>
                  <th className="border border-slate-400 py-1.5 px-2">Nội dung hàng hóa / thiết bị</th>
                  <th className="border border-slate-400 py-1.5 px-2 w-28 whitespace-nowrap">Quy cách</th>
                  <th className="border border-slate-400 py-1.5 px-2 w-36 whitespace-nowrap">Mã vật tư</th>
                  <th className="border border-slate-400 py-1.5 px-1.5 w-12 whitespace-nowrap">ĐVT</th>
                  <th className="border border-slate-400 py-1.5 px-1.5 w-16 whitespace-nowrap">Số lượng</th>
                  <th className="border border-slate-400 py-1.5 px-2 w-28 whitespace-nowrap">Serial Number</th>
                  <th className="border border-slate-400 py-1.5 px-2 w-44 whitespace-nowrap">Ghi chú / Tình trạng thiết bị</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-slate-100 font-bold">
                  <td className="border border-slate-400 py-1 px-1.5 text-center">A</td>
                  <td className="border border-slate-400 py-1 px-2" colSpan={7}>Hàng hóa</td>
                </tr>
                {goodsItems.filter((i) => i.name.trim()).map((it, idx) => (
                  <tr key={it.id}>
                    <td className="border border-slate-400 py-1 px-1.5 text-center">{idx + 1}</td>
                    <td className="border border-slate-400 py-1 px-2">{it.name}</td>
                    <td className="border border-slate-400 py-1 px-2">{it.specs || ''}</td>
                    <td className="border border-slate-400 py-1 px-2 font-sans tabular-nums">{it.code}</td>
                    <td className="border border-slate-400 py-1 px-1.5 text-center">{it.unit}</td>
                    <td className="border border-slate-400 py-1 px-1.5 text-right font-bold">{it.quantity}</td>
                    <td className="border border-slate-400 py-1 px-2">{it.serialNumber}</td>
                    <td className="border border-slate-400 py-1 px-2">{it.note}</td>
                  </tr>
                ))}
                <tr className="bg-slate-100 font-bold">
                  <td className="border border-slate-400 py-1 px-1.5 text-center">B</td>
                  <td className="border border-slate-400 py-1 px-2" colSpan={7}>
                    MÁY MÓC, THIẾT BỊ <span className="font-normal italic">(Công cụ dụng cụ / Tài sản cho mượn thi công – Phải thu hồi)</span>
                  </td>
                </tr>
                {equipmentItems.filter((i) => i.name.trim()).map((it, idx) => (
                  <tr key={it.id}>
                    <td className="border border-slate-400 py-1 px-1.5 text-center">{idx + 1}</td>
                    <td className="border border-slate-400 py-1 px-2">{it.name}</td>
                    <td className="border border-slate-400 py-1 px-2">{it.specs || ''}</td>
                    <td className="border border-slate-400 py-1 px-2 font-sans tabular-nums">{it.code}</td>
                    <td className="border border-slate-400 py-1 px-1.5 text-center">{it.unit}</td>
                    <td className="border border-slate-400 py-1 px-1.5 text-right font-bold">{it.quantity}</td>
                    <td className="border border-slate-400 py-1 px-2">{it.serialNumber}</td>
                    <td className="border border-slate-400 py-1 px-2">{it.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-2 pt-4 text-center text-xs">
              <div>
                <div className="font-bold">Người nhận hàng</div>
                <div className="italic text-slate-500">(Ký, họ tên)</div>
                {receiverSignature ? (
                  <div className="my-1 flex flex-col items-center">
                    <img src={receiverSignature} alt="Chữ ký người nhận" className="h-14 object-contain" />
                    <button
                      type="button"
                      onClick={() => setSigningRole('receiver')}
                      className="text-[11px] text-blue-600 hover:underline print:hidden cursor-pointer"
                    >
                      Ký lại
                    </button>
                  </div>
                ) : (
                  <div className="h-14 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => setSigningRole('receiver')}
                      // allow-badge-border
                      className="px-2.5 py-1 rounded border border-dashed border-blue-300 bg-blue-50/50 text-[#002060] text-[11px] font-semibold hover:bg-blue-50 print:hidden cursor-pointer"
                    >
                      + Ký tên
                    </button>
                  </div>
                )}
              </div>
              <div>
                <div className="italic text-slate-600 mb-1">Ngày {dayStr} tháng {monthStr} năm {yearStr}</div>
                <div className="font-bold">Thủ kho</div>
                <div className="italic text-slate-500">(Ký, họ tên)</div>
                {keeperSignature ? (
                  <div className="my-1 flex flex-col items-center">
                    <img src={keeperSignature} alt="Chữ ký thủ kho" className="h-14 object-contain" />
                    <button
                      type="button"
                      onClick={() => setSigningRole('keeper')}
                      className="text-[11px] text-blue-600 hover:underline print:hidden cursor-pointer"
                    >
                      Ký lại
                    </button>
                  </div>
                ) : (
                  <div className="h-14 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => setSigningRole('keeper')}
                      // allow-badge-border
                      className="px-2.5 py-1 rounded border border-dashed border-blue-300 bg-blue-50/50 text-[#002060] text-[11px] font-semibold hover:bg-blue-50 print:hidden cursor-pointer"
                    >
                      + Ký tên
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 print:hidden">
            <button
              type="button"
              onClick={() => setMode('edit')}
              className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
            >
              Quay lại sửa
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowExportMenu((prev) => !prev)}
                className="h-9 px-3.5 rounded-lg bg-primary hover:opacity-95 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px]">save</span>
                Lưu
                <span className="material-symbols-outlined text-[15px]">expand_more</span>
              </button>
              {showExportMenu && (
                <div className="absolute right-0 bottom-full mb-1.5 w-40 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setShowExportMenu(false);
                      void handleSaveSlip();
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[15px] text-blue-600">save</span>
                    Lưu phiếu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      handleExportPdf();
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px] text-rose-600">picture_as_pdf</span>
                    Xuất PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      handleExportExcel();
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px] text-emerald-600">table_view</span>
                    Xuất Excel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {signingRole && (
        <Modal
          isOpen={true}
          onClose={() => setSigningRole(null)}
          title={signingRole === 'receiver' ? 'Ký xác nhận - Người nhận hàng' : 'Ký xác nhận - Thủ kho'}
          size="md"
        >
          <div className="p-4 space-y-3">
            <div className="text-xs text-slate-500">Dùng chuột hoặc ngón tay vẽ chữ ký vào khung bên dưới:</div>
            <canvas
              ref={sigCanvasRef}
              width={380}
              height={160}
              className="w-full h-40 border border-dashed border-slate-300 rounded bg-white cursor-crosshair touch-none"
              onPointerDown={(e) => {
                const canvas = sigCanvasRef.current;
                if (!canvas) return;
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
                isDrawingRef.current = true;
              }}
              onPointerMove={(e) => {
                if (!isDrawingRef.current) return;
                const canvas = sigCanvasRef.current;
                if (!canvas) return;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
                const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
                ctx.lineTo(x, y);
                ctx.stroke();
              }}
              onPointerUp={() => { isDrawingRef.current = false; }}
              onPointerLeave={() => { isDrawingRef.current = false; }}
            />
            <div className="flex justify-between items-center pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  const canvas = sigCanvasRef.current;
                  const ctx = canvas?.getContext('2d');
                  if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                }}
                className="px-3 py-1.5 rounded border border-slate-300 text-slate-600 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Vẽ lại
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSigningRole(null)}
                  className="px-3 py-1.5 rounded border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const canvas = sigCanvasRef.current;
                    if (!canvas) return;
                    const dataUrl = canvas.toDataURL('image/png');
                    if (signingRole === 'receiver') {
                      setReceiverSignature(dataUrl);
                    } else {
                      setKeeperSignature(dataUrl);
                      const recEng = engineers.find((x) => x.name === receiverName.trim());
                      if (recEng) {
                        const targets = [recEng.id, recEng.name].filter(Boolean) as string[];
                        const msg = `Thủ kho đã ký phiếu xuất kho [${slipNo}]. Mời ${recEng.name} kiểm tra và ký xác nhận nhận hàng.`;
                        useRealtimeStore.getState().addNotification({
                          title: `Thủ kho đã ký phiếu xuất kho [${slipNo}]`,
                          message: msg,
                          type: `export_slip:::${recEng.id || ''}:::${recEng.name || ''}`,
                          senderName: 'Thủ kho',
                          link: `/materials?tab=transactions&openSlipList=1&highlightSlip=${encodeURIComponent(slipNo)}`,
                        } as any);
                        pushToUsers(targets, `Thủ kho đã ký phiếu xuất kho [${slipNo}]`, msg, { slipNo });
                      }
                    }
                    setSigningRole(null);
                  }}
                  className="px-4 py-1.5 rounded bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold cursor-pointer"
                >
                  Xác nhận ký
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {alertMessage && (
        <Modal
          isOpen={true}
          onClose={() => setAlertMessage(null)}
          title="Thông báo"
          size="sm"
        >
          <div className="p-4 space-y-4">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-amber-500 text-2xl shrink-0">warning</span>
              <p className="text-sm text-slate-700 leading-relaxed">{alertMessage}</p>
            </div>
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAlertMessage(null)}
                className="h-9 px-3.5 rounded-lg bg-primary hover:opacity-95 text-white text-xs font-semibold cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
};
