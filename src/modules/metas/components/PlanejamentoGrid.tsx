import { cn } from "@/lib/utils";
import { fmtSlot, WEEKDAYS, type Task } from "../lib/routine";

/** Grade semanal igual ao slide "O Fixo": horários nas linhas, dias da semana nas colunas. */
export function PlanejamentoGrid({ tasks }: { tasks: Task[] }) {
  const active = tasks.filter((t) => t.active);
  const slots = [...new Set(active.map((t) => `${t.start_time ?? ""}|${t.end_time ?? ""}`))].sort((a, b) => (a.split("|")[0] || "99").localeCompare(b.split("|")[0] || "99"));
  if (!slots.length) return <p className="text-xs text-muted-foreground">Nenhuma tarefa planejada para esta função.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-border/60">
      <table className="w-full min-w-[640px] border-collapse text-left text-xs">
        <caption className="sr-only">Planejamento semanal por horário</caption>
        <thead>
          <tr className="bg-muted/50">
            <th scope="col" className="w-24 p-2 font-semibold">Horário</th>
            {WEEKDAYS.map((d) => <th key={d.n} scope="col" className="p-2 font-semibold">{d.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => {
            const [start, end] = slot.split("|");
            const inSlot = active.filter((t) => `${t.start_time ?? ""}|${t.end_time ?? ""}` === slot);
            const isBreakRow = inSlot.length > 0 && inSlot.every((t) => t.is_break);
            return (
              <tr key={slot} className={cn("border-t border-border/60 align-top", isBreakRow && "bg-red-500/10")}>
                <th scope="row" className="p-2 font-medium">{start ? fmtSlot({ start_time: start, end_time: end || null }) : "Sem horário"}</th>
                {WEEKDAYS.map((d) => (
                  <td key={d.n} className="p-2">
                    {inSlot.filter((t) => t.weekdays.includes(d.n)).map((t) => (
                      <div key={t.id} className={cn("mb-0.5", t.is_break && "font-semibold uppercase text-red-700 dark:text-red-400")}>{t.title}</div>
                    ))}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
