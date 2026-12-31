// Folha de pagamento (tela "Pagamentos", só do dono): contas puras, sem banco.
// Regras decididas pelo dono em 31/12/2026:
//  - o vale em aberto é descontado primeiro do SALÁRIO; se o salário não cobrir, o resto sai da COMISSÃO;
//  - nunca desconta mais que o saldo do vale nem mais que o valor daquele pagamento;
//  - o teto do vale é o salário base (ou o teto que o dono definiu para a pessoa); sem salário e sem teto = sem teto cadastrado.

export interface PayProfile {
  user_id: string;
  base_salary: number | string | null;
  advance_cap: number | string | null;
  pay_day: number | null;
  active: boolean;
}

export interface SalaryPaymentRow {
  id: string;
  user_id: string;
  competence: string; // YYYY-MM-01
  gross_amount: number | string;
  advance_discount: number | string;
  net_amount: number | string;
  payment_method?: string | null;
  status: "paid" | "cancelled" | string;
  paid_at: string;
}

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Teto do vale da pessoa: o que o dono definiu ou, na falta, o salário base. null = sem teto cadastrado. */
export function effectiveAdvanceCap(p: Pick<PayProfile, "base_salary" | "advance_cap"> | null | undefined): number | null {
  if (!p) return null;
  if (p.advance_cap !== null && p.advance_cap !== undefined && p.advance_cap !== "") return cents(num(p.advance_cap));
  if (p.base_salary !== null && p.base_salary !== undefined && p.base_salary !== "" && num(p.base_salary) > 0) return cents(num(p.base_salary));
  return null;
}

export type CapStatus = "no_cap" | "within" | "above";
/** Situação do vale em aberto frente ao teto. */
export function capStatus(openBalance: number, cap: number | null): CapStatus {
  if (cap === null) return "no_cap";
  return cents(openBalance) > cap + 0.005 ? "above" : "within";
}

export interface PaymentPlan {
  salary: number;
  commission: number;
  advanceBalance: number;
  /** vale descontado do salário */
  salaryDiscount: number;
  /** vale descontado da comissão (o que o salário não cobriu) */
  commissionDiscount: number;
  salaryNet: number;
  commissionNet: number;
  totalNet: number;
  /** vale que continua em aberto para o mês seguinte */
  advanceLeft: number;
}

/** Desconto sugerido: primeiro do salário, depois da comissão. A comissão sempre paga ao menos R$ 0,01. */
export function planPayment(input: { salary: number; commission: number; advanceBalance: number }): PaymentPlan {
  const salary = Math.max(0, cents(num(input.salary)));
  const commission = Math.max(0, cents(num(input.commission)));
  const balance = Math.max(0, cents(num(input.advanceBalance)));
  const salaryDiscount = Math.min(balance, salary);
  const commissionRoom = Math.max(0, cents(commission - 0.01));
  const commissionDiscount = Math.min(cents(balance - salaryDiscount), commissionRoom);
  const salaryNet = cents(salary - salaryDiscount);
  const commissionNet = cents(commission - commissionDiscount);
  return {
    salary, commission, advanceBalance: balance,
    salaryDiscount: cents(salaryDiscount), commissionDiscount: cents(commissionDiscount),
    salaryNet, commissionNet, totalNet: cents(salaryNet + commissionNet),
    advanceLeft: cents(balance - salaryDiscount - commissionDiscount),
  };
}

export type SalaryState = "unregistered" | "commission_only" | "inactive" | "due" | "paid";

export interface PayrollPerson {
  userId: string;
  name: string;
  salaryState: SalaryState;
  baseSalary: number | null;
  advanceCap: number | null;
  capState: CapStatus;
  payDay: number | null;
  /** pagamento de salário do mês, se já foi pago */
  paid: { id: string; gross: number; net: number; discount: number; paidAt: string; method: string | null } | null;
  commissionToPay: number;
  commissionBlocked: number;
  advanceBalance: number;
  plan: PaymentPlan;
}

export interface PayrollInput {
  members: { user_id: string; name: string }[];
  profiles: PayProfile[];
  payments: SalaryPaymentRow[];
  /** comissão por pessoa (painel do Agente) */
  commission: { userId: string; toPay: number; blocked: number; advanceBalance: number }[];
  /** mês pago, YYYY-MM */
  month: string;
}

