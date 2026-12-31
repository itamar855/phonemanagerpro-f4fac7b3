/* eslint-disable @typescript-eslint/no-explicit-any -- respostas do banco e da IA sem tipos gerados */
// Chat do dono (Agente). Só o dono: a função confere o login no servidor (is_agent_owner) e TODAS as consultas
// rodam com o login dele (RLS e travas do banco valem). A IA só escolhe ferramentas de leitura e escreve a resposta.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { generateJson } from "../_shared/llm.ts";
import {
  ANSWER_SCHEMA, FALLBACK_ANSWER, MAX_CALLS, PLAN_SCHEMA, TOOL_LABEL, buildAnswerSystem, buildAnswerTurns, buildPlanSystem,
  cleanOption, cleanSearchText, filterByPerson, parseAnswer, parsePlan, personView, resolvePersonName, rangeFromQuestion, resolveMonth, resolveRange, resolveStore, sanitizeHistory, summarizeFindings,
  type OverviewLike,
  type ChatMsg, type StoreRef, type ToolCall, type ToolName,
} from "../_shared/agent-chat-core.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const friendly = (m: string) => (m ?? "").replace(/^[A-Z_]+:\s*/, "") || "erro";
const todayBr = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/** Metas, negociação e acessórios ainda não pagos da loja (eap_commission_report menos o já pago, mais acessórios). */
async function extrasByUser(db: any, storeId: string, from: string, to: string): Promise<Map<string, { name: string; total: number }>> {
  const out = new Map<string, { name: string; total: number }>();
  const add = (uid: string, name: string, v: number) => { const cur = out.get(uid) ?? { name, total: 0 }; cur.total += v; out.set(uid, cur); };
  const { data, error } = await db.rpc("eap_commission_report", { p_store: storeId, p_from: from, p_to: to });
  const lines = error ? [] : ((data ?? []) as any[]).filter((r) => !r.simulated && r.source_id && Number(r.commission) > 0);
  if (lines.length) {
    const { data: paid } = await db.from("eap_commission_payments").select("event, source_id").eq("store_id", storeId).in("source_id", lines.map((r: any) => r.source_id));
    const paidKeys = new Set<string>((paid ?? []).map((p: any) => `${p.event}|${p.source_id}`));
    for (const r of lines) if (!paidKeys.has(`${r.event}|${r.source_id}`)) add(r.user_id, r.person_name ?? "Usuário", Number(r.commission));
  }
  const { data: acc } = await db.rpc("accessory_commission_pending", { p_store: storeId });
  for (const r of (acc ?? []) as any[]) if (Number(r.commission) > 0) add(r.user_id, r.person_name ?? "Usuário", Number(r.commission));
  return out;
}

interface ToolResult { tool: ToolName; args: Record<string, unknown>; data?: unknown; error?: string }

