/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import type { AutoRow } from "../lib/auto";

// As tabelas goal_* são novas e ainda não estão nos tipos gerados do Supabase.

const db = supabase as any;

export interface GoalType {
  id: string;
  store_id: string;
  name: string;
  unit: "qty" | "money";
  profile: "vendedor" | "tecnico";
  source: string;
  active: boolean;
  sort_order: number;
}
export interface Member {
  user_id: string;
  name: string;
  role: string;
  profile: "vendedor" | "tecnico" | "dono";
  /** Admin/dono marcado para entrar nas metas como vendedor(a). */
  adminAsSeller?: boolean;
}
export interface Target {
  id?: string;
  store_id: string;
  user_id: string;
  goal_type_id: string;
  period_month: string;
  monthly_target: number;
  weekly_target: number | null;
  daily_target: number | null;
}
export interface Entry {
  store_id: string;
  user_id: string;
  goal_type_id: string;
  entry_date: string;
  auto_value: number | null;
  value: number;
  note: string | null;
}

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? ([] as unknown)) as T;
}

export async function listTypes(storeId: string): Promise<GoalType[]> {
  return check(await db.from("goal_types").select("*").eq("store_id", storeId).order("sort_order").order("name"));
}

export async function createTypes(storeId: string, userId: string, rows: Omit<GoalType, "id" | "store_id" | "active" | "sort_order">[]) {
  const payload = rows.map((r, i) => ({ ...r, store_id: storeId, created_by: userId, sort_order: i }));
  check(await db.from("goal_types").insert(payload));
}

export async function setTypeActive(id: string, active: boolean) {
  check(await db.from("goal_types").update({ active }).eq("id", id));
}

/** Time da loja. O dono fica marcado como "dono" e nunca entra em meta nem ranking. */
export async function listMembers(storeId: string): Promise<Member[]> {
  const ms = check<{ user_id: string }[]>(await db.from("member_stores").select("user_id").eq("store_id", storeId));
  const ids = ms.map((m) => m.user_id);
  if (!ids.length) return [];
  const [profiles, roles, settings] = await Promise.all([
    db.from("profiles").select("user_id, display_name").in("user_id", ids),
    db.from("user_roles").select("user_id, role").in("user_id", ids),
    db.from("goal_settings").select("admins_as_sellers").eq("store_id", storeId).maybeSingle(),
  ]);
  const asSeller = new Set<string>((settings?.data?.admins_as_sellers as string[] | null) ?? []);
  const nameOf = new Map<string, string>(check<{ user_id: string; display_name: string | null }[]>(profiles).map((p) => [p.user_id, p.display_name ?? "Sem nome"]));
  const roleOf = new Map<string, string>(check<{ user_id: string; role: string }[]>(roles).map((r) => [r.user_id, r.role]));
  return ids
    .filter((id) => roleOf.has(id)) // conta ligada à loja mas sem papel cadastrado (nunca configurada) não é da equipe
    .map((id) => {
      const role = roleOf.get(id) ?? "vendedor";
      const isBoss = role === "admin" || role === "dono";
      const adminAsSeller = isBoss && asSeller.has(id);
      const profile: Member["profile"] = role === "tecnico" ? "tecnico" : isBoss && !adminAsSeller ? "dono" : "vendedor";
      return { user_id: id, name: nameOf.get(id) ?? "Sem nome", role, profile, adminAsSeller };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listTargets(storeId: string, month: string): Promise<Target[]> {
  return check(await db.from("goal_targets").select("*").eq("store_id", storeId).eq("period_month", month));
}

export async function saveTargets(rows: Target[]) {
  if (!rows.length) return;
  check(await db.from("goal_targets").upsert(
    rows.map((r) => ({ ...r, updated_at: new Date().toISOString() })),
    { onConflict: "user_id,goal_type_id,period_month" },
  ));
}

export async function listEntries(storeId: string, from: string, to: string): Promise<Entry[]> {
  return check(await db.from("goal_daily_entries").select("*").eq("store_id", storeId).gte("entry_date", from).lte("entry_date", to));
}

export async function saveEntries(rows: (Entry & { confirmed_by: string })[]) {
  if (!rows.length) return;
  check(await db.from("goal_daily_entries").upsert(
    rows.map((r) => ({ ...r, confirmed_at: new Date().toISOString() })),
    { onConflict: "user_id,goal_type_id,entry_date" },
  ));
}

export async function fetchAuto(storeId: string, from: string, to: string): Promise<AutoRow[]> {
  const rows = check<AutoRow[]>(await db.rpc("goal_auto_values", { p_store_id: storeId, p_from: from, p_to: to }));
  return rows.map((r) => ({ ...r, qty: Number(r.qty), amount: Number(r.amount) }));
}

export async function getTeamVisible(storeId: string): Promise<boolean> {
  const { data } = await db.from("goal_settings").select("team_visible").eq("store_id", storeId).maybeSingle();
  return data?.team_visible === true;
}

export async function setTeamVisible(storeId: string, v: boolean) {
  check(await db.from("goal_settings").upsert({ store_id: storeId, team_visible: v, updated_at: new Date().toISOString() }, { onConflict: "store_id" }));
}

/** Liga/desliga a participação de um admin/dono nas metas como vendedor(a). Não muda o cargo dele. */
export async function setAdminAsSeller(storeId: string, userId: string, on: boolean) {
  const { data } = await db.from("goal_settings").select("admins_as_sellers").eq("store_id", storeId).maybeSingle();
  const cur = new Set<string>((data?.admins_as_sellers as string[] | null) ?? []);
  if (on) cur.add(userId); else cur.delete(userId);
  check(await db.from("goal_settings").upsert({ store_id: storeId, admins_as_sellers: [...cur], updated_at: new Date().toISOString() }, { onConflict: "store_id" }));
}

export interface BreakdownRow { entry_date: string; label: string; qty: number; amount: number }

/** O que compõe a meta: aparelhos, acessórios ou OS do período (base = phones | acc_premium | acc_normal | os_done). */
export async function fetchBreakdown(storeId: string, userId: string, base: string, from: string, to: string): Promise<BreakdownRow[]> {
  const rows = check<BreakdownRow[]>(await db.rpc("goal_breakdown", { p_store_id: storeId, p_user_id: userId, p_source: base, p_from: from, p_to: to }));
  return rows.map((r) => ({ ...r, qty: Number(r.qty), amount: Number(r.amount) }));
}
