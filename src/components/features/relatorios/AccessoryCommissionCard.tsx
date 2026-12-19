import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Tag } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { computeAccessoryCommissions, type AccessoryTx } from "@/lib/accessoryCommission";
const formatCurrency = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);

// Mês atual no fuso de Brasília (a faixa é mensal)
function monthBoundsBrasilia(now = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m] = ymd.split("-").map(Number);
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    from: `${y}-${pad(m)}-01T00:00:00-03:00`,
    to: `${next.y}-${pad(next.m)}-01T00:00:00-03:00`,
    label: new Date(`${y}-${pad(m)}-15T12:00:00-03:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }),
  };
}

interface Props { storeId: string; /** sem o mapa, o cartão busca os nomes sozinho (uso na tela de Performance) */ profileMap?: Map<string, string>; userId?: string | null }

/** Faixa de comissão de acessórios no mês: quanto cada vendedor(a) vendeu, a faixa e a comissão estimada. Só mostra, não paga. */
export const AccessoryCommissionCard: React.FC<Props> = ({ storeId, profileMap, userId }) => {
  const b = monthBoundsBrasilia();
  const q = useQuery({
    queryKey: ["comissao-acessorios", storeId, b.from],
    queryFn: async () => {
      let query = supabase.from("transactions")
        .select("type, category, status, amount, created_by, metadata, store_id")
        .eq("type", "income").eq("category", "acessorio")
        .gte("created_at", b.from).lt("created_at", b.to)
        .limit(5000);
      if (storeId && storeId !== "all") query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as unknown as AccessoryTx[];
    },
  });

  const rows = computeAccessoryCommissions(q.data ?? []);
  const uids = rows.map((r) => r.uid);
  const namesQ = useQuery({
    queryKey: ["comissao-acessorios-nomes", uids.join(",")],
    enabled: !profileMap && uids.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("user_id, display_name").in("user_id", uids);
      return new Map((data ?? []).map((p: { user_id: string; display_name: string | null }) => [p.user_id, p.display_name ?? ""] as [string, string]));
    },
  });
  const names = profileMap ?? namesQ.data;

  return (
    <Card className="border-border/50">
      <CardHeader className="pb-2">
        <CardTitle className="font-display text-sm flex items-center gap-2">
          <Tag className="h-4 w-4 text-primary" aria-hidden="true" /> Acessórios: faixa do mês <span className="text-xs font-normal first-letter:uppercase text-muted-foreground">({b.label})</span>
        </CardTitle>
        <p className="text-xs text-muted-foreground">Abaixo de R$ 5 mil: 0% · a partir de R$ 5 mil: 2% · R$ 10 mil: 3% · R$ 20 mil: 4%. A faixa vale para todas as vendas do mês, sobre o valor vendido. A equipe toda vê o andamento de todo mundo. Estimativa: o pagamento ainda é feito por fora.</p>
      </CardHeader>
      <CardContent>
        {q.isLoading ? (
          <div className="h-16 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-busy="true" />
        ) : q.error ? (
          <p role="alert" className="text-xs text-destructive">Não consegui carregar as vendas de acessório. <button type="button" className="underline" onClick={() => q.refetch()}>Tentar de novo</button></p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhuma venda de acessório neste mês.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.uid} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm ${r.uid === userId ? "border-primary/50 bg-primary/5" : "border-border/50"}`}>
                <div className="min-w-0">
                  <p className="truncate font-semibold">{names?.get(r.uid) || "Colaborador"}{r.uid === userId && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">você</span>}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatCurrency(r.total)} em {r.sales} {r.sales === 1 ? "venda" : "vendas"}
                    {r.next ? ` · faltam ${formatCurrency(r.next.missing)} para ${r.next.percent}%` : " · faixa máxima"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display font-bold tabular-nums">{formatCurrency(r.commission)}</p>
                  <p className="text-xs text-muted-foreground">faixa {r.percent}%</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
};
