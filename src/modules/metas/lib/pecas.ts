// Compliance de peças: toda peça paga precisa ter destino (OS, reparo, estoque com código ou devolução).

export type PartDestination = "estoque" | "os" | "reparo" | "devolvida" | "sem_destino";

export interface PartRow {
  product_id: string;
  part_code: string | null;
  name: string;
  cost_price: number;
  supplier_name: string | null;
  bought_at: string;
  bought_by: string | null;
  status: string;
  destination: PartDestination;
  service_order_id: string | null;
  technician_id: string | null;
  used_at: string | null;
  days_idle: number | null;
}

export const ALERT_DAYS = 7;

export const DESTINATION_LABEL: Record<PartDestination, string> = {
  estoque: "Em estoque", os: "Usada em OS", reparo: "Usada em reparo", devolvida: "Devolvida", sem_destino: "Sem destino",
};

/** Peça em estoque há mais tempo que o limite: comprada e não usada. */
export const isParked = (p: PartRow, days = ALERT_DAYS): boolean => p.destination === "estoque" && (p.days_idle ?? 0) >= days;

export interface PartsSummary {
  total: number;
  byDestination: Record<PartDestination, number>;
  parked: PartRow[];
  noDestination: PartRow[];
  parkedValue: number;
  noDestinationValue: number;
  /** % das peças compradas que já têm destino de uso ou devolução (estoque recente conta como ok). */
  complianceRate: number;
}

export function summarizeParts(rows: PartRow[], days = ALERT_DAYS): PartsSummary {
  const byDestination: Record<PartDestination, number> = { estoque: 0, os: 0, reparo: 0, devolvida: 0, sem_destino: 0 };
  for (const r of rows) byDestination[r.destination]++;
  const parked = rows.filter((r) => isParked(r, days)).sort((a, b) => (b.days_idle ?? 0) - (a.days_idle ?? 0));
  const noDestination = rows.filter((r) => r.destination === "sem_destino");
  const sum = (l: PartRow[]) => l.reduce((a, r) => a + Number(r.cost_price || 0), 0);
  const bad = parked.length + noDestination.length;
  return {
    total: rows.length, byDestination, parked, noDestination,
    parkedValue: sum(parked), noDestinationValue: sum(noDestination),
    complianceRate: rows.length ? Math.round(((rows.length - bad) / rows.length) * 100) : 100,
  };
}

/** Por pessoa que comprou: quantas compras, quantas ficaram paradas/sem destino. */
export function byBuyer(rows: PartRow[], days = ALERT_DAYS): { user_id: string; bought: number; used: number; bad: number; badValue: number }[] {
  const m = new Map<string, { user_id: string; bought: number; used: number; bad: number; badValue: number }>();
  for (const r of rows) {
    if (!r.bought_by) continue;
    const e = m.get(r.bought_by) ?? { user_id: r.bought_by, bought: 0, used: 0, bad: 0, badValue: 0 };
    e.bought++;
    if (r.destination === "os" || r.destination === "reparo") e.used++;
    if (isParked(r, days) || r.destination === "sem_destino") { e.bad++; e.badValue += Number(r.cost_price || 0); }
    m.set(r.bought_by, e);
  }
  return [...m.values()].sort((a, b) => b.bad - a.bad || b.bought - a.bought);
}
