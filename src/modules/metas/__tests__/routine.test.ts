import { describe, expect, it } from "vitest";
import { defaultRoutineRole, fmtSlot, routineStats, scheduleFor, tasksForDate, type Task } from "../lib/routine";

const T = { weekdays: [1, 2, 3, 4, 5, 6], start_time: null, end_time: null, is_break: false };
const tasks: Task[] = [
  { id: "a", routine_role: "tecnico", title: "Atualizar OS", auto_source: null, active: true, sort_order: 0, ...T },
  { id: "b", routine_role: "tecnico", title: "Bancada", auto_source: null, active: true, sort_order: 1, ...T },
  { id: "x", routine_role: "vendedor", title: "Outra função", auto_source: null, active: true, sort_order: 0, ...T },
  { id: "z", routine_role: "tecnico", title: "Inativa", auto_source: null, active: false, sort_order: 2, ...T },
];
const c = (task_id: string, check_date: string, done: boolean) => ({ user_id: "u1", task_id, check_date, done, note: null });

describe("rotina diária", () => {
  it("função padrão pelo cargo; dono/admin ficam sem rotina", () => {
    expect(defaultRoutineRole("tecnico")).toBe("tecnico");
    expect(defaultRoutineRole("gerente")).toBe("gerente");
    expect(defaultRoutineRole("dono")).toBeNull();
    expect(defaultRoutineRole("admin")).toBeNull();
  });
  it("conta feito, não feito e dias sem conferência; ignora tarefa de outra função e inativa", () => {
    // 07/12 (seg) e 08/12 (ter) passados; hoje = 09/12
    const s = routineStats({
      tasks, userId: "u1", role: "tecnico", from: "2026-12-07", to: "2026-12-09", today: "2026-12-09",
      checks: [c("a", "2026-12-07", true), c("b", "2026-12-07", false)],
    });
    expect(s.done).toBe(1);
    expect(s.notDone).toBe(1);
    expect(s.unchecked).toBe(2); // 08/12 sem conferir: 2 tarefas. Hoje não conta.
    expect(s.pct).toBe(50);
    expect(s.failures).toEqual([{ date: "2026-12-07", title: "Bancada" }]);
  });
  it("domingo não conta", () => {
    const s = routineStats({ tasks, checks: [], userId: "u1", role: "tecnico", from: "2026-12-06", to: "2026-12-06", today: "2026-12-08" });
    expect(s.unchecked).toBe(0);
  });
  it("sem conferência ainda: 0% e sem falhas", () => {
    const s = routineStats({ tasks, checks: [], userId: "u1", role: "tecnico", from: "2026-12-09", to: "2026-12-09", today: "2026-12-09" });
    expect(s.pct).toBe(0);
    expect(s.failures).toEqual([]);
  });
});

describe("planejamento por dia e horário (EAP)", () => {
  const at = (id: string, title: string, days: number[], start: string | null, end: string | null, brk = false): Task => ({
    id, routine_role: "marketing", title, auto_source: null, active: true, sort_order: 0, weekdays: days, start_time: start, end_time: end, is_break: brk,
  });
  const plan = [
    at("m1", "Grupo VIP", [1, 2, 3, 4, 5, 6], "10:30:00", "12:30:00"),
    at("m2", "Reunião de líderes", [2], "09:00:00", "10:00:00"),
    at("m3", "Almoço", [1, 2, 3, 4, 5], "12:30:00", "13:30:00", true),
  ];
  it("agenda do dia só traz o que é daquele dia da semana, na ordem do horário", () => {
    // 08/12/2026 é terça
    expect(scheduleFor(plan, "marketing", "2026-12-08").map((t) => t.title)).toEqual(["Reunião de líderes", "Grupo VIP", "Almoço"]);
    // 07/12/2026 é segunda: sem reunião de líderes
    expect(scheduleFor(plan, "marketing", "2026-12-07").map((t) => t.title)).toEqual(["Grupo VIP", "Almoço"]);
  });
  it("pausa aparece na agenda mas não é conferida nem entra no cálculo", () => {
    expect(tasksForDate(plan, "marketing", "2026-12-08").map((t) => t.title)).toEqual(["Reunião de líderes", "Grupo VIP"]);
    const s = routineStats({ tasks: plan, checks: [], userId: "u1", role: "marketing", from: "2026-12-07", to: "2026-12-08", today: "2026-12-09" });
    expect(s.unchecked).toBe(3); // seg: 1 tarefa; ter: 2 tarefas; almoço fora
  });
  it("formata o bloco de horário", () => {
    expect(fmtSlot({ start_time: "09:00:00", end_time: "10:30:00" })).toBe("9h às 10h30");
    expect(fmtSlot({ start_time: null, end_time: null })).toBe("");
  });
});
