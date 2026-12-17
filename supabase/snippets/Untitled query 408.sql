-- Fix resolve_purchase_actor(): e.permissions is jsonb, convert safely to text[]
CREATE OR REPLACE FUNCTION public.resolve_purchase_actor()
RETURNS TABLE (
  actor_id TEXT,
  actor_name TEXT,
  actor_role TEXT,
  permissions TEXT[],
  is_highest BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_eng RECORD;
  v_role_lower TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn (auth.uid() IS NULL).';
  END IF;

  SELECT
    e.id::TEXT AS eid,
    COALESCE(e.name, e.username, 'Nhân sự') AS ename,
    COALESCE(e.title, e.role, 'Nhân viên') AS erole,
    COALESCE(e.role, '') AS raw_role,
    COALESCE(
      (SELECT array_agg(val) FROM jsonb_array_elements_text(COALESCE(e.permissions, '[]'::jsonb)) AS val),
      ARRAY[]::TEXT[]
    ) AS eperms
  INTO v_eng
  FROM public.engineers e
  WHERE e.auth_user_id = v_uid OR e.id::TEXT = v_uid::TEXT
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT
      v_uid::TEXT,
      COALESCE(auth.jwt()->>'name', auth.jwt()->>'email', 'Người dùng')::TEXT,
      COALESCE(auth.jwt()->>'role', 'Nhân viên')::TEXT,
      ARRAY[]::TEXT[],
      FALSE;
    RETURN;
  END IF;

  v_role_lower := LOWER(COALESCE(v_eng.raw_role, '') || ' ' || COALESCE(v_eng.erole, ''));
  RETURN QUERY SELECT
    v_eng.eid,
    v_eng.ename,
    v_eng.erole,
    v_eng.eperms,
    (
      v_role_lower LIKE '%giám đốc%'
      OR v_role_lower LIKE '%giam doc%'
      OR v_role_lower LIKE '%chủ tịch%'
      OR v_role_lower LIKE '%admin%'
      OR 'FULL_ACCESS' = ANY(v_eng.eperms)
      OR 'SYSTEM_ADMIN' = ANY(v_eng.eperms)
    );
END;
$$;
