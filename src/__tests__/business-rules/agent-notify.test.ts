import { describe, expect, it } from "vitest";
import { brazilDays, brl, buildAlert, buildDigest, checkName, TEST_PAYLOAD } from "../../../supabase/functions/_shared/agent-notify-core";

const day = { sales: 4, salesTotal: 19150, os: 1, osTotal: 220 };

describe("buildDigest", () => {
  it("sem achado novo: resumo do dia, abre o painel", () => {
    const p = buildDigest({ newFindings: [], openTotal: 45, yesterday: day });
    expect(p.title).toBe("Agente · resumo do dia");
    expect(p.url).toBe("/agente");
    expect(p.body).toContain("Vigia: nada novo (45 em aberto).");
    expect(p.body).toContain("Ontem: 4 vendas R$");
    expect(p.body).toContain("1 OS entregue R$");
  });

  it("achado novo leva ao Vigia e conta no singular/plural", () => {
    const one = buildDigest({ newFindings: [{ severity: "media", check_key: "os_parada" }], openTotal: 3, yesterday: day });
    expect(one.url).toBe("/agente/vigia");
    expect(one.body).toContain("1 achado novo");
    const two = buildDigest({ newFindings: [{ severity: "baixa", check_key: "os_parada" }, { severity: "media", check_key: "aparelho_parado" }], openTotal: 9, yesterday: day });
    expect(two.body).toContain("2 achados novos");
  });

  it("achado grave muda o título e nomeia o problema", () => {
    const p = buildDigest({
      newFindings: [{ severity: "alta", check_key: "os_sem_lancamento" }, { severity: "alta", check_key: "os_sem_lancamento" }],
      openTotal: 2, yesterday: day,
    });
    expect(p.title).toBe("⚠️ Agente: 2 alertas graves");
    expect(p.body).toContain("Grave: OS sem lançamento.");
  });

  it("nunca passa de 220 caracteres e não leva dado de cliente", () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ severity: "alta", check_key: `regra_muito_longa_numero_${i}_${"x".repeat(40)}` }));
    const p = buildDigest({ newFindings: many, openTotal: 999, yesterday: { ...day, salesTotal: 1234567.89 } });
    expect(p.body.length).toBeLessThanOrEqual(220);
  });

  it("dia sem movimento", () => {
    const p = buildDigest({ newFindings: [], openTotal: 0, yesterday: { sales: 0, salesTotal: 0, os: 0, osTotal: 0 } });
    expect(p.body).toContain("0 vendas R$ 0,00");
    expect(p.body).toContain("0 OS entregues R$ 0,00");
  });
});

describe("apoio", () => {
  it("brl formata em reais e protege de NaN", () => {
    expect(brl(1218.7).replace(/\s/g, " ")).toBe("R$ 1.218,70");
    expect(brl(Number.NaN).replace(/\s/g, " ")).toBe("R$ 0,00");
  });
  it("checkName traduz a regra e aceita regra desconhecida", () => {
    expect(checkName("caixa_diferenca")).toBe("diferença de caixa");
    expect(checkName("aparelho_troca_incompleto")).toBe("aparelho de troca incompleto");
    expect(checkName("salario_sem_pagamento")).toBe("salário sem pagamento");
    expect(checkName("vale_parado")).toBe("vale parado");
    expect(checkName("vale_maior_que_salario")).toBe("vale maior que o salário");
    expect(checkName("desconto_nao_bate")).toBe("desconto do vale não bate");
    expect(checkName("regra_nova_x")).toBe("regra nova x");
  });
  it("brazilDays usa o dia de Brasília (de madrugada em UTC ainda é o dia anterior)", () => {
    expect(brazilDays(new Date("2026-12-31T02:00:00Z"))).toEqual({ today: "2026-12-30", yesterday: "2026-12-29" });
    expect(brazilDays(new Date("2027-01-01T12:00:00Z"))).toEqual({ today: "2027-01-01", yesterday: "2026-12-31" });
  });
  it("aviso de teste aponta para o Vigia", () => {
    expect(TEST_PAYLOAD.url).toBe("/agente/vigia");
  });
});

describe("buildAlert", () => {
  it("achado novo comum: título com a contagem, agrupa por regra e abre o Vigia", () => {
    const p = buildAlert([
      { severity: "media", check_key: "os_parada" }, { severity: "media", check_key: "os_parada" }, { severity: "baixa", check_key: "aparelho_parado" },
    ], 47);
    expect(p.title).toBe("Agente: 3 achados novos");
    expect(p.body).toBe("2 OS parada, aparelho parado. 47 em aberto no vigia.");
    expect(p.url).toBe("/agente/vigia");
    expect(p.tag).toBe("agente-alerta");
  });
  it("grave destaca no título", () => {
    expect(buildAlert([{ severity: "alta", check_key: "caixa_diferenca" }], 1).title).toBe("⚠️ Agente: 1 alerta grave");
  });
  it("corpo curto mesmo com muitas regras", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ severity: "baixa", check_key: `regra_${i}_${"y".repeat(30)}` }));
    expect(buildAlert(many, 500).body.length).toBeLessThanOrEqual(200);
  });
});
