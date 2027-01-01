import React, { useMemo, useState } from 'react';
import { TelemetryRingGauge, BentoPanel } from '../dashboard/TelemetryRingGauge';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from 'recharts';
import type { Material, InventoryTransaction, Project } from '../../types';
import { CustomSelect } from '../common/CustomSelect';
import { useTableDisplay, TablePaginationFooter } from '../common/TablePagination';

interface MaterialOverviewTabProps {
  materials: Material[];
  transactions: InventoryTransaction[];
  projects: Project[];
  isLoading?: boolean;
  externalSearchQuery?: string;
  externalScope?: string;
  externalCategory?: string;
  onSelectTab: (tab: 'STOCK' | 'TRANSACTIONS' | 'IMPORT' | 'EXPORT' | 'ASSETS', stockFilter?: 'ALL' | 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK') => void;
  onOpenDetail: (mat: Material) => void;
}

function matchesWarehouseScope(code: string | undefined, scope: string): boolean {
  if (scope === 'ALL') return true;
  const isMain = isMainWarehouseCode(code);
  if (scope === 'MAIN') return isMain;
  if (scope === 'PROJECT_ALL') return !isMain;
  return code === scope;
}
type TimePreset = '7d' | '30d' | 'quarter' | 'custom';
type SortField = 'stock' | 'lastTx' | 'code';

const NAVY = '#002060';
const EMERALD = '#059669';
const AMBER = '#d97706';

function toDayStr(raw?: string | null): string {
  if (!raw) return '';
  return String(raw).slice(0, 10);
}

function getStock(m: Material): number {
  return Number((m as any).currentStock ?? (m as any).quantityInStock ?? (m as any).stock ?? m.initialStock ?? 0);
}

function getMinStock(m: Material): number | null {
  const v = (m as any).minStock ?? (m as any).min_stock;
  if (v === undefined || v === null || v === '') return null;
  const num = Number(v);
  return Number.isNaN(num) ? null : num;
}

function isMainWarehouseCode(code?: string): boolean {
  const c = String(code || '').trim().toUpperCase();
  return !c || c === 'COMPANY' || c === 'KHO_TONG' || c === 'MAIN';
}

export const MaterialOverviewTab: React.FC<MaterialOverviewTabProps> = ({
  materials,
  transactions,
  projects,
  isLoading = false,
  externalSearchQuery,
  externalScope,
  externalCategory,
  onSelectTab,
  onOpenDetail,
}) => {
  const [selectedScope, setSelectedScope] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [timePreset, setTimePreset] = useState<TimePreset>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  React.useEffect(() => {
    if (externalSearchQuery !== undefined) setSearchQuery(externalSearchQuery);
  }, [externalSearchQuery]);

  React.useEffect(() => {
    if (externalScope && externalScope.trim()) {
      setSelectedScope(externalScope);
    } else {
      setSelectedScope('ALL');
    }
  }, [externalScope]);

  React.useEffect(() => {
    if (externalCategory && externalCategory.trim()) {
      setSelectedCategory(externalCategory);
    } else {
      setSelectedCategory('ALL');
    }
  }, [externalCategory]);
  const [assetGroupBy, setAssetGroupBy] = useState<'holder' | 'project'>('holder');
  const [sortField, setSortField] = useState<SortField>('stock');
  const [sortAsc, setSortAsc] = useState(true);

  const projectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((p) => {
      if (p.code) map.set(String(p.code), p.name || p.code);
      if (p.id) map.set(String(p.id), p.name || p.code);
    });
    return map;
  }, [projects]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    materials.forEach((m) => {
      if (m.category) set.add(m.category);
    });
    return Array.from(set).sort();
  }, [materials]);

  const dateRange = useMemo(() => {
    const now = new Date();
    const toStr = toDayStr(now.toISOString());
    if (timePreset === 'custom') return { from: customFrom, to: toStr || customTo };
    const start = new Date(now);
    if (timePreset === '7d') start.setDate(now.getDate() - 7);
    else if (timePreset === 'quarter') start.setMonth(Math.floor(now.getMonth() / 3) * 3, 1);
    else start.setDate(now.getDate() - 30);
    return { from: toDayStr(start.toISOString()), to: toStr };
  }, [timePreset, customFrom, customTo]);

  // Bản đồ người đang giữ tài sản theo materialCode / materialId
  const activeAssets = useMemo(() => {
    return transactions.filter(
      (tx) =>
        tx.type === 'EXPORT' &&
        (tx.isAsset || tx.custodyStatus === 'IN_USE') &&
        tx.custodyStatus !== 'RETURNED'
    );
  }, [transactions]);

  const assetHolderByMaterial = useMemo(() => {
    const map = new Map<string, string[]>();
    activeAssets.forEach((tx) => {
      const key = String(tx.materialCode || tx.materialId || '');
      if (!key) return;
      const list = map.get(key) || [];
      if (tx.receiverName && !list.includes(tx.receiverName)) list.push(tx.receiverName);
      map.set(key, list);
    });
    return map;
  }, [activeAssets]);

  const filteredMaterials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return materials.filter((m) => {
      if (!matchesWarehouseScope(m.projectCode, selectedScope)) return false;
      if (selectedCategory !== 'ALL' && (m.category || '') !== selectedCategory) return false;

      if (q) {
        const holders = (assetHolderByMaterial.get(String(m.code || m.id)) || []).join(' ');
        const hay = `${m.code || ''} ${m.name || ''} ${m.specs || ''} ${m.projectName || ''} ${holders}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [materials, selectedScope, selectedCategory, searchQuery, assetHolderByMaterial]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (!matchesWarehouseScope(tx.sourceOrProject, selectedScope)) return false;
      if (selectedCategory !== 'ALL' && (tx.category || '') !== selectedCategory) return false;

      const txDay = toDayStr(tx.date || tx.createdAt);
      if (dateRange.from && txDay && txDay < dateRange.from) return false;
      if (dateRange.to && txDay && txDay > dateRange.to) return false;

      if (q) {
        const hay = `${tx.materialCode || ''} ${tx.materialName || ''} ${tx.specs || ''} ${tx.receiverName || ''} ${tx.sourceOrProject || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, selectedScope, selectedCategory, dateRange, searchQuery]);

  // 2. Tình hình tồn kho
  const stockSummary = useMemo(() => {
    let inStockCount = 0;
    let outOfStockCount = 0;
    let totalStockQty = 0;
    let lowStockCount = 0;
    let configuredMinCount = 0;
    const units = new Set<string>();

    filteredMaterials.forEach((m) => {
      const s = getStock(m);
      const min = getMinStock(m);
      if (m.unit) units.add(m.unit);
      if (s > 0) {
        inStockCount += 1;
        totalStockQty += s;
      } else {
        outOfStockCount += 1;
      }
      if (min !== null) {
        configuredMinCount += 1;
        if (s > 0 && s <= min) lowStockCount += 1;
      }
    });

    const scopedAssetsCount = filteredTransactions.filter(
      (tx) => tx.type === 'EXPORT' && (tx.isAsset || tx.custodyStatus === 'IN_USE') && tx.custodyStatus !== 'RETURNED'
    ).length;

    return {
      inStockCount,
      outOfStockCount,
      totalStockQty,
      hasMultipleUnits: units.size > 1,
      singleUnit: units.size === 1 ? Array.from(units)[0] : '',
      hasMinConfig: configuredMinCount > 0,
      lowStockCount,
      txCount: filteredTransactions.length,
      assetsInUseCount: scopedAssetsCount,
    };
  }, [filteredMaterials, filteredTransactions]);

  // 3. Khu “Cần xử lý”
  const actionQueue = useMemo(() => {
    const todayStr = toDayStr(new Date().toISOString());
    const rows: {
      key: string;
      code: string;
      name: string;
      warehouseOrProject: string;
      stockText: string;
      thresholdText: string;
      status: string;
      reason: string;
      riskScore: number;
      mat?: Material;
    }[] = [];

    filteredMaterials.forEach((m) => {
      const s = getStock(m);
      const min = getMinStock(m);
      const loc = isMainWarehouseCode(m.projectCode)
        ? 'Kho tổng'
        : projectNameMap.get(String(m.projectCode)) || m.projectName || m.projectCode;

      if (s < 0) {
        rows.push({
          key: `neg-${m.id}`,
          code: m.code,
          name: m.name,
          warehouseOrProject: loc,
          stockText: `${s.toLocaleString('vi-VN')} ${m.unit || ''}`.trim(),
          thresholdText: min !== null ? String(min) : 'Chưa cấu hình',
          status: 'Tồn âm',
          reason: 'Vật tư có tồn âm / số liệu bất thường',
          riskScore: 100,
          mat: m,
        });
      } else if (s === 0) {
        rows.push({
          key: `out-${m.id}`,
          code: m.code,
          name: m.name,
          warehouseOrProject: loc,
          stockText: `0 ${m.unit || ''}`.trim(),
          thresholdText: min !== null ? String(min) : 'Chưa cấu hình',
          status: 'Hết tồn',
          reason: 'Vật tư đã hết tồn kho',
          riskScore: 80,
          mat: m,
        });
      } else if (min !== null && s <= min) {
        rows.push({
          key: `low-${m.id}`,
          code: m.code,
          name: m.name,
          warehouseOrProject: loc,
          stockText: `${s.toLocaleString('vi-VN')} ${m.unit || ''}`.trim(),
          thresholdText: `${min.toLocaleString('vi-VN')} ${m.unit || ''}`.trim(),
          status: 'Dưới ngưỡng',
          reason: 'Tồn thực tế dưới mức tối thiểu',
          riskScore: 65,
          mat: m,
        });
      }
    });

    filteredTransactions.forEach((tx) => {
      const loc = isMainWarehouseCode(tx.sourceOrProject)
        ? 'Kho tổng'
        : projectNameMap.get(String(tx.sourceOrProject)) || tx.sourceOrProject || '-';

      if (!tx.quantity || tx.quantity <= 0 || !tx.materialName) {
        rows.push({
          key: `tx-bad-${tx.id}`,
          code: tx.materialCode || '-',
          name: tx.materialName || 'Chưa rõ tên',
          warehouseOrProject: loc,
          stockText: '-',
          thresholdText: '-',
          status: 'Thiếu dữ liệu',
          reason: 'Giao dịch nhập/xuất thiếu số lượng hoặc tên vật tư',
          riskScore: 60,
        });
      }

      if (tx.type === 'EXPORT' && (tx.isAsset || tx.custodyStatus === 'IN_USE') && tx.custodyStatus !== 'RETURNED') {
        if (!tx.receiverName || !tx.receiverName.trim()) {
          rows.push({
            key: `asset-norecv-${tx.id}`,
            code: tx.materialCode || '-',
            name: tx.materialName,
            warehouseOrProject: loc,
            stockText: `${tx.quantity} ${tx.unit || ''}`.trim(),
            thresholdText: '-',
            status: 'Chờ xác nhận',
            reason: 'Tài sản cấp phát chưa có người nhận',
            riskScore: 70,
          });
        }
        if (tx.returnDate && toDayStr(tx.returnDate) < todayStr) {
          rows.push({
            key: `asset-overdue-${tx.id}`,
            code: tx.materialCode || '-',
            name: tx.materialName,
            warehouseOrProject: loc,
            stockText: `${tx.quantity} ${tx.unit || ''}`.trim(),
            thresholdText: toDayStr(tx.returnDate),
            status: 'Quá hạn trả',
            reason: `Tài sản quá hạn hoàn trả (${toDayStr(tx.returnDate)})`,
            riskScore: 90,
          });
        }
      }
    });

    return rows.sort((a, b) => b.riskScore - a.riskScore).slice(0, 15);
  }, [filteredMaterials, filteredTransactions, projectNameMap]);

  // 4A. Nhập - xuất theo thời gian
  const txTimeSeries = useMemo(() => {
    const units = new Set<string>();
    filteredTransactions.forEach((tx) => {
      if (tx.unit) units.add(tx.unit);
    });
    const useCountMode = units.size > 1;
    const singleUnit = units.size === 1 ? Array.from(units)[0] : '';

    const map = new Map<string, { sortKey: string; label: string; imp: number; exp: number }>();
    filteredTransactions.forEach((tx) => {
      const day = toDayStr(tx.date || tx.createdAt);
      if (!day) return;
      const label = `${day.slice(8, 10)}/${day.slice(5, 7)}`;
      const cur = map.get(day) || { sortKey: day, label, imp: 0, exp: 0 };
      const val = useCountMode ? 1 : Number(tx.quantity || 0);
      if (tx.type === 'IMPORT') cur.imp += val;
      else cur.exp += val;
      map.set(day, cur);
    });

    const rows = Array.from(map.values())
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .slice(-14)
      .map((r) => ({
        label: r.label,
        Nhập: r.imp,
        Xuất: r.exp,
      }));

    return { hasData: rows.length > 0, useCountMode, singleUnit, rows };
  }, [filteredTransactions]);

  // 4B. Vật tư cần bổ sung (chỉ render khi có minStock)
  const replenishList = useMemo(() => {
    const withMin = filteredMaterials
      .map((m) => {
        const min = getMinStock(m);
        if (min === null || min <= 0) return null;
        const stock = getStock(m);
        return { id: m.id, code: m.code, name: m.name, stock, min, deficit: min - stock, unit: m.unit };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null && x.stock <= x.min)
      .sort((a, b) => b.deficit - a.deficit)
      .slice(0, 6);
    return withMin;
  }, [filteredMaterials]);

  // 4C. Phân bổ tài sản (theo người giữ hoặc dự án)
  const assetAllocation = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    const scopedActiveAssets = filteredTransactions.filter(
      (tx) => tx.type === 'EXPORT' && (tx.isAsset || tx.custodyStatus === 'IN_USE') && tx.custodyStatus !== 'RETURNED'
    );

    scopedActiveAssets.forEach((tx) => {
      const key =
        assetGroupBy === 'holder'
          ? tx.receiverName?.trim() || 'Chưa gán người nhận'
          : isMainWarehouseCode(tx.sourceOrProject)
          ? 'Kho tổng'
          : projectNameMap.get(String(tx.sourceOrProject)) || tx.sourceOrProject || 'Chưa rõ dự án';
      const cur = map.get(key) || { label: key, count: 0 };
      cur.count += Number(tx.quantity || 1);
      map.set(key, cur);
    });

    const rows = Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
    const total = rows.reduce((s, r) => s + r.count, 0);
    return { rows, total };
  }, [filteredTransactions, assetGroupBy, projectNameMap]);

  // 5. Bảng “Vật tư và tài sản cần chú ý”
  const attentionRows = useMemo(() => {
    const list = [...filteredMaterials].sort((a, b) => {
      if (sortField === 'stock') {
        const diff = getStock(a) - getStock(b);
        return sortAsc ? diff : -diff;
      }
      if (sortField === 'lastTx') {
        const cmp = String(a.lastTransactionDate || a.updatedAt || '').localeCompare(
          String(b.lastTransactionDate || b.updatedAt || '')
        );
        return sortAsc ? cmp : -cmp;
      }
      const cmp = String(a.code || '').localeCompare(String(b.code || ''));
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [filteredMaterials, sortField, sortAsc]);

  const actionPagination = useTableDisplay(actionQueue, `${selectedScope}|${selectedCategory}|${timePreset}|${searchQuery}`, 'mat-overview-action');
  const attentionPagination = useTableDisplay(attentionRows, `${selectedScope}|${selectedCategory}|${searchQuery}|${sortField}|${sortAsc}`, 'mat-overview-attention');

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(field === 'stock');
    }
  };

  return (
    <div className="flex-1 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden bg-white text-slate-800 divide-y divide-slate-200 custom-scrollbar pb-16 md:pb-0">
      {/* 1. Header & Bộ lọc dùng chung */}
      <section className="px-3 py-2 bg-white flex flex-col md:flex-row md:flex-wrap items-stretch md:items-center gap-2 border-b border-slate-200">
        {/* Search Input FIRST */}
        <div className="relative w-full md:flex-1 md:max-w-xs">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[16px]">
            search
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Mã, tên vật tư, serial, người giữ..."
            className="w-full pl-8 pr-2.5 py-1.5 border border-slate-200 rounded text-xs focus:outline-none focus:border-[#002060] bg-slate-50 focus:bg-white transition-colors"
          />
        </div>

        {/* 2 Dropdowns Side-by-Side */}
        <div className="grid grid-cols-2 md:flex items-center gap-2 w-full md:w-auto">
          <CustomSelect
            variant="toolbar"
            value={selectedScope}
            onChange={(e) => setSelectedScope(e.target.value)}
            searchable
            className="w-full md:w-auto md:max-w-[210px]"
          >
            <option value="ALL">Tất cả kho</option>
            <option value="MAIN">Kho tổng</option>
            <option value="PROJECT_ALL">Tất cả kho dự án</option>
            {projects.map((p) => (
              <option key={p.id} value={p.code}>
                {p.name}
              </option>
            ))}
          </CustomSelect>

          <CustomSelect
            variant="toolbar"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            searchable
            className="w-full md:w-auto md:max-w-[180px]"
          >
            <option value="ALL">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </CustomSelect>
        </div>

        {/* Time Presets */}
        <div className="inline-flex items-center border-b border-slate-200 text-xs shrink-0 overflow-x-auto">
          {([
            { id: '7d', label: '7 ngày' },
            { id: '30d', label: '30 ngày' },
            { id: 'quarter', label: 'Quý này' },
            { id: 'custom', label: 'Tùy chỉnh' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTimePreset(opt.id)}
              className={`px-2.5 py-1.5 -mb-px border-b-2 transition-colors cursor-pointer ${
                timePreset === opt.id
                  ? 'border-[#002060] text-[#002060] font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {timePreset === 'custom' && (
          <div className="inline-flex items-center gap-1 text-xs shrink-0">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
            />
            <span className="text-slate-500">→</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
            />
          </div>
        )}
      </section>

      {isLoading && materials.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">Đang tải dữ liệu tồn kho và tài sản...</div>
      ) : (
        <>
          <div className="p-2 bg-[#F4F6F9]">
            <BentoPanel title="Chỉ số Điều hành Kho Vật tư (MES)" subtitle="Còn tồn – Sắp hết – Hết tồn – Tài sản" bodyClassName="p-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <TelemetryRingGauge
                  label="Còn tồn an toàn"
                  valuePct={filteredMaterials.length > 0 ? Math.min(100, Math.round((stockSummary.inStockCount / filteredMaterials.length) * 100)) : 0}
                  color="#0284C7"
                  subLabel={`${stockSummary.inStockCount} mã`}
                  onClick={() => onSelectTab('STOCK', 'IN_STOCK')}
                />
                <TelemetryRingGauge
                  label="Sắp hết tồn"
                  valuePct={filteredMaterials.length > 0 ? Math.min(100, Math.round((stockSummary.lowStockCount / filteredMaterials.length) * 100)) : 0}
                  centerText={String(stockSummary.lowStockCount)}
                  color="#EA580C"
                  subLabel="Dưới ngưỡng"
                  onClick={() => onSelectTab('STOCK', 'LOW_STOCK')}
                />
                <TelemetryRingGauge
                  label="Hết tồn"
                  valuePct={filteredMaterials.length > 0 ? Math.min(100, Math.round((stockSummary.outOfStockCount / filteredMaterials.length) * 100)) : 0}
                  centerText={String(stockSummary.outOfStockCount)}
                  color="#DC2626"
                  subLabel="Cần nhập gấp"
                  onClick={() => onSelectTab('STOCK', 'OUT_OF_STOCK')}
                />
                <TelemetryRingGauge
                  label="Tài sản cấp phát"
                  valuePct={100}
                  centerText={String(stockSummary.assetsInUseCount)}
                  color="#002060"
                  subLabel="Đang sử dụng"
                  onClick={() => onSelectTab('ASSETS')}
                />
              </div>
            </BentoPanel>
          </div>
          {/* 2. Hàng “Tình hình tồn kho” */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-x divide-y lg:divide-y-0 divide-slate-200">
            <button type="button" onClick={() => onSelectTab('STOCK', 'IN_STOCK')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Mã vật tư còn tồn</div>
              <div className="text-base font-bold text-[#002060] tabular-nums">{stockSummary.inStockCount}</div>
            </button>
            <button type="button" onClick={() => onSelectTab('STOCK', 'ALL')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Tổng số lượng tồn</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">
                {stockSummary.hasMultipleUnits
                  ? `${filteredMaterials.length} mã (nhiều ĐVT)`
                  : `${stockSummary.totalStockQty.toLocaleString('vi-VN')} ${stockSummary.singleUnit}`}
              </div>
            </button>
            <button type="button" onClick={() => onSelectTab('STOCK', 'OUT_OF_STOCK')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Vật tư hết tồn</div>
              <div className={`text-base font-bold tabular-nums ${stockSummary.outOfStockCount > 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                {stockSummary.outOfStockCount}
              </div>
            </button>
            <button type="button" onClick={() => onSelectTab('STOCK', 'LOW_STOCK')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Dưới ngưỡng tối thiểu</div>
              {stockSummary.hasMinConfig ? (
                <div className={`text-base font-bold tabular-nums ${stockSummary.lowStockCount > 0 ? 'text-amber-700' : 'text-slate-700'}`}>
                  {stockSummary.lowStockCount}
                </div>
              ) : (
                <div className="text-[11px] font-semibold text-slate-500 mt-1">Chưa cấu hình ngưỡng tồn</div>
              )}
            </button>
            <button type="button" onClick={() => onSelectTab('TRANSACTIONS')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Giao dịch nhập/xuất kỳ</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">{stockSummary.txCount}</div>
            </button>
            <button type="button" onClick={() => onSelectTab('ASSETS')} className="p-2.5 text-left hover:bg-slate-50 cursor-pointer">
              <div className="text-[11px] text-slate-500">Tài sản đang cấp phát</div>
              <div className="text-base font-bold text-[#002060] tabular-nums">{stockSummary.assetsInUseCount}</div>
            </button>
          </section>

          {/* 3. Khu “Cần xử lý” */}
          <section className="bg-white">
            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                Cần xử lý ({actionQueue.length})
              </h2>
              <span className="text-[11px] text-slate-500">Xếp theo mức độ rủi ro</span>
            </div>
            {actionQueue.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">Không có vật tư hoặc tài sản cần xử lý trong phạm vi lọc</div>
            ) : (
              <>
              {/* Mobile Card List View */}
              <div className="md:hidden w-full bg-white divide-y divide-slate-200">
                {actionPagination.displayedItems.map((r) => (
                  <div
                    key={r.key}
                    onClick={() => (r.mat ? onOpenDetail(r.mat) : onSelectTab('TRANSACTIONS'))}
                    className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-sans tabular-nums text-xs font-bold text-[#002060]">{r.code || '—'}</span>
                      <span className="px-1.5 py-0.5 rounded-sm text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        {r.status}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-bold text-slate-900 line-clamp-2">{r.name}</div>
                    <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-500">
                      <span className="truncate">📍 {r.warehouseOrProject}</span>
                      <span className="font-sans tabular-nums font-bold text-slate-800 shrink-0">Tồn: {r.stockText}</span>
                    </div>
                    <div className="mt-1 text-[11px] font-semibold text-rose-700 line-clamp-1">
                      • {r.reason}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div onScroll={actionPagination.handleScroll} className="hidden md:block overflow-x-auto overflow-y-auto max-h-[380px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">Mã</th>
                      <th className="py-2 px-3">Tên vật tư / tài sản</th>
                      <th className="py-2 px-3">Kho / Dự án</th>
                      <th className="py-2 px-3 text-right">Tồn thực tế</th>
                      <th className="py-2 px-3 text-right">Ngưỡng</th>
                      <th className="py-2 px-3">Trạng thái</th>
                      <th className="py-2 px-3">Lý do cần xử lý</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {actionPagination.displayedItems.map((r) => (
                      <tr
                        key={r.key}
                        onClick={() => (r.mat ? onOpenDetail(r.mat) : onSelectTab('TRANSACTIONS'))}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="py-2 px-3 font-bold text-[#002060] whitespace-nowrap">{r.code}</td>
                        <td className="py-2 px-3 font-medium text-slate-800 max-w-[220px] truncate">{r.name}</td>
                        <td className="py-2 px-3 max-w-[160px] truncate text-slate-600">{r.warehouseOrProject}</td>
                        <td className="py-2 px-3 text-right font-bold tabular-nums whitespace-nowrap">{r.stockText}</td>
                        <td className="py-2 px-3 text-right text-slate-500 whitespace-nowrap">{r.thresholdText}</td>
                        <td className="py-2 px-3 whitespace-nowrap font-semibold text-rose-700">{r.status}</td>
                        <td className="py-2 px-3 text-slate-700">{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePaginationFooter pagination={actionPagination} unitLabel="mục" />
              </>
            )}
          </section>

          {/* 4. Biểu đồ lấy dữ liệu thật */}
          <section className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            {/* A. Nhập – xuất theo thời gian */}
            <div className="p-3 flex flex-col">
              <div className="mb-2">
                <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">A. Nhập – xuất theo thời gian</div>
                <div className="text-[11px] text-slate-500">
                  {txTimeSeries.useCountMode
                    ? 'Đơn vị: Số lượt giao dịch (nhiều ĐVT khác nhau)'
                    : `Đơn vị: Số lượng (${txTimeSeries.singleUnit || 'đơn vị'})`}
                </div>
              </div>
              {!txTimeSeries.hasData ? (
                <div className="py-6 text-center text-xs text-slate-500">Chưa có giao dịch kho trong kỳ</div>
              ) : (
                <div className="h-[190px] w-full cursor-pointer" onClick={() => onSelectTab('TRANSACTIONS')}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={txTimeSeries.rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ borderRadius: '0px', border: '1px solid #cbd5e1', boxShadow: 'none', fontSize: '11px' }} />
                      <Legend verticalAlign="top" align="right" height={20} iconSize={9} wrapperStyle={{ fontSize: '10px' }} />
                      <Area isAnimationActive={false} type="monotone" dataKey="Nhập" stroke={EMERALD} fill={EMERALD} fillOpacity={0.14} strokeWidth={2} />
                      <Area isAnimationActive={false} type="monotone" dataKey="Xuất" stroke={AMBER} fill={AMBER} fillOpacity={0.12} strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* B. Vật tư cần bổ sung */}
            <div className="p-3 flex flex-col">
              <div className="mb-2">
                <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">B. Vật tư cần bổ sung</div>
                <div className="text-[11px] text-slate-500">Tồn thực tế so với mức tồn tối thiểu</div>
              </div>
              {!stockSummary.hasMinConfig ? (
                <div className="py-6 text-center text-xs text-slate-500">Chưa cấu hình mức tồn tối thiểu</div>
              ) : replenishList.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">Không có vật tư dưới mức tồn tối thiểu</div>
              ) : (
                <div className="space-y-2">
                  {replenishList.map((r) => (
                    <div key={r.id} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="font-medium text-slate-700 truncate">{r.code} · {r.name}</span>
                        <span className="font-bold text-rose-600 tabular-nums shrink-0">
                          {r.stock}/{r.min} {r.unit}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-rose-600"
                          style={{ width: `${Math.max(4, Math.min(100, Math.round((r.stock / Math.max(1, r.min)) * 100)))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* C. Phân bổ tài sản */}
            <div className="p-3 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div>
                  <div className="text-[11px] font-bold text-[#002060] uppercase tracking-wider">C. Phân bổ tài sản</div>
                  <div className="text-[11px] text-slate-500">Bấm để mở danh sách tài sản cấp phát</div>
                </div>
                <div className="inline-flex border-b border-slate-200 text-[11px]">
                  {(['holder', 'project'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setAssetGroupBy(g)}
                      className={`px-2 py-1 -mb-px border-b-2 transition-colors cursor-pointer ${
                        assetGroupBy === g
                          ? 'border-[#002060] text-[#002060] font-bold'
                          : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
                      }`}
                    >
                      {g === 'holder' ? 'Người giữ' : 'Kho/Dự án'}
                    </button>
                  ))}
                </div>
              </div>
              {assetAllocation.rows.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">Chưa có dữ liệu cấp phát tài sản</div>
              ) : (
                <div className="space-y-2">
                  {assetAllocation.rows.map((r) => (
                    <button
                      key={r.label}
                      type="button"
                      onClick={() => onSelectTab('ASSETS')}
                      className="w-full text-left space-y-0.5 hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="font-medium text-slate-700 truncate">{r.label}</span>
                        <span className="font-bold text-[#002060] tabular-nums shrink-0">{r.count} tài sản</span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-[#002060]"
                          style={{ width: `${Math.max(4, Math.round((r.count / Math.max(1, assetAllocation.total)) * 100))}%` }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 5. Bảng “Vật tư và tài sản cần chú ý” */}
          <section className="bg-white">
            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <h2 className="text-xs font-bold text-[#002060] uppercase tracking-wider">
                Vật tư và tài sản cần chú ý ({attentionRows.length})
              </h2>
              <span className="text-[11px] text-slate-500">Bấm dòng để xem chi tiết</span>
            </div>
            {attentionRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">Không có vật tư phù hợp</div>
            ) : (
              <>
              {/* Mobile Card List View */}
              <div className="md:hidden w-full bg-white divide-y divide-slate-200">
                {attentionPagination.displayedItems.map((m) => {
                  const stock = getStock(m);
                  const min = getMinStock(m);
                  const holders = assetHolderByMaterial.get(String(m.code || m.id)) || [];
                  const loc = isMainWarehouseCode(m.projectCode)
                    ? 'Kho tổng'
                    : projectNameMap.get(String(m.projectCode)) || m.projectName || m.projectCode;

                  return (
                    <div
                      key={m.id}
                      onClick={() => onOpenDetail(m)}
                      className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans tabular-nums text-xs font-bold text-[#002060]">{m.code || '—'}</span>
                        <span className={`px-1.5 py-0.5 rounded-sm text-[11px] font-bold border ${
                          stock < 0 ? 'bg-rose-50 text-rose-700 border-rose-200' : stock === 0 ? 'bg-rose-50 text-rose-600 border-rose-200' : min !== null && stock <= min ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}>
                          {stock < 0 ? 'Tồn âm' : stock === 0 ? 'Hết tồn' : min !== null && stock <= min ? 'Dưới ngưỡng' : 'Còn tồn'}
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-bold text-slate-900 line-clamp-2">{m.name}</div>
                      <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-500">
                        <span className="truncate">📍 {loc}</span>
                        <span className="font-sans tabular-nums font-bold text-slate-900 shrink-0">Tồn: {stock.toLocaleString('vi-VN')} {m.unit || ''}</span>
                      </div>
                      {holders.length > 0 && (
                        <div className="mt-1 text-[11px] font-semibold text-blue-700 truncate">
                          👤 Người giữ: {holders.join(', ')}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div onScroll={attentionPagination.handleScroll} className="hidden md:block overflow-x-auto overflow-y-auto max-h-[420px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 font-bold text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3 cursor-pointer" onClick={() => toggleSort('code')}>Mã</th>
                      <th className="py-2 px-3">Tên</th>
                      <th className="py-2 px-3">Danh mục</th>
                      <th className="py-2 px-3">Kho / Dự án</th>
                      <th className="py-2 px-3 text-right cursor-pointer" onClick={() => toggleSort('stock')}>Tồn</th>
                      <th className="py-2 px-3">Đơn vị</th>
                      <th className="py-2 px-3 text-right">Ngưỡng</th>
                      <th className="py-2 px-3">Trạng thái</th>
                      <th className="py-2 px-3 cursor-pointer" onClick={() => toggleSort('lastTx')}>Giao dịch gần nhất</th>
                      <th className="py-2 px-3">Người nắm giữ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {attentionPagination.displayedItems.map((m) => {
                      const stock = getStock(m);
                      const min = getMinStock(m);
                      const holders = assetHolderByMaterial.get(String(m.code || m.id)) || [];
                      const loc = isMainWarehouseCode(m.projectCode)
                        ? 'Kho tổng'
                        : projectNameMap.get(String(m.projectCode)) || m.projectName || m.projectCode;
                      return (
                        <tr key={m.id} onClick={() => onOpenDetail(m)} className="hover:bg-slate-50 cursor-pointer">
                          <td className="py-2 px-3 font-bold text-[#002060] whitespace-nowrap">{m.code}</td>
                          <td className="py-2 px-3 font-medium text-slate-800 max-w-[200px] truncate">{m.name}</td>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{m.category || '-'}</td>
                          <td className="py-2 px-3 max-w-[150px] truncate text-slate-600">{loc}</td>
                          <td className={`py-2 px-3 text-right font-bold tabular-nums whitespace-nowrap ${stock <= 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                            {stock.toLocaleString('vi-VN')}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-slate-600">{m.unit || '-'}</td>
                          <td className="py-2 px-3 text-right whitespace-nowrap text-slate-500">
                            {min !== null ? min.toLocaleString('vi-VN') : 'Chưa cấu hình'}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {stock < 0 ? (
                              <span className="text-rose-700 font-semibold">Tồn âm</span>
                            ) : stock === 0 ? (
                              <span className="text-rose-600 font-semibold">Hết tồn</span>
                            ) : min !== null && stock <= min ? (
                              <span className="text-amber-700 font-semibold">Dưới ngưỡng</span>
                            ) : (
                              <span className="text-emerald-700 font-semibold">Còn tồn</span>
                            )}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-slate-600">
                            {toDayStr(m.lastTransactionDate || m.updatedAt) || '-'}
                          </td>
                          <td className="py-2 px-3 max-w-[160px] truncate text-slate-700">
                            {holders.length > 0 ? holders.join(', ') : '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <TablePaginationFooter pagination={attentionPagination} unitLabel="vật tư" />
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
};
