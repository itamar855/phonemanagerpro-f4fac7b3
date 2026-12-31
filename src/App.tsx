import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import ErrorBoundary from "@/components/ErrorBoundary";
import AppLayout from "@/components/AppLayout";
import Login from "./pages/Login";
import NotFound from "./pages/NotFound";

// Inicializar debug logger (registra listeners globais de erro)
import "@/utils/debugLogger";

// Páginas baixadas só quando alguém as abre (antes tudo vinha junto na primeira abertura do app)
const Index = lazy(() => import("./pages/Index"));
const Estoque = lazy(() => import("./pages/Estoque"));
const Transacoes = lazy(() => import("./pages/Transacoes"));
const Vendas = lazy(() => import("./pages/Vendas"));
const Lojas = lazy(() => import("./pages/Lojas"));
const OrdensServico = lazy(() => import("./pages/OrdensServico"));
const Equipe = lazy(() => import("./pages/Equipe"));
const Adiantamentos = lazy(() => import("./pages/Adiantamentos"));
const Pagamentos = lazy(() => import("./pages/Pagamentos"));
const AgenteComissoes = lazy(() => import("./pages/AgenteComissoes"));
const AgenteVigia = lazy(() => import("./pages/AgenteVigia"));
const AgenteConversar = lazy(() => import("./pages/AgenteConversar"));
const Clientes = lazy(() => import("./pages/Clientes"));
const Relatorios = lazy(() => import("./pages/Relatorios"));
const Instalar = lazy(() => import("./pages/Instalar"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Auditoria = lazy(() => import("./pages/Auditoria"));
const AIAssistant = lazy(() => import("./pages/AIAssistant"));
const Caixa = lazy(() => import("./pages/Caixa"));
const Contas = lazy(() => import("./pages/Contas"));
const OSPublica = lazy(() => import("./pages/OSPublica"));
const Configuracoes = lazy(() => import("./pages/Configuracoes"));
const FinancasPF = lazy(() => import("./pages/FinancasPF"));
const Avaliacao = lazy(() => import("./pages/Avaliacao"));
const TesteMeta = lazy(() => import("./pages/TesteMeta"));
const NotasFiscais = lazy(() => import("./pages/NotasFiscais"));
const ConfiguracoesFiscais = lazy(() => import("./pages/ConfiguracoesFiscais"));

// Módulo CRM independente: só é baixado quando alguém abre /crm
const CrmModule = lazy(() => import("./modules/crm"));
// Simulador de troca (trade-in): módulo separado, só baixa quem abre /troca
const TrocaModule = lazy(() => import("./modules/troca"));
const MetasModule = lazy(() => import("./modules/metas"));
const TarefasModule = lazy(() => import("./modules/tarefas"));
const BalcaoModule = lazy(() => import("./modules/balcao"));
const PedidosModule = lazy(() => import("./modules/pedidos"));
// link público da avaliação de troca (cliente sem login)
const AvaliacaoTrocaPublica = lazy(() => import("./modules/troca/public/AvaliacaoPublicaPage"));
const MinhaComissao = lazy(() => import("./pages/MinhaComissao"));
const Privacidade = lazy(() => import("./pages/Privacidade"));
const Termos = lazy(() => import("./pages/Termos"));
const IntegracaoInstagram = lazy(() => import("./pages/IntegracaoInstagram"));

const queryClient = new QueryClient();

const ModuleFallback = () => (
  <div className="flex h-full items-center justify-center" role="status" aria-label="Carregando">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
  </div>
);

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { session, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }
  if (!session) return <Navigate to="/login" replace />;
  return <AppLayout><Suspense fallback={<ModuleFallback />}>{children}</Suspense></AppLayout>;
};

const PublicRoute = ({ children }: { children: React.ReactNode }) => {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (session) return <Navigate to="/" replace />;
  return <>{children}</>;
};

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <AuthProvider>
              <Routes>
                <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
                <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
                <Route path="/estoque" element={<ProtectedRoute><Estoque /></ProtectedRoute>} />
                <Route path="/transacoes" element={<ProtectedRoute><Transacoes /></ProtectedRoute>} />
                <Route path="/contas" element={<ProtectedRoute><Contas /></ProtectedRoute>} />
                <Route path="/vendas" element={<ProtectedRoute><Vendas /></ProtectedRoute>} />
                <Route path="/lojas" element={<ProtectedRoute><Lojas /></ProtectedRoute>} />
                <Route path="/ordens-servico" element={<ProtectedRoute><OrdensServico /></ProtectedRoute>} />
                <Route path="/equipe" element={<ProtectedRoute><Equipe /></ProtectedRoute>} />
                <Route path="/adiantamentos" element={<ProtectedRoute><Adiantamentos /></ProtectedRoute>} />
                <Route path="/pagamentos" element={<ProtectedRoute><Pagamentos /></ProtectedRoute>} />
                <Route path="/agente" element={<ProtectedRoute><AgenteComissoes /></ProtectedRoute>} />
                <Route path="/agente/vigia" element={<ProtectedRoute><AgenteVigia /></ProtectedRoute>} />
                <Route path="/agente/conversar" element={<ProtectedRoute><AgenteConversar /></ProtectedRoute>} />
                <Route path="/clientes" element={<ProtectedRoute><Clientes /></ProtectedRoute>} />
                <Route path="/relatorios" element={<ProtectedRoute><Relatorios /></ProtectedRoute>} />
                <Route path="/minha-comissao" element={<ProtectedRoute><Suspense fallback={<ModuleFallback />}><MinhaComissao /></Suspense></ProtectedRoute>} />
                <Route path="/ranking" element={<Navigate to="/metas/ranking" replace />} />
                <Route path="/caixa" element={<ProtectedRoute><Caixa /></ProtectedRoute>} />
                <Route path="/configuracoes" element={<ProtectedRoute><Configuracoes /></ProtectedRoute>} />
                <Route path="/configuracoes-fiscais" element={<ProtectedRoute><ConfiguracoesFiscais /></ProtectedRoute>} />
                <Route path="/notas-fiscais" element={<ProtectedRoute><NotasFiscais /></ProtectedRoute>} />
                <Route path="/financas-pf" element={<ProtectedRoute><FinancasPF /></ProtectedRoute>} />
                <Route path="/leads" element={<Navigate to="/crm" replace />} />
                <Route path="/crm/*" element={<ProtectedRoute><Suspense fallback={<ModuleFallback />}><CrmModule /></Suspense></ProtectedRoute>} />
                <Route path="/troca/*" element={<ProtectedRoute><Suspense fallback={<ModuleFallback />}><TrocaModule /></Suspense></ProtectedRoute>} />
                <Route path="/balcao/*" element={<ProtectedRoute><Suspense fallback={<ModuleFallback />}><BalcaoModule /></Suspense></ProtectedRoute>} />
                <Route path="/pedidos" element={<ProtectedRoute><Suspense fallback={<ModuleFallback />}><PedidosModule /></Suspense></ProtectedRoute>} />
                <Route path="/tarefas/*" element={<ProtectedRoute><Suspense fallback={<ModuleFallback />}><TarefasModule /></Suspense></ProtectedRoute>} />
                <Route path="/metas/*" element={<ProtectedRoute><Suspense fallback={<ModuleFallback />}><MetasModule /></Suspense></ProtectedRoute>} />
                <Route path="/assistente-ia" element={<ProtectedRoute><AIAssistant /></ProtectedRoute>} />
                <Route path="/teste-meta" element={<ProtectedRoute><TesteMeta /></ProtectedRoute>} />
                <Route path="/instalar" element={<Suspense fallback={<ModuleFallback />}><Instalar /></Suspense>} />
                <Route path="/reset-password" element={<Suspense fallback={<ModuleFallback />}><ResetPassword /></Suspense>} />
                {/* Rota pública para o cliente acompanhar a OS */}
                <Route path="/os/:id" element={<Suspense fallback={<ModuleFallback />}><OSPublica /></Suspense>} />
                <Route path="/avaliacao" element={<Suspense fallback={<ModuleFallback />}><Avaliacao /></Suspense>} />
                <Route path="/avaliacao/:token" element={<Suspense fallback={<ModuleFallback />}><AvaliacaoTrocaPublica /></Suspense>} />
                <Route path="/privacidade" element={<Suspense fallback={<ModuleFallback />}><Privacidade /></Suspense>} />
                <Route path="/termos" element={<Suspense fallback={<ModuleFallback />}><Termos /></Suspense>} />
                <Route path="/integracao/instagram" element={<Suspense fallback={<ModuleFallback />}><IntegracaoInstagram /></Suspense>} />
                <Route path="/auditoria" element={<ProtectedRoute><Auditoria /></ProtectedRoute>} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </AuthProvider>
          </BrowserRouter>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;

