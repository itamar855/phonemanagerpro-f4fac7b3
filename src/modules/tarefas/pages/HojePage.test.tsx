// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({
  saveSelfMark: vi.fn(), clearSelfMark: vi.fn(), listSelfMarks: vi.fn(), listAgenda: vi.fn(), setAgendaDone: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ userRole: "vendedor", userDisplayName: "Gabriely" }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));
vi.mock("../api", async () => {
  const actual = await vi.importActual<any>("../api");
  return { ...actual, ...api };
});
vi.mock("../../metas/api/routine", () => ({
  listRoutineAssign: async () => ({}),
  listTasks: async () => [
    { id: "t1", routine_role: "vendedor", title: "Postar story", auto_source: null, active: true, sort_order: 0, weekdays: [1, 2, 3, 4, 5, 6], start_time: null, end_time: null, is_break: false },
    { id: "t2", routine_role: "vendedor", title: "Responder clientes", auto_source: null, active: true, sort_order: 1, weekdays: [1, 2, 3, 4, 5, 6], start_time: null, end_time: null, is_break: false },
  ],
  listChecks: async () => [],
}));

import { MetasContext } from "../../metas/hooks";
import { FeatureNotReady } from "../api";
import HojePage from "./HojePage";

afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T15:00:00Z") }); });

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MetasContext.Provider value={{ storeId: "s1", userId: "u1", isManager: false }}><HojePage /></MetasContext.Provider>
  </QueryClientProvider>,
);

describe("Tarefas: Hoje", () => {
  it("lista as tarefas do dia como pendentes e a pessoa marca 'Fiz'", async () => {
    api.listSelfMarks.mockResolvedValue([]); api.listAgenda.mockResolvedValue([]); api.saveSelfMark.mockResolvedValue(undefined);
    renderPage();
    expect(await screen.findByText("Postar story")).toBeTruthy();
    expect(screen.getByText("pendentes").querySelector("p")?.textContent).toBe("2");
    fireEvent.click(screen.getAllByRole("button", { name: "Fiz" })[0]);
    await waitFor(() => expect(api.saveSelfMark).toHaveBeenCalledTimes(1));
    expect(api.saveSelfMark.mock.calls[0][0]).toMatchObject({ store_id: "s1", user_id: "u1", task_id: "t1", mark_date: "2026-12-28", done: true });
  });

  it("clicar de novo no que já marcou desfaz a marcação", async () => {
    api.listSelfMarks.mockResolvedValue([{ user_id: "u1", task_id: "t1", mark_date: "2026-12-28", done: true, note: null }]);
    api.listAgenda.mockResolvedValue([]); api.clearSelfMark.mockResolvedValue(undefined);
    renderPage();
    await screen.findByText("Postar story");
    fireEvent.click(screen.getAllByRole("button", { name: "Fiz" })[0]);
    await waitFor(() => expect(api.clearSelfMark).toHaveBeenCalledWith("u1", "t1", "2026-12-28"));
    expect(screen.getByText("Aguardando adm")).toBeTruthy();
  });

  it("sem a migration aplicada: mostra aviso e não mostra os botões de marcar", async () => {
    api.listSelfMarks.mockRejectedValue(new FeatureNotReady()); api.listAgenda.mockRejectedValue(new FeatureNotReady());
    renderPage();
    expect(await screen.findByText("Postar story")).toBeTruthy();
    expect(screen.getByText(/ainda não foi liberado/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fiz" })).toBeNull();
  });
});
