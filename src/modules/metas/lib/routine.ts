// Regras puras da rotina diária (EAP de tarefas). Datas "AAAA-MM-DD".
import { addDays, isWorkday, parseYmd } from "./period";

export type RoutineRole = "vendedor" | "tecnico" | "marketing" | "gerente";

export const ROUTINE_LABEL: Record<RoutineRole, string> = {
  vendedor: "Vendedor", tecnico: "Técnico", marketing: "Marketing", gerente: "Gerente / ADM",
};

/** Função padrão pelo cargo de login. Dono/admin não têm rotina, a menos que o dono atribua uma. */
export function defaultRoutineRole(role: string): RoutineRole | null {
  if (role === "vendedor" || role === "tecnico" || role === "gerente") return role;
  return null;
}

export interface Task {
  id: string; routine_role: RoutineRole; title: string; auto_source: string | null; active: boolean; sort_order: number;
  weekdays: number[]; // 1=seg ... 6=sáb
  start_time: string | null; // "09:00:00"
  end_time: string | null;
  is_break: boolean;
}

export const WEEKDAYS = [{ n: 1, label: "Seg" }, { n: 2, label: "Ter" }, { n: 3, label: "Qua" }, { n: 4, label: "Qui" }, { n: 5, label: "Sex" }, { n: 6, label: "Sáb" }];
const ALL_DAYS = [1, 2, 3, 4, 5, 6];

export const weekdayOf = (date: string): number => parseYmd(date).getDay(); // 0 = domingo

/** "09:00:00" -> "9h", "10:30:00" -> "10h30" */
export function fmtTime(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":");
  return m && m !== "00" ? `${Number(h)}h${m}` : `${Number(h)}h`;
}
export const fmtSlot = (t: Pick<Task, "start_time" | "end_time">): string =>
  t.start_time ? (t.end_time ? `${fmtTime(t.start_time)} às ${fmtTime(t.end_time)}` : fmtTime(t.start_time)) : "";

const byTime = (a: Task, b: Task) => (a.start_time ?? "99").localeCompare(b.start_time ?? "99") || a.sort_order - b.sort_order;

/** Agenda do dia (inclui pausas), na ordem do horário. */
export function scheduleFor(tasks: Task[], role: RoutineRole, date: string): Task[] {
  const wd = weekdayOf(date);
  return tasks.filter((t) => t.active && t.routine_role === role && (t.weekdays ?? ALL_DAYS).includes(wd)).sort(byTime);
}
/** O que o adm confere no dia: a agenda sem as pausas. */
export const tasksForDate = (tasks: Task[], role: RoutineRole, date: string): Task[] => scheduleFor(tasks, role, date).filter((t) => !t.is_break);
export interface Check { user_id: string; task_id: string; check_date: string; done: boolean; note: string | null }

export interface RoutineStats {
  done: number;
  notDone: number;
  unchecked: number; // dias úteis passados sem conferência (por tarefa)
  pct: number; // % de cumprimento sobre o que foi conferido
  failures: { date: string; title: string }[];
}

export function routineStats(p: {
  tasks: Task[]; checks: Check[]; userId: string; role: RoutineRole; from: string; to: string; today: string;
}): RoutineStats {
  const byKey = new Map(p.checks.filter((c) => c.user_id === p.userId).map((c) => [`${c.task_id}|${c.check_date}`, c]));
  let done = 0, notDone = 0, unchecked = 0;
  const failures: { date: string; title: string }[] = [];
  const end = p.to < p.today ? p.to : p.today;
  for (let d = p.from; d <= end; d = addDays(d, 1)) {
    if (!isWorkday(d)) continue;
    for (const t of tasksForDate(p.tasks, p.role, d)) {
      const c = byKey.get(`${t.id}|${d}`);
      if (c) {
        if (c.done) done++;
        else { notDone++; failures.push({ date: d, title: t.title }); }
      } else if (d < p.today) unchecked++;
    }
  }
  const conferred = done + notDone;
  return { done, notDone, unchecked, pct: conferred ? (done / conferred) * 100 : 0, failures: failures.sort((a, b) => b.date.localeCompare(a.date)) };
}

export interface DefaultTask { routine_role: RoutineRole; title: string; auto_source?: string; weekdays?: number[]; start?: string; end?: string; is_break?: boolean }

