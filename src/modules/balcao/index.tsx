// Balcão: atendimento único (cliente → avaliar aparelho → venda/troca) na mesma tela.
// Reaproveita o simulador de troca e o formulário/fechamento da Venda; as telas antigas seguem funcionando.
import { lazy, Suspense, useMemo, useReducer, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Calculator, ChevronRight, Lock, RotateCcw, ShoppingBag, Smartphone, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CustomerPicker } from "@/components/features/customers/CustomerPicker";
import { useAuth } from "@/contexts/AuthContext";
import { useCustomerManager } from "@/hooks/features/vendas/useCustomerManager";
import { useVendas } from "@/hooks/features/vendas/useVendas";
import { cn } from "@/lib/utils";
import { TrocaContext } from "../troca/hooks/context";
import { useTrocaStore } from "../troca/hooks/useTroca";
import { trocaAccess, trocaIsManager } from "../troca/lib/access";
import type { CustomerRow } from "../troca/api/db";
import { FeeCalculator } from "./components/FeeCalculator";
import { SaleStep } from "./components/SaleStep";
import { PurchaseStep } from "./components/PurchaseStep";
import { balcaoReducer, initialBalcao, STEP_LABEL, visibleSteps } from "./lib/flow";

const SimuladorPage = lazy(() => import("../troca/pages/SimuladorPage"));

const card = "glass rounded-2xl border border-border/50 bg-card/70";

function Fallback() {
  return (
    <div className="flex min-h-[200px] items-center justify-center" role="status" aria-label="Carregando">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent motion-reduce:animate-none" />
    </div>
  );
}

