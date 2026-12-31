import React from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Smartphone,
  Headphones,
  Wrench,
  CheckCircle2,
  Settings,
  RotateCcw,
} from "lucide-react";
import { type PhoneRuleTier, type AccessoryRuleTier } from "@/utils/rankingGamification";

// Janela exclusiva do admin: ajustar metas e patentes.
interface RankingAdminConfigDialogProps {
  adminConfigOpen: boolean;
  setAdminConfigOpen: (open: boolean) => void;
  editPhoneTiers: PhoneRuleTier[];
  editAccessoryTiers: AccessoryRuleTier[];
  editTechAwardPct: number;
  setEditTechAwardPct: (value: number) => void;
  updatePhoneTierField: (tierName: "prata" | "ouro" | "diamante", field: keyof PhoneRuleTier, value: any) => void;
  updateAccessoryTierField: (tierName: "prata" | "ouro" | "diamante", field: keyof AccessoryRuleTier, value: any) => void;
  handleSaveAdminConfig: () => void;
  handleResetAdminConfig: () => void;
}

export const RankingAdminConfigDialog: React.FC<RankingAdminConfigDialogProps> = ({
  adminConfigOpen,
  setAdminConfigOpen,
  editPhoneTiers,
  editAccessoryTiers,
  editTechAwardPct,
  setEditTechAwardPct,
  updatePhoneTierField,
  updateAccessoryTierField,
  handleSaveAdminConfig,
  handleResetAdminConfig,
}) => (
  <Dialog open={adminConfigOpen} onOpenChange={setAdminConfigOpen}>
    <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="text-base font-display flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-foreground font-bold">
            <Settings className="h-5 w-5 text-amber-500" />
            Painel Admin: Ajustar Metas e Porcentagens das Patentes
          </span>
        </DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          Personalize as réguas de metas, porcentagens extras e bônus em dinheiro de cada patente. Todas as colaboradoras verão as metas atualizadas instantaneamente.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-6 py-2">
        {/* SEÇÃO 1: TRILHA CELULARES */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 border-b border-border/60 pb-1.5">
            <Smartphone className="h-4 w-4 text-primary" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Trilha de Celulares (Metas, Bônus e Comissão Extra)
            </h4>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Prata */}
            <div className="p-3 rounded-xl border border-slate-400/40 bg-slate-500/5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  🥈 Patente Prata
                </span>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Mínimo de Aparelhos</Label>
                <Input
                  type="number"
                  min="1"
                  value={editPhoneTiers.find((t) => t.tier === "prata")?.minQty || 6}
                  onChange={(e) => updatePhoneTierField("prata", "minQty", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Bônus Fixo em Dinheiro (R$)</Label>
                <Input
                  type="number"
                  min="0"
                  value={editPhoneTiers.find((t) => t.tier === "prata")?.bonusReais ?? 150}
                  onChange={(e) => updatePhoneTierField("prata", "bonusReais", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Comissão Extra (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  value={editPhoneTiers.find((t) => t.tier === "prata")?.extraCommissionPct ?? 0}
                  onChange={(e) => updatePhoneTierField("prata", "extraCommissionPct", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
            </div>

            {/* Ouro */}
            <div className="p-3 rounded-xl border border-yellow-500/40 bg-yellow-500/5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  🥇 Patente Ouro
                </span>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Mínimo de Aparelhos</Label>
                <Input
                  type="number"
                  min="1"
                  value={editPhoneTiers.find((t) => t.tier === "ouro")?.minQty || 13}
                  onChange={(e) => updatePhoneTierField("ouro", "minQty", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Bônus Fixo em Dinheiro (R$)</Label>
                <Input
                  type="number"
                  min="0"
                  value={editPhoneTiers.find((t) => t.tier === "ouro")?.bonusReais ?? 350}
                  onChange={(e) => updatePhoneTierField("ouro", "bonusReais", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Comissão Extra (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  value={editPhoneTiers.find((t) => t.tier === "ouro")?.extraCommissionPct ?? 0.5}
                  onChange={(e) => updatePhoneTierField("ouro", "extraCommissionPct", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
            </div>

            {/* Diamante */}
            <div className="p-3 rounded-xl border border-cyan-500/40 bg-cyan-500/5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  💎 Patente Diamante
                </span>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Mínimo de Aparelhos</Label>
                <Input
                  type="number"
                  min="1"
                  value={editPhoneTiers.find((t) => t.tier === "diamante")?.minQty || 21}
                  onChange={(e) => updatePhoneTierField("diamante", "minQty", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Bônus Fixo em Dinheiro (R$)</Label>
                <Input
                  type="number"
                  min="0"
                  value={editPhoneTiers.find((t) => t.tier === "diamante")?.bonusReais ?? 700}
                  onChange={(e) => updatePhoneTierField("diamante", "bonusReais", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Comissão Extra (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  value={editPhoneTiers.find((t) => t.tier === "diamante")?.extraCommissionPct ?? 1.0}
                  onChange={(e) => updatePhoneTierField("diamante", "extraCommissionPct", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
            </div>
          </div>
        </div>

        {/* SEÇÃO 2: TRILHA ACESSÓRIOS */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 border-b border-border/60 pb-1.5">
            <Headphones className="h-4 w-4 text-primary" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Trilha de Acessórios (Faturamento Mínimo e Bônus)
            </h4>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Prata Acessórios */}
            <div className="p-3 rounded-xl border border-slate-400/40 bg-slate-500/5 space-y-2.5">
              <span className="text-xs font-bold text-foreground">🥈 Prata (Acessórios)</span>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Faturamento Mínimo (R$)</Label>
                <Input
                  type="number"
                  step="100"
                  value={Math.floor(editAccessoryTiers.find((t) => t.tier === "prata")?.minAmount || 2500)}
                  onChange={(e) => updateAccessoryTierField("prata", "minAmount", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Bônus Fixo (R$)</Label>
                <Input
                  type="number"
                  min="0"
                  value={editAccessoryTiers.find((t) => t.tier === "prata")?.bonusReais ?? 100}
                  onChange={(e) => updateAccessoryTierField("prata", "bonusReais", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
            </div>

            {/* Ouro Acessórios */}
            <div className="p-3 rounded-xl border border-yellow-500/40 bg-yellow-500/5 space-y-2.5">
              <span className="text-xs font-bold text-foreground">🥇 Ouro (Acessórios)</span>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Faturamento Mínimo (R$)</Label>
                <Input
                  type="number"
                  step="100"
                  value={Math.floor(editAccessoryTiers.find((t) => t.tier === "ouro")?.minAmount || 5000)}
                  onChange={(e) => updateAccessoryTierField("ouro", "minAmount", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Bônus Fixo (R$)</Label>
                <Input
                  type="number"
                  min="0"
                  value={editAccessoryTiers.find((t) => t.tier === "ouro")?.bonusReais ?? 250}
                  onChange={(e) => updateAccessoryTierField("ouro", "bonusReais", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
            </div>

            {/* Diamante Acessórios */}
            <div className="p-3 rounded-xl border border-cyan-500/40 bg-cyan-500/5 space-y-2.5">
              <span className="text-xs font-bold text-foreground">💎 Diamante (Acessórios)</span>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Faturamento Mínimo (R$)</Label>
                <Input
                  type="number"
                  step="100"
                  value={Math.floor(editAccessoryTiers.find((t) => t.tier === "diamante")?.minAmount || 8000)}
                  onChange={(e) => updateAccessoryTierField("diamante", "minAmount", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Bônus Fixo (R$)</Label>
                <Input
                  type="number"
                  min="0"
                  value={editAccessoryTiers.find((t) => t.tier === "diamante")?.bonusReais ?? 500}
                  onChange={(e) => updateAccessoryTierField("diamante", "bonusReais", Number(e.target.value))}
                  className="h-8 text-xs bg-background"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 3. Premiação do Técnico Top 1 (Bancada) */}
        <div className="space-y-3 pt-2 border-t border-border/40">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-amber-500" />
            <h4 className="text-xs font-bold text-foreground">
              Premiação do Técnico Top 1 do Mês (Bancada & Reparos)
            </h4>
          </div>
          <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 space-y-2">
            <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              Porcentagem Extra de Comissão para o 1º Lugar
            </Label>
            <p className="text-[11px] text-muted-foreground leading-snug">
              O técnico que entregar o maior volume de OSs no mês ganha esta porcentagem adicional sobre todo o lucro de mão de obra gerado no período.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <Input
                type="number"
                step="0.5"
                min="0"
                max="20"
                value={editTechAwardPct}
                onChange={(e) => setEditTechAwardPct(Number(e.target.value))}
                className="h-8 w-28 text-xs font-bold bg-background"
              />
              <span className="text-xs font-bold text-amber-500">% extra de comissão sobre todos os reparos</span>
            </div>
          </div>
        </div>

        {/* Botões de Ação */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border/60">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleResetAdminConfig}
            className="text-xs gap-1.5 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar Padrões de Fábrica
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAdminConfigOpen(false)}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSaveAdminConfig}
              className="text-xs font-semibold gap-1.5 bg-primary text-primary-foreground shadow-sm"
            >
              <CheckCircle2 className="h-4 w-4" />
              Salvar Alterações
            </Button>
          </div>
        </div>
      </div>
    </DialogContent>
  </Dialog>
);
