// Prejuízo causado pelo técnico: 50% dele, 50% da loja. Espelha register_technician_loss (migração 20261228000700).
export const TECH_LOSS_PERCENT = 50;

const cents = (n: number) => Math.round(n * 100) / 100;

/** Parte do técnico arredondada para centavos; a loja fica com o resto, então a soma sempre fecha. */
export function splitLoss(total: number): { tech: number; store: number } {
  const t = Math.max(0, Number(total) || 0);
  const tech = cents((t * TECH_LOSS_PERCENT) / 100);
  return { tech, store: cents(t - tech) };
}

/** Erro de validação do lançamento, ou null se estiver ok. */
export function lossError(p: { total: number; description: string; userId: string }): string | null {
  if (!p.userId) return "Escolha o técnico.";
  if (!(p.total > 0)) return "Informe o valor do prejuízo.";
  if (!p.description.trim()) return "Descreva o que aconteceu.";
  return null;
}
