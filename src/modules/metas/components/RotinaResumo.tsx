import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ClipboardList } from "lucide-react";
import { cn } from "@/lib/utils";
import { ROUTINE_LABEL, type RoutineRole, type RoutineStats } from "../lib/routine";

const dayLabel = (s: string) => s.split("-").reverse().slice(0, 2).join("/");

/** Resumo da rotina de uma pessoa: % do mês, alerta das últimas tarefas não cumpridas. */
export function RotinaResumo({ role, month, week, showUnchecked }: { role: RoutineRole; month: RoutineStats; week: RoutineStats; showUnchecked: boolean }) {
  const [open, setOpen] = useState(false);
  const hasAlert = week.notDone > 0;
  const none = month.done + month.notDone === 0;
  const status = hasAlert
    ? <span className="flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-red-400"><AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />{week.notDone} não cumprida(s) em 7 dias</span>
    : !none && <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />Em dia</span>;
  return (
    <div className={cn("rounded-xl border", hasAlert ? "border-red-600/50 bg-red-500/5" : "border-border/60")}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <ClipboardList className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Rotina diária <span className="text-xs font-normal text-muted-foreground">· {ROUTINE_LABEL[role]}</span></p>
          <p className="text-xs text-muted-foreground">
            {none ? "Ainda sem conferência neste mês" : <>no mês: <b className="tabular-nums text-foreground">{month.pct.toFixed(0)}%</b> cumprido ({month.done} de {month.done + month.notDone})</>}
          </p>
          <div className="mt-1 sm:hidden">{status}</div>
        </div>
        <span className="hidden sm:flex">{status}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && (
        <div className="space-y-2 border-t border-border/60 p-3 text-sm">
          {week.failures.length === 0
            ? <p className="text-xs text-muted-foreground">Nenhuma tarefa não cumprida nos últimos 7 dias.</p>
            : <ul className="divide-y divide-border/50">{week.failures.map((f, i) => (
                <li key={i} className="flex min-h-[40px] items-center gap-2 py-1.5"><span className="text-xs text-muted-foreground">{dayLabel(f.date)}</span><span className="text-red-700 dark:text-red-400">✗</span>{f.title}</li>
              ))}</ul>}
          {showUnchecked && week.unchecked > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">{week.unchecked} tarefa(s) de dias passados ainda sem conferência.</p>}
        </div>
      )}
    </div>
  );
}
