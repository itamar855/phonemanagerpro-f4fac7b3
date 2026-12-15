/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import type { RankRow } from "../lib/ranking";

const db = supabase as any;

export async function listRanking(storeId: string, from: string, to: string): Promise<RankRow[]> {
  const { data, error } = await db.rpc("goal_ranking", { p_store: storeId, p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map((r) => ({
    kind: r.kind, user_id: r.user_id, person_name: r.person_name, goal_type_id: r.goal_type_id, type_name: r.type_name, unit: r.unit, profile: r.profile,
    target: r.target === null ? null : Number(r.target), value: r.value === null ? null : Number(r.value), tasks_done: r.tasks_done, tasks_total: r.tasks_total,
  }));
}
