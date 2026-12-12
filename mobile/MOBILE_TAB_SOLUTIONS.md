# Giải Pháp Tab Mobile - Sử Dụng Icon Từ Desktop

## 🎯 Vấn đề
- Mobile có 9 tab nhưng bị nén ở dưới cùng
- Icon không nhất quán với desktop
- Người dùng khó nhận ra các tab phụ

## ✅ Giải Pháp Triển Khai

Có **3 phiên bản** để lựa chọn:

### 1. **Bottom Tab (Mặc Định)** - `AppNavigator`
```
Current: [📊 Tổng quan | 📡 Dự án | 📋 Công việc | ... | 👤 Tài khoản]
```
- **Ưu**: Quen thuộc, dễ maintain
- **Nhược**: 9 tab bị nén, khó nhìn
- **File**: `src/navigation/AppNavigator.tsx`
- **Trạng thái**: ✅ Triển khai xong

### 2. **Scrollable Tab Bar** - `AppNavigatorScrollable`
```
Improved: [📊 Tổng quan | 📡 Dự án | 📋 Công việc | → scroll → | 📷 Hiện trường | 👤 Tài khoản]
```
- **Ưu**: Tất cả tab hiển thị, có thể scroll
- **Nhược**: Người dùng phải scroll để tìm tab
- **File**: `src/navigation/AppNavigatorScrollable.tsx`
- **Component**: `src/components/ScrollableTabBar.tsx`
- **Trạng thái**: ✅ Triển khai xong

### 3. **Drawer Menu (Khuyến Nghị)** - `AppNavigatorWithDrawer` ⭐
```
Best: [📊 | 📡 | 📋 | 📷 | 👤 | ☰ Menu]
                                  ↓
                        [Quỹ VP, Tổng kho, Nhân sự, Nhật ký]
```
- **Ưu**: Clean, 5 tab chính ở bottom, 4 tab phụ ở drawer, dễ dùng
- **Nhược**: Cần bấm menu để xem tab phụ (nhưng thường dùng)
- **File**: `src/navigation/AppNavigatorWithDrawer.tsx`
- **Component**: `src/components/DrawerMenu.tsx`
- **Trạng thái**: ✅ Triển khai xong

## 🚀 Cách Sử Dụng

### Chọn Phiên Bản
Mở `mobile/App.tsx` và import phiên bản mong muốn:

```typescript
// Mặc định - Bottom Tab
import { AppNavigator } from './src/navigation/AppNavigator';

// Hoặc - Scrollable Tab
// import { AppNavigatorScrollable } from './src/navigation/AppNavigatorScrollable';

// Hoặc - Drawer Menu (khuyến nghị)
// import { AppNavigatorWithDrawer } from './src/navigation/AppNavigatorWithDrawer';

export default function App() {
  return (
    <NavigationContainer>
      <AppNavigator />
      {/* hoặc <AppNavigatorScrollable /> */}
      {/* hoặc <AppNavigatorWithDrawer /> */}
      <MobileUpdateModal />
    </NavigationContainer>
  );
}
```

## 🎨 Icon Mapping

Tất cả icon từ **Material Design** desktop (`web-admin/src/components/layout/Sidebar.tsx`):

```typescript
// src/utils/iconMapping.ts
{
  'dashboard': '📊',      // Tổng quan
  'cell_tower': '📡',    // Dự án
  'checklist': '📋',     // Công việc
  'schedule': '📅',      // Quỹ VP
  'warehouse': '📦',     // Tổng kho
  'add_a_photo': '📷',   // Hiện trường
  'groups': '👥',        // Nhân sự
  'history': '📜',       // Nhật ký
  'person': '👤',        // Tài khoản
}
```

## 📋 Tab Configuration

| Tab | Chính/Phụ | Icon | Màn Hình |
|-----|-----------|------|---------|
| Dashboard | Chính | 📊 | DashboardScreen |
| Projects | Chính | 📡 | ProjectsScreen |
| Tasks | Chính | 📋 | TasksScreen |
| OfficeCosts | Phụ | 📅 | OfficeCostsScreen |
| Materials | Phụ | 📦 | MaterialsScreen |
| Field | Chính | 📷 | FieldScreen |
| Personnel | Phụ | 👥 | PersonnelScreen |
| ActivityLog | Phụ | 📜 | ActivityLogScreen |
| Account | Chính | 👤 | AccountScreen |

