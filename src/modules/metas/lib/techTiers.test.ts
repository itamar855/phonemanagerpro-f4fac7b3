import { describe, expect, it } from "vitest";
import { rewardText, techProgress, tiersError, type TechTier } from "./techTiers";

const t = (metric: TechTier["metric"], from_qty: number, bonus_amount: number, extra_percent: number): TechTier => ({ metric, from_qty, bonus_amount, extra_percent });
const tiers = [t("os_done", 20, 100, 0), t("os_done", 40, 250, 2), t("os_done", 60, 400, 3), t("os_opened", 10, 0, 1)];

describe("faixas dos técnicos", () => {
  it("abaixo da primeira faixa: sem faixa atual e falta o que resta", () => {
    const p = techProgress(tiers, "os_done", 8);
    expect(p.current).toBeNull();
    expect(p).toMatchObject({ missing: 12, from: 0, to: 20 });
    expect(p.fill).toBe(40);
  });
  it("vale a maior faixa atingida e a barra mede até a próxima", () => {
    const p = techProgress(tiers, "os_done", 45);
    expect(p.current?.from_qty).toBe(40);
    expect(p).toMatchObject({ missing: 15, from: 40, to: 60 });
    expect(Math.round(p.fill)).toBe(25);
  });
  it("chegou na quantidade exata: já está na faixa", () => {
    expect(techProgress(tiers, "os_done", 40).current?.from_qty).toBe(40);
  });
  it("faixa máxima: barra cheia e nada a alcançar", () => {
    expect(techProgress(tiers, "os_done", 99)).toMatchObject({ next: null, missing: 0, fill: 100 });
  });
  it("as métricas são independentes", () => {
    expect(techProgress(tiers, "os_opened", 12).current?.extra_percent).toBe(1);
    expect(techProgress(tiers, "os_opened", 12).next).toBeNull();
  });
  it("sem faixas cadastradas: barra vazia", () => {
    expect(techProgress([], "os_done", 5)).toMatchObject({ current: null, next: null, fill: 0 });
  });
  it("texto da recompensa", () => {
    expect(rewardText({ bonus_amount: 100, extra_percent: 0 })).toMatch(/^R\$\s100,00$/);
    expect(rewardText({ bonus_amount: 250, extra_percent: 2 })).toMatch(/\+ 2% do lucro$/);
    expect(rewardText({ bonus_amount: 0, extra_percent: 3 })).toBe("3% do lucro");
  });
  it("validação", () => {
    expect(tiersError([{ from_qty: 10, bonus_amount: 50, extra_percent: 0 }])).toBeNull();
    expect(tiersError([{ from_qty: 0, bonus_amount: 50, extra_percent: 0 }])).toMatch(/inteiro/);
    expect(tiersError([{ from_qty: 10, bonus_amount: 50, extra_percent: 0 }, { from_qty: 10, bonus_amount: 60, extra_percent: 0 }])).toMatch(/duas faixas/);
    expect(tiersError([{ from_qty: 10, bonus_amount: 0, extra_percent: 0 }])).toMatch(/sem recompensa/);
    expect(tiersError([{ from_qty: 10, bonus_amount: 0, extra_percent: 120 }])).toMatch(/entre 0 e 100/);
  });
});
