import { describe, expect, it } from "vitest";
import { avatarTone, initials, pctTone, roleBadge } from "../lib/people";

describe("identidade das pessoas", () => {
  it("iniciais: até duas letras, maiúsculas", () => {
    expect(initials("istephani Lima Santos")).toBe("IL");
    expect(initials("Daniel")).toBe("D");
    expect(initials("  ")).toBe("?");
  });
  it("a cor do avatar é estável para o mesmo nome", () => {
    expect(avatarTone("Gabriely")).toBe(avatarTone("Gabriely"));
  });
  it("selo do cargo conhecido e desconhecido", () => {
    expect(roleBadge("tecnico").label).toBe("Técnico");
    expect(roleBadge("dono").label).toBe("Adm");
    expect(roleBadge("x").label).toBe("x");
  });
  it("tom do progresso", () => {
    expect([pctTone(100), pctTone(70), pctTone(69.9)]).toEqual(["emerald", "amber", "red"]);
  });
});
