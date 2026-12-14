// Tudo que se configura no EAP num lugar só: metas, planejamento, comissões e taxas da maquineta.
import { lazy, Suspense } from "react";
import { Navigate, NavLink, Route, Routes } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useMetas } from "../hooks";
import { TaxasCard } from "../components/TaxasCard";

const MetasPage = lazy(() => import("./MetasPage"));
const TarefasPage = lazy(() => import("./TarefasPage"));
const ComissoesPage = lazy(() => import("./ComissoesPage"));

export const CONFIG_SECTIONS = [
  { to: "metas", label: "Metas e equipe", hint: "Tipos de meta, valores por pessoa e liberar para a equipe" },
  { to: "planejamento", label: "Planejamento", hint: "Função de cada pessoa e tarefas por dia e horário" },
  { to: "comissoes", label: "Comissões", hint: "Regras por pessoa, liga/desliga e relatório" },
  { to: "taxas", label: "Taxas da maquineta", hint: "Juros por parcela, base do desconto à vista" },
] as const;

function Taxas() {
  const { storeId } = useMetas();
  return <TaxasCard storeId={storeId} />;
}

export default function ConfigPage() {
  return (
    <div className="space-y-3">
      <nav aria-label="Configurações do EAP" className="flex gap-1 overflow-x-auto rounded-xl bg-muted/40 p-1">
        {CONFIG_SECTIONS.map((s) => (
          <NavLink key={s.to} to={`/metas/config/${s.to}`} title={s.hint}
            className={({ isActive }) => cn("flex min-h-[44px] items-center whitespace-nowrap rounded-lg px-3 text-sm font-medium", isActive ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {s.label}
          </NavLink>
        ))}
      </nav>
      <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Carregando…</p>}>
        <Routes>
          <Route path="metas" element={<MetasPage />} />
          <Route path="planejamento" element={<TarefasPage />} />
          <Route path="comissoes" element={<ComissoesPage />} />
          <Route path="taxas" element={<Taxas />} />
          <Route path="*" element={<Navigate to="metas" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}
