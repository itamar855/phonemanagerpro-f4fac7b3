import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { saveTechTiers } from "../api/techTiers";
import { TECH_METRICS, tiersError, type TechMetric, type TechTier } from "../lib/techTiers";

interface Row { qty: string; bonus: string; pct: string }
const num = (s: string) => Number(s.replace(",", ".")) || 0;
const toRows = (tiers: TechTier[], m: TechMetric): Row[] => tiers.filter((t) => t.metric === m).sort((a, b) => a.from_qty - b.from_qty).map((t) => ({ qty: String(t.from_qty), bonus: String(t.bonus_amount || ""), pct: String(t.extra_percent || "") }));

function MetricEditor({ storeId, userId, metric, tiers, onSaved }: { storeId: string; userId: string; metric: TechMetric; tiers: TechTier[]; onSaved: () => void }) {
  const def = TECH_METRICS.find((m) => m.key === metric)!;
  const [rows, setRows] = useState<Row[]>(() => toRows(tiers, metric));
  const [busy, setBusy] = useState(false);
  const parsed = rows.map((r) => ({ from_qty: Number(r.qty), bonus_amount: num(r.bonus), extra_percent: num(r.pct) }));
  const err = rows.length ? tiersError(parsed) : null;
  const set = (i: number, k: keyof Row, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  const save = async () => {
    setBusy(true);
    try { await saveTechTiers(storeId, userId, metric, parsed); toast.success(`Faixas de ${def.title.toLowerCase()} salvas`); onSaved(); }
    catch (e) { toast.error(`Não consegui salvar. ${(e as Error).message}`); }
    finally { setBusy(false); }
  };

  return (
    <Card className="space-y-2 p-3">
      <div><h3 className="font-display text-sm font-bold">{def.title}</h3><p className="text-[11px] text-muted-foreground">{def.hint}. Vale a maior faixa atingida no mês.</p></div>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
          <label className="text-[11px] text-muted-foreground">A partir de<Input aria-label={`Faixa ${i + 1}: a partir de quantos serviços`} inputMode="numeric" placeholder="20" value={r.qty} onChange={(e) => set(i, "qty", e.target.value)} className="h-11" /></label>
          <label className="text-[11px] text-muted-foreground">Bônus R$<Input aria-label={`Faixa ${i + 1}: bônus em reais`} inputMode="decimal" placeholder="100" value={r.bonus} onChange={(e) => set(i, "bonus", e.target.value)} className="h-11" /></label>
          <label className="text-[11px] text-muted-foreground">% extra<Input aria-label={`Faixa ${i + 1}: percentual extra`} inputMode="decimal" placeholder="2" value={r.pct} onChange={(e) => set(i, "pct", e.target.value)} className="h-11" /></label>
          <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label={`Remover faixa ${i + 1}`} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      {rows.length === 0 && <p className="rounded-lg bg-muted/40 p-3 text-center text-xs text-muted-foreground">Nenhuma faixa ainda. Adicione a primeira.</p>}
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11" onClick={() => setRows((rs) => [...rs, { qty: "", bonus: "", pct: "" }])}><Plus className="mr-1 h-4 w-4" />Adicionar faixa</Button>
        <Button type="button" className="h-11" disabled={busy || !!err} onClick={save}>{busy ? "Salvando..." : "Salvar faixas"}</Button>
      </div>
    </Card>
  );
}

/** Só admin/dono: define as faixas e a recompensa de cada uma. */
export function TechTierEditor({ storeId, userId, tiers, onSaved }: { storeId: string; userId: string; tiers: TechTier[]; onSaved: () => void }) {
  return (
    <details className="rounded-xl border border-border/60 p-3">
      <summary className="min-h-[44px] cursor-pointer py-2 font-display text-sm font-bold">Configurar faixas dos técnicos</summary>
      <div className="space-y-3 pt-2">
        <p className="text-xs text-muted-foreground">Defina a partir de quantos serviços no mês o técnico ganha cada recompensa: um bônus fixo em R$, um % extra sobre o lucro dos serviços dele no mês (valor das OS menos o custo das peças), ou os dois. O pagamento é feito no Liquidar, só com o mês fechado.</p>
        {TECH_METRICS.map((m) => <MetricEditor key={`${m.key}-${tiers.length}`} storeId={storeId} userId={userId} metric={m.key} tiers={tiers} onSaved={onSaved} />)}
      </div>
    </details>
  );
}
