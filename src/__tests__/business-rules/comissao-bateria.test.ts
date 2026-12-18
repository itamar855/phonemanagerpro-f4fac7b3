import { describe, expect, it } from "vitest";
import { aggregateAccessoryRanking } from "@/utils/rankingGamification";
import { commissionOwner, commissionPercentForCount, saleCommissionValue } from "@/lib/commissionTiers";

// Equipe fictícia: nenhum dado real.
const GABI = "u-gabi";
const ANA = "u-ana";
const LUCA = "u-luca";
const ADM = "u-adm";
const profiles = [
  { user_id: GABI, display_name: "Gabi Teste" }, { user_id: ANA, display_name: "Ana Teste" },
  { user_id: LUCA, display_name: "Luca Teste" }, { user_id: ADM, display_name: "Adm Teste" },
];
const roles = [
  { user_id: GABI, role: "vendedor" }, { user_id: ANA, role: "vendedor" },
  { user_id: LUCA, role: "vendedor" }, { user_id: ADM, role: "admin" },
];
const stores = [{ id: "loja-1", name: "Loja Um" }, { id: "loja-2", name: "Loja Dois" }];

// ── Espelho em TS da regra do banco (private.recalc_seller_month_commission) ─────────
interface FakeSale { id: string; seller_id?: string | null; created_by: string; price: number; cost: number; type?: string; month: string; settled?: boolean; pct?: number; value?: number }
function recalc(sales: FakeSale[], commissionOn: Record<string, boolean> = {}) {
  const owners = new Set(sales.map((s) => commissionOwner(s)));
  for (const owner of owners) {
    for (const month of new Set(sales.filter((s) => commissionOwner(s) === owner).map((s) => s.month))) {
      const mine = sales.filter((s) => commissionOwner(s) === owner && s.month === month);
      const phones = mine.filter((s) => !["peca", "acessorio", "outro"].includes(s.type ?? "celular"));
      const pct = commissionOn[owner] === false ? 0 : commissionPercentForCount(phones.length);
      for (const s of phones) {
        if (s.settled) continue; // venda já paga fica congelada
        s.pct = pct;
        s.value = saleCommissionValue(s.price, s.cost, pct);
      }
    }
  }
  return sales;
}
const phone = (id: string, by: string, price: number, cost: number, extra: Partial<FakeSale> = {}): FakeSale => ({ id, created_by: by, price, cost, month: "2026-12", ...extra });

