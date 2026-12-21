// Detalhe da comissão por pessoa (Painel e Minha comissão): linhas de cada venda e agrupamento das metas de faixa.
import { commissionOwner, commissionPercentForCount, nextTier } from "@/lib/commissionTiers";
import { accessoryOwner, type AccessoryTx } from "@/lib/accessoryCommission";

const num = (v: unknown) => Number(v) || 0;
const money = (n: number) => Math.round(n * 100) / 100;

export interface SaleRow {
  id: string;
  created_at: string;
  sale_price: number | string | null;
  commission_percent: number | string | null;
  commission_value: number | string | null;
  seller_id?: string | null;
  created_by?: string | null;
  product_id?: string | null;
  customer_name?: string | null;
}
export interface ProductInfo { name?: string | null; cost_price?: number | string | null }

export interface PhoneLine { id: string; date: string; label: string; customer: string | null; price: number; cost: number | null; profit: number | null; percent: number; commission: number }

/** Uma linha por celular vendido pela pessoa (vendedor da venda; sem vendedor, quem lançou), mais novas primeiro. */
export function buildPhoneLines(userId: string, sales: SaleRow[], products: Map<string, ProductInfo>): PhoneLine[] {
  return sales
    .filter((s) => commissionOwner(s) === userId)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .map((s) => {
      const p = s.product_id ? products.get(s.product_id) : undefined;
      return {
        id: s.id, date: s.created_at, label: p?.name?.trim() || "Celular", customer: s.customer_name?.trim() || null,
        price: num(s.sale_price), cost: p && p.cost_price != null ? num(p.cost_price) : null,
        profit: p && p.cost_price != null ? money(num(s.sale_price) - num(p.cost_price)) : null,
        percent: num(s.commission_percent), commission: money(num(s.commission_value)),
      };
    });
}

export interface AccTxRow extends AccessoryTx { id?: string; created_at?: string; description?: string | null }
export interface AccessoryLine { id: string; date: string; label: string; amount: number }

const MISTO = /\s*\[MISTO:[^\]]*\]/;
const CANCELLED = ["cancelled", "canceled", "cancelado", "cancelada"];

/** Vendas de acessório da pessoa no período, mais novas primeiro. Pagamento misto aparece numa linha só (o texto [MISTO:...] é interno). */
export function buildAccessoryLines(userId: string, txs: AccTxRow[]): AccessoryLine[] {
  return txs
    .filter((t) => t.type === "income" && t.category === "acessorio" && !CANCELLED.includes(String(t.status ?? "").toLowerCase()) && accessoryOwner(t) === userId)
    .sort((a, b) => ((a.created_at ?? "") < (b.created_at ?? "") ? 1 : -1))
    .map((t, i) => ({
      id: t.id ?? String(i), date: t.created_at ?? "",
      label: (t.description ?? "Venda de acessórios").replace(MISTO, "").replace(/^PDV:\s*/, "").trim() || "Venda de acessórios",
      amount: money(num(t.amount)),
    }));
}

export interface TierGroupable { t: { source: string; name: string } }

/** As metas "Celulares vendidos no mês: faixa X%" viram um cartão só; o resto segue como está. */
export function splitTierRows<T extends TierGroupable>(rows: T[]): { tiers: T[]; others: T[] } {
  const isTier = (r: T) => r.t.source === "phones_qty" && /faixa/i.test(r.t.name);
  const tiers = rows.filter(isTier);
  // com uma faixa só não há o que agrupar
  return tiers.length >= 2 ? { tiers, others: rows.filter((r) => !isTier(r)) } : { tiers: [], others: rows };
}

export interface TierCard { count: number; percent: number; next: { percent: number; missing: number } | null; pct: number }

/** Resumo do cartão de faixa a partir da quantidade de celulares do mês. `pct` = progresso até a próxima faixa (0–100). */
export function tierCard(count: number): TierCard {
  const n = Math.max(0, Math.floor(num(count)));
  const nx = nextTier(n);
  const percent = commissionPercentForCount(n);
  return { count: n, percent, next: nx ? { percent: nx.percent, missing: nx.missing } : null, pct: nx ? Math.min(100, (n / nx.at) * 100) : 100 };
}
