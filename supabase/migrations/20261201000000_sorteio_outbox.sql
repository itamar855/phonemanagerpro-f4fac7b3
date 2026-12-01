-- Integração com a plataforma de sorteio da loja.
-- Toda venda (aparelho em `sales`, acessório em `transactions`) entra numa fila (`sorteio_outbox`)
-- na MESMA transação da venda, por gatilho. A Edge Function `sorteio-sync` (cron a cada 1 min)
-- lê a fila e envia para SORTEIO_URL com assinatura HMAC. Sem SORTEIO_URL/SORTEIO_SEGREDO ela não envia nada.
-- Não altera nenhum fluxo de venda: só gatilhos AFTER que nunca bloqueiam a venda.

-- ------------------------------------------------------------------ fila

create table if not exists public.sorteio_outbox (
  id                bigint generated always as identity primary key,
  evento            text not null check (evento in ('venda.finalizada', 'venda.cancelada')),
  id_externo        text not null,
  payload           jsonb not null,
  tentativas        int not null default 0,
  proxima_tentativa timestamptz not null default now(),
  enviado_em        timestamptz,
  ultimo_erro       text,
  criado_em         timestamptz not null default now(),
  unique (evento, id_externo)
);

comment on table public.sorteio_outbox is
  'Fila de eventos de venda para a plataforma de sorteio. tentativas = 99: não tenta mais (erro 400 ou anulada).';

create index if not exists sorteio_outbox_pendentes
  on public.sorteio_outbox (proxima_tentativa)
  where enviado_em is null and tentativas < 99;

alter table public.sorteio_outbox enable row level security;
-- sem policies: o navegador (anon/authenticated) não lê nem escreve; só o servidor (service_role)
revoke all on public.sorteio_outbox from anon, authenticated;
grant all on public.sorteio_outbox to service_role;

-- ------------------------------------------------------------------ utilidades

-- Telefone para o sorteio: só dígitos, sem o 55 do país; DDD + número (10 ou 11 dígitos) ou null.
create or replace function public.sorteio_fone(p text)
returns text language sql immutable set search_path = public as $$
  select case when length(d) between 10 and 11 then d end
  from (
    select case when length(x) in (12, 13) and left(x, 2) = '55' then substr(x, 3) else x end as d
    from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as x) a
  ) b;
$$;

