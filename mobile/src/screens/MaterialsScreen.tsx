import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  RefreshControl,
  TextInput,
  TouchableOpacity,
  Modal,
  SafeAreaView,
} from 'react-native';
import { api } from '../services/apiSupabase';
import { InventoryTransaction, Material, Project } from '../types';

type ScreenTab = 'OVERVIEW' | 'STOCK';
type TimePreset = '7d' | '30d' | 'quarter';
type SortField = 'stock' | 'lastTx' | 'code';

const NAVY = '#002060';
const EMERALD = '#059669';
const AMBER = '#d97706';
const RED = '#dc2626';

function toDayStr(raw?: string | null): string {
  if (!raw) return '';
  return String(raw).slice(0, 10);
}

function getStock(m: Material): number {
  return Number((m as any).currentStock ?? (m as any).quantityInStock ?? (m as any).stock ?? m.initialStock ?? 0);
}

function getMinStock(m: Material): number | null {
  const v = m.minStock ?? (m as any).min_stock;
  if (v === undefined || v === null || v === '') return null;
  const num = Number(v);
  return Number.isNaN(num) ? null : num;
}

function isMainWarehouseCode(code?: string): boolean {
  const c = String(code || '').trim().toUpperCase();
  return !c || c === 'COMPANY' || c === 'KHO_TONG' || c === 'MAIN';
}

function matchesWarehouseScope(code: string | undefined, scope: string): boolean {
  if (scope === 'ALL') return true;
  const isMain = isMainWarehouseCode(code);
  if (scope === 'MAIN') return isMain;
  if (scope === 'PROJECT_ALL') return !isMain;
  return code === scope;
}

function getStatusBadgeStyle(status: string): { bg: string; text: string } {
  switch (status) {
    case 'Tồn âm':
    case 'Quá hạn trả':
      return { bg: '#fee2e2', text: '#b91c1c' };
    case 'Hết tồn':
      return { bg: '#ffe4e6', text: '#be123c' };
    case 'Dưới ngưỡng':
    case 'Chờ xác nhận':
      return { bg: '#fef3c7', text: '#b45309' };
    case 'Thiếu dữ liệu':
      return { bg: '#e2e8f0', text: '#334155' };
    case 'Còn tồn':
      return { bg: '#dcfce7', text: '#15803d' };
    default:
      return { bg: '#f1f5f9', text: '#475569' };
  }
}

interface ActionRow {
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
}

interface PickerOption {
  value: string;
  label: string;
}

