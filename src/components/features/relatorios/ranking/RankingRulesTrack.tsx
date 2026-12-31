import React from "react";
import { Card } from "@/components/ui/card";
import {
  Smartphone,
  Headphones,
  Sparkles,
  BookOpen,
} from "lucide-react";
import { formatCurrency } from "../relatorioPdf";
import { PATENT_CONFIGS, type PatentSettings } from "@/utils/rankingGamification";
import { DICTIONARY_ITEMS } from "./rankingDictionary";

// Trilha 4: patentes, metas e regras de bonificação.
interface RankingRulesTrackProps {
  patentSettings: PatentSettings;
}

export const RankingRulesTrack: React.FC<RankingRulesTrackProps> = ({ patentSettings }) => (
  <div className="space-y-5">
    {/* Explicação da Filosofia de Crescimento */}
    <Card className="border-border/60 bg-card p-4">
      <div className="flex items-start gap-3">
        <Sparkles className="h-5 w-5 text-yellow-500 shrink-0 mt-0.5" />
        <div>
          <h3 className="font-bold text-sm text-foreground">Como Funciona a Gamificação da Rede</h3>
          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
            Nosso modelo de crescimento foi desenhado para incentivar e premiar o esforço de todos. Ele combina:
            <strong className="text-foreground"> Bônus fixo em dinheiro por meta batida</strong>,
            <strong className="text-foreground"> comissão progressiva</strong> e
            <strong className="text-foreground"> reconhecimento público da liderança</strong>.
            A corrida do mês reinicia todo dia 1º para que todos sempre tenham chance de vencer, enquanto as patentes consagram a consistência ao longo do tempo.
          </p>
        </div>
      </div>
    </Card>

    {/* Cards das Patentes de Celulares */}
    <div>
      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
        <Smartphone className="h-3.5 w-3.5 text-primary" /> Régua de Metas — Celulares (Vendedoras + Técnicos)
      </h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {patentSettings.phoneTiers.map((tier) => {
          const cfg = PATENT_CONFIGS[tier.tier];
          return (
            <Card key={tier.tier} className={`border p-4 ${cfg.bgColor} ${cfg.borderColor}`}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-2xl">{cfg.icon}</span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${cfg.badgeClass}`}>
                  {cfg.label}
                </span>
              </div>
              <h5 className="font-bold text-sm text-foreground">
                {tier.maxQty ? `${tier.minQty} a ${tier.maxQty} Aparelhos` : `Acima de ${tier.minQty} Aparelhos`}
              </h5>
              <p className="text-xs text-muted-foreground mt-1 min-h-[36px]">
                {tier.description}
              </p>
              <div className="mt-3 pt-2.5 border-t border-border/40 flex items-center justify-between">
                <span className="text-[10px] text-muted-foreground">Premiação:</span>
                <span className="text-xs font-extrabold text-emerald-500">
                  {tier.bonusReais > 0 ? `+${formatCurrency(tier.bonusReais)} Bônus` : "Comissão Base"}
                </span>
              </div>
            </Card>
          );
        })}
      </div>
    </div>

    {/* Cards das Patentes de Acessórios */}
    <div>
      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
        <Headphones className="h-3.5 w-3.5 text-primary" /> Régua de Metas — Acessórios (Por Loja)
      </h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {patentSettings.accessoryTiers.map((tier) => {
          const cfg = PATENT_CONFIGS[tier.tier];
          return (
            <Card key={tier.tier} className={`border p-4 ${cfg.bgColor} ${cfg.borderColor}`}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-2xl">{cfg.icon}</span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${cfg.badgeClass}`}>
                  {cfg.label}
                </span>
              </div>
              <h5 className="font-bold text-sm text-foreground">
                {tier.maxAmount
                  ? `${formatCurrency(tier.minAmount)} até ${formatCurrency(tier.maxAmount)}`
                  : `Acima de ${formatCurrency(tier.minAmount)}`}
              </h5>
              <p className="text-xs text-muted-foreground mt-1 min-h-[36px]">
                {tier.description}
              </p>
              <div className="mt-3 pt-2.5 border-t border-border/40 flex items-center justify-between">
                <span className="text-[10px] text-muted-foreground">Premiação:</span>
                <span className="text-xs font-extrabold text-emerald-500">
                  {tier.bonusReais > 0 ? `+${formatCurrency(tier.bonusReais)} Bônus` : "Meta Base"}
                </span>
              </div>
            </Card>
          );
        })}
      </div>
    </div>

    {/* ── 📖 MINI DICIONÁRIO DE METAS & GAMIFICAÇÃO ── */}
    <div className="space-y-3 pt-2">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-border/60 pb-2 gap-1">
        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <BookOpen className="h-4 w-4 text-primary" /> Mini Dicionário de Metas & Regras da Loja
        </h4>
        <span className="text-[11px] text-muted-foreground">
          Tudo o que você precisa saber para evoluir e ganhar mais
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {DICTIONARY_ITEMS.map((item, idx) => (
          <Card
            key={idx}
            className="border border-border/60 bg-card/60 p-4 hover:border-primary/40 transition-colors shadow-sm"
          >
            <div className="flex items-start gap-3">
              <span className="text-2xl shrink-0 p-1.5 rounded-lg bg-muted/60 border border-border/40">
                {item.icon}
              </span>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-foreground">{item.title}</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 font-semibold uppercase">
                    {item.category}
                  </span>
                </div>
                <p className="text-xs font-semibold text-primary">{item.summary}</p>
                <p className="text-xs text-muted-foreground leading-relaxed pt-0.5">
                  {item.description}
                </p>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  </div>
);
