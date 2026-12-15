import { Crown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Ranked } from "../lib/ranking";

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
const tone = (pct: number) => (pct >= 100 ? "text-emerald-600 dark:text-emerald-400" : pct >= 70 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400");

function Spot({ p, place, me }: { p: Ranked; place: 1 | 2 | 3; me: boolean }) {
  const first = place === 1;
  return (
    <div className={cn("flex flex-1 flex-col items-center gap-1 rounded-2xl border p-3 text-center", first ? "border-amber-500/60 bg-amber-500/10 sm:-mt-3 sm:pb-6" : "border-border/60 bg-muted/30", me && "ring-2 ring-primary")}>
      <span className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">{first && <Crown className="h-4 w-4 text-amber-500" aria-hidden="true" />}{place}º</span>
      <span className={cn("flex items-center justify-center rounded-full border-2 font-bold", first ? "h-14 w-14 border-amber-500 text-lg" : "h-11 w-11 border-border text-sm")} aria-hidden="true">{initials(p.name)}</span>
      <span className="line-clamp-2 text-sm font-semibold leading-tight">{p.name}{me && " (você)"}</span>
      <span className={cn("text-lg font-bold tabular-nums", tone(p.pct))}>{p.pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>
      <span className="text-xs text-muted-foreground">{p.detail}</span>
    </div>
  );
}

/** Pódio (1º ao centro) e lista do 4º em diante. */
export function Podium({ people, meId }: { people: Ranked[]; meId: string }) {
  const [a, b, c, ...rest] = people;
  const order: [Ranked | undefined, 1 | 2 | 3][] = [[b, 2], [a, 1], [c, 3]];
  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2">
        {order.map(([p, place]) => p ? <Spot key={place} p={p} place={place} me={p.user_id === meId} /> : <div key={place} className="flex-1" />)}
      </div>
      {rest.length > 0 && (
        <ol start={4} className="space-y-1">
          {rest.map((p, i) => (
            <li key={p.user_id} className={cn("flex min-h-[44px] items-center gap-3 rounded-lg border border-border/60 px-3 text-sm", p.user_id === meId && "border-primary bg-primary/5")}>
              <span className="w-6 text-xs font-semibold text-muted-foreground">{i + 4}º</span>
              <span className="min-w-0 flex-1 truncate">{p.name}{p.user_id === meId && " (você)"}</span>
              <span className="hidden text-xs text-muted-foreground sm:inline">{p.detail}</span>
              <span className={cn("font-bold tabular-nums", tone(p.pct))}>{p.pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
