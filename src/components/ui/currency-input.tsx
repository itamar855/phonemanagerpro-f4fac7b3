// Campo de dinheiro em reais: "R$" fixo, milhar com ponto e vírgula nos centavos (3.500,50), formatado enquanto digita.
// Substitui <Input type="number" step="0.01">: onChange recebe um evento com target.value no formato que o formulário já usa.
//   emit="dot" (padrão): "3500.5"  → parseFloat funciona em todo o código existente
//   emit="br": "3.500,5"           → para os formulários que já leem texto em português (CRM, simulador)
import * as React from "react";
import { cn } from "@/lib/utils";

const group = (digits: string) => digits.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Entende o que a pessoa digitou/colou: vírgula é decimal; sem vírgula, um ponto com 1 ou 2 dígitos no fim também. */
export function parseTyped(raw: string): { int: string; dec: string; hasDec: boolean } {
  const s = (raw ?? "").replace(/r\$/gi, "").replace(/[^\d.,]/g, "");
  let int: string; let dec = ""; let hasDec = false;
  const comma = s.indexOf(",");
  if (comma >= 0) {
    int = s.slice(0, comma).replace(/\D/g, "");
    dec = s.slice(comma + 1).replace(/\D/g, "").slice(0, 2);
    hasDec = true;
  } else if (/^\d+\.\d{1,2}$/.test(s)) {
    const [a, b = ""] = s.split(".");
    int = a; dec = b; hasDec = true;
  } else {
    int = s.replace(/\D/g, "");
  }
  return { int: int.replace(/^0+(?=\d)/, ""), dec, hasDec };
}

/** Texto de tela (com milhar) a partir do que foi digitado. */
export function displayTyped(raw: string): string {
  const { int, dec, hasDec } = parseTyped(raw);
  if (!int && !hasDec) return "";
  return `${group(int || "0")}${hasDec ? "," + dec : ""}`;
}

/** Valor com ponto decimal ("3500.5") a partir do que foi digitado; vazio quando não há número. */
export function dotValue(raw: string): string {
  const { int, dec, hasDec } = parseTyped(raw);
  if (!int && !hasDec) return "";
  return `${int || "0"}${hasDec && dec ? "." + dec : ""}`;
}

export const formatMoney2 = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Emit = "dot" | "br";

function fromValue(value: string | number | null | undefined, emit: Emit): string {
  if (value === null || value === undefined || value === "") return "";
  if (emit === "br") { const d = dotValue(String(value)); return d === "" ? "" : formatMoney2(Number(d)); }
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? formatMoney2(n) : "";
}

const same = (a: string, b: string) => (a === "" || b === "") ? a === b : Number(a) === Number(b);

export interface CurrencyInputProps extends Omit<React.ComponentProps<"input">, "value" | "onChange" | "type" | "step" | "min" | "max"> {
  value: string | number | null | undefined;
  onChange?: (e: { target: { value: string }; currentTarget: { value: string } }) => void;
  emit?: Emit;
}

export const CurrencyInput = React.forwardRef<HTMLInputElement, CurrencyInputProps>(
  ({ value, onChange, emit = "dot", className, placeholder, onBlur, onFocus, ...rest }, ref) => {
    const [draft, setDraft] = React.useState(() => fromValue(value, emit));
    const focused = React.useRef(false);

    // valor vindo de fora (abrir o formulário, limpar, escolher outro aparelho)
    React.useEffect(() => {
      const external = emit === "br" ? dotValue(String(value ?? "")) : fromValue(value, "dot") === "" ? "" : String(Number(String(value).replace(",", ".")));
      if (focused.current && same(dotValue(draft), external)) return;
      setDraft(fromValue(value, emit));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value, emit]);

    const emitValue = (text: string) => {
      const out = emit === "br" ? text : dotValue(text);
      onChange?.({ target: { value: out }, currentTarget: { value: out } });
    };

    const ph = placeholder && /^[\d.,\s]+(\(auto\))?$/.test(placeholder) ? placeholder.replace(/(\d)\.(\d{2})/, "$1,$2") : placeholder?.replace(/^R\$\s?/, "") ?? "0,00";

    return (
      <div className="relative w-full">
        <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">R$</span>
        <input
          {...rest}
          ref={ref}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={draft}
          placeholder={ph}
          onFocus={(e) => { focused.current = true; onFocus?.(e); }}
          onChange={(e) => { const t = displayTyped(e.target.value); setDraft(t); emitValue(t); }}
          onBlur={(e) => {
            focused.current = false;
            const n = dotValue(draft);
            if (n !== "") { const t = formatMoney2(Number(n)); setDraft(t); }
            onBlur?.(e);
          }}
          className={cn(
            "flex h-10 w-full rounded-md border border-input bg-background py-2 pl-9 pr-3 text-base tabular-nums ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
            className,
          )}
        />
      </div>
    );
  },
);
CurrencyInput.displayName = "CurrencyInput";
