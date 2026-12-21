// SPDX-License-Identifier: Apache-2.0
// Decisao do som de aviso: cada regra do documento 18 com relogio falso.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../../src/terminals/alert-decision.js');

const OPENED = 1_700_000_000_000;
// Bem depois da abertura, para as outras regras serem vistas sozinhas.
const T = OPENED + 60_000;

async function setup(overrides = {}) {
  const mod = await load();
  const prefs = { ...mod.DEFAULT_ALERT_PREFERENCES, ...overrides };
  let record = mod.createAlertRecord(OPENED);
  const step = (event) => {
    const result = mod.decideAlert({ viewed: false, prefs, record, ...event });
    record = result.record;
    return result;
  };
  const tick = (now) => step({ kind: null, now });
  return { mod, prefs, step, tick, get record() { return record; } };
}

test('preferencias: padrao do computador, do celular e campos de tipo errado', async () => {
  const { DEFAULT_ALERT_PREFERENCES, PHONE_ALERT_PREFERENCES, normalizeAlertPreferences } = await load();
  assert.deepEqual(DEFAULT_ALERT_PREFERENCES, { sound: true, approval: true, delivered: true, error: true, working: false, bell: false, notify: false, disconnected: false, volume: 70 });
  assert.deepEqual(PHONE_ALERT_PREFERENCES, { sound: false, approval: true, delivered: true, error: true, working: false, bell: false, notify: false, disconnected: false, volume: 70 });
  assert.deepEqual(normalizeAlertPreferences(undefined), DEFAULT_ALERT_PREFERENCES);
  assert.deepEqual(normalizeAlertPreferences({ sound: 'sim', error: false, volume: 140, extra: 1 }), { sound: true, approval: true, delivered: true, error: false, working: false, bell: false, notify: false, disconnected: false, volume: 100 });
  assert.deepEqual(normalizeAlertPreferences({ working: true, bell: 'sim', disconnected: true }), { sound: true, approval: true, delivered: true, error: true, working: true, bell: false, notify: false, disconnected: true, volume: 70 }, 'os quatro da ABA-14 so ligam com verdadeiro');
  assert.equal(normalizeAlertPreferences({ volume: -3 }).volume, 0);
  assert.equal(normalizeAlertPreferences({ volume: 42.6 }).volume, 43);
  assert.equal(normalizeAlertPreferences({ volume: '90' }).volume, 70, 'texto nao vira volume');
  assert.equal(normalizeAlertPreferences({ volume: null }).volume, 70);
  assert.equal(normalizeAlertPreferences({}, PHONE_ALERT_PREFERENCES).sound, false, 'o celular nasce desligado');
});

test('sete acontecimentos; os quatro da 0.8.1 nascem desligados e o resto e ignorado', async () => {
  const { step, tick, mod } = await setup();
  assert.deepEqual(mod.ALERT_KINDS, ['approval', 'error', 'disconnected', 'notify', 'bell', 'delivered', 'working']);
  for (const [index, kind] of ['working', 'bell', 'notify', 'disconnected'].entries()) {
    const result = step({ kind, terminalId: `d${index}`, now: T + index });
    assert.equal(result.sound, null, kind);
    assert.equal(result.reason, 'disabled', `${kind} desligado por padrao`);
  }
  for (const [index, kind] of ['finished', 'osc', ''].entries()) {
    const result = step({ kind, terminalId: `t${index}`, now: T + index });
    assert.equal(result.sound, null, kind);
    assert.equal(result.reason, 'ignored', kind);
    assert.equal(result.wakeAt, null, `${kind} nao agenda nada`);
  }
  assert.equal(step({ kind: 'delivered', terminalId: null, now: T + 10 }).reason, 'ignored', 'sem terminal nao toca');
  assert.equal(tick(T + 5000).sound, null);
});

test('a vista nao toca, fora da vista toca', async () => {
  const { step, tick } = await setup();
  assert.equal(step({ kind: 'approval', terminalId: 'a', viewed: true, now: T }).reason, 'viewed');
  assert.equal(step({ kind: 'approval', terminalId: 'b', viewed: undefined, now: T }).reason, 'viewed', 'sem estado de vista conta como visto');
  const out = step({ kind: 'approval', terminalId: 'c', viewed: false, now: T });
  assert.equal(out.sound, 'approval');
  assert.equal(tick(T + 2000).sound, null);
});

test('nada toca durante replaying, restoring e a abertura do app', async () => {
  const { step, mod } = await setup();
  assert.equal(step({ kind: 'approval', terminalId: 'a', restoring: true, now: T }).reason, 'restoring');
  assert.equal(step({ kind: 'approval', terminalId: 'b', now: OPENED + 10 }).reason, 'opening');
  assert.equal(step({ kind: 'approval', terminalId: 'c', now: OPENED + mod.ALERT_OPENING_QUIET_MS - 1 }).reason, 'opening');
  assert.equal(step({ kind: 'approval', terminalId: 'd', now: OPENED + mod.ALERT_OPENING_QUIET_MS }).sound, 'approval');
});

