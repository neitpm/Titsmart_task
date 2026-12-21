-- Migration: Enforce non-negative material stock on EXPORT / stock updates
-- Run in Supabase SQL Editor.

-- 1. Inspect the 2 legacy negative-stock items and their transaction history:
-- SELECT id, code, name, project_code, current_stock, unit
-- FROM public.materials
-- WHERE code IN ('TSM-DAY-USB-20-MET', 'VT-df8ed93a') OR current_stock < 0;
--
-- SELECT id, date, type, material_code, material_name, quantity, source_or_project, notes, created_at
-- FROM public.inventory_transactions
-- WHERE material_code IN ('TSM-DAY-USB-20-MET', 'VT-df8ed93a')
-- ORDER BY created_at DESC;

-- 2. Trigger function on inventory_transactions (BEFORE INSERT) with row-level lock (FOR UPDATE)
CREATE OR REPLACE FUNCTION public.enforce_non_negative_material_stock()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_mat RECORD;
BEGIN
  IF NEW.type = 'EXPORT' AND NEW.material_id IS NOT NULL THEN
    IF COALESCE(NEW.quantity, 0) <= 0 THEN
      RAISE EXCEPTION 'Số lượng xuất kho phải lớn hơn 0.';
    END IF;

    SELECT id, name, COALESCE(current_stock, 0) AS current_stock
    INTO v_mat
    FROM public.materials
    WHERE id = NEW.material_id
    FOR UPDATE;

    IF FOUND THEN
      IF v_mat.current_stock <= 0 OR NEW.quantity > v_mat.current_stock THEN
        RAISE EXCEPTION 'Không đủ tồn kho để xuất vật tư "%" (Hiện còn: %, Yêu cầu: %)',
          v_mat.name, v_mat.current_stock, NEW.quantity;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_non_negative_material_stock ON public.inventory_transactions;
CREATE TRIGGER trg_enforce_non_negative_material_stock
  BEFORE INSERT ON public.inventory_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_non_negative_material_stock();

-- 3. Trigger function on materials (BEFORE UPDATE OF current_stock)
-- Blocks any update that lowers current_stock below 0 (while still allowing legacy < 0 rows to be adjusted upward).
CREATE OR REPLACE FUNCTION public.prevent_negative_material_stock_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF COALESCE(NEW.current_stock, 0) < 0
     AND COALESCE(NEW.current_stock, 0) < COALESCE(OLD.current_stock, 0) THEN
    RAISE EXCEPTION 'Không đủ tồn kho để xuất vật tư "%" (Tồn sau xuất không được âm: %)',
      NEW.name, NEW.current_stock;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_negative_material_stock_update ON public.materials;
CREATE TRIGGER trg_prevent_negative_material_stock_update
  BEFORE UPDATE OF current_stock ON public.materials
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_negative_material_stock_update();
