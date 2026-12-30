-- Run once before upgrading a pre-PR #27 dev database, with the API stopped.
-- Replay main from the last common version. Migrations 39 and 40 keep the existing dev tables.
UPDATE public.schema_migrations SET version = 32
WHERE NOT dirty AND version IN (33, 34)
  AND to_regclass('public.account_directory_preferences') IS NOT NULL
  AND (version = 33 OR to_regclass('public.workspace_provider_presets') IS NOT NULL)
  AND to_regclass('public.virtual_pools') IS NULL
  AND to_regclass('public.virtual_objects') IS NULL;