test('o mesmo terminal nao toca de novo em menos de 5 s', async () => {
  const { step, mod } = await setup();
  assert.equal(mod.ALERT_REPEAT_MS, 5000);
  assert.equal(step({ kind: 'approval', terminalId: 'a', now: T }).sound, 'approval');
  assert.equal(step({ kind: 'approval', terminalId: 'a', now: T + 2000 }).reason, 'repeat');
  assert.equal(step({ kind: 'error', terminalId: 'a', now: T + 4999 }).reason, 'repeat');
  assert.equal(step({ kind: 'approval', terminalId: 'a', now: T + 5000 }).sound, 'approval');
  // Outro terminal, longe da rajada, toca normalmente.
  assert.equal(step({ kind: 'approval', terminalId: 'b', now: T + 7000 }).sound, 'approval');
});

test('entregue e erro esperam a janela de 1 s e tocam ao fechar', async () => {
  const { step, tick, mod } = await setup();
  const first = step({ kind: 'delivered', terminalId: 'a', now: T });
  assert.equal(first.sound, null);
  assert.equal(first.reason, 'pending');
  assert.equal(first.wakeAt, T + mod.ALERT_BURST_MS);
  assert.equal(tick(T + 999).sound, null, 'antes da hora nada sai');
  const closed = tick(T + 1000);
  assert.equal(closed.sound, 'delivered');
  assert.equal(closed.wakeAt, null, 'sem rajada aberta, nada agendado');
  assert.equal(tick(T + 3000).sound, null, 'o som sai uma vez so');
});

test('rajada de terminais diferentes vira um som so, com a prioridade certa', async () => {
  // Entregue e erro: vence erro.
  let s = await setup();
  s.step({ kind: 'delivered', terminalId: 'a', now: T });
  assert.equal(s.step({ kind: 'error', terminalId: 'b', now: T + 300 }).reason, 'pending');
  assert.equal(s.step({ kind: 'delivered', terminalId: 'c', now: T + 900 }).wakeAt, T + 1000, 'a janela nao estica');
  assert.equal(s.tick(T + 1000).sound, 'error');
  assert.equal(s.tick(T + 2500).sound, null);

  // Entregue e depois aprovacao: a aprovacao toca na hora e a janela engole o resto.
  s = await setup();
  s.step({ kind: 'delivered', terminalId: 'a', now: T });
  const approval = s.step({ kind: 'approval', terminalId: 'b', now: T + 400 });
  assert.equal(approval.sound, 'approval');
  assert.equal(approval.wakeAt, null);
  assert.equal(s.step({ kind: 'error', terminalId: 'c', now: T + 800 }).reason, 'merged');
  assert.equal(s.tick(T + 1000).sound, null, 'a janela ja tocou');

  // Aprovacao primeiro: toca na hora, o erro logo depois nao toca.
  s = await setup();
  assert.equal(s.step({ kind: 'approval', terminalId: 'a', now: T }).sound, 'approval');
  assert.equal(s.step({ kind: 'error', terminalId: 'b', now: T + 500 }).sound, null);
  assert.equal(s.step({ kind: 'approval', terminalId: 'c', now: T + 999 }).sound, null);
  // Fora da janela, outro terminal toca de novo.
  s.step({ kind: 'error', terminalId: 'd', now: T + 1000 });
  assert.equal(s.tick(T + 2000).sound, 'error');
});

test('quem entrou numa rajada que tocou nao toca de novo em 5 s', async () => {
  const s = await setup();
  s.step({ kind: 'delivered', terminalId: 'a', now: T });
  s.step({ kind: 'delivered', terminalId: 'b', now: T + 200 });
  assert.equal(s.tick(T + 1000).sound, 'delivered');
  assert.equal(s.step({ kind: 'error', terminalId: 'b', now: T + 3000 }).reason, 'repeat');
  assert.equal(s.step({ kind: 'error', terminalId: 'a', now: T + 3000 }).reason, 'repeat');
});

test('o mesmo terminal pode subir a prioridade antes de a janela tocar', async () => {
  const s = await setup();
  s.step({ kind: 'delivered', terminalId: 'a', now: T });
  assert.equal(s.step({ kind: 'approval', terminalId: 'a', now: T + 300 }).sound, 'approval');
});

test('interruptor geral, um por tipo e volume zero', async () => {
  let s = await setup({ sound: false });
  assert.equal(s.step({ kind: 'approval', terminalId: 'a', now: T }).reason, 'disabled');
  assert.equal(s.step({ kind: 'delivered', terminalId: 'b', now: T }).wakeAt, null);

  s = await setup({ delivered: false });
  assert.equal(s.step({ kind: 'delivered', terminalId: 'a', now: T }).reason, 'disabled');
  s.step({ kind: 'error', terminalId: 'b', now: T });
  assert.equal(s.tick(T + 1000).sound, 'error', 'os outros tipos seguem tocando');

  s = await setup({ approval: false, error: false });
  assert.equal(s.step({ kind: 'approval', terminalId: 'a', now: T }).reason, 'disabled');
  assert.equal(s.step({ kind: 'error', terminalId: 'a', now: T }).reason, 'disabled');

  s = await setup({ volume: 0 });
  assert.equal(s.step({ kind: 'approval', terminalId: 'a', now: T }).reason, 'disabled');
});

