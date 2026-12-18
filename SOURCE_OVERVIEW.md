# Hệ Thống Quản Lý Công Việc - Tổng Quan Source Code

**Tên Dự Án**: TITSMART Project Manager (Hệ Thống Quản Lý Công Việc Công Trình)  
**Phiên Bản**: 3.8+ (Backend) / 3.9.186+ (Web-Admin)  
**Tech Stack**: Node.js + Express + TypeScript + React + PostgreSQL + Prisma ORM

---

## 1. CẤU TRÚC DỰ ÁN

### 1.1 Cấu Trúc Thư Mục Chính

```
HỆ THỐNG QUẢN LÝ CÔNG VIỆC-web-app-titsmart/
├── backend/                    # API Server (Express + TypeScript)
├── web-admin/                  # Giao Diện Web Admin (React + Vite)
├── mobile-app/                 # Ứng Dụng Mobile (React Native Capacitor)
├── database/                   # Migration & Seed Scripts
├── docs/                        # Tài Liệu & Yêu Cầu
├── import-excel/              # Mapping & Import Excel
├── storage/                     # Thư Mục Lưu File Upload
├── ARCHITECTURE.md            # Kiến Trúc Microservices Chi Tiết
├── PROJECT_STRUCTURE.md       # Mô Tả Cấu Trúc Dự Án
├── SERVICE_BOUNDARIES.md      # Ranh Giới Các Service
├── DATA_OWNERSHIP.md          # Phân Quyền Sở Hữu Dữ Liệu
└── README.md                   # Hướng Dẫn Chung
```

### 1.2 Thành Phần Chính

| Thành Phần | Mô Tả | Công Nghệ |
|-----------|--------|-----------|
| **Backend** | RESTful API, Xác thực, Phân quyền, Nghiệp vụ | Express, Prisma, PostgreSQL |
| **Web Admin** | Giao diện web cho Admin/Manager/Procurement | React, Vite, TailwindCSS, Zustand |
| **Mobile App** | Ứng dụng di động cho quản lý & nhân viên | React, Capacitor, Vite |
| **Database** | PostgreSQL, Migration, Seed Data | Prisma, Node-pg |
| **Docs** | Yêu cầu, Workflow, API, UI Wireframe | Markdown |

---

## 2. BACKEND (PORT 3001)

### 2.1 Cấu Trúc

```
backend/
├── src/
│   ├── index.ts                    # Entry Point chính
│   ├── prismaClient.ts             # Prisma Client Instance
│   ├── controllers/                # Logic xử lý request
│   │   ├── projects.controller.ts
│   │   ├── tasks.controller.ts
│   │   ├── materials.controller.ts
│   │   ├── issues.controller.ts
│   │   ├── users.controller.ts
│   │   ├── accounting.controller.ts
│   │   └── ...
│   ├── routes/                     # API Routes
│   │   ├── projects.routes.ts
│   │   ├── tasks.routes.ts
│   │   ├── materials.routes.ts
│   │   ├── issues.routes.ts
│   │   ├── users.routes.ts
│   │   ├── accounting.routes.ts
│   │   ├── activityLogs.routes.ts
│   │   ├── fieldLogs.routes.ts
│   │   ├── upload.routes.ts
│   │   └── ...
│   ├── import-excel/               # Import Excel Utilities
│   ├── seed.ts                     # Khởi tạo dữ liệu mẫu
│   └── [utility scripts]           # check_db.ts, clear_db.ts, ...
├── prisma/
│   └── schema.prisma               # Định nghĩa schema database
├── package.json                    # Dependencies
└── tsconfig.json                   # TypeScript Config
```

### 2.2 Các API Endpoints Chính

