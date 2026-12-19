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
  Shield, Percent, CalendarDays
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
import { findProductByImei, type ImeiOwner } from "@/lib/imeiLookup";
import { CustomerPicker } from "@/components/features/customers/CustomerPicker";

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
  const formEl = (
        <form onSubmit={handleSubmit} className="space-y-4">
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
              onCheckedChange={(v) =>
                setForm({
                  ...form,
                  has_trade_in: v,
                  trade_in_devices: v ? [{ name: "", brand: "iPhone", model: "", imei: "", value: "" }] : [],
                })
              }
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
                      <Label className="text-xs">IMEI</Label>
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
                          if (owner) setDupImei({ imei: typed, owner });
                        }}
                        placeholder="Opcional"
                        className="h-10 bg-background"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Cor</Label>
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
                      <Label className="text-xs">Bateria (%)</Label>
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

                  <div className="space-y-1.5">
                    <Label className="text-xs">Valor da troca (R$) *</Label>
                    <CurrencyInput
                      value={device.value}
                      onChange={(e) => {
                        const devices = [...(form.trade_in_devices || [])];
                        devices[index].value = e.target.value;
                        setForm({ ...form, trade_in_devices: devices });
                      }}
                      placeholder="0.00"
                      className="h-10 bg-background"
                      required
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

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

          {selectedProduct && (
            <CommissionSummary storeId={selectedProduct.store_id} base={Number(selectedProduct.sale_price) || 0} final={salePriceAfterDiscount}
              cardPart={cardVal} installments={parseInt(form.installments) || 1} saleCommission={commissionValue} salePercent={parseFloat(form.commission_percent) || 0} tier={commissionTier} />
          )}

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

          <Button
            type="submit"
            className="w-full h-11 font-semibold"
            disabled={loading || !form.product_id || Math.abs(remaining) > 0.01}
          >
            {loading ? "Registrando..." : "Registrar Venda"}
          </Button>
          <ImeiDuplicateDialog imei={dupImei?.imei ?? null} owner={dupImei?.owner ?? null} onClose={() => setDupImei(null)} />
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