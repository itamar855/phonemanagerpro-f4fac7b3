import { Crown, Medal } from "lucide-react";
import { Card } from "@/components/ui/card";
import { commissionPercentForCount } from "@/lib/commissionTiers";
import { cn } from "@/lib/utils";
import { myPlace, type BoardDef, type BoardEntry } from "../lib/boards";
import { avatarTone, initials } from "../lib/people";

const MEDAL = ["text-amber-500", "text-slate-400", "text-orange-600"];

/** Um ranking por categoria: pódio em barras (relativo ao líder), sua posição e quanto falta para o de cima. */
export function RankBoard({ def, entries, meId, showTier }: { def: BoardDef; entries: BoardEntry[]; meId: string; showTier?: boolean }) {
  const top = entries.slice(0, 3);
  const mine = myPlace(entries, meId);
  const meOutside = mine && mine.entry.rank > 3 ? mine.entry : null;
  const leader = entries[0]?.qty ?? 0;
  const plural = (n: number) => `${n} ${n === 1 ? def.unit : def.unit === "serviço" ? "serviços" : def.unit === "celular" ? "celulares" : "itens"}`;

  const row = (e: BoardEntry, i: number) => (
    <li key={e.user_id} className={cn("space-y-1 rounded-xl border px-3 py-2", e.user_id === meId ? "border-primary bg-primary/5" : "border-border/60 bg-muted/20")}>
      <div className="flex items-center gap-2">
        <span className="flex w-7 shrink-0 items-center justify-center" aria-label={`${e.rank}º lugar`}>
          {e.rank === 1 ? <Crown className="h-5 w-5 text-amber-500" aria-hidden="true" /> : e.rank <= 3 ? <Medal className={cn("h-5 w-5", MEDAL[e.rank - 1])} aria-hidden="true" /> : <span className="text-xs font-semibold text-muted-foreground">{e.rank}º</span>}
        </span>
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ring-1", avatarTone(e.name))} aria-hidden="true">{initials(e.name)}</span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{e.name}{e.user_id === meId && " (você)"}</span>
        {showTier && <span className="shrink-0 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-bold tabular-nums text-primary">{commissionPercentForCount(e.qty)}%</span>}
        <span className="shrink-0 font-display text-lg font-extrabold tabular-nums">{e.qty}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className={cn("h-full rounded-full", i === 0 && e.rank === 1 ? "bg-amber-500" : "bg-primary/60")} style={{ width: `${leader ? (e.qty / leader) * 100 : 0}%` }} />
      </div>
    </li>
  );

  return (
    <Card className="space-y-2 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-bold">{def.title}</h2>
          <p className="text-[11px] text-muted-foreground">{def.hint}</p>
        </div>
        {mine && <span className="shrink-0 rounded-full bg-primary px-2.5 py-1 text-xs font-bold text-primary-foreground">Você: {mine.entry.rank}º</span>}
      </div>
      {entries.length === 0 ? (
        <p className="rounded-lg bg-muted/40 p-3 text-center text-xs text-muted-foreground">Ninguém pontuou aqui neste mês ainda.</p>
      ) : (
        <ol className="space-y-1.5">
          {top.map(row)}
          {meOutside && <li aria-hidden="true" className="text-center text-xs text-muted-foreground">⋯</li>}
          {meOutside && row(meOutside, 99)}
        </ol>
      )}
      {mine?.behind != null && mine.behind > 0 && (
        <p className="rounded-lg bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300">
          Faltam <b>{plural(mine.behind)}</b> para passar quem está logo acima.
        </p>
      )}
      {mine && mine.behind === null && mine.entry.rank === 1 && <p className="rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">Você está na frente. Segura a liderança!</p>}
    </Card>
  );
}
