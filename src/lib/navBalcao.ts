// Menu do Balcão: quem enxerga o Balcão como tela principal de atendimento e como o item do menu fica ativo.

/**
 * Chave da virada. false = a equipe só vê o Balcão se tiver a permissão "balcao" (liberada pessoa a pessoa, em Equipe).
 * Quando o dono aprovar, mudar para true: quem tem a permissão "vendas" também passa a ver o Balcão.
 */
export const BALCAO_PARA_EQUIPE = false;

export const PDV_PATH = "/vendas?pdv=1";

export function balcaoIsMain(role: string | null | undefined, permissions: Record<string, boolean> | null | undefined, flag = BALCAO_PARA_EQUIPE): boolean {
  if (role === "admin" || role === "dono") return true;
  if (permissions?.balcao === true) return true;
  return flag && permissions?.vendas === true;
}

/** Item ativo: rota exata, subrota de módulos com navegação própria, ou rota com ?query igual à da barra de endereço. */
export function isNavActive(pathname: string, search: string, path: string, pdvItemShown = false): boolean {
  const [p, query] = path.split("?");
  if (query) return pathname === p && new URLSearchParams(search).get(query.split("=")[0]) === query.split("=")[1];
  if (p === "/vendas" && pdvItemShown && new URLSearchParams(search).get("pdv") === "1") return false;
  return pathname === p || ((p === "/crm" || p === "/troca" || p === "/balcao") && pathname.startsWith(`${p}/`));
}
