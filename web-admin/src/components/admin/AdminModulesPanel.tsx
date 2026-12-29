import React, { useEffect, useState } from 'react';
import {
  SYSTEM_MODULE_TREE,
  getDefaultNavigationConfig,
} from '../../utils/permissionCatalog';
import { useUIStore } from '../../services/uiStore';
import { useAuthStore } from '../../services/authStore';

interface AdminModulesPanelProps {
  onToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const AdminModulesPanel: React.FC<AdminModulesPanelProps> = ({ onToast }) => {
  const user = useAuthStore((s) => s.user);
  const storeNavConfig = useUIStore((s) => s.navigationConfig);
  const saveNavigationConfigToCloud = useUIStore((s) => s.saveNavigationConfigToCloud);
  const platformEntitlements = useUIStore((s) => s.platformEntitlements);
  const platformEntitlementMap = useUIStore((s) => s.platformEntitlementMap);
  const fetchPlatformEntitlementsFromCloud = useUIStore((s) => s.fetchPlatformEntitlementsFromCloud);

  const isLicensedModule = (modKey: string, isCore?: boolean) => {
    if (isCore) return true;
    if (!platformEntitlements) return true;
    return platformEntitlementMap[modKey] !== false;
  };

  useEffect(() => {
    void fetchPlatformEntitlementsFromCloud(user?.companyId, user?.email);
  }, [fetchPlatformEntitlementsFromCloud, user?.companyId, user?.email]);

  const [draftConfig, setDraftConfig] = useState<Record<string, boolean>>(() => ({
    ...getDefaultNavigationConfig(),
    ...(storeNavConfig || {}),
  }));
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({
    projects: true,
    finance: true,
    materials: true,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftConfig({
      ...getDefaultNavigationConfig(),
      ...(storeNavConfig || {}),
    });
  }, [storeNavConfig]);

  const toggleModule = (key: string, isCore?: boolean) => {
    if (isCore || !isLicensedModule(key, isCore)) return;
    setDraftConfig((prev) => ({
      ...prev,
      [key]: prev[key] === false,
    }));
  };

  const toggleSubTab = (moduleKey: string, subKey: string) => {
    if (!isLicensedModule(moduleKey)) return;
    const composite = `${moduleKey}.${subKey}`;
    setDraftConfig((prev) => ({
      ...prev,
      [composite]: prev[composite] === false,
    }));
  };

  const handleToggleAll = (enabled: boolean) => {
    const next: Record<string, boolean> = {};
    SYSTEM_MODULE_TREE.forEach((mod) => {
      const licensed = isLicensedModule(mod.key, mod.core);
      const val = mod.core ? true : licensed ? enabled : false;
      next[mod.key] = val;
      mod.subTabs?.forEach((sub) => {
        next[`${mod.key}.${sub.key}`] = val;
      });
    });
    setDraftConfig(next);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const sanitized: Record<string, boolean> = { ...draftConfig };
      SYSTEM_MODULE_TREE.forEach((mod) => {
        if (!isLicensedModule(mod.key, mod.core)) {
          sanitized[mod.key] = false;
          mod.subTabs?.forEach((sub) => {
            sanitized[`${mod.key}.${sub.key}`] = false;
          });
        }
      });
      await saveNavigationConfigToCloud(sanitized, user?.name || user?.username || 'Admin');
      onToast('Đã lưu cấu hình Bật/Tắt Module & Tab con cho toàn doanh nghiệp.', 'success');
    } catch (err: any) {
      onToast(err?.message || 'Lỗi khi lưu cấu hình module!', 'error');
    } finally {
      setSaving(false);
    }
  };

  const enabledModuleCount = SYSTEM_MODULE_TREE.filter(
    (m) => isLicensedModule(m.key, m.core) && draftConfig[m.key] !== false
  ).length;

