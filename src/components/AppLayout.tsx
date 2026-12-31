import { ReactNode, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { supabase } from "@/integrations/supabase/client";
import { useIsAgentOwner } from "@/hooks/features/agent/useIsAgentOwner";
import { Bot,
  LayoutDashboard, Package, ArrowUpDown, ShoppingBag, Store, Landmark, PiggyBank,
  LogOut, Smartphone, Wrench, Users, Sun, Moon, UserCircle, FileText, Download, Brain, Settings, Activity, ChevronDown, Wallet, Banknote, MessageSquare, ShieldCheck,
  MoreHorizontal, X, KeyRound, ReceiptText,
  Target, Zap,
  Eye, ClipboardList, Coins, HandCoins, ClipboardCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import ChangePasswordModal from "./ChangePasswordModal";

import { GROUP_LABEL, groupNav } from "@/lib/navGroups";
import { balcaoIsMain, isNavActive as navActive, PDV_PATH } from "@/lib/navBalcao";

const navItems = [
  { label: "Dashboard", icon: LayoutDashboard, path: "/", permission: "dashboard" },
  { label: "Performance (EAP)", icon: Target, path: "/metas" },
  { label: "Tarefas", icon: ClipboardCheck, path: "/tarefas" },
  { group: "financeiro", label: "Minha comissão", icon: Coins, path: "/minha-comissao" },
  { label: "Balcão", icon: Store, path: "/balcao", permission: "vendas", balcao: true },
  { label: "PDV (Vendas rápidas)", icon: Zap, path: PDV_PATH, permission: "vendas", balcao: true, highlight: true },
  { label: "Vendas", icon: ShoppingBag, path: "/vendas", permission: "vendas" },
  { label: "Estoque", icon: Package, path: "/estoque", permission: "estoque", anyOf: ["estoque", "estoque_outra_loja"] },
  { label: "Pedidos", icon: ClipboardList, path: "/pedidos", permission: "pedidos", anyOf: ["pedidos", "vendas"] },
  { label: "OS", icon: Wrench, path: "/ordens-servico", permission: "os" },
  { label: "Clientes", icon: UserCircle, path: "/clientes", permission: "clientes" },
  { label: "CRM", icon: MessageSquare, path: "/crm", permission: "leads" },
  { group: "financeiro", label: "Transações", icon: ArrowUpDown, path: "/transacoes", permission: "transacoes" },
  { group: "financeiro", label: "Relatórios", icon: FileText, path: "/relatorios", permission: "relatorios" },
  { label: "Notas Fiscais", icon: ReceiptText, path: "/notas-fiscais", permission: "fiscal" },
  { label: "Lojas", icon: Store, path: "/lojas", permission: "lojas" },
  { label: "Adiantamentos", icon: HandCoins, path: "/adiantamentos", permission: "equipe" },
  // Agente: só o dono do Agente enxerga (conferido no servidor; o menu só esconde)
  { group: "financeiro", label: "Agente", icon: Bot, path: "/agente", agentOwner: true },
  // Pagamentos (salário + comissão + vale): também só o dono
  { group: "financeiro", label: "Pagamentos", icon: Banknote, path: "/pagamentos", agentOwner: true },
  { group: "financeiro", label: "Contas", icon: Landmark, path: "/contas", permission: "contas" },
  { group: "financeiro", label: "Caixa", icon: PiggyBank, path: "/caixa", permission: "caixa" },
  { group: "financeiro", label: "Meu PF", icon: Wallet, path: "/financas-pf", permission: "financas_pf" },
  { label: "Auditoria", icon: Activity, path: "/auditoria", permission: "auditoria" },
  { group: "config", label: "Configurações", icon: Settings, path: "/configuracoes", permission: "configuracoes" },
  { group: "config", label: "Equipe", icon: Users, path: "/equipe", permission: "equipe" },
  { group: "config", label: "IA", icon: Brain, path: "/assistente-ia", permission: "ia" },
  { group: "config", label: "Teste Meta", icon: ShieldCheck, path: "/teste-meta", permission: "configuracoes" },
];

const AppLayout = ({ children }: { children: ReactNode }) => {
  const { user, userDisplayName, userRole, userPermissions, userStoreIds, activeStoreId, setActiveStoreId, signOut, canPreviewSeller, previewingSeller, previewRole, setPreviewSeller } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [activeStoreName, setActiveStoreName] = useState<string>("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  // opções do usuário (tema, senha, ver como...) ficam recolhidas no menu lateral; lembra a escolha
  const [userOpen, setUserOpen] = useState(() => { try { return localStorage.getItem("sidebar_user_open") === "1"; } catch { return false; } });
  const toggleUser = () => setUserOpen((v) => { const n = !v; try { localStorage.setItem("sidebar_user_open", n ? "1" : "0"); } catch { /* sem storage */ } return n; });

  useEffect(() => {
    supabase.from("stores").select("id, name").then(({ data }) => {
      if (data) {
        let allowedStores = data;
        if (userRole !== "admin" && userStoreIds && userStoreIds.length > 0) {
          allowedStores = data.filter(s => userStoreIds.includes(s.id));
        }
        
        // Add "Todas as lojas" if user is admin
        if (userRole === "admin") {
          allowedStores = [{ id: "all", name: "Todas as lojas" }, ...allowedStores];
        }
        
        setStores(allowedStores);
        
        const storedActive = localStorage.getItem("cellmanager-active-store-id");
        const currentActive = activeStoreId || storedActive;
        
        if (currentActive === "all" && userRole === "admin") {
          setActiveStoreName("Todas as lojas");
          if (!activeStoreId) setActiveStoreId("all");
          return;
        }

        if (currentActive) {
          const found = allowedStores.find(s => s.id === currentActive);
          if (found) {
            setActiveStoreName(found.name);
            if (!activeStoreId) setActiveStoreId(found.id);
          } else if (allowedStores.length > 0) {
            const defaultStore = allowedStores[0];
            setActiveStoreName(defaultStore.name);
            setActiveStoreId(defaultStore.id);
          }
        } else if (allowedStores.length > 0) {
          const defaultStore = userRole === "admin" ? { id: "all", name: "Todas as lojas" } : allowedStores[0];
          setActiveStoreName(defaultStore.name);
          setActiveStoreId(defaultStore.id);
        }
      }
    });
  }, [userRole, userStoreIds, activeStoreId, setActiveStoreId]);

  const handleStoreChange = (store: { id: string; name: string }) => {
    setActiveStoreName(store.name);
    setActiveStoreId(store.id);
  };

  const { isAgentOwner } = useIsAgentOwner();
  const balcaoMain = balcaoIsMain(userRole, userPermissions);
  const pdvShown = balcaoMain;
  const isNavActive = (pathname: string, path: string) => navActive(pathname, location.search, path, pdvShown);
  const filteredNavItems = navItems.filter((item) => {
    // Agente: nem admin vê; só quem está na tabela agent_owner
    if ((item as { agentOwner?: boolean }).agentOwner) return isAgentOwner;
    // Balcão e PDV só aparecem para quem usa o Balcão como tela principal; para os demais o menu fica como era
    if ((item as { balcao?: boolean }).balcao) return balcaoMain;
    // Módulo em construção: só o dono/admin enxerga no menu (a equipe entra quando for liberado)
    if ((item as { ownerOnly?: boolean }).ownerOnly) return userRole === "admin" || userRole === "dono";
    // Admins see everything
    if (userRole === "admin") return true;
    
    // If item has no specific permission required, it's public (for logged in users)
    if (!item.permission) return true;
    
    // Check granular permission (anyOf: basta uma, ex. Estoque só para consultar a outra loja)
    return (item.anyOf ?? [item.permission]).some((key) => userPermissions?.[key] === true);
  });

  // pastas do menu (Financeiro, Config.): lembram se estavam abertas e abrem sozinhas quando a página atual é de dentro
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem("sidebar_groups_open") || "{}"); } catch { return {}; } });
  const toggleGroup = (id: string) => setOpenGroups((g) => { const n = { ...g, [id]: !g[id] }; try { localStorage.setItem("sidebar_groups_open", JSON.stringify(n)); } catch { /* sem storage */ } return n; });
  const GROUP_ICON: Record<string, typeof Wallet> = { financeiro: Banknote, config: Settings };

  const navLink = (item: (typeof navItems)[number], variant: "desktop" | "drawer", nested = false) => {
    const Icon = item.icon || Smartphone;
    const active = isNavActive(location.pathname, item.path);
    const highlight = (item as { highlight?: boolean }).highlight;
    if (variant === "desktop") {
      return (
        <Link key={item.path} to={item.path}
          className={cn(
            "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150 active:scale-[0.98]",
            nested && "ml-4 py-2",
            active ? "bg-primary/10 text-primary shadow-sm font-semibold"
              : highlight ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-1 ring-amber-500/30 hover:bg-amber-500/25"
              : "text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50"
          )}>
          <Icon className="h-4.5 w-4.5" />
          {item.label}
        </Link>
      );
    }
    return (
      <Link key={item.path} to={item.path} onClick={() => setMenuOpen(false)}
        className={cn(
          "flex items-center gap-3 px-3 py-3 h-11 rounded-lg text-sm font-medium transition-all",
          nested && "ml-4",
          active ? "bg-primary/10 text-primary font-semibold"
            : highlight ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-1 ring-amber-500/30"
            : "text-muted-foreground hover:text-foreground hover:bg-muted/50 active:bg-muted"
        )}>
        <Icon className="h-4.5 w-4.5 shrink-0" />
        <span className="flex-1 text-left">{item.label}</span>
        {variant === "drawer" && <span className="text-xs text-muted-foreground/30">→</span>}
      </Link>
    );
  };

  const renderNav = (items: typeof filteredNavItems, variant: "desktop" | "drawer") =>
    groupNav(items).map((node) => {
      if (node.kind === "item") return navLink(node.item, variant);
      const hasActive = node.children.some((c) => isNavActive(location.pathname, c.path));
      const open = !!openGroups[node.id] || hasActive;
      const GIcon = GROUP_ICON[node.id] ?? Wallet;
      return (
        <div key={`g-${node.id}`} className="space-y-1">
          <button type="button" onClick={() => toggleGroup(node.id)} aria-expanded={open} aria-controls={`nav-group-${variant}-${node.id}`}
            className={cn(
              "flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-left text-sm font-medium transition-all duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
              variant === "desktop" ? "py-2.5 hover:bg-sidebar-accent/50" : "px-3 hover:bg-muted/50",
              hasActive ? (variant === "desktop" ? "text-sidebar-foreground" : "text-foreground") : variant === "desktop" ? "text-sidebar-foreground/60 hover:text-sidebar-foreground" : "text-muted-foreground"
            )}>
            <GIcon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
            <span className="flex-1">{GROUP_LABEL[node.id] ?? node.id}</span>
            <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-60 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
          </button>
          {open && <div id={`nav-group-${variant}-${node.id}`} className="space-y-1">{node.children.map((c) => navLink(c, variant, true))}</div>}
        </div>
      );
    });

  return (
    <div className="relative flex h-[100dvh] overflow-hidden text-foreground bg-background">
      {previewingSeller && (
        <button type="button" onClick={() => setPreviewSeller(false)}
          className="fixed inset-x-0 top-0 z-[100] flex h-8 items-center justify-center gap-2 bg-amber-500 text-xs font-semibold text-black">
          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Vendo como {previewRole === "tecnico" ? "técnico" : "vendedor"} (só a tela) · toque para voltar
        </button>
      )}
      {/* Decorative background blobs so the glass bars have something to blur */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-primary/30 blur-3xl" />
        <div className="absolute right-0 top-1/3 h-80 w-80 rounded-full bg-accent/25 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-primary/20 blur-3xl" />
      </div>

      {/* Sidebar - Desktop */}
      <aside className="glass relative z-10 hidden md:flex w-64 flex-col bg-gradient-to-br from-primary/20 via-sidebar/80 to-accent/10 backdrop-saturate-150 border-r border-sidebar-border/50">
        <div className="p-6 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-primary/15 p-1.5">
              <Smartphone className="h-5 w-5 text-primary" />
            </div>
            <h1 className="font-display text-lg font-bold text-sidebar-foreground tracking-tight">
              Cell Pro 360
            </h1>
          </div>
        </div>

        {/* Desktop Store Switcher */}
        <div className="px-4 pb-4">
          {stores.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="w-full justify-between h-9 px-3 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold gap-1.5 rounded-lg border border-primary/20">
                  <span className="flex items-center gap-2 truncate">
                    <Store className="h-4 w-4 shrink-0" />
                    <span className="truncate">{activeStoreName || "Selecionar Loja"}</span>
                  </span>
                  <ChevronDown className="h-4 w-4 shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-[224px]">
                {stores.map(s => (
                  <DropdownMenuItem
                    key={s.id}
                    onClick={() => handleStoreChange(s)}
                    className={cn(activeStoreId === s.id && "font-bold text-primary")}
                  >
                    {s.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : stores.length === 1 ? (
            <div className="flex items-center px-3 h-9 bg-primary/10 text-primary rounded-lg text-xs font-semibold gap-2 border border-primary/20">
              <Store className="h-4 w-4 shrink-0" />
              <span className="truncate">{activeStoreName || stores[0].name}</span>
            </div>
          ) : null}
        </div>

        <nav className="flex-1 px-3 space-y-1 overflow-y-auto pt-2">
          {renderNav(filteredNavItems, "desktop")}
        </nav>

        <div className="p-4 border-t border-sidebar-border">
          <button
            type="button"
            onClick={toggleUser}
            aria-expanded={userOpen}
            aria-controls="sidebar-user-options"
            className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-sidebar-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary", userOpen && "mb-2")}
          >
            <div className="h-8 w-8 shrink-0 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold text-primary">
              {(userDisplayName || user?.email)?.charAt(0).toUpperCase()}
            </div>
            <p className="flex-1 min-w-0 text-sm font-medium text-sidebar-foreground truncate">
              {userDisplayName || user?.email}
            </p>
            <ChevronDown className={cn("h-4 w-4 shrink-0 text-sidebar-foreground/50 transition-transform motion-reduce:transition-none", userOpen && "rotate-180")} aria-hidden="true" />
          </button>
          {userOpen && (
          <div id="sidebar-user-options">
          <div className="flex gap-1">
            <Button
              className="h-9 px-3 justify-start bg-transparent text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-sidebar-accent"
              onClick={toggleTheme}
            >
              {theme === "dark" ? <Sun className="h-4 w-4 mr-2" /> : <Moon className="h-4 w-4 mr-2" />}
              {theme === "dark" ? "Claro" : "Escuro"}
            </Button>
            <Link to="/instalar">
              <Button className="h-9 px-3 bg-transparent text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-sidebar-accent">
                <Download className="h-4 w-4 mr-2" /> App
              </Button>
            </Link>
          </div>
          <Button
            className="h-9 px-3 w-full justify-start bg-transparent text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-sidebar-accent"
            onClick={() => setChangePasswordOpen(true)}
          >
            <KeyRound className="h-4 w-4 mr-2" />
            Alterar Senha
          </Button>
          {canPreviewSeller && (
            <Button
              className="h-9 px-3 w-full justify-start bg-transparent text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-sidebar-accent"
              onClick={() => setPreviewSeller(!previewingSeller)}
            >
              <Eye className="h-4 w-4 mr-2" />
              {previewingSeller ? "Voltar a ser dono" : "Ver como vendedor"}
            </Button>
          )}
          {canPreviewSeller && !previewingSeller && (
            <Button
              className="h-9 px-3 w-full justify-start bg-transparent text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-sidebar-accent"
              onClick={() => setPreviewSeller(true, "tecnico")}
            >
              <Eye className="h-4 w-4 mr-2" />
              Ver como técnico
            </Button>
          )}
          <Button
            className="h-9 px-3 w-full justify-start bg-transparent text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-sidebar-accent"
            onClick={signOut}
          >
            <LogOut className="h-4 w-4 mr-2" />
            Sair
          </Button>
          </div>
          )}
        </div>
      </aside>

      {/* Main content */}
      <div className="relative z-10 flex flex-1 flex-col overflow-hidden">
        {/* Mobile header */}
        <header className="glass md:hidden fixed top-0 left-0 right-0 z-40 flex items-center justify-between border-b border-border/50 bg-gradient-to-r from-primary/15 via-card/75 to-accent/10 backdrop-saturate-150 px-4 py-3 safe-top">
          <div className="flex items-center gap-2">
            <div className="rounded-md bg-primary/15 p-1">
              <Smartphone className="h-4 w-4 text-primary" />
            </div>
            <span className="font-display font-bold text-sm">Cell Pro 360</span>
          </div>
          <div className="flex items-center gap-1">
            {stores.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button className="h-8 px-2 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold gap-1 rounded-lg">
                    <Store className="h-3.5 w-3.5" />
                    <span className="max-w-[80px] truncate">{activeStoreName || "Loja"}</span>
                    <ChevronDown className="h-3 w-3" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {stores.map(s => (
                    <DropdownMenuItem
                      key={s.id}
                      onClick={() => handleStoreChange(s)}
                      className={activeStoreId === s.id ? "font-bold text-primary" : ""}
                    >
                      {s.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : stores.length === 1 ? (
              <div className="flex items-center px-3 h-8 bg-primary/10 text-primary rounded-lg text-xs font-semibold gap-1.5 border border-primary/20">
                <Store className="h-3.5 w-3.5" />
                <span className="max-w-[100px] truncate">{activeStoreName || stores[0].name}</span>
              </div>
            ) : null}
            <Button className="h-8 w-8 p-0 bg-transparent hover:bg-muted" onClick={toggleTheme}>
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button className="h-8 w-8 p-0 bg-transparent hover:bg-muted" onClick={signOut}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Page content: no app instalado as barras de cima/baixo crescem com a barra de status e a do gesto */}
        <main
          className={
            location.pathname.startsWith("/crm")
              ? "flex-1 min-h-0 overflow-hidden pt-[calc(4.25rem+env(safe-area-inset-top,0px))] pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:pt-0 md:pb-0"
              : "flex-1 overflow-auto p-4 pt-[calc(5rem+env(safe-area-inset-top,0px))] md:p-8 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8"
          }
        >
          {children}
        </main>

        {/* Mobile bottom nav (Apple HIG layout) */}
        <nav className="glass md:hidden fixed bottom-0 left-0 right-0 bg-gradient-to-r from-primary/12 via-card/75 to-accent/10 backdrop-saturate-150 border-t border-border/40 safe-bottom z-40">
          <div className="grid grid-cols-5 py-1 px-1 h-16 items-center">
            {(() => {
              const primaryPaths = ["/", balcaoMain ? "/balcao" : "/vendas", "/estoque", "/ordens-servico"];
              const primaryNavItems = filteredNavItems.filter(item => primaryPaths.includes(item.path));

              return (
                <>
                  {primaryNavItems.map((item) => {
                    const isActive = isNavActive(location.pathname, item.path);
                    const Icon = item.icon || Smartphone;
                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        className={cn(
                          "flex flex-col items-center justify-center gap-1 h-full rounded-xl transition-all active:scale-95 text-center",
                          isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Icon className="h-5 w-5" />
                        <span className="text-[10px] font-medium leading-none">{item.label}</span>
                      </Link>
                    );
                  })}
                  
                  <button
                    type="button"
                    onClick={() => setMenuOpen(true)}
                    className={cn(
                      "flex flex-col items-center justify-center gap-1 h-full rounded-xl transition-all active:scale-95 text-center",
                      menuOpen ? "text-primary" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <MoreHorizontal className="h-5 w-5" />
                    <span className="text-[10px] font-medium leading-none">Mais</span>
                  </button>
                </>
              );
            })()}
          </div>
        </nav>

        {/* Mobile Drawer (iOS Sheet Style) */}
        {menuOpen && (() => {
          const primaryPaths = ["/", balcaoMain ? "/balcao" : "/vendas", "/estoque", "/ordens-servico"];
          const secondaryNavItems = filteredNavItems.filter(item => !primaryPaths.includes(item.path));

          return (
            <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/60 backdrop-blur-sm transition-all duration-300">
              <div className="absolute inset-0" onClick={() => setMenuOpen(false)} />
              <div className="glass relative bg-card/70 backdrop-saturate-150 rounded-t-2xl border-t border-border/50 p-4 pb-8 max-h-[70vh] overflow-y-auto z-10 shadow-2xl">
                <div className="flex justify-between items-center pb-3 border-b border-border/50 mb-3">
                  <span className="font-display font-bold text-sm">Mais Módulos</span>
                  <button 
                    onClick={() => setMenuOpen(false)}
                    className="glass h-8 w-8 rounded-full bg-muted/60 border border-white/10 flex items-center justify-center hover:bg-muted/80 active:scale-95"
                  >
                    <X className="h-4 w-4 text-muted-foreground" />
                  </button>
                </div>
                
                <div className="grid grid-cols-1 gap-1">
                  {renderNav(secondaryNavItems, "drawer")}
                </div>
                
                <div className="mt-4 pt-4 border-t border-border/50 flex flex-col gap-2">
                  <div className="flex gap-2">
                    <Button
                      className="flex-1 h-11 px-3 justify-center bg-muted/20 text-foreground border border-border/50 hover:bg-muted/40"
                      variant="outline"
                      onClick={toggleTheme}
                    >
                      {theme === "dark" ? <Sun className="h-4 w-4 mr-2" /> : <Moon className="h-4 w-4 mr-2" />}
                      {theme === "dark" ? "Modo Claro" : "Modo Escuro"}
                    </Button>
                    <Link to="/instalar" className="flex-1" onClick={() => setMenuOpen(false)}>
                      <Button className="w-full h-11 px-3 bg-muted/20 text-foreground border border-border/50 hover:bg-muted/40" variant="outline">
                        <Download className="h-4 w-4 mr-2" /> Instalar
                      </Button>
                    </Link>
                  </div>
                  <Button
                    className="h-11 w-full justify-center bg-muted/20 text-foreground border border-border/50 hover:bg-muted/40"
                    variant="outline"
                    onClick={() => { setMenuOpen(false); setChangePasswordOpen(true); }}
                  >
                    <KeyRound className="h-4 w-4 mr-2 text-primary" />
                    Alterar Minha Senha
                  </Button>
                  {canPreviewSeller && (
                    <Button
                      className="h-11 w-full justify-center bg-muted/20 text-foreground border border-border/50 hover:bg-muted/40"
                      variant="outline"
                      onClick={() => { setMenuOpen(false); setPreviewSeller(!previewingSeller); }}
                    >
                      <Eye className="h-4 w-4 mr-2 text-primary" />
                      {previewingSeller ? "Voltar a ser dono" : "Ver como vendedor"}
                    </Button>
                  )}
                  {canPreviewSeller && !previewingSeller && (
                    <Button
                      className="h-11 w-full justify-center bg-muted/20 text-foreground border border-border/50 hover:bg-muted/40"
                      variant="outline"
                      onClick={() => { setMenuOpen(false); setPreviewSeller(true, "tecnico"); }}
                    >
                      <Eye className="h-4 w-4 mr-2 text-primary" />
                      Ver como técnico
                    </Button>
                  )}
                  <Button
                    className="h-11 w-full justify-center bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-red-500/20"
                    onClick={() => { setMenuOpen(false); signOut(); }}
                  >
                    <LogOut className="h-4 w-4 mr-2" />
                    Sair da Conta
                  </Button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      <ChangePasswordModal open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />
    </div>
  );
};

export default AppLayout;
