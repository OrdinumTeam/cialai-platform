// Leitor do QR de pareamento em forma de link, pela decisão 083: o payload de
// hoje vai no fragmento de https://cialai.com.br/p ou /b. Função pura sobre o
// texto, sem `URL`: o do React Native é uma aproximação por expressões e não
// serve para decidir segurança. O app nunca abre o endereço nem o consulta.

// Domínio e caminhos que o app declara no iOS e no Android, em app.config.ts.
export const PAIR_LINK_HOST = 'cialai.com.br';
export const PAIR_LINK_PATHS = ['/p', '/b'] as const;
// O payload do celular cabe em menos de mil caracteres e o do Broto em 1200.
export const PAIR_LINK_MAX_LENGTH = 2048;

export type PairLinkKind = 'desktop' | 'broto';
export type PairLink = { kind: PairLinkKind; payload: string; source: 'link' };

// Cada caminho só aceita o prefixo do seu QR: CIALAI2. no celular, CIALAIQ1. no Broto.
const PREFIX_BY_PATH: Readonly<Record<(typeof PAIR_LINK_PATHS)[number], { kind: PairLinkKind; prefix: string }>> = {
  '/p': { kind: 'desktop', prefix: 'CIALAI2.' },
  '/b': { kind: 'broto', prefix: 'CIALAIQ1.' }
};

// Texto inteiro casado de uma vez: esquema, host exato, caminho exato e
// fragmento. Sem usuário, porta, query, barra a mais nem codificação.
const LINK = /^https:\/\/cialai\.com\.br(\/[pb])#([A-Za-z0-9_.-]+)$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

// Devolve o mesmo texto que o leitor de QR devolveria, com a origem link.
// Qualquer coisa fora do formato é recusada sem exceção.
export function readPairLink(value: unknown): PairLink | null {
  if (typeof value !== 'string' || value.length > PAIR_LINK_MAX_LENGTH) return null;
  const match = LINK.exec(value);
  if (!match) return null;
  const expected = PREFIX_BY_PATH[match[1] as keyof typeof PREFIX_BY_PATH];
  const fragment = match[2] ?? '';
  if (!expected || !fragment.startsWith(expected.prefix)) return null;
  if (!BASE64URL.test(fragment.slice(expected.prefix.length))) return null;
  return { kind: expected.kind, payload: fragment, source: 'link' };
}

// Leitor interno e Colar código: o link vira o texto puro; qualquer outro
// texto segue como veio, para a inspeção de hoje decidir e dar o mesmo erro.
export function pairCodeFromText(value: string): string {
  return readPairLink(value)?.payload ?? value;
}

// Endereço de pareamento no site, em qualquer grafia. A casca não entrega um
// destes ao sistema, nem quando a página pede: o app nunca abre o endereço.
const PAIR_ADDRESS = /^https?:\/\/(?:[^/?#]*@)?cialai\.com\.br\.?(?::\d*)?\/+(?:p|b|%70|%62)(?:\.html)?(?:[/?#;]|$)/i;

export function isPairLinkAddress(value: string): boolean {
  return PAIR_ADDRESS.test(value.trim());
}
