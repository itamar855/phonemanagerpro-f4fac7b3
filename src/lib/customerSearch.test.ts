import { describe, expect, it } from "vitest";
import { canCreateCustomer, searchCustomers } from "./customerSearch";
import { readTradeInHandoff } from "./tradeinHandoff";

const list = [
  { id: "1", name: "Maria Souza", phone: "(87) 99999-1111", cpf: "123.456.789-00" },
  { id: "2", name: "João Maria", phone: null, cpf: null },
  { id: "3", name: "Pedro Lima", phone: "87988887777", cpf: "98765432100" },
];

describe("busca de cliente", () => {
  it("só começa com 2 caracteres", () => {
    expect(searchCustomers(list, "")).toEqual([]);
    expect(searchCustomers(list, "m")).toEqual([]);
    expect(searchCustomers(list, "  ")).toEqual([]);
  });
  it("acha por nome (sem diferenciar maiúscula)", () => {
    expect(searchCustomers(list, "maria").map((c) => c.id)).toEqual(["1", "2"]);
  });
  it("acha telefone e CPF com ou sem pontuação", () => {
    expect(searchCustomers(list, "99999-1111").map((c) => c.id)).toEqual(["1"]);
    expect(searchCustomers(list, "999991111").map((c) => c.id)).toEqual(["1"]);
    expect(searchCustomers(list, "87988887777").map((c) => c.id)).toEqual(["3"]);
    expect(searchCustomers(list, "(87) 98888").map((c) => c.id)).toEqual(["3"]);
    expect(searchCustomers(list, "123.456.789").map((c) => c.id)).toEqual(["1"]);
    expect(searchCustomers(list, "98765432").map((c) => c.id)).toEqual(["3"]);
  });
  it("respeita o limite", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: `Ana ${i}` }));
    expect(searchCustomers(many, "ana")).toHaveLength(5);
    expect(searchCustomers(many, "ana", 8)).toHaveLength(8);
  });
  it("cadastro novo precisa de nome", () => {
    expect(canCreateCustomer("")).toBe(false);
    expect(canCreateCustomer(" a ")).toBe(false);
    expect(canCreateCustomer("Ana")).toBe(true);
  });
});

describe("passagem para a Nova Venda leva o cliente cadastrado", () => {
  const base = { evaluationId: "e", name: "iPhone 13", value: 1000 };
  it("com id de cliente", () => {
    expect(readTradeInHandoff({ tradeIn: { ...base, customerId: "c1", customerName: "Ana" } })).toMatchObject({ customerId: "c1", customerName: "Ana" });
  });
  it("sem id (avaliação antiga) segue só com o nome", () => {
    expect(readTradeInHandoff({ tradeIn: { ...base, customerName: "Ana" } })).toMatchObject({ customerId: null, customerName: "Ana" });
  });
  it("id inválido é ignorado", () => {
    expect(readTradeInHandoff({ tradeIn: { ...base, customerId: 5 } })?.customerId).toBeNull();
  });
});
