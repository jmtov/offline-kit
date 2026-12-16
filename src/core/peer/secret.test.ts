import { describe, expect, it } from 'bun:test';
import { createChannelPair } from './channel.testing';
import { agreePairing, mailboxAddress } from './secret';

async function pair(offerer?: string, answerer?: string) {
  const { a, b } = createChannelPair();
  return Promise.all([
    agreePairing(a, { role: 'offerer', mailbox: offerer }),
    agreePairing(b, { role: 'answerer', mailbox: answerer }),
  ]);
}

describe('agreePairing', () => {
  it('los dos quedan con el mismo secreto y sin buzón propio', async () => {
    const [a, b] = await pair();
    expect(a).toEqual(b);
    expect(a.mailbox).toBeUndefined();
  });

  it('el buzón propio de cualquiera llega al otro', async () => {
    for (const [x, y] of [
      ['https://uno.test/m', undefined],
      [undefined, 'https://uno.test/m'],
    ] as const) {
      const [a, b] = await pair(x, y);
      expect(a.mailbox).toBe('https://uno.test/m');
      expect(b.mailbox).toBe('https://uno.test/m');
    }
  });

  it('si los dos tienen, manda el de quien ofrece', async () => {
    const [a, b] = await pair('https://uno.test', 'https://dos.test');
    expect(a.mailbox).toBe('https://uno.test');
    expect(b.mailbox).toBe('https://uno.test');
  });
});

describe('mailboxAddress', () => {
  it('solo acepta https y quita la barra final', () => {
    expect(mailboxAddress('https://a.test/m/')).toBe('https://a.test/m');
    expect(mailboxAddress('http://a.test')).toBeUndefined();
    expect(mailboxAddress('javascript:alert(1)')).toBeUndefined();
    expect(mailboxAddress('hola')).toBeUndefined();
    expect(mailboxAddress(`https://a.test/${'x'.repeat(400)}`)).toBeUndefined();
  });
});
