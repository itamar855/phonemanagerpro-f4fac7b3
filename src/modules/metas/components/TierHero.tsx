import { Flame, Target } from "lucide-react";
import { COMMISSION_TIERS } from "@/lib/commissionTiers";
import { cn } from "@/lib/utils";
import { tierProgress } from "../lib/boards";

/** "Sua faixa": faixa atual, barra até a próxima e quanto falta. */
export function TierHero({ count }: { count: number }) {
  const t = tierProgress(count);
  const left = t.next?.missing ?? 0;
  return (
    <section aria-label="Sua faixa de comissão" className="space-y-3 rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/15 via-primary/5 to-transparent p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Flame className="h-4 w-4 text-primary" aria-hidden="true" />Sua faixa de comissão</p>
          <p className="font-display text-4xl font-extrabold tabular-nums text-primary">{t.percent}%</p>
          <p className="text-xs text-muted-foreground">{t.count} {t.count === 1 ? "celular" : "celulares"} vendidos no mês</p>
        </div>
        {t.next ? (
          <div className="rounded-xl bg-card/70 px-3 py-2 text-right">
            <p className="flex items-center justify-end gap-1 text-[11px] font-semibold uppercase text-muted-foreground"><Target className="h-3 w-3" aria-hidden="true" />Próxima: {t.next.percent}%</p>
            <p className="font-display text-2xl font-extrabold tabular-nums">{left}</p>
            <p className="text-[11px] text-muted-foreground">{left === 1 ? "celular para chegar lá" : "celulares para chegar lá"}</p>
          </div>
        ) : (
          <p className="rounded-xl bg-emerald-500/15 px-3 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">Faixa máxima!</p>
        )}
      </div>

      <div>
        <div className="h-4 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={t.next ? `${t.count} de ${t.to} celulares para a faixa de ${t.next.percent}%` : "Faixa máxima"}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(t.fill)}>
          <div className="h-full rounded-full bg-primary transition-all motion-reduce:transition-none" style={{ width: `${t.fill}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted-foreground">
          <span>{t.from}</span>
          <span>{t.to !== null ? `${t.count} de ${t.to}` : `${t.count}+`}</span>
          <span>{t.to ?? "∞"}</span>
        </div>
      </div>

      <ol className="grid grid-cols-4 gap-1.5" aria-label="Todas as faixas">
        {COMMISSION_TIERS.map((tier) => {
          const reached = t.count >= tier.from;
          const current = tier.from === t.from;
          return (
            <li key={tier.from} aria-current={current ? "true" : undefined}
              className={cn("rounded-lg border px-1 py-1.5 text-center", current ? "border-primary bg-primary text-primary-foreground" : reached ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground")}>
              <p className="text-sm font-bold tabular-nums">{tier.percent}%</p>
              <p className="text-[10px] tabular-nums">{tier.from === 0 ? "início" : `${tier.from}+`}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
