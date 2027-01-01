import React, { useState } from 'react';
import { CustomSelect } from '../common/CustomSelect';
import { FlatSettingRow, SettingsGroupTitle } from './AppSettingsShared';
import { OVERVIEW_BLOCKS, OverviewView, loadOverviewViews, saveOverviewViews } from '../../utils/overviewViewPrefs';

export const OverviewViewSettings: React.FC<{ triggerToast?: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void }> = ({ triggerToast }) => {
  const [views, setViews] = useState(loadOverviewViews);

  const update = (key: string, value: OverviewView) => {
    const next = { ...views, [key]: value };
    setViews(next);
    saveOverviewViews(next);
    triggerToast?.('Đã lưu kiểu hiển thị Tổng quan dự án', 'success');
  };

  const reset = () => {
    const next = { ...views };
    OVERVIEW_BLOCKS.forEach(b => { next[b.key] = 'default'; });
    setViews(next);
    saveOverviewViews(next);
    triggerToast?.('Đã khôi phục kiểu mặc định', 'info');
  };

  return (
    <>
      <SettingsGroupTitle title="Giao diện Tổng quan dự án" />
      <div className="divide-y divide-slate-100 border-b border-slate-200">
        {OVERVIEW_BLOCKS.map(b => (
          <FlatSettingRow
            key={b.key}
            icon="dashboard"
            title={b.label}
            description={`Mặc định: ${b.defaultLabel}. Lưu trên thiết bị này.`}
            control={
              <CustomSelect
                value={views[b.key]}
                onChange={(e) => update(b.key, e.target.value as OverviewView)}
                className="h-8 w-56 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                {b.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </CustomSelect>
            }
          />
        ))}
        <div className="px-3 py-2">
          <button type="button" onClick={reset} className="px-2.5 py-1 text-xs font-bold border border-slate-300 rounded-sm text-slate-700 hover:bg-slate-50 cursor-pointer">
            Khôi phục mặc định
          </button>
        </div>
      </div>
    </>
  );
};
