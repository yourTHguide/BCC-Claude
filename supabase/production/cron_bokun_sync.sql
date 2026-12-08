-- Bókun sync schedule — PRODUCTION. NOT APPLIED YET (still true 8 Dec 2026;
-- automatic import approved by the owner, planned for ops Phase 2): only with the owner's
-- go-ahead, after migration 20261127000001_bokun_sync_shadow (applied) and
-- 20261213000001_ops_activity are applied and the code is live on production.
-- Live import also needs Vercel Production BOKUN_SYNC_MODE=live; without it the
-- job runs in shadow mode (copy + log only).
--
-- Every 10 minutes the database calls
-- https://www.bestnightlifethailand.com/api/cron/bokun-sync, which reads
-- Bókun and, in live mode, applies the changes (lib/bokun/live.ts).
-- Uses pg_cron + pg_net, already enabled for the SMC email retry: no new service, no cost.
--
-- Vault secrets (Supabase → Project Settings → Vault):
--   bokun_sync_url     added with this file
--   bokun_sync_secret  added by the owner: same value as Vercel Production
--                      BOKUN_SYNC_SECRET (24+ characters). Until it exists the job does nothing.
-- Stop it any time: select cron.unschedule('bokun-sync');

SELECT cron.schedule(
  'bokun-sync',
  '*/10 * * * *',
  $job$
  SELECT net.http_post(
    url     := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'bokun_sync_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'bokun_sync_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 55000
  )
  WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'bokun_sync_secret');
  $job$
);

SELECT vault.create_secret('https://www.bestnightlifethailand.com/api/cron/bokun-sync', 'bokun_sync_url', 'Bókun sync endpoint (production)');
