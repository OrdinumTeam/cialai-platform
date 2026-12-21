// SPDX-License-Identifier: Apache-2.0
// Formato do QR do Broto, pela decisão 083 e a tarefa QRL-5, no mesmo molde do
// pareamento do celular. `link` põe o payload `CIALAIQ1.` no fragmento de
// https://cialai.com.br/b, que a câmera do celular entrega ao app a partir da
// 0.8.0 e que nunca vai ao servidor. `text` é o payload puro, que o app 0.7 ou
// mais antigo lê. A tela abre no link: apontada para o texto puro, a câmera
// do iPhone oferece buscar o código inteiro no Google.
export const BROTO_QR_DEFAULT = 'link';
export const BROTO_QR_MODES = Object.freeze(['text', 'link']);
// Exatamente o que `apps/mobile/src/links/pair-link.ts` aceita no caminho /b.
export const BROTO_LINK_PREFIX = 'https://cialai.com.br/b#';
export const BROTO_LINK_APP_VERSION = '0.8.0';
// Lado do QR em px nos dois formatos: a janela do Broto encolhe até 360 px.
export const BROTO_QR_SIZE = 280;

export const normalizeBrotoQrMode = (mode) => (BROTO_QR_MODES.includes(mode) ? mode : BROTO_QR_DEFAULT);

// Texto desenhado no QR; o payload entra como veio, sem codificar.
export function brotoQrText(payload, mode = BROTO_QR_DEFAULT) {
  if (typeof payload !== 'string' || !payload) return '';
  return normalizeBrotoQrMode(mode) === 'link' ? `${BROTO_LINK_PREFIX}${payload}` : payload;
}
