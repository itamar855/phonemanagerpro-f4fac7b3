// Taxas da maquineta por número de parcelas: o juros embutido nos preços de tabela (base da comissão do desconto à vista).
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getCardFees, saveCardFees } from "../api/comissao";
import { parseFee } from "../lib/comissao";

const N = Array.from({ length: 21 }, (_, i) => i + 1);

export function TaxasCard({ storeId }: { storeId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["metas", "taxas", storeId], queryFn: () => getCardFees(storeId), retry: false });
  const [ref, setRef] = useState(12);
  const [txt, setTxt] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setRef(q.data.ref);
    setTxt(Object.fromEntries(Object.entries(q.data.rates).map(([n, v]) => [n, String(v).replace(".", ",")])));
  }, [q.data]);

  const save = async () => {
    const rates: Record<number, number | null> = {};
    for (const n of N) {
      const r = parseFee(txt[n] ?? "");
      if (r === "invalid") { toast.error(`Taxa de ${n}x inválida. Use um número entre 0 e 50.`); return; }
      rates[n] = r;
    }
    if (rates[ref] == null) { toast.error(`Preencha a taxa das parcelas de referência (${ref}x).`); return; }
    setBusy(true);
    try { await saveCardFees(storeId, ref, rates); toast.success("Taxas salvas."); qc.invalidateQueries({ queryKey: ["metas", "taxas", storeId] }); qc.invalidateQueries({ queryKey: ["eap", "cash-fee"] }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Card className="space-y-2 p-3">
      <h2 className="font-display text-sm font-bold">Taxas da maquineta</h2>
      <p className="text-xs text-muted-foreground">O preço de tabela já leva os juros das parcelas de referência. Quando o vendedor fecha à vista com desconto, ele ganha comissão sobre o juros que conseguiu manter (desconto inteiro = nada).</p>
      {q.isLoading && <div className="h-20 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" aria-busy="true" />}
      {q.error && <p role="alert" className="text-xs text-destructive">Não consegui carregar as taxas. {(q.error as Error).message}</p>}
      {q.data && (
        <>
          <label className="flex min-h-[44px] items-center gap-2 text-sm">Parcelas de referência do preço de tabela
            <select className="h-10 rounded-md border bg-background px-2" value={ref} onChange={(e) => setRef(Number(e.target.value))} aria-label="Parcelas de referência">
              {N.map((n) => <option key={n} value={n}>{n}x</option>)}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {N.map((n) => (
              <label key={n} className="space-y-0.5 text-[11px] text-muted-foreground">{n}x (%)
                <Input inputMode="decimal" className={`h-10 text-sm ${n === ref ? "border-primary" : ""}`} value={txt[n] ?? ""} placeholder="—"
                  onChange={(e) => setTxt((t) => ({ ...t, [n]: e.target.value }))} aria-label={`Taxa em ${n}x`} />
              </label>
            ))}
          </div>
          <Button className="h-11" onClick={save} disabled={busy}>{busy ? "Salvando…" : "Salvar taxas"}</Button>
        </>
      )}
    </Card>
  );
}
