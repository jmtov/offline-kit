import { describe, expect, test } from 'bun:test';
import { createMemoryOutboxStore } from './memory';
import { createOutbox } from './outbox';
import type { OutboxEntry, OutboxOptions, Verdict } from './types';

type Payload = { value: string };

class Offline extends Error {}
class Rejected extends Error {}
class Conflict extends Error {
  constructor(readonly current: string) {
    super('conflicto');
  }
}

const judge = (error: unknown): Verdict => {
  if (error instanceof Rejected) {
    return { outcome: 'rejected', reason: 'Ya no existe', detail: 404 };
  }
  if (error instanceof Conflict) {
    return { outcome: 'conflict', reason: 'Cambió', detail: error.current };
  }
  return { outcome: 'retry' };
};

/** Un servidor simulado: guarda lo recibido y falla según `fail`. */
function setup(
  overrides: Partial<OutboxOptions<Payload>> = {},
  scope: { current: string | null } = { current: 'ana' },
) {
  const store = createMemoryOutboxStore();
  const received: { id: string; value: string }[] = [];
  const sent: OutboxEntry<Payload>[] = [];
  const control = {
    fail: (_entry: OutboxEntry<Payload>): Error | null => null,
  };
  let counter = 0;
  const outbox = createOutbox<Payload>({
    store,
    scope: () => scope.current,
    send: async (entry) => {
      const error = control.fail(entry);
      if (error) throw error;
      received.push({ id: entry.id, value: entry.payload.value });
      return 'ok';
    },
    judge,
    onSent: (entry) => sent.push(entry),
    autoFlush: false,
    newId: () => `id${++counter}`,
    now: () => 1000,
    ...overrides,
  });
  return { outbox, store, received, sent, control, scope };
}

const add = (
  outbox: ReturnType<typeof setup>['outbox'],
  value: string,
  group?: string,
) => outbox.enqueue({ kind: 'k', payload: { value }, group });

