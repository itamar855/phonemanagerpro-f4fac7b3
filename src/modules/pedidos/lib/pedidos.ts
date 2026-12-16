// Solicitação de Pedidos: regras puras (status, agrupamento por produto, texto da lista de compra, link do WhatsApp).

export type OrderStatus = "pending" | "ordered" | "arrived" | "notified" | "cancelled";
export type OrderCategory = "aparelho" | "acessorio" | "peca" | "outro";

export interface OrderRequest {
  id: string;
  store_id: string;
  created_by: string;
  item: string;
  category: OrderCategory;
  quantity: number;
  customer_name: string | null;
  customer_phone: string | null;
  notify_customer: boolean;
  notes: string | null;
  status: OrderStatus;
  created_at: string;
}

export const STATUS_ORDER: OrderStatus[] = ["pending", "ordered", "arrived", "notified", "cancelled"];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Falta comprar",
  ordered: "Comprado",
  arrived: "Chegou",
  notified: "Cliente avisado",
  cancelled: "Cancelado",
};

export const CATEGORY_LABEL: Record<OrderCategory, string> = {
  aparelho: "Aparelho",
  acessorio: "Acessório",
  peca: "Peça",
  outro: "Outro",
};

/** Próximo passo natural de cada status (o botão principal do cartão). */
export const NEXT_STEP: Record<OrderStatus, { to: OrderStatus; label: string } | null> = {
  pending: { to: "ordered", label: "Marcar comprado" },
  ordered: { to: "arrived", label: "Chegou" },
  arrived: { to: "notified", label: "Cliente avisado" },
  notified: null,
  cancelled: null,
};

/** Chave para juntar pedidos do mesmo produto escritos de jeitos diferentes ("iPhone 13", "iphone13 "). */
export function normItem(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export interface OrderGroup {
  key: string;
  item: string;
  category: OrderCategory;
  totalQty: number;
  rows: OrderRequest[];
  lastAt: string;
}

/** Junta os pedidos pelo produto. O nome mostrado é o mais usado; vem primeiro quem tem mais unidades pedidas. */
export function groupRequests(rows: OrderRequest[]): OrderGroup[] {
  const map = new Map<string, { rows: OrderRequest[]; names: Map<string, number> }>();
  for (const r of rows) {
    const key = normItem(r.item) || r.id;
    const g = map.get(key) ?? { rows: [], names: new Map<string, number>() };
    g.rows.push(r);
    const name = r.item.trim();
    g.names.set(name, (g.names.get(name) ?? 0) + 1);
    map.set(key, g);
  }
  const out: OrderGroup[] = [];
  for (const [key, g] of map) {
    const sorted = [...g.rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
    // nome mais usado; no empate, o do pedido mais recente
    const recency = (name: string) => sorted.findIndex((r) => r.item.trim() === name);
    const item = [...g.names.entries()].sort((a, b) => b[1] - a[1] || recency(a[0]) - recency(b[0]))[0][0];
    out.push({
      key,
      item,
      category: sorted[0].category,
      totalQty: sorted.reduce((s, r) => s + r.quantity, 0),
      rows: sorted,
      lastAt: sorted[0].created_at,
    });
  }
  return out.sort((a, b) => b.totalQty - a.totalQty || b.lastAt.localeCompare(a.lastAt));
}

export function countByStatus(rows: OrderRequest[]): Record<OrderStatus, number> {
  const c: Record<OrderStatus, number> = { pending: 0, ordered: 0, arrived: 0, notified: 0, cancelled: 0 };
  for (const r of rows) c[r.status] += 1;
  return c;
}

/** Texto da lista de compra (só o que falta comprar), pronto para colar no WhatsApp do fornecedor. */
export function buyListText(rows: OrderRequest[]): string {
  const groups = groupRequests(rows.filter((r) => r.status === "pending"));
  if (groups.length === 0) return "";
  return groups.map((g) => `${g.totalQty}x ${g.item}`).join("\n");
}

/** Telefone brasileiro para o wa.me (só dígitos, com 55). Devolve null se não der para usar. */
export function whatsappPhone(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  return null;
}

export function arrivalMessage(customerName: string | null, item: string, storeName: string): string {
  const first = (customerName ?? "").trim().split(/\s+/)[0];
  const hi = first ? `Oi ${first}!` : "Oi!";
  return `${hi} Chegou o ${item.trim()} que você procurou aqui na ${storeName}. Pode passar para ver quando quiser.`;
}

export function whatsappLink(phone: string | null | undefined, text: string): string | null {
  const p = whatsappPhone(phone);
  return p ? `https://wa.me/${p}?text=${encodeURIComponent(text)}` : null;
}

const MANAGERS = ["admin", "gerente", "dono"];

export function pedidosIsManager(role: string | null | undefined): boolean {
  return role != null && MANAGERS.includes(role);
}

/** Quem usa: gerência, quem tem a permissão "Pedidos" e, como atalho, quem já tem "Vendas" (as vendedoras). */
export function pedidosAccess(role: string | null, permissions: Record<string, boolean> | null): "loading" | "allowed" | "denied" {
  if (role === null) return "loading";
  if (pedidosIsManager(role)) return "allowed";
  return permissions?.pedidos === true || permissions?.vendas === true ? "allowed" : "denied";
}