export const MaterialsScreen = () => {
  const [activeTab, setActiveTab] = useState<ScreenTab>('OVERVIEW');
  const [materials, setMaterials] = useState<Material[]>([]);
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(false);

  // Filters
  const [selectedScope, setSelectedScope] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [timePreset, setTimePreset] = useState<TimePreset>('30d');
  const [searchQuery, setSearchQuery] = useState('');
  const [assetGroupBy, setAssetGroupBy] = useState<'holder' | 'project'>('holder');
  const [sortField, setSortField] = useState<SortField>('stock');
  const [sortAsc, setSortAsc] = useState(true);

  // UI expansion & modals
  const [showAllActions, setShowAllActions] = useState(false);
  const [attentionLimit, setAttentionLimit] = useState(12);
  const [scopePickerOpen, setScopePickerOpen] = useState(false);
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [selectedMaterial, setSelectedMaterial] = useState<Material | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [matData, txData, projData] = await Promise.all([
        api.materials.getAll(),
        api.materials.getTransactions().catch(() => []),
        api.projects.getAll().catch(() => []),
      ]);
      setMaterials((matData || []) as Material[]);
      setTransactions((txData || []) as InventoryTransaction[]);
      setProjects((projData || []) as Project[]);
    } catch (e) {
      console.error('Failed to fetch inventory overview:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const projectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((p) => {
      if (p.code) map.set(String(p.code), p.name || p.code);
      if (p.id) map.set(String(p.id), p.name || p.code);
    });
    return map;
  }, [projects]);

  const scopeOptions: PickerOption[] = useMemo(() => {
    const list: PickerOption[] = [
      { value: 'ALL', label: 'Tất cả kho' },
      { value: 'MAIN', label: 'Kho tổng' },
      { value: 'PROJECT_ALL', label: 'Tất cả kho dự án' },
    ];
    projects.forEach((p) => {
      if (p.code) list.push({ value: p.code, label: p.name || p.code });
    });
    return list;
  }, [projects]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    materials.forEach((m) => {
      if (m.category) set.add(m.category);
    });
    return Array.from(set).sort();
  }, [materials]);

  const categoryOptions: PickerOption[] = useMemo(
    () => [
      { value: 'ALL', label: 'Tất cả danh mục' },
      ...categories.map((c) => ({ value: c, label: c })),
    ],
    [categories]
  );

  const selectedScopeLabel =
    scopeOptions.find((o) => o.value === selectedScope)?.label || 'Tất cả kho';
  const selectedCategoryLabel =
    categoryOptions.find((o) => o.value === selectedCategory)?.label || 'Tất cả danh mục';

  const dateRange = useMemo(() => {
    const now = new Date();
    const toStr = toDayStr(now.toISOString());
    const start = new Date(now);
    if (timePreset === '7d') start.setDate(now.getDate() - 7);
    else if (timePreset === 'quarter') start.setMonth(Math.floor(now.getMonth() / 3) * 3, 1);
    else start.setDate(now.getDate() - 30);
    return { from: toDayStr(start.toISOString()), to: toStr };
  }, [timePreset]);

  const activeAssets = useMemo(
    () =>
      transactions.filter(
        (tx) =>
          tx.type === 'EXPORT' &&
          (tx.isAsset || tx.custodyStatus === 'IN_USE') &&
          tx.custodyStatus !== 'RETURNED'
      ),
    [transactions]
  );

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

  // KPI summary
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
      (tx) =>
        tx.type === 'EXPORT' &&
        (tx.isAsset || tx.custodyStatus === 'IN_USE') &&
        tx.custodyStatus !== 'RETURNED'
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

  // Action queue ("CẦN XỬ LÝ")
  const actionQueue: ActionRow[] = useMemo(() => {
    const todayStr = toDayStr(new Date().toISOString());
    const rows: ActionRow[] = [];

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

      if (
        tx.type === 'EXPORT' &&
        (tx.isAsset || tx.custodyStatus === 'IN_USE') &&
        tx.custodyStatus !== 'RETURNED'
      ) {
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

  // Chart A: Import / Export over time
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
      .slice(-10);

    const maxVal = Math.max(1, ...rows.flatMap((r) => [r.imp, r.exp]));
    return { hasData: rows.length > 0, useCountMode, singleUnit, rows, maxVal };
  }, [filteredTransactions]);

  // Chart B: Replenishment list
  const replenishList = useMemo(() => {
    return filteredMaterials
      .map((m) => {
        const min = getMinStock(m);
        if (min === null || min <= 0) return null;
        const stock = getStock(m);
        return { id: m.id, code: m.code, name: m.name, stock, min, deficit: min - stock, unit: m.unit };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null && x.stock <= x.min)
      .sort((a, b) => b.deficit - a.deficit)
      .slice(0, 6);
  }, [filteredMaterials]);

  // Chart C: Asset allocation
  const assetAllocation = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    const scopedActiveAssets = filteredTransactions.filter(
      (tx) =>
        tx.type === 'EXPORT' &&
        (tx.isAsset || tx.custodyStatus === 'IN_USE') &&
        tx.custodyStatus !== 'RETURNED'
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
    const maxCount = Math.max(1, ...rows.map((r) => r.count));
    return { rows, maxCount };
  }, [filteredTransactions, assetGroupBy, projectNameMap]);

  // Section 5: Attention table
  const attentionRows = useMemo(() => {
    return [...filteredMaterials].sort((a, b) => {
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
  }, [filteredMaterials, sortField, sortAsc]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(field === 'stock');
    }
  };

  const visibleActions = showAllActions ? actionQueue : actionQueue.slice(0, 5);

  const renderStockItem = ({ item }: { item: Material }) => (
    <TouchableOpacity
      style={styles.stockListCard}
      onPress={() => setSelectedMaterial(item)}
      activeOpacity={0.7}
    >
      <View style={styles.rowBetween}>
        <Text style={styles.codeText}>{item.code || 'MAT'}</Text>
        <Text style={styles.tagText}>
          {isMainWarehouseCode(item.projectCode)
            ? 'Kho tổng'
            : projectNameMap.get(String(item.projectCode)) || item.projectCode || 'Kho chung'}
        </Text>
      </View>
      <Text style={styles.itemName}>{item.name}</Text>
      {item.specs ? <Text style={styles.subText}>Quy cách: {item.specs}</Text> : null}
      <View style={styles.stockMetaRow}>
        <View style={styles.stockMetaCol}>
          <Text style={styles.stockMetaLabel}>Tồn đầu</Text>
          <Text style={styles.stockMetaVal}>{item.initialStock || 0} {item.unit}</Text>
        </View>
        <View style={styles.stockMetaCol}>
          <Text style={styles.stockMetaLabel}>Nhập</Text>
          <Text style={[styles.stockMetaVal, { color: EMERALD }]}>+{item.totalImport || 0}</Text>
        </View>
        <View style={styles.stockMetaCol}>
          <Text style={styles.stockMetaLabel}>Xuất</Text>
          <Text style={[styles.stockMetaVal, { color: RED }]}>-{item.totalExport || 0}</Text>
        </View>
        <View style={styles.stockMetaCol}>
          <Text style={styles.stockMetaLabel}>Hiện tồn</Text>
          <Text style={[styles.stockMetaVal, { fontWeight: '700', color: NAVY }]}>{getStock(item)}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.breadcrumbRow}>
          <View style={styles.titleAccentBar} />
          <Text style={styles.headerTitle}>TỔNG KHO</Text>
          <Text style={styles.headerSub}>› {activeTab === 'OVERVIEW' ? 'Tổng quan' : 'Tồn kho'}</Text>
        </View>

        {/* Sub tabs */}
        <View style={styles.tabSwitch}>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'OVERVIEW' && styles.tabBtnActive]}
            onPress={() => setActiveTab('OVERVIEW')}
          >
            <Text style={[styles.tabBtnText, activeTab === 'OVERVIEW' && styles.tabBtnTextActive]}>
              Tổng quan
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'STOCK' && styles.tabBtnActive]}
            onPress={() => setActiveTab('STOCK')}
          >
            <Text style={[styles.tabBtnText, activeTab === 'STOCK' && styles.tabBtnTextActive]}>
              Tồn kho ({filteredMaterials.length})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {activeTab === 'STOCK' ? (
        <View style={{ flex: 1 }}>
          <View style={styles.stockSearchWrap}>
            <TextInput
              style={styles.searchInput}
              placeholder="Tìm vật tư, mã, dự án..."
              placeholderTextColor="#94a3b8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
          <FlatList
            data={filteredMaterials}
            keyExtractor={(item) => item.id}
            renderItem={renderStockItem}
            contentContainerStyle={styles.stockListContent}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchAll} colors={[NAVY]} />}
            ListEmptyComponent={<Text style={styles.emptyText}>Chưa có thông tin kho vật tư</Text>}
          />
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchAll} colors={[NAVY]} />}
        >
          {/* 1. Filters */}
          <View style={styles.sectionCard}>
            <View style={styles.filterDropdownRow}>
              <TouchableOpacity style={styles.dropdownBtn} onPress={() => setScopePickerOpen(true)}>
                <Text style={styles.dropdownText} numberOfLines={1}>{selectedScopeLabel}</Text>
                <Text style={styles.dropdownArrow}>▾</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.dropdownBtn} onPress={() => setCategoryPickerOpen(true)}>
                <Text style={styles.dropdownText} numberOfLines={1}>{selectedCategoryLabel}</Text>
                <Text style={styles.dropdownArrow}>▾</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.presetRow}>
              {([
                { id: '7d', label: '7 ngày' },
                { id: '30d', label: '30 ngày' },
                { id: 'quarter', label: 'Quý này' },
              ] as { id: TimePreset; label: string }[]).map((p) => (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.presetChip, timePreset === p.id && styles.presetChipActive]}
                  onPress={() => setTimePreset(p.id)}
                >
                  <Text style={[styles.presetChipText, timePreset === p.id && styles.presetChipTextActive]}>
                    {p.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              style={styles.searchInput}
              placeholder="Mã, tên vật tư, serial, người giữ..."
              placeholderTextColor="#94a3b8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          {/* 2. KPI Grid (2x3) */}
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Mã vật tư còn tồn</Text>
              <Text style={styles.kpiValue}>{stockSummary.inStockCount.toLocaleString('vi-VN')}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Tổng số lượng tồn</Text>
              <Text style={[styles.kpiValue, stockSummary.hasMultipleUnits && styles.kpiValueSmall]}>
                {stockSummary.hasMultipleUnits
                  ? `${filteredMaterials.length} mã (nhiều ĐVT)`
                  : `${stockSummary.totalStockQty.toLocaleString('vi-VN')} ${stockSummary.singleUnit}`.trim()}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Vật tư hết tồn</Text>
              <Text style={[styles.kpiValue, stockSummary.outOfStockCount > 0 && { color: RED }]}>
                {stockSummary.outOfStockCount.toLocaleString('vi-VN')}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Dưới ngưỡng tối thiểu</Text>
              <Text style={[styles.kpiValue, !stockSummary.hasMinConfig && styles.kpiMuted]}>
                {stockSummary.hasMinConfig
                  ? stockSummary.lowStockCount.toLocaleString('vi-VN')
                  : 'Chưa cấu hình'}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Giao dịch nhập/xuất kỳ</Text>
              <Text style={styles.kpiValue}>{stockSummary.txCount.toLocaleString('vi-VN')}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Tài sản đang cấp phát</Text>
              <Text style={styles.kpiValue}>{stockSummary.assetsInUseCount.toLocaleString('vi-VN')}</Text>
            </View>
          </View>

          {/* 3. CẦN XỬ LÝ */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>CẦN XỬ LÝ ({actionQueue.length})</Text>
              <Text style={styles.sectionHint}>Theo mức rủi ro</Text>
            </View>

            {actionQueue.length === 0 ? (
              <Text style={styles.emptyText}>Không có mục nào cần xử lý trong bộ lọc hiện tại.</Text>
            ) : (
              <>
                {visibleActions.map((row) => {
                  const badge = getStatusBadgeStyle(row.status);
                  return (
                    <TouchableOpacity
                      key={row.key}
                      style={styles.actionItem}
                      activeOpacity={row.mat ? 0.7 : 1}
                      onPress={() => {
                        if (row.mat) setSelectedMaterial(row.mat);
                      }}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={styles.codeText} numberOfLines={1}>{row.code}</Text>
                        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                          <Text style={[styles.badgeText, { color: badge.text }]}>{row.status}</Text>
                        </View>
                      </View>
                      <Text style={styles.itemName} numberOfLines={2}>{row.name}</Text>
                      <View style={styles.actionMetaRow}>
                        <Text style={styles.metaText}>Kho: {row.warehouseOrProject}</Text>
                        <Text style={styles.metaStrong}>Tồn: {row.stockText}</Text>
                      </View>
                      <Text style={styles.reasonText}>{row.reason}</Text>
                    </TouchableOpacity>
                  );
                })}
                {actionQueue.length > 5 && (
                  <TouchableOpacity
                    style={styles.showMoreBtn}
                    onPress={() => setShowAllActions((v) => !v)}
                  >
                    <Text style={styles.showMoreText}>
                      {showAllActions ? 'Thu gọn' : `Xem tất cả (${actionQueue.length})`}
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>

          {/* 4A. Nhập – Xuất theo thời gian */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>A. NHẬP – XUẤT THEO THỜI GIAN</Text>
            <Text style={styles.sectionHint}>
              {txTimeSeries.useCountMode
                ? 'Đơn vị: Số lượt giao dịch (nhiều ĐVT khác nhau)'
                : `Đơn vị: ${txTimeSeries.singleUnit || 'Số lượng'}`}
            </Text>

            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: EMERALD }]} />
                <Text style={styles.legendLabel}>Nhập</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: AMBER }]} />
                <Text style={styles.legendLabel}>Xuất</Text>
              </View>
            </View>

            {!txTimeSeries.hasData ? (
              <Text style={styles.emptyText}>Chưa có giao dịch nhập/xuất trong kỳ</Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.barChartWrap}>
                  {txTimeSeries.rows.map((r) => {
                    const impH = Math.max(r.imp > 0 ? 4 : 0, Math.round((r.imp / txTimeSeries.maxVal) * 110));
                    const expH = Math.max(r.exp > 0 ? 4 : 0, Math.round((r.exp / txTimeSeries.maxVal) * 110));
                    return (
                      <View key={r.sortKey} style={styles.barGroup}>
                        <View style={styles.barPair}>
                          <View style={[styles.bar, { height: impH, backgroundColor: EMERALD }]} />
                          <View style={[styles.bar, { height: expH, backgroundColor: AMBER }]} />
                        </View>
                        <Text style={styles.barLabel}>{r.label}</Text>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            )}
          </View>

          {/* 4B. Vật tư cần bổ sung */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>B. VẬT TƯ CẦN BỔ SUNG</Text>
            <Text style={styles.sectionHint}>Tồn thực tế so với mức tồn tối thiểu</Text>
            {replenishList.length === 0 ? (
              <Text style={styles.emptyText}>
                {stockSummary.hasMinConfig
                  ? 'Không có vật tư dưới ngưỡng tối thiểu'
                  : 'Chưa cấu hình mức tồn tối thiểu'}
              </Text>
            ) : (
              replenishList.map((item) => {
                const pct = Math.min(100, Math.max(0, Math.round((item.stock / Math.max(1, item.min)) * 100)));
                return (
                  <View key={item.id} style={styles.progressItem}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.progressLabel} numberOfLines={1}>{item.name}</Text>
                      <Text style={[styles.progressValue, { color: RED }]}>
                        {item.stock}/{item.min} {item.unit}
                      </Text>
                    </View>
                    <View style={styles.progressTrack}>
                      <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: RED }]} />
                    </View>
                  </View>
                );
              })
            )}
          </View>

          {/* 4C. Phân bổ tài sản */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>C. PHÂN BỔ TÀI SẢN</Text>
                <Text style={styles.sectionHint}>Theo lượt cấp phát đang giữ</Text>
              </View>
              <View style={styles.miniToggle}>
                <TouchableOpacity
                  style={[styles.miniToggleBtn, assetGroupBy === 'holder' && styles.miniToggleActive]}
                  onPress={() => setAssetGroupBy('holder')}
                >
                  <Text style={[styles.miniToggleText, assetGroupBy === 'holder' && styles.miniToggleTextActive]}>
                    Người giữ
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.miniToggleBtn, assetGroupBy === 'project' && styles.miniToggleActive]}
                  onPress={() => setAssetGroupBy('project')}
                >
                  <Text style={[styles.miniToggleText, assetGroupBy === 'project' && styles.miniToggleTextActive]}>
                    Kho/DA
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {assetAllocation.rows.length === 0 ? (
              <Text style={styles.emptyText}>Chưa có tài sản đang cấp phát</Text>
            ) : (
              assetAllocation.rows.map((r) => {
                const pct = Math.max(4, Math.round((r.count / assetAllocation.maxCount) * 100));
                return (
                  <View key={r.label} style={styles.progressItem}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.progressLabel} numberOfLines={1}>{r.label}</Text>
                      <Text style={styles.progressValue}>{r.count} tài sản</Text>
                    </View>
                    <View style={styles.progressTrack}>
                      <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: NAVY }]} />
                    </View>
                  </View>
                );
              })
            )}
          </View>

          {/* 5. Vật tư và tài sản cần chú ý */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>VẬT TƯ & TÀI SẢN CẦN CHÚ Ý ({attentionRows.length})</Text>
            </View>
            <View style={styles.sortRow}>
              <Text style={styles.sortPrefix}>Sắp xếp:</Text>
              {([
                { id: 'stock', label: 'Tồn' },
                { id: 'lastTx', label: 'GD gần nhất' },
                { id: 'code', label: 'Mã' },
              ] as { id: SortField; label: string }[]).map((s) => (
                <TouchableOpacity
                  key={s.id}
                  style={[styles.sortChip, sortField === s.id && styles.sortChipActive]}
                  onPress={() => toggleSort(s.id)}
                >
                  <Text style={[styles.sortChipText, sortField === s.id && styles.sortChipTextActive]}>
                    {s.label} {sortField === s.id ? (sortAsc ? '↑' : '↓') : ''}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {attentionRows.slice(0, attentionLimit).map((m) => {
              const s = getStock(m);
              const min = getMinStock(m);
              const status = s < 0 ? 'Tồn âm' : s === 0 ? 'Hết tồn' : min !== null && s <= min ? 'Dưới ngưỡng' : 'Còn tồn';
              const badge = getStatusBadgeStyle(status);
              const holders = assetHolderByMaterial.get(String(m.code || m.id)) || [];
              const loc = isMainWarehouseCode(m.projectCode)
                ? 'Kho tổng'
                : projectNameMap.get(String(m.projectCode)) || m.projectName || m.projectCode;

              return (
                <TouchableOpacity
                  key={m.id}
                  style={styles.attentionItem}
                  onPress={() => setSelectedMaterial(m)}
                  activeOpacity={0.7}
                >
                  <View style={styles.rowBetween}>
                    <Text style={styles.codeText} numberOfLines={1}>{m.code || '-'}</Text>
                    <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.badgeText, { color: badge.text }]}>{status}</Text>
                    </View>
                  </View>
                  <Text style={styles.itemName} numberOfLines={2}>{m.name}</Text>
                  <View style={styles.actionMetaRow}>
                    <Text style={styles.metaText} numberOfLines={1}>
                      {m.category ? `${m.category} • ` : ''}{loc}
                    </Text>
                    <Text style={styles.metaStrong}>{s.toLocaleString('vi-VN')} {m.unit || ''}</Text>
                  </View>
                  {holders.length > 0 ? (
                    <Text style={styles.subText}>Người giữ: {holders.join(', ')}</Text>
                  ) : null}
                </TouchableOpacity>
              );
            })}

            {attentionRows.length > attentionLimit && (
              <TouchableOpacity
                style={styles.showMoreBtn}
                onPress={() => setAttentionLimit((n) => n + 15)}
              >
                <Text style={styles.showMoreText}>
                  Xem thêm ({attentionRows.length - attentionLimit} còn lại)
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      )}

      {/* Warehouse Scope Picker */}
      <PickerModal
        visible={scopePickerOpen}
        title="Chọn kho / dự án"
        options={scopeOptions}
        selectedValue={selectedScope}
        onSelect={(v) => {
          setSelectedScope(v);
          setScopePickerOpen(false);
        }}
        onClose={() => setScopePickerOpen(false)}
      />

      {/* Category Picker */}
      <PickerModal
        visible={categoryPickerOpen}
        title="Chọn danh mục"
        options={categoryOptions}
        selectedValue={selectedCategory}
        onSelect={(v) => {
          setSelectedCategory(v);
          setCategoryPickerOpen(false);
        }}
        onClose={() => setCategoryPickerOpen(false)}
      />

      {/* Material Detail Modal */}
      <Modal
        visible={!!selectedMaterial}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedMaterial(null)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setSelectedMaterial(null)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.modalSheet}>
            {selectedMaterial && (
              <>
                <View style={styles.rowBetween}>
                  <Text style={styles.codeText}>{selectedMaterial.code || 'VẬT TƯ'}</Text>
                  <TouchableOpacity onPress={() => setSelectedMaterial(null)}>
                    <Text style={styles.modalClose}>✕</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.modalTitle}>{selectedMaterial.name}</Text>
                <DetailRow label="Danh mục" value={selectedMaterial.category || 'Chưa phân loại'} />
                <DetailRow
                  label="Kho / Dự án"
                  value={
                    isMainWarehouseCode(selectedMaterial.projectCode)
                      ? 'Kho tổng'
                      : projectNameMap.get(String(selectedMaterial.projectCode)) ||
                        selectedMaterial.projectName ||
                        selectedMaterial.projectCode ||
                        '-'
                  }
                />
                <DetailRow label="Đơn vị tính" value={selectedMaterial.unit || '-'} />
                <DetailRow label="Quy cách" value={selectedMaterial.specs || '-'} />
                <DetailRow label="Tồn ban đầu" value={`${selectedMaterial.initialStock || 0}`} />
                <DetailRow label="Tổng nhập" value={`+${selectedMaterial.totalImport || 0}`} />
                <DetailRow label="Tổng xuất" value={`-${selectedMaterial.totalExport || 0}`} />
                <DetailRow label="Tồn thực tế" value={`${getStock(selectedMaterial)} ${selectedMaterial.unit || ''}`} />
                <DetailRow
                  label="Ngưỡng tối thiểu"
                  value={getMinStock(selectedMaterial) !== null ? String(getMinStock(selectedMaterial)) : 'Chưa cấu hình'}
                />
              </>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

const DetailRow = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.detailRow}>
    <Text style={styles.detailLabel}>{label}</Text>
    <Text style={styles.detailValue}>{value}</Text>
  </View>
);

