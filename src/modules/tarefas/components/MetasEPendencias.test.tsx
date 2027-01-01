// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { MetasContext } from "../../metas/hooks";

let visible = true;
let done = 5;
vi.mock("../../metas/api/metas", () => ({
  getTeamVisible: async () => visible,
  listTypes: async () => [
    { id: "g1", store_id: "s", name: "Celulares vendidos", unit: "qty", profile: "vendedor", source: "x", active: true, sort_order: 0 },
    { id: "g2", store_id: "s", name: "Outra", unit: "qty", profile: "tecnico", source: "x", active: true, sort_order: 1 },
  ],
  listMembers: async () => [{ user_id: "u1", name: "Ana", role: "vendedor", profile: "vendedor" }],
  listTargets: async () => [{ store_id: "s", user_id: "u1", goal_type_id: "g1", period_month: "2026-12-01", monthly_target: 20, weekly_target: null, daily_target: null }],
  listEntries: async () => [{ store_id: "s", user_id: "u1", goal_type_id: "g1", entry_date: "2026-12-10", auto_value: null, value: done, note: null }],
}));
vi.mock("../../metas/api/routine", () => ({ listChecks: async () => [] }));

import { MetasEPendencias } from "./MetasEPendencias";
// Os dados do teste são de dezembro/2026: congela só o relógio (Date) nessa data para não quebrar na virada do mês.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-31T15:00:00Z")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const wrap = (pendingToday: number, isManager = false) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><MetasContext.Provider value={{ storeId: "s", userId: "u1", isManager }}>
      <MetasEPendencias tasks={[]} role="vendedor" pendingToday={pendingToday} />
    </MetasContext.Provider></MemoryRouter>
  </QueryClientProvider>,
);

describe("Metas e pendências em Tarefas", () => {
  it("mostra a meta do perfil dele com o progresso e a pendência de tarefas de hoje", async () => {
    wrap(2);
    expect(await screen.findByText("Celulares vendidos")).toBeTruthy();
    expect(screen.queryByText("Outra")).toBeNull(); // meta de outro perfil não aparece
    expect(screen.getByText("2 tarefas de hoje ainda sem marcar")).toBeTruthy();
    expect(screen.getByLabelText("Metas do mês").textContent).toMatch(/5.*\/.*20/);
  });
  it("meta batida e nada pendente: diz que está tudo em dia", async () => {
    done = 20;
    wrap(0, true);
    expect(await screen.findByText(/Nenhuma pendência/)).toBeTruthy();
    done = 5;
  });
  it("meta fora do ritmo vira pendência", async () => {
    wrap(0);
    expect(await screen.findByText(/Celulares vendidos: faltam 15/)).toBeTruthy();
  });
  it("equipe não vê as metas quando o dono não liberou, mas vê as pendências", async () => {
    visible = false;
    wrap(1);
    expect(await screen.findByText("1 tarefa de hoje ainda sem marcar")).toBeTruthy();
    expect(screen.queryByText("Celulares vendidos")).toBeNull();
    visible = true;
  });
});
