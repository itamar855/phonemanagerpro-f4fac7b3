import { describe, expect, it } from "vitest";
import { confirmation, daySummary, isMissingFeature, weekDates } from "./lib";

describe("tarefas: regras puras", () => {
  it("semana de segunda a sábado, a partir de qualquer dia (domingo cai na semana anterior)", () => {
    expect(weekDates("2026-12-30")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(weekDates("2026-12-28")[0]).toBe("2026-12-28");
    expect(weekDates("2026-12-27")[0]).toBe("2026-12-21"); // domingo
  });
  it("resumo do dia pelo que a pessoa marcou", () => {
    const s = daySummary(["a", "b", "c", "d"], { a: "done", b: "done", c: "not" });
    expect(s).toEqual({ done: 2, not: 1, pending: 1, total: 4, pct: 50 });
    expect(daySummary([], {}).pct).toBe(0);
  });
  it("confirmação do adm: igual confirma, diferente diverge, sem conferir aguarda", () => {
    expect(confirmation("done", true)).toBe("confirmada");
    expect(confirmation("done", false)).toBe("divergente");
    expect(confirmation("not", false)).toBe("confirmada");
    expect(confirmation("done", undefined)).toBe("aguardando");
    expect(confirmation(undefined, undefined)).toBe("sem-marca");
    expect(confirmation(undefined, true)).toBe("confirmada");
  });
  it("tabela ainda inexistente é reconhecida; erro comum não", () => {
    expect(isMissingFeature({ code: "42P01", message: "x" })).toBe(true);
    expect(isMissingFeature({ message: 'relation "public.routine_notes" does not exist' })).toBe(true);
    expect(isMissingFeature({ code: "PGRST205", message: "Could not find the table" })).toBe(true);
    expect(isMissingFeature({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingFeature(null)).toBe(false);
  });
});
