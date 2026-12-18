-- 1. Unique index chống nạp trùng bút toán quỹ theo fund_request_id
CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_fund_request_id_unique
  ON public.expenses(fund_request_id)
  WHERE fund_request_id IS NOT NULL;

-- 2. Backfill an toàn cho các phiếu đã COMPLETED nhưng chưa có bút toán trong expenses
DO $$
DECLARE
  v_inserted INT := 0;
BEGIN
  WITH missing AS (
    SELECT
      fr.id,
      fr.project_code,
      COALESCE(fr.updated_at::date, fr.created_at::date, CURRENT_DATE) AS tx_date,
      COALESCE(fr.purpose, 'Cấp quỹ hoàn tất: ' || fr.code) AS purpose_text,
      COALESCE(fr.transfer_amount, fr.amount, 0) AS final_amount,
      COALESCE(fr.creator_name, 'Nhân sự') AS receiver_name,
      fr.code
    FROM public.fund_requests fr
    WHERE fr.status = 'COMPLETED'
      AND COALESCE(fr.transfer_amount, fr.amount, 0) > 0
      AND EXISTS (
        SELECT 1 FROM public.projects p WHERE p.code = fr.project_code
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.expenses e WHERE e.fund_request_id = fr.id::text
      )
  ),
  ins AS (
    INSERT INTO public.expenses (
      project_code, date, content, description, category,
      unit, quantity, amount, total_amount, income_amount,
      spender_name, fund_request_id, notes
    )
    SELECT
      m.project_code,
      m.tx_date,
      'Cấp quỹ',
      'Cấp quỹ hoàn tất: ' || m.purpose_text,
      'Cấp quỹ',
      'đợt',
      1,
      0,
      0,
      m.final_amount,
      m.receiver_name,
      m.id::text,
      'Cấp quỹ hoàn tất theo phiếu ' || m.code
    FROM missing m
    ON CONFLICT (fund_request_id) WHERE fund_request_id IS NOT NULL DO NOTHING
    RETURNING id
  )
  SELECT count(*) INTO v_inserted FROM ins;

  RAISE NOTICE 'Backfilled % completed fund_requests into expenses.', v_inserted;
END $$;
