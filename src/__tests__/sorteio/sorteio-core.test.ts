// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { assinar, classificar, esperaMinutos, montarCorpo, timestampAgora } from "../../../supabase/functions/_shared/sorteio-core";

const fin = {
  id: 1, evento: "venda.finalizada" as const, id_externo: "sales:abc", tentativas: 1,
  payload: {
    referencia: "VND-3F2A9C1E", cliente: { telefone: "87988887777", nome: "Rafael Nunes" },
    data_venda: "2026-12-05T14:32:00-03:00", valor_centavos: 62000, evento: "venda.finalizada", id_externo: "sales:abc",
  },
};

describe("montarCorpo", () => {
  it("finalizada no formato e na ordem do contrato", () => {
    expect(montarCorpo(fin)).toBe(
      '{"evento":"venda.finalizada","id_externo":"sales:abc","valor_centavos":62000,"data_venda":"2026-12-05T14:32:00-03:00","referencia":"VND-3F2A9C1E","cliente":{"nome":"Rafael Nunes","telefone":"87988887777"}}',
    );
  });

  it("sem telefone vai null", () => {
    const b = JSON.parse(montarCorpo({ ...fin, payload: { ...fin.payload, cliente: { nome: "Ana", telefone: null } } }));
    expect(b.cliente).toEqual({ nome: "Ana", telefone: null });
  });

  it("cancelada com motivo do audit ou o padrão", () => {
    const c = { id: 2, evento: "venda.cancelada" as const, id_externo: "sales:abc", tentativas: 1, payload: { motivo: null } };
    expect(montarCorpo(c, "Devolução")).toBe('{"evento":"venda.cancelada","id_externo":"sales:abc","motivo":"Devolução"}');
    expect(JSON.parse(montarCorpo(c, null)).motivo).toBe("Cancelada no Cell Pro 360");
    expect(JSON.parse(montarCorpo(c, "  ")).motivo).toBe("Cancelada no Cell Pro 360");
  });
});

describe("assinar", () => {
  it("igual ao HMAC-SHA256 hex de '<ts>.<corpo>'", async () => {
    const corpo = montarCorpo(fin);
    const esperado = createHmac("sha256", "segredo-teste").update(`1764950000.${corpo}`).digest("hex");
    expect(await assinar("segredo-teste", "1764950000", corpo)).toBe(esperado);
  });

  it("timestamp em segundos", () => {
    expect(timestampAgora(1_764_950_000_999)).toBe("1764950000");
  });
});

describe("classificar", () => {
  it("2xx enviado; 400 para; resto tenta de novo", () => {
    expect(classificar(200, "", 1)).toEqual({ tipo: "enviado" });
    expect(classificar(201, "", 1).tipo).toBe("enviado");
    expect(classificar(400, '{"erro":"x"}', 1)).toEqual({ tipo: "parar", erro: 'HTTP 400: {"erro":"x"}' });
    for (const s of [401, 404, 429, 500, 503]) expect(classificar(s, "", 1).tipo).toBe("tentar_de_novo");
    expect(classificar(null, "timeout", 3)).toEqual({ tipo: "tentar_de_novo", erro: "Falha de rede: timeout", esperarMin: 8 });
  });

  it("espera 2^tentativas min, no máximo 60", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(esperaMinutos)).toEqual([2, 4, 8, 16, 32, 60, 60, 60]);
  });

  it("erro longo é cortado", () => {
    const r = classificar(503, "x".repeat(2000), 1);
    expect(r.tipo === "tentar_de_novo" && r.erro.length).toBeLessThan(520);
  });
});
