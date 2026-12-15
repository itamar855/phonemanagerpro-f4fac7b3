// Quem executou o serviço de uma OS: quem concluiu (completed_by) ou, se ninguém foi marcado, o técnico da OS.
// Metas, ranking e comissão contam por esta pessoa. Espelha COALESCE(completed_by, technician_id) do banco.
export function osExecutorId(o: { completed_by?: string | null; technician_id?: string | null }): string | null {
  return o.completed_by || o.technician_id || null;
}
