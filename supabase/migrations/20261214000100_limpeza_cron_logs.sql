-- Limpeza do histórico de execução dos agendamentos (pg_cron).
-- As tarefas de todo minuto (crm-dispatch, crm-meta-flush, sorteio-sync) geravam ~117 mil linhas
-- (~176 MB, 83% do banco). Guarda só 3 dias e apaga o resto todo dia às 03:15 (UTC).
DELETE FROM cron.job_run_details WHERE end_time < now() - interval '3 days';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'limpar-cron-log') THEN
    PERFORM cron.schedule('limpar-cron-log', '15 3 * * *',
      $job$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '3 days'$job$);
  END IF;
END $$;
