-- Thêm mô hình Hồ sơ chính (parent_id IS NULL) & Đợt hồ sơ con (parent_id REFERENCES document_tracks)
-- Không xóa hay sửa dữ liệu số tiền cũ.

ALTER TABLE public.document_tracks
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.document_tracks(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS batch_no integer;

CREATE INDEX IF NOT EXISTS idx_document_tracks_parent_id
  ON public.document_tracks(parent_id)
  WHERE parent_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.validate_document_track_parent()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parent public.document_tracks%ROWTYPE;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'Hồ sơ không thể tự trỏ làm hồ sơ chính của chính nó.';
  END IF;

  SELECT * INTO v_parent
  FROM public.document_tracks
  WHERE id = NEW.parent_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy hồ sơ chính được chọn.';
  END IF;

  IF v_parent.parent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Đợt hồ sơ chỉ được gán tối đa 1 cấp vào hồ sơ chính (không gán lồng nhiều cấp).';
  END IF;

  IF COALESCE(v_parent.company_id::text, '') <> COALESCE(NEW.company_id::text, '') THEN
    RAISE EXCEPTION 'Đợt hồ sơ phải thuộc cùng doanh nghiệp với hồ sơ chính.';
  END IF;

  IF TG_OP = 'UPDATE' AND EXISTS (
    SELECT 1 FROM public.document_tracks c WHERE c.parent_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Hồ sơ này đang có đợt hồ sơ con nên không thể chuyển thành đợt con.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_document_track_parent ON public.document_tracks;
CREATE TRIGGER trg_validate_document_track_parent
  BEFORE INSERT OR UPDATE OF parent_id, company_id ON public.document_tracks
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_document_track_parent();
