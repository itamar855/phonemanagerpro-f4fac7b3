import { formatCurrency } from "./relatorioPdf";
import {
  PATENT_CONFIGS,
  type PhoneRuleTier,
  type AccessoryRuleTier,
  type RankSellerPhone,
  type RankSellerAccessory,
} from "@/utils/rankingGamification";

// Regras puras do Ranking (patentes salvas e linhas do CSV). Ficam fora da tela para poderem ser testadas.

/** Bônus em reais: zero digitado vale zero; só campo vazio ou inválido volta para o padrão. */
function bonusOr(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  return Number.isNaN(n) ? fallback : n;
}

/** Monta as 4 faixas de patente de celulares (bronze → diamante) a partir do que o admin digitou. */
export function sanitizePhoneTiers(editPhoneTiers: PhoneRuleTier[]): PhoneRuleTier[] {
  const prataPhone = editPhoneTiers.find((t) => t.tier === "prata");
  const ouroPhone = editPhoneTiers.find((t) => t.tier === "ouro");
  const diamantePhone = editPhoneTiers.find((t) => t.tier === "diamante");

  const sanitizedPhoneTiers: PhoneRuleTier[] = [
    {
      tier: "bronze",
      minQty: 0,
      maxQty: Math.max(0, (prataPhone?.minQty ?? 6) - 1),
      bonusReais: 0,
      extraCommissionPct: 0,
      description: `Até ${(prataPhone?.minQty ?? 6) - 1} aparelhos vendidos. Comissão base da loja.`,
    },
    {
      tier: "prata",
      minQty: Number(prataPhone?.minQty) || 6,
      maxQty: Math.max(Number(prataPhone?.minQty) || 6, (ouroPhone?.minQty ?? 13) - 1),
      bonusReais: Number(prataPhone?.bonusReais) || 0,
      extraCommissionPct: Number(prataPhone?.extraCommissionPct) || 0,
      description: `${prataPhone?.minQty || 6} a ${(ouroPhone?.minQty ?? 13) - 1} aparelhos. Meta Batida! Bônus de ${formatCurrency(Number(prataPhone?.bonusReais) || 0)} em dinheiro.`,
    },
    {
      tier: "ouro",
      minQty: Number(ouroPhone?.minQty) || 13,
      maxQty: Math.max(Number(ouroPhone?.minQty) || 13, (diamantePhone?.minQty ?? 21) - 1),
      bonusReais: Number(ouroPhone?.bonusReais) || 0,
      extraCommissionPct: Number(ouroPhone?.extraCommissionPct) || 0,
      description: `${ouroPhone?.minQty || 13} a ${(diamantePhone?.minQty ?? 21) - 1} aparelhos. Bônus de ${formatCurrency(Number(ouroPhone?.bonusReais) || 0)} + ${ouroPhone?.extraCommissionPct || 0}% de comissão extra.`,
    },
    {
      tier: "diamante",
      minQty: Number(diamantePhone?.minQty) || 21,
      maxQty: null,
      bonusReais: Number(diamantePhone?.bonusReais) || 0,
      extraCommissionPct: Number(diamantePhone?.extraCommissionPct) || 0,
      description: `Mais de ${(diamantePhone?.minQty ?? 21) - 1} aparelhos. Bônus de ${formatCurrency(Number(diamantePhone?.bonusReais) || 0)} + ${diamantePhone?.extraCommissionPct || 0}% extra + Destaque da Rede.`,
    },
  ];
  return sanitizedPhoneTiers;
}

