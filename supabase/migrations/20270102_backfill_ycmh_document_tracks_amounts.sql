-- Đồng bộ ngược số tiền từ Yêu cầu mua hàng (purchase_requests) sang Hồ sơ đầu vào (document_tracks)
-- cho các bản ghi bị lưu 0đ trước đây (ví dụ YCMH-492818)

UPDATE public.document_tracks dt
SET
  contract_value = GREATEST(
    COALESCE(dt.contract_value, 0),
    COALESCE((
      SELECT SUM(COALESCE(pri.total_amount, 0))
      FROM public.purchase_request_items pri
      WHERE pri.purchase_request_id = pr.id
    ), 0),
    COALESCE(pr.paid_amount, 0)
  ),
  prepay_amount = GREATEST(COALESCE(dt.prepay_amount, 0), COALESCE(pr.paid_amount, 0)),
  prepay_percent = CASE
    WHEN GREATEST(
      COALESCE(dt.contract_value, 0),
      COALESCE((
        SELECT SUM(COALESCE(pri.total_amount, 0))
        FROM public.purchase_request_items pri
        WHERE pri.purchase_request_id = pr.id
      ), 0),
      COALESCE(pr.paid_amount, 0)
    ) > 0 THEN
      ROUND(
        (GREATEST(COALESCE(dt.prepay_amount, 0), COALESCE(pr.paid_amount, 0)) /
          GREATEST(
            COALESCE(dt.contract_value, 0),
            COALESCE((
              SELECT SUM(COALESCE(pri.total_amount, 0))
              FROM public.purchase_request_items pri
              WHERE pri.purchase_request_id = pr.id
            ), 0),
            COALESCE(pr.paid_amount, 0)
          )) * 100,
        2
      )
    ELSE 0
  END,
  payment_status = CASE
    WHEN COALESCE(pr.paid_amount, 0) > 0
      AND GREATEST(COALESCE(dt.prepay_amount, 0), COALESCE(pr.paid_amount, 0)) >= GREATEST(
        COALESCE(dt.contract_value, 0),
        COALESCE((
          SELECT SUM(COALESCE(pri.total_amount, 0))
          FROM public.purchase_request_items pri
          WHERE pri.purchase_request_id = pr.id
        ), 0),
        COALESCE(pr.paid_amount, 0)
      ) THEN 'Đã thanh toán'
    WHEN COALESCE(pr.paid_amount, 0) > 0 THEN 'Thanh toán 1 phần'
    ELSE COALESCE(dt.payment_status, 'Chưa thanh toán')
  END,
  updated_at = NOW()
FROM public.purchase_requests pr
WHERE dt.flow_type = 'input'
  AND dt.contract_no = pr.code
  AND (
    COALESCE(dt.contract_value, 0) = 0
    OR COALESCE(dt.prepay_amount, 0) < COALESCE(pr.paid_amount, 0)
  )
  AND (
    COALESCE(pr.paid_amount, 0) > 0
    OR EXISTS (
      SELECT 1 FROM public.purchase_request_items pri
      WHERE pri.purchase_request_id = pr.id AND COALESCE(pri.total_amount, 0) > 0
    )
  );

UPDATE public.purchase_requests pr
SET input_document_id = dt.id
FROM public.document_tracks dt
WHERE pr.input_document_id IS NULL
  AND dt.flow_type = 'input'
  AND dt.contract_no = pr.code;
