// Avaliação do aparelho da troca (simulador) dentro do card da venda: o valor vem da avaliação, não é digitado.
import { lazy, Suspense } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { TrocaContext } from "@/modules/troca/hooks/context";
import { trocaIsManager } from "@/modules/troca/lib/access";
import type { CustomerRow } from "@/modules/troca/api/db";
import type { TradeInHandoff } from "@/lib/tradeinHandoff";

const SimuladorPage = lazy(() => import("@/modules/troca/pages/SimuladorPage"));

export function TradeInEvaluationDialog({ open, onOpenChange, storeId, customer, onPicked }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  storeId: string | null | undefined;
  customer: { id: string; name: string; phone?: string | null; cpf?: string | null; address?: string | null; email?: string | null } | null;
  onPicked: (tradeIn: TradeInHandoff) => void;
}) {
  const { user, userRole } = useAuth();
  const row: CustomerRow | null = customer
    ? { id: customer.id, name: customer.name, phone: customer.phone ?? null, cpf: customer.cpf ?? null, address: customer.address ?? null, email: customer.email ?? null }
    : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">Avaliar aparelho da troca</DialogTitle>
          <DialogDescription>Escolha o modelo e responda as perguntas. O valor da troca sai desta avaliação.</DialogDescription>
        </DialogHeader>
        {open && storeId ? (
          <TrocaContext.Provider value={{ storeId, storeLabel: "Loja", isManager: trocaIsManager(userRole), userId: user?.id ?? null }}>
            <Suspense fallback={<p className="p-6 text-center text-sm text-muted-foreground" role="status">Carregando simulador…</p>}>
              <SimuladorPage embedded={{ customer: row, onUseInSale: (t) => { onPicked(t); onOpenChange(false); } }} />
            </Suspense>
          </TrocaContext.Provider>
        ) : open ? <p className="p-6 text-center text-sm text-muted-foreground">Escolha o aparelho da venda antes de avaliar a troca.</p> : null}
      </DialogContent>
    </Dialog>
  );
}
