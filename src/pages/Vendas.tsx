import { useEffect, useState, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  Plus, ShoppingBag, Smartphone, CreditCard, Banknote, QrCode,
  Zap, Trash2, Search, FileText, MessageCircle, User as UserIcon, UserPlus,
  ChevronDown, ChevronUp, History, Tag, Shield, Landmark, Store, AlertTriangle, Eye,
  MapPin, Percent, CalendarDays, StickyNote, ArrowLeftRight, Wallet, RefreshCcw, Pencil, Trophy,
} from "lucide-react";
import type { Tables } from "@/integrations/supabase/types";
import { gerarNotaFiscalInterna, type NotaFiscalData } from "@/utils/notaFiscalInterna";
import { triggerWebhook } from "@/utils/webhookSender";
import { logAction } from "@/utils/auditLogger";
import { useCustomerManager } from "@/hooks/features/vendas/useCustomerManager";
import { defaultAccessorySeller } from "@/lib/accessorySeller";
import { useCartManager } from "@/hooks/features/vendas/useCartManager";
import { useVendas } from "@/hooks/features/vendas/useVendas";
import { PdvFormModal } from "@/components/features/vendas/PdvFormModal";
import { DetalhesVendaModal } from "@/components/features/vendas/DetalhesVendaModal";
import { NovaVendaModal } from "@/components/features/vendas/NovaVendaModal";
import { EditarVendaModal } from "@/components/features/vendas/EditarVendaModal";
import { EditarPdvModal } from "@/components/features/vendas/EditarPdvModal";
import { DeleteSaleDialog } from "@/components/features/vendas/DeleteSaleDialog";
import {
  Sale,
  Customer,
  Accessory,
  CartItem,
  formatCurrency,
} from "@/components/features/vendas/types";

import { createPendingCashEntry, formatDescription } from "@/lib/services/salesService";
import { floorDecision } from "@/lib/savingCommission";
import { requestSaleApproval } from "@/lib/services/saleApproval";
import { SaleApprovalsPanel } from "@/components/features/vendas/SaleApprovalsPanel";
import { useCardRates, useCashFee } from "@/hooks/features/commission/useCommission";
import { newSaleTierText, phoneTierProjection } from "@/lib/commissionTiers";
import { computeSaleTotals, editBlocksPriceDrop, editSalePriceBeforeDiscount, registerPhoneSale, tradeInDevicesOf, tradeInEvaluationProblem, tradeInNeedsApproval } from "@/lib/services/phoneSaleCheckout";
import { canSetSaleCost, isCostMissing } from "@/lib/saleCost";
import { CostRequiredDialog } from "@/components/features/vendas/CostRequiredDialog";
import { readTradeInHandoff, saleTradeBrand } from "@/lib/tradeinHandoff";
// Note: cash_register_id is now delegated to salesService.ts to keep this component clean.

const emptyCustomerForm = { name: "", phone: "", cpf: "", address: "", email: "", birth: "" };

