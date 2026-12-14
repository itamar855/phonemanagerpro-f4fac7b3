// Comissões novas do EAP (desligadas por padrão). Só configuração e relatório; não paga nada.

export type CommissionEvent = "service_closed" | "device_bought" | "trade_in_saving" | "cash_discount_saving";
export type CommissionMode = "percent" | "fixed";

export interface CommissionRule {
  id?: string;
  store_id: string;
  user_id: string;
  event: CommissionEvent;
  mode: CommissionMode;
  value: number;
  active: boolean;
}

export interface CommissionLine {
  user_id: string;
  person_name: string;
  event: CommissionEvent;
  event_date: string;
  ref: string;
  base: number;
  mode: CommissionMode;
  rule_value: number;
  commission: number;
  simulated: boolean;
}

export const EVENTS: { key: CommissionEvent; label: string; hint: string; baseLabel: string; roles: ("vendedor" | "tecnico")[] }[] = [
  { key: "service_closed", label: "Serviço fechado", hint: "OS aberta pelo login da pessoa e já entregue ao cliente", baseLabel: "valor da OS", roles: ["vendedor"] },
  { key: "device_bought", label: "Aparelho comprado para a loja", hint: "Aparelho cadastrado no Estoque pela pessoa (sem aparelho recebido em troca)", baseLabel: "custo do aparelho", roles: ["tecnico"] },
  { key: "trade_in_saving", label: "Economia na compra do aparelho", hint: "Quem avaliou: teto do simulador menos o valor combinado, em aparelho comprado do cliente ou recebido na troca. Só conta depois que o aparelho entra no estoque", baseLabel: "valor economizado", roles: ["vendedor"] },
  { key: "cash_discount_saving", label: "Desconto à vista (juros mantido)", hint: "Venda à vista: juros da maquineta embutido no preço de tabela que o vendedor conseguiu manter (dar o desconto inteiro = 0)", baseLabel: "juros mantido", roles: ["vendedor"] },
];

export const eventLabel = (e: CommissionEvent) => EVENTS.find((x) => x.key === e)?.label ?? e;

export function describeRule(r: Pick<CommissionRule, "mode" | "value">, baseLabel: string): string {
  return r.mode === "percent"
    ? `${r.value.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% do ${baseLabel}`
    : `${r.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} por ocorrência`;
}

/** A regra só é válida com valor entre 0 e 100 (percentual) ou maior que zero (fixo). */
export function ruleError(mode: CommissionMode, value: number): string | null {
  if (!Number.isFinite(value) || value < 0) return "Informe um valor válido.";
  if (mode === "percent" && value > 100) return "O percentual não pode passar de 100%.";
  return null;
}

export interface PersonTotal { user_id: string; name: string; count: number; base: number; total: number }

export function totalsByPerson(lines: CommissionLine[]): PersonTotal[] {
  const m = new Map<string, PersonTotal>();
  for (const l of lines) {
    const e = m.get(l.user_id) ?? { user_id: l.user_id, name: l.person_name, count: 0, base: 0, total: 0 };
    e.count++; e.base += l.base; e.total += l.commission;
    m.set(l.user_id, e);
  }
  return [...m.values()].map((e) => ({ ...e, total: Math.round(e.total * 100) / 100 })).sort((a, b) => b.total - a.total);
}

const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
/** CSV para abrir no Excel (separador ponto e vírgula, vírgula decimal). */
export function toCsv(lines: CommissionLine[]): string {
  const n = (v: number) => v.toFixed(2).replace(".", ",");
  const head = ["Data", "Pessoa", "Evento", "Referência", "Base (R$)", "Regra", "Comissão (R$)", "Situação"].join(";");
  const rows = lines.map((l) => [l.event_date.split("-").reverse().join("/"), q(l.person_name), q(eventLabel(l.event)), q(l.ref || "-"), n(l.base),
    l.mode === "percent" ? `${l.rule_value}%` : `R$ ${n(l.rule_value)}`, n(l.commission), l.simulated ? "simulação" : "a pagar"].join(";"));
  return "\uFEFF" + [head, ...rows].join("\n");
}

/** Taxa digitada (aceita vírgula): número de 0 a 50, null se vazio, "invalid" se não serve. */
export function parseFee(text: string): number | null | "invalid" {
  const t = text.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 50 ? n : "invalid";
}
