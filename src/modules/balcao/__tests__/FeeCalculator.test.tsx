// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state: { data: Record<number, number>; isLoading: boolean } = { data: {}, isLoading: false };
vi.mock("@/hooks/features/commission/useCommission", () => ({ useCardRates: () => state }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { FeeCalculator } from "../components/FeeCalculator";

const setup = (canConfigure = true) => render(<MemoryRouter><FeeCalculator storeId="s1" canConfigure={canConfigure} /></MemoryRouter>);
afterEach(() => { cleanup(); state.data = {}; state.isLoading = false; });

describe("FeeCalculator", () => {
  it("sem taxas cadastradas avisa e o gerente vê o botão para cadastrar", () => {
    setup(true);
    expect(screen.getByText(/ainda não foram cadastradas/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /cadastrar as taxas/i }).getAttribute("href")).toBe("/metas/config/taxas");
  });

  it("sem taxas, quem não é gerente só recebe a orientação (sem botão)", () => {
    setup(false);
    expect(screen.queryByRole("link", { name: /cadastrar as taxas/i })).toBeNull();
    expect(screen.getByText(/peça ao dono ou gerente/i)).toBeTruthy();
  });

  it("carregando mostra o indicador", () => {
    state.isLoading = true;
    setup();
    expect(screen.getByRole("status", { name: /carregando taxas/i })).toBeTruthy();
  });

  it("com taxas pede o valor e depois lista as opções com total e o que a loja recebe", () => {
    state.data = { 1: 4.5, 12: 14.35 };
    setup();
    expect(screen.getByText(/digite um valor/i)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/quanto a loja quer receber/i), { target: { value: "3000" } });
    expect(screen.getByText("Pix ou dinheiro")).toBeTruthy();
    expect(screen.getByText("Cartão 1x")).toBeTruthy();
    expect(screen.getByText(/^12x de/)).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("trocar para 'Quanto sobra' muda o rótulo do campo e mantém o valor", () => {
    state.data = { 12: 14.35 };
    setup();
    fireEvent.change(screen.getByLabelText(/quanto a loja quer receber/i), { target: { value: "3510" } });
    fireEvent.click(screen.getByRole("radio", { name: /quanto sobra/i }));
    const field = screen.getByLabelText(/valor cobrado do cliente/i) as HTMLInputElement;
    expect(field.value).toMatch(/3\.510/);
    expect(screen.getByText(/3\.006,31/)).toBeTruthy();
  });

  it("copiar para o cliente envia só o que ele paga", async () => {
    state.data = { 12: 14.35 };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    setup();
    fireEvent.change(screen.getByLabelText(/quanto a loja quer receber/i), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: /copiar para o cliente/i }));
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledTimes(1);
    const text = writeText.mock.calls[0][0] as string;
    expect(text).toMatch(/À vista/);
    expect(text).not.toMatch(/taxa|recebe|%/i);
  });
});
