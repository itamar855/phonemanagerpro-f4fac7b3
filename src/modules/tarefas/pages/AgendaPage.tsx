import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ChevronLeft, ChevronRight, Circle, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { listRoutineAssign, listTasks } from "../../metas/api/routine";
import { useMetas } from "../../metas/hooks";
import { addDays, parseYmd, ymd } from "../../metas/lib/period";
import { defaultRoutineRole, fmtSlot, scheduleFor } from "../../metas/lib/routine";
import { addAgendaItem, FeatureNotReady, listAgenda, listSelfMarks, removeAgendaItem, setAgendaDone } from "../api";
import { weekDates } from "../lib";

const dayLabel = (d: string) => parseYmd(d).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });

// Agenda da semana: tarefas da rotina (fixas) + compromissos pessoais.
export default function AgendaPage() {
  const { storeId, userId } = useMetas();
  const { userRole } = useAuth();
  const qc = useQueryClient();
  const today = ymd(new Date());
  const [anchor, setAnchor] = useState(today);
  const [adding, setAdding] = useState<string | null>(null);
  const [form, setForm] = useState({ title: "", start: "", end: "", notes: "" });
  const days = weekDates(anchor);

  const q = useQuery({
    queryKey: ["tarefas", "agenda", storeId, userId, days[0]],
    queryFn: async () => {
      const [assign, tasks] = await Promise.all([listRoutineAssign(storeId), listTasks(storeId)]);
      let items: Awaited<ReturnType<typeof listAgenda>> = []; let marks: Awaited<ReturnType<typeof listSelfMarks>> = []; let ready = true;
      try { [items, marks] = await Promise.all([listAgenda(storeId, userId, days[0], days[5]), listSelfMarks(storeId, days[0], days[5], userId)]); }
      catch (e) { if (e instanceof FeatureNotReady) ready = false; else throw e; }
      return { assign, tasks, items, marks, ready };
    },
  });

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true"><div className="h-48 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" /></div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar a agenda. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  const { assign, tasks, items, marks, ready } = q.data!;
  const pick = assign[userId];
  const role = pick === "none" ? null : pick ?? defaultRoutineRole(userRole ?? "");
  const refresh = () => qc.invalidateQueries({ queryKey: ["tarefas"] });

  const submit = async (date: string) => {
    if (!form.title.trim()) { toast.error("Escreva o que é o compromisso."); return; }
    if (form.start && form.end && form.end <= form.start) { toast.error("O fim precisa ser depois do início."); return; }
    try {
      await addAgendaItem({ store_id: storeId, user_id: userId, item_date: date, title: form.title.trim(), start_time: form.start || null, end_time: form.end || null, notes: form.notes.trim() || null });
      setForm({ title: "", start: "", end: "", notes: "" }); setAdding(null); refresh();
    } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-3 p-1">
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" className="h-11 w-11" aria-label="Semana anterior" onClick={() => setAnchor(addDays(anchor, -7))}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
        <div className="text-center">
          <p className="font-display text-sm font-bold">{dayLabel(days[0])} a {dayLabel(days[5])}</p>
          {days[0] !== weekDates(today)[0] && <button type="button" onClick={() => setAnchor(today)} className="min-h-[44px] text-xs font-medium text-primary">Voltar para esta semana</button>}
        </div>
        <Button variant="outline" className="h-11 w-11" aria-label="Próxima semana" onClick={() => setAnchor(addDays(anchor, 7))}><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
      </div>
      {!ready && <p role="status" className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-300">Os compromissos pessoais ainda não foram liberados. Por enquanto você vê só as tarefas da rotina.</p>}

      {days.map((d) => {
        const routine = role ? scheduleFor(tasks, role, d).filter((t) => !t.is_break) : [];
        const own = items.filter((i) => i.item_date === d);
        const isToday = d === today;
        return (
          <Card key={d} className={cn("space-y-2 p-3", isToday && "border-primary/60")}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold capitalize">{dayLabel(d)}{isToday && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">hoje</span>}</h2>
              {ready && <Button variant="outline" className="h-11 gap-1 px-3 text-xs" aria-expanded={adding === d} onClick={() => setAdding(adding === d ? null : d)}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Compromisso</Button>}
            </div>
            {routine.length === 0 && own.length === 0 && <p className="text-xs text-muted-foreground">Nada para este dia.</p>}
            <ul className="space-y-1.5">
              {routine.map((t) => {
                const m = marks.find((x) => x.task_id === t.id && x.mark_date === d);
                return (
                  <li key={t.id} className="flex items-center gap-2 rounded-lg bg-muted/30 px-3 py-2 text-sm">
                    <span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">{t.start_time ? fmtSlot(t) : "rotina"}</span>
                    <span className={cn("min-w-0 flex-1", m?.done && "text-muted-foreground line-through")}>{t.title}</span>
                    {m && (m.done ? <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Feita" /> : <span className="shrink-0 text-[11px] text-red-600">não fiz</span>)}
                  </li>
                );
              })}
              {own.map((a) => (
                <li key={a.id} className="flex items-center gap-1 rounded-lg border px-1 py-1 text-sm">
                  <button type="button" aria-pressed={a.done} aria-label={a.done ? `Desmarcar ${a.title}` : `Concluir ${a.title}`}
                    onClick={async () => { try { await setAgendaDone(a.id, !a.done); refresh(); } catch (e) { toast.error((e as Error).message); } }} className="flex h-11 w-11 shrink-0 items-center justify-center">
                    {a.done ? <Check className="h-5 w-5 text-emerald-600" aria-hidden="true" /> : <Circle className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs tabular-nums text-muted-foreground">{a.start_time ? fmtSlot({ start_time: a.start_time, end_time: a.end_time }) : "pessoal"}</span>
                    <span className={cn(a.done && "text-muted-foreground line-through")}>{a.title}</span>
                    {a.notes && <span className="block text-xs text-muted-foreground">{a.notes}</span>}
                  </div>
                  <button type="button" aria-label={`Excluir ${a.title}`} onClick={async () => { if (!window.confirm(`Excluir "${a.title}"?`)) return; try { await removeAgendaItem(a.id); refresh(); } catch (e) { toast.error((e as Error).message); } }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
            {adding === d && (
              <form className="space-y-2 rounded-lg border border-dashed p-3" onSubmit={(e) => { e.preventDefault(); submit(d); }}>
                <Input aria-label="Compromisso" placeholder="O que você precisa fazer?" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="h-11" maxLength={200} autoFocus />
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-xs text-muted-foreground">Início<Input type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className="h-11" /></label>
                  <label className="space-y-1 text-xs text-muted-foreground">Fim<Input type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className="h-11" /></label>
                </div>
                <Input aria-label="Observação" placeholder="Observação (opcional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="h-11" maxLength={2000} />
                <Button type="submit" className="h-12 w-full">Salvar compromisso</Button>
              </form>
            )}
          </Card>
        );
      })}
    </div>
  );
}
