import { describe, it, expect } from "vitest";
import { prettyDescription } from "./prettyDescription";

const nb = (s: string) => s.replace(/\u00a0/g, " ");

describe("prettyDescription", () => {
  it("troca o JSON do pagamento dividido por texto legível e some com o que é zero", () => {
    const r = prettyDescription('PDV: 1x CAPINHA (Desc: R$ 15,00) [MISTO:{"dinheiro":60,"pix":0,"cartao_credito":40}]');
    expect(nb(r)).toBe("PDV: 1x CAPINHA (Desc: R$ 15,00) (Misto: Dinheiro R$ 60,00 + Cartão R$ 40,00)");
  });
  it("não mexe em descrição sem MISTO", () => {
    expect(prettyDescription("PDV: 1x CABO [PIX]")).toBe("PDV: 1x CABO [PIX]");
  });
  it("mantém o texto original se o JSON estiver quebrado", () => {
    expect(prettyDescription("x [MISTO:{oops}]")).toBe("x [MISTO:{oops}]");
  });
});
