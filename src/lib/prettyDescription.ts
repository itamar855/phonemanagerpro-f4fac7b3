const MISTO_LABELS: Record<string, string> = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  cartao_credito: "Cartão",
  cartao_debito: "Débito",
  cartao: "Cartão",
  credito: "Cartão",
  debito: "Débito",
};

const brl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Descrições de venda com pagamento dividido ficam gravadas como
 * `... [MISTO:{"dinheiro":60,"pix":0,"cartao_credito":40}]`.
 * Para mostrar na tela vira `... (Misto: Dinheiro R$ 60,00 + Cartão R$ 40,00)`,
 * sem as formas zeradas. O texto gravado no banco não muda.
 */
export function prettyDescription(desc: string): string {
  return desc.replace(/\[MISTO:(\{[^}]*\})\]/g, (whole, json: string) => {
    try {
      const obj = JSON.parse(json) as Record<string, unknown>;
      const parts = Object.entries(obj)
        .map(([k, v]) => [k, Number(v)] as const)
        .filter(([, v]) => Number.isFinite(v) && v > 0)
        .map(([k, v]) => `${MISTO_LABELS[k] ?? k} ${brl(v)}`);
      return parts.length ? `(Misto: ${parts.join(" + ")})` : "(Misto)";
    } catch {
      return whole;
    }
  });
}
