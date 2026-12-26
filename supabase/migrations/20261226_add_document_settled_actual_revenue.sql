-- Separate Estimated Revenue (total_amount / contract_value) and Actual Settled Revenue (actual_revenue)
ALTER TABLE public.document_tracks
  ADD COLUMN IF NOT EXISTS is_settled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS actual_revenue NUMERIC DEFAULT NULL;

COMMENT ON COLUMN public.document_tracks.is_settled IS 'Đã chốt xong / quyết toán xong hợp đồng (chỉ thu phần thực tế)';
COMMENT ON COLUMN public.document_tracks.actual_revenue IS 'Doanh thu thực tế chốt cuối của hồ sơ (VNĐ)';
