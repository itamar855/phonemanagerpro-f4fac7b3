/* eslint-disable @typescript-eslint/no-explicit-any */
// Aviso no pagamento da comissão: o salário do mês ainda não foi pago e a pessoa tem vale em aberto.
// Combinado do dono: o vale é descontado primeiro do SALÁRIO; a comissão só cobre o que sobrar.
// Só o dono consegue ler salário (a trava está no banco); para os outros a consulta volta vazia e nada aparece.
import { useQuery } from "@tanstack/react-query";
import { Banknote } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { planPayment } from "@/lib/payroll";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Salário do mês ainda por pagar (null quando não há cadastro, não é o dono, já foi pago ou deu erro). */
export function useSalaryStillDue(userId: string, storeId: string, month: string) {
  return useQuery<number | null>({
    queryKey: ["salary-still-due", userId, storeId, month],
    enabled: !!userId && !!storeId && !!month,
    retry: false,
    staleTime: 30_000,
    queryFn: async () => {
      const db = supabase as any;
      const [prof, pays] = await Promise.all([
        db.from("employee_pay_profiles").select("base_salary, active").eq("store_id", storeId).eq("user_id", userId).maybeSingle(),
        db.from("salary_payments").select("id").eq("store_id", storeId).eq("user_id", userId).eq("competence", `${month}-01`).eq("status", "paid"),
      ]);
      if (prof.error || pays.error) return null;
      const salary = Number(prof.data?.base_salary);
      if (!prof.data || !prof.data.active || !(salary > 0)) return null;
      if ((pays.data ?? []).length > 0) return null;
      return salary;
    },
  });
}

export function SalaryFirstHint({ userId, storeId, month, advanceOpen, commission }: {
  userId: string; storeId: string; month: string; advanceOpen: number; commission: number;
}) {
  const q = useSalaryStillDue(userId, storeId, month);
  const salary = q.data ?? null;
  if (salary === null || !(advanceOpen > 0)) return null;
  const plan = planPayment({ salary, commission, advanceBalance: advanceOpen });
  return (
    <div role="status" data-testid="salary-first-hint" className="flex items-start gap-2 rounded-lg border border-sky-500/40 bg-sky-500/5 p-3 text-xs">
      <Banknote className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
      <p className="min-w-0 [overflow-wrap:anywhere]">
        O salário deste mês ({money(salary)}) ainda não foi pago. O vale costuma ser descontado <strong>primeiro do salário</strong>
        {plan.commissionDiscount > 0
          ? <>; só {money(plan.commissionDiscount)} precisariam sair da comissão.</>
          : <>, e o salário cobre o vale inteiro. Se descontar aqui também, o salário sai com menos vale para abater.</>}
        {" "}Pague o salário em <a href="/pagamentos" className="font-semibold underline">Pagamentos</a>.
      </p>
    </div>
  );
}
