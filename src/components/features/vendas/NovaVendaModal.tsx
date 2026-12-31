import React from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from "@/components/ui/select";
import {
  Plus, User as UserIcon, History, ChevronDown, ChevronUp,
  Smartphone, Store, Tag, Trash2, Banknote, CreditCard, QrCode, Landmark,
  Shield, Percent, CalendarDays, ArrowLeft, ArrowRight
} from "lucide-react";
import { Customer } from "./types";
import { useCardRates, useCashFee } from "@/hooks/features/commission/useCommission";
import { NegotiationCard } from "./NegotiationCard";
import { CommissionSummary } from "./CommissionSummary";
import type { PhoneTierProjection } from "@/lib/commissionTiers";
import { listPrice } from "@/lib/savingCommission";
import { ProductPicker } from "./ProductPicker";
import { supabase } from "@/integrations/supabase/client";
import { ImeiDuplicateDialog } from "@/components/features/estoque/ImeiDuplicateDialog";
import { findProductByImei, imeiBlocksNewEntry, type ImeiOwner } from "@/lib/imeiLookup";
import { toast } from "sonner";
import { CustomerPicker } from "@/components/features/customers/CustomerPicker";
import { NegotiationBar } from "./NegotiationBar";
import { SaleStepper, LAST_SALE_STEP } from "./SaleStepper";
import { TradeInEvaluationDialog } from "./TradeInEvaluationDialog";
import { floorDecision } from "@/lib/savingCommission";
import { tradeInGain } from "@/lib/negotiationFigures";
import { firstIncompleteTradeIn, tradeInNeedsApproval, tradeInNeedsEvaluation } from "@/lib/services/phoneSaleCheckout";
import { saleTradeBrand, type TradeInHandoff } from "@/lib/tradeinHandoff";

interface NovaVendaModalProps {
  /** true: mostra só o formulário, sem a janela (usado no Balcão) */
  inline?: boolean;
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  resetForm: () => void;
  handleSubmit: (e: React.FormEvent) => Promise<void>;
  form: any;
  setForm: React.Dispatch<React.SetStateAction<any>>;
  products: any[];
  availableProducts: any[];
  selectedProduct: any | null;
  storeMap: Map<string, any>;
  bankAccounts: any[];
  salePrice: number;
  discount: number;
  salePriceAfterDiscount: number;
  profit: number;
  tradeInVal: number;
  cashVal: number;
  cardVal: number;
  pixVal: number;
  remaining: number;
  commissionValue: number;
  /** texto da faixa mensal ("4 celulares no mês, faltam 1 para 10%") */
  commissionTierText?: string;
  commissionTier?: PhoneTierProjection | null;
  userRole?: string;
  activeStoreId: string;
  loading: boolean;
  formatCurrency: (v: number) => string;

  // Customer Manager Props
  currentProfile: any;
  user: any;
  selectedCustomer: any;
  clearCustomer: () => void;
  customerSalesHistory: any[];
  showCustomerHistory: boolean;
  setShowCustomerHistory: React.Dispatch<React.SetStateAction<boolean>>;
  productMap: Map<string, any>;
  customerSearch: string;
  setCustomerSearch: (v: string) => void;
  customerResults: any[];
  selectCustomer: (c: any) => void;
  showNewCustomerForm: boolean;
  setShowNewCustomerForm: React.Dispatch<React.SetStateAction<boolean>>;
  newCustomerForm: any;
  setNewCustomerForm: React.Dispatch<React.SetStateAction<any>>;
  handleCreateCustomer: () => Promise<void>;
}

function Row({ k, v, strong, tone }: { k: string; v: string; strong?: boolean; tone?: "warn" }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span className={`text-right tabular-nums ${strong ? "font-bold" : "font-medium"} ${tone === "warn" ? "text-yellow-600 dark:text-yellow-500" : ""}`}>{v}</span>
    </div>
  );
}

