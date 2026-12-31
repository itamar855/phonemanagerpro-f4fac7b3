// "Eu sou o dono do Agente?" Pergunta ao servidor (função `is_agent_owner`), que compara o login com a
// tabela `agent_owner`. Só esconde/mostra a tela: quem protege os dados é o banco (RLS e funções).
// Qualquer erro vira `false` (na dúvida, esconde).
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export async function fetchIsAgentOwner(): Promise<boolean> {
  // a função ainda não está nos tipos gerados do Supabase
  const { data, error } = await (supabase as unknown as {
    rpc: (fn: string) => Promise<{ data: unknown; error: unknown }>;
  }).rpc("is_agent_owner");
  if (error) return false;
  return data === true;
}

export function useIsAgentOwner() {
  const { user } = useAuth();
  const q = useQuery<boolean>({
    queryKey: ["agent-owner", user?.id],
    enabled: !!user?.id,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: fetchIsAgentOwner,
  });
  return { isAgentOwner: q.data === true, loading: !!user?.id && q.isLoading };
}
