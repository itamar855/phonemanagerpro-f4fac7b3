import { describe, it, expect } from "vitest";
import {
  sanitizePhoneTiers,
  sanitizeAccessoryTiers,
  buildPhoneCsvRows,
  buildAccessoryCsvRows,
  buildGeneralCsvRows,
} from "./rankingRules";
import { formatCurrency } from "./relatorioPdf";
import {
  DEFAULT_PATENT_SETTINGS,
  PATENT_CONFIGS,
  type PhoneRuleTier,
  type AccessoryRuleTier,
  type RankSellerPhone,
  type RankSellerAccessory,
} from "@/utils/rankingGamification";

const phoneTier = (tier: PhoneRuleTier["tier"], minQty: number, bonusReais = 0, extra = 0): PhoneRuleTier => ({
  tier,
  minQty,
  maxQty: null,
  bonusReais,
  extraCommissionPct: extra,
  description: "",
});

const accTier = (tier: AccessoryRuleTier["tier"], minAmount: number, bonusReais = 0): AccessoryRuleTier => ({
  tier,
  minAmount,
  maxAmount: null,
  bonusReais,
  description: "",
});

describe("Ranking: patentes de celulares salvas pelo admin", () => {
  it("devolve sempre 4 faixas na ordem bronze, prata, ouro, diamante", () => {
    const r = sanitizePhoneTiers(DEFAULT_PATENT_SETTINGS.phoneTiers);
    expect(r.map((t) => t.tier)).toEqual(["bronze", "prata", "ouro", "diamante"]);
  });

  it("bronze não tem bônus e termina um aparelho antes da prata; diamante não tem teto", () => {
    const r = sanitizePhoneTiers([phoneTier("prata", 8, 100, 1), phoneTier("ouro", 15, 300, 2), phoneTier("diamante", 25, 600, 3)]);
    const [bronze, prata, ouro, diamante] = r;
    expect(bronze).toMatchObject({ minQty: 0, maxQty: 7, bonusReais: 0, extraCommissionPct: 0 });
    expect(prata).toMatchObject({ minQty: 8, maxQty: 14, bonusReais: 100, extraCommissionPct: 1 });
    expect(ouro).toMatchObject({ minQty: 15, maxQty: 24, bonusReais: 300, extraCommissionPct: 2 });
    expect(diamante).toMatchObject({ minQty: 25, maxQty: null, bonusReais: 600, extraCommissionPct: 3 });
  });

  it("campo vazio ou zero volta para o padrão (prata 6, ouro 13, diamante 21)", () => {
    const r = sanitizePhoneTiers([phoneTier("prata", 0), phoneTier("ouro", 0), phoneTier("diamante", 0)]);
    expect(r[1].minQty).toBe(6);
    expect(r[2].minQty).toBe(13);
    expect(r[3].minQty).toBe(21);
  });

  it("sem nenhuma faixa informada usa os padrões", () => {
    const r = sanitizePhoneTiers([]);
    expect(r.map((t) => t.minQty)).toEqual([0, 6, 13, 21]);
    expect(r[0].maxQty).toBe(5);
  });

  it("texto digitado vira número e lixo vira zero de bônus", () => {
    const r = sanitizePhoneTiers([
      phoneTier("prata", "7" as unknown as number, "abc" as unknown as number),
      phoneTier("ouro", 13),
      phoneTier("diamante", 21),
    ]);
    expect(r[1].minQty).toBe(7);
    expect(r[1].bonusReais).toBe(0);
  });

  it("a descrição reflete os valores informados", () => {
    const r = sanitizePhoneTiers([phoneTier("prata", 8, 100), phoneTier("ouro", 15, 300, 2), phoneTier("diamante", 25, 600, 3)]);
    expect(r[1].description).toContain("8 a 14 aparelhos");
    expect(r[1].description).toContain(formatCurrency(100));
    expect(r[2].description).toContain("2% de comissão extra");
    expect(r[3].description).toContain("Mais de 24 aparelhos");
  });
});

