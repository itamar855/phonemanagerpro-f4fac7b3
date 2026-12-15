// Backup dos comprovantes antigos (bucket "comprovantes") para o Backblaze B2 da loja.
// Esta versão SÓ COPIA: não apaga nada do Supabase. Confere o tamanho no destino depois de enviar.
//  Chamada: cron semanal com a senha interna (x-crm-internal = CRM_CRON_SECRET) ou gerência pela tela.
//  Corpo: { action: "run", dry_run?: boolean, limit?: number, older_than_days?: number }
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { adminClient, corsHeaders, errorResponse, HttpError, json, requireManager, requireMember, requireUser } from "../_shared/http.ts";

const BUCKET_SRC = "comprovantes";

type Item = { path: string; created: string; size: number; mime: string };

async function listAll(admin: ReturnType<typeof adminClient>, prefix = ""): Promise<Item[]> {
  const out: Item[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await admin.storage.from(BUCKET_SRC).list(prefix, { limit: 1000, offset });
    if (error) throw new HttpError(500, "Falha ao listar: " + error.message);
    if (!data || data.length === 0) break;
    for (const e of data) {
      const p = prefix ? `${prefix}/${e.name}` : e.name;
      if (!e.id) out.push(...(await listAll(admin, p))); // pasta
      else out.push({ path: p, created: e.created_at ?? "", size: Number(e.metadata?.size ?? 0), mime: String(e.metadata?.mimetype ?? "application/octet-stream") });
    }
    if (data.length < 1000) break;
    offset += 1000;
  }
  return out;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const admin = adminClient();
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    // Link temporário (1 h) da cópia arquivada, para as telas quando o original já foi apagado do Supabase.
    if (action === "link") {
      const user = await requireUser(req, admin);
      const path = String(body.path || "");
      if (!path || path.includes("..") || path.startsWith("/") || path.length > 400) throw new HttpError(400, "Caminho inválido.");
      const first = path.split("/")[0];
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(first)) await requireMember(admin, user.id, first);
      const k = Deno.env.get("B2_KEY_ID")?.trim(), a = Deno.env.get("B2_APP_KEY")?.trim();
      const b = Deno.env.get("B2_BUCKET"), ep = Deno.env.get("B2_ENDPOINT");
      if (!k || !a || !b || !ep) throw new HttpError(500, "Backup não configurado.");
      const c = new AwsClient({ accessKeyId: k, secretAccessKey: a, service: "s3", region: new URL(ep).hostname.split(".")[1] ?? "us-east-005" });
      const target = `${ep}/${b}/${path.split("/").map(encodeURIComponent).join("/")}`;
      const head = await c.fetch(target, { method: "HEAD" });
      if (!head.ok) throw new HttpError(404, "Comprovante não encontrado no arquivo.");
      const signed = await c.sign(`${target}?X-Amz-Expires=3600`, { method: "GET", aws: { signQuery: true } });
      return json({ url: signed.url, arquivado: true });
    }

    if (action !== "run" && action !== "signed_list") throw new HttpError(400, "Ação inválida.");

    const internal = req.headers.get("x-crm-internal");
    if (internal) {
      if (internal !== Deno.env.get("CRM_CRON_SECRET")) throw new HttpError(401, "Não autorizado.");
    } else {
      const user = await requireUser(req, admin);
      await requireManager(admin, user.id);
    }

    // Só com a senha interna: links temporários (30 min) dos comprovantes antigos, para gerar zip de segurança.
    if (action === "signed_list") {
      if (!internal) throw new HttpError(403, "Somente uso interno.");
      const cut = Date.now() - Math.max(1, Number(body.older_than_days ?? 60)) * 86400_000;
      const items = (await listAll(admin)).filter((i) => i.created && new Date(i.created).getTime() < cut);
      const { data, error } = await admin.storage.from(BUCKET_SRC).createSignedUrls(items.map((i) => i.path), 1800);
      if (error) throw new HttpError(500, error.message);
      return json({ itens: (data ?? []).map((d) => ({ path: d.path, url: d.signedUrl })) });
    }

    const keyId = Deno.env.get("B2_KEY_ID")?.trim(), appKey = Deno.env.get("B2_APP_KEY")?.trim();
    const bucket = Deno.env.get("B2_BUCKET"), endpoint = Deno.env.get("B2_ENDPOINT");
    if (!keyId || !appKey || !bucket || !endpoint) throw new HttpError(500, "Segredos do Backblaze incompletos.");
    const region = new URL(endpoint).hostname.split(".")[1] ?? "us-east-005";
    const aws = new AwsClient({ accessKeyId: keyId, secretAccessKey: appKey, service: "s3", region });

    const days = Math.max(1, Number(body.older_than_days ?? 60));
    const limit = Math.min(200, Math.max(1, Number(body.limit ?? 50)));
    const dry = body.dry_run === true;
    const cutoff = Date.now() - days * 86400_000;

    const all = await listAll(admin);
    const old = all.filter((i) => i.created && new Date(i.created).getTime() < cutoff);
    const result = { chave_id_tam: keyId.length, chave_app_tam: appKey.length, chave_id_prefixo: keyId.slice(0, 3), total: all.length, antigos: old.length, copiados: 0, ja_existiam: 0, falhas: [] as string[], dry_run: dry };
    if (dry) return json(result);

    const url = (p: string) => `${endpoint}/${bucket}/${p.split("/").map(encodeURIComponent).join("/")}`;
    const t0 = Date.now();
    for (const it of old.slice(Math.max(0, Number(body.offset ?? 0)))) {
      if (result.copiados >= limit || Date.now() - t0 > 40_000) break;
      try {
        const head = await aws.fetch(url(it.path), { method: "HEAD" });
        if (it.size > 0 && head.ok && Number(head.headers.get("content-length")) === it.size) { result.ja_existiam++; continue; }
        const { data: blob, error } = await admin.storage.from(BUCKET_SRC).download(it.path);
        if (error || !blob) throw new Error("download: " + (error?.message ?? "vazio"));
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (head.ok && Number(head.headers.get("content-length")) === bytes.length) { result.ja_existiam++; continue; }
        const put = await aws.fetch(url(it.path), { method: "PUT", body: bytes, headers: { "content-type": it.mime } });
        if (!put.ok) { const m = (await put.text()).match(/<Code>([^<]*)<\/Code>/); throw new Error("upload " + put.status + (m ? " " + m[1] : "")); }
        const chk = await aws.fetch(url(it.path), { method: "HEAD" });
        if (!chk.ok || Number(chk.headers.get("content-length")) !== bytes.length) throw new Error("tamanho diferente no destino");
        result.copiados++;
      } catch (e) {
        result.falhas.push(`${it.path}: ${(e as Error).message}`);
      }
    }
    return json(result);
  } catch (e) {
    return errorResponse(e);
  }
});
