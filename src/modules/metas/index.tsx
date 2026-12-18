// Módulo Metas e Performance. Carregado sob demanda a partir de App.tsx (rota /metas).
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes } from "react-router-dom";
import { ClipboardCheck, LayoutDashboard, ListChecks, Lock, Settings, Target, Trophy, Wrench, CalendarCheck, type LucideIcon } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { getTeamVisible } from "./api/metas";
import { MetasContext } from "./hooks";

const PainelPage = lazy(() => import("./pages/PainelPage"));
const FechamentoPage = lazy(() => import("./pages/FechamentoPage"));
const RotinaPage = lazy(() => import("./pages/RotinaPage"));
const MeuEapPage = lazy(() => import("./pages/MeuEapPage"));
const PecasPage = lazy(() => import("./pages/PecasPage"));
const RankingPage = lazy(() => import("./pages/RankingPage"));
const ConfigPage = lazy(() => import("./pages/ConfigPage"));

// Em teste: só admin/dono gerenciam. Os demais (inclusive gerente) só entram quando "Liberar para a equipe" estiver ligado.
const MANAGERS = ["admin", "dono"];

function Msg({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted-foreground">
      <Lock className="h-8 w-8" aria-hidden="true" />
      {children}
    </div>
  );
}

export default function MetasModule() {
  const { user, userRole, activeStoreId, userStoreIds } = useAuth();
  const isManager = userRole !== null && MANAGERS.includes(userRole);
  const [fallbackStore, setFallbackStore] = useState<string | null>(null);
  const [visible, setVisible] = useState<boolean | null>(null);

  // "Todas as lojas" (só admin) não serve: metas são por loja.
  const storeId = activeStoreId && activeStoreId !== "all" ? activeStoreId : fallbackStore;

  useEffect(() => {
    if (activeStoreId && activeStoreId !== "all") return;
    if (userStoreIds?.length) { setFallbackStore(userStoreIds[0]); return; }
    supabase.from("stores").select("id").limit(1).then(({ data }) => setFallbackStore(data?.[0]?.id ?? null));
  }, [activeStoreId, userStoreIds]);

  useEffect(() => {
    if (!storeId || isManager) return;
    getTeamVisible(storeId).then(setVisible).catch(() => setVisible(false));
  }, [storeId, isManager]);

  if (userRole === null || !user) return null;
  if (!storeId) return <Msg>Escolha uma loja no seletor do topo.</Msg>;
  if (!isManager && visible === false) return <Msg>As metas ainda não foram liberadas para a equipe.</Msg>;
  if (!isManager && visible === null) return null;

  const tabs: { to: string; label: string; icon: LucideIcon; manager: boolean; teamOnly?: boolean }[] = [
    { to: "/metas/painel", label: "Painel", icon: LayoutDashboard, manager: false },
    { to: "/metas/ranking", label: "Ranking", icon: Trophy, manager: false },
    { to: "/metas/meu-eap", label: "Meu EAP", icon: ListChecks, manager: false, teamOnly: true },
    { to: "/metas/rotina", label: "EAP do dia", icon: CalendarCheck, manager: true },
    { to: "/metas/fechamento", label: "Fechamento das metas", icon: ClipboardCheck, manager: true },
    { to: "/metas/pecas", label: "Peças", icon: Wrench, manager: true },
    { to: "/metas/config", label: "Configurar", icon: Settings, manager: true },
  ].filter((t) => (!t.manager || isManager) && (!("teamOnly" in t) || !isManager));

  return (
    <MetasContext.Provider value={{ storeId, userId: user.id, isManager }}>
      <div className="space-y-3">
        <header className="flex flex-col gap-1 border-b border-border/50 pb-2 sm:flex-row sm:items-center sm:gap-3">
          <div className="flex items-center gap-2">
            <Target className="hidden h-5 w-5 text-primary sm:block" aria-hidden="true" />
            <h1 className="whitespace-nowrap font-display text-lg font-bold">Performance (EAP)</h1>
          </div>
          <nav aria-label="Seções de metas" className="-mx-1 flex min-w-0 gap-1 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map((t) => (
              <NavLink key={t.to} to={t.to}
                className={({ isActive }) => cn("flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors motion-reduce:transition-none", isActive ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border/60 bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground")}>
                <t.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t.label}
              </NavLink>
            ))}
          </nav>
        </header>
        <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Carregando…</p>}>
          <Routes>
            <Route path="painel" element={<PainelPage />} />
            <Route path="ranking" element={<RankingPage />} />
            {isManager && <Route path="fechamento" element={<FechamentoPage />} />}
            {isManager && <Route path="cadastro" element={<Navigate to="/metas/config/metas" replace />} />}
            {isManager && <Route path="rotina" element={<RotinaPage />} />}
            {isManager && <Route path="tarefas" element={<Navigate to="/metas/config/planejamento" replace />} />}
            {isManager && <Route path="pecas" element={<PecasPage />} />}
            {isManager && <Route path="comissoes" element={<Navigate to="/metas/config/comissoes" replace />} />}
            {isManager && <Route path="config/*" element={<ConfigPage />} />}
            {!isManager && <Route path="meu-eap" element={<MeuEapPage />} />}
            <Route path="*" element={<Navigate to="painel" replace />} />
          </Routes>
        </Suspense>
      </div>
    </MetasContext.Provider>
  );
}
