/* eslint-disable @typescript-eslint/no-explicit-any -- respostas do banco e da IA sem tipos gerados */
// Chat do dono (Agente). Só o dono: a função confere o login no servidor (is_agent_owner) e TODAS as consultas
// rodam com o login dele (RLS e travas do banco valem). A IA só escolhe ferramentas de leitura e escreve a resposta.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { generateJson } from "../_shared/llm.ts";
import {
  ANSWER_SCHEMA, FALLBACK_ANSWER, MAX_CALLS, PLAN_SCHEMA, TOOL_LABEL, buildAnswerSystem, buildAnswerTurns, buildPlanSystem,
  filterByPerson, parseAnswer, parsePlan, resolveMonth, resolveRange, resolveStore, sanitizeHistory, summarizeFindings,
  type ChatMsg, type StoreRef, type ToolCall, type ToolName,
} from "../_shared/agent-chat-core.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const friendly = (m: string) => (m ?? "").replace(/^[A-Z_]+:\s*/, "") || "erro";
const todayBr = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

interface ToolResult { tool: ToolName; args: Record<string, unknown>; data?: unknown; error?: string }

async function runTool(db: any, c: ToolCall, stores: StoreRef[], today: string): Promise<ToolResult> {
  const store = resolveStore(c.loja, stores);
  const args: Record<string, unknown> = { loja: c.loja ?? "todas" };
  if (store === undefined) return { tool: c.tool, args, error: `Não achei a loja "${c.loja}". Lojas: ${stores.map((s) => s.name).join("; ")}.` };
  const ids = store === null ? stores.map((s) => s.id) : [store];
  const nameOf = (id: string) => stores.find((s) => s.id === id)?.name ?? id;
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
          const rows = filterByPerson((data ?? []) as { name: string }[], c.pessoa);
          out.push({ loja: nameOf(id), pessoas: rows });
        }
        // metas e acessórios (mesmas funções da tela de Relatórios), por loja
        for (const o of out as { loja: string; pessoas: any[] }[]) {
          const id = ids[(out as any[]).indexOf(o)];
          const { data: acc } = await db.rpc("accessory_commission_pending", { p_store: id });
          const extras = ((acc ?? []) as any[]).filter((r) => Number(r.commission) > 0);
          const wanted = new Set(o.pessoas.map((p: any) => p.user_id));
          const by = new Map<string, number>();
          for (const r of extras) if (!c.pessoa || wanted.has(r.user_id)) by.set(r.person_name, (by.get(r.person_name) ?? 0) + Number(r.commission));
          (o as any).acessorios_a_pagar = [...by].map(([nome, valor]) => ({ nome, valor: Math.round(valor * 100) / 100 }));
        }
        return { tool: c.tool, args, data: { mes: month, lojas: out, observacao: "Valores de vendas e OS já são o que o banco aceitaria pagar agora; acessorios_a_pagar são metas/acessórios a pagar além disso." } };
      }
      case "vigia": {
        args.gravidade = c.gravidade ?? "todas";
        const { data, error } = await db.from("audit_findings").select("check_key, severity, title").eq("status", "open").limit(1000);
        if (error) throw new Error(friendly(error.message));
        return { tool: c.tool, args, data: summarizeFindings((data ?? []) as any[], c.gravidade) };
      }
      case "resumo_periodo": {
        const { from, to } = resolveRange(c, today);
        args.de = from; args.ate = to;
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
  const turns = history.map((m: ChatMsg) => ({ role: (m.role === "assistant" ? "model" : "user") as "user" | "model", text: m.text }));

  try {
    const planRes = await generateJson({ system: buildPlanSystem(today, stores), turns, schema: PLAN_SCHEMA, timeoutMs: 20_000 });
    const plan = parsePlan(planRes.text);
    if (!plan.calls.length) {
      const answer = plan.answer ?? "Me diga o que você quer ver: comissão, vigia, vendas e OS do período, estoque ou vales.";
      await (db as any).rpc("agent_log_chat", { p_question: history[history.length - 1].text, p_tools: [] });
      return json({ answer, sources: [] });
    }
    const results = await Promise.all(plan.calls.slice(0, MAX_CALLS).map((c) => runTool(db, c, stores, today)));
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
