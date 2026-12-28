/* eslint-disable @typescript-eslint/no-explicit-any */
// Vendas em análise: celular vendido abaixo do valor sem juros espera aprovação do dono/admin/gerente.
// Gerência vê os pedidos abertos (aprova ou recusa); a vendedora vê os dela (e pode cancelar).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, Pencil, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fetchCardRates, fetchCashFee } from "@/hooks/features/commission/useCommission";
import { approveSaleRequest, closeSaleApproval, type ApprovalRequest } from "@/lib/services/saleApproval";
import { computeSaleTotals, tradeInAboveCeiling, type PhoneSaleForm } from "@/lib/services/phoneSaleCheckout";
import { ReviewApprovalDialog } from "./ReviewApprovalDialog";
import { createPendingCashEntry } from "@/lib/services/salesService";
import { triggerWebhook } from "@/utils/webhookSender";
import { logAction } from "@/utils/auditLogger";
import { cn } from "@/lib/utils";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "Em análise", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  approved: { label: "Aprovada", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  rejected: { label: "Recusada", cls: "bg-red-500/15 text-red-700 dark:text-red-300" },
  cancelled: { label: "Cancelada", cls: "bg-muted text-muted-foreground" },
};

export function SaleApprovalsPanel({ onChanged }: { onChanged: () => void }) {
  const { user, userRole } = useAuth();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [review, setReview] = useState<{ req: ApprovalRequest; product: any; name: string } | null>(null);
  const isManager = userRole === "admin" || userRole === "dono" || userRole === "gerente";
  const since = new Date(Date.now() - 30 * 86400000).toISOString();

  const q = useQuery({
    queryKey: ["sale-approvals", user?.id],
    enabled: !!user?.id,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("sale_approval_requests").select("*").gte("created_at", since).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      const reqs = (data ?? []) as ApprovalRequest[];
      const productIds = [...new Set(reqs.map((r) => r.product_id))];
      const userIds = [...new Set(reqs.map((r) => r.requested_by))];
      const [prods, profs] = await Promise.all([
        productIds.length ? supabase.from("products").select("id, name, cost_price").in("id", productIds) : Promise.resolve({ data: [] as any[] }),
        userIds.length ? supabase.from("profiles").select("user_id, display_name").in("user_id", userIds) : Promise.resolve({ data: [] as any[] }),
      ]);
      const products = new Map<string, { name: string; cost: number | null }>((prods.data ?? []).map((p: any) => [p.id, { name: p.name, cost: p.cost_price == null ? null : Number(p.cost_price) }]));
      const names = new Map<string, string>((profs.data ?? []).map((p: any) => [p.user_id, p.display_name ?? "Vendedora"]));
      return { reqs, products, names };
    },
  });

  const refresh = () => { qc.invalidateQueries({ queryKey: ["sale-approvals"] }); onChanged(); };

  /** abre a revisão (editar preço, troca e pagamentos) antes de aprovar */
  const openReview = async (req: ApprovalRequest, name: string) => {
    if (busy) return;
    const { data: product } = await supabase.from("products").select("*").eq("id", req.product_id).maybeSingle();
    if (!product) { toast.error("Aparelho não encontrado."); return; }
    setReview({ req, product, name });
  };

  const approve = async (req: ApprovalRequest, productName: string, revised?: PhoneSaleForm) => {
    if (!user || busy) return;
    const finalPrice = revised && review ? computeSaleTotals(revised, review.product).salePriceAfterDiscount : req.offered_price;
    if (!revised && !window.confirm(`Aprovar a venda de ${productName} por ${money(req.offered_price)} (limite ${money(req.floor_price)})? A venda será criada agora no nome da vendedora.`)) return;
    setBusy(req.id);
    try {
      const { data: product } = await supabase.from("products").select("*").eq("id", req.product_id).maybeSingle();
      if (!product) { toast.error("Aparelho não encontrado."); return; }
      const { data: banks } = await supabase.from("store_bank_accounts").select("*").eq("store_id", req.store_id);
      const [fee, rates] = await Promise.all([fetchCashFee(req.store_id), fetchCardRates(req.store_id)]);
      const res = await approveSaleRequest(req, {
        approverId: user.id, product: product as any, bankAccounts: banks ?? [], db: supabase, form: revised,
        pricing: fee ? { refFeePercent: fee, cardRates: rates } : null,
        deps: {
          createCashEntry: (storeId, userId, amount, description, method, retroDate, saleId) => createPendingCashEntry(storeId, userId, amount, description, method, retroDate, saleId),
          afterSale: (sale, storeId) => { triggerWebhook("sale_completed", storeId, sale); logAction("CREATE_SALE", "sales", sale.id, null, { ...sale, aprovacao: req.id, ...(revised ? { revisado_por_quem_aprovou: { valor_pedido: req.offered_price, valor_final: finalPrice } } : {}) }, storeId); },
        },
      });
      if (!res.ok) { toast.error(res.message); return; }
      toast.success("Venda aprovada e registrada. Confirme o recebimento no caixa.");
      setReview(null);
      refresh();
    } catch (e: any) {
      toast.error("Erro ao aprovar: " + (e?.message ?? e));
    } finally { setBusy(null); }
  };

  const close = async (req: ApprovalRequest, reject: boolean) => {
    if (busy) return;
    let reason: string | undefined;
    if (reject) {
      const r = window.prompt("Motivo da recusa (a vendedora vai ver):");
      if (r === null) return;
      reason = r;
    } else if (!window.confirm("Cancelar este pedido? O aparelho volta para o estoque.")) return;
    setBusy(req.id);
    try {
      const res = await closeSaleApproval(supabase, req.id, reject, reason);
      if (!res.ok) { toast.error(res.message); return; }
      toast.success(reject ? "Pedido recusado. O aparelho voltou para o estoque." : "Pedido cancelado. O aparelho voltou para o estoque.");
      refresh();
    } finally { setBusy(null); }
  };

  if (q.isLoading || !q.data) return null;
  const { reqs, products, names } = q.data;
  const pending = reqs.filter((r) => r.status === "pending");
  const mineDecided = reqs.filter((r) => r.status !== "pending" && r.requested_by === user?.id).slice(0, 5);
  if (!pending.length && !mineDecided.length) return null;

  const item = (r: ApprovalRequest) => {
    const p = products.get(r.product_id);
    const name = p?.name ?? "Aparelho";
    const below = Math.max(0, r.floor_price - r.offered_price);
    const above = tradeInAboveCeiling(((r.payload?.form as any)?.trade_in_devices ?? []) as any[]) as { value?: string | number; offer_max?: number | string } | undefined;
    const profit = p?.cost != null ? r.offered_price - p.cost : null;
    const mine = r.requested_by === user?.id;
    const st = STATUS[r.status];
    return (
      <li key={r.id} className="space-y-2 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{name}</p>
            <p className="text-xs text-muted-foreground">{names.get(r.requested_by) ?? "Vendedora"} · {when(r.created_at)}{r.payload.customer?.name || r.payload.customerSearch ? ` · ${r.payload.customer?.name || r.payload.customerSearch}` : ""}</p>
          </div>
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", st.cls)}>{st.label}</span>
        </div>
        <p className="text-sm tabular-nums">
          Vendido por <b>{money(r.offered_price)}</b> · limite {money(r.floor_price)} {below > 0 && <span className="font-semibold text-red-600 dark:text-red-400">· {money(below)} abaixo</span>}
          {isManager && profit != null && <> · lucro {money(profit)}</>}
        </p>
        {above && <p className="text-xs font-semibold text-red-600 dark:text-red-400">Troca acima do teto: combinado {money(parseFloat(String(above.value)) || 0)} · teto da avaliação {money(Number(above.offer_max))}</p>}
        {r.status !== "pending" && r.reason && <p className="text-xs text-muted-foreground">Motivo: {r.reason}</p>}
        {r.status === "pending" && (
          <div className="flex flex-wrap gap-2">
            {isManager && <Button className="h-11" disabled={busy === r.id} onClick={() => approve(r, name)}><CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />Aprovar</Button>}
            {isManager && <Button className="h-11" variant="outline" disabled={busy === r.id} onClick={() => openReview(r, name)}><Pencil className="mr-2 h-4 w-4" aria-hidden="true" />Editar e aprovar</Button>}
            {isManager && <Button className="h-11" variant="outline" disabled={busy === r.id} onClick={() => close(r, true)}><XCircle className="mr-2 h-4 w-4" aria-hidden="true" />Recusar</Button>}
            {!isManager && mine && <Button className="h-11" variant="outline" disabled={busy === r.id} onClick={() => close(r, false)}>Cancelar pedido</Button>}
          </div>
        )}
      </li>
    );
  };

  const shown = isManager ? pending : pending.filter((r) => r.requested_by === user?.id);
  return (
    <Card className="space-y-1 border-amber-500/40 p-3" aria-label="Vendas em análise">
      <h2 className="flex items-center gap-2 font-display text-sm font-bold"><Clock className="h-4 w-4 text-amber-600" aria-hidden="true" />
        {isManager ? `Vendas em análise (${pending.length})` : `Meus pedidos de aprovação (${shown.length})`}</h2>
      <p className="text-xs text-muted-foreground">Celular vendido abaixo do valor sem juros só vale depois que o dono ou o admin aprovam. Até lá o aparelho fica reservado e a venda não conta no caixa nem na comissão.</p>
      {shown.length > 0 && <ul className="divide-y divide-border/50">{shown.map(item)}</ul>}
      <ReviewApprovalDialog req={review?.req ?? null} product={review?.product ?? null} productName={review?.name ?? ""} open={!!review} busy={!!review && busy === review.req.id}
        onOpenChange={(v) => { if (!v) setReview(null); }} onConfirm={(f) => review && approve(review.req, review.name, f)} />
      {mineDecided.length > 0 && <>
        <p className="pt-2 text-xs font-semibold uppercase text-muted-foreground">Respostas recentes</p>
        <ul className="divide-y divide-border/50">{mineDecided.map(item)}</ul>
      </>}
    </Card>
  );
}
