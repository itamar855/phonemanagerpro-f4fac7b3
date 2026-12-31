import { describe, expect, it } from "vitest";
import { buildPayroll, capStatus, effectiveAdvanceCap, maxSalaryDiscount, payrollTotals, planPayment, validateSalaryPayment, type PayProfile, type SalaryPaymentRow } from "./payroll";

const prof = (over: Partial<PayProfile> = {}): PayProfile => ({ user_id: "u1", base_salary: 1500, advance_cap: null, pay_day: 5, active: true, ...over });
const pay = (over: Partial<SalaryPaymentRow> = {}): SalaryPaymentRow => ({ id: "p1", user_id: "u1", competence: "2026-12-01", gross_amount: 1500, advance_discount: 0, net_amount: 1500, status: "paid", paid_at: "2026-12-05T12:00:00Z", ...over });

describe("teto do vale", () => {
  it("usa o teto do dono; sem teto usa o salário; sem nenhum dos dois não tem teto", () => {
    expect(effectiveAdvanceCap(prof({ advance_cap: 800 }))).toBe(800);
    expect(effectiveAdvanceCap(prof())).toBe(1500);
    expect(effectiveAdvanceCap(prof({ base_salary: null }))).toBeNull();
    expect(effectiveAdvanceCap(prof({ base_salary: 0 }))).toBeNull();
    expect(effectiveAdvanceCap(null)).toBeNull();
  });
  it("teto zero definido pelo dono vale zero (não cai no salário)", () => {
    expect(effectiveAdvanceCap(prof({ advance_cap: 0 }))).toBe(0);
  });
  it("situação do vale frente ao teto", () => {
    expect(capStatus(500, 1500)).toBe("within");
    expect(capStatus(1500, 1500)).toBe("within");
    expect(capStatus(1500.01, 1500)).toBe("above");
    expect(capStatus(10, null)).toBe("no_cap");
  });
});

describe("desconto do vale: primeiro do salário, depois da comissão", () => {
  it("o salário cobre o vale inteiro", () => {
    const p = planPayment({ salary: 1500, commission: 300, advanceBalance: 400 });
    expect(p).toMatchObject({ salaryDiscount: 400, commissionDiscount: 0, salaryNet: 1100, commissionNet: 300, totalNet: 1400, advanceLeft: 0 });
  });
  it("o salário não cobre: o resto sai da comissão", () => {
    const p = planPayment({ salary: 300, commission: 500, advanceBalance: 700 });
    expect(p).toMatchObject({ salaryDiscount: 300, commissionDiscount: 400, salaryNet: 0, commissionNet: 100, totalNet: 100, advanceLeft: 0 });
  });
  it("nada cobre: sobra vale para o mês seguinte, e a comissão paga ao menos R$ 0,01", () => {
    const p = planPayment({ salary: 100, commission: 50, advanceBalance: 1000 });
    expect(p.salaryDiscount).toBe(100);
    expect(p.commissionDiscount).toBe(49.99);
    expect(p.commissionNet).toBe(0.01);
    expect(p.advanceLeft).toBe(850.01);
  });
  it("sem vale: nada muda", () => {
    const p = planPayment({ salary: 1500, commission: 200, advanceBalance: 0 });
    expect(p).toMatchObject({ salaryDiscount: 0, commissionDiscount: 0, totalNet: 1700, advanceLeft: 0 });
  });
  it("só comissão (sem salário): o vale sai da comissão", () => {
    const p = planPayment({ salary: 0, commission: 600, advanceBalance: 200 });
    expect(p).toMatchObject({ salaryDiscount: 0, commissionDiscount: 200, commissionNet: 400 });
  });
  it("vale igual ao salário zera o líquido do salário", () => {
    expect(planPayment({ salary: 1500, commission: 0, advanceBalance: 1500 })).toMatchObject({ salaryDiscount: 1500, salaryNet: 0, advanceLeft: 0 });
  });
  it("valores negativos ou inválidos viram zero e não quebram", () => {
    const p = planPayment({ salary: -5, commission: Number.NaN, advanceBalance: -10 });
    expect(p).toMatchObject({ salary: 0, commission: 0, advanceBalance: 0, totalNet: 0, advanceLeft: 0 });
  });
  it("nunca desconta mais que o saldo (centavos)", () => {
    const p = planPayment({ salary: 1000.1, commission: 0, advanceBalance: 0.3 });
    expect(p.salaryDiscount).toBe(0.3);
    expect(p.salaryNet).toBe(999.8);
  });
});

