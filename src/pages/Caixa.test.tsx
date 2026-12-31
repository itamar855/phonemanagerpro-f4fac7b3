// @vitest-environment jsdom
// Tela do Caixa com o banco simulado (só leitura): abas, perfis e o saldo esperado.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const auth = vi.hoisted(() => ({ value: {} as any }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth.value }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/utils/auditLogger", () => ({ logAction: vi.fn() }));

const DB = vi.hoisted(() => ({ data: {} as Record<string, any[]> }));
vi.mock("@/integrations/supabase/client", () => {
  const make = (table: string) => {
    const filters: Array<[string, any]> = [];
    const rows = () => (DB.data[table] ?? []).filter((r) => filters.every(([c, v]) => r[c] === v));
    const b: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve({ data: rows(), error: null, count: rows().length }).then(res, rej);
        if (prop === "eq") return (c: string, v: any) => { filters.push([c, v]); return b; };
        if (prop === "maybeSingle" || prop === "single") return () => Promise.resolve({ data: rows()[0] ?? null, error: null });
        return () => b;
      },
    });
    return b;
  };
  return {
    supabase: {
      from: (t: string) => make(t),
      rpc: () => Promise.resolve({ data: null, error: null }),
      storage: { from: () => ({ upload: () => Promise.resolve({ data: { path: "x" }, error: null }), getPublicUrl: () => ({ data: { publicUrl: "http://x" } }), createSignedUrl: () => Promise.resolve({ data: { signedUrl: "http://x" }, error: null }) }) },
      auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
    },
  };
});

import Caixa from "./Caixa";

(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const reg = (id: string, store: string, by: string, over: any = {}) => ({ id, store_id: store, opened_by: by, opened_at: "2026-12-29T12:00:00Z", closed_at: null, opening_amount: 100, closing_amount: null, expected_amount: null, difference: null, status: "open", ...over });
const ent = (id: string, type: string, pm: string, amount: number, over: any = {}) => ({ id, cash_register_id: "r1", type, payment_method: pm, amount, description: `Lançamento ${id}`, confirmed: true, receipt_url: null, created_at: "2026-12-31T10:00:00Z", ...over });

function seed() {
  DB.data = {
    cash_registers: [
      reg("r1", "s1", "u1"), reg("r2", "s2", "u2", { opened_at: "2026-12-31T08:00:00Z" }),
      reg("h1", "s1", "u1", { status: "closed", closed_at: "2026-12-30T20:00:00Z", closing_amount: 450, expected_amount: 450, difference: 0 }),
      reg("h2", "s1", "u2", { status: "closed", closed_at: "2026-12-29T20:00:00Z", closing_amount: 300, expected_amount: 320, difference: -20, difference_reason: "troco" }),
    ],
    profiles: [{ user_id: "u1", display_name: "Ana Souza" }, { user_id: "u2", display_name: "Beto Lima" }],
    stores: [{ id: "s1", name: "Loja A" }, { id: "s2", name: "Loja B" }],
    cash_entries: [
      ent("a", "abertura", "dinheiro", 100), ent("b", "entrada", "dinheiro", 300), ent("c", "entrada", "pix", 200),
      ent("d", "entrada", "misto", 500, { description: "Venda [MISTO:{\"dinheiro\":200,\"pix\":150,\"cartao_credito\":150}]" }),
      ent("e", "saida", "dinheiro", 40), ent("f", "sangria", "dinheiro", 100), ent("g", "entrada", "pix", 77, { confirmed: false }),
    ],
    suppliers: [{ id: "f1", store_id: "s1", name: "Distribuidora X", document: null, phone: "11999990000", email: null, category: "Peças", notes: null, credit_balance: 25, created_at: "2026-12-01T00:00:00Z" }],
    transactions: [], service_orders: [], service_order_history: [], audit_logs: [], products: [],
  };
}
const admin = (over: any = {}) => ({ user: { id: "u1" }, userRole: "admin", userPermissions: { gerenciar_financeiro: true }, activeStoreId: "s1", userStoreIds: ["s1", "s2"], ...over });

const tick = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 40)); }); };
const norm = (h: string) => h.replace(/radix-[:\w-]+/g, "radix-X").replace(/\bid="[^"]*"/g, 'id="X"').replace(/aria-(controls|labelledby|describedby)="[^"]*"/g, 'aria-$1="X"');
const tab = (re: RegExp) => () => { const el = screen.getAllByText(re)[0].closest('[role="tab"]') as HTMLElement; fireEvent.mouseDown(el, { button: 0 }); fireEvent.focus(el); fireEvent.click(el); };

async function snap(Comp: any, authVal: any, steps: Array<() => void>) {
  cleanup(); seed(); auth.value = authVal;
  render(<MemoryRouter><Comp /></MemoryRouter>);
  await tick();
  const out: string[] = [];
  for (const s of steps) { s(); await tick(); out.push(norm(document.body.innerHTML)); }
  cleanup();
  return out;
}

describe("Caixa (tela)", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-31T12:00:00Z")); });
  afterEach(() => { vi.useRealTimers(); });
  const texto = async (authVal: any, steps: Array<() => void>) => { const [h] = (await snap(Caixa, authVal, steps)).slice(-1); return h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "); };
  it("caixa atual tem saldo e lançamentos", async () => { const t = await texto(admin(), [() => {}]); expect(t).toMatch(/Lançamento b/); expect(t).toMatch(/Saldo Total/); expect(t).toMatch(/pendente/); });
  it("caixas abertos tem os operadores", async () => { const t = await texto(admin(), [tab(/Caixas Abertos/)]); expect(t).toMatch(/Ana Souza/); expect(t).toMatch(/Beto Lima/); });
  it("histórico tem a diferença", async () => { const t = await texto(admin(), [tab(/Histórico \(Admin\)/)]); expect(t).toMatch(/Diferença/); });
  it("vendedor não vê os valores dos saldos (caixa às cegas)", async () => { const t = await texto(admin({ userRole: "vendedor", userPermissions: {} }), [() => {}]); expect(t).toMatch(/Lançamento b/); expect(t).toMatch(/Saldo Total/); expect((t.match(/\*{6}/g) ?? []).length).toBeGreaterThanOrEqual(3); });
  it("o saldo na tela bate com a conta: 460 em dinheiro + 350 Pix + 150 cartão = 960", async () => { const t = await texto(admin(), [() => {}]); expect(t).toMatch(/460,00/); expect(t).toMatch(/500,00/); expect(t).toMatch(/960,00/); });
  it("admin vê os valores dos saldos", async () => { const t = await texto(admin(), [() => {}]); expect(t).toMatch(/Saldo Total/); expect(t).not.toMatch(/\*{6}/); });
  it("vendedor não vê as abas de admin", async () => { const t = await texto(admin({ userRole: "vendedor", userPermissions: {} }), [() => {}]); expect(t).not.toMatch(/Caixas Abertos/); expect(t).not.toMatch(/Histórico \(Admin\)/); });
  it("loja sem caixa aberto oferece abrir o caixa", async () => { const t = await texto(admin({ activeStoreId: "s3" }), [() => {}]); expect(t).toMatch(/Abrir Caixa/i); });
  it("fornecedores tem o fornecedor", async () => { const t = await texto(admin(), [tab(/Fornecedores/)]); expect(t).toMatch(/Distribuidora X/); });
});
