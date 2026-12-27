import { describe, expect, it } from "vitest";
import { dayName, pctTone, periodRange, routineBreakdown } from "./indicadores";
import type { Check, Task } from "./routine";

const task = (id: string, title: string, weekdays = [1, 2, 3, 4, 5, 6]): Task => ({ id, routine_role: "marketing", title, auto_source: null, active: true, sort_order: 0, weekdays, start_time: null, end_time: null, is_break: false });
const chk = (task_id: string, check_date: string, done: boolean): Check => ({ user_id: "u", task_id, check_date, done, note: null });
const tasks = [task("a", "Story - Bom dia"), task("b", "Grupo VIP - Bom dia")];
// 2026-12-27 é domingo; 24=qui, 25=sex, 26=sáb
const base = { tasks, userId: "u", role: "marketing" as const, today: "2026-12-27" };

describe("períodos", () => {
  it("ontem, anteontem e semana (segunda a hoje)", () => {
    expect(periodRange("ontem", "2026-12-27")).toEqual({ from: "2026-12-26", to: "2026-12-26" });
    expect(periodRange("anteontem", "2026-12-27")).toEqual({ from: "2026-12-25", to: "2026-12-25" });
    expect(periodRange("semana", "2026-12-27")).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(periodRange("semana_passada", "2026-12-27")).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(periodRange("mes", "2026-12-27")).toEqual({ from: "2026-12-01", to: "2026-12-27" });
  });
  it("nome do dia", () => { expect(dayName("2026-12-26")).toBe("sáb 26/12"); });
});

describe("rotina por período", () => {
  it("cumpriu, não cumpriu e sem conferência, e a % só sobre o conferido", () => {
    const b = routineBreakdown({ ...base, from: "2026-12-25", to: "2026-12-26", checks: [chk("a", "2026-12-25", true), chk("b", "2026-12-25", false), chk("a", "2026-12-26", true)] });
    expect(b).toMatchObject({ done: 2, notDone: 1, unchecked: 1, open: 0 });
    expect(b.pct).toBeCloseTo(66.67, 1);
  });
  it("mostra onde mais falha primeiro", () => {
    const b = routineBreakdown({ ...base, from: "2026-12-24", to: "2026-12-26", checks: ["24", "25", "26"].flatMap((d) => [chk("a", `2026-12-${d}`, false), chk("b", `2026-12-${d}`, d === "26")]) });
    expect(b.perTask[0]).toMatchObject({ title: "Story - Bom dia", notDone: 3, due: 3 });
    expect(b.perTask[1]).toMatchObject({ title: "Grupo VIP - Bom dia", notDone: 2 });
  });
  it("domingo não tem tarefa e hoje sem conferência fica 'aberto', não 'sem conferência'", () => {
    expect(routineBreakdown({ ...base, from: "2026-12-27", to: "2026-12-27", checks: [] })).toMatchObject({ done: 0, unchecked: 0, open: 0, pct: null, days: [] });
    const t = routineBreakdown({ ...base, today: "2026-12-26", from: "2026-12-26", to: "2026-12-26", checks: [] });
    expect(t).toMatchObject({ open: 2, unchecked: 0, pct: null });
  });
  it("só conta tarefas do dia da semana certo", () => {
    const b = routineBreakdown({ ...base, tasks: [task("s", "Story movimento", [6])], from: "2026-12-25", to: "2026-12-26", checks: [] });
    expect(b.perTask).toEqual([{ title: "Story movimento", due: 1, done: 0, notDone: 0, unchecked: 1 }]);
  });
  it("cores", () => {
    expect([pctTone(null), pctTone(95), pctTone(75), pctTone(40)]).toEqual(["none", "ok", "warn", "bad"]);
  });
});
