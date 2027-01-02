import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { hasValidAuthSession } from '../lib/supabase';
import { api } from './apiSupabase';
import { getDefaultNavigationConfig, isModuleEnabledFromConfig } from '../utils/permissionCatalog';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_PROJECT_TYPES,
  fetchCompanyAppSettingsFromCloud,
  saveCompanyAppSettingsToCloud,
} from './appSettingsService';
import {
  evaluateCompanyBlockStatus,
  fetchPlatformEntitlements,
  PlatformCompanyEntitlements,
} from './platformEntitlements';

export const MAX_COMPANY_NAME_LEN = 25;
export const MAX_COMPANY_SLOGAN_LEN = 28;

export type AppThemeMode = 'classic' | 'ops_erp';

export const normalizeThemeMode = (raw: unknown): AppThemeMode =>
  raw === 'ops_erp' ? 'ops_erp' : 'classic';

interface UIStoreState {
  appViewMode: 'grid' | 'compact_grid' | 'table' | 'table_detailed' | 'kanban';
  appThemeMode: AppThemeMode;
  setAppThemeMode: (val: AppThemeMode | 'modern') => void;
  dashboardLayoutMode: 'classic' | 'operational';
  setDashboardLayoutMode: (val: 'classic' | 'operational') => void;
  costOverviewLayoutMode: 'classic' | 'modern';
  setCostOverviewLayoutMode: (val: 'classic' | 'modern') => void;
  personalOverviewLayoutMode: 'classic' | 'modern';
  setPersonalOverviewLayoutMode: (val: 'classic' | 'modern') => void;
  modalLayoutMode: 'classic' | 'enterprise';
  setModalLayoutMode: (val: 'classic' | 'enterprise') => void;
  sidebarHoverToExpand: boolean;
  sidebarShowToggleButton: boolean;
  isSidebarExpanded: boolean;
  isSidebarHovered: boolean;
  showNotificationBell: boolean;
  autoShowNotificationPopup: boolean;
  showChatWidget: boolean;
  availableUpdateVersion: string | null;
  isUpdatingApp: boolean;
  companyName: string;
  companySlogan: string;
  companyLogo: string | null;
  companyHotline?: string;
  companyAddress?: string;
  companyEmail?: string;
  allowDirectFundApproval: boolean;
  allowDualCheckerReviewerRole: boolean;
  defaultAccountantId?: string;
  defaultAccountantName?: string;
  isApplyingBranding: boolean;
  navigationConfig: Record<string, boolean>;
  setNavigationConfig: (cfg: Record<string, boolean>) => void;
  fetchNavigationConfigFromCloud: () => Promise<Record<string, boolean>>;
  saveNavigationConfigToCloud: (cfg: Record<string, boolean>, updatedBy?: string) => Promise<Record<string, boolean>>;
  platformEntitlements: PlatformCompanyEntitlements | null;
  platformEntitlementMap: Record<string, boolean>;
  isCompanyBlocked: boolean;
  companyBlockReason: 'locked' | 'expired' | null;
  companyBlockInfo: {
    companyName?: string;
    companyCode?: string;
    expiryDate?: string | null;
  } | null;
  fetchPlatformEntitlementsFromCloud: (companyId?: string, email?: string) => Promise<PlatformCompanyEntitlements | null>;
  clearPlatformEntitlements: () => void;
  resetTenantUIState: () => void;
  tablePaginationMode: 'infinite' | 'pagination';
  tablePageSize: number;
  enableTableColumnResize: boolean;
  tableColumnWidths: Record<string, Record<string, number>>;
  showTableHorizontalScrollbar: boolean;
  setEnableTableColumnResize: (val: boolean) => void;
  setTableColumnWidths: (tableId: string, widths: Record<string, number>) => void;
  resetTableColumnWidths: (tableId?: string) => void;
  setShowTableHorizontalScrollbar: (val: boolean) => void;
  setAppViewMode: (val: UIStoreState['appViewMode']) => void;
  setTablePaginationMode: (val: 'infinite' | 'pagination') => void;
  setTablePageSize: (val: number) => void;
  setSidebarHoverToExpand: (val: boolean) => void;
  setSidebarShowToggleButton: (val: boolean) => void;
  isMobileDrawerOpen: boolean;
  setIsMobileDrawerOpen: (val: boolean) => void;
  setIsSidebarExpanded: (val: boolean | ((prev: boolean) => boolean)) => void;
  setIsSidebarHovered: (val: boolean) => void;
  toggleSidebarExpanded: () => void;
  setShowNotificationBell: (val: boolean) => void;
  setAutoShowNotificationPopup: (val: boolean) => void;
  setShowChatWidget: (val: boolean) => void;
  setAllowDirectFundApproval: (val: boolean) => void;
  setAllowDualCheckerReviewerRole: (val: boolean) => void;
  setDefaultAccountant: (id?: string, name?: string) => void;
  setAvailableUpdateVersion: (val: string | null) => void;
  setIsUpdatingApp: (val: boolean) => void;
  setCompanyName: (val: string) => void;
  setCompanySlogan: (val: string) => void;
  setCompanyLogo: (val: string | null) => void;
  setCompanyHotline: (val: string) => void;
  setCompanyAddress: (val: string) => void;
  setCompanyEmail: (val: string) => void;
  setIsApplyingBranding: (val: boolean) => void;
  resetBranding: () => void;
  fetchBrandingFromCloud: () => Promise<void>;
  saveBrandingToCloud: (branding: { companyName: string; companySlogan: string; companyLogo: string | null; hotline?: string; address?: string; adminEmail?: string; updatedBy?: string }) => Promise<void>;
}

