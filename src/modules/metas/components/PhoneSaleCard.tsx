import { CalendarDays, User, UserCheck } from "lucide-react";
import { cn } from "@/lib/utils";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }) : "");

export interface PhoneSaleCardProps {
  label: string;
  date: string;
  customer?: string | null;
  seller?: string | null;
  price: number;
  /** lucro da loja no aparelho (preço − custo); null = custo não disponível */
  profit: number | null;
  percent: number;
  commission: number;
}

function Stat({ title, value, tone }: { title: string; value: string; tone?: "good" | "bad" | "muted" | "main" }) {
  return (
    <div className={cn("flex min-w-0 items-baseline justify-between gap-2 rounded-lg px-2.5 py-1.5 sm:block", tone === "main" ? "bg-primary/15" : "bg-muted/40")}>
      <p className="text-[11px] leading-tight text-muted-foreground">{title}</p>
      <p className={cn("whitespace-nowrap text-sm font-bold tabular-nums", tone === "good" && "text-emerald-600 dark:text-emerald-400", tone === "bad" && "text-red-600 dark:text-red-400", tone === "main" && "text-primary", tone === "muted" && "text-muted-foreground")}>{value}</p>
    </div>
  );
}

/** Uma venda de aparelho: o que vendeu, quanto a loja lucrou, quanto virou comissão, para quem foi e quem vendeu. */
export function PhoneSaleCard({ label, date, customer, seller, price, profit, percent, commission }: PhoneSaleCardProps) {
  return (
    <li className="space-y-2 rounded-xl border border-border/60 bg-card/50 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-sm font-semibold leading-tight">{label}</p>
        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />{day(date)}</span>
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        <span className="flex items-center gap-1"><User className="h-3.5 w-3.5" aria-hidden="true" />Para: <b className="font-medium text-foreground">{customer?.trim() || "cliente não informado"}</b></span>
        {seller && <span className="flex items-center gap-1"><UserCheck className="h-3.5 w-3.5" aria-hidden="true" />Vendedor(a): <b className="font-medium text-foreground">{seller}</b></span>}
      </p>
      <div className={cn("grid grid-cols-1 gap-1.5 sm:gap-2", profit != null ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        <Stat title="Valor da venda" value={money(price)} />
        {profit != null && <Stat title="Lucro da loja" value={money(profit)} tone={profit > 0 ? "good" : profit < 0 ? "bad" : "muted"} />}
        <Stat title={`Comissão · ${percent}%`} value={money(commission)} tone={commission > 0 ? "main" : "muted"} />
      </div>
    </li>
  );
}
