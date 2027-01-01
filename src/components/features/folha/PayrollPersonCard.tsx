// Um cartão por pessoa na tela "Pagamentos": salário, comissão, vale e o líquido sugerido.
// Mobile-first: uma coluna, botões de 44px, nada de tabela.
import { AlertTriangle, Banknote, CheckCircle2, FileText, Pencil, Star, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { SALARY_STATE_LABEL, type PayrollPerson } from "@/lib/payroll";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dayBr = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

function Line({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <span className={cn("[overflow-wrap:anywhere]", muted ? "text-muted-foreground/80" : "text-muted-foreground")}>{label}</span>
      <span className={cn("shrink-0 tabular-nums", strong ? "font-extrabold" : "font-semibold")}>{value}</span>
    </div>
  );
}

const BADGE: Record<PayrollPerson["salaryState"], string> = {
  due: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  paid: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  commission_only: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  unregistered: "bg-muted text-muted-foreground",
  inactive: "bg-muted text-muted-foreground",
};

export function PayrollPersonCard({ p, onEdit, onPay, onReceipt, onCancel, onPayCommission }: {
  p: PayrollPerson; onEdit: (p: PayrollPerson) => void; onPay: (p: PayrollPerson) => void; onReceipt: (p: PayrollPerson) => void; onCancel: (p: PayrollPerson) => void;
  onPayCommission?: (p: PayrollPerson) => void;
}) {
  const { plan } = p;
  const hasSalaryLine = p.salaryState === "due" || p.salaryState === "paid";
  return (
    <Card className="space-y-2 p-4" aria-label={`Pagamento de ${p.name}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-bold leading-tight [overflow-wrap:anywhere]">{p.name}</h3>
          <span className={cn("mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", BADGE[p.salaryState])}>
            {p.salaryState === "paid" && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />}
            {SALARY_STATE_LABEL[p.salaryState]}
          </span>
        </div>
        <Button variant="outline" size="sm" className="min-h-11 shrink-0 gap-1.5" onClick={() => onEdit(p)} aria-label={`Editar salário de ${p.name}`}>
          <Pencil className="h-4 w-4" aria-hidden /> Salário
        </Button>
      </div>

      <div className="divide-y rounded-lg border bg-muted/20 px-3">
        {hasSalaryLine && p.baseSalary !== null && (
          <Line label={p.payDay ? `Salário base (dia ${p.payDay})` : "Salário base"} value={money(p.baseSalary)} />
        )}
        {p.paid && <Line label={`Pago em ${dayBr(p.paid.paidAt)}${p.paid.discount > 0 ? `, com vale de ${money(p.paid.discount)}` : ""}`} value={money(p.paid.net)} muted />}
        <Line label="Comissão a pagar" value={money(p.commissionToPay)} />
        {p.commissionBlocked > 0 && <Line label="Falta lançar no Caixa" value={money(p.commissionBlocked)} muted />}
        <Line label="Vale em aberto" value={money(p.advanceBalance)} />
        {p.advanceBalance > 0 && (
          <>
            {plan.salaryDiscount > 0 && <Line label="(−) Vale descontado do salário" value={money(plan.salaryDiscount)} muted />}
            {plan.commissionDiscount > 0 && <Line label="(−) Vale descontado da comissão" value={money(plan.commissionDiscount)} muted />}
            {plan.advanceLeft > 0 && <Line label="Vale que sobra para o mês seguinte" value={money(plan.advanceLeft)} muted />}
          </>
        )}
        <Line label="Líquido sugerido" value={money(plan.totalNet)} strong />
      </div>

      {onPayCommission && p.commissionToPay > 0 && (
        <Button variant="outline" className="min-h-11 w-full gap-2" onClick={() => onPayCommission(p)} aria-label={`Pagar comissão de ${p.name}`}>
          <Star className="h-4 w-4" aria-hidden /> Pagar comissão ({money(p.commissionToPay)})
        </Button>
      )}
      {p.salaryState === "due" && (
        <Button className="min-h-11 w-full gap-2" onClick={() => onPay(p)}>
          <Banknote className="h-4 w-4" aria-hidden /> Pagar salário
        </Button>
      )}
      {p.salaryState === "paid" && p.paid && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="min-h-11 gap-1.5" onClick={() => onReceipt(p)} aria-label={`Recibo do salário de ${p.name}`}>
            <FileText className="h-4 w-4" aria-hidden /> Recibo
          </Button>
          <Button variant="outline" className="min-h-11 gap-1.5 text-destructive" onClick={() => onCancel(p)} aria-label={`Anular salário de ${p.name}`}>
            <Undo2 className="h-4 w-4" aria-hidden /> Anular
          </Button>
        </div>
      )}

      {p.capState === "above" && p.advanceCap !== null && (
        <p role="status" className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          Vale em aberto passa do teto de {money(p.advanceCap)}.
        </p>
      )}
      {p.capState === "no_cap" && p.advanceBalance > 0 && (
        <p role="status" className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          Sem teto de vale cadastrado para esta pessoa.
        </p>
      )}
    </Card>
  );
}
