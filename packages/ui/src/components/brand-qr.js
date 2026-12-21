// SPDX-License-Identifier: Apache-2.0
// QR da marca: a matriz vem da biblioteca `qrcode` e o desenho é próprio. Os
// módulos de dado ficam escuros e quadrados sobre branco, os três olhos ganham
// o miolo na cor da marca e o mascote do instalador entra no centro, numa
// placa clara alinhada à grade, com cada pixel dele igual a meio módulo.
//
// A leitura manda no desenho. O símbolo é o mesmo do QR de antes, correção M
// na menor versão, para nenhum leitor perder pelo tamanho do módulo: a prova
// mostrou o zbar sem ler com perspectiva da versão 13 em diante, com ou sem
// mascote. A placa apaga módulos de dado, então ela só entra quando o pior
// bloco de correção perde no máximo MASCOT_MAX_LOAD do que consegue corrigir;
// o mascote usa meio módulo por pixel e, em QR pequeno, um quarto de módulo,
// o que deixa o tamanho dele na tela quase igual nos dois casos. Este módulo
// só carrega junto com o QR, por import dinâmico, fora da primeira pintura.
import QRCode from 'qrcode';

export const BRAND_QR_DARK = '#241321';
export const BRAND_QR_LIGHT = '#ffffff';
// Miolo dos olhos e brilho dos módulos: escuros o bastante para todo leitor.
export const BRAND_QR_EYE = '#d70087';
export const BRAND_QR_SHINE = '#4a2140';
// Zona de silêncio em módulos, a mesma do QR de antes.
export const BRAND_QR_MARGIN = 2;
// Fração da capacidade de correção do pior bloco que a placa pode gastar. O
// resto fica para o reflexo, o desfoque e o ângulo da câmera.
export const MASCOT_MAX_LOAD = 0.5;

// Mascote do instalador, um caractere por pixel: p cabeça rosa, m olhos
// magenta, u antenas e queixo ameixa, l rosto claro, s rosa médio e ponto
// para vazio. Cores dos códigos 211, 162, 53, 225 e 218 de 256 cores.
export const MASCOT = Object.freeze([
  '...........pp...........',
  'uu.......pppppp.......uu',
  'uu......pppppppp......uu',
  '.uu....pppppppppp....uu.',
  '..u...pppppppppppp...u..',
  '..uu.pppppppppppppp.uu..',
  '...uppppppppppppppppu...',
  '...uuppppppppppppppuu...',
  '..ppuuppppppppppppuupp..',
  '..ppuuppppppppppppuupp..',
  '.ppppuuppppppppppuupppp.',
  '.ppppuuppppppppppuupppp.',
  '..ppppuppppppppppupppp..',
  '...pppuuppppppppuuppp...',
  '....pppuppppppppuppp....',
  '.mm.pppuupp..ppuuppp.mm.',
  '.mm..ppuup....puupp..mm.',
  '.mmm..ppuu.ss.uupp..mmm.',
  '.mmmm...uussssuu...mmmm.',
  '.msmmm.lsussssusl.mmmsm.',
  '.msmmm.lsuussuusl.mmmsm.',
  '.mmmmm.lluulluull.mmmmm.',
  '.mmmmm.lllullulll.mmmmm.',
  '..mmmm.llllllllll.mmmm..',
  '..mmmm.llllllllll.mmmm..',
  '...mmm.llllllllll.mmm...',
  '....mm.llllllllll.mm....',
  '......llllllllllll......',
  '......llllllllllll......',
  '.......llllllllll.......',
  '........llllllll........',
  '........llllllll........',
  '.........llllll.........',
  '.........uulluu.........',
  '..........uuuu..........',
  '...........uu...........',
]);
export const MASCOT_COLORS = Object.freeze({ p: '#ff87af', m: '#d70087', u: '#5f005f', l: '#ffd7ff', s: '#ffafd7' });
// Placas em módulos, da maior para a menor. Com meio módulo por pixel o
// mascote de 24 por 36 ocupa 12 por 18 módulos; com um quarto, 6 por 9. Os
// lados são ímpares para centrar no QR, que é ímpar, e a sobra em volta cai
// na grade dos pixels do mascote.
export const PLATES = Object.freeze([
  Object.freeze({ pixelsPerModule: 2, width: 15, height: 21 }),
  Object.freeze({ pixelsPerModule: 4, width: 9, height: 11 }),
]);
const MASCOT_WIDTH = 24;
const MASCOT_HEIGHT = 36;

