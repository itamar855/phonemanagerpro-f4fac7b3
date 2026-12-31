// Aparelho que entra no estoque por troca ou compra avulsa precisa chegar completo (regra do dono, 31/12/2026):
// IMEI válido, cor e, nos iPhones, a saúde da bateria. Série e observações continuam opcionais.

export const onlyDigits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

function luhnOk(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Mensagem de erro do IMEI ou null. 14 a 16 números, sem repetir o mesmo número (ex.: só zeros); com 15 números confere o dígito verificador. */
export function imeiProblem(raw: string | null | undefined): string | null {
  const d = onlyDigits(raw);
  if (!d) return "Informe o IMEI do aparelho (disque *#06#).";
  if (d.length < 14 || d.length > 16) return "O IMEI precisa ter de 14 a 16 números.";
  if (/^(\d)\1+$/.test(d)) return "O IMEI não pode ser só zeros ou o mesmo número repetido.";
  if (d.length === 15 && !luhnOk(d)) return "IMEI inválido: confira os números (disque *#06# no aparelho).";
  return null;
}

/** iPhone/Apple mostra a saúde da bateria; nos demais ela é opcional. */
export function isAppleDevice(d: { name?: string | null; brand?: string | null; model?: string | null }): boolean {
  return /(apple|iphone)/i.test(`${d.brand ?? ""} ${d.model ?? ""} ${d.name ?? ""}`);
}

export interface TradeInDeviceFields {
  name?: string | null;
  brand?: string | null;
  model?: string | null;
  imei?: string | null;
  color?: string | null;
  battery_percentage?: string | number | null;
}

/** Mensagem do que falta no aparelho recebido (troca ou compra avulsa), ou null se está completo. */
export function deviceCompleteness(d: TradeInDeviceFields): string | null {
  const imei = imeiProblem(d.imei);
  if (imei) return imei;
  if (!String(d.color ?? "").trim()) return "Informe a cor do aparelho.";
  if (isAppleDevice(d)) {
    const raw = String(d.battery_percentage ?? "").trim();
    const b = Number(raw);
    if (!raw || !Number.isFinite(b) || b < 0 || b > 100) return "Informe a saúde da bateria do iPhone (de 0 a 100%).";
  }
  return null;
}