| Route | Mô Tả |
|-------|-------|
| `/api/projects` | Quản lý dự án (GET/POST/PUT/DELETE) |
| `/api/tasks` | Quản lý công việc (GET/POST/PUT/DELETE) |
| `/api/materials` | Quản lý vật tư (GET/POST/PUT/DELETE) |
| `/api/issues` | Quản lý sự cố (GET/POST/PUT/DELETE) |
| `/api/users` | Quản lý người dùng |
| `/api/accounting` | Quản lý tài chính |
| `/api/activity-logs` | Nhật ký hoạt động |
| `/api/field-logs` | Nhật ký công trường |
| `/api/upload` | Upload file |
| `/uploads` | Static file serving |
| `/health` | Health check endpoint |

### 2.3 Dependencies Chính

```json
{
  "@prisma/adapter-pg": "^7.9.0",
  "@prisma/client": "^7.9.0",
  "express": "^5.2.1",
  "cors": "^2.8.6",
  "dotenv": "^17.4.2",
  "pg": "^8.22.0",
  "multer": "^2.2.0",        // File upload
  "web-push": "^3.6.7",      // Push notifications
  "xlsx": "^0.18.5"          // Excel handling
}
```

### 2.4 Khởi Chạy

```bash
cd backend
npm install
npm run dev      # Chạy development server (tsx hot-reload)
```

---

## 3. DATABASE SCHEMA (PostgreSQL)

### 3.1 Các Model Chính

#### Project (Dự Án)
- **id**: UUID (PK)
- **code**: Mã dự án (Unique)
- **name**: Tên dự án
- **location**: Địa điểm
- **status**: Trạng thái (active, completed, suspended)
- **manager_id, manager_name**: Người quản lý
- **start_date, end_date**: Ngày bắt đầu, kết thúc
- **progress_percent**: Phần trăm tiến độ
- **total_tasks, completed_tasks**: Tổng & hoàn thành công việc
- **notes**: Ghi chú
- **created_at, updated_at**: Timestamps

#### Task (Công Việc)
- **id**: UUID (PK)
- **project_id**: FK to Project
- **code**: Mã công việc (Unique)
- **name**: Tên công việc
- **volume**: Khối lượng
- **unit**: Đơn vị
- **progress**: Tiến độ (%)
- **status**: Trạng thái (not_started, in_progress, completed)
- **priority**: Mức độ ưu tiên
- **assigned_engineer_id**: ID kỹ sư được giao
- **due_date**: Ngày hạn
- **parent_id**: FK self-reference (parent task - WBS)
- **created_at, updated_at**: Timestamps

#### Material (Vật Tư)
- **id**: UUID (PK)
- **project_id, task_id**: FK to Project, Task
- **code**: Mã vật tư (Unique)
- **name, english_name**: Tên
- **volume**: Khối lượng
- **unit**: Đơn vị
- **unit_price**: Đơn giá
- **status**: Trạng thái
- **supplier**: Nhà cung cấp
- **initial_stock, current_stock**: Tồn kho
- **total_import, total_export**: Nhập/xuất tổng
- **category**: Phân loại

#### Issue (Sự Cố)
- **id**: UUID (PK)
- **project_id, task_id**: FK to Project, Task
- **incident_code**: Mã sự cố (Unique)
- **title**: Tiêu đề
- **location**: Địa điểm
- **description**: Mô tả chi tiết
- **reported_by_id, reported_by_name**: Người báo cáo
- **status**: Trạng thái (open, in_progress, resolved, closed)
- **priority**: Mức độ ưu tiên
- **photo_url**: URL ảnh
- **created_at, updated_at**: Timestamps

#### ProgressUpdate (Cập Nhật Tiến Độ)
- **id**: UUID (PK)
- **task_id**: FK to Task
- **user_id**: FK to User
- **progress**: Phần trăm tiến độ
- **status**: Trạng thái
- **note**: Ghi chú
- **recorded_at, created_at**: Timestamps

#### InventoryTransaction (Giao Dịch Kho)
- **id**: UUID (PK)
- **material_id**: FK to Material
- **project_id**: FK to Project
- **type**: inventory_transaction_type (import, export, adjustment)
- **transaction_date**: Ngày giao dịch
- **quantity**: Số lượng
- **receiver_name**: Tên người nhận
- **created_by**: FK to User
- **notes**: Ghi chú

