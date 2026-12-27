import { describe, expect, it } from "vitest";
import { BOARDS, buildBoard, myPlace, tierProgress, type CountRow } from "./boards";

const row = (user_id: string, person_name: string, source: string, qty: number): CountRow => ({ user_id, person_name, user_role: "vendedor", source, qty });

describe("rankings por categoria", () => {
  const rows = [row("a", "Ana", "phones", 11), row("b", "Bia", "phones", 5), row("c", "Caio", "phones", 5), row("d", "Duda", "phones", 0), row("a", "Ana", "acc_premium", 3)];
  it("ordena por quantidade e empate divide o lugar (1º, 2º, 2º)", () => {
    const b = buildBoard(rows, "phones");
    expect(b.map((e) => [e.name, e.qty, e.rank])).toEqual([["Ana", 11, 1], ["Bia", 5, 2], ["Caio", 5, 2]]);
  });
  it("cada categoria é separada e quem tem zero não entra", () => {
    expect(buildBoard(rows, "acc_premium").map((e) => e.name)).toEqual(["Ana"]);
    expect(buildBoard(rows, "os_done")).toEqual([]);
  });
  it("sua posição e quanto falta para quem está logo acima", () => {
    const b = buildBoard(rows, "phones");
    expect(myPlace(b, "b")).toMatchObject({ behind: 6, entry: { rank: 2 } });
    expect(myPlace(b, "a")?.behind).toBeNull();
    expect(myPlace(b, "zz")).toBeNull();
  });
});

describe("serviços", () => {
  it("aba Serviços: fechados (quem abriu a OS, para comissionar) e concluídos (quem executou) separados", () => {
    expect(BOARDS.filter((b) => b.tab === "servicos").map((b) => b.source)).toEqual(["os_opened", "os_done"]);
    const rows = [row("t", "Tião", "os_done", 7), row("v", "Vera", "os_opened", 20)];
    expect(buildBoard(rows, "os_done").map((e) => e.name)).toEqual(["Tião"]);
    expect(buildBoard(rows, "os_opened").map((e) => e.name)).toEqual(["Vera"]);
  });
});

describe("faixa de comissão", () => {
  it("abaixo de 5: sem comissão e faltam 5 − n para 10%", () => {
    const t = tierProgress(3);
    expect(t).toMatchObject({ percent: 0, from: 0, to: 5, next: { percent: 10, missing: 2 } });
    expect(t.fill).toBe(60);
  });
  it("11 celulares: faixa 10%, barra de 5 a 75 e faltam 64 para 12%", () => {
    const t = tierProgress(11);
    expect(t).toMatchObject({ percent: 10, from: 5, to: 75, next: { percent: 12, missing: 64 } });
    expect(Math.round(t.fill)).toBe(9);
  });
  it("faixa máxima: barra cheia e nada a alcançar", () => {
    expect(tierProgress(90)).toMatchObject({ percent: 14, to: null, next: null, fill: 100 });
  });
  it("virou a faixa: 75 já é 12% e a barra recomeça", () => {
    expect(tierProgress(75)).toMatchObject({ percent: 12, from: 75, to: 85, next: { percent: 14, missing: 10 }, fill: 0 });
  });
});
