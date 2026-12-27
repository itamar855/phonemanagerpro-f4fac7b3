/* eslint-disable @typescript-eslint/no-explicit-any */
// Aviso no pagamento da comissão: o colaborador tem adiantamento em aberto. Só desconta se o gestor informar o valor.
import { useQuery } from "@tanstack/react-query";
import { HandCoins } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { groupByPerson, openBalanceNotice, type AdvanceRow, type DeductionRow } from "@/lib/advances";

/** Saldo de adiantamento em aberto do colaborador na loja (0 quando não há). */
export function useAdvanceOpenBalance(userId: string, storeId: string) {
  return useQuery({
    queryKey: ["advances-notice", userId, storeId],
    enabled: !!userId && !!storeId,
    retry: false,
    queryFn: async () => {
      const { data } = await (supabase as any).from("employee_advances").select("*").eq("user_id", userId).eq("store_id", storeId).eq("status", "open");
      const advances = (data ?? []) as AdvanceRow[];
      if (!advances.length) return 0;
      const { data: ds } = await (supabase as any).from("employee_advance_deductions").select("*").in("advance_id", advances.map((a) => a.id));
      return groupByPerson(advances, (ds ?? []) as DeductionRow[])[0]?.open ?? 0;
    },
  });
}

export function AdvanceBalanceNotice({ userId, storeId, name }: { userId: string; storeId: string; name: string }) {
  const q = useAdvanceOpenBalance(userId, storeId);
  const text = openBalanceNotice(name, q.data ?? 0);
  if (!text) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
      <HandCoins className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
      <span className="min-w-0 flex-1">{text} Nada é descontado sozinho: se quiser, informe abaixo quanto descontar neste pagamento.</span>
      <a href="/adiantamentos" target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center font-semibold underline">Ver adiantamentos e prejuízos</a>
    </div>
  );
}
