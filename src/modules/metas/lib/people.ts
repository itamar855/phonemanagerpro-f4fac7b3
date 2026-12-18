// Identidade visual de cada pessoa nas telas de Metas: iniciais, cor do avatar e selo do cargo.

export const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

const AVATAR_TONES = [
  "bg-sky-500/15 text-sky-700 ring-sky-500/40 dark:text-sky-300",
  "bg-violet-500/15 text-violet-700 ring-violet-500/40 dark:text-violet-300",
  "bg-emerald-500/15 text-emerald-700 ring-emerald-500/40 dark:text-emerald-300",
  "bg-amber-500/15 text-amber-700 ring-amber-500/40 dark:text-amber-300",
  "bg-rose-500/15 text-rose-700 ring-rose-500/40 dark:text-rose-300",
  "bg-teal-500/15 text-teal-700 ring-teal-500/40 dark:text-teal-300",
] as const;

/** Mesma pessoa, sempre a mesma cor (pelo nome). */
export function avatarTone(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

export const ROLE_BADGE: Record<string, { label: string; cls: string }> = {
  vendedor: { label: "Vendedor", cls: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300" },
  tecnico: { label: "Técnico", cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  gerente: { label: "Gerente / ADM", cls: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300" },
  marketing: { label: "Marketing", cls: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300" },
  dono: { label: "Adm", cls: "border-border bg-muted text-muted-foreground" },
  admin: { label: "Adm", cls: "border-border bg-muted text-muted-foreground" },
};

export const roleBadge = (role: string) => ROLE_BADGE[role] ?? { label: role, cls: "border-border bg-muted text-muted-foreground" };

/** Cor do progresso: verde bateu, âmbar a caminho, vermelho atrasado. */
export const pctTone = (pct: number) => (pct >= 100 ? "emerald" : pct >= 70 ? "amber" : "red") as "emerald" | "amber" | "red";