const PickerModal = ({
  visible,
  title,
  options,
  selectedValue,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  options: PickerOption[];
  selectedValue: string;
  onSelect: (value: string) => void;
  onClose: () => void;
}) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={onClose}>
      <TouchableOpacity activeOpacity={1} style={styles.pickerSheet}>
        <View style={styles.rowBetween}>
          <Text style={styles.modalTitle}>{title}</Text>
          <TouchableOpacity onPress={onClose}>
            <Text style={styles.modalClose}>✕</Text>
          </TouchableOpacity>
        </View>
        <ScrollView style={{ maxHeight: 360 }}>
          {options.map((opt) => (
            <TouchableOpacity
              key={opt.value}
              style={[styles.pickerOption, opt.value === selectedValue && styles.pickerOptionActive]}
              onPress={() => onSelect(opt.value)}
            >
              <Text
                style={[
                  styles.pickerOptionText,
                  opt.value === selectedValue && styles.pickerOptionTextActive,
                ]}
              >
                {opt.label}
              </Text>
              {opt.value === selectedValue && <Text style={{ color: NAVY, fontWeight: '700' }}>✓</Text>}
            </TouchableOpacity>
          ))}
        </ScrollView>
      </TouchableOpacity>
    </TouchableOpacity>
  </Modal>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  header: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  breadcrumbRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  titleAccentBar: { width: 3, height: 18, backgroundColor: NAVY, borderRadius: 2, marginRight: 8 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: NAVY, letterSpacing: 0.3 },
  headerSub: { fontSize: 14, color: '#64748b', marginLeft: 6 },
  tabSwitch: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    padding: 3,
  },
  tabBtn: { flex: 1, paddingVertical: 7, alignItems: 'center', borderRadius: 6 },
  tabBtnActive: { backgroundColor: '#ffffff', elevation: 1 },
  tabBtnText: { fontSize: 13, fontWeight: '600', color: '#64748b' },
  tabBtnTextActive: { color: NAVY },

  scroll: { flex: 1 },
  scrollContent: { padding: 12, paddingBottom: 88, gap: 10 },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  filterDropdownRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  dropdownBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dropdownText: { flex: 1, fontSize: 12, color: '#1e293b', fontWeight: '500' },
  dropdownArrow: { fontSize: 12, color: '#64748b', marginLeft: 4 },
  presetRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
  },
  presetChipActive: { backgroundColor: NAVY },
  presetChipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  presetChipTextActive: { color: '#ffffff' },
  searchInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0f172a',
  },

  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiCard: {
    width: '48.6%',
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  kpiLabel: { fontSize: 11, color: '#64748b', marginBottom: 4 },
  kpiValue: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  kpiValueSmall: { fontSize: 14, fontWeight: '700', color: NAVY },
  kpiMuted: { fontSize: 13, fontWeight: '600', color: '#94a3b8' },

  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: NAVY },
  sectionHint: { fontSize: 11, color: '#94a3b8', marginTop: 2 },

  actionItem: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingVertical: 10,
  },
  attentionItem: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingVertical: 10,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  codeText: { fontSize: 12, fontWeight: '800', color: NAVY, flexShrink: 1 },
  tagText: {
    fontSize: 11,
    color: '#475569',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  badgeText: { fontSize: 10, fontWeight: '700' },
  itemName: { fontSize: 13, fontWeight: '600', color: '#0f172a', marginTop: 4 },
  actionMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    gap: 8,
  },
  metaText: { fontSize: 12, color: '#64748b', flex: 1 },
  metaStrong: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  reasonText: { fontSize: 11, color: '#64748b', marginTop: 2 },
  subText: { fontSize: 11, color: '#64748b', marginTop: 3 },

  showMoreBtn: {
    marginTop: 6,
    paddingVertical: 8,
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  showMoreText: { fontSize: 12, fontWeight: '700', color: NAVY },

  legendRow: { flexDirection: 'row', gap: 14, marginTop: 8, marginBottom: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 10, height: 10, borderRadius: 2 },
  legendLabel: { fontSize: 11, color: '#475569', fontWeight: '600' },
  barChartWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 138,
    paddingTop: 10,
    paddingHorizontal: 4,
    gap: 12,
  },
  barGroup: { alignItems: 'center', minWidth: 34 },
  barPair: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 110 },
  bar: { width: 11, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  barLabel: { fontSize: 10, color: '#64748b', marginTop: 4 },

  progressItem: { marginTop: 10 },
  progressLabel: { fontSize: 12, fontWeight: '600', color: '#1e293b', flex: 1 },
  progressValue: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  progressTrack: {
    height: 8,
    backgroundColor: '#e2e8f0',
    borderRadius: 4,
    marginTop: 4,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 4 },

  miniToggle: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 6,
    padding: 2,
  },
  miniToggleBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4 },
  miniToggleActive: { backgroundColor: NAVY },
  miniToggleText: { fontSize: 10, fontWeight: '600', color: '#64748b' },
  miniToggleTextActive: { color: '#ffffff' },

  sortRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap' },
  sortPrefix: { fontSize: 11, color: '#64748b' },
  sortChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
  },
  sortChipActive: { backgroundColor: '#e0e7ff', borderWidth: 1, borderColor: NAVY },
  sortChipText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  sortChipTextActive: { color: NAVY },

  stockSearchWrap: { padding: 12, backgroundColor: '#ffffff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  stockListContent: { padding: 12, paddingBottom: 88 },
  stockListCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  stockMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  stockMetaCol: { alignItems: 'center' },
  stockMetaLabel: { fontSize: 11, color: '#94a3b8', marginBottom: 2 },
  stockMetaVal: { fontSize: 13, color: '#0f172a' },

  emptyText: { textAlign: 'center', paddingVertical: 20, color: '#94a3b8', fontSize: 12 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalSheet: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
  },
  pickerSheet: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginTop: 4, marginBottom: 10 },
  modalClose: { fontSize: 18, color: '#64748b', paddingHorizontal: 4 },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    gap: 12,
  },
  detailLabel: { fontSize: 13, color: '#64748b' },
  detailValue: { fontSize: 13, fontWeight: '600', color: '#0f172a', textAlign: 'right', flexShrink: 1 },
  pickerOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  pickerOptionActive: { backgroundColor: '#eff6ff' },
  pickerOptionText: { fontSize: 14, color: '#334155', flex: 1 },
  pickerOptionTextActive: { color: NAVY, fontWeight: '700' },
});
