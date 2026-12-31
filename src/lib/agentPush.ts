// Aviso do Agente no celular (Web Push) — cliente. Fica fora do módulo CRM de propósito (fronteira do eslint):
// reaproveita só as funções do servidor (crm-push guarda a inscrição do aparelho; agent-notify manda o aviso).
import { supabase } from "@/integrations/supabase/client";

export type AgentPushSupport = "ok" | "ios-install" | "unsupported";

export interface AgentPushEnv {
  userAgent: string;
  standalone: boolean; // aberto como app instalado (Tela de Início)
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
}

export const isIos = (ua: string): boolean => /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua));

/** iPhone/iPad só recebem push com o site instalado na Tela de Início (iOS 16.4+); Android/PC: navegador com push. */
export function agentPushSupport(env: AgentPushEnv): AgentPushSupport {
  if (isIos(env.userAgent) && !env.standalone) return "ios-install";
  return env.hasServiceWorker && env.hasPushManager && env.hasNotification ? "ok" : "unsupported";
}

export function currentAgentPushEnv(): AgentPushEnv {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const win = typeof window !== "undefined" ? window : undefined;
  return {
    userAgent: nav?.userAgent ?? "",
    standalone: Boolean(win?.matchMedia?.("(display-mode: standalone)").matches || (nav as { standalone?: boolean } | undefined)?.standalone),
    hasServiceWorker: Boolean(nav && "serviceWorker" in nav),
    hasPushManager: Boolean(win && "PushManager" in win),
    hasNotification: Boolean(win && "Notification" in win),
  };
}

/** Chave pública VAPID (base64url) → bytes, formato que o pushManager.subscribe pede. */
export function vapidKeyToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function invokeFn<T = unknown>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let detail = error.message;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx = await (error as any).context?.json?.();
      if (ctx?.error) detail = ctx.error;
    } catch { /* corpo não-JSON */ }
    throw new Error(detail);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if ((data as any)?.error) throw new Error((data as any).error);
  return data as T;
}

/** Service worker do app publicado (em desenvolvimento não existe: devolve null). */
export async function appServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await appServiceWorker();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Pede a permissão, inscreve este aparelho e registra no servidor. */
export async function enableAgentPush(): Promise<PushSubscription> {
  const reg = await appServiceWorker();
  if (!reg) throw new Error("Abra o sistema pelo endereço publicado (ou pelo app instalado) para ativar os avisos.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Permissão de notificação negada. Libere nas configurações do navegador.");
  const { public_key } = await invokeFn<{ public_key: string }>("crm-push", { action: "public_key" });
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyToBytes(public_key) });
  await invokeFn("crm-push", { action: "subscribe", subscription: sub.toJSON() });
  return sub;
}

export async function disableAgentPush(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await invokeFn("crm-push", { action: "unsubscribe", endpoint: sub.endpoint }).catch(() => undefined);
  await sub.unsubscribe();
}

export const sendAgentTestPush = () => invokeFn("agent-notify", { action: "test" });
