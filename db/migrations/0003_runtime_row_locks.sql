-- Migration 0003: Runtime-safe row locking helper for customers and products.
-- Allows orderflow_runtime (which has SELECT-only privileges on customers & products)
-- to acquire FOR SHARE row locks in fixed order after verifying actor membership.

CREATE OR REPLACE FUNCTION orderflow.lock_order_refs(
  p_workspace_id uuid,
  p_customer_id uuid,
  p_product_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = orderflow, pg_temp
AS $$
DECLARE
  v_actor uuid;
BEGIN
  v_actor := orderflow.current_actor_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized actor context';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM orderflow.members m
    WHERE m.workspace_id = p_workspace_id
      AND m.user_id = v_actor
  ) THEN
    RAISE EXCEPTION 'Actor is not a member of workspace';
  END IF;

  -- Fixed lock order: customer first, then products sorted by SKU ASC, id ASC.
  PERFORM 1
  FROM orderflow.customers c
  WHERE c.workspace_id = p_workspace_id
    AND c.id = p_customer_id
  FOR SHARE;

  PERFORM 1
  FROM orderflow.products p
  WHERE p.workspace_id = p_workspace_id
    AND p.id = ANY(p_product_ids)
  ORDER BY p.sku ASC, p.id ASC
  FOR SHARE;
END;
$$;

REVOKE ALL ON FUNCTION orderflow.lock_order_refs(uuid, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orderflow.lock_order_refs(uuid, uuid, uuid[]) TO orderflow_runtime;

INSERT INTO orderflow.schema_migrations (version)
VALUES ('0003_runtime_row_locks')
ON CONFLICT (version) DO NOTHING;
