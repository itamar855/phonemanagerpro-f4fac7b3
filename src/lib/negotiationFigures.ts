// Números da negociação que o vendedor vê durante a venda: quanto ganha e quanto deixa de ganhar.
// Só cálculo (sem tela), para a barra do passo a passo e os testes usarem a mesma conta.

import { commissionOn, purchaseSavingBase, type MyRule } from "@/lib/savingCommission";

const cents = (v: number) => Math.round(v * 100) / 100;

export interface TradeDeviceLike { value: string | number; offer_max?: number | string | null }

/** Ganho na troca: teto da avaliação (já com as avarias) menos o valor combinado, nunca negativo. Só conta aparelho avaliado. */
export function tradeInGain(devices: TradeDeviceLike[]): number {
  return cents(devices.reduce((sum, d) => {
    const max = Number(d.offer_max);
    if (!(max > 0)) return sum;
    return sum + purchaseSavingBase(max, parseFloat(String(d.value)) || 0);
  }, 0));
}

export interface NegotiationInput {
  /** lucro da venda já com o desconto (valor final menos custo) */
  profit: number;
  discount: number;
  commissionPercent: number;
  /** ganho na troca (tradeInGain) e a regra de comissão da negociação do vendedor */
  tradeGain: number;
  tradeRule: MyRule | null | undefined;
}

export interface NegotiationFigures {
  saleCommission: number;
  tradeCommission: number;
  total: number;
  /** quanto a comissão da venda seria sem o desconto: o que o desconto custa para o vendedor */
  lostByDiscount: number;
}

export function negotiationFigures(i: NegotiationInput): NegotiationFigures {
  const pct = i.commissionPercent / 100;
  const saleCommission = cents(Math.max(0, i.profit * pct));
  const withoutDiscount = cents(Math.max(0, (i.profit + Math.max(0, i.discount)) * pct));
  const tradeCommission = commissionOn(i.tradeRule, i.tradeGain);
  return {
    saleCommission,
    tradeCommission,
    total: cents(saleCommission + tradeCommission),
    lostByDiscount: i.discount > 0 ? cents(Math.max(0, withoutDiscount - saleCommission)) : 0,
  };
}
