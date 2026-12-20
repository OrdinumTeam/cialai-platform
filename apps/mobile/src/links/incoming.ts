import { Linking } from 'react-native';

import { readPairLink, type PairLink } from './pair-link';

// O sistema pode entregar o mesmo link duas vezes, na abertura e no evento.
// A segunda entrega do mesmo texto dentro deste prazo é descartada; depois
// dele, ler o mesmo QR de novo volta a valer.
export const DUPLICATE_LINK_WINDOW_MS = 10_000;

export type LinkingPort = {
  getInitialURL: () => Promise<string | null | undefined>;
  addEventListener: (type: 'url', handler: (event: { url?: unknown }) => void) => { remove: () => void };
};

// Entrada única dos links que o sistema entrega ao app: o da abertura, por
// `getInitialURL`, e os seguintes, pelo evento `url`. Só um link de
// pareamento no formato exato chega a quem ouve; o resto some sem rastro. O
// endereço nunca é aberto, consultado, guardado nem escrito em log.
export function watchPairLinks(onLink: (link: PairLink) => void, linking: LinkingPort = Linking as LinkingPort,
  now: () => number = Date.now): () => void {
  let stopped = false;
  let last: { url: string; at: number } | null = null;

  const take = (url: unknown) => {
    if (stopped) return;
    const link = readPairLink(url);
    if (!link) return;
    const at = now();
    if (last && last.url === url && at - last.at < DUPLICATE_LINK_WINDOW_MS) return;
    last = { url: url as string, at };
    onLink(link);
  };

  const subscription = linking.addEventListener('url', event => {
    try {
      take(event?.url);
    } catch {
      // Um link malformado nunca derruba o app.
    }
  });
  void Promise.resolve()
    .then(() => linking.getInitialURL())
    .then(take)
    .catch(() => undefined);

  return () => {
    stopped = true;
    last = null;
    subscription.remove();
  };
}
