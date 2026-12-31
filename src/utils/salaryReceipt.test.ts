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

import { competenceLabel, generateSalaryReceiptPDF, methodLabel, pdfText, salaryReceiptFilename } from "./salaryReceipt";

const base = { paymentId: "abcdef12-0000", paidAt: "2026-12-05T15:00:00Z", competence: "2026-12-01", grossAmount: 1500, advanceDiscount: 400, netAmount: 1100, method: "pix", storeName: "Loja Um", collaboratorName: "Ana Souza", ownerName: "Dono" };

describe("recibo do salário", () => {
  beforeEach(() => { calls.texts = []; calls.saved = []; });

  it("rótulos: mês por extenso, forma de pagamento e nome do arquivo", () => {
    expect(competenceLabel("2026-12-01")).toBe("dezembro de 2026");
    expect(competenceLabel("2027-01")).toBe("janeiro de 2027");
    expect(methodLabel("pix")).toBe("Pix");
    expect(methodLabel("transferencia")).toBe("Transferência");
    expect(methodLabel(null)).toBe("-");
    expect(salaryReceiptFilename(base)).toBe("Recibo-Salario-Ana_Souza-2026-12-abcdef12.pdf");
  });

  it("tira o que a fonte do PDF não desenha", () => {
    expect(pdfText("A – B “c”")).toBe('A - B "c"');
    expect(pdfText(null)).toBe("");
    expect(pdfText("ok 😀")).toBe("ok");
  });

  it("gera o PDF com salário, vale e líquido e salva com o nome certo", async () => {
    await generateSalaryReceiptPDF(base);
    expect(calls.saved).toEqual(["Recibo-Salario-Ana_Souza-2026-12-abcdef12.pdf"]);
    const all = calls.texts.join("|").replace(/\u00a0/g, " ");
    expect(all).toMatch(/R\$ 1\.500,00/);
    expect(all).toMatch(/- R\$ 400,00/);
    expect(all).toMatch(/R\$ 1\.100,00/);
    expect(all).toMatch(/Ana Souza/);
    expect(all).toMatch(/dezembro de 2026/);
    expect(all).toMatch(/Autorizado por: Dono/);
  });
});
