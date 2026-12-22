/* eslint-disable @typescript-eslint/no-explicit-any */
// Ganhos de negociação e metas (economia na compra, venda acima do valor sem juros etc.) ainda não pagos no mês.
// Só soma o que o banco já calcula (eap_commission_report) e tira o que já foi liquidado.
import { useQuery } from "@tanstack/react-query";
import { HandCoins, DollarSign } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toBrasiliaDateString } from "@/utils/commissionSettlement";
import { formatCurrency } from "./relatorioPdf";

interface Props {
  storeIds: string[];
  canSettle: boolean;
  onPay: (userId: string, storeId: string) => void;
  refreshKey?: number;
}

interface Row { userId: string; name: string; storeId: string; total: number; count: number }

export function EapPendingCard({ storeIds, canSettle, onPay, refreshKey = 0 }: Props) {
  const today = toBrasiliaDateString(new Date());
  const from = today.slice(0, 8) + "01";
  const q = useQuery<Row[]>({
    queryKey: ["eap", "pendentes-pagamento", storeIds.join(","), from, today, refreshKey],
    enabled: storeIds.length > 0,
    retry: false,
    queryFn: async () => {
      const db = supabase as any;
      const rows: Row[] = [];
      for (const storeId of storeIds) {
        const { data, error } = await db.rpc("eap_commission_report", { p_store: storeId, p_from: from, p_to: today });
        const lines = error ? [] : ((data ?? []) as any[]).filter((r) => !r.simulated && r.source_id && Number(r.commission) > 0);
        const { data: acc } = await db.rpc("accessory_commission_pending", { p_store: storeId });
        const accLines = ((acc ?? []) as any[]).map((r) => ({ user_id: r.user_id, person_name: r.person_name, commission: r.commission, accessory: true }));
        if (!lines.length && !accLines.length) continue;
        const { data: paid } = lines.length ? await db.from("eap_commission_payments").select("event, source_id").eq("store_id", storeId).in("source_id", lines.map((r) => r.source_id)) : { data: [] };
        const paidKeys = new Set<string>((paid ?? []).map((p: any) => `${p.event}|${p.source_id}`));
        const by = new Map<string, Row>();
        for (const r of lines) {
          if (paidKeys.has(`${r.event}|${r.source_id}`)) continue;
          const cur = by.get(r.user_id) ?? { userId: r.user_id, name: r.person_name, storeId, total: 0, count: 0 };
          cur.total += Number(r.commission);
          cur.count += 1;
          by.set(r.user_id, cur);
        }
        for (const r of accLines) {
          const cur = by.get(r.user_id) ?? { userId: r.user_id, name: r.person_name, storeId, total: 0, count: 0 };
          cur.total += Number(r.commission);
          cur.count += 1;
          by.set(r.user_id, cur);
        }
        rows.push(...by.values());
      }
      return rows.sort((a, b) => b.total - a.total);
    },
  });

  const rows = q.data ?? [];
  if (!rows.length) return null;
  const total = rows.reduce((s, r) => s + r.total, 0);

  return (
    <Card className="border-emerald-500/30 bg-emerald-500/5" data-testid="eap-pending-card">
      <CardHeader className="pb-2">
        <CardTitle className="font-display text-sm flex items-center justify-between gap-2 flex-wrap">
          <span className="flex items-center gap-2"><HandCoins className="h-4 w-4 text-emerald-500" /> Ganhos de negociação e acessórios a pagar</span>
          <span className="font-mono text-emerald-500">{formatCurrency(total)}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        {rows.map((r) => (
          <div key={`${r.storeId}-${r.userId}`} className="flex min-h-[44px] items-center justify-between gap-2 rounded-md px-1">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{r.name}</p>
              <p className="text-[11px] text-muted-foreground">{r.count} {r.count === 1 ? "ganho" : "ganhos"} · economia na compra, venda acima do valor sem juros, acessórios e metas</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-emerald-500">{formatCurrency(r.total)}</span>
              {canSettle && (
                <Button size="sm" variant="outline" className="h-8 gap-1 border-emerald-500/40 text-xs text-emerald-600 dark:text-emerald-400" onClick={() => onPay(r.userId, r.storeId)}>
                  <DollarSign className="h-3 w-3" /> Liquidar
                </Button>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
