import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Check as CheckIcon, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { fetchAuto, listMembers } from "../api/metas";
import { listChecks, listRoutineAssign, listTasks, saveChecks } from "../api/routine";
import { PersonHeader } from "../components/PersonHeader";
import { listSelfMarksSoft } from "../../tarefas/api";
import { useMetas } from "../hooks";
import { addDays, ymd } from "../lib/period";
import { defaultRoutineRole, fmtSlot, scheduleFor, type RoutineRole } from "../lib/routine";

type Mark = "done" | "not" | undefined;

// Rotina do dia: o adm confere, tarefa por tarefa, se cada pessoa cumpriu. O dono confere o EAP do adm.
export default function RotinaPage() {
  const { storeId, userId } = useMetas();
  const qc = useQueryClient();
  const [date, setDate] = useState(ymd(new Date()));
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const q = useQuery({
    queryKey: ["metas", "rotina-dia", storeId, date],
    queryFn: async () => {
      const [members, assign, tasks, checks, auto, selfMarks] = await Promise.all([
        listMembers(storeId), listRoutineAssign(storeId), listTasks(storeId), listChecks(storeId, date, date),
        fetchAuto(storeId, date, date).catch(() => []), listSelfMarksSoft(storeId, date, date),
      ]);
      return { members, assign, tasks, checks, auto, selfMarks };
    },
  });

  const people = useMemo(() => {
    if (!q.data) return [];
    return q.data.members.flatMap((m) => {
      const pick = q.data.assign[m.user_id];
      const role: RoutineRole | null = pick === "none" ? null : pick ?? defaultRoutineRole(m.role);
      return role ? [{ ...m, rrole: role }] : [];
    });
  }, [q.data]);

  useEffect(() => {
    if (!q.data) return;
    const m: Record<string, Mark> = {};
    const n: Record<string, string> = {};
    for (const c of q.data.checks) { m[`${c.user_id}|${c.task_id}`] = c.done ? "done" : "not"; if (c.note) n[c.user_id] = c.note; }
    setMarks(m);
    setNotes(n);
  }, [q.data]);

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true">{[0, 1].map((i) => <div key={i} className="h-40 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}</div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Erro: {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  const { tasks, checks, auto, selfMarks } = q.data!;
  const autoCount = (uid: string, src: string) => auto.filter((a) => a.user_id === uid && a.source === src).reduce((s, a) => s + a.qty, 0);

  const save = async () => {
    const rows = [];
    for (const p of people) {
      for (const t of scheduleFor(tasks, p.rrole, date).filter((x) => !x.is_break)) {
        const mk = marks[`${p.user_id}|${t.id}`];
        if (!mk) continue;
        rows.push({ store_id: storeId, user_id: p.user_id, task_id: t.id, check_date: date, done: mk === "done", note: notes[p.user_id]?.trim() || null, checked_by: userId });
      }
    }
    setSaving(true);
    try { await saveChecks(rows); toast.success("Rotina do dia salva."); qc.invalidateQueries({ queryKey: ["metas"] }); }
    catch (e) { toast.error((e as Error).message); }
    finally { setSaving(false); }
  };

  const conferido = checks.length > 0;
  return (
    <div className="space-y-4 p-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" className="h-11 w-11" aria-label="Dia anterior" onClick={() => setDate(addDays(date, -1))}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
        <Input type="date" aria-label="Data da rotina" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-11 w-44" />
        <Button variant="outline" className="h-11 w-11" aria-label="Próximo dia" onClick={() => setDate(addDays(date, 1))}><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium", conferido ? "border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "border-amber-600/40 bg-amber-500/10 text-amber-700 dark:text-amber-400")}>
          {conferido ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Clock className="h-4 w-4" aria-hidden="true" />}
          {conferido ? "Dia conferido" : "Ainda não conferido"}
        </span>
      </div>
      {people.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Ninguém com EAP ainda. Defina a função de cada pessoa na aba Planejamento.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
      {people.map((p) => {
        const agenda = scheduleFor(tasks, p.rrole, date); // do dia da semana, em ordem de horário
        const mine = agenda.filter((t) => !t.is_break);
        const self = p.user_id === userId;
        const markOf = (t: { id: string }) => marks[`${p.user_id}|${t.id}`];
        const doneCount = mine.filter((t) => markOf(t) === "done").length;
        const notCount = mine.filter((t) => markOf(t) === "not").length;
        const pending = mine.length - doneCount - notCount;
        const pct = mine.length ? (doneCount / mine.length) * 100 : 0;
        return (
          <Card key={p.user_id} className="space-y-3 p-4">
            <PersonHeader
              name={p.name} role={p.rrole} self={self}
              sub={mine.length ? <><b className="text-emerald-700 dark:text-emerald-400">{doneCount} feitas</b> · <b className={notCount ? "text-red-700 dark:text-red-400" : ""}>{notCount} não feitas</b> · {pending} a conferir</> : undefined}
              progress={mine.length ? { pct, label: `${doneCount}/${mine.length}` } : undefined}
              actions={mine.length > 0 && <Button variant="outline" className="h-10" onClick={() => setMarks((s) => ({ ...s, ...Object.fromEntries(mine.map((t) => [`${p.user_id}|${t.id}`, "done" as Mark])) }))}>Tudo feito</Button>}
            />
            {mine.length === 0 && <p className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">Nada planejado para este dia da semana. Veja a aba Planejamento.</p>}
            <ul className="space-y-1.5">
              {agenda.map((t) => {
                if (t.is_break) return <li key={t.id} className="rounded-lg bg-red-500/10 px-3 py-1.5 text-xs font-semibold uppercase text-red-700 dark:text-red-400">{t.title} · {fmtSlot(t)}</li>;
                const k = `${p.user_id}|${t.id}`;
                const mk = marks[k];
                const hint = t.auto_source ? autoCount(p.user_id, t.auto_source) : null;
                return (
                  <li key={t.id} className={cn("flex flex-wrap items-center justify-between gap-2 rounded-lg border-l-4 bg-muted/20 py-2 pl-3 pr-2", mk === "done" ? "border-l-emerald-500" : mk === "not" ? "border-l-red-500 bg-red-500/5" : "border-l-border")}>
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="text-sm font-medium leading-snug">{t.title}</p>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        {t.start_time && <span className="tabular-nums">{fmtSlot(t)}</span>}
                        {hint !== null && <span>sistema: {hint} registro(s) neste dia</span>}
                        {(() => { const sm = selfMarks.find((x) => x.user_id === p.user_id && x.task_id === t.id); return sm ? <span className={sm.done ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>{p.name.split(" ")[0]} marcou: {sm.done ? "fez" : "não fez"}{sm.note ? ` · ${sm.note}` : ""}</span> : null; })()}
                      </p>
                    </div>
                    <div className="grid w-full grid-cols-2 gap-1.5 sm:w-auto" role="group" aria-label={`${t.title}: fez ou não fez`}>
                      <button type="button" aria-pressed={mk === "done"} onClick={() => setMarks((s) => ({ ...s, [k]: mk === "done" ? undefined : "done" }))}
                        className={cn("flex min-h-[44px] items-center justify-center gap-1 rounded-lg border px-3 text-sm font-medium transition-colors motion-reduce:transition-none sm:min-w-[84px]", mk === "done" ? "border-emerald-600 bg-emerald-600 text-white" : "border-border bg-background hover:bg-emerald-500/10")}>
                        <CheckIcon className="h-4 w-4" aria-hidden="true" />Fez
                      </button>
                      <button type="button" aria-pressed={mk === "not"} onClick={() => setMarks((s) => ({ ...s, [k]: mk === "not" ? undefined : "not" }))}
                        className={cn("flex min-h-[44px] items-center justify-center gap-1 rounded-lg border px-3 text-sm font-medium transition-colors motion-reduce:transition-none sm:min-w-[100px]", mk === "not" ? "border-red-600 bg-red-600 text-white" : "border-border bg-background hover:bg-red-500/10")}>
                        <X className="h-4 w-4" aria-hidden="true" />Não fez
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {self && <p className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-300">Esta é a sua rotina. Só o dono (admin) consegue conferir a própria.</p>}
            <Input aria-label={`Observação de ${p.name}`} placeholder="Observação do dia (opcional)" value={notes[p.user_id] ?? ""} onChange={(e) => setNotes((s) => ({ ...s, [p.user_id]: e.target.value }))} className="h-11 text-sm" />
          </Card>
        );
      })}
      </div>
      <div className="sticky bottom-0 -mx-1 bg-background/90 p-2 backdrop-blur">
        <Button onClick={save} disabled={saving || people.length === 0} className="h-12 w-full text-base sm:w-auto">{saving ? "Salvando…" : "Salvar rotina do dia"}</Button>
      </div>
    </div>
  );
}
