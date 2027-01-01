// Completa no Caixa as vendas de pagamento misto (o valor de cada forma vem na marca [MISTO:{...}] da descrição).
// Só olha a loja informada e os últimos 7 dias: uma venda antiga nunca cai no Caixa aberto de hoje.
/* eslint-disable @typescript-eslint/no-explicit-any */
export const MISTO_WINDOW_DAYS = 7;

export interface MistoResult { inserted: number; failed: string[] }

export async function reconcileMistoSales(
  db: { from: (t: string) => any },
  opts: { storeId: string; now?: Date },
): Promise<MistoResult> {
  const out: MistoResult = { inserted: 0, failed: [] };
  const since = new Date((opts.now ?? new Date()).getTime() - MISTO_WINDOW_DAYS * 86_400_000).toISOString();

  const { data: txs } = await db.from("transactions").select("*")
    .eq("type", "sale").eq("store_id", opts.storeId).like("description", "%[MISTO:%").gte("created_at", since);
  if (!txs || txs.length === 0) return out;

  const { data: regs } = await db.from("cash_registers").select("id").eq("store_id", opts.storeId).eq("status", "open").limit(1);
  if (!regs || regs.length === 0) return out;
  const regId = regs[0].id;

  for (const tx of txs) {
    const match = String(tx.description).match(/\[MISTO:(\{.*\})\]/);
    if (!match) continue;
    let parsed: { dinheiro?: number; pix?: number; cartao_credito?: number };
    try { parsed = JSON.parse(match[1]); } catch { continue; }
    const cleanDesc = String(tx.description).replace(/\[MISTO:.*\]/, "").trim();

    const { data: already } = await db.from("cash_entries").select("id").eq("store_id", opts.storeId).like("description", `${cleanDesc}%`).limit(1);
    if (already && already.length > 0) continue;

    const base = { cash_register_id: regId, store_id: opts.storeId, type: "entrada", confirmed: false, created_by: tx.created_by, created_at: tx.created_at };
    const rows: any[] = [];
    if ((parsed.dinheiro ?? 0) > 0) rows.push({ ...base, payment_method: "dinheiro", amount: parsed.dinheiro, description: `${cleanDesc} (Parte em Dinheiro)` });
    if ((parsed.pix ?? 0) > 0) rows.push({ ...base, payment_method: "pix", amount: parsed.pix, description: `${cleanDesc} (Parte em PIX)` });
    if ((parsed.cartao_credito ?? 0) > 0) rows.push({ ...base, payment_method: "cartao_credito", amount: parsed.cartao_credito, description: `${cleanDesc} (Parte em Cartão)` });
    if (rows.length === 0) continue;

    // uma inserção só: entram todas as partes da venda ou nenhuma
    const { error } = await db.from("cash_entries").insert(rows);
    if (error) out.failed.push(cleanDesc);
    else out.inserted += rows.length;
  }
  return out;
}
