import { createHash } from 'node:crypto';

import { CONSUMED_LINK_TTL_MS, CONSUMED_LINKS_KEY, consumedLinks, linkDigest, type KeyValueStore } from './consumed';
import { DUPLICATE_LINK_WINDOW_MS, watchPairLinks, type LinkingPort } from './incoming';
import { sha256Hex } from './sha256';

const mockSecure = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockSecure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { mockSecure.set(key, value); }
}));

beforeEach(() => mockSecure.clear());

// O armazenamento do aparelho, que sobrevive ao processo.
function deviceStore() {
  const values = new Map<string, string>();
  const store: KeyValueStore = {
    get: async key => values.get(key) ?? null,
    set: async (key, value) => { values.set(key, value); }
  };
  return { store, values };
}

const DESKTOP = `CIALAI2.${'A'.repeat(120)}`;
const BROTO = `CIALAIQ1.${'B'.repeat(120)}`;
const P = `https://cialai.com.br/p#${DESKTOP}`;
const B = `https://cialai.com.br/b#${BROTO}`;

function fakeLinking(initial: string | null | Promise<string | null>) {
  let handler: ((event: { url?: unknown }) => void) | null = null;
  const remove = jest.fn(() => { handler = null; });
  const port: LinkingPort = {
    getInitialURL: jest.fn(() => Promise.resolve(initial)),
    addEventListener: jest.fn((_type, listener) => {
      handler = listener;
      return { remove };
    })
  };
  return { port, remove, emit: (url: unknown) => handler?.({ url }) };
}

const settle = async () => {
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
};

describe('pairing link entry', () => {
  test('delivers the link of the opening once even when the event repeats it', async () => {
    let clock = 1_000;
    const links: unknown[] = [];
    const linking = fakeLinking(P);
    const stop = watchPairLinks(link => links.push(link), linking.port, () => clock);
    await settle();
    clock += 300;
    linking.emit(P);
    expect(links).toEqual([{ kind: 'desktop', payload: DESKTOP, source: 'link' }]);
    stop();
    expect(linking.remove).toHaveBeenCalledTimes(1);
  });

  test('discards the event first and the late opening link second', async () => {
    const links: unknown[] = [];
    let release: (value: string) => void = () => undefined;
    const linking = fakeLinking(new Promise<string>(resolve => { release = resolve; }));
    watchPairLinks(link => links.push(link), linking.port, () => 5_000);
    linking.emit(B);
    release(B);
    await settle();
    expect(links).toEqual([{ kind: 'broto', payload: BROTO, source: 'link' }]);
  });

  test('the same QR read again after the window counts again', async () => {
    let clock = 0;
    const links: unknown[] = [];
    const linking = fakeLinking(null);
    watchPairLinks(link => links.push(link), linking.port, () => clock);
    await settle();
    linking.emit(P);
    clock += DUPLICATE_LINK_WINDOW_MS;
    linking.emit(P);
    expect(links).toHaveLength(2);
  });

  test('a different link inside the window is delivered', async () => {
    const links: { kind: string }[] = [];
    const linking = fakeLinking(null);
    watchPairLinks(link => links.push(link), linking.port, () => 0);
    await settle();
    linking.emit(P);
    linking.emit(B);
    expect(links.map(link => link.kind)).toEqual(['desktop', 'broto']);
  });

  test('ignores malformed, foreign and scheme links without throwing', async () => {
    const onLink = jest.fn();
    const linking = fakeLinking('cialai://pair');
    watchPairLinks(onLink, linking.port, () => 0);
    await settle();
    for (const url of [undefined, null, 42, '', 'not a url', `http://cialai.com.br/p#${DESKTOP}`,
      `https://cialai.com.br.evil.com/p#${DESKTOP}`, `https://cialai.com.br/p#${'x'.repeat(5_000)}`, { url: P }]) {
      expect(() => linking.emit(url)).not.toThrow();
    }
    expect(onLink).not.toHaveBeenCalled();
  });

  test('a failing opening link read is swallowed', async () => {
    const onLink = jest.fn();
    const port: LinkingPort = {
      getInitialURL: () => Promise.reject(new Error('no activity')),
      addEventListener: () => ({ remove: () => undefined })
    };
    watchPairLinks(onLink, port, () => 0);
    await settle();
    expect(onLink).not.toHaveBeenCalled();
  });

  test('nothing is delivered after stopping, not even the opening link', async () => {
    const onLink = jest.fn();
    const linking = fakeLinking(P);
    const stop = watchPairLinks(onLink, linking.port, () => 0);
    stop();
    await settle();
    expect(onLink).not.toHaveBeenCalled();
  });

  test('never opens, fetches or prints the address', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.reject(new Error('no network')));
    const logs = ['log', 'info', 'warn', 'error', 'debug'].map(level => jest.spyOn(console, level as 'log').mockImplementation(() => undefined));
    const openURL = jest.fn();
    const linking = { ...fakeLinking(P).port, openURL } as LinkingPort & { openURL: jest.Mock };
    watchPairLinks(() => undefined, linking, () => 0);
    await settle();
    expect(openURL).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const spy of logs) expect(spy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    for (const spy of logs) spy.mockRestore();
  });
});

