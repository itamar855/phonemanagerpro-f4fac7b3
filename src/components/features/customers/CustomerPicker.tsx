/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ReactNode } from "react";
import { Search, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { canCreateCustomer } from "@/lib/customerSearch";

export interface PickerCustomer { id: string; name: string; phone?: string | null; cpf?: string | null; address?: string | null }
export interface NewCustomerForm { name: string; phone: string; cpf: string; address: string; email: string; birth: string }

interface Props {
  selected: PickerCustomer | null;
  search: string;
  onSearch: (v: string) => void;
  results: PickerCustomer[];
  onSelect: (c: any) => void;
  onClear: () => void;
  showNew: boolean;
  onToggleNew: () => void;
  newForm: NewCustomerForm;
  onNewFormChange: (f: NewCustomerForm) => void;
  onCreate: () => void;
  creating?: boolean;
  /** conteúdo extra dentro do cartão do cliente selecionado (ex.: histórico de compras) */
  selectedExtra?: ReactNode;
  /** telas de toque (simulador) usam campos e botões maiores */
  large?: boolean;
}

/** Seletor de cliente: busca, cadastro rápido e cartão do cliente escolhido. Estado vem de useCustomerManager. */
export function CustomerPicker(p: Props) {
  const h = p.large ? "h-12 text-base" : "h-10";
  const hs = p.large ? "h-11" : "h-9";
  const set = (k: keyof NewCustomerForm) => (e: React.ChangeEvent<HTMLInputElement>) => p.onNewFormChange({ ...p.newForm, [k]: e.target.value });

  if (p.selected) {
    const c = p.selected;
    return (
      <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/20 text-xs font-bold text-primary" aria-hidden="true">{c.name.charAt(0).toUpperCase()}</div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{c.name}</p>
              <div className="flex flex-wrap gap-2">
                {c.phone && <p className="text-xs text-muted-foreground">{c.phone}</p>}
                {c.cpf && <p className="text-xs text-muted-foreground">CPF: {c.cpf}</p>}
              </div>
            </div>
          </div>
          <Button type="button" className="h-11 border border-border bg-transparent px-3 text-xs text-foreground hover:bg-muted" onClick={p.onClear}>Trocar</Button>
        </div>
        {c.address && <p className="text-xs text-muted-foreground">📍 {c.address}</p>}
        {p.selectedExtra}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input aria-label="Buscar cliente" value={p.search} onChange={(e) => p.onSearch(e.target.value)} autoComplete="off"
          placeholder="Buscar cliente por nome, telefone ou CPF..." className={cn("pl-9", h)} />
      </div>
      {p.results.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-border bg-card shadow-lg" role="listbox" aria-label="Clientes encontrados">
          {p.results.map((c) => (
            <button key={c.id} type="button" role="option" aria-selected={false}
              className="flex min-h-[48px] w-full items-center gap-3 border-b border-border/50 px-3 py-2 text-left transition-colors last:border-0 hover:bg-muted/50"
              onClick={() => p.onSelect(c)}>
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/20 text-xs font-bold text-primary" aria-hidden="true">{c.name.charAt(0).toUpperCase()}</div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{c.name}</p>
                <p className="text-xs text-muted-foreground">{c.phone ?? ""}{c.cpf ? ` · ${c.cpf}` : ""}</p>
              </div>
            </button>
          ))}
        </div>
      )}
      <Button type="button" aria-expanded={p.showNew} className="h-11 w-full gap-2 border border-dashed bg-transparent text-xs text-foreground hover:bg-muted" onClick={p.onToggleNew}>
        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" /> Cadastrar novo cliente
      </Button>
      {p.showNew && (
        <div className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-3">
          <p className="text-xs font-semibold text-primary">Novo Cliente</p>
          <div className="space-y-1.5">
            <Label htmlFor="nc-name" className="text-xs">Nome *</Label>
            <Input id="nc-name" value={p.newForm.name} onChange={set("name")} placeholder="Nome completo" className={hs} maxLength={120} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="nc-phone" className="text-xs">Telefone</Label>
              <Input id="nc-phone" type="tel" inputMode="tel" value={p.newForm.phone} onChange={set("phone")} placeholder="(87) 99999-9999" className={hs} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nc-cpf" className="text-xs">CPF</Label>
              <Input id="nc-cpf" inputMode="numeric" value={p.newForm.cpf} onChange={set("cpf")} placeholder="000.000.000-00" className={hs} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nc-address" className="text-xs">Endereço</Label>
            <Input id="nc-address" value={p.newForm.address} onChange={set("address")} placeholder="Rua, número, bairro..." className={hs} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="nc-email" className="text-xs">E-mail</Label>
              <Input id="nc-email" type="email" value={p.newForm.email} onChange={set("email")} placeholder="email@exemplo.com" className={hs} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nc-birth" className="text-xs">Data de Nascimento</Label>
              <Input id="nc-birth" type="date" value={p.newForm.birth} onChange={set("birth")} className={hs} />
            </div>
          </div>
          <Button type="button" className="h-11 w-full" onClick={p.onCreate} disabled={p.creating || !canCreateCustomer(p.newForm.name)}>
            {p.creating ? "Salvando..." : "Salvar e Selecionar"}
          </Button>
        </div>
      )}
    </div>
  );
}
