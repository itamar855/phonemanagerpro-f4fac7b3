// Recibo do vale (adiantamento) e da devolução do vale, em PDF.
// O gerador de PDF só é baixado quando o recibo é pedido (import dinâmico), como nos outros recibos.
import { pdfText } from "@/utils/salaryReceipt";

export type AdvanceReceiptKind = "vale" | "devolucao";

export interface AdvanceReceiptData {
  kind: AdvanceReceiptKind;
  id: string; // do vale ou da devolução (vira o protocolo)
  date: string; // YYYY-MM-DD ou ISO
  amount: number;
  methodLabel: string;
  storeName: string;
  collaboratorName: string;
  issuerName: string;
  /** Saldo do vale depois deste lançamento (null = não mostrar). */
  balance: number | null;
  note?: string | null;
}

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);

/** Data de YYYY-MM-DD (ou ISO) em dd/mm/aaaa, sem deslocar o dia por fuso. */
export function receiptDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : pdfText(date);
}

export function advanceReceiptFilename(d: Pick<AdvanceReceiptData, "kind" | "collaboratorName" | "id" | "date">): string {
  const who = (pdfText(d.collaboratorName) || "Colaborador").replace(/\s+/g, "_");
  const tipo = d.kind === "vale" ? "Vale" : "Devolucao-Vale";
  return `Recibo-${tipo}-${who}-${(d.date ?? "").slice(0, 10)}-${d.id.slice(0, 8)}.pdf`;
}

/** Texto de quitação do recibo. */
export function advanceReceiptTerms(d: Pick<AdvanceReceiptData, "kind" | "amount" | "storeName" | "collaboratorName" | "methodLabel">): string {
  const store = pdfText(d.storeName) || "a loja";
  const who = pdfText(d.collaboratorName) || "o colaborador";
  return d.kind === "vale"
    ? `Declaro que recebi de ${store} o valor de ${brl(d.amount)} (${pdfText(d.methodLabel)}) a título de adiantamento (vale), que será descontado do meu salário ou da minha comissão.`
    : `Declaro que ${who} devolveu a ${store} o valor de ${brl(d.amount)} (${pdfText(d.methodLabel)}), que foi abatido do saldo do adiantamento (vale).`;
}

export async function generateAdvanceReceiptPDF(d: AdvanceReceiptData): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const M = 12;
  const W = 210;
  const CW = W - M * 2;
  const store = pdfText(d.storeName) || "Cell Pro 360";
  const who = pdfText(d.collaboratorName) || "Colaborador";
  const issuer = pdfText(d.issuerName) || "Responsável";
  const isVale = d.kind === "vale";

  doc.setFillColor(17, 24, 39);
  doc.rect(0, 0, W, 32, "F");
  doc.setFillColor(245, 158, 11);
  doc.rect(0, 32, W, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text("CELL PRO 360", M, 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(isVale ? "Comprovante de Adiantamento (Vale)" : "Comprovante de Devolução de Vale", M, 20);
  doc.text(`Loja: ${store}`, M, 26);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(245, 158, 11);
  doc.text(isVale ? "RECIBO DE VALE" : "RECIBO DE DEVOLUÇÃO", W - M, 13, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`Protocolo: ${d.id.slice(0, 8).toUpperCase()}`, W - M, 20, { align: "right" });
  doc.text(`Data: ${receiptDate(d.date)}`, W - M, 26, { align: "right" });

  let y = 44;
  doc.setFillColor(249, 250, 251);
  doc.rect(M, y, CW, 24, "F");
  doc.setDrawColor(229, 231, 235);
  doc.rect(M, y, CW, 24);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(107, 114, 128);
  doc.text("COLABORADOR", M + 4, y + 6);
  doc.text("FORMA", M + 110, y + 6);
  doc.setFontSize(10.5);
  doc.setTextColor(17, 24, 39);
  doc.text(who, M + 4, y + 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(pdfText(d.methodLabel) || "-", M + 110, y + 14);
  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 128);
  doc.text(`Lançado por: ${issuer}`, M + 4, y + 20);

  y += 34;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(17, 24, 39);
  doc.text(isVale ? "Valor do vale" : "Valor devolvido", M + 4, y);
  doc.text(brl(d.amount), W - M - 4, y, { align: "right" });
  if (d.balance !== null) {
    y += 9;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text("Saldo em aberto deste vale", M + 4, y);
    doc.text(brl(d.balance), W - M - 4, y, { align: "right" });
  }
  if (d.note) {
    y += 8;
    doc.setFontSize(8.5);
    doc.setTextColor(107, 114, 128);
    doc.text(doc.splitTextToSize(`Obs.: ${pdfText(d.note)}`, CW - 8), M + 4, y);
  }

  y += 14;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(7);
  doc.setTextColor(107, 114, 128);
  doc.text(doc.splitTextToSize(advanceReceiptTerms(d), CW), M, y);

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
  doc.text(issuer, W - M - sigW / 2, y + 4, { align: "center" });
  doc.text("Responsável Financeiro", W - M - sigW / 2, y + 8, { align: "center" });

  doc.save(advanceReceiptFilename(d));
}
