// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, userRole: "vendedor" }) }));
vi.mock("@/hooks/features/commission/useCommission", () => ({
  useCardRates: () => ({ data: {} }), useCashFee: () => ({ data: null }),
  useMyCommissionRule: () => ({ data: { mode: "percent", value: 35 } }),
}));
vi.mock("@/components/features/customers/CustomerPicker", () => ({ CustomerPicker: () => <div>picker-cliente</div> }));
vi.mock("./ProductPicker", () => ({ ProductPicker: ({ onChange }: any) => <button type="button" onClick={() => onChange("p1")}>escolher-aparelho</button> }));
vi.mock("./CommissionSummary", () => ({ CommissionSummary: () => null }));
vi.mock("./NegotiationCard", () => ({ NegotiationCard: () => null }));
vi.mock("./TradeInEvaluationDialog", () => ({
  TradeInEvaluationDialog: ({ open, onPicked }: any) => open ? <button type="button" onClick={() => onPicked({ evaluationId: "ev1", name: "iPhone 11", brand: "iPhone", model: "11", imei: "1", value: 300, offerMax: 500 })}>simular-avaliacao</button> : null,
}));

import { NovaVendaModal } from "./NovaVendaModal";

afterEach(cleanup);
// o jsdom não tem ResizeObserver (o Switch do Radix usa)
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const product = { id: "p1", name: "iPhone 15", store_id: "s1", cost_price: 3000, sale_price: 4000 };
function Harness({ role = "vendedor", onSubmit = vi.fn() }: { role?: string; onSubmit?: any }) {
  const [form, setForm] = useState<any>({ product_id: "", sale_price: "", has_trade_in: false, trade_in_devices: [], discount: "0", payment_cash: "", payment_card: "", payment_pix: "", warranty_days: "90", installments: "1", commission_percent: "10", notes: "", retro_date: "", destination_account_id: "" });
  const sel = form.product_id ? product : null;
  const price = parseFloat(form.sale_price) || 0;
  const disc = parseFloat(form.discount) || 0;
  const final = price - disc;
  const trade = form.has_trade_in ? (form.trade_in_devices || []).reduce((s: number, d: any) => s + (parseFloat(d.value) || 0), 0) : 0;
  const paid = (parseFloat(form.payment_cash) || 0) + (parseFloat(form.payment_card) || 0) + (parseFloat(form.payment_pix) || 0);
  const props: any = {
    inline: true, dialogOpen: true, setDialogOpen: () => undefined, resetForm: () => undefined, handleSubmit: async (e: any) => { e.preventDefault(); onSubmit(); },
    form, setForm, products: [product], availableProducts: [product], selectedProduct: sel, storeMap: new Map(), bankAccounts: [],
    salePrice: price, discount: disc, salePriceAfterDiscount: final, profit: final - 3000, tradeInVal: trade,
    cashVal: parseFloat(form.payment_cash) || 0, cardVal: 0, pixVal: parseFloat(form.payment_pix) || 0, remaining: final - trade - paid, commissionValue: 0,
    userRole: role, activeStoreId: "s1", loading: false, formatCurrency: (v: number) => `R$ ${v.toFixed(2)}`,
    currentProfile: null, user: { id: "u1" }, selectedCustomer: null, clearCustomer: () => undefined, customerSalesHistory: [], showCustomerHistory: false,
    setShowCustomerHistory: () => undefined, productMap: new Map(), customerSearch: "", setCustomerSearch: () => undefined, customerResults: [], selectCustomer: () => undefined,
    showNewCustomerForm: false, setShowNewCustomerForm: () => undefined, newCustomerForm: {}, setNewCustomerForm: () => undefined, handleCreateCustomer: async () => undefined,
  };
  return <NovaVendaModal {...props} />;
}

// o simulador não traz IMEI, cor nem bateria: quem lança completa o aparelho antes de seguir
function completarAparelho() {
  fireEvent.change(screen.getByPlaceholderText(/Obrigatório/), { target: { value: "358226364723683" } });
  fireEvent.change(screen.getByPlaceholderText("Ex: Preto"), { target: { value: "Preto" } });
  fireEvent.change(screen.getByPlaceholderText("Ex: 87"), { target: { value: "90" } });
}

describe("venda em passos", () => {
  it("começa no cliente e só avança do aparelho depois de escolher um", () => {
    render(<Harness />);
    expect(screen.getByText(/Passo 1 de 6/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ }));
    expect(screen.getByText(/Passo 2 de 6/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Continuar/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("escolher-aparelho"));
    expect((screen.getByRole("button", { name: /Continuar/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("vendedor: troca exige avaliação, o valor vem do simulador e o ganho aparece na faixa", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ })); // → aparelho
    fireEvent.click(screen.getByText("escolher-aparelho"));
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ })); // → troca
    expect(screen.getByText(/Passo 3 de 6/)).toBeTruthy();
    fireEvent.click(screen.getByRole("switch"));
    // abriu a avaliação sozinha; sem avaliar não passa
    expect((screen.getByRole("button", { name: /Continuar/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("simular-avaliacao"));
    expect(screen.getByText(/Avaliado no simulador/)).toBeTruthy();
    // aparelho incompleto (sem IMEI válido, cor e bateria) não deixa continuar
    expect((screen.getByRole("button", { name: /Continuar/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/IMEI/);
    completarAparelho();
    expect((screen.getByRole("button", { name: /Continuar/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText(/Teto R\$ 500\.00/)).toBeTruthy();
    // ganho 200 → 35% = 70
    expect(screen.getByText(/2\. Negociação \(35% de R\$ 200,00 abaixo do teto\)/)).toBeTruthy();
    expect(screen.getByText("+R$ 70,00")).toBeTruthy();
  });

  it("gerência também precisa avaliar; depois pode pagar menos que o teto", () => {
    render(<Harness role="admin" />);
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ }));
    fireEvent.click(screen.getByText("escolher-aparelho"));
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ }));
    fireEvent.click(screen.getByRole("switch"));
    expect(screen.queryByText(/Valor da troca/)).toBeNull(); // sem avaliação não há campo de valor
    expect((screen.getByRole("button", { name: /Continuar/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("simular-avaliacao"));
    completarAparelho();
    const input = screen.getByText(/Valor da troca/).parentElement!.querySelector("input") as HTMLInputElement;
    expect(input.disabled).toBe(false);
  });

  it("vendedor paga menos que o simulador sem problema, e acima do teto não trava: vai para aprovação", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ }));
    fireEvent.click(screen.getByText("escolher-aparelho"));
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ }));
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByText("simular-avaliacao")); // teto 500, combinado 300
    completarAparelho();
    const input = () => screen.getByText(/Valor da troca/).parentElement!.querySelector("input") as HTMLInputElement;
    fireEvent.change(input(), { target: { value: "250" } });
    expect((screen.getByRole("button", { name: /Continuar/ }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(input(), { target: { value: "600" } });
    // acima do teto não trava: a venda segue e vai para a aprovação do dono ou admin
    expect((screen.getByRole("button", { name: /Continuar/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/não pode passar do teto da avaliação/)).toBeNull();
    expect(screen.getByText(/vai para a aprovação do dono ou admin/)).toBeTruthy();
  });

  it("Enter num campo não grava a venda antes do último passo", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const form = document.querySelector("form")!;
    fireEvent.submit(form);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
