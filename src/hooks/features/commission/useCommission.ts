/* eslint-disable @typescript-eslint/no-explicit-any */
// Leituras seguras para a tela de venda/avaliação: qualquer erro (ex.: tabela ainda não existe) vira "sem dado", nunca quebra a tela.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { MyRule } from "@/lib/savingCommission";

/** A regra de comissão DA PRÓPRIA pessoa para um evento; só existe com o módulo ligado na loja. */
export function useMyCommissionRule(storeId: string | null | undefined, event: "trade_in_saving" | "cash_discount_saving") {
  return useQuery<MyRule | null>({
    queryKey: ["eap", "my-rule", storeId, event],
    enabled: !!storeId && storeId !== "all",
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("eap_my_commission_rule", { p_store: storeId, p_event: event });
      if (error) return null;
      const row = Array.isArray(data) ? data[0] : data;
      return row ? { mode: row.mode, value: Number(row.value) } : null;
    },
  });
}

/** Taxa (%) da maquineta nas parcelas de referência da loja, ou null quando não cadastrada. */
export async function fetchCashFee(storeId: string): Promise<number | null> {
  const db = supabase as any;
  const { data: st, error: e1 } = await db.from("card_fee_settings").select("ref_installments").eq("store_id", storeId).maybeSingle();
  if (e1) return null;
  const ref = Number(st?.ref_installments) || 12;
  const { data: rate, error: e2 } = await db.from("card_fee_rates").select("fee_percent").eq("store_id", storeId).eq("installments", ref).maybeSingle();
  if (e2 || !rate) return null;
  const fee = Number(rate.fee_percent);
  return fee > 0 ? fee : null;
}

export function useCashFee(storeId: string | null | undefined) {
  return useQuery<number | null>({
    queryKey: ["eap", "cash-fee", storeId],
    enabled: !!storeId && storeId !== "all",
    staleTime: 60_000,
    retry: false,
    queryFn: () => fetchCashFee(storeId as string),
  });
}

/** Todas as taxas da maquineta da loja (parcelas → %), vazio quando não cadastradas. */
export async function fetchCardRates(storeId: string): Promise<Record<number, number>> {
  const { data, error } = await (supabase as any).from("card_fee_rates").select("installments, fee_percent").eq("store_id", storeId);
  if (error || !data) return {};
  return Object.fromEntries((data as { installments: number; fee_percent: number }[]).map((r) => [r.installments, Number(r.fee_percent)]));
}

export function useCardRates(storeId: string | null | undefined) {
  return useQuery<Record<number, number>>({
    queryKey: ["eap", "card-rates", storeId],
    enabled: !!storeId && storeId !== "all",
    staleTime: 60_000,
    retry: false,
    queryFn: () => fetchCardRates(storeId as string),
  });
}