/** Junta cadastro, pagamentos do mês e comissão numa linha por pessoa (quem recebe salário primeiro, depois por nome). */
export function buildPayroll(input: PayrollInput): PayrollPerson[] {
  const competence = `${input.month}-01`;
  const profileOf = new Map(input.profiles.map((p) => [p.user_id, p]));
  const commOf = new Map(input.commission.map((c) => [c.userId, c]));
  const paidOf = new Map<string, SalaryPaymentRow>();
  for (const s of input.payments) if (s.status === "paid" && s.competence === competence) paidOf.set(s.user_id, s);

  const out: PayrollPerson[] = input.members.map((m) => {
    const prof = profileOf.get(m.user_id);
    const comm = commOf.get(m.user_id);
    const base = prof && prof.base_salary !== null && prof.base_salary !== "" && num(prof.base_salary) > 0 ? cents(num(prof.base_salary)) : null;
    const pay = paidOf.get(m.user_id);
    const salaryState: SalaryState = !prof ? "unregistered" : !prof.active ? "inactive" : base === null ? "commission_only" : pay ? "paid" : "due";
    const advanceBalance = Math.max(0, cents(num(comm?.advanceBalance)));
    const cap = effectiveAdvanceCap(prof);
    const commissionToPay = Math.max(0, cents(num(comm?.toPay)));
    // quem já teve o salário pago neste mês não tem mais salário a descontar
    const salaryForPlan = salaryState === "due" ? (base ?? 0) : 0;
    return {
      userId: m.user_id, name: m.name, salaryState, baseSalary: base, advanceCap: cap,
      capState: capStatus(advanceBalance, cap), payDay: prof?.pay_day ?? null,
      paid: pay ? { id: pay.id, gross: cents(num(pay.gross_amount)), net: cents(num(pay.net_amount)), discount: cents(num(pay.advance_discount)), paidAt: pay.paid_at, method: pay.payment_method ?? null } : null,
      commissionToPay, commissionBlocked: Math.max(0, cents(num(comm?.blocked))), advanceBalance,
      plan: planPayment({ salary: salaryForPlan, commission: commissionToPay, advanceBalance }),
    };
  });

  const order: Record<SalaryState, number> = { due: 0, paid: 1, commission_only: 2, unregistered: 3, inactive: 4 };
  return out.sort((a, b) => order[a.salaryState] - order[b.salaryState] || a.name.localeCompare(b.name, "pt-BR"));
}

export interface PayrollTotals { salaryDue: number; salaryPaid: number; commission: number; advance: number; net: number }
export function payrollTotals(list: PayrollPerson[]): PayrollTotals {
  let salaryDue = 0, salaryPaid = 0, commission = 0, advance = 0, net = 0;
  for (const p of list) {
    if (p.salaryState === "due") salaryDue += p.baseSalary ?? 0;
    if (p.paid) salaryPaid += p.paid.net;
    commission += p.commissionToPay;
    advance += p.advanceBalance;
    net += p.plan.totalNet;
  }
  return { salaryDue: cents(salaryDue), salaryPaid: cents(salaryPaid), commission: cents(commission), advance: cents(advance), net: cents(net) };
}

export const SALARY_STATE_LABEL: Record<SalaryState, string> = {
  due: "Salário a pagar",
  paid: "Salário pago",
  commission_only: "Só comissão",
  unregistered: "Sem cadastro de salário",
  inactive: "Inativo na folha",
};

export interface SalaryPaymentCheck { grossAmount: number; discount: number; advanceBalance: number; method: string; accountId: string | null }

/** Confere o que dá para conferir antes de chamar o banco (o banco confere tudo de novo). Devolve a mensagem ou null. */
export function validateSalaryPayment(c: SalaryPaymentCheck): string | null {
  if (!(cents(num(c.grossAmount)) > 0)) return "Informe o valor do salário.";
  if (c.method !== "pix" && c.method !== "transferencia") return "Escolha Pix ou transferência. O salário sai da conta bancária.";
  if (!c.accountId) return "Escolha a conta bancária de onde o salário vai sair.";
  const d = cents(num(c.discount));
  if (d < 0) return "O desconto do vale não pode ser negativo.";
  if (d > cents(num(c.advanceBalance)) + 0.005) return "O desconto passa do vale em aberto.";
  if (d > cents(num(c.grossAmount)) + 0.005) return "O desconto não pode passar do salário.";
  return null;
}

/** Maior desconto de vale que cabe neste salário. */
export function maxSalaryDiscount(grossAmount: number, advanceBalance: number): number {
  return Math.max(0, Math.min(cents(num(grossAmount)), cents(num(advanceBalance))));
}

/** Mês (YYYY-MM) de uma data YYYY-MM-DD; vazio quando a data é inválida. */
export function monthOf(date: string): string {
  return /^\d{4}-\d{2}/.test(date ?? "") ? date.slice(0, 7) : "";
}
