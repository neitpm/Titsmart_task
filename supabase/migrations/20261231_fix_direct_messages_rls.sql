-- ============================================================================
-- MIGRATION: 20261231_fix_direct_messages_rls.sql
-- Mục tiêu: Khắc phục lỗi
--   "new row violates row-level security policy for table 'direct_messages'"
-- Nguyên nhân:
--   Policy ở migration 20261229 chỉ so khớp sender_id/receiver_id với
--   current_actor_profile().actor_id (engineers.id::TEXT), trong khi
--   ChatWidget / các client cũ hoặc tin nhắn cũ có thể gửi/lưu username
--   hoặc auth.uid()::TEXT.
-- Giải pháp:
--   Giữ nguyên cô lập theo company_id (row_in_current_company), đồng thời
--   cho phép định danh sender_id / receiver_id khớp với một trong các giá trị:
--     actor_id (engineers.id::TEXT), actor_username (không phân biệt hoa/thường),
--     hoặc auth.uid()::TEXT.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'direct_messages'
  ) THEN
    ALTER TABLE public.direct_messages ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "rbac_select_direct_messages" ON public.direct_messages;
    DROP POLICY IF EXISTS "rbac_insert_direct_messages" ON public.direct_messages;
    DROP POLICY IF EXISTS "rbac_update_direct_messages" ON public.direct_messages;
    DROP POLICY IF EXISTS "rbac_delete_direct_messages" ON public.direct_messages;

    CREATE POLICY "rbac_select_direct_messages" ON public.direct_messages
      FOR SELECT TO authenticated
      USING (
        public.row_in_current_company(to_jsonb(direct_messages)->>'company_id')
        AND (
          COALESCE(receiver_id, '') = ''
          OR EXISTS (
            SELECT 1
            FROM public.current_actor_profile() p
            WHERE
              sender_id = p.actor_id
              OR receiver_id = p.actor_id
              OR sender_id = auth.uid()::TEXT
              OR receiver_id = auth.uid()::TEXT
              OR (NULLIF(TRIM(p.actor_username), '') IS NOT NULL AND (
                    LOWER(TRIM(sender_id)) = LOWER(TRIM(p.actor_username))
                    OR LOWER(TRIM(receiver_id)) = LOWER(TRIM(p.actor_username))
                 ))
          )
        )
      );

    CREATE POLICY "rbac_insert_direct_messages" ON public.direct_messages
      FOR INSERT TO authenticated
      WITH CHECK (
        public.row_in_current_company(to_jsonb(direct_messages)->>'company_id')
        AND EXISTS (
          SELECT 1
          FROM public.current_actor_profile() p
          WHERE
            sender_id = p.actor_id
            OR sender_id = auth.uid()::TEXT
            OR (NULLIF(TRIM(p.actor_username), '') IS NOT NULL
                AND LOWER(TRIM(sender_id)) = LOWER(TRIM(p.actor_username)))
        )
      );

    CREATE POLICY "rbac_update_direct_messages" ON public.direct_messages
      FOR UPDATE TO authenticated
      USING (
        public.row_in_current_company(to_jsonb(direct_messages)->>'company_id')
        AND (
          COALESCE(receiver_id, '') = ''
          OR EXISTS (
            SELECT 1
            FROM public.current_actor_profile() p
            WHERE
              sender_id = p.actor_id
              OR receiver_id = p.actor_id
              OR sender_id = auth.uid()::TEXT
              OR receiver_id = auth.uid()::TEXT
              OR (NULLIF(TRIM(p.actor_username), '') IS NOT NULL AND (
                    LOWER(TRIM(sender_id)) = LOWER(TRIM(p.actor_username))
                    OR LOWER(TRIM(receiver_id)) = LOWER(TRIM(p.actor_username))
                 ))
          )
        )
      )
      WITH CHECK (public.row_in_current_company(to_jsonb(direct_messages)->>'company_id'));

    CREATE POLICY "rbac_delete_direct_messages" ON public.direct_messages
      FOR DELETE TO authenticated
      USING (
        public.row_in_current_company(to_jsonb(direct_messages)->>'company_id')
        AND (
          public.is_current_system_admin()
          OR EXISTS (
            SELECT 1
            FROM public.current_actor_profile() p
            WHERE
              sender_id = p.actor_id
              OR sender_id = auth.uid()::TEXT
              OR (NULLIF(TRIM(p.actor_username), '') IS NOT NULL
                  AND LOWER(TRIM(sender_id)) = LOWER(TRIM(p.actor_username)))
          )
        )
      );

    REVOKE ALL ON TABLE public.direct_messages FROM anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.direct_messages TO authenticated;
  END IF;
END $$;
