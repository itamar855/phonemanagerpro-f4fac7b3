// Duas telas do Agente (só do dono): troca entre elas sem sair do menu "Agente".
import { NavLink } from "react-router-dom";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/agente", label: "Comissão por pessoa", end: true },
  { to: "/agente/vigia", label: "Vigia", end: false },
  { to: "/agente/conversar", label: "Conversar", end: false },
];

export function AgentTabs() {
  return (
    <nav aria-label="Telas do Agente" className="flex gap-2 overflow-x-auto pb-1">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end}
          className={({ isActive }) => cn("flex h-11 shrink-0 items-center rounded-full border px-4 text-sm font-semibold",
            isActive ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background text-foreground hover:bg-muted")}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
