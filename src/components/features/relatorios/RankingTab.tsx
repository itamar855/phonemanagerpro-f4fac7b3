import React, { useState } from "react";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  ResponsiveContainer,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Bar,
} from "recharts";
import {
  Trophy,
  Smartphone,
  Headphones,
  Award,
  Wrench,
  BookOpen,
  Flame,
  Settings,
} from "lucide-react";
import { toast } from "sonner";
import {
  formatCurrency,
  exportRankingPDF,
  exportCSV,
  COLORS,
} from "./relatorioPdf";
import { PeriodSelect, ExportBtns } from "./types";
import {
  sanitizePhoneTiers,
  sanitizeAccessoryTiers,
  buildPhoneCsvRows,
  buildAccessoryCsvRows,
  buildGeneralCsvRows,
} from "./rankingRules";
import {
  getPatentSettings,
  savePatentSettings,
  resetPatentSettings,
  type PatentSettings,
  type PhoneRuleTier,
  type AccessoryRuleTier,
  type RankSellerPhone,
  type RankSellerAccessory,
  type RankTechnician,
  type StoreAccessoryMetrics,
} from "@/utils/rankingGamification";
import { RankingPhonesTrack } from "./ranking/RankingPhonesTrack";
import { RankingAccessoriesTrack } from "./ranking/RankingAccessoriesTrack";
import { RankingTechsTrack } from "./ranking/RankingTechsTrack";
import { RankingRulesTrack } from "./ranking/RankingRulesTrack";
import { RankingDictionaryDialog } from "./ranking/RankingDictionaryDialog";
import { RankingAdminConfigDialog } from "./ranking/RankingAdminConfigDialog";

export interface RankingTabProps {
  rankPeriod: string;
  setRankPeriod: (v: string) => void;
  rankSpecificDay: string;
  setRankSpecificDay: (v: string) => void;
  isAdmin: boolean;
  storeId: string;
  setStoreId: (v: string) => void;
  stores: any[];
  ranking: any[];
  rankingPhones?: RankSellerPhone[];
  rankingAccessories?: RankSellerAccessory[];
  rankingTechs?: RankTechnician[];
  storeAccessoryMetrics?: Record<string, StoreAccessoryMetrics>;
  currentRankPeriodLabel: string;
  currentStoreName: string;
  activeStoreId?: string | null;
  currentUserId?: string | null;
}

