import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { fetchAuto, listEntries, listMembers, listTypes, saveEntries } from "../api/metas";
import { useMetas } from "../hooks";
import { autoValueMap, driftSinceConfirmed } from "../lib/auto";
import { addDays, ymd } from "../lib/period";

// Fechamento do dia: o sistema já traz o que apurou; o adm confere, corrige e confirma.
export default function FechamentoPage() {
  const { storeId, userId } = useMetas();
  const qc = useQueryClient();
  const [date, setDate] = useState(ymd(new Date()));
  const [vals, setVals] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const q = useQuery({
    queryKey: ["metas", "fechamento", storeId, date],
    queryFn: async () => {
      const [types, members, entries, auto] = await Promise.all([
        listTypes(storeId), listMembers(storeId), listEntries(storeId, date, date), fetchAuto(storeId, date, date),
      ]);
      return { types, members, entries, auto };
    },
  });

  const people = useMemo(() => (q.data?.members ?? []).filter((m) => m.profile !== "dono"), [q.data]);
  const autoMap = useMemo(() => (q.data ? autoValueMap(q.data.auto, q.data.types) : new Map<string, number>()), [q.data]);

  // pré-preenche: valor já conferido, senão o do sistema
  useEffect(() => {
    if (!q.data) return;
    const v: Record<string, string> = {};
    const n: Record<string, string> = {};
    for (const p of people) {
      for (const t of q.data.types.filter((x) => x.active && x.profile === p.profile)) {
        const e = q.data.entries.find((x) => x.user_id === p.user_id && x.goal_type_id === t.id);
        const a = autoMap.get(`${p.user_id}|${t.id}|${date}`);
        const k = `${p.user_id}|${t.id}`;
        v[k] = e ? String(e.value) : a !== undefined ? String(a) : "";
        if (e?.note) n[p.user_id] = e.note;
      }
    }
    setVals(v);
    setNotes(n);
  }, [q.data, people, autoMap, date]);

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true">{[0, 1].map((i) => <div key={i} className="h-36 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}</div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Erro ao apurar o dia. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  const { types, entries } = q.data!;
  const confirmed = entries.length > 0;
  // dia já conferido cujo número do sistema mudou depois: avisa para o adm rever (nada é alterado sozinho)
  const drifts = new Map<string, number>();
  for (const e of entries) {
    const tp = types.find((x) => x.id === e.goal_type_id);
    if (!tp || tp.source === "manual" || e.entry_date !== date) continue;
    // sem linha na apuração = o sistema não enxerga mais nada naquele dia (ex.: venda estornada) = 0
    const dr = driftSinceConfirmed(e.auto_value, autoMap.get(`${e.user_id}|${e.goal_type_id}|${date}`) ?? 0);
    if (dr !== null) drifts.set(`${e.user_id}|${e.goal_type_id}`, dr);
  }

  const save = async () => {
    const rows = [];
    for (const p of people) {
      const mine = types.filter((t) => t.active && t.profile === p.profile);
      const changed = mine.some((t) => {
        const raw = vals[`${p.user_id}|${t.id}`];
        const a = autoMap.get(`${p.user_id}|${t.id}|${date}`);
        return raw !== "" && raw !== undefined && a !== undefined && Number(raw) !== a;
      });
      if (changed && !(notes[p.user_id] ?? "").trim()) {
        toast.error(`Explique a correção de ${p.name} no campo de observação.`);
        return;
      }
      for (const t of mine) {
        const raw = vals[`${p.user_id}|${t.id}`];
        if (raw === "" || raw === undefined) continue;
        const a = autoMap.get(`${p.user_id}|${t.id}|${date}`);
        rows.push({
          store_id: storeId, user_id: p.user_id, goal_type_id: t.id, entry_date: date,
          auto_value: a ?? null, value: Number(raw), note: notes[p.user_id]?.trim() || null, confirmed_by: userId,
        });
      }
    }
    setSaving(true);
    try {
      await saveEntries(rows);
      toast.success("Dia conferido e salvo.");
      qc.invalidateQueries({ queryKey: ["metas"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 p-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" className="h-11 w-11" aria-label="Dia anterior" onClick={() => setDate(addDays(date, -1))}>←</Button>
        <Input type="date" aria-label="Data do fechamento" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-11 w-44" />
        <Button variant="outline" className="h-11 w-11" aria-label="Próximo dia" onClick={() => setDate(addDays(date, 1))}>→</Button>
        <span className={confirmed ? "text-sm font-medium text-emerald-700 dark:text-emerald-400" : "text-sm font-medium text-amber-700 dark:text-amber-400"}>
          {confirmed ? "✓ Dia conferido" : "Ainda não conferido"}
        </span>
      </div>
      {drifts.size > 0 && (
        <div role="alert" className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
          <strong>O sistema mudou depois que você conferiu este dia</strong> ({drifts.size} {drifts.size === 1 ? "número" : "números"}). Pode ser venda estornada, OS reaberta ou lançamento tardio. Confira os campos marcados e confirme o dia de novo se precisar corrigir.
        </div>
      )}
      {people.length === 0 && <p className="text-sm text-muted-foreground">Nenhum colaborador na loja.</p>}
      {people.map((p) => {
        const mine = types.filter((t) => t.active && t.profile === p.profile);
        return (
          <Card key={p.user_id} className="space-y-2 p-3">
            <h3 className="font-display text-sm font-bold">{p.name} <span className="text-xs font-normal uppercase text-muted-foreground">{p.profile}</span></h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {mine.map((t) => {
                const k = `${p.user_id}|${t.id}`;
                const a = autoMap.get(`${k}|${date}`);
                return (
                  <label key={t.id} className="space-y-1 text-xs">
                    <span className="block text-muted-foreground">{t.name}</span>
                    {t.unit === "money" ? (
                      <CurrencyInput value={vals[k] ?? ""} onChange={(e) => setVals((s) => ({ ...s, [k]: e.target.value }))} className="h-11 text-base" />
                    ) : (
                      <Input
                        type="number" inputMode="decimal" step="1" min="0"
                        value={vals[k] ?? ""} onChange={(e) => setVals((s) => ({ ...s, [k]: e.target.value }))}
                        className="h-11 text-base"
                      />
                    )}
                    <span className="block text-xs text-muted-foreground">
                      {t.source === "manual" ? "lançamento manual" : `sistema: ${a ?? 0}`}
                    </span>
                    {drifts.has(k) && (
                      <span className="block text-xs font-semibold text-amber-700 dark:text-amber-400">
                        ⚠ mudou: conferido com {entries.find((e) => e.user_id === p.user_id && e.goal_type_id === t.id)?.auto_value ?? 0}, agora {a ?? 0}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <Input placeholder="Observação (obrigatória se corrigir o valor do sistema)" value={notes[p.user_id] ?? ""}
              onChange={(e) => setNotes((s) => ({ ...s, [p.user_id]: e.target.value }))} className="h-11 text-sm" />
          </Card>
        );
      })}
      <div className="sticky bottom-0 -mx-1 bg-background/90 p-2 backdrop-blur"><Button onClick={save} disabled={saving || people.length === 0} className="h-12 w-full text-base sm:w-auto">
        {saving ? "Salvando…" : "Confirmar dia"}
      </Button></div>
    </div>
  );
}
