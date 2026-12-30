import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, exportCaixaPDF, exportCSV } from "./relatorioPdf";
import { Filters, ExportBtns } from "./types";

export interface CaixaTabProps {
  filterProps: any;
  caixaData: any[];
  caixaStats: any;
  currentPeriodLabel: string;
  currentStoreName: string;
}

// Colunas escondidas no celular (a tabela inteira aparece de sm para cima).
const MOBILE_HIDDEN_COLS = new Set(["Abertura", "Esperado", "Motivo"]);

export const CaixaTab: React.FC<CaixaTabProps> = ({
  filterProps,
  caixaData,
  caixaStats,
  currentPeriodLabel,
  currentStoreName,
}) => {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Filters {...filterProps} />
        <ExportBtns
          onCSV={() => exportCSV(caixaData, "caixa.csv")}
          onPDF={() => exportCaixaPDF(caixaData, caixaStats, currentPeriodLabel, currentStoreName)}
        />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Total Caixas", value: String(caixaStats.total ?? 0), color: "" },
          { label: "Fechados", value: String(caixaStats.fechados ?? 0), color: "text-primary" },
          { label: "Abertos", value: String(caixaStats.abertos ?? 0), color: "text-yellow-500" },
          {
            label: "Total Diferenca",
            value: formatCurrency(Math.abs(caixaStats.totalDiferenca ?? 0)),
            color: (caixaStats.totalDiferenca ?? 0) === 0 ? "text-primary" : "text-destructive",
          },
        ].map((k) => (
          <Card key={k.label} className="border-border/50">
            <CardContent className="p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wide">{k.label}</p>
              <p className={"font-display text-xl font-bold mt-1 " + k.color}>{k.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="border-border/50">
        <CardHeader className="pb-2">
          <CardTitle className="font-display text-sm">Historico de Caixas</CardTitle>
        </CardHeader>
        <CardContent>
          {caixaData.length > 0 ? (
            <>
            <ul className="space-y-2 sm:hidden">
              {caixaData.map((r: any, i: number) => (
                <li key={i} className="rounded-lg border border-border/50 bg-muted/20 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{r.loja}</p>
                      <p className="text-xs text-muted-foreground">{r.data}</p>
                    </div>
                    <Badge
                      variant="outline"
                      className={
                        "shrink-0 text-[10px] " +
                        (r.status === "Aberto"
                          ? "border-yellow-500/30 text-yellow-500"
                          : "border-primary/30 text-primary")
                      }
                    >
                      {r.status}
                    </Badge>
                  </div>
                  <dl className="mt-2 grid grid-cols-3 gap-2 border-t border-border/40 pt-2 text-[11px]">
                    <div>
                      <dt className="text-muted-foreground">Abertura</dt>
                      <dd className="font-mono">{formatCurrency(r.abertura)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Fechamento</dt>
                      <dd className="font-mono">{r.status === "Fechado" ? formatCurrency(r.fechamento) : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Diferença</dt>
                      <dd
                        className={
                          "font-mono font-bold " + (Math.abs(r.diferenca) > 5 ? "text-destructive" : "text-primary")
                        }
                      >
                        {r.status === "Fechado" ? formatCurrency(r.diferenca) : "—"}
                      </dd>
                    </div>
                  </dl>
                  {r.motivo && <p className="mt-2 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">Motivo: {r.motivo}</p>}
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    {["Data", "Loja", "Status", "Abertura", "Fechamento", "Esperado", "Diferenca", "Motivo"].map(
                      (h) => (
                        <th key={h} className={`text-left py-2 px-2 font-medium whitespace-nowrap${MOBILE_HIDDEN_COLS.has(h) ? " hidden sm:table-cell" : ""}`}>
                          {h}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody>
                  {caixaData.map((r: any, i: number) => (
                    <tr key={i} className="border-b border-border/30 hover:bg-muted/30">
                      <td className="py-2 px-2 whitespace-nowrap">{r.data}</td>
                      <td className="py-2 px-2">{r.loja}</td>
                      <td className="py-2 px-2">
                        <Badge
                          variant="outline"
                          className={
                            "text-[10px] " +
                            (r.status === "Aberto"
                              ? "text-yellow-500 border-yellow-500/30"
                              : "text-primary border-primary/30")
                          }
                        >
                          {r.status}
                        </Badge>
                      </td>
                      <td className="hidden sm:table-cell py-2 px-2 whitespace-nowrap">{formatCurrency(r.abertura)}</td>
                      <td className="py-2 px-2 whitespace-nowrap">
                        {r.status === "Fechado" ? formatCurrency(r.fechamento) : "—"}
                      </td>
                      <td className="hidden sm:table-cell py-2 px-2 whitespace-nowrap">
                        {r.status === "Fechado" ? formatCurrency(r.esperado) : "—"}
                      </td>
                      <td
                        className={
                          "py-2 px-2 whitespace-nowrap font-bold " +
                          (Math.abs(r.diferenca) > 5 ? "text-destructive" : "text-primary")
                        }
                      >
                        {r.status === "Fechado" ? formatCurrency(r.diferenca) : "—"}
                      </td>
                      <td className="hidden sm:table-cell py-2 px-2 text-muted-foreground">{r.motivo || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground text-center py-8">Nenhum caixa no periodo</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
