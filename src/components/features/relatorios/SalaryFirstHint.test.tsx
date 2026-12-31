// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  prof: { data: { base_salary: 1500, active: true } as any, error: null as any },
  pays: { data: [] as any[], error: null as any },
}));
vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const b: any = new Proxy({}, { get(_t, p: string) {
      if (p === "maybeSingle") return () => Promise.resolve(state.prof);
      if (p === "then") return (res: any, rej: any) => Promise.resolve(table === "salary_payments" ? state.pays : { data: [], error: null }).then(res, rej);
      return () => b;
    } });
    return b;
  };
  return { supabase: { from: (t: string) => builder(t) } };
});

import { SalaryFirstHint } from "./SalaryFirstHint";
import { monthOf } from "@/lib/payroll";

const renderHint = (over: Partial<{ advanceOpen: number; commission: number }> = {}) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <SalaryFirstHint userId="u1" storeId="s1" month="2026-12" advanceOpen={over.advanceOpen ?? 400} commission={over.commission ?? 300} />
  </QueryClientProvider>,
);

describe("Aviso: vale desconta primeiro do salário", () => {
  beforeEach(() => { cleanup(); state.prof = { data: { base_salary: 1500, active: true }, error: null }; state.pays = { data: [], error: null }; });

  it("salário do mês ainda não pago e vale coberto pelo salário: avisa e aponta para Pagamentos", async () => {
    renderHint();
    const box = await screen.findByTestId("salary-first-hint");
    expect(box.textContent).toMatch(/ainda não foi pago/);
    expect(box.textContent).toMatch(/1\.500,00/);
    expect(box.textContent).toMatch(/salário cobre o vale inteiro/);
    expect(box.querySelector("a")?.getAttribute("href")).toBe("/pagamentos");
  });

  it("salário não cobre o vale: diz quanto precisaria sair da comissão", async () => {
    state.prof = { data: { base_salary: 300, active: true }, error: null };
    renderHint({ advanceOpen: 700, commission: 500 });
    const box = await screen.findByTestId("salary-first-hint");
    expect(box.textContent).toMatch(/400,00 precisariam sair da comissão/);
  });

  it.each([
    ["salário já pago no mês", () => { state.pays = { data: [{ id: "p1" }], error: null }; }, {}],
    ["pessoa sem cadastro de salário (ou não é o dono)", () => { state.prof = { data: null, error: null }; }, {}],
    ["só comissão (sem salário)", () => { state.prof = { data: { base_salary: null, active: true }, error: null }; }, {}],
    ["inativo na folha", () => { state.prof = { data: { base_salary: 1500, active: false }, error: null }; }, {}],
    ["erro na consulta", () => { state.prof = { data: null, error: { message: "denied" } }; }, {}],
    ["sem vale em aberto", () => {}, { advanceOpen: 0 }],
  ])("não aparece: %s", async (_nome, setup, props) => {
    setup();
    renderHint(props as any);
    await new Promise((r) => setTimeout(r, 50));
    await waitFor(() => expect(screen.queryByTestId("salary-first-hint")).toBeNull());
  });

  it("mês da data do período", () => {
    expect(monthOf("2026-12-31")).toBe("2026-12");
    expect(monthOf("")).toBe("");
    expect(monthOf("lixo")).toBe("");
  });
});
