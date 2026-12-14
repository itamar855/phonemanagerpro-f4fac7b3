import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { listParts } from "../api/pecas";
import { summarizeParts, ALERT_DAYS } from "../lib/pecas";
import { GoalRow } from "../components/GoalRow";
import { ProgressRing } from "../components/ProgressRing";
import { RotinaResumo } from "../components/RotinaResumo";
import { listChecks, listRoutineAssign, listTasks } from "../api/routine";
import { defaultRoutineRole, routineStats, type RoutineRole } from "../lib/routine";
import { listEntries, listMembers, listTargets, listTypes } from "../api/metas";
import { fmtValue, monthLabel, useMetas } from "../hooks";
import { addDays, deriveTargets, monthStart, paceFor, ymd } from "../lib/period";
import { overallPct, patentFromPct } from "../lib/patent";

export default function PainelPage() {
  const { storeId, userId, isManager } = useMetas();
  const today = ymd(new Date());
  const month = monthStart(today);

  const q = useQuery({
    queryKey: ["metas", "painel", storeId, month],
    queryFn: async () => {
      // a rotina é opcional: se as tabelas dela ainda não existem, o painel de metas continua funcionando
      const [types, members, targets, entries, routine] = await Promise.all([
        listTypes(storeId), listMembers(storeId), listTargets(storeId, month), listEntries(storeId, month, today),
        Promise.all([listRoutineAssign(storeId), listTasks(storeId), listChecks(storeId, addDays(month, -7), today)]).catch(() => null),
      ]);
      return { types, members, targets, entries, routine };
    },
  });

  // alerta de peças: só gestor, e opcional (se a migration de peças ainda não existe, some em silêncio)
  const parts = useQuery({
    queryKey: ["metas", "painel-pecas", storeId],
    enabled: isManager,
    retry: false,
    queryFn: () => listParts(storeId).then((r) => summarizeParts(r)).catch(() => null),
  });
  const ps = parts.data;
  const partsAlert = ps && (ps.parked.length > 0 || ps.noDestination.length > 0) ? ps : null;

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true">{[0, 1].map((i) => <div key={i} className="h-48 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}</div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar as metas. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  const { types, members, targets, entries, routine } = q.data!;

  // função na rotina: a atribuída pelo dono ou o padrão do cargo (dono/admin ficam sem rotina)
  const routineRoleOf = (m: { user_id: string; role: string }): RoutineRole | null => {
    if (!routine) return null;
    const pick = routine[0][m.user_id];
    return pick === "none" ? null : pick ?? defaultRoutineRole(m.role);
  };
  // o dono nunca entra no ranking de metas; o colaborador vê só a si mesmo
  const people = members.filter((m) => (m.profile !== "dono" || routineRoleOf(m)) && (isManager || m.user_id === userId));
  if (!people.length) return <p className="p-4 text-sm text-muted-foreground">Nenhum colaborador com meta ainda. Cadastre em Metas.</p>;
  const weekFrom = addDays(today, -6);
  const stats = (m: { user_id: string; role: string }) => {
    const role = routineRoleOf(m);
    if (!role || !routine) return null;
    const base = { tasks: routine[1], checks: routine[2], userId: m.user_id, role, today };
    return { role, month: routineStats({ ...base, from: month, to: today }), week: routineStats({ ...base, from: weekFrom, to: today }) };
  };
  const alerts = people.flatMap((m) => {
    const st = stats(m);
    return st && (st.week.notDone > 0 || (isManager && st.week.unchecked > 0)) ? [{ m, st }] : [];
  });

  return (
    <div className="space-y-4 p-1">
      <p className="text-xs text-muted-foreground first-letter:uppercase">{monthLabel(month)} · só valores já conferidos pelo adm</p>
      {partsAlert && (
        <div role="alert" className="space-y-1 rounded-xl border border-red-600/50 bg-red-500/10 p-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-red-700 dark:text-red-400"><AlertTriangle className="h-4 w-4" aria-hidden="true" />Peças pagas sem uso</p>
          <ul className="space-y-0.5 text-sm">
            {partsAlert.parked.length > 0 && <li>{partsAlert.parked.length} peça(s) em estoque há {ALERT_DAYS}+ dias: {fmtValue(partsAlert.parkedValue, "money")}</li>}
            {partsAlert.noDestination.length > 0 && <li>{partsAlert.noDestination.length} peça(s) paga(s) sem OS, reparo ou devolução: {fmtValue(partsAlert.noDestinationValue, "money")}</li>}
          </ul>
          <Link to="/metas/pecas" className="inline-flex min-h-[44px] items-center text-sm font-medium underline">Ver peças</Link>
        </div>
      )}
      {alerts.length > 0 && (
        <div role="alert" className="space-y-1 rounded-xl border border-red-600/50 bg-red-500/10 p-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-red-700 dark:text-red-400"><AlertTriangle className="h-4 w-4" aria-hidden="true" />Alertas da rotina (últimos 7 dias)</p>
          <ul className="text-sm">
            {alerts.map(({ m, st }) => (
              <li key={m.user_id}><b>{isManager ? m.name : "Você"}</b>: {st.week.notDone > 0 && `${st.week.notDone} tarefa(s) não cumprida(s)`}{st.week.notDone > 0 && isManager && st.week.unchecked > 0 && " · "}{isManager && st.week.unchecked > 0 && `${st.week.unchecked} sem conferência`}</li>
            ))}
          </ul>
        </div>
      )}
      {people.map((p) => {
        const myTypes = types.filter((t) => t.active && t.profile === p.profile);
        const rows = myTypes.map((t) => {
          const tg = targets.find((x) => x.user_id === p.user_id && x.goal_type_id === t.id);
          const mine = entries.filter((e) => e.user_id === p.user_id && e.goal_type_id === t.id);
          const done = mine.reduce((s, e) => s + Number(e.value), 0);
          const todayV = mine.filter((e) => e.entry_date === today).reduce((s, e) => s + Number(e.value), 0);
          const weekStartD = addDays(today, -((new Date().getDay() + 6) % 7));
          const week = mine.filter((e) => e.entry_date >= weekStartD).reduce((s, e) => s + Number(e.value), 0);
          const monthly = Number(tg?.monthly_target ?? 0);
          const d = deriveTargets(monthly, month, { weekly: tg?.weekly_target, daily: tg?.daily_target });
          return { t, monthly, done, todayV, week, d, pace: paceFor(monthly, done, today, mine.some((e) => e.entry_date === today)) };
        });
        const withGoal = rows.filter((r) => r.monthly > 0).map((r) => r.pace.pct);
        const overall = overallPct(withGoal);
        const patent = withGoal.length ? patentFromPct(overall) : null;
        const stRot = stats(p);
        return (
          <Card key={p.user_id} className="space-y-2 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-sm font-bold">{p.name}</h2>
              <span className="flex items-center gap-2 text-xs uppercase text-muted-foreground">
                {withGoal.length > 0 && <span className="normal-case tabular-nums">{overall.toFixed(0)}% da meta</span>}
                {patent && <span className={cn("rounded-full border px-2 py-0.5 normal-case", patent.badgeClass)}>{patent.icon} {patent.label}</span>}
                {p.profile === "dono" ? "adm" : p.profile}
              </span>
            </div>
            {rows.length === 0 && p.profile !== "dono" && <p className="text-sm text-muted-foreground">Sem tipos de meta para este perfil.</p>}
            {rows.some((r) => r.monthly > 0) && (
              <div className="flex flex-wrap justify-around gap-2 rounded-lg bg-muted/30 p-2" aria-label="Resumo das metas">
                {rows.filter((r) => r.monthly > 0).map(({ t, pace }) => (
                  <div key={t.id} className="flex w-20 flex-col items-center gap-0.5 text-center">
                    <ProgressRing pct={pace.pct} label={t.name} size={52} />
                    <span className="text-xs leading-tight text-muted-foreground">{t.name}</span>
                  </div>
                ))}
              </div>
            )}
            {rows.map(({ t, monthly, done, todayV, week, d, pace }) => (
              <GoalRow key={t.id} type={t} userId={p.user_id} monthly={monthly} done={done} todayV={todayV} week={week} d={d} pace={pace}
                entries={entries.filter((e) => e.user_id === p.user_id && e.goal_type_id === t.id)} monthFrom={month} today={today} />
            ))}
            {stRot && <RotinaResumo role={stRot.role} month={stRot.month} week={stRot.week} showUnchecked={isManager} />}
          </Card>
        );
      })}
    </div>
  );
}
