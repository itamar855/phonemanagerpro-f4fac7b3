import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { listMembers } from "../api/metas";
import { listParts } from "../api/pecas";
import { useMetas, fmtValue } from "../hooks";
import { ALERT_DAYS, byBuyer, DESTINATION_LABEL, summarizeParts, type PartDestination, type PartRow } from "../lib/pecas";

const brl = (n: number) => fmtValue(n, "money");
const dt = (s: string | null) => (s ? new Date(s).toLocaleDateString("pt-BR") : "—");
type Filter = "todas" | "atencao" | PartDestination;

function Tile({ label, value, tone }: { label: string; value: string | number; tone?: "bad" | "ok" }) {
  return (
    <div className="rounded-lg border border-border/60 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-lg font-bold tabular-nums", tone === "bad" && "text-red-600 dark:text-red-400", tone === "ok" && "text-emerald-600")}>{value}</p>
    </div>
  );
}

export default function PecasPage() {
  const { storeId } = useMetas();
  const [filter, setFilter] = useState<Filter>("atencao");
  const q = useQuery({
    queryKey: ["metas", "pecas", storeId],
    queryFn: async () => {
      const [parts, members] = await Promise.all([listParts(storeId), listMembers(storeId)]);
      return { parts, names: new Map(members.map((m) => [m.user_id, m.name])) };
    },
  });

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true">{[0, 1].map((i) => <div key={i} className="h-32 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}</div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar as peças. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;

  const { parts, names } = q.data!;
  const s = summarizeParts(parts);
  const buyers = byBuyer(parts);
  const attention = new Set([...s.parked, ...s.noDestination].map((p) => p.product_id));
  const shown = parts.filter((p) => filter === "todas" ? true : filter === "atencao" ? attention.has(p.product_id) : p.destination === filter);
  const who = (id: string | null) => (id ? names.get(id) ?? "—" : "—");
  const filters: { v: Filter; label: string }[] = [
    { v: "atencao", label: `Atenção (${attention.size})` }, { v: "estoque", label: `Em estoque (${s.byDestination.estoque})` },
    { v: "os", label: `Em OS (${s.byDestination.os})` }, { v: "reparo", label: `Em reparo (${s.byDestination.reparo})` },
    { v: "devolvida", label: `Devolvidas (${s.byDestination.devolvida})` }, { v: "todas", label: `Todas (${s.total})` },
  ];

  return (
    <div className="space-y-4 p-1">
      {attention.size > 0 && (
        <div role="alert" className="flex gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Dinheiro parado em peças</p>
            {s.parked.length > 0 && <p>{s.parked.length} peça(s) em estoque há {ALERT_DAYS}+ dias sem uso ({brl(s.parkedValue)}).</p>}
            {s.noDestination.length > 0 && <p>{s.noDestination.length} peça(s) paga(s) sem OS, reparo ou devolução ({brl(s.noDestinationValue)}).</p>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Peças compradas" value={s.total} />
        <Tile label="Conformidade" value={`${s.complianceRate}%`} tone={s.complianceRate >= 90 ? "ok" : "bad"} />
        <Tile label="Paradas no estoque" value={s.parked.length} tone={s.parked.length ? "bad" : undefined} />
        <Tile label="Sem destino" value={s.noDestination.length} tone={s.noDestination.length ? "bad" : undefined} />
      </div>
      <p className="text-xs text-muted-foreground">Regra: peça paga precisa ir para a OS de um cliente, para um reparo, ficar no estoque com código ou ser devolvida. Peça em estoque há mais de {ALERT_DAYS} dias entra em alerta.</p>

      {buyers.length > 0 && (
        <Card className="space-y-1 p-3">
          <h2 className="font-display text-sm font-bold">Por quem comprou</h2>
          {buyers.map((b) => (
            <div key={b.user_id} className="flex min-h-[44px] items-center justify-between gap-2 text-sm">
              <span>{who(b.user_id)}</span>
              <span className="text-xs text-muted-foreground">{b.bought} compra(s) · {b.used} usada(s)</span>
              <span className={cn("text-xs font-semibold", b.bad ? "text-red-600 dark:text-red-400" : "text-emerald-600")}>{b.bad ? `${b.bad} em alerta · ${brl(b.badValue)}` : "em dia"}</span>
            </div>
          ))}
        </Card>
      )}

      <Card className="space-y-2 p-3">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar peças">
          {filters.map((f) => (
            <button key={f.v} type="button" aria-pressed={filter === f.v} onClick={() => setFilter(f.v)}
              className={cn("min-h-[44px] rounded-lg border px-3 text-sm", filter === f.v ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{f.label}</button>
          ))}
        </div>
        {shown.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Nenhuma peça neste filtro.</p>}
        <ul className="divide-y divide-border/50">
          {shown.map((p: PartRow) => (
            <li key={p.product_id} className="space-y-0.5 py-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{p.part_code && <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-xs tabular-nums">{p.part_code}</span>}{p.name}</span>
                <span className="tabular-nums">{brl(p.cost_price)}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                <span className={cn("font-semibold", attention.has(p.product_id) && "text-red-600 dark:text-red-400")}>
                  {DESTINATION_LABEL[p.destination]}{p.destination === "estoque" && ` · ${p.days_idle ?? 0} dia(s) parada`}
                </span>
                {" · "}comprada {dt(p.bought_at)} por {who(p.bought_by)}
                {p.supplier_name && ` · ${p.supplier_name}`}
                {p.used_at && ` · usada ${dt(p.used_at)}`}{p.technician_id && ` por ${who(p.technician_id)}`}
              </p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
