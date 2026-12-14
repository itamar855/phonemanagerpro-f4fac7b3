// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach } from "vitest";
import { CustomerPicker, type NewCustomerForm } from "./CustomerPicker";

afterEach(cleanup);
const emptyForm: NewCustomerForm = { name: "", phone: "", cpf: "", address: "", email: "", birth: "" };
const base = {
  selected: null, search: "", onSearch: vi.fn(), results: [], onSelect: vi.fn(), onClear: vi.fn(),
  showNew: false, onToggleNew: vi.fn(), newForm: emptyForm, onNewFormChange: vi.fn(), onCreate: vi.fn(),
};

describe("CustomerPicker", () => {
  it("digitar chama a busca", () => {
    const onSearch = vi.fn();
    render(<CustomerPicker {...base} onSearch={onSearch} />);
    fireEvent.change(screen.getByLabelText("Buscar cliente"), { target: { value: "mar" } });
    expect(onSearch).toHaveBeenCalledWith("mar");
  });
  it("lista os resultados e seleciona o clicado", () => {
    const onSelect = vi.fn();
    const c = { id: "1", name: "Maria", phone: "87", cpf: null };
    render(<CustomerPicker {...base} results={[c]} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("option", { name: /Maria/ }));
    expect(onSelect).toHaveBeenCalledWith(c);
  });
  it("cliente escolhido mostra o cartão, o extra e o botão Trocar", () => {
    const onClear = vi.fn();
    render(<CustomerPicker {...base} selected={{ id: "1", name: "Maria", phone: "87", cpf: "123", address: "Rua A" }} onClear={onClear} selectedExtra={<p>3 compra(s)</p>} />);
    expect(screen.getByText("Maria")).toBeTruthy();
    expect(screen.getByText("CPF: 123")).toBeTruthy();
    expect(screen.getByText("3 compra(s)")).toBeTruthy();
    expect(screen.queryByLabelText("Buscar cliente")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Trocar" }));
    expect(onClear).toHaveBeenCalled();
  });
  it("cadastro novo: só habilita Salvar com nome e chama onCreate", () => {
    const onCreate = vi.fn();
    const { rerender } = render(<CustomerPicker {...base} showNew onCreate={onCreate} />);
    const save = screen.getByRole("button", { name: "Salvar e Selecionar" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    rerender(<CustomerPicker {...base} showNew onCreate={onCreate} newForm={{ ...emptyForm, name: "Ana Paula" }} />);
    const save2 = screen.getByRole("button", { name: "Salvar e Selecionar" }) as HTMLButtonElement;
    expect(save2.disabled).toBe(false);
    fireEvent.click(save2);
    expect(onCreate).toHaveBeenCalled();
  });
  it("campos do cadastro novo atualizam o formulário", () => {
    const onNewFormChange = vi.fn();
    render(<CustomerPicker {...base} showNew onNewFormChange={onNewFormChange} />);
    fireEvent.change(screen.getByLabelText("Telefone"), { target: { value: "8799" } });
    expect(onNewFormChange).toHaveBeenCalledWith({ ...emptyForm, phone: "8799" });
  });
  it("durante o salvamento o botão fica desabilitado", () => {
    render(<CustomerPicker {...base} showNew creating newForm={{ ...emptyForm, name: "Ana" }} />);
    expect((screen.getByRole("button", { name: "Salvando..." }) as HTMLButtonElement).disabled).toBe(true);
  });
});
