/* eslint-disable @typescript-eslint/no-explicit-any */
// Pagamentos: salário, comissão e vale de cada pessoa no mês, com o líquido sugerido.
// SÓ para o dono (a trava de verdade está no banco; aqui só se esconde a tela). Nesta etapa ainda não paga:
// mostra, cadastra o salário e sugere o desconto do vale (primeiro do salário, depois da comissão).
import { useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useIsAgentOwner } from "@/hooks/features/agent/useIsAgentOwner";
import { useAgentCommission } from "@/hooks/features/agent/useAgentCommission";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PayProfileDialog } from "@/components/features/folha/PayProfileDialog";
import { PayrollPersonCard } from "@/components/features/folha/PayrollPersonCard";
import { PaySalaryDialog } from "@/components/features/folha/PaySalaryDialog";
import { CancelSalaryDialog } from "@/components/features/folha/CancelSalaryDialog";
import { generateSalaryReceiptPDF } from "@/utils/salaryReceipt";
import { currentMonthBrasilia } from "@/lib/agentCommission";
import { commissionPayLink } from "@/lib/commissionPayLink";
import { buildPayroll, payrollTotals, type PayProfile, type PayrollPerson, type SalaryPaymentRow } from "@/lib/payroll";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function Pagamentos() {
  const { user, activeStoreId, userDisplayName } = useAuth();
  const { isAgentOwner, loading } = useIsAgentOwner();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [month, setMonth] = useState(currentMonthBrasilia());
  const [storeId, setStoreId] = useState<string | null>(null);
  const [editing, setEditing] = useState<PayrollPerson | null>(null);
  const [paying, setPaying] = useState<PayrollPerson | null>(null);
  const [cancelling, setCancelling] = useState<PayrollPerson | null>(null);

  const stores = useQuery({
    queryKey: ["pagamentos-stores"],
    enabled: !!user?.id && isAgentOwner,
    queryFn: async () => ((await supabase.from("stores").select("id, name").order("name")).data ?? []) as { id: string; name: string }[],
  });
  const list = stores.data ?? [];
  const effectiveStore = storeId ?? (activeStoreId && activeStoreId !== "all" ? activeStoreId : list[0]?.id ?? null);

  const base = useQuery({
    queryKey: ["pagamentos-base", effectiveStore, month],
    enabled: !!user?.id && isAgentOwner && !!effectiveStore,
    retry: false,
    queryFn: async () => {
      const db = supabase as any;
      const [mem, prof, pays] = await Promise.all([
        db.from("member_stores").select("user_id").eq("store_id", effectiveStore),
        db.from("employee_pay_profiles").select("user_id, base_salary, advance_cap, pay_day, active").eq("store_id", effectiveStore),
        db.from("salary_payments").select("id, user_id, competence, gross_amount, advance_discount, net_amount, payment_method, status, paid_at").eq("store_id", effectiveStore).eq("competence", `${month}-01`),
      ]);
      for (const r of [mem, prof, pays]) if (r.error) throw new Error(r.error.message);
      const ids = [...new Set<string>((mem.data ?? []).map((m: any) => m.user_id))].filter((id) => id !== user?.id);
      const { data: names } = ids.length ? await supabase.from("profiles").select("user_id, display_name").in("user_id", ids) : { data: [] };
      const nameOf = new Map<string, string>((names ?? []).map((p: any) => [p.user_id, p.display_name ?? "Colaborador"]));
      return {
        members: ids.map((id) => ({ user_id: id, name: nameOf.get(id) ?? "Colaborador" })),
        profiles: (prof.data ?? []) as PayProfile[],
        payments: (pays.data ?? []) as SalaryPaymentRow[],
      };
    },
  });

  const commission = useAgentCommission(effectiveStore, month, isAgentOwner);

  const people = useMemo(() => {
    if (!base.data) return [];
    return buildPayroll({
      ...base.data, month,
      commission: (commission.data ?? []).map((c) => ({ userId: c.userId, toPay: c.toPay, blocked: c.blocked, advanceBalance: c.advanceBalance })),
    });
  }, [base.data, commission.data, month]);
  const totals = useMemo(() => payrollTotals(people), [people]);

  if (loading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" aria-label="Carregando" /></div>;
  if (!isAgentOwner) return <Navigate to="/" replace />;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["pagamentos-base"] });
    qc.invalidateQueries({ queryKey: ["agent-commission"] });
  };
  const storeName = list.find((s) => s.id === effectiveStore)?.name ?? "";
  const ownerName = userDisplayName || "Responsável";
  const downloadReceipt = async (p: PayrollPerson) => {
    if (!p.paid) return;
    try {
      await generateSalaryReceiptPDF({
        paymentId: p.paid.id, paidAt: p.paid.paidAt, competence: `${month}-01`, grossAmount: p.paid.gross, advanceDiscount: p.paid.discount,
        netAmount: p.paid.net, method: p.paid.method, storeName, collaboratorName: p.name, ownerName,
      });
    } catch { toast.error("Não consegui gerar o recibo."); }
  };
  const failed = base.isError ? (base.error as Error) : commission.isError ? (commission.error as Error) : null;

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <header className="space-y-1">
        <h1 className="text-xl font-bold leading-tight sm:text-2xl">Pagamentos</h1>
        <p className="text-sm text-muted-foreground">
          Salário, comissão e vale de cada pessoa no mês. O vale é descontado primeiro do salário e, se não couber, da comissão. Só você vê esta tela. Aqui você também paga o salário (sai da conta bancária) e anula um pagamento.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="pg-loja">Loja</Label>
          <select id="pg-loja" value={effectiveStore ?? ""} onChange={(e) => setStoreId(e.target.value)}
            className="mt-1 h-11 w-full rounded-md border border-input bg-background px-3 text-base md:text-sm">
            {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="pg-mes">Mês</Label>
          <Input id="pg-mes" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="mt-1 h-11" />
        </div>
      </div>

      {(base.isLoading || commission.isLoading) && <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin" aria-label="Carregando" /></div>}
      {failed && <Card role="alert" className="p-4 text-sm text-destructive">Não consegui carregar: {failed.message.replace(/^[A-Z_]+:\s*/, "")}</Card>}

      {base.data && !failed && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card className="p-3"><p className="text-xs text-muted-foreground">Salários a pagar</p><p className="text-lg font-extrabold tabular-nums">{money(totals.salaryDue)}</p></Card>
            <Card className="p-3"><p className="text-xs text-muted-foreground">Salários já pagos</p><p className="text-lg font-extrabold tabular-nums">{money(totals.salaryPaid)}</p></Card>
            <Card className="p-3"><p className="text-xs text-muted-foreground">Comissões a pagar</p><p className="text-lg font-extrabold tabular-nums">{money(totals.commission)}</p></Card>
            <Card className="p-3"><p className="text-xs text-muted-foreground">Vales em aberto</p><p className="text-lg font-extrabold tabular-nums">{money(totals.advance)}</p></Card>
          </div>
          {people.length === 0 ? (
            <Card className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Users className="h-5 w-5" aria-hidden /> Nenhuma pessoa cadastrada nesta loja.</Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">{people.map((p) => <PayrollPersonCard key={p.userId} p={p} onEdit={setEditing} onPay={setPaying} onReceipt={downloadReceipt} onCancel={setCancelling}
              onPayCommission={effectiveStore ? (x) => navigate(commissionPayLink(x.userId, effectiveStore)) : undefined} />)}</div>
          )}
        </>
      )}

      {effectiveStore && <PayProfileDialog person={editing} storeId={effectiveStore} onClose={() => setEditing(null)} onSaved={refresh} />}
      {effectiveStore && paying && <PaySalaryDialog person={paying} storeId={effectiveStore} storeName={storeName} month={month} ownerName={ownerName} onClose={() => setPaying(null)} onPaid={refresh} />}
      <CancelSalaryDialog person={cancelling} onClose={() => setCancelling(null)} onDone={refresh} />
    </div>
  );
}
