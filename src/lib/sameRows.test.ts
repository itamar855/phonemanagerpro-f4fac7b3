import { describe, it, expect } from "vitest";
import { sameRows } from "./sameRows";

describe("sameRows", () => {
  const a = [{ user_id: "1", display_name: "Ana" }, { user_id: "2", display_name: "Bia" }];

  it("mesma lista copiada é igual", () => {
    expect(sameRows(a, a.map((r) => ({ ...r })), "user_id", "display_name")).toBe(true);
    expect(sameRows(a, a, "user_id", "display_name")).toBe(true);
  });

  it("tamanho, chave ou rótulo diferentes não são iguais", () => {
    expect(sameRows(a, a.slice(0, 1), "user_id", "display_name")).toBe(false);
    expect(sameRows(a, [a[0], { user_id: "3", display_name: "Bia" }], "user_id", "display_name")).toBe(false);
    expect(sameRows(a, [a[0], { user_id: "2", display_name: "Beatriz" }], "user_id", "display_name")).toBe(false);
  });

  it("vazio e nulo", () => {
    expect(sameRows([], [], "id", "name")).toBe(true);
    expect(sameRows(null, [], "id", "name")).toBe(false);
    expect(sameRows(undefined, undefined, "id", "name")).toBe(true);
  });
});