const Vendas = () => {
  const navigate = useNavigate();
  const { user, userRole, activeStoreId, setActiveStoreId } = useAuth();
  const queryClient = useQueryClient();
  const {
    sales, setSales,
    products, setProducts,
    accessories, setAccessories,
    stores, profiles, customers, setCustomers, bankAccounts,
    pdvSales, setPdvSales,
    loading, setLoading,
    currentUserCommissionPercent,
    commissionStatus,
    fetchData
  } = useVendas();
  // com esta venda: celulares do mês + 1
  const commissionTierText = newSaleTierText(commissionStatus);
  const commissionTier = phoneTierProjection(commissionStatus);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [notaLoading, setNotaLoading] = useState<string | null>(null);

  const {
    cart, setCart, accSearch, setAccSearch, pdvOpen, setPdvOpen, pdvPayment, setPdvPayment,
    filteredAcc, addToCart, updateCartQty, updateCartPrice, resetPdv, handlePdvSubmit
  } = useCartManager(accessories, activeStoreId, user, setLoading, fetchData, stores, profiles.map((p: any) => ({ id: p.user_id, name: p.display_name ?? p.user_id })));

  const {
    customerSearch, setCustomerSearch,
    customerResults, setCustomerResults,
    selectedCustomer, setSelectedCustomer,
    showCustomerHistory, setShowCustomerHistory,
    showNewCustomerForm, setShowNewCustomerForm,
    newCustomerForm, setNewCustomerForm,
    customerSalesHistory, setCustomerSalesHistory,
    selectCustomer, clearCustomer, handleCreateCustomer
  } = useCustomerManager(customers, activeStoreId, user, setLoading, (c) => setCustomers(prev => [...prev, c]));
  const [justification, setJustification] = useState("");
  const [deleteItem, setDeleteItem] = useState<{ id: string, type: "sale" | "pdv" } | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [salesSearch, setSalesSearch] = useState("");
  const [selectedViewSale, setSelectedViewSale] = useState<Sale | null>(null);
  const [editSale, setEditSale] = useState<Sale | null>(null);
  const [editForm, setEditForm] = useState({
    sale_price: "",
    discount: "",
    payment_cash: "",
    payment_card: "",
    payment_pix: "",
    installments: "1",
    warranty_days: "90",
    commission_percent: "0",
    notes: "",
    customer_name: "",
    product_name: "",
    product_cost: "",
    product_imei: "",
    retro_date: "",
    seller_id: "",
    // Trade-in fields
    has_trade_in: false,
    trade_in_device_name: "",
    trade_in_device_brand: "iPhone",
    trade_in_device_model: "",
    trade_in_device_imei: "",
    trade_in_value: "",
  });
  const [editSaleCustomerId, setEditSaleCustomerId] = useState<string>("");
  const [showEditNewCustomerForm, setShowEditNewCustomerForm] = useState(false);
  const [editNewCustomerForm, setEditNewCustomerForm] = useState(emptyCustomerForm);
  const searchRef = useRef<HTMLDivElement>(null);
  const isSubmitting = useRef(false);

  // Estado para edição de venda PDV (acessórios)
  const [editPdvSale, setEditPdvSale] = useState<any | null>(null);
  const [editPdvForm, setEditPdvForm] = useState({
    description: "", amount: "", payment_cash: "", payment_card: "", payment_pix: "", retro_date: "",
  });

  const [form, setForm] = useState({
    product_id: "", sale_price: "", has_trade_in: false,
    trade_in_device_name: "", trade_in_device_brand: "iPhone",
    trade_in_device_model: "", trade_in_device_imei: "",
    trade_in_value: "", payment_cash: "", payment_card: "",
    payment_pix: "", notes: "", commission_percent: "10",
    discount: "0", warranty_days: "90", installments: "1",
    destination_account_id: "",
    retro_date: "",
    trade_in_devices: [] as any[],
  });

  const pendingCustomerId = useRef<string | null>(null);
  // Veio do simulador de troca ("Usar na venda"): abre a Nova Venda com o aparelho já na troca
  const location = useLocation();
  useEffect(() => {
    const tradeIn = readTradeInHandoff(location.state);
    if (!tradeIn) return;
    navigate(location.pathname, { replace: true, state: null }); // não reabre ao voltar/recarregar
    setForm(prev => ({
      ...prev,
      has_trade_in: true,
      trade_in_devices: [{
        name: tradeIn.name,
        brand: saleTradeBrand(tradeIn.brand, tradeIn.model),
        model: tradeIn.model,
        imei: tradeIn.imei,
        value: String(tradeIn.value),
        evaluation_id: tradeIn.evaluationId,
      }],
    }));
    pendingCustomerId.current = tradeIn.customerId ?? null;
    if (tradeIn.customerName) setCustomerSearch(tradeIn.customerName);
    setDialogOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  // menu "PDV (Vendas rápidas)": abre direto o PDV de acessórios
  useEffect(() => {
    if (new URLSearchParams(location.search).get("pdv") !== "1") return;
    setPdvOpen(true);
    navigate(location.pathname, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  // cliente cadastrado que veio do simulador: seleciona assim que a lista de clientes carregar
  useEffect(() => {
    const id = pendingCustomerId.current;
    if (!id) return;
    const found = customers.find((c) => c.id === id);
    if (found) { pendingCustomerId.current = null; selectCustomer(found); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customers, dialogOpen]);

  useEffect(() => {
    if (currentUserCommissionPercent) {
      setForm(prev => ({ ...prev, commission_percent: currentUserCommissionPercent }));
    }
  }, [currentUserCommissionPercent]);

  const handleCreateCustomerForEdit = async () => {
    if (!user || !editNewCustomerForm.name) return;
    setLoading(true);
    try {
      const { data, error } = await supabase.from("customers").insert({
        name: editNewCustomerForm.name,
        phone: editNewCustomerForm.phone || null,
        cpf: editNewCustomerForm.cpf || null,
        address: editNewCustomerForm.address || null,
        email: editNewCustomerForm.email || null,
        created_by: user.id,
      }).select().single();
      
      if (error) {
        toast.error(error.message);
        return;
      }
      
      toast.success("Cliente cadastrado com sucesso!");
      await fetchData();
      setEditSaleCustomerId(data.id);
      setEditForm(prev => ({ ...prev, customer_name: data.name }));
      setShowEditNewCustomerForm(false);
      setEditNewCustomerForm(emptyCustomerForm);
    } catch (err: any) {
      toast.error("Erro ao cadastrar cliente: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const storeMap = new Map(stores.map(s => [s.id, s]));
  const productMap = new Map(products.map(p => [p.id, p]));
  const profileMap = new Map(profiles.map(p => [p.user_id, p.display_name ?? p.user_id]));
  const currentProfile = profiles.find(p => p.user_id === user?.id);

  const availableProducts = products.filter(p => p.status === "in_stock");
  const selectedProduct = products.find(p => p.id === form.product_id);
  const cashFee = useCashFee(selectedProduct?.store_id).data ?? null;
  const cardRates = useCardRates(selectedProduct?.store_id).data ?? {};

  // Estados para filtro por data
  const [filterStartDate, setFilterStartDate] = useState("");
  const [filterEndDate, setFilterEndDate] = useState("");

  // Filtro da lista de vendas por cliente, modelo, IMEI ou data
  const filteredSales = sales.filter(sale => {
    // Filtro por data
    if (filterStartDate) {
      const start = new Date(filterStartDate + "T00:00:00");
      const saleDate = new Date(sale.created_at);
      if (saleDate < start) return false;
    }
    if (filterEndDate) {
      const end = new Date(filterEndDate + "T23:59:59");
      const saleDate = new Date(sale.created_at);
      if (saleDate > end) return false;
    }

    if (!salesSearch.trim()) return true;
    const q = salesSearch.toLowerCase().trim();
    const product = productMap.get(sale.product_id) as any;
    return (
      (sale.customer_name && sale.customer_name.toLowerCase().includes(q)) ||
      (product?.name && product.name.toLowerCase().includes(q)) ||
      (product?.model && product.model.toLowerCase().includes(q)) ||
      (product?.imei && product.imei.toLowerCase().includes(q)) ||
      (product?.brand && product.brand.toLowerCase().includes(q))
    );
  });

  const {
    discount, tradeInVal, cashVal, cardVal, pixVal, salePrice, salePriceAfterDiscount, remaining, profit, commissionPercent, commissionValue,
  } = computeSaleTotals(form, selectedProduct);

  const cartTotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const pdvCash = parseFloat(pdvPayment.cash) || 0;
  const pdvCard = parseFloat(pdvPayment.card) || 0;
  const pdvPix = parseFloat(pdvPayment.pix) || 0;
  const pdvRemaining = cartTotal - pdvCash - pdvCard - pdvPix;
  const pdvTroco = pdvCash > cartTotal && pdvCard === 0 && pdvPix === 0 ? pdvCash - cartTotal : 0;

  // Note: currentUserCommissionPercent is managed by the useVendas hook

  const resetForm = () => {
    setForm({ product_id: "", sale_price: "", has_trade_in: false, trade_in_device_name: "", trade_in_device_brand: "iPhone", trade_in_device_model: "", trade_in_device_imei: "", trade_in_value: "", payment_cash: "", payment_card: "", payment_pix: "", notes: "", commission_percent: currentUserCommissionPercent, discount: "0", warranty_days: "90", installments: "1", destination_account_id: "", retro_date: "", trade_in_devices: [] });
    clearCustomer();
  };

  const [costDialogOpen, setCostDialogOpen] = useState(false);
  const [costSaving, setCostSaving] = useState(false);
  const saveSaleCost = async (cost: number) => {
    if (!selectedProduct) return;
    setCostSaving(true);
    try {
      const { error } = await supabase.from("products").update({ cost_price: cost, original_cost_price: cost } as any).eq("id", selectedProduct.id);
      if (error) { toast.error(error.message); return; }
      logAction("UPDATE_RECORD", "products", selectedProduct.id, { cost_price: selectedProduct.cost_price }, { cost_price: cost, motivo: "custo informado na venda" }, selectedProduct.store_id);
      await fetchData();
      setCostDialogOpen(false);
      toast.success("Custo salvo. Agora é só registrar a venda.");
    } finally { setCostSaving(false); }
  };

  // ── Submit venda ──────────────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedProduct) return;
    if (loading || isSubmitting.current) return;
    if (salePriceAfterDiscount <= 0) {
      toast.error("O valor final da venda não pode ser R$ 0,00. Revise o desconto.");
      return;
    }
    if (Math.abs(remaining) > 0.01) { toast.error("A soma dos pagamentos deve ser igual ao valor de venda!"); return; }
    const evalProblem = tradeInEvaluationProblem(form as any, userRole);
    if (evalProblem) { toast.error(evalProblem); return; }
    // sem custo a comissão sai errada: pop-up pede o custo ao admin/dono e a venda só segue depois
    if (isCostMissing(selectedProduct as any)) { setCostDialogOpen(true); return; }
    const floor = floorDecision(userRole, Number(selectedProduct.sale_price) || 0, salePriceAfterDiscount, !!cashFee) || (tradeInNeedsApproval(tradeInDevicesOf(form as any), userRole) ? "analise" as const : null);
    if (floor === "analise") {
      // abaixo do valor sem juros: não vende; vira pedido de aprovação e o aparelho fica reservado
      isSubmitting.current = true; setLoading(true);
      try {
        const res = await requestSaleApproval(supabase, { productId: selectedProduct.id, offeredPrice: salePriceAfterDiscount, form: form as any, customer: selectedCustomer as any, customerSearch });
        if (!res.ok) { toast.error(res.message); return; }
        toast.success("Pedido enviado para aprovação do dono ou admin. O aparelho ficou reservado e a venda só vale depois da aprovação.");
        setDialogOpen(false); resetForm(); fetchData();
        queryClient.invalidateQueries({ queryKey: ["sale-approvals"] });
      } finally { isSubmitting.current = false; setLoading(false); }
      return;
    }
    if (floor === "confirmar" && !window.confirm("Esta venda está abaixo do valor sem juros do aparelho. Aprovar mesmo assim?")) return;

    isSubmitting.current = true;
    setLoading(true);

    try {
      // fechamento em src/lib/services/phoneSaleCheckout.ts
      const result = await registerPhoneSale(
        { userId: user.id, product: selectedProduct as any, form: form as any, selectedCustomer: selectedCustomer as any, customerSearch, bankAccounts: bankAccounts as any, pricing: cashFee ? { refFeePercent: cashFee, cardRates } : null },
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
      // o banco recalcula a comissão logo após gravar: relê para mostrar o valor certo
      if (result.sale?.id) {
        const { data: fresh } = await supabase.from("sales").select("commission_value, commission_percent").eq("id", result.sale.id).maybeSingle();
        if (fresh && Number(fresh.commission_value) >= 0) {
          toast.success(`Você ganhou ${formatCurrency(Number(fresh.commission_value))} nesta venda`, {
            description: `Faixa ${Number(fresh.commission_percent)}% do lucro. Veja o mês em Minha comissão.`,
          });
        }
      }
      {
        const faltam = [!result.sale?.customer_phone && "telefone", !result.sale?.customer_cpf && "CPF"].filter(Boolean).join(" e ");
        if (faltam) toast.warning(`Atenção: a venda ficou sem ${faltam} da cliente. Complete o cadastro para sair na nota.`);
      }
      setDialogOpen(false); resetForm(); fetchData();
    } catch (err: any) {
      toast.error("Erro inesperado ao registrar venda: " + err.message);
    } finally {
      isSubmitting.current = false;
      setLoading(false);
    }
  };

  // handlePdvSubmit extraído para useCartManager

  const handleDeleteSale = async (item: { id: string, type: "sale" | "pdv" }, reason: string) => {
    setLoading(true);
    try {
      if (item.type === "pdv") {
        const pdvSale = pdvSales.find(s => s.id === item.id);
        if (!pdvSale) return;
        
        // Mapear comprovantes vinculados ao PDV
        const { data: entriesToDel } = await supabase.from("cash_entries").select("receipt_url").eq("reference_id", item.id).not("receipt_url", "is", null);
        const receiptPaths: string[] = [];
        if (entriesToDel && entriesToDel.length > 0) {
          for (const entry of entriesToDel) {
            if (entry.receipt_url) {
              const path = entry.receipt_url.split("/comprovantes/")[1];
              if (path) receiptPaths.push(path);
            }
          }
        }

        // Restaurar estoque dos acessórios via metadata
        const { data: pdvTx } = await supabase.from("transactions").select("metadata").eq("id", item.id).maybeSingle();
        const meta = pdvTx?.metadata as any;
        if (meta && meta.cart && Array.isArray(meta.cart)) {
          for (const cartItem of meta.cart) {
             const { data: acc } = await supabase.from("accessories").select("quantity").eq("id", cartItem.id).maybeSingle();
             if (acc) {
               await supabase.from("accessories").update({ quantity: Number(acc.quantity) + Number(cartItem.qty) }).eq("id", cartItem.id);
             }
          }
        }

        // Excluir de transactions
        const { error: txError } = await supabase.from("transactions").delete().eq("id", pdvSale.id);
        if (txError) throw txError;
        
        // Excluir cash_entries
        await supabase.from("cash_entries").delete().eq("reference_id", item.id);
        if (pdvSale.description) {
           await supabase.from("cash_entries").delete().eq("description", pdvSale.description);
        }

        // Limpar storage após sucesso das mutações no banco
        if (receiptPaths.length > 0) {
          try {
            await supabase.storage.from("comprovantes").remove(receiptPaths);
          } catch (storageErr) {
            console.warn("Falha não bloqueante ao remover comprovante do storage:", storageErr);
          }
        }
        
        logAction("DELETE_RECORD", "transactions", pdvSale.id, pdvSale, { reason }, pdvSale.store_id);
        toast.success("Venda PDV cancelada! Estoque, financeiro e arquivos revertidos.");
      } else {
        const sale = sales.find(s => s.id === item.id);
        if (!sale) return;

        // Mapear caminhos de comprovantes ANTES da exclusão, mas NÃO apagar do Storage ainda
        const { data: entriesToDel } = await supabase
          .from("cash_entries")
          .select("receipt_url")
          .eq("reference_id", item.id)
          .not("receipt_url", "is", null);

        const receiptPaths: string[] = [];
        if (entriesToDel && entriesToDel.length > 0) {
          for (const entry of entriesToDel) {
            if (entry.receipt_url) {
              const path = entry.receipt_url.split("/comprovantes/")[1];
              if (path) receiptPaths.push(path);
            }
          }
        }

        // 1. Executar cancelamento ATÔMICO no PostgreSQL via RPC
        const { error: cancelError } = await supabase.rpc("cancel_sale" as any, {
          p_sale_id: item.id,
          p_reason: reason,
        });

        if (cancelError) {
          if (cancelError.message?.includes("SALE_COMMISSION_ALREADY_SETTLED")) {
            toast.error("Esta venda já possui comissão liquidada (SALE_COMMISSION_ALREADY_SETTLED) e não pode ser cancelada.");
          } else {
            toast.error("Erro ao cancelar venda: " + cancelError.message);
          }
          return; // Zero arquivos de storage apagados; zero mutações parciais no banco
        }

        // 2. RPC cancelou com sucesso: SOMENTE AGORA remover comprovantes do Storage
        if (receiptPaths.length > 0) {
          try {
            await supabase.storage.from("comprovantes").remove(receiptPaths);
          } catch (storageErr) {
            console.warn("Aviso: falha não bloqueante ao limpar arquivos do storage após cancelamento:", storageErr);
          }
        }

        logAction("DELETE_RECORD", "sales", sale.id, sale, { reason }, sale.store_id);
        toast.success("Venda cancelada! Aparelho devolvido ao estoque, financeiro e arquivos revertidos.");
      }
      fetchData();
    } catch (error: any) {
      toast.error("Erro ao remover venda: " + error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenEdit = (sale: Sale) => {
    setEditSale(sale);
    setEditSaleCustomerId(sale.customer_id || "manual");
    const product = products.find(p => p.id === sale.product_id);
    const cost = product ? Number(product.cost_price) : 0;
    // sales.sale_price já é o valor FINAL (depois do desconto); o formulário trabalha com o preço antes do desconto
    const salePriceAfterDiscount = Number(sale.sale_price);
    const profit = salePriceAfterDiscount - cost;
    
    let commPercent = "0";
    if (profit > 0 && sale.commission_value) {
      commPercent = ((Number(sale.commission_value) * 100) / profit).toFixed(1);
    }

    setEditForm({
      sale_price: editSalePriceBeforeDiscount(sale).toString(),
      discount: (sale.discount || 0).toString(),
      payment_cash: (sale.payment_cash || 0).toString(),
      payment_card: (sale.payment_card || 0).toString(),
      payment_pix: (sale.payment_pix || 0).toString(),
      installments: (sale.installments || 1).toString(),
      warranty_days: (sale.warranty_days || 90).toString(),
      commission_percent: commPercent,
      notes: sale.notes || "",
      customer_name: sale.customer_name || "",
      product_name: product?.name || "",
      product_cost: product?.cost_price ? product.cost_price.toString() : "",
      product_imei: product?.imei || "",
      retro_date: new Date(sale.created_at).toISOString().split('T')[0],
      seller_id: sale.seller_id || "",
      // Trade-in existente
      has_trade_in: sale.has_trade_in || false,
      trade_in_device_name: sale.trade_in_device_name || "",
      trade_in_device_brand: sale.trade_in_device_brand || "iPhone",
      trade_in_device_model: sale.trade_in_device_model || "",
      trade_in_device_imei: sale.trade_in_device_imei || "",
      trade_in_value: sale.trade_in_value ? sale.trade_in_value.toString() : "",
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSale) return;
    setLoading(true);

    try {
      const salePrice = parseFloat(editForm.sale_price) || 0;
      const discount = parseFloat(editForm.discount) || 0;
      const salePriceAfterDiscount = Math.max(0, salePrice - discount);

      const cashVal = parseFloat(editForm.payment_cash) || 0;
      const cardVal = parseFloat(editForm.payment_card) || 0;
      const pixVal = parseFloat(editForm.payment_pix) || 0;
      const tradeInVal = editForm.has_trade_in ? (parseFloat(editForm.trade_in_value) || 0) : 0;
      const totalPayment = cashVal + cardVal + pixVal + tradeInVal;

      if (Math.abs(salePriceAfterDiscount - totalPayment) > 0.01) {
        toast.error("A soma dos pagamentos (+ valor do trade-in) deve ser igual ao valor líquido!");
        setLoading(false);
        return;
      }
      // vendedor não rebaixa o valor de uma venda já fechada (inclusive a aprovada): isso volta para dono/admin/gerente
      if (editBlocksPriceDrop(userRole, Number(editSale.sale_price), salePriceAfterDiscount)) {
        toast.error("Só dono, admin ou gerente podem reduzir o valor de uma venda já registrada. Peça a eles para ajustar.");
        setLoading(false);
        return;
      }

      const product = products.find(p => p.id === editSale.product_id);
      const cost = product ? Number(product.cost_price) : 0;
      const profit = salePriceAfterDiscount - cost;
      const commPercent = parseFloat(editForm.commission_percent) || 0;
      const commissionValue = Math.max(0, (profit * commPercent) / 100);

      const selectedCust = editSaleCustomerId === "manual" ? null : customers.find(c => c.id === editSaleCustomerId);

      // 1. Update the sale record
      const retroIso = editForm.retro_date
        ? new Date(editForm.retro_date + "T12:00:00").toISOString()
        : undefined;

      const { error: saleError } = await supabase
        .from("sales")
        .update({
          sale_price: salePriceAfterDiscount, // igual ao registro da venda: valor final, já sem o desconto
          discount: discount,
          payment_cash: cashVal,
          payment_card: cardVal,
          payment_pix: pixVal,
          installments: parseInt(editForm.installments) || 1,
          warranty_days: parseInt(editForm.warranty_days) || 90,
          commission_percent: commPercent,
          commission_value: commissionValue,
          notes: editForm.notes || null,
          customer_name: selectedCust ? selectedCust.name : (editForm.customer_name || null),
          customer_id: selectedCust ? selectedCust.id : null,
          customer_phone: selectedCust ? selectedCust.phone : (editSaleCustomerId === "manual" ? null : editSale.customer_phone),
          customer_cpf: selectedCust ? selectedCust.cpf : (editSaleCustomerId === "manual" ? null : editSale.customer_cpf),
          customer_address: selectedCust ? selectedCust.address : (editSaleCustomerId === "manual" ? null : editSale.customer_address),
          has_trade_in: editForm.has_trade_in,
          trade_in_device_name: editForm.has_trade_in ? (editForm.trade_in_device_name || null) : null,
          trade_in_device_brand: editForm.has_trade_in ? (editForm.trade_in_device_brand || null) : null,
          trade_in_device_model: editForm.has_trade_in ? (editForm.trade_in_device_model || null) : null,
          trade_in_device_imei: editForm.has_trade_in ? (editForm.trade_in_device_imei || null) : null,
          trade_in_value: editForm.has_trade_in ? tradeInVal : null,
          ...(retroIso ? { created_at: retroIso } : {}),
          // só admin troca o vendedor da venda
          ...(userRole === "admin" && editForm.seller_id && editForm.seller_id !== editSale.seller_id ? { seller_id: editForm.seller_id } : {}),
        })
        .eq("id", editSale.id);

      if (saleError) throw saleError;

      // 1b. If trade-in device was added/updated, register it in products (estoque)
      if (editForm.has_trade_in && editForm.trade_in_device_name && tradeInVal > 0) {
        // Check if there's already a trade-in product linked to this sale
        if (editSale.trade_in_product_id) {
          // Update existing trade-in product
          // Não muda o status: se o aparelho de troca já foi revendido, ele continua vendido.
          const { error: tipUpdError } = await supabase.from("products").update({
            name: editForm.trade_in_device_name,
            brand: editForm.trade_in_device_brand || null,
            model: editForm.trade_in_device_model || "N/A",
            imei: editForm.trade_in_device_imei || null,
            cost_price: tradeInVal,
            original_cost_price: tradeInVal,
          } as any).eq("id", editSale.trade_in_product_id);
          if (tipUpdError) throw tipUpdError;
        } else {
          // Create new trade-in product in stock
          const { data: tipData, error: tipInsError } = await supabase.from("products").insert({
            name: editForm.trade_in_device_name,
            brand: editForm.trade_in_device_brand || null,
            model: editForm.trade_in_device_model || "N/A",
            imei: editForm.trade_in_device_imei || null,
            cost_price: tradeInVal,
            original_cost_price: tradeInVal,
            store_id: editSale.store_id,
            created_by: user!.id,
            status: "in_stock",
          } as any).select("id").single();
          if (tipInsError) throw tipInsError;
          // Link the new trade-in product to the sale
          if (tipData) {
            const { error: tipLinkError } = await supabase.from("sales").update({ trade_in_product_id: tipData.id }).eq("id", editSale.id);
            if (tipLinkError) throw tipLinkError;
          }
        }
      }

      // 2. Update product details (sale_price, name, cost_price, imei) in database
      const productCostVal = parseFloat(editForm.product_cost) || 0;
      const { error: prodUpdError } = await supabase
         .from("products")
         .update({ 
           sale_price: salePriceAfterDiscount,
           name: editForm.product_name || product?.name,
           cost_price: productCostVal || product?.cost_price,
           imei: editForm.product_imei || product?.imei
         })
         .eq("id", editSale.product_id);
      if (prodUpdError) throw prodUpdError;

      // 3. Update associated transactions
      const desc = `Venda: ${(editForm.product_name || product?.name) ?? "Aparelho"}${editForm.customer_name ? ` → ${editForm.customer_name}` : ""}`;
      // Atualiza só a transação desta venda (sale_id). Vendas antigas sem sale_id caem no filtro por
      // aparelho, mas apenas nas transações que ainda não pertencem a nenhuma venda.
      const txPatch = {
        amount: salePriceAfterDiscount,
        net_amount: salePriceAfterDiscount,
        description: desc,
        ...(retroIso ? { created_at: retroIso } : {}),
      };
      const { data: updatedTx, error: txUpdError } = await supabase
        .from("transactions")
        .update(txPatch)
        .eq("sale_id", editSale.id)
        .eq("type", "sale")
        .select("id");
      if (txUpdError) throw txUpdError;
      if (!updatedTx || updatedTx.length === 0) {
        const { error: legacyTxError } = await supabase
          .from("transactions")
          .update(txPatch)
          .eq("product_id", editSale.product_id)
          .eq("type", "sale")
          .is("sale_id", null);
        if (legacyTxError) throw legacyTxError;
      }

      // Log action with changes details for the Audit Trail
      const oldVal = {
        sale: editSale,
        product: {
          name: product?.name,
          cost_price: product?.cost_price,
          imei: product?.imei
        }
      };
      const newVal = {
        sale: editForm,
        product: {
          name: editForm.product_name,
          cost_price: productCostVal,
          imei: editForm.product_imei
        }
      };

      logAction("UPDATE_RECORD", "sales", editSale.id, oldVal, newVal, editSale.store_id);
      toast.success("Venda e dados do aparelho atualizados com sucesso!");
      setEditSale(null);
      fetchData();
    } catch (err: any) {
      toast.error("Erro ao atualizar venda: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  // ── Editar venda PDV (acessório) ──────────────────────────────────────────
  const handleOpenPdvEdit = async (tx: any) => {
    setLoading(true);
    let cash = 0, card = 0, pix = 0;
    try {
      const { data: entries } = await supabase
        .from("cash_entries")
        .select("amount, payment_method")
        .eq("description", tx.description);
      
      if (entries) {
        entries.forEach(e => {
          if (e.payment_method === "dinheiro") cash += Number(e.amount);
          if (e.payment_method === "cartao_credito") card += Number(e.amount);
          if (e.payment_method === "pix") pix += Number(e.amount);
        });
      }
    } catch (e) {
      console.error(e);
    }
    
    setEditPdvSale(tx);
    setEditPdvForm({
      description: tx.description || "",
      amount: String(tx.amount || ""),
      payment_cash: cash > 0 ? String(cash) : "",
      payment_card: card > 0 ? String(card) : "",
      payment_pix: pix > 0 ? String(pix) : "",
      retro_date: new Date(tx.created_at).toISOString().split("T")[0],
    });
    setLoading(false);
  };

  const handleSavePdvEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPdvSale || !user) return;
    
    const amount = parseFloat(editPdvForm.amount) || 0;
    const cash = parseFloat(editPdvForm.payment_cash) || 0;
    const card = parseFloat(editPdvForm.payment_card) || 0;
    const pix = parseFloat(editPdvForm.payment_pix) || 0;
    const totalPayments = cash + card + pix;

    if (amount <= 0) { toast.error("O valor deve ser maior que zero."); return; }
    if (Math.abs(amount - totalPayments) > 0.01) { toast.error("A soma dos pagamentos deve ser igual ao valor total!"); return; }

    setLoading(true);
    try {
      const retroIso = editPdvForm.retro_date
        ? new Date(editPdvForm.retro_date + "T12:00:00").toISOString()
        : undefined;
      const newDesc = editPdvForm.description || editPdvSale.description;

      const { error } = await supabase
        .from("transactions")
        .update({
          amount,
          description: newDesc,
          ...(retroIso ? { created_at: retroIso } : {}),
        })
        .eq("id", editPdvSale.id);
      if (error) throw error;

      // Conciliação de caixa (deleta os lançamentos baseados na descrição antiga e recria)
      await supabase.from("cash_entries").delete().eq("description", editPdvSale.description);
      
      if (cash === 0 && card === 0 && pix === 0) {
        await createPendingCashEntry(editPdvSale.store_id, user.id, amount, newDesc, "dinheiro", editPdvForm.retro_date);
      } else {
        const editPaymentsCount = [cash > 0, card > 0, pix > 0].filter(Boolean).length;
        if (editPaymentsCount > 1) {
          if (cash > 0) await createPendingCashEntry(editPdvSale.store_id, user.id, cash, `${newDesc} (Parte em Dinheiro)`, "dinheiro", editPdvForm.retro_date);
          if (card > 0) await createPendingCashEntry(editPdvSale.store_id, user.id, card, `${newDesc} (Parte em Cartão)`, "cartao_credito", editPdvForm.retro_date);
          if (pix > 0) await createPendingCashEntry(editPdvSale.store_id, user.id, pix, `${newDesc} (Parte em PIX)`, "pix", editPdvForm.retro_date);
        } else {
          if (cash > 0) await createPendingCashEntry(editPdvSale.store_id, user.id, cash, newDesc, "dinheiro", editPdvForm.retro_date);
          if (card > 0) await createPendingCashEntry(editPdvSale.store_id, user.id, card, newDesc, "cartao_credito", editPdvForm.retro_date);
          if (pix > 0) await createPendingCashEntry(editPdvSale.store_id, user.id, pix, newDesc, "pix", editPdvForm.retro_date);
        }
      }

      logAction("UPDATE_RECORD", "transactions", editPdvSale.id, editPdvSale, editPdvForm, editPdvSale.store_id);
      toast.success("Venda de acessório e caixa atualizados!");
      setEditPdvSale(null);
      fetchData();
    } catch (err: any) {
      toast.error("Erro ao atualizar: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  // ── Gerar nota ────────────────────────────────────────────────────────────
  const handleGerarNota = async (sale: Sale, whatsapp = false) => {
    setNotaLoading(sale.id);
    try {
      const product = productMap.get(sale.product_id) as any;
      const store = storeMap.get(sale.store_id) as any;
      const customerMap = new Map(customers.map(c => [c.id, c]));
      const customer = sale.customer_id ? customerMap.get(sale.customer_id) : null;
      const numeroNota = `VND-${sale.id.slice(0, 8).toUpperCase()}`;
      const data: NotaFiscalData = {
        numeroNota, dataVenda: new Date(sale.created_at).toLocaleString("pt-BR"),
        lojaNome: store?.name ?? "Loja", lojaCnpj: store?.cnpj, lojaEndereco: store?.address,
        lojaTelefone: store?.phone, lojaWhatsapp: store?.whatsapp, lojaInstagram: store?.instagram, lojaLogoUrl: store?.logo_url,
        clienteNome: sale.customer_name || customer?.name || undefined,
        clienteCpf: sale.customer_cpf || customer?.cpf || undefined,
        clienteTelefone: sale.customer_phone || customer?.phone || undefined,
        clienteEndereco: sale.customer_address || customer?.address || undefined,
        produtoNome: product?.name ?? "Produto", produtoMarca: product?.brand ?? "",
        produtoModelo: product?.model, produtoImei: product?.imei ?? undefined, produtoCor: product?.color ?? undefined,
        valorVenda: Number(sale.sale_price), valorDinheiro: Number(sale.payment_cash) || undefined,
        valorCartao: Number(sale.payment_card) || undefined, valorPix: Number(sale.payment_pix) || undefined,
        tradeIn: sale.has_trade_in, tradeInValor: sale.trade_in_value ? Number(sale.trade_in_value) : undefined,
        tradeInNome: [sale.trade_in_device_name, sale.trade_in_device_model].filter(Boolean).join(" ") || undefined, tradeInImei: sale.trade_in_device_imei ?? undefined,
        dataVendaIso: sale.created_at, vendedorNome: sale.seller_id ? (profileMap.get(sale.seller_id) as string | undefined) : undefined, parcelas: sale.installments ?? undefined, observacoes: sale.notes ?? undefined,
        garantiaDays: sale.warranty_days ?? undefined,
      };
      const doc = await gerarNotaFiscalInterna(data);
      if (whatsapp) {
        if (!sale.customer_phone) { toast.error("Cliente sem telefone!"); setNotaLoading(null); return; }
        const blob = doc.output("blob");
        const { data: up, error } = await supabase.storage.from("comprovantes").upload(`notas/${numeroNota}-${Date.now()}.pdf`, blob, { upsert: true, contentType: "application/pdf" });
        if (error) { toast.error("Erro no upload"); setNotaLoading(null); return; }
        const { data: u } = supabase.storage.from("comprovantes").getPublicUrl(up.path);
        const phone = sale.customer_phone.replace(/\D/g, "");
        window.open(`https://wa.me/55${phone}?text=${encodeURIComponent(`Olá ${sale.customer_name || ""}! 👋\n\nSegue seu comprovante de compra:\n${u.publicUrl}\n\nObrigado pela preferência! 🙏`)}`, "_blank");
        toast.success("WhatsApp aberto!");
      } else {
        doc.save(`nota-${numeroNota}.pdf`); toast.success("Nota gerada!");
      }
    } catch { toast.error("Erro ao gerar nota. Instale: npm install jspdf"); }
    setNotaLoading(null);
  };

  // CustomerSection foi modularizado dentro de NovaVendaModal

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl md:text-3xl font-bold tracking-tight">Vendas</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {sales.length + pdvSales.length} transações registradas
            {activeStoreId === "all" && " (Global)"}
          </p>
        </div>
        {userRole === "admin" && (
          <div className="flex items-center gap-2">
            <Store className="h-4 w-4 text-muted-foreground" />
            <Select value={activeStoreId} onValueChange={(v) => {
              setActiveStoreId(v);
              const s = stores.find(s => s.id === v);
              window.dispatchEvent(new CustomEvent("store-changed", { detail: { id: v, name: s?.name || "Todas as lojas" } }));
            }}>
              <SelectTrigger className="w-[180px] h-9">
                <SelectValue placeholder="Selecionar Loja" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as Lojas</SelectItem>
                {stores.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <Button
          variant="outline"
          size="sm"
          className="h-9 gap-1.5 text-xs border-border text-muted-foreground hover:text-foreground"
          onClick={() => {
            if ('caches' in window) {
              caches.keys().then(names => names.forEach(name => caches.delete(name)));
            }
            toast.success("Cache limpo! Recarregando...");
            setTimeout(() => window.location.reload(), 800);
          }}
        >
          <RefreshCcw className="h-3.5 w-3.5" />
          Limpar Cache
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-9 gap-1.5 text-xs border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 shadow-sm"
          onClick={() => navigate("/metas/ranking")}
        >
          <Trophy className="h-3.5 w-3.5 text-yellow-500" />
          Ranking
        </Button>
      </div>
      <SaleApprovalsPanel onChanged={fetchData} />
      <div className="flex justify-end gap-2">
          <PdvFormModal
            pdvOpen={pdvOpen}
            setPdvOpen={setPdvOpen}
            resetPdv={resetPdv}
            activeStoreId={activeStoreId}
            accSearch={accSearch}
            setAccSearch={setAccSearch}
            filteredAcc={filteredAcc}
            addToCart={addToCart}
            cart={cart}
            updateCartQty={updateCartQty}
            updateCartPrice={updateCartPrice}
            pdvPayment={pdvPayment}
            setPdvPayment={setPdvPayment}
            stores={stores}
            sellers={profiles.map((p: any) => ({ id: p.user_id, name: p.display_name ?? p.user_id }))}
            defaultSellerId={defaultAccessorySeller(userRole, user?.id)}
            handlePdvSubmit={handlePdvSubmit}
            loading={loading}
          />

          {/* Nova Venda */}
          <CostRequiredDialog open={costDialogOpen} onOpenChange={setCostDialogOpen} productName={selectedProduct?.name ?? ""} canSetCost={canSetSaleCost(userRole, user?.id)} saving={costSaving} onSave={saveSaleCost} />
          <NovaVendaModal
            dialogOpen={dialogOpen}
            setDialogOpen={setDialogOpen}
            resetForm={resetForm}
            handleSubmit={handleSubmit}
            form={form}
            setForm={setForm}
            products={products}
            availableProducts={availableProducts}
            selectedProduct={selectedProduct}
            storeMap={storeMap}
            bankAccounts={bankAccounts}
            salePrice={salePrice}
            discount={discount}
            salePriceAfterDiscount={salePriceAfterDiscount}
            profit={profit}
            tradeInVal={tradeInVal}
            cashVal={cashVal}
            cardVal={cardVal}
            pixVal={pixVal}
            remaining={remaining}
            commissionValue={commissionValue}
            commissionTierText={commissionTierText}
            commissionTier={commissionTier}
            userRole={userRole}
            activeStoreId={activeStoreId}
            loading={loading}
            formatCurrency={formatCurrency}
            currentProfile={currentProfile}
            user={user}
            selectedCustomer={selectedCustomer}
            clearCustomer={clearCustomer}
            customerSalesHistory={customerSalesHistory}
            showCustomerHistory={showCustomerHistory}
            setShowCustomerHistory={setShowCustomerHistory}
            productMap={productMap}
            customerSearch={customerSearch}
            setCustomerSearch={setCustomerSearch}
            customerResults={customerResults}
            selectCustomer={selectCustomer}
            showNewCustomerForm={showNewCustomerForm}
            setShowNewCustomerForm={setShowNewCustomerForm}
            newCustomerForm={newCustomerForm}
            setNewCustomerForm={setNewCustomerForm}
            handleCreateCustomer={handleCreateCustomer}
          />
        </div>

      {/* Busca de vendas */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={salesSearch}
            onChange={e => setSalesSearch(e.target.value)}
            placeholder="Buscar por cliente, modelo, IMEI ou marca..."
            className="pl-9 h-10"
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1">
            <Label className="text-[10px] text-muted-foreground uppercase font-bold shrink-0">De</Label>
            <Input
              type="date"
              value={filterStartDate}
              onChange={e => setFilterStartDate(e.target.value)}
              className="h-10 text-xs w-[130px]"
            />
          </div>
          <div className="flex items-center gap-1">
            <Label className="text-[10px] text-muted-foreground uppercase font-bold shrink-0">Até</Label>
            <Input
              type="date"
              value={filterEndDate}
              onChange={e => setFilterEndDate(e.target.value)}
              className="h-10 text-xs w-[130px]"
            />
          </div>
          {(filterStartDate || filterEndDate) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setFilterStartDate(""); setFilterEndDate(""); }}
              className="h-10 text-xs text-destructive hover:bg-destructive/10"
            >
              Limpar
            </Button>
          )}
        </div>
      </div>

      {/* Lista de vendas */}
      <div className="space-y-2">
        {[
          ...pdvSales.map(tx => ({ type: "pdv" as const, data: tx, date: new Date(tx.created_at).getTime() })),
          ...filteredSales.map(sale => ({ type: "sale" as const, data: sale, date: new Date(sale.created_at).getTime() }))
        ].sort((a, b) => b.date - a.date).map(item => {
          if (item.type === "pdv") {
            const tx = item.data;
            return (
              <Card key={`pdv-${tx.id}`} className="border-border/50 shadow-lg shadow-black/10">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-sm truncate">{formatDescription(tx.description)}</p>
                        <Badge className="text-[10px] bg-yellow-500/15 text-yellow-500 border border-yellow-500/20 shrink-0">PDV</Badge>
                        {Number(tx.metadata?.discount) > 0 && (
                          <Badge className="text-[10px] text-yellow-500 border border-yellow-500/30 bg-transparent shrink-0">
                            🏷️ -{formatCurrency(Number(tx.metadata.discount))}
                          </Badge>
                        )}
                        {activeStoreId === "all" && (
                          <Badge variant="outline" className="text-[9px] bg-muted/50 border-primary/20 text-primary">
                            {(storeMap.get(tx.store_id) as any)?.name}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground mt-1">{new Date(tx.created_at).toLocaleDateString("pt-BR")}</p>
                      <div className="flex flex-wrap gap-2 mt-2">
                        {(userRole === "admin" || userRole === "gerente") && (
                          <Button
                            className="h-7 px-2 text-[10px] gap-1 border border-yellow-500/40 bg-yellow-500/5 text-yellow-600 dark:text-yellow-500 hover:bg-yellow-500/10 shadow-none"
                            onClick={() => handleOpenPdvEdit(tx)}
                          >
                            <Pencil className="h-3 w-3" />Editar
                          </Button>
                        )}
                        {userRole === "admin" && (
                          <Button className="h-7 px-2 text-[10px] gap-1 text-destructive border border-destructive/30 bg-transparent hover:bg-destructive/10 shadow-none"
                            onClick={() => { setDeleteItem({ id: tx.id, type: "pdv" }); setJustification(""); setDeleteDialogOpen(true); }} disabled={loading}>
                            <Trash2 className="h-3.5 w-3.5" />Excluir
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-display font-bold text-sm text-primary">{formatCurrency(Number(tx.amount))}</p>
                      {Number(tx.metadata?.discount) > 0 && (
                        <p className="text-[10px] text-yellow-500">-{formatCurrency(Number(tx.metadata.discount))}</p>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          } else {
            const sale = item.data;
            const product = productMap.get(sale.product_id) as any;
            const isLoading = notaLoading === sale.id;
            return (
              <Card
                key={`sale-${sale.id}`}
                className="border-border/50 shadow-lg shadow-black/10 cursor-pointer hover:border-primary/40 transition-colors"
                onClick={() => setSelectedViewSale(sale)}
              >
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-sm truncate">{product?.name || "Aparelho"}</p>
                        {product?.imei && (
                          <span className="text-[10px] font-mono text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded border border-border/60 hidden sm:inline">
                            {product.imei}
                          </span>
                        )}
                        {activeStoreId === "all" && (
                          <Badge variant="outline" className="text-[9px] bg-muted/50 border-primary/20 text-primary">
                            {(storeMap.get(sale.store_id) as any)?.name}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        {sale.has_trade_in && <Badge className="text-[10px] bg-primary/15 text-primary border border-primary/20">Troca: {sale.trade_in_device_name}</Badge>}
                        {Number(sale.payment_cash) > 0 && <Badge className="text-[10px] border border-border bg-transparent text-foreground">💵 {formatCurrency(Number(sale.payment_cash))}</Badge>}
                        {Number(sale.payment_card) > 0 && <Badge className="text-[10px] border border-border bg-transparent text-foreground">💳 {formatCurrency(Number(sale.payment_card))}{sale.installments && sale.installments > 1 ? ` (${sale.installments}x)` : ""}</Badge>}
                        {Number(sale.payment_pix) > 0 && <Badge className="text-[10px] border border-border bg-transparent text-foreground">📱 {formatCurrency(Number(sale.payment_pix))}</Badge>}
                        {Number(sale.discount) > 0 && <Badge className="text-[10px] text-yellow-500 border border-yellow-500/30 bg-transparent">🏷️ -{formatCurrency(Number(sale.discount))}</Badge>}
                        {sale.warranty_days && <Badge className="text-[10px] text-blue-500 border border-blue-500/30 bg-transparent">🛡️ {sale.warranty_days}d</Badge>}
                      </div>
                      <p className="text-[10px] text-muted-foreground mt-1">
                        {sale.customer_name ? `Cliente: ${sale.customer_name}` : "Venda avulsa"}{sale.seller_id && profileMap.get(sale.seller_id) ? ` · Vendedor: ${profileMap.get(sale.seller_id)}` : ""} · {new Date(sale.created_at).toLocaleDateString("pt-BR")}
                      </p>
                      <div className="flex flex-wrap gap-2 mt-2" onClick={e => e.stopPropagation()}>
                        <Button className="h-7 px-2 text-[10px] gap-1 border border-primary/40 bg-primary/5 text-primary hover:bg-primary/10 shadow-none"
                          onClick={() => setSelectedViewSale(sale)}>
                          <Eye className="h-3 w-3" />Ver detalhes
                        </Button>
                        {/* Admin, gerente e vendedor têm acesso à edição da venda (com auditoria detalhada) */}
                        {(userRole === "admin" || userRole === "gerente" || userRole === "vendedor") && (
                          <Button className="h-7 px-2 text-[10px] gap-1 border border-yellow-500/40 bg-yellow-500/5 text-yellow-600 dark:text-yellow-500 hover:bg-yellow-500/10 shadow-none"
                            onClick={() => handleOpenEdit(sale)}>
                            <Pencil className="h-3 w-3" />Editar
                          </Button>
                        )}
                        <Button className="h-7 px-2 text-[10px] gap-1 border border-border bg-transparent text-foreground hover:bg-muted shadow-none"
                          onClick={() => handleGerarNota(sale, false)} disabled={isLoading}>
                          <FileText className="h-3 w-3" />{isLoading ? "Gerando..." : "Comprovante"}
                        </Button>
                        {sale.customer_phone && (
                          <Button className="h-7 px-2 text-[10px] gap-1 text-green-500 border border-green-500/30 bg-transparent hover:bg-green-500/10 shadow-none"
                            onClick={() => handleGerarNota(sale, true)} disabled={isLoading}>
                            <MessageCircle className="h-3 w-3" />WhatsApp
                          </Button>
                        )}
                        {userRole !== "vendedor" && (
                          <Button className="h-7 px-2 text-[10px] gap-1 text-destructive border border-destructive/30 bg-transparent hover:bg-destructive/10 shadow-none"
                            onClick={() => { setDeleteItem({ id: sale.id, type: "sale" }); setJustification(""); setDeleteDialogOpen(true); }} disabled={loading}>
                            <Trash2 className="h-3.5 w-3.5" />Excluir
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-display font-bold text-sm text-primary">{formatCurrency(Number(sale.sale_price))}</p>
                      {Number(sale.discount) > 0 && <p className="text-[10px] text-yellow-500">-{formatCurrency(Number(sale.discount))}</p>}
                      {sale.has_trade_in && sale.trade_in_value && <p className="text-[10px] text-muted-foreground">Troca: {formatCurrency(Number(sale.trade_in_value))}</p>}
                      {Number(sale.commission_value) > 0 && <p className="text-[10px] text-yellow-500">Comissão: {formatCurrency(Number(sale.commission_value))}</p>}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          }
        })}

        {filteredSales.length === 0 && pdvSales.length === 0 && (
          <Card className="border-border/50">
            <CardContent className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <ShoppingBag className="h-10 w-10 mb-3 opacity-30" />
              <p className="font-medium text-sm">Nenhuma venda registrada</p>
            </CardContent>
          </Card>
        )}
      </div>
      {/* Sale Detail View Dialog */}
      <DetalhesVendaModal
        selectedViewSale={selectedViewSale}
        setSelectedViewSale={setSelectedViewSale}
        productMap={productMap}
        storeMap={storeMap}
        profileMap={profileMap}
        handleGerarNota={handleGerarNota}
        notaLoading={notaLoading}
      />

      {/* Delete Confirmation Dialog */}
      <DeleteSaleDialog
        deleteDialogOpen={deleteDialogOpen}
        setDeleteDialogOpen={setDeleteDialogOpen}
        deleteItem={deleteItem}
        justification={justification}
        setJustification={setJustification}
        handleDeleteSale={handleDeleteSale}
        loading={loading}
      />

      {/* Edit Sale Dialog */}
      <EditarVendaModal
        editSale={editSale}
        setEditSale={setEditSale}
        handleSaveEdit={handleSaveEdit}
        editForm={editForm}
        setEditForm={setEditForm}
        editSaleCustomerId={editSaleCustomerId}
        setEditSaleCustomerId={setEditSaleCustomerId}
        showEditNewCustomerForm={showEditNewCustomerForm}
        setShowEditNewCustomerForm={setShowEditNewCustomerForm}
        editNewCustomerForm={editNewCustomerForm}
        setEditNewCustomerForm={setEditNewCustomerForm}
        handleCreateCustomerForEdit={handleCreateCustomerForEdit}
        customers={customers}
        sellers={profiles.map((p: any) => ({ id: p.user_id, name: p.display_name ?? p.user_id }))}
        userRole={userRole}
        loading={loading}
        formatCurrency={formatCurrency}
      />

      {/* Edit PDV Sale Dialog */}
      <EditarPdvModal
        editPdvSale={editPdvSale}
        setEditPdvSale={setEditPdvSale}
        handleSavePdvEdit={handleSavePdvEdit}
        editPdvForm={editPdvForm}
        setEditPdvForm={setEditPdvForm}
        loading={loading}
        formatCurrency={formatCurrency}
      />
    </div>
  );
};

export default Vendas;