export const NovaVendaModal: React.FC<NovaVendaModalProps> = ({
  inline,
  dialogOpen,
  setDialogOpen,
  resetForm,
  handleSubmit,
  form,
  setForm,
  products,
  availableProducts,
  selectedProduct,
  storeMap,
  bankAccounts,
  salePrice,
  discount,
  salePriceAfterDiscount,
  profit,
  tradeInVal,
  cashVal,
  cardVal,
  pixVal,
  remaining,
  commissionValue,
  commissionTierText,
  commissionTier,
  userRole,
  activeStoreId,
  loading,
  formatCurrency,

  currentProfile,
  user,
  selectedCustomer,
  clearCustomer,
  customerSalesHistory,
  showCustomerHistory,
  setShowCustomerHistory,
  productMap,
  customerSearch,
  setCustomerSearch,
  customerResults,
  selectCustomer,
  showNewCustomerForm,
  setShowNewCustomerForm,
  newCustomerForm,
  setNewCustomerForm,
  handleCreateCustomer,
}) => {
  const [dupImei, setDupImei] = React.useState<{ imei: string; owner: ImeiOwner | null } | null>(null);
  const cardRates = useCardRates(selectedProduct?.store_id).data ?? {};
  const refFee = useCashFee(selectedProduct?.store_id).data ?? null;
  const [step, setStep] = React.useState(0);
  const [evalIndex, setEvalIndex] = React.useState<number | null>(null);
  React.useEffect(() => { if (!dialogOpen && !inline) setStep(0); }, [dialogOpen, inline]);
  const requireEval = tradeInNeedsEvaluation(userRole);
  const devices: any[] = form.has_trade_in ? (form.trade_in_devices || []) : [];
  const tradeGain = tradeInGain(devices);
  const belowFloorApproval = floorDecision(userRole ?? null, Number(selectedProduct?.sale_price) || 0, salePriceAfterDiscount, !!refFee) === "analise";
  const aboveCeilingApproval = tradeInNeedsApproval(devices, userRole);
  const needsApproval = belowFloorApproval || aboveCeilingApproval;
  const [stepOk, stepHint] = ((): [boolean, string] => {
    if (step === 1) return [!!form.product_id, "Escolha o aparelho para continuar."];
    if (step === 2 && form.has_trade_in) {
      if (devices.length === 0 || devices.some((d) => !String(d.name ?? "").trim() || !(parseFloat(String(d.value)) > 0))) return [false, requireEval ? "Avalie o aparelho da troca no simulador para continuar." : "Informe o nome e o valor do aparelho da troca."];
      if (requireEval && devices.some((d) => !d.evaluation_id)) return [false, "Avalie o aparelho da troca no simulador para continuar."];
      const incomplete = firstIncompleteTradeIn(form);
      if (incomplete) return [false, incomplete];
    }
    if (step === 3 && !(salePriceAfterDiscount > 0)) return [false, "O valor final da venda precisa ser maior que zero."];
    if (step === 4 && Math.abs(remaining) > 0.01) return [false, `Falta ${formatCurrency(Math.abs(remaining))} ${remaining > 0 ? "para fechar o pagamento" : "a mais nos pagamentos"}.`];
    return [true, ""];
  })();
  // só o último passo grava a venda; Enter nos campos avança em vez de enviar
  const onFormSubmit = (e: React.FormEvent) => { if (e.target !== e.currentTarget) return; if (step < LAST_SALE_STEP) { e.preventDefault(); return; } return handleSubmit(e); };
  const onFormKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || step >= LAST_SALE_STEP) return;
    if (!e.currentTarget.contains(e.target as Node)) return; // teclas do simulador (janela por cima) não são do formulário
    const t = e.target as HTMLElement;
    if (t.tagName === "TEXTAREA" || t.tagName === "BUTTON") return;
    e.preventDefault();
    if (stepOk) setStep(step + 1);
  };
  const pickEvaluated = (t: TradeInHandoff) => {
    const i = evalIndex ?? 0;
    const list = [...(form.trade_in_devices || [])];
    list[i] = { ...(list[i] || {}), name: t.name, brand: saleTradeBrand(t.brand, t.model), model: t.model, imei: t.imei, value: String(t.value), evaluation_id: t.evaluationId, offer_max: t.offerMax ?? null };
    setForm({ ...form, has_trade_in: true, trade_in_devices: list });
  };
  const formEl = (
        <form onSubmit={onFormSubmit} onKeyDown={onFormKeyDown} className="space-y-4">
          <SaleStepper step={step} onGo={setStep} />
          {step === 0 && (
          <div className="space-y-4">
          {/* ── Cliente ── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                <UserIcon className="h-3 w-3" /> Cliente
              </p>
              {currentProfile && (
                <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                  Vendedor: <span className="font-semibold text-primary">{currentProfile.display_name ?? user?.email}</span>
                </span>
              )}
            </div>

            <CustomerPicker
              selected={selectedCustomer}
              search={customerSearch}
              onSearch={setCustomerSearch}
              results={customerResults}
              onSelect={selectCustomer}
              onClear={clearCustomer}
              showNew={showNewCustomerForm}
              onToggleNew={() => setShowNewCustomerForm((v) => !v)}
              newForm={newCustomerForm}
              onNewFormChange={setNewCustomerForm}
              onCreate={handleCreateCustomer}
              creating={loading}
              selectedExtra={customerSalesHistory.length > 0 && (
                <div>
                  <button
                    type="button"
                    className="flex min-h-[44px] items-center gap-1 text-xs font-medium text-primary"
                    aria-expanded={showCustomerHistory}
                    onClick={() => setShowCustomerHistory((v) => !v)}
                  >
                    <History className="h-3 w-3" /> {customerSalesHistory.length} compra(s) anterior(es)
                    {showCustomerHistory ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                  {showCustomerHistory && (
                    <div className="mt-1 space-y-1">
                      {customerSalesHistory.map((s) => {
                        const p = productMap.get(s.product_id) as any;
                        return (
                          <div key={s.id} className="flex justify-between rounded bg-muted/50 px-2 py-1 text-xs">
                            <span className="truncate">{p?.name ?? "Produto"}</span>
                            <span className="ml-2 shrink-0 font-semibold text-primary">{formatCurrency(Number(s.sale_price))}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            />
          </div>

          </div>
          )}
          {step === 1 && (
          <div className="space-y-4">
          {/* ── Produto ── */}
          <div className="space-y-1.5">
            <Label className="text-xs">Produto</Label>
            <ProductPicker
              products={availableProducts as any} storeName={(id) => (storeMap.get(id) as any)?.name || "?"} value={form.product_id}
              onChange={(v) => {
                const prod = products.find((p) => p.id === v);
                setForm({ ...form, product_id: v, discount: "0", sale_price: prod?.sale_price ? String(listPrice(Number(prod.sale_price), refFee)) : "" });
              }}
            />
          </div>

          {selectedProduct && (
            <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 bg-primary/5 border-b border-border">
                <div className="flex items-center gap-2 min-w-0">
                  <Smartphone className="h-4 w-4 text-primary shrink-0" />
                  <span className="font-semibold text-sm text-foreground truncate">{selectedProduct.name}</span>
                </div>
                {selectedProduct.brand && (
                  <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/20 shrink-0 ml-2">
                    {selectedProduct.brand}
                  </span>
                )}
              </div>
              <div className="px-3 py-2.5 space-y-2">
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                  {selectedProduct.model && (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground text-[10px] uppercase tracking-wide">Modelo</span>
                      <span className="font-medium">{selectedProduct.model}</span>
                    </div>
                  )}
                  {(selectedProduct as any).color && (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground text-[10px] uppercase tracking-wide">Cor</span>
                      <span className="font-medium flex items-center gap-1">
                        <span className="inline-block h-2.5 w-2.5 rounded-full border border-border" style={{ background: (selectedProduct as any).color }} />
                        {(selectedProduct as any).color}
                      </span>
                    </div>
                  )}
                  {selectedProduct.capacity && (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground text-[10px] uppercase tracking-wide">Capacidade</span>
                      <span className="font-medium">{selectedProduct.capacity}</span>
                    </div>
                  )}
                  {selectedProduct.battery_percentage !== null && selectedProduct.battery_percentage !== undefined && (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground text-[10px] uppercase tracking-wide">Saúde da Bateria</span>
                      <span className="font-medium">{selectedProduct.battery_percentage}%</span>
                    </div>
                  )}
                  {selectedProduct.condition && (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground text-[10px] uppercase tracking-wide">Condição</span>
                      <span className="font-medium capitalize">{selectedProduct.condition}</span>
                    </div>
                  )}
                  {selectedProduct.imei && (
                    <div className="flex flex-col gap-0.5 col-span-2">
                      <span className="text-muted-foreground text-[10px] uppercase tracking-wide">IMEI</span>
                      <span className="font-mono text-[11px] bg-muted/70 px-1.5 py-0.5 rounded border border-border/70">{selectedProduct.imei}</span>
                    </div>
                  )}
                  {selectedProduct.store_id && (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground text-[10px] uppercase tracking-wide">Loja</span>
                      <span className="font-medium flex items-center gap-1">
                        <Store className="h-3 w-3 text-muted-foreground" />
                        {(storeMap.get(selectedProduct.store_id) as any)?.name ?? "—"}
                      </span>
                    </div>
                  )}
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground text-[10px] uppercase tracking-wide">Custo</span>
                    <span className="font-semibold text-foreground">{formatCurrency(Number(selectedProduct.cost_price))}</span>
                  </div>
                </div>
                {salePrice > 0 && (
                  <div className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-semibold border ${
                    profit >= 0
                      ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-500"
                      : "bg-destructive/10 border-destructive/20 text-destructive"
                  }`}>
                    <span>Lucro estimado</span>
                    <span className="text-sm">{formatCurrency(profit)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          </div>
          )}
          {step === 3 && (
          <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Valor de Venda (R$)</Label>
              <CurrencyInput
                value={form.sale_price}
                onChange={(e) => setForm({ ...form, sale_price: e.target.value })}
                placeholder="3500.00"
                required
                className="h-10"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1">
                <Tag className="h-3 w-3" /> Desconto (R$)
              </Label>
              <CurrencyInput
                value={form.discount}
                onChange={(e) => setForm({ ...form, discount: e.target.value })}
                placeholder="0.00"
                className="h-10"
              />
            </div>
          </div>

          {discount > 0 && (
            <div className="flex items-center justify-between rounded-lg bg-yellow-500/10 border border-yellow-500/20 px-3 py-2 text-xs">
              <span className="text-yellow-500">Valor com desconto</span>
              <span className="font-bold text-yellow-500">{formatCurrency(salePriceAfterDiscount)}</span>
            </div>
          )}

          {selectedProduct && (
            <NegotiationCard storeId={selectedProduct.store_id} base={Number(selectedProduct.sale_price) || 0} final={salePriceAfterDiscount}
              onPick={(p) => { const list = listPrice(Number(selectedProduct.sale_price) || 0, refFee); setForm({ ...form, sale_price: String(list), discount: String(Math.max(0, list - p)) }); }} />
          )}

          </div>
          )}
          {step === 2 && (
          <div className="space-y-4">
          {/* Trade-in */}
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-muted-foreground" />
              <div>
                <p className="text-sm font-medium">Aparelho na troca</p>
                <p className="text-[11px] text-muted-foreground">Cliente entrega como parte do pagamento</p>
              </div>
            </div>
            <Switch
              checked={form.has_trade_in}
              onCheckedChange={(v) => {
                setForm({
                  ...form,
                  has_trade_in: v,
                  trade_in_devices: v ? [{ name: "", brand: "iPhone", model: "", imei: "", value: "" }] : [],
                });
                if (v && requireEval) setEvalIndex(0);
              }}
            />
          </div>

          {form.has_trade_in && (
            <div className="space-y-4 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <div className="flex items-center justify-between border-b border-primary/10 pb-2">
                <p className="text-xs font-semibold text-primary">Aparelhos na Troca</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-[10px] gap-1 border-primary/30 text-primary hover:bg-primary/10 bg-background shadow-none"
                  onClick={() => {
                    const devices = form.trade_in_devices || [];
                    setForm({
                      ...form,
                      trade_in_devices: [...devices, { name: "", brand: "iPhone", model: "", imei: "", value: "" }],
                    });
                  }}
                >
                  <Plus className="h-3 w-3" /> Adicionar Aparelho
                </Button>
              </div>

              {(form.trade_in_devices || []).map((device: any, index: number) => (
                <div key={index} className="space-y-3 p-2.5 rounded-md border border-border/50 bg-background/50 relative">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Aparelho #{index + 1}</p>
                    {(form.trade_in_devices || []).length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-6 w-6 p-0 text-destructive hover:bg-destructive/10"
                        onClick={() => {
                          const devices = [...(form.trade_in_devices || [])];
                          devices.splice(index, 1);
                          setForm({ ...form, trade_in_devices: devices });
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>

                  {device.evaluation_id ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs">
                      <span className="min-w-0">
                        <span className="block font-semibold text-emerald-700 dark:text-emerald-300">Avaliado no simulador</span>
                        <span className="block text-muted-foreground">
                          {device.offer_max ? `Teto ${formatCurrency(Number(device.offer_max))} · ` : ""}combinado {formatCurrency(parseFloat(String(device.value)) || 0)}
                        </span>
                      </span>
                      <Button type="button" variant="outline" className="h-11 shrink-0" onClick={() => setEvalIndex(index)}>Reavaliar</Button>
                    </div>
                  ) : (
                    <Button type="button" className="h-12 w-full" variant={requireEval ? "default" : "outline"} onClick={() => setEvalIndex(index)}>
                      Avaliar aparelho no simulador (obrigatório)
                    </Button>
                  )}

                  {device.evaluation_id ? (
                    <>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Valor da troca (R$) *</Label>
                    <p className="text-[11px] text-muted-foreground">{device.offer_max ? `Teto da avaliação: ${formatCurrency(Number(device.offer_max))}. Pode pagar menos; quanto menos pagar, maior o seu ganho. Acima do teto, a venda vai para a aprovação do dono ou admin.` : "Pode pagar menos que a avaliação."}</p>
                    <CurrencyInput
                      value={device.value}
                      onChange={(e) => {
                        const devices = [...(form.trade_in_devices || [])];
                        devices[index].value = e.target.value;
                        setForm({ ...form, trade_in_devices: devices });
                      }}
                      placeholder="0.00"
                      className="h-10 bg-background"
                      disabled={!device.evaluation_id}
                      required
                    />
                  </div>
                    <div className="space-y-3 border-t border-border/50 pt-3">
                      <p className="text-[10px] font-bold uppercase text-muted-foreground">Dados do aparelho</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Nome *</Label>
                      <Input
                        value={device.name}
                        onChange={(e) => {
                          const devices = [...(form.trade_in_devices || [])];
                          devices[index].name = e.target.value;
                          setForm({ ...form, trade_in_devices: devices });
                        }}
                        placeholder="Ex: iPhone 11 64GB"
                        className="h-10 bg-background"
                        disabled={requireEval}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Marca</Label>
                      <Select
                        value={device.brand}
                        onValueChange={(v) => {
                          const devices = [...(form.trade_in_devices || [])];
                          devices[index].brand = v;
                          setForm({ ...form, trade_in_devices: devices });
                        }}
                      >
                        <SelectTrigger className="h-10 bg-background">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {["iPhone", "Samsung", "Xiaomi", "Outro"].map((b) => (
                            <SelectItem key={b} value={b}>
                              {b}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Modelo</Label>
                      <Input
                        value={device.model}
                        onChange={(e) => {
                          const devices = [...(form.trade_in_devices || [])];
                          devices[index].model = e.target.value;
                          setForm({ ...form, trade_in_devices: devices });
                        }}
                        placeholder="Ex: A2221"
                        className="h-10 bg-background"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">IMEI *</Label>
                      <Input
                        value={device.imei}
                        onChange={(e) => {
                          const devices = [...(form.trade_in_devices || [])];
                          devices[index].imei = e.target.value;
                          setForm({ ...form, trade_in_devices: devices });
                        }}
                        onBlur={async (e) => {
                          const typed = e.target.value.trim();
                          if (!typed) return;
                          const owner = await findProductByImei(supabase, typed);
                          if (imeiBlocksNewEntry(owner)) setDupImei({ imei: typed, owner });
                          else if (owner) toast.info(`Este aparelho já foi vendido pela loja (${owner.name}). Ao fechar a venda ele volta para o estoque.`);
                        }}
                        placeholder="Obrigatório (*#06#)"
                        className="h-10 bg-background"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Cor *</Label>
                      <Input
                        value={device.color ?? ""}
                        onChange={(e) => {
                          const devices = [...(form.trade_in_devices || [])];
                          devices[index].color = e.target.value;
                          setForm({ ...form, trade_in_devices: devices });
                        }}
                        placeholder="Ex: Preto"
                        className="h-10 bg-background"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Capacidade</Label>
                      <Input
                        value={device.capacity ?? ""}
                        onChange={(e) => {
                          const devices = [...(form.trade_in_devices || [])];
                          devices[index].capacity = e.target.value;
                          setForm({ ...form, trade_in_devices: devices });
                        }}
                        placeholder="Ex: 128GB"
                        className="h-10 bg-background"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Bateria (%) {/(apple|iphone)/i.test(`${device.brand ?? ""} ${device.model ?? ""} ${device.name ?? ""}`) ? "*" : ""}</Label>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100}
                        value={device.battery_percentage ?? ""}
                        onChange={(e) => {
                          const devices = [...(form.trade_in_devices || [])];
                          devices[index].battery_percentage = e.target.value;
                          setForm({ ...form, trade_in_devices: devices });
                        }}
                        placeholder="Ex: 87"
                        className="h-10 bg-background"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs">Observações do aparelho</Label>
                    <Input
                      value={device.notes ?? ""}
                      onChange={(e) => {
                        const devices = [...(form.trade_in_devices || [])];
                        devices[index].notes = e.target.value;
                        setForm({ ...form, trade_in_devices: devices });
                      }}
                      placeholder="Riscos, tela trocada, caixa, carregador..."
                      className="h-10 bg-background"
                    />
                  </div>

                    </div>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">O valor da troca parte da avaliação do simulador. Avalie o aparelho para continuar.</p>
                  )}
                </div>
              ))}
            </div>
          )}

          </div>
          )}
          {step === 4 && (
          <div className="space-y-4">
          {/* Pagamento */}
          <div className="space-y-3">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Forma de Pagamento</p>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1">
                  <Banknote className="h-3 w-3" /> Dinheiro
                </Label>
                <CurrencyInput
                  value={form.payment_cash}
                  onChange={(e) => setForm({ ...form, payment_cash: e.target.value })}
                  placeholder="0.00"
                  className="h-10"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1">
                  <CreditCard className="h-3 w-3" /> Cartão
                </Label>
                <CurrencyInput
                  value={form.payment_card}
                  onChange={(e) => setForm({ ...form, payment_card: e.target.value })}
                  placeholder="0.00"
                  className="h-10"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1">
                  <QrCode className="h-3 w-3" /> PIX
                </Label>
                <CurrencyInput
                  value={form.payment_pix}
                  onChange={(e) => setForm({ ...form, payment_pix: e.target.value })}
                  placeholder="0.00"
                  className="h-10"
                />
              </div>
            </div>

            {cardVal > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1">
                  <CreditCard className="h-3 w-3" /> Parcelas no Cartão
                </Label>
                <Select value={form.installments} onValueChange={(v) => setForm({ ...form, installments: v })}>
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 21 }, (_, i) => i + 1).map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}x {n > 1 ? `de ${formatCurrency(cardVal / n)}` : "à vista"}{cardRates[n] != null ? ` · taxa ${cardRates[n].toLocaleString("pt-BR")}%` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {cardRates[Number(form.installments)] != null && (
                  <p className="text-[11px] text-muted-foreground">
                    Taxa da maquininha em {form.installments}x: {cardRates[Number(form.installments)].toLocaleString("pt-BR")}% ({formatCurrency(cardVal * cardRates[Number(form.installments)] / 100)}) · você recebe {formatCurrency(cardVal * (1 - cardRates[Number(form.installments)] / 100))}
                  </p>
                )}
              </div>
            )}

            {(cardVal > 0 || pixVal > 0) && (
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1">
                  <Landmark className="h-3 w-3" /> Conta / Maquininha Destino
                </Label>
                <Select
                  value={form.destination_account_id}
                  onValueChange={(v) => setForm({ ...form, destination_account_id: v })}
                >
                  <SelectTrigger className="h-10">
                    <SelectValue placeholder="Selecione onde vai cair..." />
                  </SelectTrigger>
                  <SelectContent>
                    {bankAccounts
                      .filter((a) => a.store_id === selectedProduct.store_id)
                      .map((acc) => (
                        <SelectItem key={acc.id} value={acc.id}>
                          {acc.bank_name} ({acc.account_type})
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-muted-foreground">
                  As taxas configuradas serão aplicadas automaticamente e refletirão no saldo disponível.
                </p>
              </div>
            )}

            <div className="rounded-lg bg-muted/50 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Valor de venda</span>
                <span className="font-semibold">{formatCurrency(salePrice)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Desconto</span>
                  <span className="font-semibold text-yellow-500">-{formatCurrency(discount)}</span>
                </div>
              )}
              {form.has_trade_in && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Aparelho na troca</span>
                  <span className="font-semibold text-primary">-{formatCurrency(tradeInVal)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Dinheiro + Cartão + PIX</span>
                <span className="font-semibold">{formatCurrency(cashVal + cardVal + pixVal)}</span>
              </div>
              {salePriceAfterDiscount > 0 && (
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Quanto do valor já foi pago"
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(((salePriceAfterDiscount - remaining) / salePriceAfterDiscount) * 100))}>
                  <div className={`h-full transition-all ${Math.abs(remaining) < 0.01 ? "bg-emerald-500" : remaining < 0 ? "bg-destructive" : "bg-primary"}`}
                    style={{ width: `${Math.max(0, Math.min(100, ((salePriceAfterDiscount - remaining) / salePriceAfterDiscount) * 100))}%` }} />
                </div>
              )}
              <div className="border-t border-border pt-1 flex justify-between">
                <span className="font-medium">Restante</span>
                <span className={`font-bold ${Math.abs(remaining) < 0.01 ? "text-primary" : "text-destructive"}`}>
                  {formatCurrency(remaining)}
                </span>
              </div>
            </div>
          </div>

          {/* Garantia + Comissão */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1">
                <Shield className="h-3 w-3" /> Garantia (dias)
              </Label>
              <Select value={form.warranty_days} onValueChange={(v) => setForm({ ...form, warranty_days: v })}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[7, 15, 30, 60, 90, 180, 365].map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {d} dias{d === 90 ? " (padrão)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1">
                <Percent className="h-3 w-3" /> Comissão (%)
                <span className="ml-1 text-[9px] text-muted-foreground font-normal">(faixa automática)</span>
              </Label>
              <div className="min-h-10 rounded-md border border-border bg-muted/40 flex items-center px-3 py-1.5 text-sm text-muted-foreground gap-2 cursor-not-allowed">
                <Shield className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {form.commission_percent}% — {commissionTierText || "definida pelas vendas do mês"}
                </span>
              </div>
            </div>
          </div>

          </div>
          )}
          {(step === 3 || step === 5) && selectedProduct && (
            <CommissionSummary storeId={selectedProduct.store_id} base={Number(selectedProduct.sale_price) || 0} final={salePriceAfterDiscount}
              cardPart={cardVal} installments={parseInt(form.installments) || 1} saleCommission={commissionValue} salePercent={parseFloat(form.commission_percent) || 0} tier={commissionTier} />
          )}

          {step === 4 && (
          <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Observações</Label>
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Observações da venda..."
              className="min-h-[60px]"
            />
          </div>

          {/* Data Retroativa */}
          <div className="border border-amber-500/30 rounded-xl p-3 bg-amber-500/5 space-y-1.5">
            <Label className="text-xs font-bold text-amber-600 flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5" />
              Data da Venda (Retroativa)
            </Label>
            <p className="text-[11px] text-muted-foreground">
              Opcional. Escolha a data se o aparelho foi vendido em uma data retroativa.
            </p>
            <Input
              type="date"
              value={form.retro_date}
              onChange={(e) => setForm({ ...form, retro_date: e.target.value })}
              className="h-10 border-amber-500/30"
            />
          </div>

          </div>
          )}
          {step === 5 && (
            <div className="space-y-4">
              <section aria-label="Resumo da venda" className="space-y-1.5 rounded-xl border border-border bg-card p-3 text-sm">
                <Row k="Cliente" v={selectedCustomer?.name || customerSearch || "Venda avulsa"} />
                <Row k="Aparelho" v={selectedProduct?.name ?? "—"} />
                <Row k="Valor de venda" v={formatCurrency(salePrice)} />
                {discount > 0 && <Row k="Desconto" v={`-${formatCurrency(discount)}`} tone="warn" />}
                <Row k="Valor final" v={formatCurrency(salePriceAfterDiscount)} strong />
                {form.has_trade_in && (form.trade_in_devices || []).map((d: any, i: number) => (
                  <Row key={i} k={`Troca: ${d.name || "aparelho"}`} v={`-${formatCurrency(parseFloat(String(d.value)) || 0)}`} />
                ))}
                {cashVal > 0 && <Row k="Dinheiro" v={formatCurrency(cashVal)} />}
                {cardVal > 0 && <Row k="Cartão" v={`${formatCurrency(cardVal)} em ${form.installments}x`} />}
                {pixVal > 0 && <Row k="PIX" v={formatCurrency(pixVal)} />}
                <Row k="Garantia" v={`${form.warranty_days} dias`} />
              </section>
              {needsApproval && (
                <p role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                  {belowFloorApproval && aboveCeilingApproval ? "Esta venda está abaixo do valor sem juros do aparelho e a troca passa do teto da avaliação."
                    : aboveCeilingApproval ? "O valor da troca passa do teto da avaliação."
                    : "Esta venda está abaixo do valor sem juros do aparelho."}{" "}Ao confirmar, ela vai para a aprovação do dono ou admin e o aparelho fica reservado até lá.
                </p>
              )}
            </div>
          )}

          <div className={`sticky z-10 -mx-1 space-y-2 border-t border-border bg-background/95 px-1 pb-1 pt-2 backdrop-blur ${inline ? "bottom-16 sm:bottom-0" : "bottom-0"}`}>
            {step >= 1 && selectedProduct && (
              <NegotiationBar storeId={selectedProduct.store_id} final={salePriceAfterDiscount} profit={profit} discount={discount}
                commissionPercent={parseFloat(form.commission_percent) || 0} tradeGain={tradeGain} hasTradeIn={devices.length > 0} />
            )}
            {!stepOk && step < LAST_SALE_STEP && <p className="text-[11px] text-destructive" role="alert">{stepHint}</p>}
            <div className="flex gap-2">
              {step > 0 && <Button type="button" variant="outline" className="h-12 flex-1" onClick={() => setStep(step - 1)}><ArrowLeft className="mr-1 h-4 w-4" aria-hidden="true" />Voltar</Button>}
              {step < LAST_SALE_STEP
                ? <Button type="button" className="h-12 flex-[2] font-semibold" disabled={!stepOk} onClick={() => setStep(step + 1)}>Continuar<ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" /></Button>
                : <Button type="submit" className="h-12 flex-[2] font-semibold" disabled={loading || !form.product_id || Math.abs(remaining) > 0.01}>
                    {loading ? "Registrando..." : needsApproval ? "Enviar para aprovação" : "Registrar Venda"}
                  </Button>}
            </div>
          </div>
          <ImeiDuplicateDialog imei={dupImei?.imei ?? null} owner={dupImei?.owner ?? null} onClose={() => setDupImei(null)} />
          <TradeInEvaluationDialog open={evalIndex !== null} onOpenChange={(v) => { if (!v) setEvalIndex(null); }} storeId={selectedProduct?.store_id ?? (activeStoreId !== "all" ? activeStoreId : null)} customer={selectedCustomer} onPicked={pickEvaluated} />
        </form>
  );

  if (inline) return formEl;

  return (
    <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetForm(); }}>
      <DialogTrigger asChild>
        <Button className="gap-2 h-10" disabled={activeStoreId === "all"}>
          <Plus className="h-4 w-4" /> Nova Venda
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">Registrar Venda</DialogTitle>
        </DialogHeader>
        {formEl}
      </DialogContent>
    </Dialog>
  );
};