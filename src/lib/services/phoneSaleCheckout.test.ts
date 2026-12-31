/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";
import {
  buildFinalNotes, computeSaleTotals, editBlocksPriceDrop, editSalePriceBeforeDiscount, tradeInEvaluationProblem, tradeInNeedsApproval, computeSettlement, registerPhoneSale, tradeInCapacity, tradeInDetailLine, tradeInDevicesOf, tradeInExtraColumns, validateSale,
  type CheckoutDeps, type PhoneSaleForm, type SaleProduct,
} from "./phoneSaleCheckout";

const baseForm = (o: Partial<PhoneSaleForm> = {}): PhoneSaleForm => ({
  product_id: "p1", sale_price: "3000", discount: "0", has_trade_in: false, trade_in_devices: [],
  payment_cash: "", payment_card: "", payment_pix: "", commission_percent: "10", warranty_days: "90", installments: "1",
  destination_account_id: "", retro_date: "", notes: "", ...o,
});
const product: SaleProduct = { id: "p1", name: "iPhone 14", store_id: "s1", cost_price: 2000 };

type Call = { table: string; op: string; payload?: any; filters: [string, any][] };

/** Banco de mentira: grava cada chamada e responde pelo `respond` de cada teste. */
function fakeDb(respond: (c: Call) => { data?: any; error?: any } | undefined = () => undefined) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const c: Call = { table, op: "select", filters: [] };
    const run = () => { calls.push(c); const r = respond(c); return Promise.resolve({ data: r?.data ?? null, error: r?.error ?? null }); };
    const chain: any = {
      select: () => chain,
      insert: (p: any) => { c.op = "insert"; c.payload = p; return chain; },
      update: (p: any) => { c.op = "update"; c.payload = p; return chain; },
      delete: () => { c.op = "delete"; return chain; },
      eq: (k: string, v: any) => { c.filters.push([k, v]); return chain; },
      ilike: (k: string, v: any) => { c.filters.push([k, v]); return chain; },
      maybeSingle: run, single: run,
      then: (res: any, rej: any) => run().then(res, rej),
    };
    return chain;
  };
  return { db: { from }, calls };
}

const okSaleResponder = (c: Call) => {
  if (c.table === "products" && c.op === "update" && c.payload?.status === "sold") return { data: { id: "p1" } };
  if (c.table === "sales" && c.op === "insert") return { data: { id: "sale1", ...c.payload } };
  if (c.table === "transactions" && c.op === "insert") return { data: { id: `tx${c.payload.amount}` } };
  if (c.table === "products" && c.op === "insert") return { data: { id: "novo" } };
  return undefined;
};

function deps(db: any, o: Partial<CheckoutDeps> = {}): CheckoutDeps {
  return { db, createCashEntry: vi.fn().mockResolvedValue(undefined), afterSale: vi.fn(), now: () => new Date("2026-12-12T12:00:00Z"), ...o };
}
const run = (form: PhoneSaleForm, d: CheckoutDeps, extra: any = {}) =>
  registerPhoneSale({ userId: "u1", product, form, selectedCustomer: null, customerSearch: "", bankAccounts: [], ...extra }, d);

