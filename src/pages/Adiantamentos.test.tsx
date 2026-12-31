// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  owner: true,
  receipts: [] as any[],
  advances: [] as any[],
  rpcCalls: [] as { fn: string; args: any }[],
  rpcQueue: [] as { data: any; error: any }[],
}));

vi.mock("@/utils/advanceReceipt", () => ({ generateAdvanceReceiptPDF: async (d: any) => { state.receipts.push(d); } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "adm" }, userRole: "admin", activeStoreId: "s1" }) }));
vi.mock("@/hooks/features/agent/useIsAgentOwner", () => ({ useIsAgentOwner: () => ({ isAgentOwner: state.owner, loading: false }) }));
vi.mock("@/utils/imageOptimizer", () => ({ convertToWebP: async (f: File) => f, RECEIPT_IMAGE: {} }));
vi.mock("@/integrations/supabase/client", () => {
  const rows: Record<string, any[]> = {
    get employee_advances() { return state.advances; }, employee_advance_deductions: [],
    stores: [{ id: "s1", name: "Loja Um" }], member_stores: [{ user_id: "u1", store_id: "s1" }], profiles: [{ user_id: "u1", display_name: "Ana" }],
  };
  const builder = (table: string) => {
    const b: any = new Proxy({}, { get(_t, p: string) {
      if (p === "then") return (res: any, rej: any) => Promise.resolve({ data: rows[table] ?? [], error: null }).then(res, rej);
      return () => b;
    } });
    return b;
  };
  return { supabase: {
    from: (t: string) => builder(t),
    rpc: (fn: string, args: any) => { state.rpcCalls.push({ fn, args }); return Promise.resolve(state.rpcQueue.shift() ?? { data: "adv1", error: null }); },
    storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
  } };
});

import Adiantamentos from "./Adiantamentos";
import { isAdvanceCapBlock } from "@/lib/advances";

const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Adiantamentos /></QueryClientProvider>);

async function lancar(valor: string) {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: /Novo adiantamento/ }));
  const pessoa = await screen.findByLabelText("Colaborador");
  await waitFor(() => expect(screen.getByRole("option", { name: "Ana" })).toBeTruthy());
  fireEvent.change(pessoa, { target: { value: "u1" } });
  fireEvent.change(screen.getByLabelText("Valor"), { target: { value: valor } });
  fireEvent.click(screen.getByRole("button", { name: "Lançar adiantamento" }));
}
const creates = () => state.rpcCalls.filter((c) => c.fn === "create_employee_advance");

