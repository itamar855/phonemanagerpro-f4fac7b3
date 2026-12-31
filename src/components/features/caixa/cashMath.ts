import { getMistoValues, type CashEntry } from "./types";

// Contas do caixa (saldo esperado, Pix, cartão e diferença do fechamento).
// Ficam fora da tela para poderem ser testadas. Só contam lançamentos confirmados.
export function computeCashSummary(entries: CashEntry[], openingAmount: number | null | undefined, closingAmount: number) {
  const confirmedEntries = entries.filter(e => e.confirmed === true);
  
  const cashIn = confirmedEntries.filter(e => ["entrada"].includes(e.type)).reduce((s, e) => {
    if (e.payment_method === "dinheiro") return s + Number(e.amount);
    if (e.payment_method === "misto") return s + Number(getMistoValues(e.description).dinheiro || 0);
    return s;
  }, 0);
  const cashOut = confirmedEntries.filter(e => ["saida","sangria"].includes(e.type)).reduce((s, e) => {
    if (e.payment_method === "dinheiro") return s + Number(e.amount);
    if (e.payment_method === "misto") return s + Number(getMistoValues(e.description).dinheiro || 0);
    return s;
  }, 0);
  const expectedCash = Number(openingAmount || 0) + cashIn - cashOut;

  const totalPix = confirmedEntries.reduce((s, e) => {
    const isOutflow = ["saida", "sangria"].includes(e.type || "");
    const coef = isOutflow ? -1 : 1;
    if (e.payment_method === "pix") return s + (coef * Number(e.amount));
    if (e.payment_method === "misto") return s + (coef * Number(getMistoValues(e.description).pix || 0));
    return s;
  }, 0);
  const totalCard = confirmedEntries.reduce((s, e) => {
    const isOutflow = ["saida", "sangria"].includes(e.type || "");
    const coef = isOutflow ? -1 : 1;
    if (["cartao_credito", "cartao_debito"].includes(e.payment_method)) return s + (coef * Number(e.amount));
    if (e.payment_method === "misto") return s + (coef * Number(getMistoValues(e.description).cartao_credito || 0));
    return s;
  }, 0);
  const totalTotal = expectedCash + totalPix + totalCard;
  const difference = closingAmount - totalTotal;
  const pendingCount = entries.filter(e => !e.confirmed).length;
  return { cashIn, cashOut, expectedCash, totalPix, totalCard, totalTotal, difference, pendingCount };
}

export type CloseGate = "blocked" | "needs_reason" | "ok";

/**
 * Pode fechar o caixa? Quem não é admin só fecha com diferença zero (até 1 centavo) e sem lançamento pendente.
 * Diferença acima de R$ 5 exige o motivo.
 */
export function closeRegisterGate(p: { difference: number; pendingCount: number; isAdmin: boolean; reason?: string | null }): CloseGate {
  const hasFinancialError = Math.abs(p.difference) > 0.01;
  const hasPendingEntries = p.pendingCount > 0;
  if ((hasFinancialError || hasPendingEntries) && !p.isAdmin) return "blocked";
  if (Math.abs(p.difference) > 5 && !p.reason) return "needs_reason";
  return "ok";
}
