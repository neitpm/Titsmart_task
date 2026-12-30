#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# TITSMART / XD SAAs — MIGRATE DATABASE FROM SUPABASE CLOUD TO VPS POSTGRES
# Sử dụng:
#   SOURCE_DATABASE_URL="postgresql://..." \
#   TARGET_DATABASE_URL="postgresql://postgres:...@127.0.0.1:54322/postgres" \
#   bash scripts/selfhost/migrate_db.sh [--dry-run] [--yes]
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
MIGRATIONS_DIR="${MIGRATIONS_DIR:-${ROOT_DIR}/supabase/migrations}"
WORK_DIR="${WORK_DIR:-/tmp/titsmart_db_migrate_$(date +%Y%m%d_%H%M%S)}"
DRY_RUN=false
AUTO_YES=false

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    --yes|-y) AUTO_YES=true ;;
    *)
      echo "Tham số không hợp lệ: $arg" >&2
      echo "Hỗ trợ: --dry-run, --yes" >&2
      exit 1
      ;;
  esac
done

for bin in pg_dump psql; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "Lỗi: Thiếu lệnh '$bin'. Hãy cài đặt postgresql-client trước." >&2
    exit 1
  fi
done

: "${SOURCE_DATABASE_URL:?Thiếu biến môi trường SOURCE_DATABASE_URL (Cloud DB URI)}"
: "${TARGET_DATABASE_URL:?Thiếu biến môi trường TARGET_DATABASE_URL (VPS DB URI)}"

echo "======================================================================"
echo " TITSMART DB MIGRATION (Cloud -> VPS Self-Hosted)"
echo "----------------------------------------------------------------------"
echo " Dry-run      : ${DRY_RUN}"
echo " Migrations   : ${MIGRATIONS_DIR}"
echo " Temp dump dir: ${WORK_DIR}"
echo "======================================================================"

echo "[1/5] Kiểm tra kết nối tới Source DB & Target DB..."
psql "${SOURCE_DATABASE_URL}" -Atqc "SELECT current_database(), count(*) FROM public.companies;" >/dev/null
psql "${TARGET_DATABASE_URL}" -Atqc "SELECT current_database(), version();" >/dev/null
echo "  -> Kết nối cả Source và Target thành công."

SRC_STATS="$(psql "${SOURCE_DATABASE_URL}" -Atqc "
  SELECT 'companies=' || (SELECT count(*) FROM public.companies)
      || ', engineers=' || (SELECT count(*) FROM public.engineers)
      || ', tasks=' || (SELECT count(*) FROM public.tasks)
      || ', expenses=' || (SELECT count(*) FROM public.expenses)
      || ', auth_users=' || (SELECT count(*) FROM auth.users)
      || ', storage_objects=' || (SELECT count(*) FROM storage.objects);
")"
echo "  -> Thống kê Source DB: ${SRC_STATS}"

if [[ "${DRY_RUN}" == "true" ]]; then
  echo "[DRY-RUN] Không thực thi dump/restore. Thoát an toàn."
  exit 0
fi

if [[ "${AUTO_YES}" != "true" ]]; then
  read -r -p "CẢNH BÁO: Quá trình restore sẽ ghi đè dữ liệu schema public/auth và storage metadata trên Target DB. Tiếp tục? [y/N] " confirm
  if [[ ! "${confirm}" =~ ^[Yy]$ ]]; then
    echo "Đã hủy thao tác."
    exit 0
  fi
fi

mkdir -p "${WORK_DIR}"
AUTH_PUBLIC_DUMP="${WORK_DIR}/01_auth_and_public.sql"
STORAGE_DATA_DUMP="${WORK_DIR}/02_storage_metadata.sql"

echo "[2/5] Dump schema + dữ liệu auth & public từ Cloud..."
pg_dump "${SOURCE_DATABASE_URL}" \
  --format=plain \
  --schema=auth \
  --schema=public \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --file="${AUTH_PUBLIC_DUMP}"

echo "[3/5] Dump dữ liệu metadata storage.buckets & storage.objects..."
pg_dump "${SOURCE_DATABASE_URL}" \
  --format=plain \
  --data-only \
  --table=storage.buckets \
  --table=storage.objects \
  --no-owner \
  --no-privileges \
  --file="${STORAGE_DATA_DUMP}"

echo "[4/5] Restore dữ liệu vào VPS Target DB..."
psql "${TARGET_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "SET session_replication_role = 'replica';" >/dev/null
psql "${TARGET_DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${AUTH_PUBLIC_DUMP}"
psql "${TARGET_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "
  TRUNCATE TABLE storage.objects, storage.buckets RESTART IDENTITY CASCADE;
"
psql "${TARGET_DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${STORAGE_DATA_DUMP}"
psql "${TARGET_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "SET session_replication_role = 'origin';" >/dev/null

echo "[5/5] Đồng bộ thống kê Planner (ANALYZE)..."
if [[ "${APPLY_LATEST_MIGRATIONS:-false}" == "true" && -d "${MIGRATIONS_DIR}" ]]; then
  echo "  -> Đang chạy bổ sung các file migration trong ${MIGRATIONS_DIR}..."
  for sql_file in $(find "${MIGRATIONS_DIR}" -maxdepth 1 -name '*.sql' | sort); do
    echo "     + Applying $(basename "${sql_file}")"
    psql "${TARGET_DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${sql_file}"
  done
fi

psql "${TARGET_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "ANALYZE;"

DST_STATS="$(psql "${TARGET_DATABASE_URL}" -Atqc "
  SELECT 'companies=' || (SELECT count(*) FROM public.companies)
      || ', engineers=' || (SELECT count(*) FROM public.engineers)
      || ', tasks=' || (SELECT count(*) FROM public.tasks)
      || ', expenses=' || (SELECT count(*) FROM public.expenses)
      || ', auth_users=' || (SELECT count(*) FROM auth.users)
      || ', storage_objects=' || (SELECT count(*) FROM storage.objects);
")"

echo "======================================================================"
echo " HOÀN TẤT MIGRATE DB!"
echo " Source: ${SRC_STATS}"
echo " Target: ${DST_STATS}"
echo " File dump tạm giữ tại: ${WORK_DIR} (xóa sau khi đã nghiệm thu xong)"
echo "======================================================================"
