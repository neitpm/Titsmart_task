import { useEffect, useState } from 'react';

export type OverviewView = 'default' | 'bars' | 'columns' | 'line';

export interface OverviewBlockDef {
  key: string;
  label: string;
  defaultLabel: string;
  options: { value: OverviewView; label: string }[];
}

const GENERIC = (defaultLabel: string): OverviewBlockDef['options'] => [
  { value: 'default', label: defaultLabel },
  { value: 'bars', label: 'Thanh tỷ lệ ngang' },
  { value: 'columns', label: 'Biểu đồ cột' },
];

export const OVERVIEW_BLOCKS: OverviewBlockDef[] = [
  { key: 'status', label: '1. Cơ cấu trạng thái công việc', defaultLabel: 'Thanh xếp chồng + bảng', options: GENERIC('Thanh xếp chồng + bảng') },
  { key: 'sections', label: '2. Tiến độ theo phân mục', defaultLabel: 'Bảng + thanh 6px', options: GENERIC('Bảng + thanh 6px') },
  { key: 'finance', label: '3. Doanh thu - Chi phí - Lãi gộp', defaultLabel: 'Bảng + thanh so với HĐ', options: GENERIC('Bảng + thanh so với HĐ') },
  {
    key: 'trend', label: '4. Xu hướng chi phí 6 tháng', defaultLabel: 'Biểu đồ cột',
    options: [
      { value: 'default', label: 'Biểu đồ cột' },
      { value: 'line', label: 'Biểu đồ đường' },
      { value: 'bars', label: 'Thanh tỷ lệ ngang' },
    ],
  },
  { key: 'docs', label: '5. Hồ sơ A-B', defaultLabel: 'Thanh tỷ lệ + bảng hồ sơ chưa duyệt', options: GENERIC('Thanh tỷ lệ + bảng hồ sơ chưa duyệt') },
  { key: 'staff', label: '6. Tải công việc theo kỹ sư', defaultLabel: 'Bảng', options: GENERIC('Bảng') },
  { key: 'procurement', label: '7. Đặt hàng & mua sắm', defaultLabel: 'Thanh tỷ lệ + bảng', options: GENERIC('Thanh tỷ lệ + bảng') },
  { key: 'inventory', label: '8. Kho vật tư', defaultLabel: 'Bảng theo nhóm', options: GENERIC('Bảng theo nhóm') },
  { key: 'issues', label: '9. Sự cố hiện trường', defaultLabel: 'Thanh tỷ lệ + bảng', options: GENERIC('Thanh tỷ lệ + bảng') },
  { key: 'overdue', label: '10. Công việc trễ hạn nhiều nhất', defaultLabel: 'Bảng', options: [
    { value: 'default', label: 'Bảng' },
    { value: 'bars', label: 'Thanh số ngày trễ' },
    { value: 'columns', label: 'Biểu đồ cột' },
  ] },
];

const STORAGE_KEY = 'titsmart_overview_views';
const EVENT_NAME = 'titsmart-overview-views-changed';

export type OverviewViews = Record<string, OverviewView>;

export const loadOverviewViews = (): OverviewViews => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    const parsed = raw ? JSON.parse(raw) : {};
    const out: OverviewViews = {};
    OVERVIEW_BLOCKS.forEach(b => {
      const v = parsed?.[b.key];
      out[b.key] = b.options.some(o => o.value === v) ? v : 'default';
    });
    return out;
  } catch {
    const out: OverviewViews = {};
    OVERVIEW_BLOCKS.forEach(b => { out[b.key] = 'default'; });
    return out;
  }
};

export const saveOverviewViews = (next: OverviewViews) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT_NAME));
};

export const useOverviewViews = (): OverviewViews => {
  const [views, setViews] = useState<OverviewViews>(loadOverviewViews);
  useEffect(() => {
    const sync = () => setViews(loadOverviewViews());
    window.addEventListener(EVENT_NAME, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT_NAME, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return views;
};
