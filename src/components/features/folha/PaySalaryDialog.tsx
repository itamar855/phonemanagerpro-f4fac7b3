/* eslint-disable @typescript-eslint/no-explicit-any */
// Pagar o salário do mês (só o dono; a trava de verdade está na função pay_salary do banco).
// O salário sai de uma conta bancária por Pix ou transferência. O vale em aberto é descontado do salário.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { convertToWebP, RECEIPT_IMAGE } from "@/utils/imageOptimizer";
import { generateSalaryReceiptPDF, competenceLabel } from "@/utils/salaryReceipt";
import { maxSalaryDiscount, validateSalaryPayment, type PayrollPerson } from "@/lib/payroll";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const friendly = (m: string) => (m ?? "").replace(/^[A-Z_]+:\s*/, "") || "Erro inesperado.";
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const selectCls = "mt-1 h-11 w-full rounded-md border border-input bg-background px-3 text-base md:text-sm";

interface Account { id: string; bank_name: string | null; account_type: string | null; is_cashbox: boolean | null }

export function PaySalaryDialog({ person, storeId, storeName, month, ownerName, onClose, onPaid }: {
  person: PayrollPerson | null; storeId: string; storeName: string; month: string; ownerName: string; onClose: () => void; onPaid: () => void;
}) {
  const [method, setMethod] = useState("pix");
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [discount, setDiscount] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const accounts = useQuery({
    queryKey: ["pay-salary-accounts", storeId],
    enabled: !!person,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("store_bank_accounts").select("id, bank_name, account_type, is_cashbox").eq("store_id", storeId);
      if (error) throw new Error(error.message);
      return ((data ?? []) as Account[]).filter((a) => !a.is_cashbox);
    },
  });
  const list = useMemo(() => accounts.data ?? [], [accounts.data]);

  useEffect(() => {
    if (!person) return;
    const gross = person.baseSalary ?? 0;
    setAmount(String(gross));
    setDiscount(String(maxSalaryDiscount(gross, person.advanceBalance)));
    setMethod("pix"); setFile(null);
  }, [person]);
  useEffect(() => { if (!accountId && list.length > 0) setAccountId(list[0].id); }, [list, accountId]);

  if (!person) return null;
  const gross = parseFloat(amount) || 0;
  const disc = parseFloat(discount) || 0;
  const net = cents(gross - disc);
  const problem = validateSalaryPayment({ grossAmount: gross, discount: disc, advanceBalance: person.advanceBalance, method, accountId: accountId || null });

  const submit = async () => {
    if (saving) return;
    if (problem) { toast.error(problem); return; }
    setSaving(true);
    try {
      let receiptUrl: string | null = null;
      if (file) {
        const isImg = file.type.startsWith("image/");
        const body = isImg ? await convertToWebP(file, RECEIPT_IMAGE) : file;
        const ext = isImg ? "webp" : (file.name.split(".").pop() || "pdf").toLowerCase().replace(/[^a-z0-9]/g, "");
        const path = `${storeId}/salarios/${person.userId.slice(0, 8)}-${Date.now()}.${ext}`;
        const up = await supabase.storage.from("comprovantes").upload(path, body as any, { upsert: false });
        if (up.error) { toast.error("Erro no upload do comprovante: " + up.error.message); return; }
        receiptUrl = supabase.storage.from("comprovantes").getPublicUrl(up.data.path).data.publicUrl;
      }
      const { data, error } = await (supabase as any).rpc("pay_salary", {
        p_payload: {
          store_id: storeId, user_id: person.userId, competence: `${month}-01`, amount: gross, advance_discount: disc,
          payment_method: method, source_account_id: accountId, receipt_url: receiptUrl,
        },
      });
      if (error) { toast.error(friendly(error.message)); return; }
      toast.success("Salário pago.");
      try {
        await generateSalaryReceiptPDF({
          paymentId: data?.salary_payment_id ?? "", paidAt: new Date().toISOString(), competence: `${month}-01`,
          grossAmount: Number(data?.gross_amount ?? gross), advanceDiscount: Number(data?.advance_discount ?? disc), netAmount: Number(data?.net_amount ?? net),
          method, storeName, collaboratorName: person.name, ownerName,
        });
      } catch { toast.error("O salário foi pago, mas não consegui gerar o recibo. Use o botão Recibo no cartão."); }
      onPaid();
      onClose();
    } catch (e: any) {
      toast.error("Erro: " + (e?.message ?? e));
    } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pagar salário de {person.name}</DialogTitle>
          <DialogDescription>Referência: {competenceLabel(`${month}-01`)}. O dinheiro sai da conta bancária, não do Caixa.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="ps-valor">Salário do mês</Label>
            <CurrencyInput id="ps-valor" className="h-11" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ps-vale">Desconto do vale {person.advanceBalance > 0 ? `(em aberto: ${money(person.advanceBalance)})` : "(sem vale em aberto)"}</Label>
            <CurrencyInput id="ps-vale" className="h-11" value={discount} onChange={(e) => setDiscount(e.target.value)} disabled={person.advanceBalance <= 0} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="ps-forma">Forma</Label>
              <select id="ps-forma" value={method} onChange={(e) => setMethod(e.target.value)} className={selectCls}>
                <option value="pix">Pix</option>
                <option value="transferencia">Transferência</option>
              </select>
            </div>
            <div>
              <Label htmlFor="ps-conta">Conta de origem</Label>
              <select id="ps-conta" value={accountId} onChange={(e) => setAccountId(e.target.value)} className={selectCls}>
                {list.length === 0 && <option value="">Nenhuma conta cadastrada</option>}
                {list.map((a) => <option key={a.id} value={a.id}>{a.bank_name || "Conta"}{a.account_type ? ` (${a.account_type})` : ""}</option>)}
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ps-comp">Comprovante (opcional)</Label>
            <input id="ps-comp" type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:bg-background file:px-3" />
          </div>
          <div className="divide-y rounded-lg border bg-muted/20 px-3 text-sm" aria-label="Resumo do pagamento">
            <div className="flex justify-between py-1.5"><span className="text-muted-foreground">Salário</span><span className="font-semibold tabular-nums">{money(gross)}</span></div>
            <div className="flex justify-between py-1.5"><span className="text-muted-foreground">(−) Vale descontado</span><span className="font-semibold tabular-nums">{money(disc)}</span></div>
            <div className="flex justify-between py-1.5"><span className="font-semibold">Sai da conta</span><span className="font-extrabold tabular-nums">{money(net)}</span></div>
          </div>
          {problem && <p role="status" className="text-xs text-destructive">{problem}</p>}
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" className="min-h-11" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button className="min-h-11" onClick={submit} disabled={saving || !!problem}>{saving ? "Pagando..." : `Pagar ${money(net)}`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
