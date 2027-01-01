// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  owner: true,
  tables: {} as Record<string, { data: any[]; error: any }>,
  commission: { data: [] as any[], isLoading: false, isError: false, error: null as any },
  rpcCalls: [] as { fn: string; args: any }[],
  rpcResult: { data: "pid" as any, error: null as any },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const receipt = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock("@/utils/salaryReceipt", async (orig) => ({ ...(await orig<typeof import("@/utils/salaryReceipt")>()), generateSalaryReceiptPDF: async (d: any) => { receipt.calls.push(d); } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" }, activeStoreId: "s1" }) }));
vi.mock("@/hooks/features/agent/useIsAgentOwner", () => ({ useIsAgentOwner: () => ({ isAgentOwner: state.owner, loading: false }) }));
vi.mock("@/hooks/features/agent/useAgentCommission", () => ({ useAgentCommission: () => state.commission }));
vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const b: any = new Proxy({}, { get(_t, p: string) {
      if (p === "then") return (res: any, rej: any) => Promise.resolve(state.tables[table] ?? { data: [], error: null }).then(res, rej);
      return () => b;
    } });
    return b;
  };
  return { supabase: {
    from: (t: string) => builder(t),
    rpc: (fn: string, args: any) => { state.rpcCalls.push({ fn, args }); return Promise.resolve(state.rpcResult); },
  } };
});

import Pagamentos from "./Pagamentos";

