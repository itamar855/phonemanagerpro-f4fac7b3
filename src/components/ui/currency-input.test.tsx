// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { CurrencyInput, displayTyped, dotValue, formatMoney2 } from "./currency-input";

describe("máscara de reais", () => {
  it("milhar com ponto e centavos com vírgula", () => {
    expect(displayTyped("3500")).toBe("3.500");
    expect(displayTyped("1234567")).toBe("1.234.567");
    expect(displayTyped("3500,5")).toBe("3.500,5");
    expect(displayTyped("3.500,50")).toBe("3.500,50");
    expect(displayTyped("R$ 12")).toBe("12");
    expect(displayTyped("")).toBe("");
    expect(displayTyped(",5")).toBe("0,5");
  });
  it("valor com ponto decimal para o formulário", () => {
    expect(dotValue("3.500,50")).toBe("3500.50");
    expect(dotValue("3.500")).toBe("3500");
    expect(dotValue("1500.50")).toBe("1500.50");
    expect(dotValue("1.500")).toBe("1500");
    expect(dotValue("abc")).toBe("");
    expect(dotValue("12,")).toBe("12");
  });
  it("formata com duas casas", () => { expect(formatMoney2(3500)).toBe("3.500,00"); expect(formatMoney2(0.5)).toBe("0,50"); });
});

function Harness({ initial = "", emit }: { initial?: string; emit?: "br" }) {
  const [v, setV] = useState(initial);
  return <><CurrencyInput aria-label="valor" value={v} emit={emit} onChange={(e) => setV(e.target.value)} /><output data-testid="out">{v}</output></>;
}

describe("campo CurrencyInput", () => {
  it("mostra o valor formatado e devolve com ponto", () => {
    render(<Harness initial="3500.5" />);
    const input = screen.getByLabelText("valor") as HTMLInputElement;
    expect(input.value).toBe("3.500,50");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "1200,75" } });
    expect(input.value).toBe("1.200,75");
    expect(screen.getByTestId("out").textContent).toBe("1200.75");
  });
  it("completa os centavos ao sair do campo", () => {
    render(<Harness />);
    const input = screen.getByLabelText("valor") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "2000" } });
    expect(input.value).toBe("2.000");
    fireEvent.blur(input);
    expect(input.value).toBe("2.000,00");
    expect(screen.getByTestId("out").textContent).toBe("2000");
  });
  it("acompanha mudança de fora (formulário limpo)", () => {
    const { rerender } = render(<CurrencyInput aria-label="v" value="100" onChange={vi.fn()} />);
    expect((screen.getByLabelText("v") as HTMLInputElement).value).toBe("100,00");
    rerender(<CurrencyInput aria-label="v" value="" onChange={vi.fn()} />);
    expect((screen.getByLabelText("v") as HTMLInputElement).value).toBe("");
  });
  it("emit br devolve texto em português", () => {
    render(<Harness emit="br" />);
    const input = screen.getByLabelText("valor") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "4350" } });
    expect(screen.getByTestId("out").textContent).toBe("4.350");
  });
});
