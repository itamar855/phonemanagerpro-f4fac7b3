import { describe, expect, it, vi } from "vitest";
import { createCachedFetch, REF_TTL_MS } from "./requestCache";

const mk = () => {
  let n = 0;
  const base = vi.fn(async () => new Response(JSON.stringify([{ n: ++n }]), { status: 200, headers: { "content-type": "application/json" } }));
  let t = 1000;
  const f = createCachedFetch(base as unknown as typeof fetch, () => t);
  return { base, f, tick: (ms: number) => { t += ms; } };
};
const H = (a = "Bearer A") => ({ headers: { authorization: a } });
const U = (t: string) => `https://x.supabase.co/rest/v1/${t}?select=*`;

describe("cache de requisições", () => {
  it("junta leituras iguais que acontecem ao mesmo tempo", async () => {
    const { base, f } = mk();
    const [a, b, c] = await Promise.all([f(U("service_orders"), H()), f(U("service_orders"), H()), f(U("service_orders"), H())]);
    expect(base).toHaveBeenCalledTimes(1);
    expect(await a.json()).toEqual(await b.json());
    expect(await c.json()).toEqual([{ n: 1 }]);
  });
  it("tabela comum não fica guardada: a próxima leitura busca de novo", async () => {
    const { base, f } = mk();
    await f(U("service_orders"), H()); await f(U("service_orders"), H());
    expect(base).toHaveBeenCalledTimes(2);
  });
  it("lojas/perfis/cargos ficam guardados por 30s e depois buscam de novo", async () => {
    const { base, f, tick } = mk();
    await f(U("stores"), H()); await f(U("stores"), H());
    expect(base).toHaveBeenCalledTimes(1);
    tick(REF_TTL_MS + 1);
    await f(U("stores"), H());
    expect(base).toHaveBeenCalledTimes(2);
  });
  it("usuário diferente não reaproveita o guardado", async () => {
    const { base, f } = mk();
    await f(U("user_roles"), H("Bearer A")); await f(U("user_roles"), H("Bearer B"));
    expect(base).toHaveBeenCalledTimes(2);
  });
  it("escrever na tabela limpa o guardado", async () => {
    const { base, f } = mk();
    await f(U("stores"), H());
    await f("https://x.supabase.co/rest/v1/stores?id=eq.1", { method: "PATCH", ...H(), body: "{}" });
    await f(U("stores"), H());
    expect(base).toHaveBeenCalledTimes(3);
  });
  it("não mexe em chamadas com signal, funções e autenticação", async () => {
    const { base, f } = mk();
    await f(U("stores"), { ...H(), signal: new AbortController().signal });
    await f(U("stores"), { ...H(), signal: new AbortController().signal });
    await f("https://x.supabase.co/functions/v1/crm-channel", { method: "POST", ...H() });
    await f("https://x.supabase.co/auth/v1/user", H());
    expect(base).toHaveBeenCalledTimes(4);
  });
});
