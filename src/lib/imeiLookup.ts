/* eslint-disable @typescript-eslint/no-explicit-any */
// IMEI é único no sistema todo (products_imei_key): duas lojas, vendido, em reparo ou vindo de troca.
// Aqui fica a busca de quem já tem o IMEI, para avisar em vez de mostrar erro de banco.

export interface ImeiOwner {
  id: string;
  name: string;
  status: string;
  storeName: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  in_stock: "em estoque",
  sold: "vendido",
  repair: "em reparo",
  reserved: "reservado",
};

export const imeiStatusLabel = (status: string) => STATUS_LABEL[status] ?? status;

export const normalizeImei = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Erro de IMEI repetido (índice único products_imei_key). */
export function isDuplicateImeiError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message ?? "").toLowerCase();
  return (error.code === "23505" && (msg.includes("imei") || msg === "")) || msg.includes("products_imei_key");
}

/** O IMEI barra o cadastro? Aparelho já vendido não barra: na troca ele volta ao estoque (o cliente devolveu o que comprou). */
export function imeiBlocksNewEntry(owner: ImeiOwner | null): boolean {
  return !!owner && owner.status !== "sold";
}

/** Quem já tem esse IMEI (qualquer loja ou status). `excludeId` ignora o próprio aparelho numa edição. */
export async function findProductByImei(db: any, imei: string | null | undefined, excludeId?: string): Promise<ImeiOwner | null> {
  const clean = (imei ?? "").trim();
  if (!clean) return null;
  let q = db.from("products").select("id, name, status, store_id, stores(name)").eq("imei", clean);
  if (excludeId) q = q.neq("id", excludeId);
  const { data, error } = await q.limit(1).maybeSingle();
  if (error || !data) return null;
  const store = Array.isArray(data.stores) ? data.stores[0] : data.stores;
  return { id: data.id, name: data.name, status: data.status, storeName: store?.name ?? null };
}
