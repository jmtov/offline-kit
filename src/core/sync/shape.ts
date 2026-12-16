export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Lo mínimo que tiene que cumplir todo registro, antes de preguntarle a la app. */
export function shapeProblem(record: unknown): string | null {
  if (!isObject(record)) return 'no es un objeto';
  if (typeof record.id !== 'string' || record.id === '') return 'sin id';
  if (
    typeof record.updatedAt !== 'number' ||
    !Number.isFinite(record.updatedAt)
  ) {
    return 'sin fecha de cambio';
  }
  const { deletedAt } = record;
  if (
    deletedAt !== undefined &&
    deletedAt !== null &&
    (typeof deletedAt !== 'number' || !Number.isFinite(deletedAt))
  ) {
    return 'fecha de borrado inválida';
  }
  return null;
}
