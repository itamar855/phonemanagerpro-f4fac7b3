import React from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Trophy,
  Smartphone,
  Store,
  Wrench,
} from "lucide-react";
import { formatCurrency } from "../relatorioPdf";
import { RankBadge } from "../types";
import { PATENT_CONFIGS, type RankSellerPhone } from "@/utils/rankingGamification";

// Trilha 1: celulares (pódio, evolução pessoal e tabela).
interface RankingPhonesTrackProps {
  rankingPhones: RankSellerPhone[];
  myPhoneStats: RankSellerPhone | undefined;
}

export const RankingPhonesTrack: React.FC<RankingPhonesTrackProps> = ({ rankingPhones, myPhoneStats }) => (
  <div className="space-y-5">
    {/* Banner Motivacional / Pódio dos 3 Primeiros */}
    {rankingPhones.length >= 3 && (
      <Card className="border-border/60 bg-gradient-to-b from-card to-muted/20 overflow-hidden">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-display flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-yellow-500 animate-pulse" />
              Pódio do Mês — Celulares Vendidos
            </span>
            <span className="text-xs font-normal text-muted-foreground">
              Corrida mensal (reinicia todo dia 1º)
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-2">
          <div className="grid grid-cols-3 gap-2 sm:gap-4 items-end pt-4 pb-2">
            {/* 2º Lugar */}
            <div className="flex flex-col items-center p-3 rounded-xl border border-slate-400/30 bg-slate-500/5 text-center">
              <span className="text-2xl sm:text-3xl mb-1">🥈</span>
              <span className="text-xs font-semibold text-slate-400">2º Lugar</span>
              <p className="font-bold text-xs sm:text-sm text-foreground truncate max-w-full mt-1">
                {rankingPhones[1].nome}
              </p>
              <span className="text-[10px] text-muted-foreground mt-0.5">
                {rankingPhones[1].isTechnician ? "🔧 Técnico" : "💼 Vendedora"}
              </span>
              <div className="mt-2 text-xs font-extrabold text-foreground">
                {rankingPhones[1].qtdCelulares} <span className="font-normal text-[10px] text-muted-foreground">aparelhos</span>
              </div>
              <span className="text-[10px] text-primary font-semibold">
                {formatCurrency(rankingPhones[1].totalVendas)}
              </span>
            </div>

            {/* 1º Lugar (Mais alto) */}
            <div className="flex flex-col items-center p-3.5 sm:p-4 rounded-xl border-2 border-yellow-500/50 bg-yellow-500/10 text-center shadow-lg shadow-yellow-500/10 -mt-2">
              <span className="text-3xl sm:text-4xl mb-1">🥇</span>
              <span className="text-xs font-bold text-yellow-500 uppercase tracking-wider">Líder Geral</span>
              <p className="font-extrabold text-sm sm:text-base text-foreground truncate max-w-full mt-1">
                {rankingPhones[0].nome}
              </p>
              <span className="text-[10px] text-muted-foreground mt-0.5">
                {rankingPhones[0].isTechnician ? "🔧 Técnico" : "💼 Vendedora"} • {rankingPhones[0].storeName}
              </span>
              <div className="mt-2 text-sm sm:text-base font-extrabold text-yellow-500">
                {rankingPhones[0].qtdCelulares} <span className="font-normal text-[10px] text-muted-foreground">aparelhos</span>
              </div>
              <span className="text-[10px] text-primary font-bold">
                {formatCurrency(rankingPhones[0].totalVendas)}
              </span>
              {rankingPhones[0].patent.bonusUnlocked > 0 && (
                <span className="mt-1 text-[9px] px-2 py-0.5 rounded-full bg-yellow-500/20 text-yellow-600 dark:text-yellow-400 font-semibold">
                  Bônus: {formatCurrency(rankingPhones[0].patent.bonusUnlocked)}
                </span>
              )}
            </div>

            {/* 3º Lugar */}
            <div className="flex flex-col items-center p-3 rounded-xl border border-amber-700/30 bg-amber-700/5 text-center">
              <span className="text-2xl sm:text-3xl mb-1">🥉</span>
              <span className="text-xs font-semibold text-amber-600 dark:text-amber-500">3º Lugar</span>
              <p className="font-bold text-xs sm:text-sm text-foreground truncate max-w-full mt-1">
                {rankingPhones[2].nome}
              </p>
              <span className="text-[10px] text-muted-foreground mt-0.5">
                {rankingPhones[2].isTechnician ? "🔧 Técnico" : "💼 Vendedora"}
              </span>
              <div className="mt-2 text-xs font-extrabold text-foreground">
                {rankingPhones[2].qtdCelulares} <span className="font-normal text-[10px] text-muted-foreground">aparelhos</span>
              </div>
              <span className="text-[10px] text-primary font-semibold">
                {formatCurrency(rankingPhones[2].totalVendas)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    )}

    {/* Card de Evolução Pessoal da Vendedora / Técnico Logado */}
    {myPhoneStats && (
      <Card className="border border-primary/30 bg-primary/5">
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase font-bold tracking-wider text-primary">Seu Desempenho no Período</span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${PATENT_CONFIGS[myPhoneStats.patent.currentTier].badgeClass}`}>
                  {PATENT_CONFIGS[myPhoneStats.patent.currentTier].icon} Patente {PATENT_CONFIGS[myPhoneStats.patent.currentTier].label}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Você vendeu <strong className="text-foreground">{myPhoneStats.qtdCelulares} aparelhos</strong> ({formatCurrency(myPhoneStats.totalVendas)}).
                {myPhoneStats.patent.nextTier ? (
                  <> Faltam apenas <strong className="text-primary">{myPhoneStats.patent.remainingValue} celulares</strong> para alcançar a patente <strong>{PATENT_CONFIGS[myPhoneStats.patent.nextTier].label}</strong> e liberar <strong>{formatCurrency(myPhoneStats.patent.nextBonus)}</strong> de bônus!</>
                ) : (
                  <> Parabéns! Você atingiu a patente máxima <strong>Diamante</strong> com bônus de {formatCurrency(myPhoneStats.patent.bonusUnlocked)}!</>
                )}
              </p>
            </div>
            <div className="w-full sm:w-48 text-right">
              <span className="text-xs font-bold text-foreground">{myPhoneStats.patent.progressPercent}%</span>
              <div className="w-full h-2 rounded-full bg-muted mt-1 overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-500 rounded-full"
                  style={{ width: `${myPhoneStats.patent.progressPercent}%` }}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    )}

    {/* Tabela do Ranking de Celulares */}
    <Card className="border-border/60">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-display flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-primary" /> Classificação Geral — Vendedoras & Técnicos
          </span>
          <span className="text-xs font-normal text-muted-foreground">
            {rankingPhones.length} participante{rankingPhones.length !== 1 ? "s" : ""}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {rankingPhones.length > 0 ? (
          <div className="space-y-2">
            {rankingPhones.map((v, i) => {
              const cfg = PATENT_CONFIGS[v.patent.currentTier];
              return (
                <div
                  key={v.uid}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-xl border transition-all gap-2 ${
                    i === 0
                      ? "border-yellow-500/40 bg-yellow-500/5 shadow-sm"
                      : i === 1
                      ? "border-slate-400/40 bg-slate-400/5"
                      : i === 2
                      ? "border-amber-700/40 bg-amber-700/5"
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
                        {v.isTechnician ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-500 border border-blue-500/20 font-medium flex items-center gap-1">
                            <Wrench className="h-2.5 w-2.5" /> Técnico
                          </span>
                        ) : (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 font-medium">
                            💼 Vendedora
                          </span>
                        )}
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${cfg.badgeClass}`}>
                          {cfg.icon} {cfg.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-[11px] text-muted-foreground mt-1">
                        <span className="flex items-center gap-1">
                          <Store className="h-3 w-3" /> {v.storeName}
                        </span>
                        <span>•</span>
                        <span>Ticket Médio: <strong className="text-foreground">{formatCurrency(v.ticketMedio)}</strong></span>
                        {v.tradeInCount > 0 && (
                          <>
                            <span>•</span>
                            <span className="text-cyan-500 font-medium">
                              🔄 {v.tradeInCount} com Troca ({formatCurrency(v.tradeInTotalValue)})
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 border-t sm:border-t-0 pt-2 sm:pt-0 border-border/40">
                    <div className="text-left sm:text-right">
                      <div className="text-sm sm:text-base font-extrabold text-foreground">
                        {v.qtdCelulares} <span className="text-xs font-normal text-muted-foreground">aparelho{v.qtdCelulares !== 1 ? "s" : ""}</span>
                      </div>
                      <div className="text-xs font-bold text-primary">
                        {formatCurrency(v.totalVendas)}
                      </div>
                    </div>
                    {v.patent.bonusUnlocked > 0 && (
                      <div className="text-right pl-3 border-l border-border/50">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">Bônus Meta</span>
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
            Nenhuma venda de celular registrada no período selecionado.
          </div>
        )}
      </CardContent>
    </Card>
  </div>
);
