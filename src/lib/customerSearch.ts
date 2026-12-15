// Busca de cliente compartilhada (Nova Venda e simulador de troca).

export interface SearchableCustomer {
  id: string;
  name: string;
  phone?: string | null;
  cpf?: string | null;
}

const onlyDigits = (s: string) => s.replace(/\D/g, "");

/** Nome, telefone ou CPF. A busca só começa com 2 caracteres. Telefone e CPF casam com ou sem pontuação. */
export function searchCustomers<T extends SearchableCustomer>(list: T[], query: string, limit = 5): T[] {
  const raw = query.trim();
  if (raw.length < 2) return [];
  const q = raw.toLowerCase();
  const d = onlyDigits(raw);
  return list
    .filter((c) =>
      c.name.toLowerCase().includes(q) ||
      (c.phone ? c.phone.includes(raw) || (d.length >= 3 && onlyDigits(c.phone).includes(d)) : false) ||
      (c.cpf ? c.cpf.includes(raw) || (d.length >= 3 && onlyDigits(c.cpf).includes(d)) : false),
    )
    .slice(0, limit);
}

/** Cadastro novo precisa só do nome. */
export const canCreateCustomer = (name: string) => name.trim().length >= 2;
