// Chat do dono (Agente): lógica pura, testada no Vitest. A IA NÃO escreve SQL e NÃO calcula valor:
// ela só (1) escolhe entre ferramentas fixas de leitura e (2) escreve a resposta com os números que o banco devolveu.

export type ToolName = "comissao_por_pessoa" | "vigia" | "resumo_periodo" | "estoque" | "vales";
export const TOOL_NAMES: readonly ToolName[] = ["comissao_por_pessoa", "vigia", "resumo_periodo", "estoque", "vales"];

export interface ToolCall { tool: ToolName; loja?: string; mes?: string; de?: string; ate?: string; pessoa?: string; gravidade?: string }
export interface Plan { calls: ToolCall[]; answer: string | null }
export interface StoreRef { id: string; name: string }
export interface ChatMsg { role: "user" | "assistant"; text: string }

export const MAX_CALLS = 3;
export const MAX_QUESTION = 1500;

export const TOOL_LABEL: Record<ToolName, string> = {
  comissao_por_pessoa: "Comissão por pessoa",
  vigia: "Vigia (inconsistências)",
  resumo_periodo: "Resumo do período",
  estoque: "Estoque de celulares",
  vales: "Vales em aberto",
};

const CATALOG = `Ferramentas (somente leitura):
- comissao_por_pessoa {loja?, mes?, pessoa?}: quanto cada pessoa tem a receber (vendas, OS, metas e acessórios), o que falta lançar no Caixa, quanto já foi pago no mês e o vale em aberto. "pessoa" filtra por nome.
- vigia {gravidade?}: inconsistências abertas que o vigia achou (alta, media ou baixa).
- resumo_periodo {loja?, mes? ou de e ate}: vendas (total e por vendedor), OS entregues (total e por técnico), receitas e despesas, diferença de caixa.
- estoque {loja?}: celulares em estoque, custo, preço, parados, em reparo.
- vales {loja?}: vales (adiantamentos) em aberto por pessoa.
Datas: mes no formato AAAA-MM; de/ate no formato AAAA-MM-DD. Sem loja = todas as lojas.`;

/** Esquema do passo 1 (escolher ferramentas), no formato do Gemini. */
export const PLAN_SCHEMA = {
  type: "OBJECT",
  properties: {
    calls: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          tool: { type: "STRING", enum: [...TOOL_NAMES] },
          loja: { type: "STRING" }, mes: { type: "STRING" }, de: { type: "STRING" }, ate: { type: "STRING" },
          pessoa: { type: "STRING" }, gravidade: { type: "STRING" },
        },
        required: ["tool"],
      },
    },
    answer: { type: "STRING" },
  },
  required: ["calls"],
};

export const ANSWER_SCHEMA = { type: "OBJECT", properties: { answer: { type: "STRING" } }, required: ["answer"] };


const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Datas já calculadas para a IA só copiar ("hoje", "ontem", "esta semana", "mês passado"...). */
export function dateCheatSheet(today: string): string {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0=domingo
  const weekStart = addDays(today, -((dow + 6) % 7)); // segunda-feira
  const monthStart = `${today.slice(0, 7)}-01`;
  const prevEnd = addDays(monthStart, -1);
  const prev = monthBounds(prevEnd.slice(0, 7));
  return [
    `hoje: de=${today} ate=${today}`,
    `ontem: de=${addDays(today, -1)} ate=${addDays(today, -1)}`,
    `esta semana (segunda até hoje): de=${weekStart} ate=${today}`,
    `últimos 7 dias: de=${addDays(today, -6)} ate=${today}`,
    `este mês: mes=${today.slice(0, 7)}`,
    `mês passado: mes=${prevEnd.slice(0, 7)} (de=${prev.from} ate=${prev.to})`,
  ].join("\n");
}

/** Período dito com palavras na própria pergunta (a IA nem sempre preenche as datas). null = não citou. */
export function rangeFromQuestion(question: string, today: string): { from: string; to: string } | null {
  const q = strip(question);
  if (/\bontem\b/.test(q)) { const d = addDays(today, -1); return { from: d, to: d }; }
  if (/\bhoje\b/.test(q)) return { from: today, to: today };
  if (/\bultimos? 7 dias\b/.test(q)) return { from: addDays(today, -6), to: today };
  if (/\b(esta|essa|desta|dessa|nesta|nessa) semana\b/.test(q)) {
    const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
    return { from: addDays(today, -((dow + 6) % 7)), to: today };
  }
  return null;
}

