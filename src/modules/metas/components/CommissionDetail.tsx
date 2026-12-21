import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Coins } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { computeAccessoryCommissions, monthBoundsBrasilia, type AccessoryCommissionRow } from "@/lib/accessoryCommission";
import { buildAccessoryLines, buildPhoneLines, type AccTxRow, type ProductInfo, type SaleRow } from "../lib/comissaoDetalhe";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }) : "");

/** Detalhe da comissão do mês de uma pessoa: cada celular vendido e cada venda de acessório. Fechado por padrão. */
export function CommissionDetail({ userId, storeId, showCost, month }: { userId: string; storeId: string; showCost: boolean; month?: string }) {
  const [open, setOpen] = useState(false);
  // month = "AAAA-MM-DD" (qualquer dia do mês); sem ele, o mês atual
  const b = monthBoundsBrasilia(month ? new Date(`${month.slice(0, 7)}-15T12:00:00-03:00`) : undefined);
  const q = useQuery({
    queryKey: ["metas", "comissao-detalhe", storeId, userId, b.from],
    enabled: open,
    queryFn: async () => {
      const [salesRes, txRes] = await Promise.all([
        supabase.from("sales").select("id, created_at, sale_price, commission_percent, commission_value, seller_id, created_by, product_id")
          .eq("store_id", storeId).or(`seller_id.eq.${userId},and(seller_id.is.null,created_by.eq.${userId})`)
          .gte("created_at", b.from).lt("created_at", b.to).order("created_at", { ascending: false }).limit(500),
        supabase.from("transactions").select("id, created_at, type, category, status, amount, created_by, description, metadata")
          .eq("store_id", storeId).eq("type", "income").eq("category", "acessorio").gte("created_at", b.from).lt("created_at", b.to).limit(5000),
      ]);
      if (salesRes.error) throw salesRes.error;
      if (txRes.error) throw txRes.error;
      const sales = (salesRes.data ?? []) as unknown as SaleRow[];
      const ids = [...new Set(sales.map((s) => s.product_id).filter((x): x is string => !!x))].slice(0, 200);
      const products = new Map<string, ProductInfo>();
      if (ids.length) {
        const { data } = await supabase.from("products").select("id, name, cost_price").in("id", ids);
        for (const p of data ?? []) products.set(p.id, { name: p.name, cost_price: p.cost_price });
      }
      const txs = (txRes.data ?? []) as unknown as AccTxRow[];
      const acc: AccessoryCommissionRow | null = computeAccessoryCommissions(txs).find((r) => r.uid === userId) ?? null;
      return { phones: buildPhoneLines(userId, sales, products), accessories: buildAccessoryLines(userId, txs), acc };
    },
  });
  const d = q.data;
  const phoneTotal = d ? d.phones.reduce((s, l) => s + l.commission, 0) : 0;
  const accCommission = d?.acc?.commission ?? 0;

  return (
    <div className="rounded-xl border border-border/60">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex min-h-[48px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <Coins className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm font-medium">Comissão do mês: cada venda</span>
        {d && <b className="text-sm tabular-nums">{money(phoneTotal + accCommission)}</b>}
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && (
        <div className="space-y-4 border-t border-border/60 p-3">
          {q.isLoading && <div className="space-y-2" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-8 animate-pulse rounded bg-muted motion-reduce:animate-none" />)}</div>}
          {q.error && <p role="alert" className="text-xs text-destructive">Não consegui carregar o detalhe. <button type="button" className="min-h-[44px] px-2 underline" onClick={() => q.refetch()}>Tentar de novo</button></p>}
          {d && (
            <>
              <section aria-label="Celulares vendidos">
                <h4 className="mb-1 flex items-center justify-between text-xs font-semibold uppercase text-muted-foreground"><span>Celulares ({d.phones.length})</span><span className="tabular-nums">{money(phoneTotal)}</span></h4>
                {d.phones.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum celular vendido no mês.</p> : (
                  <ul className="divide-y divide-border/50 text-sm">
                    {d.phones.map((l) => (
                      <li key={l.id} className="flex min-h-[48px] items-center justify-between gap-3 py-1.5">
                        <div className="min-w-0">
                          <p className="truncate">{l.label}</p>
                          <p className="text-xs text-muted-foreground">{day(l.date)} · vendido {money(l.price)}{showCost && l.cost != null && ` · custo ${money(l.cost)}`} · {l.percent}%</p>
                        </div>
                        <b className="shrink-0 tabular-nums">{money(l.commission)}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section aria-label="Acessórios vendidos">
                <h4 className="mb-1 flex items-center justify-between text-xs font-semibold uppercase text-muted-foreground"><span>Acessórios ({d.accessories.length})</span><span className="tabular-nums">{money(accCommission)}</span></h4>
                {d.acc && <p className="mb-1 text-xs text-muted-foreground">{money(d.acc.total)} vendidos no mês · faixa {d.acc.percent}% sobre o valor vendido</p>}
                {d.accessories.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum acessório vendido no mês.</p> : (
                  <ul className="divide-y divide-border/50 text-sm">
                    {d.accessories.map((l) => (
                      <li key={l.id} className="flex min-h-[44px] items-center justify-between gap-3 py-1.5">
                        <p className="min-w-0 truncate"><span className="mr-2 text-xs text-muted-foreground">{day(l.date)}</span>{l.label}</p>
                        <span className="shrink-0 tabular-nums">{money(l.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1 text-xs text-muted-foreground">A comissão de acessório é do mês todo (sobre o total), não de cada venda.</p>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
