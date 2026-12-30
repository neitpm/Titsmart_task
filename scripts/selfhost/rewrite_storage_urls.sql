-- ============================================================================
-- TITSMART / XD SAAs — REWRITE STORAGE PUBLIC URLs AFTER MIGRATING TO VPS
-- Thay tiền tố URL Supabase Cloud cũ -> Domain API của VPS Self-Hosted.
--
-- CÁCH CHẠY AN TOÀN:
--   Bước 1: Giữ nguyên `v_apply := false` (DRY-RUN) để xem số dòng khớp trên từng bảng.
--   Bước 2: Đổi `v_new_prefix` sang domain thật (`https://api.<domain>/storage/`),
--           đổi `v_apply := true`, rồi chạy lại qua psql:
--           psql "$TARGET_DATABASE_URL" -f scripts/selfhost/rewrite_storage_urls.sql
-- ============================================================================

DO $$
DECLARE
  v_old_prefix CONSTANT TEXT := 'https://nvdonaaxbtqjfmxtlgzb.supabase.co/storage/';
  v_new_prefix CONSTANT TEXT := 'https://api.example.com/storage/';
  v_apply      CONSTANT BOOLEAN := false; -- ĐỔI THÀNH true ĐỂ THỰC THI UPDATE THẬT

  rec RECORD;
  v_match_count BIGINT;
  v_updated_count BIGINT;
  v_total_matches BIGINT := 0;
  v_total_updated BIGINT := 0;
  v_sql TEXT;
BEGIN
  IF v_old_prefix = v_new_prefix THEN
    RAISE EXCEPTION 'v_old_prefix và v_new_prefix không được giống nhau';
  END IF;

  IF v_apply AND v_new_prefix LIKE '%example.com%' THEN
    RAISE EXCEPTION 'Vui lòng đổi v_new_prefix sang domain API thật trước khi bật v_apply := true';
  END IF;

  RAISE NOTICE '=== % STORAGE URL REWRITE (% -> %) ===',
    CASE WHEN v_apply THEN 'APPLY' ELSE 'DRY-RUN PREVIEW' END,
    v_old_prefix,
    v_new_prefix;

  -- Rà soát tất cả bảng trong schema public (bao gồm companies, company_settings,
  -- engineers, field_logs, fund_requests, fund_request_history, expenses,
  -- attendance_logs, document_tracks, purchase_requests, purchase_request_documents,
  -- purchase_request_history, purchase_request_items, goods_receipts, material_plans...)
  FOR rec IN
    SELECT
      c.table_name,
      c.column_name,
      c.data_type,
      c.udt_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema
     AND t.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND t.table_type = 'BASE TABLE'
      AND (
        c.data_type IN ('text', 'character varying')
        OR c.udt_name = '_text'
        OR c.data_type IN ('json', 'jsonb')
      )
    ORDER BY c.table_name, c.ordinal_position
  LOOP
    IF rec.data_type IN ('text', 'character varying') THEN
      v_sql := format(
        'SELECT count(*) FROM public.%I WHERE %I IS NOT NULL AND %I LIKE %L',
        rec.table_name,
        rec.column_name,
        rec.column_name,
        '%' || v_old_prefix || '%'
      );
      EXECUTE v_sql INTO v_match_count;

      IF v_match_count > 0 THEN
        v_total_matches := v_total_matches + v_match_count;
        RAISE NOTICE '  [MATCH] public.%.% (%): % dòng',
          rec.table_name, rec.column_name, rec.data_type, v_match_count;

        IF v_apply THEN
          v_sql := format(
            'UPDATE public.%I SET %I = replace(%I, %L, %L) WHERE %I IS NOT NULL AND %I LIKE %L',
            rec.table_name,
            rec.column_name,
            rec.column_name,
            v_old_prefix,
            v_new_prefix,
            rec.column_name,
            rec.column_name,
            '%' || v_old_prefix || '%'
          );
          EXECUTE v_sql;
          GET DIAGNOSTICS v_updated_count = ROW_COUNT;
          v_total_updated := v_total_updated + v_updated_count;
          RAISE NOTICE '    -> Đã cập nhật % dòng', v_updated_count;
        END IF;
      END IF;

    ELSIF rec.udt_name = '_text' THEN
      v_sql := format(
        'SELECT count(*) FROM public.%I WHERE %I IS NOT NULL AND array_to_string(%I, ''|'') LIKE %L',
        rec.table_name,
        rec.column_name,
        rec.column_name,
        '%' || v_old_prefix || '%'
      );
      EXECUTE v_sql INTO v_match_count;

      IF v_match_count > 0 THEN
        v_total_matches := v_total_matches + v_match_count;
        RAISE NOTICE '  [MATCH] public.%.% (text[]): % dòng',
          rec.table_name, rec.column_name, v_match_count;

        IF v_apply THEN
          v_sql := format(
            'UPDATE public.%I SET %I = ARRAY(SELECT replace(elem, %L, %L) FROM unnest(%I) AS elem) WHERE %I IS NOT NULL AND array_to_string(%I, ''|'') LIKE %L',
            rec.table_name,
            rec.column_name,
            v_old_prefix,
            v_new_prefix,
            rec.column_name,
            rec.column_name,
            rec.column_name,
            '%' || v_old_prefix || '%'
          );
          EXECUTE v_sql;
          GET DIAGNOSTICS v_updated_count = ROW_COUNT;
          v_total_updated := v_total_updated + v_updated_count;
          RAISE NOTICE '    -> Đã cập nhật % dòng', v_updated_count;
        END IF;
      END IF;

    ELSIF rec.data_type IN ('json', 'jsonb') THEN
      v_sql := format(
        'SELECT count(*) FROM public.%I WHERE %I IS NOT NULL AND %I::text LIKE %L',
        rec.table_name,
        rec.column_name,
        rec.column_name,
        '%' || v_old_prefix || '%'
      );
      EXECUTE v_sql INTO v_match_count;

      IF v_match_count > 0 THEN
        v_total_matches := v_total_matches + v_match_count;
        RAISE NOTICE '  [MATCH] public.%.% (%): % dòng',
          rec.table_name, rec.column_name, rec.data_type, v_match_count;

        IF v_apply THEN
          IF rec.data_type = 'jsonb' THEN
            v_sql := format(
              'UPDATE public.%I SET %I = replace(%I::text, %L, %L)::jsonb WHERE %I IS NOT NULL AND %I::text LIKE %L',
              rec.table_name,
              rec.column_name,
              rec.column_name,
              v_old_prefix,
              v_new_prefix,
              rec.column_name,
              rec.column_name,
              '%' || v_old_prefix || '%'
            );
          ELSE
            v_sql := format(
              'UPDATE public.%I SET %I = replace(%I::text, %L, %L)::json WHERE %I IS NOT NULL AND %I::text LIKE %L',
              rec.table_name,
              rec.column_name,
              rec.column_name,
              v_old_prefix,
              v_new_prefix,
              rec.column_name,
              rec.column_name,
              '%' || v_old_prefix || '%'
            );
          END IF;
          EXECUTE v_sql;
          GET DIAGNOSTICS v_updated_count = ROW_COUNT;
          v_total_updated := v_total_updated + v_updated_count;
          RAISE NOTICE '    -> Đã cập nhật % dòng', v_updated_count;
        END IF;
      END IF;
    END IF;
  END LOOP;

  RAISE NOTICE '=== TỔNG KẾT: Tìm thấy % dòng chứa URL cũ | Đã cập nhật: % dòng ===',
    v_total_matches,
    v_total_updated;
END $$;
