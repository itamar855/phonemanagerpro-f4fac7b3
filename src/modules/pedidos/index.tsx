// Solicitação de Pedidos: a equipe registra a mercadoria que o cliente procurou e não tinha na loja.
// A lista (por produto) serve de base para a compra e para avisar o cliente quando chegar.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Lock, PackagePlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { createRequest, deleteRequest, listRequests, setStatus, type NewRequest } from "./api/pedidos";
import { RequestForm } from "./components/RequestForm";
import { RequestList } from "./components/RequestList";
import { countByStatus, pedidosAccess, pedidosIsManager, type OrderRequest, type OrderStatus } from "./lib/pedidos";

function Notice({ icon: Icon, title, text }: { icon: typeof Lock; title: string; text: string }) {
  return (
    <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 px-6 text-center">
      <Icon className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <h1 className="font-display text-lg font-bold">{title}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

export default function PedidosModule() {
  const { user, userRole, userPermissions, activeStoreId } = useAuth();
  const qc = useQueryClient();
  const [view, setView] = useState<"registrar" | "lista">("registrar");
  const access = pedidosAccess(userRole, userPermissions);
  const isManager = pedidosIsManager(userRole);
  const allStores = activeStoreId === "all";
  const key = ["order_requests", activeStoreId];

  const storesQ = useQuery({
    queryKey: ["order_requests_stores"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("id, name");
      if (error) throw new Error(error.message);
      return (data ?? []) as { id: string; name: string }[];
    },
    enabled: access === "allowed",
  });
  const rowsQ = useQuery({ queryKey: key, queryFn: () => listRequests(activeStoreId as string), enabled: access === "allowed" && !!activeStoreId });

  const rows = useMemo(() => rowsQ.data ?? [], [rowsQ.data]);
  const storeNames = useMemo(() => new Map((storesQ.data ?? []).map((s) => [s.id, s.name])), [storesQ.data]);
  const pending = countByStatus(rows).pending;
  // sugestões: produtos que ainda estão em aberto, para repetir o mesmo nome e juntar na hora de comprar
  const suggestions = useMemo(() => [...new Set(rows.filter((r) => r.status === "pending" || r.status === "ordered").map((r) => r.item.trim()))].slice(0, 50), [rows]);

  const create = useMutation({
    mutationFn: (input: NewRequest) => createRequest(input, user!.id),
    onSuccess: () => { toast.success("Pedido registrado"); qc.invalidateQueries({ queryKey: ["order_requests"] }); },
    onError: (e: Error) => toast.error(`Não foi possível registrar: ${e.message}`),
  });
  const change = useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: OrderStatus }) => setStatus(ids, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["order_requests"] }),
    onError: (e: Error) => toast.error(`Não foi possível atualizar: ${e.message}`),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteRequest(id),
    onSuccess: () => { toast.success("Pedido apagado"); qc.invalidateQueries({ queryKey: ["order_requests"] }); },
    onError: (e: Error) => toast.error(`Não foi possível apagar: ${e.message}`),
  });

  if (access === "loading") return <div className="flex min-h-[200px] items-center justify-center" role="status" aria-label="Carregando"><div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent motion-reduce:animate-none" /></div>;
  if (access === "denied") return <Notice icon={Lock} title="Sem acesso aos Pedidos" text="Peça ao administrador para liberar os Pedidos no seu usuário, em Equipe." />;
  if (!activeStoreId) return <Notice icon={ClipboardList} title="Escolha uma loja" text="Selecione a loja no topo da tela." />;

  const copyBuyList = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast.success("Lista copiada. É só colar no WhatsApp."); }
    catch { toast.error("Não consegui copiar. Selecione e copie manualmente."); }
  };
  const canDelete = (r: OrderRequest) => isManager || r.created_by === user?.id;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 pb-20 pt-4 sm:pb-4">
      <header>
        <h1 className="font-display text-xl font-bold">Pedidos de mercadoria</h1>
        <p className="text-sm text-muted-foreground">Registre o que o cliente procurou e não tinha. A lista vira a base da próxima compra.</p>
      </header>

      <div role="tablist" aria-label="Pedidos" className="grid grid-cols-2 gap-1 rounded-xl border border-border/50 bg-card/70 p-1">
        {([["registrar", "Registrar", PackagePlus], ["lista", "Lista", ClipboardList]] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
            className={cn("flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
              view === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted/50")}>
            <Icon className="h-4 w-4" aria-hidden="true" /> {label}
            {id === "lista" && pending > 0 && <span className={cn("rounded-full px-1.5 text-xs font-bold", view === id ? "bg-primary-foreground/20" : "bg-primary/15 text-primary")}>{pending}</span>}
          </button>
        ))}
      </div>

      {view === "registrar" && (
        <RequestForm key={activeStoreId} stores={storesQ.data ?? []} defaultStoreId={allStores ? null : activeStoreId} suggestions={suggestions}
          saving={create.isPending} onSubmit={async (input) => { await create.mutateAsync(input); }} />
      )}

      {view === "lista" && (
        rowsQ.isLoading ? (
          <div className="flex min-h-[160px] items-center justify-center" role="status" aria-label="Carregando"><div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent motion-reduce:animate-none" /></div>
        ) : rowsQ.isError ? (
          <div role="alert" className="glass rounded-2xl border border-destructive/40 bg-card/70 p-4 text-sm">
            Não consegui carregar os pedidos. <button type="button" className="font-semibold underline" onClick={() => rowsQ.refetch()}>Tentar de novo</button>
          </div>
        ) : (
          <RequestList rows={rows} storeNames={storeNames} showStore={allStores} canDelete={canDelete} busy={change.isPending || remove.isPending}
            onStatus={(ids, status) => change.mutate({ ids, status })}
            onDelete={(r) => { if (window.confirm(`Apagar o pedido de "${r.item}"? Não dá para desfazer.`)) remove.mutate(r.id); }}
            onCopyBuyList={copyBuyList} />
        )
      )}
    </div>
  );
}
