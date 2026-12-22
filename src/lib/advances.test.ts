import { describe, expect, it } from "vitest";
import { advanceBalance, groupByPerson, maxAdvanceDiscount, openBalanceNotice, splitAdvanceDiscount, type AdvanceRow, type DeductionRow } from "./advances";

const adv = (id: string, user: string, amount: number | string, o: Partial<AdvanceRow> = {}): AdvanceRow =>
  ({ id, store_id: "s", user_id: user, amount, advance_date: "2026-12-10", method: "dinheiro", note: null, receipt_url: null, from_cash: false, status: "open", created_at: "2026-12-10T10:00:00Z", ...o });
const ded = (advance_id: string, amount: number): DeductionRow => ({ id: advance_id + amount, advance_id, amount, note: null, created_at: "2026-12-20T10:00:00Z" });

describe("adiantamentos", () => {
  it("saldo = valor − descontos; cancelado não deve nada", () => {
    expect(advanceBalance(adv("a", "u", 100), [ded("a", 30), ded("a", 20.5), ded("b", 99)])).toBe(49.5);
    expect(advanceBalance(adv("a", "u", "100.00"), [])).toBe(100);
    expect(advanceBalance(adv("a", "u", 100, { status: "cancelled" }), [])).toBe(0);
    expect(advanceBalance(adv("a", "u", 50), [ded("a", 80)])).toBe(0);
  });
  it("agrupa por pessoa, soma o aberto e ordena quem deve mais primeiro", () => {
    const g = groupByPerson(
      [adv("1", "ana", 50), adv("2", "ana", 100, { advance_date: "2026-12-15" }), adv("3", "bia", 200), adv("4", "bia", 70, { status: "cancelled" })],
      [ded("3", 200), ded("2", 25)],
    );
    expect(g.map((p) => [p.user_id, p.open, p.given, p.count])).toEqual([["ana", 125, 150, 2], ["bia", 0, 200, 1]]);
    expect(g[0].advances.map((a) => a.id)).toEqual(["2", "1"]);
  });
  it("aviso só quando há saldo", () => {
    expect(openBalanceNotice("Gabriely", 0)).toBeNull();
    expect(openBalanceNotice("Gabriely", 150)).toContain("Gabriely");
    expect(openBalanceNotice("Gabriely", 150)).toContain("150,00");
  });
});

describe("desconto do vale no pagamento", () => {
  it("não passa do saldo nem zera a liquidação", () => {
    expect(maxAdvanceDiscount(110, [200])).toBe(110);
    expect(maxAdvanceDiscount(500, [200])).toBe(199.99);
    expect(maxAdvanceDiscount(500, [200, 50])).toBe(249.98);
    expect(maxAdvanceDiscount(0, [200])).toBe(0);
  });
  it("reparte entre as liquidações na ordem", () => {
    expect(splitAdvanceDiscount(80, [200, 50])).toEqual([80, 0]);
    expect(splitAdvanceDiscount(220, [200, 50])).toEqual([199.99, 20.01]);
    expect(splitAdvanceDiscount(0, [200])).toEqual([0]);
  });
});