function Where() { const l = useLocation(); return <div data-testid="onde">{l.pathname + l.search}</div>; }

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/pagamentos"]}>
      <Routes><Route path="/pagamentos" element={<Pagamentos />} /><Route path="/" element={<div>INICIO</div>} /><Route path="/relatorios" element={<Where />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

function seed() {
  state.tables = {
    stores: { data: [{ id: "s1", name: "Loja Um" }], error: null },
    member_stores: { data: [{ user_id: "owner" }, { user_id: "u1" }, { user_id: "u2" }, { user_id: "u3" }], error: null },
    profiles: { data: [{ user_id: "u1", display_name: "Ana" }, { user_id: "u2", display_name: "Bruno" }, { user_id: "u3", display_name: "Carla" }], error: null },
    employee_pay_profiles: { data: [{ user_id: "u1", base_salary: 1500, advance_cap: null, pay_day: 5, active: true }, { user_id: "u2", base_salary: null, advance_cap: null, pay_day: null, active: true }], error: null },
    salary_payments: { data: [], error: null },
    store_bank_accounts: { data: [{ id: "a1", bank_name: "Banco Um", account_type: "corrente", is_cashbox: false }, { id: "cx", bank_name: "Caixa da loja", account_type: null, is_cashbox: true }], error: null },
  };
  state.commission = { data: [{ userId: "u1", toPay: 300, blocked: 0, advanceBalance: 400 }, { userId: "u2", toPay: 600, blocked: 0, advanceBalance: 200 }], isLoading: false, isError: false, error: null };
}

describe("Pagamentos (só o dono)", () => {
  beforeEach(() => { cleanup(); state.owner = true; receipt.calls = []; state.rpcCalls = []; state.rpcResult = { data: "pid", error: null }; seed(); });

  it("quem não é o dono volta para o início e não vê nada de salário", async () => {
    state.owner = false;
    renderPage();
    await waitFor(() => expect(screen.getByText("INICIO")).toBeTruthy());
    expect(screen.queryByText("Pagamentos")).toBeNull();
  });

  it("mostra uma pessoa por cartão, sem o próprio dono, com o desconto do vale e o líquido", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByLabelText("Pagamento de Ana")).toBeTruthy());
    expect(screen.queryByLabelText("Pagamento de owner")).toBeNull();
    const ana = screen.getByLabelText("Pagamento de Ana");
    expect(ana.textContent).toMatch(/Salário a pagar/);
    expect(ana.textContent).toMatch(/1\.500,00/);       // salário base
    expect(ana.textContent).toMatch(/Vale descontado do salário/);
    expect(ana.textContent).toMatch(/1\.400,00/);       // líquido: 1.500 - 400 + 300
    const bruno = screen.getByLabelText("Pagamento de Bruno");
    expect(bruno.textContent).toMatch(/Só comissão/);
    expect(bruno.textContent).toMatch(/Vale descontado da comissão/);
    expect(bruno.textContent).toMatch(/400,00/);        // 600 - 200
    expect(screen.getByLabelText("Pagamento de Carla").textContent).toMatch(/Sem cadastro de salário/);
  });

  it("mostra os totais do mês", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Salários a pagar")).toBeTruthy());
    expect(screen.getByText("Salários a pagar").parentElement!.textContent).toMatch(/1\.500,00/);
    expect(screen.getByText("Vales em aberto").parentElement!.textContent).toMatch(/600,00/);
  });

  it("salário pago no mês aparece como pago e sem desconto a sugerir", async () => {
    state.tables.salary_payments = { data: [{ id: "p1", user_id: "u1", competence: `${new Date().toISOString().slice(0, 7)}-01`, gross_amount: 1500, advance_discount: 400, net_amount: 1100, status: "paid", paid_at: "2026-12-05T12:00:00Z" }], error: null };
    state.commission = { data: [{ userId: "u1", toPay: 300, blocked: 0, advanceBalance: 0 }], isLoading: false, isError: false, error: null };
    renderPage();
    await waitFor(() => expect(screen.getByLabelText("Pagamento de Ana")).toBeTruthy());
    const ana = screen.getByLabelText("Pagamento de Ana");
    expect(ana.textContent).toMatch(/Salário pago/);
    expect(ana.textContent).toMatch(/1\.100,00/);
  });

  it("editar o salário chama a função do banco com os valores digitados", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByLabelText("Pagamento de Carla")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Editar salário de Carla" }));
    const campo = await screen.findByLabelText("Salário base (por mês)");
    fireEvent.change(campo, { target: { value: "2000" } });
    fireEvent.change(screen.getByLabelText("Dia do pagamento"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(state.rpcCalls.some((c) => c.fn === "set_employee_pay_profile")).toBe(true));
    const call = state.rpcCalls.find((c) => c.fn === "set_employee_pay_profile")!;
    expect(call.args).toMatchObject({ p_store_id: "s1", p_user_id: "u3", p_base_salary: 2000, p_advance_cap: null, p_pay_day: 10, p_active: true });
  });

  it("erro do banco ao salvar aparece e não fecha a janela", async () => {
    state.rpcResult = { data: null, error: { message: "FORBIDDEN: apenas o dono cadastra salário" } };
    const { toast } = await import("sonner");
    renderPage();
    await waitFor(() => expect(screen.getByLabelText("Pagamento de Carla")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Editar salário de Carla" }));
    fireEvent.change(await screen.findByLabelText("Salário base (por mês)"), { target: { value: "2000" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("apenas o dono cadastra salário"));
    expect(screen.getByLabelText("Salário base (por mês)")).toBeTruthy();
  });

  it("pagar salário: abre com o vale sugerido, paga pela função do banco e gera o recibo", async () => {
    state.rpcResult = { data: { salary_payment_id: "pay1", gross_amount: 1500, advance_discount: 400, net_amount: 1100 }, error: null };
    renderPage();
    await waitFor(() => expect(screen.getByLabelText("Pagamento de Ana")).toBeTruthy());
    fireEvent.click(screen.getAllByRole("button", { name: /Pagar salário/ })[0]);
    expect(await screen.findByText("Pagar salário de Ana")).toBeTruthy();
    const resumo = screen.getByLabelText("Resumo do pagamento");
    expect(resumo.textContent).toMatch(/1\.100,00/);
    await waitFor(() => expect((screen.getByLabelText("Conta de origem") as HTMLSelectElement).value).toBe("a1"));
    expect(screen.queryByText(/Caixa da loja/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Pagar R\$/ }));
    await waitFor(() => expect(state.rpcCalls.some((c) => c.fn === "pay_salary")).toBe(true));
    const call = state.rpcCalls.find((c) => c.fn === "pay_salary")!;
    expect(call.args.p_payload).toMatchObject({ store_id: "s1", user_id: "u1", amount: 1500, advance_discount: 400, payment_method: "pix", source_account_id: "a1" });
    expect(call.args.p_payload.competence).toMatch(/^\d{4}-\d{2}-01$/);
    await waitFor(() => expect(receipt.calls.length).toBe(1));
    expect(receipt.calls[0]).toMatchObject({ paymentId: "pay1", grossAmount: 1500, advanceDiscount: 400, netAmount: 1100, collaboratorName: "Ana" });
  });

  it("pagar salário: desconto acima do vale trava o botão", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByLabelText("Pagamento de Ana")).toBeTruthy());
    fireEvent.click(screen.getAllByRole("button", { name: /Pagar salário/ })[0]);
    fireEvent.change(await screen.findByLabelText(/Desconto do vale/), { target: { value: "900" } });
    expect(screen.getByText(/passa do vale em aberto/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Pagar R\$/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(state.rpcCalls.some((c) => c.fn === "pay_salary")).toBe(false);
  });

  it("pagar salário: erro do banco aparece e a janela continua aberta", async () => {
    state.rpcResult = { data: null, error: { message: "SALARY_ALREADY_PAID: o salário de 12/2026 já foi pago" } };
    const { toast } = await import("sonner");
    renderPage();
    await waitFor(() => expect(screen.getByLabelText("Pagamento de Ana")).toBeTruthy());
    fireEvent.click(screen.getAllByRole("button", { name: /Pagar salário/ })[0]);
    await screen.findByText("Pagar salário de Ana");
    await waitFor(() => expect((screen.getByLabelText("Conta de origem") as HTMLSelectElement).value).toBe("a1"));
    fireEvent.click(screen.getByRole("button", { name: /Pagar R\$/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("o salário de 12/2026 já foi pago"));
    expect(receipt.calls.length).toBe(0);
    expect(screen.getByText("Pagar salário de Ana")).toBeTruthy();
  });

  const pagoAna = () => {
    state.tables.salary_payments = { data: [{ id: "pay1", user_id: "u1", competence: `${new Date().toISOString().slice(0, 7)}-01`, gross_amount: 1500, advance_discount: 400, net_amount: 1100, payment_method: "pix", status: "paid", paid_at: "2026-12-05T12:00:00Z" }], error: null };
    state.commission = { data: [{ userId: "u1", toPay: 300, blocked: 0, advanceBalance: 0 }], isLoading: false, isError: false, error: null };
  };

  it("salário pago: o cartão oferece Recibo e Anular, e não oferece pagar de novo", async () => {
    pagoAna();
    renderPage();
    await waitFor(() => expect(screen.getByLabelText("Pagamento de Ana")).toBeTruthy());
    const ana = screen.getByLabelText("Pagamento de Ana");
    expect(ana.textContent).not.toMatch(/Pagar salário/);
    fireEvent.click(screen.getByRole("button", { name: "Recibo do salário de Ana" }));
    await waitFor(() => expect(receipt.calls.length).toBe(1));
    expect(receipt.calls[0]).toMatchObject({ paymentId: "pay1", grossAmount: 1500, advanceDiscount: 400, netAmount: 1100, method: "pix" });
  });

  it("anular: pede o motivo e chama a função do banco com o id do pagamento", async () => {
    pagoAna();
    state.rpcResult = { data: { success: true }, error: null };
    const { toast } = await import("sonner");
    renderPage();
    await waitFor(() => expect(screen.getByLabelText("Pagamento de Ana")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Anular salário de Ana" }));
    await screen.findByText("Anular salário de Ana");
    fireEvent.click(screen.getByRole("button", { name: "Anular pagamento" }));
    expect(toast.error).toHaveBeenCalledWith("Diga o motivo da anulação.");
    expect(state.rpcCalls.some((c) => c.fn === "cancel_salary_payment")).toBe(false);
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "valor errado" } });
    fireEvent.click(screen.getByRole("button", { name: "Anular pagamento" }));
    await waitFor(() => expect(state.rpcCalls.some((c) => c.fn === "cancel_salary_payment")).toBe(true));
    expect(state.rpcCalls.find((c) => c.fn === "cancel_salary_payment")!.args).toEqual({ p_id: "pay1", p_reason: "valor errado" });
  });

  it("falha ao carregar mostra o aviso", async () => {
    state.tables.employee_pay_profiles = { data: [], error: { message: "permission denied" } };
    renderPage();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/permission denied/));
  });
  it("botão Pagar comissão leva para Relatórios > Comissões com o técnico e a loja, só para quem tem comissão a pagar", async () => {
    renderPage();
    const btn = await screen.findByRole("button", { name: "Pagar comissão de Bruno" });
    expect(screen.queryByRole("button", { name: "Pagar comissão de Carla" })).toBeNull();
    fireEvent.click(btn);
    const where = (await screen.findByTestId("onde")).textContent ?? "";
    expect(where).toContain("/relatorios?");
    expect(where).toContain("tab=comissoes");
    expect(where).toContain("pagar=u2");
    expect(where).toContain("loja=s1");
  });
});
