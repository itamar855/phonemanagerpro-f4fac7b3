-- Agente (chat do dono): consultas de leitura de TODAS as áreas do sistema.
-- Mesma regra das anteriores: só o dono (private.is_agent_owner), loja conferida (app_store_access), SECURITY DEFINER,
-- somente leitura (STABLE) e NUNCA dado pessoal de cliente: nada de nome, telefone, CPF, e-mail, endereço, senha do aparelho,
-- IMEI, assinatura ou texto livre de observação. Só números, status, modelos e nomes de funcionários.
--   agent_os_query       OS: contagem por status, abertas agora e lista das mais recentes (número, aparelho, defeito, técnico, preço)
--   agent_sales_query    vendas: totais, forma de pagamento, troca, desconto, comissão e lista das mais recentes (produto, vendedor)
--   agent_cash_query     Caixa/financeiro: movimento por tipo e categoria, pendente x confirmado, caixas abertos/fechados e diferença
--   agent_stock_search   estoque por modelo (celular, peça, acessório): custo, preço, dias parado
--   agent_team           equipe: nome, cargo, loja e percentuais de comissão
--   agent_crm_summary    CRM em números: conversas, negócios por etapa/responsável (sem nome de contato nem título do negócio)
--   agent_tradein_query  trocas (trade-in): simuladas x aceitas, valor acordado, aceitas sem venda, modelos mais avaliados

BEGIN;

-- trava comum: dono, loja e período
CREATE OR REPLACE FUNCTION private.agent_guard(p_store uuid, p_from date, p_to date, p_need_period boolean)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT private.is_agent_owner() THEN
    RAISE EXCEPTION 'AGENT_OWNER_ONLY: Recurso exclusivo do dono do agente' USING ERRCODE = '42501';
  END IF;
  IF p_store IS NOT NULL AND NOT public.app_store_access(p_store) THEN
    RAISE EXCEPTION 'STORE_ACCESS_DENIED: Sem acesso à loja' USING ERRCODE = '42501';
  END IF;
  IF p_need_period AND (p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400) THEN
    RAISE EXCEPTION 'INVALID_PERIOD: Período inválido';
  END IF;
END;
$function$;

