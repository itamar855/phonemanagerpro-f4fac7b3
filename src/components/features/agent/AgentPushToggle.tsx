// Sino dos avisos do Agente no celular: liga/desliga NESTE aparelho (iPhone com o app instalado, ou Android).
import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Loader2, Share } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  agentPushSupport, appServiceWorker, currentAgentPushEnv, currentSubscription, disableAgentPush, enableAgentPush, sendAgentTestPush,
} from "@/lib/agentPush";

type State = "loading" | "on" | "off" | "blocked" | "ios-install" | "unsupported" | "dev";

export function AgentPushToggle() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const support = agentPushSupport(currentAgentPushEnv());
    if (support !== "ok") { setState(support); return; }
    if (!(await appServiceWorker())) { setState("dev"); return; }
    if (Notification.permission === "denied") { setState("blocked"); return; }
    setState((await currentSubscription()) && Notification.permission === "granted" ? "on" : "off");
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); void refresh(); }
  }

  const Icon = state === "on" ? BellRing : state === "off" || state === "loading" ? Bell : BellOff;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" aria-label={state === "on" ? "Avisos do Agente ligados" : "Avisos do Agente no celular"}
          className={cn("relative h-11 w-11 shrink-0 rounded-full", state === "on" && "border-primary text-primary")}>
          <Icon className="h-5 w-5" />
          {state === "off" && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-primary" aria-hidden="true" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3 text-sm">
        <div>
          <p className="font-semibold">Avisos do Agente no celular</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            O vigia confere o sistema o dia todo e avisa aqui quando achar algo novo. De manhã vem o resumo de ontem. Só chega para você, neste aparelho.
          </p>
        </div>
        {state === "on" && (
          <>
            <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300"><BellRing className="h-4 w-4" /> Ligados neste aparelho</p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => run(sendAgentTestPush, "Aviso de teste enviado.")}>Enviar teste</Button>
              <Button size="sm" variant="ghost" className="h-11 flex-1" disabled={busy} onClick={() => run(disableAgentPush, "Avisos desligados neste aparelho.")}>Desligar</Button>
            </div>
          </>
        )}
        {state === "off" && (
          <Button size="sm" className="h-11 w-full" disabled={busy} onClick={() => run(async () => { await enableAgentPush(); await sendAgentTestPush(); }, "Avisos ligados! Mandamos um teste.")}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Bell className="mr-1.5 h-4 w-4" />} Ativar neste aparelho
          </Button>
        )}
        {state === "blocked" && <p className="text-xs">As notificações estão <strong>bloqueadas</strong> para este site. Libere nas configurações do navegador (Notificações) e volte aqui.</p>}
        {state === "ios-install" && (
          <p className="text-xs">
            No iPhone, os avisos só funcionam com o app instalado: toque em <Share className="inline h-3.5 w-3.5" aria-label="Compartilhar" /> <strong>Compartilhar → Adicionar à Tela de Início</strong>, abra pelo ícone e ative aqui.
          </p>
        )}
        {state === "unsupported" && <p className="text-xs">Este navegador não recebe avisos. Use o Chrome (Android/PC) ou o app instalado no iPhone.</p>}
        {state === "dev" && <p className="text-xs">Disponível no endereço publicado do sistema (ou no app instalado).</p>}
        {state === "loading" && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </PopoverContent>
    </Popover>
  );
}
