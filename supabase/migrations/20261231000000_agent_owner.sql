-- ==============================================================================
-- Trava do dono para o Agente (vigia, comissão por pessoa, chat, salário).
--
-- Por que existe: no banco ninguém tem o cargo `dono` (são admins, vendedores e técnicos) e o
-- sistema trata `admin` como dono em toda parte. Então "só o dono" não dá para ser por cargo:
-- é por USUÁRIO. A tabela `agent_owner` guarda quem é o dono do agente.
--
-- A linha do dono NÃO está nesta migration (para o e-mail não ir ao Git): é inserida uma única
-- vez, à mão, por consulta que busca o id pelo e-mail.
--
-- Camadas que usam isto: RLS das tabelas do agente, funções SQL do agente, Edge Function do chat
-- (valida no servidor) e o menu da tela (só esconde; quem protege é o servidor).
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.agent_owner (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Ninguém lê nem escreve direto: nem anon, nem usuário logado (admin inclusive). Só o banco
-- (funções abaixo) e o service_role enxergam.
ALTER TABLE public.agent_owner ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.agent_owner FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.agent_owner IS
  'Dono do Agente: só quem está aqui usa o agente (vigia, comissão por pessoa, chat, salário). Sem política de leitura: acesso só pelas funções is_agent_owner().';

-- Pergunta usada por políticas RLS e funções do agente.
CREATE OR REPLACE FUNCTION private.is_agent_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.agent_owner o WHERE o.user_id = auth.uid());
$function$;

REVOKE ALL ON FUNCTION private.is_agent_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_agent_owner() TO authenticated;

-- Atalho para a tela (RPC): "eu sou o dono do agente?". Quem não é recebe false; anon é barrado.
CREATE OR REPLACE FUNCTION public.is_agent_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT private.is_agent_owner();
$function$;

REVOKE ALL ON FUNCTION public.is_agent_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_agent_owner() TO authenticated;

COMMIT;
