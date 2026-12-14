import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { TaskEdit } from "../api/routine";
import { ROUTINE_LABEL, WEEKDAYS, type RoutineRole, type Task } from "../lib/routine";

const ROLES: RoutineRole[] = ["vendedor", "tecnico", "marketing", "gerente"];
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "");

/** Edição de uma tarefa do EAP: nome, função, dias, horário (opcional) e pausa. */
export function TaskEditor({ task, onSave, onCancel }: { task: Task; onSave: (e: TaskEdit) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState(task.title);
  const [role, setRole] = useState<RoutineRole>(task.routine_role);
  const [days, setDays] = useState<number[]>(task.weekdays);
  const [start, setStart] = useState(hhmm(task.start_time));
  const [end, setEnd] = useState(hhmm(task.end_time));
  const [brk, setBrk] = useState(task.is_break);
  const [saving, setSaving] = useState(false);
  const timeBad = !!start && !!end && end <= start;
  const invalid = !title.trim() || days.length === 0 || timeBad;

  return (
    <div className="my-2 space-y-2 rounded-lg border border-primary/40 bg-muted/30 p-3" role="group" aria-label={`Editar ${task.title}`}>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Nome da tarefa" value={title} onChange={(e) => setTitle(e.target.value)} className="h-11 w-full sm:w-72" />
        <select aria-label="Função da tarefa" value={role} onChange={(e) => setRole(e.target.value as RoutineRole)} className="h-11 rounded-md border bg-background px-2 text-sm">
          {ROLES.map((r) => <option key={r} value={r}>{ROUTINE_LABEL[r]}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Dias:</span>
        {WEEKDAYS.map((d) => (
          <button key={d.n} type="button" aria-pressed={days.includes(d.n)} onClick={() => setDays((s) => s.includes(d.n) ? s.filter((x) => x !== d.n) : [...s, d.n].sort())}
            className={cn("min-h-[44px] min-w-[48px] rounded-lg border px-2 text-sm font-medium", days.includes(d.n) ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{d.label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-xs text-muted-foreground">Das <Input type="time" aria-label="Horário de início" value={start} onChange={(e) => setStart(e.target.value)} className="h-11 w-32" /></label>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">às <Input type="time" aria-label="Horário de fim" value={end} onChange={(e) => setEnd(e.target.value)} className="h-11 w-32" /></label>
        {(start || end) && <button type="button" onClick={() => { setStart(""); setEnd(""); }} className="min-h-[44px] px-2 text-xs underline">Sem horário</button>}
        <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={brk} onChange={(e) => setBrk(e.target.checked)} className="h-5 w-5" />Pausa (almoço)</label>
      </div>
      {timeBad && <p role="alert" className="text-xs text-destructive">O horário de fim precisa ser depois do início.</p>}
      <div className="flex gap-2">
        <Button className="h-11" disabled={invalid || saving} onClick={async () => { setSaving(true); try { await onSave({ title: title.trim(), routine_role: role, weekdays: days, start: start || null, end: end || null, is_break: brk }); } finally { setSaving(false); } }}>Salvar</Button>
        <Button className="h-11" variant="outline" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}
