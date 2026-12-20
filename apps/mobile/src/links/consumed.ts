import * as SecureStore from 'expo-secure-store';

import { sha256Hex } from './sha256';

// Links de pareamento já entregues ao app. No Android, reabrir pelos Recentes
// depois de o processo morrer devolve ao `getInitialURL` a intenção que abriu
// a Activity, com o link velho. Para ele não voltar, o app lembra só um resumo
// SHA-256 de cada link entregue, nunca o link nem o texto do QR.
export const CONSUMED_LINKS_KEY = 'cialai.links.consumed';
// O código vale 10 minutos e o do Broto 12. Cada QR tem texto único, então
// nada legítimo repete um resumo depois disso: guardar um dia só evita que o
// link velho volte horas depois com o erro de código expirado.
export const CONSUMED_LINK_TTL_MS = 24 * 60 * 60 * 1_000;
export const MAX_CONSUMED_LINKS = 16;

const DIGEST = /^[0-9a-f]{64}$/;

type Entry = { digest: string; at: number };

export type KeyValueStore = {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
};

export type ConsumedLinks = {
  has: (payload: string, at: number) => Promise<boolean>;
  add: (payload: string, at: number) => Promise<void>;
};

// Separado por domínio: o mesmo texto em outro uso nunca dá o mesmo resumo.
export const linkDigest = (payload: string) => sha256Hex(`cialai.pair-link.v1\n${payload}`);

function entriesOf(raw: string | null, at: number): Entry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is Entry =>
      typeof entry === 'object' && entry !== null && typeof entry.digest === 'string' && DIGEST.test(entry.digest) &&
      typeof entry.at === 'number' && Number.isFinite(entry.at) && at - entry.at < CONSUMED_LINK_TTL_MS)
      .slice(-MAX_CONSUMED_LINKS);
  } catch {
    return [];
  }
}

const secureStore: KeyValueStore = {
  get: key => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value)
};

export function consumedLinks(store: KeyValueStore = secureStore): ConsumedLinks {
  // As gravações vão em fila: duas entregas seguidas não se sobrescrevem.
  let queue: Promise<unknown> = Promise.resolve();
  const read = async (at: number) => entriesOf(await store.get(CONSUMED_LINKS_KEY), at);
  return {
    has: async (payload, at) => {
      await queue.catch(() => undefined);
      const digest = linkDigest(payload);
      return (await read(at)).some(entry => entry.digest === digest);
    },
    add: (payload, at) => {
      const digest = linkDigest(payload);
      const write = queue.catch(() => undefined).then(async () => {
        const kept = (await read(at)).filter(entry => entry.digest !== digest);
        const next = [...kept, { digest, at }].slice(-MAX_CONSUMED_LINKS);
        await store.set(CONSUMED_LINKS_KEY, JSON.stringify(next));
      });
      queue = write;
      return write;
    }
  };
}
