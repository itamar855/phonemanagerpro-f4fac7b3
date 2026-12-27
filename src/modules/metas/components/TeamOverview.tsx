import { cn } from "@/lib/utils";
import { pctTone, periodRange, routineBreakdown, type PeriodKey } from "../lib/indicadores";
import type { Check, RoutineRole, Task } from "../lib/routine";

const COLS: { key: PeriodKey; label: string }[] = [
  { key: "ontem", label: "Ontem" }, { key: "anteontem", label: "Anteontem" }, { key: "semana", label: "Semana" }, { key: "mes", label: "Mês" },
];
const CELL = { none: "text-muted-foreground", ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300", bad: "bg-red-500/15 text-red-700 dark:text-red-300" } as const;

/** Visão da equipe para reunião: % da rotina cumprida por pessoa e período, e a tarefa que mais falha na semana. */
export function TeamOverview({ people, tasks, checks, today }: {
  people: { user_id: string; name: string; role: RoutineRole | null }[]; tasks: Task[]; checks: Check[]; today: string;
}) {
  const rows = people.filter((p) => p.role).map((p) => {
    const cols = COLS.map((c) => ({ key: c.key, b: routineBreakdown({ tasks, checks, userId: p.user_id, role: p.role as RoutineRole, ...periodRange(c.key, today), today }) }));
    const week = cols.find((c) => c.key === "semana")!.b;
    const month = cols.find((c) => c.key === "mes")!.b;
    const worst = month.perTask.find((t) => t.notDone > 0) ?? null;
    return { p, cols, worst, unchecked: month.unchecked };
  });
  if (!rows.length) return null;
  return (
    <section aria-label="Visão da equipe" className="space-y-2 rounded-xl border border-border/60 p-3">
      <div>
        <h2 className="font-display text-sm font-bold">Visão da equipe: rotina cumprida</h2>
        <p className="text-xs text-muted-foreground">% das tarefas conferidas que foram cumpridas. Abra "Indicadores" em cada pessoa para ver tarefa por tarefa.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="py-1 pr-2 font-medium">Pessoa</th>
              {COLS.map((c) => <th key={c.key} scope="col" className="px-1 py-1 text-center font-medium">{c.label}</th>)}
              <th scope="col" className="py-1 pl-2 font-medium">Mais falha no mês</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, cols, worst, unchecked }) => (
              <tr key={p.user_id} className="border-t border-border/50">
                <th scope="row" className="py-2 pr-2 text-left font-medium">{p.name}</th>
                {cols.map(({ key, b }) => (
                  <td key={key} className="px-1 py-1.5 text-center">
                    <span className={cn("inline-block min-w-[52px] rounded-md px-2 py-1 text-xs font-bold tabular-nums", CELL[pctTone(b.pct)])}
                      aria-label={b.pct === null ? "sem conferência" : `${b.pct.toFixed(0)}% cumprido`}>{b.pct === null ? "—" : `${b.pct.toFixed(0)}%`}</span>
                  </td>
                ))}
                <td className="py-2 pl-2 text-xs">
                  {worst ? <span className="text-red-700 dark:text-red-400">{worst.title} <b>({worst.notDone}x)</b></span> : <span className="text-muted-foreground">{unchecked > 0 ? `${unchecked} sem conferência` : "—"}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