export function buildPlanSystem(today: string, stores: StoreRef[]): string {
  return `Você é o Agente do dono de uma rede de lojas de celular (CellManagerPro). Hoje é ${today} (fuso de Brasília).
Lojas: ${stores.map((s) => s.name).join("; ") || "nenhuma"}.
Seu trabalho neste passo: decidir quais ferramentas chamar para responder à pergunta. NÃO responda com números inventados.

${CATALOG}

Regras:
- Responda SEMPRE em JSON: {"calls":[...], "answer":"..."}.
- Se a pergunta pede dados do negócio, coloque de 1 a ${MAX_CALLS} chamadas em "calls" e deixe "answer" vazio.
- Se for só conversa (cumprimento, dúvida de como usar), "calls" vazio e a resposta curta em "answer".
- Se pedirem algo que não é leitura (lançar, editar, apagar, pagar, enviar mensagem), "calls" vazio e explique em "answer" que você só consulta e que a ação é feita na tela pelo dono.
- Não há ferramenta para dados de clientes (telefone, CPF, endereço): recuse em "answer".
- Para datas, COPIE destes valores já calculados (use de/ate quando for dia ou semana, mes quando for mês):
${dateCheatSheet(today)}
- Pergunta sobre um dia ("hoje", "ontem") usa resumo_periodo com de e ate; NUNCA troque por mês.`;
}

export function buildAnswerSystem(): string {
  return `Você é o Agente do dono de uma rede de lojas de celular. Responda em português do Brasil, curto e direto, tom de conversa.
Use SOMENTE os números das ferramentas que vêm na mensagem. Copie os valores exatamente, em reais com vírgula (ex.: R$ 1.234,50). Não invente, não arredonde e não calcule valores novos além de somas simples óbvias.
Se uma ferramenta deu erro ou não trouxe dado, diga isso. Se a pergunta ficou sem resposta nos dados, diga o que falta.
Termine, quando fizer sentido, com no máximo uma sugestão curta de próximo passo. Sem markdown pesado: frases curtas e listas simples com "-".
Responda em JSON: {"answer":"..."}.`;
}

const strip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
export const normalize = strip;

/** Lê o JSON do passo 1; ferramenta desconhecida é descartada e só passam MAX_CALLS chamadas. */
export function parsePlan(raw: string): Plan {
  let obj: unknown;
  try { obj = JSON.parse(raw); } catch { return { calls: [], answer: null }; }
  const o = (obj && typeof obj === "object" ? obj : {}) as Record<string, unknown>;
  const calls: ToolCall[] = [];
  for (const c of Array.isArray(o.calls) ? o.calls : []) {
    if (!c || typeof c !== "object") continue;
    const r = c as Record<string, unknown>;
    if (!TOOL_NAMES.includes(r.tool as ToolName)) continue;
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : undefined);
    calls.push({ tool: r.tool as ToolName, loja: str(r.loja), mes: str(r.mes), de: str(r.de), ate: str(r.ate), pessoa: str(r.pessoa), gravidade: str(r.gravidade) });
    if (calls.length >= MAX_CALLS) break;
  }
  const answer = typeof o.answer === "string" && o.answer.trim() ? o.answer.trim() : null;
  return { calls, answer };
}

export function parseAnswer(raw: string): string | null {
  try {
    const a = (JSON.parse(raw) as { answer?: unknown }).answer;
    return typeof a === "string" && a.trim() ? a.trim() : null;
  } catch { return null; }
}

/** "vila eulália", "santa luzia", "todas": devolve o id da loja, ou null para todas. undefined = não achou. */
export function resolveStore(text: string | undefined, stores: StoreRef[]): string | null | undefined {
  const t = strip(text ?? "");
  if (!t || /^(todas?|tudo|geral|ambas|as duas|rede)/.test(t)) return null;
  const hit = stores.find((s) => strip(s.name).includes(t) || t.includes(strip(s.name).replace(/^restaura phone brasil\s*\(?/, "").replace(/\)$/, "")));
  if (hit) return hit.id;
  const words = t.split(/\s+/).filter((w) => w.length > 2);
  const byWord = stores.filter((s) => words.some((w) => strip(s.name).includes(w)));
  return byWord.length === 1 ? byWord[0].id : undefined;
}

const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isMonth = (s?: string) => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

