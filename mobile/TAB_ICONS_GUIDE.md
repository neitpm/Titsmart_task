# Hướng Dẫn Icon Tab Trên Mobile

## Tổng Quan

Mobile app hiện tại sử dụng **Material Design icons** từ desktop (`web-admin`) thay vì tạo icon mới. Điều này đảm bảo tính nhất quán giữa 2 nền tảng mà không cần duy trì 2 bộ icon khác nhau.

## Cấu Trúc Hiện Tại

### 1. File Mapping (`src/utils/iconMapping.ts`)
Chứa mapping từ **Material Design icon names** sang **Unicode characters**:

```typescript
{
  'dashboard': '📊',
  'cell_tower': '📡',
  'checklist': '📋',
  // ...
}
```

**Lợi ích:**
- Không phụ thuộc thư viện ngoài
- Nhẹ, nhanh
- Tương thích với tất cả thiết bị

### 2. Component ScrollableTabBar (`src/components/ScrollableTabBar.tsx`)
Tab bar có thể cuộn ngang để hiển thị tất cả tab:

```
[📊 Tổng quan | 📡 Dự án | 📋 Công việc | → scroll → | 📷 Hiện trường | 👤 Tài khoản]
```

### 3. Navigation
Có 2 phiên bản:
- **AppNavigator** (mặc định): Dùng bottom tab (nén các tab)
- **AppNavigatorScrollable**: Dùng scrollable tab bar

## Cách Sử Dụng

### Thay Đổi Sang Scrollable Tab Bar (Nếu Muốn)

Mở `mobile/App.tsx` và thay đổi import:

```typescript
// Cũ
import { AppNavigator } from './src/navigation/AppNavigator';

// Mới
import { AppNavigatorScrollable } from './src/navigation/AppNavigatorScrollable';

export default function App() {
  return (
    <NavigationContainer>
      <AppNavigatorScrollable />  {/* Thay AppNavigator thành AppNavigatorScrollable */}
      <MobileUpdateModal />
    </NavigationContainer>
  );
}
```

### Thêm/Sửa Icon Tab

1. Tìm Material Design icon name từ desktop (`web-admin/src/components/layout/Sidebar.tsx`)
2. Thêm vào `iconMapping.ts`:

```typescript
export const MATERIAL_ICON_MAP: Record<string, string> = {
  'my_new_icon': '🆕',  // Thêm dòng này
  // ...
};

export const TAB_ICONS: Record<string, string> = {
  'MyNewTab': 'my_new_icon',  // Và dòng này
  // ...
};
```

## Giải Pháp So Sánh

| Tiêu Chí | Bottom Tab (Hiện Tại) | Scrollable Tab | Drawer Menu |
|----------|----------------------|----------------|------------|
| **Gọn gàng** | ✅ | ✅ | ⭐ Tốt nhất |
| **Nhìn thấy tất cả tab** | ❌ | ✅ | ✅ |
| **Dùng icon desktop** | ✅ | ✅ | ✅ |
| **Dễ cài đặt** | ⭐ Tốt nhất | ✅ | ❌ |
| **Phù hợp mobile** | ✅ | ✅ | ⭐ Tốt nhất |

## Khuyến Nghị

**Hiện tại:** Dùng **Bottom Tab** (AppNavigator) vì:
- Tương thích React Navigation standard
- Dễ maintain
- Quen thuộc cho người dùng mobile

**Nếu muốn tốt hơn:**
- Thay sang **Scrollable Tab Bar** để hiển thị tất cả tab
- Hoặc tạo **Drawer Menu** cho tab phụ

## Danh Sách Icon Hiện Tại

```
Dashboard (📊) → 'dashboard'
Projects (📡) → 'cell_tower'
Tasks (📋) → 'checklist'
OfficeCosts (💼) → 'schedule'
Materials (📦) → 'warehouse'
Field (📷) → 'add_a_photo'
Personnel (👥) → 'groups'
ActivityLog (📜) → 'history'
Account (👤) → 'person'
```

## Tương Thích Với Desktop

Tất cả icon names (`dashboard`, `cell_tower`, v.v.) đều lấy từ desktop `Sidebar.tsx`, đảm bảo:
- Nhất quán giữa 2 nền tảng
- Dễ cập nhật khi desktop thay đổi
- Không có duplicated logic
