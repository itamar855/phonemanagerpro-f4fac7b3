import { describe, expect, it } from "vitest";
import { generateOSPdf, generateThermalPdf } from "@/components/features/os/osPdf";

const textOf = (doc: any) => doc.internal.pages.slice(1).map((p: string[]) => p.join("\n")).join("\n");
const base = { order_number: 7, status: "delivered", created_at: "2026-12-10T14:00:00Z", device_brand: "Samsung", device_model: "A34", requested_service: "Troca de tela", reported_defect: "Tela quebrada", estimated_price: 300, final_price: 300 };
const store = { name: "Loja", phone: "(87) 3000-0000" };

describe("PDF da OS: dados do cliente", () => {
  it("A4 mostra nome, telefone e CPF", async () => {
    const t = textOf(await generateOSPdf({ ...base, customer_name: "Maria Souza", customer_phone: "87 99999-1111", customer_cpf: "123.456.789-09" }, store, "Rafael", "https://x/os/1", []));
    for (const s of ["Maria Souza", "87 99999-1111", "123.456.789-09"]) expect(t, s).toContain(s);
  });
  it("cupom 80mm mostra nome e telefone", async () => {
    const t = textOf(await generateThermalPdf({ ...base, customer_name: "Maria Souza", customer_phone: "87 99999-1111", customer_cpf: "123.456.789-09" }, store, "Rafael", "https://x/os/1", []));
    for (const s of ["Maria Souza", "87 99999-1111"]) expect(t, s).toContain(s);
  });
});

describe("PDF da OS: campos em branco e endereço", () => {
  it("mostra 'Não informado' quando falta dado e imprime o endereço quando existe", async () => {
    const t = textOf(await generateOSPdf({ ...base, customer_name: "Maria Souza", customer_address: "Rua das Flores 10 Centro" }, store, "Rafael", "https://x/os/1", []));
    expect(t).toContain("Nao informado".replace("Nao", "Não").normalize()) ;
    expect(t).toContain("Rua das Flores 10 Centro");
  });
});

import { warrantyDaysOf, termsFor, qrDataUrl } from "@/components/features/os/osPdf";

describe("PDF da OS: garantia, QR e cupom completo", () => {
  it("garantia nos termos acompanha a data real", () => {
    const o = { delivered_at: "2026-12-01T12:00:00Z", warranty_end_date: "2027-01-30T12:00:00Z" };
    expect(warrantyDaysOf(o)).toBe(60);
    expect(termsFor(o)).toContain("pelo período de 60 dias");
    expect(termsFor({})).toContain("pelo período de 90 dias");
  });
  it("gera QR code do link", async () => {
    expect(await qrDataUrl("https://x/os/1")).toMatch(/^data:image\/png;base64,/);
  });
  it("cupom traz técnico, pagamento, entrega, garantia e CPF", async () => {
    const o = { ...base, customer_name: "Maria Souza", customer_phone: "87 99999-1111", customer_cpf: "123.456.789-09", payment_pix: 300, delivered_at: "2026-12-10T18:00:00Z", warranty_end_date: "2027-03-10T18:00:00Z" };
    const t = textOf(await generateThermalPdf(o, { ...store, instagram: "@lojateste" }, "Rafael Silva", "https://x/os/1", []));
    for (const s of ["Rafael Silva", "PIX", "Entregue em", "90 dias", "123.456.789-09", "@lojateste"]) expect(t, s).toContain(s);
  });
});

import { gerarNotaFiscalInterna, fimGarantia } from "@/utils/notaFiscalInterna";

describe("Nota de venda de aparelho", () => {
  it("traz garantia com data final, vendedor, parcelas, troca com IMEI e dados da cliente", async () => {
    const doc = await gerarNotaFiscalInterna({
      numeroNota: "VND-1", dataVenda: "10/12/2026", dataVendaIso: "2026-12-10T15:00:00Z", lojaNome: "Loja", lojaWhatsapp: "(87) 99999-0000",
      clienteNome: "Maria Souza", clienteCpf: "123.456.789-09", clienteTelefone: "87 99999-1111", produtoNome: "iPhone 13", produtoMarca: "Apple", produtoImei: "356938035643809",
      valorVenda: 3000, valorCartao: 1800, parcelas: 3, tradeIn: true, tradeInValor: 1200, tradeInNome: "iPhone 11", tradeInImei: "490154203237518", vendedorNome: "Milena", garantiaDays: 90,
    });
    const t = textOf(doc);
    for (const s of ["Maria Souza", "123.456.789-09", "87 99999-1111", "356938035643809", "Milena", "CARTÃO 3x", "490154203237518", "GARANTIA V", "10/03/2027", "WhatsApp"]) expect(t, s).toContain(s);
  });
  it("fim da garantia = data da venda + dias", () => {
    expect(fimGarantia("2026-12-10T15:00:00Z", 90)).toBe("10/03/2027");
    expect(fimGarantia(undefined, 90)).toBeNull();
  });
});