describe("cálculos da venda", () => {
  it("total, resto, lucro e comissão (sobre o lucro)", () => {
    const t = computeSaleTotals(baseForm({ discount: "200", payment_cash: "1000", payment_pix: "1800" }), product);
    expect(t.salePriceAfterDiscount).toBe(2800);
    expect(t.remaining).toBe(0);
    expect(t.profit).toBe(800);
    expect(t.commissionValue).toBe(80);
  });
  it("troca entra como pagamento e soma vários aparelhos", () => {
    const f = baseForm({ has_trade_in: true, trade_in_devices: [{ name: "A", value: "1500" }, { name: "B", value: "500" }], payment_cash: "1000" });
    const t = computeSaleTotals(f, product);
    expect(t.tradeInVal).toBe(2000);
    expect(t.remaining).toBe(0);
  });
  it("sem troca marcada a troca não conta", () => {
    expect(computeSaleTotals(baseForm({ has_trade_in: false, trade_in_devices: [{ name: "A", value: "900" }] }), product).tradeInVal).toBe(0);
  });
  it("lucro negativo não gera comissão negativa", () => {
    expect(computeSaleTotals(baseForm({ sale_price: "1500" }), product).commissionValue).toBe(0);
  });
  it("campo único antigo vira lista quando a lista está vazia", () => {
    const f = baseForm({ has_trade_in: true, trade_in_device_name: "iPhone X", trade_in_device_brand: "iPhone", trade_in_value: "700" });
    expect(tradeInDevicesOf(f)).toEqual([{ name: "iPhone X", brand: "iPhone", model: undefined, imei: undefined, value: "700" }]);
    expect(tradeInDevicesOf({ ...f, has_trade_in: false })).toEqual([]);
  });
  it("texto das observações da troca", () => {
    expect(tradeInDetailLine({ name: "iPhone 11", brand: "iPhone", model: "A2221", imei: "123", value: "1500" })).toBe("iPhone 11 (iPhone A2221) IMEI: 123 - Valor: R$ 1500.00");
    expect(buildFinalNotes("", ["x"])).toBe("[Aparelhos na Troca: x]");
    expect(buildFinalNotes("obs", ["x", "y"])).toBe("obs [Aparelhos na Troca: x | y]");
    expect(buildFinalNotes("obs", [])).toBe("obs");
  });
  it("taxas e data de liquidação (cartão 30 dias, Pix mesmo dia)", () => {
    const acc = { id: "a", credit_fee_percent: 4, credit_settlement_days: 30, pix_fee_percent: 1, pix_settlement_days: 0 };
    const now = new Date("2026-12-12T12:00:00Z");
    const s = computeSettlement(acc, 3000, 2000, 1000, now);
    expect(s.netAmount).toBeCloseTo(3000 - 80 - 10);
    expect(s.expectedDate.toISOString().slice(0, 10)).toBe("2027-01-11");
    expect(computeSettlement(null, 3000, 3000, 0, now).netAmount).toBe(3000);
  });
});

describe("validação antes de gravar", () => {
  it("valor zerado e pagamento que não fecha são barrados", () => {
    expect(validateSale({ salePriceAfterDiscount: 0, remaining: 0 })).toMatch(/R\$ 0,00/);
    expect(validateSale({ salePriceAfterDiscount: 3000, remaining: 10 })).toMatch(/soma dos pagamentos/);
    expect(validateSale({ salePriceAfterDiscount: 3000, remaining: 0.005 })).toBeNull();
    expect(validateSale({ salePriceAfterDiscount: 3000, remaining: -50 })).toMatch(/soma dos pagamentos/);
  });
});

