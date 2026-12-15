import { PATENT_CONFIGS, type PatentConfig, type PatentTier } from "@/utils/rankingGamification";

// Patente pelo % da meta MENSAL (proposta, ajustável aqui num lugar só):
//  70% Bronze · 100% Prata (meta batida) · 120% Ouro · 150% Diamante.
// Só acompanhamento: nenhuma patente gera pagamento. O bônus em R$ segue as regras da página Ranking.
export const PATENT_STEPS: { tier: PatentTier; minPct: number }[] = [
  { tier: "diamante", minPct: 150 },
  { tier: "ouro", minPct: 120 },
  { tier: "prata", minPct: 100 },
  { tier: "bronze", minPct: 70 },
];

export function patentFromPct(pct: number): PatentConfig | null {
  const step = PATENT_STEPS.find((s) => pct >= s.minPct);
  return step ? PATENT_CONFIGS[step.tier] : null;
}

/** % geral do colaborador: média do % de cada meta que ele tem (meta > 0). */
export function overallPct(pcts: number[]): number {
  return pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : 0;
}
