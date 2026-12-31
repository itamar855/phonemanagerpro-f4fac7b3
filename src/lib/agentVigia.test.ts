import { describe, it, expect } from "vitest";
import { sortFindings, countBySeverity, sinceLabel, parseSettingNumber, checkLabel, type Finding } from "./agentVigia";

const f = (o: Partial<Finding>): Finding => ({
  id: "1", store_id: null, check_key: "os_parada", severity: "media", title: "t", status: "open",
  first_seen: "2026-12-20T12:00:00Z", last_seen: "2026-12-30T12:00:00Z", ignored_reason: null, ...o,
});

describe("sortFindings", () => {
  it("alta primeiro; dentro da gravidade, o mais antigo primeiro", () => {
    const out = sortFindings([
      f({ id: "m-novo", severity: "media", first_seen: "2026-12-29T00:00:00Z" }),
      f({ id: "b", severity: "baixa" }),
      f({ id: "a", severity: "alta" }),
      f({ id: "m-velho", severity: "media", first_seen: "2026-12-01T00:00:00Z" }),
    ]);
    expect(out.map((x) => x.id)).toEqual(["a", "m-velho", "m-novo", "b"]);
  });
  it("não muda a lista original", () => {
    const list = [f({ id: "b", severity: "baixa" }), f({ id: "a", severity: "alta" })];
    sortFindings(list);
    expect(list.map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("countBySeverity", () => {
  it("conta só os abertos", () => {
    const c = countBySeverity([f({ severity: "alta" }), f({ severity: "alta", status: "ignored" }), f({ severity: "baixa" }), f({ status: "resolved" })]);
    expect(c).toEqual({ alta: 1, media: 0, baixa: 1 });
  });
});

describe("sinceLabel", () => {
  const now = new Date("2026-12-31T15:00:00Z");
  it("hoje, ontem e dias", () => {
    expect(sinceLabel("2026-12-31T10:00:00Z", now)).toBe("hoje");
    expect(sinceLabel("2026-12-30T10:00:00Z", now)).toBe("desde ontem");
    expect(sinceLabel("2026-12-20T10:00:00Z", now)).toBe("há 11 dias");
  });
  it("usa o dia de Brasília (1h UTC ainda é o dia anterior)", () => {
    expect(sinceLabel("2026-12-31T01:00:00Z", now)).toBe("desde ontem");
  });
});

describe("parseSettingNumber", () => {
  it("aceita vírgula e rejeita lixo", () => {
    expect(parseSettingNumber("7,5")).toBe(7.5);
    expect(parseSettingNumber(" 60 ")).toBe(60);
    expect(parseSettingNumber("")).toBeNull();
    expect(parseSettingNumber("abc")).toBeNull();
    expect(parseSettingNumber("-3")).toBeNull();
  });
});

describe("checkLabel", () => {
  it("regra desconhecida volta a própria chave", () => {
    expect(checkLabel("os_parada")).toBe("OS parada");
    expect(checkLabel("nova_regra")).toBe("nova_regra");
  });
});

describe("rótulos das regras da folha", () => {
  it("as quatro regras da folha têm nome em português", () => {
    expect(checkLabel("salario_sem_pagamento")).toBe("Salário sem pagamento");
    expect(checkLabel("vale_parado")).toBe("Vale parado");
    expect(checkLabel("vale_maior_que_salario")).toBe("Vale maior que o salário");
    expect(checkLabel("desconto_nao_bate")).toBe("Desconto do vale não bate");
  });
});
