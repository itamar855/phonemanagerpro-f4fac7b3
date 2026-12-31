// Agente → "Comissão por pessoa": quanto cada pessoa tem a receber, o que falta lançar, o que já foi pago
// e o vale em aberto. SÓ LEITURA e SÓ para o dono do Agente (a trava de verdade está no banco).
import { useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, HandCoins, Loader2, ShieldCheck, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useIsAgentOwner } from "@/hooks/features/agent/useIsAgentOwner";
import { useAgentCommission } from "@/hooks/features/agent/useAgentCommission";
import { AgentTabs } from "@/components/features/agent/AgentTabs";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { currentMonthBrasilia, hasActivity, netAfterAdvance, totalsOf, type PersonPanel } from "@/lib/agentCommission";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Line({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <span className="text-muted-foreground [overflow-wrap:anywhere]">{label}{hint && <span className="ml-1 text-xs">({hint})</span>}</span>
      <span className="shrink-0 font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function PersonCard({ p }: { p: PersonPanel }) {
  const { discount, net } = netAfterAdvance(p);
  return (
    <Card className="p-4">
      <h3 className="text-base font-bold [overflow-wrap:anywhere]">{p.name}</h3>
      <div className="mt-2 rounded-xl bg-primary/10 px-3 py-2.5">
        <p className="text-xs font-medium text-muted-foreground">A pagar agora</p>
        <p className="text-2xl font-extrabold tabular-nums">{money(p.toPay)}</p>
      </div>
      <div className="mt-2 divide-y divide-border/60">
        <Line label="Vendas" value={money(p.sales)} hint={p.salesCount ? plural(p.salesCount, "venda", "vendas") : undefined} />
        <Line label="Ordens de serviço" value={money(p.os)} hint={p.osCount ? plural(p.osCount, "OS", "OS") : undefined} />
        <Line label="Metas e acessórios" value={money(p.extra)} hint={p.extraCount ? plural(p.extraCount, "item", "itens") : undefined} />
        <Line label="Já pago neste mês" value={money(p.paid)} />
      </div>
      {p.blocked > 0 && (
        <div role="note" className="mt-3 flex gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
          <p className="[overflow-wrap:anywhere]">
            <b>Falta lançar:</b> {plural(p.blockedCount, "OS entregue", "OS entregues")} sem recebimento confirmado no Caixa, comissão de{" "}
            <b>{money(p.blocked)}</b>. Só entra no "a pagar" depois que o recebimento for lançado.
          </p>
        </div>
      )}
      {p.advanceBalance > 0 && (
        <div className="mt-3 rounded-xl border border-border bg-muted/40 p-3 text-sm">
          <p className="flex items-center gap-1.5 font-semibold"><HandCoins className="h-4 w-4" aria-hidden /> Vale em aberto: {money(p.advanceBalance)}</p>
          {p.toPay > 0 ? (
            <p className="mt-1 text-muted-foreground">Se descontar agora: <b>{money(discount)}</b> de vale e <b>{money(net)}</b> líquido para pagar.</p>
          ) : (
            <p className="mt-1 text-muted-foreground">Sem comissão a pagar agora; o vale fica para o próximo pagamento.</p>
          )}
        </div>
      )}
    </Card>
  );
}

export default function AgenteComissoes() {
  const { user, activeStoreId } = useAuth();
  const { isAgentOwner, loading } = useIsAgentOwner();
  const [month, setMonth] = useState(currentMonthBrasilia());
  const [storeId, setStoreId] = useState<string | null>(null);

  const stores = useQuery({
    queryKey: ["agent-stores"],
    enabled: !!user?.id && isAgentOwner,
    queryFn: async () => ((await supabase.from("stores").select("id, name").order("name")).data ?? []) as { id: string; name: string }[],
  });
  const list = stores.data ?? [];
  const effectiveStore = storeId ?? (activeStoreId && activeStoreId !== "all" ? activeStoreId : list[0]?.id ?? null);

  const panel = useAgentCommission(effectiveStore, month, isAgentOwner);
  const people = useMemo(() => (panel.data ?? []).filter(hasActivity), [panel.data]);
  const totals = useMemo(() => totalsOf(people), [people]);

  if (loading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" aria-label="Carregando" /></div>;
  if (!isAgentOwner) return <Navigate to="/" replace />;

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <AgentTabs />
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><ShieldCheck className="h-6 w-6" aria-hidden /> Agente: comissão por pessoa</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Só leitura. Mostra o que o sistema aceitaria pagar agora, com a mesma conta da liquidação. Só você vê esta tela.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="ag-loja">Loja</Label>
          <select id="ag-loja" value={effectiveStore ?? ""} onChange={(e) => setStoreId(e.target.value)}
            className="mt-1 h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
            {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="ag-mes">Mês</Label>
          <Input id="ag-mes" type="month" value={month} max={currentMonthBrasilia()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="mt-1 h-11" />
        </div>
      </div>

      {panel.isLoading && <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin" aria-label="Carregando" /></div>}
      {panel.isError && <Card className="p-4 text-sm text-destructive">Não consegui carregar: {(panel.error as Error).message.replace(/^[A-Z_]+:\s*/, "")}</Card>}

      {panel.data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card className="p-3"><p className="text-xs text-muted-foreground">A pagar agora</p><p className="text-lg font-extrabold tabular-nums">{money(totals.toPay)}</p></Card>
            <Card className="p-3"><p className="text-xs text-muted-foreground">Falta lançar no Caixa</p><p className="text-lg font-extrabold tabular-nums">{money(totals.blocked)}</p></Card>
            <Card className="p-3"><p className="text-xs text-muted-foreground">Já pago no mês</p><p className="text-lg font-extrabold tabular-nums">{money(totals.paid)}</p></Card>
            <Card className="p-3"><p className="text-xs text-muted-foreground">Vales em aberto</p><p className="text-lg font-extrabold tabular-nums">{money(totals.advance)}</p></Card>
          </div>
          {people.length === 0 ? (
            <Card className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Wallet className="h-5 w-5" aria-hidden /> Ninguém com comissão, pagamento ou vale neste mês e nesta loja.</Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">{people.map((p) => <PersonCard key={p.userId} p={p} />)}</div>
          )}
        </>
      )}
    </div>
  );
}
