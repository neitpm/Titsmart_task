-- Phần 1: Tối ưu Composite Index DB 6 tháng, Dọn dẹp Log An toàn & Giám sát Dung lượng
-- Chạy an toàn trên cả DB đã multi-tenant lẫn DB đang chuyển tiếp (kiểm tra bảng & cột tồn tại trước khi tạo index).

DO $$
DECLARE
  v_idx RECORD;
  v_col TEXT;
  v_all_cols_exist BOOLEAN;
BEGIN
  FOR v_idx IN
    SELECT * FROM (VALUES
      ('idx_tasks_comp_proj_status', 'tasks', ARRAY['company_id', 'project_code', 'status'], 'company_id, project_code, status'),
      ('idx_expenses_comp_proj_date', 'expenses', ARRAY['company_id', 'project_code', 'date'], 'company_id, project_code, date DESC'),
      ('idx_attendance_comp_user_checkin', 'attendance_logs', ARRAY['company_id', 'user_id', 'check_in_time'], 'company_id, user_id, check_in_time DESC'),
      ('idx_attendance_comp_checkin', 'attendance_logs', ARRAY['company_id', 'check_in_time'], 'company_id, check_in_time DESC'),
      ('idx_activity_logs_comp_icon_ts', 'activity_logs', ARRAY['company_id', 'icon', 'timestamp'], 'company_id, icon, timestamp DESC'),
      ('idx_activity_logs_comp_user_ts', 'activity_logs', ARRAY['company_id', 'user', 'timestamp'], 'company_id, "user", timestamp DESC'),
      ('idx_notifications_comp_ts', 'notifications', ARRAY['company_id', 'timestamp'], 'company_id, timestamp DESC'),
      ('idx_inv_tx_comp_source_created', 'inventory_transactions', ARRAY['company_id', 'source_or_project', 'created_at'], 'company_id, source_or_project, created_at DESC'),
      ('idx_fund_req_comp_proj_status_created', 'fund_requests', ARRAY['company_id', 'project_code', 'status', 'created_at'], 'company_id, project_code, status, created_at DESC'),
      ('idx_purchase_req_comp_proj_status_created', 'purchase_requests', ARRAY['company_id', 'project_code', 'status', 'created_at'], 'company_id, project_code, status, created_at DESC'),
      ('idx_field_logs_comp_proj_created', 'field_logs', ARRAY['company_id', 'project_code', 'created_at'], 'company_id, project_code, created_at DESC'),
      ('idx_doc_tracks_comp_proj', 'document_tracks', ARRAY['company_id', 'project_code'], 'company_id, project_code'),
      ('idx_labor_payrolls_comp_proj', 'labor_payrolls', ARRAY['company_id', 'project_code'], 'company_id, project_code')
    ) AS t(idx_name, tbl_name, req_cols, cols_sql)
  LOOP
    IF to_regclass(format('public.%I', v_idx.tbl_name)) IS NULL THEN
      CONTINUE;
    END IF;

    v_all_cols_exist := TRUE;
    FOREACH v_col IN ARRAY v_idx.req_cols LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = v_idx.tbl_name
          AND column_name = v_col
      ) THEN
        v_all_cols_exist := FALSE;
        EXIT;
      END IF;
    END LOOP;

    IF v_all_cols_exist THEN
      EXECUTE format(
        'CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)',
        v_idx.idx_name,
        v_idx.tbl_name,
        v_idx.cols_sql
      );
    END IF;
  END LOOP;
END $$;

-- Cập nhật thống kê Postgres Planner ngay sau khi tạo index
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'tasks',
    'expenses',
    'attendance_logs',
    'activity_logs',
    'notifications',
    'inventory_transactions',
    'fund_requests',
    'purchase_requests',
    'field_logs',
    'document_tracks',
    'labor_payrolls'
  ] LOOP
    IF to_regclass(format('public.%I', v_tbl)) IS NOT NULL THEN
      EXECUTE format('ANALYZE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;

-- Helper kiểm tra quyền Super Admin / Service Role cho các RPC hệ thống
CREATE OR REPLACE FUNCTION public.is_platform_admin_or_service()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN TRUE;
  END IF;

  IF auth.uid() IS NOT NULL AND to_regclass('public.platform_admins') IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.platform_admins
      WHERE auth_user_id = auth.uid()
        AND is_active = TRUE
    );
  END IF;

  RETURN FALSE;
END;
$$;

-- RPC Dọn dẹp log vận hành cũ an toàn (giữ tối thiểu 90 ngày, bảo vệ tuyệt đối bản ghi cấu hình & ký lương)
CREATE OR REPLACE FUNCTION public.cleanup_old_operational_logs(p_keep_days INTEGER DEFAULT 180)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_keep_days INTEGER := GREATEST(90, COALESCE(p_keep_days, 180));
  v_cutoff TIMESTAMPTZ := now() - make_interval(days => v_keep_days);
  v_deleted_notifications INTEGER := 0;
  v_deleted_webhooks INTEGER := 0;
  v_deleted_activity_logs INTEGER := 0;
