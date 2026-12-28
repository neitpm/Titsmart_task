import React from 'react';
import { SidebarContainer } from './SidebarContainer';
import { Header } from './Header';
import { useUIStore } from '../../services/uiStore';
import { RealtimeClock } from '../common/RealtimeClock';

interface LayoutProps {
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const appThemeMode = useUIStore(state => state.appThemeMode);
  const isSidebarExpanded = useUIStore(state => state.isSidebarExpanded);
  const sidebarShowToggleButton = useUIStore(state => state.sidebarShowToggleButton);
  const setIsSidebarExpanded = useUIStore(state => state.setIsSidebarExpanded);
  const isOpsErp = appThemeMode === 'ops_erp';

  React.useEffect(() => {
    if (!sidebarShowToggleButton) {
      setIsSidebarExpanded(false);
    }
  }, [sidebarShowToggleButton, setIsSidebarExpanded]);

  return (
    <div className={`h-[100dvh] w-full ${isOpsErp ? 'erp-grid-bg text-[#18181B] font-body' : 'bg-[#F4F6F9] text-slate-900 font-sans'} flex flex-col overflow-hidden relative`}>
      <SidebarContainer />

      <div className={`layout-content-wrapper ml-0 ${isOpsErp ? 'md:ml-0' : isSidebarExpanded ? 'md:ml-[185px]' : 'md:ml-[56px]'} flex flex-col h-full flex-1 min-h-0 overflow-hidden transition-all duration-300 ease-in-out relative pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]`}>
        {isOpsErp && <Header />}
        <RealtimeClock />
        <main className={`flex-1 flex flex-col w-full overflow-hidden min-h-0 ${isOpsErp ? 'bg-transparent max-w-[1600px] mx-auto md:px-4 lg:px-6 md:py-3' : 'bg-[#F4F6F9] max-w-full'}`}>
          {children}
        </main>
      </div>
    </div>
  );
};
