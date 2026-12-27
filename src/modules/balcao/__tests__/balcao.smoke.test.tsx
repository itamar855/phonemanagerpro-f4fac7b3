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

describe("Balcão (fumaça)", () => {
  it("começa no cliente e dá para pular", async () => {
    open();
    expect(await screen.findByText("Quem é o cliente?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Pular e continuar/ }));
    expect(await screen.findByText("O que o cliente quer?")).toBeTruthy();
    expect(screen.getByText("Cliente não identificado", { exact: false })).toBeTruthy();
  });

  it("avaliar abre o simulador com o cliente escolhido e a troca segue para a venda", async () => {
    open();
    fireEvent.change(await screen.findByLabelText("Buscar cliente"), { target: { value: "ana" } });
    fireEvent.click(await screen.findByRole("option", { name: /Ana Paula/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Continuar/ }));
    fireEvent.click(await screen.findByText("Avaliar o aparelho dele"));
    expect(await screen.findByText("SIMULADOR cliente=Ana Paula")).toBeTruthy();
    fireEvent.click(screen.getByText("usar na venda"));
    expect(await screen.findByText(/Aparelho do cliente na troca/)).toBeTruthy();
    expect(screen.getByText("iPhone 11 64 GB")).toBeTruthy();
    // a venda abre em passos: o botão de registrar só aparece no último
    expect(screen.getByText(/Passo 1 de 6/)).toBeTruthy();
  });

  it("vender direto abre o formulário sem troca e o PDV continua separado", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Pular e continuar/ }));
    expect(screen.getByRole("link", { name: /PDV/ })).toBeTruthy();
    fireEvent.click(screen.getByText("Vender um aparelho"));
    await waitFor(() => expect(screen.getByText(/Passo 1 de 6/)).toBeTruthy());
    expect(screen.queryByText(/Aparelho do cliente na troca/)).toBeNull();
  });

  it("sem acesso e sem loja escolhida mostram aviso", () => {
    auth.userRole = "vendedor"; auth.userPermissions = {};
    open();
    expect(screen.getByText("Sem acesso ao Balcão")).toBeTruthy();
    auth.userRole = "admin"; auth.activeStoreId = "all";
    cleanup(); open();
    expect(screen.getByText("Escolha uma loja")).toBeTruthy();
    auth.activeStoreId = "s1";
  });
  it("permissão Balcão libera o vendedor; sem Balcão e sem Vendas, bloqueia", async () => {
    Object.assign(auth, { userRole: "vendedor", userPermissions: { balcao: true } });
    open();
    expect(await screen.findByText("Quem é o cliente?")).toBeTruthy();
    cleanup();
    Object.assign(auth, { userRole: "vendedor", userPermissions: { os: true } });
    open();
    expect(await screen.findByText("Sem acesso ao Balcão")).toBeTruthy();
    Object.assign(auth, { userRole: "admin", userPermissions: {} });
  });
});
