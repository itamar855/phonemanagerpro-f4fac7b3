// Minha comissão: a vendedora vê quanto já ganhou no mês (celulares + acessórios), a faixa e quanto falta.
import { useQuery } from "@tanstack/react-query";
import { Coins, Smartphone, Tag, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { computeAccessoryCommissions, monthBoundsBrasilia, nextAccessoryTier, type AccessoryTx } from "@/lib/accessoryCommission";
import { PhoneSaleCard } from "@/modules/metas/components/PhoneSaleCard";
import { commissionPercentForCount, nextTier, type CommissionMonthStatus } from "@/lib/commissionTiers";
import { summarizeMyMonth, type MyPhoneSale } from "@/lib/myCommission";
import { describeEapRule, monthDateRange, summarizeEapEarnings, type EapEarningLine } from "@/lib/myEapEarnings";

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
      const range = monthDateRange(b.from);
      const [salesRes, txRes, statusRes, eapRes] = await Promise.all([
        supabase.from("sales").select("id, created_at, sale_price, commission_percent, commission_value, seller_id, created_by, product_id, customer_name")
          .or(`seller_id.eq.${uid},and(seller_id.is.null,created_by.eq.${uid})`)
          .gte("created_at", b.from).lt("created_at", b.to).order("created_at", { ascending: false }).limit(500),
        supabase.from("transactions").select("type, category, status, amount, created_by, metadata")
          .eq("type", "income").eq("category", "acessorio").gte("created_at", b.from).lt("created_at", b.to).limit(5000),
        (supabase.rpc("commission_month_status" as never) as unknown as Promise<{ data: CommissionMonthStatus | null }>),
        (supabase.rpc("my_eap_earnings" as never, { p_from: range.from, p_to: range.to } as never) as unknown as Promise<{ data: EapEarningLine[] | null; error: unknown }>),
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
      // se a função ainda não existe no banco (ou falhar), a página segue sem o bloco de ganhos de EAP
      const eapLines = eapRes?.error ? [] : (eapRes?.data ?? []);
      return { phoneSales, acc, status: statusRes?.data ?? null, eapLines };
    },
  });

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true"><div className="h-40 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" /><div className="h-40 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" /></div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar a sua comissão. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;

  const { phoneSales, acc, status, eapLines } = q.data!;
  const eap = summarizeEapEarnings(eapLines);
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
        <p className="font-display text-4xl font-extrabold tabular-nums text-primary">{money(s.total + eap.pendingTotal)}</p>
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

      {eap.groups.length > 0 && (
        <Card className="space-y-3 p-4">
          <div>
            <h2 className="font-display text-sm font-bold">Serviços e negociações</h2>
            <p className="text-xs text-muted-foreground">
              A receber: <span className="font-semibold tabular-nums text-foreground">{money(eap.pendingTotal)}</span>
              {eap.paidTotal > 0 && <> · já pago: <span className="tabular-nums">{money(eap.paidTotal)}</span></>}
            </p>
          </div>
          {eap.groups.map((g) => (
            <section key={g.event} className="space-y-1.5" aria-label={g.label}>
              <p className="flex items-baseline justify-between gap-2 text-sm font-semibold">
                <span>{g.label}</span>
                <span className="tabular-nums text-primary">{money(g.pending)}</span>
              </p>
              <ul className="space-y-1.5">
                {g.items.map((it) => (
                  <li key={`${it.event}-${it.source_id}`} className="rounded-lg border bg-muted/30 p-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-words font-medium">{it.ref || "Sem descrição"}</span>
                      <span className={`shrink-0 font-semibold tabular-nums ${it.paid ? "text-muted-foreground line-through" : "text-primary"}`}>{money(it.commission)}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-muted-foreground">
                      <span>{new Date(`${it.event_date}T12:00:00-03:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</span>
                      <span>{describeEapRule(it, money)}</span>
                      {it.paid && <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-600 dark:text-emerald-400">pago</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </Card>
      )}

      <Card className="space-y-2 p-4">
        <h2 className="font-display text-sm font-bold">Celulares vendidos no mês</h2>
        {s.recent.length === 0 ? <p className="text-sm text-muted-foreground">Você ainda não vendeu celular neste mês.</p> : (
          <ul className="space-y-2">
            {s.recent.map((r) => (
              <PhoneSaleCard key={r.id} label={r.label} date={r.date} customer={r.customer} price={r.sale} profit={r.profit} percent={r.percent} commission={r.commission} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
