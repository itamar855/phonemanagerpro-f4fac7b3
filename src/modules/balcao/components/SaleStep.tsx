/* eslint-disable @typescript-eslint/no-explicit-any */
// Passo "Venda" do Balcão: o mesmo formulário e o mesmo fechamento da tela de Vendas
// (NovaVendaModal em modo inline + registerPhoneSale), com a troca vinda do simulador.
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { NovaVendaModal } from "@/components/features/vendas/NovaVendaModal";
import { formatCurrency } from "@/components/features/vendas/types";
import { useCustomerManager } from "@/hooks/features/vendas/useCustomerManager";
import type { useVendas } from "@/hooks/features/vendas/useVendas";
import { floorDecision } from "@/lib/savingCommission";
import { requestSaleApproval } from "@/lib/services/saleApproval";
import { COST_REQUIRED_MESSAGE, isCostMissing } from "@/lib/saleCost";
import { useCardRates, useCashFee } from "@/hooks/features/commission/useCommission";
import { newSaleTierText } from "@/lib/commissionTiers";
import { createPendingCashEntry } from "@/lib/services/salesService";
import { computeSaleTotals, registerPhoneSale, tradeInDevicesOf, tradeInEvaluationProblem, tradeInNeedsApproval, validateSale, type PhoneSaleForm } from "@/lib/services/phoneSaleCheckout";
import { saleTradeBrand, type TradeInHandoff } from "@/lib/tradeinHandoff";
import { triggerWebhook } from "@/utils/webhookSender";
import { logAction } from "@/utils/auditLogger";

type Vendas = ReturnType<typeof useVendas>;

type SaleForm = PhoneSaleForm & { trade_in_devices: any[]; trade_in_device_name: string; trade_in_device_brand: string; trade_in_device_model: string; trade_in_device_imei: string; trade_in_value: string };

const emptyForm = (commission: string): SaleForm => ({
  product_id: "", sale_price: "", has_trade_in: false,
  trade_in_device_name: "", trade_in_device_brand: "iPhone", trade_in_device_model: "", trade_in_device_imei: "", trade_in_value: "",
  payment_cash: "", payment_card: "", payment_pix: "", notes: "", commission_percent: commission,
  discount: "0", warranty_days: "90", installments: "1", destination_account_id: "", retro_date: "", trade_in_devices: [],
});

interface Props {
  vendas: Vendas;
  customerId: string | null;
  tradeIn: TradeInHandoff | null;
  onDone: () => void;
}

