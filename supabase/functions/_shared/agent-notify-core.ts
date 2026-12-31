// Parte pura do aviso diário do Agente no celular do dono (texto e destino do push). Testada no Vitest.
import type { PushPayload } from "./push-core.ts";

export interface NewFinding { severity: string; check_key: string }
export interface DayNumbers { sales: number; salesTotal: number; os: number; osTotal: number }
export interface DigestInput { newFindings: NewFinding[]; openTotal: number; yesterday: DayNumbers }

const CHECK_LABEL: Record<string, string> = {
  os_sem_lancamento: "OS sem lançamento",
  venda_sem_transacao: "venda sem transação",
  caixa_diferenca: "diferença de caixa",
  aparelho_custo_zero: "aparelho com custo zero",
  caixa_aberto_antigo: "caixa aberto de ontem",
  os_parada: "OS parada",
  os_pronta_nao_retirada: "OS pronta e não retirada",
  aparelho_parado: "aparelho parado",
  eap_loja_sem_regra: "EAP sem regra",
  meta_mes_sem_alvo: "meta do mês sem alvo",
  troca_aceita_sem_venda: "troca aceita sem venda",
  aparelho_troca_incompleto: "aparelho de troca incompleto",
  salario_sem_pagamento: "salário sem pagamento",
  vale_parado: "vale parado",
  vale_maior_que_salario: "vale maior que o salário",
  desconto_nao_bate: "desconto do vale não bate",
};
export const checkName = (key: string): string => CHECK_LABEL[key] ?? key.replace(/_/g, " ");

export const brl = (n: number): string =>
  `R$ ${(Number.isFinite(n) ? n : 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Data de hoje e de ontem em Brasília (YYYY-MM-DD), para filtrar "ontem" sem depender do fuso do servidor. */
export function brazilDays(now: Date): { today: string; yesterday: string } {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
  const today = fmt.format(now);
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return { today, yesterday: d.toISOString().slice(0, 10) };
}

/**
 * Um aviso só por dia: o que o vigia achou de novo + os números de ontem.
 * Achado grave muda o título e leva direto para o Vigia; sem achado novo, abre o painel.
 */
export function buildDigest(input: DigestInput): PushPayload {
  const alta = input.newFindings.filter((f) => f.severity === "alta");
  const total = input.newFindings.length;
  const y = input.yesterday;

  const title = alta.length
    ? `⚠️ Agente: ${plural(alta.length, "alerta grave", "alertas graves")}`
    : "Agente · resumo do dia";

  const parts: string[] = [];
  if (alta.length) {
    const names = [...new Set(alta.map((f) => checkName(f.check_key)))].slice(0, 2).join(", ");
    parts.push(`Grave: ${names}.`);
  }
  parts.push(
    total
      ? `Vigia: ${plural(total, "achado novo", "achados novos")} (${input.openTotal} em aberto).`
      : `Vigia: nada novo (${input.openTotal} em aberto).`,
  );
  parts.push(
    `Ontem: ${plural(y.sales, "venda", "vendas")} ${brl(y.salesTotal)}, ${plural(y.os, "OS entregue", "OS entregues")} ${brl(y.osTotal)}.`,
  );

  let body = parts.join(" ");
  if (body.length > 220) body = `${body.slice(0, 217)}…`;
  return { title, body, url: total ? "/agente/vigia" : "/agente", tag: "agente-resumo" };
}

/** Aviso na hora (durante o dia): só o que o vigia achou de novo, sem os números de ontem. */
export function buildAlert(newFindings: NewFinding[], openTotal: number): PushPayload {
  const alta = newFindings.filter((f) => f.severity === "alta");
  const count = new Map<string, number>();
  for (const f of newFindings) count.set(f.check_key, (count.get(f.check_key) ?? 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([k, n]) => (n > 1 ? `${n} ${checkName(k)}` : checkName(k))).join(", ");
  const title = alta.length
    ? `⚠️ Agente: ${plural(alta.length, "alerta grave", "alertas graves")}`
    : `Agente: ${plural(newFindings.length, "achado novo", "achados novos")}`;
  let body = `${top}. ${openTotal} em aberto no vigia.`;
  if (body.length > 200) body = `${body.slice(0, 197)}…`;
  return { title, body, url: "/agente/vigia", tag: "agente-alerta" };
}

export const TEST_PAYLOAD: PushPayload = {
  title: "Avisos do Agente ligados ✅",
  body: "Você vai receber aqui o resumo do dia e os alertas do vigia.",
  url: "/agente/vigia",
  tag: "agente-teste",
};
