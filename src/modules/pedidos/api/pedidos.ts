import { supabase } from "@/integrations/supabase/client";
import type { OrderCategory, OrderRequest, OrderStatus } from "../lib/pedidos";

// a tabela é nova e ainda não está nos tipos gerados do Supabase
const db = supabase as any;

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? []) as T;
}

const COLS = "id, store_id, created_by, item, category, quantity, customer_name, customer_phone, notify_customer, notes, status, created_at";

/** storeId "all" (dono em "Todas as lojas") traz as duas lojas; a regra de acesso do banco filtra o resto. */
export async function listRequests(storeId: string): Promise<OrderRequest[]> {
  let q = db.from("order_requests").select(COLS).order("created_at", { ascending: false }).limit(1000);
  if (storeId !== "all") q = q.eq("store_id", storeId);
  return check<OrderRequest[]>(await q);
}

export interface NewRequest {
  store_id: string;
  item: string;
  category: OrderCategory;
  quantity: number;
  customer_name: string | null;
  customer_phone: string | null;
  notify_customer: boolean;
  notes: string | null;
}

export async function createRequest(input: NewRequest, userId: string): Promise<void> {
  check(await db.from("order_requests").insert({ ...input, created_by: userId }));
}

export async function setStatus(ids: string[], status: OrderStatus): Promise<void> {
  if (ids.length === 0) return;
  check(await db.from("order_requests").update({ status }).in("id", ids));
}

export async function deleteRequest(id: string): Promise<void> {
  check(await db.from("order_requests").delete().eq("id", id));
}
