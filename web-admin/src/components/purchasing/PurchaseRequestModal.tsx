import React, { useEffect, useMemo, useState } from 'react';
import { Modal } from '../common/Modal';
import { CustomSelect } from '../common/CustomSelect';
import { StatusTransitionPill } from '../common/EnterpriseModalBlocks';
import { useUIStore } from '../../services/uiStore';
import { PurchaseRequest, PurchaseRequestItem, ProjectMaterialPlan, Engineer } from '../../types';
import { isHighestLevelPerson, isTechnicalAdminUser, getHighestRankLeader } from '../../utils/taskPermission';

interface PurchaseRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedItems: ProjectMaterialPlan[];
  projectCode: string;
  projectName?: string;
  engineers: Engineer[];
  currentUser: any;
  onSubmit: (formData: {
    checkerId: string;
    checkerName: string;
    checkerTitle: string;
    reviewerId: string;
    reviewerName: string;
    reviewerTitle: string;
    neededDate: string;
    priority: 'normal' | 'urgent';
    reason: string;
    note: string;
    items: PurchaseRequestItem[];
  }) => Promise<void>;
}

export const PurchaseRequestModal: React.FC<PurchaseRequestModalProps> = ({
  isOpen,
  onClose,
  selectedItems,
  projectCode,
  projectName,
  engineers,
  currentUser,
  onSubmit
}) => {
  const [checkerId, setCheckerId] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  const [neededDate, setNeededDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().split('T')[0];
  });
  const [priority, setPriority] = useState<'normal' | 'urgent'>('normal');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSupplementItem = (item: ProjectMaterialPlan) => {
    const st = String(item.orderedStatus || '').trim();
    return st === 'Đã có hàng' || st === 'Đã nhận đủ';
  };
  const [quantities, setQuantities] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    selectedItems.forEach(item => {
      init[item.id] = isSupplementItem(item) ? 1 : Number(item.contractVolume || 1);
    });
    return init;
  });

  const activeEligibleEngineers = useMemo(
    () =>
      engineers.filter(
        eng => !eng.isLocked && eng.isActive !== false && !isTechnicalAdminUser(eng) && eng.id !== currentUser?.id
      ),
    [engineers, currentUser?.id]
  );

  const checkerOptions = useMemo(() => {
    const checkPerms = ['CHECK_PURCHASE_REQUEST', 'APPROVE_TASKS', 'ASSIGN_TASKS', 'CREATE_PURCHASE_REQUEST', 'MANAGE_INVENTORY'];
    const filtered = activeEligibleEngineers.filter(eng => {
      if (isHighestLevelPerson(eng)) return true;
      if (Array.isArray(eng.permissions) && checkPerms.some(p => eng.permissions!.includes(p as any))) return true;
      const roleTitle = `${eng.role || ''} ${eng.title || ''}`.toLowerCase();
      return ['quản lý', 'chỉ huy trưởng', 'kỹ sư', 'trưởng phòng', 'pm', 'engineer', 'manager'].some(k => roleTitle.includes(k));
    });
    return filtered.length > 0 ? filtered : activeEligibleEngineers;
  }, [activeEligibleEngineers]);

  const selectedChecker = engineers.find(e => e.id === checkerId);
  const isCheckerHighest = isHighestLevelPerson(selectedChecker);
  const highestLeader = getHighestRankLeader(engineers);

  const reviewerOptions = useMemo(() => {
    return activeEligibleEngineers.filter(eng => {
      if (checkerId && !isCheckerHighest && eng.id === checkerId) return false;
      const hasApprovePerm = Array.isArray(eng.permissions) && eng.permissions.includes('APPROVE_PURCHASE_ORDER' as any);
      if (hasApprovePerm || isHighestLevelPerson(eng)) return true;
      const roleTitle = `${eng.role || ''} ${eng.title || ''}`.toLowerCase();
      return ['giám đốc', 'chủ tịch', 'lãnh đạo'].some(k => roleTitle.includes(k));
    });
  }, [activeEligibleEngineers, checkerId, isCheckerHighest]);

  useEffect(() => {
    if (!isOpen) return;
    if (reviewerId && reviewerOptions.some(e => e.id === reviewerId)) return;
    const preferred =
      reviewerOptions.find(e => highestLeader?.id && e.id === highestLeader.id) ||
      reviewerOptions.find(e => isHighestLevelPerson(e)) ||
      reviewerOptions[0];
    setReviewerId(preferred ? preferred.id : '');
  }, [isOpen, reviewerOptions, highestLeader?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!checkerId) {
      setFormError('Vui lòng chọn Người kiểm tra kỹ thuật / Chỉ huy trưởng!');
      return;
    }
    if (!reviewerId) {
      setFormError('Vui lòng chọn Lãnh đạo phê duyệt mua hàng!');
      return;
    }
    if (checkerId === reviewerId && !isCheckerHighest) {
      setFormError('Người kiểm tra và Lãnh đạo phê duyệt không được là cùng một người!');
      return;
    }

    const checker = engineers.find(e => e.id === checkerId);
    const reviewer = engineers.find(e => e.id === reviewerId);

    const items: PurchaseRequestItem[] = selectedItems.map(p => {
      const planQty = Number(p.contractVolume || 0);
      const reqQty = quantities[p.id] !== undefined ? quantities[p.id] : (planQty || 1);
      return {
        id: p.id,
        stt: p.stt,
        name: p.jobContent || (p as any).name || (p as any).content || 'Vật tư',
        unit: p.unit || 'Bộ',
        quantity: reqQty,
        planQuantity: planQty,
        currentStatus: isSupplementItem(p) ? 'Chưa đặt hàng' : (p.orderedStatus || 'Chưa đặt hàng')
      };
    });

    setIsSubmitting(true);
    try {
      await onSubmit({
        checkerId: checkerId || '',
        checkerName: checker?.name || '',
        checkerTitle: checker?.title || checker?.role || 'Kỹ thuật',
        reviewerId: reviewer?.id || highestLeader?.id || '',
        reviewerName: reviewer?.name || highestLeader?.name || 'Lãnh đạo',
        reviewerTitle: reviewer?.title || reviewer?.role || 'Lãnh đạo',
        neededDate,
        priority,
        reason,
        note,
        items
      });
      onClose();
    } catch (err: any) {
      console.error(err);
      setFormError(err.message || 'Lỗi khi gửi yêu cầu mua hàng!');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Lập Yêu cầu Mua hàng (Đa cấp)" size="xl" icon="shopping_cart">
      <form onSubmit={handleSubmit} className="p-4 space-y-4">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && (
          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <StatusTransitionPill
              fromLabel="Nháp (Draft)"
              toLabel="Gửi phê duyệt (Submitted)"
              tone="blue"
            />
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                priority === 'urgent'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              Mức độ: {priority === 'urgent' ? 'Khẩn cấp' : 'Bình thường'} · {selectedItems.length} mục
            </span>
          </div>
        )}
        {/* Banner thông tin dự án */}
        <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-none flex items-center justify-between text-xs text-blue-900">
          <div>
            <span className="font-semibold text-slate-500">Dự án: </span>
            <span className="font-bold">{projectName || projectCode}</span>
            <span className="font-mono text-slate-500 ml-1.5">({projectCode})</span>
          </div>
          <div>
            <span className="font-semibold text-slate-500">Người lập: </span>
            <span className="font-bold text-slate-800">{currentUser?.name || currentUser?.username}</span>
          </div>
        </div>

        {/* Danh sách vật tư đề nghị mua */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Danh sách vật tư đề nghị mua ({selectedItems.length} mục) <span className="text-rose-500">*</span>
          </label>
          <div className="border border-slate-200 rounded-none overflow-x-auto max-h-56 custom-scrollbar">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2 px-2 text-center w-10">STT</th>
                  <th className="py-2 px-2">Tên vật tư / Thiết bị</th>
                  <th className="py-2 px-2 text-center w-14">ĐVT</th>
                  <th className="py-2 px-2 text-right w-24">KL Kế hoạch</th>
                  <th className="py-2 px-2 text-right w-28">KL Đề xuất mua</th>
                  <th className="py-2 px-2 text-center w-28">Chênh lệch</th>
                  <th className="py-2 px-2 w-28">TT Hiện tại</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedItems.map((item, idx) => {
                  const planQty = Number(item.contractVolume || 0);
                  const currentQty = quantities[item.id] !== undefined ? quantities[item.id] : (planQty || 1);
                  const diff = currentQty - planQty;
                  const diffPercent = planQty > 0 ? ((diff / planQty) * 100).toFixed(0) : 0;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-2 px-2 text-center font-mono font-bold text-slate-500">{item.stt || idx + 1}</td>
                      <td className="py-2 px-2 font-medium text-slate-800">
                        <span>{item.jobContent}</span>
                        {isSupplementItem(item) && (
                          <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold whitespace-nowrap">
                            Mua bổ sung
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center text-slate-600 font-semibold">{item.unit || '-'}</td>
                      <td className="py-2 px-2 text-right font-mono font-bold text-slate-600">
                        {planQty.toLocaleString('vi-VN')}
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={currentQty}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setQuantities(prev => ({ ...prev, [item.id]: val }));
                          }}
                          className={`w-24 px-2 py-1 border rounded text-right font-mono font-bold outline-none transition-all ${
                            diff > 0 
                              ? 'border-amber-400 bg-amber-50/50 text-amber-900 focus:ring-1 focus:ring-amber-500' 
                              : diff < 0 
                                ? 'border-sky-300 bg-sky-50/40 text-sky-900 focus:ring-1 focus:ring-sky-500' 
                                : 'border-slate-300 bg-white text-slate-800 focus:ring-1 focus:ring-primary'
                          }`}
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        {diff === 0 ? (
                          <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-500">
                            Chuẩn KH
                          </span>
                        ) : diff > 0 ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800" title={`Vượt ${diff.toLocaleString('vi-VN')} so với kế hoạch (${diffPercent}%)`}>
                            <span>▲ +{diff.toLocaleString('vi-VN')}</span>
                            <span className="text-[9px] opacity-80">(+{diffPercent}%)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 text-sky-800" title={`Thấp hơn ${Math.abs(diff).toLocaleString('vi-VN')} so với kế hoạch (${diffPercent}%)`}>
                            <span>▼ {diff.toLocaleString('vi-VN')}</span>
                            <span className="text-[9px] opacity-80">({diffPercent}%)</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-slate-500 text-[11px] truncate max-w-[110px]" title={item.orderedStatus || 'Chưa đặt hàng'}>
                        {item.orderedStatus || 'Chưa đặt hàng'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Cấu hình luồng duyệt đa cấp */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
          {/* Người kiểm tra */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Người kiểm tra kỹ thuật / Chỉ huy trưởng <span className="text-rose-500">*</span>
            </label>
            <CustomSelect
              value={checkerId}
              onChange={e => {
                setCheckerId(e.target.value);
                if (formError) setFormError(null);
              }}
              searchable={true}
              className="w-full border border-slate-300 rounded-none p-2 text-xs bg-white"
            >
              <option value="">-- Chọn Người kiểm tra --</option>
              {checkerOptions.map(eng => {
                const isHighest = isHighestLevelPerson(eng);
                return (
                  <option key={eng.id} value={eng.id}>
                    {eng.name} ({eng.title || eng.role || 'Kỹ thuật'}{isHighest ? ' - Cấp cao nhất' : ''})
                  </option>
                );
              })}
            </CustomSelect>
          </div>

          {/* Lãnh đạo phê duyệt */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Lãnh đạo phê duyệt mua hàng <span className="text-rose-500">*</span>
            </label>
            <CustomSelect
              value={reviewerId}
              onChange={e => {
                setReviewerId(e.target.value);
                if (formError) setFormError(null);
              }}
              searchable={true}
              className="w-full border border-slate-300 rounded-none p-2 text-xs bg-white"
            >
              <option value="">-- Chọn Lãnh đạo phê duyệt --</option>
              {reviewerOptions.map(eng => (
                <option key={eng.id} value={eng.id}>
                  {eng.name} ({eng.title || eng.role || 'Lãnh đạo'})
                </option>
              ))}
            </CustomSelect>
          </div>
        </div>

        {/* Ngày cần & Mức độ ưu tiên */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Hạn chót cần hàng <span className="text-rose-500">*</span>
            </label>
            <input
              type="date"
              required
              value={neededDate}
              onChange={e => setNeededDate(e.target.value)}
              className="w-full border border-slate-300 rounded-none p-2 text-xs focus:ring-1 focus:ring-primary outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Mức độ ưu tiên
            </label>
            <CustomSelect
              value={priority}
              onChange={e => setPriority(e.target.value as any)}
              className="w-full border border-slate-300 rounded-none p-2 text-xs bg-white"
            >
              <option value="normal">Bình thường (Tiêu chuẩn)</option>
              <option value="urgent">Khẩn cấp / Tiến độ gấp</option>
            </CustomSelect>
          </div>
        </div>

        {/* Lý do mua hàng */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Lý do / Mục đích mua hàng <span className="text-rose-500">*</span>
          </label>
          <textarea
            rows={2}
            required
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder="Nêu rõ lý do mua hàng, phục vụ giai đoạn nào của công trình..."
            className="w-full border border-slate-300 rounded-none p-2 text-xs focus:ring-1 focus:ring-primary outline-none resize-none"
          />
        </div>

        {/* Ghi chú thêm */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Ghi chú thêm (tùy chọn)</label>
          <input
            type="text"
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="Yêu cầu kỹ thuật đặc biệt, hãng đề xuất, nhà cung cấp gợi ý..."
            className="w-full border border-slate-300 rounded-none p-2 text-xs focus:ring-1 focus:ring-primary outline-none"
          />
        </div>

        {formError && (
          <div className="px-3 py-2 rounded-none border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">error</span>
            <span>{formError}</span>
          </div>
        )}

        {/* Nút hành động */}
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-slate-200 rounded-none text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-5 py-2 bg-primary hover:bg-blue-800 text-white rounded-none text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            ) : (
              <span className="material-symbols-outlined text-base">send</span>
            )}
            <span>Gửi Yêu Cầu Mua Hàng</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