describe("monta a folha por pessoa", () => {
  const members = [{ user_id: "u1", name: "Ana" }, { user_id: "u2", name: "Bruno" }, { user_id: "u3", name: "Carla" }, { user_id: "u4", name: "Davi" }, { user_id: "u5", name: "Eva" }];
  const profiles = [prof({ user_id: "u1" }), prof({ user_id: "u2", base_salary: null }), prof({ user_id: "u4", active: false })];
  const commission = [{ userId: "u1", toPay: 300, blocked: 50, advanceBalance: 400 }, { userId: "u2", toPay: 600, blocked: 0, advanceBalance: 200 }];

  it("classifica: a pagar, só comissão, sem cadastro e inativo", () => {
    const r = buildPayroll({ members, profiles, payments: [], commission, month: "2026-12" });
    const by = Object.fromEntries(r.map((p) => [p.userId, p.salaryState]));
    expect(by).toEqual({ u1: "due", u2: "commission_only", u3: "unregistered", u4: "inactive", u5: "unregistered" });
  });
  it("ordem: salário a pagar, pago, só comissão, sem cadastro, inativo; depois por nome", () => {
    const r = buildPayroll({ members, profiles: [...profiles, prof({ user_id: "u3" })], payments: [pay({ user_id: "u3" })], commission, month: "2026-12" });
    expect(r.map((p) => p.userId)).toEqual(["u1", "u3", "u2", "u5", "u4"]);
  });
  it("salário a pagar: sugere o desconto do vale e o líquido", () => {
    const r = buildPayroll({ members, profiles, payments: [], commission, month: "2026-12" });
    const ana = r.find((p) => p.userId === "u1")!;
    expect(ana.baseSalary).toBe(1500);
    expect(ana.plan).toMatchObject({ salaryDiscount: 400, salaryNet: 1100, commissionNet: 300, totalNet: 1400 });
    expect(ana.capState).toBe("within");
    expect(ana.commissionBlocked).toBe(50);
  });
  it("só comissão: o vale sai da comissão e não há salário a pagar", () => {
    const bruno = buildPayroll({ members, profiles, payments: [], commission, month: "2026-12" }).find((p) => p.userId === "u2")!;
    expect(bruno.plan).toMatchObject({ salary: 0, commissionDiscount: 200, commissionNet: 400 });
    expect(bruno.capState).toBe("no_cap");
  });
  it("salário já pago no mês: marca pago e não conta de novo no plano", () => {
    const ana = buildPayroll({ members, profiles, payments: [pay({ advance_discount: 400, net_amount: 1100 })], commission: [{ userId: "u1", toPay: 300, blocked: 0, advanceBalance: 0 }], month: "2026-12" }).find((p) => p.userId === "u1")!;
    expect(ana.salaryState).toBe("paid");
    expect(ana.paid).toMatchObject({ net: 1100, discount: 400 });
    expect(ana.plan.salary).toBe(0);
    expect(ana.plan.totalNet).toBe(300);
  });
  it("pagamento anulado ou de outro mês não conta", () => {
    const cancelado = buildPayroll({ members, profiles, payments: [pay({ status: "cancelled" })], commission, month: "2026-12" });
    expect(cancelado.find((p) => p.userId === "u1")!.salaryState).toBe("due");
    const outroMes = buildPayroll({ members, profiles, payments: [pay({ competence: "2026-11-01" })], commission, month: "2026-12" });
    expect(outroMes.find((p) => p.userId === "u1")!.salaryState).toBe("due");
  });
  it("vale acima do teto aparece como acima", () => {
    const r = buildPayroll({ members, profiles: [prof({ user_id: "u1", advance_cap: 300 })], payments: [], commission, month: "2026-12" });
    expect(r.find((p) => p.userId === "u1")!.capState).toBe("above");
  });
  it("totais da folha", () => {
    const r = buildPayroll({ members, profiles, payments: [], commission, month: "2026-12" });
    expect(payrollTotals(r)).toEqual({ salaryDue: 1500, salaryPaid: 0, commission: 900, advance: 600, net: 1800 });
  });
});

describe("conferência antes de pagar o salário", () => {
  const ok = { grossAmount: 1500, discount: 400, advanceBalance: 400, method: "pix", accountId: "a1" };
  it("pagamento certo passa", () => { expect(validateSalaryPayment(ok)).toBeNull(); });
  it("barra valor zero, forma errada, sem conta, desconto negativo e desconto acima do vale ou do salário", () => {
    expect(validateSalaryPayment({ ...ok, grossAmount: 0 })).toMatch(/valor do salário/);
    expect(validateSalaryPayment({ ...ok, method: "dinheiro" })).toMatch(/Pix ou transferência/);
    expect(validateSalaryPayment({ ...ok, accountId: null })).toMatch(/conta bancária/);
    expect(validateSalaryPayment({ ...ok, discount: -1 })).toMatch(/negativo/);
    expect(validateSalaryPayment({ ...ok, discount: 401 })).toMatch(/vale em aberto/);
    expect(validateSalaryPayment({ ...ok, grossAmount: 300, discount: 400, advanceBalance: 900 })).toMatch(/passar do salário/);
  });
  it("transferência também vale; desconto zero sem vale também", () => {
    expect(validateSalaryPayment({ ...ok, method: "transferencia" })).toBeNull();
    expect(validateSalaryPayment({ ...ok, discount: 0, advanceBalance: 0 })).toBeNull();
  });
  it("maior desconto que cabe", () => {
    expect(maxSalaryDiscount(1500, 400)).toBe(400);
    expect(maxSalaryDiscount(300, 900)).toBe(300);
    expect(maxSalaryDiscount(1500, 0)).toBe(0);
    expect(maxSalaryDiscount(-1, 50)).toBe(0);
  });
});
