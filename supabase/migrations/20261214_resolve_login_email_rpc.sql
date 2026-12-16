-- Resolve email from username for login without exposing public.engineers to anon
CREATE OR REPLACE FUNCTION public.resolve_login_email(p_username text)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT email
  FROM public.engineers
  WHERE lower(trim(username)) = lower(trim(p_username))
    AND is_active IS NOT FALSE
    AND email IS NOT NULL
    AND trim(email) <> ''
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_login_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_login_email(text) TO anon, authenticated;
