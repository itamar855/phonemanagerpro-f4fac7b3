// Faixas de metas dos técnicos (serviços concluídos e serviços fechados). Vale a MAIOR faixa atingida.
export type TechMetric = "os_done" | "os_opened";

export interface TechTier { metric: TechMetric; from_qty: number; bonus_amount: number; extra_percent: number }

export const TECH_METRICS: { key: TechMetric; title: string; unit: string; hint: string }[] = [
  { key: "os_done", title: "Serviços concluídos", unit: "serviço concluído", hint: "Conta para quem concluiu o serviço" },
  { key: "os_opened", title: "Serviços fechados", unit: "serviço fechado", hint: "Conta para quem fechou o serviço (abriu a OS)" },
];

export interface TechProgress {
  count: number;
  current: TechTier | null;
  next: TechTier | null;
  missing: number;
  /** início/fim da faixa em andamento */
  from: number;
  to: number | null;
  /** 0 a 100 dentro da faixa em andamento */
  fill: number;
}

export function techProgress(tiers: TechTier[], metric: TechMetric, count: number): TechProgress {
  const list = tiers.filter((t) => t.metric === metric).sort((a, b) => a.from_qty - b.from_qty);
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const current = [...list].reverse().find((t) => n >= t.from_qty) ?? null;
  const next = list.find((t) => t.from_qty > n) ?? null;
  const from = current?.from_qty ?? 0;
  const to = next?.from_qty ?? null;
  const fill = to === null ? (list.length ? 100 : 0) : Math.min(100, Math.max(0, ((n - from) / (to - from)) * 100));
  return { count: n, current, next, missing: next ? next.from_qty - n : 0, from, to, fill };
}

/** Texto curto da recompensa de uma faixa: "R$ 100,00 + 2% extra". */
export function rewardText(t: Pick<TechTier, "bonus_amount" | "extra_percent">): string {
  const parts: string[] = [];
  if (t.bonus_amount > 0) parts.push(t.bonus_amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
  if (t.extra_percent > 0) parts.push(`${t.extra_percent.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% do lucro`);
  return parts.join(" + ") || "sem recompensa";
}

/** Erro de validação das faixas de UMA métrica, ou null se estiver ok. */
export function tiersError(rows: Pick<TechTier, "from_qty" | "bonus_amount" | "extra_percent">[]): string | null {
  const seen = new Set<number>();
  for (const r of rows) {
    if (!Number.isInteger(r.from_qty) || r.from_qty < 1) return "A quantidade de cada faixa deve ser um número inteiro a partir de 1.";
    if (seen.has(r.from_qty)) return `Há duas faixas com ${r.from_qty} serviços. Cada quantidade só pode aparecer uma vez.`;
    seen.add(r.from_qty);
    if (!(r.bonus_amount >= 0)) return "O bônus não pode ser negativo.";
    if (!(r.extra_percent >= 0 && r.extra_percent <= 100)) return "O % extra deve ficar entre 0 e 100.";
    if (r.bonus_amount === 0 && r.extra_percent === 0) return `A faixa de ${r.from_qty} serviços está sem recompensa. Informe o bônus ou o % extra (ou remova a faixa).`;
  }
  return null;
}
