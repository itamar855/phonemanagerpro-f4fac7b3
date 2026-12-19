import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2, Search, Zap, FileText, Tag } from "lucide-react";
import { AccessoryGainCard } from "./AccessoryGainCard";

type Accessory = { id: string; store_id: string; name: string; category: string; brand: string | null; quantity: number; cost_price: number; sale_price: number | null };
type CartItem = { acc: Accessory; qty: number; price: number };

interface PdvFormModalProps {
  pdvOpen: boolean;
  setPdvOpen: (open: boolean) => void;
  resetPdv: () => void;
  activeStoreId: string | null;
  accSearch: string;
  setAccSearch: (search: string) => void;
  filteredAcc: Accessory[];
  addToCart: (acc: Accessory) => void;
  cart: CartItem[];
  updateCartQty: (id: string, qty: number) => void;
  updateCartPrice: (id: string, price: number) => void;
  pdvPayment: any;
  setPdvPayment: (payment: any) => void;
  stores: any[];
  sellers: { id: string; name: string }[];
  /** vendedor já marcado ao abrir (vazio para admin/dono) */
  defaultSellerId: string;
  handlePdvSubmit: (
    gerarNotinha: boolean,
    pdvCash: number,
    pdvCard: number,
    pdvPix: number,
    pdvTroco: number,
    cartTotal: number,
    subtotal?: number,
    discount?: number,
    discountType?: "fixed" | "percent"
  ) => void;
  loading: boolean;
}

const formatCurrency = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);

