import { describe, expect, it } from "vitest";
import { commissionPayLink, parseCommissionPayLink } from "./commissionPayLink";

const U = "11111111-2222-4333-8444-555555555555";
const S = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("atalho de pagar comissão", () => {
  it("monta o link e lê de volta o técnico e a loja", () => {
    const link = commissionPayLink(U, S);
    expect(link.startsWith("/relatorios?")).toBe(true);
    expect(parseCommissionPayLink(link.split("?")[1])).toEqual({ userId: U, storeId: S });
  });
  it("sem a aba de comissões ou sem técnico, não faz nada", () => {
    expect(parseCommissionPayLink("")).toBeNull();
    expect(parseCommissionPayLink(`tab=dre&pagar=${U}`)).toBeNull();
    expect(parseCommissionPayLink("tab=comissoes")).toBeNull();
  });
  it("ignora id que não tem cara de id (nada de texto solto vindo da URL)", () => {
    expect(parseCommissionPayLink("tab=comissoes&pagar=<script>")).toBeNull();
    expect(parseCommissionPayLink("tab=comissoes&pagar=u2")).toBeNull();
  });
  it("loja inválida vira 'sem loja' mas o técnico continua valendo", () => {
    expect(parseCommissionPayLink(`tab=comissoes&pagar=${U}&loja=x`)).toEqual({ userId: U, storeId: null });
  });
});
