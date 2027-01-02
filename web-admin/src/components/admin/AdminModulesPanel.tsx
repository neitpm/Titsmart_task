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
    <div className="space-y-2.5">
      {/* Header action bar */}
      <div className="bg-white border border-[#D4D4D8] rounded-md p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div>
          <h2 className="text-sm font-extrabold text-[#18181B] uppercase tracking-tight flex items-center gap-2">
            <span className="material-symbols-outlined text-[#932616] text-[18px]">view_module</span>
            <span>Bật / Tắt Module &amp; Tab con ({enabledModuleCount}/{SYSTEM_MODULE_TREE.length} đang bật)</span>
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => handleToggleAll(true)}
            className="h-8 px-3 border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#18181B] cursor-pointer"
          >
            Bật tất cả
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-8 px-3.5 bg-[#932616] hover:bg-[#781D10] text-white rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]">save</span>
            <span>{saving ? 'Đang lưu...' : 'Lưu cấu hình Module'}</span>
          </button>
        </div>
      </div>

      {/* Module list */}
      <div className="bg-white border border-[#D4D4D8] rounded-md overflow-hidden divide-y divide-[#E4E4E7]">
        {SYSTEM_MODULE_TREE.map((mod) => {
          const licensed = isLicensedModule(mod.key, mod.core);
          const isEnabled = licensed && draftConfig[mod.key] !== false;
          const hasSubs = Boolean(mod.subTabs && mod.subTabs.length > 0);
          const isExpanded = Boolean(expandedKeys[mod.key]);
          const enabledSubCount = hasSubs
            ? mod.subTabs!.filter((s) => isEnabled && draftConfig[`${mod.key}.${s.key}`] !== false).length
            : 0;

          return (
            <div key={mod.key} className={licensed ? 'bg-white' : 'bg-[#F9FAFB] opacity-75'}>
              <div className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F9FAFB]">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span className={`material-symbols-outlined text-[18px] mt-0.5 shrink-0 ${isEnabled ? 'text-[#932616]' : 'text-[#52525B]'}`}>
                    {mod.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-xs font-bold ${isEnabled ? 'text-[#18181B]' : 'text-[#52525B] line-through'}`}>
                        {mod.label}
                      </span>
                      {mod.core && (
                        <span className="text-[11px] font-semibold text-[#52525B]">
                          · Cốt lõi
                        </span>
                      )}
                      {!licensed && (
                        <span className="text-[11px] font-bold text-[#B45309]">
                          · Chưa đăng ký gói
                        </span>
                      )}
                      {hasSubs && (
                        <span className="text-[11px] font-sans tabular-nums text-[#52525B]">
                          ({enabledSubCount}/{mod.subTabs!.length} tab con)
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#52525B] mt-0.5">{mod.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {hasSubs && (
                    <button
                      type="button"
                      onClick={() => setExpandedKeys((prev) => ({ ...prev, [mod.key]: !prev[mod.key] }))}
                      className="h-9 sm:h-7 px-2.5 sm:px-2 border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] text-[11px] font-semibold text-[#18181B] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{isExpanded ? 'Thu gọn' : 'Tab con'}</span>
                      <span className="material-symbols-outlined text-[14px]">
                        {isExpanded ? 'expand_less' : 'expand_more'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="switch"
                    aria-checked={isEnabled}
                    disabled={mod.core || !licensed}
                    onClick={() => toggleModule(mod.key, mod.core)}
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
                          ? 'bg-[#D4D4D8]'
                          : isEnabled
                          ? 'bg-[#932616]'
                          : 'bg-[#D4D4D8]'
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
                <div className="bg-[#F9FAFB] border-t border-[#E4E4E7] px-3 sm:px-4 sm:pl-11 py-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {mod.subTabs!.map((sub) => {
                    const subOn = draftConfig[`${mod.key}.${sub.key}`] !== false;
                    return (
                      <label
                        key={sub.key}
                        className={`min-h-[42px] sm:min-h-0 flex items-center justify-between gap-2 px-2.5 py-1.5 border rounded-md bg-white text-xs cursor-pointer ${
                          !isEnabled ? 'opacity-50 pointer-events-none' : 'border-[#D4D4D8] hover:border-[#932616]/50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#18181B] truncate">{sub.label}</div>
                          <div className="text-[11px] font-mono text-[#52525B]">{sub.key}</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={subOn}
                          disabled={!isEnabled}
                          onChange={() => toggleSubTab(mod.key, sub.key)}
                          className="w-3.5 h-3.5 accent-[#932616] cursor-pointer shrink-0"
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
