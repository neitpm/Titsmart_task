-- Add Google OAuth 2.0 columns to email_accounts
ALTER TABLE public.email_accounts
  ALTER COLUMN app_password DROP NOT NULL;

ALTER TABLE public.email_accounts
  ADD COLUMN IF NOT EXISTS auth_type text NOT NULL DEFAULT 'app_password' CHECK (auth_type IN ('app_password', 'oauth')),
  ADD COLUMN IF NOT EXISTS oauth_access_token text,
  ADD COLUMN IF NOT EXISTS oauth_refresh_token text,
  ADD COLUMN IF NOT EXISTS oauth_expires_at timestamptz;
