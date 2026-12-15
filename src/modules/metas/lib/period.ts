// Regras de período das metas. Tudo em strings "AAAA-MM-DD" (sem fuso) para não errar o dia.
// A meta que vale é a MENSAL. Semana e dia são derivados dela (ou ajustados à mão).
// Dia útil = segunda a sábado (a loja abre aos sábados). Domingo não conta.

export function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function parseYmd(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function monthStart(s: string): string {
  return `${s.slice(0, 7)}-01`;
}

export function monthEnd(s: string): string {
  const d = parseYmd(monthStart(s));
  return ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

export function addDays(s: string, n: number): string {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

export function addMonths(s: string, n: number): string {
  const d = parseYmd(monthStart(s));
  return ymd(new Date(d.getFullYear(), d.getMonth() + n, 1));
}

/** Domingo = fora. */
export function isWorkday(s: string): boolean {
  return parseYmd(s).getDay() !== 0;
}

/** Dias úteis entre duas datas (inclusive). */
export function workdaysBetween(from: string, to: string): number {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkday(d)) n++;
  return n;
}

/** Segunda-feira da semana da data. */
export function weekStart(s: string): string {
  const dow = parseYmd(s).getDay(); // 0 dom
  return addDays(s, dow === 0 ? -6 : 1 - dow);
}

export interface Targets {
  monthly: number;
  weekly: number;
  daily: number;
}

/** Deriva semana e dia a partir da mensal, salvo se o adm tiver ajustado. */
export function deriveTargets(
  monthly: number,
  month: string,
  override?: { weekly?: number | null; daily?: number | null },
): Targets {
  const wd = Math.max(1, workdaysBetween(monthStart(month), monthEnd(month)));
  const daily = override?.daily ?? monthly / wd;
  const weekly = override?.weekly ?? daily * 6;
  return { monthly, weekly, daily };
}

export interface Pace {
  pct: number; // % da meta mensal já feita
  remaining: number; // quanto falta
  workdaysLeft: number; // dias úteis restantes (contando hoje)
  perDayNeeded: number; // quanto precisa por dia útil daqui pra frente
  projection: number; // projeção de fechamento no ritmo atual
  onTrack: boolean; // projeção >= meta
}

/**
 * done = soma conferida desde o dia 1.
 * todayDone: o dia de hoje já foi conferido (então ele conta como dia passado e o valor dele está em done).
 */
export function paceFor(monthly: number, done: number, today: string, todayDone = false): Pace {
  const start = monthStart(today);
  const end = monthEnd(today);
  const lastPassed = todayDone ? today : addDays(today, -1);
  const remaining = Math.max(0, monthly - done);
  const workdaysLeft = workdaysBetween(todayDone ? addDays(today, 1) : today, end);
  const passed = Math.max(1, workdaysBetween(start, lastPassed));
  const totalWd = workdaysBetween(start, end);
  const projection = (done / passed) * totalWd;
  return {
    pct: monthly > 0 ? (done / monthly) * 100 : 0,
    remaining,
    workdaysLeft,
    perDayNeeded: workdaysLeft > 0 ? remaining / workdaysLeft : remaining,
    projection,
    onTrack: monthly > 0 && projection >= monthly,
  };
}