// Blocos e palavras de correção por bloco, por versão, na ordem L, M, Q e H
// da norma ISO/IEC 18004.
const EC_BLOCKS = [
  [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];
const EC_PER_BLOCK = [
  [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const LEVEL_INDEX = { L: 0, M: 1, Q: 2, H: 3 };

// Bloco de correção de cada palavra, na ordem em que as palavras entram na
// matriz: dados entrelaçados, depois correção entrelaçada.
function codewordBlocks(version, level, total) {
  const blocks = EC_BLOCKS[LEVEL_INDEX[level]][version - 1];
  const ecPerBlock = EC_PER_BLOCK[LEVEL_INDEX[level]][version - 1];
  const dataTotal = total - blocks * ecPerBlock;
  const shortBlocks = blocks - (dataTotal % blocks);
  const shortLength = Math.floor(dataTotal / blocks);
  const order = [];
  for (let index = 0; index <= shortLength; index += 1) {
    for (let block = 0; block < blocks; block += 1) {
      if (index < shortLength + (block < shortBlocks ? 0 : 1)) order.push(block);
    }
  }
  for (let index = 0; index < ecPerBlock; index += 1) for (let block = 0; block < blocks; block += 1) order.push(block);
  return { order, blocks, ecPerBlock };
}

// Retângulo da placa, centrado, em módulos; nulo quando o QR é pequeno demais
// para ela sem encostar nos olhos e nas linhas de tempo.
export function plateRect(size, plate = PLATES[0]) {
  const x = (size - plate.width) / 2;
  const y = (size - plate.height) / 2;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 9 || y < 9) return null;
  return { x, y, width: plate.width, height: plate.height, pixelsPerModule: plate.pixelsPerModule };
}

// Os cantos da placa ficam de fora, em degrau, como pixel art.
function inPlate(rect, row, col) {
  if (row < rect.y || row >= rect.y + rect.height || col < rect.x || col >= rect.x + rect.width) return false;
  const top = row === rect.y;
  const bottom = row === rect.y + rect.height - 1;
  const left = col === rect.x;
  const right = col === rect.x + rect.width - 1;
  return !((top || bottom) && (left || right));
}

// Quanto da correção do pior bloco a placa gasta: palavras tocadas pela placa
// sobre as que o bloco corrige sem saber onde estão os erros.
export function plateLoad(symbol, rect) {
  const { size, data, reservedBit } = symbol.modules;
  const touched = new Set();
  let bit = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (const col of [right, right - 1]) {
        if (reservedBit[row * size + col]) continue;
        if (inPlate(rect, row, col)) touched.add(bit >> 3);
        bit += 1;
      }
    }
  }
  const { order, blocks, ecPerBlock } = codewordBlocks(symbol.version, levelName(symbol), Math.floor(bit / 8));
  const perBlock = new Array(blocks).fill(0);
  for (const codeword of touched) if (codeword < order.length) perBlock[order[codeword]] += 1;
  return Math.max(...perBlock) / Math.floor(ecPerBlock / 2);
}

// A biblioteca guarda o nível pelos bits do formato: M 00, L 01, H 10 e Q 11.
function levelName(symbol) {
  return ['M', 'L', 'H', 'Q'][symbol.errorCorrectionLevel.bit];
}

// Símbolo e placa para um texto: o QR de correção M de antes, com a maior
// placa que cabe na conta, ou sem mascote quando nenhuma cabe.
export function brandQrModel(text, { maxLoad = MASCOT_MAX_LOAD } = {}) {
  const symbol = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = symbol.modules.size;
  let best = { plate: null, load: Infinity };
  for (const candidate of PLATES) {
    const rect = plateRect(size, candidate);
    const load = rect ? plateLoad(symbol, rect) : Infinity;
    if (load <= maxLoad) { best = { plate: rect, load }; break; }
    if (load < best.load) best = { plate: null, load };
  }
  return { symbol, version: symbol.version, level: 'M', size, ...best };
}

