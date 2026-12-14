import { describe, expect, it } from "vitest";
import { buildRankGroups, type RankRow } from "../lib/ranking";

const g = (user: string, name: string, type: string, target: number, value: number): RankRow => ({
  kind: "goal", user_id: user, person_name: name, goal_type_id: type, type_name: type === "t1" ? "Aparelhos" : "Acessórios", unit: "qty",
  profile: "vendedor", target, value, tasks_done: null, tasks_total: null,
});

describe("ranking das metas", () => {
  const rows: RankRow[] = [
    g("a", "Ana", "t1", 10, 9), g("a", "Ana", "t2", 10, 5),
    g("b", "Bruno", "t1", 10, 12), g("b", "Bruno", "t2", 10, 6),
    { kind: "routine", user_id: "a", person_name: "Ana", goal_type_id: null, type_name: null, unit: null, profile: null, target: null, value: null, tasks_done: 9, tasks_total: 10 },
  ];
  it("ordena por % da meta, não por quantidade", () => {
    const t1 = buildRankGroups(rows).find((x) => x.key === "t1")!;
    expect(t1.people.map((p) => p.name)).toEqual(["Bruno", "Ana"]);
    expect(t1.people[0].pct).toBe(120);
  });
  it("geral é a média dos % de cada meta", () => {
    const geral = buildRankGroups(rows).find((x) => x.key === "geral")!;
    expect(geral.people[0]).toMatchObject({ name: "Bruno", pct: 90 });
    expect(geral.people[1]).toMatchObject({ name: "Ana", pct: 70 });
  });
  it("EAP mede % de tarefas feitas", () => {
    const eap = buildRankGroups(rows).find((x) => x.key === "eap")!;
    expect(eap.people[0]).toMatchObject({ name: "Ana", pct: 90, detail: "9/10 tarefas" });
  });
  it("meta zerada fica fora e sem dados não há grupos", () => {
    expect(buildRankGroups([g("a", "Ana", "t1", 0, 5)])).toEqual([]);
  });
  it("% acima do teto não esconde as outras metas no geral", () => {
    const geral = buildRankGroups([g("a", "Ana", "t1", 1, 100), g("a", "Ana", "t2", 10, 0)]).find((x) => x.key === "geral")!;
    expect(geral.people[0].pct).toBe(75);
  });
});
