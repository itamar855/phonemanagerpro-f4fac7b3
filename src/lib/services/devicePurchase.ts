/* eslint-disable @typescript-eslint/no-explicit-any */
// Compra avulsa: o cliente vende o aparelho para a loja (sem venda junto).
// O aparelho entra no estoque como usado e o dinheiro sai do caixa aberto, tudo ligado à avaliação do simulador.

/**
 * Limite de compra por pessoa (R$) acima do qual o dono/gerente precisa aprovar.
 * null = sem limite. O valor ainda não foi definido pelo dono: ao definir, é só trocar aqui.
 */
export const PURCHASE_APPROVAL_LIMIT: number | null = null;

import { deviceCompleteness, imeiProblem } from "@/lib/tradeInDeviceRules";

export type PurchaseMethod = "dinheiro" | "pix";

export interface PurchaseSeller {
  id: string;
  name?: string | null;
  cpf?: string | null;
  phone?: string | null;
}

export interface PurchaseInput {
  userId: string;
  storeId: string;
  seller: PurchaseSeller | null;
  device: { name: string; brand: string; model: string; imei: string; color?: string; battery_percentage?: string | number };
  /** valor combinado pago ao cliente */
  agreedValue: number;
  /** teto do simulador (offer_max) da avaliação, base da economia */
  offerMax?: number | null;
  evaluationId?: string | null;
  method: PurchaseMethod;
  /** conta de destino do Pix (opcional) */
  accountId?: string | null;
  /** vendedor conferiu iCloud/Google e que o aparelho não está bloqueado */
  lockChecked: boolean;
  /** dono/gerente aprovou a compra acima do limite */
  approved: boolean;
  approvalLimit?: number | null;
}

export interface PurchaseDeps {
  db: any;
  afterPurchase?: (product: { id: string }, storeId: string) => void;
}

export type PurchaseResult = { ok: true; productId: string; saving: number; message?: undefined } | { ok: false; message: string; productId?: undefined; saving?: undefined };

/** Economia: teto do simulador menos o valor combinado, nunca negativa. */
export function purchaseSaving(offerMax: number | null | undefined, agreed: number): number {
  const max = Number(offerMax);
  if (!Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0, Math.round((max - agreed) * 100) / 100);
}

export const onlyDigits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Confere os dados antes de gravar: mensagem de erro ou null. */
export function validatePurchase(i: PurchaseInput): string | null {
  if (!i.seller) return "Identifique o cliente que está vendendo o aparelho (cadastro com nome, CPF e telefone).";
  const missing: string[] = [];
  if (!i.seller.name?.trim()) missing.push("nome");
  if (onlyDigits(i.seller.cpf).length !== 11) missing.push("CPF");
  if (onlyDigits(i.seller.phone).length < 10) missing.push("telefone");
  if (missing.length) return `Complete o cadastro do cliente: falta ${missing.join(", ")}.`;
  if (!i.device.name.trim()) return "Informe o aparelho.";
  const incomplete = imeiProblem(i.device.imei) ?? deviceCompleteness(i.device);
  if (incomplete) return incomplete;
  if (!(i.agreedValue > 0)) return "O valor da compra precisa ser maior que R$ 0,00.";
  if (!i.lockChecked) return "Confirme que conferiu iCloud/Google e que o aparelho não está bloqueado.";
  const limit = i.approvalLimit === undefined ? PURCHASE_APPROVAL_LIMIT : i.approvalLimit;
  if (limit != null && i.agreedValue > limit && !i.approved) return "Compra acima do limite: precisa da aprovação do dono ou gerente.";
  return null;
}

const money = (n: number) => `R$ ${n.toFixed(2)}`;

/**
 * Registra a compra: confere o caixa, põe o aparelho no estoque (usado, custo = valor pago), lança a saída do caixa e a despesa,
 * e liga a avaliação. Desfaz o que já gravou se uma etapa falhar. Erros inesperados são lançados.
 */
