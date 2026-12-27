import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { AccessoryCommissionCard } from "@/components/features/relatorios/AccessoryCommissionCard";
import { listRanking, listTeamCounts, RankingNotReady } from "../api/ranking";
import { listTechTiers } from "../api/techTiers";
import { TechTierEditor } from "../components/TechTierEditor";
import { TechTierHero } from "../components/TechTierHero";
import { TECH_METRICS } from "../lib/techTiers";
import { Podium } from "../components/Podium";
import { RankBoard } from "../components/RankBoard";
import { TierHero } from "../components/TierHero";
import { monthLabel, useMetas } from "../hooks";
import { BOARDS, buildBoard } from "../lib/boards";
import { addMonths, monthEnd, monthStart, ymd } from "../lib/period";
import { buildRankGroups } from "../lib/ranking";

// Abas: Vendas (sua faixa, celulares e acessórios) e Serviços (quem fechou, para comissionar; quem concluiu).
export default function RankingPage() {
  const { storeId, userId, isManager } = useMetas();
  const { userRole } = useAuth();
  const today = ymd(new Date());
  const [month, setMonth] = useState(monthStart(today));
  const [tab, setTab] = useState<"vendas" | "servicos">("vendas");
  const to = month === monthStart(today) ? today : monthEnd(month);
  const isTech = userRole === "tecnico";
  const isOwner = userRole === "admin" || userRole === "dono";
  const qc = useQueryClient();
  const techTiers = useQuery({ queryKey: ["metas", "tech-tiers", storeId], queryFn: () => listTechTiers(storeId), retry: false });
  const tiers = techTiers.data ?? [];

  const counts = useQuery({ queryKey: ["metas", "ranking-counts", storeId, month, isManager], queryFn: () => listTeamCounts(storeId, month, to, isManager), retry: false });
  const goals = useQuery({ queryKey: ["metas", "ranking", storeId, month], queryFn: () => listRanking(storeId, month, to) });

  const notReady = counts.error instanceof RankingNotReady;
  const rows = counts.data ?? [];
  const myPhones = rows.filter((r) => r.user_id === userId && r.source === "phones").reduce((s, r) => s + r.qty, 0);
  const sells = !isTech && (userRole !== "admin" && userRole !== "dono" ? true : myPhones > 0);
  // técnico vê primeiro os serviços; vendedor, celulares e acessórios
  const allBoards = isTech ? [...BOARDS].sort((a, b) => Number(b.who === "tecnico") - Number(a.who === "tecnico") || Number(b.source.startsWith("os")) - Number(a.source.startsWith("os"))) : BOARDS;
  const boards = allBoards.filter((b) => b.tab === tab);
  // as faixas de celular agora aparecem na "Sua faixa" e no ranking de celulares: não repete um card por faixa
  const otherGroups = goals.data ? buildRankGroups(goals.data).filter((g) => !/faixa/i.test(g.title)) : [];

  return (
    <div className="space-y-4 p-1">
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="Mês anterior" onClick={() => setMonth(addMonths(month, -1))} className="flex h-11 w-11 items-center justify-center rounded-lg border"><ChevronLeft className="h-5 w-5" /></button>
        <div className="text-center">
          <p className="font-display text-sm font-bold first-letter:uppercase">{monthLabel(month)}</p>
          <p className="text-xs text-muted-foreground">Quem mais vende, fecha e conclui serviço no mês</p>
        </div>
        <button type="button" aria-label="Próximo mês" disabled={month >= monthStart(today)} onClick={() => setMonth(addMonths(month, 1))} className="flex h-11 w-11 items-center justify-center rounded-lg border disabled:opacity-40"><ChevronRight className="h-5 w-5" /></button>
      </div>

      <div role="tablist" aria-label="Tipo de ranking" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
        {([["vendas", "Vendas"], ["servicos", "Serviços"]] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`min-h-[44px] rounded-lg text-sm font-semibold ${tab === k ? "bg-background shadow" : "text-muted-foreground"}`}>{label}</button>
        ))}
      </div>

      {counts.isLoading && <div className="space-y-3" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}</div>}
      {notReady && <p role="status" className="rounded-lg bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300">O ranking por categoria ainda não foi liberado. Assim que for, ele aparece aqui.</p>}
      {counts.error && !notReady && <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar o ranking. {(counts.error as Error).message}</p><button type="button" onClick={() => counts.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>}

      {counts.data && (
        <>
          {tab === "vendas" && sells && <TierHero count={myPhones} />}
          {tab === "servicos" && (
            <div className="grid gap-3 lg:grid-cols-2">
              {TECH_METRICS.map((m) => <TechTierHero key={m.key} tiers={tiers} metric={m.key} count={rows.filter((r) => r.user_id === userId && r.source === m.key).reduce((a, r) => a + r.qty, 0)} />)}
            </div>
          )}
          {tab === "servicos" && isOwner && !techTiers.isLoading && (techTiers.error
            ? <p role="status" className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">As faixas dos técnicos ainda não foram liberadas no banco. Rode a migration das faixas para configurar.</p>
            : <TechTierEditor storeId={storeId} userId={userId} tiers={tiers} onSaved={() => qc.invalidateQueries({ queryKey: ["metas", "tech-tiers", storeId] })} />)}
          <div className="grid gap-3 lg:grid-cols-2">
            {boards.map((def) => (
              <RankBoard key={def.key} def={def} entries={buildBoard(rows, def.source)} meId={userId} showTier={def.key === "phones"} />
            ))}
          </div>
        </>
      )}

      {otherGroups.length > 0 && (
        <details className="rounded-xl border border-border/60 p-3">
          <summary className="min-h-[44px] cursor-pointer py-2 font-display text-sm font-bold">Ranking das metas cadastradas</summary>
          <div className="space-y-3 pt-2">
            {otherGroups.map((g) => (
              <Card key={g.key} className="space-y-2 p-3">
                <h2 className="font-display text-sm font-bold">{g.title}<span className="ml-2 text-xs font-normal text-muted-foreground">{g.people.length} pessoa(s)</span></h2>
                <Podium people={g.people} meId={userId} />
              </Card>
            ))}
          </div>
        </details>
      )}
      <AccessoryCommissionCard storeId={storeId} userId={userId} />
      <p className="text-xs text-muted-foreground">O dono/admin não entra no ranking, a não ser que esteja marcado como vendedor. O Ranking de patentes e bônus continua separado, no menu Ranking.</p>
    </div>
  );
}
