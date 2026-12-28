import { describe, expect, it } from "vitest";
import { buildPendencias } from "./pendencias";

const fmt = (v: number, u: "qty" | "money") => (u === "money" ? `R$ ${v}` : String(Math.round(v)));
const pace = (pct: number, onTrack: boolean, remaining = 10, perDayNeeded = 2, workdaysLeft = 5) => ({ pct, onTrack, remaining, perDayNeeded, workdaysLeft, projection: 0 });

describe("buildPendencias", () => {
  it("tudo em dia: nada a mostrar", () => {
    expect(buildPendencias({ pendingToday: 0, week: { notDone: 0, failures: [] }, goals: [{ name: "Celulares", unit: "qty", monthly: 10, done: 10, pace: pace(100, true) }], fmt })).toEqual([]);
  });
  it("lista tarefas de hoje, não cumpridas e metas fora do ritmo", () => {
    const r = buildPendencias({
      pendingToday: 2, week: { notDone: 1, failures: [{ date: "2026-12-26", title: "Postar story" }] },
      goals: [{ name: "Celulares", unit: "qty", monthly: 20, done: 4, pace: pace(20, false, 16, 3.2, 5) }, { name: "Acessórios", unit: "money", monthly: 1000, done: 900, pace: pace(90, true) }], fmt,
    });
    expect(r.map((x) => x.key)).toEqual(["hoje", "semana", "meta-Celulares"]);
    expect(r[0].text).toBe("2 tarefas de hoje ainda sem marcar");
    expect(r[1].text).toContain("Postar story");
    expect(r[2]).toMatchObject({ tone: "bad" });
    expect(r[2].text).toBe("Celulares: faltam 16, 3 por dia útil");
  });
  it("meta sem alvo ou já batida não vira pendência; singular", () => {
    const r = buildPendencias({ pendingToday: 1, week: null, goals: [{ name: "X", unit: "qty", monthly: 0, done: 0, pace: pace(0, false) }], fmt });
    expect(r).toHaveLength(1);
    expect(r[0].text).toBe("1 tarefa de hoje ainda sem marcar");
  });
});
