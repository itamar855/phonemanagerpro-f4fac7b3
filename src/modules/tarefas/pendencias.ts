// "Metas e pendências" do colaborador na tela Hoje. Puro, sem banco.
import type { Pace } from "../metas/lib/period";

export interface GoalLine { name: string; unit: "qty" | "money"; monthly: number; done: number; pace: Pace }
export interface RoutineWeek { notDone: number; failures: { date: string; title: string }[] }

export interface Pendencia { key: string; tone: "bad" | "warn"; text: string }

/** Pendências do dia, da mais urgente para a menos: tarefas de hoje sem marcar, tarefas não cumpridas na semana e metas fora do ritmo. */
export function buildPendencias(p: {
  pendingToday: number;
  week: RoutineWeek | null;
  goals: GoalLine[];
  fmt: (v: number, unit: "qty" | "money") => string;
}): Pendencia[] {
  const out: Pendencia[] = [];
  if (p.pendingToday > 0) out.push({ key: "hoje", tone: "warn", text: `${p.pendingToday} ${p.pendingToday === 1 ? "tarefa de hoje ainda sem marcar" : "tarefas de hoje ainda sem marcar"}` });
  if (p.week && p.week.notDone > 0) {
    const last = p.week.failures[0];
    out.push({ key: "semana", tone: "bad", text: `${p.week.notDone} ${p.week.notDone === 1 ? "tarefa não cumprida" : "tarefas não cumpridas"} nos últimos 7 dias${last ? ` (a última: ${last.title})` : ""}` });
  }
  for (const g of p.goals) {
    if (g.monthly <= 0 || g.pace.pct >= 100 || g.pace.onTrack) continue;
    out.push({ key: `meta-${g.name}`, tone: g.pace.pct < 50 ? "bad" : "warn", text: `${g.name}: faltam ${p.fmt(g.pace.remaining, g.unit)}${g.pace.workdaysLeft > 0 ? `, ${p.fmt(g.pace.perDayNeeded, g.unit)} por dia útil` : ""}` });
  }
  return out;
}