#### LaborPayroll (Bảng Lương Công Nhân)
- **id**: UUID (PK)
- **project_id**: FK to Project
- **payroll_date**: Ngày bảng lương
- **worker_name**: Tên công nhân
- **quantity**: Khối lượng
- **unit_price**: Đơn giá
- **total_amount**: Tổng tiền
- **bank_account**: Tài khoản ngân hàng
- **payment_status**: Trạng thái thanh toán
- **id_card_front_url, id_card_back_url**: CCCD

#### Các Model Khác
- **ProjectMember**: Thành viên dự án
- **TaskAssignment**: Giao việc cho người dùng
- **IssueComment**: Bình luận sự cố
- **Attachment**: Tệp đính kèm
- **Notification**: Thông báo
- **ActivityLog**: Nhật ký hoạt động
- **FieldLog**: Nhật ký công trường
- **DocumentTrack**: Theo dõi tài liệu

### 3.2 Enum Types

```
task_status: 'not_started' | 'in_progress' | 'completed' | 'on_hold'
inventory_transaction_type: 'import' | 'export' | 'adjustment'
attachment_owner_type: 'project' | 'task' | 'issue'
notification_type: 'system' | 'assignment' | 'update' | 'alert'
```

---

## 4. WEB ADMIN (React + Vite)

### 4.1 Cấu Trúc

```
web-admin/
├── src/
│   ├── App.tsx                    # Root component
│   ├── components/
│   │   ├── common/                # Common UI components
│   │   ├── dashboard/             # Dashboard components
│   │   ├── projects/              # Project management components
│   │   ├── tasks/                 # Task management components
│   │   ├── materials/             # Material management components
│   │   ├── issues/                # Issue management components
│   │   ├── reports/               # Report components
│   │   ├── attendance/            # Attendance tracking
│   │   ├── funding/               # Fund management
│   │   ├── layout/                # Layout components
│   │   └── ...
│   ├── pages/                     # Page-level components
│   ├── features/                  # Feature-specific logic
│   ├── services/                  # API services
│   ├── store/                     # State management (Zustand)
│   ├── styles/                    # CSS/Tailwind
│   └── ...
├── vite.config.ts                # Vite config
├── vite.config.mobile.ts         # Mobile build config
├── tailwind.config.js            # TailwindCSS config
├── postcss.config.js             # PostCSS config
├── package.json                  # Dependencies
└── .env.* files                  # Environment configs
```

### 4.2 Dependencies Chính

```json
{
  "react": "^18.2.0",
  "react-dom": "^18.2.0",
  "react-router-dom": "^6.22.3",
  "@tanstack/react-query": "^5.28.9",   // Data fetching
  "axios": "^1.18.1",                    // HTTP client
  "zustand": "^4.5.2",                   // State management
  "tailwindcss": "^3.4.1",              // CSS utility
  "lucide-react": "^0.359.0",           // Icons
  "recharts": "^2.12.3",                // Charts
  "exceljs": "^4.4.0",                  // Excel generation
  "jspdf": "^2.5.1",                    // PDF generation
  "html2canvas": "^1.4.1",              // HTML to image
  "docx": "^9.7.1",                     // Word document
  "tesseract.js": "^7.0.0",             // OCR
  "@supabase/supabase-js": "^2.114.0"  // Backend services
}
```

### 4.3 Build Scripts

```bash
npm run dev              # Development with hot reload
npm run dev:web         # Web-only development
npm run build           # Production build
npm run build:mobile    # Mobile build (Capacitor)
npm run build:electron  # Electron desktop app
npm run publish:win     # Publish Windows executable
```

---

## 5. MOBILE APP (React Native Capacitor)

### 5.1 Cấu Trúc

```
mobile-app/
├── src/
│   ├── assets/                    # Images, icons, fonts
│   ├── components/                # Reusable components
│   ├── screens/                   # Screen components
│   │   ├── tasks/
│   │   ├── materials/
│   │   ├── issues/
│   │   └── ...
│   ├── services/                  # API & local storage
│   ├── store/                     # State management
│   └── ...
├── capacitor.config.ts           # Capacitor config
└── android/, ios/                # Native builds
```

