// SPDX-License-Identifier: Apache-2.0
// Motor do som de aviso com um AudioContext falso e relogio falso: o
// contexto nasce no primeiro som, suspende depois de 2 s de silencio, pula
// em silencio quando o sistema bloqueia e respeita o volume. A entrada do
// runtime so agenda temporizador com rajada aberta.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../../src/terminals/alert-sound.js');

const settle = () => new Promise((resolve) => setImmediate(resolve));

function fakeClock(start = 0) {
  let now = start;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => now,
    setTimer: (callback, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + Math.max(0, ms), callback });
      return id;
    },
    clearTimer: (id) => { timers.delete(id); },
    get pending() { return timers.size; },
    async advance(ms) {
      const target = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].callback();
        await settle();
      }
      now = target;
      await settle();
    },
  };
}

function fakeAudio({ startState = 'running', resumeAllowed = true } = {}) {
  const instances = [];
  const policy = { resumeAllowed };
  class FakeAudioContext {
    constructor() {
      this.state = startState;
      this.currentTime = 10;
      this.destination = { node: 'destination' };
      this.oscillators = [];
      this.gains = [];
      this.calls = [];
      instances.push(this);
    }
    createOscillator() {
      const oscillator = {
        type: null,
        frequency: { setValueAtTime: (value) => { oscillator.hz = value; } },
        connect: () => {},
        disconnect: () => {},
        start: (at) => { oscillator.startAt = at; },
        stop: (at) => { oscillator.stopAt = at; },
      };
      this.oscillators.push(oscillator);
      return oscillator;
    }
    createGain() {
      const values = [];
      const node = {
        values,
        gain: {
          setValueAtTime: (value) => values.push(value),
          exponentialRampToValueAtTime: (value) => values.push(value),
        },
        connect: () => {},
        disconnect: () => {},
      };
      this.gains.push(node);
      return node;
    }
    resume() {
      this.calls.push('resume');
      if (!policy.resumeAllowed) return new Promise(() => {});
      this.state = 'running';
      return Promise.resolve();
    }
    suspend() {
      this.calls.push('suspend');
      this.state = 'suspended';
      return Promise.resolve();
    }
  }
  return { FakeAudioContext, instances, policy };
}

function fakeEvents() {
  const listeners = new Map();
  return {
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type),
    fire: (type) => listeners.get(type)?.(),
    get types() { return [...listeners.keys()].sort(); },
  };
}

