import { useId, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { CATEGORY_LABEL, type OrderCategory } from "../lib/pedidos";
import type { NewRequest } from "../api/pedidos";

const CATEGORIES = Object.keys(CATEGORY_LABEL) as OrderCategory[];

interface Props {
  stores: { id: string; name: string }[];
  /** loja ativa; null quando o dono está em "Todas as lojas" (aí escolhe a loja no formulário) */
  defaultStoreId: string | null;
  suggestions: string[];
  saving: boolean;
  onSubmit: (input: NewRequest) => Promise<void>;
}

export function RequestForm({ stores, defaultStoreId, suggestions, saving, onSubmit }: Props) {
  const listId = useId();
  const [storeId, setStoreId] = useState<string>(defaultStoreId ?? "");
  const [item, setItem] = useState("");
  const [category, setCategory] = useState<OrderCategory>("aparelho");
  const [quantity, setQuantity] = useState(1);
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [notify, setNotify] = useState(true);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  const effectiveStore = defaultStoreId ?? storeId;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (item.trim().length < 2) { setError("Escreva o que o cliente procurou."); return; }
    if (!effectiveStore) { setError("Escolha a loja."); return; }
    setError("");
    await onSubmit({
      store_id: effectiveStore,
      item: item.trim(),
      category,
      quantity,
      customer_name: customer.trim() || null,
      customer_phone: phone.trim() || null,
      notify_customer: notify,
      notes: notes.trim() || null,
    });
    // fica na mesma categoria e loja: a menina costuma registrar vários seguidos
    setItem(""); setQuantity(1); setCustomer(""); setPhone(""); setNotes(""); setNotify(true);
  }

  return (
    <form onSubmit={submit} className="glass space-y-4 rounded-2xl border border-border/50 bg-card/70 p-4" aria-label="Registrar pedido">
      {defaultStoreId === null && (
        <div className="space-y-1.5">
          <Label htmlFor="ped-store">Loja</Label>
          <select id="ped-store" value={storeId} onChange={(e) => setStoreId(e.target.value)}
            className="h-12 w-full rounded-md border border-input bg-background px-3 text-base">
            <option value="">Escolha a loja</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="ped-item">O que o cliente procurou?</Label>
        <Input id="ped-item" value={item} onChange={(e) => setItem(e.target.value)} list={listId} maxLength={200}
          placeholder="Ex.: iPhone 13 128GB preto, capa S23, carregador 20W" className="h-12 text-base" autoComplete="off" />
        <datalist id={listId}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
      </div>

      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Tipo</legend>
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Tipo">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={category === c} onClick={() => setCategory(c)}
              className={cn("min-h-[44px] rounded-lg border px-1 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
                category === c ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/60 text-muted-foreground hover:bg-muted/50")}>
              {CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <Label id="ped-qty-label">Quantidade</Label>
        <div className="flex items-center gap-3" role="group" aria-labelledby="ped-qty-label">
          <Button type="button" variant="outline" size="icon" className="h-12 w-12" aria-label="Diminuir quantidade" disabled={quantity <= 1} onClick={() => setQuantity((q) => Math.max(1, q - 1))}><Minus className="h-5 w-5" /></Button>
          <output className="min-w-[3ch] text-center text-xl font-bold" aria-live="polite">{quantity}</output>
          <Button type="button" variant="outline" size="icon" className="h-12 w-12" aria-label="Aumentar quantidade" disabled={quantity >= 99} onClick={() => setQuantity((q) => Math.min(99, q + 1))}><Plus className="h-5 w-5" /></Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ped-cli">Nome do cliente <span className="font-normal text-muted-foreground">(opcional)</span></Label>
          <Input id="ped-cli" value={customer} onChange={(e) => setCustomer(e.target.value)} maxLength={120} className="h-12 text-base" autoComplete="off" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ped-tel">WhatsApp <span className="font-normal text-muted-foreground">(opcional)</span></Label>
          <Input id="ped-tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} inputMode="tel" placeholder="(11) 90000-0000" className="h-12 text-base" autoComplete="off" />
        </div>
      </div>

      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
        <Checkbox checked={notify} onCheckedChange={(v) => setNotify(v === true)} className="h-5 w-5" />
        Avisar o cliente quando chegar
      </label>

      <div className="space-y-1.5">
        <Label htmlFor="ped-obs">Observação <span className="font-normal text-muted-foreground">(cor, preço que o cliente topa, prazo...)</span></Label>
        <Textarea id="ped-obs" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} className="text-base" />
      </div>

      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}

      <Button type="submit" className="h-14 w-full text-base" disabled={saving}>{saving ? "Salvando..." : "Registrar pedido"}</Button>
    </form>
  );
}
