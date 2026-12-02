-- Man Mohan Dairy: atomic manual stock additions.
-- Locks the product row so simultaneous additions cannot overwrite one another.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_add_product_stock_with_note(
  p_product_id bigint,
  p_quantity integer,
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
  v_new_stock integer;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users au WHERE au.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Administrator access required.';
  END IF;

  IF p_product_id IS NULL OR p_quantity IS NULL OR p_quantity <= 0
     OR NULLIF(btrim(p_note), '') IS NULL THEN
    RAISE EXCEPTION 'A product, positive quantity and reason are required.';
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
  v_new_stock := v_old_stock + p_quantity;

  UPDATE public.products
  SET stock_quantity = v_new_stock,
      track_stock = true
  WHERE id = p_product_id;

  INSERT INTO public.stock_movements
    (product_id, product_name, movement_type, quantity,
     previous_stock, new_stock, note, created_at)
  VALUES
    (v_product.id, v_product.name, 'adjustment', p_quantity,
     v_old_stock, v_new_stock, btrim(p_note), now());

  RETURN jsonb_build_object(
    'success', true,
    'product_id', p_product_id,
    'previous_stock', v_old_stock,
    'new_stock', v_new_stock
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_add_product_stock_with_note(
  bigint, integer, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_add_product_stock_with_note(
  bigint, integer, text
) TO authenticated;

COMMIT;
