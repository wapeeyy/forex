-- Runs FIRST. Restores Supabase's classic default table privileges in schema public, so every later migration behaves
-- exactly as tested — also on projects created with "Grant API access to new tables automatically" switched OFF.
-- Safe: every APEX table enables RLS and later migrations revoke what each role must not have. No data, no tables.
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
