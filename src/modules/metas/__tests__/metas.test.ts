import { describe, expect, it } from "vitest";
import { deriveTargets, monthEnd, paceFor, weekStart, workdaysBetween } from "../lib/period";
import { autoValueMap } from "../lib/auto";

describe("períodos", () => {
  it("dezembro/2026 tem 27 dias úteis (seg-sáb)", () => {
    expect(workdaysBetween("2026-12-01", monthEnd("2026-12-15"))).toBe(27);
  });
  it("semana começa na segunda", () => {
    expect(weekStart("2026-12-12")).toBe("2026-12-07"); // sábado
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // domingo
  });
  it("deriva dia e semana da mensal", () => {
    const t = deriveTargets(2700, "2026-12-01");
    expect(t.daily).toBeCloseTo(100);
    expect(t.weekly).toBeCloseTo(600);
  });
  it("respeita ajuste manual", () => {
    expect(deriveTargets(2700, "2026-12-01", { daily: 120 }).daily).toBe(120);
  });
});

describe("ritmo", () => {
  it("projeta pelo ritmo e calcula o que falta por dia", () => {
    const p = paceFor(2600, 600, "2026-12-07"); // 5 dias úteis passados (1..6 dez exceto dom 6) = 5
    expect(p.pct).toBeCloseTo(23.08, 1);
    expect(p.remaining).toBe(2000);
    expect(p.perDayNeeded).toBeCloseTo(2000 / p.workdaysLeft);
  });
  it("hoje já conferido conta como dia passado (sem inflar a projeção)", () => {
    // 07/12: 6 dias úteis passados (1-5 e 7); 600 feitos = 100/dia -> 27 dias = 2700
    const p = paceFor(2700, 600, "2026-12-07", true);
    expect(p.projection).toBeCloseTo(2700);
    expect(p.workdaysLeft).toBe(21);
  });
  it("meta zero não quebra", () => {
    expect(paceFor(0, 0, "2026-12-07").onTrack).toBe(false);
  });
});

describe("apuração automática", () => {
  const types = [
    { id: "a", source: "phones_qty" },
    { id: "b", source: "acc_premium_revenue" },
    { id: "c", source: "manual" },
  ];
  const rows = [
    { user_id: "u1", entry_date: "2026-12-10", source: "phones", qty: 2, amount: 3000 },
    { user_id: "u1", entry_date: "2026-12-10", source: "acc_premium", qty: 1, amount: 250 },
  ];
  it("serviço fechado do vendedor vem da OS aberta pelo login dele", () => {
    const m = autoValueMap(
      [{ user_id: "v1", entry_date: "2026-12-10", source: "os_opened", qty: 3, amount: 450 }],
      [{ id: "q", source: "os_opened_qty" }, { id: "r", source: "os_opened_revenue" }],
    );
    expect(m.get("v1|q|2026-12-10")).toBe(3);
    expect(m.get("v1|r|2026-12-10")).toBe(450);
  });
  it("qty e faturamento vêm do campo certo, manual fica de fora", () => {
    const m = autoValueMap(rows, types);
    expect(m.get("u1|a|2026-12-10")).toBe(2);
    expect(m.get("u1|b|2026-12-10")).toBe(250);
    expect([...m.keys()].some((k) => k.includes("|c|"))).toBe(false);
  });
});

import { overallPct, patentFromPct } from "../lib/patent";
describe("patente pelo % da meta", () => {
  it("faixas", () => {
    expect(patentFromPct(50)).toBeNull();
    expect(patentFromPct(70)?.tier).toBe("bronze");
    expect(patentFromPct(100)?.tier).toBe("prata");
    expect(patentFromPct(125)?.tier).toBe("ouro");
    expect(patentFromPct(150)?.tier).toBe("diamante");
  });
  it("média geral, sem metas = 0", () => {
    expect(overallPct([100, 50])).toBe(75);
    expect(overallPct([])).toBe(0);
  });
});

import { driftSinceConfirmed } from "../lib/auto";
describe("driftSinceConfirmed", () => {
  it("avisa quando o sistema mudou depois da conferência", () => {
    expect(driftSinceConfirmed(3, 2)).toBe(-1);
    expect(driftSinceConfirmed(650, 700.5)).toBe(50.5);
  });
  it("não avisa quando é igual, manual ou sem apuração", () => {
    expect(driftSinceConfirmed(3, 3)).toBeNull();
    expect(driftSinceConfirmed(null, 3)).toBeNull();
    expect(driftSinceConfirmed(3, undefined)).toBeNull();
  });
});

import { missingDefaultTypes, sourceBase } from "../lib/auto";
describe("tipos padrão que faltam", () => {
  it("loja só com as faixas de celular: faltam todos os outros, inclusive troca", () => {
    const m = missingDefaultTypes([{ name: "Celulares vendidos no mês: faixa 10% (5 aparelhos)", source: "phones_qty", profile: "vendedor" }]);
    expect(m.some((d) => d.source === "devices_traded_qty")).toBe(true);
    expect(m.some((d) => d.name === "Aparelhos vendidos")).toBe(true);
  });
  it("comprados vale por perfil: técnico já tem, vendedor ainda não", () => {
    const m = missingDefaultTypes([{ name: "Aparelhos comprados para a loja", source: "devices_bought_qty", profile: "tecnico" }]);
    expect(m.filter((d) => d.source === "devices_bought_qty").map((d) => d.profile)).toEqual(["vendedor"]);
  });
  it("devices_traded_qty vira a fonte 'devices_traded' do detalhe", () => {
    expect(sourceBase("devices_traded_qty")).toBe("devices_traded");
  });
});