BEGIN
  IF NOT public.is_platform_admin_or_service() THEN
    RAISE EXCEPTION 'Permission denied: platform admin required' USING ERRCODE = '42501';
  END IF;

  IF to_regclass('public.notifications') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'timestamp'
    ) THEN
      DELETE FROM public.notifications
      WHERE "timestamp" IS NOT NULL
        AND NULLIF(TRIM("timestamp"::text), '') IS NOT NULL
        AND "timestamp"::timestamptz < v_cutoff;
      GET DIAGNOSTICS v_deleted_notifications = ROW_COUNT;
    ELSIF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'created_at'
    ) THEN
      DELETE FROM public.notifications
      WHERE created_at < v_cutoff;
      GET DIAGNOSTICS v_deleted_notifications = ROW_COUNT;
    END IF;
  END IF;

  IF to_regclass('public.payment_webhook_logs') IS NOT NULL THEN
    DELETE FROM public.payment_webhook_logs
    WHERE created_at < v_cutoff;
    GET DIAGNOSTICS v_deleted_webhooks = ROW_COUNT;
  END IF;

  IF to_regclass('public.activity_logs') IS NOT NULL THEN
    DELETE FROM public.activity_logs
    WHERE COALESCE(icon, '') NOT IN (
      'COMPANY_APP_SETTINGS',
      'ROLE_LEVELS_CONFIG',
      'PAYROLL_CONFIRMATION',
      'DEVICE_PUSH_TOKEN'
    )
      AND "timestamp" IS NOT NULL
      AND NULLIF(TRIM("timestamp"::text), '') IS NOT NULL
      AND "timestamp"::timestamptz < v_cutoff;
    GET DIAGNOSTICS v_deleted_activity_logs = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'keep_days', v_keep_days,
    'cutoff', v_cutoff,
    'deleted_notifications', v_deleted_notifications,
    'deleted_webhook_logs', v_deleted_webhooks,
    'deleted_activity_logs', v_deleted_activity_logs,
    'total_deleted', v_deleted_notifications + v_deleted_webhooks + v_deleted_activity_logs
  );
END;
$$;

-- RPC Thống kê sức khỏe Database & Dung lượng Storage theo bucket
CREATE OR REPLACE FUNCTION public.get_platform_db_health()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tables JSONB := '[]'::jsonb;
  v_storage JSONB := '[]'::jsonb;
  v_total_db_mb NUMERIC := 0;
  v_total_storage_mb NUMERIC := 0;
BEGIN
  IF NOT public.is_platform_admin_or_service() THEN
    RAISE EXCEPTION 'Permission denied: platform admin required' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(t_row ORDER BY t_row.total_bytes DESC),
    '[]'::jsonb
  )
  INTO v_tables
  FROM (
    SELECT
      relname AS table_name,
      GREATEST(COALESCE(n_live_tup, 0), 0)::bigint AS row_estimate,
      pg_total_relation_size(relid)::bigint AS total_bytes,
      ROUND((pg_total_relation_size(relid) / 1048576.0)::numeric, 2) AS total_mb
    FROM pg_stat_user_tables
    WHERE schemaname = 'public'
    ORDER BY pg_total_relation_size(relid) DESC
    LIMIT 12
  ) t_row;

  SELECT COALESCE(
    ROUND((SUM(pg_total_relation_size(relid)) / 1048576.0)::numeric, 2),
    0
  )
  INTO v_total_db_mb
  FROM pg_stat_user_tables
  WHERE schemaname = 'public';

  IF to_regclass('storage.objects') IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(s_row ORDER BY s_row.total_bytes DESC),
      '[]'::jsonb
    )
    INTO v_storage
    FROM (
      SELECT
        COALESCE(bucket_id, 'default') AS bucket_id,
        COUNT(*)::bigint AS file_count,
        COALESCE(SUM(COALESCE((metadata->>'size')::bigint, 0)), 0)::bigint AS total_bytes,
        ROUND((COALESCE(SUM(COALESCE((metadata->>'size')::bigint, 0)), 0) / 1048576.0)::numeric, 2) AS total_mb
      FROM storage.objects
      GROUP BY bucket_id
      ORDER BY total_bytes DESC
    ) s_row;

    SELECT COALESCE(
      ROUND((SUM(COALESCE((metadata->>'size')::bigint, 0)) / 1048576.0)::numeric, 2),
      0
    )
    INTO v_total_storage_mb
    FROM storage.objects;
  END IF;

  RETURN jsonb_build_object(
    'tables', v_tables,
    'storage', v_storage,
    'total_db_mb', v_total_db_mb,
    'total_storage_mb', v_total_storage_mb,
    'generated_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin_or_service() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cleanup_old_operational_logs(INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_platform_db_health() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.cleanup_old_operational_logs(INTEGER) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_platform_db_health() TO authenticated, service_role;
