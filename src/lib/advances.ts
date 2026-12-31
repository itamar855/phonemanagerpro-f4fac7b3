// Adiantamentos (vales) dos colaboradores: cálculo do saldo e resumo por pessoa. Puro, sem banco.

export interface AdvanceRow {
  id: string;
  store_id: string;
  user_id: string;
  amount: number | string;
  advance_date: string;
  method: "dinheiro" | "pix" | "transferencia" | "outro";
  note: string | null;
  receipt_url: string | null;
  from_cash: boolean;
  status: "open" | "cancelled";
  cancel_reason?: string | null;
  created_at: string;
}
export interface DeductionRow { id: string; advance_id: string; amount: number | string; note: string | null; created_at: string; settlement_id?: string | null; cash_entry_id?: string | null }

const num = (v: unknown) => Number(v) || 0;
const cents = (n: number) => Math.round(n * 100) / 100;

export const METHOD_LABEL: Record<AdvanceRow["method"], string> = { dinheiro: "Dinheiro", pix: "Pix", transferencia: "Transferência", outro: "Outro" };

/** Saldo em aberto de um adiantamento (cancelado = 0). */
export function advanceBalance(a: Pick<AdvanceRow, "amount" | "status" | "id">, deductions: Pick<DeductionRow, "advance_id" | "amount">[]): number {
  if (a.status !== "open") return 0;
  const paid = deductions.filter((d) => d.advance_id === a.id).reduce((s, d) => s + num(d.amount), 0);
  return Math.max(0, cents(num(a.amount) - paid));
}

export interface PersonAdvances { user_id: string; open: number; given: number; count: number; advances: (AdvanceRow & { balance: number; deductions: DeductionRow[] })[] }

/** Agrupa por colaborador: total já dado, saldo em aberto e a lista (mais novos primeiro). Quem não tem saldo vem depois. */
export function groupByPerson(advances: AdvanceRow[], deductions: DeductionRow[]): PersonAdvances[] {
  const by = new Map<string, PersonAdvances>();
  for (const a of advances) {
    const cur = by.get(a.user_id) ?? { user_id: a.user_id, open: 0, given: 0, count: 0, advances: [] };
    const ds = deductions.filter((d) => d.advance_id === a.id);
    const balance = advanceBalance(a, ds);
    if (a.status === "open") { cur.given = cents(cur.given + num(a.amount)); cur.open = cents(cur.open + balance); cur.count += 1; }
    cur.advances.push({ ...a, balance, deductions: ds });
    by.set(a.user_id, cur);
  }
  const list = [...by.values()];
  for (const p of list) p.advances.sort((x, y) => (x.advance_date < y.advance_date ? 1 : x.advance_date > y.advance_date ? -1 : x.created_at < y.created_at ? 1 : -1));
  return list.sort((x, y) => y.open - x.open);
}

/** O banco barrou o vale por causa do teto (passou do teto ou a pessoa não tem teto cadastrado)? */
export function isAdvanceCapBlock(message: string | null | undefined): boolean {
  return /^(ADVANCE_NO_CAP|ADVANCE_ABOVE_CAP)(?::|$)/.test(message ?? "");
}

/** Texto do aviso na hora de pagar a comissão. Null quando não há saldo. */
export function openBalanceNotice(name: string, open: number): string | null {
  if (!(open > 0)) return null;
  return `${name} tem ${open.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} de adiantamento em aberto.`;
}

/** Maior desconto possível: não passa do saldo do vale e deixa ao menos R$ 0,01 a pagar em cada liquidação. */
export function maxAdvanceDiscount(openBalance: number, grossPerSettlement: number[]): number {
  const room = grossPerSettlement.reduce((s, g) => s + Math.max(0, cents(g - 0.01)), 0);
  return Math.max(0, cents(Math.min(num(openBalance), room)));
}

/** Reparte o desconto entre as liquidações (na ordem), sem deixar nenhuma zerada. */
export function splitAdvanceDiscount(discount: number, grossPerSettlement: number[]): number[] {
  let left = Math.max(0, cents(num(discount)));
  return grossPerSettlement.map((g) => {
    const take = Math.min(left, Math.max(0, cents(g - 0.01)));
    left = cents(left - take);
    return take;
  });
}