-- texto de busca seguro: sem curingas, até 40 letras; vazio vira nulo
CREATE OR REPLACE FUNCTION private.agent_clean_text(p_text text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT NULLIF(left(btrim(regexp_replace(COALESCE(p_text, ''), '[%_\\]', '', 'g')), 40), '');
$function$;

-- 1) OS ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.agent_os_query(p_store uuid, p_from date, p_to date, p_status text DEFAULT NULL, p_text text DEFAULT NULL, p_person text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_text text := private.agent_clean_text(p_text);
  v_person text := private.agent_clean_text(p_person);
  v_status text := NULLIF(btrim(COALESCE(p_status, '')), '');
  v_res jsonb;
BEGIN
  PERFORM private.agent_guard(p_store, p_from, p_to, true);

  WITH b AS (
    SELECT o.id, o.order_number, o.device_brand, o.device_model, o.reported_defect, o.status, o.created_at, o.delivered_at,
           COALESCE(o.final_price, o.estimated_price, 0) AS preco, o.payment_method,
           st.name AS loja, COALESCE(pr.display_name, 'Sem técnico') AS tecnico
      FROM public.service_orders o
      LEFT JOIN public.stores st ON st.id = o.store_id
      LEFT JOIN public.profiles pr ON pr.user_id = COALESCE(o.completed_by, o.technician_id)
     WHERE (p_store IS NULL OR o.store_id = p_store)
       AND ((o.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
            OR (o.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to)
       AND (v_status IS NULL OR o.status = v_status)
       AND (v_text IS NULL OR o.order_number::text = v_text OR (COALESCE(o.device_brand, '') || ' ' || COALESCE(o.device_model, '')) ILIKE '%' || v_text || '%')
       AND (v_person IS NULL OR pr.display_name ILIKE '%' || v_person || '%')
  )
  SELECT jsonb_build_object(
    'de', p_from, 'ate', p_to,
    'total_no_periodo', (SELECT count(*) FROM b),
    'valor_total', (SELECT COALESCE(round(sum(preco), 2), 0) FROM b),
    'por_status', COALESCE((SELECT jsonb_object_agg(status, q) FROM (SELECT status, count(*) AS q FROM b GROUP BY status) x), '{}'::jsonb),
    'por_tecnico', COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', tecnico, 'qtd', q, 'total', t) ORDER BY q DESC)
                               FROM (SELECT tecnico, count(*) AS q, round(sum(preco), 2) AS t FROM b GROUP BY tecnico) x), '[]'::jsonb),
    'abertas_agora_na_rede', (SELECT count(*) FROM public.service_orders o2
                               WHERE (p_store IS NULL OR o2.store_id = p_store) AND o2.status NOT IN ('delivered', 'cancelled')),
    'abertas_mais_antigas_de_todo_o_historico', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                  'os', order_number, 'loja', loja, 'aparelho', aparelho, 'status', status, 'entrada', entrada, 'dias_aberta', dias) ORDER BY entrada)
                  FROM (SELECT o3.order_number, st3.name AS loja, btrim(COALESCE(o3.device_brand, '') || ' ' || COALESCE(o3.device_model, '')) AS aparelho, o3.status,
                               (o3.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS entrada,
                               ((now() AT TIME ZONE 'America/Sao_Paulo')::date - (o3.created_at AT TIME ZONE 'America/Sao_Paulo')::date) AS dias
                          FROM public.service_orders o3 LEFT JOIN public.stores st3 ON st3.id = o3.store_id
                         WHERE (p_store IS NULL OR o3.store_id = p_store) AND o3.status NOT IN ('delivered', 'cancelled')
                           AND (v_text IS NULL OR o3.order_number::text = v_text OR (COALESCE(o3.device_brand, '') || ' ' || COALESCE(o3.device_model, '')) ILIKE '%' || v_text || '%')
                         ORDER BY o3.created_at LIMIT 8) m), '[]'::jsonb),
    'ultimas', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                  'os', order_number, 'loja', loja, 'aparelho', btrim(COALESCE(device_brand, '') || ' ' || COALESCE(device_model, '')),
                  'defeito', left(COALESCE(reported_defect, ''), 80), 'status', status, 'tecnico', tecnico, 'valor', round(preco, 2),
                  'pagamento', payment_method, 'entrada', (created_at AT TIME ZONE 'America/Sao_Paulo')::date,
                  'entrega', (delivered_at AT TIME ZONE 'America/Sao_Paulo')::date) ORDER BY created_at DESC)
                  FROM (SELECT * FROM b ORDER BY created_at DESC LIMIT 25) l), '[]'::jsonb)
  ) INTO v_res;
  RETURN v_res;
END;
$function$;

