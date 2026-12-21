// SPDX-License-Identifier: Apache-2.0
// Cadencia das leituras: espaca quando ninguem mexe ha um minuto, sem deixar
// a amostra envelhecer a ponto de o estado do card mudar sozinho.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../../src/terminals/cadence.js');
const activity = () => import('../../src/terminals/activity-state.js');

test('ocioso so depois de um minuto sem atividade', async () => {
  const { isIdle, IDLE_AFTER_MS } = await load();
  const now = 1_700_000_000_000;
  assert.equal(isIdle(now - IDLE_AFTER_MS + 1, now), false);
  assert.equal(isIdle(now - IDLE_AFTER_MS, now), true);
});

test('intervalo das metricas: visivel, oculto e ocioso', async () => {
  const { metricsDelay, METRICS_VISIBLE_MS, METRICS_HIDDEN_MS, METRICS_IDLE_MS } = await load();
  assert.equal(metricsDelay({ visible: true, idle: false }), METRICS_VISIBLE_MS);
  assert.equal(metricsDelay({ visible: true, idle: true }), METRICS_IDLE_MS);
  assert.equal(metricsDelay({ visible: false, idle: true }), METRICS_HIDDEN_MS);
  assert.equal(metricsDelay({ visible: false, idle: false }), METRICS_HIDDEN_MS);
});

test('a leitura ociosa chega antes de a amostra ficar velha', async () => {
  const { METRICS_IDLE_MS, IDLE_FRESHNESS_MARGIN_MS } = await load();
  const { SAMPLE_MAX_AGE_MS } = await activity();
  assert.ok(METRICS_IDLE_MS < SAMPLE_MAX_AGE_MS, 'amostra velha mudaria o estado do card sem ninguem mexer');
  assert.ok(IDLE_FRESHNESS_MARGIN_MS >= 3000, 'folga para o atraso do timer e da leitura nativa');
});

test('uso e sessoes compartilhadas espacam no ocioso e voltam na atividade', async () => {
  const { usageDue, sessionsPollDue, USAGE_MS, USAGE_IDLE_MS, SESSIONS_IDLE_MS } = await load();
  const now = 1_700_000_000_000;
  assert.equal(usageDue({ usageAt: now - USAGE_MS - 1, now, idle: false }), true);
  assert.equal(usageDue({ usageAt: now - USAGE_MS - 1, now, idle: true }), false);
  assert.equal(usageDue({ usageAt: now - USAGE_IDLE_MS - 1, now, idle: true }), true);
  assert.equal(sessionsPollDue({ polledAt: now - 1000, now, idle: false }), true);
  assert.equal(sessionsPollDue({ polledAt: now - 1000, now, idle: true }), false);
  assert.equal(sessionsPollDue({ polledAt: now - SESSIONS_IDLE_MS, now, idle: true }), true);
});

test('estar à vista pede interação nos últimos 180 s, ABA-18', async () => {
  const { recentlyInteracted, VIEW_INTERACTION_MS } = await load();
  const now = 1_000_000_000;
  assert.equal(VIEW_INTERACTION_MS, 180_000);
  assert.equal(recentlyInteracted(now - 179_000, now), true, 'com 179 s ainda está à vista');
  assert.equal(recentlyInteracted(now - 181_000, now), false, 'com 181 s a pessoa saiu');
  assert.equal(recentlyInteracted(now, now), true);
  assert.equal(recentlyInteracted(now + 5000, now), true, 'relógio que voltou não tira ninguém da vista');
});
