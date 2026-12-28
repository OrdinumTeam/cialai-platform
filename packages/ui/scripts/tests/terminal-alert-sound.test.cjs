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
  assert.deepEqual(Object.keys(mod.ALERT_SOUNDS).sort(), ['approval', 'bell', 'delivered', 'disconnected', 'error', 'notify', 'working']);
});

test('os quatro desenhos da ABA-14: grave curto, agudo, dois iguais e tres descendo', async () => {
  const { mod } = await engine();
  const notes = (kind) => mod.ALERT_SOUNDS[kind].map(([frequency]) => frequency);
  assert.equal(notes('working').length, 1);
  assert.ok(notes('working')[0] < Math.min(...notes('delivered')), 'comecou a trabalhar e mais grave que entregue');
  assert.ok(mod.alertSoundLengthMs('working') < mod.alertSoundLengthMs('delivered'), 'e mais curto');
  assert.equal(notes('bell').length, 1);
  assert.ok(notes('bell')[0] > Math.max(...notes('approval')), 'o sino e o mais agudo');
  assert.equal(notes('notify').length, 2);
  assert.equal(notes('notify')[0], notes('notify')[1], 'aviso do programa com dois toques iguais');
  const down = notes('disconnected');
  assert.equal(down.length, 3);
  assert.ok(down[0] > down[1] && down[1] > down[2], 'desconectado desce');
  for (const kind of ['working', 'bell', 'notify', 'disconnected']) assert.ok(mod.alertSoundLengthMs(kind) <= mod.alertSoundLengthMs('approval'), `${kind} não passa do som de aprovação`);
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
  assert.deepEqual(mod.readAlertPreferences(), { sound: true, approval: true, delivered: true, error: true, working: false, bell: false, notify: false, disconnected: false, volume: 70 }, 'os quatro da ABA-14 nao tocam na pagina do celular');
  layout.setLayout({ alertSound: 'sim' });
  assert.equal(layout.getLayout().alertSound, false, 'so verdadeiro liga');
  assert.equal(typeof mod.notifyTerminalEvent, 'function');
  assert.equal(typeof mod.previewAlertSound, 'function');
  assert.equal(typeof mod.setAlertPreferences, 'function');
});

/* ── app do Linux: som pre-renderizado num elemento de midia ─────────── */

// No WebKitGTK um contexto que volta, ou nasce, com a saida dormindo perde o
// som; la o motor renderiza o desenho fora do tempo real e toca um WAV.
function fakeClips({ playRejects = false } = {}) {
  const offline = [];
  const elements = [];
  const urls = [];
  class FakeOfflineAudioContext {
    constructor(channels, frames, rate) {
      Object.assign(this, { channels, frames, rate, currentTime: 0, destination: {}, oscillators: [], gains: [] });
      offline.push(this);
    }
    createOscillator() { return FakeAudioContextNodes.oscillator(this); }
    createGain() { return FakeAudioContextNodes.gain(this); }
    startRendering() {
      const data = new Float32Array(this.frames).fill(0.5);
      data[0] = 2; // fora da faixa: o WAV corta em 1
      return Promise.resolve({ getChannelData: () => data });
    }
  }
  const createMediaElement = (url) => {
    const listeners = new Map();
    const element = {
      url, volume: 1, src: url, loads: 0,
      play: () => (playRejects ? Promise.reject(new Error('NotAllowedError')) : Promise.resolve()),
      addEventListener: (type, listener) => listeners.set(type, listener),
      removeEventListener: (type) => listeners.delete(type),
      removeAttribute: (name) => { if (name === 'src') element.src = null; },
      load: () => { element.loads += 1; },
      fire: (type) => listeners.get(type)?.(),
      get listening() { return [...listeners.keys()].sort(); },
    };
    elements.push(element);
    return element;
  };
  const createClipUrl = (bytes) => { urls.push(bytes); return `blob:clip-${urls.length}`; };
  return { FakeOfflineAudioContext, offline, elements, urls, createMediaElement, createClipUrl };
}

