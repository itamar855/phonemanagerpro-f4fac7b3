// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CommissionPanel } from "../components/CommissionPanel";

describe("painel de comissão da avaliação", () => {
  it("sem regra (módulo desligado) não aparece nada", () => {
    const { container } = render(<CommissionPanel rule={null} offerMin={1800} offerMax={2000} />);
    expect(container.firstChild).toBeNull();
  });
  it("mostra o máximo no piso e some com aparelho bloqueado", () => {
    render(<CommissionPanel rule={{ mode: "percent", value: 50 }} offerMin={1800} offerMax={2000} />);
    expect(screen.getByLabelText("Sua comissão estimada").textContent).toMatch(/até R\$\s?100/);
  });
  it("com valor fechado calcula na hora; acima do teto dá zero", () => {
    const { rerender } = render(<CommissionPanel rule={{ mode: "percent", value: 10 }} offerMin={1800} offerMax={2000} agreed={1500} />);
    expect(screen.getByLabelText("Sua comissão estimada").textContent).toMatch(/R\$\s?50/);
    rerender(<CommissionPanel rule={{ mode: "percent", value: 10 }} offerMin={1800} offerMax={2000} agreed={2100} />);
    expect(screen.getByLabelText("Sua comissão estimada").textContent).toMatch(/R\$\s?0/);
  });
  it("dá para esconder o valor do cliente", () => {
    render(<CommissionPanel rule={{ mode: "percent", value: 50 }} offerMin={1800} offerMax={2000} />);
    fireEvent.click(screen.getByLabelText("Esconder minha comissão"));
    expect(screen.getByLabelText("Sua comissão estimada").textContent).toContain("•••");
  });
  it("bloqueado não mostra", () => {
    const { container } = render(<CommissionPanel rule={{ mode: "percent", value: 50 }} offerMin={0} offerMax={0} blocked />);
    expect(container.firstChild).toBeNull();
  });
});
