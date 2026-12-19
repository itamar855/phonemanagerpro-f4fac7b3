/**
 * Comissão de acessórios por faixa mensal (regra definida pelo dono em 18/12/2026).
 * Olha o TOTAL VENDIDO em acessórios no mês por vendedor(a); a faixa vale para todas as vendas do mês
 * e o percentual é sobre o valor vendido (já com desconto), não sobre o lucro.
 *   abaixo de R$ 5.000 -> 0% | a partir de 5.000 -> 2% | de 10.000 -> 3% | de 20.000 -> 4%
 * Dono da venda: metadata.seller_id e, sem ele (vendas antigas), quem lançou (created_by).
 * Esta regra só CALCULA e mostra; o pagamento segue manual até o dono decidir ligar a liquidação.
 */
export interface AccessoryTier { from: number; percent: number }

export const ACCESSORY_TIERS: readonly AccessoryTier[] = [
  { from: 0, percent: 0 },
  { from: 5000, percent: 2 },
  { from: 10000, percent: 3 },
  { from: 20000, percent: 4 },
];

const money = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export function accessoryPercentForTotal(total: number): number {
  const t = Math.max(0, Number(total) || 0);
  let percent = 0;
  for (const tier of ACCESSORY_TIERS) if (t >= tier.from) percent = tier.percent;
  return percent;
}

/** Próxima faixa e quanto falta vender; null se já está na maior. */
export function nextAccessoryTier(total: number): { at: number; percent: number; missing: number } | null {
  const t = Math.max(0, Number(total) || 0);
  const next = ACCESSORY_TIERS.find((x) => x.from > t);
  return next ? { at: next.from, percent: next.percent, missing: money(next.from - t) } : null;
}

export interface AccessoryTx {
  type?: string | null;
  category?: string | null;
  status?: string | null;
  amount?: number | string | null;
  created_by?: string | null;
  metadata?: { seller_id?: string | null } | null;
}

export function accessoryOwner(tx: AccessoryTx): string {
  return (tx.metadata?.seller_id || tx.created_by || "") as string;
}

const CANCELLED = ["cancelled", "canceled", "cancelado", "cancelada"];
const isAccessorySale = (tx: AccessoryTx) =>
  !!tx && tx.type === "income" && tx.category === "acessorio" && !CANCELLED.includes(String(tx.status ?? "").toLowerCase());

export interface AccessoryCommissionRow {
  uid: string;
  total: number;
  sales: number;
  percent: number;
  commission: number;
  next: { at: number; percent: number; missing: number } | null;
}

/** Totais do período por vendedor(a). Passe só as transações do mês (o mês é decidido por quem busca). */
export function computeAccessoryCommissions(txs: AccessoryTx[]): AccessoryCommissionRow[] {
  const by = new Map<string, { total: number; sales: number }>();
  for (const tx of txs) {
    if (!isAccessorySale(tx)) continue;
    const uid = accessoryOwner(tx);
    if (!uid) continue;
    const cur = by.get(uid) ?? { total: 0, sales: 0 };
    cur.total = money(cur.total + (Number(tx.amount) || 0));
    cur.sales += 1;
    by.set(uid, cur);
  }
  return [...by.entries()]
    .map(([uid, v]) => {
      const percent = accessoryPercentForTotal(v.total);
      return { uid, total: v.total, sales: v.sales, percent, commission: money((v.total * percent) / 100), next: nextAccessoryTier(v.total) };
    })
    .sort((a, b) => b.total - a.total);
}

export interface AccessorySaleGain {
  monthTotalBefore: number;
  monthTotalAfter: number;
  percentBefore: number;
  percentAfter: number;
  /** quanto esta venda acrescenta à comissão do mês (inclui o salto de faixa nas vendas anteriores) */
  gain: number;
  /** a venda faz a pessoa subir de faixa */
  crossing: boolean;
  next: { at: number; percent: number; missing: number } | null;
}

/** O que UMA venda de acessório rende: a comissão do mês com ela menos a comissão do mês sem ela. */
export function accessorySaleGain(monthTotal: number, saleAmount: number): AccessorySaleGain {
  const before = money(Math.max(0, Number(monthTotal) || 0));
  const sale = money(Math.max(0, Number(saleAmount) || 0));
  const after = money(before + sale);
  const percentBefore = accessoryPercentForTotal(before);
  const percentAfter = accessoryPercentForTotal(after);
  return {
    monthTotalBefore: before,
    monthTotalAfter: after,
    percentBefore,
    percentAfter,
    gain: money((after * percentAfter) / 100 - (before * percentBefore) / 100),
    crossing: percentAfter > percentBefore,
    next: nextAccessoryTier(after),
  };
}

/** Limites do mês atual no fuso de Brasília (a faixa é mensal). */
export function monthBoundsBrasilia(now = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m] = ymd.split("-").map(Number);
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    from: `${y}-${pad(m)}-01T00:00:00-03:00`,
    to: `${next.y}-${pad(next.m)}-01T00:00:00-03:00`,
    label: new Date(`${y}-${pad(m)}-15T12:00:00-03:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }),
  };
}
