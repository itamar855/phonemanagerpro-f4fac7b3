// Metas do mês e pendências do colaborador, na tela Hoje de Tarefas (os mesmos números do Painel do EAP).
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Target } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getTeamVisible, listEntries, listMembers, listTargets, listTypes } from "../../metas/api/metas";
import { listChecks } from "../../metas/api/routine";
import { ProgressRing } from "../../metas/components/ProgressRing";
import { fmtValue, monthLabel, useMetas } from "../../metas/hooks";
import { addDays, monthStart, paceFor, ymd } from "../../metas/lib/period";
import { routineStats, type RoutineRole, type Task } from "../../metas/lib/routine";
import { buildPendencias, type GoalLine } from "../pendencias";

export function MetasEPendencias({ tasks, role, pendingToday }: { tasks: Task[]; role: RoutineRole; pendingToday: number }) {
  const { storeId, userId, isManager } = useMetas();
  const today = ymd(new Date());
  const month = monthStart(today);

  const q = useQuery({
    queryKey: ["tarefas", "metas-pendencias", storeId, userId, today],
    retry: false,
    queryFn: async () => {
      // gestores sempre veem; a equipe só quando o dono liberou as metas
      const visible = isManager ? true : await getTeamVisible(storeId).catch(() => false);
      const [types, members, targets, entries, checks] = await Promise.all([
        listTypes(storeId), listMembers(storeId), listTargets(storeId, month), listEntries(storeId, month, today),
        listChecks(storeId, addDays(today, -6), today).catch(() => []),
      ]);
      return { visible, types, members, targets, entries, checks };
    },
  });
  if (q.isLoading || q.error || !q.data) return null;
  const { visible, types, members, targets, entries, checks } = q.data;

  const me = members.find((m) => m.user_id === userId);
  const goals: GoalLine[] = visible && me
    ? types.filter((t) => t.active && t.profile === me.profile).flatMap((t) => {
        const tg = targets.find((x) => x.user_id === userId && x.goal_type_id === t.id);
        const monthly = Number(tg?.monthly_target ?? 0);
        if (monthly <= 0) return [];
        const mine = entries.filter((e) => e.user_id === userId && e.goal_type_id === t.id);
        const done = mine.reduce((s, e) => s + Number(e.value), 0);
        return [{ name: t.name, unit: t.unit, monthly, done, pace: paceFor(monthly, done, today, mine.some((e) => e.entry_date === today)) }];
      })
    : [];
  const week = routineStats({ tasks, checks, userId, role, from: addDays(today, -6), to: today, today });
  const pend = buildPendencias({ pendingToday, week, goals, fmt: fmtValue });
  if (!goals.length && !pend.length && !visible) return null;

  return (
    <Card className="space-y-3 p-4" aria-labelledby="metas-pend-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="metas-pend-title" className="flex items-center gap-2 font-display text-base font-bold"><Target className="h-4 w-4 text-primary" aria-hidden="true" />Metas e pendências</h2>
        <Link to="/metas/painel" className="inline-flex min-h-[44px] items-center text-xs font-medium text-primary underline-offset-2 hover:underline">Ver painel completo</Link>
      </div>

      {pend.length === 0 ? (
        <p className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />Nenhuma pendência. Tudo em dia.</p>
      ) : (
        <ul className="space-y-1.5" aria-label="Pendências">
          {pend.map((p) => (
            <li key={p.key} className={cn("flex items-start gap-2 rounded-lg border-l-4 px-3 py-2 text-sm", p.tone === "bad" ? "border-l-red-500 bg-red-500/5" : "border-l-amber-500 bg-amber-500/5")}>
              <AlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0", p.tone === "bad" ? "text-red-600" : "text-amber-600")} aria-hidden="true" />{p.text}
            </li>
          ))}
        </ul>
      )}

      {goals.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground first-letter:uppercase">{monthLabel(month)} · só valores já conferidos pelo adm</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Metas do mês">
            {goals.map((g) => (
              <div key={g.name} className="flex items-center gap-3 rounded-xl border border-border/60 bg-muted/20 p-2.5">
                <ProgressRing pct={g.pace.pct} label={g.name} size={56} />
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-medium leading-tight">{g.name}</p>
                  <p className="text-xs tabular-nums text-muted-foreground"><b className="text-foreground">{fmtValue(g.done, g.unit)}</b> / {fmtValue(g.monthly, g.unit)}</p>
                  {g.pace.pct < 100 && g.pace.workdaysLeft > 0 && <p className="text-xs text-muted-foreground">Faltam {fmtValue(g.pace.remaining, g.unit)} · {fmtValue(g.pace.perDayNeeded, g.unit)}/dia útil</p>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
