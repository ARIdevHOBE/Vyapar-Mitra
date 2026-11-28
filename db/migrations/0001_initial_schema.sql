-- OrderFlow / VyaparVaani Stage A Initial Schema
-- Authority: SCHEMA.md, ARCHITECTURE.md, TRD.md

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Keep business tables outside Supabase's exposed Data API schemas (public).
CREATE SCHEMA IF NOT EXISTS orderflow;

CREATE TABLE IF NOT EXISTS orderflow.schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

-- Workspaces: Stage A locks timezone to Asia/Kolkata and currency to INR.
CREATE TABLE orderflow.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata' CHECK (timezone = 'Asia/Kolkata'),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Members: unique user_id in Stage A (one workspace per operator).
CREATE TABLE orderflow.members (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  workspace_id uuid NOT NULL REFERENCES orderflow.workspaces(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, workspace_id),
  UNIQUE (user_id),
  UNIQUE (workspace_id, user_id)
);

-- Customers: names may collide (e.g. Gupta Stores, East Market vs West Market).
CREATE TABLE orderflow.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES orderflow.workspaces(id) ON DELETE RESTRICT,
  name text NOT NULL,
  name_key text NOT NULL,
  locality text NOT NULL,
  default_address text NULL,
  discount_bps integer NOT NULL DEFAULT 0 CHECK (discount_bps >= 0 AND discount_bps <= 10000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id)
);

CREATE INDEX idx_customers_workspace_name_key
  ON orderflow.customers (workspace_id, name_key);

-- Products: one pack size and selling unit per SKU; money in integer paise.
CREATE TABLE orderflow.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES orderflow.workspaces(id) ON DELETE RESTRICT,
  sku text NOT NULL,
  name text NOT NULL,
  name_key text NOT NULL,
  variant_label text NOT NULL,
  sell_unit text NOT NULL,
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0 AND unit_price_paise <= 100000000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, sku)
);

CREATE INDEX idx_products_workspace_name_key
  ON orderflow.products (workspace_id, name_key);

CREATE INDEX idx_products_name_key_trgm
  ON orderflow.products USING gin (name_key gin_trgm_ops);

-- Product aliases: one alias may map to multiple variants (e.g., "coke 750").
CREATE TABLE orderflow.product_aliases (
  workspace_id uuid NOT NULL,
  product_id uuid NOT NULL,
  alias_key text NOT NULL,
  PRIMARY KEY (workspace_id, product_id, alias_key),
  FOREIGN KEY (workspace_id, product_id)
    REFERENCES orderflow.products(workspace_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_product_aliases_workspace_alias_key
  ON orderflow.product_aliases (workspace_id, alias_key);

-- Stock: one balance row per workspace/product. Missing balance blocks sale.
CREATE TABLE orderflow.stock (
  workspace_id uuid NOT NULL,
  product_id uuid NOT NULL,
  opening_qty integer NOT NULL CHECK (opening_qty >= 0),
  on_hand integer NOT NULL CHECK (on_hand >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, product_id),
  FOREIGN KEY (workspace_id, product_id)
    REFERENCES orderflow.products(workspace_id, id)
    ON DELETE RESTRICT
);

-- Orders: immutable sales order snapshots created atomically at confirmation.
CREATE TABLE orderflow.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  draft_id uuid NOT NULL,
  reviewed_digest text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id uuid NOT NULL,
  customer_name text NOT NULL,
  customer_locality text NOT NULL,
  delivery_date date NULL,
  time_instruction text NULL,
  delivery_address text NULL,
  notes text NULL,
  discount_bps integer NOT NULL CHECK (discount_bps >= 0 AND discount_bps <= 10000),
  gross_paise bigint NOT NULL CHECK (gross_paise >= 0),
  discount_paise bigint NOT NULL CHECK (discount_paise >= 0),
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  CHECK (gross_paise - discount_paise = total_paise),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, draft_id),
  FOREIGN KEY (workspace_id, created_by)
    REFERENCES orderflow.members(workspace_id, user_id)
    ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, customer_id)
    REFERENCES orderflow.customers(workspace_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_orders_workspace_created_desc
  ON orderflow.orders (workspace_id, created_at DESC, id DESC);

-- Order lines: 1-20 distinct lines per order, 1-9999 quantity per line.
CREATE TABLE orderflow.order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  order_id uuid NOT NULL,
  position integer NOT NULL CHECK (position >= 1 AND position <= 20),
  product_id uuid NOT NULL,
  sku text NOT NULL,
  name text NOT NULL,
  variant_label text NOT NULL,
  sell_unit text NOT NULL,
  quantity integer NOT NULL CHECK (quantity >= 1 AND quantity <= 9999),
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0 AND unit_price_paise <= 100000000),
  gross_paise bigint NOT NULL CHECK (gross_paise >= 0),
  discount_paise bigint NOT NULL CHECK (discount_paise >= 0),
  net_paise bigint NOT NULL CHECK (net_paise >= 0),
  CHECK (gross_paise = quantity::bigint * unit_price_paise),
  CHECK (gross_paise - discount_paise = net_paise),
  UNIQUE (workspace_id, order_id, position),
  UNIQUE (workspace_id, order_id, product_id),
  UNIQUE (workspace_id, id, product_id),
  FOREIGN KEY (workspace_id, order_id)
    REFERENCES orderflow.orders(workspace_id, id)
    ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, product_id)
    REFERENCES orderflow.products(workspace_id, id)
    ON DELETE RESTRICT
);

