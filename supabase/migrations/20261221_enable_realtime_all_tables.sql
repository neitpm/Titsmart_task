-- Migration: Enable Supabase Realtime publication for all business tables (idempotent)
-- Run in Supabase SQL Editor.

DO $$
DECLARE
  tbl TEXT;
  target_tables TEXT[] := ARRAY[
    'materials',
    'inventory_transactions',
    'purchase_requests',
    'project_purchasing',
    'material_plans',
    'fund_requests',
    'labor_payrolls',
    'documents',
    'expenses',
    'tasks',
    'projects',
    'issues',
    'engineers',
    'notifications',
    'direct_messages',
    'activity_logs',
    'attendance_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY target_tables LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl)
       AND NOT EXISTS (
         SELECT 1 FROM pg_publication_tables
         WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
       ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;
