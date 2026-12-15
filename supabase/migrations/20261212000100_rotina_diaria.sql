-- ==============================================================================
-- MIGRATION: 20261212000100_rotina_diaria.sql
-- MÓDULO: EAP (Especialista de Alta Performance): planejamento fixo por dia da semana e horário, por função. Depende de 20261212000000.
--
-- ATENÇÃO: NÃO APLICADA EM PRODUÇÃO. Só acrescenta tabelas novas.
-- "Marketing" é uma FUNÇÃO NA ROTINA, não um cargo de login (o app_role não muda).
--
--  1. goal_is_owner      admin/dono da loja
--  2. routine_members    função de cada pessoa na rotina (padrão sai do cargo)
--  3. routine_tasks      tarefas cadastráveis por função
--  4. routine_checks     o que o adm conferiu por dia (fez / não fez)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.goal_is_owner(p_store_id UUID)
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
      AND ur.role IN ('admin', 'dono')
      AND ms.store_id = p_store_id
  );
$$;
REVOKE ALL ON FUNCTION public.goal_is_owner(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.goal_is_owner(UUID) TO authenticated;

CREATE TABLE IF NOT EXISTS public.routine_members (
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  routine_role TEXT NOT NULL CHECK (routine_role IN ('vendedor', 'tecnico', 'marketing', 'gerente', 'none')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.routine_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  routine_role TEXT NOT NULL CHECK (routine_role IN ('vendedor', 'tecnico', 'marketing', 'gerente')),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  -- dica do sistema na hora de conferir (só informa, nunca marca sozinho)
  auto_source TEXT CHECK (auto_source IN ('phones', 'acc_premium', 'acc_normal', 'os_done', 'os_opened', 'devices_bought')),
  -- planejamento fixo (EAP): dias da semana (1=seg ... 6=sáb) e bloco de horário
  weekdays SMALLINT[] NOT NULL DEFAULT '{1,2,3,4,5,6}' CHECK (weekdays <@ ARRAY[1,2,3,4,5,6]::smallint[] AND cardinality(weekdays) > 0),
  start_time TIME,
  end_time TIME CHECK (end_time IS NULL OR start_time IS NULL OR end_time > start_time),
  is_break BOOLEAN NOT NULL DEFAULT false,  -- almoço/pausa: aparece na grade, mas não é conferido
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_routine_tasks_store ON public.routine_tasks (store_id, routine_role);

CREATE TABLE IF NOT EXISTS public.routine_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES public.routine_tasks(id) ON DELETE CASCADE,
  check_date DATE NOT NULL,
  done BOOLEAN NOT NULL,
  note TEXT,
  checked_by UUID REFERENCES auth.users(id),
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, task_id, check_date)
);
CREATE INDEX IF NOT EXISTS idx_routine_checks_store_date ON public.routine_checks (store_id, check_date);

ALTER TABLE public.routine_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routine_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routine_checks ENABLE ROW LEVEL SECURITY;

-- função na rotina: a pessoa lê a própria, gestor lê e escreve
CREATE POLICY routine_members_select ON public.routine_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.goal_is_manager(store_id));
CREATE POLICY routine_members_write ON public.routine_members FOR ALL TO authenticated
  USING (public.goal_is_manager(store_id)) WITH CHECK (public.goal_is_manager(store_id));

-- tarefas: quem é da loja lê, gestor escreve
CREATE POLICY routine_tasks_select ON public.routine_tasks FOR SELECT TO authenticated
  USING (public.goal_is_manager(store_id)
         OR EXISTS (SELECT 1 FROM public.member_stores ms
                    WHERE ms.user_id = auth.uid() AND ms.store_id = routine_tasks.store_id));
CREATE POLICY routine_tasks_write ON public.routine_tasks FOR ALL TO authenticated
  USING (public.goal_is_manager(store_id)) WITH CHECK (public.goal_is_manager(store_id));

-- conferência: a pessoa lê a própria; gestor lê. Escrever: gestor, mas ninguém confere a si mesmo
-- (só admin/dono pode, para o dono conferir o EAP do adm sem travar).
CREATE POLICY routine_checks_select ON public.routine_checks FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.goal_is_manager(store_id));
CREATE POLICY routine_checks_write ON public.routine_checks FOR ALL TO authenticated
  USING (public.goal_is_manager(store_id) AND (user_id <> auth.uid() OR public.goal_is_owner(store_id)))
  WITH CHECK (public.goal_is_manager(store_id) AND (user_id <> auth.uid() OR public.goal_is_owner(store_id)));

REVOKE ALL ON TABLE public.routine_members, public.routine_tasks, public.routine_checks FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.routine_members, public.routine_tasks, public.routine_checks TO authenticated;

NOTIFY pgrst, 'reload schema';
