-- Cópia semanal (domingo 04:00 UTC) dos comprovantes com mais de 60 dias para o Backblaze B2.
-- A função só copia e confere o tamanho; não apaga nada do Supabase.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and not exists (select 1 from cron.job where jobname = 'backup-comprovantes') then
    perform cron.schedule('backup-comprovantes', '0 4 * * 0', $job$
      select net.http_post(
        url := 'https://hzrqtolfbwnmmeliazmh.supabase.co/functions/v1/comprovantes-backup',
        headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-crm-internal', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret')),
        body := '{"action":"run","limit":200}'::jsonb,
        timeout_milliseconds := 60000)
       where exists (select 1 from vault.decrypted_secrets where name = 'crm_cron_secret');
    $job$);
  end if;
end $$;
