// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const state = { fee: 14.35 as number | null, rule: { mode: "percent", value: 50 } as { mode: string; value: number } | null };
vi.mock("@/hooks/features/commission/useCommission", () => ({
  useCashFee: () => ({ data: state.fee }),
  useCardRates: () => ({ data: { 3: 5.78, 6: 8.57, 10: 12.49, 12: 14.35 } }),
  useMyCommissionRule: () => ({ data: state.rule }),
}));
import { NegotiationCard, priceSteps } from "./NegotiationCard";

describe("card de negociação", () => {
  it("passos de preço vão da tabela até o limite", () => {
    const s = priceSteps(3510, 3000);
    expect(s[0]).toBe(3510);
    expect(s[s.length - 1]).toBe(3000);
    expect(s.length).toBeLessThanOrEqual(8);
    expect(priceSteps(3000, 3000)).toEqual([3000]);
  });
  it("mostra tabela com juros e limite sem juros", () => {
    render(<NegotiationCard storeId="s1" base={3000} final={3510} onPick={() => undefined} />);
    expect(screen.getByLabelText("Negociação").textContent).toMatch(/3\.510/);
    expect(screen.getByLabelText("Negociação").textContent).toMatch(/Limite/);
  });
  it("preço fechado 3.200 à vista: salva 200 e comissão de 50% = 100", () => {
    render(<NegotiationCard storeId="s1" base={3000} final={3200} onPick={() => undefined} />);
    fireEvent.click(screen.getByRole("radio", { name: "À vista" }));
    const t = screen.getByLabelText("Negociação").textContent ?? "";
    expect(t).toMatch(/Você salva\s*R\$\s?200/);
    expect(t).toMatch(/Sua comissão\s*R\$\s?100/);
  });
  it("6x mostra a parcela do valor fechado", () => {
    render(<NegotiationCard storeId="s1" base={3000} final={3300} onPick={() => undefined} />);
    fireEvent.click(screen.getByRole("radio", { name: "6x" }));
    expect(screen.getByLabelText("Negociação").textContent).toMatch(/6x de R\$\s?550/);
  });
  it("abaixo do limite avisa; clicar num preço chama onPick", () => {
    const pick = vi.fn();
    render(<NegotiationCard storeId="s1" base={3000} final={2900} onPick={pick} />);
    expect(screen.getByRole("alert").textContent).toMatch(/Abaixo do limite/);
    fireEvent.click(screen.getAllByRole("button", { pressed: false })[0]);
    expect(pick).toHaveBeenCalled();
  });
  it("sem regra (módulo desligado) não mostra comissão; sem taxa não mostra o card", () => {
    state.rule = null;
    const { rerender } = render(<NegotiationCard storeId="s1" base={3000} final={3200} onPick={() => undefined} />);
    expect(screen.getByLabelText("Negociação").textContent).not.toMatch(/Sua comissão/);
    state.fee = null;
    rerender(<NegotiationCard storeId="s1" base={3000} final={3200} onPick={() => undefined} />);
    expect(screen.queryByLabelText("Negociação")).toBeNull();
  });
});
