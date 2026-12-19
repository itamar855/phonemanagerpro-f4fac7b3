// Ações liberadas só para o dono do sistema (conta dele, não o cargo "admin": a Istephani também é admin).
// É uma trava de tela; o banco não exige comprovante, então isto só decide o que o botão permite.
export const OWNER_USER_IDS: readonly string[] = ["62ea227e-d122-4709-b7cc-4a345092e7f3"];

export const isSystemOwner = (userId: string | null | undefined): boolean => !!userId && OWNER_USER_IDS.includes(userId);
