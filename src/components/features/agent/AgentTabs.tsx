// Cabeçalho comum das telas do Agente (só do dono): título, sino dos avisos no celular e as 3 abas.
// Mobile (iPhone 390px): abas em 3 colunas iguais, ícone em cima do nome (nada cortado nem escondido por rolagem) e o sino no canto do título.
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { MessageCircle, ShieldCheck, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { AgentPushToggle } from "./AgentPushToggle";

const TABS = [
  { to: "/agente", label: "Comissão", end: true, Icon: Wallet },
  { to: "/agente/vigia", label: "Vigia", end: false, Icon: ShieldCheck },
  { to: "/agente/conversar", label: "Conversar", end: false, Icon: MessageCircle },
];

export function AgentTabs() {
  return (
    <nav aria-label="Telas do Agente" className="grid grid-cols-3 gap-1 rounded-xl border bg-muted/40 p-1">
      {TABS.map(({ to, label, end, Icon }) => (
        <NavLink key={to} to={to} end={end}
          className={({ isActive }) => cn("flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-xs font-semibold transition-colors sm:min-h-11 sm:flex-row sm:gap-1.5 sm:px-2 sm:text-sm",
            isActive ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-background hover:text-foreground")}>
          <Icon className="h-4 w-4 shrink-0" aria-hidden />
          <span className="max-w-full truncate">{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/** Título da tela (com o sino à direita), explicação curta e as abas. */
export function AgentHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">Agente</p>
          <h1 className="text-xl font-bold leading-tight sm:text-2xl">{title}</h1>
        </div>
        <AgentPushToggle />
      </div>
      {children && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{children}</p>}
      <AgentTabs />
    </header>
  );
}
