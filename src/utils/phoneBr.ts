// Telefone brasileiro fora do CRM (o CRM tem o seu em modules/crm/lib/phone.ts, que só carrega na rota /crm).
// Mesma regra de public.sorteio_fone: só dígitos, sem 55 e sem 0 na frente; DDD + número (10 ou 11 dígitos).

/** "(87) 99999-8888" / "+55 87 99999-8888" → "87999998888"; inválido → null. */
export function normalizePhoneBr(input: string | null | undefined): string | null {
  let n = String(input ?? "").replace(/\D/g, "");
  if ((n.length === 12 || n.length === 13) && n.startsWith("55")) n = n.slice(2);
  else if ((n.length === 11 || n.length === 12) && n.startsWith("0")) n = n.replace(/^0+/, "");
  return (n.length === 10 || n.length === 11) && !n.startsWith("0") ? n : null;
}

/** "87999998888" → "(87) 99999-8888". */
export function formatPhoneBr(input: string | null | undefined): string {
  const n = normalizePhoneBr(input);
  if (!n) return String(input ?? "");
  const rest = n.slice(2);
  const cut = rest.length === 9 ? 5 : 4;
  return `(${n.slice(0, 2)}) ${rest.slice(0, cut)}-${rest.slice(cut)}`;
}
