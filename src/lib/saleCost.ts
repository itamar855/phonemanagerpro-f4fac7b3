// Venda de celular exige custo cadastrado: sem custo a comissão (que é sobre o lucro) sai errada.
import { isSystemOwner } from "./ownerAccess";

export const COST_REQUIRED_MESSAGE = "Este aparelho está sem preço de custo. Peça ao admin ou ao dono para informar o custo antes de vender.";

/** Celular sem custo (vazio, zero ou inválido). Peça/acessório/outro não entram na regra de comissão por faixa. */
export function isCostMissing(product: { cost_price?: number | string | null; product_type?: string | null } | null | undefined): boolean {
  if (!product) return false;
  if (product.product_type && product.product_type !== "celular") return false;
  const c = Number(product.cost_price);
  return !Number.isFinite(c) || c <= 0;
}

/** Só admin ou o dono podem informar o custo na hora da venda. */
export function canSetSaleCost(role: string | null | undefined, userId: string | null | undefined): boolean {
  return role === "admin" || isSystemOwner(userId);
}
