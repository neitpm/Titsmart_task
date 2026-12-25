-- Bổ sung 3 cột theo dõi phân loại luồng hồ sơ (Đầu vào / Đầu ra) trên bảng document_tracks
ALTER TABLE public.document_tracks
  ADD COLUMN IF NOT EXISTS flow_classification_reason TEXT,
  ADD COLUMN IF NOT EXISTS flow_classified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS flow_classified_by TEXT;
