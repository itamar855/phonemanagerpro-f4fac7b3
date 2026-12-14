/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import type { PartRow } from "../lib/pecas";

const db = supabase as any;

/** Relatório de peças da loja (só gestor; o banco recusa os outros). */
export async function listParts(storeId: string): Promise<PartRow[]> {
  const { data, error } = await db.rpc("part_compliance", { p_store: storeId });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map((r) => ({ ...r, cost_price: Number(r.cost_price ?? 0) })) as PartRow[];
}
