import { describe, expect, it } from "vitest";
import { belowFloor, commissionOn, commissionRange, listPrice, netReceived, purchaseSavingBase, saleSaving } from "./savingCommission";

describe("comissão sobre a economia", () => {
  it("percentual e fixo", () => {
    expect(commissionOn({ mode: "percent", value: 10 }, 500)).toBe(50);
    expect(commissionOn({ mode: "fixed", value: 30 }, 500)).toBe(30);
    expect(commissionOn({ mode: "percent", value: 10 }, 0)).toBe(0);
    expect(commissionOn(null, 500)).toBe(0);
  });
  it("economia na compra: teto 2000, pago 1500 → 500; pagar acima do teto → 0", () => {
    expect(purchaseSavingBase(2000, 1500)).toBe(500);
    expect(purchaseSavingBase(1000, 1200)).toBe(0);
  });
  it("faixa durante a avaliação: 0 no teto, máximo no piso", () => {
    expect(commissionRange({ mode: "percent", value: 50 }, 1800, 2000)).toEqual({ min: 0, max: 100 });
    expect(commissionRange(null, 1800, 2000)).toEqual({ min: 0, max: 0 });
    expect(commissionRange({ mode: "percent", value: 50 }, 0, 0)).toEqual({ min: 0, max: 0 });
    expect(commissionRange({ mode: "fixed", value: 40 }, 1800, 2000)).toEqual({ min: 0, max: 40 });
  });
});

describe("tabela com juros e economia na venda", () => {
  it("tabela = sem juros + taxa de 12x, arredondada para cima de 10 em 10", () => {
    expect(listPrice(3000, 14.35)).toBe(3510);
    expect(listPrice(3000, null)).toBe(3000);
    expect(listPrice(0, 14.35)).toBe(0);
  });
  it("à vista: sem juros 3.000, fechou 3.200 → salvou 200; no limite → 0", () => {
    expect(saleSaving(3000, 3200)).toBe(200);
    expect(saleSaving(3000, 3000)).toBe(0);
    expect(saleSaving(3000, 2800)).toBe(0);
  });
  it("no cartão a taxa da parcela é descontada do que a loja recebe", () => {
    expect(netReceived(3510, 3510, 14.35)).toBeCloseTo(3006.3, 1);
    expect(saleSaving(3000, 3510, 3510, 14.35)).toBeCloseTo(6.3, 1);
    expect(saleSaving(3000, 3200, 3200, 8.57)).toBeCloseTo(0, 0); // 6x: 3.200 menos 8,57% fica abaixo de 3.000
    expect(saleSaving(3000, 3510, 1000, 14.35)).toBeCloseTo(510 - 143.5, 1); // parte no cartão e resto à vista
  });
  it("sem valor do estoque não há economia; abaixo do limite é detectado", () => {
    expect(saleSaving(0, 3200)).toBe(0);
    expect(belowFloor(3000, 2900)).toBe(true);
    expect(belowFloor(3000, 3000)).toBe(false);
    expect(belowFloor(0, 100)).toBe(false);
  });
});