describe("fechamento da venda", () => {
  it("venda simples em dinheiro: baixa o aparelho, cria a venda, a transação e o caixa", async () => {
    const { db, calls } = fakeDb(okSaleResponder);
    const d = deps(db);
    const r = await run(baseForm({ payment_cash: "3000" }), d);
    expect(r.ok).toBe(true);
    const sale = calls.find((c) => c.table === "sales" && c.op === "insert")!.payload;
    expect(sale).toMatchObject({ product_id: "p1", store_id: "s1", sale_price: 3000, payment_cash: 3000, seller_id: "u1", created_by: "u1", commission_value: 100, has_trade_in: false, trade_in_value: 0, warranty_days: 90 });
    const baixa = calls.find((c) => c.table === "products" && c.payload?.status === "sold")!;
    expect(baixa.filters).toContainEqual(["status", "in_stock"]);
    const tx = calls.filter((c) => c.table === "transactions" && c.op === "insert");
    expect(tx).toHaveLength(1);
    expect(tx[0].payload).toMatchObject({ type: "sale", amount: 3000, net_amount: 3000, description: "Venda: iPhone 14 [Dinheiro]", sale_id: "sale1" });
    expect(d.createCashEntry).toHaveBeenCalledWith("s1", "u1", 3000, "Venda: iPhone 14", "dinheiro", "", "sale1");
    expect(d.afterSale).toHaveBeenCalledTimes(1);
  });

  it("pagamento misto: uma transação consolidada e um lançamento por método", async () => {
    const { db, calls } = fakeDb(okSaleResponder);
    const d = deps(db);
    const acc = { id: "a1", credit_fee_percent: 5, credit_settlement_days: 30, pix_fee_percent: 0, pix_settlement_days: 0 };
    await run(baseForm({ payment_cash: "1000", payment_card: "1000", payment_pix: "1000", destination_account_id: "a1" }), d, { bankAccounts: [acc] });
    const tx = calls.filter((c) => c.table === "transactions" && c.op === "insert");
    expect(tx).toHaveLength(1);
    expect(tx[0].payload.amount).toBe(3000);
    expect(tx[0].payload.net_amount).toBe(2950);
    expect(tx[0].payload.description).toContain('[MISTO:{"dinheiro":1000,"pix":1000,"cartao_credito":1000}]');
    const methods = (d.createCashEntry as any).mock.calls.map((c: any[]) => c[4]);
    expect(methods).toEqual(["dinheiro", "cartao_credito", "pix"]);
  });

  it("dois métodos de pagamento também consolidam; um método só gera transação própria", async () => {
    const a = fakeDb(okSaleResponder);
    await run(baseForm({ payment_cash: "1500", payment_pix: "1500" }), deps(a.db));
    expect(a.calls.filter((c) => c.table === "transactions" && c.op === "insert")).toHaveLength(1);
    const b = fakeDb(okSaleResponder);
    const d = deps(b.db);
    await run(baseForm({ payment_pix: "3000" }), d);
    const tx = b.calls.filter((c) => c.table === "transactions" && c.op === "insert");
    expect(tx[0].payload.description).toBe("Venda: iPhone 14 [PIX]");
    expect((d.createCashEntry as any).mock.calls[0][4]).toBe("pix");
  });

  it("venda toda paga com a troca (sem dinheiro): lança o valor total como dinheiro", async () => {
    const { db, calls } = fakeDb(okSaleResponder);
    const d = deps(db);
    await run(baseForm({ has_trade_in: true, trade_in_devices: [{ name: "iPhone X", brand: "iPhone", model: "X", imei: "358226364723683", color: "Preto", battery_percentage: "90", value: "3000" }] }), d);
    const tx = calls.filter((c) => c.table === "transactions" && c.op === "insert");
    expect(tx[0].payload).toMatchObject({ amount: 3000, description: "Venda: iPhone 14" });
    expect((d.createCashEntry as any).mock.calls[0][4]).toBe("dinheiro");
  });

  it("troca com IMEI novo entra no estoque como usado e vira a troca principal da venda", async () => {
    const { db, calls } = fakeDb(okSaleResponder);
    await run(baseForm({ has_trade_in: true, payment_cash: "1500", trade_in_devices: [{ name: "iPhone 11", brand: "iPhone", model: "11", imei: "358226364723683", color: "Preto", battery_percentage: "90", value: "1500", evaluation_id: "ev1" }] }), deps(db));
    const novo = calls.find((c) => c.table === "products" && c.op === "insert")!.payload;
    expect(novo).toMatchObject({ name: "iPhone 11", imei: "358226364723683", cost_price: 1500, original_cost_price: 1500, status: "in_stock", condition: "used", product_type: "celular", store_id: "s1" });
    expect(calls.find((c) => c.table === "product_history")!.payload).toMatchObject({ product_id: "novo", action: "Entrada por Trade-in", new_cost: 1500 });
    const sale = calls.find((c) => c.table === "sales" && c.op === "insert")!.payload;
    expect(sale).toMatchObject({ trade_in_product_id: "novo", trade_in_value: 1500, trade_in_device_imei: "358226364723683" });
    expect(sale.notes).toContain("[Aparelhos na Troca: iPhone 11 (iPhone 11) IMEI: 358226364723683 - Valor: R$ 1500.00]");
  });

  it("troca com IMEI já cadastrado reaproveita o produto (volta ao estoque com o novo custo)", async () => {
    const { db, calls } = fakeDb((c) => {
      if (c.table === "products" && c.op === "select" && c.filters.some(([k]) => k === "imei")) return { data: { id: "velho" } };
      if (c.table === "products" && c.op === "update" && c.payload?.status === "in_stock") return { data: { id: "velho" } };
      return okSaleResponder(c);
    });
    await run(baseForm({ has_trade_in: true, payment_cash: "1500", trade_in_devices: [{ name: "iPhone 11", imei: "358226364723683", color: "Preto", battery_percentage: "90", value: "1500" }] }), deps(db));
    expect(calls.some((c) => c.table === "products" && c.op === "insert")).toBe(false);
    const up = calls.find((c) => c.table === "products" && c.op === "update" && c.payload?.status === "in_stock")!;
    expect(up.payload).toMatchObject({ cost_price: 1500, original_cost_price: 1500, sale_price: null, store_id: "s1" });
    expect(calls.find((c) => c.table === "sales" && c.op === "insert")!.payload.trade_in_product_id).toBe("velho");
  });

  it("troca leva cor, capacidade, bateria, série e observações para o estoque", async () => {
    const { db, calls } = fakeDb(okSaleResponder);
    await run(baseForm({ has_trade_in: true, payment_cash: "1500", trade_in_devices: [{ name: "iPhone 11 64 GB", imei: "358226364723683", value: "1500", color: " Preto ", capacity: "64", battery_percentage: "87", serial_number: "F2L", notes: "tela riscada" }] }), deps(db));
    const novo = calls.find((c) => c.table === "products" && c.op === "insert")!.payload;
    expect(novo).toMatchObject({ color: "Preto", capacity: "64GB", battery_percentage: 87, serial_number: "F2L", notes: "tela riscada" });
  });

  it("troca sem IMEI válido, sem cor ou sem bateria (iPhone) não fecha a venda e não grava nada", async () => {
    const casos: Array<[Record<string, unknown>, RegExp]> = [
      [{ imei: "" }, /IMEI/],
      [{ imei: "00000000000000000" }, /IMEI/],
      [{ imei: "358226364723684" }, /inválido/],
      [{ color: "" }, /cor/],
      [{ battery_percentage: "" }, /bateria/],
    ];
    for (const [troca, msg] of casos) {
      const { db, calls } = fakeDb(okSaleResponder);
      const r = await run(baseForm({ has_trade_in: true, payment_cash: "1500", trade_in_devices: [{ name: "iPhone 11", brand: "iPhone", model: "11", imei: "358226364723683", color: "Preto", battery_percentage: "90", value: "1500", ...troca }] }), deps(db));
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(msg);
      expect(calls.filter((c) => c.op !== "select")).toEqual([]);
    }
  });

  it("o mesmo IMEI em dois aparelhos da troca não fecha a venda", async () => {
    const { db } = fakeDb(okSaleResponder);
    const d = { imei: "358226364723683", color: "Preto", battery_percentage: "90", value: "500" };
    const r = await run(baseForm({ has_trade_in: true, payment_cash: "1000", trade_in_devices: [{ name: "iPhone 11", ...d }, { name: "iPhone 12", ...d }] }), deps(db));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/mesmo IMEI/);
  });

  it("IMEI com espaço ou traço é gravado só com números", async () => {
    const { db, calls } = fakeDb(okSaleResponder);
    await run(baseForm({ has_trade_in: true, payment_cash: "1500", trade_in_devices: [{ name: "iPhone 11", brand: "iPhone", imei: "35 822636-472368 3", color: "Preto", battery_percentage: "90", value: "1500" }] }), deps(db));
    expect(calls.find((c) => c.table === "products" && c.op === "insert")!.payload.imei).toBe("358226364723683");
  });

  it("troca com IMEI que já está em estoque não fecha a venda", async () => {
    const { db, calls } = fakeDb((c) => (c.table === "products" && c.op === "select" && c.filters.some(([k]) => k === "imei") ? { data: { id: "velho", name: "iPhone 11", status: "in_stock" } } : okSaleResponder(c)));
    const r = await run(baseForm({ has_trade_in: true, payment_cash: "1500", trade_in_devices: [{ name: "iPhone 11", imei: "358226364723683", color: "Preto", battery_percentage: "90", value: "1500" }] }), deps(db));
    expect(r.ok).toBe(false);
    expect((r as any).message).toContain("já está no estoque");
    expect(calls.some((c) => c.table === "sales" && c.op === "insert")).toBe(false);
  });

  it("capacidade: normaliza o digitado e tenta achar no nome", () => {
    expect(tradeInCapacity({ name: "x", capacity: "128" })).toBe("128GB");
    expect(tradeInCapacity({ name: "x", capacity: "1tb" })).toBe("1TB");
    expect(tradeInCapacity({ name: "iPhone 13 128 GB" })).toBe("128GB");
    expect(tradeInCapacity({ name: "iPhone 13" })).toBeNull();
    expect(tradeInExtraColumns({ name: "iPhone", value: "1", battery_percentage: "150" })).toEqual({});
  });

  it("várias trocas: só a primeira vira trade_in_product_id; a soma vai em trade_in_value", async () => {
    let n = 0;
    const { db, calls } = fakeDb((c) => (c.table === "products" && c.op === "insert" ? { data: { id: `t${++n}` } } : okSaleResponder(c)));
    await run(baseForm({ has_trade_in: true, payment_cash: "1000", trade_in_devices: [{ name: "A", imei: "358226364723683", color: "Preto", value: "1500" }, { name: "B", imei: "354508482321308", color: "Azul", value: "500" }] }), deps(db));
    const sale = calls.find((c) => c.table === "sales" && c.op === "insert")!.payload;
    expect(sale.trade_in_product_id).toBe("t1");
    expect(sale.trade_in_value).toBe(2000);
    expect(sale.notes).toContain(" | ");
  });

  it("liga a avaliação do simulador à venda (e falha nisso não derruba a venda)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { db, calls } = fakeDb((c) => (c.table === "tradein_evaluations" ? { error: { message: "x" } } : okSaleResponder(c)));
    const r = await run(baseForm({ has_trade_in: true, payment_cash: "1500", trade_in_devices: [{ name: "iPhone 11", imei: "358226364723683", color: "Preto", battery_percentage: "90", value: "1500", evaluation_id: "ev1" }] }), deps(db));
    expect(r.ok).toBe(true);
    const ev = calls.find((c) => c.table === "tradein_evaluations")!;
    expect(ev.payload).toMatchObject({ status: "aceita", agreed_value: 1500, sale_id: "sale1", imei: "358226364723683" });
    expect(ev.filters).toContainEqual(["id", "ev1"]);
    warn.mockRestore();
  });

  it("cliente digitado sem cadastro: procura pelo nome e usa o id se achar", async () => {
    const { db, calls } = fakeDb((c) => (c.table === "customers" ? { data: { id: "c9" } } : okSaleResponder(c)));
    await run(baseForm({ payment_cash: "3000" }), deps(db), { customerSearch: "  Maria " });
    expect(calls.find((c) => c.table === "customers")!.filters).toContainEqual(["name", "Maria"]);
    const sale = calls.find((c) => c.table === "sales" && c.op === "insert")!.payload;
    expect(sale).toMatchObject({ customer_id: "c9", customer_name: "  Maria " });
  });

  it("cliente selecionado entra na venda com telefone, CPF e endereço", async () => {
    const { db, calls } = fakeDb(okSaleResponder);
    await run(baseForm({ payment_cash: "3000" }), deps(db), { selectedCustomer: { id: "c1", name: "João", phone: "11", cpf: "123", address: "Rua" } });
    expect(calls.find((c) => c.table === "sales" && c.op === "insert")!.payload).toMatchObject({ customer_id: "c1", customer_name: "João", customer_phone: "11", customer_cpf: "123", customer_address: "Rua" });
  });

  it("data retroativa vai na venda e na transação", async () => {
    const { db, calls } = fakeDb(okSaleResponder);
    await run(baseForm({ payment_cash: "3000", retro_date: "2026-12-01" }), deps(db));
    const iso = new Date("2026-12-01T12:00:00").toISOString();
    expect(calls.find((c) => c.table === "sales" && c.op === "insert")!.payload.created_at).toBe(iso);
    expect(calls.find((c) => c.table === "transactions" && c.op === "insert")!.payload.created_at).toBe(iso);
  });

  it("aparelho já vendido por outra pessoa: avisa e não cria venda", async () => {
    const { db, calls } = fakeDb((c) => {
      if (c.table === "products" && c.op === "update" && c.payload?.status === "sold") return { data: null };
      if (c.table === "products" && c.op === "select") return { data: { status: "sold" } };
      return undefined;
    });
    const r = await run(baseForm({ payment_cash: "3000" }), deps(db));
    expect(r).toEqual({ ok: false, message: "Este aparelho acabou de ser vendido por outra pessoa. Tente outro aparelho." });
    expect(calls.some((c) => c.table === "sales")).toBe(false);
  });

  it("erro do banco na baixa do aparelho vira mensagem", async () => {
    const { db } = fakeDb((c) => (c.table === "products" && c.op === "update" ? { error: { message: "boom" } } : undefined));
    const r = await run(baseForm({ payment_cash: "3000" }), deps(db));
    expect(r).toEqual({ ok: false, message: "Erro ao baixar produto do estoque: boom" });
  });

  it("erro ao criar a venda: devolve o aparelho ao estoque e não lança transação", async () => {
    const { db, calls } = fakeDb((c) => (c.table === "sales" ? { error: { message: "falhou" } } : okSaleResponder(c)));
    const d = deps(db);
    const r = await run(baseForm({ payment_cash: "3000" }), d);
    expect(r).toEqual({ ok: false, message: "falhou" });
    const volta = calls.filter((c) => c.table === "products" && c.op === "update").pop()!;
    expect(volta.payload).toEqual({ status: "in_stock", sale_price: null });
    expect(calls.some((c) => c.table === "transactions")).toBe(false);
    expect(d.afterSale).not.toHaveBeenCalled();
  });

  it("falha ao lançar no caixa: apaga a transação e lança erro", async () => {
    const { db, calls } = fakeDb(okSaleResponder);
    const d = deps(db, { createCashEntry: vi.fn().mockRejectedValue(new Error("sem caixa")) });
    await expect(run(baseForm({ payment_cash: "3000" }), d)).rejects.toThrow("Venda NÃO registrada: falha ao lançar no caixa (sem caixa). Tente novamente.");
    const del = calls.find((c) => c.table === "transactions" && c.op === "delete")!;
    expect(del.filters).toContainEqual(["id", "tx3000"]);
  });

  it("erro ao criar a transação lança o erro do banco", async () => {
    const { db } = fakeDb((c) => (c.table === "transactions" ? { error: { message: "tx ruim" } } : okSaleResponder(c)));
    await expect(run(baseForm({ payment_cash: "3000" }), deps(db))).rejects.toMatchObject({ message: "tx ruim" });
  });

  it("erro ao criar o produto da troca interrompe antes de baixar o aparelho", async () => {
    const { db, calls } = fakeDb((c) => (c.table === "products" && c.op === "insert" ? { error: { message: "imei duplicado" } } : okSaleResponder(c)));
    const r = await run(baseForm({ has_trade_in: true, payment_cash: "1500", trade_in_devices: [{ name: "X", imei: "358226364723683", color: "Preto", value: "1500" }] }), deps(db));
    expect(r).toEqual({ ok: false, message: "imei duplicado" });
    expect(calls.some((c) => c.table === "products" && c.payload?.status === "sold")).toBe(false);
  });
});

