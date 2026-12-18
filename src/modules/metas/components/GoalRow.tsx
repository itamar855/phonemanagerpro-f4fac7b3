import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, CalendarRange, CheckCircle2, ChevronDown, Flag, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { fetchBreakdown, type Entry, type GoalType } from "../api/metas";
import { fmtValue, useMetas } from "../hooks";
import { sourceBase } from "../lib/auto";
import type { Pace, Targets } from "../lib/period";

interface Props {
  type: GoalType;
  userId: string;
  monthly: number;
  done: number;
  todayV: number;
  week: number;
  d: Targets;
  pace: Pace;
  entries: Entry[]; // lançamentos conferidos deste colaborador neste tipo
  monthFrom: string;
  today: string;
}

function Tile({ icon: Icon, label, value, sub, tone }: { icon: typeof Flag; label: string; value: string; sub?: string; tone?: "ok" | "warn" | "bad" }) {
  return (
    <div className={cn("rounded-lg border p-2.5", tone === "ok" && "border-emerald-600/40 bg-emerald-500/10", tone === "warn" && "border-amber-600/40 bg-amber-500/10", tone === "bad" && "border-red-600/40 bg-red-500/10", !tone && "border-border/60 bg-muted/30")}>
      <div className="flex items-center gap-1 text-xs text-muted-foreground"><Icon className="h-3.5 w-3.5" aria-hidden="true" />{label}</div>
      <div className="mt-0.5 text-sm font-bold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

const dayLabel = (s: string) => s.split("-").reverse().slice(0, 2).join("/");

export function GoalRow({ type: t, userId, monthly, done, todayV, week, d, pace, entries, monthFrom, today }: Props) {
  const { storeId } = useMetas();
  const [open, setOpen] = useState(false);
  const base = sourceBase(t.source);
  const hit = monthly > 0 && done >= monthly;
  const missingPct = Math.max(0, 100 - pace.pct);

  const detail = useQuery({
    queryKey: ["metas", "detalhe", storeId, userId, base, monthFrom, today],
    queryFn: () => fetchBreakdown(storeId, userId, base!, monthFrom, today),
    enabled: open && base !== null,
  });

  const projTone = monthly <= 0 ? undefined : pace.onTrack ? "ok" : pace.projection >= monthly * 0.8 ? "warn" : "bad";

  return (
    <div className="rounded-xl border border-border/60">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex min-h-[48px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-3">
            <span className="min-w-0 flex-1 text-sm font-medium leading-snug">{t.name}</span>
            <span className="shrink-0 whitespace-nowrap text-right text-sm leading-snug tabular-nums">
              <b>{fmtValue(done, t.unit)}</b> <span className="text-muted-foreground">/ {monthly ? fmtValue(monthly, t.unit) : "sem meta"}</span>
            </span>
          </div>
          <div role="progressbar" aria-label={`${t.name}: ${pace.pct.toFixed(0)}% da meta`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(pace.pct))} className="relative h-2 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full transition-all motion-reduce:transition-none", hit ? "bg-emerald-500" : pace.pct >= 60 ? "bg-primary" : "bg-amber-500")} style={{ width: `${Math.min(100, pace.pct)}%` }} />
          </div>
          {monthly > 0 && (
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold tabular-nums">{pace.pct.toFixed(0)}% feito</span>
              {hit
                ? <span className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" />Meta batida!</span>
                : <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-400">faltam {missingPct.toFixed(0)}% · {fmtValue(pace.remaining, t.unit)}</span>}
            </div>
          )}
        </div>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>

      {open && (
        <div className="space-y-3 border-t border-border/60 p-3">
          {monthly > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Tile icon={CalendarDays} label="Hoje" value={fmtValue(todayV, t.unit)} sub={`meta do dia ${fmtValue(d.daily, t.unit)}`} tone={todayV >= d.daily ? "ok" : undefined} />
              <Tile icon={CalendarRange} label="Semana" value={fmtValue(week, t.unit)} sub={`meta ${fmtValue(d.weekly, t.unit)}`} tone={week >= d.weekly ? "ok" : undefined} />
              <Tile icon={Flag} label="Falta pra meta" value={fmtValue(pace.remaining, t.unit)} sub={`${missingPct.toFixed(0)}% · ${fmtValue(pace.perDayNeeded, t.unit)}/dia útil · ${pace.workdaysLeft} dias`} />
              <Tile icon={pace.onTrack ? TrendingUp : TrendingDown} label="Projeção do mês" value={fmtValue(pace.projection, t.unit)} sub={pace.onTrack ? "no ritmo de bater" : "abaixo da meta"} tone={projTone} />
            </div>
          )}

          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">O que compõe esta meta (mês até hoje)</h4>
            {base === null && (
              entries.length === 0
                ? <p className="text-xs text-muted-foreground">Lançamento manual: nenhum dia conferido ainda.</p>
                : <ul className="divide-y divide-border/50 text-sm">
                    {[...entries].sort((a, b) => b.entry_date.localeCompare(a.entry_date)).map((e) => (
                      <li key={e.entry_date} className="flex min-h-[40px] items-center justify-between py-1.5">
                        <span>{dayLabel(e.entry_date)}{e.note && <span className="ml-2 text-xs text-muted-foreground">{e.note}</span>}</span>
                        <b className="tabular-nums">{fmtValue(Number(e.value), t.unit)}</b>
                      </li>
                    ))}
                  </ul>
            )}
            {base !== null && detail.isLoading && <div className="space-y-2" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-8 animate-pulse rounded bg-muted motion-reduce:animate-none" />)}</div>}
            {base !== null && detail.error && <p role="alert" className="text-xs text-destructive">Não consegui carregar o detalhe. <button type="button" className="min-h-[44px] px-2 underline" onClick={() => detail.refetch()}>Tentar de novo</button></p>}
            {base !== null && detail.data && (
              detail.data.length === 0
                ? <p className="text-xs text-muted-foreground">Nada apurado no mês ainda.</p>
                : <>
                    <ul className="divide-y divide-border/50 text-sm">
                      {detail.data.map((r, i) => (
                        <li key={i} className="flex min-h-[40px] items-center justify-between gap-2 py-1.5">
                          <span className="min-w-0 truncate"><span className="mr-2 text-xs text-muted-foreground">{dayLabel(r.entry_date)}</span>{r.qty > 1 && `${r.qty}× `}{r.label}</span>
                          <b className="shrink-0 tabular-nums">{fmtValue(r.amount, "money")}</b>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-xs text-muted-foreground">Apurado pelo sistema nas vendas e OS. O painel conta o que o adm conferiu no fechamento do dia.</p>
                  </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
