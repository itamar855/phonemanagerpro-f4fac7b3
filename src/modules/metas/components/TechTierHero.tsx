import { Target, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import { rewardText, techProgress, TECH_METRICS, type TechMetric, type TechTier } from "../lib/techTiers";

/** "Sua faixa" de uma métrica dos técnicos: faixa atual, recompensa, barra e quanto falta. */
export function TechTierHero({ tiers, metric, count }: { tiers: TechTier[]; metric: TechMetric; count: number }) {
  const def = TECH_METRICS.find((m) => m.key === metric)!;
  const list = tiers.filter((t) => t.metric === metric).sort((a, b) => a.from_qty - b.from_qty);
  if (!list.length) return null;
  const p = techProgress(tiers, metric, count);
  return (
    <section aria-label={`Sua faixa em ${def.title}`} className="space-y-3 rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/15 via-primary/5 to-transparent p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Trophy className="h-4 w-4 text-primary" aria-hidden="true" />{def.title}</p>
          <p className="font-display text-3xl font-extrabold tabular-nums text-primary">{p.count}</p>
          <p className="text-xs text-muted-foreground">{p.current ? `Faixa de ${p.current.from_qty}+: ${rewardText(p.current)}` : "Ainda sem faixa neste mês"}</p>
        </div>
        {p.next ? (
          <div className="rounded-xl bg-card/70 px-3 py-2 text-right">
            <p className="flex items-center justify-end gap-1 text-[11px] font-semibold uppercase text-muted-foreground"><Target className="h-3 w-3" aria-hidden="true" />Próxima: {p.next.from_qty}</p>
            <p className="font-display text-2xl font-extrabold tabular-nums">{p.missing}</p>
            <p className="text-[11px] text-muted-foreground">{p.missing === 1 ? "serviço para chegar lá" : "serviços para chegar lá"}</p>
            <p className="mt-0.5 text-[11px] font-semibold text-primary">{rewardText(p.next)}</p>
          </div>
        ) : (
          <p className="rounded-xl bg-emerald-500/15 px-3 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">Faixa máxima!</p>
        )}
      </div>
      <div>
        <div className="h-4 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={p.next ? `${p.count} de ${p.to} serviços para a próxima faixa` : "Faixa máxima"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.fill)}>
          <div className="h-full rounded-full bg-primary transition-all motion-reduce:transition-none" style={{ width: `${p.fill}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted-foreground"><span>{p.from}</span><span>{p.to !== null ? `${p.count} de ${p.to}` : `${p.count}+`}</span><span>{p.to ?? "∞"}</span></div>
      </div>
      <ol className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.min(list.length, 4)}, minmax(0, 1fr))` }} aria-label="Todas as faixas">
        {list.map((t) => {
          const reached = p.count >= t.from_qty;
          const cur = p.current?.from_qty === t.from_qty;
          return (
            <li key={t.from_qty} aria-current={cur ? "true" : undefined} className={cn("rounded-lg border px-1 py-1.5 text-center", cur ? "border-primary bg-primary text-primary-foreground" : reached ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground")}>
              <p className="text-sm font-bold tabular-nums">{t.from_qty}+</p>
              <p className="text-[10px] leading-tight">{rewardText(t)}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
