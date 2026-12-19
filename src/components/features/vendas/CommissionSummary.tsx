// "Sua comissão nesta venda": o que o vendedor ganha pela venda do aparelho + pelo valor que salvou (juros da maquininha).
import { Coins, PiggyBank, Smartphone, TrendingUp } from "lucide-react";
import { useCardRates, useCashFee, useMyCommissionRule } from "@/hooks/features/commission/useCommission";
import { commissionOn, saleSaving } from "@/lib/savingCommission";
import type { PhoneTierProjection } from "@/lib/commissionTiers";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function CommissionSummary({ storeId, base, final, cardPart, installments, saleCommission, salePercent, tier }: {
  storeId?: string | null; base: number; final: number; cardPart: number; installments: number;
  saleCommission: number; salePercent: number; tier?: PhoneTierProjection | null;
}) {
  const refFee = useCashFee(storeId).data ?? null;
  const rates = useCardRates(storeId).data ?? {};
  const rule = useMyCommissionRule(storeId, "cash_discount_saving").data ?? null;

  const saved = refFee && base > 0 ? saleSaving(base, final, cardPart, cardPart > 0 ? rates[installments] ?? 0 : 0) : 0;
  const savingCommission = rule ? commissionOn(rule, saved) : 0;
  const total = saleCommission + savingCommission;
  if (!(total > 0) && !rule && !(salePercent > 0)) return null;
  const pctSale = total > 0 ? Math.round((saleCommission / total) * 100) : 100;

  return (
    <section aria-label="Sua comissão nesta venda" aria-live="polite"
      className="space-y-3 rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/15 via-primary/5 to-transparent p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Coins className="h-4 w-4 text-primary" aria-hidden="true" /> Você ganha nesta venda</p>
          <p className="font-display text-3xl font-extrabold tabular-nums text-primary">{money(total)}</p>
        </div>
        <TrendingUp className="h-8 w-8 text-primary/40" aria-hidden="true" />
      </div>

      {total > 0 && (
        <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${pctSale}% pela venda, ${100 - pctSale}% pela economia`}>
          <div className="bg-primary transition-all" style={{ width: `${pctSale}%` }} />
          <div className="bg-emerald-500 transition-all" style={{ width: `${100 - pctSale}%` }} />
        </div>
      )}

      {tier && (
        <p className="rounded-lg bg-card/70 px-3 py-2 text-xs text-muted-foreground">
          {tier.crossing
            ? <span className="font-medium text-emerald-600 dark:text-emerald-400">Este é o seu celular nº {tier.count + 1} do mês: você sobe para a faixa de {tier.percentAfter}% e as vendas do mês também passam a valer.</span>
            : <>Celular nº {tier.count + 1} do mês · faixa de {tier.percentAfter}%.</>}
          {tier.next && !tier.crossing ? ` Faltam ${tier.next.missing} para ${tier.next.percent}%.` : tier.next ? ` Depois, faltam ${tier.next.missing} para ${tier.next.percent}%.` : " Faixa máxima."}
        </p>
      )}

      <ul className="space-y-2 text-sm">
        <li className="flex items-center justify-between gap-2 rounded-xl bg-card/70 px-3 py-2">
          <span className="flex items-center gap-2"><Smartphone className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Pela venda do aparelho<span className="block text-[11px] text-muted-foreground">{salePercent}% do lucro</span></span></span>
          <span className="font-bold tabular-nums">{money(saleCommission)}</span>
        </li>
        {rule && (
          <li className="flex items-center justify-between gap-2 rounded-xl bg-card/70 px-3 py-2">
            <span className="flex items-center gap-2"><PiggyBank className="h-4 w-4 text-emerald-500" aria-hidden="true" />
              <span>Pelo que você salvou<span className="block text-[11px] text-muted-foreground">{saved > 0 ? `${money(saved)} acima do valor sem juros` : "venda no limite: sem economia"}</span></span></span>
            <span className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{money(savingCommission)}</span>
          </li>
        )}
      </ul>
    </section>
  );
}
