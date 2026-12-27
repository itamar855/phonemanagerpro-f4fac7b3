import { describe, expect, it, vi } from "vitest";
import { floorDecision } from "@/lib/savingCommission";

const registerPhoneSale = vi.fn();
vi.mock("@/lib/services/phoneSaleCheckout", () => ({ registerPhoneSale: (...a: unknown[]) => registerPhoneSale(...a) }));

import { approvalErrorMessage, approveSaleRequest, requestSaleApproval, type ApprovalRequest } from "./saleApproval";

const req = { id: "r1", store_id: "s1", product_id: "p1", requested_by: "gaby", offered_price: 1900, floor_price: 2000, status: "pending",
  payload: { form: { product_id: "p1", commission_percent: "10", sale_price: "1900" }, customer: null, customerSearch: "Maria" } } as unknown as ApprovalRequest;

describe("venda abaixo do valor sem juros", () => {
  it("vendedora vai para análise; admin, dono e gerente confirmam na hora; acima do limite é livre", () => {
    expect(floorDecision("vendedor", 2000, 1900, true)).toBe("analise");
    expect(floorDecision("admin", 2000, 1900, true)).toBe("confirmar");
    expect(floorDecision("dono", 2000, 1900, true)).toBe("confirmar");
    expect(floorDecision("gerente", 2000, 1900, true)).toBe("confirmar");
    expect(floorDecision("vendedor", 2000, 2000, true)).toBeNull();
    expect(floorDecision("vendedor", 2000, 1900, false)).toBeNull();
  });
});

describe("pedido de aprovação", () => {
  it("manda o formulário pelo RPC e traduz o erro do banco", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: "id1", error: null }).mockResolvedValueOnce({ data: null, error: { message: "PRODUCT_UNAVAILABLE: x" } });
    const form = { product_id: "p1" } as never;
    expect(await requestSaleApproval({ rpc }, { productId: "p1", offeredPrice: 1900, form, customer: null, customerSearch: "" })).toEqual({ ok: true, id: "id1" });
    expect(rpc).toHaveBeenCalledWith("request_sale_approval", expect.objectContaining({ p_product_id: "p1", p_offered_price: 1900 }));
    const bad = await requestSaleApproval({ rpc }, { productId: "p1", offeredPrice: 1900, form, customer: null, customerSearch: "" });
    expect(bad).toEqual({ ok: false, message: "O aparelho não está mais disponível no estoque." });
    expect(approvalErrorMessage("algo estranho")).toBe("algo estranho");
  });

  it("aprovar grava no nome da vendedora, com comissão zerada para o banco recalcular, e marca o pedido", async () => {
    registerPhoneSale.mockResolvedValueOnce({ ok: true, sale: { id: "sale1" } });
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const r = await approveSaleRequest(req, { approverId: "dono", product: { name: "iPhone", store_id: "s1" }, bankAccounts: [], pricing: null, db: { rpc }, deps: { createCashEntry: vi.fn(), afterSale: vi.fn() } });
    expect(r.ok).toBe(true);
    const input = registerPhoneSale.mock.calls[0][0];
    expect(input.userId).toBe("dono");
    expect(input.approval).toEqual({ sellerId: "gaby" });
    expect(input.form.commission_percent).toBe("0");
    expect(rpc).toHaveBeenCalledWith("finish_sale_approval", { p_id: "r1", p_sale_id: "sale1" });
  });

  it("se a venda falhar, o pedido não é marcado como aprovado", async () => {
    registerPhoneSale.mockResolvedValueOnce({ ok: false, message: "Erro ao baixar produto" });
    const rpc = vi.fn();
    const r = await approveSaleRequest(req, { approverId: "dono", product: { name: "iPhone", store_id: "s1" }, bankAccounts: [], pricing: null, db: { rpc }, deps: { createCashEntry: vi.fn(), afterSale: vi.fn() } });
    expect(r).toEqual({ ok: false, message: "Erro ao baixar produto" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("aprovação com formulário revisado", () => {
  it("usa o formulário de quem aprova no lugar do enviado pela vendedora", async () => {
    registerPhoneSale.mockResolvedValue({ ok: false, message: "parou" });
    const req: any = { id: "r1", requested_by: "u2", payload: { customer: null, customerSearch: "", form: { sale_price: "3000", discount: "0" } } };
    await approveSaleRequest(req, { approverId: "adm", product: { name: "x", store_id: "s" } as any, bankAccounts: [], pricing: null, db: {}, deps: {} as any, form: { sale_price: "2800", discount: "0" } as any });
    const sent = registerPhoneSale.mock.calls.at(-1)![0];
    expect(sent.form.sale_price).toBe("2800");
    expect(sent.form.commission_percent).toBe("0");
    expect(sent.approval).toEqual({ sellerId: "u2" });
  });
});
