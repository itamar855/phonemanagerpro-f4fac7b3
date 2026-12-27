import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// A conta do bônus roda no banco: aqui travamos as regras que a migration precisa manter.
const sql = readFileSync("supabase/migrations/20261228000300_pagar_bonus_tecnicos.sql", "utf8");

describe("migration do bônus das faixas dos técnicos", () => {
  it("só mês fechado, uma vez por pessoa/mês/métrica e valor calculado no banco", () => {
    expect(sql).toContain("TECH_TIER_MONTH_OPEN");
    expect(sql).toContain("TECH_TIER_ALREADY_SETTLED");
    expect(sql).toContain("UNIQUE (store_id, user_id, month, metric)");
    expect(sql).toContain("private.tech_tier_calc(v_store, v_tmonth)");
  });
  it("vale a maior faixa atingida e só para o cargo técnico", () => {
    expect(sql).toMatch(/ORDER BY r\.from_qty DESC LIMIT 1/);
    expect(sql).toContain("ur.role::text = 'tecnico'");
  });
  it("anular a liquidação libera o bônus", () => {
    expect(sql).toContain("DELETE FROM public.tech_tier_payments WHERE settlement_id = NEW.id");
  });
  it("mantém os pagamentos anteriores da função (negociação, acessórios, vale)", () => {
    for (const k of ["eap_commission_payments", "accessory_commission_payments", "apply_advance_discount", "ACCESSORY_MONTH_OPEN"]) expect(sql).toContain(k);
  });
  it("só o gestor financeiro liquida e o bônus não vem da tela", () => {
    expect(sql).toContain("gerenciar_financeiro");
    expect(sql).not.toMatch(/p_payload->>'bonus'/);
  });
});
