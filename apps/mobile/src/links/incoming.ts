import { Linking } from 'react-native';

import { consumedLinks, type ConsumedLinks } from './consumed';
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
// endereço nunca é aberto, consultado nem escrito em log; do link entregue
// fica guardado só o resumo, para o da abertura não voltar pelos Recentes.
export function watchPairLinks(onLink: (link: PairLink) => void, linking: LinkingPort = Linking as LinkingPort,
  now: () => number = Date.now, consumed: ConsumedLinks = consumedLinks()): () => void {
  let stopped = false;
  let last: { url: string; at: number } | null = null;

  const deliver = (link: PairLink, at: number) => {
    if (stopped) return;
    void consumed.add(link.payload, at).catch(() => undefined);
    onLink(link);
  };

  const take = (url: unknown, opening: boolean): Promise<void> | void => {
    if (stopped) return;
    const link = readPairLink(url);
    if (!link) return;
    const at = now();
    if (last && last.url === url && at - last.at < DUPLICATE_LINK_WINDOW_MS) return;
    last = { url: url as string, at };
    if (!opening) return deliver(link, at);
    // Só a abertura pode trazer uma intenção velha: a que já foi entregue some.
    // Sem conseguir ler o que foi entregue, o link segue, e ainda para na
    // confirmação como qualquer outro.
    return consumed.has(link.payload, at)
      .catch(() => false)
      .then(seen => { if (!seen) deliver(link, at); });
  };

  const subscription = linking.addEventListener('url', event => {
    try {
      void take(event?.url, false);
    } catch {
      // Um link malformado nunca derruba o app.
    }
  });
  void Promise.resolve()
    .then(() => linking.getInitialURL())
    .then(url => take(url, true))
    .catch(() => undefined);

  return () => {
    stopped = true;
    last = null;
    subscription.remove();
  };
}
