import { useMemo, useState } from "react";
import { Check, ChevronDown, ClipboardCopy, MessageCircle, Search, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  arrivalMessage, buyListText, CATEGORY_LABEL, countByStatus, groupRequests, NEXT_STEP, normItem, STATUS_LABEL,
  STATUS_ORDER, whatsappLink, type OrderRequest, type OrderStatus,
} from "../lib/pedidos";

interface Props {
  rows: OrderRequest[];
  storeNames: Map<string, string>;
  showStore: boolean;
  canDelete: (r: OrderRequest) => boolean;
  busy: boolean;
  onStatus: (ids: string[], status: OrderStatus) => void;
  onDelete: (r: OrderRequest) => void;
  onCopyBuyList: (text: string) => void;
}

const card = "glass rounded-2xl border border-border/50 bg-card/70";
const dateFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });

export function RequestList({ rows, storeNames, showStore, canDelete, busy, onStatus, onDelete, onCopyBuyList }: Props) {
  const [status, setStatus] = useState<OrderStatus>("pending");
  const [mode, setMode] = useState<"produto" | "pedido">("produto");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());

  const counts = useMemo(() => countByStatus(rows), [rows]);
  const filtered = useMemo(() => {
    const q = normItem(query);
    return rows.filter((r) => r.status === status && (!q || normItem(`${r.item}${r.customer_name ?? ""}`).includes(q)));
  }, [rows, status, query]);
  const groups = useMemo(() => groupRequests(filtered), [filtered]);
  const buyText = useMemo(() => buyListText(rows), [rows]);

  const toggle = (k: string) => setOpen((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Situação dos pedidos" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {STATUS_ORDER.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={status === s} onClick={() => setStatus(s)}
            className={cn("flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
              status === s ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/60 text-muted-foreground hover:bg-muted/50")}>
            {STATUS_LABEL[s]}
            <span className={cn("rounded-full px-1.5 text-xs font-bold", status === s ? "bg-primary-foreground/20" : "bg-muted")}>{counts[s]}</span>
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar produto ou cliente" aria-label="Buscar produto ou cliente" className="h-11 pl-9 text-base" />
        </div>
        <div role="group" aria-label="Como mostrar" className="flex rounded-lg border border-border bg-card/60 p-0.5">
          {(["produto", "pedido"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
              className={cn("min-h-[40px] rounded-md px-3 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
              {m === "produto" ? "Por produto" : "Por pedido"}
            </button>
          ))}
        </div>
      </div>

      {status === "pending" && buyText && (
        <Button type="button" variant="outline" className="h-11 w-full gap-2" onClick={() => onCopyBuyList(buyText)}>
          <ClipboardCopy className="h-4 w-4" aria-hidden="true" /> Copiar lista de compra
        </Button>
      )}

      {groups.length === 0 && (
        <div className={cn(card, "px-4 py-10 text-center text-sm text-muted-foreground")}>
          {rows.length === 0 ? "Nenhum pedido registrado ainda. Use a aba Registrar quando um cliente procurar algo que não temos." : `Nenhum pedido em "${STATUS_LABEL[status]}".`}
        </div>
      )}

      {mode === "produto" ? groups.map((g) => {
        const isOpen = open.has(g.key);
        const ids = g.rows.map((r) => r.id);
        const next = NEXT_STEP[status];
        return (
          <section key={g.key} className={card}>
            <button type="button" onClick={() => toggle(g.key)} aria-expanded={isOpen}
              className="flex min-h-[64px] w-full items-center gap-3 p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              <span className="grid h-11 min-w-[44px] place-items-center rounded-xl bg-primary/15 px-2 text-lg font-bold text-primary" aria-label={`${g.totalQty} unidades`}>{g.totalQty}x</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{g.item}</span>
                <span className="text-xs text-muted-foreground">{CATEGORY_LABEL[g.category]} · {g.rows.length} {g.rows.length === 1 ? "pedido" : "pedidos"}</span>
              </span>
              <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", isOpen && "rotate-180")} aria-hidden="true" />
            </button>
            {isOpen && (
              <div className="space-y-2 border-t border-border/40 p-3">
                {next && g.rows.length > 1 && (
                  <Button type="button" size="sm" className="h-10 w-full" disabled={busy} onClick={() => onStatus(ids, next.to)}>{next.label}: todos ({g.rows.length})</Button>
                )}
                {g.rows.map((r) => <RequestRow key={r.id} r={r} storeNames={storeNames} showStore={showStore} canDelete={canDelete(r)} busy={busy} onStatus={onStatus} onDelete={onDelete} />)}
              </div>
            )}
          </section>
        );
      }) : filtered.map((r) => (
        <div key={r.id} className={cn(card, "space-y-2 p-3")}>
          <p className="font-semibold">{r.quantity}x {r.item}</p>
          <RequestRow r={r} storeNames={storeNames} showStore={showStore} canDelete={canDelete(r)} busy={busy} onStatus={onStatus} onDelete={onDelete} bare />
        </div>
      ))}
    </div>
  );
}

function RequestRow({ r, storeNames, showStore, canDelete, busy, onStatus, onDelete, bare }: {
  r: OrderRequest; storeNames: Map<string, string>; showStore: boolean; canDelete: boolean; busy: boolean; bare?: boolean;
  onStatus: (ids: string[], status: OrderStatus) => void; onDelete: (r: OrderRequest) => void;
}) {
  const next = NEXT_STEP[r.status];
  const storeName = storeNames.get(r.store_id) ?? "loja";
  const wa = r.status === "arrived" && r.notify_customer ? whatsappLink(r.customer_phone, arrivalMessage(r.customer_name, r.item, storeName)) : null;
  return (
    <div className={cn("space-y-2 text-sm", !bare && "rounded-xl border border-border/40 bg-background/40 p-3")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {!bare && <span className="font-semibold">{r.quantity}x</span>}
        <span>{r.customer_name || <span className="text-muted-foreground">Cliente não informado</span>}</span>
        {r.customer_phone && <span className="text-muted-foreground">{r.customer_phone}</span>}
        <span className="ml-auto text-xs text-muted-foreground">{dateFmt.format(new Date(r.created_at))}{showStore ? ` · ${storeName}` : ""}</span>
      </div>
      {r.notes && <p className="text-muted-foreground">{r.notes}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{STATUS_LABEL[r.status]}</Badge>
        {!r.notify_customer && <Badge variant="secondary">Não avisar</Badge>}
        <span className="flex-1" />
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            <MessageCircle className="h-4 w-4" aria-hidden="true" /> Avisar no WhatsApp
          </a>
        )}
        {next && (
          <Button type="button" size="sm" className="h-11 gap-1.5" disabled={busy} onClick={() => onStatus([r.id], next.to)}>
            <Check className="h-4 w-4" aria-hidden="true" /> {next.label}
          </Button>
        )}
        {r.status !== "cancelled" && r.status !== "notified" && (
          <Button type="button" size="sm" variant="ghost" className="h-11 gap-1.5 text-muted-foreground" disabled={busy} onClick={() => onStatus([r.id], "cancelled")} aria-label="Cancelar pedido">
            <X className="h-4 w-4" aria-hidden="true" /> Cancelar
          </Button>
        )}
        {canDelete && (
          <Button type="button" size="icon" variant="ghost" className="h-11 w-11 text-destructive" disabled={busy} onClick={() => onDelete(r)} aria-label="Apagar pedido">
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
