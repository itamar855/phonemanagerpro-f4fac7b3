import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMetas } from "../../metas/hooks";
import { addDays, parseYmd, ymd } from "../../metas/lib/period";
import { FeatureNotReady, listNotes, saveNote } from "../api";

const long = (d: string) => parseYmd(d).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });

// Anotações pessoais por dia. Só a própria pessoa lê (nem o adm).
export default function AnotacoesPage() {
  const { storeId, userId } = useMetas();
  const qc = useQueryClient();
  const today = ymd(new Date());
  const [date, setDate] = useState(today);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState("");

  const q = useQuery({
    queryKey: ["tarefas", "notas", storeId, userId],
    queryFn: () => listNotes(storeId, userId, addDays(today, -180), addDays(today, 30)),
    retry: false,
  });
  const notReady = q.error instanceof FeatureNotReady;
  const saved = q.data?.find((n) => n.note_date === date)?.body ?? "";
  useEffect(() => { setText(saved); }, [saved, date]);

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true"><div className="h-48 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" /></div>;
  if (q.error && !notReady) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar as anotações. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  if (notReady) return <p role="status" className="mx-auto max-w-2xl rounded-lg bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300">As anotações ainda não foram liberadas. Assim que forem, elas aparecem aqui.</p>;

  const dirty = text !== saved;
  const save = async () => {
    setSaving(true);
    try { await saveNote(storeId, userId, date, text); toast.success(text.trim() ? "Anotação salva." : "Anotação removida."); qc.invalidateQueries({ queryKey: ["tarefas", "notas"] }); }
    catch (e) { toast.error((e as Error).message); }
    finally { setSaving(false); }
  };
  const go = (d: string) => { if (dirty && !window.confirm("Você tem alterações não salvas. Sair mesmo assim?")) return; setDate(d); };
  const older = (q.data ?? []).filter((n) => n.note_date !== date && (!filter.trim() || n.body.toLowerCase().includes(filter.trim().toLowerCase())));

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-1">
      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" className="h-11 w-11" aria-label="Dia anterior" onClick={() => go(addDays(date, -1))}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
          <div className="text-center">
            <h2 className="font-display text-sm font-bold capitalize">{long(date)}</h2>
            {date !== today && <button type="button" onClick={() => go(today)} className="min-h-[44px] text-xs font-medium text-primary">Ir para hoje</button>}
          </div>
          <Button variant="outline" className="h-11 w-11" aria-label="Próximo dia" onClick={() => go(addDays(date, 1))}><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
        </div>
        <Textarea aria-label={`Anotações de ${long(date)}`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Escreva aqui: ideias, pendências, recados, o que aconteceu no dia…" className="min-h-[200px] text-base" maxLength={20000} />
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3 w-3" aria-hidden="true" />Só você vê. {dirty && <span className="font-medium text-amber-700 dark:text-amber-400">Não salvo</span>}</p>
          <Button className="h-12 px-6" disabled={!dirty || saving} onClick={save}>{saving ? "Salvando…" : "Salvar"}</Button>
        </div>
      </Card>
      {(q.data ?? []).length > 0 && (
        <Card className="space-y-2 p-4">
          <h2 className="font-display text-sm font-bold">Anotações anteriores</h2>
          <Input aria-label="Buscar nas anotações" placeholder="Buscar…" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-11" />
          <ul className="divide-y divide-border/50">
            {older.slice(0, 30).map((n) => (
              <li key={n.note_date}>
                <button type="button" onClick={() => go(n.note_date)} className="flex min-h-[44px] w-full flex-col items-start gap-0.5 py-2 text-left">
                  <span className="text-xs font-semibold capitalize text-muted-foreground">{long(n.note_date)}</span>
                  <span className="line-clamp-2 text-sm">{n.body}</span>
                </button>
              </li>
            ))}
            {older.length === 0 && <li className="py-2 text-xs text-muted-foreground">Nenhuma anotação encontrada.</li>}
          </ul>
        </Card>
      )}
    </div>
  );
}
