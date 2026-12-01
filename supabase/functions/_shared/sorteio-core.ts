// Parte pura da integração com a plataforma de sorteio (sem rede nem banco), testada no Vitest.
/* eslint-disable @typescript-eslint/no-explicit-any -- payload jsonb da fila */

export const MOTIVO_PADRAO = "Cancelada no Cell Pro 360";
export const TENTATIVAS_PARADO = 99;
export const ERRO_MAX = 500;

export interface ItemFila {
  id: number;
  evento: "venda.finalizada" | "venda.cancelada";
  id_externo: string;
  payload: any;
  tentativas: number;
}

/**
 * Corpo exatamente no formato do contrato, com as chaves sempre na mesma ordem.
 * A assinatura é feita sobre esta string, e é esta string que vai no POST.
 */
export function montarCorpo(item: ItemFila, motivo?: string | null): string {
  const p = item.payload ?? {};
  if (item.evento === "venda.cancelada") {
    return JSON.stringify({
      evento: "venda.cancelada",
      id_externo: item.id_externo,
      motivo: (motivo ?? p.motivo ?? "").trim() || MOTIVO_PADRAO,
    });
  }
  return JSON.stringify({
    evento: "venda.finalizada",
    id_externo: item.id_externo,
    valor_centavos: Math.round(Number(p.valor_centavos ?? 0)),
    data_venda: String(p.data_venda ?? ""),
    referencia: String(p.referencia ?? ""),
    cliente: {
      nome: p.cliente?.nome ?? null,
      telefone: p.cliente?.telefone ?? null,
    },
  });
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** X-Sorteio-Assinatura: hex de HMAC-SHA256(segredo, "<timestamp>.<corpo>"). */
export async function assinar(segredo: string, timestamp: string, corpo: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${corpo}`)));
}

/** Segundos unix (o servidor do sorteio aceita até 5 min de diferença). */
export const timestampAgora = (nowMs = Date.now()) => String(Math.floor(nowMs / 1000));

export type Resultado =
  | { tipo: "enviado" }
  | { tipo: "parar"; erro: string }
  | { tipo: "tentar_de_novo"; erro: string; esperarMin: number };

/** Espera até a próxima tentativa: 2^tentativas minutos, no máximo 60. */
export const esperaMinutos = (tentativas: number) => Math.min(2 ** Math.max(1, tentativas), 60);

const corta = (s: string) => (s.length > ERRO_MAX ? `${s.slice(0, ERRO_MAX)}…` : s);

/**
 * 2xx → enviado. 400 → dado recusado, não adianta repetir. Resto (401, 404, 429, 5xx) e falha de rede → tenta de novo.
 * `tentativas` já é o número desta tentativa (a fila soma 1 ao pegar o item).
 */
export function classificar(status: number | null, corpoResposta: string, tentativas: number): Resultado {
  if (status !== null && status >= 200 && status < 300) return { tipo: "enviado" };
  const detalhe = corta(corpoResposta.trim());
  if (status === 400) return { tipo: "parar", erro: `HTTP 400: ${detalhe || "recusado"}` };
  const erro = status === null ? `Falha de rede: ${detalhe}` : `HTTP ${status}${detalhe ? `: ${detalhe}` : ""}`;
  return { tipo: "tentar_de_novo", erro, esperarMin: esperaMinutos(tentativas) };
}
