// SPDX-License-Identifier: Apache-2.0
const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../../src/terminals/restore.js');

test('o aviso diz quando foi a ultima gravacao', async () => {
  const { restoredNotice } = await load();
  const { preloadLocales, setLocale } = await import('../../src/shared/i18n.js');
  await preloadLocales();
  setLocale('pt-BR');
  const now = new Date(2026, 8, 10, 18, 0).getTime();
  assert.equal(restoredNotice(new Date(2026, 8, 10, 16, 5).getTime(), now), '\x1b[2mHistórico restaurado. Última gravação hoje às 16:05.\x1b[0m\r\n');
  assert.equal(restoredNotice(new Date(2026, 8, 9, 21, 7).getTime(), now), '\x1b[2mHistórico restaurado. Última gravação em 09/09 às 21:07.\x1b[0m\r\n');
  assert.equal(restoredNotice(0, now), '\x1b[2mHistórico restaurado.\x1b[0m\r\n');
  setLocale('en');
  assert.equal(restoredNotice(new Date(2026, 8, 9, 21, 7).getTime(), now), '\x1b[2mHistory restored. Last saved on 09/09 at 09:07 PM.\x1b[0m\r\n');
  setLocale('es');
  assert.equal(restoredNotice(new Date(2026, 8, 9, 21, 7).getTime(), now), '\x1b[2mHistorial restaurado. Último guardado el 9/9 a las 21:07.\x1b[0m\r\n');
  setLocale('pt-BR');
});

// Tela de mentira com a API de leitura do xterm: texto por linha e, opcional,
// colunas com fundo colorido.
function screen(rows, { text = {}, painted = {} } = {}) {
  const line = (row) => ({
    length: 4,
    translateToString: () => text[row] || '',
    getCell: (column) => ({ isBgDefault: () => !(painted[row] || []).includes(column), isInverse: () => false }),
  });
  return { baseY: 7, getLine: (index) => line(index - 7) };
}

// A volta ao estado padrao gravada pelo Rust, igual a `TERMINAL_RESET` de
// journal.rs fora do Windows, e a marca de Shell reaberto que vem depois dela.
const RESET = '\x1b[?2026l\x1b[?1049l\x1b7\x1b[r\x1b8\x1b[?25h\x1b[?1l\x1b>\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1015l\x1b[?1004l\x1b[?2004l\x1b[<u\x1b[>4;0m\x1b[?7h\x1b[0m\x1b[999B\r\n';
const WINDOWS_RESET = '\x1b[?1049l\x1b7\x1b[r\x1b8\x1b[?25h\x1b[?1l\x1b>\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1015l\x1b[?1004l\x1b[?2004l\x1b[>4;0m\x1b[?7h\x1b[0m\x1b[999B\r\n';
const reopened = (n) => `${RESET}\x1b[2mShell reaberto ${n}\x1b[0m\r\n`;
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'latin1'));
const text = (piece) => Buffer.from(piece).toString('latin1');

test('o replay corta o historico em cada descida da volta ao estado padrao, no meio e no fim', async () => {
  const { historyPieces } = await load();
  const cut = RESET.slice(0, -'\x1b[999B\r\n'.length);
  assert.deepEqual(historyPieces(bytes(`saida${RESET}`)).map(text), [`saida${cut}`, ''], 'no fim deixa um pedaco vazio');
  assert.deepEqual(historyPieces(bytes(`um${reopened(1)}dois${RESET}`)).map(text), [`um${cut}`, '\x1b[2mShell reaberto 1\x1b[0m\r\ndois' + cut, ''], 'a marca do meio tambem perde a descida, COR-2');
  assert.deepEqual(historyPieces(bytes(`a${WINDOWS_RESET}`)).map(text), [`a${WINDOWS_RESET.slice(0, -8)}`, ''], 'vale a variante do Windows');
  assert.deepEqual(historyPieces(bytes('saida\r\n')).map(text), ['saida\r\n'], 'sem a volta, nada muda');
  assert.deepEqual(historyPieces(bytes('vim\x1b[999B\r\nfim')).map(text), ['vim\x1b[999B\r\nfim'], 'descida solta de um programa fica intacta');
  assert.deepEqual(historyPieces(new Uint8Array(0)).map(text), ['']);
});

