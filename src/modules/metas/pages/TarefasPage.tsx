import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { listMembers } from "../api/metas";
import { createTasks, listRoutineAssign, listTasks, setRoutineRole, setTaskActive, updateTask } from "../api/routine";
import { TaskEditor } from "../components/TaskEditor";
import { useMetas } from "../hooks";
import { PlanejamentoGrid } from "../components/PlanejamentoGrid";
import { cn } from "@/lib/utils";
import { defaultRoutineRole, DEFAULT_TASKS, fmtSlot, ROUTINE_LABEL, WEEKDAYS, type RoutineRole } from "../lib/routine";

const ROLES = Object.keys(ROUTINE_LABEL) as RoutineRole[];

// Cadastro da rotina: a função de cada pessoa e as tarefas de cada função.
export default function TarefasPage() {
  const { storeId, userId } = useMetas();
  const qc = useQueryClient();
  const [newTitle, setNewTitle] = useState("");
  const [newRole, setNewRole] = useState<RoutineRole>("vendedor");
  const [newDays, setNewDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [newBreak, setNewBreak] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["metas", "tarefas", storeId],
    queryFn: async () => {
      const [members, assign, tasks] = await Promise.all([listMembers(storeId), listRoutineAssign(storeId), listTasks(storeId)]);
      return { members, assign, tasks };
    },
  });
  const run = async (fn: () => Promise<void>, ok: string) => {
    try { await fn(); toast.success(ok); qc.invalidateQueries({ queryKey: ["metas"] }); } catch (e) { toast.error((e as Error).message); }
  };

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true">{[0, 1].map((i) => <div key={i} className="h-40 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}</div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Erro: {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  const { members, assign, tasks } = q.data!;

  return (
    <div className="space-y-4 p-1">
      <Card className="space-y-2 p-3">
        <h2 className="font-display text-sm font-bold">Função de cada pessoa na rotina</h2>
        <p className="text-xs text-muted-foreground">Define qual lista de tarefas a pessoa recebe. "Marketing" é só uma função da rotina: o acesso ao sistema continua o do cargo (ex.: vendedor).</p>
        {members.map((m) => {
          const pick = assign[m.user_id];
          const auto = defaultRoutineRole(m.role);
          return (
            <label key={m.user_id} className="flex min-h-[44px] items-center justify-between gap-2 text-sm">
              <span>{m.name} <span className="text-xs uppercase text-muted-foreground">{m.role}</span></span>
              <select aria-label={`Função de ${m.name}`} value={pick ?? "auto"} className="h-11 rounded-md border bg-background px-2 text-sm"
                onChange={(e) => run(() => setRoutineRole(storeId, m.user_id, e.target.value as RoutineRole | "none" | "auto"), "Função atualizada.")}>
                <option value="auto">{auto ? `Padrão (${ROUTINE_LABEL[auto]})` : "Padrão (sem rotina)"}</option>
                {ROLES.map((r) => <option key={r} value={r}>{ROUTINE_LABEL[r]}</option>)}
                <option value="none">Sem rotina</option>
              </select>
            </label>
          );
        })}
      </Card>

      <Card className="space-y-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold">Planejamento fixo (EAP): tarefas por dia e horário</h2>
          {tasks.length === 0 && <Button className="h-11" onClick={() => run(() => createTasks(storeId, userId, DEFAULT_TASKS), "Tarefas padrão criadas.")}>Criar tarefas padrão</Button>}
        </div>
        {ROLES.map((r) => {
          const list = tasks.filter((t) => t.routine_role === r);
          if (!list.length) return null;
          return (
            <div key={r}>
              <h3 className="text-xs font-semibold uppercase text-muted-foreground">{ROUTINE_LABEL[r]}</h3>
              {list.map((t) => editingId === t.id ? (
                <TaskEditor key={t.id} task={t} onCancel={() => setEditingId(null)}
                  onSave={(e) => run(async () => { await updateTask(t.id, e); setEditingId(null); }, "Tarefa atualizada.")} />
              ) : (
                <div key={t.id} className="flex min-h-[44px] items-center justify-between gap-2 text-sm">
                  <span className={t.active ? "" : "text-muted-foreground line-through"}>
                    {t.title}
                    <span className="ml-2 text-xs text-muted-foreground">{fmtSlot(t)}{fmtSlot(t) && " · "}{t.weekdays.length === 6 ? "todos os dias" : WEEKDAYS.filter((d) => t.weekdays.includes(d.n)).map((d) => d.label).join(", ")}{t.is_break && " · pausa"}</span>
                  </span>
                  <Button variant="outline" className="ml-auto h-11" onClick={() => setEditingId(t.id)} aria-label={`Editar ${t.title}`}>Editar</Button>
                  <Switch aria-label={`${t.title}: ativa`} checked={t.active} onCheckedChange={(v) => run(() => setTaskActive(t.id, v), "Atualizado.")} />
                </div>
              ))}
            </div>
          );
        })}
        <div className="space-y-2 border-t pt-3">
          <p className="text-xs font-semibold uppercase text-muted-foreground">Nova tarefa</p>
        <div className="flex flex-wrap gap-2">
          <Input aria-label="Nova tarefa" placeholder="Nome da tarefa" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} className="h-11 w-full sm:w-72" />
          <select aria-label="Função da tarefa" value={newRole} onChange={(e) => setNewRole(e.target.value as RoutineRole)} className="h-11 rounded-md border bg-background px-2 text-sm">
            {ROLES.map((r) => <option key={r} value={r}>{ROUTINE_LABEL[r]}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Dias:</span>
          {WEEKDAYS.map((d) => (
            <button key={d.n} type="button" aria-pressed={newDays.includes(d.n)} onClick={() => setNewDays((s) => s.includes(d.n) ? s.filter((x) => x !== d.n) : [...s, d.n].sort())}
              className={cn("min-h-[44px] min-w-[48px] rounded-lg border px-2 text-sm font-medium", newDays.includes(d.n) ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{d.label}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-muted-foreground">Das <Input type="time" aria-label="Horário de início" value={newStart} onChange={(e) => setNewStart(e.target.value)} className="h-11 w-32" /></label>
          <label className="flex items-center gap-1 text-xs text-muted-foreground">às <Input type="time" aria-label="Horário de fim" value={newEnd} onChange={(e) => setNewEnd(e.target.value)} className="h-11 w-32" /></label>
          <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={newBreak} onChange={(e) => setNewBreak(e.target.checked)} className="h-5 w-5" />Pausa (almoço)</label>
          <Button className="h-11" variant="outline" disabled={!newTitle.trim() || newDays.length === 0 || (!!newStart && !!newEnd && newEnd <= newStart)}
            onClick={() => run(async () => { await createTasks(storeId, userId, [{ routine_role: newRole, title: newTitle.trim(), weekdays: newDays, start: newStart || null, end: newEnd || null, is_break: newBreak }]); setNewTitle(""); setNewStart(""); setNewEnd(""); setNewBreak(false); }, "Tarefa criada.")}>Adicionar</Button>
        </div>
        </div>
      </Card>
      {ROLES.map((r) => (
        <Card key={r} className="space-y-2 p-3">
          <h2 className="font-display text-sm font-bold">Planejamento semanal · {ROUTINE_LABEL[r]}</h2>
          <PlanejamentoGrid tasks={tasks.filter((t) => t.routine_role === r)} />
          <p className="text-xs text-muted-foreground">Para organizar por horário, toque em Editar na tarefa e defina o início e o fim.</p>
        </Card>
      ))}
    </div>
  );
}
