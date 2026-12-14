// Painel só do vendedor: quanto ele vai ganhar de comissão com a economia na compra do aparelho, ao vivo.
// Só existe com o módulo de comissões ligado (a regra vem do banco só nesse caso). Dá para esconder se o cliente estiver olhando a tela.
import { useState } from "react";
import { Eye, EyeOff, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { commissionOn, commissionRange, purchaseSavingBase, type MyRule } from "@/lib/savingCommission";
import { formatBRL } from "../lib/calc";

export function CommissionPanel({ rule, offerMin, offerMax, agreed, blocked, className }: {
  rule: MyRule | null | undefined; offerMin: number; offerMax: number; agreed?: number | null; blocked?: boolean; className?: string;
}) {
  const [hidden, setHidden] = useState(false);
  if (!rule || blocked || !(offerMax > 0)) return null;

  const range = commissionRange(rule, offerMin, offerMax);
  const now = agreed != null && agreed > 0 ? commissionOn(rule, rule.mode === "percent" ? purchaseSavingBase(offerMax, agreed) : offerMax) : null;
  const mask = (s: string) => (hidden ? "R$ •••" : s);

  return (
    <section aria-label="Sua comissão estimada" aria-live="polite"
      className={cn("rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><Wallet className="h-4 w-4" aria-hidden="true" /> Sua comissão (estimada)</p>
        <button type="button" onClick={() => setHidden((h) => !h)} aria-label={hidden ? "Mostrar minha comissão" : "Esconder minha comissão"} aria-pressed={hidden}
          className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted/60">
          {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      <p key={hidden ? "h" : String(now ?? range.max)} className="font-display text-2xl font-extrabold tabular-nums text-emerald-700 animate-in fade-in-0 zoom-in-95 duration-300 dark:text-emerald-300">
        {now !== null ? mask(formatBRL(now)) : rule.mode === "fixed" ? mask(formatBRL(range.max)) : <>até {mask(formatBRL(range.max))}</>}
      </p>
      <p className="text-xs text-muted-foreground">
        {now !== null
          ? `Fechando por ${formatBRL(agreed)}.`
          : rule.mode === "fixed" ? "Valor fixo por aparelho comprado."
          : `Fechando no piso (${formatBRL(offerMin)}). No teto (${formatBRL(offerMax)}) não há economia. Quanto menos você pagar, mais ganha.`}
      </p>
    </section>
  );
}
