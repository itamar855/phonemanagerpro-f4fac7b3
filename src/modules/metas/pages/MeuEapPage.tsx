import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, XCircle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { listChecks, listRoutineAssign, listTasks } from "../api/routine";
import { PlanejamentoGrid } from "../components/PlanejamentoGrid";
import { useMetas } from "../hooks";
import { ymd } from "../lib/period";
import { defaultRoutineRole, fmtSlot, ROUTINE_LABEL, scheduleFor, WEEKDAYS, weekdayOf } from "../lib/routine";

// "Eu não decido de manhã o que vou fazer": o plano fixo do dia de quem entrou, com o que já foi conferido.
export default function MeuEapPage() {
  const { storeId, userId } = useMetas();
  const { userRole } = useAuth();
  const today = ymd(new Date());

  const q = useQuery({
    queryKey: ["metas", "meu-eap", storeId, userId, today],
    queryFn: async () => {
      const [assign, tasks, checks] = await Promise.all([listRoutineAssign(storeId), listTasks(storeId), listChecks(storeId, today, today)]);
      return { assign, tasks, checks: checks.filter((c) => c.user_id === userId) };
    },
  });

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true"><div className="h-48 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" /></div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar o seu EAP. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  const { assign, tasks, checks } = q.data!;
  const pick = assign[userId];
  const role = pick === "none" ? null : pick ?? defaultRoutineRole(userRole ?? "");
  if (!role) return <p className="p-4 text-sm text-muted-foreground">Você ainda não tem um EAP definido. Fale com o administrador.</p>;

  const agenda = scheduleFor(tasks, role, today);
  const dayName = WEEKDAYS.find((d) => d.n === weekdayOf(today))?.label ?? "Domingo";
  return (
    <div className="space-y-4 p-1">
      <Card className="space-y-2 p-4">
        <h2 className="font-display text-base font-bold">Seu plano de hoje ({dayName}) <span className="text-xs font-normal uppercase text-muted-foreground">· {ROUTINE_LABEL[role]}</span></h2>
        <p className="text-xs text-muted-foreground">Já foi decidido uma vez: é só executar. O adm confere no fim do dia.</p>
        {agenda.length === 0 && <p className="text-sm text-muted-foreground">Nada planejado para hoje.</p>}
        <ul className="divide-y divide-border/50">
          {agenda.map((t) => {
            const c = checks.find((x) => x.task_id === t.id);
            if (t.is_break) return <li key={t.id} className="my-1 rounded bg-red-500/10 px-2 py-1.5 text-xs font-semibold uppercase text-red-700 dark:text-red-400">{t.title} · {fmtSlot(t)}</li>;
            return (
              <li key={t.id} className="flex min-h-[48px] items-center gap-3 py-2 text-sm">
                {c ? (c.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-label="Feito" /> : <XCircle className="h-5 w-5 shrink-0 text-red-600" aria-label="Não feito" />) : <Circle className="h-5 w-5 shrink-0 text-muted-foreground" aria-label="Ainda não conferido" />}
                <div className="min-w-0 flex-1">
                  {t.start_time && <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">{fmtSlot(t)}</span>}
                  <span className={cn(c && !c.done && "text-red-700 dark:text-red-400")}>{t.title}</span>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="font-display text-sm font-bold">Seu planejamento da semana</h2>
        <PlanejamentoGrid tasks={tasks.filter((t) => t.routine_role === role)} />
      </Card>
    </div>
  );
}
