import { describe, expect, it } from "vitest";
import { summarizeMyMonth, type MyPhoneSale } from "./myCommission";

const GABI = "u-gabi", ANA = "u-ana", ADM = "u-adm";
const sale = (id: string, day: string, price: number, pct: number, value: number, o: Partial<MyPhoneSale> = {}): MyPhoneSale =>
  ({ id, created_at: `2026-12-${day}T12:00:00Z`, sale_price: price, commission_percent: pct, commission_value: value, seller_id: GABI, created_by: GABI, product_name: "iPhone Teste", ...o });
const accRow = { uid: GABI, total: 6000, sales: 9, percent: 2, commission: 120, next: null };

describe("resumo do mês da vendedora (equipe fictícia)", () => {
  it("soma celulares e acessórios", () => {
    const s = summarizeMyMonth(GABI, [sale("a", "03", 3000, 10, 100), sale("b", "05", 2500, 10, 80.5)], accRow);
    expect(s.phoneCount).toBe(2);
    expect(s.phoneCommission).toBe(180.5);
    expect(s.accessoryCommission).toBe(120);
    expect(s.total).toBe(300.5);
  });
  it("não conta venda de outra vendedora", () => {
    const s = summarizeMyMonth(GABI, [sale("a", "03", 3000, 10, 100), sale("x", "04", 3000, 10, 999, { seller_id: ANA, created_by: ANA })], null);
    expect(s.phoneCount).toBe(1);
    expect(s.phoneCommission).toBe(100);
  });
  it("admin lançou para a Gabi: é da Gabi, não da admin", () => {
    const v = sale("a", "03", 3000, 10, 100, { seller_id: GABI, created_by: ADM });
    expect(summarizeMyMonth(GABI, [v], null).phoneCommission).toBe(100);
    expect(summarizeMyMonth(ADM, [v], null).phoneCommission).toBe(0);
  });
  it("venda sem vendedor cai em quem lançou", () => {
    const v = sale("a", "03", 3000, 10, 100, { seller_id: null, created_by: ANA });
    expect(summarizeMyMonth(ANA, [v], null).phoneCount).toBe(1);
  });
  it("comissão 0% (faixa abaixo de 5) aparece com R$ 0", () => {
    const s = summarizeMyMonth(GABI, [sale("a", "03", 3000, 0, 0)], null);
    expect(s.recent[0]).toMatchObject({ percent: 0, commission: 0 });
    expect(s.total).toBe(0);
  });
  it("últimas vendas: mais novas primeiro e respeita o limite", () => {
    const sales = ["01", "09", "05", "07"].map((d, i) => sale(`s${i}`, d, 1000, 10, 10));
    const s = summarizeMyMonth(GABI, sales, null, 3);
    expect(s.recent.map((r) => r.date.slice(8, 10))).toEqual(["09", "07", "05"]);
  });
  it("valores em texto (como vêm do banco) e sem nome do aparelho", () => {
    const s = summarizeMyMonth(GABI, [sale("a", "03", "3000.00" as unknown as number, "10" as unknown as number, "100.00" as unknown as number, { product_name: null })], null);
    expect(s.phoneCommission).toBe(100);
    expect(s.recent[0].label).toBe("Celular");
  });
  it("sem nada no mês: tudo zero", () => {
    expect(summarizeMyMonth(GABI, [], null)).toMatchObject({ phoneCount: 0, total: 0, recent: [] });
  });
});