### 5.2 Capabilities (Capacitor Plugins)

- **Geolocation**: GPS tracking
- **Filesystem**: Local file access
- **Camera**: Photo capture
- **Local Notifications**: Push notifications
- **Preferences**: Local storage
- **Share**: File sharing

---

## 6. KIẾN TRÚC MICROSERVICES (PLANNED)

### 6.1 10 Services Được Lên Kế Hoạch

| Port | Service | Mô Tả |
|------|---------|-------|
| 9000 | API Gateway | Reverse proxy, JWT auth, rate limiting |
| 9001 | Auth Service | Đăng nhập, JWT, RBAC |
| 9002 | Tenant Service | Quản lý công ty (Multi-tenant) |
| 9003 | Entitlement Service | Quản lý gói thuê bao |
| 9004 | Project Service | Quản lý dự án |
| 9005 | Task Service | Quản lý công việc |
| 9006 | Finance Service | Quản lý tài chính, dự toán |
| 9007 | HR Service | Quản lý nhân sự |
| 9008 | Document Service | Quản lý tài liệu |
| 9009 | Notification Service | Thông báo, webhook |

### 6.2 Event Bus (Asynchronous)

- `company.created`: Khởi tạo branding mặc định
- `user.created`: Gửi email kích hoạt
- `module.enabled/expired`: Cập nhật quyền
- `task.assigned`: Gửi thông báo
- `task.completed`: Kích hoạt luồng nghiệm thu
- `expense.submitted`: Gửi duyệt chi
- `expense.approved`: Tạo phiếu chi quỹ

---

## 7. PHÂN QUYỀN & MULTI-TENANT ISOLATION

### 7.1 Nguyên Tắc Cô Lập

- **Tất cả bảng có `company_id`** để phân biệt dữ liệu giữa các tenant
- **API Gateway** trích xuất `company_id` từ JWT → header `x-company-id`
- **Tất cả queries** bắt buộc: `WHERE company_id = ?`
- **Zero-Trust**: Không bao giờ tin client gửi `company_id` trong body

### 7.2 Vai Trò (Roles)

**Platform Roles**:
- `super_admin`: Quản trị viên platform

**Company Roles**:
- `company_admin`: Quản trị viên công ty
- `director`: Giám đốc dự án
- `chief_engineer`: Chỉ huy trưởng
- `engineer`: Kỹ sư
- `accountant`: Kế toán
- `user`: Người dùng thường

---

## 8. FILE UPLOAD & STORAGE

### 8.1 Cấu Hình

- **Thư mục**: `/storage/uploads/`
- **Served via**: `GET /uploads/:filename`
- **Handler**: Express static middleware
- **Multer**: Xử lý upload multi-part form

### 8.2 Các Loại File

- Hình ảnh sự cố (JPEG, PNG)
- Tài liệu hợp đồng (PDF)
- CCCD công nhân (JPEG)
- Excel import (XLSX)
- Report PDF/Word (DOCX)

---

## 9. ENVIRONMENT CONFIGURATION

### 9.1 Backend (.env)

```env
NODE_ENV=development
PORT=3001
DATABASE_URL=postgresql://user:password@localhost:5432/projectdb
CORS_ORIGIN=http://localhost:5173
JWT_SECRET=your-secret-key
JWT_EXPIRY=24h
UPLOAD_DIR=../../storage/uploads
```

### 9.2 Web Admin (.env.development, .env.production)

```env
VITE_API_BASE_URL=http://localhost:3001
VITE_JWT_TOKEN=token_from_local_storage
WEB_ONLY=true  # For web-only build
```

---

## 10. WORKFLOW & DATA FLOW

### 10.1 Quy Trình Giao Việc

