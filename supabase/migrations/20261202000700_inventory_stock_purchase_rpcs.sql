-- Man Mohan Dairy: atomic product stock adjustments and supplier purchases.
-- Existing inventory tables/columns are preserved. No stock is changed by this migration.

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_update_product_stock_with_note(
  p_product_id bigint,
  p_stock_quantity integer,
  p_low_stock_threshold integer,
  p_track_stock boolean,
  p_is_available boolean,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_old_stock integer;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users au WHERE au.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Administrator access required.';
  END IF;

  IF p_product_id IS NULL
     OR p_stock_quantity IS NULL OR p_stock_quantity < 0
     OR p_low_stock_threshold IS NULL OR p_low_stock_threshold < 0
     OR p_track_stock IS NULL OR p_is_available IS NULL
     OR NULLIF(btrim(p_note), '') IS NULL THEN
    RAISE EXCEPTION 'Valid stock values and an update reason are required.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found.';
  END IF;

  IF lower(btrim(v_product.name)) = 'fresh milk' THEN
    RAISE EXCEPTION 'Fresh Milk stock is managed in Milk Stock Management.';
  END IF;

  v_old_stock := COALESCE(v_product.stock_quantity, 0);

  UPDATE public.products
  SET stock_quantity = p_stock_quantity,
      low_stock_threshold = p_low_stock_threshold,
      track_stock = p_track_stock,
      is_available = p_is_available
  WHERE id = p_product_id;

  IF v_old_stock IS DISTINCT FROM p_stock_quantity THEN
    INSERT INTO public.stock_movements
      (product_id, product_name, movement_type, quantity,
       previous_stock, new_stock, note, created_at)
    VALUES
      (v_product.id, v_product.name, 'adjustment',
       abs(p_stock_quantity - v_old_stock),
       v_old_stock, p_stock_quantity, btrim(p_note), now());
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'product_id', p_product_id,
    'previous_stock', v_old_stock,
    'new_stock', p_stock_quantity
  );
END;
$$;

-- PostgreSQL cannot rename input parameters with CREATE OR REPLACE.
-- Drop only this RPC signature, then recreate it below.
DROP FUNCTION IF EXISTS public.admin_record_purchase_with_supplier(
  bigint, bigint, text, integer, numeric, text
);

CREATE OR REPLACE FUNCTION public.admin_record_purchase_with_supplier(
  p_product_id bigint,
  p_supplier_id bigint,
  p_supplier_name text,
  p_quantity integer,
  p_unit_cost numeric,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_supplier_name text;
  v_old_stock integer;
  v_new_stock integer;
  v_total_cost numeric(14,2);
  v_purchase_id bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users au WHERE au.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Administrator access required.';
  END IF;

  IF p_product_id IS NULL
     OR p_quantity IS NULL OR p_quantity <= 0
     OR p_unit_cost IS NULL OR p_unit_cost < 0 THEN
    RAISE EXCEPTION 'Enter a valid product, positive quantity and non-negative unit cost.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found.';
  END IF;

  IF lower(btrim(v_product.name)) = 'fresh milk' THEN
    RAISE EXCEPTION 'Record fresh milk collection in Milk Stock Management.';
  END IF;

  IF p_supplier_id IS NOT NULL THEN
    SELECT name INTO v_supplier_name
    FROM public.suppliers
    WHERE id = p_supplier_id AND is_active = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected supplier does not exist or is inactive.';
    END IF;
  ELSE
    v_supplier_name := NULLIF(btrim(p_supplier_name), '');
    IF v_supplier_name IS NULL THEN
      RAISE EXCEPTION 'Supplier name is required.';
    END IF;
  END IF;

  v_old_stock := COALESCE(v_product.stock_quantity, 0);
  v_new_stock := v_old_stock + p_quantity;
  v_total_cost := round(p_quantity * p_unit_cost, 2);

  INSERT INTO public.purchases
    (product_id, product_name, supplier_id, supplier_name,
     quantity, unit_cost, total_cost, note, created_by, created_at)
  VALUES
    (v_product.id, v_product.name, p_supplier_id, v_supplier_name,
     p_quantity, p_unit_cost, v_total_cost,
     NULLIF(btrim(p_note), ''), auth.uid(), now())
  RETURNING id INTO v_purchase_id;

  UPDATE public.products
  SET stock_quantity = v_new_stock,
      track_stock = true
  WHERE id = v_product.id;

  INSERT INTO public.stock_movements
    (product_id, product_name, movement_type, quantity,
     previous_stock, new_stock, note, created_at)
  VALUES
    (v_product.id, v_product.name, 'purchase', p_quantity,
     v_old_stock, v_new_stock,
     COALESCE(NULLIF(btrim(p_note), ''), 'Purchase #' || v_purchase_id),
     now());

  RETURN jsonb_build_object(
    'success', true,
    'purchase_id', v_purchase_id,
    'new_stock', v_new_stock,
    'total_cost', v_total_cost
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_product_stock_with_note(
  bigint, integer, integer, boolean, boolean, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_product_stock_with_note(
  bigint, integer, integer, boolean, boolean, text
) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_record_purchase_with_supplier(
  bigint, bigint, text, integer, numeric, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_purchase_with_supplier(
  bigint, bigint, text, integer, numeric, text
) TO authenticated;

COMMIT;
