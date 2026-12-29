import { describe, expect, test } from 'bun:test';
import {
  MAILBOX_MAX_SOCKETS,
  MAILBOX_MAX_TEXT,
  MAILBOX_TTL_MS,
  parseMailboxPath,
} from './protocol';
import { createMailboxRoom, type MailboxSocket } from './room';

type Fake = MailboxSocket & { got: string[]; closed: boolean };

function setup() {
  const data = new Map<string, unknown>();
  const sockets: Fake[] = [];
  const alarms: number[] = [];
  let time = 1_000;
  const room = createMailboxRoom<Fake>({
    storage: {
      get: async (key) => data.get(key),
      put: async (key, value) => data.set(key, value),
      deleteAll: async () => data.clear(),
      setAlarm: async (at) => alarms.push(at),
    },
    sockets: () => sockets.filter((socket) => !socket.closed),
    now: () => time,
  });
  const accept = () => {
    const socket: Fake = {
      got: [],
      closed: false,
      send(text) {
        this.got.push(text);
      },
      close() {
        this.closed = true;
      },
    };
    sockets.push(socket);
    return socket;
  };
  return {
    room,
    data,
    sockets,
    alarms,
    accept,
    pass: (ms: number) => {
      time += ms;
    },
  };
}

describe('casilla del buzón', () => {
  test('se deja, se recoge, caduca y no queda nada', async () => {
    const box = setup();
    expect(await box.room.put('offer', 'sellado')).toBe(true);
    expect(await box.room.get('offer')).toBe('sellado');
    expect(await box.room.get('answer')).toBeNull();
    expect(box.alarms).toEqual([1_000 + MAILBOX_TTL_MS]);
    box.pass(MAILBOX_TTL_MS);
    expect(await box.room.get('offer')).toBeNull();
    await box.room.expire();
    expect(box.data.size).toBe(0);
  });

  test('rechaza lo que no es un texto o es muy largo', async () => {
    const box = setup();
    expect(await box.room.put('offer', 3)).toBe(false);
    const long = 'x'.repeat(MAILBOX_MAX_TEXT + 1);
    expect(await box.room.put('offer', long)).toBe(false);
    expect(box.data.size).toBe(0);
  });

  test('avisa a las demás al entrar y al dejar algo', async () => {
    const box = setup();
    const first = box.room.join(box.accept);
    const second = box.room.join(box.accept);
    expect(first.got).toEqual(['join']);
    expect(second.got).toEqual([]);
    await box.room.put('answer', 'x');
    expect(second.got).toEqual(['answer']);
  });

  test('con la casilla llena cierra la conexión más vieja', () => {
    const box = setup();
    for (let index = 0; index <= MAILBOX_MAX_SOCKETS; index++) {
      box.room.join(box.accept);
    }
    expect(box.sockets.map((socket) => socket.closed)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
  });
});

test('solo reconoce rutas del buzón', () => {
  const room = 'a'.repeat(64);
  expect(parseMailboxPath(`/${room}/offer`)).toEqual({ room, slot: 'offer' });
  expect(parseMailboxPath(`/${room}`)).toEqual({ room });
  expect(parseMailboxPath('/corta/offer')).toBeNull();
  expect(parseMailboxPath(`/${room}/otra`)).toBeNull();
});
