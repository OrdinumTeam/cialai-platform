// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const path = `${root}/tools/selftest/selftest-app.js`;
assert.ok(existsSync(path), 'Missing in-app selftest');
const selftest = readFileSync(path, 'utf8');
const read = (file) => readFileSync(`${root}/${file}`, 'utf8');
const main = read('packages/ui/src/desktop/main.jsx');
const commands = read('apps/desktop/src-tauri/src/commands.rs');
const lib = read('apps/desktop/src-tauri/src/lib.rs');
const supervisor = read('apps/desktop/src-tauri/src/tunnel/supervisor.rs');
const config = JSON.parse(read('apps/desktop/src-tauri/tauri.selftest.conf.json'));

for (const contract of [
  'app_selftest_paths',
  'PTY real',
  'arquivos pelo Rust',
  'arraste entre pastas',
  'caminho no terminal',
  'editor de CSV',
  'Dev Browser',
  'preferências e shell',
  'rede automática',
  'QR de pareamento',
  'painel de dispositivos',
  'app_request_quit',
]) assert.match(selftest, new RegExp(contract), `Missing selftest contract: ${contract}`);

assert.doesNotMatch(selftest, /\/Users\/[^/]+\/Github Projects|\.ordinum|\/tmp\/oc-selftest/);
assert.match(main, /tools\/selftest\/selftest-app\.js/);
assert.match(commands, /pub fn app_selftest_paths/);
assert.match(lib, /commands::app_selftest_paths/);
assert.match(config.build.devUrl, /cialai_selftest=1/);
assert.match(config.build.devUrl, /onboarding=skip/);

