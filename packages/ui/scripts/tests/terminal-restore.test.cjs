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

test('o replay tira do fim so a descida ao pe que o Rust acrescenta', async () => {
  const { withoutTailJump } = await load();
  const jump = [0x1b, 0x5b, 0x39, 0x39, 0x39, 0x42, 0x0d, 0x0a];
  const body = Uint8Array.from([...Buffer.from('saida\x1b[0m'), ...jump]);
  assert.deepEqual([...withoutTailJump(body)], [...Buffer.from('saida\x1b[0m')]);
  assert.equal(withoutTailJump(Uint8Array.from(Buffer.from('saida\r\n'))), null, 'sem a descida, nada muda');
  assert.equal(withoutTailJump(new Uint8Array(3)), null);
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