export async function registerDevicePurchase(input: PurchaseInput, deps: PurchaseDeps): Promise<PurchaseResult> {
  const { db } = deps;
  const problem = validatePurchase(input);
  if (problem) return { ok: false, message: problem };

  const { userId, storeId, seller, device, agreedValue, method } = input;
  const imei = onlyDigits(device.imei);
  const saving = purchaseSaving(input.offerMax, agreedValue);
  const extra: Record<string, unknown> = { color: String(device.color ?? "").trim() };
  const battery = parseInt(String(device.battery_percentage ?? ""), 10);
  if (Number.isFinite(battery) && battery >= 0 && battery <= 100) extra.battery_percentage = battery;

  // 1. precisa de caixa aberto na loja (a saída de dinheiro fica registrada nele)
  const { data: register } = await db.from("cash_registers").select("id, store_id").eq("status", "open").eq("store_id", storeId).limit(1).maybeSingle();
  if (!register) return { ok: false, message: "Nenhum caixa aberto nesta loja. Abra o caixa antes de comprar o aparelho." };

  // 2. o aparelho entra no estoque
  const { data: existing } = await db.from("products").select("id, status").eq("imei", imei).maybeSingle();
  if (existing?.status === "in_stock") return { ok: false, message: "Este IMEI já está no estoque. Confira o aparelho antes de pagar." };

  const evalNote = input.evaluationId ? ` Avaliação ${input.evaluationId}.` : "";
  const historyNote = `Compra avulsa de ${seller!.name}. Valor pago ${money(agreedValue)}${saving > 0 ? `; economia sobre o teto do simulador ${money(saving)}` : ""}.${evalNote}`;

  let productId: string;
  let created = false;
  if (existing) {
    const { data: upd, error } = await db.from("products")
      .update({ ...extra, status: "in_stock", cost_price: agreedValue, original_cost_price: agreedValue, store_id: storeId, sale_price: null })
      .eq("id", existing.id).select("id").maybeSingle();
    if (error) return { ok: false, message: error.message };
    productId = upd?.id || existing.id;
  } else {
    const { data: prod, error } = await db.from("products").insert({
      name: device.name, brand: device.brand || "Genérico", model: device.model || "N/A", imei,
      cost_price: agreedValue, original_cost_price: agreedValue,
      store_id: storeId, created_by: userId, status: "in_stock", product_type: "celular", condition: "used", ...extra,
    }).select("id").single();
    if (error) return { ok: false, message: error.message };
    productId = prod.id;
    created = true;
  }

  const undoProduct = async () => {
    if (created) await db.from("products").delete().eq("id", productId);
    else await db.from("products").update({ status: existing?.status ?? "sold" }).eq("id", productId);
  };

  const desc = `Compra de aparelho: ${device.name} (IMEI ${imei}) de ${seller!.name}`;

  // 3. saída do caixa (dinheiro vivo ou Pix pago pelo caixa/banco)
  const { data: cash, error: cashErr } = await db.from("cash_entries").insert({
    cash_register_id: register.id, store_id: register.store_id || storeId,
    type: "saida", amount: agreedValue, description: desc,
    payment_method: method, confirmed: true, created_by: userId, reference_id: productId,
  }).select("id").maybeSingle();
  if (cashErr) {
    await undoProduct();
    return { ok: false, message: `Compra NÃO registrada: falha ao lançar a saída no caixa (${cashErr.message}).` };
  }

  // 4. despesa nos relatórios
  const { error: txErr } = await db.from("transactions").insert({
    type: "expense_pj", amount: agreedValue, net_amount: agreedValue, description: desc,
    category: "Compra de aparelhos", store_id: storeId, product_id: productId, created_by: userId,
    destination_account_id: method === "pix" ? input.accountId || null : null,
    expected_settlement_date: new Date().toISOString(), reconciled: true,
  });
  if (txErr) {
    if (cash?.id) await db.from("cash_entries").delete().eq("id", cash.id);
    await undoProduct();
    return { ok: false, message: `Compra NÃO registrada: falha ao lançar a despesa (${txErr.message}).` };
  }

  await db.from("product_history").insert({ product_id: productId, action: "Compra avulsa de cliente", new_cost: agreedValue, notes: historyNote, created_by: userId });

  // 5. liga a avaliação do simulador (falha aqui não desfaz a compra)
  if (input.evaluationId) {
    const { error: evalErr } = await db.from("tradein_evaluations").update({ status: "aceita", agreed_value: agreedValue, imei }).eq("id", input.evaluationId);
    if (evalErr) console.warn("Não ligou a avaliação à compra:", evalErr.message);
  }

  deps.afterPurchase?.({ id: productId }, storeId);
  return { ok: true, productId, saving };
}
