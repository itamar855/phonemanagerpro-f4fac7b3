import { Plus, Trash2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ServiceFormRow } from "./osPdfRules";
import { formatCurrency } from "./osPdf";

interface Props {
  services: ServiceFormRow[];
  discount: string;
  partsTotal: number;
  finalPrice: string;
  onChange: (next: { services: ServiceFormRow[]; discount_amount: string }) => void;
}

/**
 * Serviços executados no aparelho (o técnico descreve cada um, valor opcional) e o desconto.
 * Tudo aparece para o cliente no PDF da OS.
 */
export function ServicesPerformedEditor({ services, discount, partsTotal, finalPrice, onChange }: Props) {
  const rows = services.length ? services : [{ description: "", price: "" }];
  const set = (i: number, patch: Partial<ServiceFormRow>) =>
    onChange({ services: rows.map((r, k) => (k === i ? { ...r, ...patch } : r)), discount_amount: discount });
  const add = () => onChange({ services: [...rows, { description: "", price: "" }], discount_amount: discount });
  const remove = (i: number) => onChange({ services: rows.filter((_, k) => k !== i), discount_amount: discount });

  const priced = rows.filter((r) => r.price !== "" && !Number.isNaN(Number(r.price)));
  const servicesSum = priced.reduce((a, r) => a + Number(r.price), 0);
  const disc = Number(discount) || 0;

  return (
    <div className="space-y-2">
      <Label className="text-xs flex items-center gap-1.5">
        <Wrench className="h-3.5 w-3.5" aria-hidden="true" /> Serviços executados
        <span className="text-[10px] font-normal text-muted-foreground">(aparecem para o cliente no PDF)</span>
      </Label>

      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="rounded-xl border border-border/60 bg-background/40 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`os-service-${i}`} className="text-xs font-semibold text-muted-foreground">
                Serviço {i + 1}
              </Label>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => remove(i)}
                disabled={rows.length === 1 && !r.description && !r.price}
                aria-label={`Remover serviço ${i + 1}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <Textarea
              id={`os-service-${i}`}
              value={r.description}
              onChange={(e) => set(i, { description: e.target.value })}
              placeholder={i === 0 ? "Ex.: Substituição do módulo frontal" : "Outro serviço feito no aparelho"}
              className="min-h-[64px] w-full resize-y text-sm"
              rows={2}
            />
            <div className="flex items-center gap-2">
              <Label htmlFor={`os-service-price-${i}`} className="text-xs text-muted-foreground shrink-0">
                Valor <span className="text-[10px]">(opcional)</span>
              </Label>
              <div className="w-full max-w-[11rem]">
                <CurrencyInput
                  id={`os-service-price-${i}`}
                  value={r.price}
                  onChange={(e) => set(i, { price: e.target.value })}
                  placeholder="0,00"
                  className="h-10"
                />
              </div>
            </div>
          </li>
        ))}
      </ul>

      <Button type="button" variant="outline" className="h-10 w-full gap-1.5 text-sm sm:w-auto" onClick={add}>
        <Plus className="h-4 w-4" /> Adicionar serviço
      </Button>

      <div className="space-y-2 pt-1">
        <div className="space-y-1.5 sm:max-w-[11rem]">
          <Label htmlFor="os-discount" className="text-xs">Desconto (R$)</Label>
          <CurrencyInput
            id="os-discount"
            value={discount}
            onChange={(e) => onChange({ services: rows, discount_amount: e.target.value })}
            placeholder="0,00"
            className="h-10"
          />
        </div>
        {(priced.length > 0 || disc > 0) && (
          <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground" aria-live="polite">
            {priced.length > 0 ? (
              <>
                {partsTotal > 0 && <>Peças {formatCurrency(partsTotal)} + </>}
                Serviços {formatCurrency(servicesSum)}
                {disc > 0 && <> − Desconto {formatCurrency(disc)}</>}
                {" = "}
              </>
            ) : (
              <>Valor final com o desconto: </>
            )}
            <span className="font-semibold text-foreground">{formatCurrency(Number(finalPrice) || 0)}</span>
          </p>
        )}
      </div>
    </div>
  );
}
