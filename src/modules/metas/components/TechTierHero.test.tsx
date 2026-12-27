// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TechTierHero } from "./TechTierHero";
import type { TechTier } from "../lib/techTiers";

afterEach(cleanup);
const tiers: TechTier[] = [
  { metric: "os_done", from_qty: 20, bonus_amount: 100, extra_percent: 0 },
  { metric: "os_done", from_qty: 40, bonus_amount: 250, extra_percent: 2 },
];

describe("faixa do técnico (tela)", () => {
  it("mostra a faixa atual, o que falta e a recompensa da próxima", () => {
    render(<TechTierHero tiers={tiers} metric="os_done" count={25} />);
    expect(screen.getByText("Próxima: 40")).toBeTruthy();
    expect(screen.getByText("15")).toBeTruthy();
    expect(screen.getByText(/Faixa de 20\+/)).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-label")).toBe("25 de 40 serviços para a próxima faixa");
  });
  it("sem faixas cadastradas não mostra nada", () => {
    const { container } = render(<TechTierHero tiers={[]} metric="os_done" count={5} />);
    expect(container.firstChild).toBeNull();
  });
  it("faixa máxima", () => {
    render(<TechTierHero tiers={tiers} metric="os_done" count={50} />);
    expect(screen.getByText("Faixa máxima!")).toBeTruthy();
  });
});
