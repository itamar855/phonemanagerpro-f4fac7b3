/* eslint-disable @typescript-eslint/no-explicit-any */
// Cadastro do salário de uma pessoa (só o dono; a trava de verdade está na função do banco).
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { PayrollPerson } from "@/lib/payroll";

const friendly = (m: string) => (m ?? "").replace(/^[A-Z_]+:\s*/, "") || "Erro inesperado.";
const asText = (v: number | null) => (v === null || v === undefined ? "" : String(v));

export function PayProfileDialog({ person, storeId, onClose, onSaved }: {
  person: PayrollPerson | null; storeId: string; onClose: () => void; onSaved: () => void;
}) {
  const [salary, setSalary] = useState("");
  const [cap, setCap] = useState("");
  const [day, setDay] = useState("");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!person) return;
    setSalary(asText(person.baseSalary));
    setCap(asText(person.advanceCap !== null && person.advanceCap !== person.baseSalary ? person.advanceCap : null));
    setDay(asText(person.payDay));
    setActive(person.salaryState !== "inactive");
  }, [person]);

  const submit = async () => {
    if (!person || saving) return;
    const salaryNum = salary === "" ? null : parseFloat(salary);
    const capNum = cap === "" ? null : parseFloat(cap);
    const dayNum = day === "" ? null : parseInt(day, 10);
    if (salaryNum !== null && !(salaryNum >= 0)) { toast.error("Salário inválido."); return; }
    if (capNum !== null && !(capNum >= 0)) { toast.error("Teto do vale inválido."); return; }
    if (dayNum !== null && !(dayNum >= 1 && dayNum <= 31)) { toast.error("O dia do pagamento vai de 1 a 31."); return; }
    setSaving(true);
    try {
      const { error } = await (supabase as any).rpc("set_employee_pay_profile", {
        p_store_id: storeId, p_user_id: person.userId, p_base_salary: salaryNum, p_advance_cap: capNum, p_pay_day: dayNum, p_active: active,
      });
      if (error) { toast.error(friendly(error.message)); return; }
      toast.success("Salário salvo.");
      onSaved();
      onClose();
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={!!person} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Salário de {person?.name}</DialogTitle>
          <DialogDescription>Só você vê esses valores. Deixe o salário vazio para quem só ganha comissão.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="pp-salario">Salário base (por mês)</Label>
            <CurrencyInput id="pp-salario" className="h-11" placeholder="Vazio = só comissão" value={salary} onChange={(e) => setSalary(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pp-teto">Teto do vale</Label>
            <CurrencyInput id="pp-teto" className="h-11" placeholder="Vazio = igual ao salário" value={cap} onChange={(e) => setCap(e.target.value)} />
            <p className="text-xs text-muted-foreground">O saldo de vales em aberto não deve passar disso. Quem só ganha comissão fica sem teto até você definir um.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pp-dia">Dia do pagamento</Label>
            <Input id="pp-dia" type="number" inputMode="numeric" min={1} max={31} className="h-11" placeholder="Ex.: 5" value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          <div className="flex min-h-11 items-center justify-between gap-3">
            <Label htmlFor="pp-ativo">Entra na folha</Label>
            <Switch id="pp-ativo" checked={active} onCheckedChange={setActive} />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" className="min-h-11" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button className="min-h-11" onClick={submit} disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
