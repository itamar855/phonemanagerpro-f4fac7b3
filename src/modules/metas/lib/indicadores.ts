// Indicadores de rotina por período (dia, semana, mês): o que cada pessoa cumpriu, onde mais falha e o que falta conferir.
import { addDays, isWorkday, monthStart, parseYmd, weekStart } from "./period";
import { tasksForDate, type Check, type RoutineRole, type Task } from "./routine";

export type PeriodKey = "hoje" | "ontem" | "anteontem" | "semana" | "semana_passada" | "mes";

export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "hoje", label: "Hoje" },
  { key: "ontem", label: "Ontem" },
  { key: "anteontem", label: "Anteontem" },
  { key: "semana", label: "Semana" },
  { key: "semana_passada", label: "Sem. passada" },
  { key: "mes", label: "Mês" },
];

export function periodRange(key: PeriodKey, today: string): { from: string; to: string } {
  switch (key) {
    case "hoje": return { from: today, to: today };
    case "ontem": return { from: addDays(today, -1), to: addDays(today, -1) };
    case "anteontem": return { from: addDays(today, -2), to: addDays(today, -2) };
    case "semana": return { from: weekStart(today), to: today };
    case "semana_passada": { const s = addDays(weekStart(today), -7); return { from: s, to: addDays(s, 6) }; }
    case "mes": return { from: monthStart(today), to: today };
  }
}

const WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** "sáb 26/12" */
export const dayName = (s: string): string => `${WD[parseYmd(s).getDay()]} ${s.split("-").reverse().slice(0, 2).join("/")}`;

export type TaskState = "done" | "fail" | "unchecked" | "open";
export interface TaskLine { title: string; due: number; done: number; notDone: number; unchecked: number }
export interface DayLine { date: string; items: { title: string; state: TaskState }[] }
export interface Breakdown {
  done: number; notDone: number; unchecked: number; open: number;
  /** % cumprido sobre o que foi conferido (null se nada foi conferido) */
  pct: number | null;
  /** tarefas ordenadas das que mais falham para as que menos falham */
  perTask: TaskLine[];
  days: DayLine[];
}

/** Estado de cada tarefa devida no período. "open" = hoje e ainda não conferido; "unchecked" = dia passado sem conferência. */
export function routineBreakdown(p: { tasks: Task[]; checks: Check[]; userId: string; role: RoutineRole; from: string; to: string; today: string }): Breakdown {
  const byKey = new Map(p.checks.filter((c) => c.user_id === p.userId).map((c) => [`${c.task_id}|${c.check_date}`, c]));
  const end = p.to < p.today ? p.to : p.today;
  const lines = new Map<string, TaskLine>();
  const days: DayLine[] = [];
  let done = 0, notDone = 0, unchecked = 0, open = 0;
  for (let d = p.from; d <= end; d = addDays(d, 1)) {
    if (!isWorkday(d)) continue;
    const items: DayLine["items"] = [];
    for (const t of tasksForDate(p.tasks, p.role, d)) {
      const c = byKey.get(`${t.id}|${d}`);
      const state: TaskState = c ? (c.done ? "done" : "fail") : d < p.today ? "unchecked" : "open";
      const l = lines.get(t.title) ?? { title: t.title, due: 0, done: 0, notDone: 0, unchecked: 0 };
      l.due++;
      if (state === "done") { done++; l.done++; }
      else if (state === "fail") { notDone++; l.notDone++; }
      else if (state === "unchecked") { unchecked++; l.unchecked++; }
      else open++;
      lines.set(t.title, l);
      items.push({ title: t.title, state });
    }
    if (items.length) days.push({ date: d, items });
  }
  const conferred = done + notDone;
  const perTask = [...lines.values()].sort((a, b) => b.notDone - a.notDone || b.unchecked - a.unchecked || a.title.localeCompare(b.title));
  return { done, notDone, unchecked, open, pct: conferred ? (done / conferred) * 100 : null, perTask, days };
}

/** Cor do % de cumprimento: verde 90+, âmbar 70+, vermelho abaixo; null = sem conferência. */
export const pctTone = (pct: number | null): "none" | "ok" | "warn" | "bad" => (pct === null ? "none" : pct >= 90 ? "ok" : pct >= 70 ? "warn" : "bad");
