// Atalho de Pagamentos para a janela de pagar comissão (Relatórios > Comissões).
// O pagamento em si continua sendo feito pela mesma janela e pelas mesmas regras de sempre.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function commissionPayLink(userId: string, storeId: string): string {
  const q = new URLSearchParams({ tab: "comissoes", pagar: userId, loja: storeId });
  return `/relatorios?${q.toString()}`;
}

export interface CommissionPayRequest { userId: string; storeId: string | null }

/** Lê o atalho da URL. Só aceita ids no formato certo; qualquer outra coisa é ignorada. */
export function parseCommissionPayLink(search: string): CommissionPayRequest | null {
  const q = new URLSearchParams(search);
  if (q.get("tab") !== "comissoes") return null;
  const userId = q.get("pagar") ?? "";
  if (!UUID.test(userId)) return null;
  const store = q.get("loja") ?? "";
  return { userId, storeId: UUID.test(store) ? store : null };
}
