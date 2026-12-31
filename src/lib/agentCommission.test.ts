import { describe, it, expect } from "vitest";
import { buildPanel, hasActivity, totalsOf, netAfterAdvance, monthRange, currentMonthBrasilia, type OverviewRow } from "./agentCommission";

const row = (o: Partial<OverviewRow>): OverviewRow => ({
  user_id: "u", name: "Ana", sales_pending: 0, sales_pending_count: 0, os_pending: 0, os_pending_count: 0,
  os_blocked: 0, os_blocked_count: 0, paid_total: 0, advance_discounted: 0, advance_balance: 0, ...o,
});

describe("buildPanel", () => {
  it("soma vendas + OS liberadas + metas; OS bloqueada NÃO entra no a pagar", () => {
    const [p] = buildPanel([row({ sales_pending: 100.1, os_pending: 50.2, os_blocked: 30 })], new Map([["u", { total: 10.05, count: 2 }]]));
    expect(p.toPay).toBe(160.35);
    expect(p.blocked).toBe(30);
  });
  it("aceita números como texto (o banco devolve numeric)", () => {
    const [p] = buildPanel([row({ sales_pending: "651.30" as unknown as number })], new Map());
    expect(p.toPay).toBe(651.3);
  });
  it("pessoa só com metas (sem vendas/OS) também aparece", () => {
    const out = buildPanel([], new Map([["x", { total: 20, count: 1 }]]));
    expect(out).toHaveLength(1);
    expect(out[0].toPay).toBe(20);
  });
  it("ordena por quem tem mais a pagar", () => {
    const out = buildPanel([row({ user_id: "a", name: "A", sales_pending: 10 }), row({ user_id: "b", name: "B", sales_pending: 99 })], new Map());
    expect(out.map((p) => p.userId)).toEqual(["b", "a"]);
  });
  it("valor inválido vira 0", () => {
    const [p] = buildPanel([row({ sales_pending: NaN })], new Map());
    expect(p.toPay).toBe(0);
  });
});

describe("hasActivity / totalsOf", () => {
  it("esconde quem não tem nada", () => {
    const [p] = buildPanel([row({})], new Map());
    expect(hasActivity(p)).toBe(false);
  });
  it("vale em aberto já conta como atividade", () => {
    const [p] = buildPanel([row({ advance_balance: 500 })], new Map());
    expect(hasActivity(p)).toBe(true);
  });
  it("totais", () => {
    const list = buildPanel([row({ user_id: "a", sales_pending: 10, paid_total: 5, advance_balance: 7 }), row({ user_id: "b", os_pending: 1.5, os_blocked: 3 })], new Map());
    expect(totalsOf(list)).toEqual({ toPay: 11.5, blocked: 3, paid: 5, advance: 7 });
  });
});

describe("netAfterAdvance", () => {
  it("desconta o vale inteiro quando cabe", () => {
    const [p] = buildPanel([row({ sales_pending: 651.3, advance_balance: 500 })], new Map());
    expect(netAfterAdvance(p)).toEqual({ discount: 500, net: 151.3 });
  });
  it("nunca desconta mais do que há a pagar", () => {
    const [p] = buildPanel([row({ sales_pending: 100, advance_balance: 500 })], new Map());
    expect(netAfterAdvance(p)).toEqual({ discount: 100, net: 0 });
  });
  it("sem vale, líquido = a pagar", () => {
    const [p] = buildPanel([row({ sales_pending: 80 })], new Map());
    expect(netAfterAdvance(p)).toEqual({ discount: 0, net: 80 });
  });
});

describe("meses", () => {
  it("intervalo do mês, inclusive fevereiro de ano bissexto", () => {
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
  it("mês atual usa o fuso de Brasília (1h da manhã UTC de 1º ainda é o mês anterior)", () => {
    expect(currentMonthBrasilia(new Date("2027-01-01T01:00:00Z"))).toBe("2026-12");
    expect(currentMonthBrasilia(new Date("2027-01-01T04:00:00Z"))).toBe("2027-01");
  });
});
