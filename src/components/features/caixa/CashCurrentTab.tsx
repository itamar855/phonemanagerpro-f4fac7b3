import React from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Wallet,
  Trash2,
  Clock,
  Unlock,
} from "lucide-react";
import {
  CashEntry,
  CashRegister,
  paymentLabels,
  formatCurrency,
  getMistoLabel,
} from "./types";
import type { useAuth } from "@/contexts/AuthContext";

// Aba "Caixa Atual": saldos, lançamentos e botões de ação.
interface CashCurrentTabProps {
  activeStoreId: ReturnType<typeof useAuth>["activeStoreId"];
  userRole: ReturnType<typeof useAuth>["userRole"];
  currentRegister: CashRegister | null;
  entries: CashEntry[];
  expectedCash: number;
  totalPix: number;
  totalCard: number;
  totalTotal: number;
  pendingCount: number;
  isBlind: boolean;
  openEntryDetail: (entry: CashEntry) => void;
  setBlockCloseDialog: (open: boolean) => void;
  setCloseDialog: (open: boolean) => void;
  setEntryDialog: (open: boolean) => void;
  setSangriaDialog: (open: boolean) => void;
  setOpenDialog: (open: boolean) => void;
  setJustDialogOpened: (value: boolean) => void;
  setJustification: (value: string) => void;
  setPendingAction: (action: { type: "delete" | "unconfirm" | "reopen"; id: string } | null) => void;
}

export const CashCurrentTab: React.FC<CashCurrentTabProps> = ({
  activeStoreId,
  currentRegister,
  entries,
  expectedCash,
  isBlind,
  openEntryDetail,
  pendingCount,
  setBlockCloseDialog,
  setCloseDialog,
  setEntryDialog,
  setJustDialogOpened,
  setJustification,
  setOpenDialog,
  setPendingAction,
  setSangriaDialog,
  totalCard,
  totalPix,
  totalTotal,
  userRole,
}) => (
  <>
    {!currentRegister ? (
      <Card className="border-dashed border-border/50">
        <CardContent className="flex flex-col items-center justify-center py-16 text-muted-foreground gap-4">
          <div className="h-16 w-16 rounded-full bg-muted flex items-center justify-center">
            <Wallet className="h-8 w-8 text-muted-foreground opacity-50" />
          </div>
          <div className="text-center">
            <p className="font-semibold">Caixa fechado</p>
            <p className="text-xs text-muted-foreground mt-1">Abra o caixa para começar a registrar lançamentos</p>
          </div>
          {pendingCount > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-orange-500/30 bg-orange-500/10 px-4 py-3 text-sm text-orange-500">
              <Clock className="h-4 w-4 shrink-0" />
              {pendingCount} lançamento(s) pendente(s) aguardando confirmação
            </div>
          )}
          <Button className="gap-2" onClick={() => setOpenDialog(true)} disabled={!activeStoreId || activeStoreId === "all"}>
            <Unlock className="h-4 w-4" /> Abrir Caixa
          </Button>
        </CardContent>
      </Card>
    ) : (
      <>
        {pendingCount > 0 && (
          <div className="flex items-center gap-3 rounded-lg border border-orange-500/30 bg-orange-500/10 px-4 py-3">
            <Clock className="h-4 w-4 text-orange-500 shrink-0" />
            <p className="text-sm text-orange-500 font-medium">{pendingCount} lançamento(s) pendente(s) de confirmação.</p>
          </div>
        )}

        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="p-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <Unlock className="h-5 w-5 text-primary" />
                <div>
                  <p className="font-semibold text-sm text-primary">Caixa Aberto</p>
                  <p className="text-xs text-muted-foreground">Desde {new Date(currentRegister.opened_at).toLocaleString("pt-BR")}</p>
                </div>
              </div>
              <div className="flex gap-2">
                {userRole === "admin" && (
                  <Button className="h-9 text-[11px] bg-transparent border border-yellow-500/30 text-yellow-500 hover:bg-yellow-500/10" onClick={() => setSangriaDialog(true)}>Sangria</Button>
                )}
                <Button className="h-9 text-[11px] bg-transparent border border-border text-foreground hover:bg-muted" onClick={() => setEntryDialog(true)}>Lançamento</Button>
                <Button className="h-9 text-[11px] bg-destructive hover:bg-destructive/90 text-white" onClick={() => {
                  if (pendingCount > 0 && userRole !== "admin") {
                    setBlockCloseDialog(true);
                  } else {
                    setCloseDialog(true);
                  }
                }}>Fechar Caixa</Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: "Fundo Inicial",  value: Number(currentRegister.opening_amount), color: "text-blue-500", visible: true },
            { label: "Saldo Dinheiro", value: expectedCash, color: "text-primary", visible: !isBlind },
            { label: "PIX / Cartão",   value: totalPix + totalCard, color: "text-purple-500", visible: !isBlind },
            { label: "Saldo Total",    value: totalTotal, color: "text-primary font-extrabold", visible: !isBlind },
          ].map(card => (
            <Card key={card.label} className="border-border/50">
              <CardContent className="p-4">
                <p className="text-[11px] text-muted-foreground uppercase">{card.label}</p>
                <p className={`font-display text-lg font-bold mt-1 ${card.visible ? card.color : "text-muted-foreground"}`}>
                  {card.visible ? formatCurrency(card.value) : "******"}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card className="border-border/50">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Lançamentos Recentes ({entries.length})</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {entries.map(entry => (
              <div key={entry.id} className="flex items-center justify-between text-xs border rounded-lg p-2 bg-muted/20 cursor-pointer hover:bg-muted/40 transition-colors" onClick={() => openEntryDetail(entry)}>
                <div className="min-w-0 flex-1 mr-2">
                  <p className="font-medium truncate">{(entry.description || "").replace(/\s*\[MISTO:\{.*?\}\]/, "")}</p>
                  <p className="text-muted-foreground">{entry.payment_method === "misto" ? getMistoLabel(entry.description) : (paymentLabels[entry.payment_method || ""] || "Outro")} · {new Date(entry.created_at).toLocaleTimeString("pt-BR")}</p>
                </div>
                <div className="text-right flex items-center gap-3">
                  <div className="space-y-1">
                    <p className={`font-bold ${["entrada","abertura"].includes(entry.type) ? "text-primary" : "text-destructive"}`}>
                      {["entrada","abertura"].includes(entry.type) ? "+" : "-"}{formatCurrency(Number(entry.amount))}
                    </p>
                    {!entry.confirmed && <Badge className="text-[8px] bg-orange-500/20 text-orange-600">Pendente</Badge>}
                  </div>
                  {userRole === "admin" && (
                    <div className="flex flex-col gap-1">
                      {entry.confirmed && (
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-yellow-500" 
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingAction({ type: "unconfirm", id: entry.id });
                            setJustification("");
                            setJustDialogOpened(true);
                          }}>
                          <Unlock className="h-3 w-3" />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive" 
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingAction({ type: "delete", id: entry.id });
                          setJustification("");
                          setJustDialogOpened(true);
                        }}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </>
    )}
  </>
);
