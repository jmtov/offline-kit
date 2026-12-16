/**
 * Parte `items` en grupos que, escritos, no pasan de `maxChars` caracteres (un canal limita el tamaño
 * de un mensaje). Un elemento más grande que el límite va solo. Siempre devuelve al menos un grupo,
 * vacío si no hay elementos: quien recibe necesita un mensaje que diga «terminé».
 */
export function chunkBy<T>(
  items: readonly T[],
  sizeOf: (item: T) => number,
  maxChars: number,
): T[][] {
  const chunks: T[][] = [[]];
  let size = 0;
  for (const item of items) {
    const itemSize = sizeOf(item);
    const current = chunks[chunks.length - 1] ?? [];
    if (current.length > 0 && size + itemSize > maxChars) {
      chunks.push([item]);
      size = itemSize;
    } else {
      current.push(item);
      size += itemSize;
    }
  }
  return chunks;
}
