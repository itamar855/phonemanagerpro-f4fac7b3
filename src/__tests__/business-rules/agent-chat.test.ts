import { describe, it, expect } from "vitest";
import {
  buildAnswerTurns, cleanOption, cleanSearchText, dateCheatSheet, rangeFromQuestion, resolvePersonName, filterByPerson, personView, monthBounds, parseAnswer, parsePlan, resolveMonth, resolveRange, resolveStore, sanitizeHistory, summarizeFindings,
  MAX_CALLS, type StoreRef,
} from "../../../supabase/functions/_shared/agent-chat-core";

const stores: StoreRef[] = [
  { id: "ve", name: "Restaura Phone Brasil (Vila Eulalia)" },
  { id: "sl", name: "Restaura Phone Brasil (Santa Luzia)" },
];

describe("parsePlan", () => {
  it("lê as chamadas válidas e descarta ferramenta inventada", () => {
    const p = parsePlan(JSON.stringify({ calls: [{ tool: "estoque", loja: "santa luzia" }, { tool: "apagar_tudo" }, { tool: "vales" }], answer: "" }));
    expect(p.calls.map((c) => c.tool)).toEqual(["estoque", "vales"]);
    expect(p.answer).toBeNull();
  });
  it("limita o número de chamadas", () => {
    const calls = Array.from({ length: 9 }, () => ({ tool: "vigia" }));
    expect(parsePlan(JSON.stringify({ calls })).calls).toHaveLength(MAX_CALLS);
  });
  it("lixo ou texto vira plano vazio", () => {
    expect(parsePlan("não é json")).toEqual({ calls: [], answer: null });
    expect(parsePlan(JSON.stringify({ calls: "x", answer: 5 }))).toEqual({ calls: [], answer: null });
  });
  it("só conversa: devolve a resposta direta", () => {
    expect(parsePlan(JSON.stringify({ calls: [], answer: " Oi! " })).answer).toBe("Oi!");
  });
  it("não aceita campos fora da lista (nada de SQL passando)", () => {
    const [c] = parsePlan(JSON.stringify({ calls: [{ tool: "vigia", sql: "drop table x", gravidade: "alta" }] })).calls;
    expect(Object.keys(c)).not.toContain("sql");
    expect(c.gravidade).toBe("alta");
  });
});

describe("resolveStore", () => {
  it("acha pelo nome falado, sem acento e em qualquer ordem", () => {
    expect(resolveStore("vila eulália", stores)).toBe("ve");
    expect(resolveStore("Santa Luzia", stores)).toBe("sl");
    expect(resolveStore("luzia", stores)).toBe("sl");
  });
  it("vazio e 'todas' significam todas as lojas (null)", () => {
    expect(resolveStore(undefined, stores)).toBeNull();
    expect(resolveStore("todas as lojas", stores)).toBeNull();
  });
  it("loja que não existe devolve undefined", () => {
    expect(resolveStore("Copacabana", stores)).toBeUndefined();
  });
});

