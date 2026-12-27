import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20261228000500_metas_os_automaticas.sql", "utf8");

describe("metas de serviço automáticas", () => {
  it("conta pronto/entregue por quem concluiu e OS aberta por quem abriu", () => {
    expect(sql).toContain("os.status IN ('ready', 'delivered')");
    expect(sql).toContain("COALESCE(os.completed_by, os.technician_id) = p_user");
    expect(sql).toContain("os.created_by = p_user");
  });
  it("nunca sobrescreve dia conferido à mão e nunca trava a OS", () => {
    expect(sql).toContain("note LIKE 'Automático%'");
    expect(sql).toMatch(/EXCEPTION WHEN OTHERS THEN\s+NULL; -- nunca pode travar a OS/);
  });
  it("gatilho refaz o dia antigo e o novo, sem acessar OLD em INSERT", () => {
    expect(sql).toContain("IF TG_OP IN ('UPDATE', 'DELETE') THEN PERFORM private.sync_os_goal_row(OLD)");
    expect(sql).toContain("IF TG_OP IN ('INSERT', 'UPDATE') THEN PERFORM private.sync_os_goal_row(NEW)");
    expect(sql).toContain("AFTER INSERT OR UPDATE OR DELETE ON public.service_orders");
  });
  it("só converte tipos manuais de serviço e não mexe em comissão nem pagamento", () => {
    expect(sql).toMatch(/source = 'manual'/);
    expect(sql).not.toMatch(/settle_|commission_settlements|eap_commission/);
  });
});
