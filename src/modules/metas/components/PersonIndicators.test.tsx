// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MetasContext } from "../hooks";
import { PersonIndicators } from "./PersonIndicators";
import { TeamOverview } from "./TeamOverview";
import type { Check, Task } from "../lib/routine";

afterEach(cleanup);
const task = (id: string, title: string): Task => ({ id, routine_role: "marketing", title, auto_source: null, active: true, sort_order: 0, weekdays: [1, 2, 3, 4, 5, 6], start_time: null, end_time: null, is_break: false });
const tasks = [task("a", "Story - Bom dia"), task("b", "Grupo VIP - Bom dia")];
const chk = (task_id: string, check_date: string, done: boolean): Check => ({ user_id: "u", task_id, check_date, done, note: null });
const today = "2026-12-27"; // domingo
const checks = [chk("a", "2026-12-26", false), chk("b", "2026-12-26", true), chk("a", "2026-12-25", false), chk("b", "2026-12-25", false)];

describe("indicadores por pessoa", () => {
  it("começa fechado e abre em 'Ontem' mostrando o que não foi cumprido", () => {
    render(<PersonIndicators name="Ana Souza" userId="u" role="marketing" tasks={tasks} checks={checks} goals={[]} today={today} />);
    expect(screen.queryByRole("tablist")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Indicadores/ }));
    expect(screen.getByRole("tab", { name: "Ontem", selected: true })).toBeTruthy();
    expect(screen.getByText("Cumprimento").nextSibling?.textContent).toBe("50%");
    expect(screen.getByText("não fez 1x", { selector: "span" })).toBeTruthy();
  });
  it("troca para Anteontem e mostra o dia correto", () => {
    render(<PersonIndicators name="Ana Souza" userId="u" role="marketing" tasks={tasks} checks={checks} goals={[]} today={today} />);
    fireEvent.click(screen.getByRole("button", { name: /Indicadores/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Anteontem" }));
    expect(screen.getAllByText("sex 25/12").length).toBeGreaterThan(0);
    expect(screen.getByText("Cumprimento").nextSibling?.textContent).toBe("0%");
  });
  it("hoje (domingo) avisa que não há tarefas em vez de mostrar zeros", () => {
    render(<PersonIndicators name="Ana Souza" userId="u" role="marketing" tasks={tasks} checks={checks} goals={[]} today={today} />);
    fireEvent.click(screen.getByRole("button", { name: /Indicadores/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Hoje" }));
    expect(screen.getByText(/Sem tarefas da rotina neste período/)).toBeTruthy();
  });
  it("sem rotina atribuída avisa e ainda mostra as metas", () => {
    render(<PersonIndicators name="Carlos" userId="u" role={null} tasks={tasks} checks={checks} today={today}
      goals={[{ id: "g", name: "Serviços Concluídos", unit: "qty", monthly: 45, weekly: 10, daily: 2, entries: [{ entry_date: "2026-12-26", value: 3 }] }]} />);
    fireEvent.click(screen.getByRole("button", { name: /Indicadores/ }));
    expect(screen.getByText(/não tem rotina diária/)).toBeTruthy();
    expect(screen.getByText("Serviços Concluídos")).toBeTruthy();
  });
});

describe("visão da equipe", () => {
  it("mostra % por período e a tarefa que mais falha", () => {
    render(<TeamOverview today={today} tasks={tasks} checks={checks} people={[{ user_id: "u", name: "Ana Souza", role: "marketing" }, { user_id: "x", name: "Sem rotina", role: null }]} />);
    expect(screen.getByText("Ana Souza")).toBeTruthy();
    expect(screen.queryByText("Sem rotina")).toBeNull();
    expect(screen.getByText(/Story - Bom dia/)).toBeTruthy();
    expect(screen.getAllByLabelText("50% cumprido").length).toBeGreaterThan(0);
  });
});
