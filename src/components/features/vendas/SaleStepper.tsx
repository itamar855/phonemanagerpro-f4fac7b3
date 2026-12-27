// Cabeçalho do passo a passo da venda (Cliente → Aparelho → Troca → Negociação → Pagamento → Revisão).
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const SALE_STEPS = ["Cliente", "Aparelho", "Troca", "Negociação", "Pagamento", "Revisão"] as const;
export const LAST_SALE_STEP = SALE_STEPS.length - 1;

export function SaleStepper({ step, onGo }: { step: number; onGo: (i: number) => void }) {
  return (
    <nav aria-label="Passos da venda" className="space-y-1.5">
      <p className="text-xs font-semibold text-muted-foreground" aria-live="polite">Passo {step + 1} de {SALE_STEPS.length} · <span className="text-foreground">{SALE_STEPS[step]}</span></p>
      <ol className="flex gap-1">
        {SALE_STEPS.map((label, i) => {
          const done = i < step;
          return (
            <li key={label} className="flex-1">
              <button type="button" disabled={!done} onClick={() => onGo(i)} aria-current={i === step ? "step" : undefined}
                aria-label={`${label}${done ? " (concluído, voltar)" : i === step ? " (passo atual)" : ""}`}
                className={cn("flex h-11 w-full items-center justify-center rounded-lg border text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
                  i === step ? "border-primary bg-primary text-primary-foreground" : done ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground")}>
                {done ? <Check className="h-4 w-4" aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}
                <span className="ml-1 hidden sm:inline">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