// Pixels do canvas por módulo: múltiplo dos pixels do mascote por módulo,
// para cada pixel dele cair em pixel inteiro, e no mínimo o que a tela mostra.
export function brandQrModulePx(model, cssSize, dpr = 1) {
  const count = model.size + BRAND_QR_MARGIN * 2;
  const step = model.plate?.pixelsPerModule || 2;
  return Math.max(4, step * Math.ceil((cssSize * Math.min(3, Math.max(1, dpr))) / count / step));
}

const finderOrigin = (size) => [[0, 0], [0, size - 7], [size - 7, 0]];
const inFinder = (size, row, col) => finderOrigin(size).some(([top, left]) => row >= top && row < top + 7 && col >= left && col < left + 7);

// Desenha num contexto 2D que só precisa de fillStyle e fillRect.
export function drawBrandQr(ctx, model, modulePx) {
  const { size, plate } = model;
  const { data } = model.symbol.modules;
  const unit = modulePx;
  const offset = BRAND_QR_MARGIN * unit;
  const side = (size + BRAND_QR_MARGIN * 2) * unit;
  ctx.fillStyle = BRAND_QR_LIGHT;
  ctx.fillRect(0, 0, side, side);
  const shine = Math.max(1, Math.floor(unit / 4));
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (!data[row * size + col] || inFinder(size, row, col)) continue;
      if (plate && inPlate(plate, row, col)) continue;
      const x = offset + col * unit;
      const y = offset + row * unit;
      ctx.fillStyle = BRAND_QR_DARK;
      ctx.fillRect(x, y, unit, unit);
      // Brilho de pixel art no canto, sem tocar o centro que o leitor amostra.
      if (unit >= 4) { ctx.fillStyle = BRAND_QR_SHINE; ctx.fillRect(x, y, shine, shine); }
    }
  }
  // Olhos: anel escuro de 7 módulos e miolo de 3 na cor da marca, com um
  // brilho de meio módulo.
  for (const [top, left] of finderOrigin(size)) {
    const x = offset + left * unit;
    const y = offset + top * unit;
    ctx.fillStyle = BRAND_QR_DARK;
    ctx.fillRect(x, y, 7 * unit, unit);
    ctx.fillRect(x, y + 6 * unit, 7 * unit, unit);
    ctx.fillRect(x, y + unit, unit, 5 * unit);
    ctx.fillRect(x + 6 * unit, y + unit, unit, 5 * unit);
    ctx.fillStyle = BRAND_QR_EYE;
    ctx.fillRect(x + 2 * unit, y + 2 * unit, 3 * unit, 3 * unit);
    ctx.fillStyle = MASCOT_COLORS.s;
    ctx.fillRect(x + 2 * unit, y + 2 * unit, unit / 2, unit / 2);
  }
  if (!plate) return;
  const pixel = unit / plate.pixelsPerModule;
  const mascotX = offset + plate.x * unit + ((plate.width * plate.pixelsPerModule - MASCOT_WIDTH) / 2) * pixel;
  const mascotY = offset + plate.y * unit + ((plate.height * plate.pixelsPerModule - MASCOT_HEIGHT) / 2) * pixel;
  MASCOT.forEach((line, row) => {
    for (let col = 0; col < line.length; col += 1) {
      const color = MASCOT_COLORS[line[col]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(mascotX + col * pixel, mascotY + row * pixel, pixel, pixel);
    }
  });
}

// Desenha o texto no canvas com o lado em px de CSS que a folha de estilo dá.
export function renderBrandQr(canvas, text, { cssSize, dpr = 1 } = {}) {
  const model = brandQrModel(text);
  const unit = brandQrModulePx(model, cssSize, dpr);
  const side = (model.size + BRAND_QR_MARGIN * 2) * unit;
  if (canvas.width !== side) canvas.width = side;
  if (canvas.height !== side) canvas.height = side;
  const ctx = canvas.getContext('2d');
  drawBrandQr(ctx, model, unit);
  canvas.dataset.qrVersion = String(model.version);
  canvas.dataset.qrLevel = model.level;
  canvas.dataset.qrMascot = model.plate ? String(model.plate.pixelsPerModule) : 'off';
  return model;
}
