import { describe, expect, it } from "vitest";
import {
  arrivalMessage, buyListText, pedidosAccess, pedidosIsManager, countByStatus, groupRequests, normItem, whatsappLink, whatsappPhone,
  type OrderRequest,
} from "../lib/pedidos";

let n = 0;
function req(over: Partial<OrderRequest>): OrderRequest {
  n += 1;
  return {
    id: `id-${n}`, store_id: "s1", created_by: "u1", item: "iPhone 13 128GB", category: "aparelho", quantity: 1,
    customer_name: null, customer_phone: null, notify_customer: true, notes: null, status: "pending",
    created_at: `2026-12-${String(10 + n).padStart(2, "0")}T12:00:00Z`, ...over,
  };
}

describe("normItem", () => {
  it("ignora maiúsculas, acento, espaço e pontuação", () => {
    expect(normItem("iPhone 13  128GB")).toBe(normItem("iphone13 128 gb"));
    expect(normItem("Cabo Tipo-C")).toBe(normItem("cabo tipo c"));
    expect(normItem("Película")).toBe("pelicula");
  });
});

describe("groupRequests", () => {
  it("junta o mesmo produto escrito de jeitos diferentes e soma as unidades", () => {
    const g = groupRequests([
      req({ item: "iPhone 13 128GB", quantity: 1 }),
      req({ item: "iphone 13 128gb", quantity: 2 }),
      req({ item: "iPhone 13 128GB", quantity: 1 }),
      req({ item: "Carregador 20W", category: "acessorio", quantity: 1 }),
    ]);
    expect(g).toHaveLength(2);
    expect(g[0].item).toBe("iPhone 13 128GB"); // nome mais usado
    expect(g[0].totalQty).toBe(4);
    expect(g[0].rows).toHaveLength(3);
    expect(g[1].item).toBe("Carregador 20W");
  });

  it("o mais pedido vem primeiro", () => {
    const g = groupRequests([req({ item: "A1", quantity: 1 }), req({ item: "B2", quantity: 5 })]);
    expect(g.map((x) => x.item)).toEqual(["B2", "A1"]);
  });
});

describe("buyListText", () => {
  it("lista só o que falta comprar", () => {
    const t = buyListText([
      req({ item: "Capa S23", quantity: 2 }),
      req({ item: "Capa s23", quantity: 1 }),
      req({ item: "Fone", status: "ordered" }),
      req({ item: "Cabo", status: "cancelled" }),
    ]);
    expect(t.toLowerCase()).toBe("3x capa s23");
  });
  it("vazio quando não falta nada", () => {
    expect(buyListText([req({ status: "arrived" })])).toBe("");
  });
});

describe("countByStatus", () => {
  it("conta por status", () => {
    const c = countByStatus([req({}), req({}), req({ status: "arrived" })]);
    expect(c.pending).toBe(2);
    expect(c.arrived).toBe(1);
    expect(c.cancelled).toBe(0);
  });
});

describe("whatsapp", () => {
  it("aceita celular com ou sem 55 e rejeita número curto", () => {
    expect(whatsappPhone("(11) 98888-7777")).toBe("5511988887777");
    expect(whatsappPhone("5511988887777")).toBe("5511988887777");
    expect(whatsappPhone("11 3888-7777")).toBe("551138887777");
    expect(whatsappPhone("9888")).toBeNull();
    expect(whatsappPhone(null)).toBeNull();
  });
  it("monta o link com o texto codificado", () => {
    const link = whatsappLink("11988887777", arrivalMessage("Maria Souza", "iPhone 13", "Restaura Phone"));
    expect(link).toContain("https://wa.me/5511988887777?text=");
    expect(decodeURIComponent(link!.split("text=")[1])).toContain("Oi Maria!");
    expect(whatsappLink("123", "oi")).toBeNull();
  });
  it("mensagem sem nome do cliente", () => {
    expect(arrivalMessage(null, " Capa ", "Loja")).toMatch(/^Oi! Chegou o Capa /);
  });
});



describe("pedidosAccess", () => {
  it("gerência sempre entra", () => {
    expect(pedidosAccess("admin", {})).toBe("allowed");
    expect(pedidosAccess("gerente", null)).toBe("allowed");
    expect(pedidosIsManager("vendedor")).toBe(false);
  });
  it("vendedora entra com Pedidos ou com Vendas; sem nenhuma, não", () => {
    expect(pedidosAccess("vendedor", { pedidos: true })).toBe("allowed");
    expect(pedidosAccess("vendedor", { vendas: true })).toBe("allowed");
    expect(pedidosAccess("vendedor", { estoque: true })).toBe("denied");
  });
  it("sem papel carregado, espera", () => {
    expect(pedidosAccess(null, null)).toBe("loading");
  });
});
