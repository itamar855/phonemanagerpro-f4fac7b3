import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Circle, Clock, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { listChecks, listRoutineAssign, listTasks } from "../../metas/api/routine";
import { PersonHeader } from "../../metas/components/PersonHeader";
import { useMetas } from "../../metas/hooks";
import { ymd } from "../../metas/lib/period";
import { defaultRoutineRole, fmtSlot, ROUTINE_LABEL, scheduleFor, WEEKDAYS, weekdayOf } from "../../metas/lib/routine";
import { clearSelfMark, FeatureNotReady, listAgenda, listSelfMarks, saveSelfMark, setAgendaDone } from "../api";
import { confirmation, daySummary, type SelfState } from "../lib";
import { MetasEPendencias } from "../components/MetasEPendencias";

// "Hoje": o que eu tenho para fazer, o que já marquei e o que o adm já confirmou.
export default function HojePage() {
  const { storeId, userId } = useMetas();
  const { userRole, userDisplayName } = useAuth();
  const qc = useQueryClient();
  const today = ymd(new Date());
  const [noteOpen, setNoteOpen] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const q = useQuery({
    queryKey: ["tarefas", "hoje", storeId, userId, today],
    queryFn: async () => {
      const [assign, tasks, checks] = await Promise.all([listRoutineAssign(storeId), listTasks(storeId), listChecks(storeId, today, today)]);
      let marks: Awaited<ReturnType<typeof listSelfMarks>> = []; let agenda: Awaited<ReturnType<typeof listAgenda>> = []; let ready = true;
      try { [marks, agenda] = await Promise.all([listSelfMarks(storeId, today, today, userId), listAgenda(storeId, userId, today, today)]); }
      catch (e) { if (e instanceof FeatureNotReady) ready = false; else throw e; }
      return { assign, tasks, checks: checks.filter((c) => c.user_id === userId), marks, agenda, ready };
    },
  });

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true"><div className="h-48 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" /></div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar as suas tarefas. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  const { assign, tasks, checks, marks, agenda, ready } = q.data!;
  const pick = assign[userId];
  const role = pick === "none" ? null : pick ?? defaultRoutineRole(userRole ?? "");
  if (!role) return <p className="p-4 text-sm text-muted-foreground">Você ainda não tem tarefas definidas. Fale com o administrador.</p>;

  const plan = scheduleFor(tasks, role, today);
  const items = plan.filter((t) => !t.is_break);
  const markMap: Record<string, SelfState> = Object.fromEntries(marks.map((m) => [m.task_id, m.done ? "done" : "not"]));
  const noteMap = Object.fromEntries(marks.map((m) => [m.task_id, m.note ?? ""]));
  const sum = daySummary(items.map((t) => t.id), markMap);
  const dayName = WEEKDAYS.find((d) => d.n === weekdayOf(today))?.label ?? "Domingo";

  const refresh = () => qc.invalidateQueries({ queryKey: ["tarefas"] });
  const mark = async (taskId: string, done: boolean) => {
    try {
      if (markMap[taskId] === (done ? "done" : "not")) await clearSelfMark(userId, taskId, today);
      else await saveSelfMark({ store_id: storeId, user_id: userId, task_id: taskId, mark_date: today, done, note: (notes[taskId] ?? noteMap[taskId] ?? "").trim() || null });
      refresh();
    } catch (e) { toast.error((e as Error).message); }
  };
  const saveNoteFor = async (taskId: string) => {
    if (!markMap[taskId]) { toast.message("Marque a tarefa antes de anotar."); return; }
    try { await saveSelfMark({ store_id: storeId, user_id: userId, task_id: taskId, mark_date: today, done: markMap[taskId] === "done", note: (notes[taskId] ?? "").trim() || null }); toast.success("Anotação salva."); refresh(); }
    catch (e) { toast.error((e as Error).message); }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-1">
      <Card className="space-y-4 p-4">
        <PersonHeader as="h2" self name={userDisplayName || "Você"} role={userRole ?? "vendedor"} sub={`${dayName} · plano ${ROUTINE_LABEL[role]}`}
          progress={sum.total ? { pct: sum.pct, label: `${sum.done}/${sum.total}` } : undefined} />
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-lg bg-emerald-500/10 py-2"><p className="text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{sum.done}</p>feitas</div>
          <div className="rounded-lg bg-amber-500/10 py-2"><p className="text-lg font-bold tabular-nums text-amber-700 dark:text-amber-400">{sum.pending}</p>pendentes</div>
          <div className="rounded-lg bg-red-500/10 py-2"><p className="text-lg font-bold tabular-nums text-red-700 dark:text-red-400">{sum.not}</p>não feitas</div>
        </div>
        {!ready && <p role="status" className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-300">Marcar as próprias tarefas ainda não foi liberado. Por enquanto o administrador faz a conferência.</p>}
      </Card>

      <MetasEPendencias tasks={tasks} role={role} pendingToday={sum.pending} />

      <Card className="space-y-2 p-4">
        <h2 className="font-display text-base font-bold">Minhas tarefas de hoje</h2>
        {plan.length === 0 && <p className="text-sm text-muted-foreground">Nada planejado para hoje.</p>}
        <ul className="space-y-2">
          {plan.map((t) => {
            if (t.is_break) return <li key={t.id} className="rounded-lg bg-red-500/10 px-3 py-2 text-xs font-semibold uppercase text-red-700 dark:text-red-400">{t.title} · {fmtSlot(t)}</li>;
            const mine = markMap[t.id];
            const adm = checks.find((c) => c.task_id === t.id)?.done;
            const conf = confirmation(mine, adm);
            return (
              <li key={t.id} className={cn("space-y-2 rounded-lg border border-l-4 px-3 py-2", mine === "done" ? "border-l-emerald-500 bg-emerald-500/5" : mine === "not" ? "border-l-red-500 bg-red-500/5" : "border-l-border")}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    {t.start_time && <span className="mb-0.5 flex items-center gap-1 text-xs tabular-nums text-muted-foreground"><Clock className="h-3 w-3" aria-hidden="true" />{fmtSlot(t)}</span>}
                    <p className={cn("text-sm font-medium leading-snug", mine === "done" && "text-muted-foreground line-through")}>{t.title}</p>
                    {noteMap[t.id] && <p className="mt-0.5 text-xs text-muted-foreground">Anotação: {noteMap[t.id]}</p>}
                  </div>
                  {conf === "confirmada" && <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Confirmada</span>}
                  {conf === "divergente" && <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300">Adm viu diferente</span>}
                  {conf === "aguardando" && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Aguardando adm</span>}
                </div>
                {ready && (
                  <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={`${t.title}: fiz ou não fiz`}>
                    <button type="button" aria-pressed={mine === "done"} onClick={() => mark(t.id, true)}
                      className={cn("flex min-h-[44px] items-center justify-center gap-1 rounded-lg border px-3 text-sm font-medium transition-colors motion-reduce:transition-none", mine === "done" ? "border-emerald-600 bg-emerald-600 text-white" : "border-border bg-background hover:bg-emerald-500/10")}>
                      <Check className="h-4 w-4" aria-hidden="true" />Fiz
                    </button>
                    <button type="button" aria-pressed={mine === "not"} onClick={() => mark(t.id, false)}
                      className={cn("flex min-h-[44px] items-center justify-center gap-1 rounded-lg border px-3 text-sm font-medium transition-colors motion-reduce:transition-none", mine === "not" ? "border-red-600 bg-red-600 text-white" : "border-border bg-background hover:bg-red-500/10")}>
                      <X className="h-4 w-4" aria-hidden="true" />Não fiz
                    </button>
                  </div>
                )}
                {ready && mine && (
                  noteOpen === t.id ? (
                    <div className="flex gap-2">
                      <Input aria-label={`Anotação de ${t.title}`} value={notes[t.id] ?? noteMap[t.id] ?? ""} onChange={(e) => setNotes((s) => ({ ...s, [t.id]: e.target.value }))} placeholder="O que aconteceu? (opcional)" className="h-11 text-sm" />
                      <button type="button" onClick={() => { saveNoteFor(t.id); setNoteOpen(null); }} className="min-h-[44px] shrink-0 rounded-lg border px-3 text-sm font-medium">Salvar</button>
                    </div>
                  ) : <button type="button" onClick={() => setNoteOpen(t.id)} className="min-h-[44px] text-xs font-medium text-primary underline-offset-2 hover:underline">{noteMap[t.id] ? "Editar anotação" : "Anotar"}</button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {ready && agenda.length > 0 && (
        <Card className="space-y-2 p-4">
          <h2 className="font-display text-base font-bold">Meus compromissos de hoje</h2>
          <ul className="space-y-2">
            {agenda.map((a) => (
              <li key={a.id} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
                <button type="button" aria-label={a.done ? `Desmarcar ${a.title}` : `Concluir ${a.title}`} aria-pressed={a.done}
                  onClick={async () => { try { await setAgendaDone(a.id, !a.done); refresh(); } catch (e) { toast.error((e as Error).message); } }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
                  {a.done ? <Check className="h-5 w-5 text-emerald-600" aria-hidden="true" /> : <Circle className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
                </button>
                <div className="min-w-0 flex-1">
                  {a.start_time && <span className="block text-xs tabular-nums text-muted-foreground">{fmtSlot({ start_time: a.start_time, end_time: a.end_time })}</span>}
                  <span className={cn(a.done && "text-muted-foreground line-through")}>{a.title}</span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
