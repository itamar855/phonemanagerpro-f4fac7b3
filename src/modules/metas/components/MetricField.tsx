import type { ReactNode } from "react";
import { Cog, PencilLine } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  name: string;
  /** "R$" ou "qtd" */
  unit: "money" | "qty";
  /** true: o sistema apura sozinho; false: lançamento manual */
  auto: boolean;
  children: ReactNode; // o campo de entrada
  hint?: ReactNode;
  warn?: ReactNode;
}

/** Cartão de uma métrica com campo de entrada: nome, se é automática ou manual, o campo e a dica abaixo. */
export function MetricField({ name, unit, auto, children, hint, warn }: Props) {
  return (
    <label className={cn("flex flex-col gap-1.5 rounded-xl border bg-card/60 p-3 text-xs", warn ? "border-amber-500/60" : "border-border/60")}>
      <span className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium leading-snug text-foreground">{name}</span>
        <span className="flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
          {auto ? <Cog className="h-3 w-3" aria-hidden="true" /> : <PencilLine className="h-3 w-3" aria-hidden="true" />}
          {auto ? "automática" : "manual"} · {unit === "money" ? "R$" : "qtd"}
        </span>
      </span>
      {children}
      {hint && <span className="block text-muted-foreground">{hint}</span>}
      {warn && <span className="block font-semibold text-amber-700 dark:text-amber-400">{warn}</span>}
    </label>
  );
}
