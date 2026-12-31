/* eslint-disable @typescript-eslint/no-explicit-any */
// Dados do painel "Comissão por pessoa" (só leitura). Só roda para o dono do Agente.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { buildPanel, monthRange, type ExtraPending, type OverviewRow, type PersonPanel } from "@/lib/agentCommission";

/** Metas, negociação e acessórios ainda não pagos da loja: mesma conta do card "ganhos a pagar" de Relatórios. */
async function fetchExtras(storeId: string, from: string, to: string): Promise<Map<string, ExtraPending>> {
  const db = supabase as any;
  const out = new Map<string, ExtraPending>();
  const add = (uid: string, amount: number) => {
    const cur = out.get(uid) ?? { total: 0, count: 0 };
    cur.total += amount; cur.count += 1;
    out.set(uid, cur);
  };
  const { data, error } = await db.rpc("eap_commission_report", { p_store: storeId, p_from: from, p_to: to });
  const lines = error ? [] : ((data ?? []) as any[]).filter((r) => !r.simulated && r.source_id && Number(r.commission) > 0);
  if (lines.length) {
    const { data: paid } = await db.from("eap_commission_payments").select("event, source_id").eq("store_id", storeId).in("source_id", lines.map((r: any) => r.source_id));
    const paidKeys = new Set<string>((paid ?? []).map((p: any) => `${p.event}|${p.source_id}`));
    for (const r of lines) if (!paidKeys.has(`${r.event}|${r.source_id}`)) add(r.user_id, Number(r.commission));
  }
  const { data: acc } = await db.rpc("accessory_commission_pending", { p_store: storeId });
  for (const r of (acc ?? []) as any[]) if (Number(r.commission) > 0) add(r.user_id, Number(r.commission));
  return out;
}

export function useAgentCommission(storeId: string | null, month: string, enabled: boolean) {
  const { from, to } = monthRange(month);
  return useQuery<PersonPanel[]>({
    queryKey: ["agent-commission", storeId, from, to],
    enabled: enabled && !!storeId,
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      const db = supabase as any;
      const { data, error } = await db.rpc("agent_commission_overview", { p_store: storeId, p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      const extras = await fetchExtras(storeId as string, from, to);
      return buildPanel((data ?? []) as OverviewRow[], extras);
    },
  });
}