describe("períodos", () => {
  it("mês inteiro, inclusive fevereiro bissexto", () => {
    expect(monthBounds("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
  it("de/ate válidos têm prioridade; mês vale; senão, mês de hoje até hoje", () => {
    expect(resolveRange({ de: "2026-12-05", ate: "2026-12-10" }, "2026-12-31")).toEqual({ from: "2026-12-05", to: "2026-12-10" });
    expect(resolveRange({ mes: "2026-11" }, "2026-12-31")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(resolveRange({}, "2026-12-15")).toEqual({ from: "2026-12-01", to: "2026-12-15" });
  });
  it("datas inválidas ou invertidas caem no padrão", () => {
    expect(resolveRange({ de: "2026-12-10", ate: "2026-12-01" }, "2026-12-15")).toEqual({ from: "2026-12-01", to: "2026-12-15" });
    expect(resolveRange({ mes: "2026-13" }, "2026-12-15")).toEqual({ from: "2026-12-01", to: "2026-12-15" });
    expect(resolveMonth({ mes: "abc" }, "2026-12-15")).toBe("2026-12");
  });
});

describe("sanitizeHistory", () => {
  it("fica com as últimas 8, começando por pergunta e terminando em pergunta", () => {
    const msgs = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `m${i}` }));
    msgs.push({ role: "user", text: "agora" });
    const h = sanitizeHistory(msgs)!;
    expect(h[0].role).toBe("user");
    expect(h[h.length - 1].text).toBe("agora");
    expect(h.length).toBeLessThanOrEqual(8);
  });
  it("rejeita vazio, lixo e histórico que termina na resposta", () => {
    expect(sanitizeHistory([])).toBeNull();
    expect(sanitizeHistory("x")).toBeNull();
    expect(sanitizeHistory([{ role: "user", text: "oi" }, { role: "assistant", text: "olá" }])).toBeNull();
  });
  it("corta texto enorme", () => {
    const h = sanitizeHistory([{ role: "user", text: "a".repeat(9000) }])!;
    expect(h[0].text.length).toBe(1500);
  });
});

describe("filterByPerson", () => {
  const rows = [{ name: "Gabriely Dos Santos Nonato" }, { name: "Daniel Maycon" }, { name: "istephani Lima Santos" }];
  it("acha pelo começo do nome ou por palavras", () => {
    expect(filterByPerson(rows, "gabi").map((r) => r.name)).toEqual(["Gabriely Dos Santos Nonato"]);
    expect(filterByPerson(rows, "Gabriely Santos")).toHaveLength(1);
    expect(filterByPerson(rows, "daniel")[0].name).toBe("Daniel Maycon");
    expect(filterByPerson(rows, "gabi").map((r) => r.name)).not.toContain("istephani Lima Santos");
    expect(filterByPerson(rows, "xyz")).toHaveLength(0);
  });
  it("sem nome devolve todo mundo", () => {
    expect(filterByPerson(rows, undefined)).toHaveLength(3);
  });
});

describe("summarizeFindings", () => {
  const f = [
    { check_key: "os_parada", severity: "media", title: "a" }, { check_key: "os_parada", severity: "media", title: "b" },
    { check_key: "aparelho_parado", severity: "baixa", title: "c" }, { check_key: "venda_sem_transacao", severity: "alta", title: "d" },
  ];
  it("conta por tipo e põe a mais grave primeiro", () => {
    const s = summarizeFindings(f);
    expect(s.total_abertos).toBe(4);
    expect(s.por_tipo.os_parada).toBe(2);
    expect(s.principais[0].texto).toBe("d");
  });
  it("filtra por gravidade", () => {
    expect(summarizeFindings(f, "Média").total_abertos).toBe(2);
  });
});

describe("respostas da IA", () => {
  it("parseAnswer lê só o texto da resposta", () => {
    expect(parseAnswer(JSON.stringify({ answer: " ok " }))).toBe("ok");
    expect(parseAnswer("zzz")).toBeNull();
    expect(parseAnswer(JSON.stringify({ answer: "" }))).toBeNull();
  });
  it("monta a rodada final com a pergunta e os dados", () => {
    const t = buildAnswerTurns([{ role: "user", text: "oi" }, { role: "assistant", text: "olá" }, { role: "user", text: "quanto?" }], [{ tool: "vales", args: {}, data: { total: 5 } }]);
    expect(t).toHaveLength(3);
    expect(t[2].text).toContain("quanto?");
    expect(t[2].text).toContain('"total":5');
  });
});

describe("personView", () => {
  const row = { user_id: "u", name: "Gabriely", sales_pending: 651.3, os_pending: 0, os_blocked: 30, os_blocked_count: 1, paid_total: 10, advance_balance: 500 };
  it("soma vendas + OS + metas no total e usa nomes claros", () => {
    const v = personView(row, 112.76);
    expect(v.TOTAL_DE_COMISSAO_A_PAGAR_AGORA).toBe(764.06);
    expect(v.comissao_de_metas_e_acessorios_a_pagar_agora).toBe(112.76);
    expect(v.vale_em_aberto).toBe(500);
  });
  it("OS bloqueada não entra no total a pagar", () => {
    expect(personView(row, 0).TOTAL_DE_COMISSAO_A_PAGAR_AGORA).toBe(651.3);
    expect(personView(row, 0).comissao_de_os_bloqueada_falta_lancar_no_caixa).toBe(30);
  });
  it("sem extra assume zero", () => {
    expect(personView({ ...row, sales_pending: 0 }).TOTAL_DE_COMISSAO_A_PAGAR_AGORA).toBe(0);
  });
});

describe("dateCheatSheet", () => {
  it("hoje, ontem, semana e mês passado já calculados", () => {
    const s = dateCheatSheet("2026-12-31"); // quinta-feira
    expect(s).toContain("hoje: de=2026-12-31 ate=2026-12-31");
    expect(s).toContain("ontem: de=2026-12-30 ate=2026-12-30");
    expect(s).toContain("esta semana (segunda até hoje): de=2026-12-28 ate=2026-12-31");
    expect(s).toContain("mês passado: mes=2026-11 (de=2026-11-01 ate=2026-11-30)");
  });
  it("virada de ano e de mês", () => {
    const s = dateCheatSheet("2027-01-01");
    expect(s).toContain("ontem: de=2026-12-31 ate=2026-12-31");
    expect(s).toContain("mês passado: mes=2026-12");
    expect(dateCheatSheet("2027-03-01")).toContain("mês passado: mes=2027-02 (de=2027-02-01 ate=2027-02-28)");
  });
  it("domingo pertence à semana que começou na segunda anterior", () => {
    expect(dateCheatSheet("2027-01-03")).toContain("de=2026-12-28 ate=2027-01-03");
  });
});

describe("rangeFromQuestion", () => {
  const today = "2026-12-31";
  it("hoje, ontem, semana e 7 dias vêm da pergunta", () => {
    expect(rangeFromQuestion("Quanto vendemos hoje na Vila Eulália?", today)).toEqual({ from: today, to: today });
    expect(rangeFromQuestion("Quantas OS foram entregues ontem?", today)).toEqual({ from: "2026-12-30", to: "2026-12-30" });
    expect(rangeFromQuestion("Resumo de vendas desta semana", today)).toEqual({ from: "2026-12-28", to: today });
    expect(rangeFromQuestion("e nos últimos 7 dias?", today)).toEqual({ from: "2026-12-25", to: today });
  });
  it("pergunta sem dia citado devolve null (vale o que a IA escolheu)", () => {
    expect(rangeFromQuestion("Resumo do mês", today)).toBeNull();
    expect(rangeFromQuestion("comissão de novembro", today)).toBeNull();
  });
});

describe("novas ferramentas de leitura", () => {
  it("parsePlan aceita as ferramentas novas e seus filtros", () => {
    const plan = parsePlan(JSON.stringify({ calls: [
      { tool: "os_consulta", status: "ready", texto: "iphone 13", pessoa: "rafael" },
      { tool: "vendas_consulta", pessoa: "gabi" }, { tool: "caixa_consulta" }, { tool: "inventada" },
    ] }));
    expect(plan.calls.map((c) => c.tool)).toEqual(["os_consulta", "vendas_consulta", "caixa_consulta"]);
    expect(plan.calls[0]).toMatchObject({ status: "ready", texto: "iphone 13", pessoa: "rafael" });
  });
  it("status e tipo em português viram o valor do sistema; o que não existe é descartado", () => {
    expect(cleanOption("os_consulta", "status", "Entregues")).toBe("delivered");
    expect(cleanOption("os_consulta", "status", "em reparo")).toBe("repairing");
    expect(cleanOption("os_consulta", "status", "ready")).toBe("ready");
    expect(cleanOption("os_consulta", "status", "sold")).toBeUndefined();
    expect(cleanOption("estoque_busca", "status", "vendido")).toBe("sold");
    expect(cleanOption("estoque_busca", "tipo", "peças")).toBe("peca");
    expect(cleanOption("estoque_busca", "tipo", "celulares")).toBe("celular");
    expect(cleanOption("estoque_busca", "tipo", "carro")).toBeUndefined();
    expect(cleanOption("os_consulta", "status", undefined)).toBeUndefined();
  });
  it("apelido vira o nome inteiro só quando acha uma pessoa", () => {
    const staff = ["Gabriely Dos Santos Nonato", "Daniel Maycon", "Rafael Da Silva", "Itamar Monteiro"];
    expect(resolvePersonName("gabi", staff)).toBe("Gabriely Dos Santos Nonato");
    expect(resolvePersonName("daniel", staff)).toBe("Daniel Maycon");
    expect(resolvePersonName("fulano", staff)).toBe("fulano");
    expect(resolvePersonName(undefined, staff)).toBeUndefined();
  });
});

describe("cleanSearchText", () => {
  it("palavra genérica não vira filtro", () => {
    expect(cleanSearchText("forma de pagamento", "Como foram as vendas desta semana por forma de pagamento?")).toBeUndefined();
    expect(cleanSearchText("vendas", "quanto vendemos")).toBeUndefined();
    expect(cleanSearchText("", "x")).toBeUndefined();
  });
  it("modelo ou número citado na pergunta vale", () => {
    expect(cleanSearchText("iPhone 13", "Quantos iPhone 13 temos em estoque?")).toBe("iPhone 13");
    expect(cleanSearchText("147", "Como está a OS 147?")).toBe("147");
  });
  it("texto que a IA inventou e a pergunta não citou é descartado", () => {
    expect(cleanSearchText("galaxy s24", "Quantas OS estão abertas?")).toBeUndefined();
  });
});
