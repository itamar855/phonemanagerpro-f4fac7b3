/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import type { Check, RoutineRole, Task } from "../lib/routine";

// Tabelas novas (routine_*), ainda fora dos tipos gerados do Supabase.
const db = supabase as any;

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? ([] as unknown)) as T;
}

export type RoutineAssign = Record<string, RoutineRole | "none">; // user_id -> função escolhida

export async function listRoutineAssign(storeId: string): Promise<RoutineAssign> {
  const rows = check<{ user_id: string; routine_role: RoutineRole | "none" }[]>(await db.from("routine_members").select("user_id, routine_role").eq("store_id", storeId));
  return Object.fromEntries(rows.map((r) => [r.user_id, r.routine_role]));
}

export async function setRoutineRole(storeId: string, userId: string, role: RoutineRole | "none" | "auto") {
  if (role === "auto") { check(await db.from("routine_members").delete().eq("store_id", storeId).eq("user_id", userId)); return; }
  check(await db.from("routine_members").upsert({ store_id: storeId, user_id: userId, routine_role: role, updated_at: new Date().toISOString() }, { onConflict: "store_id,user_id" }));
}

export async function listTasks(storeId: string): Promise<Task[]> {
  return check(await db.from("routine_tasks").select("id, routine_role, title, auto_source, active, sort_order, weekdays, start_time, end_time, is_break").eq("store_id", storeId).order("sort_order").order("created_at"));
}

export interface NewTask { routine_role: RoutineRole; title: string; auto_source?: string | null; weekdays?: number[]; start?: string | null; end?: string | null; is_break?: boolean }

export async function createTasks(storeId: string, userId: string, rows: NewTask[]) {
  check(await db.from("routine_tasks").insert(rows.map((r, i) => ({
    routine_role: r.routine_role, title: r.title, auto_source: r.auto_source ?? null,
    weekdays: r.weekdays ?? [1, 2, 3, 4, 5, 6], start_time: r.start || null, end_time: r.end || null, is_break: r.is_break ?? false,
    store_id: storeId, created_by: userId, sort_order: i,
  }))));
}

export interface TaskEdit { title: string; routine_role: RoutineRole; weekdays: number[]; start: string | null; end: string | null; is_break: boolean }

export async function updateTask(id: string, e: TaskEdit) {
  check(await db.from("routine_tasks").update({
    title: e.title, routine_role: e.routine_role, weekdays: e.weekdays,
    start_time: e.start || null, end_time: e.end || null, is_break: e.is_break,
  }).eq("id", id));
}

export async function setTaskActive(id: string, active: boolean) {
  check(await db.from("routine_tasks").update({ active }).eq("id", id));
}

export async function listChecks(storeId: string, from: string, to: string): Promise<Check[]> {
  return check(await db.from("routine_checks").select("user_id, task_id, check_date, done, note").eq("store_id", storeId).gte("check_date", from).lte("check_date", to));
}

export async function saveChecks(rows: { store_id: string; user_id: string; task_id: string; check_date: string; done: boolean; note: string | null; checked_by: string }[]) {
  if (!rows.length) return;
  check(await db.from("routine_checks").upsert(rows.map((r) => ({ ...r, checked_at: new Date().toISOString() })), { onConflict: "user_id,task_id,check_date" }));
}
