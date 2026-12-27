/* eslint-disable @typescript-eslint/no-explicit-any */
// Venda de celular abaixo do valor sem juros: pedido de aprovação (dono/admin/gerente decidem).
// O pedido guarda o formulário da venda e reserva o aparelho; a venda só é criada na aprovação.

import { registerPhoneSale, type CheckoutDeps, type PhoneSaleForm, type SaleCustomer, type SaleProduct } from "@/lib/services/phoneSaleCheckout";

export interface ApprovalPayload {
  form: PhoneSaleForm;
  customer: SaleCustomer | null;
  customerSearch: string;
}

export interface ApprovalRequest {
  id: string;
  store_id: string;
  product_id: string;
  requested_by: string;
  offered_price: number;
  floor_price: number;
  payload: ApprovalPayload;
  status: "pending" | "approved" | "rejected" | "cancelled";
  reason: string | null;
  decided_by: string | null;
  decided_at: string | null;
  sale_id: string | null;
  created_at: string;
}

const RPC_ERRORS: Record<string, string> = {
  PRODUCT_UNAVAILABLE: "O aparelho não está mais disponível no estoque.",
  REQUEST_NOT_PENDING: "Este pedido já foi decidido.",
  FORBIDDEN: "Você não tem permissão para isso.",
  ONLY_PHONES: "Só celulares passam por aprovação.",
};
export function approvalErrorMessage(message: string | undefined): string {
  const code = Object.keys(RPC_ERRORS).find((c) => (message ?? "").includes(c));
  return code ? RPC_ERRORS[code] : message || "Erro inesperado.";
}

/** Manda o pedido: reserva o aparelho e guarda o formulário. Devolve o id do pedido. */
export async function requestSaleApproval(
  db: any,
  input: { productId: string; offeredPrice: number; form: PhoneSaleForm; customer: SaleCustomer | null; customerSearch: string },
): Promise<{ ok: true; id: string; message?: undefined } | { ok: false; message: string; id?: undefined }> {
  const payload: ApprovalPayload = { form: input.form, customer: input.customer, customerSearch: input.customerSearch };
  const { data, error } = await db.rpc("request_sale_approval", { p_product_id: input.productId, p_offered_price: input.offeredPrice, p_payload: payload });
  if (error) return { ok: false, message: approvalErrorMessage(error.message) };
  return { ok: true, id: data as string };
}

/** Recusa (quem decide) ou cancela (a própria vendedora): o aparelho volta para o estoque. */
export async function closeSaleApproval(db: any, id: string, reject: boolean, reason?: string): Promise<{ ok: true; message?: undefined } | { ok: false; message: string }> {
  const { error } = await db.rpc("close_sale_approval", { p_id: id, p_reject: reject, p_reason: reason ?? null });
  return error ? { ok: false, message: approvalErrorMessage(error.message) } : { ok: true };
}

/**
 * Aprova: cria a venda no nome da vendedora (quem aprova grava, a vendedora é o seller_id e dona da comissão)
 * e marca o pedido. Se a venda falhar, o pedido continua em análise.
 */
export async function approveSaleRequest(
  req: ApprovalRequest,
  ctx: {
    approverId: string;
    product: SaleProduct;
    bankAccounts: any[];
    pricing: { refFeePercent: number; cardRates: Record<number, number> } | null;
    db: any;
    deps: Omit<CheckoutDeps, "db">;
    /** formulário revisado por quem aprova (preço, desconto, troca, pagamentos); sem ele vale o que a vendedora mandou */
    form?: PhoneSaleForm;
  },
): Promise<{ ok: true; sale: any; message?: undefined } | { ok: false; message: string; sale?: undefined }> {
  const { customer, customerSearch } = req.payload;
  const form = ctx.form ?? req.payload.form;
  // comissão sai da faixa do mês da vendedora (o banco recalcula ao gravar)
  const result = await registerPhoneSale(
    { userId: ctx.approverId, product: ctx.product, form: { ...form, commission_percent: "0" }, selectedCustomer: customer, customerSearch, bankAccounts: ctx.bankAccounts, pricing: ctx.pricing, approval: { sellerId: req.requested_by } },
    { db: ctx.db, ...ctx.deps },
  );
  if (!result.ok) return { ok: false, message: result.message };
  const { error } = await ctx.db.rpc("finish_sale_approval", { p_id: req.id, p_sale_id: result.sale.id });
  if (error) return { ok: false, message: "A venda foi criada, mas não consegui marcar o pedido como aprovado: " + approvalErrorMessage(error.message) };
  return { ok: true, sale: result.sale };
}
