-- Bổ sung các cột còn thiếu cho bảng purchase_requests và purchase_orders trên Production
ALTER TABLE public.purchase_requests
  ADD COLUMN IF NOT EXISTS purchase_order_id UUID,
  ADD COLUMN IF NOT EXISTS goods_receipt_id UUID,
  ADD COLUMN IF NOT EXISTS warehouse_mode TEXT DEFAULT 'project_direct',
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.purchase_orders
  ADD COLUMN IF NOT EXISTS supplier_name TEXT,
  ADD COLUMN IF NOT EXISTS total_amount NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vat_amount NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expected_delivery_date DATE,
  ADD COLUMN IF NOT EXISTS doc_url TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ORDERED',
  ADD COLUMN IF NOT EXISTS created_by_id TEXT,
  ADD COLUMN IF NOT EXISTS created_by_name TEXT;

ALTER TABLE public.materials
  ADD COLUMN IF NOT EXISTS company_id TEXT;

ALTER TABLE public.inventory_transactions
  ADD COLUMN IF NOT EXISTS company_id TEXT,
  ADD COLUMN IF NOT EXISTS purchase_request_id UUID,
  ADD COLUMN IF NOT EXISTS purchase_order_id UUID,
  ADD COLUMN IF NOT EXISTS goods_receipt_id UUID;
