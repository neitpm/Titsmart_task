import React, { useMemo, useState } from 'react';
import { Material } from '../../types';
import { formatNumber, materialCurrentStock, normalizePurchaseStatus, purchaseBadgeClass } from './inventoryUtils';
import { useTableDisplay, TablePaginationFooter } from '../../components/common/TablePagination';
import { RowActionMenu } from '../../components/common/RowActionMenu';

interface OverviewTabProps {
  materials: Material[];
  onEdit: (material: Material) => void;
  onDelete: (material: Material) => void;
  onShowHistory?: (material: Material) => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({ materials, onEdit, onDelete, onShowHistory }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  const updateColumnFilter = (key: string, value: string) => {
    setColumnFilters(prev => ({ ...prev, [key]: value }));
  };
  const clearColumnFilters = () => setColumnFilters({});

  const filtered = useMemo(() => materials.filter((m) => {
    const q = searchTerm.trim().toLowerCase();
    const matchSearch = !q || (m.name || '').toLowerCase().includes(q) || (m.code || '').toLowerCase().includes(q) || (m.category || '').toLowerCase().includes(q) || (m.notes || '').toLowerCase().includes(q);
    const cf = columnFilters;
    const matchColumn =
      (!cf.name || (m.name || '').toLowerCase().includes((cf.name || '').toLowerCase())) &&
      (!cf.code || (m.code || '').toLowerCase().includes((cf.code || '').toLowerCase())) &&
      (!cf.category || (m.category || '').toLowerCase().includes((cf.category || '').toLowerCase())) &&
      (!cf.unit || (m.unit || '').toLowerCase().includes((cf.unit || '').toLowerCase())) &&
      (!cf.notes || (m.notes || '').toLowerCase().includes((cf.notes || '').toLowerCase()));
    return matchSearch && matchColumn;
  }), [materials, searchTerm, columnFilters]);

  const pagination = useTableDisplay(filtered, `${searchTerm}|${JSON.stringify(columnFilters)}`, 'project-mat-overview');

  return (
    <div className="p-[2px]">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 bg-white">
        <input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Tìm vật tư..." className="px-3 py-1.5 border border-slate-200 rounded-none text-xs focus:ring-2 focus:ring-primary focus:outline-none bg-white" />
        {(searchTerm || Object.values(columnFilters).some(v => v)) && (
          <button type="button" onClick={() => { setSearchTerm(''); clearColumnFilters(); }} className="px-2 py-1.5 border border-slate-200 rounded-none text-[11px] font-bold text-slate-500 hover:bg-slate-50">Xóa lọc</button>
        )}
      </div>
      <div onScroll={pagination.handleScroll} className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-240px)] table-scrollbar custom-scrollbar">
        <table className="w-full min-w-[1240px] table-fixed text-left border-collapse">
          <thead className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
              <tr>
                <th className="w-32 py-2 px-2.5">Danh mục</th>
                <th className="w-60 py-2 px-3">Vật tư / Thiết bị</th>
                <th className="w-44 py-2 px-2.5">Quy cách / Thông số</th>
                <th className="w-14 py-2 px-1.5 text-center">ĐVT</th>
                <th className="w-20 py-2 px-2 text-right">Tồn đầu</th>
                <th className="w-20 py-2 px-2 text-right">Nhập</th>
                <th className="w-20 py-2 px-2 text-right">Xuất</th>
                <th className="w-20 py-2 px-2 text-right">Tồn kho</th>
                <th className="w-40 py-2 px-2.5">Ghi chú</th>
                <th className="w-28 py-2 px-2 text-center">Tình trạng</th>
                <th className="w-[48px] py-2 px-1.5 text-center">Thao tác</th>
              </tr>
            </thead>
            <tfoot className="bg-slate-50/80 border-t border-slate-200">
              <tr>
                <td className="w-36 p-1"><input value={columnFilters.category || ''} onChange={e => updateColumnFilter('category', e.target.value)} placeholder="Danh mục..." className="w-full border border-slate-200 rounded px-1 py-1 text-[11px] bg-white" /></td>
                <td className="w-64 p-1"><input value={columnFilters.name || ''} onChange={e => updateColumnFilter('name', e.target.value)} placeholder="Vật tư..." className="w-full border border-slate-200 rounded px-1 py-1 text-[11px] bg-white" /></td>
                <td className="w-48 p-1"></td>
                <td className="w-16 p-1"><input value={columnFilters.unit || ''} onChange={e => updateColumnFilter('unit', e.target.value)} placeholder="ĐVT..." className="w-full border border-slate-200 rounded px-1 py-1 text-[11px] bg-white" /></td>
                <td className="w-24 p-1"></td>
                <td className="w-24 p-1"></td>
                <td className="w-24 p-1"></td>
                <td className="w-24 p-1"></td>
                <td className="w-44 p-1"><input value={columnFilters.notes || ''} onChange={e => updateColumnFilter('notes', e.target.value)} placeholder="Ghi chú..." className="w-full border border-slate-200 rounded px-1 py-1 text-[11px] bg-white" /></td>
                <td className="w-32 p-1"></td>
                <td className="w-[56px] p-1"></td>
              </tr>
            </tfoot>
            <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
              {pagination.displayedItems.map((material, index) => {
          const purchase = normalizePurchaseStatus(material.status);
          return (
            <tr key={material.id} onClick={() => onEdit(material)} className="hover:bg-blue-50/50 transition-colors align-top cursor-pointer">
              <td className="py-1.5 px-2.5 text-slate-600 truncate" title={material.category || ''}>{material.category || '-'}</td>
              <td className="py-1.5 px-3">
                <div className="font-bold text-slate-900 leading-tight truncate" title={material.name}>{material.name}</div>
                <div className="flex flex-col text-[11px] font-normal text-slate-500 leading-tight">
                  <span className="font-sans tabular-nums truncate" title={material.code || ''}>{material.code || '-'}</span>
                </div>
              </td>
              <td className="py-1.5 px-2.5 text-slate-600 text-[11px]">
                <div className="line-clamp-2 leading-tight" title={material.specs || material.englishName || ''}>{material.specs || material.englishName || '-'}</div>
              </td>
              <td className="py-1.5 px-1.5 text-center">{material.unit || '-'}</td>
              <td className="py-1.5 px-2 text-right text-slate-500">{formatNumber(material.initialStock)}</td>
              <td className="py-1.5 px-2 text-right text-emerald-600 font-bold">+{formatNumber(material.totalImport)}</td>
              <td className="py-1.5 px-2 text-right text-amber-600 font-bold">-{formatNumber(material.totalExport)}</td>
              <td className="py-1.5 px-2 text-right font-bold text-primary text-sm">{formatNumber(materialCurrentStock(material))}</td>
              <td className="py-1.5 px-2.5 text-slate-500 italic truncate" title={material.notes || ''}>{material.notes || '-'}</td>
              <td className="py-1.5 px-2 text-center"><span className={`inline-flex max-w-full items-center px-2 py-0.5 rounded-full border text-[11px] font-bold ${purchaseBadgeClass(purchase)}`}>{purchase}</span></td>
              <td className="py-1.5 px-1.5 text-center w-[48px]" onClick={(event) => event.stopPropagation()}>
                <RowActionMenu
                  items={[
                    {
                      key: 'history',
                      label: 'Lịch sử nhập/xuất',
                      icon: 'history',
                      hidden: !onShowHistory,
                      onClick: () => onShowHistory?.(material),
                    },
                    {
                      key: 'edit',
                      label: 'Chỉnh sửa',
                      icon: 'edit',
                      onClick: () => onEdit(material),
                    },
                    {
                      key: 'delete',
                      label: 'Xóa vật tư',
                      icon: 'delete',
                      danger: true,
                      onClick: () => onDelete(material),
                    },
                  ]}
                />
              </td>
            </tr>
          );
        })}
        {filtered.length === 0 && <tr><td colSpan={12} className="p-8 text-center text-slate-500">Không có vật tư nào.</td></tr>}
      </tbody>
    </table>
  </div>
  <TablePaginationFooter pagination={pagination} unitLabel="vật tư" />
</div>
  );
};
