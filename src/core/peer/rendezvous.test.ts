import { describe, expect, test } from 'bun:test';
import { createChannelPair } from './channel.testing';
import { encodePairing } from './pairing';
import {
  type Mailbox,
  type MailboxEvent,
  type ReconnectOptions,
  reconnectPeer,
} from './rendezvous';
import { FakeRtc } from './rtc.testing';
import { createSeal } from './seal';
import { agreeSecret, type PeerRole } from './secret';

const SECRET = 'a'.repeat(64);

function memoryMailbox() {
  const stored = new Map<string, string>();
  const mailbox: Mailbox = {
    async put(room, slot, text) {
      stored.set(`${room}/${slot}`, text);
    },
    async get(room, slot) {
      return stored.get(`${room}/${slot}`) ?? null;
    },
  };
  return { mailbox, stored };
}

function side(
  role: PeerRole,
  mailbox: Mailbox,
  rtc: FakeRtc,
  patch: Partial<ReconnectOptions> = {},
): ReconnectOptions {
  return {
    secret: SECRET,
    role,
    mailbox,
    signal: AbortSignal.timeout(1000),
    connection: { factory: rtc.factory(), connectTimeoutMs: 50 },
    pollMs: 5,
    ...patch,
  };
}

describe('agreeSecret', () => {
  test('los dos llegan al mismo secreto y no consumen lo que sigue', async () => {
    const { a, b } = createChannelPair();
    const first = agreeSecret(a);
    const second = agreeSecret(b);
    const [mine, theirs] = await Promise.all([first, second]);
    expect(mine).toBe(theirs);
    expect(mine).toMatch(/^[0-9a-f]{64}$/);
    const received: string[] = [];
    a.send('sigue');
    await new Promise((resolve) => setTimeout(resolve, 5));
    b.onMessage((text) => received.push(text));
    expect(received).toEqual(['sigue']);
  });

  test('otra cosa en su lugar falla', async () => {
    const { a, b } = createChannelPair();
    const agreed = agreeSecret(a);
    b.send('{"type":"secret","half":"corto"}');
    await expect(agreed).rejects.toThrow('No se pudo emparejar.');
  });

  test('si el otro no contesta, se rinde', async () => {
    const { a } = createChannelPair();
    await expect(agreeSecret(a, 10)).rejects.toThrow('dejó de responder');
  });
});

describe('createSeal', () => {
  test('solo abre con el mismo secreto y la misma casilla', async () => {
    const mine = await createSeal(SECRET);
    const other = await createSeal('b'.repeat(64));
    const sealed = await mine.close({ id: 'x' }, 'offer');
    expect(sealed).not.toContain('"id"');
    expect(await mine.open(sealed, 'offer')).toEqual({ id: 'x' });
    expect(await mine.open(sealed, 'answer')).toBeNull();
    expect(await other.open(sealed, 'offer')).toBeNull();
    expect(other.room).not.toBe(mine.room);
    expect(mine.room).not.toContain(SECRET);
  });
});

