// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));
const csvMock = vi.hoisted(() => vi.fn());
vi.mock("./relatorioPdf", async (orig) => ({ ...(await orig<typeof import("./relatorioPdf")>()), exportCSV: csvMock }));

import { RankingTab } from "./RankingTab";
import { getPatentSettings, DEFAULT_PATENT_SETTINGS } from "@/utils/rankingGamification";

(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

// armazenamento em memória (o localStorage do ambiente de teste não é confiável)
const memoria = new Map<string, string>();
const storageFake = {
  getItem: (k: string) => (memoria.has(k) ? (memoria.get(k) as string) : null),
  setItem: (k: string, v: string) => void memoria.set(k, String(v)),
  removeItem: (k: string) => void memoria.delete(k),
  clear: () => memoria.clear(),
};
vi.stubGlobal("localStorage", storageFake);
Object.defineProperty(window, "localStorage", { value: storageFake, configurable: true });

const patent = (tier: string, qty: number) => ({
  currentTier: tier, nextTier: tier === "diamante" ? null : "ouro", currentValue: qty, targetValue: 13,
  remainingValue: Math.max(0, 13 - qty), progressPercent: Math.min(100, (qty / 13) * 100),
  bonusUnlocked: tier === "bronze" ? 0 : 150, nextBonus: 300, extraCommissionPct: tier === "ouro" ? 1 : 0,
});
const phones = [
  { uid: "u1", nome: "Ana Souza", role: "vendedor", isTechnician: false, storeId: "s1", storeName: "Loja A", qtdCelulares: 14, totalVendas: 42000, totalLucro: 5000, comissoesVendas: 900, tradeInCount: 3, tradeInTotalValue: 4000, ticketMedio: 3000, patent: patent("ouro", 14) },
  { uid: "u2", nome: "Beto Lima", role: "tecnico", isTechnician: true, storeId: "s1", storeName: "Loja A", qtdCelulares: 8, totalVendas: 20000, totalLucro: 2000, comissoesVendas: 400, tradeInCount: 1, tradeInTotalValue: 800, ticketMedio: 2500, patent: patent("prata", 8) },
  { uid: "u3", nome: "Carla Dias", role: "vendedor", isTechnician: false, storeId: "s2", storeName: "Loja B", qtdCelulares: 3, totalVendas: 6000, totalLucro: 700, comissoesVendas: 100, tradeInCount: 0, tradeInTotalValue: 0, ticketMedio: 2000, patent: patent("bronze", 3) },
  { uid: "u4", nome: "Davi Rocha", role: "vendedor", isTechnician: false, storeId: "s2", storeName: "Loja B", qtdCelulares: 1, totalVendas: 1500, totalLucro: 100, comissoesVendas: 20, tradeInCount: 0, tradeInTotalValue: 0, ticketMedio: 1500, patent: patent("bronze", 1) },
];
const accessories = [
  { uid: "u1", nome: "Ana Souza", role: "vendedor", storeId: "s1", storeName: "Loja A", totalFaturado: 5600, qtdTransacoes: 40, qtdPecas: 70, ticketMedioTransacao: 140, ticketMedioPeca: 80, patent: patent("prata", 5600) },
  { uid: "u3", nome: "Carla Dias", role: "vendedor", storeId: "s2", storeName: "Loja B", totalFaturado: 900, qtdTransacoes: 10, qtdPecas: 12, ticketMedioTransacao: 90, ticketMedioPeca: 75, patent: patent("bronze", 900) },
];
const techs = [
  { uid: "u2", nome: "Beto Lima", role: "tecnico", storeId: "s1", storeName: "Loja A", deliveredOrders: 30, totalLaborRevenue: 6000, ticketMedioLabor: 200, baseCommission: 600, isTop1: true, extraCommissionPct: 2, extraCommissionValue: 120, totalCommission: 720, rank: 1 },
  { uid: "t2", nome: "Edu Prado", role: "tecnico", storeId: "s2", storeName: "Loja B", deliveredOrders: 20, totalLaborRevenue: 3000, ticketMedioLabor: 150, baseCommission: 300, isTop1: false, extraCommissionPct: 0, extraCommissionValue: 0, totalCommission: 300, rank: 2 },
  { uid: "t3", nome: "Fabi Melo", role: "tecnico", storeId: "s2", storeName: "Loja B", deliveredOrders: 5, totalLaborRevenue: 800, ticketMedioLabor: 160, baseCommission: 80, isTop1: false, extraCommissionPct: 0, extraCommissionValue: 0, totalCommission: 80, rank: 3 },
];
const general = [
  { nome: "Ana Souza", qtdVendas: 20, totalVendas: 50000, lucro: 6000, comissoes: 1000, osEntregues: 2, totalVenda: 50000 },
  { nome: "Beto Lima", qtdVendas: 10, totalVendas: 22000, lucro: 2500, comissoes: 450, osEntregues: 30, totalVenda: 22000 },
];
const metrics = {
  s1: { storeId: "s1", storeName: "Loja A", totalFaturado: 5600, qtdTransacoes: 40, qtdPecas: 70, ticketMedioTransacao: 140, taxaAnexo: 2.5, totalCelularesLoja: 22 },
  s2: { storeId: "s2", storeName: "Loja B", totalFaturado: 900, qtdTransacoes: 10, qtdPecas: 12, ticketMedioTransacao: 90, taxaAnexo: 0.8, totalCelularesLoja: 4 },
};

const baseProps = (over: any = {}) => ({
  rankPeriod: "month", setRankPeriod: vi.fn(), rankSpecificDay: "2026-12-31", setRankSpecificDay: vi.fn(),
  isAdmin: true, storeId: "all", setStoreId: vi.fn(), stores: [{ id: "s1", name: "Loja A" }, { id: "s2", name: "Loja B" }],
  ranking: general, rankingPhones: phones, rankingAccessories: accessories, rankingTechs: techs,
  storeAccessoryMetrics: metrics, currentRankPeriodLabel: "Dezembro 2026", currentStoreName: "Todas as lojas",
  activeStoreId: "s1", currentUserId: "u1", ...over,
});


const open = (re: RegExp) => fireEvent.click(screen.getAllByText(re)[0].closest("button") as HTMLElement);

describe("RankingTab (tela do Ranking)", () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("abre em Celulares e mostra o pódio e a tabela", () => {
    render(<RankingTab {...(baseProps() as any)} />);
    expect(screen.getAllByText("Ana Souza").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Davi Rocha").length).toBeGreaterThan(0);
  });

  it("cada aba abre sem quebrar: acessórios, técnicos e regras", () => {
    render(<RankingTab {...(baseProps() as any)} />);
    open(/Acessórios \(Por Loja\)/);
    expect(screen.getAllByText("Carla Dias").length).toBeGreaterThan(0);
    open(/Bancada & Técnicos/);
    expect(screen.getAllByText("Edu Prado").length).toBeGreaterThan(0);
    open(/Patentes & Premiações/);
    expect(screen.getByText("Como Funciona a Gamificação da Rede")).toBeTruthy();
  });

  it("técnicos sem dados e celulares sem vendas não quebram", () => {
    render(<RankingTab {...(baseProps({ rankingTechs: [], rankingPhones: [], rankingAccessories: [], ranking: [] }) as any)} />);
    open(/Bancada & Técnicos/);
    open(/Acessórios \(Por Loja\)/);
    open(/Patentes & Premiações/);
    expect(screen.getByText("Como Funciona a Gamificação da Rede")).toBeTruthy();
  });

  it("só o admin vê o botão de ajustar metas e patentes", () => {
    render(<RankingTab {...(baseProps({ isAdmin: false }) as any)} />);
    expect(screen.queryByText(/Ajustar Metas/)).toBeNull();
  });

  it("admin: salvar grava as 4 patentes de cada trilha e avisa", () => {
    render(<RankingTab {...(baseProps() as any)} />);
    open(/Ajustar Metas/);
    fireEvent.click(screen.getByText("Salvar Alterações"));
    const s = getPatentSettings();
    expect(s.phoneTiers.map((t) => t.tier)).toEqual(["bronze", "prata", "ouro", "diamante"]);
    expect(s.accessoryTiers.map((t) => t.tier)).toEqual(["bronze", "prata", "ouro", "diamante"]);
    expect(s.techAward?.top1ExtraCommissionPct).toBeGreaterThan(0);
    expect(toastMock.success).toHaveBeenCalledWith("Metas e patentes salvas com sucesso!");
  });

  it("admin: restaurar volta para o padrão de fábrica", () => {
    render(<RankingTab {...(baseProps() as any)} />);
    open(/Ajustar Metas/);
    fireEvent.click(screen.getByText("Salvar Alterações"));
    open(/Ajustar Metas/);
    fireEvent.click(screen.getByText(/Restaurar Padrões de Fábrica/));
    expect(getPatentSettings().phoneTiers.map((t) => t.minQty)).toEqual(DEFAULT_PATENT_SETTINGS.phoneTiers.map((t) => t.minQty));
    expect(toastMock.info).toHaveBeenCalled();
  });

  it("CSV: o nome do arquivo segue a aba aberta", () => {
    render(<RankingTab {...(baseProps() as any)} />);
    fireEvent.click(screen.getByText("CSV"));
    expect(csvMock.mock.calls[0][1]).toBe("ranking-celulares-Dezembro_2026.csv");
    expect(csvMock.mock.calls[0][0]).toHaveLength(4);
    open(/Acessórios \(Por Loja\)/);
    fireEvent.click(screen.getByText("CSV"));
    expect(csvMock.mock.calls[1][1]).toBe("ranking-acessorios-Dezembro_2026.csv");
    expect(csvMock.mock.calls[1][0]).toHaveLength(2);
    open(/Bancada & Técnicos/);
    fireEvent.click(screen.getByText("CSV"));
    expect(csvMock.mock.calls[2][1]).toBe("ranking-geral.csv");
  });
});