// Repete o replay de `runtime.js` num xterm de verdade: pedaco a pedaco, com o
// cursor logo abaixo da ultima linha desenhada antes de cada um.
async function replay(log, { rows = 48, after = 40 } = {}) {
  globalThis.window ??= globalThis;
  globalThis.self ??= globalThis;
  globalThis.navigator ??= { userAgent: 'node', platform: 'MacIntel' };
  const { Terminal } = await import('@xterm/xterm/lib/xterm.mjs');
  const { belowLastDrawn, historyPieces } = await load();
  const term = new Terminal({ cols: 90, rows, allowProposedApi: true });
  const write = (data) => new Promise((resolve) => term.write(data, resolve));
  const pieces = historyPieces(bytes(log));
  for (let index = 0; index < pieces.length; index += 1) {
    if (index > 0) await write(belowLastDrawn(term.buffer.active, term.rows));
    if (pieces[index].length) await write(pieces[index]);
  }
  await write('\x1b[2mHistorico restaurado\x1b[0m\r\n');
  term.resize(90, after);
  const buffer = term.buffer.active;
  const lines = [];
  for (let row = 0; row < term.rows; row += 1) lines.push(buffer.getLine(buffer.baseY + row).translateToString(true));
  term.dispose();
  return { baseY: buffer.baseY, lines };
}

test('o historico curto abre no alto na primeira, na segunda e na terceira restauracao', async () => {
  const first = 'PS> dir\r\ncurta 1\r\ncurta 2\r\ncurta 3\r\nPS> ';
  const second = `${first}${reopened(1)}PS> ls\r\nx\r\nPS> `;
  const third = `${second}${reopened(2)}PS> pwd\r\n/p\r\nPS> `;
  for (const [label, log] of [['primeira', first], ['segunda', second], ['terceira', third]]) {
    const { baseY, lines } = await replay(`${log}${RESET}`);
    assert.equal(baseY, 0, `${label} restauracao abre sem rolar`);
    assert.equal(lines[0], 'PS> dir', `${label} restauracao comeca no alto`);
    const notice = lines.indexOf('Historico restaurado');
    assert.ok(notice > 0, `${label} restauracao mostra o aviso`);
    assert.ok(lines.slice(0, notice).every(Boolean), `${label} restauracao sem linha vazia antes do aviso: ${JSON.stringify(lines.slice(0, notice + 1))}`);
  }
});

test('o aviso vai para a linha seguinte a ultima desenhada, sem cobrir nada', async () => {
  const { belowLastDrawn } = await load();
  // Historico curto: logo abaixo da ultima linha com texto, sem vao.
  assert.equal(belowLastDrawn(screen(40, { text: { 0: 'a', 4: '$' } }), 40), '\x1b[6;1H');
  // Programa de tela cheia que parou no meio do desenho: abaixo do que ele
  // deixou mais embaixo, mesmo longe do cursor.
  assert.equal(belowLastDrawn(screen(40, { text: { 2: 'cabecalho', 30: 'rodape' } }), 40), '\x1b[32;1H');
  // Linha so com fundo colorido tambem conta como desenhada.
  assert.equal(belowLastDrawn(screen(40, { text: { 2: 'x' }, painted: { 35: [1] } }), 40), '\x1b[37;1H');
  // Tela cheia ate o pe: desce ao pe e quebra a linha, como a descida do Rust.
  assert.equal(belowLastDrawn(screen(40, { text: { 39: '$' } }), 40), '\x1b[40;1H\r\n');
  // Tela vazia: o aviso abre no alto.
  assert.equal(belowLastDrawn(screen(40), 40), '\x1b[1;1H');
  // Sem como ler a tela, a descida de sempre.
  assert.equal(belowLastDrawn(null, 40), '\x1b[999B\r\n');
});

test('o tamanho gravado respeita os limites do PTY', async () => {
  const { savedSize } = await load();
  assert.deepEqual(savedSize({ cols: 120, rows: 40 }), { cols: 120, rows: 40 });
  assert.deepEqual(savedSize({ cols: 900, rows: 400 }), { cols: 500, rows: 300 });
  assert.equal(savedSize({ cols: 0, rows: 0 }), null);
  assert.equal(savedSize(null), null);
});

test('a retomada espera saida do shell e leituras sem saida nova', async () => {
  const { waitForPrompt, PROMPT_QUIET_POLLS, PROMPT_POLL_MS } = await load();
  const received = [0, 0, 40, 90, 90, 90, 90, 90, 90]; let reads = 0; const slept = [];
  const ready = await waitForPrompt(() => received[Math.min(reads++, received.length - 1)], async (ms) => { slept.push(ms); });
  assert.equal(ready, true); assert.equal(reads, 4 + PROMPT_QUIET_POLLS); assert.ok(slept.every((ms) => ms === PROMPT_POLL_MS));
});

test('a retomada desiste quando a sessao mudou ou o shell nao confirmou prontidao', async () => {
  const { waitForPrompt } = await load();
  assert.equal(await waitForPrompt(() => null, async () => {}), false);
  let reads = 0;
  assert.equal(await waitForPrompt(() => { reads += 1; return 0; }, async () => {}, { maxPolls: 5 }), false);
  assert.equal(reads, 5);
});