function Notice({ icon: Icon, title, text }: { icon: typeof Lock; title: string; text: string }) {
  return (
    <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 px-6 text-center">
      <Icon className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <h1 className="font-display text-lg font-bold">{title}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

function BalcaoInner({ storeId, storeLabel, isManager, userId }: { storeId: string; storeLabel: string; isManager: boolean; userId: string | null }) {
  const { user, activeStoreId } = useAuth();
  const vendas = useVendas();
  const [state, dispatch] = useReducer(balcaoReducer, initialBalcao);
  const [view, setView] = useState<"atendimento" | "taxas">("atendimento");
  const cm = useCustomerManager(vendas.customers, activeStoreId, user, vendas.setLoading, (c) => vendas.setCustomers((prev) => [...prev, c]), { withHistory: false });

  const customer = useMemo<CustomerRow | null>(() => {
    const c = vendas.customers.find((x) => x.id === state.customerId);
    return c ? { id: c.id, name: c.name, phone: c.phone ?? null, cpf: c.cpf ?? null, address: c.address ?? null, email: c.email ?? null } : null;
  }, [vendas.customers, state.customerId]);

  const steps = visibleSteps(state);
  const position = steps.indexOf(state.step) + 1;

  return (
    <TrocaContext.Provider value={{ storeId, storeLabel, isManager, userId }}>
      <div className="mx-auto flex max-w-xl flex-col gap-4 pb-20 pt-4 sm:pb-4">
        <div role="tablist" aria-label="Balcão" className="grid grid-cols-2 gap-1 rounded-xl border border-border/50 bg-card/70 p-1">
          {([["atendimento", "Atendimento", ShoppingBag], ["taxas", "Calculadora de taxas", Calculator]] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} aria-label={label} onClick={() => setView(id)}
              className={cn("flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
                view === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted/50")}>
              <Icon className="h-4 w-4" aria-hidden="true" /> {id === "taxas" ? <><span className="sm:hidden">Calculadora</span><span className="hidden sm:inline">{label}</span></> : label}
            </button>
          ))}
        </div>

        {view === "taxas" && <FeeCalculator storeId={storeId} canConfigure={isManager} />}

        {/* o atendimento só fica escondido (não desmonta) para não perder o que já foi preenchido */}
        <div className={cn("flex-col gap-4", view === "taxas" ? "hidden" : "flex")}>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" className="h-11 px-2" onClick={() => dispatch({ type: "back" })} disabled={state.step === "customer"} aria-label="Voltar um passo">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <ol className="flex flex-1 items-start" aria-label="Etapas do atendimento">
            {steps.map((s, i) => {
              const done = i < position - 1;
              const current = s === state.step;
              return (
                <li key={s} aria-current={current ? "step" : undefined} className="relative flex flex-1 flex-col items-center gap-1 text-[11px] font-medium">
                  {i > 0 && <span aria-hidden="true" className={cn("absolute right-1/2 top-3 -z-0 h-0.5 w-full", done || current ? "bg-primary/60" : "bg-border")} />}
                  <span className={cn("relative z-10 grid h-6 w-6 place-items-center rounded-full border text-xs font-bold",
                    current ? "border-primary bg-primary text-primary-foreground" : done ? "border-primary/60 bg-primary/15 text-primary" : "border-border bg-card text-muted-foreground")}>
                    {done ? "✓" : i + 1}
                  </span>
                  <span className={cn("text-center leading-tight", current ? "text-primary" : done ? "text-foreground" : "text-muted-foreground")}>{STEP_LABEL[s]}</span>
                </li>
              );
            })}
          </ol>
          {state.step !== "customer" && (
            <Button variant="ghost" size="sm" className="h-11 px-2" onClick={() => { cm.clearCustomer(); dispatch({ type: "reset" }); }} aria-label="Novo atendimento">
              <RotateCcw className="h-4 w-4" />
            </Button>
          )}
        </div>

        {state.step !== "customer" && (
          <p className="-mt-2 text-center text-sm text-muted-foreground">
            {customer ? <>Cliente: <strong className="text-foreground">{customer.name}</strong></> : "Cliente não identificado"} · {storeLabel}
          </p>
        )}

        {state.step === "customer" && (
          <section aria-labelledby="bal-customer" className="space-y-4">
            <div>
              <h2 id="bal-customer" className="font-display text-xl font-bold">Quem é o cliente?</h2>
              <p className="text-sm text-muted-foreground">Busque o cadastro ou cadastre agora. Dá para pular e identificar depois.</p>
            </div>
            <div className={cn(card, "space-y-3 p-4")}>
              <CustomerPicker large
                selected={cm.selectedCustomer} search={cm.customerSearch} onSearch={cm.setCustomerSearch} results={cm.customerResults}
                onSelect={cm.selectCustomer} onClear={cm.clearCustomer}
                showNew={cm.showNewCustomerForm} onToggleNew={() => cm.setShowNewCustomerForm((v) => !v)}
                newForm={cm.newCustomerForm} onNewFormChange={cm.setNewCustomerForm} onCreate={cm.handleCreateCustomer} creating={vendas.loading} />
            </div>
            <Button className="h-14 w-full text-base" onClick={() => dispatch({ type: "customer", customerId: cm.selectedCustomer?.id ?? null })}>
              {cm.selectedCustomer ? "Continuar" : "Pular e continuar"} <ChevronRight className="ml-1 h-5 w-5" />
            </Button>
          </section>
        )}

        {state.step === "intent" && (
          <section aria-labelledby="bal-intent" className="space-y-3">
            <h2 id="bal-intent" className="font-display text-xl font-bold">O que o cliente quer?</h2>
            <button type="button" onClick={() => dispatch({ type: "intent", intent: "avaliar" })}
              className={cn(card, "flex min-h-[88px] w-full items-center gap-4 p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary")}>
              <Smartphone className="h-8 w-8 shrink-0 text-primary" aria-hidden="true" />
              <span><span className="block font-semibold">Avaliar o aparelho dele</span><span className="text-sm text-muted-foreground">Simular o valor, mandar para o cliente, usar na troca ou comprar o aparelho</span></span>
            </button>
            <button type="button" onClick={() => dispatch({ type: "intent", intent: "vender" })}
              className={cn(card, "flex min-h-[88px] w-full items-center gap-4 p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary")}>
              <ShoppingBag className="h-8 w-8 shrink-0 text-primary" aria-hidden="true" />
              <span><span className="block font-semibold">Vender um aparelho</span><span className="text-sm text-muted-foreground">Escolher do estoque, sem aparelho na troca</span></span>
            </button>
            <Link to="/vendas?pdv=1" className={cn(card, "flex min-h-[56px] items-center gap-3 p-3 text-sm text-muted-foreground hover:text-foreground")}>
              <Zap className="h-4 w-4" aria-hidden="true" /> Acessórios e vendas rápidas: abrir o PDV (Vendas rápidas).
            </Link>
          </section>
        )}

        {state.step === "evaluate" && (
          <Suspense fallback={<Fallback />}>
            <SimuladorPage key={state.customerId ?? "sem-cliente"} embedded={{ customer, onUseInSale: (tradeIn) => dispatch({ type: "use_in_sale", tradeIn }), onBuyDevice: (tradeIn) => dispatch({ type: "buy_device", tradeIn }) }} />
          </Suspense>
        )}

        {state.step === "sale" && (
          <SaleStep vendas={vendas} customerId={state.customerId} tradeIn={state.tradeIn}
            onDone={() => { cm.clearCustomer(); dispatch({ type: "reset" }); }} />
        )}

        {state.step === "purchase" && state.tradeIn && (
          <PurchaseStep storeId={storeId} customer={customer} tradeIn={state.tradeIn} isManager={isManager} bankAccounts={vendas.bankAccounts}
            onDone={() => { cm.clearCustomer(); dispatch({ type: "reset" }); }} />
        )}
        </div>
      </div>
    </TrocaContext.Provider>
  );
}

export default function BalcaoModule() {
  const { userRole, userPermissions, user, activeStoreId } = useAuth();
  // Balcão: admin/gerente/dono, quem tem a permissão "Balcão" ou, como antes, a de "Vendas"
  const access = userRole !== null && userPermissions?.balcao === true ? "allowed" : trocaAccess(userRole, userPermissions);
  const { stores, storeId, loading } = useTrocaStore();

  if (access === "loading" || loading) return <Fallback />;
  if (access === "denied") return <Notice icon={Lock} title="Sem acesso ao Balcão" text="Peça ao administrador para liberar o Balcão no seu usuário, em Equipe." />;
  if (!activeStoreId || activeStoreId === "all" || !storeId) {
    return <Notice icon={ShoppingBag} title="Escolha uma loja" text="O Balcão atende uma loja por vez. Selecione a loja no topo da tela." />;
  }
  const store = stores.find((s) => s.id === storeId);
  return <BalcaoInner storeId={storeId} storeLabel={store?.label ?? "Loja"} isManager={trocaIsManager(userRole)} userId={user?.id ?? null} />;
}
