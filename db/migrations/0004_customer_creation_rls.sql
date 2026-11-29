-- Migration 0004: Enable workspace-scoped customer creation for orderflow_runtime
-- Preserves strict RLS isolation and prevents exact duplicate active customers per locality.

GRANT INSERT ON orderflow.customers TO orderflow_runtime;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'orderflow'
      AND tablename = 'customers'
      AND policyname = 'customers_insert_member'
  ) THEN
    CREATE POLICY customers_insert_member
      ON orderflow.customers
      FOR INSERT
      TO orderflow_runtime
      WITH CHECK (
        EXISTS (
          SELECT 1 FROM orderflow.members m
          WHERE m.workspace_id = customers.workspace_id
            AND m.user_id = orderflow.current_actor_id()
        )
      );
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_workspace_name_locality_active
  ON orderflow.customers (workspace_id, name_key, lower(btrim(locality)))
  WHERE active = true;

INSERT INTO orderflow.schema_migrations (version)
VALUES ('0004_customer_creation_rls')
ON CONFLICT (version) DO NOTHING;
