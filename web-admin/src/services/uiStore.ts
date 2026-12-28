import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from './apiSupabase';

interface UIStoreState {
  appViewMode: 'grid' | 'compact_grid' | 'table' | 'table_detailed' | 'kanban';
  appThemeMode: 'classic' | 'modern' | 'ops_erp';
  setAppThemeMode: (val: 'classic' | 'modern' | 'ops_erp') => void;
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
  fetchBrandingFromCloud: () => Promise<void>;
  saveBrandingToCloud: (branding: { companyName: string; companySlogan: string; companyLogo: string | null; hotline?: string; address?: string; adminEmail?: string; updatedBy?: string }) => Promise<void>;
}

export const useUIStore = create<UIStoreState>()(
  persist(
    (set, get) => ({
      sidebarHoverToExpand: false,
      appThemeMode: 'classic',
      setAppThemeMode: (val: 'classic' | 'modern' | 'ops_erp') => {
        if (typeof document !== 'undefined') {
          document.documentElement.setAttribute('data-ui-theme', val);
        }
        set({
          appThemeMode: val,
          dashboardLayoutMode: val === 'classic' ? 'classic' : 'operational',
          costOverviewLayoutMode: val === 'classic' ? 'classic' : 'modern',
          personalOverviewLayoutMode: val === 'classic' ? 'classic' : 'modern',
          modalLayoutMode: val === 'classic' ? 'classic' : 'enterprise',
        });
      },
      dashboardLayoutMode: 'classic',
      setDashboardLayoutMode: (val: 'classic' | 'operational') => set({ dashboardLayoutMode: val }),
      costOverviewLayoutMode: 'classic',
      setCostOverviewLayoutMode: (val: 'classic' | 'modern') => set({ costOverviewLayoutMode: val }),
      personalOverviewLayoutMode: 'classic',
      setPersonalOverviewLayoutMode: (val: 'classic' | 'modern') => set({ personalOverviewLayoutMode: val }),
      modalLayoutMode: 'classic',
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
      setAppViewMode: (val) => set({ appViewMode: val }),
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
        const nextName = branding.companyName.trim() || 'TITSMART';
        const nextSlogan = branding.companySlogan.trim() || 'Project Manager';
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
      }),
      onRehydrateStorage: () => (state) => {
        if (state && typeof document !== 'undefined') {
          document.documentElement.setAttribute('data-ui-theme', state.appThemeMode || 'classic');
        }
      },
    }
  )
);
