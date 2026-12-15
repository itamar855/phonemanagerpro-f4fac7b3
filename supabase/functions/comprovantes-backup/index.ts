// Backup dos comprovantes antigos (bucket "comprovantes") para o Backblaze B2 da loja.
// Esta versão SÓ COPIA: não apaga nada do Supabase. Confere o tamanho no destino depois de enviar.
//  Chamada: cron semanal com a senha interna (x-crm-internal = CRM_CRON_SECRET) ou gerência pela tela.
//  Corpo: { action: "run", dry_run?: boolean, limit?: number, older_than_days?: number }
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { crypto as stdCrypto } from "https://deno.land/std@0.168.0/crypto/mod.ts";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { adminClient, corsHeaders, errorResponse, HttpError, json, requireManager, requireMember, requireUser } from "../_shared/http.ts";

const BUCKET_SRC = "comprovantes";
// Buckets que podem ser copiados (comprovantes mantém as chaves sem prefixo, como no primeiro backup)
const ALLOWED = ["comprovantes", "chat_media", "crm_media"];

type Item = { path: string; created: string; size: number; mime: string };

async function listAll(admin: ReturnType<typeof adminClient>, prefix = "", src = BUCKET_SRC): Promise<Item[]> {
  const out: Item[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await admin.storage.from(src).list(prefix, { limit: 1000, offset });
    if (error) throw new HttpError(500, "Falha ao listar: " + error.message);
    if (!data || data.length === 0) break;
    for (const e of data) {
      const p = prefix ? `${prefix}/${e.name}` : e.name;
      if (!e.id) out.push(...(await listAll(admin, p, src))); // pasta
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
      const lb = String(body.bucket || BUCKET_SRC);
      if (lb !== "comprovantes" && lb !== "crm_media") throw new HttpError(400, "Bucket não permitido.");
      const first = path.split("/")[0];
      const isStore = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(first);
      if (isStore) await requireMember(admin, user.id, first);
      else if (lb !== "comprovantes") throw new HttpError(403, "Caminho sem loja.");
      const key = (lb === BUCKET_SRC ? "" : lb + "/") + path;
      const k = Deno.env.get("B2_KEY_ID")?.trim(), a = Deno.env.get("B2_APP_KEY")?.trim();
      const b = Deno.env.get("B2_BUCKET"), ep = Deno.env.get("B2_ENDPOINT");
      if (!k || !a || !b || !ep) throw new HttpError(500, "Backup não configurado.");
      const c = new AwsClient({ accessKeyId: k, secretAccessKey: a, service: "s3", region: new URL(ep).hostname.split(".")[1] ?? "us-east-005" });
      const target = `${ep}/${b}/${key.split("/").map(encodeURIComponent).join("/")}`;
      // Sem consulta prévia: o próprio download é a única consulta (poupa a cota diária do plano grátis)
      const signed = await c.sign(`${target}?X-Amz-Expires=3600`, { method: "GET", aws: { signQuery: true } });
      return json({ url: signed.url, arquivado: true });
    }

    if (action !== "run" && action !== "signed_list" && action !== "selftest" && action !== "purge") throw new HttpError(400, "Ação inválida.");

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

    // Só com a senha interna: gera o link assinado de um caminho e baixa de verdade, devolvendo só o status.
    if (action === "selftest") {
      if (!internal) throw new HttpError(403, "Somente uso interno.");
      const k = Deno.env.get("B2_KEY_ID")?.trim() ?? "", a = Deno.env.get("B2_APP_KEY")?.trim() ?? "";
      const b = Deno.env.get("B2_BUCKET") ?? "", ep = Deno.env.get("B2_ENDPOINT") ?? "";
      const c = new AwsClient({ accessKeyId: k, secretAccessKey: a, service: "s3", region: new URL(ep).hostname.split(".")[1] ?? "us-east-005" });
      const target = `${ep}/${b}/${String(body.path || "").split("/").map(encodeURIComponent).join("/")}`;
      const sg = await c.sign(`${target}?X-Amz-Expires=3600`, { method: "GET", aws: { signQuery: true } });
      const r = await fetch(sg.url);
      const txt = r.ok ? "" : (await r.text()).slice(0, 300);
      return json({ status: r.status, bytes: r.ok ? (await r.arrayBuffer()).byteLength : 0, erro: txt });
    }

    const keyId = Deno.env.get("B2_KEY_ID")?.trim(), appKey = Deno.env.get("B2_APP_KEY")?.trim();
    const bucket = Deno.env.get("B2_BUCKET"), endpoint = Deno.env.get("B2_ENDPOINT");
    if (!keyId || !appKey || !bucket || !endpoint) throw new HttpError(500, "Segredos do Backblaze incompletos.");
    const region = new URL(endpoint).hostname.split(".")[1] ?? "us-east-005";
    const aws = new AwsClient({ accessKeyId: keyId, secretAccessKey: appKey, service: "s3", region });

    const src = String(body.bucket || BUCKET_SRC);
    if (!ALLOWED.includes(src)) throw new HttpError(400, "Bucket não permitido.");
    const pre = src === BUCKET_SRC ? "" : src + "/";
    const days = Math.max(1, Number(body.older_than_days ?? 60));
    const limit = Math.min(400, Math.max(1, Number(body.limit ?? 50)));
    const dry = action === "run" && body.dry_run === true;
    const cutoff = Date.now() - days * 86400_000;

    const all = await listAll(admin, "", src);
    const old = all.filter((i) => i.created && new Date(i.created).getTime() < cutoff);
    const result = { bucket: src, total: all.length, antigos: old.length, copiados: 0, ja_existiam: 0, falhas: [] as string[], dry_run: dry };
    if (dry) return json(result);

    const url = (p: string) => `${endpoint}/${bucket}/${(pre + p).split("/").map(encodeURIComponent).join("/")}`;

    // O que já está no destino: uma listagem (poucas chamadas) em vez de uma consulta por arquivo
    const have = new Map<string, number>();
    let token = "";
    for (;;) {
      const q = `list-type=2&max-keys=1000&prefix=${encodeURIComponent(pre)}` + (token ? `&continuation-token=${encodeURIComponent(token)}` : "");
      const r = await aws.fetch(`${endpoint}/${bucket}?${q}`);
      if (!r.ok) throw new HttpError(500, "Falha ao listar o destino: " + r.status);
      const xml = await r.text();
      for (const m of xml.matchAll(/<Contents>[\s\S]*?<Key>([^<]*)<\/Key>[\s\S]*?<Size>(\d+)<\/Size>[\s\S]*?<\/Contents>/g)) {
        have.set(m[1].replaceAll("&amp;", "&"), Number(m[2]));
      }
      const nt = xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/);
      if (!nt) break;
      token = nt[1];
    }

    // Limpeza dos originais já arquivados. Só com a senha interna, só no bucket comprovantes, sempre simulação
    // a menos que dry_run:false E confirm:"APAGAR". Nunca apaga notas/ e os-pdfs/ (link público enviado ao cliente).
    if (action === "purge") {
      if (!internal) throw new HttpError(403, "Somente uso interno.");
      if (src !== BUCKET_SRC) throw new HttpError(400, "A limpeza vale só para comprovantes.");
      const NUNCA = ["notas/", "os-pdfs/"];
      const simular = body.dry_run !== false || body.confirm !== "APAGAR";
      const max = Math.min(100, Math.max(1, Number(body.limit ?? 25)));
      const aptos = old.filter((i) => !NUNCA.some((n) => i.path.startsWith(n)) && i.size > 0 && have.get(pre + i.path) === i.size);
      const lote = aptos.slice(0, max);
      let apagados = 0;
      const falhas: string[] = [];
      if (!simular) {
        for (let k = 0; k < lote.length; k += 25) {
          const nomes = lote.slice(k, k + 25).map((i) => i.path);
          const { error } = await admin.storage.from(src).remove(nomes);
          if (error) falhas.push(error.message); else apagados += nomes.length;
        }
      }
      return json({ simulacao: simular, antigos: old.length, protegidos: old.filter((i) => NUNCA.some((n) => i.path.startsWith(n))).length, aptos_a_apagar: aptos.length, neste_lote: lote.length, apagados, falhas });
    }

    const t0 = Date.now();
    const todo: Item[] = [];
    for (const it of old.slice(Math.max(0, Number(body.offset ?? 0)))) {
      if (it.size > 0 && have.get(pre + it.path) === it.size) result.ja_existiam++;
      else todo.push(it);
    }
    const copyOne = async (it: Item) => {
      try {
        const { data: blob, error } = await admin.storage.from(src).download(it.path);
        if (error || !blob) throw new Error("download: " + (error?.message ?? "vazio"));
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (have.get(pre + it.path) === bytes.length) { result.ja_existiam++; return; }
        const put = await aws.fetch(url(it.path), { method: "PUT", body: bytes, headers: { "content-type": it.mime } });
        if (!put.ok) { const m = (await put.text()).match(/<Code>([^<]*)<\/Code>/); throw new Error("upload " + put.status + (m ? " " + m[1] : "")); }
        // Confere pela assinatura (MD5) que o Backblaze devolve no envio: não gasta consulta da cota diária
        const etag = (put.headers.get("etag") ?? "").replaceAll('"', "").toLowerCase();
        const md5 = Array.from(new Uint8Array(await stdCrypto.subtle.digest("MD5", bytes))).map((b) => b.toString(16).padStart(2, "0")).join("");
        if (etag !== md5) throw new Error("assinatura diferente no destino");
        result.copiados++;
      } catch (e) {
        result.falhas.push(`${it.path}: ${(e as Error).message}`);
      }
    };
    for (let k = 0; k < todo.length && result.copiados < limit && Date.now() - t0 < 40_000; k += 8) {
      await Promise.all(todo.slice(k, k + 8).map(copyOne));
    }
    return json(result);
  } catch (e) {
    return errorResponse(e);
  }
});
