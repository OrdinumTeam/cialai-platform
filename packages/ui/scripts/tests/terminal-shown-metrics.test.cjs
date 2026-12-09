// SPDX-License-Identifier: Apache-2.0
// O card so re-renderiza quando o texto mostrado muda: leituras cruas
// diferentes que formatam igual nao contam como mudanca.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../../src/terminals/shown-metrics.js');

const MB = 1024 * 1024;

test('leituras que formatam igual dao a mesma chave', async () => {
  const { shownMetrics } = await load();
  const a = shownMetrics({ available: true, cpu: 0.21, memory: 200.2 * MB });
  const b = shownMetrics({ available: true, cpu: 0.43, memory: 199.8 * MB });
  assert.equal(a, b, 'CPU abaixo de 0,5% e 200 MB arredondados nao mudam a tela');
  assert.equal(shownMetrics({ available: true, cpu: 12.2, memory: 50 * MB }), shownMetrics({ available: true, cpu: 11.6, memory: 50 * MB }));
});

test('mudanca visivel de CPU, memoria ou disponibilidade muda a chave', async () => {
  const { shownMetrics } = await load();
  const base = { available: true, cpu: 3.2, memory: 120 * MB };
  assert.notEqual(shownMetrics(base), shownMetrics({ ...base, cpu: 3.4 }));
  assert.notEqual(shownMetrics(base), shownMetrics({ ...base, memory: 122 * MB }));
  assert.notEqual(shownMetrics(base), shownMetrics({ ...base, available: false }));
  assert.equal(shownMetrics(null), '');
});

test('o relogio do job anda de 2 em 2 s no primeiro minuto e depois na virada do minuto', async () => {
  const { nextElapsedChangeMs, ELAPSED_SECONDS_STEP_MS } = await load();
  assert.equal(ELAPSED_SECONDS_STEP_MS, 2000);
  assert.equal(nextElapsedChangeMs(0), 2000);
  assert.equal(nextElapsedChangeMs(59_000), 1000, 'nao passa da virada para minutos');
  assert.equal(nextElapsedChangeMs(60_000), 60_000);
  assert.equal(nextElapsedChangeMs(61_500), 58_500);
  assert.equal(nextElapsedChangeMs(-5), 2000);
});
