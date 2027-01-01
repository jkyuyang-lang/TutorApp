-- Enable pg_cron and pg_net extensions (available on Supabase)
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema net;

-- Store the cron auth secret in Supabase Vault
-- Replace YOUR_SERVICE_ROLE_KEY with your actual Supabase service role key
select vault.create_secret(
  'YOUR_SERVICE_ROLE_KEY',
  'cron_auth_key',
  'Service role key used by pg_cron to authenticate API calls'
);

-- Helper function to get the auth header from vault
create or replace function get_cron_auth_header()
returns text
language sql
security definer
as $$
  select 'Bearer ' || decrypted_secret
  from vault.decrypted_secrets
  where name = 'cron_auth_key'
  limit 1;
$$;

-- Schedule lesson reminders every 5 minutes
-- Sends 24h, 1h, and 15min reminders (with email for 15min)
select cron.schedule(
  'lesson-reminders',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://tutoringhive.com/api/cron/reminders',
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', get_cron_auth_header()
    )
  );
  $$
);

-- Schedule hold expiration every 5 minutes
select cron.schedule(
  'expire-holds',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://tutoringhive.com/api/cron/expire-holds',
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', get_cron_auth_header()
    )
  );
  $$
);

-- Schedule lesson auto-completion every 15 minutes
select cron.schedule(
  'complete-lessons',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://tutoringhive.com/api/cron/complete-lessons',
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', get_cron_auth_header()
    )
  );
  $$
);
