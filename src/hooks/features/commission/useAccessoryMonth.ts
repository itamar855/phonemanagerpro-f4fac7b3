// Quanto a pessoa já vendeu de acessório neste mês (para a faixa de comissão). Qualquer erro vira "sem dado".
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { computeAccessoryCommissions, monthBoundsBrasilia, type AccessoryTx } from "@/lib/accessoryCommission";

export function useAccessoryMonthTotal(storeId: string | null | undefined, sellerId: string | null | undefined) {
  const b = monthBoundsBrasilia();
  return useQuery<number | null>({
    queryKey: ["comissao-acessorios-total", storeId, sellerId, b.from],
    enabled: !!storeId && storeId !== "all" && !!sellerId,
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("transactions")
        .select("type, category, status, amount, created_by, metadata")
        .eq("type", "income").eq("category", "acessorio").eq("store_id", storeId as string)
        .gte("created_at", b.from).lt("created_at", b.to).limit(5000);
      if (error) return null;
      const row = computeAccessoryCommissions((data ?? []) as unknown as AccessoryTx[]).find((r) => r.uid === sellerId);
      return row?.total ?? 0;
    },
  });
}
