// Escolha do aparelho do estoque na venda: lista com busca (nome, modelo ou IMEI), uma linha limpa por aparelho.
import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface PickerProduct { id: string; name: string; brand?: string | null; imei?: string | null; store_id: string; sale_price?: number | null; capacity?: string | null; color?: string | null; battery_percentage?: number | null; condition?: string | null }

/** "IPHONE 13 PRO MAX" → "iPhone 13 Pro Max" (nomes do estoque vêm em caixa alta). */
function niceName(name: string): string {
  if (!name || name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bIphone\b/g, "iPhone").replace(/\bGb\b/g, "GB");
}

/** Chips com o que ajuda a escolher: capacidade, cor, bateria e estado. */
function details(p: PickerProduct): string[] {
  const cond = p.condition === "new" ? "Novo" : p.condition === "used" ? "Seminovo" : null;
  return [p.capacity, p.color, p.battery_percentage != null ? `Bateria ${p.battery_percentage}%` : null, cond].filter((x): x is string => !!x && String(x).trim() !== "");
}

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

interface Props {
  products: PickerProduct[];
  storeName: (storeId: string) => string;
  value: string;
  onChange: (id: string) => void;
}

export function ProductPicker({ products, storeName, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const selected = products.find((p) => p.id === value);
  const manyStores = useMemo(() => new Set(products.map((p) => p.store_id)).size > 1, [products]);

  return (
    // modal: a lista fica em portal fora do diálogo da venda; sem isso o diálogo trava a rolagem (roda do mouse e toque) da lista
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} className="h-11 w-full justify-between px-3 font-normal">
          <span className="flex min-w-0 items-center gap-2">
            <Smartphone className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className={cn("truncate", !selected && "text-muted-foreground")}>{selected ? niceName(selected.name) : "Selecione o aparelho"}</span>
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-[280px] p-0" align="start" onWheel={(e) => e.stopPropagation()} onTouchMove={(e) => e.stopPropagation()}>
        <Command filter={(v, search) => (v.toLowerCase().includes(search.toLowerCase().trim()) ? 1 : 0)}>
          <CommandInput placeholder="Buscar por nome ou IMEI" />
          <CommandList className="max-h-[min(320px,50dvh)] overflow-y-auto overscroll-contain touch-pan-y">
            <CommandEmpty>Nenhum aparelho encontrado.</CommandEmpty>
            {products.map((p) => (
              <CommandItem key={p.id} value={`${p.name} ${p.brand ?? ""} ${p.imei ?? ""} ${details(p).join(" ")}`} onSelect={() => { onChange(p.id); setOpen(false); }}
                className="min-h-[52px] items-center gap-3 rounded-lg px-3 py-2 data-[selected=true]:bg-primary/15 data-[selected=true]:text-foreground">
                <Check className={cn("h-4 w-4 shrink-0 text-primary", p.id === value ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{niceName(p.name)}</span>
                  {details(p).length > 0 && (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {details(p).map((d) => <span key={d} className="rounded-md border border-border/60 bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-foreground/80">{d}</span>)}
                    </span>
                  )}
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {[p.imei ? `IMEI ${p.imei}` : null, manyStores ? storeName(p.store_id) : null].filter(Boolean).join(" · ") || "Sem IMEI"}
                  </span>
                </span>
                {p.sale_price ? <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">{money(Number(p.sale_price))}</span> : null}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
