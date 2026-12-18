-- RPC tối ưu hiệu năng Dashboard Tổng quan chung (Aggregate trên DB, không trả raw rows)

CREATE OR REPLACE FUNCTION public.get_dashboard_overview(
  p_company_id text DEFAULT NULL,
  p_project_codes text[] DEFAULT NULL,
  p_date_from text DEFAULT NULL,
  p_date_to text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_projects_total int := 0;
  v_projects_active int := 0;
  v_projects_done int := 0;
  v_contract_value numeric := 0;

  v_tasks_total int := 0;
  v_tasks_done int := 0;
  v_tasks_in_progress int := 0;
  v_tasks_overdue int := 0;

  v_attendance_today int := 0;

  v_materials_total int := 0;
  v_materials_out int := 0;

  v_docs_total int := 0;
  v_docs_overdue int := 0;

  v_total_income numeric := 0;
  v_total_expense numeric := 0;

  v_risk_alerts jsonb := '[]'::jsonb;
  v_today text := to_char(CURRENT_DATE, 'YYYY-MM-DD');
BEGIN
  -- 1. Dự án
  SELECT
    count(*),
    count(*) FILTER (WHERE COALESCE(status, '') NOT IN ('completed', 'COMPLETED', 'DONE', 'Hoàn thành', 'on_hold')),
    count(*) FILTER (WHERE status IN ('completed', 'COMPLETED', 'DONE', 'Hoàn thành')),
    COALESCE(SUM(COALESCE(contract_value, 0)), 0)
  INTO v_projects_total, v_projects_active, v_projects_done, v_contract_value
  FROM public.projects
  WHERE (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR code = ANY(p_project_codes));

  -- 2. Công việc
  SELECT
    count(*) FILTER (WHERE COALESCE(is_section_header, false) = false),
    count(*) FILTER (WHERE COALESCE(is_section_header, false) = false AND (COALESCE(is_done, false) = true OR status = 'Hoàn thành' OR COALESCE(progress, 0) >= 100)),
    count(*) FILTER (WHERE COALESCE(is_section_header, false) = false AND COALESCE(is_done, false) = false AND status = 'Đang làm'),
    count(*) FILTER (WHERE COALESCE(is_section_header, false) = false AND COALESCE(is_done, false) = false AND COALESCE(status, '') <> 'Hoàn thành' AND COALESCE(progress, 0) < 100 AND due_date IS NOT NULL AND left(due_date::text, 10) < v_today)
  INTO v_tasks_total, v_tasks_done, v_tasks_in_progress, v_tasks_overdue
  FROM public.tasks
  WHERE (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes));

  -- 3. Chấm công hôm nay (gộp cả attendance_logs và activity_logs)
  SELECT count(DISTINCT uid)
  INTO v_attendance_today
  FROM (
    SELECT COALESCE(user_id::text, user_name) AS uid
    FROM public.attendance_logs
    WHERE left(COALESCE(check_in_time, created_at)::text, 10) = v_today
    UNION
    SELECT COALESCE(user_id::text, user_name) AS uid
    FROM public.activity_logs
    WHERE left("timestamp"::text, 10) = v_today
      AND action::text ILIKE '%ATTENDANCE%'
  ) att;

  -- 4. Vật tư
  SELECT
    count(*),
    count(*) FILTER (WHERE (COALESCE(initial_stock, 0) + COALESCE(total_import, 0) - COALESCE(total_export, 0)) <= 0)
  INTO v_materials_total, v_materials_out
  FROM public.materials
  WHERE (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes));

  -- 5. Hồ sơ
  SELECT
    count(*),
    count(*) FILTER (WHERE due_date IS NOT NULL AND left(due_date::text, 10) < v_today AND COALESCE(doc_status, '') NOT IN ('Hoàn tất', 'Đã thanh toán', 'Đã thu'))
  INTO v_docs_total, v_docs_overdue
  FROM public.document_tracks
  WHERE (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes));

  -- 6. Tài chính thực tế (Expenses)
  SELECT
    COALESCE(SUM(COALESCE(income_amount, 0)), 0),
    COALESCE(SUM(CASE WHEN lower(trim(COALESCE(content, ''))) = 'quỹ' THEN 0 ELSE COALESCE(amount, 0) END), 0)
  INTO v_total_income, v_total_expense
  FROM public.expenses
  WHERE (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
    AND (p_date_from IS NULL OR left(COALESCE(date, created_at)::text, 10) >= p_date_from)
    AND (p_date_to IS NULL OR left(COALESCE(date, created_at)::text, 10) <= p_date_to);

  -- 7. Top 10 cảnh báo rủi ro cần xử lý (Task quá hạn + Hồ sơ quá hạn + Vật tư hết tồn)
  SELECT COALESCE(jsonb_agg(item), '[]'::jsonb)
  INTO v_risk_alerts
  FROM (
    SELECT * FROM (
      SELECT
        'TASK' AS kind,
        id::text AS id,
        name AS title,
        COALESCE(project_name, project_code, '') AS project,
        left(due_date::text, 10) AS ref_date,
        'Công việc quá hạn' AS reason,
        1 AS priority
      FROM public.tasks
      WHERE COALESCE(is_section_header, false) = false
        AND COALESCE(is_done, false) = false
        AND COALESCE(status, '') <> 'Hoàn thành'
        AND due_date IS NOT NULL
        AND left(due_date::text, 10) < v_today
        AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
      ORDER BY due_date ASC
      LIMIT 4
    ) t1
    UNION ALL
    SELECT * FROM (
      SELECT
        'DOC' AS kind,
        id::text AS id,
        COALESCE(contract_no, company, 'Hồ sơ') AS title,
        COALESCE(project_code, '') AS project,
        left(due_date::text, 10) AS ref_date,
        'Hồ sơ quá hạn thanh toán/thu' AS reason,
        2 AS priority
      FROM public.document_tracks
      WHERE due_date IS NOT NULL
        AND left(due_date::text, 10) < v_today
        AND COALESCE(doc_status, '') NOT IN ('Hoàn tất', 'Đã thanh toán', 'Đã thu')
        AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
      ORDER BY due_date ASC
      LIMIT 3
    ) t2
    UNION ALL
    SELECT * FROM (
      SELECT
        'MATERIAL' AS kind,
        id::text AS id,
        name AS title,
        COALESCE(project_name, project_code, '') AS project,
        '' AS ref_date,
        'Vật tư hết tồn kho' AS reason,
        3 AS priority
      FROM public.materials
      WHERE (COALESCE(initial_stock, 0) + COALESCE(total_import, 0) - COALESCE(total_export, 0)) <= 0
        AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
      LIMIT 3
    ) t3
    ORDER BY priority ASC
    LIMIT 10
  ) item;

  RETURN jsonb_build_object(
    'projects', jsonb_build_object(
      'total', v_projects_total,
      'active', v_projects_active,
      'completed', v_projects_done,
      'contractValue', v_contract_value
    ),
    'tasks', jsonb_build_object(
      'total', v_tasks_total,
      'completed', v_tasks_done,
      'inProgress', v_tasks_in_progress,
      'overdue', v_tasks_overdue
    ),
    'attendance', jsonb_build_object(
      'todayCount', v_attendance_today
    ),
    'materials', jsonb_build_object(
      'total', v_materials_total,
      'outOfStock', v_materials_out
    ),
    'documents', jsonb_build_object(
      'total', v_docs_total,
      'overdue', v_docs_overdue
    ),
    'finance', jsonb_build_object(
      'totalIncome', v_total_income,
      'totalExpense', v_total_expense,
      'balance', v_total_income - v_total_expense
    ),
    'riskAlerts', v_risk_alerts
  );
END;
$$;


CREATE OR REPLACE FUNCTION public.get_dashboard_charts(
  p_company_id text DEFAULT NULL,
  p_project_codes text[] DEFAULT NULL,
  p_date_from text DEFAULT NULL,
  p_date_to text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cashflow jsonb := '[]'::jsonb;
  v_workload jsonb := '[]'::jsonb;
  v_today date := CURRENT_DATE;
BEGIN
  -- Dòng tiền thực tế theo tháng (6 tháng gần nhất)
  SELECT COALESCE(jsonb_agg(row_to_json(c) ORDER BY c.ym), '[]'::jsonb)
  INTO v_cashflow
  FROM (
    SELECT
      to_char(date_trunc('month', COALESCE(date::date, created_at::date)), 'YYYY-MM') AS ym,
      'T' || to_char(date_trunc('month', COALESCE(date::date, created_at::date)), 'MM/YY') AS label,
      COALESCE(SUM(COALESCE(income_amount, 0)), 0) AS income,
      COALESCE(SUM(CASE WHEN lower(trim(COALESCE(content, ''))) = 'quỹ' THEN 0 ELSE COALESCE(amount, 0) END), 0) AS expense
    FROM public.expenses
    WHERE COALESCE(date::date, created_at::date) >= date_trunc('month', v_today) - interval '5 months'
      AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR project_code = ANY(p_project_codes))
    GROUP BY 1, 2
  ) c;

  -- Khối lượng công việc 14 ngày gần nhất
  SELECT COALESCE(jsonb_agg(row_to_json(w) ORDER BY w.day_str), '[]'::jsonb)
  INTO v_workload
  FROM (
    SELECT
      d.day_str,
      to_char(d.day_date, 'DD/MM') AS label,
      (SELECT count(*) FROM public.tasks t WHERE COALESCE(t.is_section_header, false) = false AND left(t.created_at::text, 10) = d.day_str AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR t.project_code = ANY(p_project_codes))) AS created_count,
      (SELECT count(*) FROM public.tasks t WHERE COALESCE(t.is_section_header, false) = false AND left(t.completed_at::text, 10) = d.day_str AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR t.project_code = ANY(p_project_codes))) AS completed_count,
      (SELECT count(*) FROM public.tasks t WHERE COALESCE(t.is_section_header, false) = false AND COALESCE(t.is_done, false) = false AND COALESCE(t.status, '') <> 'Hoàn thành' AND left(t.due_date::text, 10) = d.day_str AND (p_project_codes IS NULL OR array_length(p_project_codes, 1) IS NULL OR t.project_code = ANY(p_project_codes))) AS overdue_count
    FROM (
      SELECT
        gs::date AS day_date,
        to_char(gs::date, 'YYYY-MM-DD') AS day_str
      FROM generate_series(v_today - interval '13 days', v_today, interval '1 day') gs
    ) d
  ) w;

  RETURN jsonb_build_object(
    'cashflowMonthly', v_cashflow,
    'taskWorkloadDaily', v_workload
  );
END;
$$;
