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

describe("migration do % extra dos técnicos", () => {
  const x = readFileSync("supabase/migrations/20261228000600_percentual_extra_tecnicos.sql", "utf8");
  it("base é o lucro (valor menos peças), nunca negativo, sem OS com comissão anulada", () => {
    expect(x).toContain("service_order_items i WHERE i.service_order_id = os.id");
    expect(x).toMatch(/GREATEST\(\s*COALESCE\(os\.final_price, os\.estimated_price, 0\)/);
    expect(x).toContain("[COMISSAO_ANULADA");
  });
  it("prêmio = bônus + lucro × % e o pagamento grava o detalhe", () => {
    expect(x).toContain("t.bonus_amount + c.prof * t.extra_percent / 100");
    expect(x).toContain("v_tech.total, v_tech.bonus, v_tech.base, v_tech.percent");
  });
  it("não permite pagar duas vezes e mantém as regras do pagamento", () => {
    for (const k of ["TECH_TIER_ALREADY_SETTLED", "TECH_TIER_MONTH_OPEN", "ACCESSORY_MONTH_OPEN", "apply_advance_discount", "gerenciar_financeiro"]) expect(x).toContain(k);
  });
});
