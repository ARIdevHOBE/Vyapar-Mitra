-- OrderFlow / VyaparVaani Stage A Synthetic Seed Fixtures
-- Authority: SCHEMA.md, PHASES.md, TESTING.md
-- Note: Requires auth.users rows for operator A and operator B to exist beforehand
-- (provisioned via Supabase Auth admin API or db/local-dev-auth-setup.sql).

-- Deterministic UUIDs for Stage A rehearsal & automated verification
-- Workspace A: 11111111-1111-4111-8111-111111111111
-- Workspace B: 22222222-2222-4222-8222-222222222222

INSERT INTO orderflow.workspaces (id, name, timezone, currency)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'Bharat FMCG Wholesale (Demo)', 'Asia/Kolkata', 'INR'),
  ('22222222-2222-4222-8222-222222222222', 'Metro Agencies (Isolation Test)', 'Asia/Kolkata', 'INR')
ON CONFLICT (id) DO NOTHING;

INSERT INTO orderflow.members (user_id, workspace_id)
VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222')
ON CONFLICT (user_id, workspace_id) DO NOTHING;

-- Workspace A Customers
INSERT INTO orderflow.customers (id, workspace_id, name, name_key, locality, default_address, discount_bps, active)
VALUES
  (
    'c1111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111111',
    'Sharma Traders',
    'sharma traders',
    'Park Road',
    '14 Park Road',
    500,
    true
  ),
  (
    'c1111111-1111-4111-8111-111111111102',
    '11111111-1111-4111-8111-111111111111',
    'Gupta Stores',
    'gupta stores',
    'East Market',
    'Shop 12, East Market',
    0,
    true
  ),
  (
    'c1111111-1111-4111-8111-111111111103',
    '11111111-1111-4111-8111-111111111111',
    'Gupta Stores',
    'gupta stores',
    'West Market',
    'Plot 7, West Market',
    250,
    true
  ),
  -- Workspace B Customers (independently keyed copies for tenant isolation tests)
  (
    'c2222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222222',
    'Sharma Traders',
    'sharma traders',
    'Station Road',
    '99 Station Road',
    300,
    true
  ),
  (
    'c2222222-2222-4222-8222-222222222202',
    '22222222-2222-4222-8222-222222222222',
    'Verma Kirana',
    'verma kirana',
    'Link Road',
    '22 Link Road',
    0,
    true
  )
ON CONFLICT (id) DO NOTHING;

-- Workspace A & B Products
INSERT INTO orderflow.products (id, workspace_id, sku, name, name_key, variant_label, sell_unit, unit_price_paise, active)
VALUES
  (
    'd1111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111111',
    'COLA750',
    'Classic Cola 750 ml',
    'classic cola 750 ml',
    'Classic 750 ml',
    'bottle',
    4000,
    true
  ),
  (
    'd1111111-1111-4111-8111-111111111102',
    '11111111-1111-4111-8111-111111111111',
    'ZERO750',
    'Zero Cola 750 ml',
    'zero cola 750 ml',
    'Zero 750 ml',
    'bottle',
    4500,
    true
  ),
  (
    'd1111111-1111-4111-8111-111111111103',
    '11111111-1111-4111-8111-111111111111',
    'SOAP100',
    'Neem Soap 100 g',
    'neem soap 100 g',
    '100 g',
    'pack',
    3000,
    true
  ),
  -- Workspace B Products (independently keyed)
  (
    'd2222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222222',
    'COLA750',
    'Classic Cola 750 ml',
    'classic cola 750 ml',
    'Classic 750 ml',
    'bottle',
    4200,
    true
  ),
  (
    'd2222222-2222-4222-8222-222222222202',
    '22222222-2222-4222-8222-222222222222',
    'SOAP100',
    'Neem Soap 100 g',
    'neem soap 100 g',
    '100 g',
    'pack',
    3200,
    true
  )
ON CONFLICT (id) DO NOTHING;

-- Product Aliases
INSERT INTO orderflow.product_aliases (workspace_id, product_id, alias_key)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111101', 'coke 750'),
  ('11111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111102', 'coke 750'),
  ('11111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111101', 'classic 750'),
  ('11111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111103', 'neem sabun'),
  ('11111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111103', 'नीम साबुन'),
  ('22222222-2222-4222-8222-222222222222', 'd2222222-2222-4222-8222-222222222201', 'classic 750'),
  ('22222222-2222-4222-8222-222222222222', 'd2222222-2222-4222-8222-222222222202', 'neem sabun')
ON CONFLICT (workspace_id, product_id, alias_key) DO NOTHING;

-- Opening Stock Balances
INSERT INTO orderflow.stock (workspace_id, product_id, opening_qty, on_hand)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111101', 30, 30),
  ('11111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111102', 12, 12),
  ('11111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111103', 50, 50),
  ('22222222-2222-4222-8222-222222222222', 'd2222222-2222-4222-8222-222222222201', 25, 25),
  ('22222222-2222-4222-8222-222222222222', 'd2222222-2222-4222-8222-222222222202', 40, 40)
ON CONFLICT (workspace_id, product_id) DO NOTHING;

INSERT INTO orderflow.schema_migrations (version)
VALUES ('0002_seed_fixtures')
ON CONFLICT (version) DO NOTHING;
