import React from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Eye } from "lucide-react";
import { CashRegister, formatCurrency } from "./types";
import type { useAuth } from "@/contexts/AuthContext";

// Aba "Histórico (Admin)": caixas fechados.
interface CashHistoryTabProps {
  userRole: ReturnType<typeof useAuth>["userRole"];
  historyLoading: boolean;
  registersHistory: CashRegister[];
  openViewDialog: (register: CashRegister) => void;
  setJustDialogOpened: (value: boolean) => void;
  setJustification: (value: string) => void;
  setPendingAction: (action: { type: "delete" | "unconfirm" | "reopen"; id: string } | null) => void;
}

export const CashHistoryTab: React.FC<CashHistoryTabProps> = ({
  historyLoading,
  openViewDialog,
  registersHistory,
  setJustDialogOpened,
  setJustification,
  setPendingAction,
  userRole,
}) => (
  <>
    <Card className="border-border/50">
      <CardHeader><CardTitle className="text-sm">Histórico de Fechamentos (Admin)</CardTitle></CardHeader>
      <CardContent>
        {historyLoading ? <p className="text-center py-4">Carregando...</p> : (
          <>
          <ul className="space-y-2 sm:hidden">
            {registersHistory.map(reg => (
              <li key={reg.id} className="rounded-lg border border-border/50 bg-muted/20 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{new Date(reg.opened_at).toLocaleDateString("pt-BR")}</p>
                    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {reg.stores?.name || "—"} · {reg.profiles?.display_name || "—"}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-bold">{formatCurrency(Number(reg.closing_amount))}</p>
                    <p className={`text-xs ${Math.abs(reg.difference || 0) < 0.1 ? "text-primary" : "text-destructive"}`}>
                      Diferença {formatCurrency(reg.difference || 0)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="outline" className="h-11 gap-1.5 px-3 text-xs" onClick={() => openViewDialog(reg)}>
                    <Eye className="h-3.5 w-3.5" /> Visualizar
                  </Button>
                  {userRole === "admin" && (
                    <Button
                      className="h-11 px-3 text-xs"
                      onClick={() => {
                        setPendingAction({ type: "reopen", id: reg.id });
                        setJustification("");
                        setJustDialogOpened(true);
                      }}
                    >
                      Reabrir
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-xs text-left">
              <thead className="border-b">
                <tr>
                  <th className="py-2">Data</th>
                  <th className="py-2 hidden sm:table-cell">Loja</th>
                  <th className="py-2 hidden sm:table-cell">Vendedor</th>
                  <th className="py-2 text-right">Fechamento</th>
                  <th className="py-2 text-right">Diferença</th>
                  <th className="py-2 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {registersHistory.map(reg => (
                  <tr key={reg.id}>
                    <td className="py-2">{new Date(reg.opened_at).toLocaleDateString("pt-BR")}</td>
                    <td className="py-2 hidden sm:table-cell">
                      <Badge variant="outline" className="text-[9px] py-0 h-4">{reg.stores?.name || "—"}</Badge>
                    </td>
                    <td className="py-2 font-medium hidden sm:table-cell">{reg.profiles?.display_name || "—"}</td>
                    <td className="py-2 text-right font-bold">{formatCurrency(Number(reg.closing_amount))}</td>
                    <td className={`py-2 text-right ${Math.abs(reg.difference || 0) < 0.1 ? "text-primary" : "text-destructive"}`}>
                      {formatCurrency(reg.difference || 0)}
                    </td>
                    <td className="py-2 text-center flex flex-wrap items-center justify-center gap-2">
                      <Button variant="outline" className="h-9 px-3 text-xs gap-1 sm:h-6 sm:px-2 sm:text-[9px]"
                        onClick={() => openViewDialog(reg)}>
                        <Eye className="h-3 w-3" /> Visualizar
                      </Button>
                      {userRole === "admin" && (
                        <Button className="h-9 text-xs sm:h-6 sm:text-[9px]" 
                          onClick={() => {
                            setPendingAction({ type: "reopen", id: reg.id });
                            setJustification("");
                            setJustDialogOpened(true);
                          }}>
                          Reabrir
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </CardContent>
    </Card>
  </>
);
