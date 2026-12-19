import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { AccessoryCommissionCard } from "@/components/features/relatorios/AccessoryCommissionCard";
import { listRanking } from "../api/ranking";
import { Podium } from "../components/Podium";
import { monthLabel, useMetas } from "../hooks";
import { addMonths, monthEnd, monthStart, ymd } from "../lib/period";
import { buildRankGroups } from "../lib/ranking";

export default function RankingPage() {
  const { storeId, userId } = useMetas();
  const today = ymd(new Date());
  const [month, setMonth] = useState(monthStart(today));
  const to = month === monthStart(today) ? today : monthEnd(month);

  const q = useQuery({ queryKey: ["metas", "ranking", storeId, month], queryFn: () => listRanking(storeId, month, to) });

  return (
    <div className="space-y-4 p-1">
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="Mês anterior" onClick={() => setMonth(addMonths(month, -1))} className="flex h-11 w-11 items-center justify-center rounded-lg border"><ChevronLeft className="h-5 w-5" /></button>
        <div className="text-center">
          <p className="font-display text-sm font-bold first-letter:uppercase">{monthLabel(month)}</p>
          <p className="text-xs text-muted-foreground">Ranking pelo % da meta e das tarefas do EAP · só valores conferidos</p>
        </div>
        <button type="button" aria-label="Próximo mês" disabled={month >= monthStart(today)} onClick={() => setMonth(addMonths(month, 1))} className="flex h-11 w-11 items-center justify-center rounded-lg border disabled:opacity-40"><ChevronRight className="h-5 w-5" /></button>
      </div>

      {q.isLoading && <div className="space-y-3" aria-busy="true">{[0, 1].map((i) => <div key={i} className="h-48 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}</div>}
      {q.error && <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar o ranking. {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>}
      {q.data && buildRankGroups(q.data).length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Ainda não há metas ou tarefas conferidas neste mês.</p>}
      {q.data && buildRankGroups(q.data).map((g) => (
        <Card key={g.key} className="space-y-2 p-3">
          <h2 className="font-display text-sm font-bold">{g.title}<span className="ml-2 text-xs font-normal text-muted-foreground">{g.people.length} pessoa(s)</span></h2>
          <Podium people={g.people} meId={userId} />
        </Card>
      ))}
      <AccessoryCommissionCard storeId={storeId} userId={userId} />
      <p className="text-xs text-muted-foreground">O dono/admin não entra no ranking. Este ranking mede cumprimento de meta; o Ranking de patentes e bônus continua separado, no menu Ranking.</p>
    </div>
  );
}
