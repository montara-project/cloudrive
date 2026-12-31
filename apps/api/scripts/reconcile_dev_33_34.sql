-- Only for pre-PR #27 dev databases, with the API stopped.
-- After this script, run the previous release (5e83162) through version 40.
UPDATE public.schema_migrations SET version = 32
WHERE NOT dirty AND version IN (33, 34)
  AND to_regclass('public.account_directory_preferences') IS NOT NULL
  AND (version = 33 OR to_regclass('public.workspace_provider_presets') IS NOT NULL)
  AND to_regclass('public.virtual_pools') IS NULL
  AND to_regclass('public.virtual_objects') IS NULL;
