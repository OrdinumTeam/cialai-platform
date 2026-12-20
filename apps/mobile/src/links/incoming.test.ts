import { DUPLICATE_LINK_WINDOW_MS, watchPairLinks, type LinkingPort } from './incoming';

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
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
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
