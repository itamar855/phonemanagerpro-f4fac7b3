import { describe, it, expect } from "vitest";
import { computeCashSummary, closeRegisterGate } from "./cashMath";
import type { CashEntry } from "./types";

let n = 0;
const e = (type: CashEntry["type"], payment_method: string, amount: number, over: Partial<CashEntry> = {}): CashEntry => ({
  id: `e${++n}`, type, amount, description: "", payment_method, confirmed: true, receipt_url: null, created_at: "2026-12-31T10:00:00Z", ...over,
});
const misto = (vals: Record<string, number>) => `Venda [MISTO:${JSON.stringify(vals)}]`;

describe("Caixa: resumo do saldo", () => {
  it("caixa sem lançamentos: saldo é só o troco de abertura", () => {
    const r = computeCashSummary([], 100, 100);
    expect(r).toMatchObject({ cashIn: 0, cashOut: 0, expectedCash: 100, totalPix: 0, totalCard: 0, totalTotal: 100, difference: 0, pendingCount: 0 });
  });

  it("abertura vazia ou nula conta como zero", () => {
    expect(computeCashSummary([], null, 0).expectedCash).toBe(0);
    expect(computeCashSummary([], undefined, 0).expectedCash).toBe(0);
  });

  it("dinheiro entra, saída e sangria em dinheiro saem", () => {
    const r = computeCashSummary([e("entrada", "dinheiro", 300), e("saida", "dinheiro", 50), e("sangria", "dinheiro", 100)], 100, 0);
    expect(r.cashIn).toBe(300);
    expect(r.cashOut).toBe(150);
    expect(r.expectedCash).toBe(250);
  });

  it("só conta lançamento confirmado; os pendentes só entram na contagem de pendentes", () => {
    const r = computeCashSummary([e("entrada", "dinheiro", 300), e("entrada", "dinheiro", 999, { confirmed: false }), e("entrada", "pix", 10, { confirmed: false })], 0, 0);
    expect(r.cashIn).toBe(300);
    expect(r.totalPix).toBe(0);
    expect(r.pendingCount).toBe(2);
  });

  it("Pix e cartão (crédito e débito) entram positivos e as saídas descontam", () => {
    const r = computeCashSummary(
      [e("entrada", "pix", 200), e("saida", "pix", 50), e("entrada", "cartao_credito", 400), e("entrada", "cartao_debito", 100), e("saida", "cartao_debito", 30)],
      0, 0
    );
    expect(r.totalPix).toBe(150);
    expect(r.totalCard).toBe(470);
  });

  it("Pix e cartão não mexem no saldo em dinheiro, mas entram no total", () => {
    const r = computeCashSummary([e("entrada", "dinheiro", 100), e("entrada", "pix", 200), e("entrada", "cartao_credito", 300)], 50, 0);
    expect(r.expectedCash).toBe(150);
    expect(r.totalTotal).toBe(650);
  });

  it("pagamento misto reparte pelo que está na descrição", () => {
    const r = computeCashSummary([e("entrada", "misto", 1000, { description: misto({ dinheiro: 400, pix: 350, cartao_credito: 250 }) })], 0, 0);
    expect(r.cashIn).toBe(400);
    expect(r.totalPix).toBe(350);
    expect(r.totalCard).toBe(250);
    expect(r.totalTotal).toBe(1000);
  });

  it("misto numa saída desconta de cada meio", () => {
    const r = computeCashSummary(
      [e("entrada", "dinheiro", 500), e("saida", "misto", 300, { description: misto({ dinheiro: 100, pix: 200 }) })],
      0, 0
    );
    expect(r.cashOut).toBe(100);
    expect(r.totalPix).toBe(-200);
    expect(r.totalTotal).toBe(500 - 100 - 200);
  });

  it("misto sem a marcação na descrição não soma nada (comportamento atual)", () => {
    const r = computeCashSummary([e("entrada", "misto", 500, { description: "sem marcação" })], 0, 0);
    expect(r.totalTotal).toBe(0);
  });

  it("no misto só o cartão de crédito é contado; débito dentro do misto fica de fora (comportamento atual)", () => {
    const r = computeCashSummary([e("entrada", "misto", 100, { description: misto({ cartao_debito: 100 }) })], 0, 0);
    expect(r.totalCard).toBe(0);
  });

  it("lançamento de abertura não entra nas entradas (o troco vem da abertura do caixa)", () => {
    const r = computeCashSummary([e("abertura", "dinheiro", 100)], 100, 0);
    expect(r.cashIn).toBe(0);
    expect(r.cashOut).toBe(0);
    expect(r.expectedCash).toBe(100);
  });

  it("transferência não entra em nenhum dos três meios", () => {
    const r = computeCashSummary([e("entrada", "transferencia", 700)], 0, 0);
    expect(r.totalTotal).toBe(0);
  });

  it("valor como texto vira número", () => {
    const r = computeCashSummary([e("entrada", "dinheiro", "12.5" as unknown as number)], 0, 0);
    expect(r.cashIn).toBe(12.5);
  });

  it("diferença = quanto o operador contou menos o total esperado", () => {
    const entradas = [e("entrada", "dinheiro", 200), e("entrada", "pix", 100)];
    expect(computeCashSummary(entradas, 50, 350).difference).toBe(0);
    expect(computeCashSummary(entradas, 50, 340).difference).toBe(-10);
    expect(computeCashSummary(entradas, 50, 360).difference).toBe(10);
  });
});

describe("Caixa: pode fechar?", () => {
  const base = { difference: 0, pendingCount: 0, isAdmin: false, reason: "" };

  it("sem diferença e sem pendência: fecha", () => {
    expect(closeRegisterGate(base)).toBe("ok");
  });

  it("não-admin com pendência é barrado", () => {
    expect(closeRegisterGate({ ...base, pendingCount: 1 })).toBe("blocked");
  });

  it("não-admin com diferença acima de 1 centavo é barrado; até 1 centavo passa", () => {
    expect(closeRegisterGate({ ...base, difference: 0.02 })).toBe("blocked");
    expect(closeRegisterGate({ ...base, difference: -0.02 })).toBe("blocked");
    expect(closeRegisterGate({ ...base, difference: 0.01 })).toBe("ok");
  });

  it("admin fecha mesmo com pendência ou diferença pequena", () => {
    expect(closeRegisterGate({ ...base, isAdmin: true, pendingCount: 3 })).toBe("ok");
    expect(closeRegisterGate({ ...base, isAdmin: true, difference: 3 })).toBe("ok");
  });

  it("diferença acima de R$ 5 exige o motivo (para o admin); com motivo fecha", () => {
    expect(closeRegisterGate({ ...base, isAdmin: true, difference: 5.01 })).toBe("needs_reason");
    expect(closeRegisterGate({ ...base, isAdmin: true, difference: -20 })).toBe("needs_reason");
    expect(closeRegisterGate({ ...base, isAdmin: true, difference: 5 })).toBe("ok");
    expect(closeRegisterGate({ ...base, isAdmin: true, difference: 20, reason: "troco errado" })).toBe("ok");
  });

  it("o bloqueio vem antes do pedido de motivo", () => {
    expect(closeRegisterGate({ ...base, difference: 50 })).toBe("blocked");
  });
});
