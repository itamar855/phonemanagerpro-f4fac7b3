// Cálculos da comissão "do que o vendedor economizou para a loja" (só estimativa na tela; o pagamento é outra etapa).

export interface MyRule { mode: "percent" | "fixed"; value: number }

const cents = (v: number) => Math.round(v * 100) / 100;

/** Comissão de uma regra sobre uma base: percentual da base ou valor fixo por ocorrência (só quando há base). */
export function commissionOn(rule: MyRule | null | undefined, base: number): number {
  if (!rule || !(base > 0)) return 0;
  return cents(rule.mode === "percent" ? (base * rule.value) / 100 : rule.value);
}

/** Economia na compra do aparelho do cliente: teto do simulador menos o valor combinado, nunca negativa. */
export function purchaseSavingBase(offerMax: number, agreed: number): number {
  return Math.max(0, cents((Number(offerMax) || 0) - (Number(agreed) || 0)));
}

/**
 * Faixa de comissão durante a avaliação: fechando no teto não há economia (0); fechando no piso a economia é a maior.
 * Em regra fixa a faixa é só o valor fixo (se o aparelho for comprado).
 */
export function commissionRange(rule: MyRule | null | undefined, offerMin: number, offerMax: number): { min: number; max: number } {
  if (!rule || !(offerMax > 0)) return { min: 0, max: 0 };
  return { min: 0, max: commissionOn(rule, purchaseSavingBase(offerMax, offerMin)) || (rule.mode === "fixed" ? commissionOn(rule, offerMax) : 0) };
}

/**
 * Preço de tabela para negociar: o valor sem juros do estoque + os juros da maquineta nas parcelas de referência (ex.: 12x),
 * arredondado para cima em múltiplos de `step`. Ex.: 3.000 com taxa de 14,35% → 3.510.
 */
export function listPrice(base: number, refFeePercent: number | null | undefined, step = 10): number {
  const b = Math.max(0, Number(base) || 0);
  const fee = Number(refFeePercent);
  if (!(b > 0) || !Number.isFinite(fee) || fee <= 0 || fee >= 100) return b;
  const raw = b / (1 - fee / 100);
  return Math.ceil(raw / step - 1e-9) * step;
}

/** Quanto entra de fato na loja: o valor fechado menos a taxa da maquineta sobre a parte no cartão (Pix, dinheiro e troca entram cheios). */
export function netReceived(final: number, cardPart: number, cardFeePercent: number | null | undefined): number {
  const fee = Number(cardFeePercent);
  const card = Math.max(0, Number(cardPart) || 0);
  return cents((Number(final) || 0) - (Number.isFinite(fee) && fee > 0 ? (card * fee) / 100 : 0));
}

/**
 * Economia do vendedor: o que a loja recebe de fato acima do valor sem juros do estoque.
 * Ex.: sem juros 3.000, tabela 3.510; fechou 3.200 à vista → salvou 200; fechou 3.510 em 12x (taxa 14,35%) → recebe ~3.006 → salvou ~6; vendeu por 3.000 → 0.
 */
export function saleSaving(base: number, final: number, cardPart = 0, cardFeePercent: number | null | undefined = 0): number {
  const b = Number(base) || 0;
  if (!(b > 0)) return 0;
  return Math.max(0, cents(netReceived(final, cardPart, cardFeePercent) - b));
}

/** Abaixo do valor sem juros (o limite de desconto)? */
export const belowFloor = (base: number, final: number) => Number(base) > 0 && Number(final) < Number(base) - 0.01;

/** Venda abaixo do limite (valor sem juros): dono/admin/gerente confirmam na hora; os outros mandam um pedido de aprovação ("analise"). Null = livre. */
export function floorDecision(role: string | null | undefined, base: number, final: number, pricingActive: boolean): "analise" | "confirmar" | null {
  if (!pricingActive || !belowFloor(base, final)) return null;
  return role === "admin" || role === "dono" || role === "gerente" ? "confirmar" : "analise";
}
