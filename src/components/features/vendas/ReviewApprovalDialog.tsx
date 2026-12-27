/* eslint-disable @typescript-eslint/no-explicit-any */
// Revisar e aprovar: dono/admin/gerente corrigem preço, desconto, o que foi pago pelo aparelho do cliente e os
// pagamentos do pedido antes de aprovar. A venda é criada com o formulário revisado; o pedido original fica como está.
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { computeSaleTotals, type PhoneSaleForm, type SaleProduct } from "@/lib/services/phoneSaleCheckout";
import { tradeInGain } from "@/lib/negotiationFigures";
import type { ApprovalRequest } from "@/lib/services/saleApproval";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function ReviewApprovalDialog({ req, product, productName, open, busy, onOpenChange, onConfirm }: {
  req: ApprovalRequest | null;
  product: SaleProduct | null;
  productName: string;
  open: boolean;
  busy?: boolean;
  onOpenChange: (v: boolean) => void;
  onConfirm: (form: PhoneSaleForm) => void;
}) {
  const [form, setForm] = useState<PhoneSaleForm | null>(null);
  const [ceilings, setCeilings] = useState<Record<string, number>>({});

  useEffect(() => { if (open && req) setForm({ ...req.payload.form, trade_in_devices: (req.payload.form.trade_in_devices ?? []).map((d) => ({ ...d })) }); }, [open, req]);

  // teto de cada avaliação do simulador (para mostrar o ganho e avisar se pagaram acima)
  useEffect(() => {
    const ids = (req?.payload.form.trade_in_devices ?? []).map((d) => d.evaluation_id).filter(Boolean) as string[];
    if (!open || !ids.length) return;
    let live = true;
    (async () => {
      try {
        const { data } = await (supabase as any).from("tradein_evaluations").select("id, offer_max").in("id", ids);
        if (live && data) setCeilings(Object.fromEntries(data.map((r: any) => [r.id, Number(r.offer_max)])));
      } catch { /* sem teto: só não mostra o ganho */ }
    })();
    return () => { live = false; };
  }, [open, req]);

  const t = useMemo(() => (form && product ? computeSaleTotals(form, product) : null), [form, product]);
  if (!req || !form || !t || !product) return null;

  const set = (patch: Partial<PhoneSaleForm>) => setForm({ ...form, ...patch });
  const devices = form.has_trade_in ? form.trade_in_devices ?? [] : [];
  const setDevice = (i: number, value: string) => set({ trade_in_devices: devices.map((d, j) => (j === i ? { ...d, value } : d)) });
  const gain = tradeInGain(devices.map((d) => ({ value: d.value, offer_max: d.evaluation_id ? ceilings[d.evaluation_id] : null })));
  const changed = Math.abs(t.salePriceAfterDiscount - req.offered_price) > 0.005;
  const ok = Math.abs(t.remaining) <= 0.01 && t.salePriceAfterDiscount > 0;
  const field = (label: string, value: string, onChange: (v: string) => void, id: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <CurrencyInput id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder="0.00" className="h-11" />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">Revisar e aprovar</DialogTitle>
          <DialogDescription>{productName} · pedido enviado por {money(req.offered_price)} · limite {money(req.floor_price)}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3">
          {field("Valor de venda (R$)", form.sale_price, (v) => set({ sale_price: v }), "rev-preco")}
          {field("Desconto (R$)", form.discount, (v) => set({ discount: v }), "rev-desc")}
        </div>
        <p className="flex justify-between rounded-lg bg-muted/50 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Valor final</span>
          <span className="font-bold tabular-nums">{money(t.salePriceAfterDiscount)}</span>
        </p>

        {devices.length > 0 && (
          <fieldset className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-3">
            <legend className="px-1 text-xs font-semibold text-primary">Aparelho do cliente (por quanto foi pego)</legend>
            {devices.map((d, i) => {
              const ceiling = d.evaluation_id ? ceilings[d.evaluation_id] : undefined;
              const above = ceiling != null && (parseFloat(String(d.value)) || 0) > ceiling;
              return (
                <div key={i} className="space-y-1.5">
                  {field(`${d.name || `Aparelho ${i + 1}`}${ceiling != null ? ` · teto ${money(ceiling)}` : " · sem avaliação no simulador"}`, String(d.value ?? ""), (v) => setDevice(i, v), `rev-troca-${i}`)}
                  {above && <p className="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400"><AlertTriangle className="h-3 w-3" aria-hidden="true" />Acima do teto da avaliação.</p>}
                </div>
              );
            })}
            {gain > 0 && <p className="text-[11px] text-muted-foreground">Ganho da troca para a vendedora: {money(gain)} abaixo do teto.</p>}
          </fieldset>
        )}

        <div className="grid grid-cols-3 gap-3">
          {field("Dinheiro", form.payment_cash, (v) => set({ payment_cash: v }), "rev-din")}
          {field("Cartão", form.payment_card, (v) => set({ payment_card: v }), "rev-cartao")}
          {field("PIX", form.payment_pix, (v) => set({ payment_pix: v }), "rev-pix")}
        </div>
        <div className="flex items-center justify-between text-xs" role="status" aria-live="polite">
          <span className={ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}>
            {ok ? "Pagamentos fecham com o valor." : `${t.remaining > 0 ? "Falta" : "Sobra"} ${money(Math.abs(t.remaining))} nos pagamentos.`}
          </span>
          {!ok && t.remaining > 0 && (
            <Button type="button" variant="outline" className="h-9" onClick={() => set({ payment_pix: String(Math.round(((parseFloat(form.payment_pix) || 0) + t.remaining) * 100) / 100) })}>Colocar o resto no PIX</Button>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="rev-obs" className="text-xs">Observações</Label>
          <Input id="rev-obs" value={form.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} className="h-11" />
        </div>

        {changed && <p className="text-xs text-muted-foreground">Você alterou o valor: de {money(req.offered_price)} para {money(t.salePriceAfterDiscount)}. A comissão da vendedora sai sobre o valor revisado.</p>}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-12" onClick={() => onOpenChange(false)}>Voltar</Button>
          <Button className="h-12" disabled={!ok || busy} onClick={() => onConfirm(form)}>{busy ? "Aprovando…" : `Aprovar por ${money(t.salePriceAfterDiscount)}`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
