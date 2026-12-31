/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";
import { purchaseSaving, registerDevicePurchase, validatePurchase, type PurchaseInput } from "./devicePurchase";

type Call = { table: string; op: string; payload?: any; filters: [string, any][] };
function fakeDb(respond: (c: Call) => { data?: any; error?: any } | undefined = () => undefined) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const c: Call = { table, op: "select", filters: [] };
    const run = () => { calls.push(c); const r = respond(c); return Promise.resolve({ data: r?.data ?? null, error: r?.error ?? null }); };
    const chain: any = {
      select: () => chain, limit: () => chain,
      insert: (p: any) => { c.op = "insert"; c.payload = p; return chain; },
      update: (p: any) => { c.op = "update"; c.payload = p; return chain; },
      delete: () => { c.op = "delete"; return chain; },
      eq: (k: string, v: any) => { c.filters.push([k, v]); return chain; },
      maybeSingle: run, single: run, then: (res: any, rej: any) => run().then(res, rej),
    };
    return chain;
  };
  return { db: { from }, calls };
}

const seller = { id: "c1", name: "Ana", cpf: "123.456.789-09", phone: "(11) 91234-5678" };
const input = (o: Partial<PurchaseInput> = {}): PurchaseInput => ({
  userId: "u1", storeId: "s1", seller,
  device: { name: "iPhone 13 128 GB", brand: "Apple", model: "iPhone 13", imei: "356938035643809", color: "Preto", battery_percentage: "90" },
  agreedValue: 1500, offerMax: 2000, evaluationId: "e1", method: "dinheiro", lockChecked: true, approved: false, approvalLimit: null, ...o,
});
const ok = (c: Call) => {
  if (c.table === "cash_registers") return { data: { id: "r1", store_id: "s1" } };
  if (c.table === "products" && c.op === "insert") return { data: { id: "p1" } };
  if (c.table === "cash_entries" && c.op === "insert") return { data: { id: "ce1" } };
  return undefined;
};

describe("economia da compra", () => {
  it("teto 2000, pago 1500 → economia 500", () => expect(purchaseSaving(2000, 1500)).toBe(500));
  it("nunca negativa e sem teto vira 0", () => { expect(purchaseSaving(1000, 1200)).toBe(0); expect(purchaseSaving(null, 500)).toBe(0); });
});

describe("conferência antes de pagar", () => {
  it("exige cliente com nome, CPF e telefone", () => {
    expect(validatePurchase(input({ seller: null }))).toMatch(/Identifique/);
    expect(validatePurchase(input({ seller: { ...seller, cpf: "" } }))).toMatch(/CPF/);
    expect(validatePurchase(input({ seller: { ...seller, phone: "123" } }))).toMatch(/telefone/);
  });
  it("exige IMEI, valor e conferência de bloqueio", () => {
    expect(validatePurchase(input({ device: { name: "x", brand: "", model: "", imei: "12" } }))).toMatch(/IMEI/);
    expect(validatePurchase(input({ agreedValue: 0 }))).toMatch(/maior que/);
    expect(validatePurchase(input({ lockChecked: false }))).toMatch(/iCloud/);
    expect(validatePurchase(input())).toBeNull();
  });
  it("acima do limite só com aprovação", () => {
    expect(validatePurchase(input({ approvalLimit: 1000 }))).toMatch(/limite/);
    expect(validatePurchase(input({ approvalLimit: 1000, approved: true }))).toBeNull();
    expect(validatePurchase(input({ approvalLimit: 2000 }))).toBeNull();
  });
});