**Chú thích:**
- **Chính (Primary)**: Hiển thị ở bottom tab (5 tab)
- **Phụ (Secondary)**: Hiển thị ở drawer menu (4 tab)

## 🔄 Cách Thêm Icon Mới

1. Tìm Material Design icon từ desktop Sidebar
2. Thêm vào `src/utils/iconMapping.ts`:

```typescript
export const MATERIAL_ICON_MAP: Record<string, string> = {
  'my_new_icon': '🆕',  // Thêm
  // ...
};

export const TAB_ICONS: Record<string, string> = {
  'MyNewTab': 'my_new_icon',  // Thêm
  // ...
};

export const TAB_LABELS: Record<string, string> = {
  'MyNewTab': 'Tính năng mới',  // Thêm
  // ...
};
```

## 📁 Cấu Trúc File

```
mobile/
├── src/
│   ├── components/
│   │   ├── ScrollableTabBar.tsx      # Tab bar cuộn ngang
│   │   └── DrawerMenu.tsx             # Menu drawer bên trái
│   ├── navigation/
│   │   ├── AppNavigator.tsx           # Bottom tab (mặc định)
│   │   ├── AppNavigatorScrollable.tsx # Scrollable tab
│   │   └── AppNavigatorWithDrawer.tsx # Drawer menu (khuyến nghị)
│   ├── screens/
│   │   ├── DashboardScreen.tsx
│   │   ├── ProjectsScreen.tsx
│   │   ├── TasksScreen.tsx
│   │   └── ...
│   └── utils/
│       └── iconMapping.ts             # Icon mapping (tương thích desktop)
├── App.tsx
├── TAB_ICONS_GUIDE.md
└── MOBILE_TAB_SOLUTIONS.md           # File này
```

## 🎯 Khuyến Nghị

### Dùng **AppNavigatorWithDrawer** (Phiên bản Drawer) vì:
1. ✅ Clean, không lộn xộn
2. ✅ 5 tab chính dễ tiếp cận
3. ✅ 4 tab phụ ở drawer, không chiếm chỗ
4. ✅ Tương thích mobile patterns
5. ✅ Icon từ desktop, nhất quán
6. ✅ Dễ thêm/xóa tab sau

### Thực hiện:
```bash
# Chỉnh sửa mobile/App.tsx
# Thay import { AppNavigator } thành:
import { AppNavigatorWithDrawer } from './src/navigation/AppNavigatorWithDrawer';

# Thay <AppNavigator /> thành:
<AppNavigatorWithDrawer />
```

## ⚙️ Tích Hợp Với Desktop

Hiện tại mobile **tự động sử dụng icon từ desktop** thông qua:

```typescript
// Desktop (web-admin/src/components/layout/Sidebar.tsx)
{ icon: 'dashboard', label: 'Tổng quan' }

// Mobile (src/utils/iconMapping.ts) - AUTO MAPPING
'dashboard': '📊'
```

Khi desktop thay đổi icon name, chỉ cần cập nhật `iconMapping.ts`.

## ❓ FAQs

**Q: Có thể thay đổi tab nào ở "Chính" và "Phụ"?**
A: Có, chỉnh sửa `PRIMARY_TABS` và `SECONDARY_TABS` trong `AppNavigatorWithDrawer.tsx`

**Q: Muốn custom icon hơn?**
A: Thêm thư viện như `react-native-vector-icons`, nhưng cần mapping tương thích với desktop

**Q: Hiệu suất thế nào?**
A: Tốt, dùng Unicode emoji nên nhẹ nhất, không phụ thuộc thư viện ngoài

**Q: Có thể dùng kết hợp nhiều phiên bản?**
A: Không khuyến nghị, chỉ chọn 1 phiên bản

## 📞 Support
Xem `TAB_ICONS_GUIDE.md` để biết thêm chi tiết về icon mapping.
