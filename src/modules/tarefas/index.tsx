// Submódulo Tarefas: o dia a dia de cada pessoa (tarefas, agenda, anotações) e a conferência da equipe.
// Separado de Performance (/metas), que ficou só com números, ranking e metas.
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes } from "react-router-dom";
import { CalendarDays, ClipboardCheck, ListChecks, Lock, NotebookPen, Settings2, Users, type LucideIcon } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { MetasContext } from "../metas/hooks";

const HojePage = lazy(() => import("./pages/HojePage"));
const AgendaPage = lazy(() => import("./pages/AgendaPage"));
const AnotacoesPage = lazy(() => import("./pages/AnotacoesPage"));
const EquipePage = lazy(() => import("../metas/pages/RotinaPage"));
const CadastroPage = lazy(() => import("../metas/pages/TarefasPage"));

// Mesmos gestores do EAP: admin e dono conferem a equipe e cadastram as tarefas.
const MANAGERS = ["admin", "dono"];

export default function TarefasModule() {
  const { user, userRole, activeStoreId, userStoreIds } = useAuth();
  const isManager = userRole !== null && MANAGERS.includes(userRole);
  const [fallbackStore, setFallbackStore] = useState<string | null>(null);
  // "Todas as lojas" (só admin) não serve: as tarefas são por loja.
  const storeId = activeStoreId && activeStoreId !== "all" ? activeStoreId : fallbackStore;

  useEffect(() => {
    if (activeStoreId && activeStoreId !== "all") return;
    if (userStoreIds?.length) { setFallbackStore(userStoreIds[0]); return; }
    supabase.from("stores").select("id").limit(1).then(({ data }) => setFallbackStore(data?.[0]?.id ?? null));
  }, [activeStoreId, userStoreIds]);

  if (userRole === null || !user) return null;
  if (!storeId) return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted-foreground">
      <Lock className="h-8 w-8" aria-hidden="true" />Escolha uma loja no seletor do topo.
    </div>
  );

  const tabs: { to: string; label: string; icon: LucideIcon; manager?: boolean }[] = [
    { to: "/tarefas/hoje", label: "Hoje", icon: ListChecks },
    { to: "/tarefas/agenda", label: "Agenda", icon: CalendarDays },
    { to: "/tarefas/anotacoes", label: "Anotações", icon: NotebookPen },
    { to: "/tarefas/equipe", label: "Equipe", icon: Users, manager: true },
    { to: "/tarefas/cadastro", label: "Cadastro", icon: Settings2, manager: true },
  ];

  return (
    <MetasContext.Provider value={{ storeId, userId: user.id, isManager }}>
      <div className="space-y-3">
        <header className="flex flex-col gap-1 border-b border-border/50 pb-2 sm:flex-row sm:items-center sm:gap-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="hidden h-5 w-5 text-primary sm:block" aria-hidden="true" />
            <h1 className="whitespace-nowrap font-display text-lg font-bold">Tarefas</h1>
          </div>
          <nav aria-label="Seções de tarefas" className="-mx-1 flex min-w-0 gap-1 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.filter((t) => !t.manager || isManager).map((t) => (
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
            <Route path="hoje" element={<HojePage />} />
            <Route path="agenda" element={<AgendaPage />} />
            <Route path="anotacoes" element={<AnotacoesPage />} />
            {isManager && <Route path="equipe" element={<EquipePage />} />}
            {isManager && <Route path="cadastro" element={<CadastroPage />} />}
            <Route path="*" element={<Navigate to="hoje" replace />} />
          </Routes>
        </Suspense>
      </div>
    </MetasContext.Provider>
  );
}
