import { describe, it, expect } from "vitest";
import { commissionPercentForCount, nextTier, tierSummary, saleCommissionValue, commissionOwner } from "./commissionTiers";

describe("faixas mensais de comissão", () => {
  it("limites das faixas", () => {
    expect(commissionPercentForCount(0)).toBe(0);
    expect(commissionPercentForCount(4)).toBe(0);
    expect(commissionPercentForCount(5)).toBe(10);
    expect(commissionPercentForCount(74)).toBe(10);
    expect(commissionPercentForCount(75)).toBe(12);
    expect(commissionPercentForCount(84)).toBe(12);
    expect(commissionPercentForCount(85)).toBe(14);
    expect(commissionPercentForCount(200)).toBe(14);
  });

  it("entradas estranhas viram 0 celulares", () => {
    expect(commissionPercentForCount(-3)).toBe(0);
    expect(commissionPercentForCount(NaN)).toBe(0);
    expect(commissionPercentForCount(5.9)).toBe(10);
  });

  it("próxima faixa e quanto falta", () => {
    expect(nextTier(0)).toEqual({ at: 5, percent: 10, missing: 5 });
    expect(nextTier(4)).toEqual({ at: 5, percent: 10, missing: 1 });
    expect(nextTier(5)).toEqual({ at: 75, percent: 12, missing: 70 });
    expect(nextTier(84)).toEqual({ at: 85, percent: 14, missing: 1 });
    expect(nextTier(85)).toBeNull();
  });

  it("texto da tela", () => {
    expect(tierSummary(4)).toBe("Faixa automática: 0% (4 celulares no mês) — faltam 1 para 10%");
    expect(tierSummary(1)).toContain("1 celular no mês");
    expect(tierSummary(90)).toContain("faixa máxima");
  });

  it("dono da comissão: vendedor da venda, senão quem lançou", () => {
    expect(commissionOwner({ seller_id: "gaby", created_by: "admin" })).toBe("gaby");
    expect(commissionOwner({ seller_id: null, created_by: "admin" })).toBe("admin");
    expect(commissionOwner({ created_by: "admin" })).toBe("admin");
    expect(commissionOwner({ seller_id: "", created_by: "admin" })).toBe("admin");
    expect(commissionOwner({})).toBe("");
  });

  it("valor da comissão: lucro x %, nunca negativo", () => {
    expect(saleCommissionValue(3000, 2000, 10)).toBe(100);
    expect(saleCommissionValue(3000, 2000, 14)).toBe(140);
    expect(saleCommissionValue(3000, 2000, 0)).toBe(0);
    expect(saleCommissionValue(1500, 2000, 12)).toBe(0);
    expect(saleCommissionValue(2999.99, 2000, 12)).toBe(120);
  });
});

import { phoneTierProjection } from "./commissionTiers";
describe("faixa projetada da venda de celular", () => {
  it("4 no mês: esta venda é a 5ª e sobe para 10%", () => {
    expect(phoneTierProjection({ phone_count: 4, percent: 0, commission_on_sales: true })).toEqual({
      count: 4, percentNow: 0, percentAfter: 10, crossing: true, next: { at: 75, percent: 12, missing: 70 },
    });
  });
  it("2 no mês: continua 0% e faltam 2 depois desta", () => {
    const p = phoneTierProjection({ phone_count: 2, percent: 0, commission_on_sales: true })!;
    expect(p.crossing).toBe(false);
    expect(p.percentAfter).toBe(0);
    expect(p.next?.missing).toBe(2);
  });
  it("faixa máxima não tem próxima", () => {
    expect(phoneTierProjection({ phone_count: 90, percent: 14, commission_on_sales: true })?.next).toBeNull();
  });
  it("sem comissão de vendas no cadastro ou sem dado: nada para mostrar", () => {
    expect(phoneTierProjection({ phone_count: 9, percent: 0, commission_on_sales: false })).toBeNull();
    expect(phoneTierProjection(null)).toBeNull();
  });
});
