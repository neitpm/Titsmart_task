import React, { useEffect, useState } from 'react';
import { CustomSelect } from '../common/CustomSelect';
import { useUIStore } from '../../services/uiStore';
import {
  BrowserPermState,
  NotificationCategoryPrefs,
  UserAppSettings,
  checkBrowserPermissionStates,
} from '../../services/appSettingsService';
import {
  DevelopingBadge,
  FlatSettingRow,
  FlatToggle,
  SettingsGroupTitle,
  SettingsSectionHeader,
  SyncStatusBadge,
} from './AppSettingsShared';
import { OverviewViewSettings } from './OverviewViewSettings';

interface PersonalTabsProps {
  activeKey: 'app_display' | 'app_notifications' | 'app_locale' | 'app_security';
  user: any;
  activityLogs: any[];
  userSettings: UserAppSettings;
  savingUserSettings: boolean;
  userSettingsError: string | null;
  onUpdateUserSettings: (next: UserAppSettings) => Promise<void>;
  fontSize: 'small' | 'medium' | 'large';
  onChangeFontSize: (size: 'small' | 'medium' | 'large') => void;
  isPushRegistered: boolean;
  isRegisteringPush: boolean;
  onTogglePush: (enable: boolean) => Promise<void>;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  triggerToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

const permStatusLabel = (state: BrowserPermState) => {
  switch (state) {
    case 'granted':
      return { text: 'Đã cấp quyền', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
    case 'denied':
      return { text: 'Đã chặn', cls: 'border-rose-200 bg-rose-50 text-rose-700' };
    case 'prompt':
      return { text: 'Chưa hỏi / Mặc định', cls: 'border-slate-200 bg-slate-50 text-slate-600' };
    default:
      return { text: 'Không hỗ trợ', cls: 'border-slate-200 bg-slate-50 text-slate-500' };
  }
};

export const AppSettingsPersonalTabs: React.FC<PersonalTabsProps> = ({
  activeKey,
  user,
  activityLogs,
  userSettings,
  savingUserSettings,
  userSettingsError,
  onUpdateUserSettings,
  fontSize,
  onChangeFontSize,
  isPushRegistered,
  isRegisteringPush,
  onTogglePush,
  onOpenChangePassword,
  onLogout,
  triggerToast,
}) => {
  const {
    sidebarShowToggleButton,
    sidebarHoverToExpand,
    setSidebarShowToggleButton,
    setSidebarHoverToExpand,
    tablePaginationMode,
    setTablePaginationMode,
    tablePageSize,
    setTablePageSize,
    appViewMode,
    setAppViewMode,
    dashboardLayoutMode,
    setDashboardLayoutMode,
    costOverviewLayoutMode,
    setCostOverviewLayoutMode,
    personalOverviewLayoutMode,
    setPersonalOverviewLayoutMode,
    modalLayoutMode,
    setModalLayoutMode,
    enableTableColumnResize,
    setEnableTableColumnResize,
    resetTableColumnWidths,
    showTableHorizontalScrollbar,
    setShowTableHorizontalScrollbar,
    showNotificationBell,
    setShowNotificationBell,
    autoShowNotificationPopup,
    setAutoShowNotificationPopup,
    showChatWidget,
    setShowChatWidget,
  } = useUIStore();

  const [hideScrollbars, setHideScrollbars] = useState(
    () => typeof localStorage !== 'undefined' && localStorage.getItem('titsmart_hide_scrollbars') === 'true'
  );
  const [browserPerms, setBrowserPerms] = useState<{
    notifications: BrowserPermState;
    geolocation: BrowserPermState;
    camera: BrowserPermState;
  }>({ notifications: 'prompt', geolocation: 'prompt', camera: 'prompt' });

  useEffect(() => {
    if (activeKey === 'app_notifications' || activeKey === 'app_security') {
      checkBrowserPermissionStates().then(setBrowserPerms).catch(() => {});
    }
  }, [activeKey, isPushRegistered]);

  if (activeKey === 'app_display') {
    return (
      <div>
        <SettingsSectionHeader
          title="Giao diện & hiển thị"
          description="Cấu hình thanh điều hướng, kiểu danh sách, phân trang và thao tác bảng dữ liệu trên thiết bị này."
        />

        <SettingsGroupTitle title="Thanh điều hướng & cỡ chữ" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="dashboard"
            title="Giao diện Tổng quan chung"
            description={
              dashboardLayoutMode === 'operational'
                ? 'Đang dùng Giao diện Điều hành mới (4 KPI, cây công việc, phân bổ chi phí & Mobile check-in).'
                : 'Đang dùng Giao diện Truyền thống (5 trụ cột MES, biểu đồ điều hành & bảng tổng hợp).'
            }
            control={
              <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setDashboardLayoutMode('classic');
                    triggerToast('Đã chuyển Tổng quan sang Giao diện Truyền thống (Cũ)', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    dashboardLayoutMode === 'classic' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Truyền thống
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDashboardLayoutMode('operational');
                    triggerToast('Đã chuyển Tổng quan sang Giao diện Điều hành (Mới)', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    dashboardLayoutMode === 'operational' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Điều hành mới
                </button>
              </div>
            }
          />
          <FlatSettingRow
            icon="account_balance_wallet"
            title="Giao diện Tổng quan chi phí dự án"
            description={
              costOverviewLayoutMode === 'modern'
                ? 'Đang dùng Giao diện Chi phí mới (4 KPI ngân sách, thanh giải ngân 3 đoạn & bảng chi tiết theo giai đoạn).'
                : 'Đang dùng Giao diện Truyền thống (4 thẻ KPI, biểu đồ tròn cơ cấu & bảng tổng hợp).'
            }
            control={
              <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setCostOverviewLayoutMode('classic');
                    triggerToast('Đã chuyển Tổng quan chi phí sang Giao diện Truyền thống (Cũ)', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    costOverviewLayoutMode === 'classic' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Truyền thống
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCostOverviewLayoutMode('modern');
                    triggerToast('Đã chuyển Tổng quan chi phí sang Giao diện Mới', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    costOverviewLayoutMode === 'modern' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Giao diện mới
                </button>
              </div>
            }
          />
          <FlatSettingRow
            icon="person"
            title="Giao diện Cài đặt cá nhân (Tổng quan)"
            description={
              personalOverviewLayoutMode === 'modern'
                ? 'Đang dùng Giao diện Cá nhân mới (Hero card 3 KPI, tóm tắt công việc, hợp đồng-lương & tạo yêu cầu nhanh).'
                : 'Đang dùng Giao diện Truyền thống (Bố cục danh sách phẳng theo từng mục).'
            }
            control={
              <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setPersonalOverviewLayoutMode('classic');
                    triggerToast('Đã chuyển Cài đặt cá nhân sang Giao diện Truyền thống (Cũ)', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    personalOverviewLayoutMode === 'classic' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Truyền thống
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPersonalOverviewLayoutMode('modern');
                    triggerToast('Đã chuyển Cài đặt cá nhân sang Giao diện Mới', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    personalOverviewLayoutMode === 'modern' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Giao diện mới
                </button>
              </div>
            }
          />
          <FlatSettingRow
            icon="view_quilt"
            title="Giao diện Modal Mua hàng & Tài chính"
            description={
              modalLayoutMode === 'enterprise'
                ? 'Đang dùng Giao diện Enterprise mới (Status transition pill, Before/After diff summary & Approval stepper).'
                : 'Đang dùng Giao diện Truyền thống (Bố cục modal chuẩn hiện hành).'
            }
            control={
              <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setModalLayoutMode('classic');
                    triggerToast('Đã chuyển Modal Mua hàng & Tài chính sang Giao diện Truyền thống', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    modalLayoutMode === 'classic' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Truyền thống
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalLayoutMode('enterprise');
                    triggerToast('Đã chuyển Modal Mua hàng & Tài chính sang Giao diện Enterprise mới', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    modalLayoutMode === 'enterprise' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Enterprise mới
                </button>
              </div>
            }
          />
          <FlatSettingRow
            icon="side_navigation"
            title="Chế độ thanh điều hướng (Desktop)"
            description={
              sidebarShowToggleButton
                ? 'Đang ghim cố định và hiển thị nút co giãn trên màn hình máy tính.'
                : 'Tự động thu gọn và bung rộng khi rê chuột vào thanh menu.'
            }
            control={
              <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setSidebarShowToggleButton(true);
                    setSidebarHoverToExpand(false);
                    triggerToast('Đã chuyển thanh điều hướng sang chế độ Ghim cố định', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    sidebarShowToggleButton ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Ghim
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarHoverToExpand(true);
                    setSidebarShowToggleButton(false);
                    triggerToast('Đã chuyển thanh điều hướng sang chế độ Rê chuột', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    sidebarHoverToExpand ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Rê chuột
                </button>
              </div>
            }
          />
          <FlatSettingRow
            icon="format_size"
            title="Kích thước chữ hệ thống"
            description="Điều chỉnh độ lớn chữ hiển thị trên toàn bộ giao diện."
            control={
              <CustomSelect
                value={fontSize}
                onChange={(e) => onChangeFontSize(e.target.value as 'small' | 'medium' | 'large')}
                className="h-8 w-36 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                <option value="small">Nhỏ (14px)</option>
                <option value="medium">Chuẩn (16px)</option>
                <option value="large">Lớn (18px)</option>
              </CustomSelect>
            }
          />
          <FlatSettingRow
            icon="linear_scale"
            title="Ẩn thanh cuộn toàn hệ thống"
            description="Giấu thanh cuộn mặc định để giao diện gọn hơn (vẫn cuộn được bằng chuột)."
            control={
              <FlatToggle
                checked={hideScrollbars}
                ariaLabel="Ẩn thanh cuộn"
                onChange={(next) => {
                  setHideScrollbars(next);
                  localStorage.setItem('titsmart_hide_scrollbars', String(next));
                  document.documentElement.classList.toggle('hide-all-scrollbars', next);
                  triggerToast(next ? 'Đã ẩn thanh cuộn' : 'Đã hiện lại thanh cuộn', 'success');
                }}
              />
            }
          />
        </div>

        <OverviewViewSettings triggerToast={triggerToast} />

        <SettingsGroupTitle title="Danh sách, phân trang & bảng dữ liệu" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="view_quilt"
            title="Kiểu hiển thị danh sách mặc định"
            description="Áp dụng cho các màn hình có hỗ trợ chuyển đổi dạng bảng, thẻ hoặc Kanban."
            control={
              <CustomSelect
                value={appViewMode}
                onChange={(e) => setAppViewMode(e.target.value as typeof appViewMode)}
                className="h-8 w-44 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                <option value="table_detailed">Bảng chi tiết</option>
                <option value="table">Bảng gọn</option>
                <option value="grid">Dạng thẻ</option>
                <option value="compact_grid">Thẻ thu gọn</option>
                <option value="kanban">Bảng Kanban</option>
              </CustomSelect>
            }
          />
          <FlatSettingRow
            icon="view_stream"
            title="Chế độ nạp dữ liệu bảng"
            description="Chọn giữa cuộn tải thêm liên tục hoặc chuyển trang truyền thống."
            control={
              <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setTablePaginationMode('infinite');
                    triggerToast('Đã bật Cuộn tải thêm', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    tablePaginationMode === 'infinite' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Cuộn tải thêm
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTablePaginationMode('pagination');
                    triggerToast('Đã bật Phân trang', 'success');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                    tablePaginationMode === 'pagination' ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                  }`}
                >
                  Phân trang
                </button>
              </div>
            }
          />
          <FlatSettingRow
            icon="format_list_numbered"
            title="Số dòng tải mỗi lần"
            description="Số bản ghi nạp thêm khi cuộn hoặc hiển thị trên mỗi trang."
            control={
              <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
                {[25, 50, 100].map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => {
                      setTablePageSize(size);
                      triggerToast(`Đã đổi số dòng tải mỗi lần thành ${size}`, 'success');
                    }}
                    className={`px-2.5 py-1 text-xs font-bold rounded-sm cursor-pointer ${
                      tablePageSize === size ? 'bg-white text-[#002060] border border-slate-200' : 'text-slate-600'
                    }`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            }
          />
          <FlatSettingRow
            icon="view_column"
            title="Kéo giãn độ rộng cột bảng"
            description="Hiển thị tay nắm ở mép tiêu đề cột để điều chỉnh và lưu độ rộng theo từng bảng."
            control={
              <div className="flex items-center gap-2">
                {enableTableColumnResize && (
                  <button
                    type="button"
                    onClick={() => {
                      resetTableColumnWidths();
                      triggerToast('Đã khôi phục độ rộng cột mặc định', 'success');
                    }}
                    className="px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:text-rose-600 border border-slate-200 rounded bg-white cursor-pointer"
                  >
                    Khôi phục độ rộng
                  </button>
                )}
                <FlatToggle
                  checked={enableTableColumnResize}
                  ariaLabel="Kéo giãn độ rộng cột"
                  onChange={(next) => {
                    setEnableTableColumnResize(next);
                    triggerToast(next ? 'Đã bật kéo giãn độ rộng cột' : 'Đã tắt kéo giãn độ rộng cột', 'success');
                  }}
                />
              </div>
            }
          />
          <FlatSettingRow
            icon="swap_horiz"
            title="Hiện thanh cuộn ngang bảng dữ liệu"
            description="Hiển thị thanh cuộn ngang cố định ở các bảng có nhiều cột."
            control={
              <FlatToggle
                checked={showTableHorizontalScrollbar}
                ariaLabel="Hiện thanh cuộn ngang"
                onChange={(next) => {
                  setShowTableHorizontalScrollbar(next);
                  triggerToast(next ? 'Đã bật thanh cuộn ngang bảng' : 'Đã tắt thanh cuộn ngang bảng', 'success');
                }}
              />
            }
          />
        </div>
      </div>
    );
  }

  if (activeKey === 'app_notifications') {
    const notifPerm = permStatusLabel(browserPerms.notifications);
    const categories: { key: keyof NotificationCategoryPrefs; icon: string; title: string; desc: string }[] = [
      { key: 'tasks', icon: 'task_alt', title: 'Công việc & tiến độ', desc: 'Giao việc mới, cập nhật tiến độ, bình luận và nghiệm thu.' },
      { key: 'approvals', icon: 'fact_check', title: 'Phê duyệt & cấp quỹ', desc: 'Phiếu yêu cầu kiểm tra, phê duyệt và xác nhận chuyển tiền.' },
      { key: 'attendance', icon: 'fingerprint', title: 'Chấm công & nghỉ phép', desc: 'Nhắc chấm công, đơn xin nghỉ phép và chấm công bù.' },
      { key: 'inventory', icon: 'inventory_2', title: 'Kho & vật tư', desc: 'Phiếu nhập xuất kho, cấp phát tài sản và cảnh báo tồn.' },
      { key: 'documents', icon: 'folder_open', title: 'Hồ sơ & lưu trữ', desc: 'Hồ sơ đến hạn thanh toán/thu và chứng từ cập nhật.' },
      { key: 'finance', icon: 'payments', title: 'Tài chính & chi phí', desc: 'Chi phí dự án, hóa đơn và thanh toán.' },
      { key: 'appUpdates', icon: 'system_update', title: 'Cập nhật ứng dụng', desc: 'Thông báo khi có phiên bản TITSMART mới.' },
    ];

    const toggleCategory = async (key: keyof NotificationCategoryPrefs, nextVal: boolean) => {
      await onUpdateUserSettings({
        ...userSettings,
        notificationCategories: {
          ...userSettings.notificationCategories,
          [key]: nextVal,
        },
      });
    };

    return (
      <div>
        <SettingsSectionHeader
          title="Thông báo"
          description="Kiểm soát kênh thông báo trong ứng dụng, thông báo đẩy thiết bị và phân loại sự kiện nhận."
          right={<SyncStatusBadge saving={savingUserSettings} syncedAt={userSettings.updatedAt} error={userSettingsError} />}
        />

        <SettingsGroupTitle
          title="Kênh thông báo & thiết bị"
          right={
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${notifPerm.cls}`}>
              Quyền thiết bị: {notifPerm.text}
            </span>
          }
        />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="notifications_active"
            title="Push notification điện thoại / desktop"
            description="Nhận thông báo đẩy ngay cả khi đóng cửa sổ ứng dụng."
            control={
              <FlatToggle
                checked={isPushRegistered}
                disabled={isRegisteringPush}
                ariaLabel="Bật thông báo đẩy"
                onChange={(next) => onTogglePush(next)}
              />
            }
          />
          <FlatSettingRow
            icon="notifications"
            title="Chuông thông báo trong ứng dụng"
            description="Hiển thị nút chuông thông báo nổi ở góc phải màn hình."
            control={
              <FlatToggle
                checked={showNotificationBell}
                ariaLabel="Chuông thông báo"
                onChange={(next) => {
                  setShowNotificationBell(next);
                  triggerToast(next ? 'Đã bật chuông thông báo' : 'Đã tắt chuông thông báo', 'info');
                }}
              />
            }
          />
          <FlatSettingRow
            icon="web_stories"
            title="Popup thông báo khi mở ứng dụng"
            description="Tự động mở nhắc việc quan trọng khi vừa đăng nhập."
            control={
              <FlatToggle
                checked={autoShowNotificationPopup}
                ariaLabel="Popup thông báo khi mở app"
                onChange={(next) => {
                  setAutoShowNotificationPopup(next);
                  triggerToast(next ? 'Đã bật popup nhắc việc khi mở app' : 'Đã tắt popup khi mở app', 'info');
                }}
              />
            }
          />
          <FlatSettingRow
            icon="forum"
            title="Chat nội bộ"
            description="Hiển thị nút trò chuyện trực tiếp giữa các nhân sự."
            control={
              <FlatToggle
                checked={showChatWidget}
                ariaLabel="Chat nội bộ"
                onChange={(next) => {
                  setShowChatWidget(next);
                  triggerToast(next ? 'Đã bật Chat nội bộ' : 'Đã ẩn Chat nội bộ', 'info');
                }}
              />
            }
          />
          <FlatSettingRow
            icon="priority_high"
            title="Chỉ nhận cảnh báo khẩn / quá hạn"
            description="Lọc giảm thông báo thông thường, ưu tiên công việc quá hạn và cảnh báo khẩn."
            control={
              <FlatToggle
                checked={userSettings.urgentAlertsOnly}
                disabled={savingUserSettings}
                ariaLabel="Chỉ nhận cảnh báo khẩn"
                onChange={(next) =>
                  onUpdateUserSettings({
                    ...userSettings,
                    urgentAlertsOnly: next,
                  })
                }
              />
            }
          />
        </div>

        <SettingsGroupTitle title="Loại thông báo nhận (Đồng bộ Cloud)" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          {categories.map((cat) => (
            <FlatSettingRow
              key={cat.key}
              icon={cat.icon}
              title={cat.title}
              description={cat.desc}
              control={
                <FlatToggle
                  checked={userSettings.notificationCategories[cat.key]}
                  disabled={savingUserSettings}
                  ariaLabel={cat.title}
                  onChange={(next) => toggleCategory(cat.key, next)}
                />
              }
            />
          ))}
        </div>
      </div>
    );
  }

  if (activeKey === 'app_locale') {
    const updateLocale = (patch: Partial<UserAppSettings['locale']>) =>
      onUpdateUserSettings({
        ...userSettings,
        locale: { ...userSettings.locale, ...patch },
      });

    return (
      <div>
        <SettingsSectionHeader
          title="Ngôn ngữ, ngày giờ & đơn vị"
          description="Thiết lập ngôn ngữ hiển thị, múi giờ, định dạng ngày và quy chuẩn số liệu cho tài khoản của bạn."
          right={<SyncStatusBadge saving={savingUserSettings} syncedAt={userSettings.updatedAt} error={userSettingsError} />}
        />

        <SettingsGroupTitle title="Ngôn ngữ & Thời gian" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="language"
            title="Ngôn ngữ giao diện"
            description="Ngôn ngữ hiển thị ưu tiên của tài khoản."
            control={
              <CustomSelect
                value={userSettings.locale.language}
                disabled={savingUserSettings}
                onChange={(e) => updateLocale({ language: e.target.value as 'vi' | 'en' })}
                className="h-8 w-44 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                <option value="vi">Tiếng Việt</option>
                <option value="en">English (Sắp hoàn thiện)</option>
              </CustomSelect>
            }
          />
          <FlatSettingRow
            icon="schedule"
            title="Múi giờ"
            description="Múi giờ dùng cho chấm công, nhật ký và hạn công việc."
            control={
              <CustomSelect
                value={userSettings.locale.timezone}
                disabled={savingUserSettings}
                onChange={(e) => updateLocale({ timezone: e.target.value })}
                className="h-8 w-52 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh (GMT+7)</option>
                <option value="Asia/Bangkok">Asia/Bangkok (GMT+7)</option>
              </CustomSelect>
            }
          />
          <FlatSettingRow
            icon="calendar_today"
            title="Định dạng ngày"
            description="Quy chuẩn hiển thị ngày tháng trên bảng và phiếu."
            control={
              <CustomSelect
                value={userSettings.locale.dateFormat}
                disabled={savingUserSettings}
                onChange={(e) => updateLocale({ dateFormat: e.target.value as UserAppSettings['locale']['dateFormat'] })}
                className="h-8 w-44 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                <option value="dd/MM/yyyy">DD/MM/YYYY (17/12/2026)</option>
                <option value="yyyy-MM-dd">YYYY-MM-DD (2026-12-17)</option>
                <option value="MM/dd/yyyy">MM/DD/YYYY (12/17/2026)</option>
              </CustomSelect>
            }
          />
          <FlatSettingRow
            icon="date_range"
            title="Ngày bắt đầu tuần"
            description="Áp dụng cho bộ lọc tuần và lịch kế hoạch."
            control={
              <CustomSelect
                value={userSettings.locale.weekStart}
                disabled={savingUserSettings}
                onChange={(e) => updateLocale({ weekStart: e.target.value as 'monday' | 'sunday' })}
                className="h-8 w-44 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                <option value="monday">Thứ Hai</option>
                <option value="sunday">Chủ Nhật</option>
              </CustomSelect>
            }
          />
        </div>

        <SettingsGroupTitle title="Tiền tệ & định dạng số" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="payments"
            title="Đơn vị tiền tệ"
            description="Đơn vị tiền tệ chuẩn dùng trong tài chính, quỹ và hồ sơ."
            control={<span className="text-xs font-bold text-slate-700 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded">VND (₫)</span>}
          />
          <FlatSettingRow
            icon="pin"
            title="Định dạng phân cách hàng nghìn"
            description="Kiểu phân cách số tiền và số lượng."
            control={
              <CustomSelect
                value={userSettings.locale.numberFormat}
                disabled={savingUserSettings}
                onChange={(e) => updateLocale({ numberFormat: e.target.value as 'vi-VN' | 'en-US' })}
                className="h-8 w-44 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                <option value="vi-VN">1.234.567 (Việt Nam)</option>
                <option value="en-US">1,234,567 (Quốc tế)</option>
              </CustomSelect>
            }
          />
        </div>
      </div>
    );
  }

  // app_security: Thiết bị & bảo mật
  const lastLoginLog = (activityLogs || []).find((log: any) => {
    const act = String(log.action || '').toLowerCase();
    const logUser = String(log.user || '').toLowerCase();
    const matchesUser =
      logUser === String(user?.name || '').toLowerCase() ||
      logUser === String(user?.username || '').toLowerCase();
    return matchesUser && (act.includes('đăng nhập') || act.includes('login'));
  });
  const platformLabel =
    typeof navigator !== 'undefined'
      ? `${navigator.platform || 'Thiết bị'} • ${navigator.userAgent.includes('Electron') ? 'TITSMART Desktop' : 'Trình duyệt Web'}`
      : 'Thiết bị hiện tại';
  const camPerm = permStatusLabel(browserPerms.camera);
  const geoPerm = permStatusLabel(browserPerms.geolocation);
  const notifPerm = permStatusLabel(browserPerms.notifications);

  return (
    <div>
      <SettingsSectionHeader
        title="Thiết bị & bảo mật"
        description="Kiểm tra phiên đăng nhập hiện tại, quyền truy cập phần cứng của thiết bị và bảo mật mật khẩu."
      />

      <SettingsGroupTitle title="Phiên đăng nhập & thiết bị" />
      <div className="divide-y divide-slate-100 border-b border-slate-200">
        <FlatSettingRow
          icon="devices"
          title="Thiết bị hiện tại"
          description={platformLabel}
          control={<span className="text-[11px] font-semibold px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-700">Đang hoạt động</span>}
        />
        <FlatSettingRow
          icon="history"
          title="Lần đăng nhập gần nhất"
          description={
            lastLoginLog?.timestamp
              ? `Ghi nhận từ nhật ký hệ thống: ${lastLoginLog.timestamp}`
              : 'Chưa ghi nhận mốc đăng nhập trước đó trong nhật ký hiện tại.'
          }
          control={<span className="text-xs font-mono text-slate-600">{lastLoginLog?.timestamp ? 'Đã ghi nhận' : '—'}</span>}
        />
        <FlatSettingRow
          icon="notifications_active"
          title="Trạng thái nhận Push trên thiết bị này"
          description={isPushRegistered ? 'Thiết bị đã đăng ký nhận thông báo đẩy.' : 'Chưa bật nhận thông báo đẩy trên thiết bị này.'}
          control={
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${isPushRegistered ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
              {isPushRegistered ? 'Đã bật' : 'Chưa bật'}
            </span>
          }
        />
        <FlatSettingRow
          icon="logout"
          title="Đăng xuất khỏi các thiết bị khác"
          description="Thu hồi phiên đăng nhập từ xa trên các thiết bị không còn sử dụng."
          control={<DevelopingBadge />}
        />
      </div>

      <SettingsGroupTitle title="Quyền truy cập của thiết bị (Browser / App)" />
      <div className="divide-y divide-slate-100 border-b border-slate-200">
        <FlatSettingRow
          icon="photo_camera"
          title="Quyền Camera"
          description="Dùng cho chụp ảnh chấm công và nhật ký hiện trường."
          control={<span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${camPerm.cls}`}>{camPerm.text}</span>}
        />
        <FlatSettingRow
          icon="location_on"
          title="Quyền Vị trí (GPS)"
          description="Dùng để đối soát bán kính vị trí khi check-in/check-out."
          control={<span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${geoPerm.cls}`}>{geoPerm.text}</span>}
        />
        <FlatSettingRow
          icon="notifications"
          title="Quyền Thông báo hệ thống"
          description="Cho phép hiển thị cảnh báo công việc và phê duyệt từ hệ điều hành."
          control={<span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${notifPerm.cls}`}>{notifPerm.text}</span>}
        />
      </div>

      <SettingsGroupTitle title="Thao tác bảo mật tài khoản" />
      <div className="divide-y divide-slate-100 border-b border-slate-200">
        <FlatSettingRow
          icon="lock_reset"
          title="Đổi mật khẩu đăng nhập"
          description="Cập nhật mật khẩu mới cho tài khoản hiện tại."
          control={
            <button
              type="button"
              onClick={onOpenChangePassword}
              className="px-3 py-1.5 text-xs font-bold text-[#002060] border border-slate-300 rounded bg-white hover:bg-slate-50 cursor-pointer"
            >
              Đổi mật khẩu
            </button>
          }
        />
        <FlatSettingRow
          icon="power_settings_new"
          title="Đăng xuất phiên hiện tại"
          description="Kết thúc phiên làm việc trên thiết bị này."
          control={
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 text-xs font-bold text-rose-600 border border-rose-200 rounded bg-rose-50 hover:bg-rose-100 cursor-pointer"
            >
              Đăng xuất
            </button>
          }
        />
      </div>
    </div>
  );
};
