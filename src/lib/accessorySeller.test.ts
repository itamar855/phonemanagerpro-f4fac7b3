import { describe, expect, it } from "vitest";
import { accessorySellerMetadata, defaultAccessorySeller, resolveAccessorySeller } from "./accessorySeller";

const team = [
  { id: "u-gabi", name: "Gabriely (fictícia)" },
  { id: "u-ana", name: "Ana (fictícia)" },
  { id: "u-dono", name: "Dono (fictício)" },
];

describe("vendedor da venda de acessório", () => {
  it("vendedora já vem marcada com ela mesma", () => {
    expect(defaultAccessorySeller("vendedor", "u-gabi")).toBe("u-gabi");
    expect(defaultAccessorySeller("tecnico", "u-ana")).toBe("u-ana");
    expect(defaultAccessorySeller("gerente", "u-ana")).toBe("u-ana");
  });
  it("admin e dono começam vazios (lançam pelos outros)", () => {
    expect(defaultAccessorySeller("admin", "u-dono")).toBe("");
    expect(defaultAccessorySeller("dono", "u-dono")).toBe("");
  });
  it("sem usuário ou sem cargo não inventa vendedor", () => {
    expect(defaultAccessorySeller("admin", null)).toBe("");
    expect(defaultAccessorySeller(null, undefined)).toBe("");
    expect(defaultAccessorySeller(null, "u-ana")).toBe("u-ana");
  });
  it("recusa venda sem vendedor", () => {
    for (const v of ["", "   ", null, undefined]) {
      const r = resolveAccessorySeller(v as string, team);
      expect(r.ok).toBe(false);
    }
  });
  it("recusa vendedor que não é da equipe", () => {
    const r = resolveAccessorySeller("u-fantasma", team);
    expect(r.ok).toBe(false);
  });
  it("aceita vendedor da equipe e devolve nome", () => {
    expect(resolveAccessorySeller("u-gabi", team)).toEqual({ ok: true, id: "u-gabi", name: "Gabriely (fictícia)" });
  });
  it("admin lança a venda para a Gabriely: o metadata leva a Gabriely, não o admin", () => {
    const r = resolveAccessorySeller("u-gabi", team);
    if (!r.ok) throw new Error("esperava ok");
    expect(accessorySellerMetadata(r)).toEqual({ seller_id: "u-gabi", seller_name: "Gabriely (fictícia)" });
  });
});
