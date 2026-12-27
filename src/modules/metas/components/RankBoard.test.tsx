// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BOARDS, buildBoard, type CountRow } from "../lib/boards";
import { RankBoard } from "./RankBoard";
import { TierHero } from "./TierHero";

afterEach(cleanup);
const r = (id: string, name: string, source: string, qty: number): CountRow => ({ user_id: id, person_name: name, user_role: "vendedor", source, qty });
const phones = BOARDS.find((b) => b.key === "phones")!;

describe("ranking por categoria (tela)", () => {
  const rows = [r("a", "Ana", "phones", 11), r("b", "Bia", "phones", 8), r("c", "Caio", "phones", 6), r("d", "Duda", "phones", 5), r("e", "Eva", "phones", 2)];
  it("mostra o pódio, a faixa de cada um e a sua posição quando está fora do top 3", () => {
    render(<RankBoard def={phones} entries={buildBoard(rows, "phones")} meId="d" showTier />);
    expect(screen.getByText("Você: 4º")).toBeTruthy();
    expect(screen.getByText("Duda (você)")).toBeTruthy();
    expect(screen.queryByText("Eva")).toBeNull(); // 5º e não sou eu: fora da vista
    expect(screen.getAllByText("10%").length).toBeGreaterThan(0);
    expect(screen.getByText(/Faltam/).textContent).toMatch(/1 celular/);
  });
  it("categoria vazia mostra aviso em vez de lista", () => {
    render(<RankBoard def={BOARDS.find((b) => b.key === "os_done")!} entries={[]} meId="x" />);
    expect(screen.getByText(/Ninguém pontuou/)).toBeTruthy();
  });
  it("liderança: avisa que está na frente", () => {
    render(<RankBoard def={phones} entries={buildBoard(rows, "phones")} meId="a" showTier />);
    expect(screen.getByText(/Você está na frente/)).toBeTruthy();
  });
});

describe("Sua faixa (tela)", () => {
  it("11 celulares: 10%, faltam 64 para 12% e a barra de 5 a 75", () => {
    render(<TierHero count={11} />);
    expect(screen.getByText("10%", { selector: "p.font-display" })).toBeTruthy();
    expect(screen.getByText("64")).toBeTruthy();
    expect(screen.getByText("Próxima: 12%")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-label")).toBe("11 de 75 celulares para a faixa de 12%");
  });
  it("faixa máxima não pede mais nada", () => {
    render(<TierHero count={90} />);
    expect(screen.getByText("Faixa máxima!")).toBeTruthy();
  });
});
