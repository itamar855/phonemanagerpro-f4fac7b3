// Contas da calculadora de taxas da maquineta (puras, sem tela).
// As taxas vêm do cadastro da loja (Performance → Configurar → Taxas da maquineta): percentual por número de parcelas.

export type CalcMode = "cobrar" | "receber";

export interface FeeRow {
  /** 1 = crédito/débito em 1x; "vista" = Pix ou dinheiro (sem taxa) */
  n: number | "vista";
  feePercent: number;
  /** o que o cliente paga no total */
  charged: number;
  /** valor de cada parcela (o total, quando é à vista ou 1x) */
  installment: number;
  /** quanto a maquininha fica */
  feeValue: number;
  /** quanto a loja recebe */
  net: number;
}

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
/** Arredonda para cima em centavos (o cliente paga o centavo a mais, a loja nunca recebe a menos). */
const ceil2 = (v: number) => Math.ceil(v * 100 - 1e-9) / 100;

/** Valor a cobrar para a loja receber `net` depois da taxa. */
export function chargeToReceive(net: number, feePercent: number): number {
  const f = Number(feePercent) || 0;
  if (!(net > 0)) return 0;
  if (f <= 0) return round2(net);
  if (f >= 100) return 0;
  return ceil2(net / (1 - f / 100));
}

/** Quanto a loja recebe de um valor cobrado no cartão. */
export function netOf(charged: number, feePercent: number): { feeValue: number; net: number } {
  const f = Math.max(0, Number(feePercent) || 0);
  const feeValue = round2((Math.max(0, charged) * f) / 100);
  return { feeValue, net: round2(Math.max(0, charged) - feeValue) };
}

/**
 * Linhas da calculadora, uma por opção de pagamento que tem taxa cadastrada (1x a 21x), mais "à vista" (Pix/dinheiro).
 * - modo "cobrar": `amount` é o que a loja quer RECEBER; calcula o que cobrar em cada parcela.
 * - modo "receber": `amount` é o que foi COBRADO; calcula o que sobra para a loja.
 */
export function feeRows(amount: number, mode: CalcMode, rates: Record<number, number>): FeeRow[] {
  const a = Number(amount);
  if (!(a > 0)) return [];
  const rows: FeeRow[] = [{ n: "vista", feePercent: 0, charged: round2(a), installment: round2(a), feeValue: 0, net: round2(a) }];
  const ns = Object.keys(rates).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 21 && Number.isFinite(rates[n])).sort((x, y) => x - y);
  for (const n of ns) {
    const f = rates[n];
    const charged = mode === "cobrar" ? chargeToReceive(a, f) : round2(a);
    const { feeValue, net } = netOf(charged, f);
    rows.push({ n, feePercent: f, charged, installment: ceil2(charged / n), feeValue, net });
  }
  return rows;
}

/** Opções que entram por padrão no texto para o cliente. */
export const CLIENT_DEFAULT: (number | "vista")[] = ["vista", 1, 3, 6, 10, 12];

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Texto para mandar ao cliente no WhatsApp: só o que ele paga (nunca a taxa nem o que a loja recebe). */
export function clientText(rows: FeeRow[], picks: (number | "vista")[] = CLIENT_DEFAULT): string {
  const lines = rows.filter((r) => picks.includes(r.n)).map((r) => {
    if (r.n === "vista") return `À vista (Pix ou dinheiro): ${brl(r.charged)}`;
    if (r.n === 1) return `Cartão em 1x: ${brl(r.charged)}`;
    return `${r.n}x de ${brl(r.installment)} no cartão (total ${brl(r.charged)})`;
  });
  return lines.join("\n");
}
