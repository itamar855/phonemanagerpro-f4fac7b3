import { Link } from "react-router-dom";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { CommissionDetail } from "../components/CommissionDetail";
import { commissionReport, deleteRule, getEnabled, listRules, saveRule, setEnabled } from "../api/comissao";
import { listMembers, type Member } from "../api/metas";
import { monthLabel, useMetas } from "../hooks";
import { addMonths, monthEnd, monthStart, ymd } from "../lib/period";
import { describeRule, EVENTS, eventLabel, ruleError, toCsv, totalsByPerson, type CommissionEvent, type CommissionMode, type CommissionRule } from "../lib/comissao";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dayBr = (s: string) => s.split("-").reverse().slice(0, 2).join("/");

function RuleEditor({ member, ev, rule, onSave, onRemove }: { member: Member; ev: (typeof EVENTS)[number]; rule?: CommissionRule; onSave: (r: Omit<CommissionRule, "store_id" | "id">) => Promise<void>; onRemove: () => Promise<void> }) {
  const [mode, setMode] = useState<CommissionMode>(rule?.mode ?? "percent");
  const [value, setValue] = useState(rule ? String(rule.value) : "");
  const [active, setActive] = useState(rule?.active ?? true);
  const num = Number(value.replace(",", "."));
  const err = value === "" ? null : ruleError(mode, num);
  const dirty = !rule || rule.mode !== mode || rule.value !== num || rule.active !== active;
  return (
    <div className="space-y-1 border-t border-border/50 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-sm">{ev.label}<span className="block text-xs text-muted-foreground">{ev.hint}</span></span>
        {rule && <Switch aria-label={`${ev.label} de ${member.name}: regra ativa`} checked={active} onCheckedChange={setActive} />}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Tipo da comissão" value={mode} onChange={(e) => setMode(e.target.value as CommissionMode)} className="h-11 rounded-md border bg-background px-2 text-sm">
          <option value="percent">% do {ev.baseLabel}</option>
          <option value="fixed">R$ fixo por ocorrência</option>
        </select>
        {mode === "percent"
          ? <Input aria-label="Valor da comissão" inputMode="decimal" placeholder="Ex.: 5" value={value} onChange={(e) => setValue(e.target.value)} className="h-11 w-28" />
          : <div className="w-36"><CurrencyInput aria-label="Valor da comissão" placeholder="Ex.: 20" value={value} onChange={(e) => setValue(e.target.value)} className="h-11" /></div>}
        <Button className="h-11" disabled={value === "" || !!err || !dirty} onClick={() => onSave({ user_id: member.user_id, event: ev.key, mode, value: num, active })}>Salvar</Button>
        {rule?.id && <Button variant="outline" className="h-11" onClick={onRemove}>Remover</Button>}
      </div>
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      {rule && !dirty && <p className="text-xs text-muted-foreground">{active ? "Regra:" : "Regra pausada:"} {describeRule(rule, ev.baseLabel)}</p>}
    </div>
  );
}

