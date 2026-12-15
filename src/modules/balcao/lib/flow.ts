// Fluxo do Balcão: Cliente → O que o cliente quer → (Avaliar aparelho | Venda) .
// Máquina de passos pura: a tela só renderiza o passo atual.
import type { TradeInHandoff } from "@/lib/tradeinHandoff";

export type BalcaoStep = "customer" | "intent" | "evaluate" | "sale" | "purchase";
export type BalcaoIntent = "avaliar" | "vender";

export interface BalcaoState {
  step: BalcaoStep;
  /** cliente cadastrado escolhido no começo (opcional) */
  customerId: string | null;
  /** aparelho do cliente que entra como troca na venda */
  tradeIn: TradeInHandoff | null;
}

export type BalcaoAction =
  | { type: "customer"; customerId: string | null }
  | { type: "intent"; intent: BalcaoIntent }
  | { type: "use_in_sale"; tradeIn: TradeInHandoff }
  | { type: "buy_device"; tradeIn: TradeInHandoff }
  | { type: "back" }
  | { type: "reset" };

export const initialBalcao: BalcaoState = { step: "customer", customerId: null, tradeIn: null };

export function balcaoReducer(state: BalcaoState, action: BalcaoAction): BalcaoState {
  switch (action.type) {
    case "customer":
      return { ...state, step: "intent", customerId: action.customerId };
    case "intent":
      return { ...state, step: action.intent === "avaliar" ? "evaluate" : "sale", tradeIn: null };
    case "use_in_sale":
      return { ...state, step: "sale", tradeIn: action.tradeIn };
    case "buy_device":
      return { ...state, step: "purchase", tradeIn: action.tradeIn };
    case "back":
      if (state.step === "purchase") return { ...state, step: "evaluate", tradeIn: null };
      if (state.step === "sale") return { ...state, step: "intent", tradeIn: null };
      if (state.step === "evaluate") return { ...state, step: "intent" };
      if (state.step === "intent") return { ...state, step: "customer" };
      return state;
    case "reset":
      return initialBalcao;
    default:
      return state;
  }
}

export const STEP_LABEL: Record<BalcaoStep, string> = {
  customer: "Cliente",
  intent: "Atendimento",
  evaluate: "Avaliar aparelho",
  sale: "Venda",
  purchase: "Compra",
};

/** Passos mostrados na barra de progresso (o de avaliação só aparece quando o cliente tem aparelho para avaliar). */
export function visibleSteps(state: BalcaoState): BalcaoStep[] {
  if (state.step === "purchase") return ["customer", "intent", "evaluate", "purchase"];
  const evaluating = state.step === "evaluate" || !!state.tradeIn;
  return evaluating ? ["customer", "intent", "evaluate", "sale"] : ["customer", "intent", "sale"];
}