-- 2) Vendas --------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.agent_sales_query(p_store uuid, p_from date, p_to date, p_person text DEFAULT NULL, p_text text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_text text := private.agent_clean_text(p_text);
  v_person text := private.agent_clean_text(p_person);
  v_res jsonb;
BEGIN
  PERFORM private.agent_guard(p_store, p_from, p_to, true);

  WITH b AS (
    SELECT s.id, s.created_at, s.sale_price, COALESCE(s.discount, 0) AS desconto, COALESCE(s.trade_in_value, 0) AS troca,
           s.trade_in_device_name, COALESCE(s.payment_cash, 0) AS dinheiro, COALESCE(s.payment_card, 0) AS cartao,
           COALESCE(s.payment_pix, 0) AS pix, s.installments, COALESCE(s.commission_value, 0) AS comissao,
           st.name AS loja, COALESCE(pr.display_name, 'Sem vendedor') AS vendedor,
           btrim(COALESCE(p.brand, '') || ' ' || COALESCE(p.model, '') || ' ' || COALESCE(p.capacity, '')) AS produto, p.product_type
      FROM public.sales s
      LEFT JOIN public.stores st ON st.id = s.store_id
      LEFT JOIN public.profiles pr ON pr.user_id = COALESCE(s.seller_id, s.created_by)
      LEFT JOIN public.products p ON p.id = s.product_id
     WHERE (p_store IS NULL OR s.store_id = p_store)
       AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
       AND (v_person IS NULL OR pr.display_name ILIKE '%' || v_person || '%')
       AND (v_text IS NULL OR (COALESCE(p.brand, '') || ' ' || COALESCE(p.model, '')) ILIKE '%' || v_text || '%')
  )
  SELECT jsonb_build_object(
    'de', p_from, 'ate', p_to,
    'qtd', (SELECT count(*) FROM b),
    'total_vendido', (SELECT COALESCE(round(sum(sale_price), 2), 0) FROM b),
    'ticket_medio', (SELECT COALESCE(round(avg(sale_price), 2), 0) FROM b),
    'descontos_dados', (SELECT COALESCE(round(sum(desconto), 2), 0) FROM b),
    'aparelhos_recebidos_na_troca', (SELECT COALESCE(round(sum(troca), 2), 0) FROM b),
    'pago_em_dinheiro', (SELECT COALESCE(round(sum(dinheiro), 2), 0) FROM b),
    'pago_no_cartao', (SELECT COALESCE(round(sum(cartao), 2), 0) FROM b),
    'pago_no_pix', (SELECT COALESCE(round(sum(pix), 2), 0) FROM b),
    'comissao_das_vendas', (SELECT COALESCE(round(sum(comissao), 2), 0) FROM b),
    'observacao', 'Cada venda é paga com a soma de dinheiro, cartão, pix e aparelho dado na troca; por isso total_vendido pode ser maior que dinheiro+cartão+pix.',
    'por_vendedor', COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', vendedor, 'qtd', q, 'total', t) ORDER BY t DESC)
                                FROM (SELECT vendedor, count(*) AS q, round(sum(sale_price), 2) AS t FROM b GROUP BY vendedor) x), '[]'::jsonb),
    'por_loja', COALESCE((SELECT jsonb_agg(jsonb_build_object('loja', loja, 'qtd', q, 'total', t) ORDER BY t DESC)
                            FROM (SELECT loja, count(*) AS q, round(sum(sale_price), 2) AS t FROM b GROUP BY loja) x), '[]'::jsonb),
    'por_produto', COALESCE((SELECT jsonb_agg(jsonb_build_object('produto', produto, 'qtd', q, 'total', t) ORDER BY q DESC, t DESC)
                               FROM (SELECT produto, count(*) AS q, round(sum(sale_price), 2) AS t FROM b GROUP BY produto ORDER BY count(*) DESC, sum(sale_price) DESC LIMIT 12) x), '[]'::jsonb),
    'ultimas', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                  'data', (created_at AT TIME ZONE 'America/Sao_Paulo')::date, 'loja', loja, 'vendedor', vendedor, 'produto', produto,
                  'valor', round(sale_price, 2), 'desconto', round(desconto, 2), 'troca', round(troca, 2), 'aparelho_da_troca', trade_in_device_name,
                  'dinheiro', round(dinheiro, 2), 'cartao', round(cartao, 2), 'pix', round(pix, 2), 'parcelas', installments,
                  'comissao', round(comissao, 2)) ORDER BY created_at DESC)
                  FROM (SELECT * FROM b ORDER BY created_at DESC LIMIT 25) l), '[]'::jsonb)
  ) INTO v_res;
  RETURN v_res;
END;
$function$;