async function engine(options = {}) {
  const mod = await load();
  const clock = fakeClock();
  const audio = fakeAudio(options);
  const events = fakeEvents();
  const sound = mod.createAlertSound({ getAudioContext: () => audio.FakeAudioContext, events, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  return { mod, clock, audio, events, sound };
}

// Ganho de pico de cada toque principal: o segundo valor do envelope.
const peaks = (context) => context.gains.filter((_, index) => index % 2 === 0).map((node) => node.values[1]);
const mainTones = (context) => context.oscillators.filter((_, index) => index % 2 === 0).map((oscillator) => oscillator.hz);

test('o contexto so nasce no primeiro som e e um so', async () => {
  const { sound, audio } = await engine();
  assert.equal(sound.state, 'none');
  assert.equal(audio.instances.length, 0);
  assert.equal(await sound.play('delivered', 70), true);
  assert.equal(await sound.play('error', 70), true);
  assert.equal(audio.instances.length, 1);
});

test('tres desenhos: entregue sobe, aprovacao tem tres toques, erro desce', async () => {
  const { sound, audio, mod } = await engine();
  await sound.play('delivered', 100);
  await sound.play('approval', 100);
  await sound.play('error', 100);
  const [context] = audio.instances;
  // Cada toque leva a oitava de cima: dois osciladores por toque.
  assert.equal(context.oscillators.length, (2 + 3 + 2) * 2);
  const tones = mainTones(context);
  assert.deepEqual(tones.slice(0, 2), [880, 1318.5]);
  assert.ok(tones[1] > tones[0], 'entregue sobe');
  assert.deepEqual(tones.slice(2, 5), [987.8, 987.8, 1318.5]);
  assert.deepEqual(tones.slice(5), [440, 329.6]);
  assert.ok(tones[6] < tones[5], 'erro desce');
  assert.ok(context.oscillators.every((oscillator) => oscillator.startAt >= context.currentTime && oscillator.stopAt > oscillator.startAt));
  assert.deepEqual(Object.keys(mod.ALERT_SOUNDS).sort(), ['approval', 'delivered', 'error']);
});

test('volume de 0 a 100 escala o ganho; zero nao cria contexto', async () => {
  const { sound, audio, mod } = await engine();
  assert.equal(await sound.play('delivered', 0), false);
  assert.equal(audio.instances.length, 0, 'volume zero nao acorda o audio');
  await sound.play('delivered', 100);
  await sound.play('delivered', 35);
  const values = peaks(audio.instances[0]);
  assert.ok(Math.abs(values[0] - mod.ALERT_PEAK_GAIN) < 1e-9);
  assert.ok(Math.abs(values[2] - mod.ALERT_PEAK_GAIN * 0.35) < 1e-9);
  await sound.play('delivered', 250);
  assert.ok(Math.abs(peaks(audio.instances[0])[4] - mod.ALERT_PEAK_GAIN) < 1e-9, 'acima de 100 vale 100');
  assert.equal(await sound.play('desconhecido', 70), false);
});

test('suspende depois de 2 s de silencio e nao deixa temporizador', async () => {
  const { sound, audio, clock, mod } = await engine();
  await sound.play('approval', 70);
  const [context] = audio.instances;
  const length = mod.alertSoundLengthMs('approval');
  assert.ok(length > 1000 && length < 1300, `aprovacao dura cerca de 1,1 s: ${length}`);
  await clock.advance(length + mod.ALERT_SUSPEND_AFTER_MS - 1);
  assert.equal(context.state, 'running');
  await clock.advance(1);
  assert.equal(context.state, 'suspended');
  assert.equal(clock.pending, 0, 'nenhum temporizador depois de suspender');
  assert.equal(sound.pendingTimer, false);

  // O proximo som retoma o mesmo contexto.
  assert.equal(await sound.play('delivered', 70), true);
  assert.equal(audio.instances.length, 1);
  assert.equal(context.state, 'running');
  assert.ok(context.calls.includes('resume'));
});

test('um som novo adia a suspensao', async () => {
  const { sound, audio, clock, mod } = await engine();
  await sound.play('delivered', 70);
  await clock.advance(1500);
  await sound.play('delivered', 70);
  await clock.advance(mod.alertSoundLengthMs('delivered') + mod.ALERT_SUSPEND_AFTER_MS - 100);
  assert.equal(audio.instances[0].state, 'running');
  await clock.advance(100);
  assert.equal(audio.instances[0].state, 'suspended');
});

test('bloqueado pelo sistema: pula em silencio, sem fila, e libera no primeiro gesto', async () => {
  const { sound, audio, clock, events, mod } = await engine({ startState: 'suspended', resumeAllowed: false });
  assert.deepEqual(events.types, [], 'nenhum ouvinte antes de precisar');
  const first = sound.play('approval', 70);
  await clock.advance(mod.ALERT_RESUME_WAIT_MS);
  assert.equal(await first, false);
  const second = sound.play('delivered', 70);
  await clock.advance(mod.ALERT_RESUME_WAIT_MS);
  assert.equal(await second, false);
  const [context] = audio.instances;
  assert.equal(context.oscillators.length, 0, 'nada fica agendado no contexto parado');
  assert.deepEqual(events.types, ['keydown', 'pointerdown']);

  // A primeira tecla libera o contexto e tira os dois ouvintes.
  audio.policy.resumeAllowed = true;
  events.fire('keydown');
  await settle();
  assert.equal(context.state, 'running');
  assert.deepEqual(events.types, []);
  assert.equal(context.oscillators.length, 0, 'os sons pulados nao voltam depois do gesto');
  // Liberado sem tocar, suspende de novo depois de 2 s.
  await clock.advance(mod.ALERT_SUSPEND_AFTER_MS);
  assert.equal(context.state, 'suspended');
  assert.equal(clock.pending, 0);
  // Daqui em diante o som sai.
  assert.equal(await sound.play('error', 70), true);
  assert.equal(context.oscillators.length, 4);
});

test('sem Web Audio, o som e pulado sem erro', async () => {
  const mod = await load();
  const sound = mod.createAlertSound({ getAudioContext: () => null, events: null });
  assert.equal(await sound.play('approval', 70), false);
  const broken = mod.createAlertSound({ getAudioContext: () => class { constructor() { throw new Error('sem audio'); } }, events: null });
  assert.equal(await broken.play('approval', 70), false);
});

test('entrada do runtime: entregue sai ao fechar a janela, sem temporizador depois', async () => {
  const mod = await load();
  const clock = fakeClock(1_700_000_000_000);
  const played = [];
  const alerts = mod.createTerminalAlerts({
    sound: { play: (kind, volume) => { played.push([kind, volume]); return Promise.resolve(true); } },
    preferences: () => ({ sound: true, approval: true, delivered: true, error: true, volume: 55 }),
    now: clock.now,
    openedAt: clock.now() - 60_000,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  assert.equal(await alerts.notify({ kind: 'delivered', terminalId: 't1', viewed: false }), null);
  assert.equal(alerts.pendingTimer, true);
  assert.equal(await alerts.notify({ kind: 'error', terminalId: 't2', viewed: false }), null);
  assert.equal(clock.pending, 1, 'um temporizador por rajada');
  await clock.advance(1000);
  assert.deepEqual(played, [['error', 55]]);
  assert.equal(alerts.pendingTimer, false);
  assert.equal(clock.pending, 0);

  assert.equal(await alerts.notify({ kind: 'approval', terminalId: 't3', viewed: false }), 'approval');
  assert.deepEqual(played.at(-1), ['approval', 55]);
  assert.equal(clock.pending, 0, 'aprovacao toca na hora, sem agendar nada');
  assert.equal(await alerts.notify({ kind: 'approval', terminalId: 't4', viewed: true }), null);
  assert.equal(clock.pending, 0);
});

test('entrada do runtime: preferencias por promessa, falha conta como silencio', async () => {
  const mod = await load();
  const clock = fakeClock(1_700_000_000_000);
  const played = [];
  let reads = 0;
  const alerts = mod.createTerminalAlerts({
    sound: { play: (kind) => { played.push(kind); return true; } },
    preferences: () => { reads += 1; return reads === 1 ? Promise.reject(new Error('sem ipc')) : Promise.resolve({ sound: true, approval: true, volume: 70 }); },
    now: clock.now,
    openedAt: clock.now() - 60_000,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  assert.equal(await alerts.notify({ kind: 'approval', terminalId: 'a', viewed: false }), null);
  assert.equal(await alerts.notify({ kind: 'approval', terminalId: 'b', viewed: false }), 'approval');
  assert.deepEqual(played, ['approval']);
});

test('aparelho: a pagina do celular le o interruptor do layout e nasce desligada', async () => {
  const mod = await load();
  const layout = await import('../../src/terminals/layout.js');
  assert.equal(layout.getLayout().alertSound, false);
  assert.equal(mod.readAlertPreferences().sound, false);
  layout.setLayout({ alertSound: true });
  assert.equal(mod.readAlertPreferences().sound, true);
  assert.deepEqual(mod.readAlertPreferences(), { sound: true, approval: true, delivered: true, error: true, volume: 70 });
  layout.setLayout({ alertSound: 'sim' });
  assert.equal(layout.getLayout().alertSound, false, 'so verdadeiro liga');
  assert.equal(typeof mod.notifyTerminalEvent, 'function');
  assert.equal(typeof mod.previewAlertSound, 'function');
  assert.equal(typeof mod.setAlertPreferences, 'function');
});
