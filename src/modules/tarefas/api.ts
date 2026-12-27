/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import { isMissingFeature } from "./lib";

// Tabelas novas (routine_self_marks / routine_agenda_items / routine_notes), ainda fora dos tipos gerados.
const db = supabase as any;

/** A migration ainda não foi aplicada: a tela mostra um aviso em vez de quebrar. */
export class FeatureNotReady extends Error {
  constructor() { super("Esta função ainda não foi liberada no banco."); this.name = "FeatureNotReady"; }
}

function check<T>(res: { data: T | null; error: { code?: string; message: string } | null }, fallback: T): T {
  if (res.error) {
    if (isMissingFeature(res.error)) throw new FeatureNotReady();
    throw new Error(res.error.message);
  }
  return res.data ?? fallback;
}

export interface SelfMark { user_id: string; task_id: string; mark_date: string; done: boolean; note: string | null }

export async function listSelfMarks(storeId: string, from: string, to: string, userId?: string): Promise<SelfMark[]> {
  let q = db.from("routine_self_marks").select("user_id, task_id, mark_date, done, note").eq("store_id", storeId).gte("mark_date", from).lte("mark_date", to);
  if (userId) q = q.eq("user_id", userId);
  return check(await q, [] as SelfMark[]);
}

/** Igual a listSelfMarks, mas sem erro quando a função não foi liberada (usado onde ela é só um complemento). */
export async function listSelfMarksSoft(storeId: string, from: string, to: string): Promise<SelfMark[]> {
  try { return await listSelfMarks(storeId, from, to); } catch { return []; }
}

export async function saveSelfMark(m: { store_id: string; user_id: string; task_id: string; mark_date: string; done: boolean; note: string | null }) {
  check(await db.from("routine_self_marks").upsert({ ...m, marked_at: new Date().toISOString() }, { onConflict: "user_id,task_id,mark_date" }), null);
}

export async function clearSelfMark(userId: string, taskId: string, date: string) {
  check(await db.from("routine_self_marks").delete().eq("user_id", userId).eq("task_id", taskId).eq("mark_date", date), null);
}

export interface AgendaItem { id: string; item_date: string; title: string; start_time: string | null; end_time: string | null; notes: string | null; done: boolean }

export async function listAgenda(storeId: string, userId: string, from: string, to: string): Promise<AgendaItem[]> {
  return check(await db.from("routine_agenda_items").select("id, item_date, title, start_time, end_time, notes, done")
    .eq("store_id", storeId).eq("user_id", userId).gte("item_date", from).lte("item_date", to).order("item_date").order("start_time", { nullsFirst: false }), [] as AgendaItem[]);
}

export async function addAgendaItem(i: { store_id: string; user_id: string; item_date: string; title: string; start_time: string | null; end_time: string | null; notes: string | null }) {
  check(await db.from("routine_agenda_items").insert(i), null);
}

export async function setAgendaDone(id: string, done: boolean) {
  check(await db.from("routine_agenda_items").update({ done }).eq("id", id), null);
}

export async function removeAgendaItem(id: string) {
  check(await db.from("routine_agenda_items").delete().eq("id", id), null);
}

export interface NoteRow { note_date: string; body: string }

export async function listNotes(storeId: string, userId: string, from: string, to: string): Promise<NoteRow[]> {
  return check(await db.from("routine_notes").select("note_date, body").eq("store_id", storeId).eq("user_id", userId).gte("note_date", from).lte("note_date", to).order("note_date", { ascending: false }), [] as NoteRow[]);
}

export async function saveNote(storeId: string, userId: string, date: string, body: string) {
  if (!body.trim()) { check(await db.from("routine_notes").delete().eq("store_id", storeId).eq("user_id", userId).eq("note_date", date), null); return; }
  check(await db.from("routine_notes").upsert({ store_id: storeId, user_id: userId, note_date: date, body, updated_at: new Date().toISOString() }, { onConflict: "store_id,user_id,note_date" }), null);
}
