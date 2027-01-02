import React, { useState, useEffect } from 'react';
import { Modal, MODAL_Z_INDEX } from '../../components/common/Modal';
import { StatusTransitionPill } from '../../components/common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
import { ImageUpload } from '../../components/common/ImageUpload';
import { ModelEntry, DocItem } from './DocumentCertificateTab';

interface FastDocModalProps {
  title: string;
  docType: string;
  initialModels: ModelEntry[];
  onClose: () => void;
  onSubmit: (newModels: ModelEntry[]) => void;
  onDelete?: () => void;
}

export const FastDocModal: React.FC<FastDocModalProps> = ({ title, docType, initialModels, onClose, onSubmit, onDelete }) => {
  const [text, setText] = useState('');
  const [fileUrls, setFileUrls] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    // Find the first doc matching the docType in the first model
    let found = false;
    for (const m of initialModels) {
      for (const d of m.docs) {
        const lowerText = d.text.toLowerCase();
        if (
          (docType === 'CO' && (lowerText.includes('co') || lowerText.includes('c/o'))) ||
          (docType === 'CQ' && (lowerText.includes('cq') || lowerText.includes('c/q'))) ||
          (docType === 'PCCC' && (lowerText.includes('pccc') || lowerText.includes('phòng cháy'))) ||
          (docType === 'STAMP' && (lowerText.includes('tem') || lowerText.includes('kiểm định') || lowerText.includes('stamp') || lowerText.includes('tkd'))) || (!['CO', 'CQ', 'PCCC', 'STAMP'].includes(docType) && d.text === docType)
        ) {
          setText(d.text);
          setFileUrls(d.fileUrls || []);
          found = true;
          break;
        }
      }
      if (found) break;
    }
    
    if (!found) {
      if (docType === 'CO') setText('C/O: ');
      if (docType === 'CQ') setText('C/Q: ');
      if (docType === 'PCCC') setText('PCCC: ');
      if (docType === 'STAMP') setText('TKD: ');
      if (!['CO', 'CQ', 'PCCC', 'STAMP'].includes(docType)) setText(docType);
    }
  }, [docType, initialModels]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploading) return;

    // Merge back into models
    const newModels = JSON.parse(JSON.stringify(initialModels)) as ModelEntry[];
    let found = false;
    for (const m of newModels) {
      for (const d of m.docs) {
        const lowerText = d.text.toLowerCase();
        if (
          (docType === 'CO' && (lowerText.includes('co') || lowerText.includes('c/o'))) ||
          (docType === 'CQ' && (lowerText.includes('cq') || lowerText.includes('c/q'))) ||
          (docType === 'PCCC' && (lowerText.includes('pccc') || lowerText.includes('phòng cháy'))) ||
          (docType === 'STAMP' && (lowerText.includes('tem') || lowerText.includes('kiểm định') || lowerText.includes('stamp') || lowerText.includes('tkd')))
        ) {
          d.text = text;
          d.fileUrls = fileUrls;
          found = true;
          break;
        }
      }
      if (found) break;
    }

    if (!found) {
      // Append to first model
      if (newModels.length === 0) {
        newModels.push({ model: '', manufacturer: '', origin: '', docs: [] });
      }
      newModels[0].docs.push({ text, fileUrls });
    }

    onSubmit(newModels);
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={title}
      icon="upload_file"
      size="md"
      zIndexClass={MODAL_Z_INDEX.BASE}
      mobileSheet
      footer={
        <>
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="h-9 px-3.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition inline-flex items-center gap-1.5 whitespace-nowrap mr-auto cursor-pointer"
            >
              <span className="material-symbols-outlined text-sm">delete</span>
              Xóa chứng từ
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            form="fast-doc-form"
            disabled={isUploading || !text.trim()}
            className="h-9 px-3.5 rounded-lg bg-primary hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isUploading ? 'Đang tải...' : 'Lưu cập nhật'}
          </button>
        </>
      }
    >
      <form id="fast-doc-form" onSubmit={handleSubmit} className="flex flex-col space-y-4">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/80 text-xs">
            <StatusTransitionPill fromLabel={docType || 'Chứng từ'} toLabel="Lưu chứng từ nhanh" tone="blue" />
          </div>
        )}
        <div>
          <ImageUpload
            label="Đính kèm file (ảnh/pdf)"
            value={fileUrls}
            multiple
            onChange={(u) => setFileUrls(Array.isArray(u) ? u : [u])}
            onUploadStateChange={setIsUploading}
          />
        </div>
      </form>
    </Modal>
  );
};
