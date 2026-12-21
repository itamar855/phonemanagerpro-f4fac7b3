import { describe, expect, it } from "vitest";
import { buildAccessoryLines, buildPhoneLines, splitTierRows, tierCard, type SaleRow } from "../lib/comissaoDetalhe";

const GABI = "u-gabi", ANA = "u-ana", ADM = "u-adm";
const sale = (id: string, day: string, o: Partial<SaleRow> = {}): SaleRow =>
  ({ id, created_at: `2026-12-${day}T12:00:00Z`, sale_price: 3000, commission_percent: 10, commission_value: 100, seller_id: GABI, created_by: GABI, product_id: `p-${id}`, ...o });
const prods = new Map([["p-a", { name: "iPhone 13", cost_price: 2000 }], ["p-b", { name: "  ", cost_price: "1500.50" }]]);

describe("detalhe de comissão por pessoa", () => {
  it("lista cada celular com preço, custo, % e comissão, mais novo primeiro", () => {
    const l = buildPhoneLines(GABI, [sale("a", "03"), sale("b", "09", { commission_value: "80.5" })], prods);
    expect(l.map((x) => x.id)).toEqual(["b", "a"]);
    expect(l[1]).toMatchObject({ label: "iPhone 13", price: 3000, cost: 2000, percent: 10, commission: 100 });
    expect(l[0]).toMatchObject({ label: "Celular", cost: 1500.5, commission: 80.5 });
  });
  it("traz o lucro (preço − custo) e para quem foi a venda", () => {
    const l = buildPhoneLines(GABI, [sale("a", "03", { customer_name: "  Maria Souza " }), sale("b", "04", { product_id: null })], prods);
    expect(l.find((x) => x.id === "a")).toMatchObject({ customer: "Maria Souza", profit: 1000 });
    expect(l.find((x) => x.id === "b")).toMatchObject({ customer: null, profit: null });
  });
  it("ignora venda de outra pessoa e respeita admin lançando para a vendedora", () => {
    const s = [sale("a", "03"), sale("x", "04", { seller_id: ANA, created_by: ANA }), sale("c", "05", { seller_id: GABI, created_by: ADM })];
    expect(buildPhoneLines(GABI, s, prods).map((x) => x.id).sort()).toEqual(["a", "c"]);
    expect(buildPhoneLines(ADM, s, prods)).toEqual([]);
  });
  it("sem vendedor cai em quem lançou; sem produto o custo é desconhecido", () => {
    const l = buildPhoneLines(ANA, [sale("z", "02", { seller_id: null, created_by: ANA, product_id: null })], prods);
    expect(l[0]).toMatchObject({ cost: null, label: "Celular" });
  });
  it("comissão 0% (faixa abaixo de 5) aparece zerada", () => {
    expect(buildPhoneLines(GABI, [sale("a", "03", { commission_percent: 0, commission_value: 0 })], prods)[0]).toMatchObject({ percent: 0, commission: 0 });
  });
  it("acessórios: só da pessoa, sem cancelada, texto limpo", () => {
    const tx = [
      { id: "1", created_at: "2026-12-02T10:00:00Z", type: "income", category: "acessorio", amount: "120.40", description: "PDV: 2x Capa [MISTO:{\"pix\":50}]", metadata: { seller_id: GABI } },
      { id: "2", created_at: "2026-12-03T10:00:00Z", type: "income", category: "acessorio", amount: 50, status: "cancelled", created_by: GABI },
      { id: "3", created_at: "2026-12-04T10:00:00Z", type: "income", category: "acessorio", amount: 70, created_by: ANA },
      { id: "4", created_at: "2026-12-05T10:00:00Z", type: "income", category: "acessorio", amount: 30, created_by: GABI, description: null },
      { id: "5", created_at: "2026-12-06T10:00:00Z", type: "expense", category: "acessorio", amount: 99, created_by: GABI },
    ];
    const l = buildAccessoryLines(GABI, tx);
    expect(l.map((x) => x.id)).toEqual(["4", "1"]);
    expect(l[1]).toMatchObject({ label: "2x Capa", amount: 120.4 });
    expect(l[0].label).toBe("Venda de acessórios");
  });
});

describe("faixas minimizadas", () => {
  const r = (source: string, name: string) => ({ t: { source, name } });
  it("agrupa as 3 faixas e deixa as outras metas", () => {
    const rows = [r("phones_qty", "Celulares vendidos no mês: faixa 10% (5 aparelhos)"), r("phones_qty", "Celulares vendidos no mês: faixa 12% (75 aparelhos)"), r("phones_qty", "Celulares vendidos no mês: faixa 14% (85 aparelhos)"), r("acc_premium_revenue", "Acessórios premium")];
    const s = splitTierRows(rows);
    expect(s.tiers).toHaveLength(3);
    expect(s.others).toHaveLength(1);
  });
  it("meta de celulares sem 'faixa' no nome ou faixa única não agrupa", () => {
    expect(splitTierRows([r("phones_qty", "Aparelhos vendidos")]).tiers).toHaveLength(0);
    expect(splitTierRows([r("phones_qty", "faixa 10%")]).others).toHaveLength(1);
  });
  it("cartão da faixa: atual, quanto falta e progresso", () => {
    expect(tierCard(0)).toMatchObject({ percent: 0, next: { percent: 10, missing: 5 }, pct: 0 });
    expect(tierCard(4)).toMatchObject({ percent: 0, next: { missing: 1 } });
    expect(tierCard(5)).toMatchObject({ percent: 10, next: { percent: 12, missing: 70 } });
    expect(tierCard(85)).toMatchObject({ percent: 14, next: null, pct: 100 });
    expect(tierCard(-3).count).toBe(0);
  });
});
