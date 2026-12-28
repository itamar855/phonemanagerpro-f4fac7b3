// Agrupa itens do menu lateral em pastas (Financeiro, Config.). Puro, sem React.
export interface NavItemBase { label: string; path: string; group?: string }
export type NavNode<T extends NavItemBase> =
  | { kind: "item"; item: T }
  | { kind: "group"; id: string; children: T[] };

/** Mantém a ordem original: a pasta aparece onde está o primeiro item dela; pasta sem item visível não aparece. */
export function groupNav<T extends NavItemBase>(items: T[]): NavNode<T>[] {
  const out: NavNode<T>[] = [];
  const seen = new Map<string, Extract<NavNode<T>, { kind: "group" }>>();
  for (const item of items) {
    if (!item.group) { out.push({ kind: "item", item }); continue; }
    let g = seen.get(item.group);
    if (!g) { g = { kind: "group", id: item.group, children: [] }; seen.set(item.group, g); out.push(g); }
    g.children.push(item);
  }
  return out;
}

export const GROUP_LABEL: Record<string, string> = { financeiro: "Financeiro", config: "Config." };
