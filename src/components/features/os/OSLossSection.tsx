/* eslint-disable @typescript-eslint/no-explicit-any */
// Prejuízo causado pelo técnico, lançado na própria OS: 50% fica com o técnico (vira débito a descontar no Liquidar) e 50% com a loja.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "./osPdf";
import { lossError, splitLoss } from "@/lib/technicianLoss";

interface Loss { id: string; user_id: string; total_amount: number; tech_amount: number; store_amount: number; description: string; created_at: string; advance_id: string; cancelled: boolean }

export function OSLossSection({ orderId, orderNumber, technicianId, completedBy, profileMap }: {
  orderId: string; orderNumber: number | string; technicianId?: string | null; completedBy?: string | null; profileMap: Map<string, string>;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState(completedBy ?? technicianId ?? "");
  const [total, setTotal] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const db = supabase as any;

  const q = useQuery({
    queryKey: ["os-losses", orderId],
    retry: false,
    queryFn: async (): Promise<Loss[]> => {
      const { data, error } = await db.from("technician_losses").select("*").eq("service_order_id", orderId).order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as any[];
      if (!rows.length) return [];
      const { data: adv } = await db.from("employee_advances").select("id, status").in("id", rows.map((r) => r.advance_id));
      const st = new Map<string, string>(((adv ?? []) as any[]).map((a) => [a.id, a.status]));
      return rows.map((r) => ({ ...r, total_amount: Number(r.total_amount), tech_amount: Number(r.tech_amount), store_amount: Number(r.store_amount), cancelled: st.get(r.advance_id) === "cancelled" }));
    },
  });

  // se a tabela ainda não existe no banco (migration pendente), a seção some em silêncio
  if (q.error) return null;

  const totalNum = Number(total.replace(",", ".")) || 0;
  const split = splitLoss(totalNum);
  const err = lossError({ total: totalNum, description: desc, userId });
  const people = [...profileMap.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const active = (q.data ?? []).filter((l) => !l.cancelled);

  const save = async () => {
    setBusy(true);
    const { error } = await db.rpc("register_technician_loss", { p_service_order_id: orderId, p_user_id: userId, p_total: totalNum, p_description: desc.trim() });
    setBusy(false);
    if (error) { toast.error(`Não consegui lançar o prejuízo. ${error.message}`); return; }
    toast.success("Prejuízo lançado. A parte do técnico entra como débito no Liquidar.");
    setOpen(false); setTotal(""); setDesc("");
    qc.invalidateQueries({ queryKey: ["os-losses", orderId] });
    qc.invalidateQueries({ queryKey: ["advances-notice"] });
  };

  const cancel = async (l: Loss) => {
    if (!window.confirm("Cancelar este prejuízo? O débito do técnico também sai.")) return;
    const { error } = await db.rpc("cancel_technician_loss", { p_loss_id: l.id, p_reason: "Cancelado na OS" });
    if (error) { toast.error(error.message.includes("LOSS_ALREADY_DEDUCTED") ? "Parte do valor já foi descontada do técnico; não dá para cancelar." : `Não consegui cancelar. ${error.message}`); return; }
    toast.success("Prejuízo cancelado");
    qc.invalidateQueries({ queryKey: ["os-losses", orderId] });
    qc.invalidateQueries({ queryKey: ["advances-notice"] });
  };

  return (
    <div className="space-y-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3" data-testid="os-loss">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold"><AlertTriangle className="h-4 w-4 text-red-500" aria-hidden="true" />Prejuízo do técnico <span className="font-normal text-muted-foreground">· 50% técnico, 50% loja</span></p>
        <Button type="button" size="sm" variant="outline" className="h-11" onClick={() => setOpen(true)}>Lançar prejuízo</Button>
      </div>
      {active.length > 0 && (
        <ul className="space-y-1.5">
          {active.map((l) => (
            <li key={l.id} className="space-y-0.5 rounded-md border border-border/60 bg-background/60 p-2 text-xs">
              <p className="font-medium">{formatCurrency(l.total_amount)} <span className="font-normal text-muted-foreground">· {profileMap.get(l.user_id) ?? "Técnico"}</span></p>
              <p>Técnico <b>{formatCurrency(l.tech_amount)}</b> · Loja <b>{formatCurrency(l.store_amount)}</b></p>
              <p className="text-muted-foreground">{l.description}</p>
              <button type="button" onClick={() => cancel(l)} className="min-h-[44px] text-xs font-semibold text-red-600 underline">Cancelar prejuízo</button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Lançar prejuízo da OS #{orderNumber}</DialogTitle>
            <DialogDescription>O valor é dividido: 50% fica com o técnico (descontado no Liquidar) e 50% com a loja.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="loss-user">Técnico</Label>
              <select id="loss-user" value={userId} onChange={(e) => setUserId(e.target.value)} className="h-11 w-full rounded-md border bg-background px-2 text-sm">
                <option value="">Escolha…</option>
                {people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </div>
            <div className="space-y-1"><Label htmlFor="loss-total">Valor total do prejuízo (R$)</Label>
              <Input id="loss-total" className="h-11" inputMode="decimal" placeholder="Ex.: 400" value={total} onChange={(e) => setTotal(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="loss-desc">O que aconteceu</Label>
              <Input id="loss-desc" className="h-11" placeholder="Ex.: tela quebrou na troca do conector" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
            {totalNum > 0 && (
              <div className="grid grid-cols-2 gap-2 text-center text-sm" aria-label="Divisão do prejuízo">
                <div className="rounded-lg border p-2"><p className="text-xs text-muted-foreground">Técnico (50%)</p><p className="font-bold tabular-nums">{formatCurrency(split.tech)}</p></div>
                <div className="rounded-lg border p-2"><p className="text-xs text-muted-foreground">Loja (50%)</p><p className="font-bold tabular-nums">{formatCurrency(split.store)}</p></div>
              </div>
            )}
            {err && (total || desc) && <p role="alert" className="text-xs text-destructive">{err}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" className="h-11" onClick={() => setOpen(false)}>Fechar</Button>
            <Button className="h-11" disabled={!!err || busy} onClick={save}>{busy ? "Lançando..." : "Lançar prejuízo"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
