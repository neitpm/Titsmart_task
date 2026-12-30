#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# TITSMART / XD SAAs — BACKUP TỰ ĐỘNG HẰNG NGÀY TRÊN VPS (02:00 SÁNG)
# Crontab mẫu:
#   0 2 * * * BACKUP_DIR=/opt/titsmart/backups TARGET_DATABASE_URL="postgresql://..." STORAGE_VOLUME_DIR=/opt/titsmart/app/deploy/selfhost/volumes/storage /opt/titsmart/app/scripts/selfhost/backup_daily.sh >> /var/log/titsmart-backup.log 2>&1
# ==============================================================================

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_DIR="${BACKUP_DIR:-/opt/titsmart/backups}"
DB_CONTAINER="${DB_CONTAINER:-titsmart-supabase-db}"
TARGET_DATABASE_URL="${TARGET_DATABASE_URL:-}"
STORAGE_VOLUME_DIR="${STORAGE_VOLUME_DIR:-/opt/titsmart/app/deploy/selfhost/volumes/storage}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

# Tùy chọn đồng bộ ra ngoài VPS qua rclone (VD: "r2:titsmart-backups" hoặc "gdrive:titsmart-backups")
RCLONE_REMOTE="${RCLONE_REMOTE:-}"

DB_BACKUP_DIR="${BACKUP_DIR}/db"
STORAGE_SNAPSHOT_DIR="${BACKUP_DIR}/storage_latest"
STORAGE_ARCHIVES_DIR="${BACKUP_DIR}/storage_archives"

mkdir -p "${DB_BACKUP_DIR}" "${STORAGE_SNAPSHOT_DIR}" "${STORAGE_ARCHIVES_DIR}"

DB_DUMP_FILE="${DB_BACKUP_DIR}/titsmart_db_${TIMESTAMP}.sql.gz"
echo "[${TIMESTAMP}] Bắt đầu backup daily (retention=${RETENTION_DAYS} ngày)..."

# 1. Backup toàn bộ PostgreSQL DB -> nén .sql.gz + checksum
if [[ -n "${TARGET_DATABASE_URL}" ]]; then
  if ! command -v pg_dump >/dev/null 2>&1; then
    echo "Lỗi: Thiếu pg_dump trên host để kết nối TARGET_DATABASE_URL." >&2
    exit 1
  fi
  pg_dump "${TARGET_DATABASE_URL}" --clean --if-exists --no-owner | gzip -9 > "${DB_DUMP_FILE}"
else
  docker exec "${DB_CONTAINER}" pg_dumpall -U postgres --clean --if-exists | gzip -9 > "${DB_DUMP_FILE}"
fi

sha256sum "${DB_DUMP_FILE}" > "${DB_DUMP_FILE}.sha256"
echo "  -> Đã tạo DB dump: ${DB_DUMP_FILE} ($(du -h "${DB_DUMP_FILE}" | cut -f1))"

# 2. Đồng bộ Storage volume (bảo toàn ảnh/PDF/UNC)
if [[ -d "${STORAGE_VOLUME_DIR}" ]]; then
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete "${STORAGE_VOLUME_DIR}/" "${STORAGE_SNAPSHOT_DIR}/"
    echo "  -> Đã rsync Storage volume vào ${STORAGE_SNAPSHOT_DIR}"
  else
    STORAGE_TAR="${STORAGE_ARCHIVES_DIR}/storage_${TIMESTAMP}.tar.gz"
    tar -czf "${STORAGE_TAR}" -C "${STORAGE_VOLUME_DIR}" .
    echo "  -> Đã nén Storage volume: ${STORAGE_TAR}"
  fi
else
  echo "  -> Cảnh báo: Không tìm thấy STORAGE_VOLUME_DIR=${STORAGE_VOLUME_DIR}, bỏ qua backup file."
fi

# 3. Đẩy bản backup ra ngoài VPS bằng rclone nếu đã cấu hình
if [[ -n "${RCLONE_REMOTE}" ]]; then
  if command -v rclone >/dev/null 2>&1; then
    echo "  -> Đang đồng bộ lên remote '${RCLONE_REMOTE}'..."
    rclone copy "${DB_DUMP_FILE}" "${RCLONE_REMOTE}/db/"
    rclone copy "${DB_DUMP_FILE}.sha256" "${RCLONE_REMOTE}/db/"
    rclone sync "${STORAGE_SNAPSHOT_DIR}" "${RCLONE_REMOTE}/storage/"
    echo "  -> Đồng bộ remote thành công."
  else
    echo "  -> Cảnh báo: Đã đặt RCLONE_REMOTE nhưng chưa cài rclone trên VPS."
  fi
fi

# 4. Dọn bản backup local cũ hơn RETENTION_DAYS (mặc định 14 ngày)
find "${DB_BACKUP_DIR}" -type f \( -name "*.sql.gz" -o -name "*.sha256" \) -mtime "+${RETENTION_DAYS}" -delete
find "${STORAGE_ARCHIVES_DIR}" -type f -name "*.tar.gz" -mtime "+${RETENTION_DAYS}" -delete

echo "[$(date +%Y%m%d_%H%M%S)] Hoàn tất backup daily!"