-- Data no horário de Brasília com o fuso escrito: 2026-12-05T14:32:00-03:00
create or replace function public.sorteio_data(p timestamptz)
returns text language sql stable set search_path = public as $$
  -- Brasília é -03:00 o ano todo (sem horário de verão desde 2019)
  select to_char(p at time zone 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') || '-03:00';
$$;

-- Nome do cliente que o PDV escreve na descrição: "PDV: 1x Capa → Maria [PIX]" → "Maria"
create or replace function public.sorteio_nome_pdv(p_desc text)
returns text language sql immutable set search_path = public as $$
  select nullif(btrim(regexp_replace(substring(p_desc from '.* → (.*)$'), '\s*\[[^\[]*\]\s*$', '')), '');
$$;

-- Põe uma venda finalizada na fila. Espera 30 s antes do primeiro envio
-- (se a venda for desfeita logo em seguida, nada é enviado).
create or replace function public.sorteio_enfileirar_venda(
  p_id_externo text, p_valor numeric, p_data timestamptz, p_referencia text, p_nome text, p_telefone text
) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.sorteio_outbox (evento, id_externo, payload, proxima_tentativa)
  values ('venda.finalizada', p_id_externo, jsonb_build_object(
      'evento', 'venda.finalizada',
      'id_externo', p_id_externo,
      'valor_centavos', round(coalesce(p_valor, 0) * 100)::bigint,
      'data_venda', public.sorteio_data(p_data),
      'referencia', p_referencia,
      'cliente', jsonb_build_object('nome', nullif(btrim(p_nome), ''), 'telefone', public.sorteio_fone(p_telefone))
    ), now() + interval '30 seconds')
  on conflict (evento, id_externo) do nothing;
end $$;

-- Cancelamento: só entra na fila se a venda entrou (vendas de antes da integração não geram nada).
-- O motivo é buscado pela função no envio (audit_logs), porque cancel_sale não guarda o motivo.
create or replace function public.sorteio_enfileirar_cancelamento(p_id_externo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.sorteio_outbox where evento = 'venda.finalizada' and id_externo = p_id_externo) then
    return;
  end if;
  insert into public.sorteio_outbox (evento, id_externo, payload)
  values ('venda.cancelada', p_id_externo, jsonb_build_object(
      'evento', 'venda.cancelada', 'id_externo', p_id_externo, 'motivo', null))
  on conflict (evento, id_externo) do nothing;
end $$;

-- ------------------------------------------------------------------ gatilhos: aparelhos (sales)

create or replace function public.sorteio_sales_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_nome text; v_fone text;
begin
  begin
    if tg_op = 'INSERT' then
      if new.customer_id is not null then
        select c.name, c.phone into v_nome, v_fone from public.customers c where c.id = new.customer_id;
      end if;
      perform public.sorteio_enfileirar_venda(
        'sales:' || new.id,
        new.sale_price,
        new.created_at,
        'VND-' || upper(left(new.id::text, 8)),
        coalesce(nullif(btrim(v_nome), ''), new.customer_name),
        coalesce(public.sorteio_fone(v_fone), new.customer_phone));
    else
      perform public.sorteio_enfileirar_cancelamento('sales:' || old.id);
    end if;
  exception when others then
    -- a venda nunca é bloqueada por causa do sorteio
    raise warning 'sorteio: não entrou na fila (%): %', tg_op, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists sorteio_sales_ins on public.sales;
create trigger sorteio_sales_ins after insert on public.sales
  for each row execute function public.sorteio_sales_trg();

drop trigger if exists sorteio_sales_del on public.sales;
create trigger sorteio_sales_del after delete on public.sales
  for each row execute function public.sorteio_sales_trg();

-- ------------------------------------------------------------------ gatilhos: acessórios (PDV em transactions)
-- Cada venda do PDV é exatamente UMA linha em transactions (pagamento misto vira uma linha só, [MISTO:...]),
-- então o id da linha é a chave da venda: 'acessorio:<transactions.id>'.
-- Cliente: metadata.customer_id → customers; senão metadata.customer_name/customer_phone; senão o nome da descrição.

create or replace function public.sorteio_acessorio_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_nome text; v_fone text; v_cid uuid;
begin
  begin
    if tg_op = 'INSERT' then
      if new.metadata ? 'customer_id' and coalesce(new.metadata->>'customer_id', '') ~* '^[0-9a-f-]{36}$' then
        v_cid := (new.metadata->>'customer_id')::uuid;
        select c.name, c.phone into v_nome, v_fone from public.customers c where c.id = v_cid;
      end if;
      perform public.sorteio_enfileirar_venda(
        'acessorio:' || new.id,
        new.amount,
        new.created_at,
        'PDV-' || upper(left(new.id::text, 8)),
        coalesce(nullif(btrim(v_nome), ''), nullif(btrim(new.metadata->>'customer_name'), ''), public.sorteio_nome_pdv(new.description)),
        coalesce(public.sorteio_fone(v_fone), new.metadata->>'customer_phone'));
    else
      perform public.sorteio_enfileirar_cancelamento('acessorio:' || old.id);
    end if;
  exception when others then
    raise warning 'sorteio: acessório não entrou na fila (%): %', tg_op, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists sorteio_acessorio_ins on public.transactions;
create trigger sorteio_acessorio_ins after insert on public.transactions
  for each row when (new.type = 'income' and new.category = 'acessorio')
  execute function public.sorteio_acessorio_trg();

drop trigger if exists sorteio_acessorio_del on public.transactions;
create trigger sorteio_acessorio_del after delete on public.transactions
  for each row when (old.type = 'income' and old.category = 'acessorio')
  execute function public.sorteio_acessorio_trg();

-- ------------------------------------------------------------------ fila: pegar o próximo lote (só o servidor)

-- 1) venda desfeita antes de qualquer envio (finalizada nunca tentada + cancelada): anula as duas;
--    cancelada de venda que não entrou no sorteio (finalizada morta): anula a cancelada.
-- 2) pega até 50 itens vencidos, em ordem, sem mandar cancelada antes da finalizada da mesma venda;
--    cada item pego conta 1 tentativa e fica reservado por 5 min (se a função cair, volta sozinho).
create or replace function public.sorteio_outbox_claim(p_limit int default 50)
returns setof public.sorteio_outbox language plpgsql security definer set search_path = public as $$
begin
  with par as (
    select f.id as fid, c.id as cid
    from public.sorteio_outbox f
    join public.sorteio_outbox c on c.id_externo = f.id_externo and c.evento = 'venda.cancelada'
    where f.evento = 'venda.finalizada' and f.enviado_em is null and f.tentativas = 0
      and c.enviado_em is null and c.tentativas < 99
    for update of f, c skip locked
  )
  update public.sorteio_outbox o
     set tentativas = 99, ultimo_erro = 'Anulada: venda desfeita antes do envio (nada enviado)'
    from par where o.id in (par.fid, par.cid);

  update public.sorteio_outbox c
     set tentativas = 99, ultimo_erro = 'Anulada: a venda não entrou no sorteio (cancelamento não enviado)'
   where c.evento = 'venda.cancelada' and c.enviado_em is null and c.tentativas < 99
     and exists (select 1 from public.sorteio_outbox f
                 where f.id_externo = c.id_externo and f.evento = 'venda.finalizada'
                   and f.enviado_em is null and f.tentativas >= 99);

  return query
  with alvo as (
    select o.id from public.sorteio_outbox o
    where o.enviado_em is null and o.tentativas < 99 and o.proxima_tentativa <= now()
      and (o.evento = 'venda.finalizada' or not exists (
            select 1 from public.sorteio_outbox f
            where f.id_externo = o.id_externo and f.evento = 'venda.finalizada'
              and f.enviado_em is null and f.tentativas < 99))
    order by o.criado_em, o.id
    limit greatest(1, least(coalesce(p_limit, 50), 50))
    for update skip locked
  )
  update public.sorteio_outbox o
     set tentativas = least(o.tentativas + 1, 98), proxima_tentativa = now() + interval '5 minutes'
    from alvo where o.id = alvo.id
  returning o.*;