export const PdvFormModal: React.FC<PdvFormModalProps> = ({
  pdvOpen,
  setPdvOpen,
  resetPdv,
  activeStoreId,
  accSearch,
  setAccSearch,
  filteredAcc,
  addToCart,
  cart,
  updateCartQty,
  updateCartPrice,
  pdvPayment,
  setPdvPayment,
  stores,
  sellers,
  defaultSellerId,
  handlePdvSubmit,
  loading
}) => {
  const [discountInput, setDiscountInput] = useState("");
  const [discountType, setDiscountType] = useState<"fixed" | "percent">("fixed");

  // abre com o vendedor padrão (a própria pessoa; admin/dono escolhem)
  useEffect(() => {
    if (pdvOpen && !pdvPayment.seller_id && defaultSellerId) setPdvPayment({ ...pdvPayment, seller_id: defaultSellerId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdvOpen, defaultSellerId]);

  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const rawDiscount = parseFloat(discountInput) || 0;
  const discountValue = discountType === "percent"
    ? Math.min(subtotal, Math.max(0, (subtotal * rawDiscount) / 100))
    : Math.min(subtotal, Math.max(0, rawDiscount));
  const cartTotal = Math.max(0, subtotal - discountValue);

  const pdvCash = parseFloat(pdvPayment.cash) || 0;
  const pdvCard = parseFloat(pdvPayment.card) || 0;
  const pdvPix = parseFloat(pdvPayment.pix) || 0;
  const pdvRemaining = cartTotal - pdvCash - pdvCard - pdvPix;
  const pdvTroco = pdvCash > cartTotal && pdvCard === 0 && pdvPix === 0 ? pdvCash - cartTotal : 0;

  const handleModalClose = (open: boolean) => {
    setPdvOpen(open);
    if (!open) {
      setDiscountInput("");
      setDiscountType("fixed");
      resetPdv();
    }
  };

  return (
    <Dialog open={pdvOpen} onOpenChange={handleModalClose}>
      <DialogTrigger asChild>
        <Button className="gap-2 h-10 border bg-transparent text-foreground hover:bg-muted" disabled={activeStoreId === "all"}>
          <Zap className="h-4 w-4 text-yellow-500" /> PDV Rápido
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle className="font-display flex items-center gap-2"><Zap className="h-4 w-4 text-yellow-500" /> PDV — Venda Rápida</DialogTitle></DialogHeader>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input value={accSearch} onChange={e => setAccSearch(e.target.value)} placeholder="Buscar acessório..." className="pl-9 h-10" />
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {filteredAcc.length > 0 ? filteredAcc.map(a => (
                <div key={a.id} className="flex items-center justify-between rounded-lg border border-border/50 p-3 cursor-pointer hover:border-primary/40 hover:bg-primary/5 transition-colors" onClick={() => addToCart(a)}>
                  <div><p className="text-sm font-medium">{a.name}</p><p className="text-[10px] text-muted-foreground">{a.brand && `${a.brand} · `}Estoque: {a.quantity}</p></div>
                  <div className="text-right"><p className="text-sm font-bold text-primary">{formatCurrency(a.sale_price ?? a.cost_price)}</p><p className="text-[10px] text-muted-foreground">+ Adicionar</p></div>
                </div>
              )) : <p className="text-xs text-muted-foreground text-center py-8">Nenhum acessório disponível</p>}
            </div>
          </div>
          <div className="space-y-3">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Carrinho</p>
            {cart.length === 0 ? (
              <div className="flex items-center justify-center h-32 text-muted-foreground text-xs border border-dashed border-border rounded-lg">Clique nos produtos para adicionar</div>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {cart.map(item => (
                  <div key={item.acc.id} className="rounded-lg border border-border/50 p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium truncate flex-1">{item.acc.name}</p>
                      <Button className="h-6 w-6 p-0 bg-transparent text-destructive hover:bg-destructive/10 border-0 shadow-none shrink-0" onClick={() => updateCartQty(item.acc.id, 0)}><Trash2 className="h-3 w-3" /></Button>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1">
                        <Button className="h-7 w-7 p-0 border bg-transparent text-foreground hover:bg-muted" onClick={() => updateCartQty(item.acc.id, item.qty - 1)}>-</Button>
                        <span className="text-sm font-bold w-6 text-center">{item.qty}</span>
                        <Button className="h-7 w-7 p-0 border bg-transparent text-foreground hover:bg-muted" onClick={() => updateCartQty(item.acc.id, item.qty + 1)}>+</Button>
                      </div>
                      <CurrencyInput value={item.price} onChange={e => updateCartPrice(item.acc.id, parseFloat(e.target.value) || 0)} className="h-7 text-xs w-24" />
                      <span className="text-sm font-bold text-primary ml-auto">{formatCurrency(item.price * item.qty)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {cart.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-border">
                {/* Resumo de Valores: Subtotal, Desconto e Total */}
                <div className="space-y-2 bg-muted/30 p-2.5 rounded-lg border border-border/60">
                  <div className="flex justify-between items-center text-xs text-muted-foreground">
                    <span>Subtotal ({cart.reduce((s, i) => s + i.qty, 0)} itens)</span>
                    <span className="font-semibold text-foreground">{formatCurrency(subtotal)}</span>
                  </div>

                  {/* Campo de Desconto */}
                  <div className="flex items-center gap-2 pt-1 border-t border-border/40">
                    <div className="flex items-center gap-1.5 flex-1">
                      <Tag className="h-3.5 w-3.5 text-yellow-500 shrink-0" />
                      <Label className="text-[11px] font-semibold shrink-0">Desconto:</Label>
                      <CurrencyInput
                        value={discountInput}
                        onChange={e => setDiscountInput(e.target.value)}
                        placeholder="0.00"
                        className="h-7 text-xs flex-1 bg-background"
                      />
                    </div>
                    <div className="flex rounded-md border border-border overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => setDiscountType("fixed")}
                        className={`px-2 py-0.5 text-[11px] font-bold transition-colors ${
                          discountType === "fixed"
                            ? "bg-primary text-primary-foreground"
                            : "bg-background text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        R$
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscountType("percent")}
                        className={`px-2 py-0.5 text-[11px] font-bold transition-colors ${
                          discountType === "percent"
                            ? "bg-primary text-primary-foreground"
                            : "bg-background text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        %
                      </button>
                    </div>
                  </div>

                  {discountValue > 0 && (
                    <div className="flex justify-between items-center text-xs text-yellow-500 font-semibold">
                      <span>Desconto {discountType === "percent" ? `(${rawDiscount}%)` : ""}</span>
                      <span>-{formatCurrency(discountValue)}</span>
                    </div>
                  )}

                  <div className="flex justify-between items-center pt-1.5 border-t border-border/60">
                    <span className="font-semibold text-sm">Total a Pagar</span>
                    <span className="font-display font-bold text-lg text-primary">{formatCurrency(cartTotal)}</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Loja</Label>
                  <Select value={pdvPayment.store_id} onValueChange={v => setPdvPayment({ ...pdvPayment, store_id: v })}>
                    <SelectTrigger className="h-9"><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent>{stores.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2 space-y-1.5">
                    <Label className="text-xs font-semibold">Vendedor(a) desta venda *</Label>
                    <Select value={pdvPayment.seller_id || undefined} onValueChange={(v) => setPdvPayment({ ...pdvPayment, seller_id: v })}>
                      <SelectTrigger className={`h-9 ${pdvPayment.seller_id ? "" : "border-destructive/60"}`} aria-label="Vendedor da venda" aria-required="true">
                        <SelectValue placeholder="Quem vendeu? Escolha..." />
                      </SelectTrigger>
                      <SelectContent>
                        {sellers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-2 space-y-1.5">
                    <Label htmlFor="pdv-cliente" className="text-xs">Cliente / Empresa (Opcional)</Label>
                    <Input id="pdv-cliente" value={pdvPayment.customer} onChange={e => setPdvPayment({ ...pdvPayment, customer: e.target.value })} placeholder="Nome do cliente/empresa" autoComplete="off" className="h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pdv-telefone" className="text-xs">Telefone / WhatsApp (Opcional)</Label>
                    <Input id="pdv-telefone" type="tel" inputMode="tel" autoComplete="off" value={pdvPayment.phone ?? ""} onChange={e => setPdvPayment({ ...pdvPayment, phone: e.target.value })} placeholder="(87) 99999-9999" className="h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">CPF / CNPJ (Opcional)</Label>
                    <Input value={pdvPayment.cpfCnpj} onChange={e => setPdvPayment({ ...pdvPayment, cpfCnpj: e.target.value })} placeholder="000.000.000-00" className="h-9" />
                  </div>
                </div>
                <AccessoryGainCard
                  storeId={activeStoreId === "all" ? pdvPayment.store_id : activeStoreId}
                  sellerId={pdvPayment.seller_id}
                  sellerName={sellers.find((x) => x.id === pdvPayment.seller_id)?.name}
                  saleAmount={cartTotal}
                />
                <div className="grid grid-cols-3 gap-2">
                  {[["cash","Dinheiro"], ["card","Cartão"], ["pix","PIX"]].map(([k, l]) => (
                    <div key={k} className="space-y-1">
                      <Label className="text-[10px]">{l}</Label>
                      <CurrencyInput value={(pdvPayment as any)[k]} onChange={e => setPdvPayment({ ...pdvPayment, [k]: e.target.value })} placeholder="0.00" className="h-9 text-xs" />
                    </div>
                  ))}
                </div>
                <div className={`flex justify-between text-sm font-bold rounded-lg p-2 ${Math.abs(pdvRemaining) < 0.01 ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive"}`}>
                  <span>{pdvTroco > 0 ? "Troco" : "Restante"}</span>
                  <span>{formatCurrency(pdvTroco > 0 ? pdvTroco : pdvRemaining)}</span>
                </div>
                <div className="flex flex-col gap-2">
                  <Button
                    className="w-full h-10 font-semibold"
                    onClick={() => handlePdvSubmit(false, pdvCash, pdvCard, pdvPix, pdvTroco, cartTotal, subtotal, discountValue, discountType)}
                    disabled={loading || (Math.abs(pdvRemaining) > 0.01 && pdvTroco === 0) || !activeStoreId}
                  >
                    {loading ? "Registrando..." : `Finalizar — ${formatCurrency(cartTotal)}`}
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full h-10 font-semibold border-primary/50 text-primary hover:bg-primary/5"
                    onClick={() => handlePdvSubmit(true, pdvCash, pdvCard, pdvPix, pdvTroco, cartTotal, subtotal, discountValue, discountType)}
                    disabled={loading || (Math.abs(pdvRemaining) > 0.01 && pdvTroco === 0) || !activeStoreId}
                  >
                    <FileText className="h-4 w-4 mr-2" />
                    Finalizar e Gerar Notinha
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
