import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { avatarTone, initials, pctTone, roleBadge } from "../lib/people";

const BAR = { emerald: "bg-emerald-500", amber: "bg-amber-500", red: "bg-red-500" } as const;
const TXT = { emerald: "text-emerald-700 dark:text-emerald-400", amber: "text-amber-700 dark:text-amber-400", red: "text-red-700 dark:text-red-400" } as const;

interface Props {
  name: string;
  /** vendedor, tecnico, gerente, marketing, dono... */
  role: string;
  /** texto livre abaixo do nome (ex.: "3 de 18 tarefas") */
  sub?: ReactNode;
  /** progresso geral da pessoa (0–100+), mostra a barra e o número */
  progress?: { pct: number; label: string };
  self?: boolean;
  /** ações à direita (botões, selos) */
  actions?: ReactNode;
  as?: "h2" | "h3";
}

/** Cabeçalho de pessoa: avatar com iniciais, nome, selo do cargo e progresso. Igual em todas as telas de Metas. */
export function PersonHeader({ name, role, sub, progress, self, actions, as: Tag = "h3" }: Props) {
  const badge = roleBadge(role);
  const tone = progress ? pctTone(progress.pct) : null;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold ring-2", avatarTone(name))} aria-hidden="true">{initials(name)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Tag className="min-w-0 truncate font-display text-base font-bold leading-tight">{name}</Tag>
            {self && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">você</span>}
            <span className={cn("rounded-full border px-2 py-0.5 text-xs font-medium", badge.cls)}>{badge.label}</span>
          </div>
          {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {progress && tone && (
        <div className="flex items-center gap-2">
          <div role="progressbar" aria-label={`${name}: ${progress.label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(progress.pct))} className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full transition-all motion-reduce:transition-none", BAR[tone])} style={{ width: `${Math.min(100, Math.max(0, progress.pct))}%` }} />
          </div>
          <span className={cn("text-xs font-semibold tabular-nums", TXT[tone])}>{progress.label}</span>
        </div>
      )}
    </div>
  );
}