describe("registrar a compra", () => {
  it("compra grava cor e bateria no estoque", async () => {
    const { db, calls } = fakeDb(ok);
    await registerDevicePurchase(input(), { db });
    expect(calls.find((c) => c.table === "products" && c.op === "insert")!.payload).toMatchObject({ color: "Preto", battery_percentage: 90 });
  });

  it("compra sem cor, sem bateria (iPhone) ou com IMEI de zeros é recusada sem gravar", async () => {
    for (const device of [
      { name: "iPhone 13", brand: "Apple", model: "iPhone 13", imei: "356938035643809", color: "", battery_percentage: "90" },
      { name: "iPhone 13", brand: "Apple", model: "iPhone 13", imei: "356938035643809", color: "Preto", battery_percentage: "" },
      { name: "iPhone 13", brand: "Apple", model: "iPhone 13", imei: "000000000000000", color: "Preto", battery_percentage: "90" },
    ]) {
      const { db, calls } = fakeDb(ok);
      const r = await registerDevicePurchase(input({ device }), { db });
      expect(r.ok).toBe(false);
      expect(calls).toEqual([]);
    }
  });

  it("põe no estoque como usado, tira do caixa, lança despesa e liga a avaliação", async () => {
    const { db, calls } = fakeDb(ok);
    const after = vi.fn();
    const r = await registerDevicePurchase(input(), { db, afterPurchase: after });
    expect(r).toMatchObject({ ok: true, productId: "p1", saving: 500 });
    const prod = calls.find((c) => c.table === "products" && c.op === "insert")!.payload;
    expect(prod).toMatchObject({ condition: "used", status: "in_stock", cost_price: 1500, imei: "356938035643809" });
    expect(calls.find((c) => c.table === "cash_entries" && c.op === "insert")!.payload).toMatchObject({ type: "saida", amount: 1500, payment_method: "dinheiro", confirmed: true, reference_id: "p1" });
    expect(calls.find((c) => c.table === "transactions")!.payload).toMatchObject({ type: "expense_pj", amount: 1500, category: "Compra de aparelhos" });
    expect(calls.find((c) => c.table === "tradein_evaluations")!.payload).toMatchObject({ status: "aceita", agreed_value: 1500 });
    expect(after).toHaveBeenCalled();
  });
  it("sem caixa aberto não grava nada", async () => {
    const { db, calls } = fakeDb(() => undefined);
    const r = await registerDevicePurchase(input(), { db });
    expect(r).toMatchObject({ ok: false });
    expect(r.message).toMatch(/caixa aberto/);
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });
  it("IMEI que já está no estoque é recusado", async () => {
    const { db, calls } = fakeDb((c) => (c.table === "products" && c.op === "select" ? { data: { id: "x", status: "in_stock" } } : ok(c)));
    const r = await registerDevicePurchase(input(), { db });
    expect(r.message).toMatch(/já está no estoque/);
    expect(calls.some((c) => c.table === "cash_entries")).toBe(false);
  });
  it("aparelho já conhecido (vendido antes) volta ao estoque", async () => {
    const { db, calls } = fakeDb((c) => (c.table === "products" && c.op === "select" ? { data: { id: "old", status: "sold" } } : c.table === "products" && c.op === "update" ? { data: { id: "old" } } : ok(c)));
    const r = await registerDevicePurchase(input(), { db });
    expect(r).toMatchObject({ ok: true, productId: "old" });
    expect(calls.find((c) => c.table === "products" && c.op === "update")!.payload).toMatchObject({ status: "in_stock", cost_price: 1500 });
  });
  it("falha no caixa desfaz o aparelho", async () => {
    const { db, calls } = fakeDb((c) => (c.table === "cash_entries" && c.op === "insert" ? { error: { message: "boom" } } : ok(c)));
    const r = await registerDevicePurchase(input(), { db });
    expect(r.message).toMatch(/NÃO registrada/);
    expect(calls.some((c) => c.table === "products" && c.op === "delete")).toBe(true);
    expect(calls.some((c) => c.table === "transactions")).toBe(false);
  });
  it("falha na despesa desfaz saída e aparelho", async () => {
    const { db, calls } = fakeDb((c) => (c.table === "transactions" && c.op === "insert" ? { error: { message: "boom" } } : ok(c)));
    const r = await registerDevicePurchase(input(), { db });
    expect(r.ok).toBe(false);
    expect(calls.some((c) => c.table === "cash_entries" && c.op === "delete")).toBe(true);
    expect(calls.some((c) => c.table === "products" && c.op === "delete")).toBe(true);
  });
  it("Pix grava a forma e a conta", async () => {
    const { db, calls } = fakeDb(ok);
    await registerDevicePurchase(input({ method: "pix", accountId: "acc1" }), { db });
    expect(calls.find((c) => c.table === "cash_entries" && c.op === "insert")!.payload.payment_method).toBe("pix");
    expect(calls.find((c) => c.table === "transactions")!.payload.destination_account_id).toBe("acc1");
  });
});
