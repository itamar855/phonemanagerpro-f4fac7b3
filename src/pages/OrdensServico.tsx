import React, { useEffect, useState, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import SignatureCanvas from "@/components/SignatureCanvas";
import { AndroidPatternLock } from "@/components/AndroidPatternLock";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Plus, Wrench, Search, Clock, CheckCircle2, AlertCircle, Package,
  Phone, User, FileText, MessageCircle, Banknote, CreditCard, QrCode, DollarSign,
  Printer, ChevronRight, ChevronLeft, Camera, Upload, Receipt, Shield, Trash2, Store, Copy
} from "lucide-react";
import type { Tables } from "@/integrations/supabase/types";
import { convertToWebP, RECEIPT_IMAGE } from "@/utils/imageOptimizer";
import { openComprovante, getSignedComprovanteUrl, parseReceiptUrls } from "@/lib/storageHelper";
import { KanbanBoard } from "@/components/KanbanBoard";
import { OsChecklist, ChecklistData, CHECKLIST_ITEMS, VISUAL_CHECKLIST_ITEMS } from "@/components/OsChecklist";
import { Checkbox } from "@/components/ui/checkbox";
import { triggerWebhook } from "@/utils/webhookSender";
import { logAction } from "@/utils/auditLogger";
import { OSCard } from "@/components/features/os/OSCard";
import { OSFormModal } from "@/components/features/os/OSFormModal";
import { OSDetailModal } from "@/components/features/os/OSDetailModal";
import { OSJustificationDialog } from "@/components/features/os/OSJustificationDialog";
import { OSFinancialConfirmDialog } from "@/components/features/os/OSFinancialConfirmDialog";
import {
  formatCurrency,
  TERMS_TEXT,
  paymentLabels,
  generateOSPdf,
  generateThermalPdf,
  loadOsPdfItems,
  withCustomerData,
  loadEntryPhotos,
  saveAndOpenPdf,
} from "@/components/features/os/osPdf";
import { cleanServiceRows, performedServices, type ServiceFormRow } from "@/components/features/os/osPdfRules";
// Mapeamento de caixa da OS: utiliza a coluna oficial "cash_register_id" via helper modularizado
import { createPendingCashEntry } from "@/components/features/os/osCashHelper";
import { OS_STATUS_CONFIG as statusConfig, ALL_OS_STATUSES as allStatuses } from "@/utils/osStatus";
import { resolveTechnicianIdOnUpdate, resolveTechnicianIdOnCreate, isOSCommissionWaived } from "@/utils/osCalculations";

