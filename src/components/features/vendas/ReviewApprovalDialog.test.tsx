// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ in: () => Promise.resolve({ data: [{ id: "ev1", offer_max: 5000 }] }) }) }) },
}));

import { ReviewApprovalDialog } from "./ReviewApprovalDialog";

afterEach(cleanup);
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const product = { id: "p1", name: "iPhone 17", store_id: "s1", cost_price: 7200 };
const req: any = {
  id: "r1", store_id: "s1", product_id: "p1", requested_by: "u2", offered_price: 7900, floor_price: 8300, status: "pending",
  payload: { customer: null, customerSearch: "", form: {
    product_id: "p1", sale_price: "8300", discount: "400", has_trade_in: true, payment_cash: "", payment_card: "", payment_pix: "2700",
    commission_percent: "0", warranty_days: "90", installments: "1", destination_account_id: "", retro_date: "", notes: "",
    trade_in_devices: [{ name: "iPhone 16 Pro Max", value: "5200", evaluation_id: "ev1" }],
  } },
};

describe("revisar e aprovar", () => {
  it("mostra o pedido como veio e aprova com o formulário revisado (valor da troca corrigido)", async () => {
    const onConfirm = vi.fn();
    render(<ReviewApprovalDialog req={req} product={product} productName="iPhone 17" open onOpenChange={() => undefined} onConfirm={onConfirm} />);
    const btn = () => screen.getByRole("button", { name: /Aprovar por/ }) as HTMLButtonElement;
    expect(btn().textContent).toMatch(/7\.900,00/);
    expect(btn().disabled).toBe(false);
    // dono corrige o que foi pago pelo aparelho do cliente: 5.200 → 5.000 (falta 200 nos pagamentos)
    fireEvent.change(await screen.findByLabelText(/iPhone 16 Pro Max/), { target: { value: "5000" } });
    expect(btn().disabled).toBe(true);
    expect(screen.getByText(/Falta/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Colocar o resto no PIX/ }));
    expect(btn().disabled).toBe(false);
    fireEvent.click(btn());
    const sent = onConfirm.mock.calls[0][0];
    expect(sent.trade_in_devices[0].value).toBe("5000");
    expect(sent.payment_pix).toBe("2900");
    expect(sent.sale_price).toBe("8300");
  });
  it("avisa quando o valor pago pelo aparelho passa do teto da avaliação", async () => {
    render(<ReviewApprovalDialog req={req} product={product} productName="iPhone 17" open onOpenChange={() => undefined} onConfirm={() => undefined} />);
    fireEvent.change(await screen.findByLabelText(/iPhone 16 Pro Max/), { target: { value: "5200" } });
    expect(await screen.findByText(/Acima do teto/)).toBeTruthy();
  });
});
