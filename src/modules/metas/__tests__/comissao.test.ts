import { describe, expect, it } from "vitest";
import { describeRule, EVENTS, eventLabel, parseFee, ruleError, toCsv, totalsByPerson, type CommissionLine } from "../lib/comissao";

const line = (o: Partial<CommissionLine>): CommissionLine => ({
  user_id: "u1", person_name: "Ana", event: "service_closed", event_date: "2026-12-05", ref: "Samsung A12", base: 200, mode: "percent", rule_value: 10, commission: 20, simulated: true, ...o,
});

describe("comissões do EAP", () => {
  it("valida a regra", () => {
    expect(ruleError("percent", 10)).toBeNull();
    expect(ruleError("percent", 101)).toMatch(/100/);
    expect(ruleError("fixed", 150)).toBeNull();
    expect(ruleError("fixed", -1)).not.toBeNull();
    expect(ruleError("fixed", NaN)).not.toBeNull();
  });
  it("descreve a regra", () => {
    expect(describeRule({ mode: "percent", value: 10 }, "valor da OS")).toBe("10% do valor da OS");
    expect(describeRule({ mode: "fixed", value: 50 }, "x")).toContain("50,00");
  });
  it("soma por pessoa, do maior para o menor", () => {
    const t = totalsByPerson([line({}), line({ commission: 10.5, base: 105 }), line({ user_id: "u2", person_name: "Rafael", commission: 50, base: 1000 })]);
    expect(t.map((x) => x.name)).toEqual(["Rafael", "Ana"]);
    expect(t[1]).toMatchObject({ count: 2, total: 30.5, base: 305 });
  });
  it("CSV tem cabeçalho, vírgula decimal e marca a simulação", () => {
    const csv = toCsv([line({}), line({ simulated: false, ref: 'iPhone "X"' })]);
    const rows = csv.replace("\uFEFF", "").split("\n");
    expect(rows[0]).toContain("Comissão (R$)");
    expect(rows[1]).toContain("20,00");
    expect(rows[1]).toContain("simulação");
    expect(rows[2]).toContain('"iPhone ""X"""');
    expect(rows[2]).toContain("a pagar");
  });
  it("economia na compra é um evento da vendedora, com base no valor economizado", () => {
    const ev = EVENTS.find((e) => e.key === "trade_in_saving");
    expect(ev?.roles).toContain("vendedor");
    expect(describeRule({ mode: "percent", value: 10 }, ev!.baseLabel)).toBe("10% do valor economizado");
    expect(eventLabel("trade_in_saving")).toBe("Economia na compra do aparelho");
    expect(toCsv([line({ event: "trade_in_saving", base: 500, commission: 50 })])).toContain("Economia na compra do aparelho");
  });
  it("evento do desconto à vista e leitura da taxa digitada", () => {
    expect(eventLabel("cash_discount_saving")).toBe("Desconto à vista (juros mantido)");
    expect(parseFee("14,29")).toBe(14.29);
    expect(parseFee("")).toBeNull();
    expect(parseFee("60")).toBe("invalid");
    expect(parseFee("abc")).toBe("invalid");
  });
});
