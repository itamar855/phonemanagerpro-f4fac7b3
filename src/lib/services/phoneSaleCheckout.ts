/* eslint-disable @typescript-eslint/no-explicit-any */
// Fechamento da venda de celular (antes inline em src/pages/Vendas.tsx).
// Movido sem mudar o comportamento: mesmas operações, na mesma ordem, com as mesmas mensagens.
// Fica fora da página para o futuro Balcão (simulador + venda) usar o mesmo caminho de dinheiro.

import { saleSaving } from "@/lib/savingCommission";
import { COST_REQUIRED_MESSAGE, isCostMissing } from "@/lib/saleCost";
import { deviceCompleteness, onlyDigits } from "@/lib/tradeInDeviceRules";

export interface TradeInDeviceInput {
  name: string;
  brand?: string;
  model?: string;
  imei?: string;
  value: string | number;
  evaluation_id?: string;
  /** teto da avaliação do simulador (base do ganho na troca); só para exibição */
  offer_max?: number | string | null;
  /** dados que vão junto para o estoque */
  color?: string;
  capacity?: string;
  battery_percentage?: string | number;
  serial_number?: string;
  notes?: string;
}

/** "128" -> "128GB"; "1tb" -> "1TB"; vazio -> tenta achar no nome ("iPhone 13 128 GB"). */
export function tradeInCapacity(device: Pick<TradeInDeviceInput, "capacity" | "name">): string | null {
  const raw = (device.capacity ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (raw) return /(GB|TB)$/.test(raw) ? raw : `${raw}GB`;
  const m = (device.name ?? "").toUpperCase().match(/(\d{2,4})\s?(GB|TB)(?![A-Z])/);
  return m ? `${m[1]}${m[2]}` : null;
}

/** Dados extras do aparelho de troca como colunas do estoque (só o que foi informado). */
export function tradeInExtraColumns(device: TradeInDeviceInput): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const color = device.color?.trim();
  if (color) out.color = color;
  const capacity = tradeInCapacity(device);
  if (capacity) out.capacity = capacity;
  const battery = parseInt(String(device.battery_percentage ?? ""), 10);
  if (Number.isFinite(battery) && battery >= 0 && battery <= 100) out.battery_percentage = battery;
  const serial = device.serial_number?.trim();
  if (serial) out.serial_number = serial;
  const notes = device.notes?.trim();
  if (notes) out.notes = notes;
  return out;
}

/** Primeira mensagem do que falta num aparelho de troca ("iPhone 11: informe a cor…"), ou null se todos estão completos. */
export function firstIncompleteTradeIn(form: PhoneSaleForm): string | null {
  const list = tradeInDevicesOf(form).filter((d) => d.name);
  for (const d of list) {
    const msg = deviceCompleteness(d);
    if (msg) return `${d.name}: ${msg[0].toLowerCase()}${msg.slice(1)}`;
  }
  const seen = new Set<string>();
  for (const d of list) {
    const k = onlyDigits(d.imei);
    if (k && seen.has(k)) return `${d.name}: o mesmo IMEI foi informado em dois aparelhos da troca.`;
    seen.add(k);
  }
  return null;
}

/** Campos do formulário de venda que o fechamento usa. */
export interface PhoneSaleForm {
  product_id: string;
  sale_price: string;
  discount: string;
  has_trade_in: boolean;
  trade_in_devices?: TradeInDeviceInput[];
  trade_in_device_name?: string;
  trade_in_device_brand?: string;
  trade_in_device_model?: string;
  trade_in_device_imei?: string;
  trade_in_value?: string;
  payment_cash: string;
  payment_card: string;
  payment_pix: string;
  commission_percent: string;
  warranty_days: string;
  installments: string;
  destination_account_id: string;
  retro_date: string;
  notes: string;
}

export interface SaleProduct { id?: string; product_type?: string | null; name: string; store_id: string; cost_price?: number | string | null; sale_price?: number | string | null }
export interface SaleCustomer { id: string; name: string; phone?: string | null; cpf?: string | null; address?: string | null }
export interface SaleBankAccount {
  id: string;
  credit_fee_percent?: number | string | null; credit_settlement_days?: number | string | null;
  pix_fee_percent?: number | string | null; pix_settlement_days?: number | string | null;
}

