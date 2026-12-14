import { describe, expect, it } from "vitest";
import { byBuyer, isParked, summarizeParts, type PartRow } from "../lib/pecas";

const row = (o: Partial<PartRow>): PartRow => ({
  product_id: "p", part_code: null, name: "Tela", cost_price: 100, supplier_name: null, bought_at: "2026-12-01T10:00:00Z", bought_by: "u1",
  status: "in_stock", destination: "estoque", service_order_id: null, technician_id: null, used_at: null, days_idle: 0, ...o,
});

describe("compliance de peças", () => {
  it("peça em estoque só vira alerta a partir do limite de dias", () => {
    expect(isParked(row({ days_idle: 6 }))).toBe(false);
    expect(isParked(row({ days_idle: 7 }))).toBe(true);
    expect(isParked(row({ destination: "os", days_idle: 30 }))).toBe(false);
  });
  it("resume destinos, valor parado e taxa de conformidade", () => {
    const s = summarizeParts([
      row({ destination: "os" }), row({ destination: "reparo" }), row({ destination: "devolvida" }),
      row({ days_idle: 10, cost_price: 80 }), row({ destination: "sem_destino", cost_price: 20 }),
    ]);
    expect(s.total).toBe(5);
    expect(s.parked).toHaveLength(1);
    expect(s.parkedValue).toBe(80);
    expect(s.noDestinationValue).toBe(20);
    expect(s.complianceRate).toBe(60);
  });
  it("sem peças a conformidade é 100%", () => expect(summarizeParts([]).complianceRate).toBe(100));
  it("ranking por quem comprou põe quem tem mais peça parada primeiro", () => {
    const r = byBuyer([
      row({ bought_by: "a", destination: "os" }), row({ bought_by: "a", destination: "os" }),
      row({ bought_by: "b", days_idle: 9, cost_price: 50 }), row({ bought_by: "b", destination: "os" }),
    ]);
    expect(r[0]).toMatchObject({ user_id: "b", bought: 2, used: 1, bad: 1, badValue: 50 });
  });
});
