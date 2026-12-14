// Ranking por % da meta (justo entre cargos) e por % de tarefas do EAP cumpridas.
import { overallPct } from "./patent";

export interface RankRow {
  kind: "goal" | "routine";
  user_id: string;
  person_name: string;
  goal_type_id: string | null;
  type_name: string | null;
  unit: "qty" | "money" | null;
  profile: string | null;
  target: number | null;
  value: number | null;
  tasks_done: number | null;
  tasks_total: number | null;
}

export interface Ranked { user_id: string; name: string; pct: number; detail: string }
export interface RankGroup { key: string; title: string; people: Ranked[] }

const CAP = 150; // % da meta que conta no geral: evita que um item gigante esconda os outros
const byPct = (a: Ranked, b: Ranked) => b.pct - a.pct || a.name.localeCompare(b.name);

export function buildRankGroups(rows: RankRow[]): RankGroup[] {
  const goals = rows.filter((r) => r.kind === "goal" && (r.target ?? 0) > 0);
  const groups: RankGroup[] = [];

  // Geral: média do % de cada meta da pessoa
  const byUser = new Map<string, { name: string; pcts: number[] }>();
  for (const r of goals) {
    const e = byUser.get(r.user_id) ?? { name: r.person_name, pcts: [] };
    e.pcts.push(Math.min(CAP, ((r.value ?? 0) / (r.target as number)) * 100));
    byUser.set(r.user_id, e);
  }
  const general = [...byUser.entries()].map(([user_id, e]) => ({ user_id, name: e.name, pct: Math.round(overallPct(e.pcts) * 10) / 10, detail: `${e.pcts.length} meta(s)` })).sort(byPct);
  if (general.length) groups.push({ key: "geral", title: "Geral", people: general });

  // Um ranking por tipo de meta
  const types = new Map<string, { title: string; rows: RankRow[] }>();
  for (const r of goals) {
    const t = types.get(r.goal_type_id as string) ?? { title: r.type_name ?? "Meta", rows: [] };
    t.rows.push(r);
    types.set(r.goal_type_id as string, t);
  }
  for (const [id, t] of types) {
    const people = t.rows.map((r) => ({
      user_id: r.user_id, name: r.person_name,
      pct: Math.round(((r.value ?? 0) / (r.target as number)) * 1000) / 10,
      detail: `${fmt(r.value ?? 0, r.unit)} de ${fmt(r.target as number, r.unit)}`,
    })).sort(byPct);
    groups.push({ key: id, title: t.title, people });
  }

  // EAP: % de tarefas feitas entre as conferidas
  const routine = rows.filter((r) => r.kind === "routine" && (r.tasks_total ?? 0) > 0)
    .map((r) => ({ user_id: r.user_id, name: r.person_name, pct: Math.round(((r.tasks_done ?? 0) / (r.tasks_total as number)) * 1000) / 10, detail: `${r.tasks_done}/${r.tasks_total} tarefas` }))
    .sort(byPct);
  if (routine.length) groups.push({ key: "eap", title: "Tarefas do EAP", people: routine });
  return groups;
}

function fmt(v: number, unit: "qty" | "money" | null): string {
  return unit === "money" ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : String(Math.round(v * 100) / 100);
}
