// Calculadora de taxas da maquineta: "quanto cobrar para receber X" e "quanto sobra de um valor cobrado".
// Usa as taxas cadastradas da loja (1x a 21x). Mobile-first: cada opção é um cartão com o essencial.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Calculator, Check, Copy, Settings } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { useCardRates } from "@/hooks/features/commission/useCommission";
import { cn } from "@/lib/utils";
import { clientText, feeRows, type CalcMode } from "../lib/fees";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%";

const MODES: { id: CalcMode; label: string; hint: string; field: string }[] = [
  { id: "cobrar", label: "Quanto cobrar", hint: "Quero receber esse valor limpo, sem a taxa", field: "Quanto a loja quer receber" },
  { id: "receber", label: "Quanto sobra", hint: "Cobrei esse valor no cartão, quanto entra", field: "Valor cobrado do cliente" },
];

export function FeeCalculator({ storeId, canConfigure }: { storeId: string; canConfigure: boolean }) {
  const ratesQ = useCardRates(storeId);
  const rates = ratesQ.data ?? {};
  const [mode, setMode] = useState<CalcMode>("cobrar");
  const [amount, setAmount] = useState("");
  const [copied, setCopied] = useState(false);

  const value = parseFloat(amount) || 0;
  const rows = useMemo(() => feeRows(value, mode, rates), [value, mode, rates]);
  const hasRates = Object.keys(rates).length > 0;
  const current = MODES.find((m) => m.id === mode)!;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(clientText(rows));
      setCopied(true);
      toast.success("Copiado. É só colar no WhatsApp do cliente.");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Não consegui copiar. Selecione e copie manualmente.");
    }
  };

  if (ratesQ.isLoading) {
    return <div className="flex min-h-[200px] items-center justify-center" role="status" aria-label="Carregando taxas"><div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent motion-reduce:animate-none" /></div>;
  }

  return (
    <section aria-labelledby="calc-title" className="space-y-4">
      <div>
        <h2 id="calc-title" className="flex items-center gap-2 font-display text-xl font-bold"><Calculator className="h-5 w-5 text-primary" aria-hidden="true" /> Calculadora de taxas</h2>
        <p className="text-sm text-muted-foreground">Veja quanto cobrar em cada parcela e quanto a loja recebe depois da maquininha.</p>
      </div>

      {!hasRates ? (
        <div className="glass rounded-2xl border border-border/50 bg-card/70 p-4 text-sm" role="status">
          <p className="font-semibold">As taxas da maquininha ainda não foram cadastradas nesta loja.</p>
          <p className="mt-1 text-muted-foreground">Sem elas não dá para calcular.</p>
          {canConfigure ? (
            <Button asChild variant="outline" className="mt-3 h-11"><Link to="/metas/config/taxas"><Settings className="mr-2 h-4 w-4" /> Cadastrar as taxas</Link></Button>
          ) : (
            <p className="mt-2 text-muted-foreground">Peça ao dono ou gerente para cadastrar em Performance → Configurar → Taxas da maquineta.</p>
          )}
        </div>
      ) : (
        <>
          <div className="glass space-y-3 rounded-2xl border border-border/50 bg-card/70 p-4">
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="O que você quer calcular">
              {MODES.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={m.id === mode} onClick={() => setMode(m.id)}
                  className={cn("min-h-[48px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
                    m.id === mode ? "border-primary bg-primary text-primary-foreground" : "border-border/60 text-muted-foreground hover:bg-muted/50")}>
                  {m.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{current.hint}</p>
            <div>
              <label htmlFor="calc-amount" className="mb-1 block text-sm font-medium">{current.field}</label>
              <CurrencyInput id="calc-amount" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-12 text-lg font-semibold" />
            </div>
          </div>

          {rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground" role="status">Digite um valor para ver as parcelas.</p>
          ) : (
            <>
              <ul className="space-y-2" aria-label="Opções de pagamento" aria-live="polite">
                {rows.map((r) => (
                  <li key={String(r.n)} className="glass rounded-xl border border-border/50 bg-card/70 p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-display text-base font-extrabold tabular-nums">
                        {r.n === "vista" ? "Pix ou dinheiro" : r.n === 1 ? "Cartão 1x" : `${r.n}x de ${brl(r.installment)}`}
                      </p>
                      <p className="text-right text-sm tabular-nums"><span className="text-muted-foreground">cobrar </span><strong>{brl(r.charged)}</strong></p>
                    </div>
                    <p className="mt-0.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground tabular-nums">
                      <span>{r.n === "vista" ? "sem taxa" : `taxa ${pct(r.feePercent)} (${brl(r.feeValue)})`}</span>
                      <span>loja recebe <strong className="text-emerald-600 dark:text-emerald-400">{brl(r.net)}</strong></span>
                    </p>
                  </li>
                ))}
              </ul>
              <Button type="button" variant="outline" onClick={copy} className="h-12 w-full">
                {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />} Copiar para o cliente
              </Button>
              <p className="text-center text-xs text-muted-foreground">O texto copiado mostra só o que o cliente paga (à vista, 1x, 3x, 6x, 10x e 12x), sem taxa.</p>
            </>
          )}
        </>
      )}
    </section>
  );
}
