// Liga o que o banco apurou (goal_auto_values) aos tipos de meta cadastrados.
export interface AutoRow {
  user_id: string;
  entry_date: string;
  source: string; // phones | acc_premium | acc_normal | os_done
  qty: number;
  amount: number;
}

export interface GoalTypeLite {
  id: string;
  source: string; // phones_qty, acc_premium_revenue, ..., manual
}

/** Chave "usuario|tipo|data" -> valor automático. Tipos manuais não entram. */
export function autoValueMap(rows: AutoRow[], types: GoalTypeLite[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of types) {
    if (t.source === "manual") continue;
    const isQty = t.source.endsWith("_qty");
    const base = t.source.replace(/_(qty|revenue)$/, "");
    for (const r of rows) {
      if (r.source !== base) continue;
      const key = `${r.user_id}|${t.id}|${r.entry_date}`;
      map.set(key, (map.get(key) ?? 0) + Number(isQty ? r.qty : r.amount));
    }
  }
  return map;
}

export const DEFAULT_GOAL_TYPES = [
  { name: "Aparelhos vendidos", unit: "qty", profile: "vendedor", source: "phones_qty" },
  { name: "Valor vendido em aparelhos", unit: "money", profile: "vendedor", source: "phones_revenue" },
  { name: "Acessórios premium", unit: "money", profile: "vendedor", source: "acc_premium_revenue" },
  { name: "Acessórios normais", unit: "money", profile: "vendedor", source: "acc_normal_revenue" },
  { name: "Serviços fechados", unit: "qty", profile: "vendedor", source: "os_opened_qty" },
  { name: "Valor de serviços fechados", unit: "money", profile: "vendedor", source: "os_opened_revenue" },
  { name: "OS concluídas", unit: "qty", profile: "tecnico", source: "os_done_qty" },
  { name: "Faturamento de serviços", unit: "money", profile: "tecnico", source: "os_done_revenue" },
  { name: "Aparelhos comprados para a loja", unit: "qty", profile: "tecnico", source: "devices_bought_qty" },
  { name: "Aparelhos comprados para a loja", unit: "qty", profile: "vendedor", source: "devices_bought_qty" },
  { name: "Aparelhos recebidos em troca", unit: "qty", profile: "vendedor", source: "devices_traded_qty" },
] as const;

/** Tipos padrão que a loja ainda não tem (compara pela fonte e pelo perfil; "Aparelhos vendidos" pelo nome, porque as faixas também são phones_qty). */
export function missingDefaultTypes(types: { name: string; source: string; profile?: string }[]) {
  return DEFAULT_GOAL_TYPES.filter((d) => !types.some((t) => t.source === d.source && (t.profile === undefined || t.profile === d.profile) && (d.source !== "phones_qty" || t.name === d.name)));
}

/** "acc_premium_revenue" -> "acc_premium". Manual não tem detalhe do sistema (null). */
export function sourceBase(source: string): string | null {
  return source === "manual" ? null : source.replace(/_(qty|revenue)$/, "");
}

/**
 * O que o sistema apura HOJE para um dia já conferido pode mudar depois (venda estornada, OS reaberta, lançamento tardio).
 * Devolve a diferença (agora − no momento da conferência); null quando não mudou ou não dá para comparar (lançamento manual).
 */
export function driftSinceConfirmed(confirmedAuto: number | null | undefined, currentAuto: number | undefined): number | null {
  if (confirmedAuto === null || confirmedAuto === undefined || currentAuto === undefined) return null;
  const d = Math.round((currentAuto - Number(confirmedAuto)) * 100) / 100;
  return d === 0 ? null : d;
}
