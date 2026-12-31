// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({ eap: { data: [] as any[], error: null as any } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/integrations/supabase/client", () => {
  const builder = (rows: any[]) => {
    const b: any = new Proxy({}, { get(_t, p: string) {
      if (p === "then") return (res: any, rej: any) => Promise.resolve({ data: rows, error: null }).then(res, rej);
      return () => b;
    } });
    return b;
  };
  return { supabase: {
    from: () => builder([]),
    rpc: (name: string) => Promise.resolve(name === "my_eap_earnings" ? state.eap : { data: null, error: null }),
  } };
});

import MinhaComissao from "./MinhaComissao";

const linha = (over: any) => ({ store_id: "s1", event: "service_closed", event_date: "2026-12-10", ref: "iPhone 11", base: 500, mode: "percent", rule_value: 2, commission: 10, paid: false, source_id: "a", ...over });
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MinhaComissao /></QueryClientProvider>);

describe("Minha comissão: ganhos de serviços e negociações", () => {
  beforeEach(() => { cleanup(); state.eap = { data: [], error: null }; });

  it("mostra as OS fechadas item por item, com a regra aplicada e o total a receber", async () => {
    state.eap = { data: [linha({ source_id: "a", ref: "iPhone 11", base: 500, commission: 10 }), linha({ source_id: "b", ref: "Galaxy A54", base: 800, commission: 16, event_date: "2026-12-15" })], error: null };
    renderPage();
    await waitFor(() => expect(screen.getByText("Serviços e negociações")).toBeTruthy());
    expect(screen.getByText("Serviços fechados (OS)")).toBeTruthy();
    expect(screen.getByText("iPhone 11")).toBeTruthy();
    expect(screen.getByText("Galaxy A54")).toBeTruthy();
    expect(screen.getAllByText(/2% de R\$\s*500,00/).length).toBe(1);
    expect(screen.getAllByText(/26,00/).length).toBeGreaterThan(0); // 10 + 16
  });

  it("o que já foi pago aparece marcado e não entra no total a receber", async () => {
    state.eap = { data: [linha({ source_id: "a", commission: 10, paid: true }), linha({ source_id: "b", ref: "Galaxy A54", commission: 16 })], error: null };
    renderPage();
    await waitFor(() => expect(screen.getByText("Serviços e negociações")).toBeTruthy());
    expect(screen.getByText("pago")).toBeTruthy();
    expect(screen.getByText(/A receber:/).textContent).toMatch(/16,00/);
    expect(screen.getByText(/já pago:/).textContent).toMatch(/10,00/);
  });

  it("separa por tipo: desconto à vista e economia na troca", async () => {
    state.eap = { data: [linha({ event: "cash_discount_saving", ref: "Maria", base: 1127.56, rule_value: 10, commission: 112.76, source_id: "c" }), linha({ event: "trade_in_saving", ref: "iPhone 13 128GB", base: 200, rule_value: 35, commission: 70, source_id: "d" })], error: null };
    renderPage();
    await waitFor(() => expect(screen.getByText("Desconto à vista (juros mantido)")).toBeTruthy());
    expect(screen.getByText("Economia na compra do aparelho")).toBeTruthy();
  });

  it("sem ganhos o bloco não aparece", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Minha comissão")).toBeTruthy());
    expect(screen.queryByText("Serviços e negociações")).toBeNull();
  });

  it("se a função não existir no banco (erro), a página abre normalmente sem o bloco", async () => {
    state.eap = { data: null as any, error: { message: "function public.my_eap_earnings does not exist" } };
    renderPage();
    await waitFor(() => expect(screen.getByText("Minha comissão")).toBeTruthy());
    expect(screen.queryByText("Serviços e negociações")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
