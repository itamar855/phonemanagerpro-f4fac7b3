/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import type { CommissionLine, CommissionRule } from "../lib/comissao";

const db = supabase as any;
const check = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };

export async function getEnabled(storeId: string): Promise<boolean> {
  const r = await db.from("eap_commission_settings").select("enabled").eq("store_id", storeId).maybeSingle();
  return !!(check(r) as { enabled?: boolean } | null)?.enabled;
}
export async function setEnabled(storeId: string, userId: string, enabled: boolean) {
  check(await db.from("eap_commission_settings").upsert({ store_id: storeId, enabled, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: "store_id" }));
}
export async function listRules(storeId: string): Promise<CommissionRule[]> {
  return ((check(await db.from("eap_commission_rules").select("*").eq("store_id", storeId)) ?? []) as any[]).map((r) => ({ ...r, value: Number(r.value) }));
}
export async function saveRule(r: CommissionRule & { updated_by: string }) {
  check(await db.from("eap_commission_rules").upsert({ ...r, updated_at: new Date().toISOString() }, { onConflict: "user_id,event" }));
}
export async function deleteRule(id: string) {
  check(await db.from("eap_commission_rules").delete().eq("id", id));
}
export async function commissionReport(storeId: string, from: string, to: string): Promise<CommissionLine[]> {
  const { data, error } = await db.rpc("eap_commission_report", { p_store: storeId, p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map((r) => ({ ...r, base: Number(r.base), rule_value: Number(r.rule_value), commission: Number(r.commission) }));
}

export interface CardFees { ref: number; rates: Record<number, number> }
export async function getCardFees(storeId: string): Promise<CardFees> {
  const st = check(await db.from("card_fee_settings").select("ref_installments").eq("store_id", storeId).maybeSingle()) as { ref_installments?: number } | null;
  const rows = (check(await db.from("card_fee_rates").select("installments, fee_percent").eq("store_id", storeId)) ?? []) as { installments: number; fee_percent: number }[];
  return { ref: st?.ref_installments ?? 12, rates: Object.fromEntries(rows.map((r) => [r.installments, Number(r.fee_percent)])) };
}
export async function saveCardFees(storeId: string, ref: number, rates: Record<number, number | null>) {
  const now = new Date().toISOString();
  check(await db.from("card_fee_settings").upsert({ store_id: storeId, ref_installments: ref, updated_at: now }, { onConflict: "store_id" }));
  const filled = Object.entries(rates).filter(([, v]) => v !== null).map(([n, v]) => ({ store_id: storeId, installments: Number(n), fee_percent: v, updated_at: now }));
  const empty = Object.entries(rates).filter(([, v]) => v === null).map(([n]) => Number(n));
  if (filled.length) check(await db.from("card_fee_rates").upsert(filled, { onConflict: "store_id,installments" }));
  if (empty.length) check(await db.from("card_fee_rates").delete().eq("store_id", storeId).in("installments", empty));
}