describe("teto do vale na tela de Adiantamentos", () => {
  let confirmSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { cleanup(); state.owner = true; state.receipts = []; state.advances = []; state.rpcCalls = []; state.rpcQueue = []; confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true); });
  afterEach(() => { confirmSpy.mockRestore(); });

  it("reconhece só os erros de teto do banco", () => {
    expect(isAdvanceCapBlock("ADVANCE_ABOVE_CAP: com este vale o saldo passa")).toBe(true);
    expect(isAdvanceCapBlock("ADVANCE_NO_CAP: sem teto")).toBe(true);
    expect(isAdvanceCapBlock("ADVANCE_NO_CAPITAL: outro")).toBe(false);
    expect(isAdvanceCapBlock("FORBIDDEN: apenas o dono libera vale acima do teto")).toBe(false);
    expect(isAdvanceCapBlock(null)).toBe(false);
  });

  it("vale dentro do teto: uma chamada só, sem pergunta", async () => {
    await lancar("100");
    await waitFor(() => expect(creates().length).toBe(1));
    expect(creates()[0].args.p_confirm_above_cap).toBeUndefined();
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("dono: passou do teto, aparece a pergunta e, confirmando, manda de novo liberando", async () => {
    state.rpcQueue = [{ data: null, error: { message: "ADVANCE_ABOVE_CAP: com este vale o saldo em aberto vai a R$ 1550.00 e o teto é R$ 1500.00." } }, { data: "adv1", error: null }];
    await lancar("2000");
    await waitFor(() => expect(creates().length).toBe(2));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(String(confirmSpy.mock.calls[0][0])).toMatch(/teto é R\$ 1500\.00/);
    expect(String(confirmSpy.mock.calls[0][0])).toMatch(/Liberar este vale mesmo assim\?/);
    expect(creates()[1].args.p_confirm_above_cap).toBe(true);
    expect(creates()[1].args.p_amount).toBe(2000);
  });

  it("dono: recusando a pergunta, o vale não é lançado", async () => {
    confirmSpy.mockReturnValue(false);
    state.rpcQueue = [{ data: null, error: { message: "ADVANCE_NO_CAP: esta pessoa não tem teto de vale cadastrado. Só o dono pode liberar o vale." } }];
    await lancar("100");
    await waitFor(() => expect(confirmSpy).toHaveBeenCalledTimes(1));
    expect(creates().length).toBe(1);
  });

  it("quem não é o dono só vê o aviso: nada de pergunta nem segunda tentativa", async () => {
    state.owner = false;
    const { toast } = await import("sonner");
    state.rpcQueue = [{ data: null, error: { message: "ADVANCE_ABOVE_CAP: este vale passa do teto da pessoa. Só o dono pode liberar o vale." } }];
    await lancar("100");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("este vale passa do teto da pessoa. Só o dono pode liberar o vale."));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(creates().length).toBe(1);
  });

  it("outro erro do banco não abre a pergunta do teto", async () => {
    const { toast } = await import("sonner");
    state.rpcQueue = [{ data: null, error: { message: "NO_OPEN_CASH_REGISTER: não há caixa aberto" } }];
    await lancar("100");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("não há caixa aberto"));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(creates().length).toBe(1);
  });

  it("lançar vale gera o recibo do vale", async () => {
    await lancar("100");
    await waitFor(() => expect(state.receipts.length).toBe(1));
    expect(state.receipts[0]).toMatchObject({ kind: "vale", amount: 100, storeName: "Loja Um", collaboratorName: "Ana", methodLabel: "Dinheiro" });
  });

  it("se o recibo falhar, o vale continua lançado e avisa", async () => {
    const mod = await import("@/utils/advanceReceipt");
    const spy = vi.spyOn(mod, "generateAdvanceReceiptPDF").mockRejectedValueOnce(new Error("pdf"));
    const { toast } = await import("sonner");
    await lancar("100");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/não consegui gerar o recibo/)));
    expect(creates().length).toBe(1);
    spy.mockRestore();
  });

  describe("devolução em dinheiro", () => {
    const vale = { id: "a1", store_id: "s1", user_id: "u1", amount: 300, advance_date: "2026-12-20", method: "pix", note: null, receipt_url: null, from_cash: false, status: "open", created_at: "2026-12-20T10:00:00Z" };
    const abrirPessoa = async () => { renderPage(); fireEvent.click(await screen.findByRole("button", { name: /Ana/ })); };
    let promptSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => { state.advances = [vale]; promptSpy = vi.spyOn(window, "prompt"); });
    afterEach(() => { promptSpy.mockRestore(); });

    it("chama return_advance_cash com o valor e gera o recibo da devolução", async () => {
      promptSpy.mockReturnValueOnce("100,00").mockReturnValueOnce("devolveu na mão");
      state.rpcQueue = [{ data: "d1", error: null }];
      await abrirPessoa();
      fireEvent.click(await screen.findByRole("button", { name: "Devolveu em dinheiro" }));
      await waitFor(() => expect(state.receipts.length).toBe(1));
      const call = state.rpcCalls.find((c) => c.fn === "return_advance_cash")!;
      expect(call.args).toEqual({ p_advance_id: "a1", p_amount: 100, p_note: "devolveu na mão" });
      expect(state.receipts[0]).toMatchObject({ kind: "devolucao", id: "d1", amount: 100, methodLabel: "Dinheiro", balance: 200 });
    });

    it("cancelar a pergunta não chama o banco", async () => {
      promptSpy.mockReturnValueOnce(null);
      await abrirPessoa();
      fireEvent.click(await screen.findByRole("button", { name: "Devolveu em dinheiro" }));
      await new Promise((r) => setTimeout(r, 30));
      expect(state.rpcCalls.find((c) => c.fn === "return_advance_cash")).toBeUndefined();
      expect(state.receipts.length).toBe(0);
    });

    it("erro do banco (sem Caixa aberto) mostra o aviso e não gera recibo", async () => {
      const { toast } = await import("sonner");
      promptSpy.mockReturnValueOnce("50").mockReturnValueOnce("");
      state.rpcQueue = [{ data: null, error: { message: "NO_OPEN_CASH_REGISTER: não há caixa aberto nesta loja para registrar a entrada" } }];
      await abrirPessoa();
      fireEvent.click(await screen.findByRole("button", { name: "Devolveu em dinheiro" }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("não há caixa aberto nesta loja para registrar a entrada"));
      expect(state.receipts.length).toBe(0);
    });

    it("botão Recibo do vale gera o recibo com o saldo atual", async () => {
      await abrirPessoa();
      fireEvent.click(await screen.findByRole("button", { name: "Recibo" }));
      await waitFor(() => expect(state.receipts.length).toBe(1));
      expect(state.receipts[0]).toMatchObject({ kind: "vale", id: "a1", amount: 300, balance: 300, methodLabel: "Pix" });
    });
  });
});
