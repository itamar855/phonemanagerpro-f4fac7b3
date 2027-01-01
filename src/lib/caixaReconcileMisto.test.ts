import { describe, expect, it } from "vitest";
import { reconcileMistoSales } from "./caixaReconcileMisto";

const NOW = new Date("2027-01-10T12:00:00Z");
const tag = (d: number, p: number, c: number) => ` [MISTO:{"dinheiro":${d},"pix":${p},"cartao_credito":${c}}]`;

// banco de mentira: guarda os filtros de cada consulta e devolve o que o teste mandou
function fakeDb(o: { txs?: any[]; regs?: any[]; entries?: any[]; insertError?: any }) {
  const calls: { table: string; filters: [string, string, unknown][]; inserted?: any[] }[] = [];
  const db = {
    from(table: string) {
      const call: (typeof calls)[number] = { table, filters: [] };
      calls.push(call);
      const b: any = {
        select: () => b,
        limit: () => b,
        eq: (c: string, v: unknown) => { call.filters.push(["eq", c, v]); return b; },
        like: (c: string, v: unknown) => { call.filters.push(["like", c, v]); return b; },
        gte: (c: string, v: unknown) => { call.filters.push(["gte", c, v]); return b; },
        insert: (rows: any[]) => { call.inserted = rows; return Promise.resolve({ error: o.insertError ?? null }); },
        then: (res: any, rej: any) => {
          const data = table === "transactions" ? o.txs : table === "cash_registers" ? o.regs : o.entries;
          return Promise.resolve({ data: data ?? [], error: null }).then(res, rej);
        },
      };
      return b;
    },
  };
  return { db, calls };
}
const tx = (over: any = {}) => ({ id: "t1", description: `Venda X${tag(100, 50, 25)}`, created_by: "u", created_at: "2027-01-09T10:00:00Z", ...over });

describe("vendas de pagamento misto no Caixa", () => {
  it("lança uma linha por forma de pagamento, de uma vez só, no Caixa aberto da loja", async () => {
    const { db, calls } = fakeDb({ txs: [tx()], regs: [{ id: "r1" }] });
    const r = await reconcileMistoSales(db, { storeId: "s1", now: NOW });
    const ins = calls.find((c) => c.inserted)!.inserted!;
    expect(r).toEqual({ inserted: 3, failed: [] });
    expect(ins.map((x) => [x.payment_method, x.amount])).toEqual([["dinheiro", 100], ["pix", 50], ["cartao_credito", 25]]);
    expect(ins.every((x) => x.cash_register_id === "r1" && x.store_id === "s1" && x.confirmed === false)).toBe(true);
  });

  it("só olha a loja pedida e os últimos 7 dias", async () => {
    const { db, calls } = fakeDb({ txs: [], regs: [] });
    await reconcileMistoSales(db, { storeId: "s1", now: NOW });
    const f = calls[0].filters;
    expect(f).toContainEqual(["eq", "store_id", "s1"]);
    expect(f).toContainEqual(["gte", "created_at", new Date("2027-01-03T12:00:00Z").toISOString()]);
  });

  it("a conferência de 'já lançado' também é só da loja", async () => {
    const { db, calls } = fakeDb({ txs: [tx()], regs: [{ id: "r1" }], entries: [{ id: "e1" }] });
    const r = await reconcileMistoSales(db, { storeId: "s1", now: NOW });
    const dedupe = calls.find((c) => c.table === "cash_entries" && !c.inserted)!;
    expect(dedupe.filters).toContainEqual(["eq", "store_id", "s1"]);
    expect(r.inserted).toBe(0);
    expect(calls.some((c) => c.inserted)).toBe(false);
  });

  it("sem Caixa aberto não lança nada", async () => {
    const { db, calls } = fakeDb({ txs: [tx()], regs: [] });
    expect((await reconcileMistoSales(db, { storeId: "s1", now: NOW })).inserted).toBe(0);
    expect(calls.some((c) => c.inserted)).toBe(false);
  });

  it("ignora marca quebrada e formas com valor zero", async () => {
    const { db, calls } = fakeDb({ txs: [tx({ description: "Venda [MISTO:{quebrado}]" }), tx({ id: "t2", description: `Venda Y${tag(0, 80, 0)}` })], regs: [{ id: "r1" }] });
    const r = await reconcileMistoSales(db, { storeId: "s1", now: NOW });
    expect(r.inserted).toBe(1);
    expect(calls.find((c) => c.inserted)!.inserted![0]).toMatchObject({ payment_method: "pix", amount: 80 });
  });

  it("se o banco recusar, avisa quais vendas falharam em vez de engolir o erro", async () => {
    const { db } = fakeDb({ txs: [tx()], regs: [{ id: "r1" }], insertError: { message: "x" } });
    const r = await reconcileMistoSales(db, { storeId: "s1", now: NOW });
    expect(r.inserted).toBe(0);
    expect(r.failed).toEqual(["Venda X"]);
  });
});