/** Monta as 4 faixas de patente de acessórios (bronze → diamante) a partir do que o admin digitou. */
export function sanitizeAccessoryTiers(editAccessoryTiers: AccessoryRuleTier[]): AccessoryRuleTier[] {
  const prataAcc = editAccessoryTiers.find((t) => t.tier === "prata");
  const ouroAcc = editAccessoryTiers.find((t) => t.tier === "ouro");
  const diamanteAcc = editAccessoryTiers.find((t) => t.tier === "diamante");

  const sanitizedAccessoryTiers: AccessoryRuleTier[] = [
    {
      tier: "bronze",
      minAmount: 0,
      maxAmount: Number(prataAcc?.minAmount) || 2500,
      bonusReais: 0,
      description: `Até ${formatCurrency(Number(prataAcc?.minAmount) || 2500)} faturados em acessórios no mês.`,
    },
    {
      tier: "prata",
      minAmount: (Number(prataAcc?.minAmount) || 2500) + 0.01,
      maxAmount: Number(ouroAcc?.minAmount) || 5000,
      bonusReais: bonusOr(prataAcc?.bonusReais, 100),
      description: `${formatCurrency((Number(prataAcc?.minAmount) || 2500) + 1)} a ${formatCurrency(Number(ouroAcc?.minAmount) || 5000)}. Meta 1 Batida! Bônus de ${formatCurrency(bonusOr(prataAcc?.bonusReais, 100))}.`,
    },
    {
      tier: "ouro",
      minAmount: (Number(ouroAcc?.minAmount) || 5000) + 0.01,
      maxAmount: Number(diamanteAcc?.minAmount) || 8000,
      bonusReais: bonusOr(ouroAcc?.bonusReais, 250),
      description: `${formatCurrency((Number(ouroAcc?.minAmount) || 5000) + 1)} a ${formatCurrency(Number(diamanteAcc?.minAmount) || 8000)}. Super Meta! Bônus de ${formatCurrency(bonusOr(ouroAcc?.bonusReais, 250))}.`,
    },
    {
      tier: "diamante",
      minAmount: (Number(diamanteAcc?.minAmount) || 8000) + 0.01,
      maxAmount: null,
      bonusReais: bonusOr(diamanteAcc?.bonusReais, 500),
      description: `Acima de ${formatCurrency(Number(diamanteAcc?.minAmount) || 8000)}. Recorde de vendas! Bônus de ${formatCurrency(bonusOr(diamanteAcc?.bonusReais, 500))}.`,
    },
  ];
  return sanitizedAccessoryTiers;
}

/** Linhas do CSV do ranking de celulares. */
export function buildPhoneCsvRows(rankingPhones: RankSellerPhone[]) {
  return rankingPhones.map((v, i) => ({
    posicao: `${i + 1}º`,
    colaborador: v.nome,
    funcao: v.isTechnician ? "Técnico" : "Vendedor",
    loja: v.storeName,
    patente: PATENT_CONFIGS[v.patent.currentTier].label,
    celulares_vendidos: v.qtdCelulares,
    com_troca_trade_in: v.tradeInCount,
    ticket_medio: formatCurrency(v.ticketMedio),
    total_vendido: formatCurrency(v.totalVendas),
    bonus_desbloqueado: formatCurrency(v.patent.bonusUnlocked),
  }));
}

/** Linhas do CSV do ranking de acessórios. */
export function buildAccessoryCsvRows(rankingAccessories: RankSellerAccessory[]) {
  return rankingAccessories.map((v, i) => ({
    posicao: `${i + 1}º`,
    vendedora: v.nome,
    loja: v.storeName,
    patente: PATENT_CONFIGS[v.patent.currentTier].label,
    pecas_vendidas: v.qtdPecas,
    transacoes: v.qtdTransacoes,
    ticket_medio_transacao: formatCurrency(v.ticketMedioTransacao),
    ticket_medio_peca: formatCurrency(v.ticketMedioPeca),
    total_faturado: formatCurrency(v.totalFaturado),
    bonus_desbloqueado: formatCurrency(v.patent.bonusUnlocked),
  }));
}

/** Linhas do CSV do ranking geral (vendas, lucro, comissão, OS). */
export function buildGeneralCsvRows(ranking: any[]) {
  return ranking.map((v, i) => ({
    posicao: i + 1 + "o",
    vendedor: v.nome,
    vendas: v.qtdVendas,
    total_vendido: formatCurrency(v.totalVendas),
    lucro: formatCurrency(v.lucro),
    comissao: formatCurrency(v.comissoes),
    os_entregues: v.osEntregues,
  }));
}
