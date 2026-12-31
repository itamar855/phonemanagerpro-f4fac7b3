/* eslint-disable @typescript-eslint/no-explicit-any -- linhas do PostgREST sem tipos gerados */
// Avisos do Agente no celular do dono (Web Push: iPhone com o app instalado e Android).
//  digest: chamado todo dia pelo cron (senha interna x-crm-internal = CRM_CRON_SECRET), logo depois do vigia.
//          Manda UM aviso com os achados novos + os números de ontem, só para os aparelhos do dono.
//  alert:  chamado de 30 em 30 min durante o dia (cron): só avisa se o vigia achou algo novo.
//  test:   chamado pela tela do Agente (login do dono): manda um aviso de teste para os aparelhos dele.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { adminClient, corsHeaders, errorResponse, HttpError, json } from "../_shared/http.ts";
import { sendPush, type PushTarget } from "../_shared/push.ts";
import { TEST_PAYLOAD, brazilDays, buildAlert, buildDigest, type NewFinding } from "../_shared/agent-notify-core.ts";

async function ownerTargets(admin: any): Promise<PushTarget[]> {
  const { data: owner } = await admin.from("agent_owner").select("user_id").limit(1).maybeSingle();
  if (!owner?.user_id) return [];
  const { data: subs } = await admin.from("crm_push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", owner.user_id);
  return (subs ?? []).map((s: any) => ({ subscription_id: s.id, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }));
}

async function yesterdayNumbers(admin: any, yesterday: string, today: string) {
  const from = `${yesterday}T00:00:00-03:00`;
  const to = `${today}T00:00:00-03:00`;
  const [{ data: sales }, { data: os }] = await Promise.all([
    admin.from("sales").select("sale_price").gte("created_at", from).lt("created_at", to).limit(5000),
    admin.from("service_orders").select("final_price, estimated_price").eq("status", "delivered").gte("delivered_at", from).lt("delivered_at", to).limit(5000),
  ]);
  const sum = (rows: any[], f: (r: any) => number) => rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
  return {
    sales: (sales ?? []).length, salesTotal: sum(sales ?? [], (r) => r.sale_price),
    os: (os ?? []).length, osTotal: sum(os ?? [], (r) => r.final_price ?? r.estimated_price ?? 0),
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    if (req.method !== "POST") throw new HttpError(405, "Método não permitido.");
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    const admin = adminClient();

    if (action === "digest" || action === "alert") {
      const secret = Deno.env.get("CRM_CRON_SECRET");
      if (!secret || req.headers.get("x-crm-internal") !== secret) throw new HttpError(401, "Não autorizado.");
      const targets = await ownerTargets(admin);
      if (!targets.length) return json({ ok: true, sent: 0, motivo: "nenhum aparelho do dono com aviso ligado" });

      const { data: fresh, error } = await admin.from("audit_findings").select("id, severity, check_key").eq("status", "open").is("notified_at", null).limit(2000);
      if (error) throw new HttpError(500, error.message);
      const { count: openTotal } = await admin.from("audit_findings").select("id", { count: "exact", head: true }).eq("status", "open");
      if (action === "alert" && !fresh?.length) return json({ ok: true, sent: 0, novos: 0 });
      const { today, yesterday } = brazilDays(new Date());
      const payload = action === "alert"
        ? buildAlert((fresh ?? []) as NewFinding[], openTotal ?? 0)
        : buildDigest({ newFindings: (fresh ?? []) as NewFinding[], openTotal: openTotal ?? 0, yesterday: await yesterdayNumbers(admin, yesterday, today) });

      const r = await sendPush(admin, targets, payload);
      // só marca como avisado se o aviso chegou em algum aparelho; senão amanhã tenta de novo
      if (r.sent > 0 && fresh?.length) {
        await admin.from("audit_findings").update({ notified_at: new Date().toISOString() }).in("id", fresh.map((f: any) => f.id));
      }
      return json({ ok: true, ...r, novos: fresh?.length ?? 0 });
    }

    if (action === "test") {
      const auth = req.headers.get("authorization") ?? "";
      if (!auth.toLowerCase().startsWith("bearer ")) throw new HttpError(401, "Faça login.");
      const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: auth } } });
      const { data: u, error: uErr } = await db.auth.getUser(auth.replace(/^bearer\s+/i, ""));
      if (uErr || !u?.user) throw new HttpError(401, "Sessão inválida.");
      const { data: isOwner, error: oErr } = await (db as any).rpc("is_agent_owner");
      if (oErr || isOwner !== true) throw new HttpError(403, "Recurso exclusivo do dono.");
      const { data: subs } = await admin.from("crm_push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", u.user.id);
      const targets: PushTarget[] = (subs ?? []).map((s: any) => ({ subscription_id: s.id, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }));
      if (!targets.length) throw new HttpError(404, "Nenhum aparelho com aviso ligado.");
      const r = await sendPush(admin, targets, TEST_PAYLOAD);
      if (!r.sent) throw new HttpError(502, r.gone ? "O aparelho cancelou a inscrição. Ative o aviso de novo." : "O serviço de avisos recusou o envio.");
      return json(r);
    }

    throw new HttpError(400, "Ação inválida.");
  } catch (error) {
    return errorResponse(error);
  }
});
