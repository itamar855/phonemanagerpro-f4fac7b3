// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }), rpc: async () => ({ data: null, error: null }) } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./EapPendingCard", () => ({ EapPendingCard: () => null }));
vi.mock("./AccessoryCommissionCard", () => ({ AccessoryCommissionCard: () => null }));
vi.mock("./CommissionPayoutModal", () => ({
  CommissionPayoutModal: (p: { open: boolean; initialUserId?: string }) => (p.open ? <div data-testid="modal">pagando:{p.initialUserId}</div> : null),
}));

import { ComissoesTab, type ComissoesTabProps } from "./ComissoesTab";

const base = (over: Partial<ComissoesTabProps> = {}): ComissoesTabProps => ({
  rankPeriod: "today", setRankPeriod: vi.fn(), rankSpecificDay: "", setRankSpecificDay: vi.fn(),
  isAdmin: true, canSettleCommissions: true, storeId: "s1", setStoreId: vi.fn(),
  stores: [{ id: "s1", name: "Loja Um" }], profiles: [], comissoes: [], settlementsHistory: [],
  profileMap: new Map(), storeMap: new Map(), currentRankPeriodLabel: "Hoje", currentStoreName: "Loja Um",
  rawSalesForPayout: [], rawOsForPayout: [], osItemsForPayout: [], roleMapForPayout: new Map(),
  settledSaleIds: new Set(), settledOsIds: new Set(), user: { id: "owner" }, fetchRanking: vi.fn(),
  ...over,
} as ComissoesTabProps);

describe("Comissões: abrir o pagamento vindo de Pagamentos", () => {
  beforeEach(() => cleanup());

  it("abre a janela do técnico pedido e avisa que já usou o pedido", () => {
    const done = vi.fn();
    render(<ComissoesTab {...base({ autoPayUserId: "u2", onAutoPayDone: done })} />);
    expect(screen.getByTestId("modal").textContent).toBe("pagando:u2");
    expect(done).toHaveBeenCalledTimes(1);
  });
  it("sem pedido, a janela não abre", () => {
    render(<ComissoesTab {...base()} />);
    expect(screen.queryByTestId("modal")).toBeNull();
  });
  it("quem não pode liquidar comissão não abre a janela", () => {
    const done = vi.fn();
    render(<ComissoesTab {...base({ autoPayUserId: "u2", canSettleCommissions: false, onAutoPayDone: done })} />);
    expect(screen.queryByTestId("modal")).toBeNull();
  });
  it("espera as lojas carregarem antes de abrir", () => {
    const done = vi.fn();
    const { rerender } = render(<ComissoesTab {...base({ stores: [], autoPayUserId: "u2", onAutoPayDone: done })} />);
    expect(screen.queryByTestId("modal")).toBeNull();
    expect(done).not.toHaveBeenCalled();
    rerender(<ComissoesTab {...base({ autoPayUserId: "u2", onAutoPayDone: done })} />);
    expect(screen.getByTestId("modal").textContent).toBe("pagando:u2");
  });
});
