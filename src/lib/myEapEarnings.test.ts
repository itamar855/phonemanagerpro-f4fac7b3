import { describe, it, expect } from "vitest";
import { summarizeEapEarnings, describeEapRule, monthDateRange, type EapEarningLine } from "./myEapEarnings";

const L = (over: Partial<EapEarningLine>): EapEarningLine => ({
  store_id: "s1", event: "service_closed", event_date: "2026-12-10", ref: "iPhone 11", base: 500, mode: "percent",
  rule_value: 2, commission: 10, paid: false, source_id: "x", ...over,
});
const money = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;

describe("Minha comissão: ganhos de EAP", () => {
  it("sem linhas: tudo zero", () => {
    expect(summarizeEapEarnings([])).toEqual({ pendingTotal: 0, paidTotal: 0, groups: [] });
    expect(summarizeEapEarnings(null).pendingTotal).toBe(0);
    expect(summarizeEapEarnings(undefined).groups).toEqual([]);
  });

  it("soma o que falta pagar e separa o que já foi pago", () => {
    const r = summarizeEapEarnings([L({ commission: 10 }), L({ commission: 25.5, source_id: "y" }), L({ commission: 40, paid: true, source_id: "z" })]);
    expect(r.pendingTotal).toBe(35.5);
    expect(r.paidTotal).toBe(40);
    expect(r.groups[0]).toMatchObject({ event: "service_closed", pending: 35.5, paid: 40 });
    expect(r.groups[0].items).toHaveLength(3);
  });

  it("agrupa por tipo, na ordem: OS, economia, desconto à vista, aparelho comprado", () => {
    const r = summarizeEapEarnings([
      L({ event: "device_bought", commission: 5 }), L({ event: "cash_discount_saving", commission: 112.76 }),
      L({ event: "trade_in_saving", commission: 30 }), L({ event: "service_closed", commission: 10 }),
    ]);
    expect(r.groups.map((g) => g.event)).toEqual(["service_closed", "trade_in_saving", "cash_discount_saving", "device_bought"]);
    expect(r.pendingTotal).toBe(157.76);
  });

  it("itens mais novos primeiro", () => {
    const r = summarizeEapEarnings([L({ event_date: "2026-12-02", source_id: "a" }), L({ event_date: "2026-12-20", source_id: "b" }), L({ event_date: "2026-12-11", source_id: "c" })]);
    expect(r.groups[0].items.map((i) => i.source_id)).toEqual(["b", "c", "a"]);
  });

  it("valores vindos como texto (numeric do banco) viram número; comissão zero ou negativa é ignorada", () => {
    const r = summarizeEapEarnings([L({ commission: "12.34" as unknown as number }), L({ commission: 0 }), L({ commission: -5 })]);
    expect(r.pendingTotal).toBe(12.34);
    expect(r.groups[0].items).toHaveLength(1);
  });

  it("evita erro de centavo ao somar (0,1 + 0,2)", () => {
    const r = summarizeEapEarnings([L({ commission: 0.1 }), L({ commission: 0.2 })]);
    expect(r.pendingTotal).toBe(0.3);
  });

  it("tipo desconhecido aparece no fim com o próprio nome", () => {
    const r = summarizeEapEarnings([L({ event: "novo_tipo", commission: 3 }), L({ commission: 4 })]);
    expect(r.groups.map((g) => g.event)).toEqual(["service_closed", "novo_tipo"]);
    expect(r.groups[1].label).toBe("novo_tipo");
  });

  it("descreve a regra aplicada", () => {
    expect(describeEapRule({ mode: "percent", rule_value: 2, base: 500 }, money)).toBe("2% de R$ 500,00");
    expect(describeEapRule({ mode: "percent", rule_value: 2.5, base: 100 }, money)).toBe("2,5% de R$ 100,00");
    expect(describeEapRule({ mode: "fixed", rule_value: 15, base: 0 }, money)).toBe("valor fixo de R$ 15,00");
  });

  it("início e fim do mês, inclusive fevereiro e dezembro", () => {
    expect(monthDateRange("2026-12-01T00:00:00-03:00")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthDateRange("2027-02-01T00:00:00-03:00")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(monthDateRange("2028-02-01T00:00:00-03:00")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthDateRange("2026-04-01T00:00:00-03:00")).toEqual({ from: "2026-04-01", to: "2026-04-30" });
  });
});
