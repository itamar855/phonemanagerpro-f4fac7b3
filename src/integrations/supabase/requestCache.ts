// Menos idas ao banco: junta leituras idênticas que acontecem ao mesmo tempo e guarda por
// pouco tempo as tabelas de referência (lojas, perfis, cargos), que quase não mudam e eram
// pedidas dezenas de vezes por sessão. Qualquer escrita nessas tabelas limpa o guardado.

const REF_TABLES = new Set(["stores", "profiles", "user_roles", "member_stores"]);
export const REF_TTL_MS = 30_000;

type Stored = { status: number; statusText: string; headers: [string, string][]; body: ArrayBuffer; at: number };

const tableOf = (url: string): string | null => /\/rest\/v1\/([^/?]+)/.exec(url)?.[1] ?? null;

export function createCachedFetch(base: typeof fetch = (input, init) => fetch(input, init), now: () => number = Date.now): typeof fetch {
  const inflight = new Map<string, Promise<Stored>>();
  const cache = new Map<string, Stored>();
  const dropTable = (t: string) => { for (const k of [...cache.keys()]) if (k.includes(`/rest/v1/${t}?`) || k.endsWith(`/rest/v1/${t}`)) cache.delete(k); };
  const toResponse = (s: Stored) => new Response(s.body.slice(0), { status: s.status, statusText: s.statusText, headers: s.headers });

  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
    const table = tableOf(url);

    // escrita numa tabela de referência: limpa o guardado antes e depois
    if (table && method !== "GET" && method !== "HEAD") {
      if (REF_TABLES.has(table)) dropTable(table);
      try { return await base(input, init); } finally { if (REF_TABLES.has(table)) dropTable(table); }
    }
    if (!table || method !== "GET" || init?.signal) return base(input, init);

    const h = new Headers(init?.headers);
    const key = [method, url, h.get("authorization"), h.get("prefer"), h.get("range"), h.get("accept-profile")].join("|");

    const hit = cache.get(key);
    if (hit && now() - hit.at < REF_TTL_MS) return toResponse(hit);

    let p = inflight.get(key);
    if (!p) {
      p = (async () => {
        const res = await base(input, init);
        const stored: Stored = { status: res.status, statusText: res.statusText, headers: [...res.headers.entries()], body: await res.arrayBuffer(), at: now() };
        if (res.status === 200 && REF_TABLES.has(table)) cache.set(key, stored);
        return stored;
      })().finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return toResponse(await p);
  };
}
