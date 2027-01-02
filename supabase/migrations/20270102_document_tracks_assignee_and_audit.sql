-- Bổ sung cột người được giao cho bảng public.document_tracks
ALTER TABLE public.document_tracks
  ADD COLUMN IF NOT EXISTS assigned_to_id UUID,
  ADD COLUMN IF NOT EXISTS assigned_to_name TEXT,
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_document_tracks_assigned_to_id
  ON public.document_tracks (assigned_to_id);

NOTIFY pgrst, 'reload schema';
