// Regras puras do submódulo Tarefas (sem tela): semana, resumo do dia e "função ainda não liberada".

import { addDays, parseYmd } from "../metas/lib/period";

/** Erro de quem ainda não tem as tabelas novas no banco (migration não aplicada): a tela avisa em vez de quebrar. */
export function isMissingFeature(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const m = (err.message ?? "").toLowerCase();
  return err.code === "42P01" || err.code === "PGRST205" || m.includes("does not exist") || m.includes("schema cache") || m.includes("could not find the table");
}

/** Segunda a sábado da semana de `date` (a rotina da loja não usa domingo). */
export function weekDates(date: string): string[] {
  const dow = parseYmd(date).getDay(); // 0 = domingo
  const monday = addDays(date, dow === 0 ? -6 : 1 - dow);
  return Array.from({ length: 6 }, (_, i) => addDays(monday, i));
}

export type SelfState = "done" | "not" | undefined;

export interface DaySummary { done: number; not: number; pending: number; total: number; pct: number }

/** Resumo do dia pelo que a própria pessoa marcou. */
export function daySummary(taskIds: string[], marks: Record<string, SelfState>): DaySummary {
  let done = 0, not = 0;
  for (const id of taskIds) {
    if (marks[id] === "done") done++;
    else if (marks[id] === "not") not++;
  }
  const total = taskIds.length;
  return { done, not, pending: total - done - not, total, pct: total ? (done / total) * 100 : 0 };
}

/** Situação perante o adm: a pessoa marcou, o adm confirmou, ou ficou divergente. */
export function confirmation(self: SelfState, admin: boolean | undefined): "confirmada" | "divergente" | "aguardando" | "sem-marca" {
  if (admin === undefined) return self ? "aguardando" : "sem-marca";
  if (!self) return "confirmada";
  return (self === "done") === admin ? "confirmada" : "divergente";
}
