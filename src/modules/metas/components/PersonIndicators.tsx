import { useState } from "react";
import { BarChart3, Check as CheckIcon, ChevronDown, Clock, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtValue } from "../hooks";
import { dayName, PERIODS, periodRange, pctTone, routineBreakdown, type PeriodKey, type TaskState } from "../lib/indicadores";
import { addDays, monthStart } from "../lib/period";
import type { Check, RoutineRole, Task } from "../lib/routine";

export interface GoalLine { id: string; name: string; unit: "qty" | "money"; monthly: number; weekly: number; daily: number; entries: { entry_date: string; value: number }[] }

const TONE = { none: "text-muted-foreground", ok: "text-emerald-700 dark:text-emerald-400", warn: "text-amber-700 dark:text-amber-400", bad: "text-red-700 dark:text-red-400" } as const;
const BAR = { none: "bg-muted-foreground/40", ok: "bg-emerald-500", warn: "bg-amber-500", bad: "bg-red-500" } as const;
const STATE: Record<TaskState, { icon: typeof CheckIcon; cls: string; label: string }> = {
  done: { icon: CheckIcon, cls: "text-emerald-600 dark:text-emerald-400", label: "cumpriu" },
  fail: { icon: X, cls: "text-red-600 dark:text-red-400", label: "não cumpriu" },
  unchecked: { icon: Clock, cls: "text-amber-600 dark:text-amber-400", label: "sem conferência" },
  open: { icon: Clock, cls: "text-muted-foreground", label: "ainda não conferido" },
};

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "ok" | "bad" | "warn" }) {
  return (
    <div className={cn("rounded-lg border p-2.5", tone === "ok" && "border-emerald-600/40 bg-emerald-500/10", tone === "bad" && "border-red-600/40 bg-red-500/10", tone === "warn" && "border-amber-600/40 bg-amber-500/10", !tone && "border-border/60 bg-muted/30")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-bold tabular-nums">{value}</p>
    </div>
  );
}

/** Indicadores de uma pessoa por período: cumprimento da rotina, onde mais falha, dia a dia e metas. Começa fechado. */
export function PersonIndicators({ name, userId, role, tasks, checks, goals, today }: {
  name: string; userId: string; role: RoutineRole | null; tasks: Task[]; checks: Check[]; goals: GoalLine[]; today: string;
}) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<PeriodKey>("ontem");
  const range = periodRange(key, today);
  const b = role ? routineBreakdown({ tasks, checks, userId, role, ...range, today }) : null;
  const singleDay = range.from === range.to;
  const monthFrom = monthStart(today);
  const to = range.to > today ? today : range.to;
  const goalScale = (g: GoalLine) => (singleDay ? g.daily : key === "mes" ? g.monthly : g.weekly);

  return (
    <div className="rounded-xl border border-border/60">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <BarChart3 className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm font-medium">Indicadores <span className="text-xs font-normal text-muted-foreground">· dia, semana e mês de {name.split(" ")[0]}</span></span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && (
        <div className="space-y-3 border-t border-border/60 p-3">
          <div role="tablist" aria-label="Período" className="flex flex-wrap gap-1.5">
            {PERIODS.map((p) => (
              <button key={p.key} type="button" role="tab" aria-selected={key === p.key} onClick={() => setKey(p.key)}
                className={cn("min-h-[44px] rounded-full border px-3.5 text-sm font-medium", key === p.key ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground")}>{p.label}</button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{singleDay ? dayName(range.from) : `${dayName(range.from)} a ${dayName(to)}`}</p>

          {b && (b.done + b.notDone + b.unchecked + b.open === 0
            ? <p className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">Sem tarefas da rotina neste período (domingo ou sem tarefas cadastradas).</p>
            : (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Kpi label="Cumprimento" value={b.pct === null ? "—" : `${b.pct.toFixed(0)}%`} tone={(() => { const t = pctTone(b.pct); return t === "none" ? undefined : t; })()} />
                  <Kpi label="Cumpriu" value={String(b.done)} tone={b.done > 0 ? "ok" : undefined} />
                  <Kpi label="Não cumpriu" value={String(b.notDone)} tone={b.notDone > 0 ? "bad" : undefined} />
                  <Kpi label={b.open > 0 && b.unchecked === 0 ? "Em aberto" : "Sem conferência"} value={String(b.unchecked + b.open)} tone={b.unchecked > 0 ? "warn" : undefined} />
                </div>

                <section aria-label="Onde mais falha" className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase text-muted-foreground">Tarefa por tarefa</h3>
                  <ul className="space-y-1.5">
                    {b.perTask.map((t) => {
                      const conferred = t.done + t.notDone;
                      const pct = conferred ? (t.done / conferred) * 100 : null;
                      const tone = pctTone(pct);
                      return (
                        <li key={t.title} className="space-y-1 rounded-lg border border-border/50 px-3 py-2">
                          <div className="flex items-start justify-between gap-2 text-sm">
                            <span className="min-w-0 flex-1 leading-snug">{t.title}</span>
                            <span className={cn("shrink-0 text-xs font-semibold tabular-nums", TONE[tone])}>
                              {t.notDone > 0 ? `não fez ${t.notDone}x` : conferred ? "em dia" : "sem conferência"}{t.unchecked > 0 && conferred > 0 ? ` · ${t.unchecked} s/ conf.` : ""}
                            </span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${t.title}: ${t.done} feitas, ${t.notDone} não feitas, ${t.unchecked} sem conferência de ${t.due}`}>
                            <div className={cn("h-full rounded-full", BAR[tone])} style={{ width: `${pct ?? 0}%` }} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>

                <section aria-label="Dia a dia" className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase text-muted-foreground">Dia a dia</h3>
                  <ul className="space-y-1.5">
                    {[...b.days].reverse().map((d) => (
                      <li key={d.date} className="rounded-lg border border-border/50 px-3 py-2">
                        <p className="text-xs font-semibold">{dayName(d.date)}<span className="ml-2 font-normal text-muted-foreground">{d.items.filter((i) => i.state === "done").length}/{d.items.length} cumpridas</span></p>
                        <ul className="mt-1 space-y-0.5">
                          {d.items.map((i, idx) => {
                            const S = STATE[i.state];
                            return <li key={idx} className="flex items-center gap-2 text-xs"><S.icon className={cn("h-3.5 w-3.5 shrink-0", S.cls)} aria-label={S.label} />{i.title}</li>;
                          })}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            ))}
          {!b && <p className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">Esta pessoa não tem rotina diária atribuída.</p>}

          {goals.some((g) => g.monthly > 0) && (
            <section aria-label="Metas no período" className="space-y-1.5">
              <h3 className="text-xs font-semibold uppercase text-muted-foreground">Metas no período</h3>
              <ul className="space-y-1.5">
                {goals.filter((g) => g.monthly > 0).map((g) => {
                  const from = range.from < monthFrom ? monthFrom : range.from;
                  const value = g.entries.filter((e) => e.entry_date >= from && e.entry_date <= to).reduce((s, e) => s + Number(e.value), 0);
                  const target = goalScale(g);
                  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0;
                  return (
                    <li key={g.id} className="space-y-1 rounded-lg border border-border/50 px-3 py-2">
                      <div className="flex items-center justify-between gap-2 text-sm"><span>{g.name}</span><span className="text-xs tabular-nums"><b>{fmtValue(value, g.unit)}</b> / {fmtValue(Math.round(target * 100) / 100, g.unit)}</span></div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className={cn("h-full rounded-full", pct >= 100 ? "bg-emerald-500" : pct >= 60 ? "bg-amber-500" : "bg-red-500")} style={{ width: `${pct}%` }} /></div>
                    </li>
                  );
                })}
              </ul>
              {range.from < monthFrom && <p className="text-[11px] text-muted-foreground">Metas contam só a partir do início do mês ({dayName(addDays(monthFrom, 0))}).</p>}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
