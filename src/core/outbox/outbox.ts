import type {
  EnqueueInput,
  Outbox,
  OutboxEntry,
  OutboxOptions,
  Verdict,
} from './types';

/**
 * La cola de escrituras. Sin temporizadores: quien la usa decide cuándo vaciarla (`flush`) al volver
 * la red, al abrir la app o al pulsar «Reintentar». Reintentar no corre solo para no gastar batería
 * ni repetir lo que el servidor ya rechazó.
 */
export function createOutbox<P = unknown>(
  options: OutboxOptions<P>,
): Outbox<P> {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const autoFlush = options.autoFlush ?? true;
  const listeners = new Set<() => void>();
  let items: OutboxEntry<P>[] = [];
  let nextSeq = 1;
  let running: Promise<void> | null = null;
  let again = false;

  function notify() {
    for (const listener of [...listeners]) listener();
  }

  const byOrder = (a: OutboxEntry<P>, b: OutboxEntry<P>) => a.seq - b.seq;

  /** Guarda el estado de la operación; `false` si el almacén falló (la cola sigue, pero no se puede asegurar). */
  async function persist(entry: OutboxEntry<P>): Promise<boolean> {
    try {
      await options.store.put(entry as OutboxEntry);
      return true;
    } catch {
      return false;
    }
  }

  /** Cambia una operación que sigue en la cola; si ya no está (se descartó mientras iba), no hace nada. */
  async function change(
    id: string,
    patch: Partial<OutboxEntry<P>>,
  ): Promise<boolean> {
    const entry = items.find((item) => item.id === id);
    if (!entry) return true;
    Object.assign(entry, patch, { updatedAt: now() });
    notify();
    return await persist(entry);
  }

  function judge(error: unknown, entry: OutboxEntry<P>): Verdict {
    try {
      return options.judge(error, entry);
    } catch {
      return { outcome: 'retry' };
    }
  }

  /** Envía una operación. `true` si hay que detener el vaciado (sin red, servidor caído, almacén fallando). */
  async function attempt(entry: OutboxEntry<P>): Promise<boolean> {
    if (!(await change(entry.id, { status: 'sending' }))) return true;
    let result: unknown;
    try {
      result = await options.send({ ...entry, status: 'sending' });
    } catch (error) {
      const verdict = judge(error, entry);
      if (verdict.outcome === 'retry') {
        await change(entry.id, { status: 'pending' });
        return true;
      }
      const { outcome, reason, detail } = verdict;
      await change(entry.id, { status: outcome, reason, detail });
      return false;
    }
    items = items.filter((item) => item.id !== entry.id);
    notify();
    // Si no se pudo borrar, al reabrir se reenvía con el mismo id y el servidor lo reconoce.
    await options.store.remove(entry.id).catch(() => undefined);
    try {
      options.onSent?.(entry, result);
    } catch {
      // Un fallo de quien escucha no deshace lo enviado.
    }
    return false;
  }

  async function drain() {
    const scope = options.scope();
    if (scope === null) return;
    for (;;) {
      if (options.scope() !== scope) return;
      const held = new Set(
        items
          .filter(
            (item) =>
              item.scope === scope &&
              (item.status === 'rejected' || item.status === 'conflict'),
          )
          .map((item) => item.group),
      );
      const next = items
        .filter(
          (item) =>
            item.scope === scope &&
            item.status === 'pending' &&
            // Tras un rechazo, lo que sigue sobre lo mismo esperaría estado viejo: espera a la persona.
            !(item.group !== undefined && held.has(item.group)),
        )
        .sort(byOrder)[0];
      if (!next) return;
      if (await attempt(next)) return;
    }
  }

  /** Vacía hasta que no quede nada por enviar; el cierre (`running = null`) va junto a la última comprobación. */
  async function run() {
    try {
      do {
        again = false;
        await drain();
      } while (again);
    } finally {
      running = null;
    }
  }

  function flush(): Promise<void> {
    if (running) {
      // Pedido mientras se vaciaba: pasa otra vuelta por si llegó algo justo al terminar.
      again = true;
      return running;
    }
    running = run();
    return running;
  }

  return {
    async start() {
      const stored = (await options.store.list()) as OutboxEntry<P>[];
      // Lo que iba en camino cuando se cerró la página se reenvía; el id estable evita duplicar.
      items = stored
        .map((entry) =>
          entry.status === 'sending'
            ? { ...entry, status: 'pending' as const }
            : entry,
        )
        .sort(byOrder);
      nextSeq = items.reduce((max, entry) => Math.max(max, entry.seq), 0) + 1;
      notify();
    },

    async enqueue(input: EnqueueInput<P>) {
      const scope = options.scope();
      if (scope === null) throw new Error('Sin sesión: no se puede encolar.');
      const id = input.id ?? newId();
      if (items.some((item) => item.id === id)) {
        throw new Error(`Ya hay una operación con el id ${id}.`);
      }
      const at = now();
      const entry: OutboxEntry<P> = {
        id,
        seq: nextSeq++,
        scope,
        kind: input.kind,
        ...(input.group === undefined ? {} : { group: input.group }),
        payload: input.payload,
        status: 'pending',
        createdAt: at,
        updatedAt: at,
      };
      // Si no se guarda, no está en la cola y quien llama lo sabe.
      await options.store.put(entry as OutboxEntry);
      items = [...items, entry].sort(byOrder);
      notify();
      if (autoFlush) void flush();
      return { ...entry };
    },

    flush,

    entries() {
      const scope = options.scope();
      return items
        .filter((item) => item.scope === scope)
        .sort(byOrder)
        .map((item) => ({ ...item }));
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async retry(id, payload) {
      const entry = items.find((item) => item.id === id);
      if (!entry) return;
      if (entry.status !== 'rejected' && entry.status !== 'conflict') return;
      entry.status = 'pending';
      entry.reason = undefined;
      entry.detail = undefined;
      if (payload !== undefined) entry.payload = payload;
      entry.updatedAt = now();
      await options.store.put(entry as OutboxEntry);
      notify();
      if (autoFlush) void flush();
    },

    async discard(id) {
      items = items.filter((item) => item.id !== id);
      notify();
      await options.store.remove(id);
      if (autoFlush) void flush();
    },

    async clear() {
      items = [];
      notify();
      await options.store.clear();
    },
  };
}
