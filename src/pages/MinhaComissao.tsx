// Minha comissão: a vendedora vê quanto já ganhou no mês (celulares + acessórios), a faixa e quanto falta.
import { useQuery } from "@tanstack/react-query";
import { Coins, Smartphone, Tag, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { computeAccessoryCommissions, monthBoundsBrasilia, nextAccessoryTier, type AccessoryTx } from "@/lib/accessoryCommission";
import { commissionPercentForCount, nextTier, type CommissionMonthStatus } from "@/lib/commissionTiers";
import { summarizeMyMonth, type MyPhoneSale } from "@/lib/myCommission";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

export default function MinhaComissao() {
  const { user } = useAuth();
  const uid = user?.id ?? "";
  const b = monthBoundsBrasilia();

  const q = useQuery({
    queryKey: ["minha-comissao", uid, b.from],
    enabled: !!uid,
    queryFn: async () => {
      const [salesRes, txRes, statusRes] = await Promise.all([
        supabase.from("sales").select("id, created_at, sale_price, commission_percent, commission_value, seller_id, created_by, product_id")
          .or(`seller_id.eq.${uid},and(seller_id.is.null,created_by.eq.${uid})`)
          .gte("created_at", b.from).lt("created_at", b.to).order("created_at", { ascending: false }).limit(500),
        supabase.from("transactions").select("type, category, status, amount, created_by, metadata")
          .eq("type", "income").eq("category", "acessorio").gte("created_at", b.from).lt("created_at", b.to).limit(5000),
        (supabase.rpc("commission_month_status" as never) as unknown as Promise<{ data: CommissionMonthStatus | null }>),
      ]);
      if (salesRes.error) throw salesRes.error;
      if (txRes.error) throw txRes.error;
      const sales = (salesRes.data ?? []) as unknown as (MyPhoneSale & { product_id: string | null })[];
      const ids = [...new Set(sales.map((s) => s.product_id).filter((x): x is string => !!x))].slice(0, 100);
      const names = new Map<string, { name: string; cost: number | null }>();
      if (ids.length) {
        let rows: { id: string; name: string; cost_price?: number | null }[] = [];
        const full = await supabase.from("products").select("id, name, cost_price").in("id", ids);
        if (full.error) rows = (await supabase.from("products").select("id, name").in("id", ids)).data ?? [];
        else rows = full.data ?? [];
        for (const p of rows) names.set(p.id, { name: p.name, cost: p.cost_price ?? null });
      }
      const phoneSales = sales.map((s) => { const p = s.product_id ? names.get(s.product_id) : undefined; return { ...s, product_name: p?.name ?? null, cost_price: p?.cost ?? null }; });
      const acc = computeAccessoryCommissions((txRes.data ?? []) as unknown as AccessoryTx[]).find((r) => r.uid === uid) ?? null;
      return { phoneSales, acc, status: statusRes?.data ?? null };
    },
  });

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true"><div className="h-40 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" /><div className="h-40 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" /></div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar a sua comissão. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;

  const { phoneSales, acc, status } = q.data!;
  const s = summarizeMyMonth(uid, phoneSales, acc, 500);
  const phonesNow = status?.phone_count ?? s.phoneCount;
  const phoneNext = status?.commission_on_sales === false ? null : nextTier(phonesNow);
  const accNext = nextAccessoryTier(s.accessoryTotal);

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-1">
      <header>
        <h1 className="font-display text-lg font-bold">Minha comissão</h1>
        <p className="text-xs text-muted-foreground first-letter:uppercase">{b.label}</p>
      </header>

      <Card className="space-y-1 border-primary/30 bg-gradient-to-br from-primary/15 via-primary/5 to-transparent p-4">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Coins className="h-4 w-4 text-primary" aria-hidden="true" /> Você já ganhou neste mês</p>
        <p className="font-display text-4xl font-extrabold tabular-nums text-primary">{money(s.total)}</p>
        <p className="text-xs text-muted-foreground">Estimativa. A comissão de celular pode subir quando você passa de faixa. O pagamento é feito pelo dono.</p>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="space-y-2 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold"><Smartphone className="h-4 w-4 text-primary" aria-hidden="true" /> Celulares</p>
          <p className="font-display text-2xl font-bold tabular-nums">{money(s.phoneCommission)}</p>
          <p className="text-xs text-muted-foreground">{phonesNow} {phonesNow === 1 ? "celular vendido" : "celulares vendidos"} no mês · faixa {status?.commission_on_sales === false ? 0 : commissionPercentForCount(phonesNow)}% do lucro</p>
          {phoneNext && <p className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400"><TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> Faltam {phoneNext.missing} {phoneNext.missing === 1 ? "celular" : "celulares"} para a faixa de {phoneNext.percent}%</p>}
        </Card>
        <Card className="space-y-2 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold"><Tag className="h-4 w-4 text-primary" aria-hidden="true" /> Acessórios</p>
          <p className="font-display text-2xl font-bold tabular-nums">{money(s.accessoryCommission)}</p>
          <p className="text-xs text-muted-foreground">{money(s.accessoryTotal)} vendidos no mês · faixa {s.accessoryPercent}% do valor</p>
          <p className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> {accNext ? `Faltam ${money(accNext.missing)} para a faixa de ${accNext.percent}%` : "Faixa máxima"}
          </p>
        </Card>
      </div>

      <Card className="space-y-2 p-4">
        <h2 className="font-display text-sm font-bold">Celulares vendidos no mês</h2>
        {s.recent.length === 0 ? <p className="text-sm text-muted-foreground">Você ainda não vendeu celular neste mês.</p> : (
          <ul className="divide-y divide-border/50">
            {s.recent.map((r) => (
              <li key={r.id} className="flex min-h-[52px] items-center justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.label}</p>
                  <p className="text-xs text-muted-foreground">{day(r.date)} · vendido por {money(r.sale)}{r.profit != null && ` · lucro ${money(r.profit)}`} · {r.percent}%</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-bold tabular-nums">{money(r.commission)}</p>
                  <p className="text-[11px] text-muted-foreground">você ganhou</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
