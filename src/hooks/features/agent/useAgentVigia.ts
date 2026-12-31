/* eslint-disable @typescript-eslint/no-explicit-any */
// Dados do vigia do Agente. Leitura pelo RLS (só o dono enxerga); ações por funções do banco que conferem o dono.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AuditSetting, Finding } from "@/lib/agentVigia";

const db = supabase as any;
const friendly = (m: string) => (m ?? "").replace(/^[A-Z_]+:\s*/, "") || "Erro inesperado.";

export function useFindings(enabled: boolean) {
  return useQuery<Finding[]>({
    queryKey: ["agent-findings"],
    enabled,
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.from("audit_findings").select("id, store_id, check_key, severity, title, status, first_seen, last_seen, ignored_reason")
        .in("status", ["open", "ignored"]).order("first_seen", { ascending: true }).limit(1000);
      if (error) throw new Error(friendly(error.message));
      return (data ?? []) as Finding[];
    },
  });
}

export function useLastRun(enabled: boolean) {
  return useQuery<{ finished_at: string | null; found: number | null; error: string | null } | null>({
    queryKey: ["agent-last-run"],
    enabled,
    retry: false,
    queryFn: async () => {
      const { data } = await db.from("audit_runs").select("finished_at, found, error").order("started_at", { ascending: false }).limit(1);
      return (data?.[0] ?? null) as any;
    },
  });
}

export function useAuditSettings(enabled: boolean) {
  return useQuery<AuditSetting[]>({
    queryKey: ["agent-settings"],
    enabled,
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.from("audit_settings").select("key, label, unit, value_num, value_date").order("key");
      if (error) throw new Error(friendly(error.message));
      return (data ?? []) as AuditSetting[];
    },
  });
}

export function useVigiaActions() {
  const qc = useQueryClient();
  const refresh = () => { qc.invalidateQueries({ queryKey: ["agent-findings"] }); qc.invalidateQueries({ queryKey: ["agent-last-run"] }); };
  const runNow = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("agent_run_audit");
      if (error) throw new Error(friendly(error.message));
      if (data && data.ok === false) throw new Error(String(data.error ?? "Falha ao conferir"));
      return data as { found: number; opened: number; resolved: number };
    },
    onSuccess: refresh,
  });
  const ignore = useMutation({
    mutationFn: async (v: { id: string; reason: string }) => {
      const { error } = await db.rpc("agent_ignore_finding", { p_id: v.id, p_reason: v.reason });
      if (error) throw new Error(friendly(error.message));
    },
    onSuccess: refresh,
  });
  const saveSetting = useMutation({
    mutationFn: async (v: { key: string; num?: number | null; date?: string | null }) => {
      const { error } = await db.rpc("agent_set_audit_setting", { p_key: v.key, p_num: v.num ?? null, p_date: v.date ?? null });
      if (error) throw new Error(friendly(error.message));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["agent-settings"] }),
  });
  return { runNow, ignore, saveSetting };
}