describe("comissão de celular: bateria com equipe fictícia", () => {
  it("menos de 5 celulares no mês: 0%; no 5º, TODAS as vendas do mês passam a 10%", () => {
    const sales = [1, 2, 3, 4].map((i) => phone(`s${i}`, GABI, 3000, 2000));
    recalc(sales);
    expect(sales.every((s) => s.pct === 0 && s.value === 0)).toBe(true);
    sales.push(phone("s5", GABI, 3000, 2000));
    recalc(sales);
    expect(sales.map((s) => s.pct)).toEqual([10, 10, 10, 10, 10]);
    expect(sales.map((s) => s.value)).toEqual([100, 100, 100, 100, 100]);
  });

  it("vendedora é a dona da comissão mesmo quando a admin lança a venda", () => {
    const sales = [1, 2, 3, 4, 5].map((i) => phone(`g${i}`, ADM, 3000, 2000, { seller_id: GABI }));
    recalc(sales);
    expect(sales.every((s) => commissionOwner(s) === GABI && s.pct === 10)).toBe(true);
    // a admin não ganha faixa por vendas lançadas para os outros
    expect(sales.filter((s) => commissionOwner(s) === ADM)).toHaveLength(0);
  });

  it("sem vendedor na venda, a comissão vai para quem lançou", () => {
    const sales = [1, 2, 3, 4, 5].map((i) => phone(`a${i}`, ANA, 3000, 2000));
    recalc(sales);
    expect(commissionOwner(sales[0])).toBe(ANA);
    expect(sales[0].pct).toBe(10);
  });

  it("cada pessoa tem a sua faixa, sem misturar", () => {
    const sales = [
      ...[1, 2, 3, 4, 5].map((i) => phone(`g${i}`, GABI, 3000, 2000)),
      ...[1, 2].map((i) => phone(`a${i}`, ANA, 3000, 2000)),
    ];
    recalc(sales);
    expect(sales.filter((s) => commissionOwner(s) === GABI).every((s) => s.pct === 10)).toBe(true);
    expect(sales.filter((s) => commissionOwner(s) === ANA).every((s) => s.pct === 0)).toBe(true);
  });

  it("meses diferentes não somam", () => {
    const sales = [
      ...[1, 2, 3].map((i) => phone(`n${i}`, GABI, 3000, 2000, { month: "2026-11" })),
      ...[1, 2, 3].map((i) => phone(`d${i}`, GABI, 3000, 2000, { month: "2026-12" })),
    ];
    recalc(sales);
    expect(sales.every((s) => s.pct === 0)).toBe(true);
  });

  it("'sem comissão de vendas' no cadastro: sempre 0%", () => {
    const sales = [1, 2, 3, 4, 5, 6].map((i) => phone(`l${i}`, LUCA, 3000, 2000));
    recalc(sales, { [LUCA]: false });
    expect(sales.every((s) => s.pct === 0 && s.value === 0)).toBe(true);
  });

  it("acessório, peça e outro não contam para a faixa", () => {
    const sales = [
      ...[1, 2, 3, 4].map((i) => phone(`p${i}`, GABI, 3000, 2000)),
      phone("acc", GABI, 50, 20, { type: "acessorio" }),
      phone("peca", GABI, 80, 30, { type: "peca" }),
    ];
    recalc(sales);
    expect(sales[0].pct).toBe(0); // continuam 4 celulares
  });

  it("venda já liquidada (paga) fica congelada quando a faixa muda depois", () => {
    const sales = [1, 2, 3, 4].map((i) => phone(`f${i}`, GABI, 3000, 2000, { settled: i === 1, pct: 0, value: 0 }));
    sales.push(phone("f5", GABI, 3000, 2000));
    recalc(sales);
    expect(sales[0].pct).toBe(0);
    expect(sales[1].pct).toBe(10);
    expect(sales[4].value).toBe(100);
  });

  it("faixas altas e valores com centavos", () => {
    const base = (n: number) => Array.from({ length: n }, (_, i) => phone(`x${i}`, GABI, 2999.99, 2000));
    expect(recalc(base(74))[0].pct).toBe(10);
    expect(recalc(base(75))[0].pct).toBe(12);
    expect(recalc(base(85))[0].pct).toBe(14);
    expect(recalc(base(85))[0].value).toBe(140); // 999,99 x 14% = 139,9986
  });

  it("prejuízo nunca gera comissão negativa", () => {
    const sales = [1, 2, 3, 4, 5].map((i) => phone(`m${i}`, GABI, 1500, 2000));
    recalc(sales);
    expect(sales.every((s) => s.value === 0)).toBe(true);
  });

  it("ALERTA: aparelho com custo R$ 0,00 infla a comissão (lucro = preço inteiro)", () => {
    const sales = [1, 2, 3, 4].map((i) => phone(`c${i}`, GABI, 3000, 2000));
    sales.push(phone("zero", GABI, 3000, 0));
    recalc(sales);
    expect(sales[4].value).toBe(300); // deveria ser ~100: por isso o aviso de custo zero
  });
});

describe("acessórios: o ranking conta o vendedor escolhido, não quem lançou", () => {
  const tx = (id: string, by: string, amount: number, meta: Record<string, unknown> = {}, store = "loja-1") => ({
    id, type: "income", category: "acessorio", amount, created_by: by, store_id: store, created_at: "2026-12-10T12:00:00Z",
    metadata: { cart: [{ id: "a1", qty: 1, price: amount }], ...meta },
  });
  const run = (transactions: unknown[], filterStoreId = "all") =>
    aggregateAccessoryRanking({ transactions, sales: [], profiles, stores, userRoles: roles, filterStoreId });

  it("admin lança, Gabi é a vendedora: o valor é da Gabi", () => {
    const { ranking } = run([tx("t1", ADM, 100, { seller_id: GABI })]);
    expect(ranking.map((r) => r.uid)).toEqual([GABI]);
    expect(ranking[0].totalFaturado).toBe(100);
  });

  it("venda antiga, sem vendedor no metadata: cai em quem lançou", () => {
    const { ranking } = run([tx("t2", ANA, 40)]);
    expect(ranking[0].uid).toBe(ANA);
  });

  it("várias vendas de pessoas diferentes somam certo, sem misturar", () => {
    const { ranking } = run([
      tx("a", ADM, 100, { seller_id: GABI }), tx("b", GABI, 50, { seller_id: GABI }),
      tx("c", ADM, 30, { seller_id: ANA }), tx("d", ANA, 20),
    ]);
    const by = Object.fromEntries(ranking.map((r) => [r.uid, r.totalFaturado]));
    expect(by).toEqual({ [GABI]: 150, [ANA]: 50 });
    expect(by[ADM]).toBeUndefined();
  });

  it("filtro de loja só conta a loja escolhida", () => {
    const { ranking } = run([tx("e", ADM, 100, { seller_id: GABI }, "loja-1"), tx("f", ADM, 70, { seller_id: GABI }, "loja-2")], "loja-2");
    expect(ranking[0].totalFaturado).toBe(70);
  });

  it("não conta despesa nem outra categoria", () => {
    const { ranking } = run([{ ...tx("g", GABI, 100, { seller_id: GABI }), type: "expense_pj" }, { ...tx("h", GABI, 100, { seller_id: GABI }), category: "servico" }]);
    expect(ranking).toHaveLength(0);
  });
});
