// SPDX-License-Identifier: Apache-2.0
// QR do pareamento em link, decisão 083. O computador monta o link com o
// payload de hoje no fragmento, e o teste passa o resultado pelo leitor real
// do app, `apps/mobile/src/links/pair-link.ts`, compilado aqui pelo esbuild:
// se um lado mudar a grafia sem o outro, este teste quebra.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const QRCode = require('qrcode');

const readerSource = path.resolve(__dirname, '../../../../apps/mobile/src/links/pair-link.ts');
const loadModel = () => import('../../src/desktop/tunnel-model.js');

function loadReader() {
  const { code } = transformSync(readFileSync(readerSource, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2020' });
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports });
  return module.exports;
}

// Payload no formato do sidecar: prefixo e base64url sem preenchimento.
const payloadOf = (json) => `CIALAI2.${Buffer.from(json).toString('base64url')}`;
const demoPayload = payloadOf(JSON.stringify({ v: 2, demo: true, pairId: 'p_demo_1', onion: 'q7c3m2tzl5xv4nfk6r6yh3wjp2ds5bgae4u7okv5x2lm3hn6fw4cyqad.onion' }));
// Teto do codec em Go: 700 bytes de JSON. Bytes aleatórios são o pior caso
// para o QR, porque não deixam trecho que caiba num modo mais compacto.
const maxPayload = payloadOf(randomBytes(700));

test('o link é o prefixo exato seguido do payload como veio', async () => {
  const { PAIR_LINK_PREFIX, pairLink } = await loadModel();
  assert.equal(PAIR_LINK_PREFIX, 'https://cialai.com.br/p#');
  for (const payload of [demoPayload, maxPayload, 'CIALAI2.a-b_c']) {
    const link = pairLink(payload);
    assert.equal(link, `https://cialai.com.br/p#${payload}`);
    assert.equal(link.slice(PAIR_LINK_PREFIX.length), payload, 'o payload entra sem codificar');
    assert.doesNotMatch(link, /%|www\.|\/p\/|\?/, 'sem codificação, sem www, sem barra depois de p e sem query');
  }
});

test('o leitor do app aceita o link montado e devolve o mesmo payload', async () => {
  const { pairLink } = await loadModel();
  const { readPairLink, pairCodeFromText } = loadReader();
  for (const payload of [demoPayload, maxPayload]) {
    assert.deepEqual({ ...readPairLink(pairLink(payload)) }, { kind: 'desktop', payload, source: 'link' });
    assert.equal(pairCodeFromText(pairLink(payload)), payload, 'Colar código e o leitor interno chegam ao mesmo texto puro');
  }
  // As grafias que o app recusa, para nenhuma escapar do desktop por engano.
  for (const wrong of [`https://cialai.com.br/p/#${demoPayload}`, `https://www.cialai.com.br/p#${demoPayload}`, `http://cialai.com.br/p#${demoPayload}`, `https://cialai.com.br/p#${encodeURIComponent(`${demoPayload}=`)}`]) {
    assert.equal(readPairLink(wrong), null, wrong.slice(0, 40));
  }
});

test('o QR desenha o texto puro ou o link, e o padrão é uma constante só', async () => {
  const { PAIR_QR_DEFAULT, PAIR_QR_MODES, PAIR_QR_SIZE, normalizePairQrMode, pairLink, pairQrText } = await loadModel();
  assert.deepEqual([...PAIR_QR_MODES], ['text', 'link']);
  // Desde a 0.8.0 o padrão é o link: a câmera do iPhone oferece buscar no
  // Google o texto puro. O texto fica como saída para o app antigo.
  assert.equal(PAIR_QR_DEFAULT, 'link');
  assert.equal(pairQrText(demoPayload, 'text'), demoPayload);
  assert.equal(pairQrText(demoPayload, 'link'), pairLink(demoPayload));
  assert.equal(pairQrText(demoPayload), pairQrText(demoPayload, PAIR_QR_DEFAULT));
  assert.equal(normalizePairQrMode('qualquer'), PAIR_QR_DEFAULT);
  for (const empty of [undefined, null, '', 42]) assert.equal(pairQrText(empty, 'link'), '', 'sem payload não há QR');
  assert.deepEqual({ ...PAIR_QR_SIZE }, { text: 280, link: 320 });
});

// Medição com a biblioteca do próprio diálogo, nas mesmas opções.
function measure(text, width) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const modules = qr.modules.size + 4; // margem de 2 módulos de cada lado
  return { version: qr.version, pxPerModule: width / modules };
}

test('no teto do payload o QR em link cabe e o módulo fica com 2,5 px ou mais', async () => {
  const { PAIR_QR_SIZE, pairLink } = await loadModel();
  const text = measure(maxPayload, PAIR_QR_SIZE.text);
  const link = measure(pairLink(maxPayload), PAIR_QR_SIZE.link);
  assert.equal(text.version, 25, 'texto puro de 942 caracteres');
  assert.equal(link.version, 25, 'o prefixo não muda a versão no teto');
  assert.ok(link.pxPerModule >= 2.5, `link com ${link.pxPerModule.toFixed(2)} px por módulo`);
  // O texto puro continua como sempre foi, abaixo de 2,5 px no teto; a prova
  // com a câmera de um celular de verdade decide se ele também cresce.
  assert.ok(text.pxPerModule < 2.5);
});
