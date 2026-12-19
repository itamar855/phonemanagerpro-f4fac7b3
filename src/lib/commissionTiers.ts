/**
 * Faixas mensais da comissão de vendas de celular.
 * Espelha private.commission_tier_percent (migração 20261217000000): se mudar aqui, mude lá.
 * A faixa vale para TODAS as vendas de celular da pessoa no mês, não só as acima do limite.
 */
export interface CommissionTier {
  /** a partir de quantos celulares no mês */
  from: number;
  percent: number;
}

export const COMMISSION_TIERS: readonly CommissionTier[] = [
  { from: 0, percent: 0 },
  { from: 5, percent: 10 },
  { from: 75, percent: 12 },
  { from: 85, percent: 14 },
];

export function commissionPercentForCount(count: number): number {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  let percent = 0;
  for (const t of COMMISSION_TIERS) if (n >= t.from) percent = t.percent;
  return percent;
}

/** Próxima faixa e quantos celulares faltam; null se já está na maior. */
export function nextTier(count: number): { at: number; percent: number; missing: number } | null {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const next = COMMISSION_TIERS.find((t) => t.from > n);
  return next ? { at: next.from, percent: next.percent, missing: next.from - n } : null;
}

/** Texto curto para a tela: "Faixa 10% — 4 celulares no mês, faltam 1 para 10%". */
export function tierSummary(count: number): string {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const pct = commissionPercentForCount(n);
  const nx = nextTier(n);
  const base = `Faixa automática: ${pct}% (${n} ${n === 1 ? "celular" : "celulares"} no mês)`;
  return nx ? `${base} — faltam ${nx.missing} para ${nx.percent}%` : `${base} — faixa máxima`;
}

/** Texto da faixa na tela de venda nova (conta a venda que está sendo feita). */
export function newSaleTierText(status: CommissionMonthStatus | null | undefined): string | undefined {
  if (!status) return undefined;
  if (status.commission_on_sales === false) return "sem comissão de vendas no seu cadastro";
  const withThis = status.phone_count + 1;
  const nx = nextTier(withThis);
  return `${status.phone_count} no mês; com esta venda serão ${withThis}${nx ? `, faltam ${nx.missing} para ${nx.percent}%` : " (faixa máxima)"}`;
}

export interface CommissionMonthStatus {
  phone_count: number;
  percent: number;
  commission_on_sales: boolean;
}

/**
 * Dono da comissão de uma venda: o vendedor da venda (seller_id) e, sem ele, quem lançou (created_by).
 * Mesma regra do banco: COALESCE(seller_id, created_by).
 */
export function commissionOwner(sale: { seller_id?: string | null; created_by?: string | null }): string {
  return (sale.seller_id || sale.created_by || "") as string;
}

/** Comissão (R$) de uma venda, no mesmo cálculo do banco: lucro x %, mínimo 0, 2 casas. */
export function saleCommissionValue(salePrice: number, costPrice: number, percent: number): number {
  const v = ((Number(salePrice) || 0) - (Number(costPrice) || 0)) * percent / 100;
  return Math.max(0, Math.round(v * 100) / 100);
}

export interface PhoneTierProjection {
  /** celulares já vendidos no mês, sem esta venda */
  count: number;
  /** faixa hoje */
  percentNow: number;
  /** faixa depois desta venda (conta ela) */
  percentAfter: number;
  /** esta venda faz subir de faixa: as vendas do mês também passam a valer a faixa nova */
  crossing: boolean;
  next: { at: number; percent: number; missing: number } | null;
}

/** Faixa de celular que a venda em andamento vai ter, e o que falta para a próxima. */
export function phoneTierProjection(status: CommissionMonthStatus | null | undefined): PhoneTierProjection | null {
  if (!status || status.commission_on_sales === false) return null;
  const count = Math.max(0, Math.floor(Number(status.phone_count) || 0));
  const percentNow = commissionPercentForCount(count);
  const percentAfter = commissionPercentForCount(count + 1);
  return { count, percentNow, percentAfter, crossing: percentAfter > percentNow, next: nextTier(count + 1) };
}