export const useUIStore = create<UIStoreState>()(
  persist(
    (set, get) => ({
      sidebarHoverToExpand: false,
      appThemeMode: 'classic',
      setAppThemeMode: (val: AppThemeMode | 'modern') => {
        const normalized = normalizeThemeMode(val);
        if (typeof document !== 'undefined') {
          document.documentElement.setAttribute('data-ui-theme', normalized);
        }
        set({
          appThemeMode: normalized,
          dashboardLayoutMode: 'operational',
          costOverviewLayoutMode: 'modern',
          personalOverviewLayoutMode: 'modern',
          modalLayoutMode: 'enterprise',
        });
      },
      dashboardLayoutMode: 'operational',
      setDashboardLayoutMode: (val: 'classic' | 'operational') => set({ dashboardLayoutMode: val }),
      costOverviewLayoutMode: 'modern',
      setCostOverviewLayoutMode: (val: 'classic' | 'modern') => set({ costOverviewLayoutMode: val }),
      personalOverviewLayoutMode: 'modern',
      setPersonalOverviewLayoutMode: (val: 'classic' | 'modern') => set({ personalOverviewLayoutMode: val }),
      modalLayoutMode: 'enterprise',
      setModalLayoutMode: (val: 'classic' | 'enterprise') => set({ modalLayoutMode: val }),
      sidebarShowToggleButton: true,
      isSidebarExpanded: false,
      isSidebarHovered: false,
      isMobileDrawerOpen: false,
      setIsMobileDrawerOpen: (val: boolean) => set({ isMobileDrawerOpen: val }),
      showNotificationBell: true,
      autoShowNotificationPopup: true,
      showChatWidget: true,
      availableUpdateVersion: null,
      isUpdatingApp: false,
      companyName: 'TITSMART',
      companySlogan: 'Project Manager',
      companyLogo: null,
      companyHotline: '',
      companyAddress: '',
      companyEmail: '',
      allowDirectFundApproval: false,
      allowDualCheckerReviewerRole: false,
      defaultAccountantId: '',
      defaultAccountantName: '',
      isApplyingBranding: false,
      navigationConfig: getDefaultNavigationConfig(),
      platformEntitlements: null,
      platformEntitlementMap: {},
      isCompanyBlocked: false,
      companyBlockReason: null,
      companyBlockInfo: null,
      setNavigationConfig: (cfg) => set({ navigationConfig: { ...getDefaultNavigationConfig(), ...cfg } }),
      clearPlatformEntitlements: () =>
        set({
          platformEntitlements: null,
          platformEntitlementMap: {},
          isCompanyBlocked: false,
          companyBlockReason: null,
          companyBlockInfo: null,
        }),
      resetBranding: () => {
        try {
          for (let i = sessionStorage.length - 1; i >= 0; i--) {
            const k = sessionStorage.key(i);
            if (k && k.startsWith('titsmart_branding_cache_')) {
              sessionStorage.removeItem(k);
            }
          }
        } catch {}
        set({
          companyName: 'Hệ thống Quản lý Công việc',
          companySlogan: '',
          companyLogo: null,
          companyHotline: '',
          companyAddress: '',
          companyEmail: '',
        });
      },
      resetTenantUIState: () =>
        set({
          companyName: 'Hệ thống Quản lý Công việc',
          companySlogan: '',
          companyLogo: null,
          companyHotline: '',
          companyAddress: '',
          companyEmail: '',
          navigationConfig: getDefaultNavigationConfig(),
          platformEntitlements: null,
          platformEntitlementMap: {},
          isCompanyBlocked: false,
          companyBlockReason: null,
          companyBlockInfo: null,
        }),
      fetchPlatformEntitlementsFromCloud: async (companyId, email) => {
        try {
          if (!(await hasValidAuthSession())) {
            return get().platformEntitlements;
          }
          const entitlements = await fetchPlatformEntitlements({ companyId, email });
          if (!entitlements) {
            set({
              platformEntitlements: null,
              platformEntitlementMap: {},
              isCompanyBlocked: false,
              companyBlockReason: null,
              companyBlockInfo: null,
            });
            return null;
          }
          const map: Record<string, boolean> = {};
          entitlements.modules.forEach((m) => {
            map[m.code] = Boolean(m.isCore || m.isEnabled);
          });
          const block = evaluateCompanyBlockStatus(entitlements);
          set((state) => ({
            platformEntitlements: entitlements,
            platformEntitlementMap: map,
            isCompanyBlocked: block.blocked,
            companyBlockReason: block.reason,
            companyBlockInfo: {
              companyName: block.companyName,
              companyCode: block.companyCode,
              expiryDate: block.expiryDate,
            },
            companyName:
              state.companyName === 'TITSMART' && entitlements.company.name
                ? entitlements.company.name
                : state.companyName,
            companySlogan:
              state.companySlogan === 'Project Manager' && entitlements.company.slogan
                ? entitlements.company.slogan
                : state.companySlogan,
          }));
          return entitlements;
        } catch (err) {
          console.warn('[UIStore] fetchPlatformEntitlementsFromCloud fallback:', err);
          return get().platformEntitlements;
        }
      },
      fetchNavigationConfigFromCloud: async () => {
        try {
          if (!(await hasValidAuthSession())) {
            return get().navigationConfig;
          }
          const companyCfg = await fetchCompanyAppSettingsFromCloud();
          const merged = {
            ...getDefaultNavigationConfig(),
            ...(companyCfg?.navigationConfig || {}),
          };
          set({ navigationConfig: merged });
          return merged;
        } catch (err) {
          console.warn('[UIStore] fetchNavigationConfigFromCloud fallback:', err);
          return get().navigationConfig;
        }
      },
      saveNavigationConfigToCloud: async (cfg, updatedBy) => {
        const merged = { ...getDefaultNavigationConfig(), ...cfg };
        set({ navigationConfig: merged });
        const cur = (await fetchCompanyAppSettingsFromCloud()) || {};
        await saveCompanyAppSettingsToCloud(
          {
            allowDirectFundApproval: Boolean(cur.allowDirectFundApproval),
            allowDualCheckerReviewerRole: Boolean(cur.allowDualCheckerReviewerRole),
            blockSelfApproval: cur.blockSelfApproval !== false,
            defaultCheckerId: cur.defaultCheckerId || '',
            defaultCheckerName: cur.defaultCheckerName || '',
            defaultApproverId: cur.defaultApproverId || '',
            defaultApproverName: cur.defaultApproverName || '',
            defaultAccountantId: cur.defaultAccountantId || '',
            defaultAccountantName: cur.defaultAccountantName || '',
            projectTypes: Array.isArray(cur.projectTypes) && cur.projectTypes.length > 0 ? cur.projectTypes : DEFAULT_PROJECT_TYPES,
            expenseCategories: Array.isArray(cur.expenseCategories) && cur.expenseCategories.length > 0 ? cur.expenseCategories : DEFAULT_EXPENSE_CATEGORIES,
            internalCatalogs: cur.internalCatalogs,
            navigationConfig: merged,
          },
          updatedBy
        );
        return merged;
      },
      tablePaginationMode: 'infinite',
      tablePageSize: 25,
      appViewMode: 'table_detailed',
      enableTableColumnResize: false,
      tableColumnWidths: {},
      showTableHorizontalScrollbar: true,
      setEnableTableColumnResize: (val) => set({ enableTableColumnResize: val }),
      setShowTableHorizontalScrollbar: (val) => set({ showTableHorizontalScrollbar: val }),
      setTableColumnWidths: (tableId, widths) =>
        set((state) => ({
          tableColumnWidths: {
            ...state.tableColumnWidths,
            [tableId]: widths,
          },
        })),
      resetTableColumnWidths: (tableId) =>
        set((state) => {
          if (!tableId) return { tableColumnWidths: {} };
          const next = { ...state.tableColumnWidths };
          delete next[tableId];
          return { tableColumnWidths: next };
        }),
      setTablePaginationMode: (val) => set({ tablePaginationMode: val }),
      setTablePageSize: (val) => set({ tablePageSize: val }),
      setAppViewMode: () => set({ appViewMode: 'table_detailed' }),
      setAllowDirectFundApproval: (val) => set({ allowDirectFundApproval: val }),
      setAllowDualCheckerReviewerRole: (val) => set({ allowDualCheckerReviewerRole: val }),
      setDefaultAccountant: (id, name) => set({ defaultAccountantId: id || '', defaultAccountantName: name || '' }),
      setSidebarHoverToExpand: (val) => set({ sidebarHoverToExpand: val }),
      setSidebarShowToggleButton: (val) => set({ sidebarShowToggleButton: val }),
      setIsSidebarExpanded: (val) => set((state) => ({ 
        isSidebarExpanded: typeof val === 'function' ? val(state.isSidebarExpanded) : val 
      })),
      setIsSidebarHovered: (val) => set({ isSidebarHovered: val }),
      toggleSidebarExpanded: () => set((state) => ({ isSidebarExpanded: !state.isSidebarExpanded })),
      setShowNotificationBell: (val) => set({ showNotificationBell: val }),
      setAutoShowNotificationPopup: (val) => set({ autoShowNotificationPopup: val }),
      setShowChatWidget: (val) => set({ showChatWidget: val }),
      setAvailableUpdateVersion: (val) => set({ availableUpdateVersion: val }),
      setIsUpdatingApp: (val) => set({ isUpdatingApp: val }),
      setCompanyName: (val) => set({ companyName: val }),
      setCompanySlogan: (val) => set({ companySlogan: val }),
      setCompanyLogo: (val) => set({ companyLogo: val }),
      setCompanyHotline: (val) => set({ companyHotline: val }),
      setCompanyAddress: (val) => set({ companyAddress: val }),
      setCompanyEmail: (val) => set({ companyEmail: val }),
      setIsApplyingBranding: (val) => set({ isApplyingBranding: val }),

      fetchBrandingFromCloud: async () => {
        try {
          if (!(await hasValidAuthSession())) {
            return;
          }
          const config = await api.branding.get();
          if (config) {
            set({
              companyName: config.companyName?.trim() || get().companyName,
              companySlogan: config.companySlogan !== undefined ? config.companySlogan : get().companySlogan,
              companyLogo: config.companyLogo !== undefined ? config.companyLogo : null,
              companyHotline: config.hotline || '',
              companyAddress: config.address || '',
              companyEmail: config.adminEmail || '',
            });
          }
        } catch (err) {
          console.warn('[Branding] fetchBrandingFromCloud error:', err);
        }
      },

      saveBrandingToCloud: async (branding) => {
        const nextName = (branding.companyName.trim() || 'TITSMART').slice(0, MAX_COMPANY_NAME_LEN);
        const nextSlogan = (branding.companySlogan.trim() || 'Project Manager').slice(0, MAX_COMPANY_SLOGAN_LEN);
        const nextLogo = branding.companyLogo || null;

        // Lưu trước vào store cục bộ
        set({
          companyName: nextName,
          companySlogan: nextSlogan,
          companyLogo: nextLogo,
          companyHotline: branding.hotline || get().companyHotline,
          companyAddress: branding.address || get().companyAddress,
          companyEmail: branding.adminEmail || get().companyEmail,
        });

        // Đẩy lên Supabase Cloud
        await api.branding.save({
          companyName: nextName,
          companySlogan: nextSlogan,
          companyLogo: nextLogo,
          hotline: branding.hotline,
          address: branding.address,
          adminEmail: branding.adminEmail,
          updatedBy: branding.updatedBy,
        });
      },
    }),
    {
      name: 'titsmart-ui-settings',
      partialize: (state) => ({
        sidebarHoverToExpand: state.sidebarHoverToExpand,
        sidebarShowToggleButton: state.sidebarShowToggleButton,
        isSidebarExpanded: state.isSidebarExpanded,
        showNotificationBell: state.showNotificationBell,
        autoShowNotificationPopup: state.autoShowNotificationPopup,
        showChatWidget: state.showChatWidget,
        companyName: state.companyName,
        companySlogan: state.companySlogan,
        companyLogo: state.companyLogo,
        allowDirectFundApproval: state.allowDirectFundApproval,
        allowDualCheckerReviewerRole: state.allowDualCheckerReviewerRole,
        defaultAccountantId: state.defaultAccountantId,
        defaultAccountantName: state.defaultAccountantName,
        tablePaginationMode: state.tablePaginationMode,
        tablePageSize: state.tablePageSize,
        appViewMode: state.appViewMode,
        appThemeMode: state.appThemeMode,
        dashboardLayoutMode: state.dashboardLayoutMode,
        costOverviewLayoutMode: state.costOverviewLayoutMode,
        personalOverviewLayoutMode: state.personalOverviewLayoutMode,
        modalLayoutMode: state.modalLayoutMode,
        enableTableColumnResize: state.enableTableColumnResize,
        tableColumnWidths: state.tableColumnWidths,
        showTableHorizontalScrollbar: state.showTableHorizontalScrollbar,
        navigationConfig: state.navigationConfig,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const normalized = normalizeThemeMode(state.appThemeMode);
        state.appThemeMode = normalized;
        state.appViewMode = 'table_detailed';
        state.dashboardLayoutMode = 'operational';
        state.costOverviewLayoutMode = 'modern';
        state.personalOverviewLayoutMode = 'modern';
        state.modalLayoutMode = 'enterprise';
        if (typeof document !== 'undefined') {
          document.documentElement.setAttribute('data-ui-theme', normalized);
        }
      },
    }
  )
);

export const isModuleAndEntitlementEnabled = (
  cfg: Record<string, boolean> | undefined | null,
  entitlements: PlatformCompanyEntitlements | null | undefined,
  entitlementMap: Record<string, boolean> | undefined | null,
  moduleKey: string,
  subTabKey?: string
): boolean => {
  if (entitlements && entitlementMap && entitlementMap[moduleKey] === false) {
    return false;
  }
  return isModuleEnabledFromConfig(cfg, moduleKey, subTabKey);
};

export const isModuleEnabled = (moduleKey: string, subTabKey?: string): boolean => {
  const state = useUIStore.getState();
  return isModuleAndEntitlementEnabled(
    state.navigationConfig,
    state.platformEntitlements,
    state.platformEntitlementMap,
    moduleKey,
    subTabKey
  );
};

export const useModuleEnabled = (moduleKey: string, subTabKey?: string): boolean => {
  const cfg = useUIStore((s) => s.navigationConfig);
  const entitlements = useUIStore((s) => s.platformEntitlements);
  const entitlementMap = useUIStore((s) => s.platformEntitlementMap);
  return isModuleAndEntitlementEnabled(cfg, entitlements, entitlementMap, moduleKey, subTabKey);
};