const D = (routine_role: RoutineRole, title: string, extra: Partial<DefaultTask> = {}): DefaultTask => ({ routine_role, title, ...extra });
const WK = [1, 2, 3, 4, 5];
const m = (title: string, weekdays: number[], start: string, end: string, extra: Partial<DefaultTask> = {}) => D("marketing", title, { weekdays, start, end, ...extra });

// Marketing: montado a partir do slide "O Fixo - Planejamento diário". Conferir e ajustar na tela Planejamento.
export const DEFAULT_TASKS: DefaultTask[] = [
  D("vendedor", "Abrir a loja e organizar vitrine e balcão", { start: "09:00", end: "09:30" }),
  D("vendedor", "Responder os contatos do WhatsApp/CRM da manhã", { start: "09:30", end: "10:00" }),
  D("vendedor", "Almoço", { start: "12:30", end: "13:30", is_break: true }),
  D("vendedor", "Responder os contatos do WhatsApp/CRM da tarde", { start: "15:00", end: "15:30" }),
  D("vendedor", "Lançar todas as vendas no sistema", { auto_source: "phones", start: "17:00", end: "17:30" }),
  D("vendedor", "Conferir o caixa no fim do dia", { start: "17:30", end: "18:00" }),
  D("vendedor", "Registrar nome e telefone do cliente em toda venda"),
  D("tecnico", "Atualizar o status de todas as OS", { start: "09:00", end: "09:30" }),
  D("tecnico", "Reparos do dia na bancada", { start: "09:30", end: "12:30" }),
  D("tecnico", "Almoço", { start: "12:30", end: "13:30", is_break: true }),
  D("tecnico", "Conferir as peças usadas nas OS", { start: "15:30", end: "16:00" }),
  D("tecnico", "Avisar os clientes das OS prontas", { start: "16:00", end: "16:30" }),
  D("tecnico", "Registrar no Estoque os aparelhos comprados (com defeito vai para Reparo)", { auto_source: "devices_bought", start: "17:00", end: "17:30" }),
  D("tecnico", "Organizar a bancada e guardar os aparelhos", { start: "17:30", end: "18:00" }),
  D("gerente", "Conferir a rotina e o fechamento do dia anterior da equipe", { start: "09:00", end: "09:30" }),
  D("gerente", "Resolver as OS atrasadas e as pendências", { start: "10:00", end: "10:30" }),
  D("gerente", "Almoço", { start: "12:30", end: "13:30", is_break: true }),
  D("gerente", "Conferir o estoque e os pedidos de peças", { start: "14:00", end: "14:30" }),
  D("gerente", "Dar retorno à equipe sobre as metas", { start: "16:00", end: "16:30" }),
  D("gerente", "Conferir o caixa e as contas da loja", { start: "17:30", end: "18:00" }),
  m("MMRG", [1, 3, 4, 5, 6], "09:00", "10:00"),
  m("Reunião de líderes", [2], "09:00", "10:00"),
  m("Grupo VIP - Bom dia", ALL_DAYS, "09:00", "10:00"),
  m("Story - Bom dia", ALL_DAYS, "09:00", "10:00"),
  m('Reunião "Bom dia"', WK, "10:00", "10:30"),
  m("Grupo VIP - AP/MN/BL/AC", ALL_DAYS, "10:30", "12:30"),
  m("Story (AP/BL/MN/AC)", ALL_DAYS, "10:30", "12:30"),
  m("Story movimento", [6], "10:30", "12:30"),
  m("Almoço", WK, "12:30", "13:30", { is_break: true }),
  m("Gravação", [1], "13:30", "14:30"),
  m("Dedicado à estratégia mensal (conforme a data)", [3], "13:30", "16:00"),
  m("Programar o feed da próxima semana", [4], "13:30", "16:00"),
  m("Analisar conteúdos para influenciadoras", [5], "13:30", "16:00"),
  m("Grupo VIP - AP/MN/BL/AC", WK, "14:30", "16:00"),
  m("Story (AP/BL/MN/AC)", WK, "14:30", "16:00"),
  m("Edição dos vídeos", [1], "14:30", "16:00"),
  m("Analisar a ata da reunião", [2], "14:30", "16:00"),
  m("Programar o feed", [1], "16:00", "17:00"),
  m("Pesquisar ideias e referências", [2], "16:00", "18:00"),
  m("Gravar a loja e os produtos", [3, 4, 5], "16:00", "18:00"),
];
