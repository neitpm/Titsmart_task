# Hướng dẫn Triển khai Hệ thống TITSMART & XD SAAs lên VPS Riêng (Self-Hosted)

Tài liệu này hướng dẫn từng bước chuyển toàn bộ hệ thống (`web-admin`, `platform-admin` / **XD SAAs**, PostgreSQL, Storage ~1.14 GB và 7 Edge Functions) từ Supabase Cloud sang **VPS Ubuntu riêng** mà không mất dữ liệu.

---

## 0. Yêu cầu Hạ tầng & DNS

- **VPS đề nghị:** Ubuntu 22.04 / 24.04 LTS, tối thiểu **4 vCPU · 8 GB RAM · 80 GB NVMe SSD** (tăng thêm dung lượng đĩa theo nhu cầu Storage).
- **Trỏ 3 DNS A Record về IP VPS:**
  - `app.<domain>` -> `web-admin` (Ứng dụng Công ty & Admin `/admin`)
  - `xdsaas.<domain>` -> `platform-admin` (**XD SAAs** Super Admin Portal)
  - `api.<domain>` -> Supabase Kong API Gateway (`127.0.0.1:8000`)

---

## 1. Cài đặt Công cụ trên VPS

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl jq postgresql-client nginx certbot python3-certbot-nginx rclone

# Cài Docker Engine + Docker Compose v2
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER

# Cài Node.js 20 LTS (để build frontend & chạy script di chuyển Storage)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

---

## 2. Clone Source Code & Cấu hình Supabase Self-Hosted

```bash
sudo mkdir -p /opt/titsmart /var/www/titsmart
sudo chown -R $USER:$USER /opt/titsmart /var/www/titsmart
git clone <URL_REPO_CUA_BAN> /opt/titsmart/app
cd /opt/titsmart/app
```

1. Tạo file môi trường Docker từ mẫu:
   ```bash
   cp deploy/selfhost/.env.docker.example deploy/selfhost/.env
   ```
2. Sinh mới `POSTGRES_PASSWORD`, `JWT_SECRET` (>= 32 ký tự), `PG_META_CRYPTO_KEY`, `SECRET_KEY_BASE`, `VAULT_ENC_KEY`, `CRON_SECRET`, `SEPAY_WEBHOOK_SECRET`.
3. Tạo 2 JWT `ANON_KEY` và `SERVICE_ROLE_KEY` ký bằng `JWT_SECRET` mới (payload `{"role":"anon","iss":"supabase","iat":...,"exp":...}` và `{"role":"service_role",...}`), điền vào `deploy/selfhost/.env`.
4. Khởi chạy hạ tầng Supabase trên VPS:
   ```bash
   cd /opt/titsmart/app/deploy/selfhost
   docker compose --env-file .env up -d
   docker compose ps
   ```
   Kiểm tra tất cả container (`db`, `kong`, `auth`, `rest`, `realtime`, `storage`, `imgproxy`, `meta`, `functions`, `studio`) đều `running` / `healthy`.

---

## 3. Di chuyển Database từ Supabase Cloud sang VPS

1. Chạy dry-run trước để kiểm tra kết nối:
   ```bash
   cd /opt/titsmart/app
   chmod +x scripts/selfhost/*.sh

   SOURCE_DATABASE_URL="postgresql://postgres.<ref>:<cloud_pass>@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres" \
   TARGET_DATABASE_URL="postgresql://postgres:<vps_pass>@127.0.0.1:54322/postgres" \
   bash scripts/selfhost/migrate_db.sh --dry-run
   ```
2. Thực thi di chuyển dữ liệu (`auth`, `public`, `storage.buckets`, `storage.objects`) + chạy migration mới nhất + `ANALYZE`:
   ```bash
   SOURCE_DATABASE_URL="..." \
   TARGET_DATABASE_URL="postgresql://postgres:<vps_pass>@127.0.0.1:54322/postgres" \
   bash scripts/selfhost/migrate_db.sh
   ```

---

## 4. Di chuyển Toàn bộ File Storage (~1.14 GB)

1. Cài phụ thuộc tại `web-admin` (nếu chưa có `@supabase/supabase-js`) hoặc chạy với `NODE_PATH`:
   ```bash
   cd /opt/titsmart/app
   npm --prefix web-admin ci
   ```
