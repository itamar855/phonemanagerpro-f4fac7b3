-- Cópia semanal das mídias do chat e do CRM para o Backblaze B2 (domingo, depois dos comprovantes).
-- A função só copia e confere a assinatura (MD5); não apaga nada do Supabase.
do $$
declare b text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    foreach b in array array['chat_media', 'crm_media'] loop
      if not exists (select 1 from cron.job where jobname = 'backup-' || b) then
        perform cron.schedule('backup-' || b, case when b = 'chat_media' then '10 4 * * 0' else '20 4 * * 0' end,
          format($job$
            select net.http_post(
              url := 'https://hzrqtolfbwnmmeliazmh.supabase.co/functions/v1/comprovantes-backup',
              headers := jsonb_build_object('Content-Type', 'application/json',
                         'x-crm-internal', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret')),
              body := '{"action":"run","bucket":"%s","older_than_days":1,"limit":400}'::jsonb,
              timeout_milliseconds := 60000)
             where exists (select 1 from vault.decrypted_secrets where name = 'crm_cron_secret');
          $job$, b));
      end if;
    end loop;
  end if;
end $$;