end $$;

-- Motivo do cancelamento: o Vendas.tsx grava em audit_logs (DELETE_RECORD, after_state.reason) logo depois de apagar.
create or replace function public.sorteio_motivo(p_id_externo text)
returns text language sql stable security definer set search_path = public as $$
  select nullif(btrim(a.after_state->>'reason'), '')
  from public.audit_logs a
  where a.action = 'DELETE_RECORD'
    and a.entity_id::text = split_part(p_id_externo, ':', 2)
  order by a.created_at desc
  limit 1;
$$;

revoke all on function public.sorteio_outbox_claim(int) from public, anon, authenticated;
revoke all on function public.sorteio_motivo(text) from public, anon, authenticated;
revoke all on function public.sorteio_enfileirar_venda(text, numeric, timestamptz, text, text, text) from public, anon, authenticated;
revoke all on function public.sorteio_enfileirar_cancelamento(text) from public, anon, authenticated;
grant execute on function public.sorteio_outbox_claim(int) to service_role;
grant execute on function public.sorteio_motivo(text) to service_role;

-- ------------------------------------------------------------------ consulta: o que deu erro

create or replace view public.sorteio_outbox_erros
with (security_invoker = true) as
select id, evento, id_externo, tentativas,
       case when tentativas >= 99 then 'parado' else 'tentando de novo' end as situacao,
       ultimo_erro, proxima_tentativa, criado_em,
       payload->>'referencia' as referencia,
       payload->'cliente'->>'nome' as cliente
from public.sorteio_outbox
where enviado_em is null and ultimo_erro is not null and ultimo_erro not like 'Anulada:%'
order by criado_em desc;

revoke all on public.sorteio_outbox_erros from anon, authenticated;
grant select on public.sorteio_outbox_erros to service_role;

-- ------------------------------------------------------------------ cron: a cada 1 min, só chama a função se houver item vencido

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sorteio-sync', '* * * * *', $job$
      select net.http_post(
        url := 'https://hzrqtolfbwnmmeliazmh.supabase.co/functions/v1/sorteio-sync',
        headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-crm-internal', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret')),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000)
       where exists (select 1 from public.sorteio_outbox
                     where enviado_em is null and tentativas < 99 and proxima_tentativa <= now())
         and exists (select 1 from vault.decrypted_secrets where name = 'crm_cron_secret');
    $job$);
  end if;
end $$;
