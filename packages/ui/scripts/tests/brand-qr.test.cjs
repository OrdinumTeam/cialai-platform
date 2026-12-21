// SPDX-License-Identifier: Apache-2.0
// QR da marca, o mesmo do pareamento e do Broto. A leitura manda no desenho:
// o símbolo é o QR de correção M de antes, a placa do mascote só entra quando
// cabe na correção, e o desenho volta exato pelo leitor do autoteste, que
// corrige os módulos que a placa apaga.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const QRCode = require('qrcode');

const loadBrand = () => import('../../src/components/brand-qr.js');
const loadReader = () => import('../../../../tools/selftest/qr.js');
const component = readFileSync(path.resolve(__dirname, '../../src/components/BrandQr.jsx'), 'utf8');
const pairing = readFileSync(path.resolve(__dirname, '../../src/desktop/PairingDialog.jsx'), 'utf8');
const broto = readFileSync(path.resolve(__dirname, '../../src/broto/main.jsx'), 'utf8');

function rasterize(brand, model, modulePx) {
  const side = (model.size + brand.BRAND_QR_MARGIN * 2) * modulePx;
  const data = new Uint8ClampedArray(side * side * 4);
  const colors = new Set();
  const ctx = {
    fillStyle: '#000000',
    fillRect(x, y, width, height) {
      colors.add(this.fillStyle);
      const rgb = [1, 3, 5].map((index) => parseInt(this.fillStyle.slice(index, index + 2), 16));
      assert.ok(Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(width) && Number.isInteger(height), 'todo pixel do desenho cai em pixel inteiro');
      for (let row = y; row < y + height; row += 1) for (let col = x; col < x + width; col += 1) data.set([...rgb, 255], (row * side + col) * 4);
    },
  };
  brand.drawBrandQr(ctx, model, modulePx);
  return { image: { data, width: side, height: side }, colors };
}

const pairPayload = (bytes) => `CIALAI2.${randomBytes(bytes).toString('base64url')}`;
const brotoPayload = (bytes) => `CIALAIQ1.${randomBytes(bytes).toString('base64url')}`;

test('o mascote é o do instalador, 24 por 36 pixels nas cinco cores', async () => {
  const { MASCOT, MASCOT_COLORS } = await loadBrand();
  assert.equal(MASCOT.length, 36);
  for (const line of MASCOT) assert.match(line, /^[pmuls.]{24}$/);
  assert.deepEqual(MASCOT_COLORS, { p: '#ff87af', m: '#d70087', u: '#5f005f', l: '#ffd7ff', s: '#ffafd7' });
});

test('o símbolo é o QR de correção M de antes, com a placa dentro da conta', async () => {
  const brand = await loadBrand();
  for (const text of [pairPayload(160), `https://cialai.com.br/p#${pairPayload(160)}`, pairPayload(700), `https://cialai.com.br/p#${pairPayload(700)}`, brotoPayload(150), `https://cialai.com.br/b#${brotoPayload(700)}`]) {
    const model = brand.brandQrModel(text);
    assert.equal(model.level, 'M');
    assert.equal(model.version, QRCode.create(text, { errorCorrectionLevel: 'M' }).version, 'mesma versão do QR de antes');
    assert.ok(model.plate, `o mascote cabe no QR de ${text.length} caracteres`);
    assert.ok(model.load <= brand.MASCOT_MAX_LOAD, `a placa gasta ${model.load} da correção`);
  }
});

test('o desenho da marca volta exato pelo leitor que corrige erros, em densidade 1 e 2', async () => {
  const brand = await loadBrand();
  const { decodeImage } = await loadReader();
  for (const [text, css] of [[`https://cialai.com.br/p#${pairPayload(700)}`, 320], [pairPayload(700), 280], [`https://cialai.com.br/b#${brotoPayload(150)}`, 280], [brotoPayload(150), 280]]) {
    const model = brand.brandQrModel(text);
    for (const dpr of [1, 2]) {
      const modulePx = brand.brandQrModulePx(model, css, dpr);
      assert.equal(modulePx % model.plate.pixelsPerModule, 0, 'o pixel do mascote cai em pixel inteiro');
      assert.ok(modulePx * (model.size + 4) >= css * dpr, 'o canvas tem pelo menos os pixels da tela');
      const { image, colors } = rasterize(brand, model, modulePx);
      const read = decodeImage(image);
      assert.equal(read.text, text);
      assert.ok(read.corrected > 0, 'a placa apagou módulos e a correção os devolveu');
      assert.ok(colors.has(brand.BRAND_QR_EYE) && colors.has(brand.MASCOT_COLORS.m), 'olhos e mascote na cor da marca');
    }
  }
});

test('sem a correção de erro, o desenho da marca não lê: a prova não passa sem ler', async () => {
  const brand = await loadBrand();
  const text = `https://cialai.com.br/p#${pairPayload(700)}`;
  const model = brand.brandQrModel(text);
  const { image } = rasterize(brand, model, 4);
  const { modulesFromImage } = await loadReader();
  const { dark, size } = modulesFromImage(image);
  const reference = QRCode.create(text, { errorCorrectionLevel: 'M', version: model.version, maskPattern: model.symbol.maskPattern }).modules;
  let differences = 0;
  for (let row = 0; row < size; row += 1) for (let col = 0; col < size; col += 1) if (dark(row, col) !== Boolean(reference.get(row, col))) differences += 1;
  assert.ok(differences > 20, `a placa precisa apagar módulos de verdade: ${differences}`);
});

test('o componente carrega o desenho só com o QR, e os dois QR usam o mesmo componente', () => {
  assert.match(component, /import\('\.\/brand-qr\.js'\)/);
  assert.doesNotMatch(component, /from 'qrcode'|from '\.\/brand-qr\.js'/, 'nada do desenho entra na primeira pintura');
  assert.match(pairing, /<BrandQr text=\{qrText\} size=\{qrSize\}/);
  assert.match(broto, /<BrandQr text=\{text\} size=\{BROTO_QR_SIZE\}/);
  for (const source of [pairing, broto]) assert.doesNotMatch(source, /from 'qrcode'/);
});
