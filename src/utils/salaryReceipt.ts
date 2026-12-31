// Recibo do salário em PDF (um por pagamento, gerado na hora de pagar e de novo quando o dono pedir).
// O gerador de PDF só é baixado quando o recibo é pedido (import dinâmico), como no recibo da comissão.

export interface SalaryReceiptData {
  paymentId: string;
  paidAt: string; // ISO
  competence: string; // YYYY-MM-01 (ou YYYY-MM)
  grossAmount: number;
  advanceDiscount: number;
  netAmount: number;
  method: string | null;
  storeName: string;
  collaboratorName: string;
  ownerName: string;
}

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);

/** Tira o que a fonte padrão do PDF não desenha. */
export const pdfText = (text?: string | null): string => {
  if (!text) return "";
  return String(text)
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    // eslint-disable-next-line no-control-regex -- intencional: remove caracteres de controle
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, "")
    .trim();
};

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export function competenceLabel(competence: string): string {
  const [y, m] = competence.slice(0, 7).split("-").map(Number);
  return `${MONTHS[(m || 1) - 1]} de ${y}`;
}

export function methodLabel(method: string | null): string {
  if (method === "pix") return "Pix";
  if (method === "transferencia") return "Transferência";
  return pdfText(method) || "-";
}

/** Nome do arquivo do recibo. */
export function salaryReceiptFilename(d: Pick<SalaryReceiptData, "collaboratorName" | "competence" | "paymentId">): string {
  const who = (pdfText(d.collaboratorName) || "Colaborador").replace(/\s+/g, "_");
  return `Recibo-Salario-${who}-${d.competence.slice(0, 7)}-${d.paymentId.slice(0, 8)}.pdf`;
}

export async function generateSalaryReceiptPDF(d: SalaryReceiptData): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const M = 12;
  const W = 210;
  const CW = W - M * 2;
  const store = pdfText(d.storeName) || "Cell Pro 360";
  const who = pdfText(d.collaboratorName) || "Colaborador";
  const owner = pdfText(d.ownerName) || "Responsável";

  doc.setFillColor(17, 24, 39);
  doc.rect(0, 0, W, 32, "F");
  doc.setFillColor(16, 185, 129);
  doc.rect(0, 32, W, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text("CELL PRO 360", M, 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("Comprovante de Pagamento de Salário", M, 20);
  doc.text(`Loja: ${store}`, M, 26);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(16, 185, 129);
  doc.text("RECIBO DE SALÁRIO", W - M, 13, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`Protocolo: ${d.paymentId.slice(0, 8).toUpperCase()}`, W - M, 20, { align: "right" });
  doc.text(`Data: ${new Date(d.paidAt).toLocaleString("pt-BR")}`, W - M, 26, { align: "right" });

  let y = 44;
  doc.setFillColor(249, 250, 251);
  doc.rect(M, y, CW, 24, "F");
  doc.setDrawColor(229, 231, 235);
  doc.rect(M, y, CW, 24);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(107, 114, 128);
  doc.text("COLABORADOR", M + 4, y + 6);
  doc.text("REFERÊNCIA", M + 90, y + 6);
  doc.text("FORMA DE PAGAMENTO", M + 140, y + 6);
  doc.setFontSize(10.5);
  doc.setTextColor(17, 24, 39);
  doc.text(who, M + 4, y + 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(pdfText(competenceLabel(d.competence)), M + 90, y + 14);
  doc.text(methodLabel(d.method), M + 140, y + 14);
  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 128);
  doc.text(`Autorizado por: ${owner}`, M + 4, y + 20);

  y += 34;
  const rows: Array<[string, string, boolean]> = [
    ["Salário do mês", brl(d.grossAmount), false],
    ["(-) Adiantamento (vale) descontado", `- ${brl(d.advanceDiscount)}`, false],
    ["Valor líquido pago", brl(d.netAmount), true],
  ];
  for (const [label, value, strong] of rows) {
    doc.setFont("helvetica", strong ? "bold" : "normal");
    doc.setFontSize(strong ? 12 : 10);
    doc.setTextColor(strong ? 16 : 17, strong ? 185 : 24, strong ? 129 : 39);
    doc.text(pdfText(label), M + 4, y);
    doc.text(pdfText(value), W - M - 4, y, { align: "right" });
    y += strong ? 0 : 8;
    if (!strong) { doc.setDrawColor(229, 231, 235); doc.line(M, y - 5, W - M, y - 5); }
  }

  y += 14;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(7);
  doc.setTextColor(107, 114, 128);
  const termo = pdfText(`Declaro que recebi o valor líquido de ${brl(d.netAmount)} referente ao salário de ${competenceLabel(d.competence)}, dando plena quitação deste mês.`);
  doc.text(doc.splitTextToSize(termo, CW), M, y);

  y += 22;
  const sigW = 75;
  doc.setDrawColor(156, 163, 175);
  doc.line(M, y, M + sigW, y);
  doc.line(W - M - sigW, y, W - M, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(75, 85, 99);
  doc.text(who, M + sigW / 2, y + 4, { align: "center" });
  doc.text("Assinatura do Colaborador", M + sigW / 2, y + 8, { align: "center" });
  doc.text(owner, W - M - sigW / 2, y + 4, { align: "center" });
  doc.text("Responsável Financeiro", W - M - sigW / 2, y + 8, { align: "center" });

  doc.save(salaryReceiptFilename(d));
}
