import { describe, expect, it } from "vitest";
import { accessoryOwner, accessoryPercentForTotal, computeAccessoryCommissions, nextAccessoryTier, type AccessoryTx } from "./accessoryCommission";

// Equipe fictícia
const GABI = "u-gabi", ANA = "u-ana", ADM = "u-adm";
const sale = (by: string, amount: number, seller?: string, extra: Partial<AccessoryTx> = {}): AccessoryTx =>
  ({ type: "income", category: "acessorio", amount, created_by: by, metadata: seller ? { seller_id: seller } : {}, ...extra });

describe("faixa de comissão de acessórios", () => {
  it("limites das faixas (a partir de)", () => {
    expect(accessoryPercentForTotal(0)).toBe(0);
    expect(accessoryPercentForTotal(4999.99)).toBe(0);
    expect(accessoryPercentForTotal(5000)).toBe(2);
    expect(accessoryPercentForTotal(9999.99)).toBe(2);
    expect(accessoryPercentForTotal(10000)).toBe(3);
    expect(accessoryPercentForTotal(19999.99)).toBe(3);
    expect(accessoryPercentForTotal(20000)).toBe(4);
    expect(accessoryPercentForTotal(80000)).toBe(4);
  });
  it("entradas estranhas viram 0%", () => {
    expect(accessoryPercentForTotal(-10)).toBe(0);
    expect(accessoryPercentForTotal(NaN)).toBe(0);
  });
  it("quanto falta para a próxima faixa", () => {
    expect(nextAccessoryTier(0)).toEqual({ at: 5000, percent: 2, missing: 5000 });
    expect(nextAccessoryTier(4200.5)).toEqual({ at: 5000, percent: 2, missing: 799.5 });
    expect(nextAccessoryTier(5000)).toEqual({ at: 10000, percent: 3, missing: 5000 });
    expect(nextAccessoryTier(20000)).toBeNull();
  });
  it("exemplos do dono: R$ 5 mil = R$ 100, R$ 10 mil = R$ 300, R$ 20 mil = R$ 800", () => {
    const r = (v: number) => computeAccessoryCommissions([sale(GABI, v, GABI)])[0].commission;
    expect(r(5000)).toBe(100);
    expect(r(10000)).toBe(300);
    expect(r(20000)).toBe(800);
  });
  it("a faixa vale para TODAS as vendas do mês (soma e aplica o % no total)", () => {
    const txs = [sale(GABI, 2000, GABI), sale(GABI, 2000, GABI), sale(GABI, 1000.5, GABI)];
    const [g] = computeAccessoryCommissions(txs);
    expect(g.total).toBe(5000.5);
    expect(g.percent).toBe(2);
    expect(g.commission).toBe(100.01);
    expect(g.sales).toBe(3);
  });
  it("abaixo de R$ 5 mil não paga, e mostra quanto falta", () => {
    const [g] = computeAccessoryCommissions([sale(GABI, 3000, GABI)]);
    expect(g.commission).toBe(0);
    expect(g.next?.missing).toBe(2000);
  });
  it("admin lança para a Gabi: conta para a Gabi, não para a admin", () => {
    const rows = computeAccessoryCommissions([sale(ADM, 6000, GABI)]);
    expect(rows.map((r) => r.uid)).toEqual([GABI]);
    expect(rows[0].commission).toBe(120);
  });
  it("admin que vendeu lança o próprio nome: conta para ele", () => {
    expect(computeAccessoryCommissions([sale(ADM, 5000, ADM)])[0]).toMatchObject({ uid: ADM, commission: 100 });
  });
  it("venda antiga sem vendedor cai em quem lançou", () => {
    expect(accessoryOwner(sale(ANA, 10))).toBe(ANA);
    expect(computeAccessoryCommissions([sale(ANA, 5000)])[0].uid).toBe(ANA);
  });
  it("cada pessoa na sua faixa, ordenado por total", () => {
    const rows = computeAccessoryCommissions([sale(ADM, 12000, GABI), sale(ADM, 5000, ANA), sale(ANA, 900, ANA)]);
    expect(rows.map((r) => [r.uid, r.percent, r.commission])).toEqual([[GABI, 3, 360], [ANA, 2, 118]]);
  });
  it("ignora despesa, outra categoria, venda cancelada e sem dono", () => {
    const rows = computeAccessoryCommissions([
      sale(GABI, 9000, GABI, { type: "expense_pj" }),
      sale(GABI, 9000, GABI, { category: "servico" }),
      sale(GABI, 9000, GABI, { status: "cancelled" }),
      { type: "income", category: "acessorio", amount: 9000, created_by: null, metadata: null },
      sale(GABI, 100, GABI),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].total).toBe(100);
  });
  it("valor em texto (como vem do banco) é entendido", () => {
    expect(computeAccessoryCommissions([sale(GABI, "5000.00" as unknown as number, GABI)])[0].commission).toBe(100);
  });
  it("centavos não acumulam erro de ponto flutuante", () => {
    const txs = Array.from({ length: 10 }, () => sale(GABI, 0.1, GABI));
    expect(computeAccessoryCommissions(txs)[0].total).toBe(1);
  });
});

import { accessorySaleGain } from "./accessoryCommission";
describe("o que uma venda de acessório rende", () => {
  it("venda comum numa faixa: percentual sobre o valor", () => {
    const g = accessorySaleGain(6000, 100);
    expect(g).toMatchObject({ percentBefore: 2, percentAfter: 2, gain: 2, crossing: false });
  });
  it("venda que faz subir de faixa leva junto o salto nas vendas anteriores", () => {
    const g = accessorySaleGain(4800, 300); // 4.800 (0%) + 300 = 5.100 (2%)
    expect(g.crossing).toBe(true);
    expect(g.percentAfter).toBe(2);
    expect(g.gain).toBe(102);
  });
  it("abaixo da primeira faixa não rende nada e mostra quanto falta", () => {
    const g = accessorySaleGain(1000, 200);
    expect(g.gain).toBe(0);
    expect(g.next).toEqual({ at: 5000, percent: 2, missing: 3800 });
  });
  it("faixa máxima: sem próxima", () => {
    expect(accessorySaleGain(25000, 500)).toMatchObject({ gain: 20, next: null });
  });
  it("entradas inválidas viram zero", () => {
    expect(accessorySaleGain(NaN, -5)).toMatchObject({ monthTotalAfter: 0, gain: 0 });
  });
});
