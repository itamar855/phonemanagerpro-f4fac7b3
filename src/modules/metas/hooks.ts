import { createContext, useContext } from "react";

export interface MetasCtx {
  storeId: string;
  userId: string;
  isManager: boolean;
}
export const MetasContext = createContext<MetasCtx | null>(null);
export function useMetas(): MetasCtx {
  const c = useContext(MetasContext);
  if (!c) throw new Error("MetasContext ausente");
  return c;
}

export const fmtValue = (v: number, unit: "qty" | "money") =>
  unit === "money"
    ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : Number.isInteger(v) ? String(v) : v.toFixed(1);

export const monthLabel = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
};
