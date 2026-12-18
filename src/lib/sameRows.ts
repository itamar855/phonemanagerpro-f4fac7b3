/**
 * Diz se duas listas de linhas são "iguais" para o que a tela usa (mesmo tamanho e, na mesma ordem,
 * mesma chave e mesmo rótulo). Serve para só trocar um estado do React quando o conteúdo mudou:
 * trocar por um array novo com o mesmo conteúdo recria memos/callbacks e pode virar loop de busca.
 */
export function sameRows(a: any[] | null | undefined, b: any[] | null | undefined, key: string, label: string): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.[key] !== b[i]?.[key] || a[i]?.[label] !== b[i]?.[label]) return false;
  }
  return true;
}