const OrdensServico = () => {
  const { user, userRole, userPermissions, activeStoreId, setActiveStoreId } = useAuth();
  const isAdmin = userRole === "admin";
  const canReverseDelivered = isAdmin || (userRole === "gerente" && Boolean(userPermissions?.gerenciar_financeiro));
  const [orders, setOrders] = useState<Tables<"service_orders">[]>([]);
  const [stores, setStores] = useState<Tables<"stores">[]>([]);
  const [profiles, setProfiles] = useState<Tables<"profiles">[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [detailOrder, setDetailOrder] = useState<any | null>(null);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterTechnicianId, setFilterTechnicianId] = useState<string>("all");
  const [onlyMyOrders, setOnlyMyOrders] = useState<boolean>(() => userRole === "tecnico");
  const [filterStartDate, setFilterStartDate] = useState("");
  const [filterEndDate, setFilterEndDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [signatureData, setSignatureData] = useState("");
  const [pdfLoading, setPdfLoading] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "kanban">("kanban");
  const [justification, setJustification] = useState("");
  const [actionType, setActionType] = useState<"delete" | "status" | "transfer" | "update" | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<any>(null);
  const [justDialogOpened, setJustDialogOpened] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const isSubmitting = useRef(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptFiles, setReceiptFiles] = useState<File[]>([]);
  const [existingReceiptUrl, setExistingReceiptUrl] = useState<string | null>(null);

  // Update service form (shown in detail dialog)
  const [updateForm, setUpdateForm] = useState({
    final_price: "", technician_id: "",
    payment_cash: "", payment_card: "", payment_pix: "", payment_other: "", payment_notes: "",
    exit_checklist: {} as ChecklistData,
    warranty_end_date: "",
    services: [] as ServiceFormRow[],
    discount_amount: "",
    justification: "",
  });

  const [passwordType, setPasswordType] = useState<"text" | "pattern">("text");
  const [patternImageData, setPatternImageData] = useState<string>("");
  const [deviceOffAgreed, setDeviceOffAgreed] = useState(false);

  const [form, setForm] = useState({
    customer_id: null as string | null,
    customer_name: "", customer_phone: "", customer_cpf: "",
    device_brand: "iPhone", device_model: "", device_imei: "", device_color: "",
    device_condition: "", device_password: "", device_accessories: "",
    reported_defect: "", requested_service: "",
    store_id: "", estimated_price: "", estimated_completion: "",
    technician_id: "", terms_accepted: false, internal_notes: "",
    entry_checklist: {} as ChecklistData,
    device_is_off: false,
  });

  const [pendingFinancialOSIds, setPendingFinancialOSIds] = useState<Set<string>>(new Set());
  const [pendingFinancialOSNumbers, setPendingFinancialOSNumbers] = useState<Set<number>>(new Set());

  const getLastReopenTimestamp = async (orderId: string): Promise<string | null> => {
    const { data } = await supabase
      .from("service_order_history")
      .select("created_at")
      .eq("service_order_id", orderId)
      .eq("old_status", "delivered")
      .neq("new_status", "delivered")
      .order("created_at", { ascending: false })
      .limit(1);
    return data && data.length > 0 ? (data[0] as any).created_at : null;
  };

  const fetchData = async () => {
    if (!activeStoreId) return;
    
    let query = supabase.from("service_orders").select("*");
    if (activeStoreId !== "all") {
      query = query.eq("store_id", activeStoreId);
    }
    
    let cashQuery = supabase
      .from("cash_entries" as any)
      .select("reference_id, description, confirmed, store_id, created_at")
      .eq("type", "entrada");

    if (activeStoreId !== "all") {
      cashQuery = cashQuery.or(`store_id.eq.${activeStoreId},store_id.is.null`);
    }

    const [ordersRes, storesRes, profilesRes, cashRes, reopenRes] = await Promise.all([
      query.order("created_at", { ascending: false }),
      supabase.from("stores").select("*"),
      supabase.from("profiles").select("*"),
      cashQuery,
      supabase
        .from("service_order_history")
        .select("service_order_id, created_at")
        .eq("old_status", "delivered")
        .neq("new_status", "delivered")
        .order("created_at", { ascending: false }),
    ]);

    const loadedOrders = (ordersRes.data as any[]) ?? [];
    setOrders(loadedOrders);
    setStores(storesRes.data ?? []);
    setProfiles(profilesRes.data ?? []);

    const lastReopenMap = new Map<string, string>();
    if (reopenRes.data) {
      reopenRes.data.forEach((h: any) => {
        if (h.service_order_id && !lastReopenMap.has(h.service_order_id)) {
          lastReopenMap.set(h.service_order_id, h.created_at);
        }
      });
    }

    const entries = (cashRes.data as any[]) ?? [];
    const idSet = new Set<string>();

    loadedOrders.forEach((o: any) => {
      if (o.status !== "delivered") return;
      const expectedVal = Number(o.final_price || o.estimated_price || 0);
      if (expectedVal <= 0) return;

      const lastReopenAt = lastReopenMap.get(o.id) || null;
      const orderNum = Number(o.order_number);

      const matchingEntries = entries.filter((entry: any) => {
        const desc = entry.description || "";
        if (desc.startsWith("PDV:") || desc.startsWith("Venda:")) return false;
        if (lastReopenAt && entry.created_at && entry.created_at <= lastReopenAt) return false;

        if (entry.reference_id) {
          return entry.reference_id === o.id;
        }
        if (entry.store_id && o.store_id && entry.store_id !== o.store_id) return false;
        const match = desc.match(/\bOS\s*#?\s*(\d+)\b/i);
        return Boolean(match && match[1] && parseInt(match[1], 10) === orderNum);
      });

      const refDate = o.delivered_at || o.created_at || "";
      const isPostIntegration = refDate >= "2026-11-01";

      if (matchingEntries.some((e: any) => !e.confirmed) || (matchingEntries.length === 0 && isPostIntegration)) {
        idSet.add(o.id);
      }
    });

    setPendingFinancialOSIds(idSet);
    setPendingFinancialOSNumbers(new Set());
  };

  const isFinancialPending = (order: any) => {
    if (!order || order.status !== "delivered") return false;
    return (
      pendingFinancialOSIds.has(order.id) ||
      pendingFinancialOSNumbers.has(Number(order.order_number))
    );
  };

  const [financialConfirmOpen, setFinancialConfirmOpen] = useState(false);
  const [financialConfirmOrder, setFinancialConfirmOrder] = useState<any | null>(null);
  const [financialMissingItems, setFinancialMissingItems] = useState<string[]>([]);
  const [financialConfirmLoading, setFinancialConfirmLoading] = useState(false);

  // Trava e Popup para Valor Final Obrigatório antes do Fechamento da OS
  const [finalPriceRequiredOpen, setFinalPriceRequiredOpen] = useState(false);
  // Popup "Quem concluiu o serviço?" (ao marcar Pronto, ou ao entregar sem ter passado por Pronto)
  const [completedByAsk, setCompletedByAsk] = useState<{ orderId: string; newStatus: string; oldStatus: string; reason?: string; selected: string } | null>(null);
  const completedByConfirmed = useRef<Set<string>>(new Set());
  const [finalPriceRequiredOrder, setFinalPriceRequiredOrder] = useState<any | null>(null);
  const [finalPriceInputValue, setFinalPriceInputValue] = useState("");
  const [finalPriceSaving, setFinalPriceSaving] = useState(false);
  const [finalPricePendingStatus, setFinalPricePendingStatus] = useState<{ orderId: string; newStatus: string; oldStatus: string; reason?: string } | null>(null);

  const handleSaveFinalPriceAndProceed = async () => {
    if (!finalPriceRequiredOrder || !user) return;
    const priceNum = parseFloat(finalPriceInputValue);
    if (isNaN(priceNum) || priceNum <= 0) {
      toast.error("Por favor, digite um valor final válido maior que zero (R$).");
      return;
    }

    setFinalPriceSaving(true);
    try {
      const { error } = await supabase
        .from("service_orders")
        .update({ final_price: priceNum })
        .eq("id", finalPriceRequiredOrder.id);

      if (error) throw error;

      toast.success(`Valor Final ajustado para ${formatCurrency(priceNum)} com sucesso!`);
      
      setOrders(prev => prev.map(o => o.id === finalPriceRequiredOrder.id ? { ...o, final_price: priceNum } : o));
      if (detailOrder?.id === finalPriceRequiredOrder.id) {
        setDetailOrder(prev => prev ? { ...prev, final_price: priceNum } : null);
        setUpdateForm((prev: any) => ({ ...prev, final_price: String(priceNum) }));
      }

      const pending = finalPricePendingStatus;
      setFinalPriceRequiredOpen(false);
      setFinalPriceRequiredOrder(null);
      setFinalPricePendingStatus(null);

      if (pending) {
        isSubmitting.current = false;
        await updateStatus(pending.orderId, pending.newStatus, pending.oldStatus, pending.reason);
      }
    } catch (err: any) {
      toast.error("Erro ao salvar valor final: " + err.message);
    } finally {
      setFinalPriceSaving(false);
    }
  };

  const executeFinancialConfirmation = async (order: any, isBypass = false) => {
    if (!user || !order) return;
    setFinancialConfirmLoading(true);
    try {
      const lastReopenAt = await getLastReopenTimestamp(order.id);
      let existingQuery = supabase
        .from("cash_entries" as any)
        .select("id")
        .eq("type", "entrada")
        .eq("reference_id", order.id);
      if (lastReopenAt) existingQuery = existingQuery.gt("created_at", lastReopenAt);
      const { data: existingByRef } = await existingQuery.limit(1);

      let existingByDesc: any[] | null = null;
      if (!existingByRef || existingByRef.length === 0) {
        let descQ = supabase
          .from("cash_entries" as any)
          .select("id")
          .eq("type", "entrada")
          .eq("store_id", order.store_id)
          .like("description", `OS #${order.order_number} %`);
        if (lastReopenAt) descQ = descQ.gt("created_at", lastReopenAt);
        const resDesc = await descQ.limit(1);
        existingByDesc = resDesc.data as any[];
      }

      const hasActiveEntry = (existingByRef && existingByRef.length > 0) || (existingByDesc && existingByDesc.length > 0);

      if (!hasActiveEntry && order.status === "delivered" && order.store_id) {
        const cash = Number(order.payment_cash || 0);
        const card = Number(order.payment_card || 0);
        const pix = Number(order.payment_pix || 0);
        const other = Number(order.payment_other || 0);
        const totalAmt = Number(order.final_price || order.estimated_price || 0);
        const serviceName = order.requested_service || [order.device_brand, order.device_model].filter(Boolean).join(" ") || "Serviço";
        const clientName = order.customer_name || "Cliente";
        const desc = `OS #${order.order_number} — ${serviceName} (${clientName})`;

        if (cash === 0 && card === 0 && pix === 0 && other === 0) {
          if (totalAmt > 0) {
            await createPendingCashEntry(order.store_id, user.id, totalAmt, desc, order.payment_method || "dinheiro", order.receipt_url || null, order.id, true);
          }
        } else {
          if (cash > 0) await createPendingCashEntry(order.store_id, user.id, cash, desc, "dinheiro", order.receipt_url || null, order.id, true);
          if (card > 0) await createPendingCashEntry(order.store_id, user.id, card, desc, "cartao_credito", order.receipt_url || null, order.id, true);
          if (pix > 0) await createPendingCashEntry(order.store_id, user.id, pix, desc, "pix", order.receipt_url || null, order.id, true);
          if (other > 0) await createPendingCashEntry(order.store_id, user.id, other, desc, "outro", order.receipt_url || null, order.id, true);
        }
      } else {
        const confirmPayload: any = { confirmed: true };
        if (order.receipt_url) confirmPayload.receipt_url = order.receipt_url;

        let updRef = supabase.from("cash_entries" as any).update(confirmPayload).eq("type", "entrada").eq("reference_id", order.id);
        if (lastReopenAt) updRef = updRef.gt("created_at", lastReopenAt);
        await updRef;

        let updDesc = supabase.from("cash_entries" as any).update(confirmPayload).eq("type", "entrada").eq("store_id", order.store_id).like("description", `OS #${order.order_number} %`);
        if (lastReopenAt) updDesc = updDesc.gt("created_at", lastReopenAt);
        await updDesc;
      }

      let updTx = supabase.from("transactions").update({ reconciled: true }).eq("type", "income").eq("store_id", order.store_id).like("description", `OS #${order.order_number} %`);
      if (lastReopenAt) updTx = updTx.gt("created_at", lastReopenAt);
      await updTx;

      setPendingFinancialOSIds(prev => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
      setPendingFinancialOSNumbers(prev => {
        const next = new Set(prev);
        next.delete(Number(order.order_number));
        return next;
      });

      if (isBypass) {
        logAction("UPDATE_RECORD", "service_orders", order.id, null, {
          action: "ADMIN_BYPASS_FINANCIAL_CONFIRMATION",
          order_number: order.order_number,
          missing_items: financialMissingItems,
          authorized_by: user.id,
        }, order.store_id);
        toast.success(`OS #${order.order_number} confirmada no Caixa sob autorização de Administrador.`);
      } else {
        toast.success(`Transações da OS #${order.order_number} confirmadas no Caixa!`);
      }

      setFinancialConfirmOpen(false);
      setFinancialConfirmOrder(null);
      fetchData();
    } catch (err: any) {
      toast.error("Erro ao confirmar no financeiro: " + err.message);
    } finally {
      setFinancialConfirmLoading(false);
    }
  };

  const checkMissingReceipts = async (orderId: string, fallbackOrder?: any) => {
    const { data: freshOrder } = await supabase
      .from("service_orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle();

    const targetOrder = freshOrder || fallbackOrder || orders.find(o => o.id === orderId);

    const missing: string[] = [];

    // Pagamento 100% em espécie/dinheiro não gera comprovante bancário digital
    const cash = Number(targetOrder?.payment_cash || 0);
    const card = Number(targetOrder?.payment_card || 0);
    const pix = Number(targetOrder?.payment_pix || 0);
    const other = Number(targetOrder?.payment_other || 0);
    const defaultMethod = targetOrder?.payment_method || "dinheiro";

    const is100PercentCash =
      (cash > 0 && card === 0 && pix === 0 && other === 0) ||
      (cash === 0 && card === 0 && pix === 0 && other === 0 && defaultMethod === "dinheiro");

    if (!is100PercentCash && !targetOrder?.receipt_url) {
      missing.push("Comprovante de pagamento do serviço (PIX / Cartão)");
    }

    const { data: parts } = await supabase
      .from("service_order_items" as any)
      .select("id, unit_cost, receipt_url, supplier_name, products(name, brand, model, parts_payment_voucher)")
      .eq("service_order_id", orderId);

    if (parts && parts.length > 0) {
      parts.forEach((p: any) => {
        const hasPartReceipt = p.receipt_url || p.products?.parts_payment_voucher;
        if (!hasPartReceipt) {
          const partName = p.products?.name || "Peça";
          const supplier = p.supplier_name ? ` (Fornecedor: ${p.supplier_name})` : "";
          missing.push(`Comprovante de pagamento da peça: ${partName}${supplier}`);
        }
      });
    }

    return { targetOrder, missing };
  };

  const handleConfirmFinancial = async (order: any) => {
    if (!user || !order) return;
    try {
      const { targetOrder, missing } = await checkMissingReceipts(order.id, order);

      if (missing.length === 0) {
        // Todos os comprovantes necessários estão presentes: qualquer usuário confirma diretamente!
        await executeFinancialConfirmation(targetOrder, false);
      } else {
        // Faltam comprovantes:
        // - Se for admin: abre diálogo para autorizar por exceção administrativa
        // - Se for técnico/vendedor/gerente: abre diálogo bloqueando e orientando a anexar
        setFinancialConfirmOrder(targetOrder);
        setFinancialMissingItems(missing);
        setFinancialConfirmOpen(true);
      }
    } catch (err: any) {
      toast.error("Erro ao verificar comprovantes: " + err.message);
    }
  };

  useEffect(() => { fetchData(); }, [activeStoreId]);

  const uploadReceipt = async (file: File): Promise<string | null> => {
    const optimizedFile = await convertToWebP(file, RECEIPT_IMAGE);
    const fileName = `${detailOrder?.order_number}-${Date.now()}-${optimizedFile.name}`;
    const storePrefix = detailOrder?.store_id || activeStoreId || "geral";
    const { data, error } = await supabase.storage.from("comprovantes").upload(`${storePrefix}/os-pagamentos/${fileName}`, optimizedFile, { upsert: true });
    if (error) { toast.error("Erro no upload: " + error.message); return null; }
    const { data: urlData } = supabase.storage.from("comprovantes").getPublicUrl(data.path);
    return urlData.publicUrl;
  };

  useEffect(() => {
    const channel = supabase.channel("service_orders_changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "service_orders" }, () => fetchData())
      .on("postgres_changes", { event: "*", schema: "public", table: "cash_entries" }, () => fetchData())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  // Técnico logado vem como técnico responsável por padrão ao abrir o formulário de nova OS
  // (continua podendo trocar para outro técnico ou "Nenhum" no select).
  useEffect(() => {
    if (dialogOpen && userRole === "tecnico" && user?.id) {
      setForm(prev => (prev.technician_id ? prev : { ...prev, technician_id: user.id }));
    }
  }, [dialogOpen, userRole, user?.id]);

  const storeMap = new Map<string, string>(stores.map((s) => [s.id, s.name]));
  const profileMap = new Map<string, string>(profiles.map((p) => [p.user_id, p.display_name ?? ""]));

  const getPublicUrl = (orderId: string) => `${window.location.origin}/os/${orderId}`;

  const handleDeviceOffChange = (checked: boolean) => {
    setForm(prev => {
      const updatedChecklist = { ...prev.entry_checklist };
      
      CHECKLIST_ITEMS.forEach(item => {
        const isVisual = VISUAL_CHECKLIST_ITEMS.includes(item);
        if (!isVisual) {
          updatedChecklist[item] = checked ? "na" : "nao_testado";
        }
      });

      return {
        ...prev,
        device_is_off: checked,
        entry_checklist: updatedChecklist
      };
    });

    if (!checked) {
      setDeviceOffAgreed(false);
    }
  };

  const resetForm = () => {
    setForm({
      customer_id: null,
      customer_name: "", customer_phone: "", customer_cpf: "",
      device_brand: "iPhone", device_model: "", device_imei: "", device_color: "",
      device_condition: "", device_password: "", device_accessories: "",
      reported_defect: "", requested_service: "",
      store_id: "", estimated_price: "", estimated_completion: "",
      technician_id: "", terms_accepted: false, internal_notes: "",
      entry_checklist: {} as ChecklistData,
      device_is_off: false,
    });
    setSignatureData("");
    setDeviceOffAgreed(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (loading || isSubmitting.current) return;

    if (form.device_is_off && !deviceOffAgreed) {
      toast.error("O cliente deve concordar com o termo de entrada de aparelho desligado!");
      return;
    }

    isSubmitting.current = true;
    setLoading(true);

    try {
      const storeIdToUse = activeStoreId === "all" ? form.store_id || stores[0]?.id : activeStoreId;

      // Duplication check — 60 second window for same user + customer + device
      const sixtySecondsAgo = new Date(Date.now() - 60000).toISOString();
      const { data: recentOS } = await supabase
        .from("service_orders")
        .select("id")
        .eq("created_by", user.id)
        .eq("customer_name", form.customer_name)
        .eq("device_brand", form.device_brand)
        .eq("device_model", form.device_model)
        .gt("created_at", sixtySecondsAgo)
        .limit(1);

      if (recentOS && recentOS.length > 0) {
        toast.error("OS duplicada bloqueada! Uma OS idêntica foi criada há menos de 60 segundos.");
        isSubmitting.current = false;
        setLoading(false);
        return;
      }

      let resolvedCustomerId = form.customer_id || null;

      if (form.customer_name) {
        let query = supabase.from("customers" as any).select("id").eq("name", form.customer_name);
        if (form.customer_phone) query = query.eq("phone", form.customer_phone);
        if (form.customer_cpf) query = query.eq("cpf", form.customer_cpf);
        
        const { data: extCust } = await (query as any).limit(1).maybeSingle();
        
        if (extCust) {
          resolvedCustomerId = (extCust as any).id;
        } else if (!resolvedCustomerId) {
          const { data: newCust } = await (supabase.from("customers" as any).insert({
            name: form.customer_name,
            phone: form.customer_phone || null,
            cpf: form.customer_cpf || null,
            created_by: user.id,
            store_id: storeIdToUse,
          }).select("id") as any).maybeSingle();
          if (newCust) resolvedCustomerId = (newCust as any).id;
        }
      }

      const { error, data } = await supabase.from("service_orders").insert({
        customer_id: resolvedCustomerId,
        customer_name: form.customer_name,
        customer_phone: form.customer_phone || null,
        customer_cpf: form.customer_cpf || null,
        device_brand: form.device_brand,
        device_model: form.device_model,
        device_imei: form.device_imei || null,
        device_color: form.device_color || null,
        device_condition: form.device_condition || null,
        device_password: form.device_password || null,
        device_accessories: form.device_accessories || null,
        reported_defect: form.reported_defect,
        requested_service: form.requested_service,
        store_id: storeIdToUse,
        technician_id: resolveTechnicianIdOnCreate(form.technician_id),
        estimated_price: form.estimated_price ? parseFloat(form.estimated_price) : 0,
        estimated_completion: form.estimated_completion || null,
        device_is_off: form.device_is_off,
        entry_checklist: form.entry_checklist,
        terms_accepted: form.terms_accepted,
        terms_text: TERMS_TEXT,
        signature_data: signatureData || null,
        internal_notes: form.internal_notes || null,
        created_by: user.id,
        status: "open",
      } as any).select().single();

      if (error) { 
        toast.error("Erro ao criar OS: " + error.message); 
      } else { 
        toast.success("Ordem de Serviço criada!");
        if (!form.customer_phone || !form.customer_cpf) toast.warning(`Atenção: OS criada sem ${[!form.customer_phone && "telefone", !form.customer_cpf && "CPF"].filter(Boolean).join(" e ")} do cliente. Complete o cadastro para sair na nota.`);
        setDialogOpen(false); 
        resetForm(); 
        fetchData(); 
        logAction("CREATE_RECORD", "service_orders" as any, (data as any)?.id, null, form, storeIdToUse);
      }
    } catch (err: any) {
      toast.error("Erro inesperado: " + err.message);
    } finally {
      isSubmitting.current = false;
      setLoading(false);
    }
  };

  const confirmCompletedBy = async () => {
    const ask = completedByAsk;
    if (!ask) return;
    const { error } = await supabase.from("service_orders").update({ completed_by: ask.selected } as any).eq("id", ask.orderId);
    // Se o banco ainda não tem a coluna (migration pendente), segue sem registrar o concluinte
    if (error && !/completed_by/i.test(error.message)) {
      toast.error("Não foi possível registrar quem concluiu: " + error.message);
      return;
    }
    if (!error) setOrders((prev) => prev.map((o) => (o.id === ask.orderId ? ({ ...o, completed_by: ask.selected } as any) : o)));
    completedByConfirmed.current.add(ask.orderId);
    setCompletedByAsk(null);
    try {
      await updateStatus(ask.orderId, ask.newStatus, ask.oldStatus, ask.reason);
    } finally {
      completedByConfirmed.current.delete(ask.orderId);
    }
  };

  // Uma troca de status por OS de cada vez: o duplo toque (ou o clique repetido no popup) chegava a rodar a
  // entrega duas vezes ao mesmo tempo e lançava o recebimento em dobro. A trava precisa valer desde o
  // primeiro passo, antes das consultas, e solta ao terminar (as janelas de confirmação chamam de novo depois).
  const statusInFlight = useRef<Set<string>>(new Set());
  const updateStatus = async (orderId: string, newStatus: string, oldStatus: string, reason?: string) => {
    if (statusInFlight.current.has(orderId)) return;
    statusInFlight.current.add(orderId);
    try {
      await runUpdateStatus(orderId, newStatus, oldStatus, reason);
    } finally {
      statusInFlight.current.delete(orderId);
    }
  };

  const runUpdateStatus = async (orderId: string, newStatus: string, oldStatus: string, reason?: string) => {
    if (!user) return;
    if (newStatus === oldStatus) return;
    if (isSubmitting.current) return;

    // Quem concluiu o serviço: pergunta ao marcar Pronto (ou ao entregar direto, sem Pronto e sem concluinte).
    // Vendedor não define concluinte. Confirmado uma vez por passagem, para não perguntar de novo nas travas seguintes.
    if (userRole !== "vendedor" && !completedByConfirmed.current.has(orderId)) {
      const cur: any = orders.find((o) => o.id === orderId);
      const needs = newStatus === "ready" || (newStatus === "delivered" && oldStatus !== "ready" && cur && !cur.completed_by);
      if (needs) {
        setCompletedByAsk({ orderId, newStatus, oldStatus, reason, selected: cur?.completed_by || cur?.technician_id || user.id });
        return;
      }
    }

    // Persiste os campos de pagamento preenchidos no modal de detalhes antes de trocar
    // o status, para que os botões de status rápido (ex: "Entregue") não percam o
    // método de pagamento escolhido pelo técnico ao reler a OS do banco a seguir.
    if (detailOrder?.id === orderId) {
      const paymentUpdates: any = {};
      if (updateForm.payment_cash !== "") paymentUpdates.payment_cash = parseFloat(updateForm.payment_cash) || 0;
      if (updateForm.payment_card !== "") paymentUpdates.payment_card = parseFloat(updateForm.payment_card) || 0;
      if (updateForm.payment_pix !== "") paymentUpdates.payment_pix = parseFloat(updateForm.payment_pix) || 0;
      if (updateForm.payment_other !== "") paymentUpdates.payment_other = parseFloat(updateForm.payment_other) || 0;
      if (updateForm.payment_notes) paymentUpdates.payment_notes = updateForm.payment_notes;

      if (Object.keys(paymentUpdates).length > 0) {
        await supabase.from("service_orders").update(paymentUpdates).eq("id", orderId);
      }
    }

    const isLeavingDelivered = oldStatus === "delivered" && newStatus !== "delivered";

    // Governança profissional para reabrir/cancelar OS já entregue
    if (isLeavingDelivered) {
      if (!canReverseDelivered) {
        toast.error("Apenas Administradores ou Gerentes com permissão financeira podem reabrir ou cancelar uma OS já entregue.");
        return;
      }

      const { data: settledRows } = await supabase
        .from("commission_settlement_items" as any)
        .select("id")
        .eq("service_order_id", orderId)
        .limit(1);

      if (settledRows && settledRows.length > 0) {
        toast.error("Esta OS já possui comissão paga ao técnico e não pode ser reaberta ou cancelada.");
        return;
      }
    }

    if (newStatus === "delivered") {
      const { targetOrder, missing } = await checkMissingReceipts(orderId);

      // Trava de Valor Final obrigatório antes de fechar/entregar a OS
      const currentFinalPrice = Number(targetOrder?.final_price || 0);
      if (!currentFinalPrice || currentFinalPrice <= 0) {
        setFinalPriceRequiredOrder(targetOrder);
        setFinalPriceInputValue(targetOrder?.estimated_price ? String(targetOrder.estimated_price) : "");
        setFinalPricePendingStatus({ orderId, newStatus, oldStatus, reason });
        setFinalPriceRequiredOpen(true);
        isSubmitting.current = false;
        return;
      }

      // Trava profissional de Caixa Aberto obrigatório na loja antes da entrega
      const targetStoreId = targetOrder?.store_id || (activeStoreId !== "all" ? activeStoreId : null);
      if (currentFinalPrice > 0 && targetStoreId) {
        const { data: openRegs } = await supabase
          .from("cash_registers" as any)
          .select("id")
          .eq("store_id", targetStoreId)
          .eq("status", "open")
          .limit(1);

        if (!openRegs || openRegs.length === 0) {
          toast.error("Não há caixa aberto nesta loja! Abra o Caixa antes de finalizar/entregar a Ordem de Serviço.");
          isSubmitting.current = false;
          return;
        }
      }

      if (missing.length > 0 && !isAdmin) {
        // Bloqueio rigoroso: técnico/vendedor/gerente não pode entregar OS sem comprovantes
        setFinancialConfirmOrder(targetOrder);
        setFinancialMissingItems(missing);
        setFinancialConfirmOpen(true);
        isSubmitting.current = false;
        return;
      }
    }

    if ((newStatus === "delivered" || newStatus === "cancelled" || isLeavingDelivered) && !reason) {
      setPendingUpdate({ orderId, newStatus, oldStatus });
      setActionType("status");
      setJustification("");
      setJustDialogOpened(true);
      return;
    }
    
    isSubmitting.current = true;
    const priorReopenAt = await getLastReopenTimestamp(orderId);

    const updates: any = { status: newStatus };
    if (newStatus === "delivered") updates.delivered_at = new Date().toISOString();
    if (isLeavingDelivered) updates.delivered_at = null;
    if (newStatus === "ready") updates.completed_at = new Date().toISOString();

    const { data: updatedRows, error } = await supabase
      .from("service_orders")
      .update(updates)
      .eq("id", orderId)
      .select("id");

    if (error) { 
      toast.error("Erro ao atualizar status: " + error.message); 
      isSubmitting.current = false;
      return; 
    }

    if (!updatedRows || updatedRows.length === 0) {
      toast.error("Sem permissão para alterar o status desta OS.");
      isSubmitting.current = false;
      return;
    }

    const order = orders.find(o => o.id === orderId);
    if (order && (order as any).store_id) {
      triggerWebhook("os_status_changed", (order as any).store_id, {
        order_id: orderId,
        order_number: (order as any).order_number,
        customer: (order as any).customer_name,
        device: `${(order as any).device_brand} ${(order as any).device_model}`,
        old_status: oldStatus,
        new_status: newStatus,
      });
      logAction("UPDATE_OS_STATUS", "service_orders", orderId, { status: oldStatus }, { status: newStatus, reason }, (order as any).store_id);
    }

    await supabase.from("service_order_history").insert({
      service_order_id: orderId, old_status: oldStatus,
      new_status: newStatus, created_by: user.id, notes: reason || null,
    } as any);

    // Estorno financeiro automático ao tirar uma OS do status "delivered"
    if (isLeavingDelivered) {
      const { data: freshReopened } = await supabase.from("service_orders").select("*").eq("id", orderId).maybeSingle();
      const targetOs: any = freshReopened || order;
      if (targetOs && targetOs.store_id) {
        let refEntriesQ = supabase
          .from("cash_entries" as any)
          .select("id, cash_register_id, amount, payment_method")
          .eq("type", "entrada")
          .eq("reference_id", orderId);
        if (priorReopenAt) refEntriesQ = refEntriesQ.gt("created_at", priorReopenAt);

        let descEntriesQ = supabase
          .from("cash_entries" as any)
          .select("id, cash_register_id, amount, payment_method")
          .eq("type", "entrada")
          .eq("store_id", targetOs.store_id)
          .is("reference_id", null)
          .like("description", `OS #${targetOs.order_number} %`);
        if (priorReopenAt) descEntriesQ = descEntriesQ.gt("created_at", priorReopenAt);

        const [refEntriesRes, descEntriesRes] = await Promise.all([refEntriesQ, descEntriesQ]);
        const activeEntriesMap = new Map<string, any>();
        ((refEntriesRes.data as any[]) || []).forEach((e) => activeEntriesMap.set(e.id, e));
        ((descEntriesRes.data as any[]) || []).forEach((e) => activeEntriesMap.set(e.id, e));
        const activeEntries = Array.from(activeEntriesMap.values());

        let txQuery = supabase
          .from("transactions")
          .select("id, amount")
          .eq("type", "income")
          .eq("store_id", targetOs.store_id)
          .like("description", `OS #${targetOs.order_number} %`);
        if (priorReopenAt) txQuery = txQuery.gt("created_at", priorReopenAt);
        const { data: activeTxs } = await txQuery;

        if (activeEntries.length > 0) {
          const regIds = Array.from(new Set(activeEntries.map((e) => e.cash_register_id).filter(Boolean)));
          const { data: regsData } = regIds.length > 0
            ? await supabase.from("cash_registers" as any).select("id, status").in("id", regIds)
            : { data: [] as any[] };
          const regStatusMap = new Map<string, string>(((regsData as any[]) || []).map((r) => [r.id, r.status]));

          const openEntries = activeEntries.filter((e) => regStatusMap.get(e.cash_register_id) === "open");
          const openEntryIds = openEntries.map((e) => e.id);
          const openTotal = openEntries.reduce((sum, e) => sum + Number(e.amount || 0), 0);
          const closedEntries = activeEntries.filter((e) => regStatusMap.get(e.cash_register_id) !== "open");

          // 1. Entradas em caixa AINDA ABERTO: remove na origem (mesmo turno)
          if (openEntryIds.length > 0) {
            const { error: openDelError } = await supabase.from("cash_entries" as any).delete().in("id", openEntryIds);
            if (openDelError) {
              toast.error("Não foi possível estornar o lançamento do caixa aberto: " + openDelError.message);
              return;
            }
            if (activeTxs && activeTxs.length > 0 && closedEntries.length === 0) {
              const { error: txDelError } = await supabase.from("transactions").delete().in("id", activeTxs.map((t: any) => t.id));
              if (txDelError) toast.error("Não foi possível estornar o Financeiro: " + txDelError.message);
            }
            toast.info(`Lançamento da OS #${targetOs.order_number} estornado do caixa aberto.`);
          }

          // 2. Entradas em caixa JÁ FECHADO: preserva o caixa fechado intacto e estorna contabilmente
          if (closedEntries.length > 0) {
            const closedTotal = closedEntries.reduce((sum, e) => sum + Number(e.amount || 0), 0);
            // Pagamento dividido entre caixa aberto (já removido) e caixa fechado: a receita no Financeiro
            // continua inteira, então o estorno contábil cobre as duas partes.
            const accountingTotal = closedTotal + openTotal;
            const estornoDesc = `Estorno OS #${targetOs.order_number} (${newStatus === "cancelled" ? "Cancelada" : "Reaberta"}): ${reason || "Ajuste"}`;

            const { error: estornoError } = await supabase.from("transactions").insert({
              type: "expense_pj",
              category: "Estorno OS",
              amount: accountingTotal,
              net_amount: accountingTotal,
              description: estornoDesc,
              store_id: targetOs.store_id,
              created_by: user.id,
              expected_settlement_date: new Date().toISOString(),
              reconciled: true,
            });
            if (estornoError) {
              toast.error("Não foi possível registrar o estorno no Financeiro: " + estornoError.message);
              return;
            }

            const refundPhysical = window.confirm(
              `O pagamento original da OS #${targetOs.order_number} (${formatCurrency(closedTotal)}) pertence a um caixa JÁ FECHADO (preservado para auditoria).\n\nHouve devolução física desse valor saindo do caixa ABERTO de hoje?`
            );

            if (refundPhysical) {
              const { data: currentOpenRegs } = await supabase
                .from("cash_registers" as any)
                .select("id")
                .eq("store_id", targetOs.store_id)
                .eq("status", "open")
                .limit(1);

              if (currentOpenRegs && currentOpenRegs.length > 0) {
                const { error: refundError } = await supabase.from("cash_entries" as any).insert({
                  cash_register_id: (currentOpenRegs[0] as any).id,
                  store_id: targetOs.store_id,
                  type: "saida",
                  amount: closedTotal,
                  payment_method: closedEntries[0]?.payment_method || "dinheiro",
                  description: estornoDesc,
                  confirmed: true,
                  created_by: user.id,
                } as any);
                if (refundError) {
                  toast.error("Estorno contábil feito, mas a saída no caixa falhou: " + refundError.message);
                } else {
                  toast.info(`Saída de estorno (${formatCurrency(closedTotal)}) registrada no caixa aberto atual.`);
                }
              } else {
                toast.warning("Estorno contábil registrado no DRE, mas não há caixa aberto agora para lançar saída física da gaveta.");
              }
            } else {
              toast.info(`Estorno contábil da OS #${targetOs.order_number} registrado no Financeiro (caixa fechado preservado).`);
            }
          }
        } else if (activeTxs && activeTxs.length > 0) {
          const { error: txOnlyDelError } = await supabase.from("transactions").delete().in("id", activeTxs.map((t: any) => t.id));
          if (txOnlyDelError) toast.error("Não foi possível estornar o Financeiro: " + txOnlyDelError.message);
        }
      }
    }

    if (newStatus === "cancelled") {
      // Reverter peças vinculadas de volta para in_stock
      const { data: items } = await supabase
        .from("service_order_items" as any)
        .select("product_id")
        .eq("service_order_id", orderId);
      if (items && items.length > 0) {
        const prodIds = items.map((i: any) => i.product_id).filter(Boolean);
        if (prodIds.length > 0) {
          await supabase
            .from("products")
            .update({ status: "in_stock" })
            .in("id", prodIds)
            .eq("status", "sold");
        }
      }
    }

    if (newStatus === "delivered") {
      // Busca dados mais recentes diretamente do banco e avalia comprovantes
      const { targetOrder: freshTarget, missing: deliveryMissing } = await checkMissingReceipts(orderId);
      const order = freshTarget || orders.find(o => o.id === orderId);
      if (order && (order as any).store_id) {
        const o = order as any;
        const serviceName = o.requested_service || [o.device_brand, o.device_model].filter(Boolean).join(" ") || "Serviço";
        const clientName = o.customer_name || "Cliente";
        const desc = `OS #${o.order_number} — ${serviceName} (${clientName})`;

        // Pode auto-confirmar se não houver nenhuma pendência de comprovante
        const canAutoConfirm = deliveryMissing.length === 0;
        const lastReopenAt = await getLastReopenTimestamp(o.id);

        // Idempotência pós-reabertura: verifica separadamente entradas ativas no Caixa e receitas no DRE
        let existingCashQ = supabase
          .from("cash_entries" as any)
          .select("id")
          .eq("type", "entrada")
          .eq("reference_id", o.id);
        if (lastReopenAt) existingCashQ = existingCashQ.gt("created_at", lastReopenAt);
        const { data: existingCashByRef } = await existingCashQ.limit(1);

        let existingCashByDesc: any[] | null = null;
        if (!existingCashByRef || existingCashByRef.length === 0) {
          let descCashQ = supabase
            .from("cash_entries" as any)
            .select("id")
            .eq("type", "entrada")
            .eq("store_id", o.store_id)
            .like("description", `OS #${o.order_number} %`);
          if (lastReopenAt) descCashQ = descCashQ.gt("created_at", lastReopenAt);
          const resCashDesc = await descCashQ.limit(1);
          existingCashByDesc = resCashDesc.data as any[];
        }
        const hasActiveCashEntry = (existingCashByRef && existingCashByRef.length > 0) || (existingCashByDesc && existingCashByDesc.length > 0);

        let existingTxQ = supabase
          .from("transactions")
          .select("id")
          .eq("type", "income")
          .eq("store_id", o.store_id)
          .like("description", `OS #${o.order_number} %`);
        if (lastReopenAt) existingTxQ = existingTxQ.gt("created_at", lastReopenAt);
        const { data: existingTx } = await existingTxQ.limit(1);
        const hasActiveTx = Boolean(existingTx && existingTx.length > 0);

        if (!hasActiveCashEntry || !hasActiveTx) {
          const cash = Number(o.payment_cash || 0);
          const card = Number(o.payment_card || 0);
          const pix = Number(o.payment_pix || 0);
          const other = Number(o.payment_other || 0);

          // Busca a primeira conta cadastrada para a loja
          const { data: accounts } = await supabase
            .from("store_bank_accounts")
            .select("*")
            .eq("store_id", o.store_id);
          
          const account = accounts && accounts.length > 0 ? accounts[0] : null;
          const defaultAccountId = account?.id || null;
          
          if (cash === 0 && card === 0 && pix === 0 && other === 0) {
            const amount = Number(o.final_price || o.estimated_price || 0);
            if (amount > 0) {
              const defaultMethod = o.payment_method || "dinheiro";
              const isCash = defaultMethod === "dinheiro";
              if (!hasActiveCashEntry) {
                await createPendingCashEntry(o.store_id, user.id, amount, desc, defaultMethod, o.receipt_url || null, o.id, canAutoConfirm || isCash);
              }
              if (!hasActiveTx) {
                await supabase.from("transactions").insert({
                  type: "income",
                  category: "Manutenção",
                  amount,
                  net_amount: amount,
                  description: `${desc} [${defaultMethod.toUpperCase()}]`,
                  store_id: o.store_id,
                  created_by: user.id,
                  expected_settlement_date: new Date().toISOString(),
                  reconciled: canAutoConfirm || isCash,
                });
              }
            }
          } else {
            if (cash > 0) {
              if (!hasActiveCashEntry) {
                await createPendingCashEntry(o.store_id, user.id, cash, desc, "dinheiro", o.receipt_url || null, o.id, true);
              }
              if (!hasActiveTx) {
                await supabase.from("transactions").insert({
                  type: "income",
                  category: "Manutenção",
                  amount: cash,
                  net_amount: cash,
                  description: `${desc} [Dinheiro]`,
                  store_id: o.store_id,
                  created_by: user.id,
                  expected_settlement_date: new Date().toISOString(),
                  reconciled: true,
                });
              }
            }
            if (card > 0) {
              if (!hasActiveCashEntry) {
                await createPendingCashEntry(o.store_id, user.id, card, desc, "cartao_credito", o.receipt_url || null, o.id, canAutoConfirm);
              }
              if (!hasActiveTx) {
                const fee = Number(account?.credit_fee_percent) || 0;
                const days = Number(account?.credit_settlement_days) || 30;
                const expectedDate = new Date();
                expectedDate.setDate(expectedDate.getDate() + days);
                await supabase.from("transactions").insert({
                  type: "income",
                  category: "Manutenção",
                  amount: card,
                  net_amount: card - (card * (fee / 100)),
                  description: `${desc} [Cartão]`,
                  store_id: o.store_id,
                  created_by: user.id,
                  destination_account_id: defaultAccountId,
                  expected_settlement_date: expectedDate.toISOString(),
                  reconciled: canAutoConfirm,
                });
              }
            }
            if (pix > 0) {
              if (!hasActiveCashEntry) {
                await createPendingCashEntry(o.store_id, user.id, pix, desc, "pix", o.receipt_url || null, o.id, canAutoConfirm);
              }
              if (!hasActiveTx) {
                const fee = Number(account?.pix_fee_percent) || 0;
                const days = Number(account?.pix_settlement_days) || 0;
                const expectedDate = new Date();
                expectedDate.setDate(expectedDate.getDate() + days);
                await supabase.from("transactions").insert({
                  type: "income",
                  category: "Manutenção",
                  amount: pix,
                  net_amount: pix - (pix * (fee / 100)),
                  description: `${desc} [PIX]`,
                  store_id: o.store_id,
                  created_by: user.id,
                  destination_account_id: defaultAccountId,
                  expected_settlement_date: expectedDate.toISOString(),
                  reconciled: canAutoConfirm,
                });
              }
            }
            if (other > 0) {
              if (!hasActiveCashEntry) {
                await createPendingCashEntry(o.store_id, user.id, other, desc, "outro", o.receipt_url || null, o.id, canAutoConfirm);
              }
              if (!hasActiveTx) {
                await supabase.from("transactions").insert({
                  type: "income",
                  category: "Manutenção",
                  amount: other,
                  net_amount: other,
                  description: `${desc} [Outro]`,
                  store_id: o.store_id,
                  created_by: user.id,
                  destination_account_id: defaultAccountId,
                  expected_settlement_date: new Date().toISOString(),
                  reconciled: canAutoConfirm,
                });
              }
            }
          }
        }

        if (canAutoConfirm) {
          toast.success("OS entregue e confirmada no financeiro com comprovantes anexados!");
        } else {
          toast.error("⚠️ OS Finalizada! Falta confirmar no financeiro (Caixa) as Transações referentes a esse serviço.");
          setPendingFinancialOSIds(prev => new Set(prev).add(orderId));
          setPendingFinancialOSNumbers(prev => new Set(prev).add(Number(o.order_number)));
        }
      }
    }

    toast.success(`Status: ${statusConfig[newStatus]?.label}`);
    fetchData();
    if (detailOrder?.id === orderId) setDetailOrder({ ...detailOrder, status: newStatus });
    
    // Pequeno atraso para liberar o botão, evitando multi-clicks
    setTimeout(() => {
      isSubmitting.current = false;
    }, 1000);
  };

  const handleUpdateService = async () => {
    if (!user || !detailOrder) return;
    if (!updateForm.justification) { toast.error("Informe o motivo da alteração!"); return; }
    setLoading(true);

    const isVendedor = userRole === "vendedor";
    const updates: any = {};
    if (updateForm.final_price) updates.final_price = parseFloat(updateForm.final_price);

    // Trava: uma OS já entregue nunca pode ficar com Valor Final zerado/negativo,
    // pois isso zera o lucro apurado na liquidação de comissão do técnico.
    if (detailOrder.status === "delivered" && updates.final_price !== undefined && updates.final_price <= 0) {
      toast.error("O Valor Final de uma OS já entregue não pode ser zero. Ajuste o valor antes de salvar.");
      setLoading(false);
      return;
    }

    // Vendedor não pode alterar técnico, checklist nem garantia
    if (!isVendedor) {
      const techResolution = resolveTechnicianIdOnUpdate(updateForm.technician_id, detailOrder.technician_id);
      if (techResolution.shouldUpdate) {
        updates.technician_id = techResolution.value;
      }
      updates.exit_checklist = updateForm.exit_checklist;
      if (updateForm.warranty_end_date) updates.warranty_end_date = new Date(updateForm.warranty_end_date).toISOString();
    }

    if (updateForm.payment_cash !== "") updates.payment_cash = parseFloat(updateForm.payment_cash) || 0;
    if (updateForm.payment_card !== "") updates.payment_card = parseFloat(updateForm.payment_card) || 0;
    if (updateForm.payment_pix !== "") updates.payment_pix = parseFloat(updateForm.payment_pix) || 0;
    if (updateForm.payment_other !== "") updates.payment_other = parseFloat(updateForm.payment_other) || 0;
    if (updateForm.payment_notes) updates.payment_notes = updateForm.payment_notes;
    // Serviços executados e desconto (vão para o PDF e o link do cliente)
    const services = cleanServiceRows(updateForm.services);
    const discount = Math.max(0, parseFloat(updateForm.discount_amount) || 0);
    if (JSON.stringify(services) !== JSON.stringify(performedServices(detailOrder))) {
      updates.services_performed = services;
      updates.service_performed = services.map((s) => s.description).join("\n") || null;
    }
    if (discount !== (Number(detailOrder.discount_amount) || 0)) updates.discount_amount = discount;
    
    updates.receipt_url = existingReceiptUrl;

    const filesToUpload = receiptFiles.length > 0 ? receiptFiles : (receiptFile ? [receiptFile] : []);
    if (filesToUpload.length > 0) {
      const uploadedUrls: string[] = [];
      for (const f of filesToUpload) {
        const url = await uploadReceipt(f);
        if (url) uploadedUrls.push(url);
      }
      if (uploadedUrls.length > 0) {
        const existingList = parseReceiptUrls(existingReceiptUrl);
        const combined = [...existingList, ...uploadedUrls];
        updates.receipt_url = combined.length === 1 ? combined[0] : JSON.stringify(combined);
      }
    }

    const { data: updatedRows, error } = await supabase
      .from("service_orders")
      .update(updates)
      .eq("id", detailOrder.id)
      .select("id");

    if (error) { 
      toast.error(error.message); 
      setLoading(false);
      return;
    }

    if (!updatedRows || updatedRows.length === 0) {
      toast.error("Sem permissão para atualizar esta OS ou nenhuma linha foi modificada.");
      setLoading(false);
      return;
    }

    toast.success("Serviço atualizado!");
      if (detailOrder.status === "delivered") {
        const finalReceiptUrl = updates.receipt_url || detailOrder.receipt_url || null;
        const finalCash = updates.payment_cash !== undefined ? updates.payment_cash : Number(detailOrder.payment_cash || 0);
        const finalCard = updates.payment_card !== undefined ? updates.payment_card : Number(detailOrder.payment_card || 0);
        const finalPix = updates.payment_pix !== undefined ? updates.payment_pix : Number(detailOrder.payment_pix || 0);
        const finalOther = updates.payment_other !== undefined ? updates.payment_other : Number(detailOrder.payment_other || 0);
        const finalPriceVal = updates.final_price !== undefined ? updates.final_price : Number(detailOrder.final_price || detailOrder.estimated_price || 0);

        const hasReceipt = Boolean(finalReceiptUrl);
        const isCashOnly = finalCash > 0 && finalCard === 0 && finalPix === 0 && finalOther === 0;
        const canConfirmService = hasReceipt || isCashOnly;

        const lastReopenAt = await getLastReopenTimestamp(detailOrder.id);
        let existingEntriesQ = supabase
          .from("cash_entries" as any)
          .select("id, payment_method, amount, cash_register_id")
          .eq("type", "entrada")
          .eq("reference_id", detailOrder.id);
        if (lastReopenAt) existingEntriesQ = existingEntriesQ.gt("created_at", lastReopenAt);
        const { data: existingEntriesByRef } = await existingEntriesQ;

        let existingEntriesByDesc: any[] | null = null;
        if (!existingEntriesByRef || existingEntriesByRef.length === 0) {
          let descQ = supabase
            .from("cash_entries" as any)
            .select("id, payment_method, amount, cash_register_id")
            .eq("type", "entrada")
            .eq("store_id", detailOrder.store_id)
            .like("description", `OS #${detailOrder.order_number} %`);
          if (lastReopenAt) descQ = descQ.gt("created_at", lastReopenAt);
          const resDesc = await descQ;
          existingEntriesByDesc = resDesc.data as any[];
        }
        const hasExistingEntries = (existingEntriesByRef && existingEntriesByRef.length > 0) || (existingEntriesByDesc && existingEntriesByDesc.length > 0);

        const serviceName = detailOrder.requested_service || [detailOrder.device_brand, detailOrder.device_model].filter(Boolean).join(" ") || "Serviço";
        const clientName = detailOrder.customer_name || "Cliente";
        const desc = `OS #${detailOrder.order_number} — ${serviceName} (${clientName})`;

        if (!hasExistingEntries) {
          if (finalCash === 0 && finalCard === 0 && finalPix === 0 && finalOther === 0) {
            if (finalPriceVal > 0) {
              const defMethod = detailOrder.payment_method || "dinheiro";
              const isCash = defMethod === "dinheiro";
              await createPendingCashEntry(detailOrder.store_id, user.id, finalPriceVal, desc, defMethod, finalReceiptUrl, detailOrder.id, canConfirmService || isCash);
            }
          } else {
            if (finalCash > 0) {
              await createPendingCashEntry(detailOrder.store_id, user.id, finalCash, desc, "dinheiro", finalReceiptUrl, detailOrder.id, true);
            }
            if (finalCard > 0) {
              await createPendingCashEntry(detailOrder.store_id, user.id, finalCard, desc, "cartao_credito", finalReceiptUrl, detailOrder.id, canConfirmService);
            }
            if (finalPix > 0) {
              await createPendingCashEntry(detailOrder.store_id, user.id, finalPix, desc, "pix", finalReceiptUrl, detailOrder.id, canConfirmService);
            }
            if (finalOther > 0) {
              await createPendingCashEntry(detailOrder.store_id, user.id, finalOther, desc, "outro", finalReceiptUrl, detailOrder.id, canConfirmService);
            }
          }
        } else {
          const entryUpdatePayload: any = {};
          if (finalReceiptUrl) entryUpdatePayload.receipt_url = finalReceiptUrl;
          if (canConfirmService) entryUpdatePayload.confirmed = true;

          // Reconcilia método/valor do lançamento já existente no caixa quando o
          // técnico corrige a forma de pagamento de uma OS já entregue (ex: tinha
          // lançado em "dinheiro" por engano e corrigiu para "pix"). Só reconcilia
          // automaticamente o caso simples de um único lançamento/método; casos com
          // múltiplos lançamentos ou caixa já fechado exigem correção manual de um
          // administrador para não corromper um caixa já fechado/conferido.
          const targetEntries: any[] = (existingEntriesByRef && existingEntriesByRef.length > 0)
            ? existingEntriesByRef
            : (existingEntriesByDesc || []);

          if (targetEntries.length === 1) {
            const entry = targetEntries[0];
            const newSplit: Record<string, number> = {
              dinheiro: finalCash, cartao_credito: finalCard, pix: finalPix, outro: finalOther,
            };
            const nonZeroMethods = Object.entries(newSplit).filter(([, v]) => v > 0);

            if (nonZeroMethods.length === 1) {
              const [newMethod, newAmount] = nonZeroMethods[0];
              const methodChanged = entry.payment_method !== newMethod;
              const amountChanged = Number(entry.amount) !== Number(newAmount);

              if (methodChanged || amountChanged) {
                const { data: regData } = entry.cash_register_id
                  ? await supabase.from("cash_registers" as any).select("status").eq("id", entry.cash_register_id).maybeSingle()
                  : { data: null as any };
                const registerOpen = (regData as any)?.status === "open";

                if (registerOpen) {
                  await supabase.from("cash_entries" as any).update({ payment_method: newMethod, amount: newAmount }).eq("id", entry.id);
                  if (methodChanged) {
                    toast.success(`Lançamento do caixa corrigido de "${entry.payment_method}" para "${newMethod}".`);
                  }
                } else {
                  toast.warning("O método de pagamento mudou, mas o caixa desse lançamento já está fechado. Peça a um administrador para corrigir manualmente na tela de Caixa.");
                }
              }
            }
          } else if (targetEntries.length > 1) {
            const oldTotal = targetEntries.reduce((sum, e) => sum + Number(e.amount || 0), 0);
            const newTotal = finalCash + finalCard + finalPix + finalOther;
            if (Math.abs(oldTotal - newTotal) > 0.01) {
              toast.warning("O pagamento dessa OS está dividido em mais de um lançamento no caixa — ajuste manualmente na tela de Caixa se o método ou valor mudou.");
            }
          }

          if (Object.keys(entryUpdatePayload).length > 0) {
            let updRef = supabase.from("cash_entries" as any).update(entryUpdatePayload).eq("type", "entrada").eq("reference_id", detailOrder.id);
            if (lastReopenAt) updRef = updRef.gt("created_at", lastReopenAt);
            await updRef;

            let updDesc = supabase.from("cash_entries" as any).update(entryUpdatePayload).eq("type", "entrada").eq("store_id", detailOrder.store_id).like("description", `OS #${detailOrder.order_number} %`);
            if (lastReopenAt) updDesc = updDesc.gt("created_at", lastReopenAt);
            await updDesc;
          }
        }

        if (canConfirmService) {
          let updTx = supabase
            .from("transactions")
            .update({ reconciled: true })
            .eq("type", "income")
            .eq("store_id", detailOrder.store_id)
            .like("description", `OS #${detailOrder.order_number} %`);
          if (lastReopenAt) updTx = updTx.gt("created_at", lastReopenAt);
          await updTx;
          toast.success("Comprovantes atualizados e confirmados no Caixa!");
        }
      }
      const updated = { ...detailOrder, ...updates };
      setDetailOrder(updated);
      fetchData();
      logAction("UPDATE_RECORD", "service_orders", detailOrder.id, null, { ...updates, justification: updateForm.justification }, detailOrder.store_id);
    setLoading(false);
  };

  const handleDeleteOS = async (id: string, reason: string) => {
    setLoading(true);
    try {
      const receiptUrl = detailOrder?.receipt_url;

      // 1. Invocar RPC atômica cancel_service_order
      const { error } = await supabase.rpc("cancel_service_order" as any, {
        p_service_order_id: id,
        p_reason: reason,
      });

      if (error) {
        if (error.message?.includes("OS_COMMISSION_ALREADY_SETTLED")) {
          toast.error("Esta OS possui comissão liquidada (OS_COMMISSION_ALREADY_SETTLED) e não pode ser cancelada/excluída.");
        } else {
          toast.error("Erro ao excluir: " + error.message);
        }
        return;
      }

      // 2. Limpeza de storage de comprovante SOMENTE APÓS sucesso da RPC
      if (receiptUrl) {
        try {
          const path = receiptUrl.split("/comprovantes/")[1];
          if (path) await supabase.storage.from("comprovantes").remove([path]);
        } catch (storageErr) {
          console.warn("Aviso: falha não bloqueante ao remover comprovante do storage:", storageErr);
        }
      }

      toast.success("Ordem de Serviço removida!");
      setDetailOrder(null);
      fetchData();
      logAction("DELETE_RECORD", "service_orders", id, null, { reason }, activeStoreId);
    } catch (err: any) {
      toast.error("Erro ao excluir: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleWaiveCommission = async (order: any, reason?: string) => {
    if (!user || !order) return;
    const isCurrentlyWaived = isOSCommissionWaived(order);
    const newWaived = !isCurrentlyWaived;
    setLoading(true);

    try {
      const currentNotes = order.internal_notes || "";
      let newNotes = currentNotes;
      if (newWaived) {
        const tag = `[COMISSAO_ANULADA: ${reason || "Cancelada pela gestão"}]`;
        newNotes = currentNotes ? `${currentNotes}\n${tag}` : tag;
      } else {
        newNotes = currentNotes.replace(/\[COMISSAO_ANULADA:.*?\]\n?/g, "").trim();
      }

      const updates: any = { internal_notes: newNotes, updated_at: new Date().toISOString() };

      const { error } = await supabase
        .from("service_orders")
        .update(updates)
        .eq("id", order.id);

      if (error) throw error;

      await supabase.from("service_order_history").insert({
        service_order_id: order.id,
        old_status: order.status,
        new_status: order.status,
        created_by: user.id,
        notes: newWaived ? `Comissão do técnico anulada. Motivo: ${reason || "Não informado"}` : "Comissão do técnico reativada",
      } as any);

      logAction("UPDATE_RECORD", "service_orders", order.id, null, {
        action: newWaived ? "WAIVE_COMMISSION" : "RESTORE_COMMISSION",
        order_number: order.order_number,
        technician_id: order.technician_id,
        reason,
      }, order.store_id);

      toast.success(newWaived ? `Comissão da OS #${order.order_number} anulada!` : `Comissão da OS #${order.order_number} reativada!`);
      if (detailOrder?.id === order.id) {
        setDetailOrder((prev: any) => ({ ...prev, ...updates }));
      }
      fetchData();
    } catch (err: any) {
      toast.error("Erro ao alterar comissão: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleMoveStore = async (newStoreId: string, reason: string) => {
    if (!detailOrder) return;
    setLoading(true);
    const { error } = await supabase.from("service_orders").update({ store_id: newStoreId } as any).eq("id", detailOrder.id);
    if (error) {
      toast.error("Erro ao mover OS: " + error.message);
    } else {
      toast.success("OS movida para a nova unidade!");
      setDetailOrder({ ...detailOrder, store_id: newStoreId });
      fetchData();
      logAction("TRANSFER_STOCK" as any, "service_orders", detailOrder.id, { from: detailOrder.store_id }, { to: newStoreId, reason }, activeStoreId);
    }
    setLoading(false);
  };

  const handleExportPdf = async (rawOrder: any) => {
    setPdfLoading(true);
    try {
      const order = await withCustomerData(rawOrder);
      const storeObj = stores.find(s => s.id === order.store_id) ?? { name: "Assistência Técnica" };
      const techName = profileMap.get(order.technician_id) ?? "";
      const publicUrl = getPublicUrl(order.id);
      const doc = await generateOSPdf(order, storeObj, techName, publicUrl, await loadOsPdfItems(order.id), await loadEntryPhotos(order.id));
      const orderNum = order.order_number ?? order.id?.slice(0, 8) ?? "OS";
      saveAndOpenPdf(doc, `OS-${orderNum}.pdf`, true);
      toast.success("PDF gerado!");
    } catch (err) {
      toast.error("Erro ao gerar PDF.");
    }
    setPdfLoading(false);
  };

  const handleExportThermal = async (rawOrder: any) => {
    setPdfLoading(true);
    try {
      const order = await withCustomerData(rawOrder);
      const storeObj = stores.find(s => s.id === order.store_id) ?? { name: "Assistência Técnica" };
      const techName = profileMap.get(order.technician_id) ?? "";
      const publicUrl = getPublicUrl(order.id);
      const doc = await generateThermalPdf(order, storeObj, techName, publicUrl, await loadOsPdfItems(order.id));
      const orderNum = order.order_number ?? order.id?.slice(0, 8) ?? "Cupom";
      saveAndOpenPdf(doc, `OS-Cupom-${orderNum}.pdf`, true);
      toast.success("Cupom gerado (80mm)!");
    } catch (err) { toast.error("Erro ao gerar cupom termal."); }
    setPdfLoading(false);
  };

  const handleSendWhatsApp = async (rawOrder: any) => {
    setPdfLoading(true);
    try {
      const order = await withCustomerData(rawOrder);
      if (!order.customer_phone) { toast.error("Cliente sem telefone cadastrado!"); setPdfLoading(false); return; }
      const storeObj = stores.find(s => s.id === order.store_id) ?? { name: "Assistência Técnica" };
      const techName = profileMap.get(order.technician_id) ?? "";
      const publicUrl = getPublicUrl(order.id);
      const doc = await generateOSPdf(order, storeObj, techName, publicUrl, await loadOsPdfItems(order.id), await loadEntryPhotos(order.id));

      // Faz upload do PDF para o Supabase Storage e compartilha o link
      const pdfBlob = doc.output("blob");
      const fileName = `os-${order.order_number}-${Date.now()}.pdf`;
      const storePrefix = order.store_id || activeStoreId || "geral";
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from("comprovantes").upload(`${storePrefix}/os-pdfs/${fileName}`, pdfBlob, { upsert: true, contentType: "application/pdf" });

      let shareUrl = publicUrl;
      if (!uploadError && uploadData) {
        shareUrl = await getSignedComprovanteUrl(uploadData.path, 60 * 60 * 24 * 7); // 7 dias
      }

      const phone = order.customer_phone.replace(/\D/g, "");
      const msg = encodeURIComponent(
        `Olá ${order.customer_name}! 👋\n\nSua Ordem de Serviço #${order.order_number} está com status: *${statusConfig[order.status]?.label}*.\n\n📄 Acesse sua OS completa:\n${shareUrl}\n\n_${storeObj.name}_`
      );
      window.open(`https://wa.me/55${phone}?text=${msg}`, "_blank");
      toast.success("WhatsApp aberto!");
    } catch (err) {
      toast.error("Erro ao preparar envio");
    }
    setPdfLoading(false);
  };

  const handleDuplicateOS = (order: any) => {
    if (!order) return;

    const isPattern = typeof order.device_password === "string" && order.device_password.startsWith("Padrão: ");
    if (isPattern) {
      setPasswordType("pattern");
    } else {
      setPasswordType("text");
    }

    const priceToUse = order.final_price 
      ? String(order.final_price) 
      : order.estimated_price 
        ? String(order.estimated_price) 
        : "";

    setForm({
      customer_id: order.customer_id || null,
      customer_name: order.customer_name || "",
      customer_phone: order.customer_phone || "",
      customer_cpf: order.customer_cpf || "",
      device_brand: order.device_brand || "iPhone",
      device_model: order.device_model || "",
      device_imei: order.device_imei || "",
      device_color: order.device_color || "",
      device_condition: order.device_condition || "",
      device_password: order.device_password || "",
      device_accessories: order.device_accessories || "",
      reported_defect: order.reported_defect || "",
      requested_service: order.requested_service || "",
      store_id: order.store_id || (activeStoreId !== "all" ? activeStoreId : ""),
      estimated_price: priceToUse,
      estimated_completion: "",
      technician_id: order.technician_id || "",
      terms_accepted: order.terms_accepted || false,
      internal_notes: order.internal_notes 
        ? `[Duplicada da OS #${order.order_number}] ${order.internal_notes}` 
        : `[Duplicada da OS #${order.order_number}]`,
      entry_checklist: order.entry_checklist || ({} as ChecklistData),
      device_is_off: !!order.device_is_off,
    });

    if (order.device_is_off) {
      setDeviceOffAgreed(true);
    } else {
      setDeviceOffAgreed(false);
    }

    setDetailOrder(null);
    setDialogOpen(true);
    toast.info(`Dados da OS #${order.order_number} duplicados no formulário. Revise os campos e confirme para gerar a nova OS/Orçamento.`);
  };

  const filtered = orders.filter((o: any) => {
    // Filtro por Técnico / Minhas OS
    if (onlyMyOrders && user?.id) {
      if (o.technician_id !== user.id) return false;
    } else if (filterTechnicianId !== "all") {
      if (filterTechnicianId === "unassigned") {
        if (o.technician_id) return false;
      } else if (o.technician_id !== filterTechnicianId) {
        return false;
      }
    }

    // Filtro por data
    if (filterStartDate) {
      const start = new Date(filterStartDate + "T00:00:00");
      const orderDate = new Date(o.created_at);
      if (orderDate < start) return false;
    }
    if (filterEndDate) {
      const end = new Date(filterEndDate + "T23:59:59");
      const orderDate = new Date(o.created_at);
      if (orderDate > end) return false;
    }

    const q = search.toLowerCase();
    const match = (o.customer_name?.toLowerCase() || "").includes(q) ||
      (o.device_imei && o.device_imei.includes(search)) ||
      (o.device_model && o.device_model.toLowerCase().includes(q)) ||
      String(o.order_number).includes(search);
    
    return match && (filterStatus === "all" || o.status === filterStatus);
  });

  const statusCounts = orders.reduce((acc: any, o: any) => {
    acc[o.status] = (acc[o.status] || 0) + 1; return acc;
  }, {} as Record<string, number>);

  // Preenche updateForm quando abre o detail
  const openDetail = (order: any) => {
    setDetailOrder(order);
    setReceiptFile(null);
    setReceiptFiles([]);
    setExistingReceiptUrl(order.receipt_url || null);
    setUpdateForm({
      final_price: order.final_price ? String(order.final_price) : "",
      technician_id: order.technician_id ?? "none",
      payment_cash: order.payment_cash ? String(order.payment_cash) : "",
      payment_card: order.payment_card ? String(order.payment_card) : "",
      payment_pix: order.payment_pix ? String(order.payment_pix) : "",
      payment_other: order.payment_other ? String(order.payment_other) : "",
      payment_notes: order.payment_notes ?? "",
      exit_checklist: (order.exit_checklist as ChecklistData) || {},
      warranty_end_date: order.warranty_end_date ? new Date(order.warranty_end_date).toISOString().split('T')[0] : "",
      services: performedServices(order).map((s) => ({ description: s.description, price: s.price === null ? "" : String(s.price) })),
      discount_amount: Number(order.discount_amount) > 0 ? String(order.discount_amount) : "",
      justification: "",
    });
  };

  // Suporte a abertura automática de OS via link direto (?openOs=ID ou ?id=ID)
  const [searchParams, setSearchParams] = useSearchParams();
  const openOsParam = searchParams.get("openOs") || searchParams.get("id");

  // Nova OS vinda do CRM (?novaOs=1&cliente=&nome=&telefone=&servico=): só pré-preenche o formulário.
  // A gravação da OS continua igual; o CRM liga a OS ao negócio sozinho depois (pelo cliente/telefone).
  useEffect(() => {
    if (searchParams.get("novaOs") !== "1") return;
    const p = (k: string) => (searchParams.get(k) ?? "").slice(0, 200);
    setForm((prev) => ({
      ...prev,
      customer_id: /^[0-9a-f-]{36}$/i.test(p("cliente")) ? p("cliente") : prev.customer_id,
      customer_name: p("nome") || prev.customer_name,
      customer_phone: p("telefone") || prev.customer_phone,
      // o assunto do negócio ("troca de tela do iPhone 12") vai para o defeito relatado (texto livre);
      // o serviço é uma lista fixa e fica para o atendente escolher
      reported_defect: p("servico") || prev.reported_defect,
    }));
    setDialogOpen(true);
    const next = new URLSearchParams(searchParams);
    for (const k of ["novaOs", "cliente", "nome", "telefone", "servico"]) next.delete(k);
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (!openOsParam) return;

    // 1. Tenta encontrar na lista já carregada
    const localMatch = orders.find(
      (o) => o.id === openOsParam || String(o.order_number) === openOsParam
    );
    if (localMatch) {
      openDetail(localMatch);
      return;
    }

    // 2. Se não estiver na lista local (filtro de loja/status), busca direto no banco
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(openOsParam);
    let q = supabase.from("service_orders").select("*");
    if (isUuid) {
      q = q.eq("id", openOsParam);
    } else {
      q = q.eq("order_number", Number(openOsParam));
    }

    q.single().then(({ data, error }) => {
      if (data && !error) {
        openDetail(data);
      }
    });
  }, [openOsParam, orders]);

  const totalPaid = (o: any) =>
    (Number(o?.payment_cash) || 0) + (Number(o?.payment_card) || 0) +
    (Number(o?.payment_pix) || 0) + (Number(o?.payment_other) || 0);

  return (
    <div className="space-y-4">
      {/* Hidden file inputs */}
      <input ref={fileInputRef} type="file" multiple accept="image/*,application/pdf" className="hidden"
        onChange={e => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) {
            setReceiptFiles(prev => [...prev, ...files]);
            setReceiptFile(files[0]);
          }
          e.target.value = "";
        }} />
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={e => {
          if (e.target.files?.[0]) {
            setReceiptFiles(prev => [...prev, e.target.files![0]]);
            setReceiptFile(e.target.files[0]);
          }
          e.target.value = "";
        }} />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl md:text-3xl font-bold tracking-tight">Ordens de Serviço</h1>
          <p className="text-muted-foreground text-sm mt-0.5">{orders.length} ordens registradas</p>
        </div>
        {isAdmin && (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <Store className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Select value={activeStoreId} onValueChange={(v) => {
              setActiveStoreId(v);
              const s = stores.find(s => s.id === v);
              window.dispatchEvent(new CustomEvent("store-changed", { detail: { id: v, name: s?.name || "Todas as lojas" } }));
            }}>
              <SelectTrigger className="w-full sm:w-[180px] h-10 sm:h-9">
                <SelectValue placeholder="Selecionar Loja" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as Lojas</SelectItem>
                {stores.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <OSFormModal
          dialogOpen={dialogOpen}
          setDialogOpen={setDialogOpen}
          resetForm={resetForm}
          handleSubmit={handleSubmit}
          form={form}
          setForm={setForm}
          passwordType={passwordType}
          setPasswordType={setPasswordType}
          setPatternImageData={setPatternImageData}
          handleDeviceOffChange={handleDeviceOffChange}
          activeStoreId={activeStoreId}
          stores={stores}
          profiles={profiles}
          signatureData={signatureData}
          setSignatureData={setSignatureData}
          deviceOffAgreed={deviceOffAgreed}
          setDeviceOffAgreed={setDeviceOffAgreed}
          loading={loading}
          isSubmitting={isSubmitting.current}
        />
      </div>

      {/* Filtro Técnico / Minhas OS */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center rounded-lg border border-border/70 p-0.5 bg-muted/30">
          <Button 
            type="button"
            variant={onlyMyOrders ? "default" : "ghost"}
            size="sm"
            className={`h-7 px-3 text-xs rounded-md ${onlyMyOrders ? "font-semibold shadow-xs" : "text-muted-foreground"}`}
            onClick={() => {
              setOnlyMyOrders(true);
              setFilterTechnicianId("all");
            }}
          >
            Minhas OS ({orders.filter(o => o.technician_id === user?.id).length})
          </Button>
          <Button 
            type="button"
            variant={!onlyMyOrders && filterTechnicianId === "all" ? "default" : "ghost"}
            size="sm"
            className={`h-7 px-3 text-xs rounded-md ${!onlyMyOrders && filterTechnicianId === "all" ? "font-semibold shadow-xs" : "text-muted-foreground"}`}
            onClick={() => {
              setOnlyMyOrders(false);
              setFilterTechnicianId("all");
            }}
          >
            Todas as OS ({orders.length})
          </Button>
        </div>

        {(isAdmin || userRole === "gerente" || !onlyMyOrders) && (
          <div className="w-full sm:w-[180px]">
            <Select 
              value={filterTechnicianId} 
              onValueChange={(v) => {
                setFilterTechnicianId(v);
                setOnlyMyOrders(false);
              }}
            >
              <SelectTrigger className="h-8 text-xs bg-card border-border/70">
                <SelectValue placeholder="Filtrar por técnico" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os técnicos</SelectItem>
                <SelectItem value="unassigned">Sem técnico atribuído</SelectItem>
                {profiles.map((p) => (
                  <SelectItem key={p.user_id} value={p.user_id}>
                    {p.display_name || "Técnico"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* Status chips com rolagem suave e pílulas táteis */}
      <div className="flex gap-1.5 sm:gap-2 overflow-x-auto pb-1.5 scrollbar-none touch-pan-x scroll-smooth">
        <Button 
          variant={filterStatus === "all" ? "default" : "outline"}
          className={`h-8 px-3.5 text-xs shrink-0 rounded-full active:scale-95 transition-all ${filterStatus === "all" ? "font-semibold shadow-sm" : "border-border/70 hover:bg-muted text-muted-foreground"}`} 
          onClick={() => setFilterStatus("all")}
        >
          Todas <span className="ml-1.5 text-[10px] opacity-80 font-mono">({orders.length})</span>
        </Button>
        {allStatuses.filter((s) => statusCounts[s]).map((s) => (
          <Button 
            key={s} 
            variant={filterStatus === s ? "default" : "outline"}
            className={`h-8 px-3.5 text-xs shrink-0 rounded-full active:scale-95 transition-all ${filterStatus === s ? "font-semibold shadow-sm" : "border-border/70 hover:bg-muted text-muted-foreground"}`} 
            onClick={() => setFilterStatus(s)}
          >
            {statusConfig[s].label} <span className="ml-1.5 text-[10px] opacity-80 font-mono">({statusCounts[s]})</span>
          </Button>
        ))}
      </div>

      {/* Search + Date Filter */}
      <div className="flex gap-2 w-full flex-wrap items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome, IMEI, modelo ou nº da OS..." className="pl-9 h-10" />
        </div>
        <div className="flex w-full items-center gap-1.5 sm:w-auto sm:flex-wrap">
          <Input
            type="date"
            value={filterStartDate}
            onChange={e => setFilterStartDate(e.target.value)}
            className="h-10 min-w-0 flex-1 text-xs sm:w-[135px] sm:flex-none"
            title="Data inicial"
          />
          <span className="text-xs text-muted-foreground">até</span>
          <Input
            type="date"
            value={filterEndDate}
            onChange={e => setFilterEndDate(e.target.value)}
            className="h-10 min-w-0 flex-1 text-xs sm:w-[135px] sm:flex-none"
            title="Data final"
          />
          {(filterStartDate || filterEndDate) && (
            <Button
              variant="ghost"
              size="sm"
              className="h-10 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => { setFilterStartDate(""); setFilterEndDate(""); }}
            >
              Limpar
            </Button>
          )}
        </div>
        <Button className={`px-4 h-10 border text-xs gap-2 shrink-0 ${viewMode === "list" ? "bg-primary text-primary-foreground" : "bg-transparent text-foreground hover:bg-muted"}`} onClick={() => setViewMode(v => v === "list" ? "kanban" : "list")}>
          {viewMode === "list" ? "Ver Kanban" : "Ver Lista"}
        </Button>
      </div>

      {/* List or Kanban */}
      {viewMode === "list" ? (
      <div className="space-y-2.5">
        {filtered.length > 0 ? filtered.map((order: any) => (
          <OSCard
            key={order.id}
            order={order}
            statusConfig={statusConfig}
            storeMap={storeMap}
            profileMap={profileMap}
            formatCurrency={formatCurrency}
            totalPaid={totalPaid}
            isFinancialPending={isFinancialPending(order)}
            onClick={() => openDetail(order)}
            onWhatsApp={handleSendWhatsApp}
          />
        )) : (
          <Card className="border-border/50">
            <CardContent className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <Wrench className="h-10 w-10 mb-3 opacity-30" />
              <p className="font-medium text-sm">Nenhuma OS encontrada</p>
            </CardContent>
          </Card>
        )}
      </div>
      ) : (
        <KanbanBoard 
          orders={filtered} 
          statusConfig={statusConfig as any} 
          allStatuses={allStatuses} 
          storeMap={storeMap} 
          profileMap={profileMap} 
          formatCurrency={formatCurrency} 
          isFinancialPending={isFinancialPending}
          onOrderClick={openDetail} 
          onStatusChange={updateStatus} 
        />
      )}

      {/* Detail Dialog */}
      <OSDetailModal
        detailOrder={detailOrder}
        onClose={() => setDetailOrder(null)}
        stores={stores}
        profileMap={profileMap}
        profiles={profiles}
        isAdmin={isAdmin}
        userRole={userRole}
        updateForm={updateForm}
        setUpdateForm={setUpdateForm}
        receiptFile={receiptFile}
        setReceiptFile={setReceiptFile}
        receiptFiles={receiptFiles}
        setReceiptFiles={setReceiptFiles}
        existingReceiptUrl={existingReceiptUrl}
        setExistingReceiptUrl={setExistingReceiptUrl}
        cameraInputRef={cameraInputRef}
        fileInputRef={fileInputRef}
        loading={loading}
        pdfLoading={pdfLoading}
        justification={justification}
        setJustification={setJustification}
        handleDuplicateOS={handleDuplicateOS}
        handleExportPdf={handleExportPdf}
        handleExportThermal={handleExportThermal}
        handleSendWhatsApp={handleSendWhatsApp}
        handleUpdateService={handleUpdateService}
        handleMoveStore={handleMoveStore}
        onRequestDelete={() => {
          setActionType("delete");
          setJustification("");
          setJustDialogOpened(true);
        }}
        updateStatus={updateStatus}
        getPublicUrl={getPublicUrl}
        totalPaid={totalPaid}
        isFinancialPending={detailOrder ? isFinancialPending(detailOrder) : false}
        onConfirmFinancial={() => detailOrder && handleConfirmFinancial(detailOrder)}
        onToggleWaiveCommission={(reason) => detailOrder && handleToggleWaiveCommission(detailOrder, reason)}
        isCommissionWaived={detailOrder ? isOSCommissionWaived(detailOrder) : false}
      />

      {/* OS Action Justification Dialog (Status / Delete) */}
      <OSJustificationDialog
        open={justDialogOpened}
        onOpenChange={setJustDialogOpened}
        actionType={actionType}
        justification={justification}
        setJustification={setJustification}
        loading={loading}
        onConfirm={async () => {
          if (actionType === "delete" && detailOrder) {
            await handleDeleteOS(detailOrder.id, justification);
            setJustDialogOpened(false);
          } else if (actionType === "status" && pendingUpdate) {
            await updateStatus(pendingUpdate.orderId, pendingUpdate.newStatus, pendingUpdate.oldStatus, justification);
            setJustDialogOpened(false);
            setPendingUpdate(null);
          }
        }}
      />

      {/* Diálogo de Confirmação Financeira com Trava de Comprovantes / Permissão Admin */}
      <OSFinancialConfirmDialog
        open={financialConfirmOpen}
        onOpenChange={setFinancialConfirmOpen}
        isAdmin={isAdmin}
        orderNumber={financialConfirmOrder?.order_number || 0}
        missingItems={financialMissingItems}
        onConfirmAdminBypass={() => financialConfirmOrder && executeFinancialConfirmation(financialConfirmOrder, true)}
        loading={financialConfirmLoading}
      />

      {/* Modal: Quem concluiu o serviço */}
      <Dialog open={!!completedByAsk} onOpenChange={(open) => { if (!open) setCompletedByAsk(null); }}>
        <DialogContent className="max-w-sm p-6 bg-card border border-border shadow-2xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-display font-bold">Quem concluiu o serviço?</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Escolha quem fez o reparo. Metas, ranking e comissão contam para essa pessoa.
            </DialogDescription>
          </DialogHeader>
          {completedByAsk && (() => {
            const ord: any = orders.find((o) => o.id === completedByAsk.orderId);
            return (
              <div className="space-y-3 py-1">
                {ord && (
                  <p className="text-xs text-muted-foreground">
                    OS #{ord.order_number} · aberta por <strong className="text-foreground">{profileMap.get(ord.created_by) ?? "—"}</strong>
                    {ord.technician_id && <> · técnico <strong className="text-foreground">{profileMap.get(ord.technician_id) ?? "—"}</strong></>}
                  </p>
                )}
                <Label htmlFor="completed-by" className="text-sm">Concluído por</Label>
                <Select value={completedByAsk.selected} onValueChange={(v) => setCompletedByAsk((a) => (a ? { ...a, selected: v } : a))}>
                  <SelectTrigger id="completed-by" className="h-11"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {profiles.map((p) => (
                      <SelectItem key={p.user_id} value={p.user_id}>{p.display_name ?? p.user_id}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            );
          })()}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" className="h-11" onClick={() => setCompletedByAsk(null)}>Cancelar</Button>
            <Button className="h-11" onClick={confirmCompletedBy} disabled={!completedByAsk?.selected}>Confirmar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Valor Final Obrigatório antes do Fechamento */}
      <Dialog open={finalPriceRequiredOpen} onOpenChange={(open) => {
        if (!open) {
          setFinalPriceRequiredOpen(false);
          setFinalPriceRequiredOrder(null);
          setFinalPricePendingStatus(null);
        }
      }}>
        <DialogContent className="max-w-md p-6 bg-card border border-border shadow-2xl rounded-2xl">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-500 border border-amber-500/20">
                <DollarSign className="h-6 w-6" />
              </div>
              <div>
                <DialogTitle className="text-lg font-display font-bold">
                  Valor Final (R$) Obrigatório
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Ajuste o valor antes do fechamento desta OS
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3.5 text-xs text-amber-600 dark:text-amber-400 leading-relaxed">
              <p className="font-semibold flex items-center gap-1.5 mb-1">
                <AlertCircle className="h-4 w-4 shrink-0" />
                Atenção necessária antes de fechar:
              </p>
              Toda Ordem de Serviço precisa ter seu <strong>Valor Final (R$)</strong> definido antes de ser entregue/concluída. Isso garante o faturamento correto no Caixa e o cálculo correto das comissões.
            </div>

            {finalPriceRequiredOrder && (
              <div className="p-3 bg-muted/40 rounded-lg text-xs space-y-1">
                <p className="font-semibold text-foreground">
                  OS #{finalPriceRequiredOrder.order_number} — {finalPriceRequiredOrder.customer_name || "Cliente"}
                </p>
                <p className="text-muted-foreground">
                  Aparelho: {finalPriceRequiredOrder.device_brand} {finalPriceRequiredOrder.device_model}
                </p>
                {finalPriceRequiredOrder.estimated_price && (
                  <p className="text-muted-foreground">
                    Valor Estimado na entrada: <strong>{formatCurrency(Number(finalPriceRequiredOrder.estimated_price))}</strong>
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label className="text-xs font-semibold">Valor Final Cobrado do Cliente (R$) *</Label>
              <div className="relative">
                <CurrencyInput
                  autoFocus
                  placeholder="0,00"
                  value={finalPriceInputValue}
                  onChange={(e) => setFinalPriceInputValue(e.target.value)}
                  className="pl-10 text-base font-bold text-foreground h-11"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleSaveFinalPriceAndProceed();
                    }
                  }}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 mt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFinalPriceRequiredOpen(false);
                setFinalPriceRequiredOrder(null);
                setFinalPricePendingStatus(null);
              }}
              disabled={finalPriceSaving}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="bg-primary text-primary-foreground font-semibold gap-1.5"
              onClick={handleSaveFinalPriceAndProceed}
              disabled={finalPriceSaving || !finalPriceInputValue || parseFloat(finalPriceInputValue) <= 0}
            >
              {finalPriceSaving ? "Salvando..." : "Salvar e Continuar Fechamento"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default OrdensServico;
