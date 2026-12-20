import { useState, type ReactNode } from "react";
import { ChevronDown, Medal } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TierCard } from "../lib/comissaoDetalhe";

/** Faixas de comissão de celular num cartão só, fechado; abre para ver cada faixa como meta. */
export function TierGroupCard({ card, children }: { card: TierCard; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-border/60">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex min-h-[48px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <Medal className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-3">
            <span className="text-sm font-medium leading-snug">Faixa de comissão de celulares</span>
            <span className="shrink-0 text-right text-sm tabular-nums"><b>{card.percent}%</b> <span className="text-muted-foreground">· {card.count} {card.count === 1 ? "celular" : "celulares"}</span></span>
          </div>
          <div role="progressbar" aria-label="Progresso até a próxima faixa" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(card.pct)} className="h-2 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full transition-all motion-reduce:transition-none", card.next ? "bg-primary" : "bg-emerald-500")} style={{ width: `${card.pct}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">{card.next ? `Faltam ${card.next.missing} ${card.next.missing === 1 ? "celular" : "celulares"} para a faixa de ${card.next.percent}%` : "Faixa máxima"}</p>
        </div>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && <div className="space-y-2 border-t border-border/60 p-3">{children}</div>}
    </div>
  );
}