export default function ComissoesPage() {
  const { storeId, userId } = useMetas();
  const qc = useQueryClient();
  const today = ymd(new Date());
  const [month, setMonth] = useState(monthStart(today));
  const [showAll, setShowAll] = useState(false);
  const to = month === monthStart(today) ? today : monthEnd(month);

  const cfg = useQuery({
    queryKey: ["metas", "comissao-cfg", storeId],
    queryFn: async () => { const [enabled, rules, members] = await Promise.all([getEnabled(storeId), listRules(storeId), listMembers(storeId)]); return { enabled, rules, members }; },
  });
  const rep = useQuery({ queryKey: ["metas", "comissao-rel", storeId, month], queryFn: () => commissionReport(storeId, month, to) });

  const run = async (fn: () => Promise<void>, ok: string) => {
    try { await fn(); toast.success(ok); qc.invalidateQueries({ queryKey: ["metas", "comissao-cfg", storeId] }); qc.invalidateQueries({ queryKey: ["metas", "comissao-rel", storeId] }); } catch (e) { toast.error((e as Error).message); }
  };

  if (cfg.isLoading) return <div className="space-y-3 p-1" aria-busy="true"><div className="h-40 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" /></div>;
  if (cfg.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Não consegui carregar. {(cfg.error as Error).message}</p><button type="button" onClick={() => cfg.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  const { enabled, rules, members } = cfg.data!;
  const lines = rep.data ?? [];
  const totals = totalsByPerson(lines);
  const grand = totals.reduce((s, t) => s + t.total, 0);

  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(lines)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `comissoes-eap-${month.slice(0, 7)}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 p-1">
      <Card className={cn("space-y-1 p-3", enabled ? "border-emerald-600/50" : "border-amber-600/50")}>
        <div className="flex min-h-[44px] items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold">Comissões do EAP {enabled ? "ligadas" : "desligadas"}</h2>
            <p className="text-xs text-muted-foreground">{enabled ? "O relatório mostra o que está a pagar. O pagamento continua sendo feito por você, fora deste módulo." : "Estrutura pronta, mas desligada: o relatório é só simulação e nada é devido."}</p>
          </div>
          <Switch aria-label="Ligar as comissões do EAP" checked={enabled} onCheckedChange={(v) => { if (v && !window.confirm("Ligar as comissões do EAP? O relatório passa a mostrar valores como 'a pagar'. Nada é pago automaticamente.")) return; run(() => setEnabled(storeId, userId, v), v ? "Comissões ligadas." : "Comissões desligadas."); }} />
        </div>
      </Card>

      <p className="px-1 text-xs text-muted-foreground">As taxas da maquineta (base do desconto à vista) ficam em <Link to="/metas/config/taxas" className="underline">Configurar → Taxas da maquineta</Link>.</p>

      <Card className="space-y-2 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold">Regras por pessoa</h2>
          <label className="flex min-h-[44px] items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" className="h-5 w-5" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />Mostrar todas as regras para todos</label>
        </div>
        <p className="text-xs text-muted-foreground">Só admin/dono altera. Sem regra cadastrada, a pessoa não gera comissão nova. A comissão de vendas e de OS que já existe (aba Equipe) não muda.</p>
        {members.filter((m) => m.profile !== "dono" || m.role === "gerente").map((m) => {
          const evs = EVENTS.filter((e) => showAll || m.role === "gerente" || e.roles.includes(m.profile as "vendedor" | "tecnico"));
          if (!evs.length) return null;
          return (
            <div key={m.user_id} className="rounded-lg border border-border/60 px-3 pt-2">
              <p className="text-sm font-semibold">{m.name} <span className="text-xs font-normal uppercase text-muted-foreground">{m.role}</span></p>
              {evs.map((ev) => {
                const rule = rules.find((r) => r.user_id === m.user_id && r.event === ev.key);
                return <RuleEditor key={`${m.user_id}|${ev.key}|${rule?.id ?? "n"}|${rule?.value ?? ""}${rule?.mode ?? ""}${rule?.active}`} member={m} ev={ev} rule={rule}
                  onSave={(r) => run(() => saveRule({ ...r, store_id: storeId, updated_by: userId }), "Regra salva.")} onRemove={() => run(() => deleteRule(rule!.id!), "Regra removida.")} />;
              })}
            </div>
          );
        })}
      </Card>

      <Card className="space-y-2 p-3">
        <div>
          <h2 className="font-display text-sm font-bold first-letter:uppercase">Comissão de cada pessoa · {monthLabel(month)}</h2>
          <p className="text-xs text-muted-foreground">O que o sistema calcula hoje (faixa do mês sobre o lucro de cada aparelho). Abra para ver venda por venda, com custo. Troque o mês no relatório logo abaixo.</p>
        </div>
        {members.filter((m) => m.profile !== "tecnico").map((m) => (
          <div key={m.user_id} className="space-y-1">
            <p className="text-sm font-semibold">{m.name} <span className="text-xs font-normal uppercase text-muted-foreground">{m.role}</span></p>
            <CommissionDetail userId={m.user_id} storeId={storeId} showCost month={month} sellerName={m.name} />
          </div>
        ))}
      </Card>

      <Card className="space-y-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label="Mês anterior" onClick={() => setMonth(addMonths(month, -1))} className="flex h-11 w-11 items-center justify-center rounded-lg border"><ChevronLeft className="h-5 w-5" /></button>
          <h2 className="font-display text-sm font-bold first-letter:uppercase">Relatório · {monthLabel(month)}</h2>
          <button type="button" aria-label="Próximo mês" disabled={month >= monthStart(today)} onClick={() => setMonth(addMonths(month, 1))} className="flex h-11 w-11 items-center justify-center rounded-lg border disabled:opacity-40"><ChevronRight className="h-5 w-5" /></button>
        </div>
        <p role="status" className={cn("rounded-md px-2 py-1 text-xs font-semibold", enabled ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300" : "bg-amber-500/15 text-amber-800 dark:text-amber-300")}>{enabled ? "A PAGAR" : "SIMULAÇÃO · comissão desligada, nada é devido"}</p>
        {rep.isLoading && <div className="h-24 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" aria-busy="true" />}
        {rep.error && <div role="alert" className="space-y-2 text-sm"><p className="text-destructive">Não consegui montar o relatório. {(rep.error as Error).message}</p><button type="button" onClick={() => rep.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>}
        {rep.data && lines.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Nenhuma ocorrência com regra cadastrada neste mês.</p>}
        {totals.length > 0 && (
          <>
            <ul className="divide-y divide-border/50">
              {totals.map((t) => (
                <li key={t.user_id} className="flex min-h-[44px] items-center justify-between gap-2 text-sm">
                  <span>{t.name}<span className="ml-2 text-xs text-muted-foreground">{t.count} ocorrência(s) · base {brl(t.base)}</span></span>
                  <b className="tabular-nums">{brl(t.total)}</b>
                </li>
              ))}
              <li className="flex min-h-[44px] items-center justify-between text-sm font-bold"><span>Total</span><span className="tabular-nums">{brl(grand)}</span></li>
            </ul>
            <details className="text-sm">
              <summary className="min-h-[44px] cursor-pointer py-3 font-medium">Ver cada ocorrência ({lines.length})</summary>
              <ul className="divide-y divide-border/50">
                {lines.map((l, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <span><span className="text-muted-foreground">{dayBr(l.event_date)}</span> · {l.person_name} · {eventLabel(l.event)}{l.ref && ` · ${l.ref}`}<span className="block text-muted-foreground">base {brl(l.base)} · {l.mode === "percent" ? `${l.rule_value}%` : `${brl(l.rule_value)} fixo`}</span></span>
                    <b className="shrink-0 tabular-nums">{brl(l.commission)}</b>
                  </li>
                ))}
              </ul>
            </details>
            <Button variant="outline" className="h-11" onClick={download}><Download className="mr-2 h-4 w-4" aria-hidden="true" />Baixar planilha (CSV)</Button>
          </>
        )}
      </Card>
    </div>
  );
}