2. Chạy thử `--dry-run` trước, sau đó chạy thật (script tự bỏ qua file đã tồn tại cùng kích thước):
   ```bash
   SOURCE_SUPABASE_URL="https://nvdonaaxbtqjfmxtlgzb.supabase.co" \
   SOURCE_SERVICE_ROLE_KEY="<CLOUD_SERVICE_ROLE_KEY>" \
   TARGET_SUPABASE_URL="http://127.0.0.1:8000" \
   TARGET_SERVICE_ROLE_KEY="<VPS_SERVICE_ROLE_KEY>" \
   NODE_PATH=/opt/titsmart/app/web-admin/node_modules \
   node scripts/selfhost/migrate_storage.mjs --dry-run

   # Chạy migrate thật:
   SOURCE_SUPABASE_URL="https://nvdonaaxbtqjfmxtlgzb.supabase.co" \
   SOURCE_SERVICE_ROLE_KEY="<CLOUD_SERVICE_ROLE_KEY>" \
   TARGET_SUPABASE_URL="http://127.0.0.1:8000" \
   TARGET_SERVICE_ROLE_KEY="<VPS_SERVICE_ROLE_KEY>" \
   NODE_PATH=/opt/titsmart/app/web-admin/node_modules \
   node scripts/selfhost/migrate_storage.mjs
   ```

---

## 5. Cập nhật Link Storage trong Database & Bật `pg_cron`

1. Mở `scripts/selfhost/rewrite_storage_urls.sql`, kiểm tra biến `v_old_prefix` và `v_new_prefix`:
   - Chạy lần 1 với `v_apply = false` (mặc định) để xem preview số bản ghi bị ảnh hưởng.
   - Đổi `v_apply = true` rồi chạy lại để thay `https://nvdonaaxbtqjfmxtlgzb.supabase.co/storage/` -> `https://api.<domain>/storage/`.
   ```bash
   psql "postgresql://postgres:<vps_pass>@127.0.0.1:54322/postgres" -f scripts/selfhost/rewrite_storage_urls.sql
   ```
2. Mở `scripts/selfhost/setup_pg_cron.sql`, điền `<DOMAIN>` (hoặc dùng `http://kong:8000` nội bộ) và `<CRON_SECRET>` trùng khớp với `.env`, sau đó chạy:
   ```bash
   psql "postgresql://postgres:<vps_pass>@127.0.0.1:54322/postgres" -f scripts/selfhost/setup_pg_cron.sql
   ```

---

## 6. Build Frontend (`web-admin/` & `platform-admin/`) và Cấu hình Nginx + SSL

1. Cấu hình biến môi trường Production trên VPS cho cả 2 app:
   ```bash
   cp web-admin/.env.selfhost.example web-admin/.env.production.local
   cp platform-admin/.env.selfhost.example platform-admin/.env.production.local
   # Sửa VITE_SUPABASE_URL=https://api.<domain> và VITE_SUPABASE_ANON_KEY=<VPS_ANON_KEY>
   ```
2. Build 2 bản web tĩnh:
   ```bash
   cd /opt/titsmart/app/web-admin && npm ci && npm run check
   cd /opt/titsmart/app/platform-admin && npm ci && npm run check

   rsync -a --delete /opt/titsmart/app/web-admin/dist/ /var/www/titsmart/web-admin/dist/
   rsync -a --delete /opt/titsmart/app/platform-admin/dist/ /var/www/titsmart/platform-admin/dist/
   ```
3. Cấu hình Nginx và SSL Let's Encrypt:
   ```bash
   sudo cp /opt/titsmart/app/deploy/selfhost/nginx.conf.example /etc/nginx/sites-available/titsmart.conf
   sudo sed -i 's/example.com/yourdomain.com/g' /etc/nginx/sites-available/titsmart.conf
   sudo ln -s /etc/nginx/sites-available/titsmart.conf /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx

   sudo certbot --nginx -d app.yourdomain.com -d xdsaas.yourdomain.com -d api.yourdomain.com
   ```

---

## 7. Bật Backup Tự động Hằng ngày (`02:00` sáng) & Kiểm tra Go-Live

1. Cấp lịch `crontab` chạy `backup_daily.sh`:
   ```bash
   crontab -e
   # Thêm dòng sau:
   0 2 * * * BACKUP_DIR=/opt/titsmart/backups TARGET_DATABASE_URL="postgresql://postgres:<vps_pass>@127.0.0.1:54322/postgres" STORAGE_VOLUME_DIR=/opt/titsmart/app/deploy/selfhost/volumes/storage RETENTION_DAYS=14 /opt/titsmart/app/scripts/selfhost/backup_daily.sh >> /var/log/titsmart-backup.log 2>&1
   ```
2. **Checklist nghiệm thu sau chuyển server:**
   - Truy cập `https://xdsaas.<domain>` -> Đăng nhập Super Admin -> vào `/billing` xác nhận Webhook URL hiển thị `https://api.<domain>/functions/v1/sepay-webhook` -> cập nhật URL này sang trang quản trị SePay.
   - Bấm thử **Sức khỏe Database & Storage** trên `/dashboard` của `xdsaas.<domain>`.
   - Truy cập `https://app.<domain>` -> Đăng nhập `admin` và tài khoản người dùng (`cuongtv`, ...), kiểm tra tải ảnh/PDF/UNC cũ trong Dự án & Chi phí, thử upload 1 ảnh mới và kiểm tra Realtime thông báo.