// ---------- cálculos puros (a página usa os mesmos para a tela) ----------

export interface SaleTotals {
  discount: number;
  tradeInVal: number;
  cashVal: number;
  cardVal: number;
  pixVal: number;
  salePrice: number;
  salePriceAfterDiscount: number;
  remaining: number;
  profit: number;
  commissionPercent: number;
  commissionValue: number;
}

export function computeSaleTotals(form: PhoneSaleForm, product: Pick<SaleProduct, "cost_price"> | null | undefined): SaleTotals {
  const discount = parseFloat(form.discount) || 0;
  const tradeInVal = form.has_trade_in ? (form.trade_in_devices?.reduce((acc, d) => acc + (parseFloat(String(d.value)) || 0), 0) || 0) : 0;
  const cashVal = parseFloat(form.payment_cash) || 0;
  const cardVal = parseFloat(form.payment_card) || 0;
  const pixVal = parseFloat(form.payment_pix) || 0;
  const salePrice = parseFloat(form.sale_price) || 0;
  const salePriceAfterDiscount = Math.max(0, salePrice - discount);
  const totalPayment = (form.has_trade_in ? tradeInVal : 0) + cashVal + cardVal + pixVal;
  const remaining = salePriceAfterDiscount - totalPayment;
  const profit = product ? salePriceAfterDiscount - Number(product.cost_price) : 0;
  const commissionPercent = parseFloat(form.commission_percent) || 0;
  const commissionValue = Math.max(0, (profit * commissionPercent) / 100);
  return { discount, tradeInVal, cashVal, cardVal, pixVal, salePrice, salePriceAfterDiscount, remaining, profit, commissionPercent, commissionValue };
}

/** Confere o fechamento antes de gravar: mensagem de erro ou null. */
export function validateSale(t: Pick<SaleTotals, "salePriceAfterDiscount" | "remaining">): string | null {
  if (t.salePriceAfterDiscount <= 0) return "O valor final da venda não pode ser R$ 0,00. Revise o desconto.";
  if (Math.abs(t.remaining) > 0.01) return "A soma dos pagamentos deve ser igual ao valor de venda!";
  return null;
}

const MANAGER_ROLES = ["admin", "dono", "gerente"];
export const isManagerRole = (role: string | null | undefined) => !!role && MANAGER_ROLES.includes(role);

/** Preço "antes do desconto" que o formulário de edição mostra: sales.sale_price já é o valor final (depois do desconto). */
export function editSalePriceBeforeDiscount(sale: { sale_price: number | string; discount?: number | string | null }): number {
  return Math.round(((Number(sale.sale_price) || 0) + (Number(sale.discount) || 0)) * 100) / 100;
}

/** Vendedor não pode rebaixar o valor final de uma venda já registrada (nem a aprovada); dono/admin/gerente podem. */
export function editBlocksPriceDrop(role: string | null | undefined, currentFinal: number, newFinal: number): boolean {
  return !isManagerRole(role) && newFinal < currentFinal - 0.005;
}

/** Todo aparelho de troca entra avaliado no simulador (vendedor, gerente, admin e dono): o valor parte da avaliação. */
export function tradeInNeedsEvaluation(_role?: string | null): boolean {
  return true;
}

/** Aparelho da troca em que o valor combinado passa do teto da avaliação do simulador (ou undefined). */
export function tradeInAboveCeiling(devices: Pick<TradeInDeviceInput, "value" | "offer_max">[]): Pick<TradeInDeviceInput, "value" | "offer_max"> | undefined {
  return devices.find((d) => Number(d.offer_max) > 0 && (parseFloat(String(d.value)) || 0) > Number(d.offer_max) + 0.005);
}

/** Vendedor que paga na troca MAIS que o teto da avaliação não é barrado: a venda vai para a aprovação de quem decide. */
export function tradeInNeedsApproval(devices: Pick<TradeInDeviceInput, "value" | "offer_max">[], role: string | null | undefined): boolean {
  return !isManagerRole(role) && !!tradeInAboveCeiling(devices);
}

