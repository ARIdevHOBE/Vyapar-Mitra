-- Local PostgreSQL development/test auth stub.
-- Only for non-Supabase PostgreSQL instances (Supabase already provides auth.users).

CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY,
  email text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO auth.users (id, email)
VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'operator.a@orderflow.local'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'operator.b@orderflow.local')
ON CONFLICT (id) DO NOTHING;
