// Minha comissão: ganhos de EAP da própria pessoa (OS fechadas, compra de aparelho, economia na troca,
// desconto à vista). Os dados vêm da função my_eap_earnings (só devolve as linhas de quem está logado).

export type EapEvent = "service_closed" | "device_bought" | "trade_in_saving" | "cash_discount_saving";

export interface EapEarningLine {
  store_id: string;
  event: EapEvent | string;
  event_date: string; // YYYY-MM-DD
  ref: string | null;
  base: number;
  mode: "percent" | "fixed" | string;
  rule_value: number;
  commission: number;
  paid: boolean;
  source_id: string;
}

export const EAP_EVENT_LABEL: Record<string, string> = {
  service_closed: "Serviços fechados (OS)",
  device_bought: "Aparelhos comprados para a loja",
  trade_in_saving: "Economia na compra do aparelho",
  cash_discount_saving: "Desconto à vista (juros mantido)",
};

const EVENT_ORDER = ["service_closed", "trade_in_saving", "cash_discount_saving", "device_bought"];
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export interface EapGroup {
  event: string;
  label: string;
  pending: number;
  paid: number;
  items: EapEarningLine[];
}

export interface EapSummary {
  /** o que ainda falta receber (linhas não pagas) */
  pendingTotal: number;
  paidTotal: number;
  groups: EapGroup[];
}

export function summarizeEapEarnings(lines: EapEarningLine[] | null | undefined): EapSummary {
  const map = new Map<string, EapGroup>();
  for (const raw of lines ?? []) {
    const l: EapEarningLine = { ...raw, base: num(raw.base), rule_value: num(raw.rule_value), commission: num(raw.commission) };
    if (l.commission <= 0) continue;
    const g = map.get(l.event) ?? { event: l.event, label: EAP_EVENT_LABEL[l.event] ?? l.event, pending: 0, paid: 0, items: [] };
    if (l.paid) g.paid = round2(g.paid + l.commission); else g.pending = round2(g.pending + l.commission);
    g.items.push(l);
    map.set(l.event, g);
  }
  const groups = [...map.values()].sort((a, b) => {
    const ia = EVENT_ORDER.indexOf(a.event), ib = EVENT_ORDER.indexOf(b.event);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  for (const g of groups) g.items.sort((a, b) => (a.event_date < b.event_date ? 1 : a.event_date > b.event_date ? -1 : 0));
  return {
    pendingTotal: round2(groups.reduce((s, g) => s + g.pending, 0)),
    paidTotal: round2(groups.reduce((s, g) => s + g.paid, 0)),
    groups,
  };
}

/** Como a regra foi aplicada, em texto: "2% de R$ 500,00" ou "valor fixo". */
export function describeEapRule(l: Pick<EapEarningLine, "mode" | "rule_value" | "base">, money: (v: number) => string): string {
  if (l.mode === "percent") return `${String(num(l.rule_value)).replace(".", ",")}% de ${money(num(l.base))}`;
  return `valor fixo de ${money(num(l.rule_value))}`;
}

/** Datas (YYYY-MM-DD) do primeiro e do último dia do mês descrito por monthBoundsBrasilia().from. */
export function monthDateRange(fromIso: string): { from: string; to: string } {
  const [y, m] = fromIso.slice(0, 7).split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}` };
}
