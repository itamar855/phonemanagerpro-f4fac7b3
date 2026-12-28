import { describe, expect, it } from "vitest";
import { groupNav } from "./navGroups";

const it_ = (label: string, group?: string) => ({ label, path: `/${label}`, group });

describe("groupNav", () => {
  it("agrupa e mantém a ordem; a pasta fica onde está o primeiro item dela", () => {
    const r = groupNav([it_("A"), it_("T", "financeiro"), it_("B"), it_("R", "financeiro"), it_("C", "config")]);
    expect(r.map((n) => (n.kind === "item" ? n.item.label : `[${n.id}:${n.children.map((c) => c.label).join(",")}]`))).toEqual(["A", "[financeiro:T,R]", "B", "[config:C]"]);
  });
  it("sem itens de uma pasta, ela não aparece", () => {
    expect(groupNav([it_("A"), it_("B")]).every((n) => n.kind === "item")).toBe(true);
    expect(groupNav([])).toEqual([]);
  });
});