export function monthBounds(ym: string): { from: string; to: string } {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/** Período de uma chamada. Sem nada válido: o mês de hoje até hoje. */
export function resolveRange(c: Pick<ToolCall, "mes" | "de" | "ate">, today: string): { from: string; to: string } {
  if (isDay(c.de) && isDay(c.ate) && (c.de as string) <= (c.ate as string)) return { from: c.de as string, to: c.ate as string };
  if (isMonth(c.mes)) return monthBounds(c.mes as string);
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

export function resolveMonth(c: Pick<ToolCall, "mes">, today: string): string {
  return isMonth(c.mes) ? (c.mes as string) : today.slice(0, 7);
}

/** Últimas 8 mensagens, texto limitado; a última precisa ser do usuário. */
export function sanitizeHistory(msgs: unknown): ChatMsg[] | null {
  if (!Array.isArray(msgs)) return null;
  const out: ChatMsg[] = [];
  for (const m of msgs) {
    if (!m || typeof m !== "object") continue;
    const r = m as Record<string, unknown>;
    const role = r.role === "assistant" ? "assistant" : r.role === "user" ? "user" : null;
    const text = typeof r.text === "string" ? r.text.trim().slice(0, MAX_QUESTION) : "";
    if (role && text) out.push({ role, text });
  }
  const last = out.slice(-8);
  while (last.length && last[0].role !== "user") last.shift();
  return last.length && last[last.length - 1].role === "user" ? last : null;
}

export interface PanelRowLike { name: string; [k: string]: unknown }
/** Filtra as pessoas do painel de comissão pelo nome digitado ("gabi" acha "Gabriely"). */
/** Apelido casa com o nome: mesma letra inicial e as letras na ordem ("gabi" acha "gabriely"). */
function nickMatches(word: string, nameWord: string): boolean {
  if (nameWord.startsWith(word)) return true;
  if (word.length < 3 || word[0] !== nameWord[0]) return false;
  let i = 0;
  for (const ch of nameWord) if (ch === word[i]) i++;
  return i === word.length;
}

export function filterByPerson<T extends PanelRowLike>(rows: T[], pessoa?: string): T[] {
  const words = strip(pessoa ?? "").split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => { const parts = strip(r.name).split(/\s+/); return words.every((w) => parts.some((x) => nickMatches(w, x))); });
}


export interface OverviewLike {
  user_id: string; name: string;
  sales_pending: number; os_pending: number; os_blocked: number; os_blocked_count: number;
  paid_total: number; advance_balance: number;
}
const r2 = (v: number) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;

/** Linha de uma pessoa com nomes claros em português (a IA lia "sales_pending" como valor de venda, e é comissão). */
export function personView(row: OverviewLike, extra = 0) {
  const vendas = r2(row.sales_pending), os = r2(row.os_pending), metas = r2(extra);
  return {
    nome: row.name,
    comissao_de_vendas_a_pagar_agora: vendas,
    comissao_de_os_a_pagar_agora: os,
    comissao_de_metas_e_acessorios_a_pagar_agora: metas,
    TOTAL_DE_COMISSAO_A_PAGAR_AGORA: r2(vendas + os + metas),
    comissao_de_os_bloqueada_falta_lancar_no_caixa: r2(row.os_blocked),
    comissao_ja_paga_no_mes: r2(row.paid_total),
    vale_em_aberto: r2(row.advance_balance),
  };
}

export interface FindingLike { check_key: string; severity: string; title: string }
/** Resumo do vigia para a IA: contagem por tipo e os 8 mais graves. Só texto de sistema, sem dado de cliente. */
export function summarizeFindings(rows: FindingLike[], gravidade?: string) {
  const sev = strip(gravidade ?? "");
  const list = rows.filter((r) => !sev || r.severity === sev);
  const por_tipo: Record<string, number> = {};
  for (const r of list) por_tipo[r.check_key] = (por_tipo[r.check_key] ?? 0) + 1;
  const order: Record<string, number> = { alta: 0, media: 1, baixa: 2 };
  const principais = [...list].sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9)).slice(0, 8).map((r) => ({ gravidade: r.severity, texto: r.title }));
  return { total_abertos: list.length, por_tipo, principais };
}

export function buildAnswerTurns(history: ChatMsg[], results: { tool: ToolName; args: Record<string, unknown>; data?: unknown; error?: string }[]) {
  const turns = history.slice(0, -1).map((m) => ({ role: (m.role === "assistant" ? "model" : "user") as "user" | "model", text: m.text }));
  const question = history[history.length - 1].text;
  turns.push({ role: "user", text: `Pergunta do dono: ${question}\n\nDados das ferramentas (JSON):\n${JSON.stringify(results)}` });
  return turns;
}

export const FALLBACK_ANSWER = "Não consegui montar a resposta agora. Tente de novo em instantes, ou veja os dados nas telas Comissão por pessoa e Vigia.";