// Rede automática: o roteiro só observa. A rede sobe pelo TunnelContext, sem
// preferência gravada, sem net.start ou pair.begin próprios e sem campo.
for (const forbidden of [/set_preferences/, /'net\.start'/, /'pair\.begin'/, /tunnel_delete_api_key/, /\.value = /, /dispatchEvent\(new (InputEvent|KeyboardEvent)/]) {
  assert.doesNotMatch(selftest, forbidden, `O cenário de rede não pode configurar nada: ${forbidden}`);
}
for (const contract of [
  "invoke('get_preferences')",
  'NETWORK_FIELDS.join()',
  "document.querySelector('.mac-tunnel-status')",
  "tunnelObserver.observe(status, { subtree: true, childList: true, characterData: true })",
  "command: 'net.status'",
  'status.click()',
  "document.querySelector('.mac-pair__qr canvas')",
  "canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)",
  'pairQrPayload(qr.text, opened, PAIR_LINK_PREFIX)',
  "translate('desktop.access.reserve')",
  "dialog.querySelector('.mac-pair__notice')",
  "'.mac-pair__qr canvas { filter: blur(14px); }'",
  "translate('shared.action.close')",
  "navItem(translate('desktop.view.devices.label'))",
  "document.querySelector('#view-dispositivos')",
  "view.querySelector('.mac-access__link')",
  "checks.length !== DIAGNOSTIC_CHECKS",
  "navItem(translate('view.terminais.label'))",
]) assert.ok(selftest.includes(contract), `Contrato do cenário de rede ausente: ${contract}`);
// O observador fica no botão do ponto; no documento inteiro reprovava o Dev Browser.
assert.doesNotMatch(selftest, /observe\(document\.(documentElement|body)/);
// Payload, onion e endereços não vão para o relatório nem para o andamento.
assert.doesNotMatch(selftest, /\$\{qr\.text\}|\$\{[^}]*\.payload|\$\{[^}]*onion|\$\{[^}]*candidates|\$\{fingerprint\}/);

// Seletores e comandos que o cenário usa continuam onde a interface e o Rust os declaram.
const ui = (file) => read(`packages/ui/src/desktop/${file}`);
assert.match(ui('Toolbar.jsx'), /className=\{`mac-tunnel-status is-\$\{[^`]+`\} onClick=\{onOpenPair\}/);
assert.match(ui('Sidebar.jsx'), /className=\{`mac-nav-item/);
const pairing = ui('PairingDialog.jsx');
for (const contract of [/className=\{`mac-pair__qr/, /<BrandQr text=\{qrText\} size=\{qrSize\}/, /className="mac-pair__reserve"/, /className="mac-pair__notice"/, /<AppModal open=\{open\} title=\{translate\('desktop\.action\.pairPhone'\)\}/]) {
  assert.match(pairing, contract, `PairingDialog.jsx sem ${contract}`);
}
assert.match(read('packages/ui/src/components/ui.jsx'), /aria-label=\{translate\('shared\.action\.close'\)\}/);
const devices = ui('Devices.jsx');
for (const contract of [/id="view-dispositivos"/, /className="mac-devices__list-section"/, /aria-labelledby="advanced-identity"/, /mac-advanced__check-list/, /className="mac-devices__error" role="alert"/]) {
  assert.match(devices, contract, `Devices.jsx sem ${contract}`);
}
assert.match(ui('AccessPanel.jsx'), /mac-access__link" onClick=\{onDiagnostics\}/);
assert.match(ui('TunnelContext.jsx'), /Promise\.all\(\[invoke\('get_preferences'\), listenersRef\.current\]\)[\s\S]*startNetwork\(next\)/, 'a rede sobe sozinha ao abrir');
for (const command of ['tunnel_call', 'get_preferences']) assert.match(lib, new RegExp(`commands::${command},`), `lib.rs sem ${command}`);
for (const removed of ['tunnel_control_configure', 'tunnel_control_configure_saved', 'tunnel_control_rotate_api_key', 'tunnel_api_key_status']) {
  assert.ok(!lib.includes(removed) && !commands.includes(removed), `O comando do Headscale voltou: ${removed}`);
}
assert.match(supervisor, /const EDGE_COMMANDS: &\[&str\] = &\["net\.start"\];/, 'o Rust injeta os campos da borda em net.start');

// Constantes portáteis do cenário.
const portable = await import(pathToFileURL(`${root}tools/selftest/portable.js`).href);
assert.deepEqual(portable.NETWORK_READY_STATES, ['pairable', 'accessible']);
assert.deepEqual(portable.NETWORK_FIELDS, ['desktopName', 'keepAwakeWhileAgentWorks', 'keepAwakeWhilePaired', 'requireApproval']);
assert.equal(portable.PAIR_QR_PREFIX, 'CIALAI2.');
assert.equal(portable.DIAGNOSTIC_CHECKS, 11);
assert.ok(portable.NETWORK_READY_MS >= 60000, 'a primeira execução do Tor precisa de folga');
const preparing = portable.progressPattern((progress) => `preparando ${progress}%`);
assert.ok(preparing.test('preparando 0%') && preparing.test('preparando 100%'));
assert.ok(!preparing.test('preparando %') && !preparing.test('xpreparando 5%') && !preparing.test('preparando 5%.'));
assert.ok(portable.progressPattern((progress) => `Reserva (${progress}%) pronta?`).test('Reserva (42%) pronta?'), 'o texto traduzido é escapado');
const { dictionaries } = await import('@cialai/i18n');
for (const [locale, dictionary] of Object.entries(dictionaries)) {
  for (const key of ['desktop.tunnel.reservePreparing', 'desktop.access.reservePreparing']) {
    assert.ok(portable.progressPattern((progress) => dictionary[key].replace('{progress}', progress)).test(dictionary[key].replace('{progress}', '37')), `${locale} ${key}`);
  }
}

// Leitor de QR do roteiro contra a mesma biblioteca que desenha o diálogo.
const qr = await import(pathToFileURL(`${root}tools/selftest/qr.js`).href);
const require = createRequire(`${root}packages/ui/package.json`);
const QRCode = require('qrcode');
let symbols = 0;
for (let version = 1; version <= 40; version += 1) {
  for (const level of qr.LEVELS) {
    for (const text of ['A', '31415926535', 'CIALAI2 FIXTURE 42', 'CIALAI2.eyJ2IjoyLCJmaXh0dXJlIjp0cnVlfQ', 'ação ✓ 日本']) {
      let symbol;
      try { symbol = QRCode.create(text, { version, errorCorrectionLevel: level }); } catch (_error) { continue; }
      const decoded = qr.decodeModules((row, col) => Boolean(symbol.modules.get(row, col)), symbol.modules.size);
      assert.deepEqual(decoded, { text, version, level, corrected: 0 }, `QR ${version}${level} de ${JSON.stringify(text)}`);
      symbols += 1;
    }
  }
}
assert.ok(symbols > 700, `poucos símbolos conferidos: ${symbols}`);
// O diálogo desenha o texto do formato escolhido, decisão 083, pelo QR da
// marca, com o lado de PAIR_QR_SIZE. O desenho é o de `brand-qr.js`, que o
// roteiro lê do canvas; aqui o mesmo código desenha num raster e o leitor do
// roteiro lê de volta, corrigindo os módulos que o mascote apaga.
for (const contract of [
  /const \[qrMode, setQrMode\] = useState\(PAIR_QR_DEFAULT\)/,
  /const qrSize = PAIR_QR_SIZE\[qrMode\]/,
  /const qrText = pairQrText\(pair\?\.payload, qrMode\)/,
  /<BrandQr text=\{qrText\} size=\{qrSize\} label=\{translate\('desktop\.pair\.qrLabel'\)\} onError=\{drawFailed\} \/>/,
  /<div className="mac-pair" data-qr-mode=\{qrMode\}/,
  /className="btn btn-quiet btn-sm mac-pair__mode"/,
]) assert.match(pairing, contract, `PairingDialog.jsx sem ${contract}`);
const brandComponent = ui('../components/BrandQr.jsx');
assert.match(brandComponent, /renderBrandQr\(canvas\.current, text, \{ cssSize: size, dpr: window\.devicePixelRatio \|\| 1 \}\)/, 'o componente desenha com o lado de CSS e a densidade da tela');
assert.match(brandComponent, /import\('\.\/brand-qr\.js'\)/, 'o desenho carrega só com o QR');
const model = await import(pathToFileURL(`${root}packages/ui/src/desktop/tunnel-model.js`).href);
const brotoMode = await import(pathToFileURL(`${root}packages/ui/src/broto/qr-mode.js`).href);
const brand = await import(pathToFileURL(`${root}packages/ui/src/components/brand-qr.js`).href);
assert.deepEqual([...model.PAIR_QR_MODES], ['text', 'link']);
// Desde a 0.8.0 o diálogo abre no link, e o roteiro lê primeiro o link a
// 320 px; o texto puro, saída para o app antigo, segue com os 280 px de sempre.
assert.equal(model.PAIR_QR_DEFAULT, 'link', 'o formato padrão do QR mudou; confira o roteiro do autoteste');
assert.deepEqual({ ...model.PAIR_QR_SIZE }, { text: 280, link: 320 }, 'o lado do QR mudou; confira o leitor do autoteste');
assert.equal(model.PAIR_LINK_PREFIX, 'https://cialai.com.br/p#');
assert.equal(model.pairQrText('CIALAI2.eyJ2IjoyfQ'), 'https://cialai.com.br/p#CIALAI2.eyJ2IjoyfQ', 'sem formato pedido, o QR leva o link');
assert.equal(brotoMode.BROTO_QR_DEFAULT, 'link');
assert.equal(brotoMode.BROTO_LINK_PREFIX, 'https://cialai.com.br/b#');
assert.equal(brotoMode.brotoQrText('CIALAIQ1.eyJ2IjoxfQ', 'text'), 'CIALAIQ1.eyJ2IjoxfQ');
// O roteiro tira o prefixo do link do modelo, lê os dois formatos e não
// aceita um payload diferente nos dois.
for (const contract of [
  "import { PAIR_LINK_PREFIX, PAIR_QR_MODES } from '../../packages/ui/src/desktop/tunnel-model.js';",
  "dialog.querySelector('.mac-pair')?.dataset.qrMode",
  "dialog.querySelector('.mac-pair__mode')",
  'pairQrPayload(read.text, mode, PAIR_LINK_PREFIX)',
  'if (crossed !== before && crossed !== after)',
]) assert.ok(selftest.includes(contract), `Contrato do QR em dois formatos ausente: ${contract}`);

// Forma exata do texto lido em cada formato.
const sample = `CIALAI2.${Buffer.from('{"v":2}').toString('base64url')}`;
assert.equal(portable.pairQrPayload(sample, 'text', model.PAIR_LINK_PREFIX), sample);
assert.equal(portable.pairQrPayload(`${model.PAIR_LINK_PREFIX}${sample}`, 'link', model.PAIR_LINK_PREFIX), sample);
for (const [text, mode] of [
  [`${model.PAIR_LINK_PREFIX}${sample}`, 'text'],
  [sample, 'link'],
  [`https://www.cialai.com.br/p#${sample}`, 'link'],
  [`https://cialai.com.br/p/#${sample}`, 'link'],
  [`http://cialai.com.br/p#${sample}`, 'link'],
  [`${sample}=`, 'text'],
  ['CIALAI2.', 'text'],
  ['CIALAI1.eyJ2IjoxfQ', 'text'],
  [sample, 'outro'],
]) assert.equal(portable.pairQrPayload(text, mode, model.PAIR_LINK_PREFIX), null, `${mode} ${text.slice(0, 32)}`);

// Raster mínimo para o desenho da marca, com o que `drawBrandQr` usa de um
// contexto 2D: fillStyle e fillRect.
function rasterize(brandModel, modulePx) {
  const side = (brandModel.size + brand.BRAND_QR_MARGIN * 2) * modulePx;
  const data = new Uint8ClampedArray(side * side * 4);
  const ctx = {
    fillStyle: '#000000',
    fillRect(x, y, width, height) {
      const [r, g, b] = [1, 3, 5].map((index) => parseInt(this.fillStyle.slice(index, index + 2), 16));
      for (let row = Math.round(y); row < Math.round(y + height); row += 1) {
        for (let col = Math.round(x); col < Math.round(x + width); col += 1) data.set([r, g, b, 255], (row * side + col) * 4);
      }
    },
  };
  brand.drawBrandQr(ctx, brandModel, modulePx);
  return { data, width: side, height: side };
}

// Payload fictício em degraus que passam por toda versão até o teto de cada
// formato, do pareamento e do Broto, desenhado com o lado de cada tela, em
// densidade 1 e 2. Todo QR tem que voltar exato, na versão e correção do QR
// de antes, com o mascote e a correção de fato usada nos tamanhos reais, e a
// placa nunca pode gastar mais que o limite.
const QR_SIZES = [120, 732, 980, ...Array.from({ length: 30 }, (_, index) => 160 + index * 30)];
const surfaces = [
  ...model.PAIR_QR_MODES.map((mode) => ({ name: `pareamento ${mode}`, css: model.PAIR_QR_SIZE[mode], prefix: 'CIALAI2.', text: (payload) => model.pairQrText(payload, mode), payloadOf: (text) => portable.pairQrPayload(text, mode, model.PAIR_LINK_PREFIX) })),
  ...brotoMode.BROTO_QR_MODES.map((mode) => ({ name: `Broto ${mode}`, css: brotoMode.BROTO_QR_SIZE, prefix: 'CIALAIQ1.', text: (payload) => brotoMode.brotoQrText(payload, mode), payloadOf: (text) => (mode === 'link' ? text.slice(brotoMode.BROTO_LINK_PREFIX.length) : text) })),
];
let brandReads = 0;
for (const surface of surfaces) {
  for (const size of QR_SIZES) {
    const payload = `${surface.prefix}${Buffer.from(JSON.stringify({ v: 2, fixture: 'x'.repeat(size) })).toString('base64url')}`.slice(0, size);
    const text = surface.text(payload);
    const brandModel = brand.brandQrModel(text);
    // O payload real tem mais de 200 caracteres: o do Broto perto de 210 e o
    // do pareamento mais de 600. Abaixo disso o QR pode ficar sem mascote.
    if (size >= 200) assert.ok(brandModel.plate, `${surface.name}: o mascote não coube no QR de ${size} caracteres`);
    if (brandModel.plate) assert.ok(brandModel.load <= brand.MASCOT_MAX_LOAD, `${surface.name}: a placa gasta demais da correção`);
    assert.equal(brandModel.symbol.version, QRCode.create(text, { errorCorrectionLevel: 'M' }).version, `${surface.name}: o QR da marca mudou de versão em relação ao de antes`);
    for (const dpr of [1, 2]) {
      const decoded = qr.decodeImage(rasterize(brandModel, brand.brandQrModulePx(brandModel, surface.css, dpr)));
      assert.equal(decoded.text, text, `${surface.name}: o leitor não leu o QR da marca de ${size} caracteres na versão ${brandModel.version}${brandModel.level}`);
      assert.equal(surface.payloadOf(decoded.text), payload, `${surface.name}: o payload não volta do QR`);
      assert.equal(decoded.level, brandModel.level);
      if (brandModel.plate) assert.ok(decoded.corrected > 0, `${surface.name}: o mascote não apagou nada, então a correção não foi posta à prova`);
      brandReads += 1;
    }
  }
}
// O leitor erra alto quando o estrago passa da correção, em vez de inventar.
const ruined = brand.brandQrModel(model.pairQrText(`CIALAI2.${'x'.repeat(700)}`, 'link'));
const ruinedImage = rasterize(ruined, 4);
// Um quarto do QR apagado no miolo, longe dos olhos e das linhas de tempo.
for (let y = Math.floor(ruinedImage.height * 0.25); y < Math.floor(ruinedImage.height * 0.75); y += 1) {
  for (let x = Math.floor(ruinedImage.width * 0.25); x < Math.floor(ruinedImage.width * 0.75); x += 1) ruinedImage.data.set([255, 255, 255, 255], (y * ruinedImage.width + x) * 4);
}
assert.throws(() => qr.decodeImage(ruinedImage), /mais erros do que a correção alcança/);
assert.throws(() => qr.decodeImage({ data: new Uint8ClampedArray(16 * 16 * 4).fill(255), width: 16, height: 16 }), /módulos escuros/);
// Um bloco escuro sem linhas de tempo não vira QR.
const block = new Uint8ClampedArray(100 * 100 * 4).fill(255);
for (let y = 25; y < 75; y += 1) for (let x = 25; x < 75; x += 1) block.fill(0, (y * 100 + x) * 4, (y * 100 + x) * 4 + 3);
assert.throws(() => qr.decodeImage({ data: block, width: 100, height: 100 }), /não parece um QR reto/);

console.log(`PASS selftest contract: isolated app paths, native PTY, files, drag, editor, browser and automatic network with the brand QR read back from the canvas with error correction, as plain text and as a link, for pairing and Broto; QR reader matched ${symbols} symbols and ${brandReads} brand QRs`);
