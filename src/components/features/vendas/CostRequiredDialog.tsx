import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  productName: string;
  /** admin/dono: pode informar o custo aqui; os demais só veem o aviso */
  canSetCost: boolean;
  saving: boolean;
  onSave: (cost: number) => void;
}

/** Pop-up de venda sem custo: a venda não sai até o admin ou o dono informar quanto foi pago no aparelho. */
export function CostRequiredDialog({ open, onOpenChange, productName, canSetCost, saving, onSave }: Props) {
  const [raw, setRaw] = useState("");
  const cost = parseFloat(raw) || 0;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) setRaw(""); onOpenChange(o); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400"><AlertTriangle className="h-5 w-5" aria-hidden="true" />Falta o preço de custo</DialogTitle>
          <DialogDescription>
            {productName ? <b>{productName}</b> : "Este aparelho"} está sem custo. A comissão é calculada sobre o lucro, então sem o custo ela sai errada.
          </DialogDescription>
        </DialogHeader>
        {canSetCost ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (cost > 0) onSave(cost); }}>
            <div className="space-y-1">
              <Label htmlFor="custo-venda">Quanto foi pago neste aparelho? (R$)</Label>
              <CurrencyInput id="custo-venda" value={raw} onChange={(e) => setRaw(e.target.value)} autoFocus className="h-11" />
            </div>
            <p className="text-xs text-muted-foreground">Ao salvar, o custo fica gravado no estoque. Depois é só registrar a venda de novo.</p>
            <Button type="submit" className="h-11 w-full" disabled={saving || cost <= 0}>{saving ? "Salvando..." : "Salvar custo"}</Button>
          </form>
        ) : (
          <div className="space-y-3">
            <p className="text-sm">A venda não pode ser lançada sem o custo. <b>Chame o admin ou o dono</b> para informar o custo deste aparelho no Estoque (ou na própria venda) e tente de novo.</p>
            <Button className="h-11 w-full" onClick={() => onOpenChange(false)}>Entendi</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
