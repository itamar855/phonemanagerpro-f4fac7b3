import { describe, expect, it } from "vitest";
import type { TradeInHandoff } from "@/lib/tradeinHandoff";
import { balcaoReducer, initialBalcao, visibleSteps, type BalcaoState } from "../lib/flow";

const tradeIn: TradeInHandoff = { evaluationId: "e1", name: "iPhone 11 64 GB", brand: "Apple", model: "iPhone 11", imei: "1", value: 1500, customerName: "Ana", customerId: "c1" };

describe("fluxo do Balcão", () => {
  it("começa no cliente", () => {
    expect(initialBalcao).toEqual({ step: "customer", customerId: null, tradeIn: null });
  });
  it("escolher (ou pular) o cliente vai para o atendimento", () => {
    expect(balcaoReducer(initialBalcao, { type: "customer", customerId: "c1" })).toMatchObject({ step: "intent", customerId: "c1" });
    expect(balcaoReducer(initialBalcao, { type: "customer", customerId: null })).toMatchObject({ step: "intent", customerId: null });
  });
  it("avaliar abre o simulador; vender vai direto para a venda sem troca", () => {
    const s: BalcaoState = { step: "intent", customerId: "c1", tradeIn: null };
    expect(balcaoReducer(s, { type: "intent", intent: "avaliar" }).step).toBe("evaluate");
    expect(balcaoReducer(s, { type: "intent", intent: "vender" })).toMatchObject({ step: "sale", tradeIn: null });
  });
  it("troca aceita no simulador leva o aparelho para a venda", () => {
    const s: BalcaoState = { step: "evaluate", customerId: "c1", tradeIn: null };
    expect(balcaoReducer(s, { type: "use_in_sale", tradeIn })).toMatchObject({ step: "sale", tradeIn, customerId: "c1" });
  });
  it("voltar anda um passo e solta a troca", () => {
    const sale: BalcaoState = { step: "sale", customerId: "c1", tradeIn };
    expect(balcaoReducer(sale, { type: "back" })).toMatchObject({ step: "intent", tradeIn: null, customerId: "c1" });
    expect(balcaoReducer({ step: "evaluate", customerId: null, tradeIn: null }, { type: "back" }).step).toBe("intent");
    expect(balcaoReducer({ step: "intent", customerId: "c1", tradeIn: null }, { type: "back" }).step).toBe("customer");
    expect(balcaoReducer(initialBalcao, { type: "back" })).toBe(initialBalcao);
  });
  it("novo atendimento zera tudo", () => {
    expect(balcaoReducer({ step: "sale", customerId: "c1", tradeIn }, { type: "reset" })).toEqual(initialBalcao);
  });
  it("barra de progresso só mostra a avaliação quando ela faz parte", () => {
    expect(visibleSteps({ step: "sale", customerId: null, tradeIn: null })).toEqual(["customer", "intent", "sale"]);
    expect(visibleSteps({ step: "evaluate", customerId: null, tradeIn: null })).toEqual(["customer", "intent", "evaluate", "sale"]);
    expect(visibleSteps({ step: "sale", customerId: null, tradeIn })).toContain("evaluate");
  });
  it("comprar só o aparelho leva ao passo de compra e voltar retorna à avaliação", () => {
    const s: BalcaoState = { step: "evaluate", customerId: "c1", tradeIn: null };
    const buy = balcaoReducer(s, { type: "buy_device", tradeIn });
    expect(buy).toMatchObject({ step: "purchase", tradeIn });
    expect(visibleSteps(buy)).toEqual(["customer", "intent", "evaluate", "purchase"]);
    expect(balcaoReducer(buy, { type: "back" })).toMatchObject({ step: "evaluate", tradeIn: null });
  });
});