-- 3) Caixa e financeiro -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.agent_cash_query(p_store uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_res jsonb;
BEGIN
  PERFORM private.agent_guard(p_store, p_from, p_to, true);

  SELECT jsonb_build_object(
    'de', p_from, 'ate', p_to,
    'entradas_confirmadas', COALESCE((SELECT round(sum(amount), 2) FROM public.transactions t WHERE (p_store IS NULL OR t.store_id = p_store)
         AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to AND t.type IN ('income', 'sale') AND t.status IN ('confirmed', 'completed')), 0),
    'entradas_pendentes', COALESCE((SELECT round(sum(amount), 2) FROM public.transactions t WHERE (p_store IS NULL OR t.store_id = p_store)
         AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to AND t.type IN ('income', 'sale') AND t.status = 'pending'), 0),
    'saidas_confirmadas', COALESCE((SELECT round(sum(amount), 2) FROM public.transactions t WHERE (p_store IS NULL OR t.store_id = p_store)
         AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to AND t.type LIKE 'expense%' AND t.status IN ('confirmed', 'completed')), 0),
    'por_tipo_e_categoria', COALESCE((SELECT jsonb_agg(jsonb_build_object('tipo', type, 'categoria', COALESCE(category, 'sem categoria'), 'status', COALESCE(status, '-'), 'qtd', q, 'total', t) ORDER BY t DESC)
         FROM (SELECT type, category, status, count(*) AS q, round(sum(amount), 2) AS t FROM public.transactions t
                WHERE (p_store IS NULL OR t.store_id = p_store) AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
                GROUP BY type, category, status ORDER BY sum(amount) DESC LIMIT 30) x), '[]'::jsonb),
    'caixas', COALESCE((SELECT jsonb_agg(jsonb_build_object('loja', loja, 'aberto_em', aberto, 'fechado_em', fechado, 'status', status,
                  'abertura', abertura, 'fechamento', fechamento, 'esperado', esperado, 'diferenca', diferenca, 'motivo_da_diferenca', left(COALESCE(motivo, ''), 80)) ORDER BY aberto DESC)
         FROM (SELECT st.name AS loja, (c.opened_at AT TIME ZONE 'America/Sao_Paulo')::date AS aberto, (c.closed_at AT TIME ZONE 'America/Sao_Paulo')::date AS fechado,
                      c.status, c.opening_amount AS abertura, c.closing_amount AS fechamento, c.expected_amount AS esperado, c.difference AS diferenca, c.difference_reason AS motivo, c.opened_at
                 FROM public.cash_registers c LEFT JOIN public.stores st ON st.id = c.store_id
                WHERE (p_store IS NULL OR c.store_id = p_store) AND (c.opened_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
                ORDER BY c.opened_at DESC LIMIT 20) x), '[]'::jsonb),
    'despesas_fixas_ativas_por_mes', COALESCE((SELECT round(sum(amount), 2) FROM public.fixed_expenses f WHERE f.active AND (p_store IS NULL OR f.store_id = p_store)), 0),
    'contas_bancarias_cadastradas', (SELECT count(*) FROM public.store_bank_accounts a WHERE (p_store IS NULL OR a.store_id = p_store))
  ) INTO v_res;
  RETURN v_res;
END;
$function$;

-- 4) Estoque por modelo ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.agent_stock_search(p_store uuid, p_text text DEFAULT NULL, p_type text DEFAULT NULL, p_status text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_text text := private.agent_clean_text(p_text);
  v_type text := NULLIF(btrim(COALESCE(p_type, '')), '');
  v_status text := COALESCE(NULLIF(btrim(COALESCE(p_status, '')), ''), 'in_stock');
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_res jsonb;
BEGIN
  PERFORM private.agent_guard(p_store, NULL, NULL, false);

  WITH b AS (
    SELECT p.id, st.name AS loja, p.product_type, btrim(COALESCE(p.brand, '') || ' ' || COALESCE(p.model, '')) AS modelo, p.capacity, p.color, p.condition,
           p.status, p.cost_price, p.sale_price, p.battery_percentage, left(COALESCE(array_to_string(p.defects, ', '), ''), 80) AS defeitos,
           v_today - (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dias_no_estoque
      FROM public.products p LEFT JOIN public.stores st ON st.id = p.store_id
     WHERE (p_store IS NULL OR p.store_id = p_store)
       AND p.status = v_status
       AND (v_type IS NULL OR p.product_type = v_type)
       AND (v_text IS NULL OR (COALESCE(p.brand, '') || ' ' || COALESCE(p.model, '') || ' ' || COALESCE(p.name, '')) ILIKE '%' || v_text || '%')
  )
  SELECT jsonb_build_object(
    'status_consultado', v_status,
    'qtd', (SELECT count(*) FROM b),
    'custo_total', (SELECT COALESCE(round(sum(cost_price), 2), 0) FROM b),
    'preco_total', (SELECT COALESCE(round(sum(sale_price), 2), 0) FROM b),
    'por_tipo', COALESCE((SELECT jsonb_object_agg(COALESCE(product_type, 'sem tipo'), q) FROM (SELECT product_type, count(*) AS q FROM b GROUP BY product_type) x), '{}'::jsonb),
    'por_loja', COALESCE((SELECT jsonb_agg(jsonb_build_object('loja', loja, 'qtd', q, 'custo', c)) FROM (SELECT loja, count(*) AS q, round(sum(cost_price), 2) AS c FROM b GROUP BY loja) x), '[]'::jsonb),
    'itens', COALESCE((SELECT jsonb_agg(jsonb_build_object('loja', loja, 'tipo', product_type, 'modelo', modelo, 'capacidade', capacity, 'cor', color,
                  'condicao', condition, 'bateria', battery_percentage, 'defeitos', defeitos, 'custo', cost_price, 'preco', sale_price, 'dias_no_estoque', dias_no_estoque)
                  ORDER BY dias_no_estoque DESC)
                  FROM (SELECT * FROM b ORDER BY dias_no_estoque DESC LIMIT 30) l), '[]'::jsonb)
  ) INTO v_res;
  RETURN v_res;
END;
$function$;

-- 5) Equipe -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.agent_team(p_store uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.agent_guard(p_store, NULL, NULL, false);
  RETURN jsonb_build_object('pessoas', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('nome', pr.display_name, 'cargo', ur.role, 'loja', st.name,
             'comissao_vendas_percent', ur.commission_sales_percent, 'comissao_reparo_percent', ur.commission_repair_percent,
             'comissao_servicos_percent', ur.commission_services_percent, 'ganha_comissao_de_vendas', ur.commission_on_sales,
             'ganha_comissao_de_servicos', ur.commission_on_services) ORDER BY pr.display_name)
      FROM public.user_roles ur
      JOIN public.profiles pr ON pr.user_id = ur.user_id
      LEFT JOIN public.stores st ON st.id = pr.store_id
     WHERE (p_store IS NULL OR pr.store_id = p_store OR pr.store_id IS NULL)), '[]'::jsonb));
