export type Cell = string | number;

/**
 * Para que Excel en español lo abra bien: separado por `;` y con marca de UTF-8. Un texto que
 * empiece como fórmula va con apóstrofo: lo escribió alguien y no debe ejecutarse.
 */
export function toCsv(rows: Cell[][]): string {
  const cell = (value: Cell) => {
    if (typeof value === 'number') return String(value);
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return `\uFEFF${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;
}

/** UTF-8, o la codificación vieja de Windows con la que a veces guarda Excel. */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * Filas de un CSV separado por `;`, `,` o tabulador (lo dice la primera línea). Quita el apóstrofo
 * que `toCsv` antepone a lo que parece fórmula.
 */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '');
  const [header = ''] = body.split(/\r?\n/, 1);
  const delimiter = [';', '\t'].find((mark) => header.includes(mark)) ?? ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell.replace(/^'(?=[=+\-@])/, '').trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };

  for (let index = 0; index < body.length; index++) {
    const char = body[index];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (body[index + 1] === '"') cell += body[++index];
      else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === delimiter) endCell();
    else if (char === '\n') endRow();
    else if (char !== '\r') cell += char;
  }
  if (cell || row.length) endRow();
  return rows;
}
