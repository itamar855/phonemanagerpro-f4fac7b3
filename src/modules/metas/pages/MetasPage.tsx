import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MetricField } from "../components/MetricField";
import { PersonHeader } from "../components/PersonHeader";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Switch } from "@/components/ui/switch";
import {
  createTypes, getTeamVisible, listMembers, listTargets, listTypes, saveTargets, setAdminAsSeller, setTeamVisible, setTypeActive,
} from "../api/metas";
import { fmtValue, monthLabel, useMetas } from "../hooks";
import { DEFAULT_GOAL_TYPES, missingDefaultTypes } from "../lib/auto";
import { addMonths, deriveTargets, monthStart, ymd } from "../lib/period";

// Cadastro: tipos de meta + meta mensal de cada colaborador. A semanal e a diária saem da mensal.
export default function MetasPage() {
  const { storeId, userId } = useMetas();
  const qc = useQueryClient();
  const [month, setMonth] = useState(monthStart(ymd(new Date())));
  const [vals, setVals] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState<"qty" | "money">("qty");
  const [newProfile, setNewProfile] = useState<"vendedor" | "tecnico">("vendedor");

  const q = useQuery({
    queryKey: ["metas", "cadastro", storeId, month],
    queryFn: async () => {
      const [types, members, targets, visible] = await Promise.all([
        listTypes(storeId), listMembers(storeId), listTargets(storeId, month), getTeamVisible(storeId),
      ]);
      return { types, members, targets, visible };
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["metas"] });

  useEffect(() => {
    if (!q.data) return;
    const v: Record<string, string> = {};
    for (const t of q.data.targets) v[`${t.user_id}|${t.goal_type_id}`] = String(t.monthly_target);
    setVals(v);
  }, [q.data]);

  if (q.isLoading) return <div className="space-y-3 p-1" aria-busy="true">{[0, 1].map((i) => <div key={i} className="h-40 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}</div>;
  if (q.error) return <div role="alert" className="space-y-2 p-4 text-sm"><p className="text-destructive">Erro: {(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="min-h-[44px] rounded-md border px-4">Tentar de novo</button></div>;
  const { types, members, visible } = q.data!;
  const people = members.filter((m) => m.profile !== "dono");

  const run = async (fn: () => Promise<void>, ok: string) => {
    try { await fn(); toast.success(ok); refresh(); } catch (e) { toast.error((e as Error).message); }
  };

  const save = () => run(async () => {
    const rows = [];
    for (const p of people) {
      for (const t of types.filter((x) => x.active && x.profile === p.profile)) {
        const raw = vals[`${p.user_id}|${t.id}`];
        if (raw === undefined || raw === "") continue;
        const old = q.data!.targets.find((x) => x.user_id === p.user_id && x.goal_type_id === t.id);
        rows.push({
          store_id: storeId, user_id: p.user_id, goal_type_id: t.id, period_month: month,
          monthly_target: Number(raw), weekly_target: old?.weekly_target ?? null, daily_target: old?.daily_target ?? null,
        });
      }
    }
    await saveTargets(rows);
  }, "Metas salvas.");

  const copyPrev = () => run(async () => {
    const prev = await listTargets(storeId, addMonths(month, -1));
    if (!prev.length) throw new Error("O mês anterior não tem metas.");
    await saveTargets(prev.map((t) => ({ ...t, id: undefined, period_month: month })));
  }, "Metas copiadas do mês anterior.");

  return (
    <div className="space-y-4 p-1">
      <Card className="flex items-center justify-between p-3">
        <div>
          <p className="text-sm font-medium">Liberar para a equipe</p>
          <p className="text-xs text-muted-foreground">Desligado: só você vê. Ligado: cada colaborador vê a própria dashboard.</p>
        </div>
        <Switch aria-label="Liberar metas para a equipe" checked={visible} onCheckedChange={(v) => run(() => setTeamVisible(storeId, v), v ? "Equipe liberada." : "Equipe bloqueada.")} />
      </Card>

      {members.some((m) => m.role === "admin" || m.role === "dono") && (
        <Card className="space-y-2 p-3">
          <div>
            <h2 className="font-display text-sm font-bold">Admin que também vende</h2>
            <p className="text-xs text-muted-foreground">Ligado: a pessoa entra nas metas como vendedora, sem perder o acesso de admin.</p>
          </div>
          {members.filter((m) => m.role === "admin" || m.role === "dono").map((m) => (
            <div key={m.user_id} className="flex min-h-[44px] items-center justify-between gap-3">
              <span className="text-sm">{m.name}</span>
              <Switch aria-label={`${m.name} entra nas metas como vendedora`} checked={!!m.adminAsSeller}
                onCheckedChange={(v) => run(() => setAdminAsSeller(storeId, m.user_id, v), v ? `${m.name} agora entra nas metas.` : `${m.name} saiu das metas.`)} />
            </div>
          ))}
        </Card>
      )}

      <Card className="space-y-2 p-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold">Tipos de meta</h2>
          {types.length === 0 && (
            <Button className="h-11" onClick={() => run(() => createTypes(storeId, userId, DEFAULT_GOAL_TYPES.map((d) => ({ ...d }))), "Tipos padrão criados.")}>
              Criar tipos padrão
            </Button>
          )}
          {types.length > 0 && missingDefaultTypes(types).length > 0 && (
            <Button variant="outline" className="h-11" onClick={() => run(() => createTypes(storeId, userId, missingDefaultTypes(types).map((d) => ({ ...d }))), "Tipos que faltavam foram adicionados.")}>
              Adicionar os que faltam ({missingDefaultTypes(types).length})
            </Button>
          )}
        </div>
        {types.map((t) => (
          <div key={t.id} className="flex min-h-[44px] items-center justify-between gap-2 text-sm">
            <span className={t.active ? "" : "text-muted-foreground line-through"}>
              {t.name} <span className="text-xs text-muted-foreground">· {t.profile} · {t.unit === "money" ? "R$" : "qtd"} · {t.source === "manual" ? "manual" : "automática"}</span>
            </span>
            <Switch aria-label={`${t.name}: ativo`} checked={t.active} onCheckedChange={(v) => run(() => setTypeActive(t.id, v), "Atualizado.")} />
          </div>
        ))}
        <div className="flex flex-wrap gap-2 pt-2">
          <Input aria-label="Nome do novo tipo de meta" placeholder="Novo tipo (lançamento manual)" value={newName} onChange={(e) => setNewName(e.target.value)} className="h-11 w-full sm:w-64" />
          <select aria-label="Unidade" value={newUnit} onChange={(e) => setNewUnit(e.target.value as "qty" | "money")} className="h-11 rounded-md border bg-background px-2 text-sm">
            <option value="qty">Quantidade</option><option value="money">R$</option>
          </select>
          <select aria-label="Perfil" value={newProfile} onChange={(e) => setNewProfile(e.target.value as "vendedor" | "tecnico")} className="h-11 rounded-md border bg-background px-2 text-sm">
            <option value="vendedor">Vendedor</option><option value="tecnico">Técnico</option>
          </select>
          <Button className="h-11" variant="outline" disabled={!newName.trim()}
            onClick={() => run(async () => { await createTypes(storeId, userId, [{ name: newName.trim(), unit: newUnit, profile: newProfile, source: "manual" }]); setNewName(""); }, "Tipo criado.")}>
            Adicionar
          </Button>
        </div>
      </Card>

      <Card className="space-y-3 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button variant="outline" className="h-11 w-11" aria-label="Mês anterior" onClick={() => setMonth(addMonths(month, -1))}>←</Button>
            <span className="min-w-36 text-center text-sm font-medium first-letter:uppercase">{monthLabel(month)}</span>
            <Button variant="outline" className="h-11 w-11" aria-label="Próximo mês" onClick={() => setMonth(addMonths(month, 1))}>→</Button>
          </div>
          <Button variant="outline" className="h-11" onClick={copyPrev}>Copiar do mês anterior</Button>
        </div>
        {people.map((p) => {
          const mine = types.filter((t) => t.active && t.profile === p.profile);
          return (
            <div key={p.user_id} className="space-y-1">
              <PersonHeader name={p.name} role={p.profile} sub={`${mine.length} ${mine.length === 1 ? "meta" : "metas"} para definir`} />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {mine.map((t) => {
                  const k = `${p.user_id}|${t.id}`;
                  const d = deriveTargets(Number(vals[k] || 0), month);
                  return (
                    <MetricField key={t.id} name={`${t.name} (mês)`} unit={t.unit} auto={t.source !== "manual"}
                      hint={Number(vals[k]) > 0 ? `semana ${fmtValue(d.weekly, t.unit)} · dia ${fmtValue(d.daily, t.unit)}` : undefined}>
                      {t.unit === "money" ? (
                        <CurrencyInput value={vals[k] ?? ""} onChange={(e) => setVals((s) => ({ ...s, [k]: e.target.value }))} className="h-11 text-base" />
                      ) : (
                        <Input type="number" inputMode="decimal" min="0" value={vals[k] ?? ""} onChange={(e) => setVals((s) => ({ ...s, [k]: e.target.value }))} className="h-11 text-base" />
                      )}
                    </MetricField>
                  );
                })}
              </div>
            </div>
          );
        })}
        {people.length === 0 && <p className="text-sm text-muted-foreground">Nenhum colaborador vinculado à loja.</p>}
        <Button className="h-12 w-full text-base sm:w-auto" onClick={save} disabled={people.length === 0 || types.length === 0}>Salvar metas</Button>
      </Card>
    </div>
  );
}