describe('cola de escrituras', () => {
  test('encolar guarda la operación y la deja pendiente, en orden', async () => {
    const { outbox, store } = setup();
    await outbox.start();
    await add(outbox, 'uno');
    await add(outbox, 'dos');
    expect(outbox.entries().map((e) => [e.id, e.status])).toEqual([
      ['id1', 'pending'],
      ['id2', 'pending'],
    ]);
    expect((await store.list()).map((e) => e.id)).toEqual(['id1', 'id2']);
  });

  test('si no se puede guardar, encolar lanza y no queda en la cola', async () => {
    const { outbox, store } = setup();
    await outbox.start();
    store.put = async () => {
      throw new Error('lleno');
    };
    await expect(add(outbox, 'uno')).rejects.toThrow('lleno');
    expect(outbox.entries()).toEqual([]);
  });

  test('sin sesión no se encola', async () => {
    const { outbox } = setup({}, { current: null });
    await outbox.start();
    await expect(add(outbox, 'uno')).rejects.toThrow('Sin sesión');
  });

  test('vaciar envía en orden, saca lo enviado y avisa con lo que devolvió el servidor', async () => {
    const { outbox, store, received, sent } = setup();
    await outbox.start();
    await add(outbox, 'uno');
    await add(outbox, 'dos');
    await outbox.flush();
    expect(received.map((r) => r.value)).toEqual(['uno', 'dos']);
    expect(outbox.entries()).toEqual([]);
    expect(await store.list()).toEqual([]);
    expect(sent.map((e) => e.id)).toEqual(['id1', 'id2']);
  });

  test('sin red se detiene y conserva el orden: lo siguiente no se adelanta', async () => {
    const { outbox, received, control } = setup();
    await outbox.start();
    await add(outbox, 'uno');
    await add(outbox, 'dos');
    control.fail = () => new Offline();
    await outbox.flush();
    expect(received).toEqual([]);
    expect(outbox.entries().map((e) => e.status)).toEqual([
      'pending',
      'pending',
    ]);
    control.fail = () => null;
    await outbox.flush();
    expect(received.map((r) => r.value)).toEqual(['uno', 'dos']);
  });

  test('un rechazo se marca con su motivo y sigue con lo demás', async () => {
    const { outbox, received, control } = setup();
    await outbox.start();
    await add(outbox, 'malo');
    await add(outbox, 'bueno');
    control.fail = (entry) =>
      entry.payload.value === 'malo' ? new Rejected() : null;
    await outbox.flush();
    expect(received.map((r) => r.value)).toEqual(['bueno']);
    const [rejected] = outbox.entries();
    expect(rejected).toMatchObject({
      status: 'rejected',
      reason: 'Ya no existe',
      detail: 404,
    });
  });

  test('tras un rechazo, lo que sigue sobre lo mismo (mismo grupo) espera; lo de otro grupo no', async () => {
    const { outbox, received, control } = setup();
    await outbox.start();
    await add(outbox, 'a1', 'tarea-1');
    await add(outbox, 'a2', 'tarea-1');
    await add(outbox, 'b1', 'tarea-2');
    control.fail = (entry) =>
      entry.payload.value === 'a1' ? new Rejected() : null;
    await outbox.flush();
    expect(received.map((r) => r.value)).toEqual(['b1']);
    expect(outbox.entries().map((e) => [e.payload.value, e.status])).toEqual([
      ['a1', 'rejected'],
      ['a2', 'pending'],
    ]);
  });

  test('descartar lo rechazado libera lo que esperaba', async () => {
    const { outbox, received, control } = setup();
    await outbox.start();
    await add(outbox, 'a1', 'tarea-1');
    await add(outbox, 'a2', 'tarea-1');
    control.fail = (entry) =>
      entry.payload.value === 'a1' ? new Rejected() : null;
    await outbox.flush();
    await outbox.discard('id1');
    await outbox.flush();
    expect(received.map((r) => r.value)).toEqual(['a2']);
    expect(outbox.entries()).toEqual([]);
  });

  test('un conflicto trae la versión vigente, y reintentar con otro contenido lo envía', async () => {
    const { outbox, received, control } = setup();
    await outbox.start();
    await add(outbox, 'viejo', 'tarea-1');
    control.fail = () => new Conflict('v7');
    await outbox.flush();
    expect(outbox.entries()[0]).toMatchObject({
      status: 'conflict',
      detail: 'v7',
    });

    control.fail = () => null;
    await outbox.retry('id1', { value: 'nuevo' });
    await outbox.flush();
    expect(received).toEqual([{ id: 'id1', value: 'nuevo' }]);
    expect(outbox.entries()).toEqual([]);
  });

  test('reintentar limpia el motivo; solo vale para rechazadas o en conflicto', async () => {
    const { outbox, control } = setup();
    await outbox.start();
    await add(outbox, 'uno');
    await outbox.retry('id1', { value: 'x' });
    expect(outbox.entries()[0]?.payload.value).toBe('uno');

    control.fail = () => new Rejected();
    await outbox.flush();
    await outbox.retry('id1');
    expect(outbox.entries()[0]).toMatchObject({ status: 'pending' });
    expect(outbox.entries()[0]?.reason).toBeUndefined();
  });

  test('lo que iba en camino al cerrar la página se reenvía con el mismo id', async () => {
    const { outbox, store, received } = setup();
    await outbox.start();
    await add(outbox, 'uno');
    const [stored] = await store.list();
    if (stored) await store.put({ ...stored, status: 'sending' });

    const reopened = setup({ store });
    await reopened.outbox.start();
    expect(reopened.outbox.entries()[0]?.status).toBe('pending');
    await reopened.outbox.flush();
    expect(reopened.received).toEqual([{ id: 'id1', value: 'uno' }]);
    expect(received).toEqual([]);
  });

  test('lo guardado de antes conserva el orden y los ids nuevos siguen la cuenta', async () => {
    const first = setup();
    await first.outbox.start();
    await add(first.outbox, 'uno');
    await add(first.outbox, 'dos');
    const second = setup({ store: first.store, newId: () => 'tres' });
    await second.outbox.start();
    await add(second.outbox, 'tres');
    expect(second.outbox.entries().map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  test('lo de otra persona no se lista ni se envía con esta sesión', async () => {
    const scope = { current: 'ana' as string | null };
    const { outbox, received } = setup({}, scope);
    await outbox.start();
    await add(outbox, 'de-ana');
    scope.current = 'luis';
    expect(outbox.entries()).toEqual([]);
    await outbox.flush();
    expect(received).toEqual([]);
    scope.current = 'ana';
    await outbox.flush();
    expect(received.map((r) => r.value)).toEqual(['de-ana']);
  });

  test('sin sesión no se envía nada', async () => {
    const scope = { current: 'ana' as string | null };
    const { outbox, received } = setup({}, scope);
    await outbox.start();
    await add(outbox, 'uno');
    scope.current = null;
    await outbox.flush();
    expect(received).toEqual([]);
  });

  test('dos vaciados a la vez envían una sola vez cada operación', async () => {
    const { outbox, received } = setup();
    await outbox.start();
    await add(outbox, 'uno');
    await Promise.all([outbox.flush(), outbox.flush()]);
    expect(received).toHaveLength(1);
  });

  test('lo encolado mientras se vaciaba también sale', async () => {
    const { outbox, received } = setup({ autoFlush: true });
    await outbox.start();
    await add(outbox, 'uno');
    await add(outbox, 'dos');
    await outbox.flush();
    expect(received.map((r) => r.value)).toEqual(['uno', 'dos']);
  });

  test('con autoFlush, encolar empieza a enviar solo', async () => {
    const { outbox, received } = setup({ autoFlush: true });
    await outbox.start();
    await add(outbox, 'uno');
    await outbox.flush();
    expect(received).toHaveLength(1);
  });

  test('lo encolado mientras iba un envío sale en una segunda vuelta del mismo vaciado', async () => {
    const gate: { open: () => void } = { open: () => undefined };
    const waiting = new Promise<void>((resolve) => {
      gate.open = resolve;
    });
    const received: string[] = [];
    const { outbox } = setup({
      send: async (entry) => {
        if (entry.payload.value === 'uno') await waiting;
        received.push(entry.payload.value);
        return 'ok';
      },
    });
    await outbox.start();
    await add(outbox, 'uno');
    const first = outbox.flush();
    await Promise.resolve();
    await add(outbox, 'dos');
    const second = outbox.flush();
    gate.open();
    await Promise.all([first, second]);
    expect(received).toEqual(['uno', 'dos']);
  });

  test('encolar justo al terminar el vaciado no deja la operación esperando', async () => {
    const received: string[] = [];
    let outbox: ReturnType<typeof setup>['outbox'] | null = null;
    const made = setup({
      autoFlush: true,
      send: async (entry) => {
        received.push(entry.payload.value);
        return 'ok';
      },
      onSent: (entry) => {
        // Encola de nuevo en el instante en que el vaciado está por terminar.
        if (entry.payload.value === 'uno') void add(outbox as never, 'dos');
      },
    });
    outbox = made.outbox;
    await outbox.start();
    await add(outbox, 'uno');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(received).toEqual(['uno', 'dos']);
  });

  test('si la sesión cambia mientras va un envío, lo siguiente de la sesión anterior no sale', async () => {
    const scope = { current: 'ana' as string | null };
    const received: string[] = [];
    const { outbox } = setup(
      {
        send: async (entry) => {
          received.push(entry.payload.value);
          scope.current = 'luis';
          return 'ok';
        },
      },
      scope,
    );
    await outbox.start();
    await add(outbox, 'uno');
    await add(outbox, 'dos');
    await outbox.flush();
    expect(received).toEqual(['uno']);
  });

  test('con autoFlush, encolar, reintentar y descartar vacían la cola sin pedirlo', async () => {
    const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
    const { outbox, received, control } = setup({ autoFlush: true });
    await outbox.start();
    await add(outbox, 'uno');
    await tick();
    expect(received.map((r) => r.value)).toEqual(['uno']);

    control.fail = () => new Rejected();
    await add(outbox, 'malo', 'g');
    await tick();
    control.fail = () => null;
    await outbox.retry('id2', { value: 'arreglado' });
    await tick();
    expect(received.map((r) => r.value)).toEqual(['uno', 'arreglado']);

    control.fail = (entry) =>
      entry.payload.value === 'x1' ? new Rejected() : null;
    await add(outbox, 'x1', 'h');
    await add(outbox, 'x2', 'h');
    await tick();
    await outbox.discard('id3');
    await tick();
    expect(received.map((r) => r.value)).toEqual(['uno', 'arreglado', 'x2']);
  });

  test('un error que el juez no entiende cuenta como reintento, no como rechazo', async () => {
    const { outbox, control } = setup({
      judge: () => {
        throw new Error('juez roto');
      },
    });
    await outbox.start();
    await add(outbox, 'uno');
    control.fail = () => new Error('raro');
    await outbox.flush();
    expect(outbox.entries()[0]?.status).toBe('pending');
  });

  test('un fallo de quien escucha no deshace lo enviado', async () => {
    const { outbox, received } = setup({
      onSent: () => {
        throw new Error('la pantalla falló');
      },
    });
    await outbox.start();
    await add(outbox, 'uno');
    await outbox.flush();
    expect(received).toHaveLength(1);
    expect(outbox.entries()).toEqual([]);
  });

  test('si no se puede quitar lo enviado del almacén, queda para reenviar con el mismo id', async () => {
    const { outbox, store } = setup();
    await outbox.start();
    await add(outbox, 'uno');
    store.remove = async () => {
      throw new Error('bloqueado');
    };
    await outbox.flush();
    expect(outbox.entries()).toEqual([]);
    expect((await store.list()).map((e) => e.id)).toEqual(['id1']);
  });

  test('descartar mientras va en camino no revive la operación', async () => {
    const gate: { open: () => void } = { open: () => undefined };
    const waiting = new Promise<void>((resolve) => {
      gate.open = resolve;
    });
    const { outbox } = setup({
      send: async () => {
        await waiting;
        return 'ok';
      },
    });
    await outbox.start();
    await add(outbox, 'uno');
    const flushing = outbox.flush();
    await Promise.resolve();
    await outbox.discard('id1');
    gate.open();
    await flushing;
    expect(outbox.entries()).toEqual([]);
  });

  test('suscribirse avisa de cada cambio, y se puede dejar de escuchar', async () => {
    const { outbox } = setup();
    await outbox.start();
    let calls = 0;
    const stop = outbox.subscribe(() => {
      calls++;
    });
    await add(outbox, 'uno');
    const afterEnqueue = calls;
    expect(afterEnqueue).toBeGreaterThan(0);
    await outbox.flush();
    expect(calls).toBeGreaterThan(afterEnqueue);
    stop();
    const before = calls;
    await add(outbox, 'dos');
    expect(calls).toBe(before);
  });

  test('borrar todo vacía la cola y el almacén', async () => {
    const { outbox, store } = setup();
    await outbox.start();
    await add(outbox, 'uno');
    await outbox.clear();
    expect(outbox.entries()).toEqual([]);
    expect(await store.list()).toEqual([]);
  });

  test('un id repetido no se encola dos veces', async () => {
    const { outbox } = setup();
    await outbox.start();
    await outbox.enqueue({ id: 'fijo', kind: 'k', payload: { value: 'a' } });
    await expect(
      outbox.enqueue({ id: 'fijo', kind: 'k', payload: { value: 'b' } }),
    ).rejects.toThrow('Ya hay una operación');
  });
});
