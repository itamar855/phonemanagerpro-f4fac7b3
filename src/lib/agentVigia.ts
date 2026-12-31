// Vigia do Agente: rótulos, ordem e contas simples para a tela de inconsistências.

export type Severity = "alta" | "media" | "baixa";

export interface Finding {
  id: string;
  store_id: string | null;
  check_key: string;
  severity: Severity;
  title: string;
  status: "open" | "ignored" | "resolved";
  first_seen: string;
  last_seen: string;
  ignored_reason: string | null;
}

export interface AuditSetting { key: string; label: string; unit: string; value_num: number | null; value_date: string | null }

export const SEVERITY_LABEL: Record<Severity, string> = { alta: "Alta", media: "Média", baixa: "Baixa" };
const SEVERITY_ORDER: Record<Severity, number> = { alta: 0, media: 1, baixa: 2 };

/** Nome curto de cada regra, para o filtro e o cartão. */
export const CHECK_LABEL: Record<string, string> = {
  os_sem_lancamento: "OS sem lançamento",
  venda_sem_transacao: "Venda sem transação",
  caixa_diferenca: "Diferença de caixa",
  aparelho_custo_zero: "Aparelho com custo zero",
  caixa_aberto_antigo: "Caixa aberto de ontem",
  os_parada: "OS parada",
  os_pronta_nao_retirada: "OS pronta e não retirada",
  aparelho_parado: "Aparelho parado",
  eap_loja_sem_regra: "EAP sem regra",
  meta_mes_sem_alvo: "Meta do mês sem alvo",
  troca_aceita_sem_venda: "Troca aceita sem venda",
  aparelho_troca_incompleto: "Aparelho de troca incompleto",
  salario_sem_pagamento: "Salário sem pagamento",
  vale_parado: "Vale parado",
  vale_maior_que_salario: "Vale maior que o salário",
  desconto_nao_bate: "Desconto do vale não bate",
};
export const checkLabel = (key: string): string => CHECK_LABEL[key] ?? key;

/** Ordena por gravidade e, dentro dela, pelo mais antigo primeiro (o que está esperando há mais tempo). */
export function sortFindings(list: Finding[]): Finding[] {
  return [...list].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.first_seen.localeCompare(b.first_seen));
}

export function countBySeverity(list: Finding[]): Record<Severity, number> {
  const c: Record<Severity, number> = { alta: 0, media: 0, baixa: 0 };
  for (const f of list) if (f.status === "open") c[f.severity] += 1;
  return c;
}

/** "há 3 dias" / "hoje" / "ontem", no fuso de Brasília. */
export function sinceLabel(iso: string, now = new Date()): string {
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
  const [y1, m1, d1] = day(new Date(iso)).split("-").map(Number);
  const [y2, m2, d2] = day(now).split("-").map(Number);
  const diff = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
  if (diff <= 0) return "hoje";
  if (diff === 1) return "desde ontem";
  return `há ${diff} dias`;
}

/** Valor digitado ("7", "7,5") para número; inválido ou negativo vira null. */
export function parseSettingNumber(raw: string): number | null {
  const n = Number(String(raw).trim().replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n <= 100000 && String(raw).trim() !== "" ? n : null;
}
