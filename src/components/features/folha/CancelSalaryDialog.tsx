/* eslint-disable @typescript-eslint/no-explicit-any */
// Anular um pagamento de salário (só o dono): devolve o vale descontado e remove a despesa.
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { PayrollPerson } from "@/lib/payroll";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const friendly = (m: string) => (m ?? "").replace(/^[A-Z_]+:\s*/, "") || "Erro inesperado.";

export function CancelSalaryDialog({ person, onClose, onDone }: { person: PayrollPerson | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  if (!person?.paid) return null;
  const paid = person.paid;

  const submit = async () => {
    if (saving) return;
    if (!reason.trim()) { toast.error("Diga o motivo da anulação."); return; }
    setSaving(true);
    try {
      const { error } = await (supabase as any).rpc("cancel_salary_payment", { p_id: paid.id, p_reason: reason.trim() });
      if (error) { toast.error(friendly(error.message)); return; }
      toast.success("Pagamento anulado.");
      setReason("");
      onDone();
      onClose();
    } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Anular salário de {person.name}</DialogTitle>
          <DialogDescription>
            A despesa de {money(paid.net)} sai das Transações{paid.discount > 0 ? ` e o vale de ${money(paid.discount)} volta para o saldo em aberto` : ""}. Depois você pode pagar o mês de novo.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="cs-motivo">Motivo</Label>
          <Input id="cs-motivo" className="h-11" placeholder="Ex.: valor errado" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" className="min-h-11" onClick={onClose} disabled={saving}>Voltar</Button>
          <Button variant="destructive" className="min-h-11" onClick={submit} disabled={saving}>{saving ? "Anulando..." : "Anular pagamento"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
