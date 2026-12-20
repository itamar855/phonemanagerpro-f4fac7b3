import { describe, expect, it } from "vitest";
import { canSetSaleCost, isCostMissing } from "./saleCost";
import { OWNER_USER_IDS } from "./ownerAccess";

describe("custo obrigatório na venda de celular", () => {
  it("sem custo: 0, vazio, nulo, texto inválido ou negativo", () => {
    for (const c of [0, "0.00", "0", null, undefined, "", "abc", -5]) expect(isCostMissing({ cost_price: c as never, product_type: "celular" })).toBe(true);
  });
  it("com custo passa, inclusive em texto como vem do banco", () => {
    expect(isCostMissing({ cost_price: 5000, product_type: "celular" })).toBe(false);
    expect(isCostMissing({ cost_price: "1300.00" })).toBe(false);
    expect(isCostMissing({ cost_price: 0.01 })).toBe(false);
  });
  it("peça, acessório e outro não entram na regra; produto sem tipo conta como celular", () => {
    expect(isCostMissing({ cost_price: 0, product_type: "peca" })).toBe(false);
    expect(isCostMissing({ cost_price: 0, product_type: "acessorio" })).toBe(false);
    expect(isCostMissing({ cost_price: 0 })).toBe(true);
    expect(isCostMissing(null)).toBe(false);
  });
  it("só admin ou dono informam o custo", () => {
    expect(canSetSaleCost("admin", "x")).toBe(true);
    expect(canSetSaleCost("vendedor", OWNER_USER_IDS[0])).toBe(true);
    for (const r of ["vendedor", "gerente", "tecnico", null, undefined]) expect(canSetSaleCost(r as never, "x")).toBe(false);
  });
});
