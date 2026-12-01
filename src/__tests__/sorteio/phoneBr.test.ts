import { describe, it, expect } from "vitest";
import { formatPhoneBr, normalizePhoneBr } from "@/utils/phoneBr";

describe("telefone do PDV", () => {
  it("normaliza como o sorteio_fone do banco", () => {
    expect(normalizePhoneBr("(87) 98888-7777")).toBe("87988887777");
    expect(normalizePhoneBr("+55 87 98888-7777")).toBe("87988887777");
    expect(normalizePhoneBr("087 98888-7777")).toBe("87988887777");
    expect(normalizePhoneBr("87 3333-4444")).toBe("8733334444");
    expect(normalizePhoneBr("98888-7777")).toBeNull();
    expect(normalizePhoneBr("")).toBeNull();
  });

  it("formata para a notinha", () => {
    expect(formatPhoneBr("87988887777")).toBe("(87) 98888-7777");
    expect(formatPhoneBr("8733334444")).toBe("(87) 3333-4444");
  });
});
