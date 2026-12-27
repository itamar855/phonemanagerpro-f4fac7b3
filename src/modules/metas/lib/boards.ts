// Rankings por categoria (celulares, acessórios, serviços) e a faixa de comissão de cada pessoa.
import { COMMISSION_TIERS, commissionPercentForCount, nextTier } from "@/lib/commissionTiers";

export interface CountRow { user_id: string; person_name: string; user_role: string; source: string; qty: number }
export interface BoardEntry { user_id: string; name: string; qty: number; rank: number }

export interface BoardDef { key: string; source: string; title: string; unit: string; hint: string; who: "todos" | "tecnico"; tab: "vendas" | "servicos" }

/** Fechado = quem abriu a OS (comissão de quem vendeu o serviço). Concluído = quem executou (completed_by, ou o técnico da OS). */
export const BOARDS: BoardDef[] = [
  { key: "phones", source: "phones", title: "Celulares vendidos", unit: "celular", hint: "Vendas de aparelho no mês", who: "todos", tab: "vendas" },
  { key: "acc_premium", source: "acc_premium", title: "Acessórios premium", unit: "item", hint: "Itens premium vendidos no mês", who: "todos", tab: "vendas" },
  { key: "acc_normal", source: "acc_normal", title: "Acessórios normais", unit: "item", hint: "Itens normais vendidos no mês", who: "todos", tab: "vendas" },
  { key: "os_opened", source: "os_opened", title: "Serviços fechados", unit: "serviço", hint: "Quem fechou o serviço (abriu a OS) no mês: base para comissionar quem vendeu o serviço", who: "todos", tab: "servicos" },
  { key: "os_done", source: "os_done", title: "Serviços concluídos", unit: "serviço", hint: "Quem concluiu o serviço no mês (não importa quem abriu a OS)", who: "tecnico", tab: "servicos" },
];

/** Ordena do maior para o menor; empate divide o lugar (1º, 1º, 3º). Só entra quem tem pelo menos 1. */
export function buildBoard(rows: CountRow[], source: string): BoardEntry[] {
  const byUser = new Map<string, { name: string; qty: number }>();
  for (const r of rows) {
    if (r.source !== source || !(r.qty > 0)) continue;
    const e = byUser.get(r.user_id) ?? { name: r.person_name, qty: 0 };
    e.qty += r.qty;
    byUser.set(r.user_id, e);
  }
  const sorted = [...byUser.entries()].map(([user_id, e]) => ({ user_id, name: e.name, qty: Math.round(e.qty) }))
    .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  return sorted.map((e, i) => ({ ...e, rank: i > 0 && sorted[i - 1].qty === e.qty ? 0 : i + 1 })).reduce<BoardEntry[]>((acc, e) => {
    acc.push({ ...e, rank: e.rank || (acc[acc.length - 1]?.rank ?? 1) });
    return acc;
  }, []);
}

/** Posição de uma pessoa e o que falta para alcançar quem está logo acima. */
export function myPlace(entries: BoardEntry[], userId: string): { entry: BoardEntry; behind: number | null } | null {
  const i = entries.findIndex((e) => e.user_id === userId);
  if (i < 0) return null;
  const above = entries.slice(0, i).reverse().find((e) => e.qty > entries[i].qty);
  return { entry: entries[i], behind: above ? above.qty - entries[i].qty : null };
}

export interface TierProgress {
  count: number;
  percent: number;
  /** início e fim da faixa atual (fim null na maior) */
  from: number;
  to: number | null;
  next: { percent: number; missing: number } | null;
  /** 0 a 100 dentro da faixa atual */
  fill: number;
}

/** Progresso da faixa mensal de comissão de celular (a mesma do banco). */
export function tierProgress(count: number): TierProgress {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const percent = commissionPercentForCount(n);
  const current = [...COMMISSION_TIERS].reverse().find((t) => n >= t.from) ?? COMMISSION_TIERS[0];
  const nx = nextTier(n);
  const to = nx?.at ?? null;
  const fill = to === null ? 100 : Math.min(100, Math.max(0, ((n - current.from) / (to - current.from)) * 100));
  return { count: n, percent, from: current.from, to, next: nx ? { percent: nx.percent, missing: nx.missing } : null, fill };
}
