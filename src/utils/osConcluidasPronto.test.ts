import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20261228000400_os_concluidas_ao_marcar_pronto.sql", "utf8");

describe("serviços concluídos contam ao marcar Pronto", () => {
  it("as quatro funções contam 'ready' e 'delivered', não só entregue", () => {
    for (const fn of ["goal_auto_values", "goal_breakdown", "team_ranking_counts", "tech_tier_calc"]) expect(sql).toContain(fn);
    expect(sql).not.toMatch(/status = 'delivered'/);
    expect((sql.match(/status IN \('ready', 'delivered'\)/g) ?? []).length).toBe(4);
  });
  it("a data é a da conclusão (completed_at), com a entrega como reserva, e quem concluiu leva o crédito", () => {
    expect(sql).toContain("COALESCE(os.completed_at, os.delivered_at)");
    expect(sql).toContain("COALESCE(os.completed_by, os.technician_id)");
  });
  it("não mexe na comissão sobre o lucro nem em pagamentos", () => {
    expect(sql).not.toMatch(/settle_commissions|settle_eap_commissions|commission_settlements/);
  });
});