describe('reconnectPeer', () => {
  test('dos emparejados conectan solo con el buzón', async () => {
    const { mailbox } = memoryMailbox();
    const rtc = new FakeRtc();
    const [a, b] = await Promise.all([
      reconnectPeer(side('offerer', mailbox, rtc)),
      reconnectPeer(side('answerer', mailbox, rtc)),
    ]);
    const received: string[] = [];
    b?.link.onMessage((text) => received.push(text));
    a?.link.send('hola');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(received).toEqual(['hola']);
  });

  test('da igual quién abra antes, aunque la oferta vieja ya no sirva', async () => {
    const { mailbox } = memoryMailbox();
    const rtc = new FakeRtc();
    const gone = new AbortController();
    const abandoned = reconnectPeer(
      side('offerer', mailbox, rtc, { signal: gone.signal }),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    gone.abort();
    expect(await abandoned).toBeNull();

    const answering = reconnectPeer(side('answerer', mailbox, rtc));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const offering = reconnectPeer(side('offerer', mailbox, rtc));
    const [a, b] = await Promise.all([offering, answering]);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
  });

  test('una respuesta vieja en el buzón no se usa', async () => {
    const { mailbox } = memoryMailbox();
    const rtc = new FakeRtc();
    const seal = await createSeal(SECRET);
    const code = await encodePairing({
      type: 'answer',
      sdp: 'v=0\r\na=fingerprint:sha-256 AA:BB:CC:DD\r\na=x-fake:nadie\r\n',
    });
    await mailbox.put(
      seal.room,
      'answer',
      await seal.close({ id: 'de antes', code }, 'answer'),
    );
    const accepted: string[] = [];
    const create = rtc.factory();
    const offering = reconnectPeer(
      side('offerer', mailbox, rtc, {
        connection: {
          connectTimeoutMs: 50,
          factory: (config) => {
            const peer = create(config);
            const accept = peer.setRemoteDescription.bind(peer);
            peer.setRemoteDescription = (description) => {
              accepted.push(description.sdp);
              return accept(description);
            };
            return peer;
          },
        },
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    const answering = reconnectPeer(side('answerer', mailbox, rtc));
    const [a, b] = await Promise.all([offering, answering]);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    // una sola respuesta aceptada, y no la vieja
    expect(accepted).toHaveLength(1);
    expect(accepted[0]).not.toContain('x-fake:nadie');
  });

  test('cuenta en qué va', async () => {
    const { mailbox } = memoryMailbox();
    const rtc = new FakeRtc();
    const seen: string[] = [];
    const offering = reconnectPeer(
      side('offerer', mailbox, rtc, {
        onProgress: (progress) => seen.push(progress),
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    const answering = reconnectPeer(side('answerer', mailbox, rtc));
    await Promise.all([offering, answering]);
    expect(seen).toEqual(['waiting', 'connecting']);
  });

  test('sin buzón lo dice', async () => {
    const down = () => Promise.reject(new Error('sin red'));
    const seen: string[] = [];
    await reconnectPeer(
      side('offerer', { put: down, get: down }, new FakeRtc(), {
        signal: AbortSignal.timeout(30),
        onProgress: (progress) => seen.push(progress),
      }),
    );
    expect(seen).toEqual(['unreachable']);
  });

  test('con otro secreto no conectan', async () => {
    const { mailbox } = memoryMailbox();
    const rtc = new FakeRtc();
    const signal = AbortSignal.timeout(100);
    const found = await Promise.all([
      reconnectPeer(side('offerer', mailbox, rtc, { signal })),
      reconnectPeer(
        side('answerer', mailbox, rtc, { signal, secret: 'b'.repeat(64) }),
      ),
    ]);
    expect(found).toEqual([null, null]);
  });

  test('un buzón que falla no lo tumba', async () => {
    const { mailbox } = memoryMailbox();
    const rtc = new FakeRtc();
    let failures = 3;
    const flaky: Mailbox = {
      put: (...args) =>
        failures-- > 0
          ? Promise.reject(new Error('sin red'))
          : mailbox.put(...args),
      get: mailbox.get,
    };
    const [a] = await Promise.all([
      reconnectPeer(side('offerer', flaky, rtc)),
      reconnectPeer(side('answerer', mailbox, rtc)),
    ]);
    expect(a).not.toBeNull();
  });
});

/** Un buzón en memoria que además avisa, y cuenta cuántas veces se le consulta. */
function watchedMailbox() {
  const { mailbox } = memoryMailbox();
  const listeners = new Set<(event: MailboxEvent) => void>();
  const notify = (event: MailboxEvent) => {
    for (const listener of listeners) listener(event);
  };
  const count = { gets: 0, puts: 0, closed: 0 };
  const watched: Mailbox = {
    async put(room, slot, text) {
      count.puts++;
      await mailbox.put(room, slot, text);
      notify(slot);
    },
    async get(room, slot) {
      count.gets++;
      return mailbox.get(room, slot);
    },
    watch(_room, onEvent) {
      listeners.add(onEvent);
      return {
        live: () => true,
        close() {
          count.closed++;
          listeners.delete(onEvent);
        },
      };
    },
  };
  return { mailbox: watched, count, notify };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('reconnectPeer con avisos', () => {
  test('conecta sin esperar a la siguiente consulta, y cierra los avisos', async () => {
    const { mailbox, count } = watchedMailbox();
    const rtc = new FakeRtc();
    const slow = { pollMs: 60_000 };
    const [first, second] = await Promise.all([
      reconnectPeer(side('answerer', mailbox, rtc, slow)),
      reconnectPeer(side('offerer', mailbox, rtc, slow)),
    ]);
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(count.closed).toBe(2);
  });

  test('mientras nadie entra no consulta', async () => {
    const { mailbox, count } = watchedMailbox();
    const signal = AbortSignal.timeout(100);
    await reconnectPeer(side('offerer', mailbox, new FakeRtc(), { signal }));
    expect(count.gets).toBe(0);
    expect(count.puts).toBe(1);
  });

  test('quien entra con la nota vigente no hace rehacerla', async () => {
    const { mailbox, count, notify } = watchedMailbox();
    const signal = AbortSignal.timeout(100);
    const searching = reconnectPeer(
      side('offerer', mailbox, new FakeRtc(), { signal }),
    );
    await sleep(20);
    notify('join');
    await searching;
    expect(count.gets).toBe(1);
    expect(count.puts).toBe(1);
  });
});
