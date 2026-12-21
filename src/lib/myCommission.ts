// "Minha comissão": resumo do mês da vendedora (celulares + acessórios), só leitura.
import type { AccessoryCommissionRow } from "./accessoryCommission";
import { commissionOwner } from "./commissionTiers";

export interface MyPhoneSale {
  id: string;
  created_at: string;
  sale_price: number | string | null;
  commission_percent: number | string | null;
  commission_value: number | string | null;
  seller_id?: string | null;
  created_by?: string | null;
  product_name?: string | null;
  cost_price?: number | string | null;
  customer_name?: string | null;
}

export interface MyMonthSummary {
  phoneCount: number;
  phoneCommission: number;
  accessoryTotal: number;
  accessoryPercent: number;
  accessoryCommission: number;
  total: number;
  recent: { id: string; date: string; label: string; customer: string | null; sale: number; profit: number | null; percent: number; commission: number }[];
}

const num = (v: unknown) => Number(v) || 0;
const money = (n: number) => Math.round(n * 100) / 100;

/** Só entram vendas em que a pessoa é a dona da comissão (vendedor da venda, ou quem lançou quando não há vendedor). */
export function summarizeMyMonth(userId: string, phoneSales: MyPhoneSale[], accessory: AccessoryCommissionRow | null, recentLimit = 12): MyMonthSummary {
  const mine = phoneSales.filter((s) => commissionOwner(s) === userId || (s.seller_id == null && s.created_by == null));
  const phoneCommission = money(mine.reduce((sum, s) => sum + num(s.commission_value), 0));
  const accessoryCommission = money(accessory?.commission ?? 0);
  const recent = [...mine]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, recentLimit)
    .map((s) => ({ id: s.id, date: s.created_at, label: s.product_name?.trim() || "Celular", customer: s.customer_name?.trim() || null, sale: num(s.sale_price), profit: s.cost_price == null ? null : money(num(s.sale_price) - num(s.cost_price)), percent: num(s.commission_percent), commission: money(num(s.commission_value)) }));
  return {
    phoneCount: mine.length,
    phoneCommission,
    accessoryTotal: money(accessory?.total ?? 0),
    accessoryPercent: accessory?.percent ?? 0,
    accessoryCommission,
    total: money(phoneCommission + accessoryCommission),
    recent,
  };
}
