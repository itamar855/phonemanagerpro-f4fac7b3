import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ texts: [] as string[], saved: [] as string[] }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    setFillColor() {} rect() {} setFont() {} setFontSize() {} setTextColor() {} setDrawColor() {} line() {}
    text(t: unknown) { calls.texts.push(Array.isArray(t) ? t.join(" ") : String(t)); }
    splitTextToSize(t: string) { return [t]; }
    save(name: string) { calls.saved.push(name); }
  },
}));

import { advanceReceiptFilename, advanceReceiptTerms, generateAdvanceReceiptPDF, receiptDate } from "./advanceReceipt";

const vale = { kind: "vale" as const, id: "abcdef12-0000", date: "2026-12-31", amount: 300, methodLabel: "Pix", storeName: "Loja Um", collaboratorName: "Ana Souza", issuerName: "Dono", balance: 300, note: "transporte" };

describe("recibo do vale e da devolução", () => {
  beforeEach(() => { calls.texts = []; calls.saved = []; });

  it("data sem deslocar o dia e nome do arquivo", () => {
    expect(receiptDate("2026-12-31")).toBe("31/12/2026");
    expect(receiptDate("2026-12-31T02:00:00Z")).toBe("31/12/2026");
    expect(advanceReceiptFilename(vale)).toBe("Recibo-Vale-Ana_Souza-2026-12-31-abcdef12.pdf");
    expect(advanceReceiptFilename({ ...vale, kind: "devolucao" })).toBe("Recibo-Devolucao-Vale-Ana_Souza-2026-12-31-abcdef12.pdf");
  });

  it("texto de quitação muda conforme o recibo é de vale ou de devolução", () => {
    expect(advanceReceiptTerms(vale)).toMatch(/recebi de Loja Um o valor de R\$\s300,00 \(Pix\) a título de adiantamento/);
    expect(advanceReceiptTerms({ ...vale, kind: "devolucao", methodLabel: "Dinheiro" })).toMatch(/Ana Souza devolveu a Loja Um o valor de R\$\s300,00 \(Dinheiro\)/);
  });

  it("gera o recibo do vale com valor, saldo e observação", async () => {
    await generateAdvanceReceiptPDF(vale);
    expect(calls.saved).toEqual(["Recibo-Vale-Ana_Souza-2026-12-31-abcdef12.pdf"]);
    const all = calls.texts.join("|").replace(/\u00a0/g, " ");
    expect(all).toMatch(/RECIBO DE VALE/);
    expect(all).toMatch(/Valor do vale\|R\$ 300,00/);
    expect(all).toMatch(/Saldo em aberto deste vale\|R\$ 300,00/);
    expect(all).toMatch(/Obs\.: transporte/);
  });

  it("gera o recibo da devolução; sem saldo informado, não mostra a linha do saldo", async () => {
    await generateAdvanceReceiptPDF({ ...vale, kind: "devolucao", methodLabel: "Dinheiro", balance: null, note: null });
    const all = calls.texts.join("|").replace(/\u00a0/g, " ");
    expect(all).toMatch(/RECIBO DE DEVOLUÇÃO/);
    expect(all).toMatch(/Valor devolvido\|R\$ 300,00/);
    expect(all).not.toMatch(/Saldo em aberto/);
    expect(all).not.toMatch(/Obs\./);
  });
});
