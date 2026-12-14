-- ==============================================================================
-- MIGRATION: 20261212000000_metas_performance.sql
-- MÓDULO: Metas e Performance por colaborador (fases 1 e 2)
--
-- ATENÇÃO: NÃO APLICADA EM PRODUÇÃO. Só acrescenta tabelas/colunas novas,
-- não altera nenhuma regra existente (vendas, OS, comissões, caixa).
--
-- Contém:
--  1. accessories.is_premium (marcação no cadastro do acessório)
--  2. goal_types      tipos de meta cadastráveis
--  3. goal_targets    meta de cada colaborador por mês (+ semanal e diária)
--  4. goal_daily_entries  fechamento diário (valor do sistema + valor conferido)
--  5. goal_settings   liberação do módulo para a equipe (começa desligado)
--  6. goal_is_manager / goal_auto_values (apuração automática)
-- ==============================================================================

-- 1. Marcação de acessório premium --------------------------------------------
ALTER TABLE public.accessories
  ADD COLUMN IF NOT EXISTS is_premium BOOLEAN NOT NULL DEFAULT false;

-- 2. Helper: quem pode gerenciar metas da loja --------------------------------
CREATE OR REPLACE FUNCTION public.goal_is_manager(p_store_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.member_stores ms ON ms.user_id = ur.user_id
    WHERE ur.user_id = auth.uid()
      AND ur.role IN ('admin', 'gerente', 'dono')
      AND ms.store_id = p_store_id
  );
$$;
REVOKE ALL ON FUNCTION public.goal_is_manager(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.goal_is_manager(UUID) TO authenticated;

-- 3. Tipos de meta -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.goal_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('qty', 'money')),
  profile TEXT NOT NULL CHECK (profile IN ('vendedor', 'tecnico')),
  -- de onde vem o número automático (manual = só o adm lança)
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN (
    'phones_qty', 'phones_revenue',
    'acc_premium_qty', 'acc_premium_revenue',
    'acc_normal_qty', 'acc_normal_revenue',
    'os_done_qty', 'os_done_revenue',
    'os_opened_qty', 'os_opened_revenue',
    'devices_bought_qty', 'devices_bought_cost',
    'manual'
  )),
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_goal_types_store_name
  ON public.goal_types (store_id, lower(name));

-- 4. Metas por colaborador (mês é o que vale; semana e dia são derivados) -----
CREATE TABLE IF NOT EXISTS public.goal_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_type_id UUID NOT NULL REFERENCES public.goal_types(id) ON DELETE CASCADE,
  period_month DATE NOT NULL CHECK (period_month = date_trunc('month', period_month)::date),
  monthly_target NUMERIC(14,2) NOT NULL CHECK (monthly_target >= 0),
  weekly_target NUMERIC(14,2),   -- null = calculado a partir da mensal
  daily_target NUMERIC(14,2),    -- null = calculado a partir da mensal
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, goal_type_id, period_month)
);
CREATE INDEX IF NOT EXISTS idx_goal_targets_store_month
  ON public.goal_targets (store_id, period_month);

-- 5. Fechamento diário ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.goal_daily_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_type_id UUID NOT NULL REFERENCES public.goal_types(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL,
  auto_value NUMERIC(14,2),            -- o que o sistema apurou na hora de confirmar
  value NUMERIC(14,2) NOT NULL,        -- valor conferido pelo adm (é o que conta)
  note TEXT,                           -- obrigatório na tela quando value <> auto_value
  confirmed_by UUID REFERENCES auth.users(id),
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, goal_type_id, entry_date)
);
CREATE INDEX IF NOT EXISTS idx_goal_entries_store_date
  ON public.goal_daily_entries (store_id, entry_date);

-- 6. Liberação para a equipe (começa DESLIGADO: só o dono vê) ------------------
CREATE TABLE IF NOT EXISTS public.goal_settings (
  store_id UUID PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  team_visible BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. RLS -----------------------------------------------------------------------
ALTER TABLE public.goal_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_daily_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_settings ENABLE ROW LEVEL SECURITY;

-- tipos: quem é da loja lê, gestor escreve
CREATE POLICY goal_types_select ON public.goal_types FOR SELECT TO authenticated
  USING (public.goal_is_manager(store_id)
         OR EXISTS (SELECT 1 FROM public.member_stores ms
                    WHERE ms.user_id = auth.uid() AND ms.store_id = goal_types.store_id));
CREATE POLICY goal_types_write ON public.goal_types FOR ALL TO authenticated
  USING (public.goal_is_manager(store_id)) WITH CHECK (public.goal_is_manager(store_id));

-- metas: o colaborador lê as suas, gestor lê e escreve as da loja
CREATE POLICY goal_targets_select ON public.goal_targets FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.goal_is_manager(store_id));
CREATE POLICY goal_targets_write ON public.goal_targets FOR ALL TO authenticated
  USING (public.goal_is_manager(store_id)) WITH CHECK (public.goal_is_manager(store_id));

