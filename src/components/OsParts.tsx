import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Package, Plus, Trash2, Loader2, Cpu, Image, Upload, X, ShoppingCart, CreditCard } from "lucide-react";
import { toast } from "sonner";
import { convertToWebP } from "@/utils/imageOptimizer";
import { openComprovante, extractStoragePath } from "@/lib/storageHelper";

interface Product {
  id: string;
  name: string;
  brand: string;
  model: string;
  cost_price: number;
  sale_price: number | null;
}

interface ServiceOrderItem {
  id: string;
  service_order_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  created_at: string;
  receipt_url?: string | null;
  supplier_order_receipt_url?: string | null;
  supplier_id?: string | null;
  supplier_name?: string | null;
  products?: {
    name: string;
    brand: string;
    model: string;
  };
}

interface Supplier {
  id: string;
  name: string;
}

interface OsPartsProps {
  orderId: string;
  storeId: string;
  readonly?: boolean;
  /** Avisa o valor cobrado das peças (soma de unit_price × qtd) quando a lista muda. */
  onChargeTotalChange?: (total: number) => void;
}

const formatMonetary = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function OsParts({ orderId, storeId, readonly = false, onChargeTotalChange }: OsPartsProps) {
  const { user } = useAuth();
  const [items, setItems] = useState<ServiceOrderItem[]>([]);
  const chargeCb = useRef(onChargeTotalChange);
  chargeCb.current = onChargeTotalChange;
  useEffect(() => {
    chargeCb.current?.(items.reduce((acc, i) => acc + Number(i.unit_price || 0) * Number(i.quantity || 1), 0));
  }, [items]);
  const [availableProducts, setAvailableProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [stockSupplierId, setStockSupplierId] = useState<string>("");

  // Mode: "stock" = select from stock | "new" = register new part
  const [addMode, setAddMode] = useState<"stock" | "new">("stock");

  // New part inline form
  const [newPart, setNewPart] = useState({
    name: "",
    brand: "",
    model: "",
    cost_price: "",
    sale_price: "",
    supplier_id: "",
    receipt: null as File | null,          // comprovante de pagamento
    orderReceipt: null as File | null,     // comprovante do pedido ao fornecedor
  });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const orderFileInputRef = useRef<HTMLInputElement>(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      const { data: itemsData, error: itemsError } = await supabase
        .from("service_order_items" as any)
        .select(`*, products (name, brand, model, parts_payment_voucher)`)
        .eq("service_order_id", orderId);

      if (itemsError) throw itemsError;
      setItems((itemsData as unknown as ServiceOrderItem[]) || []);

      if (!readonly && storeId) {
        const { data: productsData, error: productsError } = await (supabase
          .from("products")
          .select("id, name, brand, model, cost_price, sale_price, supplier_id, supplier_name") as any)
          .eq("store_id", storeId)
          .eq("status", "in_stock")
          .in("product_type", ["peca", "acessorio", "outro"]);

        if (productsError) throw productsError;
        setAvailableProducts(productsData || []);
      }

      // Fetch suppliers
      const { data: suppData } = await (supabase
        .from("suppliers" as any)
        .select("id, name")
        .order("name") as any);
      setSuppliers(suppData || []);
    } catch (error: any) {
      console.error("Error fetching parts:", error);
      toast.error("Erro ao carregar peças da OS");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (orderId) fetchData();
  }, [orderId, storeId, readonly]);

  const uploadReceipt = async (file: File, prefix: string): Promise<string | null> => {
    if (!storeId || !UUID_REGEX.test(storeId)) {
      toast.error("Loja da Ordem de Serviço não identificada ou inválida. Não é possível anexar comprovante sem a loja vinculada.");
      return null;
    }
    const optimizedFile = await convertToWebP(file);
    const safeName = `${prefix}-${Date.now()}-${optimizedFile.name.replace(/[^a-zA-Z0-9.\-_]/g, "_")}`;
    const { data, error } = await supabase.storage
      .from("comprovantes")
      .upload(`${storeId}/pecas/${safeName}`, optimizedFile, { upsert: false });
    if (error) { toast.error("Erro no upload: " + error.message); return null; }
    const { data: urlData } = supabase.storage.from("comprovantes").getPublicUrl(data.path);
    return urlData.publicUrl;
  };

  const handleAddFromStock = async () => {
    if (!selectedProductId) return;
    const product = availableProducts.find(p => p.id === selectedProductId);
    if (!product) return;

    setAdding(true);
    try {
      // Optimistic lock: mark product as sold
      const { error: prodError } = await supabase
        .from("products")
        .update({ status: "sold" })
        .eq("id", selectedProductId)
        .eq("status", "in_stock");

      if (prodError) throw new Error("Erro ao baixar produto do estoque.");

      const resolvedSupplierId = (product as any).supplier_id || null;
      const supplierName = (product as any).supplier_name || null;

      const { error: itemError } = await supabase
        .from("service_order_items" as any)
        .insert({
          service_order_id: orderId,
          product_id: selectedProductId,
          quantity: 1,
          unit_price: product.sale_price || product.cost_price * 1.5,
          unit_cost: product.cost_price,
          supplier_id: resolvedSupplierId,
          supplier_name: supplierName,
        });

      if (itemError) {
        await supabase.from("products").update({ status: "in_stock" }).eq("id", selectedProductId);
        throw itemError;
      }

      toast.success("Peça vinculada e baixada do estoque.");
      setSelectedProductId("");
      setStockSupplierId("");
      fetchData();
    } catch (error: any) {
      toast.error(error.message || "Erro ao adicionar peça.");
    } finally {
      setAdding(false);
    }
  };

  const handleAddNewPart = async () => {
    if (!newPart.name || !newPart.cost_price) {
      toast.error("Nome e custo da peça são obrigatórios.");
      return;
    }
    if (!user) return;

    if (!storeId || !UUID_REGEX.test(storeId)) {
      toast.error("Loja da Ordem de Serviço não identificada ou inválida. Não é possível cadastrar a peça.");
      return;
    }

    setAdding(true);
    try {
      // 1. Upload comprovante de pagamento (se fornecido)
      let receiptUrl: string | null = null;
      if (newPart.receipt) {
        receiptUrl = await uploadReceipt(newPart.receipt, `os-${orderId.slice(0, 8)}`);
        if (!receiptUrl) {
          setAdding(false);
          return;
        }
      }

      // 1b. Upload comprovante do pedido ao fornecedor (se fornecido)
      let orderReceiptUrl: string | null = null;
      if (newPart.orderReceipt) {
        orderReceiptUrl = await uploadReceipt(newPart.orderReceipt, `pedido-os-${orderId.slice(0, 8)}`);
        if (!orderReceiptUrl) {
          // Se falhou o segundo upload, desfaz o upload do primeiro para não deixar arquivo órfão
          if (receiptUrl) {
            const firstPath = extractStoragePath(receiptUrl);
            if (firstPath) {
              await supabase.storage.from("comprovantes").remove([firstPath]);
            }
          }
          setAdding(false);
          return;
        }
      }

      const costPrice = parseFloat(newPart.cost_price) || 0;
      const salePrice = parseFloat(newPart.sale_price) || costPrice * 1.5;
      const resolvedSupplierId = (!newPart.supplier_id || newPart.supplier_id === "none") ? null : newPart.supplier_id;
      const supplierName = resolvedSupplierId ? (suppliers.find(s => s.id === resolvedSupplierId)?.name || null) : null;

      // 2. Inserção atômica via RPC: produto + service_order_items na mesma transação
      const { error: rpcError } = await (supabase.rpc as any)(
        "add_service_order_custom_part",
        {
          p_service_order_id: orderId,
          p_name: newPart.name,
          p_brand: newPart.brand || "Genérico",
          p_model: newPart.model || newPart.name,
          p_cost_price: costPrice,
          p_sale_price: salePrice,
          p_supplier_id: resolvedSupplierId,
          p_supplier_name: supplierName,
          p_receipt_url: receiptUrl || null,
          p_supplier_order_receipt_url: orderReceiptUrl || null,
        }
      );

      if (rpcError) {
        // Se a transação falhou, limpa comprovantes recém-enviados
        const cleanupPaths: string[] = [];
        if (receiptUrl) {
          const p1 = extractStoragePath(receiptUrl);
          if (p1) cleanupPaths.push(p1);
        }
        if (orderReceiptUrl) {
          const p2 = extractStoragePath(orderReceiptUrl);
          if (p2) cleanupPaths.push(p2);
        }
        if (cleanupPaths.length > 0) {
          await supabase.storage.from("comprovantes").remove(cleanupPaths);
        }
        throw rpcError;
      }

      // 4. Automatic cash out and transaction entry
      let { data: register } = await supabase
        .from("cash_registers" as any)
        .select("id")
        .eq("store_id", storeId)
        .eq("status", "open")
        .eq("opened_by", user.id)
        .maybeSingle();

      if (!register) {
        const { data: fallbackRegister } = await supabase
          .from("cash_registers" as any)
          .select("id")
          .eq("store_id", storeId)
          .eq("status", "open")
          .limit(1)
          .maybeSingle();
        register = fallbackRegister;
      }

      // Buscar número da OS para descrição rica e legível no caixa
      const { data: currentOrder } = await supabase
        .from("service_orders")
        .select("order_number")
        .eq("id", orderId)
        .maybeSingle();
      
      const osPrefix = currentOrder?.order_number ? `OS #${currentOrder.order_number}` : "OS";
      const registerId = register ? (register as any).id : null;
      const desc = `Compra de Peça Avulsa (${osPrefix}): ${newPart.name.trim()}${supplierName ? ` [Fornecedor: ${supplierName}]` : ""}`;
      const hasReceipt = !!receiptUrl;

      let cashOutError: { message: string } | null = null;
      if (registerId) {
        const { error } = await supabase.from("cash_entries" as any).insert({
          cash_register_id: registerId,
          store_id: storeId,
          type: "saida",
          amount: costPrice,
          description: desc,
          payment_method: "pix",
          confirmed: hasReceipt,
          receipt_url: receiptUrl || null,
          supplier_order_receipt_url: orderReceiptUrl || null,
          created_by: user.id,
          reference_id: orderId,
        } as any);
        cashOutError = error;
      }

      const { error: txInsErr } = await supabase.from("transactions").insert({
        type: "expense_pj",
        amount: costPrice,
        net_amount: costPrice,
        description: desc,
        net_earnings: -costPrice,
        category: "reparo",
        payment_method: "pix",
        status: hasReceipt ? "completed" : "pending",
        store_id: storeId,
        created_by: user.id,
        receipt_url: receiptUrl || null,
        metadata: { source: "os_part_purchase", service_order_id: orderId },
      } as any);
      if (txInsErr) throw txInsErr;

      if (cashOutError) {
        toast.warning("Peça cadastrada e vinculada à OS, mas a saída NÃO foi lançada no caixa: " + cashOutError.message);
      } else {
        toast.success("Peça cadastrada no estoque, vinculada à OS e lançada no caixa!");
      }
      setNewPart({ name: "", brand: "", model: "", cost_price: "", sale_price: "", supplier_id: "", receipt: null, orderReceipt: null });
      setAddMode("stock");
      fetchData();
    } catch (error: any) {
      toast.error(error.message || "Erro ao cadastrar peça.");
    } finally {
      setAdding(false);
    }
  };

  const handleRemovePart = async (itemId: string, productId: string) => {
    try {
      const itemToRemove = items.find(i => i.id === itemId);

      const { error: itemError } = await supabase
        .from("service_order_items" as any)
        .delete()
        .eq("id", itemId);

      if (itemError) throw itemError;

      // Return to stock only if it was an in-stock product
      await supabase
        .from("products")
        .update({ status: "in_stock" })
        .eq("id", productId)
        .eq("status", "sold");

      // Se foi uma peça avulsa cadastrada com saída financeira, estorna a saída de caixa e despesa
      if (itemToRemove && storeId) {
        const prodName = itemToRemove.products?.name || "";
        if (prodName) {
          // Só desta OS (reference_id), com curingas do LIKE escapados, e UM lançamento (o mais recente):
          // nunca apaga compras da mesma peça em outras OS nem caixa já fechado.
          const escaped = prodName.trim().replace(/[\\%_]/g, (c) => `\\${c}`);
          const descSearch = `Compra de Peça Avulsa (%): ${escaped}%`;
          const { data: osRow } = await supabase.from("service_orders").select("order_number").eq("id", orderId).maybeSingle();
          const txDescSearch = osRow?.order_number
            ? `Compra de Peça Avulsa (OS #${osRow.order_number}): ${escaped}%`
            : descSearch;

          const { data: cashRows, error: cashSelErr } = await supabase
            .from("cash_entries" as any)
            .select("id, cash_register_id")
            .eq("store_id", storeId)
            .eq("reference_id", orderId)
            .eq("type", "saida")
            .like("description", descSearch)
            .order("created_at", { ascending: false })
            .limit(1);
          if (cashSelErr) throw cashSelErr;
          const cashRow = (cashRows as any[] | null)?.[0];
          if (cashRow) {
            const { data: reg } = await supabase
              .from("cash_registers" as any)
              .select("status")
              .eq("id", cashRow.cash_register_id)
              .maybeSingle();
            if ((reg as any)?.status === "open") {
              const { error: delCashErr } = await supabase.from("cash_entries" as any).delete().eq("id", cashRow.id);
              if (delCashErr) throw delCashErr;
            } else {
              toast.warning("A compra da peça está em um caixa já fechado e foi mantida no caixa. Ajuste pelo Financeiro se precisar.");
            }
          }

          const { data: txRows, error: txSelErr } = await supabase
            .from("transactions")
            .select("id")
            .eq("store_id", storeId)
            .eq("type", "expense_pj")
            .like("description", txDescSearch)
            .order("created_at", { ascending: false })
            .limit(1);
          if (txSelErr) throw txSelErr;
          if (txRows && txRows.length > 0) {
            const { error: delTxErr } = await supabase.from("transactions").delete().eq("id", txRows[0].id);
            if (delTxErr) throw delTxErr;
          }
        }
      }

      toast.success("Peça removida e retornada ao estoque.");
      fetchData();
    } catch (error: any) {
      toast.error(error.message || "Erro ao remover peça.");
    }
  };

  if (loading) return <div className="text-muted-foreground text-xs"><Loader2 className="h-4 w-4 animate-spin" /></div>;

  const totalCost = items.reduce((acc, item) => acc + (item.unit_cost * item.quantity), 0);
  const totalCharge = items.reduce((acc, item) => acc + (item.unit_price * item.quantity), 0);

  return (
    <div className="space-y-4 rounded-lg bg-card border border-border p-4">
      <div className="flex items-center justify-between">
        <p className="font-semibold text-muted-foreground uppercase text-[10px] tracking-wide flex items-center gap-1.5">
          <Cpu className="h-3.5 w-3.5" /> Peças Utilizadas ({items.length})
        </p>
      </div>

      {!readonly && (
        <div className="space-y-3">
          {/* Mode toggle */}
          <div className="flex gap-1 p-1 rounded-lg bg-muted/30 border border-border/50">
            <button
              type="button"
              onClick={() => setAddMode("stock")}
              className={`flex-1 text-[10px] py-1.5 rounded-md font-medium transition-all ${addMode === "stock" ? "bg-background shadow border border-border/50 text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              📦 Do Estoque
            </button>
            <button
              type="button"
              onClick={() => setAddMode("new")}
              className={`flex-1 text-[10px] py-1.5 rounded-md font-medium transition-all ${addMode === "new" ? "bg-background shadow border border-border/50 text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              ➕ Peça Avulsa
            </button>
          </div>

          {addMode === "stock" ? (
            /* ── Select from stock ──────────────────────────── */
            <div className="bg-muted/20 p-3 rounded-lg border border-border/50 space-y-3">
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1.5">
                  <Label className="text-[10px] uppercase">Vincular Peça do Estoque</Label>
                  <Select value={selectedProductId} onValueChange={setSelectedProductId}>
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue placeholder="Selecione uma peça em estoque..." />
                    </SelectTrigger>
                    <SelectContent>
                      {availableProducts.length === 0 ? (
                        <SelectItem value="none" disabled className="text-xs">Nenhuma peça (product_type: peça) no estoque.</SelectItem>
                      ) : (
                        availableProducts.map(p => (
                          <SelectItem key={p.id} value={p.id} className="text-xs">
                            {p.name} {p.brand} {p.model} — Custo: {formatMonetary(p.cost_price)}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  className="h-8 shrink-0 px-3"
                  onClick={handleAddFromStock}
                  disabled={!selectedProductId || selectedProductId === "none" || adding}
                >
                  {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </div>
          ) : (
            /* ── New part inline form ───────────────────────── */
            <div className="bg-muted/20 p-3 rounded-lg border border-primary/20 space-y-3">
              <p className="text-[10px] uppercase font-semibold text-primary tracking-wide flex items-center gap-1">
                <Plus className="h-3 w-3" /> Cadastrar Nova Peça
              </p>

              <div className="grid grid-cols-2 gap-2">
                <div className="col-span-2 space-y-1">
                  <Label className="text-[10px]">Nome da Peça *</Label>
                  <Input
                    value={newPart.name}
                    onChange={e => setNewPart(p => ({ ...p, name: e.target.value }))}
                    placeholder="Ex: Tela iPhone 13"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px]">Marca / Fabricante</Label>
                  <Input
                    value={newPart.brand}
                    onChange={e => setNewPart(p => ({ ...p, brand: e.target.value }))}
                    placeholder="Apple, Samsung..."
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px]">Modelo</Label>
                  <Input
                    value={newPart.model}
                    onChange={e => setNewPart(p => ({ ...p, model: e.target.value }))}
                    placeholder="iPhone 13 Pro"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px]">Custo (R$) *</Label>
                  <CurrencyInput
                    value={newPart.cost_price}
                    onChange={e => setNewPart(p => ({ ...p, cost_price: e.target.value }))}
                    placeholder="0.00"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px]">Valor Cobrado (R$)</Label>
                  <CurrencyInput
                    value={newPart.sale_price}
                    onChange={e => setNewPart(p => ({ ...p, sale_price: e.target.value }))}
                    placeholder="0.00 (auto)"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="col-span-2 space-y-1">
                  <Label className="text-[10px] uppercase text-muted-foreground">Fornecedor da Peça</Label>
                  <Select value={newPart.supplier_id} onValueChange={v => setNewPart(p => ({ ...p, supplier_id: v }))}>
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue placeholder="Selecione o fornecedor..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="text-xs">— Sem fornecedor —</SelectItem>
                      {suppliers.map(s => (
                        <SelectItem key={s.id} value={s.id} className="text-xs">{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Comprovante de Pagamento */}
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wide flex items-center gap-1">
                  <CreditCard className="h-3 w-3 text-primary" /> Comprovante de Pagamento
                </Label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={e => setNewPart(p => ({ ...p, receipt: e.target.files?.[0] || null }))}
                />
                {newPart.receipt ? (
                  <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2 text-xs">
                    <Image className="h-4 w-4 text-primary shrink-0" />
                    <span className="flex-1 truncate text-primary">{newPart.receipt.name}</span>
                    <button
                      type="button"
                      onClick={() => setNewPart(p => ({ ...p, receipt: null }))}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full h-8 text-xs gap-1.5 border-dashed"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Anexar comprovante de pagamento
                  </Button>
                )}
              </div>

              {/* Comprovante do Pedido ao Fornecedor */}
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wide flex items-center gap-1">
                  <ShoppingCart className="h-3 w-3 text-blue-500" /> Comprovante do Pedido (Fornecedor)
                </Label>
                <input
                  ref={orderFileInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={e => setNewPart(p => ({ ...p, orderReceipt: e.target.files?.[0] || null }))}
                />
                {newPart.orderReceipt ? (
                  <div className="flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/5 p-2 text-xs">
                    <Image className="h-4 w-4 text-blue-500 shrink-0" />
                    <span className="flex-1 truncate text-blue-500">{newPart.orderReceipt.name}</span>
                    <button
                      type="button"
                      onClick={() => setNewPart(p => ({ ...p, orderReceipt: null }))}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full h-8 text-xs gap-1.5 border-dashed border-blue-500/40 text-blue-500 hover:border-blue-500 hover:bg-blue-500/5"
                    onClick={() => orderFileInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Anexar comprovante do pedido
                  </Button>
                )}
              </div>

              <Button
                className="w-full h-8 text-xs"
                onClick={handleAddNewPart}
                disabled={adding || !newPart.name || !newPart.cost_price}
              >
                {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Plus className="h-3.5 w-3.5 mr-1" />}
                Salvar Peça na OS e no Estoque
              </Button>
            </div>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <div className="text-center py-4 border border-dashed rounded bg-muted/10 text-muted-foreground">
          <Package className="h-5 w-5 mx-auto opacity-30 mb-1" />
          <p className="text-[10px]">Nenhuma peça vinculada.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {items.map(item => (
            <div key={item.id} className="flex items-center justify-between text-xs p-2 rounded border border-border/50 bg-background group">
              <div className="flex-1 min-w-0">
                <p className="font-medium">{item.products?.name} {item.products?.brand}</p>
                <p className="text-[10px] text-muted-foreground">Custo: {formatMonetary(item.unit_cost)} · Cobrado: {formatMonetary(item.unit_price)}</p>
                {(item as any).supplier_name && (
                  <p className="text-[10px] text-blue-500 font-medium mt-0.5">🏭 Fornecedor: {(item as any).supplier_name}</p>
                )}
                {((item as any).receipt_url || (item as any).products?.parts_payment_voucher) && (
                  <a
                    href={(item as any).receipt_url || (item as any).products?.parts_payment_voucher}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => openComprovante((item as any).receipt_url || (item as any).products?.parts_payment_voucher, e)}
                    className="text-[10px] text-primary underline flex items-center gap-0.5 mt-0.5 cursor-pointer"
                  >
                    <CreditCard className="h-2.5 w-2.5" /> Comprovante de Pagamento
                  </a>
                )}
                {(item as any).supplier_order_receipt_url && (
                  <a
                    href={(item as any).supplier_order_receipt_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => openComprovante((item as any).supplier_order_receipt_url, e)}
                    className="text-[10px] text-blue-500 underline flex items-center gap-0.5 mt-0.5 cursor-pointer"
                  >
                    <ShoppingCart className="h-2.5 w-2.5" /> Comprovante do Pedido
                  </a>
                )}
              </div>

              {!readonly && (
                <Button
                  className="h-8 w-8 sm:h-7 sm:w-7 p-0 text-destructive bg-destructive/10 hover:bg-destructive/20 sm:bg-transparent sm:hover:bg-destructive/10 border border-destructive/20 sm:border-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity ml-2 shrink-0 active:scale-95"
                  onClick={() => handleRemovePart(item.id, item.product_id)}
                  title="Remover peça da OS"
                >
                  <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </Button>
              )}
            </div>
          ))}

          <div className="flex justify-between items-center text-[10px] bg-muted/50 p-2 rounded-md font-semibold text-muted-foreground">
            <span>Total Custo Peças: {formatMonetary(totalCost)}</span>
            <span>Repasse: {formatMonetary(totalCharge)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