describe("economia gravada na venda", () => {
  const pricing = { refFeePercent: 14.35, cardRates: { 6: 8.57, 12: 14.35 } as Record<number, number> };
  const sold = (form: PhoneSaleForm, withPricing: boolean) => {
    const { db, calls } = fakeDb(okSaleResponder);
    const prod = { ...product, sale_price: 3000 };
    return registerPhoneSale({ userId: "u1", product: prod, form, selectedCustomer: null, customerSearch: "", bankAccounts: [], pricing: withPricing ? pricing : null }, deps(db))
      .then(() => calls.find((c) => c.table === "sales" && c.op === "insert")!.payload);
  };
  it("sem juros 3.000, tabela 3.510, vendeu 3.200 no Pix → salvou 200", async () => {
    const p = await sold(baseForm({ sale_price: "3510", discount: "310", payment_pix: "3200" }), true);
    expect(p.cash_saving).toBe(200);
    expect(p.ref_fee_percent).toBe(14.35);
  });
  it("no cartão em 6x a taxa da parcela entra na conta", async () => {
    const p = await sold(baseForm({ sale_price: "3510", discount: "310", payment_card: "3200", installments: "6" }), true);
    expect(p.cash_saving).toBe(0); // 3.200 - 8,57% = 2.925,76, abaixo de 3.000
  });
  it("vendeu no limite (3.000) → 0", async () => {
    const p = await sold(baseForm({ sale_price: "3510", discount: "510", payment_cash: "3000" }), true);
    expect(p.cash_saving).toBe(0);
  });
  it("sem taxas cadastradas a venda não leva os campos novos", async () => {
    const p = await sold(baseForm({ payment_cash: "3000" }), false);
    expect("cash_saving" in p).toBe(false);
    expect("ref_fee_percent" in p).toBe(false);
  });
});

