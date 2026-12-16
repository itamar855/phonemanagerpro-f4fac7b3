// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as any).ResizeObserver = RO;

const auth: any = { user: { id: "u1" }, userRole: "vendedor", userPermissions: { vendas: true }, activeStoreId: "s1" };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));

const rows: any[] = [
  { id: "1", store_id: "s1", created_by: "u1", item: "iPhone 13 128GB", category: "aparelho", quantity: 1, customer_name: "Maria Souza", customer_phone: "11988887777", notify_customer: true, notes: "preto", status: "pending", created_at: "2026-12-10T12:00:00Z" },
  { id: "2", store_id: "s1", created_by: "u2", item: "iphone 13 128gb", category: "aparelho", quantity: 2, customer_name: null, customer_phone: null, notify_customer: true, notes: null, status: "pending", created_at: "2026-12-11T12:00:00Z" },
  { id: "3", store_id: "s1", created_by: "u1", item: "Capa S23", category: "acessorio", quantity: 1, customer_name: "Ana", customer_phone: "11977776666", notify_customer: true, notes: null, status: "arrived", created_at: "2026-12-12T12:00:00Z" },
];
const created: any[] = [];
vi.mock("../api/pedidos", () => ({
  listRequests: vi.fn(async () => rows),
  createRequest: vi.fn(async (input: any) => { created.push(input); }),
  setStatus: vi.fn(async () => {}),
  deleteRequest: vi.fn(async () => {}),
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain: any = new Proxy({}, { get: (_t, k) => (k === "then" ? (res: any) => res({ data: [{ id: "s1", name: "Restaura Vila" }], error: null }) : () => chain) });
  return { supabase: { from: () => chain } };
});

import PedidosModule from "../index";

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><PedidosModule /></QueryClientProvider>);
}

afterEach(() => { cleanup(); created.length = 0; auth.userRole = "vendedor"; auth.userPermissions = { vendas: true }; });

describe("Pedidos (tela)", () => {
  it("sem permissão mostra o aviso", () => {
    auth.userPermissions = { estoque: true };
    mount();
    expect(screen.getByText("Sem acesso aos Pedidos")).toBeTruthy();
  });

  it("registra um pedido e limpa o campo", async () => {
    mount();
    const item = (await screen.findByLabelText("O que o cliente procurou?")) as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: "Registrar pedido" }));
    expect(await screen.findByRole("alert")).toBeTruthy(); // item vazio
    fireEvent.change(item, { target: { value: "Capa S23 preta" } });
    fireEvent.click(screen.getByRole("button", { name: "Aumentar quantidade" }));
    fireEvent.click(screen.getByRole("button", { name: "Registrar pedido" }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ store_id: "s1", item: "Capa S23 preta", quantity: 2, category: "aparelho", notify_customer: true });
    await waitFor(() => expect(item.value).toBe(""));
  });

  it("a lista junta o mesmo produto e mostra o total", async () => {
    mount();
    fireEvent.click(screen.getByRole("tab", { name: /Lista/ }));
    expect(await screen.findByText(/iphone 13 128gb/i)).toBeTruthy();
    expect(screen.getByLabelText("3 unidades")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Copiar lista de compra/ })).toBeTruthy();
  });

  it("quem chegou ganha o botão de avisar no WhatsApp", async () => {
    mount();
    fireEvent.click(screen.getByRole("tab", { name: /Lista/ }));
    fireEvent.click(await screen.findByRole("tab", { name: /Chegou/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Capa S23/ }));
    const link = (await screen.findByRole("link", { name: /Avisar no WhatsApp/ })) as HTMLAnchorElement;
    expect(link.href).toContain("https://wa.me/5511977776666");
  });
});
