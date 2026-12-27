// Faixa fixa no rodapé do passo a passo da venda: valor final, quanto o vendedor ganha e quanto deixa de ganhar.
import { Coins, PiggyBank, TrendingDown } from "lucide-react";
import { useMyCommissionRule } from "@/hooks/features/commission/useCommission";
import { negotiationFigures } from "@/lib/negotiationFigures";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function NegotiationBar({ storeId, final, profit, discount, commissionPercent, tradeGain, hasTradeIn }: {
  storeId?: string | null; final: number; profit: number; discount: number; commissionPercent: number; tradeGain: number; hasTradeIn: boolean;
}) {
  const rule = useMyCommissionRule(storeId, "trade_in_saving").data ?? null;
  const f = negotiationFigures({ profit, discount, commissionPercent, tradeGain, tradeRule: rule });
  if (!(final > 0)) return null;
  return (
    <div role="status" aria-live="polite" aria-label="Resumo da negociação" className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Valor final</p>
          <p className="font-display text-lg font-extrabold tabular-nums leading-tight">{money(final)}</p>
        </div>
        <div className="text-right">
          <p className="flex items-center justify-end gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Coins className="h-3 w-3" aria-hidden="true" /> Você ganha</p>
          <p className="font-display text-lg font-extrabold tabular-nums leading-tight text-primary">{money(f.total)}</p>
        </div>
      </div>
      <dl className="mt-1.5 space-y-0.5 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted-foreground">1. Venda ({commissionPercent}% do lucro)</dt>
          <dd className="font-semibold tabular-nums">{money(f.saleCommission)}</dd>
        </div>
        {hasTradeIn && (
          <div className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400"><PiggyBank className="h-3 w-3" aria-hidden="true" />
              2. Negociação{rule?.mode === "percent" ? ` (${rule.value}%` : " ("}{tradeGain > 0 ? ` de ${money(tradeGain)} abaixo do teto)` : tradeGain === 0 ? " · sem ganho abaixo do teto)" : ")"}</dt>
            <dd className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">+{money(f.tradeCommission)}</dd>
          </div>
        )}
        {f.lostByDiscount > 0 && (
          <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400"><TrendingDown className="h-3 w-3" aria-hidden="true" />
            O desconto custa {money(f.lostByDiscount)} da comissão 1</div>
        )}
      </dl>
    </div>
  );
}
