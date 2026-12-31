// Agente → Vigia: inconsistências que o banco achou na conferência diária. SÓ LEITURA do negócio e SÓ para o dono
// (a trava de verdade está no banco). Aqui só dá para conferir de novo, ignorar (com motivo) e ajustar os limites.
import { useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useIsAgentOwner } from "@/hooks/features/agent/useIsAgentOwner";
import { useAuditSettings, useFindings, useLastRun, useVigiaActions } from "@/hooks/features/agent/useAgentVigia";
import { AgentTabs } from "@/components/features/agent/AgentTabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { checkLabel, countBySeverity, parseSettingNumber, SEVERITY_LABEL, sinceLabel, sortFindings, type AuditSetting, type Finding, type Severity } from "@/lib/agentVigia";

const SEV_STYLE: Record<Severity, string> = {
  alta: "border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-300",
  media: "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  baixa: "border-border bg-muted text-muted-foreground",
};
const dateTimeBr = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function SettingRow({ s, onSave, saving }: { s: AuditSetting; onSave: (s: AuditSetting, raw: string) => void; saving: boolean }) {
  const isDate = s.unit === "data";
  const initial = isDate ? (s.value_date ?? "") : String(s.value_num ?? "");
  const [val, setVal] = useState(initial);
  const dirty = val !== initial;
  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <label htmlFor={`cfg-${s.key}`} className="text-sm [overflow-wrap:anywhere]">{s.label}{!isDate && s.unit ? ` (${s.unit})` : ""}</label>
      <div className="flex items-center gap-2">
        <Input id={`cfg-${s.key}`} type={isDate ? "date" : "text"} inputMode={isDate ? undefined : "decimal"} value={val} onChange={(e) => setVal(e.target.value)} className="h-11 w-full sm:w-40" />
        <Button className="h-11" variant={dirty ? "default" : "outline"} disabled={!dirty || saving} onClick={() => onSave(s, val)}>Salvar</Button>
      </div>
    </div>
  );
}

