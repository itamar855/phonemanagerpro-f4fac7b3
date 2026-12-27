// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.fn(async () => ({ error: null }));
const rows: any[] = [{ id: "l1", user_id: "t1", total_amount: 400, tech_amount: 200, store_amount: 200, description: "tela quebrou", created_at: "2026-12-20", advance_id: "a1" }];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...(a as [])),
    from: (t: string) => ({ select: () => ({ eq: () => ({ order: async () => ({ data: t === "technician_losses" ? rows : [], error: null }) }), in: async () => ({ data: [{ id: "a1", status: "open" }], error: null }) }) }),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { OSLossSection } from "./OSLossSection";
afterEach(() => { cleanup(); rpc.mockClear(); });
const wrap = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <OSLossSection orderId="os1" orderNumber={123} technicianId="t1" completedBy={null} profileMap={new Map([["t1", "Daniel Maycon"], ["t2", "Rafael"]])} />
  </QueryClientProvider>,
);

describe("prejuízo do técnico na OS", () => {
  it("mostra o prejuízo lançado com a divisão 50/50", async () => {
    wrap();
    expect(await screen.findByText("tela quebrou")).toBeTruthy();
    expect(screen.getByText(/Técnico/, { selector: "p" }).textContent).toMatch(/200,00.*200,00/);
  });
  it("lança com a divisão calculada e chama o banco com os dados certos", async () => {
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Lançar prejuízo" }));
    fireEvent.change(screen.getByLabelText("Valor total do prejuízo (R$)"), { target: { value: "150,50" } });
    fireEvent.change(screen.getByLabelText("O que aconteceu"), { target: { value: "caiu no balcão" } });
    expect(screen.getByLabelText("Divisão do prejuízo").textContent).toMatch(/75,25.*75,25/);
    fireEvent.click(screen.getAllByRole("button", { name: "Lançar prejuízo" }).at(-1) as HTMLElement);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("register_technician_loss", { p_service_order_id: "os1", p_user_id: "t1", p_total: 150.5, p_description: "caiu no balcão" }));
  });
  it("não deixa lançar sem valor ou sem descrição", async () => {
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Lançar prejuízo" }));
    const confirm = screen.getAllByRole("button", { name: "Lançar prejuízo" }).at(-1) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
  });
});