-- Stock movements: exactly one negative movement per confirmed order line.
CREATE TABLE orderflow.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  order_line_id uuid NOT NULL,
  product_id uuid NOT NULL,
  delta integer NOT NULL CHECK (delta < 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, order_line_id),
  FOREIGN KEY (workspace_id, order_line_id, product_id)
    REFERENCES orderflow.order_lines(workspace_id, id, product_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_stock_movements_workspace_product
  ON orderflow.stock_movements (workspace_id, product_id);

-- Extraction usage: database-backed per-actor/minute and per-workspace/day quotas.
CREATE TABLE orderflow.extraction_usage (
  workspace_id uuid NOT NULL REFERENCES orderflow.workspaces(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL,
  bucket_start timestamptz NOT NULL,
  bucket_kind text NOT NULL CHECK (bucket_kind IN ('minute_actor', 'day_workspace')),
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (workspace_id, user_id, bucket_kind, bucket_start)
);

-- Transaction-local actor helper. Returns NULL if app.actor_id is unset or invalid.
CREATE OR REPLACE FUNCTION orderflow.current_actor_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  raw_id text;
BEGIN
  raw_id := NULLIF(current_setting('app.actor_id', true), '');
  IF raw_id IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN raw_id::uuid;
EXCEPTION
  WHEN invalid_text_representation THEN
    RETURN NULL;
END;
$$;

-- Enable Row Level Security on every workspace-scoped table.
ALTER TABLE orderflow.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE orderflow.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE orderflow.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE orderflow.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE orderflow.product_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE orderflow.stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE orderflow.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orderflow.order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE orderflow.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE orderflow.extraction_usage ENABLE ROW LEVEL SECURITY;

-- Force RLS even if role attributes change (runtime role is non-owner without BYPASSRLS).
ALTER TABLE orderflow.workspaces FORCE ROW LEVEL SECURITY;
ALTER TABLE orderflow.members FORCE ROW LEVEL SECURITY;
ALTER TABLE orderflow.customers FORCE ROW LEVEL SECURITY;
ALTER TABLE orderflow.products FORCE ROW LEVEL SECURITY;
ALTER TABLE orderflow.product_aliases FORCE ROW LEVEL SECURITY;
ALTER TABLE orderflow.stock FORCE ROW LEVEL SECURITY;
ALTER TABLE orderflow.orders FORCE ROW LEVEL SECURITY;
ALTER TABLE orderflow.order_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE orderflow.stock_movements FORCE ROW LEVEL SECURITY;
ALTER TABLE orderflow.extraction_usage FORCE ROW LEVEL SECURITY;

-- Dedicated restricted runtime role (idempotent creation).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orderflow_runtime') THEN
    CREATE ROLE orderflow_runtime LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    GRANT orderflow_runtime TO postgres;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA orderflow FROM PUBLIC;
GRANT USAGE ON SCHEMA orderflow TO orderflow_runtime;
GRANT EXECUTE ON FUNCTION orderflow.current_actor_id() TO orderflow_runtime;

GRANT SELECT ON orderflow.schema_migrations TO orderflow_runtime;
GRANT SELECT ON orderflow.workspaces TO orderflow_runtime;
GRANT SELECT ON orderflow.members TO orderflow_runtime;
GRANT SELECT ON orderflow.customers TO orderflow_runtime;
GRANT SELECT ON orderflow.products TO orderflow_runtime;
GRANT SELECT ON orderflow.product_aliases TO orderflow_runtime;
GRANT SELECT, UPDATE (on_hand, updated_at) ON orderflow.stock TO orderflow_runtime;
GRANT SELECT, INSERT ON orderflow.orders TO orderflow_runtime;
GRANT SELECT, INSERT ON orderflow.order_lines TO orderflow_runtime;
GRANT SELECT, INSERT ON orderflow.stock_movements TO orderflow_runtime;
GRANT SELECT, INSERT, UPDATE (count) ON orderflow.extraction_usage TO orderflow_runtime;

-- Members policy: independent of other table policies to prevent recursion.
CREATE POLICY members_select_own
  ON orderflow.members
  FOR SELECT
  TO orderflow_runtime
  USING (user_id = orderflow.current_actor_id());

-- Workspaces policy
CREATE POLICY workspaces_select_member
  ON orderflow.workspaces
  FOR SELECT
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = workspaces.id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

-- Customers policy
CREATE POLICY customers_select_member
  ON orderflow.customers
  FOR SELECT
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = customers.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

-- Products policy
CREATE POLICY products_select_member
  ON orderflow.products
  FOR SELECT
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = products.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

-- Product aliases policy
CREATE POLICY product_aliases_select_member
  ON orderflow.product_aliases
  FOR SELECT
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = product_aliases.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

-- Stock policies (SELECT + UPDATE only)
CREATE POLICY stock_select_member
  ON orderflow.stock
  FOR SELECT
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = stock.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

CREATE POLICY stock_update_member
  ON orderflow.stock
  FOR UPDATE
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = stock.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = stock.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

-- Orders policies (SELECT + INSERT only)
CREATE POLICY orders_select_member
  ON orderflow.orders
  FOR SELECT
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = orders.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

CREATE POLICY orders_insert_member
  ON orderflow.orders
  FOR INSERT
  TO orderflow_runtime
  WITH CHECK (
    created_by = orderflow.current_actor_id()
    AND EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = orders.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

-- Order lines policies (SELECT + INSERT only)
CREATE POLICY order_lines_select_member
  ON orderflow.order_lines
  FOR SELECT
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = order_lines.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

CREATE POLICY order_lines_insert_member
  ON orderflow.order_lines
  FOR INSERT
  TO orderflow_runtime
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = order_lines.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

-- Stock movements policies (SELECT + INSERT only)
CREATE POLICY stock_movements_select_member
  ON orderflow.stock_movements
  FOR SELECT
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = stock_movements.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

CREATE POLICY stock_movements_insert_member
  ON orderflow.stock_movements
  FOR INSERT
  TO orderflow_runtime
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = stock_movements.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

-- Extraction usage policies (SELECT + INSERT + UPDATE)
CREATE POLICY extraction_usage_select_member
  ON orderflow.extraction_usage
  FOR SELECT
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = extraction_usage.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  );

CREATE POLICY extraction_usage_insert_member
  ON orderflow.extraction_usage
  FOR INSERT
  TO orderflow_runtime
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = extraction_usage.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
    AND (
      user_id = orderflow.current_actor_id()
      OR (
        bucket_kind = 'day_workspace'
        AND user_id = '00000000-0000-0000-0000-000000000000'::uuid
      )
    )
  );

CREATE POLICY extraction_usage_update_member
  ON orderflow.extraction_usage
  FOR UPDATE
  TO orderflow_runtime
  USING (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = extraction_usage.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM orderflow.members m
      WHERE m.workspace_id = extraction_usage.workspace_id
        AND m.user_id = orderflow.current_actor_id()
    )
    AND (
      user_id = orderflow.current_actor_id()
      OR (
        bucket_kind = 'day_workspace'
        AND user_id = '00000000-0000-0000-0000-000000000000'::uuid
      )
    )
  );

INSERT INTO orderflow.schema_migrations (version)
VALUES ('0001_initial_schema')
ON CONFLICT (version) DO NOTHING;
