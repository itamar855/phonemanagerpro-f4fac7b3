// Agente → Conversar: o dono pergunta em português e o Agente responde com os números do banco.
// SÓ LEITURA e SÓ para o dono (a Edge Function confere o login no servidor). A IA não calcula valor:
// os dados que ela usou aparecem em "Ver os dados" embaixo de cada resposta.
import { useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { Bot, Loader2, Send, User } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useIsAgentOwner } from "@/hooks/features/agent/useIsAgentOwner";
import { AgentTabs } from "@/components/features/agent/AgentTabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Source { tool: string; label: string; args: Record<string, unknown>; data: unknown; error: string | null }
interface Msg { role: "user" | "assistant"; text: string; sources?: Source[]; failed?: boolean }

const SUGGESTIONS = [
  "Quanto cada pessoa tem de comissão este mês?",
  "O que o vigia achou de mais grave?",
  "Resumo de vendas e OS deste mês",
  "Como está o estoque de celulares?",
  "Quem tem vale em aberto?",
  "Quantas OS estão abertas agora e quais são as mais antigas?",
  "Como foram as vendas de ontem, por forma de pagamento?",
  "Quanto entrou e saiu no caixa este mês?",
  "Quantos iPhone temos em estoque e há quanto tempo?",
  "Como está o CRM: conversas esperando resposta e negócios abertos?",
];

export default function AgenteConversar() {
  const { isAgentOwner, loading } = useIsAgentOwner();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy]);

  if (loading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" aria-label="Carregando" /></div>;
  if (!isAgentOwner) return <Navigate to="/" replace />;

  const send = async (raw: string) => {
    const q = raw.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: "user", text: q }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      // só texto vai de volta ao servidor; os dados de cada resposta ficam só na tela
      const { data, error } = await supabase.functions.invoke("agent-chat", {
        body: { messages: next.filter((m) => !m.failed).map((m) => ({ role: m.role, text: m.text })) },
      });
      if (error) {
        let msg = "Não consegui falar com o Agente agora. Tente de novo.";
        try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = String(b.error); } catch { /* sem corpo */ }
        setMsgs([...next, { role: "assistant", text: msg, failed: true }]);
      } else {
        setMsgs([...next, { role: "assistant", text: String(data?.answer ?? "Sem resposta."), sources: (data?.sources ?? []) as Source[] }]);
      }
    } catch {
      setMsgs([...next, { role: "assistant", text: "Sem conexão com o Agente. Tente de novo.", failed: true }]);
    } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <AgentTabs />
      <div>
        <h1 className="text-2xl font-bold">Agente: conversar</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Pergunte sobre comissão, vendas, OS, estoque, vales e o que o vigia achou. Só consulta; não lança nem altera nada. Só você vê esta tela.</p>
      </div>

      {msgs.length === 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Sugestões de pergunta">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => send(s)} disabled={busy}
              className="min-h-11 rounded-full border border-input bg-background px-4 py-2 text-left text-sm hover:bg-muted">{s}</button>
          ))}
        </div>
      )}

      <div className="space-y-3" role="log" aria-live="polite">
        {msgs.map((m, i) => (
          <div key={i} className={cn("flex gap-2", m.role === "user" && "justify-end")}>
            {m.role === "assistant" && <Bot className="mt-2 h-5 w-5 shrink-0 text-primary" aria-hidden />}
            <Card className={cn("max-w-[88%] p-3 text-sm", m.role === "user" ? "bg-primary text-primary-foreground" : m.failed ? "border-destructive/50" : "")}>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</p>
              {m.sources && m.sources.length > 0 && (
                <details className="mt-2 text-xs text-muted-foreground">
                  <summary className="flex min-h-11 cursor-pointer items-center">Ver os dados</summary>
                  <div className="space-y-2">
                    {m.sources.map((s, j) => (
                      <div key={j}>
                        <p className="font-semibold">{s.label}{s.error ? ` (erro: ${s.error})` : ""}</p>
                        {s.data != null && <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 text-[11px] leading-snug">{JSON.stringify(s.data, null, 2)}</pre>}
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </Card>
            {m.role === "user" && <User className="mt-2 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
          </div>
        ))}
        {busy && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Consultando…</div>}
        <div ref={endRef} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="sticky bottom-2 flex gap-2 rounded-xl border bg-background p-2 shadow-sm">
        <label htmlFor="ag-pergunta" className="sr-only">Pergunta</label>
        <input id="ag-pergunta" value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} placeholder="Pergunte ao Agente…"
          className="h-11 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm" autoComplete="off" />
        <Button type="submit" className="h-11 shrink-0" disabled={busy || !text.trim()} aria-label="Enviar"><Send className="h-4 w-4" aria-hidden /></Button>
      </form>
    </div>
  );
}