/**
 * Valida a troca: sem avaliação não fecha. Pagar menos que o simulador é livre; pagar MAIS que o teto
 * só dono/admin/gerente fecham direto, e a venda do vendedor segue como pedido de aprovação (ver tradeInNeedsApproval).
 */
export function tradeInEvaluationProblem(form: PhoneSaleForm, _role?: string | null): string | null {
  const devices = tradeInDevicesOf(form);
  if (devices.some((d) => !d.evaluation_id)) {
    return "Avalie o aparelho da troca no simulador antes de fechar. O valor da troca parte da avaliação.";
  }
  return null;
}

/** Aparelhos da troca: a lista nova, ou o campo único antigo quando a lista está vazia. */
export function tradeInDevicesOf(form: PhoneSaleForm): TradeInDeviceInput[] {
  if (!form.has_trade_in) return [];
  if (form.trade_in_devices && form.trade_in_devices.length > 0) return form.trade_in_devices;
  if (form.trade_in_device_name) {
    return [{
      name: form.trade_in_device_name,
      brand: form.trade_in_device_brand,
      model: form.trade_in_device_model,
      imei: form.trade_in_device_imei,
      value: form.trade_in_value ?? "",
    }];
  }
  return [];
}

export function tradeInDetailLine(device: TradeInDeviceInput): string {
  const val = parseFloat(String(device.value)) || 0;
  return `${device.name} (${device.brand} ${device.model || ""}) IMEI: ${device.imei || "N/A"} - Valor: R$ ${val.toFixed(2)}`;
}

export function buildFinalNotes(notes: string, details: string[]): string {
  let finalNotes = notes || "";
  if (details.length > 0) {
    const str = `[Aparelhos na Troca: ${details.join(" | ")}]`;
    finalNotes = finalNotes ? `${finalNotes} ${str}` : str;
  }
  return finalNotes;
}

/** Valor líquido e data prevista de liquidação (taxas da conta de destino sobre cartão e Pix). */
export function computeSettlement(acc: SaleBankAccount | null | undefined, price: number, cardVal: number, pixVal: number, now = new Date()) {
  let netAmount = price;
  let expectedDate = new Date(now);
  if (acc && (cardVal > 0 || pixVal > 0)) {
    if (cardVal > 0) {
      const fee = Number(acc.credit_fee_percent) || 0;
      const days = Number(acc.credit_settlement_days) || 30;
      netAmount -= (cardVal * (fee / 100));
      expectedDate = new Date(now);
      expectedDate.setDate(expectedDate.getDate() + days);
    }
    if (pixVal > 0) {
      const fee = Number(acc.pix_fee_percent) || 0;
      const days = Number(acc.pix_settlement_days) || 0;
      netAmount -= (pixVal * (fee / 100));
      const pixDate = new Date(now);
      pixDate.setDate(pixDate.getDate() + days);
      if (pixDate > expectedDate) expectedDate = pixDate;
    }
  }
  return { netAmount, expectedDate };
}

// ---------- fechamento ----------

export interface CheckoutDeps {
  db: any; // cliente do Supabase
  createCashEntry: (storeId: string, userId: string, amount: number, description: string, method: string, retroDate: string | undefined, saleId: string) => Promise<unknown>;
  afterSale: (sale: any, storeId: string) => void; // webhook + auditoria
  now?: () => Date;
}

export interface CheckoutInput {
  userId: string;
  product: SaleProduct;
  form: PhoneSaleForm;
  selectedCustomer: SaleCustomer | null;
  customerSearch: string;
  bankAccounts: SaleBankAccount[];
  /** taxas da maquineta da loja; quando informadas, grava a economia da venda (o que a loja recebe acima do valor sem juros do estoque) */
  pricing?: { refFeePercent: number; cardRates: Record<number, number> } | null;
  /** aprovação de pedido: quem aprova grava a venda (created_by) no nome da vendedora (seller_id) e o aparelho está reservado */
  approval?: { sellerId: string };
}

export type CheckoutResult = { ok: true; sale: any; message?: undefined; code?: undefined } | { ok: false; message: string; sale?: undefined; code?: "COST_REQUIRED" };

/**
 * Registra a venda: cliente, entrada das trocas no estoque, baixa do aparelho, venda, transações,
 * lançamentos no caixa e ligação da avaliação do simulador.
 * Erros tratados voltam como { ok:false, message }; erros inesperados são lançados (a página mostra o aviso).
 */
