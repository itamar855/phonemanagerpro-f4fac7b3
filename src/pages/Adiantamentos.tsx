/* eslint-disable @typescript-eslint/no-explicit-any */
// Adiantamentos (vales) dos colaboradores: lançar com comprovante, ver o saldo de cada pessoa e abater.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, ChevronDown, FileText, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { convertToWebP, RECEIPT_IMAGE } from "@/utils/imageOptimizer";
import { cn } from "@/lib/utils";
import { groupByPerson, isAdvanceCapBlock, METHOD_LABEL, type AdvanceRow, type DeductionRow } from "@/lib/advances";
import { useIsAgentOwner } from "@/hooks/features/agent/useIsAgentOwner";
import { generateAdvanceReceiptPDF, type AdvanceReceiptData } from "@/utils/advanceReceipt";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dayBr = (s: string) => s.split("-").reverse().slice(0, 2).join("/");
const todayBr = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
/** "CODIGO: mensagem" do banco vira só a mensagem. */
const friendly = (m: string) => (m ?? "").replace(/^[A-Z_]+:\s*/, "") || "Erro inesperado.";

export default function Adiantamentos() {
  const { user, userRole, activeStoreId } = useAuth();
  const { isAgentOwner } = useIsAgentOwner();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [form, setForm] = useState({ store_id: "", user_id: "", amount: "", date: todayBr(), method: "dinheiro", from_cash: false, note: "" });
  const [file, setFile] = useState<File | null>(null);
  const canManage = userRole === "admin" || userRole === "dono" || userRole === "gerente";

  const data = useQuery({
    queryKey: ["advances", activeStoreId],
    enabled: !!user?.id && canManage,
    queryFn: async () => {
      let aq = (supabase as any).from("employee_advances").select("*").order("created_at", { ascending: false }).limit(500);
      if (activeStoreId && activeStoreId !== "all") aq = aq.eq("store_id", activeStoreId);
      const { data: advances, error } = await aq;
      if (error) throw error;
      const ids = (advances ?? []).map((a: any) => a.id);
      const { data: deductions } = ids.length ? await (supabase as any).from("employee_advance_deductions").select("*").in("advance_id", ids) : { data: [] };
      const [stores, members] = await Promise.all([
        supabase.from("stores").select("id, name"),
        (supabase as any).from("member_stores").select("user_id, store_id"),
      ]);
      const userIds = [...new Set<string>([...(advances ?? []).map((a: any) => a.user_id), ...(members.data ?? []).map((m: any) => m.user_id)])];
      const { data: profs } = userIds.length ? await supabase.from("profiles").select("user_id, display_name").in("user_id", userIds) : { data: [] };
      return {
        advances: (advances ?? []) as AdvanceRow[], deductions: (deductions ?? []) as DeductionRow[],
        stores: (stores.data ?? []) as { id: string; name: string }[], members: (members.data ?? []) as { user_id: string; store_id: string }[],
        names: new Map<string, string>((profs ?? []).map((p: any) => [p.user_id, p.display_name ?? "Colaborador"])),
      };
    },
  });

  const groups = useMemo(() => (data.data ? groupByPerson(data.data.advances, data.data.deductions) : []), [data.data]);
  const storeName = (id: string) => data.data?.stores.find((s) => s.id === id)?.name ?? "";
  const formStore = form.store_id || (activeStoreId && activeStoreId !== "all" ? activeStoreId : data.data?.stores[0]?.id ?? "");
  const peopleOfStore = (data.data?.members ?? []).filter((m) => m.store_id === formStore).map((m) => ({ id: m.user_id, name: data.data?.names.get(m.user_id) ?? "Colaborador" })).sort((a, b) => a.name.localeCompare(b.name));
  const amountNum = parseFloat(form.amount) || 0;
  const refresh = () => qc.invalidateQueries({ queryKey: ["advances"] });

  const submit = async () => {
    if (!user || saving) return;
    if (!form.user_id) { toast.error("Escolha o colaborador."); return; }
    if (!(amountNum > 0)) { toast.error("Informe o valor."); return; }
    setSaving(true);
    try {
      let receiptUrl: string | null = null;
      if (file) {
        const isImg = file.type.startsWith("image/");
        const body = isImg ? await convertToWebP(file, RECEIPT_IMAGE) : file;
        const ext = isImg ? "webp" : (file.name.split(".").pop() || "pdf").toLowerCase().replace(/[^a-z0-9]/g, "");
        const path = `${formStore}/adiantamentos/${form.user_id.slice(0, 8)}-${Date.now()}.${ext}`;
        const up = await supabase.storage.from("comprovantes").upload(path, body as any, { upsert: false });
        if (up.error) { toast.error("Erro no upload do comprovante: " + up.error.message); return; }
        receiptUrl = supabase.storage.from("comprovantes").getPublicUrl(up.data.path).data.publicUrl;
      }
      const params = {
        p_store_id: formStore, p_user_id: form.user_id, p_amount: amountNum, p_date: form.date, p_method: form.method,
        p_note: form.note, p_receipt_url: receiptUrl, p_from_cash: form.method === "dinheiro" && form.from_cash,
      };
      let { data: newId, error } = await (supabase as any).rpc("create_employee_advance", params);
      // passou do teto (ou a pessoa não tem teto): só o dono pode liberar, confirmando
      if (error && isAdvanceCapBlock(error.message) && isAgentOwner) {
        if (!window.confirm(`${friendly(error.message)}

Liberar este vale mesmo assim?`)) return;
        ({ data: newId, error } = await (supabase as any).rpc("create_employee_advance", { ...params, p_confirm_above_cap: true }));
      }
      if (error) { toast.error(friendly(error.message)); return; }
      toast.success(form.from_cash && form.method === "dinheiro" ? "Adiantamento lançado e saída registrada no Caixa." : "Adiantamento lançado.");
      // recibo do vale: se o PDF falhar, o vale já está lançado
      await makeReceipt({
        kind: "vale", id: String(newId ?? `${Date.now()}`), date: form.date, amount: amountNum, methodLabel: METHOD_LABEL[form.method as keyof typeof METHOD_LABEL] ?? form.method,
        storeName: storeName(formStore), collaboratorName: data.data?.names.get(form.user_id) ?? "Colaborador", balance: null, note: form.note || null,
      });
      setOpen(false); setFile(null); setForm({ store_id: "", user_id: "", amount: "", date: todayBr(), method: "dinheiro", from_cash: false, note: "" });
      refresh();
    } catch (e: any) {
      toast.error("Erro: " + (e?.message ?? e));
    } finally { setSaving(false); }
  };

  const issuerName = () => data.data?.names.get(user?.id ?? "") ?? "Responsável";
  const makeReceipt = async (d: Omit<AdvanceReceiptData, "issuerName">) => {
    try { await generateAdvanceReceiptPDF({ ...d, issuerName: issuerName() }); }
    catch { toast.error("O lançamento foi salvo, mas não consegui gerar o recibo. Use o botão Recibo para tentar de novo."); }
  };

  const returnCash = async (a: { id: string; balance: number; user_id: string; store_id: string; method: string }) => {
    const raw = window.prompt(`Quanto a pessoa devolveu em dinheiro? Saldo: ${money(a.balance)}\nO valor entra no Caixa aberto.`, String(a.balance).replace(".", ","));
    if (raw === null) return;
    const v = parseFloat(raw.replace(/\./g, "").replace(",", "."));
    if (!(v > 0)) { toast.error("Valor inválido."); return; }
    const note = window.prompt("Observação (opcional):", "") ?? "";
    const { data: dedId, error } = await (supabase as any).rpc("return_advance_cash", { p_advance_id: a.id, p_amount: v, p_note: note });
    if (error) { toast.error(friendly(error.message)); return; }
    toast.success("Devolução registrada e entrada feita no Caixa.");
    refresh();
    await makeReceipt({
      kind: "devolucao", id: String(dedId ?? `${Date.now()}`), date: todayBr(), amount: v, methodLabel: "Dinheiro",
      storeName: storeName(a.store_id), collaboratorName: data.data?.names.get(a.user_id) ?? "Colaborador", balance: Math.max(0, a.balance - v), note: note || null,
    });
  };

  const deduct = async (a: { id: string; balance: number }) => {
    const raw = window.prompt(`Quanto abater deste adiantamento? Saldo: ${money(a.balance)}`, String(a.balance).replace(".", ","));
    if (raw === null) return;
    const v = parseFloat(raw.replace(/\./g, "").replace(",", "."));
    if (!(v > 0)) { toast.error("Valor inválido."); return; }
    const note = window.prompt("Observação (ex.: descontado no pagamento, devolveu em dinheiro):", "") ?? "";
    const { error } = await (supabase as any).rpc("add_advance_deduction", { p_advance_id: a.id, p_amount: v, p_note: note });
    if (error) { toast.error(friendly(error.message)); return; }
    toast.success("Abatimento registrado."); refresh();
  };

  const cancel = async (id: string) => {
    const reason = window.prompt("Motivo do cancelamento (lançamento errado, etc.):");
    if (reason === null) return;
    const { error } = await (supabase as any).rpc("cancel_employee_advance", { p_advance_id: id, p_reason: reason });
    if (error) { toast.error(friendly(error.message)); return; }
    toast.success("Adiantamento cancelado."); refresh();
  };

  if (!canManage) return <p className="p-4 text-sm text-muted-foreground">Só administrador, dono ou gerente acessam os adiantamentos.</p>;
  const totalOpen = groups.reduce((s, g) => s + g.open, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight md:text-3xl">Adiantamentos</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Vales dos colaboradores. O saldo aparece na hora de pagar a comissão.</p>
        </div>
        <Button className="h-11" onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" />Novo adiantamento</Button>
      </div>

      <Card className="flex items-center justify-between gap-3 border-amber-500/40 p-4">
        <span className="flex items-center gap-2 text-sm text-muted-foreground"><Banknote className="h-5 w-5 text-amber-600" aria-hidden="true" />Total em aberto (a descontar)</span>
        <b className="text-2xl font-extrabold tabular-nums">{money(totalOpen)}</b>
      </Card>

      {data.isLoading && <div className="h-32 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" aria-busy="true" />}
      {data.error && <div role="alert" className="space-y-2 text-sm"><p className="text-destructive">Não consegui carregar. {(data.error as Error).message}</p><Button variant="outline" className="h-11" onClick={() => data.refetch()}>Tentar de novo</Button></div>}
      {data.data && groups.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Nenhum adiantamento lançado ainda.</p>}

      {groups.map((g) => {
        const name = data.data!.names.get(g.user_id) ?? "Colaborador";
        const isOpen = expanded === g.user_id;
        return (
          <Card key={g.user_id} className="overflow-hidden">
            <button type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : g.user_id)} className="flex min-h-[56px] w-full items-center gap-3 p-4 text-left">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{name}</p>
                <p className="text-xs text-muted-foreground">{g.count} adiantamento(s) · já deu {money(g.given)}</p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-muted-foreground">em aberto</p>
                <p className={cn("text-lg font-extrabold tabular-nums", g.open > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>{money(g.open)}</p>
              </div>
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", isOpen && "rotate-180")} aria-hidden="true" />
            </button>
            {isOpen && (
              <ul className="divide-y divide-border/50 border-t border-border/60 px-4">
                {g.advances.map((a) => (
                  <li key={a.id} className={cn("space-y-1.5 py-3", a.status === "cancelled" && "opacity-60")}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold tabular-nums">{(a as any).kind === "prejuizo" && <span className="mr-1.5 rounded-full border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-[10px] font-bold text-red-600">Prejuízo</span>}{money(Number(a.amount))} <span className="text-xs font-normal text-muted-foreground">· {dayBr(a.advance_date)} · {METHOD_LABEL[a.method]}{a.from_cash && " · saiu do Caixa"}</span></p>
                        {a.note && <p className="text-xs text-muted-foreground">{a.note}</p>}
                        {data.data!.stores.length > 1 && <p className="text-xs text-muted-foreground">{storeName(a.store_id)}</p>}
                      </div>
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", a.status === "cancelled" ? "bg-muted text-muted-foreground" : a.balance > 0 ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300")}>
                        {a.status === "cancelled" ? "Cancelado" : a.balance > 0 ? `Falta ${money(a.balance)}` : "Quitado"}
                      </span>
                    </div>
                    {a.deductions.length > 0 && (
                      <ul className="text-xs text-muted-foreground">
                        {a.deductions.map((d) => (
                          <li key={d.id} className="flex flex-wrap items-center gap-x-2">
                            <span>− {money(Number(d.amount))} em {new Date(d.created_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}{d.note ? ` · ${d.note}` : ""}</span>
                            {d.cash_entry_id && (
                              <button type="button" className="inline-flex min-h-[44px] items-center gap-1 underline" onClick={() => makeReceipt({
                                kind: "devolucao", id: d.id, date: d.created_at, amount: Number(d.amount), methodLabel: "Dinheiro", storeName: storeName(a.store_id),
                                collaboratorName: name, balance: null, note: d.note,
                              })}><FileText className="h-4 w-4" aria-hidden="true" />Recibo da devolução</button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {a.status === "cancelled" && a.cancel_reason && <p className="text-xs text-muted-foreground">Motivo: {a.cancel_reason}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      {a.receipt_url && <a href={a.receipt_url} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-1 text-xs underline"><FileText className="h-4 w-4" aria-hidden="true" />Comprovante</a>}
                      {(a as any).kind !== "prejuizo" && <Button variant="outline" className="h-11" onClick={() => makeReceipt({
                        kind: "vale", id: a.id, date: a.advance_date, amount: Number(a.amount), methodLabel: METHOD_LABEL[a.method], storeName: storeName(a.store_id),
                        collaboratorName: name, balance: a.status === "open" ? a.balance : null, note: a.note,
                      })}>Recibo</Button>}
                      {a.status === "open" && a.balance > 0 && <Button variant="outline" className="h-11" onClick={() => returnCash(a)}>Devolveu em dinheiro</Button>}
                      {a.status === "open" && a.balance > 0 && <Button variant="outline" className="h-11" onClick={() => deduct(a)}>Abater</Button>}
                      {a.status === "open" && <Button variant="ghost" className="h-11 text-destructive" onClick={() => cancel(a.id)}>Cancelar</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Novo adiantamento</DialogTitle></DialogHeader>
          <div className="space-y-3">
            {(data.data?.stores.length ?? 0) > 1 && (
              <div className="space-y-1"><Label htmlFor="adv-loja">Loja</Label>
                <select id="adv-loja" className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={formStore} onChange={(e) => setForm({ ...form, store_id: e.target.value, user_id: "" })}>
                  {data.data!.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select></div>
            )}
            <div className="space-y-1"><Label htmlFor="adv-user">Colaborador</Label>
              <select id="adv-user" className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })}>
                <option value="">Escolha…</option>
                {peopleOfStore.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1"><Label htmlFor="adv-valor">Valor</Label><CurrencyInput id="adv-valor" className="h-11" placeholder="Ex.: 50" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="adv-data">Data</Label><Input id="adv-data" type="date" className="h-11" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
            </div>
            <div className="space-y-1"><Label htmlFor="adv-forma">Como foi pago</Label>
              <select id="adv-forma" className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value, from_cash: e.target.value === "dinheiro" ? form.from_cash : false })}>
                {Object.entries(METHOD_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select></div>
            {form.method === "dinheiro" && (
              <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <span>Saiu do Caixa agora<span className="block text-xs text-muted-foreground">Marcado: registra a saída no Caixa aberto e a despesa em Transações. Desmarcado: só controle.</span></span>
                <Switch aria-label="Saiu do Caixa agora" checked={form.from_cash} onCheckedChange={(v) => setForm({ ...form, from_cash: v })} />
              </label>
            )}
            <div className="space-y-1"><Label htmlFor="adv-obs">Observação</Label><Input id="adv-obs" className="h-11" placeholder="Ex.: pediu para o transporte" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="adv-comp">Comprovante (foto ou PDF)</Label><Input id="adv-comp" type="file" accept="image/*,application/pdf" className="h-11" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
          </div>
          <DialogFooter><Button className="h-11" disabled={saving} onClick={submit}>{saving ? "Salvando…" : "Lançar adiantamento"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