test('desligar no meio da janela cala o som que estava para sair', async () => {
  const { mod } = await setup();
  let record = mod.createAlertRecord(OPENED);
  const on = mod.DEFAULT_ALERT_PREFERENCES;
  ({ record } = mod.decideAlert({ kind: 'delivered', terminalId: 'a', viewed: false, prefs: on, now: T, record }));
  const closed = mod.decideAlert({ prefs: { ...on, sound: false }, now: T + 1000, record });
  assert.equal(closed.sound, null);
  assert.equal(closed.record.burst, null);
  assert.equal(closed.wakeAt, null);
});

test('janela vencida e aprovacao nova no mesmo passo viram um som so', async () => {
  const s = await setup();
  s.step({ kind: 'error', terminalId: 'a', now: T });
  // O temporizador atrasou: a aprovacao chega depois da hora de fechar.
  const late = s.step({ kind: 'approval', terminalId: 'b', now: T + 1400 });
  assert.equal(late.sound, 'approval');
  assert.equal(late.wakeAt, null);
});

test('o registro e novo a cada passo e esquece o que passou de 5 s', async () => {
  const { mod } = await setup();
  const prefs = mod.DEFAULT_ALERT_PREFERENCES;
  const record = mod.createAlertRecord(OPENED);
  const frozen = JSON.stringify(record);
  const first = mod.decideAlert({ kind: 'approval', terminalId: 'a', viewed: false, prefs, now: T, record });
  assert.equal(JSON.stringify(record), frozen, 'o registro recebido nao muda');
  assert.deepEqual(Object.keys(first.record.played), ['a']);
  const later = mod.decideAlert({ kind: 'approval', terminalId: 'b', viewed: false, prefs, now: T + 6000, record: first.record });
  assert.deepEqual(Object.keys(later.record.played), ['b'], 'o terminal antigo sai do registro');
});

test('relogio que volta nao prende o terminal nem a abertura', async () => {
  const s = await setup();
  assert.equal(s.step({ kind: 'approval', terminalId: 'a', now: T }).sound, 'approval');
  assert.equal(s.step({ kind: 'approval', terminalId: 'a', now: T - 3_600_000 }).sound, 'approval');
  const { mod } = s;
  const record = mod.createAlertRecord(T);
  const before = mod.decideAlert({ kind: 'approval', terminalId: 'z', viewed: false, prefs: mod.DEFAULT_ALERT_PREFERENCES, now: T - 60_000, record });
  assert.equal(before.sound, 'approval');
});

test('ligados, os quatro novos tocam e cedem na rajada pela ordem do documento 18, ABA-14', async () => {
  const on = { working: true, bell: true, notify: true, disconnected: true };
  {
    const { step, tick } = await setup(on);
    assert.equal(step({ kind: 'working', terminalId: 'a', now: T }).reason, 'pending');
    assert.equal(tick(T + 1000).sound, 'working', 'sozinho, comecou a trabalhar toca');
  }
  {
    const { step, tick } = await setup(on);
    step({ kind: 'working', terminalId: 'a', now: T });
    step({ kind: 'bell', terminalId: 'b', now: T + 100 });
    step({ kind: 'delivered', terminalId: 'c', now: T + 200 });
    assert.equal(tick(T + 1000).sound, 'bell', 'sino vence entregue e comecou a trabalhar');
  }
  {
    const { step, tick } = await setup(on);
    step({ kind: 'notify', terminalId: 'a', now: T });
    step({ kind: 'disconnected', terminalId: 'b', now: T + 100 });
    step({ kind: 'bell', terminalId: 'c', now: T + 200 });
    assert.equal(tick(T + 1000).sound, 'disconnected', 'desconectado vence aviso e sino');
  }
  {
    const { step, tick } = await setup(on);
    step({ kind: 'disconnected', terminalId: 'a', now: T });
    step({ kind: 'error', terminalId: 'b', now: T + 100 });
    assert.equal(tick(T + 1000).sound, 'error', 'erro vence desconectado');
  }
  {
    const { step } = await setup(on);
    assert.equal(step({ kind: 'approval', terminalId: 'a', now: T }).sound, 'approval');
    assert.equal(step({ kind: 'bell', terminalId: 'a', now: T + 2500 }).reason, 'repeat', 'o sino do agente que pediu aprovacao fica calado pela regra dos 5 s');
  }
  {
    const { step, tick } = await setup(on);
    for (const [index, id] of ['a', 'b', 'c'].entries()) step({ kind: 'disconnected', terminalId: id, now: T + index * 10 });
    assert.equal(tick(T + 1000).sound, 'disconnected');
    assert.equal(tick(T + 2000).sound, null, 'tres quedas no mesmo segundo viram um som so');
  }
  const mod = await load();
  assert.equal(mod.ALERT_ATTENTION_DEFER_MS, 2500);
  assert.equal(mod.ALERT_DISCONNECT_GRACE_MS, 5000);
});