describe("Ranking: patentes de acessórios salvas pelo admin", () => {
  it("devolve 4 faixas e cada uma começa 1 centavo acima do teto da anterior", () => {
    const r = sanitizeAccessoryTiers([accTier("prata", 3000, 150), accTier("ouro", 6000, 300), accTier("diamante", 9000, 700)]);
    expect(r.map((t) => t.tier)).toEqual(["bronze", "prata", "ouro", "diamante"]);
    expect(r[0]).toMatchObject({ minAmount: 0, maxAmount: 3000, bonusReais: 0 });
    expect(r[1]).toMatchObject({ minAmount: 3000.01, maxAmount: 6000, bonusReais: 150 });
    expect(r[2]).toMatchObject({ minAmount: 6000.01, maxAmount: 9000, bonusReais: 300 });
    expect(r[3]).toMatchObject({ minAmount: 9000.01, maxAmount: null, bonusReais: 700 });
  });

  it("campo vazio volta para o padrão (2.500 / 5.000 / 8.000 e bônus 100 / 250 / 500)", () => {
    const r = sanitizeAccessoryTiers([]);
    expect(r[0].maxAmount).toBe(2500);
    expect(r[1]).toMatchObject({ minAmount: 2500.01, maxAmount: 5000, bonusReais: 100 });
    expect(r[2]).toMatchObject({ minAmount: 5000.01, maxAmount: 8000, bonusReais: 250 });
    expect(r[3]).toMatchObject({ minAmount: 8000.01, maxAmount: null, bonusReais: 500 });
  });

  it("bônus zero digitado vale zero (não volta para o padrão)", () => {
    const r = sanitizeAccessoryTiers([accTier("prata", 3000, 0), accTier("ouro", 6000, 0), accTier("diamante", 9000, 0)]);
    expect(r[1].bonusReais).toBe(0);
    expect(r[2].bonusReais).toBe(0);
    expect(r[3].bonusReais).toBe(0);
    expect(r[1].description).toContain(formatCurrency(0));
  });

  it("bônus vazio ou inválido volta para o padrão", () => {
    const r = sanitizeAccessoryTiers([
      accTier("prata", 3000, "" as unknown as number),
      accTier("ouro", 6000, "abc" as unknown as number),
      { ...accTier("diamante", 9000), bonusReais: undefined as unknown as number },
    ]);
    expect(r[1].bonusReais).toBe(100);
    expect(r[2].bonusReais).toBe(250);
    expect(r[3].bonusReais).toBe(500);
  });
});

describe("Ranking: linhas do CSV", () => {
  const patent = { currentTier: "prata", bonusUnlocked: 120 } as unknown as RankSellerPhone["patent"];

  it("celulares: posição com º, função, patente e valores em reais", () => {
    const rows = buildPhoneCsvRows([
      { nome: "Ana", isTechnician: false, storeName: "Loja A", qtdCelulares: 7, tradeInCount: 2, ticketMedio: 1500, totalVendas: 10500, patent } as unknown as RankSellerPhone,
      { nome: "Beto", isTechnician: true, storeName: "Loja B", qtdCelulares: 3, tradeInCount: 0, ticketMedio: 900, totalVendas: 2700, patent } as unknown as RankSellerPhone,
    ]);
    expect(rows[0]).toEqual({
      posicao: "1º",
      colaborador: "Ana",
      funcao: "Vendedor",
      loja: "Loja A",
      patente: PATENT_CONFIGS.prata.label,
      celulares_vendidos: 7,
      com_troca_trade_in: 2,
      ticket_medio: formatCurrency(1500),
      total_vendido: formatCurrency(10500),
      bonus_desbloqueado: formatCurrency(120),
    });
    expect(rows[1].posicao).toBe("2º");
    expect(rows[1].funcao).toBe("Técnico");
  });

  it("acessórios: colunas e formatação", () => {
    const rows = buildAccessoryCsvRows([
      { nome: "Carla", storeName: "Loja A", qtdPecas: 40, qtdTransacoes: 25, ticketMedioTransacao: 80, ticketMedioPeca: 50, totalFaturado: 2000, patent } as unknown as RankSellerAccessory,
    ]);
    expect(rows[0]).toEqual({
      posicao: "1º",
      vendedora: "Carla",
      loja: "Loja A",
      patente: PATENT_CONFIGS.prata.label,
      pecas_vendidas: 40,
      transacoes: 25,
      ticket_medio_transacao: formatCurrency(80),
      ticket_medio_peca: formatCurrency(50),
      total_faturado: formatCurrency(2000),
      bonus_desbloqueado: formatCurrency(120),
    });
  });

  it("geral: posição com 'o' (sem º) e totais", () => {
    const rows = buildGeneralCsvRows([{ nome: "Dani", qtdVendas: 12, totalVendas: 5000, lucro: 900, comissoes: 150, osEntregues: 4 }]);
    expect(rows[0]).toEqual({
      posicao: "1o",
      vendedor: "Dani",
      vendas: 12,
      total_vendido: formatCurrency(5000),
      lucro: formatCurrency(900),
      comissao: formatCurrency(150),
      os_entregues: 4,
    });
  });

  it("lista vazia gera CSV vazio", () => {
    expect(buildPhoneCsvRows([])).toEqual([]);
    expect(buildAccessoryCsvRows([])).toEqual([]);
    expect(buildGeneralCsvRows([])).toEqual([]);
  });
});
