// "Você ganha nesta venda" no PDV de acessório: o que a venda rende de comissão e quanto falta para a próxima faixa.
import { Coins, TrendingUp } from "lucide-react";
import { useAccessoryMonthTotal } from "@/hooks/features/commission/useAccessoryMonth";
import { accessorySaleGain } from "@/lib/accessoryCommission";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function AccessoryGainCard({ storeId, sellerId, sellerName, saleAmount }: {
  storeId?: string | null; sellerId?: string | null; sellerName?: string; saleAmount: number;
}) {
  const month = useAccessoryMonthTotal(storeId, sellerId);
  if (!sellerId || !(saleAmount > 0) || month.data == null) return null;
  const g = accessorySaleGain(month.data, saleAmount);

  return (
    <section aria-label="Comissão desta venda" aria-live="polite" className="space-y-2 rounded-xl border border-primary/30 bg-primary/10 p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Coins className="h-4 w-4 text-primary" aria-hidden="true" /> {sellerName ? `${sellerName.split(" ")[0]} ganha nesta venda` : "Comissão desta venda"}</p>
          <p className="font-display text-2xl font-extrabold tabular-nums text-primary">{money(g.gain)}</p>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <p>Faixa <span className="font-semibold text-foreground">{g.percentAfter}%</span></p>
          <p>Mês: {money(g.monthTotalAfter)}</p>
        </div>
      </div>
      {g.crossing && (
        <p className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" /> Esta venda sobe para a faixa de {g.percentAfter}%: as vendas do mês também passam a valer.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {g.next ? `Faltam ${money(g.next.missing)} em acessórios no mês para a faixa de ${g.next.percent}%.` : "Faixa máxima do mês."}
        {g.percentAfter === 0 && " Abaixo de R$ 5 mil no mês não paga comissão."}
      </p>
    </section>
  );
}
