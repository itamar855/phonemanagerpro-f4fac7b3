/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import type { TechMetric, TechTier } from "../lib/techTiers";

const db = supabase as any;

/** A tabela ainda não existe no banco (migration pendente). */
export class TechTiersNotReady extends Error {
  constructor() { super("As faixas dos técnicos ainda não foram liberadas no banco."); this.name = "TechTiersNotReady"; }
}
const tableMissing = (e: { code?: string; message?: string }) => e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message ?? "");

export async function listTechTiers(storeId: string): Promise<TechTier[]> {
  const { data, error } = await db.from("tech_tier_rules").select("metric, from_qty, bonus_amount, extra_percent").eq("store_id", storeId).order("from_qty");
  if (error) { if (tableMissing(error)) throw new TechTiersNotReady(); throw new Error(error.message); }
  return ((data ?? []) as any[]).map((r) => ({ metric: r.metric, from_qty: Number(r.from_qty), bonus_amount: Number(r.bonus_amount), extra_percent: Number(r.extra_percent) }));
}

/** Grava as faixas de uma métrica: primeiro grava/atualiza as novas, depois remove as que saíram (nunca fica sem faixas no meio). */
export async function saveTechTiers(storeId: string, userId: string, metric: TechMetric, rows: Omit<TechTier, "metric">[]) {
  const now = new Date().toISOString();
  if (rows.length) {
    const { error } = await db.from("tech_tier_rules").upsert(rows.map((r) => ({ store_id: storeId, metric, ...r, updated_by: userId, updated_at: now })), { onConflict: "store_id,metric,from_qty" });
    if (error) throw new Error(error.message);
  }
  let del = db.from("tech_tier_rules").delete().eq("store_id", storeId).eq("metric", metric);
  if (rows.length) del = del.not("from_qty", "in", `(${rows.map((r) => r.from_qty).join(",")})`);
  const { error } = await del;
  if (error) throw new Error(error.message);
}
