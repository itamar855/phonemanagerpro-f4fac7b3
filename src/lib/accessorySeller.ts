// Venda de acessório (PDV): quem vendeu. A comissão e o ranking contam o vendedor da venda,
// não quem lançou no caixa (o ranking lê transactions.metadata.seller_id, depois created_by).

export interface SellerOption { id: string; name: string }

const OWNER_ROLES = ["admin", "dono"];

/** Vendedor que já vem marcado: a própria pessoa. Admin/dono costumam lançar pelos outros, então começam vazio e precisam escolher. */
export function defaultAccessorySeller(role: string | null | undefined, userId: string | null | undefined): string {
  if (!userId) return "";
  return role && OWNER_ROLES.includes(role) ? "" : userId;
}

export type SellerResult = { ok: true; id: string; name: string } | { ok: false; message: string };

/** Confere o vendedor escolhido contra a lista da equipe antes de gravar a venda. */
export function resolveAccessorySeller(selectedId: string | null | undefined, sellers: SellerOption[]): SellerResult {
  const id = (selectedId ?? "").trim();
  if (!id) return { ok: false, message: "Escolha quem foi o vendedor desta venda." };
  const found = sellers.find((s) => s.id === id);
  if (!found) return { ok: false, message: "O vendedor escolhido não está na equipe. Escolha de novo." };
  return { ok: true, id: found.id, name: found.name };
}

/** Campos que vão no metadata da transação de venda de acessório. */
export function accessorySellerMetadata(seller: { id: string; name: string }) {
  return { seller_id: seller.id, seller_name: seller.name };
}