  return (
    <div className="space-y-4">
      {/* Header action bar */}
      <div className="bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-tight flex items-center gap-2">
            <span className="material-symbols-outlined text-[#002060] text-[18px]">view_module</span>
            <span>Bật / Tắt Module &amp; Tab con ({enabledModuleCount}/{SYSTEM_MODULE_TREE.length} đang bật)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Khi tắt một module hoặc tab con, tài khoản Người dùng cuối sẽ tự động ẩn menu/tab tương ứng và chặn truy cập trực tiếp.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => handleToggleAll(true)}
            className="h-10 sm:h-8 px-3 border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Bật tất cả
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-10 sm:h-8 px-3.5 bg-[#002060] hover:bg-[#00184a] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[15px]">save</span>
            <span>{saving ? 'Đang lưu...' : 'Lưu cấu hình Module'}</span>
          </button>
        </div>
      </div>

      {/* Module list */}
      <div className="bg-white border border-slate-200 divide-y divide-slate-200">
        {SYSTEM_MODULE_TREE.map((mod) => {
          const licensed = isLicensedModule(mod.key, mod.core);
          const isEnabled = licensed && draftConfig[mod.key] !== false;
          const hasSubs = Boolean(mod.subTabs && mod.subTabs.length > 0);
          const isExpanded = Boolean(expandedKeys[mod.key]);
          const enabledSubCount = hasSubs
            ? mod.subTabs!.filter((s) => isEnabled && draftConfig[`${mod.key}.${s.key}`] !== false).length
            : 0;

          return (
            <div key={mod.key} className={licensed ? 'bg-white' : 'bg-slate-50/70 opacity-75'}>
              <div className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span className={`material-symbols-outlined text-[20px] mt-0.5 shrink-0 ${isEnabled ? 'text-[#002060]' : 'text-slate-400'}`}>
                    {mod.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-xs font-bold ${isEnabled ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                        {mod.label}
                      </span>
                      {mod.core && (
                        <span className="px-1.5 py-0.2 border border-slate-200 bg-slate-50 text-[10px] font-semibold text-slate-600">
                          Cốt lõi
                        </span>
                      )}
                      {!licensed && (
                        <span className="px-1.5 py-0.2 border border-amber-200 bg-amber-50 text-[10px] font-bold text-amber-800">
                          Chưa đăng ký gói
                        </span>
                      )}
                      {hasSubs && (
                        <span className="text-[11px] font-mono text-slate-500">
                          ({enabledSubCount}/{mod.subTabs!.length} tab con)
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] text-slate-500 mt-0.5">{mod.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {hasSubs && (
                    <button
                      type="button"
                      onClick={() => setExpandedKeys((prev) => ({ ...prev, [mod.key]: !prev[mod.key] }))}
                      className="h-10 sm:h-7 px-2.5 sm:px-2 border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{isExpanded ? 'Thu gọn' : 'Tab con'}</span>
                      <span className="material-symbols-outlined text-[14px]">
                        {isExpanded ? 'expand_less' : 'expand_more'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={mod.core || !licensed}
                    onClick={() => toggleModule(mod.key, mod.core)}
                    aria-pressed={isEnabled}
                    className={`min-h-[40px] sm:min-h-0 px-1 flex items-center justify-center shrink-0 ${
                      mod.core || !licensed ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                    }`}
                    title={
                      !licensed
                        ? 'Module chưa được cấp trong gói thuê bao của công ty'
                        : mod.core
                        ? 'Module cốt lõi luôn bật'
                        : isEnabled
                        ? 'Đang bật — nhấn để tắt'
                        : 'Đang tắt — nhấn để bật'
                    }
                  >
                    <span
                      className={`block w-10 h-5 rounded-full transition-colors relative p-0.5 ${
                        mod.core
                          ? 'bg-slate-300'
                          : isEnabled
                          ? 'bg-emerald-600'
                          : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                          isEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              </div>

              {hasSubs && isExpanded && (
                <div className="bg-slate-50/70 border-t border-slate-200 px-3 sm:px-4 sm:pl-11 py-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {mod.subTabs!.map((sub) => {
                    const subOn = draftConfig[`${mod.key}.${sub.key}`] !== false;
                    return (
                      <label
                        key={sub.key}
                        className={`min-h-[42px] sm:min-h-0 flex items-center justify-between gap-2 px-2.5 py-1.5 border bg-white text-xs cursor-pointer ${
                          !isEnabled ? 'opacity-50 pointer-events-none' : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 truncate">{sub.label}</div>
                          <div className="text-[10px] font-mono text-slate-400">{sub.key}</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={subOn}
                          disabled={!isEnabled}
                          onChange={() => toggleSubTab(mod.key, sub.key)}
                          className="w-3.5 h-3.5 accent-[#002060] cursor-pointer shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
