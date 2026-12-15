import { describe, expect, it } from "vitest";
import { chargeToReceive, clientText, feeRows, netOf } from "../lib/fees";

const rates = { 1: 4.5, 3: 8.2, 12: 14.35 };

describe("calculadora de taxas", () => {
  it("cobrar: o valor cobrado, depois da taxa, deixa pelo menos o que a loja quer receber (no máximo 1 centavo a mais)", () => {
    for (const want of [100, 999.99, 3000, 4577.5]) {
      for (const f of [0, 4.5, 8.2, 14.35, 20]) {
        const charged = chargeToReceive(want, f);
        const { net } = netOf(charged, f);
        expect(net).toBeGreaterThanOrEqual(want - 0.01);
        expect(net).toBeLessThanOrEqual(want + 0.02);
      }
    }
  });

  it("cobrar: exemplo de 3.000 líquidos com taxa de 14,35% pede cerca de 3.502,62", () => {
    expect(chargeToReceive(3000, 14.35)).toBeCloseTo(3502.63, 1);
  });

  it("sem taxa ou valor inválido não quebra", () => {
    expect(chargeToReceive(500, 0)).toBe(500);
    expect(chargeToReceive(0, 10)).toBe(0);
    expect(chargeToReceive(-5, 10)).toBe(0);
    expect(chargeToReceive(500, 100)).toBe(0);
    expect(feeRows(0, "cobrar", rates)).toEqual([]);
    expect(feeRows(NaN, "receber", rates)).toEqual([]);
  });

  it("linhas: à vista primeiro, depois só as parcelas com taxa cadastrada, em ordem", () => {
    const rows = feeRows(1000, "cobrar", { 12: 14.35, 1: 4.5, 3: 8.2 });
    expect(rows.map((r) => r.n)).toEqual(["vista", 1, 3, 12]);
    expect(rows[0]).toMatchObject({ charged: 1000, net: 1000, feeValue: 0 });
  });

  it("ignora parcelas fora de 1 a 21 e taxas inválidas", () => {
    const rows = feeRows(1000, "cobrar", { 0: 1, 22: 5, 2: NaN, 6: 9 } as Record<number, number>);
    expect(rows.map((r) => r.n)).toEqual(["vista", 6]);
  });

  it("sobra: o valor cobrado fica como está e a loja recebe o valor menos a taxa", () => {
    const r = feeRows(3510, "receber", rates).find((x) => x.n === 12)!;
    expect(r.charged).toBe(3510);
    expect(r.feeValue).toBeCloseTo(503.69, 2);
    expect(r.net).toBeCloseTo(3006.31, 2);
    expect(r.installment).toBeCloseTo(292.5, 2);
  });

  it("a parcela multiplicada pelo número de parcelas nunca fica abaixo do total", () => {
    for (const r of feeRows(2999.9, "cobrar", rates)) {
      if (r.n !== "vista") expect(r.installment * r.n).toBeGreaterThanOrEqual(r.charged - 1e-9);
    }
  });

  it("texto do cliente mostra só o que ele paga, nunca taxa nem o que a loja recebe", () => {
    const t = clientText(feeRows(1000, "cobrar", rates));
    expect(t).toContain("À vista (Pix ou dinheiro): R$");
    expect(t).toContain("Cartão em 1x");
    expect(t).toContain("12x de R$");
    expect(t).not.toMatch(/taxa|recebe|%/i);
    expect(t.split(String.fromCharCode(10))).toHaveLength(4); // à vista, 1x, 3x e 12x (6x e 10x não têm taxa cadastrada)
  });
});
