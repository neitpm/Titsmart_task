-- RPC tổng hợp số liệu Dashboard Tổng quan chung (tránh client phải tải toàn bộ bảng về tính tay)
CREATE OR REPLACE FUNCTION public.get_dashboard_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_projects_total int := 0;
  v_projects_active int := 0;
  v_projects_done int := 0;
  v_total_income numeric := 0;
  v_total_expense numeric := 0;
  v_engineers_total int := 0;
  v_docs_total int := 0;
BEGIN
  SELECT
    count(*),
    count(*) FILTER (WHERE COALESCE(status, '') NOT IN ('COMPLETED', 'DONE', 'Hoàn thành')),
    count(*) FILTER (WHERE status IN ('COMPLETED', 'DONE', 'Hoàn thành'))
  INTO v_projects_total, v_projects_active, v_projects_done
  FROM public.projects;

  SELECT
    COALESCE(SUM(COALESCE(income_amount, 0)), 0),
    COALESCE(SUM(COALESCE(amount, 0)), 0)
  INTO v_total_income, v_total_expense
  FROM public.expenses;

  SELECT count(*) INTO v_engineers_total FROM public.engineers;
  SELECT count(*) INTO v_docs_total FROM public.document_tracks;

  RETURN jsonb_build_object(
    'projectsTotal', v_projects_total,
    'projectsActive', v_projects_active,
    'projectsDone', v_projects_done,
    'totalIncome', v_total_income,
    'totalExpense', v_total_expense,
    'balanceFund', v_total_income - v_total_expense,
    'engineersTotal', v_engineers_total,
    'docsTotal', v_docs_total
  );
END;
$$;