describe("edição de venda e troca avaliada", () => {
  it("o formulário de edição mostra o preço ANTES do desconto (sale_price já é o final)", () => {
    expect(editSalePriceBeforeDiscount({ sale_price: 7900, discount: 400 })).toBe(8300);
    expect(editSalePriceBeforeDiscount({ sale_price: "750", discount: null })).toBe(750);
  });
  it("vendedor não rebaixa o valor de venda fechada; dono/admin/gerente podem", () => {
    expect(editBlocksPriceDrop("vendedor", 8000, 7900)).toBe(true);
    expect(editBlocksPriceDrop("vendedor", 8000, 8000)).toBe(false);
    expect(editBlocksPriceDrop("admin", 8000, 7900)).toBe(false);
    expect(editBlocksPriceDrop("gerente", 8000, 7900)).toBe(false);
  });
  it("troca só fecha avaliada, para qualquer perfil; sem troca não há o que avaliar", () => {
    const manual = baseForm({ has_trade_in: true, trade_in_devices: [{ name: "X", value: "5200" }] });
    const avaliada = baseForm({ has_trade_in: true, trade_in_devices: [{ name: "X", value: "5000", evaluation_id: "ev1", offer_max: 5200 }] });
    expect(tradeInEvaluationProblem(manual, "vendedor")).toMatch(/Avalie/);
    expect(tradeInEvaluationProblem(manual, "admin")).toMatch(/Avalie/);
    expect(tradeInEvaluationProblem(avaliada, "vendedor")).toBeNull();
    expect(tradeInEvaluationProblem(baseForm(), "vendedor")).toBeNull();
  });
  it("pagar menos que o simulador é livre; acima do teto o vendedor não é barrado, a venda vai para aprovação", () => {
    const acima = baseForm({ has_trade_in: true, trade_in_devices: [{ name: "X", value: "5300", evaluation_id: "ev1", offer_max: 5200 }] });
    expect(tradeInEvaluationProblem(acima, "vendedor")).toBeNull();
    expect(tradeInEvaluationProblem(acima, "admin")).toBeNull();
    expect(tradeInNeedsApproval(tradeInDevicesOf(acima), "vendedor")).toBe(true);
    expect(tradeInNeedsApproval(tradeInDevicesOf(acima), "admin")).toBe(false);
    expect(tradeInNeedsApproval(tradeInDevicesOf(acima), "gerente")).toBe(false);
    const igual = baseForm({ has_trade_in: true, trade_in_devices: [{ name: "X", value: "5200", evaluation_id: "ev1", offer_max: 5200 }] });
    expect(tradeInEvaluationProblem(igual, "vendedor")).toBeNull();
    expect(tradeInNeedsApproval(tradeInDevicesOf(igual), "vendedor")).toBe(false);
  });
});
