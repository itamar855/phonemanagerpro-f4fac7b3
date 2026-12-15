// Card de negociação do vendedor: preço de tabela (com os juros de 12x), limite de desconto (valor sem juros),
// quanto ele salva e ganha de comissão em cada preço, e como ficam as parcelas do valor que fechar.
import { useState } from "react";
import { AlertTriangle, PiggyBank, Wallet } from "lucide-react";
import { useCardRates, useCashFee, useMyCommissionRule } from "@/hooks/features/commission/useCommission";
import { belowFloor, commissionOn, listPrice, netReceived, saleSaving } from "@/lib/savingCommission";
import { cn } from "@/lib/utils";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const short = (v: number) => "R$ " + Math.round(v).toLocaleString("pt-BR");
const MODES: (number | "vista")[] = ["vista", 3, 6, 10, 12];

/** Preços de exemplo, do de tabela até o limite, de 100 em 100 (no máximo 7). */
export function priceSteps(list: number, floor: number): number[] {
  if (!(list > floor)) return [floor];
  const step = Math.max(100, Math.ceil((list - floor) / 6 / 50) * 50);
  const out: number[] = [];
  for (let p = list; p > floor; p -= step) out.push(p);
  out.push(floor);
  return out;
}

export function NegotiationCard({ storeId, base, final, onPick }: {
  storeId?: string | null; base: number; final: number; onPick: (price: number) => void;
}) {
  const refFee = useCashFee(storeId).data ?? null;
  const rates = useCardRates(storeId).data ?? {};
  const rule = useMyCommissionRule(storeId, "cash_discount_saving").data ?? null;
  const [mode, setMode] = useState<number | "vista">("vista");
  if (!refFee || !(base > 0)) return null;

  const list = listPrice(base, refFee);
  const interest = list - base;
  const n = mode === "vista" ? 1 : mode;
  const fee = mode === "vista" ? 0 : rates[n] ?? 0;
  const shown = final > 0 ? final : list;
  const saved = saleSaving(base, shown, mode === "vista" ? 0 : shown, fee);
  const commission = commissionOn(rule, saved);
  const net = netReceived(shown, mode === "vista" ? 0 : shown, fee);
  const low = belowFloor(base, shown);

  return (
    <section aria-label="Negociação" className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3" aria-live="polite">
      <div className="grid grid-cols-2 gap-2 text-center">
        <div className="rounded-xl bg-card/70 p-2">
          <p className="text-[11px] text-muted-foreground">Tabela com juros (12x)</p>
          <p className="font-display text-lg font-extrabold tabular-nums">{money(list)}</p>
          <p className="text-[11px] text-muted-foreground">12x de {money(list / 12)}</p>
        </div>
        <div className="rounded-xl bg-card/70 p-2">
          <p className="text-[11px] text-muted-foreground">Limite (sem juros)</p>
          <p className="font-display text-lg font-extrabold tabular-nums text-amber-600 dark:text-amber-400">{money(base)}</p>
          <p className="text-[11px] text-muted-foreground">juros de {money(interest)}</p>
        </div>
      </div>

      <div>
        <p className="mb-1 text-xs font-semibold">Quanto você ganha em cada preço (à vista)</p>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          {priceSteps(list, base).map((p) => {
            const s = saleSaving(base, p);
            const c = commissionOn(rule, s);
            const active = Math.abs(p - shown) < 0.01;
            return (
              <button key={p} type="button" onClick={() => onPick(p)} aria-pressed={active}
                className={cn("rounded-xl border px-1.5 py-1.5 text-center leading-tight transition-colors",
                  active ? "border-emerald-500 bg-emerald-500/15" : "border-border/60 bg-card/70 hover:bg-muted/50")}>
                <span className="block text-sm font-bold tabular-nums">{short(p)}</span>
                <span className="block whitespace-nowrap text-[10px] text-muted-foreground">salva {short(s)}</span>
                {rule && <span className="block whitespace-nowrap text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">ganha {short(c)}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl bg-card/70 p-3">
        <div className="mb-2 flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Forma de pagamento da simulação">
          {MODES.map((m) => (
            <button key={String(m)} type="button" role="radio" aria-checked={m === mode} onClick={() => setMode(m)}
              className={cn("min-h-[36px] rounded-full border px-3 text-xs font-semibold", m === mode ? "border-primary bg-primary text-primary-foreground" : "border-border/60 text-muted-foreground")}>
              {m === "vista" ? "À vista" : `${m}x`}
            </button>
          ))}
        </div>
        <p className="font-display text-2xl font-extrabold tabular-nums">{money(shown)}
          {mode !== "vista" && <span className="ml-2 text-base font-semibold text-muted-foreground">{n}x de {money(shown / n)}</span>}
        </p>
        <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
          {mode !== "vista" && <><dt className="text-muted-foreground">Taxa da maquininha ({fee.toLocaleString("pt-BR")}%)</dt><dd className="text-right tabular-nums">−{money(shown - net)}</dd></>}
          <dt className="text-muted-foreground">A loja recebe</dt><dd className="text-right font-semibold tabular-nums">{money(net)}</dd>
          <dt className="flex items-center gap-1 text-muted-foreground"><PiggyBank className="h-3.5 w-3.5" aria-hidden="true" /> Você salva</dt><dd className="text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{money(saved)}</dd>
          {rule && <><dt className="flex items-center gap-1 text-muted-foreground"><Wallet className="h-3.5 w-3.5" aria-hidden="true" /> Sua comissão</dt><dd className="text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{money(commission)}</dd></>}
        </dl>
      </div>

      {low && (
        <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 p-2 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Abaixo do limite de {money(base)} (valor sem juros). Precisa da aprovação do dono ou gerente.
        </p>
      )}
    </section>
  );
}