END;
$function$;

-- 6) CRM em números ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.agent_crm_summary(p_store uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_res jsonb;
BEGIN
  PERFORM private.agent_guard(p_store, p_from, p_to, true);

  SELECT jsonb_build_object(
    'de', p_from, 'ate', p_to,
    'conversas_abertas_agora', (SELECT count(*) FROM public.crm_conversations c WHERE c.status = 'open' AND (p_store IS NULL OR c.store_id = p_store)),
    'conversas_novas_no_periodo', (SELECT count(*) FROM public.crm_conversations c WHERE (p_store IS NULL OR c.store_id = p_store)
         AND (c.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to),
    'conversas_esperando_resposta_nossa', (SELECT count(*) FROM public.crm_conversations c WHERE c.status = 'open' AND c.last_message_direction = 'in' AND (p_store IS NULL OR c.store_id = p_store)),
    'conversas_com_mensagem_nao_lida', (SELECT count(*) FROM public.crm_conversations c WHERE c.status = 'open' AND COALESCE(c.unread_count, 0) > 0 AND (p_store IS NULL OR c.store_id = p_store)),
    'negocios_abertos', (SELECT count(*) FROM public.crm_deals d WHERE d.status = 'open' AND (p_store IS NULL OR d.store_id = p_store)),
    'valor_dos_negocios_abertos', (SELECT COALESCE(round(sum(d.value), 2), 0) FROM public.crm_deals d WHERE d.status = 'open' AND (p_store IS NULL OR d.store_id = p_store)),
    'negocios_ganhos_no_periodo', (SELECT jsonb_build_object('qtd', count(*), 'valor', COALESCE(round(sum(d.value), 2), 0)) FROM public.crm_deals d
         WHERE d.status = 'won' AND (p_store IS NULL OR d.store_id = p_store) AND (d.won_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to),
    'negocios_perdidos_no_periodo', (SELECT jsonb_build_object('qtd', count(*), 'valor', COALESCE(round(sum(d.value), 2), 0)) FROM public.crm_deals d
         WHERE d.status = 'lost' AND (p_store IS NULL OR d.store_id = p_store) AND (d.lost_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to),
    'negocios_abertos_por_responsavel', COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', COALESCE(pr.display_name, 'Sem responsável'), 'qtd', q, 'valor', v) ORDER BY q DESC)
         FROM (SELECT d.owner_id, count(*) AS q, round(COALESCE(sum(d.value), 0), 2) AS v FROM public.crm_deals d
                WHERE d.status = 'open' AND (p_store IS NULL OR d.store_id = p_store) GROUP BY d.owner_id) x
         LEFT JOIN public.profiles pr ON pr.user_id = x.owner_id), '[]'::jsonb),
    'leads_por_origem_no_periodo', COALESCE((SELECT jsonb_object_agg(COALESCE(origin_channel, 'sem origem'), q)
         FROM (SELECT d.origin_channel, count(*) AS q FROM public.crm_deals d WHERE (p_store IS NULL OR d.store_id = p_store)
                AND (d.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to GROUP BY d.origin_channel) x), '{}'::jsonb)
  ) INTO v_res;
  RETURN v_res;
END;
$function$;

-- 7) Trocas (trade-in) ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.agent_tradein_query(p_store uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_res jsonb;
BEGIN
  PERFORM private.agent_guard(p_store, p_from, p_to, true);

  WITH b AS (
    SELECT e.status, e.brand, e.model, e.storage, e.agreed_value, e.sale_id, e.blocked
      FROM public.tradein_evaluations e
     WHERE (p_store IS NULL OR e.store_id = p_store)
       AND (e.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  )
  SELECT jsonb_build_object(
    'de', p_from, 'ate', p_to,
    'avaliacoes', (SELECT count(*) FROM b),
    'por_status', COALESCE((SELECT jsonb_object_agg(status, q) FROM (SELECT status, count(*) AS q FROM b GROUP BY status) x), '{}'::jsonb),
    'aceitas_valor_acordado_total_de_todas_as_aceitas', (SELECT COALESCE(round(sum(agreed_value) FILTER (WHERE status = 'aceita'), 2), 0) FROM b),
    'aceitas_qtd', (SELECT count(*) FROM b WHERE status = 'aceita'),
    'aceitas_sem_venda_qtd', (SELECT count(*) FROM b WHERE status = 'aceita' AND sale_id IS NULL),
    'aceitas_sem_venda_valor_acordado', (SELECT COALESCE(round(sum(agreed_value), 2), 0) FROM b WHERE status = 'aceita' AND sale_id IS NULL),
    'bloqueadas', (SELECT count(*) FROM b WHERE blocked),
    'modelos_mais_avaliados', COALESCE((SELECT jsonb_agg(jsonb_build_object('modelo', m, 'qtd', q) ORDER BY q DESC)
         FROM (SELECT btrim(COALESCE(brand, '') || ' ' || COALESCE(model, '') || ' ' || COALESCE(storage, '')) AS m, count(*) AS q FROM b GROUP BY 1 ORDER BY count(*) DESC LIMIT 10) x), '[]'::jsonb)
  ) INTO v_res;
  RETURN v_res;
END;
$function$;

REVOKE ALL ON FUNCTION public.agent_os_query(uuid, date, date, text, text, text), public.agent_sales_query(uuid, date, date, text, text),
  public.agent_cash_query(uuid, date, date), public.agent_stock_search(uuid, text, text, text), public.agent_team(uuid),
  public.agent_crm_summary(uuid, date, date), public.agent_tradein_query(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agent_os_query(uuid, date, date, text, text, text), public.agent_sales_query(uuid, date, date, text, text),
  public.agent_cash_query(uuid, date, date), public.agent_stock_search(uuid, text, text, text), public.agent_team(uuid),
  public.agent_crm_summary(uuid, date, date), public.agent_tradein_query(uuid, date, date) TO authenticated;
REVOKE ALL ON FUNCTION private.agent_guard(uuid, date, date, boolean), private.agent_clean_text(text) FROM PUBLIC, anon, authenticated;

COMMIT;
