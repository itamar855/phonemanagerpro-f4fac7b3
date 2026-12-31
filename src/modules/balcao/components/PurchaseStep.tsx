/* eslint-disable @typescript-eslint/no-explicit-any */
// Passo "Compra" do Balcão: o cliente vende o aparelho para a loja (sem venda junto).
import { useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, PiggyBank, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useMyCommissionRule } from "@/hooks/features/commission/useCommission";
import { commissionOn } from "@/lib/savingCommission";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/components/features/vendas/types";
import { PURCHASE_APPROVAL_LIMIT, purchaseSaving, registerDevicePurchase, validatePurchase, type PurchaseMethod } from "@/lib/services/devicePurchase";
import type { TradeInHandoff } from "@/lib/tradeinHandoff";
import { triggerWebhook } from "@/utils/webhookSender";
import { logAction } from "@/utils/auditLogger";
import type { CustomerRow } from "../../troca/api/db";

interface Props {
  storeId: string;
  customer: CustomerRow | null;
  tradeIn: TradeInHandoff;
  isManager: boolean;
  bankAccounts: any[];
  onDone: () => void;
}

const card = "glass rounded-2xl border border-border/50 bg-card/70 p-4";

export function PurchaseStep({ storeId, customer, tradeIn, isManager, bankAccounts, onDone }: Props) {
  const { user } = useAuth();
  const [imei, setImei] = useState(tradeIn.imei ?? "");
  const [color, setColor] = useState("");
  const [battery, setBattery] = useState("");
  const [method, setMethod] = useState<PurchaseMethod>("dinheiro");
  const [accountId, setAccountId] = useState("");
  const [lockChecked, setLockChecked] = useState(false);
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const agreed = tradeIn.value;
  const saving = purchaseSaving(tradeIn.offerMax, agreed);
  const rule = useMyCommissionRule(storeId, "trade_in_saving").data ?? null;
  const gain = commissionOn(rule, saving);
  const overLimit = PURCHASE_APPROVAL_LIMIT != null && agreed > PURCHASE_APPROVAL_LIMIT;

  const input = {
    userId: user?.id ?? "", storeId, seller: customer,
    device: { name: tradeIn.name, brand: tradeIn.brand, model: tradeIn.model, imei, color, battery_percentage: battery },
    agreedValue: agreed, offerMax: tradeIn.offerMax, evaluationId: tradeIn.evaluationId,
    method, accountId, lockChecked, approved: approved && isManager,
  };
  const problem = validatePurchase(input);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || busy || submitting.current) return;
    if (problem) { toast.error(problem); return; }
    submitting.current = true;
    setBusy(true);
    try {
      const r = await registerDevicePurchase(input, {
        db: supabase,
        afterPurchase: (p, sid) => { triggerWebhook("device_purchased" as any, sid, p); logAction("CREATE_RECORD" as any, "products", p.id, null, { source: "compra_avulsa", value: agreed }, sid); },
      });
      if (!r.ok) { toast.error(r.message); return; }
      toast.success(`Compra registrada: ${formatCurrency(agreed)} saíram do caixa e o aparelho entrou no estoque.`);
      onDone();
    } catch (err: any) {
      toast.error("Erro inesperado ao registrar a compra: " + err.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="bal-purchase" className="space-y-3">
      <h2 id="bal-purchase" className="font-display text-xl font-bold">Comprar o aparelho</h2>
      <form onSubmit={submit} className="space-y-3">
        {rule && (
          <section aria-label="Quanto você ganha nesta compra" aria-live="polite"
            className="sticky top-2 z-10 space-y-1 rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/20 via-emerald-500/10 to-card p-4 shadow-lg backdrop-blur">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><PiggyBank className="h-4 w-4 text-emerald-500" aria-hidden="true" />Você ganha nesta compra</p>
            <p className={"font-display text-4xl font-extrabold tabular-nums " + (gain > 0 ? "text-emerald-500" : "text-muted-foreground")}>{formatCurrency(gain)}</p>
            <p className="text-xs text-muted-foreground">
              {saving > 0
                ? `Teto ${formatCurrency(tradeIn.offerMax ?? 0)} − combinado ${formatCurrency(agreed)} = economia de ${formatCurrency(saving)} · ${rule.mode === "percent" ? `${rule.value}% da economia` : "valor fixo"}`
                : "Quanto mais abaixo do teto você fechar, mais você ganha."}
            </p>
          </section>
        )}
        <div className={card}>
          <p className="font-semibold">{tradeIn.name}</p>
          <p className="text-2xl font-bold tabular-nums">{formatCurrency(agreed)}</p>
          {saving > 0 && <p className="text-sm text-muted-foreground">Economia sobre o teto do simulador ({formatCurrency(tradeIn.offerMax ?? 0)}): <strong className="text-foreground">{formatCurrency(saving)}</strong></p>}
        </div>

        <div className={card + " space-y-2"}>
          <h3 className="text-sm font-semibold">Quem está vendendo</h3>
          {customer ? (
            <p className="text-sm">{customer.name} · CPF {customer.cpf || <span className="text-destructive">faltando</span>} · {customer.phone || <span className="text-destructive">telefone faltando</span>}</p>
          ) : (
            <p className="text-sm text-destructive">Cliente não identificado. Volte ao início e escolha o cadastro do cliente.</p>
          )}
          <Label htmlFor="bal-imei">IMEI do aparelho</Label>
          <Input id="bal-imei" inputMode="numeric" className="h-12" value={imei} onChange={(e) => setImei(e.target.value)} placeholder="15 números (*#06#)" />
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="bal-color">Cor</Label>
              <Input id="bal-color" className="h-12" value={color} onChange={(e) => setColor(e.target.value)} placeholder="Ex: Preto" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="bal-battery">Saúde da bateria (%)</Label>
              <Input id="bal-battery" type="number" inputMode="numeric" min={0} max={100} className="h-12" value={battery} onChange={(e) => setBattery(e.target.value)} placeholder="Ex: 87" />
            </div>
          </div>
        </div>

        <div className={card + " space-y-2"}>
          <h3 className="text-sm font-semibold">Como pagar</h3>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Forma de pagamento">
            {([["dinheiro", "Dinheiro do caixa"], ["pix", "Pix / banco"]] as const).map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={method === v} onClick={() => setMethod(v)}
                className={"min-h-[48px] rounded-xl border px-3 text-sm font-medium " + (method === v ? "border-primary bg-primary/15 text-primary" : "border-border/50")}>
                {label}
              </button>
            ))}
          </div>
          {method === "pix" && bankAccounts.length > 0 && (
            <select aria-label="Conta de onde sai o Pix" className="h-12 w-full rounded-xl border border-border/50 bg-background px-3 text-sm" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Conta (opcional)</option>
              {bankAccounts.map((a) => <option key={a.id} value={a.id}>{a.bank_name}</option>)}
            </select>
          )}
          <p className="text-xs text-muted-foreground">O caixa da loja precisa estar aberto. A saída fica registrada nele.</p>
        </div>

        <div className={card + " space-y-3"}>
          <label className="flex min-h-[44px] items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1 h-5 w-5" checked={lockChecked} onChange={(e) => setLockChecked(e.target.checked)} />
            <span>Conferi iCloud/Google e o aparelho não está bloqueado nem com restrição.</span>
          </label>
          {overLimit && (
            <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" aria-hidden="true" />
              {isManager ? (
                <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 h-5 w-5" checked={approved} onChange={(e) => setApproved(e.target.checked)} /><span>Compra acima do limite. Aprovo como dono/gerente.</span></label>
              ) : <span>Compra acima do limite: precisa da aprovação do dono ou gerente.</span>}
            </div>
          )}
        </div>

        <Button type="submit" className="h-14 w-full text-base" disabled={busy || !!problem}>
          <CheckCircle2 className="mr-2 h-5 w-5" /> {busy ? "Registrando..." : `Pagar ${formatCurrency(agreed)} e registrar compra`}
        </Button>
        {problem && <p className="text-center text-sm text-muted-foreground" role="status">{problem}</p>}
      </form>
    </section>
  );
}