-- fechamento: o colaborador lê o seu, gestor lê e escreve
CREATE POLICY goal_entries_select ON public.goal_daily_entries FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.goal_is_manager(store_id));
CREATE POLICY goal_entries_write ON public.goal_daily_entries FOR ALL TO authenticated
  USING (public.goal_is_manager(store_id)) WITH CHECK (public.goal_is_manager(store_id));

-- liberação: todos da loja leem, gestor escreve
CREATE POLICY goal_settings_select ON public.goal_settings FOR SELECT TO authenticated
  USING (public.goal_is_manager(store_id)
         OR EXISTS (SELECT 1 FROM public.member_stores ms
                    WHERE ms.user_id = auth.uid() AND ms.store_id = goal_settings.store_id));
CREATE POLICY goal_settings_write ON public.goal_settings FOR ALL TO authenticated
  USING (public.goal_is_manager(store_id)) WITH CHECK (public.goal_is_manager(store_id));

REVOKE ALL ON TABLE public.goal_types, public.goal_targets,
  public.goal_daily_entries, public.goal_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.goal_types, public.goal_targets,
  public.goal_daily_entries, public.goal_settings TO authenticated;

-- 8. Apuração automática -------------------------------------------------------
-- Devolve, por colaborador e dia, o que o sistema enxerga. Só lê, nunca grava.
--  * Celulares: public.sales (created_by = dono canônico, igual à comissão)
--  * Acessórios: transactions category='acessorio' (itens em metadata.cart),
--    cruzando com accessories.is_premium. Venda em pagamento misto grava várias
--    transações com o mesmo carrinho, então conta uma só por carrinho/minuto.
--  * OS: service_orders entregues (status delivered), por technician_id
--  * Aparelho comprado (técnico): products cadastrados pelo login dele no Estoque
--  * Serviço fechado (vendedor): OS aberta pelo login dele (created_by)
--  Datas no fuso America/Sao_Paulo.
CREATE OR REPLACE FUNCTION public.goal_auto_values(
  p_store_id UUID, p_from DATE, p_to DATE
)
RETURNS TABLE (user_id UUID, entry_date DATE, source TEXT, qty NUMERIC, amount NUMERIC)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.goal_is_manager(p_store_id) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: apenas administrador ou gerente da loja';
  END IF;

  RETURN QUERY
  -- celulares vendidos
  SELECT s.created_by,
         (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'phones'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(s.sale_price), 0)::numeric
  FROM public.sales s
  JOIN public.products p ON p.id = s.product_id
  WHERE s.store_id = p_store_id
    AND p.product_type = 'celular'
    AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- acessórios (premium x normal), 1 transação por carrinho
  SELECT x.seller, x.d,
         CASE WHEN a.is_premium THEN 'acc_premium' ELSE 'acc_normal' END,
         SUM((item->>'qty')::numeric),
         SUM((item->>'qty')::numeric * (item->>'price')::numeric)
  FROM (
    SELECT DISTINCT ON (t.created_by, t.metadata->'cart',
                        date_trunc('minute', t.created_at))
           COALESCE(NULLIF(t.metadata->>'seller_id', '')::uuid, t.created_by) AS seller,
           (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
           t.metadata->'cart' AS cart
    FROM public.transactions t
    WHERE t.store_id = p_store_id
      AND t.type = 'income'
      AND t.category = 'acessorio'
      AND jsonb_typeof(t.metadata->'cart') = 'array'
      AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at), t.created_at
  ) x
  CROSS JOIN LATERAL jsonb_array_elements(x.cart) AS item
  JOIN public.accessories a ON a.id = (item->>'id')::uuid
  GROUP BY 1, 2, 3

  UNION ALL

  -- OS entregues por técnico
  SELECT os.technician_id,
         (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'os_done'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(COALESCE(os.final_price, os.estimated_price, 0)), 0)::numeric
  FROM public.service_orders os
  WHERE os.store_id = p_store_id
    AND os.status = 'delivered'
    AND os.technician_id IS NOT NULL
    AND os.delivered_at IS NOT NULL
    AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- Serviço fechado pelo vendedor: OS aberta pelo login dele (o técnico responsável vai em technician_id)
  SELECT os.created_by,
         (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'os_opened'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(COALESCE(os.final_price, os.estimated_price, 0)), 0)::numeric
  FROM public.service_orders os
  WHERE os.store_id = p_store_id
    AND (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2

  UNION ALL

  -- Aparelho comprado para a loja: cadastrado no Estoque pelo login do técnico
  -- (com defeito ou não; o que vai para Reparo também conta). Aparelho recebido em troca não conta.
  SELECT p.created_by,
         (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
         'devices_bought'::text,
         COUNT(*)::numeric,
         COALESCE(SUM(p.cost_price), 0)::numeric
  FROM public.products p
  WHERE p.store_id = p_store_id
    AND p.product_type = 'celular'
    AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
    AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
  GROUP BY 1, 2;
END;
$$;
REVOKE ALL ON FUNCTION public.goal_auto_values(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.goal_auto_values(UUID, DATE, DATE) TO authenticated;

-- 9. Detalhe de uma meta (o que compõe o número) -----------------------------
-- Mesmas regras da apuração. Gestor da loja vê de qualquer colaborador; o colaborador vê só o dele.
CREATE OR REPLACE FUNCTION public.goal_breakdown(
  p_store_id UUID, p_user_id UUID, p_source TEXT, p_from DATE, p_to DATE
)
RETURNS TABLE (entry_date DATE, label TEXT, qty NUMERIC, amount NUMERIC)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.goal_is_manager(p_store_id) OR p_user_id = auth.uid()) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED';
  END IF;
  -- colaborador só enxerga a própria loja
  IF NOT public.goal_is_manager(p_store_id) AND NOT EXISTS (
    SELECT 1 FROM public.member_stores ms WHERE ms.user_id = auth.uid() AND ms.store_id = p_store_id
  ) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED';
  END IF;

  IF p_source = 'phones' THEN
    RETURN QUERY
    SELECT (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(p.brand || ' ' || p.model)),
           1::numeric, COALESCE(s.sale_price, 0)::numeric
    FROM public.sales s
    JOIN public.products p ON p.id = s.product_id
    WHERE s.store_id = p_store_id AND s.created_by = p_user_id AND p.product_type = 'celular'
      AND (s.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY s.created_at DESC;

  ELSIF p_source IN ('acc_premium', 'acc_normal') THEN
    RETURN QUERY
    SELECT x.d, a.name, SUM((item->>'qty')::numeric),
           SUM((item->>'qty')::numeric * (item->>'price')::numeric)
    FROM (
      SELECT DISTINCT ON (t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at))
             (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS d,
             t.metadata->'cart' AS cart,
             COALESCE(NULLIF(t.metadata->>'seller_id', '')::uuid, t.created_by) AS seller
      FROM public.transactions t
      WHERE t.store_id = p_store_id AND t.type = 'income' AND t.category = 'acessorio'
        AND jsonb_typeof(t.metadata->'cart') = 'array'
        AND (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
      ORDER BY t.created_by, t.metadata->'cart', date_trunc('minute', t.created_at), t.created_at
    ) x
    CROSS JOIN LATERAL jsonb_array_elements(x.cart) AS item
    JOIN public.accessories a ON a.id = (item->>'id')::uuid
    WHERE x.seller = p_user_id
      AND a.is_premium = (p_source = 'acc_premium')
    GROUP BY x.d, a.name
    ORDER BY x.d DESC, a.name;

  ELSIF p_source = 'os_done' THEN
    RETURN QUERY
    SELECT (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(os.device_brand || ' ' || os.device_model),
           1::numeric, COALESCE(os.final_price, os.estimated_price, 0)::numeric
    FROM public.service_orders os
    WHERE os.store_id = p_store_id AND os.technician_id = p_user_id AND os.status = 'delivered'
      AND os.delivered_at IS NOT NULL
      AND (os.delivered_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY os.delivered_at DESC;

  ELSIF p_source = 'os_opened' THEN
    RETURN QUERY
    SELECT (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           trim(os.device_brand || ' ' || os.device_model),
           1::numeric, COALESCE(os.final_price, os.estimated_price, 0)::numeric
    FROM public.service_orders os
    WHERE os.store_id = p_store_id AND os.created_by = p_user_id
      AND (os.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY os.created_at DESC;

  ELSIF p_source = 'devices_bought' THEN
    RETURN QUERY
    SELECT (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
           COALESCE(NULLIF(trim(p.name), ''), trim(p.brand || ' ' || p.model))
             || CASE WHEN p.status = 'repair' THEN ' (em reparo)' ELSE '' END,
           1::numeric, COALESCE(p.cost_price, 0)::numeric
    FROM public.products p
    WHERE p.store_id = p_store_id AND p.created_by = p_user_id AND p.product_type = 'celular'
      AND NOT EXISTS (SELECT 1 FROM public.sales sl WHERE sl.trade_in_product_id = p.id)
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_from AND p_to
    ORDER BY p.created_at DESC;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.goal_breakdown(UUID, UUID, TEXT, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.goal_breakdown(UUID, UUID, TEXT, DATE, DATE) TO authenticated;

NOTIFY pgrst, 'reload schema';