export function SaleStep({ vendas, customerId, tradeIn, onDone }: Props) {
  const { user, userRole, activeStoreId } = useAuth();
  const { products, stores, profiles, customers, setCustomers, bankAccounts, loading, setLoading, currentUserCommissionPercent, fetchData } = vendas;
  const isSubmitting = useRef(false);

  const cm = useCustomerManager(customers, activeStoreId, user, setLoading, (c) => setCustomers((prev) => [...prev, c]));
  const [form, setForm] = useState<SaleForm>(() => {
    const f = emptyForm(currentUserCommissionPercent || "10");
    if (!tradeIn) return f;
    return {
      ...f, has_trade_in: true,
      trade_in_devices: [{ name: tradeIn.name, brand: saleTradeBrand(tradeIn.brand, tradeIn.model), model: tradeIn.model, imei: tradeIn.imei, value: String(tradeIn.value), evaluation_id: tradeIn.evaluationId, offer_max: tradeIn.offerMax ?? null }],
    };
  });

  // comissão do vendedor logado, quando carrega depois
  useEffect(() => {
    if (currentUserCommissionPercent) setForm((p) => ({ ...p, commission_percent: currentUserCommissionPercent }));
  }, [currentUserCommissionPercent]);

  // cliente escolhido no começo do Balcão (a lista de clientes pode carregar depois)
  useEffect(() => {
    if (!customerId || cm.selectedCustomer?.id === customerId) return;
    const found = customers.find((c) => c.id === customerId);
    if (found) cm.selectCustomer(found);
  }, [customerId, customers]); // eslint-disable-line react-hooks/exhaustive-deps

  const storeMap = useMemo(() => new Map(stores.map((s) => [s.id, s])), [stores]);
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const currentProfile = profiles.find((p) => p.user_id === user?.id);
  const availableProducts = useMemo(() => products.filter((p) => p.status === "in_stock"), [products]);
  const selectedProduct = products.find((p) => p.id === form.product_id) ?? null;
  const t = computeSaleTotals(form, selectedProduct);
  const cashFee = useCashFee(selectedProduct?.store_id).data ?? null;
  const cardRates = useCardRates(selectedProduct?.store_id).data ?? {};

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedProduct) return;
    if (loading || isSubmitting.current) return;
    const problem = validateSale(t);
    if (problem) { toast.error(problem); return; }
    const evalProblem = tradeInEvaluationProblem(form, userRole);
    if (evalProblem) { toast.error(evalProblem); return; }
    const floor = floorDecision(userRole, Number(selectedProduct.sale_price) || 0, t.salePriceAfterDiscount, !!cashFee) || (tradeInNeedsApproval(tradeInDevicesOf(form), userRole) ? "analise" as const : null);
    if (floor === "analise") {
      if (isCostMissing(selectedProduct as any)) { toast.error(COST_REQUIRED_MESSAGE); return; }
      isSubmitting.current = true; setLoading(true);
      try {
        const res = await requestSaleApproval(supabase, { productId: selectedProduct.id, offeredPrice: t.salePriceAfterDiscount, form, customer: cm.selectedCustomer as any, customerSearch: cm.customerSearch });
        if (!res.ok) { toast.error(res.message); return; }
        toast.success("Pedido enviado para aprovação do dono ou admin. O aparelho ficou reservado e a venda só vale depois da aprovação.");
        fetchData();
        onDone();
      } finally { isSubmitting.current = false; setLoading(false); }
      return;
    }
    if (floor === "confirmar" && !window.confirm("Esta venda está abaixo do valor sem juros do aparelho. Aprovar mesmo assim?")) return;

    isSubmitting.current = true;
    setLoading(true);
    try {
      const result = await registerPhoneSale(
        { userId: user.id, product: selectedProduct as any, form, selectedCustomer: cm.selectedCustomer as any, customerSearch: cm.customerSearch, bankAccounts: bankAccounts as any, pricing: cashFee ? { refFeePercent: cashFee, cardRates } : null },
        {
          db: supabase,
          createCashEntry: (storeId, userId, amount, description, method, retroDate, saleId) =>
            createPendingCashEntry(storeId, userId, amount, description, method, retroDate, saleId),
          afterSale: (sale, storeId) => {
            triggerWebhook("sale_completed", storeId, sale);
            logAction("CREATE_SALE", "sales", sale.id, null, sale, storeId);
          },
        },
      );
      if (!result.ok) { toast.error(result.message); return; }
      toast.success("Venda registrada! Confirme o recebimento no caixa.");
      {
        const faltam = [!result.sale?.customer_phone && "telefone", !result.sale?.customer_cpf && "CPF"].filter(Boolean).join(" e ");
        if (faltam) toast.warning(`Atenção: a venda ficou sem ${faltam} da cliente. Complete o cadastro para sair na nota.`);
      }
      fetchData();
      onDone();
    } catch (err: any) {
      toast.error("Erro inesperado ao registrar venda: " + err.message);
    } finally {
      isSubmitting.current = false;
      setLoading(false);
    }
  };

  return (
    <section aria-labelledby="bal-sale" className="space-y-3">
      <h2 id="bal-sale" className="font-display text-xl font-bold">Venda</h2>
      {tradeIn && (
        <p className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
          Aparelho do cliente na troca: <strong>{tradeIn.name}</strong> por <strong>{formatCurrency(tradeIn.value)}</strong>.
        </p>
      )}
      <NovaVendaModal
        inline
        dialogOpen resetForm={() => undefined} setDialogOpen={() => undefined}
        handleSubmit={handleSubmit}
        form={form} setForm={setForm as any}
        products={products} availableProducts={availableProducts} selectedProduct={selectedProduct}
        storeMap={storeMap} bankAccounts={bankAccounts}
        salePrice={t.salePrice} discount={t.discount} salePriceAfterDiscount={t.salePriceAfterDiscount} profit={t.profit}
        tradeInVal={t.tradeInVal} cashVal={t.cashVal} cardVal={t.cardVal} pixVal={t.pixVal} remaining={t.remaining} commissionValue={t.commissionValue} commissionTierText={newSaleTierText(vendas.commissionStatus)}
        userRole={userRole ?? undefined} activeStoreId={activeStoreId ?? ""} loading={loading} formatCurrency={formatCurrency}
        currentProfile={currentProfile} user={user}
        selectedCustomer={cm.selectedCustomer} clearCustomer={cm.clearCustomer} customerSalesHistory={cm.customerSalesHistory}
        showCustomerHistory={cm.showCustomerHistory} setShowCustomerHistory={cm.setShowCustomerHistory} productMap={productMap}
        customerSearch={cm.customerSearch} setCustomerSearch={cm.setCustomerSearch} customerResults={cm.customerResults} selectCustomer={cm.selectCustomer}
        showNewCustomerForm={cm.showNewCustomerForm} setShowNewCustomerForm={cm.setShowNewCustomerForm}
        newCustomerForm={cm.newCustomerForm} setNewCustomerForm={cm.setNewCustomerForm} handleCreateCustomer={cm.handleCreateCustomer}
      />
    </section>
  );
}