export default function AgenteVigia() {
  const { user } = useAuth();
  const { isAgentOwner, loading } = useIsAgentOwner();
  const findings = useFindings(isAgentOwner);
  const lastRun = useLastRun(isAgentOwner);
  const settings = useAuditSettings(isAgentOwner);
  const { runNow, ignore, saveSetting } = useVigiaActions();
  const [sev, setSev] = useState<Severity | "todas">("todas");
  const [showIgnored, setShowIgnored] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [target, setTarget] = useState<Finding | null>(null);
  const [reason, setReason] = useState("");

  const stores = useQuery({
    queryKey: ["agent-stores"], enabled: !!user?.id && isAgentOwner,
    queryFn: async () => ((await supabase.from("stores").select("id, name").order("name")).data ?? []) as { id: string; name: string }[],
  });
  const storeName = useMemo(() => new Map((stores.data ?? []).map((s) => [s.id, s.name.replace(/^Restaura Phone Brasil\s*/i, "").replace(/[()]/g, "") || s.name])), [stores.data]);

  const all = useMemo(() => sortFindings(findings.data ?? []), [findings.data]);
  const open = useMemo(() => all.filter((f) => f.status === "open"), [all]);
  const ignored = useMemo(() => all.filter((f) => f.status === "ignored"), [all]);
  const counts = useMemo(() => countBySeverity(all), [all]);
  const shown = (showIgnored ? ignored : open).filter((f) => sev === "todas" || f.severity === sev);

  if (loading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" aria-label="Carregando" /></div>;
  if (!isAgentOwner) return <Navigate to="/" replace />;

  const onRun = () => runNow.mutate(undefined, {
    onSuccess: (r) => toast.success(`Conferido: ${r.found} ${r.found === 1 ? "ponto" : "pontos"} em aberto.`),
    onError: (e) => toast.error((e as Error).message),
  });
  const onIgnore = () => {
    if (!target) return;
    ignore.mutate({ id: target.id, reason }, {
      onSuccess: () => { toast.success("Ignorado."); setTarget(null); setReason(""); },
      onError: (e) => toast.error((e as Error).message),
    });
  };
  const onSave = (s: AuditSetting, raw: string) => {
    const isDate = s.unit === "data";
    const num = isDate ? null : parseSettingNumber(raw);
    if (!isDate && num === null) { toast.error("Digite um número válido."); return; }
    if (isDate && !raw) { toast.error("Escolha uma data."); return; }
    saveSetting.mutate({ key: s.key, num, date: isDate ? raw : null }, {
      onSuccess: () => toast.success("Limite salvo. Vale na próxima conferência."),
      onError: (e) => toast.error((e as Error).message),
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <AgentTabs />
      <div>
        <h1 className="text-2xl font-bold">Agente: vigia</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Confere sozinho todo dia às 6h30 e só aponta; nunca altera nada. Só você vê esta tela.
          {lastRun.data?.finished_at && <> Última conferência: <b>{dateTimeBr(lastRun.data.finished_at)}</b>.</>}
          {lastRun.data?.error && <span className="text-destructive"> A última conferência falhou.</span>}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button className="h-11" onClick={onRun} disabled={runNow.isPending}>
          {runNow.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="mr-2 h-4 w-4" aria-hidden />} Conferir agora
        </Button>
        <Button className="h-11" variant="outline" onClick={() => setShowConfig((v) => !v)} aria-expanded={showConfig}><Settings2 className="mr-2 h-4 w-4" aria-hidden /> Limites</Button>
      </div>

      {showConfig && (
        <Card className="p-4">
          <h2 className="text-base font-bold">Limites do vigia</h2>
          <p className="text-xs text-muted-foreground">Os lançamentos (OS, vendas, caixa) só são conferidos a partir da data de corte. Os "parados" olham o dia de hoje.</p>
          <div className="mt-2 divide-y divide-border/60">
            {(settings.data ?? []).map((s) => <SettingRow key={`${s.key}-${s.value_num}-${s.value_date}`} s={s} onSave={onSave} saving={saveSetting.isPending} />)}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-3 gap-3">
        {(["alta", "media", "baixa"] as Severity[]).map((k) => (
          <button key={k} type="button" onClick={() => { setSev(sev === k ? "todas" : k); setShowIgnored(false); }} aria-pressed={sev === k}
            className={cn("min-h-[64px] rounded-xl border p-3 text-left", SEV_STYLE[k], sev === k && "ring-2 ring-primary")}>
            <span className="block text-xs font-medium">{SEVERITY_LABEL[k]}</span>
            <span className="block text-2xl font-extrabold tabular-nums">{counts[k]}</span>
          </button>
        ))}
      </div>

      {ignored.length > 0 && (
        <Button className="h-11" variant="ghost" onClick={() => setShowIgnored((v) => !v)}>{showIgnored ? "Ver em aberto" : `Ver ignorados (${ignored.length})`}</Button>
      )}

      {findings.isLoading && <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin" aria-label="Carregando" /></div>}
      {findings.isError && <Card className="p-4 text-sm text-destructive">Não consegui carregar: {(findings.error as Error).message}</Card>}

      {findings.data && shown.length === 0 && (
        <Card className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><CheckCircle2 className="h-5 w-5 text-green-600" aria-hidden /> {showIgnored ? "Nenhum ignorado." : "Nada em aberto. Tudo certo na última conferência."}</Card>
      )}

      <ul className="space-y-2">
        {shown.map((f) => (
          <li key={f.id}>
            <Card className="p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", SEV_STYLE[f.severity])}>{SEVERITY_LABEL[f.severity]}</span>
                <span className="text-xs font-medium text-muted-foreground">{checkLabel(f.check_key)}</span>
                {f.store_id && storeName.get(f.store_id) && <span className="text-xs text-muted-foreground">· {storeName.get(f.store_id)}</span>}
              </div>
              <p className="mt-1.5 flex gap-2 text-sm font-medium [overflow-wrap:anywhere]">
                <AlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0", f.severity === "alta" ? "text-red-600" : f.severity === "media" ? "text-amber-600" : "text-muted-foreground")} aria-hidden />
                {f.title}
              </p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">{f.status === "ignored" ? `Ignorado: ${f.ignored_reason ?? ""}` : `Apontado ${sinceLabel(f.first_seen)}`}</span>
                {f.status === "open" && <Button variant="outline" className="h-11" onClick={() => { setTarget(f); setReason(""); }}>Ignorar</Button>}
              </div>
            </Card>
          </li>
        ))}
      </ul>

      <Dialog open={!!target} onOpenChange={(o) => { if (!o) setTarget(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Ignorar este ponto?</DialogTitle></DialogHeader>
          <p className="text-sm [overflow-wrap:anywhere]">{target?.title}</p>
          <label htmlFor="ag-motivo" className="text-sm font-medium">Motivo (obrigatório)</label>
          <Input id="ag-motivo" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: já conferi, está certo" className="h-11" maxLength={300} />
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-11" onClick={() => setTarget(null)}>Voltar</Button>
            <Button className="h-11" onClick={onIgnore} disabled={!reason.trim() || ignore.isPending}>Ignorar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
