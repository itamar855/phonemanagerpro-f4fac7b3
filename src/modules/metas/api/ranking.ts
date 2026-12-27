/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import type { RankRow } from "../lib/ranking";
import type { CountRow } from "../lib/boards";
import { fetchAuto, listMembers } from "./metas";

const db = supabase as any;

export async function listRanking(storeId: string, from: string, to: string): Promise<RankRow[]> {
  const { data, error } = await db.rpc("goal_ranking", { p_store: storeId, p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map((r) => ({
    kind: r.kind, user_id: r.user_id, person_name: r.person_name, goal_type_id: r.goal_type_id, type_name: r.type_name, unit: r.unit, profile: r.profile,
    target: r.target === null ? null : Number(r.target), value: r.value === null ? null : Number(r.value), tasks_done: r.tasks_done, tasks_total: r.tasks_total,
  }));
}

/** A função do banco ainda não foi aplicada (migration pendente). */
export class RankingNotReady extends Error {
  constructor() { super("O ranking por categoria ainda não foi liberado no banco."); this.name = "RankingNotReady"; }
}

const functionMissing = (e: { code?: string; message?: string }) =>
  e.code === "42883" || e.code === "PGRST202" || /could not find the function|does not exist/i.test(e.message ?? "");

/**
 * Quantidades por pessoa (celulares, acessórios, serviços). Usa a função do banco liberada para a equipe;
 * enquanto ela não existir, gestor continua vendo pelos valores automáticos, e a equipe vê um aviso.
 */
export async function listTeamCounts(storeId: string, from: string, to: string, isManager: boolean): Promise<CountRow[]> {
  const { data, error } = await db.rpc("team_ranking_counts", { p_store: storeId, p_from: from, p_to: to });
  if (!error) return ((data ?? []) as any[]).map((r) => ({ user_id: r.user_id, person_name: r.person_name, user_role: r.user_role, source: r.source, qty: Number(r.qty) }));
  if (!functionMissing(error)) throw new Error(error.message);
  if (!isManager) throw new RankingNotReady();
  const [auto, members] = await Promise.all([fetchAuto(storeId, from, to), listMembers(storeId)]);
  const who = new Map(members.filter((m) => m.profile !== "dono").map((m) => [m.user_id, m]));
  const sum = new Map<string, CountRow>();
  for (const a of auto) {
    const m = who.get(a.user_id);
    if (!m || !["phones", "acc_premium", "acc_normal", "os_opened", "os_done"].includes(a.source)) continue;
    const k = `${a.user_id}|${a.source}`;
    const cur = sum.get(k) ?? { user_id: a.user_id, person_name: m.name, user_role: m.role, source: a.source, qty: 0 };
    cur.qty += a.qty;
    sum.set(k, cur);
  }
  return [...sum.values()];
}
