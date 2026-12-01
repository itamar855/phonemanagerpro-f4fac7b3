// Envia a fila de vendas (sorteio_outbox) para a plataforma de sorteio da loja.
// Chamada pelo pg_cron a cada 1 min (cabeçalho x-crm-internal = CRM_CRON_SECRET), só quando há item vencido.
// Segredos: SORTEIO_URL e SORTEIO_SEGREDO. Sem eles, não envia nada e não mexe na fila.
import { adminClient, corsHeaders, errorResponse, HttpError, json } from "../_shared/http.ts";
import { assinar, classificar, type ItemFila, montarCorpo, TENTATIVAS_PARADO, timestampAgora } from "../_shared/sorteio-core.ts";

const LOTE = 50;
const TIMEOUT_MS = 15_000;
const ORCAMENTO_MS = 90_000;

async function postar(url: string, segredo: string, corpo: string): Promise<{ status: number | null; texto: string }> {
  const ts = timestampAgora();
  const assinatura = await assinar(segredo, ts, corpo);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sorteio-Timestamp": ts, "X-Sorteio-Assinatura": assinatura },
      body: corpo,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: r.status, texto: await r.text().catch(() => "") };
  } catch (e) {
    return { status: null, texto: (e as Error)?.message || String(e) };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const cron = Deno.env.get("CRM_CRON_SECRET");
    if (!cron || req.headers.get("x-crm-internal") !== cron) throw new HttpError(401, "Não autorizado.");

    const url = Deno.env.get("SORTEIO_URL")?.trim();
    const segredo = Deno.env.get("SORTEIO_SEGREDO")?.trim();
    if (!url || !segredo) {
      console.log("[sorteio] SORTEIO_URL/SORTEIO_SEGREDO não configurados: nada enviado, fila mantida");
      return json({ ok: true, configurado: false, enviados: 0 });
    }

    const admin = adminClient();
    const { data: itens, error } = await admin.rpc("sorteio_outbox_claim", { p_limit: LOTE });
    if (error) throw new Error(`fila: ${error.message}`);

    const inicio = Date.now();
    const out = { enviados: 0, parados: 0, reagendados: 0, devolvidos: 0 };
    for (const item of (itens ?? []) as ItemFila[]) {
      // passou do tempo: devolve o item sem contar tentativa (volta no próximo minuto)
      if (Date.now() - inicio > ORCAMENTO_MS) {
        await admin.from("sorteio_outbox")
          .update({ tentativas: Math.max(0, item.tentativas - 1), proxima_tentativa: new Date().toISOString() })
          .eq("id", item.id);
        out.devolvidos++;
        continue;
      }

      let motivo: string | null = null;
      if (item.evento === "venda.cancelada") {
        const { data } = await admin.rpc("sorteio_motivo", { p_id_externo: item.id_externo });
        motivo = typeof data === "string" ? data : null;
      }
      const corpo = montarCorpo(item, motivo);
      const { status, texto } = await postar(url, segredo, corpo);
      const res = classificar(status, texto, item.tentativas);

      let patch: Record<string, unknown>;
      if (res.tipo === "enviado") {
        patch = { enviado_em: new Date().toISOString(), ultimo_erro: null };
        out.enviados++;
      } else if (res.tipo === "parar") {
        patch = { tentativas: TENTATIVAS_PARADO, ultimo_erro: res.erro };
        out.parados++;
      } else {
        patch = { ultimo_erro: res.erro, proxima_tentativa: new Date(Date.now() + res.esperarMin * 60_000).toISOString() };
        out.reagendados++;
      }
      const { error: e2 } = await admin.from("sorteio_outbox").update(patch).eq("id", item.id);
      if (e2) console.error("[sorteio] não gravou o resultado do item", item.id, e2.message);
      if (res.tipo !== "enviado") console.warn(`[sorteio] ${item.evento} ${item.id_externo}: ${res.erro}`);
    }

    if ((itens ?? []).length) console.log(`[sorteio] ${JSON.stringify(out)}`);
    return json({ ok: true, configurado: true, ...out });
  } catch (e) {
    return errorResponse(e);
  }
});
