-- Fix RLS policy for purchase_requests and related tables
DO $$
DECLARE
  t TEXT;
  tables TEXT[] := ARRAY[
    'purchase_requests',
    'purchase_request_items',
    'purchase_request_history',
    'purchase_orders',
    'goods_receipts',
    'goods_receipt_items'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('DROP POLICY IF EXISTS "Enable all for authenticated users" ON public.%I;', t);
    EXECUTE format('CREATE POLICY "Enable all for authenticated users" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);', t);
    EXECUTE format('DROP POLICY IF EXISTS "Enable read for anon" ON public.%I;', t);
    EXECUTE format('CREATE POLICY "Enable read for anon" ON public.%I FOR SELECT TO anon USING (true);', t);
  END LOOP;
END $$;