export async function registerPhoneSale(input: CheckoutInput, deps: CheckoutDeps): Promise<CheckoutResult> {
  const { db } = deps;
  const { userId, product, form, selectedCustomer, customerSearch, bankAccounts } = input;
  // sem custo a comissão (sobre o lucro) sai errada: não deixa fechar, em qualquer tela que venda celular
  if (isCostMissing(product)) return { ok: false, code: "COST_REQUIRED", message: COST_REQUIRED_MESSAGE };
  // aparelho recebido na troca entra no estoque completo: IMEI válido, cor e bateria (iPhone); nada é gravado antes desta conferência
  const incompleteTradeIn = firstIncompleteTradeIn(form);
  if (incompleteTradeIn) return { ok: false, message: incompleteTradeIn };
  const t = computeSaleTotals(form, product);
  const { discount, tradeInVal, cashVal, cardVal, pixVal, salePriceAfterDiscount, commissionPercent, commissionValue } = t;
  const storeId = product.store_id;

  // Salva/atualiza cliente se informado
  let customerId = selectedCustomer?.id ?? null;
  // nome digitado que bate com um cliente já cadastrado: usa o cadastro (CPF, telefone e endereço) na venda
  let matchedCustomer: SaleCustomer | null = null;
  if (!selectedCustomer && customerSearch.trim()) {
    const { data: existingCustomer } = await db.from("customers").select("*").ilike("name", customerSearch.trim()).maybeSingle();
    if (existingCustomer) { customerId = existingCustomer.id; matchedCustomer = existingCustomer as SaleCustomer; }
  }
  const customerData = selectedCustomer ?? matchedCustomer;

  // IMEI gravado só com números (com espaço ou traço o aparelho não seria achado de novo)
  const tradeInDevicesList = tradeInDevicesOf(form).map((d) => (d.imei ? { ...d, imei: onlyDigits(d.imei) } : d));
  let tradeInProductId: string | null = null;
  const tradeInDetailsText: string[] = [];

  for (let i = 0; i < tradeInDevicesList.length; i++) {
    const device = tradeInDevicesList[i];
    if (!device.name) continue;

    let existingTradeIn: any = null;
    const deviceVal = parseFloat(String(device.value)) || 0;

    if (device.imei) {
      const { data: existingProduct } = await db.from("products").select("*").eq("imei", device.imei).maybeSingle();
      existingTradeIn = existingProduct;
    }

    let currentProductId: string | null = null;
    const historyNote = `Aparelho recebido como troca na venda do produto ${product.name}`;

    if (existingTradeIn?.status === "in_stock") {
      return { ok: false, message: `O IMEI ${device.imei} já está no estoque${existingTradeIn.name ? ` (${existingTradeIn.name})` : ""}. Confira o aparelho da troca antes de fechar a venda.` };
    }

    const extra = tradeInExtraColumns(device);

    if (existingTradeIn) {
      const { data: updatedTip, error: tiErr } = await db.from("products")
        .update({ ...extra, status: "in_stock", cost_price: deviceVal, original_cost_price: deviceVal, store_id: storeId, sale_price: null })
        .eq("id", existingTradeIn.id).select("id").maybeSingle();
      if (tiErr) return { ok: false, message: tiErr.message };
      currentProductId = updatedTip?.id || existingTradeIn.id;
    } else {
      const { data: tip, error: tiErr } = await db.from("products").insert({
        name: device.name, brand: device.brand || "Genérico",
        model: device.model || "N/A", imei: device.imei || null,
        cost_price: deviceVal, original_cost_price: deviceVal,
        store_id: storeId, created_by: userId, status: "in_stock",
        product_type: "celular", condition: "used", ...extra,
      }).select("id").single();
      if (tiErr) return { ok: false, message: tiErr.message };
      currentProductId = tip.id;
    }

    await db.from("product_history").insert({
      product_id: currentProductId, action: "Entrada por Trade-in", new_cost: deviceVal, notes: historyNote, created_by: userId,
    });

    if (i === 0) tradeInProductId = currentProductId;
    tradeInDetailsText.push(tradeInDetailLine(device));
  }

  const finalNotes = buildFinalNotes(form.notes, tradeInDetailsText);

  // 1. Baixa do produto do estoque
  const baixa = db.from("products").update({ status: "sold", sale_price: salePriceAfterDiscount }).eq("id", form.product_id);
  // pedido aprovado: o aparelho está reservado para essa venda
  const { data: updatedProduct, error: updateError } = await (input.approval ? baixa.in("status", ["in_stock", "reserved"]) : baixa.eq("status", "in_stock")).select().maybeSingle();

  if (updateError || !updatedProduct) {
    const { data: checkProd } = await db.from("products").select("status").eq("id", form.product_id).maybeSingle();
    if (checkProd?.status === "sold") {
      return { ok: false, message: "Este aparelho acabou de ser vendido por outra pessoa. Tente outro aparelho." };
    }
    return { ok: false, message: "Erro ao baixar produto do estoque: " + (updateError?.message || "Produto indisponível.") };
  }

  // economia do vendedor: o que a loja recebe de fato acima do valor sem juros do estoque (a taxa da parcela sai do cartão)
  const stockBase = Number(product.sale_price) || 0;
  const cashSavingFields = input.pricing && input.pricing.refFeePercent > 0 && stockBase > 0
    ? {
        cash_saving: saleSaving(stockBase, salePriceAfterDiscount, cardVal, input.pricing.cardRates[parseInt(form.installments) || 1] ?? 0),
        ref_fee_percent: input.pricing.refFeePercent,
      }
    : {};
  const firstDevice = tradeInDevicesList[0] || null;
  const retroIso = form.retro_date ? new Date(form.retro_date + "T12:00:00").toISOString() : null;

  const { data: saleData, error: saleError } = await db.from("sales").insert({
    product_id: form.product_id, store_id: storeId,
    sale_price: salePriceAfterDiscount, has_trade_in: form.has_trade_in,
    trade_in_device_name: form.has_trade_in && firstDevice ? firstDevice.name || null : null,
    trade_in_device_brand: form.has_trade_in && firstDevice ? firstDevice.brand || null : null,
    trade_in_device_model: form.has_trade_in && firstDevice ? firstDevice.model || null : null,
    trade_in_device_imei: form.has_trade_in && firstDevice ? firstDevice.imei || null : null,
    trade_in_value: form.has_trade_in ? tradeInVal : 0, trade_in_product_id: tradeInProductId,
    payment_cash: cashVal, payment_card: cardVal, payment_pix: pixVal,
    customer_id: customerId,
    customer_name: (customerData?.name || customerSearch) || null,
    customer_phone: customerData?.phone ?? null,
    customer_cpf: customerData?.cpf ?? null,
    customer_address: customerData?.address ?? null,
    notes: finalNotes || null, commission_percent: commissionPercent,
    commission_value: commissionValue, created_by: userId,
    seller_id: input.approval?.sellerId ?? userId, discount,
    warranty_days: parseInt(form.warranty_days) || 90,
    installments: parseInt(form.installments) || 1,
    ...cashSavingFields,
    ...(retroIso ? { created_at: retroIso } : {}),
  }).select().single();

  if (saleError) {
    // Rollback do status do produto se a venda falhar
    await db.from("products").update({ status: "in_stock", sale_price: null }).eq("id", form.product_id);
    // a trava do banco (venda de celular sem custo) vira o mesmo aviso da tela
    if (/CUSTO_OBRIGATORIO/.test(saleError.message ?? "")) return { ok: false, code: "COST_REQUIRED", message: COST_REQUIRED_MESSAGE };
    return { ok: false, message: saleError.message };
  }

  deps.afterSale(saleData, storeId);
  const saleId = (saleData as any).id as string;
  const desc = `Venda: ${product.name}${selectedCustomer?.name ? ` → ${selectedCustomer.name}` : ""}`;

  // Taxas e liquidez se conta destino informada
  const acc = form.destination_account_id ? bankAccounts.find((a) => a.id === form.destination_account_id) : null;
  const { netAmount, expectedDate } = computeSettlement(acc, salePriceAfterDiscount, cardVal, pixVal, deps.now?.());

  // Uma falha ao lançar no caixa nunca deixa uma transação órfã: desfaz a transação recém-criada e propaga.
  const createCashEntryOrRollbackTx = async (amount: number, description: string, method: string, txId: string | undefined) => {
    try {
      await deps.createCashEntry(storeId, userId, amount, description, method, form.retro_date, saleId);
    } catch (cashErr: any) {
      if (txId) await db.from("transactions").delete().eq("id", txId);
      throw new Error(`Venda NÃO registrada: falha ao lançar no caixa (${cashErr.message || "erro desconhecido"}). Tente novamente.`);
    }
  };

  const insertTx = async (amount: number, net: number, description: string) => {
    const { data, error } = await db.from("transactions").insert({
      type: "sale", amount, net_amount: net,
      description, store_id: storeId, product_id: form.product_id,
      sale_id: saleId,
      created_by: userId, destination_account_id: form.destination_account_id || null,
      expected_settlement_date: expectedDate.toISOString(),
      ...(retroIso ? { created_at: retroIso } : {}),
    }).select().single();
    if (error) throw error;
    return data as { id?: string } | null;
  };

  if (cashVal === 0 && cardVal === 0 && pixVal === 0) {
    const tx0 = await insertTx(salePriceAfterDiscount, netAmount, desc);
    await createCashEntryOrRollbackTx(salePriceAfterDiscount, desc, "dinheiro", tx0?.id);
  } else {
    const paymentsList = [
      { name: "dinheiro", val: cashVal },
      { name: "cartao_credito", val: cardVal },
      { name: "pix", val: pixVal },
    ].filter((p) => p.val > 0);

    if (paymentsList.length > 1) {
      const feeCard = (acc && Number(acc.credit_fee_percent)) || 0;
      const feePix = (acc && Number(acc.pix_fee_percent)) || 0;
      const netCard = cardVal - (cardVal * (feeCard / 100));
      const netPix = pixVal - (pixVal * (feePix / 100));
      const descMisto = `${desc} [MISTO:{"dinheiro":${cashVal},"pix":${pixVal},"cartao_credito":${cardVal}}]`;
      const txMisto = await insertTx(cashVal + cardVal + pixVal, cashVal + netCard + netPix, descMisto);
      if (cashVal > 0) await createCashEntryOrRollbackTx(cashVal, `${desc} (Parte em Dinheiro)`, "dinheiro", txMisto?.id);
      if (cardVal > 0) await createCashEntryOrRollbackTx(cardVal, `${desc} (Parte em Cartão)`, "cartao_credito", txMisto?.id);
      if (pixVal > 0) await createCashEntryOrRollbackTx(pixVal, `${desc} (Parte em PIX)`, "pix", txMisto?.id);
    } else {
      if (cashVal > 0) {
        const tx1 = await insertTx(cashVal, cashVal, `${desc} [Dinheiro]`);
        await createCashEntryOrRollbackTx(cashVal, desc, "dinheiro", tx1?.id);
      }
      if (cardVal > 0) {
        const fee = (acc && Number(acc.credit_fee_percent)) || 0;
        const tx2 = await insertTx(cardVal, cardVal - (cardVal * (fee / 100)), `${desc} [Cartão]`);
        await createCashEntryOrRollbackTx(cardVal, desc, "cartao_credito", tx2?.id);
      }
      if (pixVal > 0) {
        const fee = (acc && Number(acc.pix_fee_percent)) || 0;
        const tx3 = await insertTx(pixVal, pixVal - (pixVal * (fee / 100)), `${desc} [PIX]`);
        await createCashEntryOrRollbackTx(pixVal, desc, "pix", tx3?.id);
      }
    }
  }

  // liga a avaliação do simulador de troca a esta venda (falha aqui não desfaz a venda)
  for (const device of tradeInDevicesList) {
    if (!device.evaluation_id) continue;
    const { error: evalErr } = await db.from("tradein_evaluations").update({
      status: "aceita", agreed_value: parseFloat(String(device.value)) || 0, sale_id: saleId, imei: device.imei || null,
    }).eq("id", device.evaluation_id);
    if (evalErr) console.warn("Não ligou a avaliação de troca à venda:", evalErr.message);
  }

  return { ok: true, sale: saleData };
}