// Android, reaberto pelos Recentes depois de o processo morrer, devolve ao
// `getInitialURL` o link que abriu a Activity. O app lembra só o resumo.
describe('consumed pairing links', () => {
  test('a delivered opening link does not come back after the process dies', async () => {
    const device = deviceStore();
    let clock = 1_000;
    const first = jest.fn();
    watchPairLinks(first, fakeLinking(P).port, () => clock, consumedLinks(device.store));
    await settle();
    expect(first).toHaveBeenCalledTimes(1);

    // Processo novo, mesmo armazenamento, a mesma intenção velha minutos depois.
    clock += 5 * 60_000;
    const reopened = jest.fn();
    watchPairLinks(reopened, fakeLinking(P).port, () => clock, consumedLinks(device.store));
    await settle();
    expect(reopened).not.toHaveBeenCalled();

    // Um link novo, na abertura ou pelo evento, passa.
    const fresh = jest.fn();
    const linking = fakeLinking(B);
    watchPairLinks(fresh, linking.port, () => clock, consumedLinks(device.store));
    await settle();
    linking.emit(`https://cialai.com.br/p#CIALAI2.${'C'.repeat(120)}`);
    await settle();
    expect(fresh.mock.calls.map(([link]) => link.kind)).toEqual(['broto', 'desktop']);
  });

  test('a link that arrived by the event is also remembered for a later reopening', async () => {
    const device = deviceStore();
    const linking = fakeLinking(null);
    watchPairLinks(() => undefined, linking.port, () => 0, consumedLinks(device.store));
    await settle();
    linking.emit(P);
    await settle();
    const reopened = jest.fn();
    watchPairLinks(reopened, fakeLinking(P).port, () => 60_000, consumedLinks(device.store));
    await settle();
    expect(reopened).not.toHaveBeenCalled();
  });

  test('the memory expires after a day and keeps at most sixteen links', async () => {
    const device = deviceStore();
    const memory = consumedLinks(device.store);
    await memory.add(DESKTOP, 0);
    await expect(memory.has(DESKTOP, CONSUMED_LINK_TTL_MS - 1)).resolves.toBe(true);
    await expect(memory.has(DESKTOP, CONSUMED_LINK_TTL_MS)).resolves.toBe(false);
    for (let index = 0; index < 20; index += 1) await memory.add(`CIALAI2.${String(index).padStart(4, 'A')}`, 10);
    expect(JSON.parse(device.values.get(CONSUMED_LINKS_KEY) ?? '[]')).toHaveLength(16);
    await expect(memory.has('CIALAI2.AAA0', 10)).resolves.toBe(false);
    await expect(memory.has('CIALAI2.AA19', 10)).resolves.toBe(true);
  });

  test('only a salted SHA-256 digest is stored, never the link or the payload', async () => {
    const device = deviceStore();
    watchPairLinks(() => undefined, fakeLinking(P).port, () => 7, consumedLinks(device.store));
    await settle();
    const raw = device.values.get(CONSUMED_LINKS_KEY) ?? '';
    expect(JSON.parse(raw)).toEqual([{ digest: linkDigest(DESKTOP), at: 7 }]);
    expect(linkDigest(DESKTOP)).toMatch(/^[0-9a-f]{64}$/);
    expect(raw).not.toContain('cialai.com.br');
    expect(raw).not.toContain('CIALAI2');
    expect(raw).not.toContain('A'.repeat(8));
    // O resumo é o do texto com o rótulo do uso, não o do texto puro.
    expect(linkDigest(DESKTOP)).not.toBe(sha256Hex(DESKTOP));
  });

  test('a damaged or unreadable memory lets the link through to the confirmation', async () => {
    const device = deviceStore();
    device.values.set(CONSUMED_LINKS_KEY, '{not json');
    const onLink = jest.fn();
    watchPairLinks(onLink, fakeLinking(P).port, () => 0, consumedLinks(device.store));
    await settle();
    expect(onLink).toHaveBeenCalledTimes(1);
    const broken = jest.fn();
    const failing: KeyValueStore = { get: () => Promise.reject(new Error('locked')), set: () => Promise.reject(new Error('locked')) };
    watchPairLinks(broken, fakeLinking(B).port, () => 0, consumedLinks(failing));
    await settle();
    expect(broken).toHaveBeenCalledTimes(1);
  });

  test('the default memory lives in the device store under its own key', async () => {
    watchPairLinks(() => undefined, fakeLinking(P).port, () => 3);
    await settle();
    expect([...mockSecure.keys()]).toEqual([CONSUMED_LINKS_KEY]);
    expect(mockSecure.get(CONSUMED_LINKS_KEY)).not.toContain(DESKTOP.slice(8, 40));
  });
});

describe('sha256', () => {
  test.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
    ['a'.repeat(1_000), '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3']
  ])('matches the FIPS 180-4 vector for %#', (input, digest) => {
    expect(sha256Hex(input)).toBe(digest);
  });

  test('hashes UTF-8 bytes and long texts like Node does', () => {
    for (const text of ['é', '電', '🌱', `CIALAI2.${'x'.repeat(200)}`]) {
      expect(sha256Hex(text)).toBe(createHash('sha256').update(text).digest('hex'));
    }
  });
});
