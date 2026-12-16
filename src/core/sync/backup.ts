import { planMerge } from './merge';
import type { Collection, MergeResult, SyncRecord } from './types';

/** El archivo que se exporta: JSON con la versión de su formato, para poder leerlo dentro de años. */
export type BackupFile = {
  app: string;
  formatVersion: number;
  /** Milisegundos desde 1970. */
  exportedAt: number;
  collections: Record<string, unknown[]>;
};

/** Armar el archivo con todos los registros de cada colección, lápidas incluidas (el borrado también viaja). */
export function buildBackup(options: {
  app: string;
  formatVersion: number;
  exportedAt: number;
  collections: Record<string, readonly SyncRecord[]>;
}): BackupFile {
  return {
    app: options.app,
    formatVersion: options.formatVersion,
    exportedAt: options.exportedAt,
    collections: Object.fromEntries(
      Object.entries(options.collections).map(([name, records]) => [
        name,
        [...records],
      ]),
    ),
  };
}

export const serializeBackup = (file: BackupFile) => JSON.stringify(file);

export type ImportErrorCode =
  | 'too-big'
  | 'not-json'
  | 'not-a-backup'
  | 'other-app'
  | 'newer-version'
  | 'no-migration';

export type ImportError = { code: ImportErrorCode; message: string };

/** Un registro del archivo que no se pudo usar, con su lugar y la razón. */
export type InvalidRecord = { index: number; reason: string };

/** Cómo se lee un archivo. Todo lo que trae es entrada no confiable: se valida antes de tocar nada. */
export type ImportSpec<C extends Record<string, SyncRecord>> = {
  app: string;
  /** La versión del formato que escribe esta versión de la app. */
  formatVersion: number;
  /** Una por colección: dice si un registro es de la app (y qué forma tiene). */
  collections: {
    [K in keyof C]: { validate: (record: unknown) => record is C[K] };
  };
  /** Pasa un registro de una versión vieja del formato a la actual. Sin esto, un archivo viejo se rechaza. */
  migrate?: (input: {
    from: number;
    collection: string;
    record: unknown;
  }) => unknown;
  /** Tamaño máximo del texto. 20 MB por omisión. */
  maxBytes?: number;
};

export type ParsedBackup<C extends Record<string, SyncRecord>> = {
  exportedAt: number;
  fromVersion: number;
  collections: {
    [K in keyof C]: { records: C[K][]; invalid: InvalidRecord[] };
  };
  /** Colecciones del archivo que esta app no conoce; se ignoran. */
  ignored: string[];
};

export type ParseResult<C extends Record<string, SyncRecord>> =
  | { ok: true; backup: ParsedBackup<C> }
  | { ok: false; error: ImportError };

const MAX_BYTES = 20 * 1024 * 1024;

const fail = (code: ImportErrorCode, message: string): ParseResult<never> => ({
  ok: false,
  error: { code, message },
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Lo mínimo que tiene que cumplir todo registro, antes de preguntarle a la app. */
function shapeProblem(record: unknown): string | null {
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

/**
 * Lee el texto de un archivo de respaldo. No toca nada: devuelve lo que habría que incorporar y lo que
 * se descartó, para mostrar una vista previa. Rechaza lo que no es de esta app, lo que viene de una
 * versión más nueva y lo que pesa demasiado.
 */
export function parseBackup<C extends Record<string, SyncRecord>>(
  text: string,
  spec: ImportSpec<C>,
): ParseResult<C> {
  if (text.length > (spec.maxBytes ?? MAX_BYTES)) {
    return fail('too-big', 'El archivo es demasiado grande.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('not-json', 'El archivo no es un respaldo (no se puede leer).');
  }
  if (
    !isObject(parsed) ||
    typeof parsed.app !== 'string' ||
    typeof parsed.formatVersion !== 'number' ||
    typeof parsed.exportedAt !== 'number' ||
    !isObject(parsed.collections)
  ) {
    return fail('not-a-backup', 'El archivo no es un respaldo.');
  }
  if (parsed.app !== spec.app) {
    return fail(
      'other-app',
      `El archivo es de «${parsed.app}», no de esta app.`,
    );
  }
  const from = parsed.formatVersion;
  if (from > spec.formatVersion) {
    return fail(
      'newer-version',
      'El archivo es de una versión más nueva. Actualiza la app.',
    );
  }
  if (from < spec.formatVersion && !spec.migrate) {
    return fail(
      'no-migration',
      'El archivo es de una versión que ya no se puede leer.',
    );
  }

  const names = Object.keys(spec.collections) as (keyof C & string)[];
  const collections = {} as ParsedBackup<C>['collections'];
  for (const name of names) {
    const raw = parsed.collections[name];
    const items = Array.isArray(raw) ? raw : [];
    const records: SyncRecord[] = [];
    const invalid: InvalidRecord[] = [];
    items.forEach((item, index) => {
      let record = item;
      try {
        if (from < spec.formatVersion) {
          record = spec.migrate?.({ from, collection: name, record: item });
        }
      } catch {
        invalid.push({ index, reason: 'no se pudo migrar' });
        return;
      }
      const problem =
        shapeProblem(record) ??
        (spec.collections[name].validate(record) ? null : 'no es válido');
      if (problem) invalid.push({ index, reason: problem });
      else records.push(record as SyncRecord);
    });
    collections[name] = {
      records,
      invalid,
    } as ParsedBackup<C>['collections'][typeof name];
  }
  return {
    ok: true,
    backup: {
      exportedAt: parsed.exportedAt,
      fromVersion: from,
      collections,
      ignored: Object.keys(parsed.collections).filter(
        (name) => !names.includes(name),
      ),
    },
  };
}

export type ImportPreview<C extends Record<string, SyncRecord>> = {
  [K in keyof C]: MergeResult & { invalid: number };
};

/** «12 nuevos, 3 actualizados, 5 se quedan, 1 inválido»: lo que pasaría al importar, sin tocar nada. */
export function previewBackup<C extends Record<string, SyncRecord>>(
  backup: ParsedBackup<C>,
  local: { [K in keyof C]: readonly SyncRecord[] },
): ImportPreview<C> {
  const preview = {} as ImportPreview<C>;
  for (const name of Object.keys(backup.collections) as (keyof C & string)[]) {
    const byId = new Map(local[name].map((record) => [record.id, record]));
    const { records, invalid } = backup.collections[name];
    preview[name] = {
      ...planMerge((id) => byId.get(id), records).result,
      invalid: invalid.length,
    };
  }
  return preview;
}

/** Incorpora lo leído en las colecciones. Lo incorporado queda pendiente y viaja al remoto, si lo hay. */
export async function applyBackup<C extends Record<string, SyncRecord>>(
  backup: ParsedBackup<C>,
  collections: { [K in keyof C]: Pick<Collection<C[K]>, 'merge'> },
): Promise<{ [K in keyof C]: MergeResult }> {
  const result = {} as { [K in keyof C]: MergeResult };
  for (const name of Object.keys(backup.collections) as (keyof C & string)[]) {
    result[name] = await collections[name].merge(
      backup.collections[name].records,
    );
  }
  return result;
}
