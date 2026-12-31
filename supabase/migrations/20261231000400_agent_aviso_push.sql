-- Agente: aviso no celular do dono (Web Push) e vigia o dia todo.
-- 1) audit_findings.notified_at: o achado já foi avisado no celular (só avisa o que é novo).
-- 2) vigia passa de 1x/dia para de 30 em 30 min das 08:00 às 20:30 de Brasília (11:00–23:30 UTC).
--    As regras olham o estado de hoje e o upsert não duplica achado, então rodar mais vezes só pega mais cedo.
-- 3) cron "agente-alerta": 5 min depois de cada rodada do vigia (08:05–20:35 BRT), chama a função agent-notify
--    (action alert): se houve achado novo, manda push só para o dono. Silêncio quando não há nada novo.
-- 4) cron "agente-aviso": todo dia 08:02 BRT (logo depois da 1ª rodada do vigia e antes do 1º alerta), resumo do dia:
--    achados novos da noite + números de ontem. De madrugada fica tudo em silêncio.
-- A chamada usa a senha interna guardada no cofre do banco. Nada aqui abre dado novo: audit_findings continua só do dono (RLS).

BEGIN;

ALTER TABLE public.audit_findings ADD COLUMN IF NOT EXISTS notified_at timestamptz;
-- Os achados que já existem hoje (45) saem no primeiro resumo; depois só os novos.
CREATE INDEX IF NOT EXISTS audit_findings_to_notify ON public.audit_findings (status) WHERE notified_at IS NULL;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('agente-vigia') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'agente-vigia');
    PERFORM cron.schedule('agente-vigia', '0,30 11-23 * * *', 'SELECT private.audit_run()');

    PERFORM cron.unschedule('agente-alerta') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'agente-alerta');
    PERFORM cron.schedule('agente-alerta', '5,35 11-23 * * *', $job$
      select net.http_post(
        url := 'https://hzrqtolfbwnmmeliazmh.supabase.co/functions/v1/agent-notify',
        headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-crm-internal', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret')),
        body := '{"action":"alert"}'::jsonb,
        timeout_milliseconds := 30000)
       where exists (select 1 from vault.decrypted_secrets where name = 'crm_cron_secret');
    $job$);

    PERFORM cron.unschedule('agente-aviso') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'agente-aviso');
    PERFORM cron.schedule('agente-aviso', '2 11 * * *', $job$
      select net.http_post(
        url := 'https://hzrqtolfbwnmmeliazmh.supabase.co/functions/v1/agent-notify',
        headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-crm-internal', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret')),
        body := '{"action":"digest"}'::jsonb,
        timeout_milliseconds := 30000)
       where exists (select 1 from vault.decrypted_secrets where name = 'crm_cron_secret');
    $job$);
  END IF;
END
$cron$;

COMMIT;