async function runTool(db: any, c: ToolCall, stores: StoreRef[], today: string, question: string, staff: string[]): Promise<ToolResult> {
  const store = resolveStore(c.loja, stores);
  const args: Record<string, unknown> = { loja: c.loja ?? "todas" };
  if (store === undefined) return { tool: c.tool, args, error: `Não achei a loja "${c.loja}". Lojas: ${stores.map((s) => s.name).join("; ")}.` };
  const ids = store === null ? stores.map((s) => s.id) : [store];
  const nameOf = (id: string) => stores.find((s) => s.id === id)?.name ?? id;
  /** Período da pergunta: "hoje/ontem/semana" ditos na frase valem mais que o que a IA preencheu. */
  const period = () => {
    const { from, to } = rangeFromQuestion(question, today) ?? resolveRange(c, today);
    args.de = from; args.ate = to;
    return { from, to };
  };
  const texto = cleanSearchText(c.texto, question);
  const call = async (fn: string, params: Record<string, unknown>) => {
    const { data, error } = await db.rpc(fn, params);
    if (error) throw new Error(friendly(error.message));
    return data;
  };
  try {
    switch (c.tool) {
      case "comissao_por_pessoa": {
        const month = resolveMonth(c, today);
        const { from, to } = resolveRange({ mes: month }, today);
        args.mes = month; if (c.pessoa) args.pessoa = c.pessoa;
        const out: unknown[] = [];
        for (const id of ids) {
          const { data, error } = await db.rpc("agent_commission_overview", { p_store: id, p_from: from, p_to: to });
          if (error) throw new Error(friendly(error.message));
          // metas, negociação e acessórios a pagar: mesma conta da tela de Relatórios
          const extras = await extrasByUser(db, id, from, to);
          const rows = (data ?? []) as OverviewLike[];
          const known = new Set(rows.map((r) => r.user_id));
          const people = rows.map((r) => personView(r, extras.get(r.user_id)?.total ?? 0));
          for (const [uid, e] of extras) if (!known.has(uid)) people.push(personView({ user_id: uid, name: e.name, sales_pending: 0, os_pending: 0, os_blocked: 0, os_blocked_count: 0, paid_total: 0, advance_balance: 0 }, e.total));
          const wanted = filterByPerson(people.map((p) => ({ ...p, name: p.nome })), c.pessoa).map(({ name: _n, ...p }) => p);
          out.push({ loja: nameOf(id), pessoas: wanted });
        }
        return { tool: c.tool, args, data: { mes: month, lojas: out, observacao: "Todos os valores são COMISSÃO em reais. TOTAL_DE_COMISSAO_A_PAGAR_AGORA já soma vendas, OS e metas/acessórios; a OS bloqueada não está nesse total. Loja com lista de pessoas vazia = ninguém teve comissão, pagamento ou vale nessa loja nesse mês (não é erro nem instabilidade)." } };
      }
      case "vigia": {
        args.gravidade = c.gravidade ?? "todas";
        const { data, error } = await db.from("audit_findings").select("check_key, severity, title").eq("status", "open").limit(1000);
        if (error) throw new Error(friendly(error.message));
        return { tool: c.tool, args, data: summarizeFindings((data ?? []) as any[], c.gravidade) };
      }
      case "resumo_periodo": {
        const { from, to } = period();
        const { data, error } = await db.rpc("agent_period_summary", { p_store: store, p_from: from, p_to: to });
        if (error) throw new Error(friendly(error.message));
        return { tool: c.tool, args, data };
      }
      case "estoque": {
        const { data, error } = await db.rpc("agent_stock_summary", { p_store: store });
        if (error) throw new Error(friendly(error.message));
        return { tool: c.tool, args, data };
      }
      case "vales": {
        const { data, error } = await db.rpc("agent_advances_open", { p_store: store });
        if (error) throw new Error(friendly(error.message));
        return { tool: c.tool, args, data };
      }
      case "os_consulta": {
        const { from, to } = period();
        const pessoa = resolvePersonName(c.pessoa, staff);
        const status = cleanOption(c.tool, "status", c.status);
        if (pessoa) args.pessoa = pessoa; if (status) args.status = status; if (texto) args.texto = texto;
        return { tool: c.tool, args, data: await call("agent_os_query", { p_store: store, p_from: from, p_to: to, p_status: status ?? null, p_text: texto ?? null, p_person: pessoa ?? null }) };
      }
      case "vendas_consulta": {
        const { from, to } = period();
        const pessoa = resolvePersonName(c.pessoa, staff);
        if (pessoa) args.pessoa = pessoa; if (texto) args.texto = texto;
        return { tool: c.tool, args, data: await call("agent_sales_query", { p_store: store, p_from: from, p_to: to, p_person: pessoa ?? null, p_text: texto ?? null }) };
      }
      case "caixa_consulta": {
        const { from, to } = period();
        return { tool: c.tool, args, data: await call("agent_cash_query", { p_store: store, p_from: from, p_to: to }) };
      }
      case "estoque_busca": {
        const status = cleanOption(c.tool, "status", c.status);
        const tipo = cleanOption(c.tool, "tipo", c.tipo);
        if (status) args.status = status; if (tipo) args.tipo = tipo; if (texto) args.texto = texto;
        return { tool: c.tool, args, data: await call("agent_stock_search", { p_store: store, p_text: texto ?? null, p_type: tipo ?? null, p_status: status ?? null }) };
      }
      case "equipe":
        return { tool: c.tool, args, data: await call("agent_team", { p_store: store }) };
      case "crm_resumo": {
        const { from, to } = period();
        return { tool: c.tool, args, data: await call("agent_crm_summary", { p_store: store, p_from: from, p_to: to }) };
      }
      case "trocas": {
        const { from, to } = period();
        return { tool: c.tool, args, data: await call("agent_tradein_query", { p_store: store, p_from: from, p_to: to }) };
      }
    }
  } catch (e) {
    return { tool: c.tool, args, error: (e as Error).message };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const auth = req.headers.get("authorization") ?? "";
  if (!auth.toLowerCase().startsWith("bearer ")) return json({ error: "Faça login." }, 401);
  const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: auth } } });

  const { data: u, error: uErr } = await db.auth.getUser(auth.replace(/^bearer\s+/i, ""));
  if (uErr || !u?.user) return json({ error: "Sessão inválida." }, 401);
  const { data: isOwner, error: oErr } = await (db as any).rpc("is_agent_owner");
  if (oErr || isOwner !== true) return json({ error: "Recurso exclusivo do dono." }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Pedido inválido." }, 400); }
  const history = sanitizeHistory(body?.messages);
  if (!history) return json({ error: "Escreva uma pergunta." }, 400);

  const today = todayBr();
  const { data: st } = await db.from("stores").select("id, name").order("name");
  const stores = ((st ?? []) as StoreRef[]);
  const { data: team } = await db.rpc("agent_team", { p_store: null });
  const staff: string[] = (((team as any)?.pessoas ?? []) as any[]).map((p) => String(p.nome ?? "")).filter(Boolean);
  const turns = history.map((m: ChatMsg) => ({ role: (m.role === "assistant" ? "model" : "user") as "user" | "model", text: m.text }));

  try {
    const planRes = await generateJson({ system: buildPlanSystem(today, stores), turns, schema: PLAN_SCHEMA, timeoutMs: 20_000 });
    const plan = parsePlan(planRes.text);
    if (!plan.calls.length) {
      const answer = plan.answer ?? "Me diga o que você quer ver: comissão, vendas, OS, caixa, estoque, equipe, CRM, trocas ou o vigia.";
      await (db as any).rpc("agent_log_chat", { p_question: history[history.length - 1].text, p_tools: [] });
      return json({ answer, sources: [] });
    }
    const results = await Promise.all(plan.calls.slice(0, MAX_CALLS).map((c) => runTool(db, c, stores, today, history[history.length - 1].text, staff)));
    let answer: string | null = null;
    try {
      const ans = await generateJson({ system: buildAnswerSystem(), turns: buildAnswerTurns(history, results), schema: ANSWER_SCHEMA, timeoutMs: 25_000 });
      answer = parseAnswer(ans.text);
    } catch { /* cai no texto padrão abaixo; os dados continuam na resposta */ }
    await (db as any).rpc("agent_log_chat", { p_question: history[history.length - 1].text, p_tools: results.map((r) => r.tool) });
    return json({ answer: answer ?? FALLBACK_ANSWER, sources: results.map((r) => ({ tool: r.tool, label: TOOL_LABEL[r.tool], args: r.args, data: r.data ?? null, error: r.error ?? null })) });
  } catch (e) {
    return json({ error: "A IA não respondeu agora. Tente de novo em instantes.", detail: (e as Error).message.slice(0, 200) }, 502);
  }
});
