import { describe, expect, it } from "vitest";
import { calculateOSItemMetrics } from "./osCalculations";
import { calculateTechProductivity } from "./technicianMetrics";

const role = { commission_on_services: true, commission_services_percent: 35 } as any;
const os = (extra: Record<string, unknown> = {}) => ({
  id: "o1", status: "delivered", final_price: 500, estimated_price: 500, technician_id: "ana", delivered_at: "2026-12-10T15:00:00Z", created_at: "2026-12-09T15:00:00Z", ...extra,
});

describe("comissão por quem concluiu a OS", () => {
  it("sem concluinte, a comissão é do técnico da OS (OS antigas)", () => {
    expect(calculateOSItemMetrics(os() as any, [], role).comissaoTecnico).toBeCloseTo(175, 2);
  });

  it("com concluinte, a comissão é calculada com o percentual de quem concluiu", () => {
    expect(calculateOSItemMetrics(os({ completed_by: "bia" }) as any, [], role).comissaoTecnico).toBeCloseTo(175, 2);
  });

  it("a produtividade do técnico que só lançou a OS não conta a OS concluída por outro", () => {
    const orders = [os({ completed_by: "bia" })] as any[];
    const daAna = calculateTechProductivity(orders, [], role, "ana", "2026-12-01", "2026-12-31");
    const daBia = calculateTechProductivity(orders, [], role, "bia", "2026-12-01", "2026-12-31");
    expect(JSON.stringify(daAna)).not.toContain("175");
    expect(JSON.stringify(daBia)).toContain("175");
  });
});
