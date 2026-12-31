// Painel "Comissão por pessoa" do Agente: tipos e contas puras (sem banco, fáceis de testar).
// Os números de vendas/OS vêm da função `agent_commission_overview` (mesma regra que o banco usa para
// liquidar). Aqui só se soma, se arredonda e se prepara a tela.

/** Uma pessoa, como a função do banco devolve. */
export interface OverviewRow {
  user_id: string;
  name: string;
  sales_pending: number;
  sales_pending_count: number;
  os_pending: number;
  os_pending_count: number;
  /** OS entregue com comissão, mas sem recebimento confirmado no Caixa (bloqueia a liquidação). */
  os_blocked: number;
  os_blocked_count: number;
  paid_total: number;
  advance_discounted: number;
  advance_balance: number;
}

/** Metas, negociação e acessórios ainda não pagos (vêm de outras funções do banco). */
export interface ExtraPending { total: number; count: number }

export interface PersonPanel {
  userId: string;
  name: string;
  sales: number;
  salesCount: number;
  os: number;
  osCount: number;
  extra: number;
  extraCount: number;
  /** o que dá para pagar agora (vendas + OS liberadas + metas/acessórios) */
  toPay: number;
  /** o que ainda falta lançar no Caixa para a comissão poder ser paga */
  blocked: number;
  blockedCount: number;
  paid: number;
  advanceBalance: number;
}

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
export const round2 = (v: number): number => Math.round((v + Number.EPSILON) * 100) / 100;

/** Junta o resultado do banco com as metas/acessórios de cada pessoa. */
export function buildPanel(rows: OverviewRow[], extras: Map<string, ExtraPending>): PersonPanel[] {
  const byId = new Map<string, PersonPanel>();
  const base = (id: string, name: string): PersonPanel => ({
    userId: id, name, sales: 0, salesCount: 0, os: 0, osCount: 0, extra: 0, extraCount: 0,
    toPay: 0, blocked: 0, blockedCount: 0, paid: 0, advanceBalance: 0,
  });
  for (const r of rows) {
    const p = base(r.user_id, r.name || "Usuário");
    p.sales = n(r.sales_pending); p.salesCount = n(r.sales_pending_count);
    p.os = n(r.os_pending); p.osCount = n(r.os_pending_count);
    p.blocked = n(r.os_blocked); p.blockedCount = n(r.os_blocked_count);
    p.paid = n(r.paid_total); p.advanceBalance = n(r.advance_balance);
    byId.set(r.user_id, p);
  }
  for (const [id, e] of extras) {
    const p = byId.get(id) ?? base(id, "Usuário");
    p.extra = n(e.total); p.extraCount = n(e.count);
    byId.set(id, p);
  }
  const out = [...byId.values()];
  for (const p of out) p.toPay = round2(p.sales + p.os + p.extra);
  return out.sort((a, b) => b.toPay - a.toPay || a.name.localeCompare(b.name, "pt-BR"));
}

/** Só mostra quem tem alguma coisa para ver (a pagar, a lançar, pago ou vale). */
export function hasActivity(p: PersonPanel): boolean {
  return p.toPay > 0 || p.blocked > 0 || p.paid > 0 || p.advanceBalance > 0;
}

export interface PanelTotals { toPay: number; blocked: number; paid: number; advance: number }
export function totalsOf(list: PersonPanel[]): PanelTotals {
  const t = list.reduce((a, p) => ({ toPay: a.toPay + p.toPay, blocked: a.blocked + p.blocked, paid: a.paid + p.paid, advance: a.advance + p.advanceBalance }),
    { toPay: 0, blocked: 0, paid: 0, advance: 0 });
  return { toPay: round2(t.toPay), blocked: round2(t.blocked), paid: round2(t.paid), advance: round2(t.advance) };
}

/** Quanto sobraria se o vale em aberto fosse descontado agora (nunca passa do que há a pagar). */
export function netAfterAdvance(p: PersonPanel): { discount: number; net: number } {
  const discount = round2(Math.min(Math.max(p.advanceBalance, 0), Math.max(p.toPay, 0)));
  return { discount, net: round2(p.toPay - discount) };
}

/** Do 1º ao último dia do mês "AAAA-MM" (mês corrente por padrão, no fuso de Brasília). */
export function monthRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}
export function currentMonthBrasilia(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now).slice(0, 7);
}
