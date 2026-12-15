import { describe, expect, it } from "vitest";
import { balcaoIsMain, isNavActive } from "./navBalcao";

describe("quem usa o Balcão como principal", () => {
  it("dono e admin sempre; equipe só com a chave ligada e permissão de vendas", () => {
    expect(balcaoIsMain("dono", {}, false)).toBe(true);
    expect(balcaoIsMain("admin", null, false)).toBe(true);
    expect(balcaoIsMain("vendedor", { vendas: true }, false)).toBe(false);
    expect(balcaoIsMain("vendedor", { vendas: true }, true)).toBe(true);
    expect(balcaoIsMain("vendedor", { vendas: false }, true)).toBe(false);
  });
  it("a permissão Balcão libera a pessoa mesmo com a chave desligada", () => {
    expect(balcaoIsMain("vendedor", { vendas: true, balcao: true }, false)).toBe(true);
    expect(balcaoIsMain("tecnico", { balcao: true }, false)).toBe(true);
    expect(balcaoIsMain("vendedor", { balcao: false, vendas: true }, false)).toBe(false);
  });
});

describe("item ativo do menu", () => {
  it("rota exata e subrotas dos módulos", () => {
    expect(isNavActive("/balcao", "", "/balcao")).toBe(true);
    expect(isNavActive("/balcao/x", "", "/balcao")).toBe(true);
    expect(isNavActive("/troca/tabela", "", "/troca")).toBe(true);
    expect(isNavActive("/estoque", "", "/vendas")).toBe(false);
  });
  it("PDV e Vendas não ficam ativos juntos", () => {
    expect(isNavActive("/vendas", "?pdv=1", "/vendas?pdv=1")).toBe(true);
    expect(isNavActive("/vendas", "", "/vendas?pdv=1")).toBe(false);
    expect(isNavActive("/vendas", "?pdv=1", "/vendas", true)).toBe(false);
    expect(isNavActive("/vendas", "", "/vendas", true)).toBe(true);
    expect(isNavActive("/vendas", "?pdv=1", "/vendas", false)).toBe(true);
  });
});
