// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ServicesPerformedEditor } from "./ServicesPerformedEditor";

afterEach(cleanup);
const setup = (services = [{ description: "", price: "" }], onChange = vi.fn()) => {
  render(<ServicesPerformedEditor services={services} discount="" partsTotal={0} finalPrice="0" onChange={onChange} />);
  return onChange;
};

describe("ServicesPerformedEditor", () => {
  it("cada serviço tem rótulo visível, campo de texto e campo de valor ligados por label", () => {
    setup();
    expect(screen.getByLabelText("Serviço 1")).toBeTruthy();
    expect(screen.getByLabelText(/Valor/)).toBeTruthy();
    expect(screen.getByLabelText("Desconto (R$)")).toBeTruthy();
  });

  it("digitar a descrição avisa a tela", () => {
    const onChange = setup();
    fireEvent.change(screen.getByLabelText("Serviço 1"), { target: { value: "Troca de tela" } });
    expect(onChange).toHaveBeenCalledWith({ services: [{ description: "Troca de tela", price: "" }], discount_amount: "" });
  });

  it("adicionar cria outro bloco e remover tira o serviço", () => {
    const onChange = setup([{ description: "A", price: "" }]);
    fireEvent.click(screen.getByRole("button", { name: /Adicionar serviço/ }));
    expect(onChange).toHaveBeenCalledWith({ services: [{ description: "A", price: "" }, { description: "", price: "" }], discount_amount: "" });
    fireEvent.click(screen.getByRole("button", { name: "Remover serviço 1" }));
    expect(onChange).toHaveBeenLastCalledWith({ services: [], discount_amount: "" });
  });

  it("o botão de remover fica desligado quando só há um serviço vazio", () => {
    setup();
    expect((screen.getByRole("button", { name: "Remover serviço 1" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
