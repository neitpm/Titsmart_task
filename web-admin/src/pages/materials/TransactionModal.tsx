import React, { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../components/common/Modal';
import { StatusTransitionPill } from '../../components/common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
import { InventoryTransaction, Material } from '../../types';
import { formatNumber, materialCurrentStock } from './inventoryUtils';
import { CustomSelect } from '@/components/common/CustomSelect';

interface TransactionModalProps {
  isOpen: boolean;
  type: 'IMPORT' | 'EXPORT';
  materials: Material[];
  defaultMaterialId?: string;
  onClose: () => void;
  onSave: (transaction: Omit<InventoryTransaction, 'id' | 'createdAt'>) => void;
}

const inputClass = 'w-full h-9 px-3 border border-slate-200 rounded-lg text-[13px] font-medium text-slate-900 focus:border-primary focus:ring-2 focus:ring-primary/10 focus:outline-none bg-white';

export const TransactionModal: React.FC<TransactionModalProps> = ({ isOpen, type, materials, defaultMaterialId, onClose, onSave }) => {
  const [materialId, setMaterialId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [sourceOrProject, setSourceOrProject] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [notes, setNotes] = useState('');

  const selectedMaterial = useMemo(() => materials.find((material) => material.id === materialId), [materialId, materials]);

  useEffect(() => {
    if (!isOpen) return;
    setMaterialId(defaultMaterialId || materials[0]?.id || '');
    setQuantity(1);
    setDate(new Date().toISOString().split('T')[0]);
    setSourceOrProject('');
    setReceiverName('');
    setNotes('');
  }, [defaultMaterialId, isOpen, materials]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedMaterial) return;

    if (type === 'EXPORT' && quantity > materialCurrentStock(selectedMaterial)) {
      const confirmed = window.confirm(
        `Số lượng xuất (${quantity}) lớn hơn tồn kho hiện tại (${materialCurrentStock(selectedMaterial)}). Bạn có muốn xuất kho âm không?`
      );
      if (!confirmed) return;
    }

    onSave({
      type,
      date,
      materialId: selectedMaterial.id,
      materialCode: selectedMaterial.code,
      materialName: selectedMaterial.name,
      category: selectedMaterial.category || '',
      specs: selectedMaterial.specs || selectedMaterial.englishName || '',
      unit: selectedMaterial.unit,
      quantity,
      sourceOrProject,
      receiverName: type === 'EXPORT' ? receiverName : '',
      notes,
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={type === 'IMPORT' ? 'Tạo Phiếu Nhập Kho' : 'Tạo Phiếu Xuất Kho'}>
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/80">
            <StatusTransitionPill
              fromLabel={type === 'IMPORT' ? 'Nhập kho (Import)' : 'Xuất kho (Export)'}
              toLabel="Xác nhận giao dịch"
              tone={type === 'IMPORT' ? 'emerald' : 'amber'}
            />
            {selectedMaterial && (
              <span className="font-sans tabular-nums text-[11px] text-slate-600">
                Tồn: {formatNumber(materialCurrentStock(selectedMaterial))} {selectedMaterial.unit}
              </span>
            )}
          </div>
        )}
        <Field label="Chọn Vật tư *">
          <CustomSelect required value={materialId} onChange={(event) => setMaterialId(event.target.value)} className={inputClass}>
            <option value="" disabled>-- Chọn vật tư --</option>
            {materials.map((material) => (
              <option key={material.id} value={material.id}>[{material.code}] {material.name} (Tồn: {formatNumber(materialCurrentStock(material))} {material.unit})</option>
            ))}
          </CustomSelect>
        </Field>
        {selectedMaterial && (
          <div className="grid grid-cols-3 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3 text-[11px] text-slate-600">
            <div><b>Danh mục:</b> {selectedMaterial.category || '-'}</div>
            <div><b>Quy cách:</b> {selectedMaterial.specs || selectedMaterial.englishName || '-'}</div>
            <div><b>ĐVT:</b> {selectedMaterial.unit || '-'}</div>
          </div>
        )}
        {type === 'EXPORT' && selectedMaterial && Number(quantity || 0) > materialCurrentStock(selectedMaterial) && (
          <div className="px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-semibold flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">warning</span>
            <span>
              Cảnh báo âm kho: {selectedMaterial.name} chỉ còn {formatNumber(materialCurrentStock(selectedMaterial))} {selectedMaterial.unit}, không đủ xuất {formatNumber(Number(quantity || 0))} {selectedMaterial.unit}.
            </span>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Ngày ${type === 'IMPORT' ? 'nhập' : 'xuất'} *`}><input type="date" required value={date} onChange={(event) => setDate(event.target.value)} className={inputClass} /></Field>
          <Field label="Số lượng *"><input type="number" step="any" required min="1" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} className={inputClass} /></Field>
        </div>
        <Field label={type === 'IMPORT' ? 'Nguồn Nhập / Dự án *' : 'Mã Dự án / Tên Công Trình *'}><input required value={sourceOrProject} onChange={(event) => setSourceOrProject(event.target.value)} className={inputClass} /></Field>
        {type === 'EXPORT' && <Field label="Người Nhận Vật Tư"><input value={receiverName} onChange={(event) => setReceiverName(event.target.value)} className={inputClass} /></Field>}
        <Field label="Ghi Chú"><input value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} /></Field>
        <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
          <button type="button" onClick={onClose} className="h-9 px-3.5 border border-slate-200 rounded-lg bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center whitespace-nowrap cursor-pointer">Hủy</button>
          <button type="submit" className={`h-9 px-4 text-white rounded-lg text-xs font-semibold hover:opacity-95 inline-flex items-center justify-center whitespace-nowrap cursor-pointer ${type === 'IMPORT' ? 'bg-emerald-600' : 'bg-amber-600'}`}>Lưu {type === 'IMPORT' ? 'Nhập Kho' : 'Xuất Kho'}</button>
        </div>
      </form>
    </Modal>
  );
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block font-bold text-slate-700 space-y-1">
    <span>{label}</span>
    {children}
  </label>
);
