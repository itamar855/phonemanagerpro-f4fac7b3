// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as any).ResizeObserver = RO;
(globalThis as any).HTMLElement.prototype.scrollIntoView = () => {};
(globalThis as any).HTMLElement.prototype.hasPointerCapture = () => false;

const auth: any = { user: { id: "u1", email: "a@b.c" }, userRole: "admin", userPermissions: {}, activeStoreId: "s1" };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: any = new Proxy({}, { get: (_t, k) => (k === "then" ? (res: any) => res({ data: [], error: null }) : () => chain) });
  return { supabase: { from: () => chain } };
});
vi.mock("@/utils/webhookSender", () => ({ triggerWebhook: vi.fn() }));
vi.mock("@/utils/auditLogger", () => ({ logAction: vi.fn() }));
vi.mock("../../troca/hooks/useTroca", () => ({ useTrocaStore: () => ({ stores: [{ id: "s1", name: "Loja", label: "Vila" }], storeId: "s1", pick: vi.fn(), loading: false }) }));
vi.mock("../../troca/pages/SimuladorPage", () => ({
  default: ({ embedded }: any) => (
    <div>
      <p>SIMULADOR cliente={embedded.customer?.name ?? "nenhum"}</p>
      <button onClick={() => embedded.onUseInSale({ evaluationId: "e1", name: "iPhone 11 64 GB", brand: "Apple", model: "iPhone 11", imei: "1", value: 1500, customerName: "Ana", customerId: "c1" })}>usar na venda</button>
    </div>
  ),
}));
const vendas = {
  products: [{ id: "p1", name: "iPhone 14", status: "in_stock", store_id: "s1", cost_price: 2000, sale_price: 3000, brand: "Apple", model: "14", product_type: "celular" }],
  stores: [{ id: "s1", name: "Loja" }], profiles: [], bankAccounts: [], loading: false, setLoading: vi.fn(), fetchData: vi.fn(),
  customers: [{ id: "c1", name: "Ana Paula", phone: "87999", cpf: null, address: null, email: null }], setCustomers: vi.fn(),
  currentUserCommissionPercent: "10",
};
vi.mock("@/hooks/features/vendas/useVendas", () => ({ useVendas: () => vendas }));

import BalcaoModule from "../index";

afterEach(cleanup);
const open = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><BalcaoModule /></MemoryRouter></QueryClientProvider>);

describe("Balcão: aba da calculadora de taxas", () => {
  it("alterna para a calculadora sem perder o atendimento em andamento", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Pular e continuar/ }));
    expect(await screen.findByText("O que o cliente quer?")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Calculadora de taxas/ }));
    expect(await screen.findByRole("heading", { name: /Calculadora de taxas/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Calculadora de taxas/ }).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(screen.getByRole("tab", { name: /Atendimento/ }));
    expect(screen.getByText("O que o cliente quer?")).toBeTruthy(); // continua no mesmo passo
    expect(screen.queryByRole("heading", { name: /Calculadora de taxas/ })).toBeNull();
  });
});
