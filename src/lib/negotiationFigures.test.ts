import { describe, expect, it } from "vitest";
import { negotiationFigures, tradeInGain } from "./negotiationFigures";

describe("ganho na troca", () => {
  it("teto da avaliação menos o combinado (situação 2: teto 500, pegou por 300 → 200)", () => {
    expect(tradeInGain([{ value: "300", offer_max: 500 }])).toBe(200);
  });
  it("situação 1: teto 1000, pegou por 600 → 400", () => {
    expect(tradeInGain([{ value: "600", offer_max: 1000 }])).toBe(400);
  });
  it("pagou acima do teto não vira ganho negativo; sem avaliação não conta", () => {
    expect(tradeInGain([{ value: "700", offer_max: 500 }])).toBe(0);
    expect(tradeInGain([{ value: "300" }])).toBe(0);
  });
  it("soma vários aparelhos", () => {
    expect(tradeInGain([{ value: "300", offer_max: 500 }, { value: "600", offer_max: 1000 }])).toBe(600);
  });
});

describe("números da negociação", () => {
  it("comissão da venda sobre o lucro depois do desconto e o que o desconto custa", () => {
    const f = negotiationFigures({ profit: 700, discount: 400, commissionPercent: 10, tradeGain: 0, tradeRule: null });
    expect(f.saleCommission).toBe(70);
    expect(f.lostByDiscount).toBe(40);
    expect(f.total).toBe(70);
  });
  it("soma a comissão da negociação (35% do ganho)", () => {
    const f = negotiationFigures({ profit: 700, discount: 0, commissionPercent: 10, tradeGain: 200, tradeRule: { mode: "percent", value: 35 } });
    expect(f.tradeCommission).toBe(70);
    expect(f.total).toBe(140);
  });
  it("lucro negativo não gera comissão; sem desconto não perde nada", () => {
    const f = negotiationFigures({ profit: -50, discount: 0, commissionPercent: 10, tradeGain: 0, tradeRule: null });
    expect(f.saleCommission).toBe(0);
    expect(f.lostByDiscount).toBe(0);
  });
  it("desconto que zera o lucro: perde só o que a comissão teria sido", () => {
    const f = negotiationFigures({ profit: -100, discount: 300, commissionPercent: 10, tradeGain: 0, tradeRule: null });
    expect(f.saleCommission).toBe(0);
    expect(f.lostByDiscount).toBe(20);
  });
});