const FakeAudioContextNodes = {
  oscillator(context) {
    const oscillator = {
      frequency: { setValueAtTime: (value) => { oscillator.hz = value; } },
      connect: () => {}, disconnect: () => {},
      start: (at) => { oscillator.startAt = at; }, stop: (at) => { oscillator.stopAt = at; },
    };
    context.oscillators.push(oscillator);
    return oscillator;
  },
  gain(context) {
    const values = [];
    const node = { values, gain: { setValueAtTime: (v) => values.push(v), exponentialRampToValueAtTime: (v) => values.push(v) }, connect: () => {}, disconnect: () => {} };
    context.gains.push(node);
    return node;
  },
};

async function clipEngine(options = {}) {
  const mod = await load();
  const clock = fakeClock();
  const audio = fakeAudio();
  const events = fakeEvents();
  const clips = fakeClips(options);
  const sound = mod.createAlertSound({
    getAudioContext: () => audio.FakeAudioContext,
    getOfflineAudioContext: () => (options.noOffline ? null : clips.FakeOfflineAudioContext),
    createMediaElement: options.noMedia ? () => null : clips.createMediaElement,
    createClipUrl: clips.createClipUrl,
    usePrerendered: options.usePrerendered || (() => true),
    events,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return { mod, clock, audio, events, clips, sound };
}

test('Linux: toca o desenho renderizado num elemento de midia, sem contexto vivo nem temporizador', async () => {
  const { mod, clock, audio, clips, sound } = await clipEngine();
  assert.equal(await sound.play('delivered', 70), true);
  assert.equal(audio.instances.length, 0, 'nenhum AudioContext de tempo real');
  assert.equal(sound.state, 'none');
  const [render] = clips.offline;
  assert.equal(render.rate, mod.ALERT_CLIP_RATE);
  assert.equal(render.frames, Math.ceil((mod.alertSoundLengthMs('delivered') / 1000) * mod.ALERT_CLIP_RATE));
  assert.deepEqual(mainTones(render), [880, 1318.5], 'o mesmo desenho do tempo real');
  assert.ok(Math.abs(peaks(render)[0] - mod.ALERT_PEAK_GAIN) < 1e-9, 'renderizado no volume 100');
  const [element] = clips.elements;
  assert.equal(element.url, 'blob:clip-1');
  assert.ok(Math.abs(element.volume - 0.7) < 1e-9, 'o volume da preferencia vai no elemento');
  assert.equal(sound.clipsPlaying, 1);
  assert.equal(clock.pending, 0, 'nenhum temporizador enquanto toca');

  // Acabou: o elemento solta o fluxo de audio do sistema.
  element.fire('ended');
  assert.equal(element.src, null);
  assert.equal(element.loads, 1);
  assert.deepEqual(element.listening, []);
  assert.equal(sound.clipsPlaying, 0);

  // O WAV de cada desenho e feito uma vez so.
  assert.equal(await sound.play('delivered', 40), true);
  assert.equal(clips.offline.length, 1);
  assert.equal(clips.urls.length, 1);
  assert.equal(clips.elements[1].url, 'blob:clip-1');
  assert.equal(await sound.play('error', 70), true);
  assert.equal(clips.offline.length, 2);
  assert.deepEqual(mainTones(clips.offline[1]), [440, 329.6]);
  clips.elements[1].fire('error');
  assert.equal(clips.elements[1].src, null, 'erro de midia tambem solta');
  assert.equal(await sound.play('delivered', 0), false, 'volume zero nao toca');
  assert.equal(clips.elements.length, 3);
});

test('Linux: elemento recusado pula em silencio e espera um gesto', async () => {
  const { events, clips, sound } = await clipEngine({ playRejects: true });
  assert.equal(await sound.play('approval', 70), false);
  assert.equal(clips.elements[0].src, null, 'o elemento recusado e solto');
  assert.equal(sound.clipsPlaying, 0);
  assert.deepEqual(events.types, ['keydown', 'pointerdown']);
  events.fire('pointerdown');
  assert.deepEqual(events.types, [], 'o gesto tira os ouvintes');
});

test('Linux sem renderizacao fora do tempo real ou sem elemento de midia: volta ao tempo real', async () => {
  for (const options of [{ noOffline: true }, { noMedia: true }]) {
    const { audio, sound } = await clipEngine(options);
    assert.equal(await sound.play('approval', 70), true);
    assert.equal(audio.instances.length, 1, JSON.stringify(options));
    assert.equal(audio.instances[0].oscillators.length, 6);
  }
  // Renderizacao que falha sai do cache e tenta de novo no proximo som.
  const { clips, sound } = await clipEngine();
  let fail = true;
  const original = clips.FakeOfflineAudioContext.prototype.startRendering;
  clips.FakeOfflineAudioContext.prototype.startRendering = function startRendering() {
    if (fail) { fail = false; return Promise.reject(new Error('falhou')); }
    return original.call(this);
  };
  assert.equal(await sound.play('delivered', 70), true, 'o primeiro cai no tempo real');
  assert.equal(await sound.play('delivered', 70), true);
  assert.equal(clips.elements.length, 1, 'o segundo ja sai pelo elemento');
});

test('o caminho do elemento e so o do app do Linux', async () => {
  const mod = await load();
  const original = globalThis.document;
  const pick = async (dataset) => {
    globalThis.document = { documentElement: { dataset } };
    const clips = fakeClips();
    const audio = fakeAudio();
    const sound = mod.createAlertSound({
      getAudioContext: () => audio.FakeAudioContext,
      getOfflineAudioContext: () => clips.FakeOfflineAudioContext,
      createMediaElement: clips.createMediaElement,
      createClipUrl: clips.createClipUrl,
      events: null,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    await sound.play('delivered', 70);
    return clips.elements.length === 1 ? 'midia' : audio.instances.length === 1 ? 'tempo real' : 'nada';
  };
  try {
    assert.equal(await pick({ shell: 'desktop', platform: 'linux' }), 'midia');
    assert.equal(await pick({ shell: 'desktop', platform: 'macos' }), 'tempo real');
    assert.equal(await pick({ shell: 'desktop', platform: 'windows' }), 'tempo real');
    assert.equal(await pick({ platform: 'linux' }), 'tempo real', 'a pagina do celular segue no tempo real');
  } finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
});

test('WAV de 16 bits, um canal, com cabecalho certo e amostra cortada em 1', async () => {
  const mod = await load();
  const bytes = mod.encodeAlertWav(new Float32Array([0, 0.5, -1, 2]), 44100);
  const text = (from, to) => Buffer.from(bytes.slice(from, to)).toString('latin1');
  const view = new DataView(bytes.buffer);
  assert.equal(bytes.length, 44 + 8);
  assert.equal(text(0, 4), 'RIFF');
  assert.equal(text(8, 12), 'WAVE');
  assert.equal(text(36, 40), 'data');
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 8);
  assert.deepEqual([0, 1, 2, 3].map((index) => view.getInt16(44 + index * 2, true)), [0, 16384, -32767, 32767]);
});

/* ── som próprio por acontecimento, ABA-15 ───────────────────────── */

// Contexto falso que também decodifica e toca um buffer.
function withBuffers(audio) {
  const sources = [];
  const proto = audio.FakeAudioContext.prototype;
  proto.decodeAudioData = function decode(data) {
    if (!data || data.byteLength === 0) return Promise.reject(new Error('vazio'));
    return Promise.resolve({ duration: 3, bytes: data.byteLength });
  };
  proto.createBufferSource = function source() {
    const node = { connect: () => {}, disconnect: () => { node.disconnected = true; }, start: () => { node.started = true; }, stop: (at) => { node.stopAt = at; } };
    sources.push(node);
    return node;
  };
  const createGain = proto.createGain;
  proto.createGain = function gain() {
    const node = createGain.call(this);
    node.gain.linearRampToValueAtTime = (value, at) => { node.ramp = [value, at]; };
    return node;
  };
  return sources;
}

async function fileEngine({ load: loader, usePrerendered = () => false } = {}) {
  const mod = await load();
  const clock = fakeClock();
  const audio = fakeAudio();
  const sources = withBuffers(audio);
  const events = fakeEvents();
  const clips = fakeClips();
  const revoked = [];
  const sound = mod.createAlertSound({
    getAudioContext: () => audio.FakeAudioContext,
    getOfflineAudioContext: () => clips.FakeOfflineAudioContext,
    createMediaElement: clips.createMediaElement,
    createClipUrl: clips.createClipUrl,
    revokeClipUrl: (url) => revoked.push(url),
    loadFile: loader,
    usePrerendered,
    events,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return { mod, clock, audio, sources, clips, revoked, sound };
}

test('o arquivo próprio toca pelo contexto com o volume da preferência e avisa o fim', async () => {
  const asked = [];
  const { audio, sources, sound } = await fileEngine({ load: async (kind) => { asked.push(kind); return new Uint8Array([1, 2, 3, 4]); } });
  let ended = 0;
  assert.equal(await sound.play('bell', 40, { file: true, onEnd: () => { ended += 1; } }), true);
  assert.deepEqual(asked, ['bell'], 'o WAV vem do Rust na hora de tocar');
  const [context] = audio.instances;
  assert.equal(context.oscillators.length, 0, 'nenhum tom do Cialai');
  assert.equal(sources.length, 1);
  assert.ok(sources[0].started);
  assert.ok(Math.abs(context.gains.at(-1).values[0] - 0.4) < 1e-9, 'volume 40');
  assert.equal(sound.playingFile, true);
  sources[0].onended();
  assert.equal(ended, 1);
  assert.equal(sound.playingFile, false);
});

test('um som novo corta o arquivo que tocava com saída curta', async () => {
  const { mod, audio, sources, sound } = await fileEngine({ load: async () => new Uint8Array([9, 9]) });
  await sound.play('notify', 70, { file: true });
  const [context] = audio.instances;
  const cut = context.gains.at(-1);
  assert.equal(await sound.play('approval', 70), true);
  assert.deepEqual(cut.ramp, [0, context.currentTime + mod.ALERT_CUT_FADE_S], 'o anterior desce a zero em 60 ms');
  assert.ok(sources[0].stopAt > context.currentTime);
  assert.equal(context.oscillators.length, 3 * 2, 'e a aprovação toca');
  await sound.play('notify', 70, { file: true });
  sound.stop();
  assert.ok(sources[1].stopAt > context.currentTime, 'parar corta também');
});

test('arquivo sumido ou ilegível toca o som do Cialai', async () => {
  for (const loader of [async () => { throw new Error('missing'); }, async () => null, async () => new Uint8Array([])]) {
    const { audio, sources, sound } = await fileEngine({ load: loader });
    assert.equal(await sound.play('delivered', 70, { file: true }), true);
    assert.equal(sources.length, 0);
    assert.deepEqual(mainTones(audio.instances[0]), [880, 1318.5], 'o desenho de entregue');
  }
});

test('Linux: o arquivo próprio vai inteiro num elemento de mídia e solta a URL no fim', async () => {
  const { clips, revoked, sound, clock } = await fileEngine({ load: async () => new Uint8Array([5, 6, 7]), usePrerendered: () => true });
  let ended = 0;
  assert.equal(await sound.play('working', 50, { file: true, onEnd: () => { ended += 1; } }), true);
  const [element] = clips.elements;
  assert.equal(element.url, 'blob:clip-1');
  assert.deepEqual([...clips.urls[0]], [5, 6, 7]);
  assert.ok(Math.abs(element.volume - 0.5) < 1e-9);
  assert.equal(clips.offline.length, 0, 'nada de tom renderizado');
  sound.stop();
  await clock.advance(100);
  assert.equal(element.src, null, 'cortado, o elemento solta o áudio');
  assert.deepEqual(revoked, ['blob:clip-1']);
  assert.equal(ended, 1);
});

test('aparelho: chegar ao terminal que chamou para o som de arquivo; outro terminal não', async () => {
  const mod = await load();
  assert.equal(typeof mod.stopAlertSoundFor, 'function');
  assert.equal(typeof mod.setAlertFiles, 'function');
  assert.deepEqual(mod.setAlertFiles({ bell: { name: 'sino.mp3', durationMs: 900 }, extra: { name: 'x', durationMs: 1 }, error: { name: 'longo', durationMs: 20_000 } }), { bell: { name: 'sino.mp3', durationMs: 900 } }, 'só chaves conhecidas e até 10 s');
  mod.setAlertFiles({});
  const clock = fakeClock(1_000_000);
  const played = [];
  const seen = {};
  const alerts = mod.createTerminalAlerts({
    sound: { play: (kind, _volume, options) => { played.push(kind); seen.options = options; return true; } },
    preferences: () => ({ sound: true, approval: true, delivered: true, error: true, volume: 70 }),
    now: clock.now, openedAt: 0, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
  });
  await alerts.notify({ kind: 'approval', terminalId: 'a', viewed: false });
  assert.deepEqual(played, ['approval']);
  assert.deepEqual(alerts.lastTerminals, ['a'], 'o som representa o terminal a');
  assert.deepEqual(seen.options, { terminals: ['a'] }, 'o motor recebe os terminais que o som representa');
});

test('só o aviso é cortado ao chegar ao terminal que chamou; a prévia das Preferências não', async () => {
  const { sources, sound } = await fileEngine({ load: async () => new Uint8Array([1, 2]) });
  await sound.play('bell', 70, { file: true, terminals: ['a'] });
  assert.equal(sound.stopFor('b'), false, 'outro terminal não corta');
  assert.equal(sources[0].stopAt, undefined);
  assert.equal(sound.stopFor('a'), true, 'o terminal que chamou corta');
  assert.ok(sources[0].stopAt > 0);
  await sound.play('bell', 70, { file: true });
  assert.equal(sound.stopFor('a'), false, 'a prévia não representa terminal nenhum');
  assert.equal(sources[1].stopAt, undefined);
});

test('Linux: arquivo recusado pelo elemento de mídia toca o som do Cialai', async () => {
  const mod = await load();
  const clock = fakeClock();
  const audio = fakeAudio();
  const clips = fakeClips();
  let calls = 0;
  const createMediaElement = (url) => {
    const element = clips.createMediaElement(url);
    calls += 1;
    if (calls === 1) element.play = () => Promise.reject(new Error('NotSupportedError'));
    return element;
  };
  const sound = mod.createAlertSound({
    getAudioContext: () => audio.FakeAudioContext,
    getOfflineAudioContext: () => clips.FakeOfflineAudioContext,
    createMediaElement, createClipUrl: clips.createClipUrl, revokeClipUrl: () => {},
    loadFile: async () => new Uint8Array([7]), usePrerendered: () => true,
    events: fakeEvents(), setTimer: clock.setTimer, clearTimer: clock.clearTimer,
  });
  assert.equal(await sound.play('approval', 70, { file: true }), true, 'o som do Cialai sai no lugar');
  assert.equal(clips.offline.length, 1, 'o desenho da aprovação foi renderizado');
  assert.equal(clips.elements.length, 2);
  assert.equal(clips.elements[0].src, null, 'o elemento recusado foi solto');
});

test('mudo corta na hora o arquivo próprio e os tons do Cialai, e o próximo som nasce limpo', async () => {
  const { audio, sources, sound } = await fileEngine({ load: async () => new Uint8Array([1, 2]) });
  await sound.play('bell', 70, { file: true });
  const [first] = audio.instances;
  let closed = 0;
  first.close = () => { closed += 1; first.state = 'closed'; return Promise.resolve(); };
  sound.silence();
  assert.ok(sources[0].stopAt > 0, 'o arquivo comprido para');
  assert.equal(closed, 1, 'os tons já agendados morrem com o contexto');
  assert.equal(sound.state, 'none');
  assert.equal(sound.pendingTimer, false);
  assert.equal(sound.listening, false);
  assert.equal(await sound.play('approval', 70), true, 'religado, o som volta');
  assert.equal(audio.instances.length, 2, 'num contexto novo');
});

test('mudo no Linux solta o desenho que toca no elemento de mídia', async () => {
  const { clips, revoked, sound } = await fileEngine({ load: async () => null, usePrerendered: () => true });
  await sound.play('approval', 70);
  assert.equal(sound.clipsPlaying, 1);
  sound.silence();
  assert.equal(sound.clipsPlaying, 0);
  assert.equal(clips.elements[0].src, null);
  assert.ok(revoked.length <= 1);
});

// Botão de mudo com o Tauri de mentira: `invoke` do pacote passa pela ponte.
async function withBridge(respond, run) {
  const calls = [];
  // Carregada antes da janela de mentira: na página ela mexe no documento.
  await import('../../src/lib/native.js');
  const previous = globalThis.window;
  globalThis.window = { addEventListener() {}, removeEventListener() {}, ...(previous || {}), __TAURI_INTERNALS__: { invoke: async (command, args) => { calls.push({ command, args }); return respond(command, args); } } };
  try { return await run(calls); } finally {
    if (previous === undefined) delete globalThis.window; else globalThis.window = previous;
  }
}

test('o botão de mudo grava só o interruptor e mantém o resto das escolhas', async () => {
  const mod = await load();
  const chosen = { sound: true, approval: true, delivered: false, error: true, working: true, bell: false, notify: true, disconnected: false, volume: 35 };
  await withBridge(() => null, async (calls) => {
    mod.setAlertPreferences(chosen);
    const seen = [];
    const off = mod.subscribeAlertPreferences((event) => seen.push([mod.alertSoundEnabled(), event.stored]));
    assert.equal(await mod.setAlertSoundEnabled(false), false);
    assert.equal(mod.alertSoundEnabled(), false);
    assert.deepEqual(await mod.readAlertPreferences(), { ...chosen, sound: false }, 'volume e cada aviso ficam como estavam');
    await mod.setAlertSoundEnabled(true);
    assert.deepEqual(await mod.readAlertPreferences(), chosen, 'religar volta exatamente ao que era');
    off();
    assert.deepEqual(seen, [[false, true], [true, true]], 'quem mostra o interruptor sabe que já foi gravado');
    assert.deepEqual(calls, [
      { command: 'alert_sound_enabled', args: { enabled: false } },
      { command: 'alert_sound_enabled', args: { enabled: true } },
    ], 'nenhum set_preferences com o objeto inteiro');
  });
});

test('gravação que falha devolve o botão ao que era', async () => {
  const mod = await load();
  await withBridge(() => { throw new Error('disco cheio'); }, async () => {
    mod.setAlertPreferences({ sound: true, volume: 20 });
    await assert.rejects(mod.setAlertSoundEnabled(false), /disco cheio/);
    assert.equal(mod.alertSoundEnabled(), true);
    assert.equal((await mod.readAlertPreferences()).volume, 20);
  });
});

test('no mudo nenhum acontecimento toca', async () => {
  const mod = await load();
  const clock = fakeClock(1_000_000);
  const played = [];
  let sound = false;
  const alerts = mod.createTerminalAlerts({
    sound: { play: (kind) => { played.push(kind); return true; } },
    preferences: () => ({ sound, approval: true, delivered: true, error: true, volume: 70 }),
    now: clock.now, openedAt: 0, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
  });
  for (const kind of ['approval', 'delivered', 'error']) await alerts.notify({ kind, terminalId: kind, viewed: false });
  await clock.advance(10_000);
  assert.deepEqual(played, []);
  sound = true;
  await alerts.notify({ kind: 'approval', terminalId: 'z', viewed: false });
  assert.deepEqual(played, ['approval'], 'religado, volta a avisar');
});