1. Manager tạo Task trong web-admin
2. Frontend POST `/api/tasks` + `/api/tasks/:id/assign`
3. Backend ghi vào DB Task + TaskAssignment
4. Event bus: `task.assigned` → trigger notification
5. Mobile app nhận notification → hiển thị task mới
6. Engineer chọn task → update progress
7. Progress update stored → impact project progress_percent

### 10.2 Quy Trình Xử Lý Sự Cố

1. Field staff report Issue (photo + description)
2. POST `/api/issues` → mobile app
3. Backend lưu Issue record
4. Event: `issue.created` → notify manager
5. Manager review → assign to engineer → update directive
6. Engineer resolve → POST comment + photo → update status
7. Manager approve → Issue closed

### 10.3 Quy Trình Quản Lý Vật Tư

1. Manager import Material list từ Excel
2. POST `/api/materials/bulk-import`
3. System tạo Material records
4. Field staff nhập xuất (InventoryTransaction)
5. System auto-update current_stock
6. Report: Material consumption vs plan

---

## 11. CÔNG NGHỆ & DEPENDENCIES

### 11.1 Backend Stack
- **Framework**: Express.js
- **Language**: TypeScript
- **ORM**: Prisma
- **Database**: PostgreSQL
- **Auth**: JWT + bcryptjs
- **File Upload**: Multer
- **Notifications**: Web-Push

### 11.2 Frontend Stack
- **Framework**: React 18
- **Build Tool**: Vite
- **Routing**: React Router v6
- **State**: Zustand + TanStack Query
- **Styling**: TailwindCSS
- **UI Icons**: Lucide React
- **Charts**: Recharts
- **Export**: ExcelJS, jsPDF, Docx

### 11.3 Mobile Stack
- **Framework**: React (Vite build)
- **Mobile Runtime**: Capacitor
- **Target**: Android, iOS
- **Desktop**: Electron

### 11.4 DevOps
- **Containerization**: Docker + docker-compose
- **Local Dev**: WSL PostgreSQL
- **Environment**: .env configuration

---

## 12. QUICK START

### 12.1 Khởi Chạy Backend

```bash
cd backend
npm install
npm run dev
# Server runs on http://localhost:3001
# Health check: http://localhost:3001/health
```

### 12.2 Khởi Chạy Web Admin

```bash
cd web-admin
npm install
npm run dev:web      # Web-only mode
# App runs on http://localhost:5173
```

### 12.3 Khởi Chạy Database

```bash
cd backend
npx prisma migrate dev    # Run migrations
npx prisma db seed        # Seed initial data
npx prisma studio        # Open Prisma Studio UI
```

---

## 13. TRANG THÁI DỰ ÁN

### 13.1 Phase Hiện Tại (Phase 1)

✅ Thiết kế kiến trúc microservices  
✅ Phân chia service boundaries & data ownership  
✅ Xây dựng skeleton API & routes  
✅ Database schema design  
✅ React web UI framework  
✅ Docker local environment  

### 13.2 Phase Tiếp Theo (Phase 2-4)

🔄 Hoàn thiện logic nghiệp vụ  
🔄 Implement API Gateway  
🔄 Multi-tenant isolation  
🔄 Event bus & async processing  
🔄 Push notifications  
🔄 Telemetry & monitoring  

---

## 14. QUAN TRỌNG

- **Multi-tenant**: Luôn kiểm tra `company_id` từ JWT, không tin client
- **Data Ownership**: Service A chỉ truy cập table của A qua API
- **API Consistency**: Tất cả endpoint trả về dạng `{ data, error }`
- **Security**: Mã hóa password, validate input, sanitize output
- **Logging**: Ghi nhật ký tất cả activity thay đổi

---

## 15. LIÊN HỆ & SUPPORT

- **Repository**: Titsmart_task (GitHub)
- **Build Tool**: Electron Builder (Desktop)
- **Mobile Build**: Capacitor CLI + Android Studio
- **Database Tool**: Prisma Studio
- **API Testing**: Postman/Insomnia

---

**Last Updated**: 2024  
**Version**: 3.8+ (Backend) / 3.9.186+ (Web-Admin)
