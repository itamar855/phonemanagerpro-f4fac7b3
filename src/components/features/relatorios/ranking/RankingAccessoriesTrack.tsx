import React from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Headphones, Zap } from "lucide-react";
import { formatCurrency } from "../relatorioPdf";
import { RankBadge } from "../types";
import { PATENT_CONFIGS, type RankSellerAccessory, type StoreAccessoryMetrics } from "@/utils/rankingGamification";

// Trilha 2: acessórios (metas da loja, evolução pessoal e tabela).
interface RankingAccessoriesTrackProps {
  rankingAccessories: RankSellerAccessory[];
  myAccessoryStats: RankSellerAccessory | undefined;
  currentStoreMetric: StoreAccessoryMetrics | undefined;
}

export const RankingAccessoriesTrack: React.FC<RankingAccessoriesTrackProps> = ({ rankingAccessories, myAccessoryStats, currentStoreMetric }) => (
  <div className="space-y-5">
    {/* Card Resumo de Metas da Loja */}
    {currentStoreMetric && (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="border-border/60 bg-card p-3.5">
          <span className="text-[10px] uppercase font-bold text-muted-foreground block">Faturamento Acessórios</span>
          <span className="text-base sm:text-xl font-extrabold text-primary block mt-1">
            {formatCurrency(currentStoreMetric.totalFaturado)}
          </span>
          <span className="text-[10px] text-muted-foreground">{currentStoreMetric.storeName}</span>
        </Card>

        <Card className="border-border/60 bg-card p-3.5">
          <span className="text-[10px] uppercase font-bold text-muted-foreground block">Peças Vendidas</span>
          <span className="text-base sm:text-xl font-extrabold text-foreground block mt-1">
            {currentStoreMetric.qtdPecas} <span className="text-xs font-normal text-muted-foreground">itens</span>
          </span>
          <span className="text-[10px] text-muted-foreground">{currentStoreMetric.qtdTransacoes} atendimentos</span>
        </Card>

        <Card className="border-border/60 bg-card p-3.5">
          <span className="text-[10px] uppercase font-bold text-muted-foreground block">Ticket Médio</span>
          <span className="text-base sm:text-xl font-extrabold text-foreground block mt-1">
            {formatCurrency(currentStoreMetric.ticketMedioTransacao)}
          </span>
          <span className="text-[10px] text-muted-foreground">Por atendimento</span>
        </Card>

        <Card className="border-border/60 bg-card p-3.5 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase font-bold text-muted-foreground">Taxa de Anexo</span>
            <Zap className="h-3.5 w-3.5 text-yellow-500" />
          </div>
          <span className="text-base sm:text-xl font-extrabold text-amber-500 block mt-1">
            {currentStoreMetric.taxaAnexo}x
          </span>
          <span className="text-[10px] text-muted-foreground">Acessórios / celular</span>
        </Card>
      </div>
    )}

    {/* Card de Evolução Pessoal em Acessórios */}
    {myAccessoryStats && (
      <Card className="border border-emerald-500/30 bg-emerald-500/5">
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase font-bold tracking-wider text-emerald-600 dark:text-emerald-400">
                  Sua Meta de Acessórios
                </span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${PATENT_CONFIGS[myAccessoryStats.patent.currentTier].badgeClass}`}>
                  {PATENT_CONFIGS[myAccessoryStats.patent.currentTier].icon} Patente {PATENT_CONFIGS[myAccessoryStats.patent.currentTier].label}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Você faturou <strong className="text-foreground">{formatCurrency(myAccessoryStats.totalFaturado)}</strong> em acessórios ({myAccessoryStats.qtdPecas} peças vendidas).
                {myAccessoryStats.patent.nextTier ? (
                  <> Faltam <strong className="text-emerald-500">{formatCurrency(myAccessoryStats.patent.remainingValue)}</strong> para subir para a patente <strong>{PATENT_CONFIGS[myAccessoryStats.patent.nextTier].label}</strong> e ganhar <strong>{formatCurrency(myAccessoryStats.patent.nextBonus)}</strong> de bônus!</>
                ) : (
                  <> Parabéns! Você atingiu a patente máxima de acessórios com bônus de {formatCurrency(myAccessoryStats.patent.bonusUnlocked)}!</>
                )}
              </p>
            </div>
            <div className="w-full sm:w-48 text-right">
              <span className="text-xs font-bold text-foreground">{myAccessoryStats.patent.progressPercent}%</span>
              <div className="w-full h-2 rounded-full bg-muted mt-1 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-500 rounded-full"
                  style={{ width: `${myAccessoryStats.patent.progressPercent}%` }}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    )}

    {/* Tabela de Vendedoras de Acessórios */}
    <Card className="border-border/60">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-display flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Headphones className="h-4 w-4 text-primary" /> Vendas de Acessórios por Colaboradora
          </span>
          <span className="text-xs font-normal text-muted-foreground">
            Meta mensal por loja
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {rankingAccessories.length > 0 ? (
          <div className="space-y-2">
            {rankingAccessories.map((v, i) => {
              const cfg = PATENT_CONFIGS[v.patent.currentTier];
              return (
                <div
                  key={v.uid}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-xl border transition-all gap-2 ${
                    i === 0
                      ? "border-yellow-500/40 bg-yellow-500/5 shadow-sm"
                      : "border-border/50 bg-card hover:bg-muted/30"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 shrink-0 flex justify-center">
                      <RankBadge pos={i + 1} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-foreground">{v.nome}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {v.storeName}
                        </span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${cfg.badgeClass}`}>
                          {cfg.icon} {cfg.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground mt-1">
                        <span>{v.qtdPecas} peças em {v.qtdTransacoes} vendas</span>
                        <span>•</span>
                        <span>Ticket Médio: <strong className="text-foreground">{formatCurrency(v.ticketMedioTransacao)}</strong></span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 border-t sm:border-t-0 pt-2 sm:pt-0 border-border/40">
                    <div className="text-left sm:text-right">
                      <div className="text-sm sm:text-base font-extrabold text-primary">
                        {formatCurrency(v.totalFaturado)}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {v.qtdPecas} itens vendidos
                      </div>
                    </div>
                    {v.patent.bonusUnlocked > 0 && (
                      <div className="text-right pl-3 border-l border-border/50">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">Bônus</span>
                        <span className="text-xs font-extrabold text-emerald-500">
                          +{formatCurrency(v.patent.bonusUnlocked)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-10 text-muted-foreground text-xs">
            Nenhuma venda de acessório registrada no período para a loja selecionada.
          </div>
        )}
      </CardContent>
    </Card>
  </div>
);