export const RankingTab: React.FC<RankingTabProps> = ({
  rankPeriod,
  setRankPeriod,
  rankSpecificDay,
  setRankSpecificDay,
  isAdmin,
  storeId,
  setStoreId,
  stores,
  ranking,
  rankingPhones = [],
  rankingAccessories = [],
  rankingTechs = [],
  storeAccessoryMetrics = {},
  currentRankPeriodLabel,
  currentStoreName,
  activeStoreId,
  currentUserId,
}) => {
  const [track, setTrack] = useState<"phones" | "accessories" | "techs" | "rules">("phones");
  const [dictOpen, setDictOpen] = useState(false);
  const [adminConfigOpen, setAdminConfigOpen] = useState(false);

  // Configurações customizáveis de patentes e metas
  const [patentSettings, setPatentSettings] = useState<PatentSettings>(() => getPatentSettings());
  const [editPhoneTiers, setEditPhoneTiers] = useState<PhoneRuleTier[]>(() => getPatentSettings().phoneTiers);
  const [editAccessoryTiers, setEditAccessoryTiers] = useState<AccessoryRuleTier[]>(() => getPatentSettings().accessoryTiers);
  const [editTechAwardPct, setEditTechAwardPct] = useState<number>(() => getPatentSettings().techAward?.top1ExtraCommissionPct ?? 2.0);

  React.useEffect(() => {
    const handleChanged = () => {
      const s = getPatentSettings();
      setPatentSettings(s);
      setEditPhoneTiers(s.phoneTiers);
      setEditAccessoryTiers(s.accessoryTiers);
      setEditTechAwardPct(s.techAward?.top1ExtraCommissionPct ?? 2.0);
    };
    window.addEventListener("ranking_patent_settings_changed", handleChanged);
    return () => window.removeEventListener("ranking_patent_settings_changed", handleChanged);
  }, []);

  const handleOpenAdminConfig = () => {
    const s = getPatentSettings();
    setEditPhoneTiers(JSON.parse(JSON.stringify(s.phoneTiers)));
    setEditAccessoryTiers(JSON.parse(JSON.stringify(s.accessoryTiers)));
    setEditTechAwardPct(s.techAward?.top1ExtraCommissionPct ?? 2.0);
    setAdminConfigOpen(true);
  };

  const updatePhoneTierField = (tierName: "prata" | "ouro" | "diamante", field: keyof PhoneRuleTier, value: any) => {
    setEditPhoneTiers((prev) =>
      prev.map((t) => (t.tier === tierName ? { ...t, [field]: value } : t))
    );
  };

  const updateAccessoryTierField = (tierName: "prata" | "ouro" | "diamante", field: keyof AccessoryRuleTier, value: any) => {
    setEditAccessoryTiers((prev) =>
      prev.map((t) => (t.tier === tierName ? { ...t, [field]: value } : t))
    );
  };

  const handleSaveAdminConfig = () => {
    const sanitizedPhoneTiers = sanitizePhoneTiers(editPhoneTiers);
    const sanitizedAccessoryTiers = sanitizeAccessoryTiers(editAccessoryTiers);

    savePatentSettings({
      phoneTiers: sanitizedPhoneTiers,
      accessoryTiers: sanitizedAccessoryTiers,
      techAward: {
        top1ExtraCommissionPct: Number(editTechAwardPct) || 2.0,
        minOrdersToQualify: 1,
      },
    });
    toast.success("Metas e patentes salvas com sucesso!");
    setAdminConfigOpen(false);
  };

  const handleResetAdminConfig = () => {
    resetPatentSettings();
    const defaults = getPatentSettings();
    setEditPhoneTiers(defaults.phoneTiers);
    setEditAccessoryTiers(defaults.accessoryTiers);
    setEditTechAwardPct(defaults.techAward?.top1ExtraCommissionPct ?? 2.0);
    toast.info("Configurações restauradas para o padrão do sistema.");
  };

  // Vendedor ativo para exibir barra de evolução pessoal
  const myPhoneStats = rankingPhones.find((p) => p.uid === currentUserId);
  const myTechStats = rankingTechs.find((p) => p.uid === currentUserId);
  const top1Tech = rankingTechs.find((r) => r.isTop1) || rankingTechs[0] || null;
  const myAccessoryStats = rankingAccessories.find((a) => a.uid === currentUserId);

  // Métrica da loja ativa para acessórios
  const effectiveStore = isAdmin ? storeId : activeStoreId || "all";
  const currentStoreMetric =
    effectiveStore !== "all"
      ? storeAccessoryMetrics[effectiveStore]
      : Object.values(storeAccessoryMetrics)[0];

  const handleExportCSV = () => {
    if (track === "phones") {
      exportCSV(
        buildPhoneCsvRows(rankingPhones),
        `ranking-celulares-${currentRankPeriodLabel.replace(/\s+/g, "_")}.csv`
      );
    } else if (track === "accessories") {
      exportCSV(
        buildAccessoryCsvRows(rankingAccessories),
        `ranking-acessorios-${currentRankPeriodLabel.replace(/\s+/g, "_")}.csv`
      );
    } else {
      exportCSV(
        buildGeneralCsvRows(ranking),
        "ranking-geral.csv"
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* ── Top Bar: Controles de Período, Loja e Exportação ───────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-3 p-3 rounded-xl border border-border/60 bg-card/60 backdrop-blur-sm">
        <div className="flex flex-wrap gap-2.5 items-end">
          {/* Alternância Rápida: Este Mês vs Mês Passado */}
          <div className="space-y-1">
            <Label className="text-xs font-medium text-muted-foreground">Ciclo do Ranking</Label>
            <div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg border border-border/60 h-9">
              <button
                type="button"
                onClick={() => setRankPeriod("month")}
                className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  rankPeriod === "month"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Flame className="h-3.5 w-3.5 text-amber-400" />
                <span>Este Mês (Corrida Ativa)</span>
              </button>
              <button
                type="button"
                onClick={() => setRankPeriod("last_month")}
                className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  rankPeriod === "last_month"
                    ? "bg-amber-500 text-slate-950 font-bold shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Trophy className="h-3.5 w-3.5 text-yellow-500" />
                <span>Mês Passado (Final)</span>
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-medium text-muted-foreground">Outros Filtros</Label>
            <PeriodSelect value={rankPeriod} onChange={setRankPeriod} includeCustom={false} />
          </div>
          {rankPeriod === "day" && (
            <div className="space-y-1">
              <Label className="text-xs font-medium text-muted-foreground">Dia Específico</Label>
              <Input
                type="date"
                value={rankSpecificDay}
                onChange={(e) => setRankSpecificDay(e.target.value)}
                className="h-9 w-36"
              />
            </div>
          )}
          {isAdmin && (
            <div className="space-y-1">
              <Label className="text-xs font-medium text-muted-foreground">
                {track === "accessories" ? "Filtrar Loja (Acessórios)" : "Loja"}
              </Label>
              <Select value={storeId} onValueChange={setStoreId}>
                <SelectTrigger className="h-9 w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas as lojas</SelectItem>
                  {stores.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenAdminConfig}
              className="h-9 gap-1.5 text-xs border-amber-500/40 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 shadow-sm font-semibold"
            >
              <Settings className="h-4 w-4 text-amber-500" />
              <span className="hidden sm:inline">Ajustar Metas & Patentes</span>
              <span className="sm:hidden">Ajustar Metas</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDictOpen(true)}
            className="h-9 gap-1.5 text-xs border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 shadow-sm"
          >
            <BookOpen className="h-4 w-4 text-primary" />
            <span className="hidden sm:inline font-semibold">Mini Dicionário</span>
            <span className="sm:hidden font-semibold">Dicionário</span>
          </Button>
          <ExportBtns
            onCSV={handleExportCSV}
            onPDF={() => exportRankingPDF(ranking, currentRankPeriodLabel, currentStoreName)}
          />
        </div>
      </div>

      {/* ── BANNER DAS CAMPEÃS DO MÊS PASSADO (HALL DA FAMA) ── */}
      {rankPeriod === "last_month" && (
        <Card className="border-amber-500/40 bg-gradient-to-r from-amber-500/15 via-yellow-500/10 to-transparent p-4 shadow-sm animate-in fade-in duration-300">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-2xl shrink-0 shadow-inner">
                👑
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-sm md:text-base text-foreground flex items-center gap-1.5">
                    Hall da Fama — Campeãs do Mês Passado
                  </h3>
                  <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-400 font-bold border border-amber-500/30">
                    {currentRankPeriodLabel}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Resultado oficial congelado do fechamento do mês anterior. Parabéns às vencedoras pelo topo do pódio!
                </p>
              </div>
            </div>
            {rankingPhones[0] && (
              <div className="flex items-center gap-2.5 bg-background/80 border border-amber-500/30 px-3.5 py-2 rounded-xl text-xs shadow-sm">
                <span className="text-xl">🏆</span>
                <div>
                  <div className="text-[10px] text-muted-foreground font-semibold">1º Lugar Geral (Celulares)</div>
                  <div className="font-bold text-foreground">
                    {rankingPhones[0].nome}{" "}
                    <span className="text-amber-500 font-mono font-extrabold">({rankingPhones[0].qtdCelulares} un)</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* ── Seletor de Trilhas de Gamificação ────────────────────────────────────── */}
      <div className="flex flex-wrap gap-2 border-b border-border/60 pb-3">
        <button
          type="button"
          onClick={() => setTrack("phones")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-all ${
            track === "phones"
              ? "bg-primary text-primary-foreground shadow-md shadow-primary/20"
              : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <Smartphone className="h-4 w-4" />
          <span>Celulares (Geral / Unificado)</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-background/20 font-mono">
            {rankingPhones.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTrack("accessories")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-all ${
            track === "accessories"
              ? "bg-primary text-primary-foreground shadow-md shadow-primary/20"
              : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <Headphones className="h-4 w-4" />
          <span>Acessórios (Por Loja)</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-background/20 font-mono">
            {rankingAccessories.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTrack("techs")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-all ${
            track === "techs"
              ? "bg-amber-500 text-slate-950 font-bold shadow-md shadow-amber-500/20"
              : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <Wrench className="h-4 w-4" />
          <span>Bancada & Técnicos (Top 1)</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-background/20 font-mono">
            {rankingTechs.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTrack("rules")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-all ${
            track === "rules"
              ? "bg-primary text-primary-foreground shadow-md shadow-primary/20"
              : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <Award className="h-4 w-4 text-yellow-400" />
          <span>Patentes & Premiações</span>
        </button>
      </div>

      {/* ── TRILHA 1: CELULARES (GERAL / UNIFICADO) ──────────────────────────────── */}
      {track === "phones" && (
        <RankingPhonesTrack rankingPhones={rankingPhones} myPhoneStats={myPhoneStats} />
      )}

      {/* ── TRILHA 2: ACESSÓRIOS (POR LOJA / FOCO LOCAL) ─────────────────────────── */}
      {track === "accessories" && (
        <RankingAccessoriesTrack
          rankingAccessories={rankingAccessories}
          myAccessoryStats={myAccessoryStats}
          currentStoreMetric={currentStoreMetric}
        />
      )}

      {/* ── TRILHA 3: BANCADA & TÉCNICOS (PREMIAÇÃO TOP 1) ────────────────────── */}
      {track === "techs" && (
        <RankingTechsTrack
          rankingTechs={rankingTechs}
          currentRankPeriodLabel={currentRankPeriodLabel}
          currentStoreName={currentStoreName}
          currentUserId={currentUserId}
          patentSettings={patentSettings}
          myTechStats={myTechStats}
          top1Tech={top1Tech}
        />
      )}

      {/* ── TRILHA 4: PATENTES, METAS & REGRAS DE BONIFICAÇÃO ─────────────────────── */}
      {track === "rules" && (
        <RankingRulesTrack patentSettings={patentSettings} />
      )}

      {/* ── Gráfico Comparativo ─────────────────────────────────────────────────── */}
      {ranking.length > 0 && track !== "rules" && (
        <Card className="border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="font-display text-sm">Volume Comparativo por Colaborador</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={ranking.map((v) => ({ nome: v.nome.split(" ")[0], vendas: v.totalVendas, lucro: v.lucro }))}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="nome" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: number) => formatCurrency(v)} />
                <Bar dataKey="vendas" fill={COLORS[0]} radius={[4, 4, 0, 0]} name="Vendas" />
                <Bar dataKey="lucro" fill={COLORS[1]} radius={[4, 4, 0, 0]} name="Lucro" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* ── MODAL DIALOG DO MINI DICIONÁRIO DE METAS ── */}
      <RankingDictionaryDialog dictOpen={dictOpen} setDictOpen={setDictOpen} />

      {/* ── MODAL EXCLUSIVO ADMIN: AJUSTAR METAS & PATENTES ── */}
      {isAdmin && (
        <RankingAdminConfigDialog
          adminConfigOpen={adminConfigOpen}
          setAdminConfigOpen={setAdminConfigOpen}
          editPhoneTiers={editPhoneTiers}
          editAccessoryTiers={editAccessoryTiers}
          editTechAwardPct={editTechAwardPct}
          setEditTechAwardPct={setEditTechAwardPct}
          updatePhoneTierField={updatePhoneTierField}
          updateAccessoryTierField={updateAccessoryTierField}
          handleSaveAdminConfig={handleSaveAdminConfig}
          handleResetAdminConfig={handleResetAdminConfig}
        />
      )}
    </div>
  );
};
