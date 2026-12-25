-- Migration Part 2: Fix field_logs columns in submit_task_progress_report RPC & open RLS for purchase_request_items

-- 1. Ensure field_logs has updated_by & updated_at (eliminates 400 before fallback on PATCH field_logs)
ALTER TABLE public.field_logs
  ADD COLUMN IF NOT EXISTS updated_by TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- 2. Fix submit_task_progress_report RPC (use actual field_logs columns: notes, photos, created_by, updated_by, updated_at)
CREATE OR REPLACE FUNCTION public.submit_task_progress_report(
  p_task_id TEXT,
  p_reported_volume NUMERIC,
  p_report_date DATE DEFAULT CURRENT_DATE,
  p_note TEXT DEFAULT NULL,
  p_images JSONB DEFAULT '[]'::jsonb,
  p_reporter_id TEXT DEFAULT NULL,
  p_reporter_name TEXT DEFAULT NULL,
  p_mark_pending_acceptance BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_task public.tasks%ROWTYPE;
  v_total_vol NUMERIC;
  v_prev_vol NUMERIC;
  v_new_vol NUMERIC;
  v_ratio NUMERIC;
  v_pct NUMERIC;
  v_is_over BOOLEAN;
  v_extra NUMERIC;
  v_next_status TEXT;
  v_next_constr TEXT;
  v_report_id UUID;
  v_images JSONB;
  v_actor TEXT;
BEGIN
  IF p_reported_volume IS NULL OR p_reported_volume < 0 THEN
    RAISE EXCEPTION 'Khối lượng báo cáo không hợp lệ (%).', p_reported_volume;
  END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE id::TEXT = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy công việc (%).', p_task_id;
  END IF;

  v_actor := COALESCE(NULLIF(TRIM(COALESCE(p_reporter_name, '')), ''), 'Kỹ sư');
  v_total_vol := GREATEST(COALESCE(v_task.volume, 0), 0);
  v_prev_vol := COALESCE(
    v_task.completed_volume,
    CASE
      WHEN v_total_vol > 0 THEN
        ROUND((CASE WHEN COALESCE(v_task.progress, 0) > 1 THEN v_task.progress / 100.0 ELSE COALESCE(v_task.progress, 0) END) * v_total_vol, 4)
      ELSE 0
    END
  );

  v_new_vol := GREATEST(0, v_prev_vol + p_reported_volume);

  IF v_total_vol > 0 THEN
    v_ratio := LEAST(1.0, ROUND(v_new_vol / v_total_vol, 4));
    v_is_over := v_new_vol > v_total_vol;
    v_extra := GREATEST(0, v_new_vol - v_total_vol);
  ELSE
    v_ratio := CASE WHEN COALESCE(v_task.progress, 0) > 1 THEN LEAST(1.0, v_task.progress / 100.0) ELSE LEAST(1.0, COALESCE(v_task.progress, 0)) END;
    v_is_over := FALSE;
    v_extra := 0;
  END IF;

  v_pct := ROUND(v_ratio * 100.0, 2);

  IF v_pct >= 100 THEN
    v_next_status := CASE WHEN p_mark_pending_acceptance THEN 'Chờ nghiệm thu' ELSE 'Hoàn thành' END;
    v_next_constr := CASE WHEN p_mark_pending_acceptance THEN 'Chờ nghiệm thu' ELSE 'Hoàn thành' END;
  ELSIF v_new_vol > 0 OR v_pct > 0 THEN
    v_next_status := 'Đang làm';
    v_next_constr := 'Đang làm';
  ELSE
    v_next_status := COALESCE(v_task.status, 'Chưa làm');
    v_next_constr := COALESCE(v_task.constr_status, 'Chưa làm');
  END IF;

  v_images := COALESCE(p_images, '[]'::jsonb);

  INSERT INTO public.task_progress_reports (
    task_id, project_code, report_date, reported_volume, cumulative_volume,
    progress_percent, is_over_volume, extra_volume, note, images,
    reporter_id, reporter_name
  ) VALUES (
    v_task.id::TEXT, v_task.project_code, COALESCE(p_report_date, CURRENT_DATE),
    p_reported_volume, v_new_vol, v_pct, v_is_over, v_extra,
    NULLIF(TRIM(COALESCE(p_note, '')), ''), v_images,
    p_reporter_id, v_actor
  )
  RETURNING id INTO v_report_id;

  UPDATE public.tasks
  SET completed_volume = v_new_vol,
      extra_volume = v_extra,
      progress = v_ratio,
      status = v_next_status,
      constr_status = v_next_constr,
      is_done = (v_next_status = 'Hoàn thành'),
      completed_at = CASE WHEN v_next_status = 'Hoàn thành' THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
      updated_by = COALESCE(NULLIF(TRIM(COALESCE(p_reporter_name, '')), ''), updated_by),
      updated_at = NOW()
  WHERE id = v_task.id;

  IF NULLIF(TRIM(COALESCE(p_note, '')), '') IS NOT NULL OR jsonb_array_length(v_images) > 0 THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'field_logs' AND column_name = 'photos' AND data_type = 'ARRAY'
    ) THEN
      INSERT INTO public.field_logs (
        project_code, task_id, notes, photos, created_by, updated_by, updated_at
      ) VALUES (
        v_task.project_code,
        v_task.id,
        COALESCE(
          NULLIF(TRIM(COALESCE(p_note, '')), ''),
          format('Báo cáo sản lượng +%s %s (Lũy kế %s/%s %s)', p_reported_volume, COALESCE(v_task.unit, ''), v_new_vol, v_total_vol, COALESCE(v_task.unit, ''))
        ),
        ARRAY(SELECT jsonb_array_elements_text(v_images)),
        v_actor,
        v_actor,
        NOW()
      );
    ELSE
      INSERT INTO public.field_logs (
        project_code, task_id, notes, photos, created_by, updated_by, updated_at
      ) VALUES (
        v_task.project_code,
        v_task.id,
        COALESCE(
          NULLIF(TRIM(COALESCE(p_note, '')), ''),
          format('Báo cáo sản lượng +%s %s (Lũy kế %s/%s %s)', p_reported_volume, COALESCE(v_task.unit, ''), v_new_vol, v_total_vol, COALESCE(v_task.unit, ''))
        ),
        v_images,
        v_actor,
        v_actor,
        NOW()
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'reportId', v_report_id,
    'taskId', v_task.id,
    'reportedVolume', p_reported_volume,
    'cumulativeVolume', v_new_vol,
    'totalVolume', v_total_vol,
    'progressRatio', v_ratio,
    'progressPercent', v_pct,
    'isOverVolume', v_is_over,
    'extraVolume', v_extra,
    'status', v_next_status
  );
END;
$function$;

-- 3. Open RLS for purchase_request_items (and related purchasing child tables if present)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'purchase_request_items',
    'purchase_orders',
    'purchase_goods_receipts',
    'purchase_request_audit_logs'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('DROP POLICY IF EXISTS "allow_all_%s" ON public.%I', t, t);
      EXECUTE format(
        'CREATE POLICY "allow_all_%s" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)',
        t, t
      );
      EXECUTE format('GRANT ALL ON TABLE public.%I TO anon, authenticated', t);
    END IF;
  END LOOP;
END $$;
