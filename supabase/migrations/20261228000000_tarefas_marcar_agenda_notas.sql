-- ==============================================================================
-- Submódulo Tarefas (separado de Performance/EAP):
--   1) routine_self_marks   : a própria pessoa marca "fiz / não fiz" nas tarefas da rotina dela.
--                             Não substitui a conferência do adm (routine_checks continua igual):
--                             o adm vê o que a pessoa marcou e confirma.
--   2) routine_agenda_items : compromissos pessoais (só a própria pessoa lê e escreve).
--   3) routine_notes        : anotações pessoais por dia (só a própria pessoa lê e escreve).
--
-- NÃO altera nenhuma tabela existente. Só cria tabelas novas com RLS.
-- ==============================================================================

BEGIN;

-- 1) marcação da própria pessoa --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.routine_self_marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.routine_tasks(id) ON DELETE CASCADE,
  mark_date date NOT NULL,
  done boolean NOT NULL,
  note text,
  marked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, task_id, mark_date)
);
CREATE INDEX IF NOT EXISTS idx_routine_self_marks_store_date ON public.routine_self_marks (store_id, mark_date);

-- 2) agenda pessoal --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.routine_agenda_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_date date NOT NULL,
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 200),
  start_time time,
  end_time time CHECK (end_time IS NULL OR start_time IS NULL OR end_time > start_time),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_routine_agenda_user_date ON public.routine_agenda_items (user_id, item_date);

-- 3) anotações pessoais ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.routine_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  note_date date NOT NULL,
  body text NOT NULL CHECK (length(body) <= 20000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, user_id, note_date)
);

ALTER TABLE public.routine_self_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routine_agenda_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routine_notes ENABLE ROW LEVEL SECURITY;

-- marcação: a pessoa lê e escreve a própria (hoje e até 3 dias atrás); gestor da loja só lê
DROP POLICY IF EXISTS routine_self_marks_select ON public.routine_self_marks;
CREATE POLICY routine_self_marks_select ON public.routine_self_marks FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.goal_is_manager(store_id));

DROP POLICY IF EXISTS routine_self_marks_write ON public.routine_self_marks;
CREATE POLICY routine_self_marks_write ON public.routine_self_marks FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.app_store_access(store_id))
  WITH CHECK (
    user_id = auth.uid() AND public.app_store_access(store_id)
    AND mark_date <= (now() AT TIME ZONE 'America/Sao_Paulo')::date
    AND mark_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - 3
  );

-- agenda e anotações: só o dono do registro (nem o adm lê)
DROP POLICY IF EXISTS routine_agenda_own ON public.routine_agenda_items;
CREATE POLICY routine_agenda_own ON public.routine_agenda_items FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.app_store_access(store_id))
  WITH CHECK (user_id = auth.uid() AND public.app_store_access(store_id));

DROP POLICY IF EXISTS routine_notes_own ON public.routine_notes;
CREATE POLICY routine_notes_own ON public.routine_notes FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.app_store_access(store_id))
  WITH CHECK (user_id = auth.uid() AND public.app_store_access(store_id));

REVOKE ALL ON TABLE public.routine_self_marks, public.routine_agenda_items, public.routine_notes FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.routine_self_marks, public.routine_agenda_items, public.routine_notes TO authenticated;

COMMIT;
