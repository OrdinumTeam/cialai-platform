// SPDX-License-Identifier: Apache-2.0
// O card so re-renderiza quando o texto mostrado muda: leituras cruas
// diferentes que formatam igual nao contam como mudanca.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../../src/terminals/shown-metrics.js');

const MB = 1024 * 1024;

test('leituras que formatam igual dao a mesma chave', async () => {
  const { shownMetrics } = await load();
  const a = shownMetrics({ available: true, cpu: 0.21, cores: 1, memory: 200.2 * MB });
  const b = shownMetrics({ available: true, cpu: 0.43, cores: 1, memory: 199.8 * MB });
  assert.equal(a, b, 'CPU abaixo de 0,5% e 200 MB arredondados nao mudam a tela');
  assert.equal(shownMetrics({ available: true, cpu: 12.2, cores: 1, memory: 50 * MB }), shownMetrics({ available: true, cpu: 11.6, cores: 1, memory: 50 * MB }));
});

test('mudanca visivel de CPU, memoria ou disponibilidade muda a chave', async () => {
  const { shownMetrics } = await load();
  const base = { available: true, cpu: 3.2, cores: 1, memory: 120 * MB };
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

// CPU do card em relação à máquina inteira, COR-5 da 0.8.1.
test('CPU de 0 a 100% com o número de núcleos, e em núcleos sem ele', async () => {
  const { fmtCpu, fmtCores } = await import('../../src/terminals/files.js');
  const { preloadLocales, setLocale } = await import('../../src/shared/i18n.js');
  await preloadLocales();
  setLocale('pt-BR');
  assert.equal(fmtCpu(449, 10), '45%', 'os 449% do card de 10 núcleos viram 45%');
  assert.equal(fmtCpu(100, 10), '10%', 'processo preso num núcleo aparece como 10%');
  assert.equal(fmtCores(100), '1,0 núcleo', 'a dica mostra o núcleo inteiro');
  assert.equal(fmtCpu(1000, 10), '100%');
  assert.equal(fmtCpu(1500, 10), '100%', 'nunca passa de 100%');
  assert.equal(fmtCpu(55, 1), '55%', 'com um núcleo fica igual à 0.8.0');
  assert.equal(fmtCpu(4.2, 1), '4,2%');
  assert.equal(fmtCpu(0.3, 8), '0%');
  assert.equal(fmtCpu(449), '4,5 núcleos', 'sem o número de núcleos, o valor em núcleos');
  assert.equal(fmtCpu(449, 0), '4,5 núcleos');
  assert.equal(fmtCpu(80, null), '0,8 núcleo');
  assert.equal(fmtCpu(null, 10), null);
  setLocale('en');
  assert.equal(fmtCpu(449), '4.5 cores');
  setLocale('pt-BR');
});

test('a soma da sessão leva os núcleos e a dica lista cada aba', async () => {
  const { sessionSummary, metricsBreakdown } = await import('../../src/terminals/session-terminals.js');
  const { fmtCpu, fmtCores, fmtMemory } = await import('../../src/terminals/files.js');
  const terminal = (id, cpu, memory) => ({ id, sessionId: 's', status: 'running', activity: { available: true, cpu, cores: 10, memory } });
  const session = { id: 's', terminals: [terminal('a', 300, 2048 * MB), terminal('b', 149, 1024 * MB)], activeTerminalId: 'a' };
  const summary = sessionSummary(session);
  assert.equal(summary.metrics.cpu, 449);
  assert.equal(summary.metrics.cores, 10);
  assert.equal(fmtCpu(summary.metrics.cpu, summary.metrics.cores), '45%');
  const tip = metricsBreakdown(session, { title: (item) => `aba ${item.id}`, cpu: fmtCpu, cores: fmtCores, memory: fmtMemory, labels: { cpu: 'CPU', memory: 'Mem' } });
  assert.deepEqual(tip.split('\n'), ['CPU 45%, 4,5 núcleos', 'aba a: CPU 30%, Mem 2.0 GB', 'aba b: CPU 15%, Mem 1.0 GB']);
  const single = { id: 'u', terminals: [terminal('u', 100, 10 * MB)], activeTerminalId: 'u' };
  assert.equal(metricsBreakdown(single, { cpu: fmtCpu, cores: fmtCores, memory: fmtMemory, labels: { cpu: 'CPU', memory: 'Mem' } }), 'CPU 10%, 1,0 núcleo', 'um terminal só mostra o total em núcleos');
});
