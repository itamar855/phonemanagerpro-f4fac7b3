import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { lossError, splitLoss } from "./technicianLoss";

describe("prejuízo do técnico", () => {
  it("divide 50% para o técnico e 50% para a loja", () => {
    expect(splitLoss(400)).toEqual({ tech: 200, store: 200 });
    expect(splitLoss(150.5)).toEqual({ tech: 75.25, store: 75.25 });
  });
  it("centavos ímpares: a soma sempre fecha", () => {
    const s = splitLoss(100.01);
    expect(s.tech + s.store).toBeCloseTo(100.01, 2);
    expect(splitLoss(0.01)).toEqual({ tech: 0.01, store: 0 });
  });
  it("valor inválido vira zero", () => {
    expect(splitLoss(-5)).toEqual({ tech: 0, store: 0 });
    expect(splitLoss(Number.NaN)).toEqual({ tech: 0, store: 0 });
  });
  it("validação do lançamento", () => {
    expect(lossError({ total: 100, description: "caiu e quebrou a tela", userId: "u" })).toBeNull();
    expect(lossError({ total: 0, description: "x", userId: "u" })).toMatch(/valor/);
    expect(lossError({ total: 10, description: "  ", userId: "u" })).toMatch(/Descreva/);
    expect(lossError({ total: 10, description: "x", userId: "" })).toMatch(/técnico/);
  });
});

describe("migration do prejuízo", () => {
  const sql = readFileSync("supabase/migrations/20261228000700_prejuizo_tecnico.sql", "utf8");
  it("50% do técnico vira débito no saldo de adiantamentos, sem mexer no caixa", () => {
    expect(sql).toContain("v_tech := round(p_total * 50 / 100, 2)");
    expect(sql).toContain("v_store := p_total - v_tech");
    expect(sql).toMatch(/'prejuizo', v_loss/);
    expect(sql).toMatch(/false, 'prejuizo'/); // from_cash = false
    expect(sql).not.toMatch(/cash_entries|INSERT INTO public\.transactions/);
  });
  it("só gestor financeiro lança e não cancela se já houve desconto", () => {
    expect(sql).toContain("private.can_manage_advances(v_os.store_id)");
    expect(sql).toContain("LOSS_ALREADY_DEDUCTED");
  });
  it("ninguém escreve direto nas tabelas", () => {
    expect(sql).toContain("REVOKE ALL ON TABLE public.technician_losses FROM anon, authenticated");
    expect(sql).toContain("GRANT SELECT ON TABLE public.technician_losses TO authenticated");
  });
});
