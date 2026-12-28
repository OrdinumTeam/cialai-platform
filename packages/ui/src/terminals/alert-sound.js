// SPDX-License-Identifier: Apache-2.0
// Som de aviso dos terminais, pela decisao 084 e pelo documento 18.
//
// O motor gera tres sons pelo Web Audio, sem arquivo e sem rede, entao a
// politica de conteudo da pagina nao muda. Os desenhos sao os do prototipo
// aprovado: entregue com dois toques subindo, aprovacao com tres toques e erro
// com dois toques descendo.
//
// Custo parado: o contexto de audio so nasce no primeiro som e e suspenso
// depois de 2 s de silencio, porque um contexto ligado sem tocar mantem o audio
// do sistema acordado. Se o sistema exigir um gesto antes do primeiro som, o
// som da vez e pulado em silencio, sem fila, e o contexto e liberado na
// primeira tecla ou clique. Esses dois ouvintes so existem entre o bloqueio e
// esse gesto.
//
// No app do Linux, o WebKitGTK, um contexto que volta da suspensao, ou que
// nasce, com a saida do sistema dormindo toca uns 20 ms e congela o relogio
// por perto de 1 s; o som se perde. La o motor nao mantem contexto vivo: cada
// desenho e renderizado uma vez fora do tempo real, vira um WAV na memoria e
// toca num elemento de midia, que sai inteiro da saida dormindo e a solta
// quando acaba. O `blob:` ja e permitido em `media-src`.
//
// Som proprio, ABA-15 da 0.8.1: o Rust guarda um WAV por acontecimento e a
// pagina o le por `alert_sound_read` na hora de tocar, sem cache, para o
// audio decodificado sair da memoria com o fim do som. No macOS e no Windows
// ele toca pelo mesmo contexto dos tons; no Linux, pelo elemento de midia. Um
// som novo corta o anterior com uma saida curta, e qualquer falha toca o som
// do Cialai no lugar.
//
// `notifyTerminalEvent` e a entrada do runtime: junta a decisao de
// `alert-decision.js`, as preferencias do aparelho e o motor.

import {
  createAlertRecord,
  decideAlert,
  DEFAULT_ALERT_PREFERENCES,
  normalizeAlertFiles,
  normalizeAlertPreferences,
  normalizeAlertVolume,
  PHONE_ALERT_PREFERENCES,
} from './alert-decision.js';
import { getLayout } from './layout.js';

// [frequencia em Hz, inicio em s, duracao em s] de cada toque.
export const ALERT_SOUNDS = Object.freeze({
  delivered: Object.freeze([[880, 0, 0.55], [1318.5, 0.13, 0.8]]),
  approval: Object.freeze([[987.8, 0, 0.32], [987.8, 0.17, 0.32], [1318.5, 0.34, 0.7]]),
  error: Object.freeze([[440, 0, 0.45], [329.6, 0.18, 0.7]]),
  // ABA-14 da 0.8.1: comecou a trabalhar com um toque curto e grave, sino com
  // um toque agudo, aviso do programa com dois toques iguais e desconectado
  // com tres toques descendo.
  working: Object.freeze([[392, 0, 0.3]]),
  bell: Object.freeze([[1760, 0, 0.4]]),
  notify: Object.freeze([[1174.7, 0, 0.28], [1174.7, 0.2, 0.5]]),
  disconnected: Object.freeze([[784, 0, 0.3], [622.3, 0.16, 0.3], [493.9, 0.32, 0.65]]),
});
// Ganho do volume 100. O volume da preferencia escala daqui para baixo, por
// cima do volume do sistema.
export const ALERT_PEAK_GAIN = 0.32;
export const ALERT_SUSPEND_AFTER_MS = 2000;
// Quanto o som espera o contexto voltar de uma suspensao. Passou disso, o
// sistema esta pedindo gesto e o som e pulado.
export const ALERT_RESUME_WAIT_MS = 250;

const START_DELAY_S = 0.02;
const ATTACK_S = 0.012;
const RELEASE_S = 0.05;
const SILENCE = 0.0001;
const MIN_PEAK = 0.0002;
// Cada toque leva a oitava de cima, curta e baixa, como no prototipo.
const OVERTONE_GAIN = 0.15;
const GESTURES = Object.freeze(['pointerdown', 'keydown']);
// Taxa do WAV renderizado para o elemento de midia.
export const ALERT_CLIP_RATE = 44100;

export function alertSoundLengthMs(kind) {
  const pattern = ALERT_SOUNDS[kind];
  if (!pattern) return 0;
  const end = Math.max(...pattern.map(([, offset, duration]) => offset + duration));
  return Math.ceil((START_DELAY_S + end + RELEASE_S) * 1000);
}

function tone(context, frequency, at, duration, gain) {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(frequency, at);
  envelope.gain.setValueAtTime(SILENCE, at);
  envelope.gain.exponentialRampToValueAtTime(Math.max(gain, MIN_PEAK), at + ATTACK_S);
  envelope.gain.exponentialRampToValueAtTime(SILENCE, at + duration);
  oscillator.connect(envelope);
  envelope.connect(context.destination);
  oscillator.onended = () => {
    oscillator.disconnect();
    envelope.disconnect();
  };
  oscillator.start(at);
  oscillator.stop(at + duration + RELEASE_S);
}

function emit(context, pattern, gain) {
  const start = context.currentTime + START_DELAY_S;
  for (const [frequency, offset, duration] of pattern) {
    tone(context, frequency, start + offset, duration, gain);
    tone(context, frequency * 2, start + offset, duration / 2, gain * OVERTONE_GAIN);
  }
}

function browserAudioContext() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function browserOfflineAudioContext() {
  if (typeof window === 'undefined') return null;
  return window.OfflineAudioContext || window.webkitOfflineAudioContext || null;
}

// O app do Linux: casca do computador com a plataforma que o Rust anuncia.
function linuxDesktop() {
  if (typeof document === 'undefined') return false;
  const dataset = document.documentElement?.dataset;
  return dataset?.shell === 'desktop' && dataset?.platform === 'linux';
}

function browserMediaElement(url) {
  return typeof Audio === 'undefined' ? null : new Audio(url);
}

function browserClipUrl(bytes) {
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

function browserRevokeUrl(url) {
  try { URL.revokeObjectURL(url); } catch (_error) { /* ja solto */ }
}

// WAV guardado pelo Rust para o acontecimento, ou nulo fora do app.
async function browserLoadFile(kind) {
  if (typeof window === 'undefined' || !window.__TAURI_INTERNALS__) return null;
  const { invoke } = await import('../lib/native.js');
  return invoke('alert_sound_read', { key: kind });
}

function arrayBufferOf(bytes) {
  if (bytes instanceof ArrayBuffer) return bytes;
  if (ArrayBuffer.isView(bytes)) return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  if (Array.isArray(bytes)) return Uint8Array.from(bytes).buffer;
  return null;
}

// Saida curta do som que e cortado por outro.
export const ALERT_CUT_FADE_S = 0.06;

// PCM de 16 bits, um canal.
export function encodeAlertWav(samples, rate = ALERT_CLIP_RATE) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const text = (offset, value) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(44 + index * 2, Math.round(sample * 32767), true);
  }
  return new Uint8Array(bytes);
}

// O desenho no volume 100, pelo mesmo `emit` do tempo real. Nulo quando o
// navegador nao renderiza fora do tempo real.
async function renderClip(OfflineAudioContextClass, kind) {
  if (!OfflineAudioContextClass) return null;
  const frames = Math.ceil((alertSoundLengthMs(kind) / 1000) * ALERT_CLIP_RATE);
  const context = new OfflineAudioContextClass(1, frames, ALERT_CLIP_RATE);
  emit(context, ALERT_SOUNDS[kind], ALERT_PEAK_GAIN);
  const rendering = context.startRendering();
  const buffer = rendering && typeof rendering.then === 'function'
    ? await rendering
    : await new Promise((resolve) => { context.oncomplete = (event) => resolve(event.renderedBuffer); });
  return encodeAlertWav(buffer.getChannelData(0), ALERT_CLIP_RATE);
}

export function createAlertSound({
  getAudioContext = browserAudioContext,
  getOfflineAudioContext = browserOfflineAudioContext,
  createMediaElement = browserMediaElement,
  createClipUrl = browserClipUrl,
  revokeClipUrl = browserRevokeUrl,
  loadFile = browserLoadFile,
  usePrerendered = linuxDesktop,
  events = typeof window !== 'undefined' ? window : null,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let context = null;
  let suspendTimer = null;
  let suspending = null;
  let resuming = null;
  let unlockArmed = false;
  let ticket = 0;
  // Um WAV por desenho, feito no primeiro uso; falha sai do cache.
  const clips = new Map();
  let clipsPlaying = 0;
  // Como soltar cada desenho que toca agora num elemento de midia.
  const clipReleases = new Set();
  // Som de arquivo tocando agora, com o jeito de corta-lo.
  let current = null;

  function stopCurrent() {
    const playing = current;
    current = null;
    if (!playing) return;
    try { playing.stop(); } catch (_error) { /* ja parou */ }
  }

  function open() {
    if (context && context.state !== 'closed') return context;
    context = null;
    const AudioContextClass = getAudioContext();
    if (!AudioContextClass) return null;
    try { context = new AudioContextClass(); } catch (_error) { context = null; }
    return context;
  }

  function cancelSuspend() {
    if (suspendTimer == null) return;
    clearTimer(suspendTimer);
    suspendTimer = null;
  }

  function scheduleSuspend(soundMs) {
    cancelSuspend();
    suspendTimer = setTimer(() => {
      suspendTimer = null;
      if (!context || context.state !== 'running') return;
      // Um som pedido no meio da suspensao espera ela acabar e retoma o
      // contexto, em vez de ficar agendado num contexto parado.
      let pending;
      try { pending = Promise.resolve(context.suspend()); } catch (_error) { return; }
      suspending = pending.catch(() => {}).then(() => { suspending = null; });
    }, soundMs + ALERT_SUSPEND_AFTER_MS);
  }

  // O gesto libera o contexto dentro do proprio evento, que e o que o
  // navegador aceita, e os dois ouvintes saem juntos.
  function onGesture() {
    disarmUnlock();
    const current = context;
    if (!current || current.state === 'closed') return;
    try {
      Promise.resolve(current.resume()).then(() => scheduleSuspend(0), () => {});
    } catch (_error) { /* continua bloqueado; o proximo som tenta de novo */ }
  }

  function armUnlock() {
    if (unlockArmed || !events) return;
    unlockArmed = true;
    for (const type of GESTURES) events.addEventListener(type, onGesture, { capture: true, passive: true });
  }

  function disarmUnlock() {
    if (!unlockArmed) return;
    unlockArmed = false;
    for (const type of GESTURES) events.removeEventListener(type, onGesture, { capture: true });
  }

  function waitRunning(current) {
    if (resuming) return resuming;
    resuming = new Promise((resolve) => {
      let settled = false;
      let timeout = null;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        if (timeout != null) clearTimer(timeout);
        resuming = null;
        resolve(ok);
      };
      timeout = setTimer(() => finish(false), ALERT_RESUME_WAIT_MS);
      try {
        Promise.resolve(current.resume()).then(() => finish(current.state === 'running'), () => finish(false));
      } catch (_error) {
        finish(false);
      }
    });
    return resuming;
  }

  function clipUrl(kind) {
    if (!clips.has(kind)) {
      const pending = renderClip(getOfflineAudioContext(), kind).then((bytes) => (bytes ? createClipUrl(bytes) : null));
      pending.catch(() => clips.delete(kind));
      clips.set(kind, pending);
    }
    return clips.get(kind);
  }

  // Devolve se o som saiu, ou nulo quando o caminho do elemento de midia nao
  // existe aqui e o tempo real deve tentar.
  async function playClip(kind, level, mine) {
    let url;
    try { url = await clipUrl(kind); } catch (_error) { return null; }
    if (!url) return null;
    if (mine !== ticket) return false;
    let element;
    try { element = createMediaElement(url); } catch (_error) { element = null; }
    if (!element) return null;
    let released = false;
    // Sem `src`, o elemento larga o fluxo de audio do sistema na hora.
    const release = () => {
      if (released) return;
      released = true;
      clipsPlaying -= 1;
      clipReleases.delete(release);
      element.removeEventListener('ended', release);
      element.removeEventListener('error', release);
      try { element.removeAttribute('src'); element.load(); } catch (_error) { /* ja solto */ }
    };
    clipsPlaying += 1;
    clipReleases.add(release);
    element.addEventListener('ended', release);
    element.addEventListener('error', release);
    try {
      element.volume = level / 100;
      await element.play();
    } catch (_error) {
      release();
      armUnlock();
      return false;
    }
    disarmUnlock();
    return true;
  }

  // Contexto pronto para tocar, ou nulo quando o pedido foi passado para
  // tras ou o sistema pede um gesto.
  async function runningContext(mine) {
    if (suspending) {
      await suspending;
      if (mine !== ticket) return null;
    }
    const ready = open();
    if (!ready) return null;
    if (ready.state !== 'running') {
      let ok = false;
      try { ok = await waitRunning(ready); } catch (_error) { ok = false; }
      if (!ok) {
        armUnlock();
        return null;
      }
      if (mine !== ticket || ready !== context || ready.state !== 'running') return null;
    }
    return ready;
  }

  // Linux: o WAV vai inteiro para um elemento de midia.
  function playFileElement(data, level, mine, onEnd) {
    let url;
    let element;
    try {
      url = createClipUrl(new Uint8Array(data));
      element = createMediaElement(url);
    } catch (_error) { element = null; }
    if (!element) {
      if (url) revokeClipUrl(url);
      return Promise.resolve(null);
    }
    let released = false;
    const release = (ended) => {
      if (released) return;
      released = true;
      clipsPlaying -= 1;
      element.removeEventListener('ended', onEnded);
      element.removeEventListener('error', onFailed);
      try { element.pause?.(); } catch (_error) { /* ja parado */ }
      try { element.removeAttribute('src'); element.load(); } catch (_error) { /* ja solto */ }
      revokeClipUrl(url);
      if (current?.element === element) current = null;
      if (ended && onEnd) onEnd();
    };
    const onEnded = () => release(true);
    const onFailed = () => release(true);
    clipsPlaying += 1;
    element.addEventListener('ended', onEnded);
    element.addEventListener('error', onFailed);
    element.volume = level / 100;
    const handle = {
      element,
      stop: () => {
        // Tres degraus em 60 ms, para o corte nao estalar.
        const steps = 3;
        for (let step = 1; step <= steps; step += 1) {
          setTimer(() => { try { element.volume = (level / 100) * (1 - step / steps); } catch (_error) { /* solto */ } }, (ALERT_CUT_FADE_S * 1000 * step) / (steps + 1));
        }
        setTimer(() => release(true), ALERT_CUT_FADE_S * 1000);
      },
    };
    return Promise.resolve(element.play()).then(() => {
      if (mine !== ticket) { release(false); return false; }
      current = handle;
      disarmUnlock();
      return true;
    }, () => {
      release(false);
      // Recusado o arquivo, o som do Cialai ainda tenta, como promete o
      // cabecalho; um pedido mais novo e que passa na frente.
      return mine === ticket ? null : false;
    });
  }

  // macOS e Windows: o mesmo contexto dos tons, com um ganho para o volume.
  async function playFileContext(data, level, mine, onEnd) {
    const ready = await runningContext(mine);
    if (!ready) return mine === ticket ? null : false;
    let buffer;
    try { buffer = await ready.decodeAudioData(data); } catch (_error) { return null; }
    if (mine !== ticket || ready !== context) return false;
    const source = ready.createBufferSource();
    const gain = ready.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(level / 100, ready.currentTime);
    source.connect(gain);
    gain.connect(ready.destination);
    let ended = false;
    const handle = {
      stop: () => {
        const at = ready.currentTime;
        try {
          gain.gain.setValueAtTime(gain.gain.value, at);
          gain.gain.linearRampToValueAtTime(0, at + ALERT_CUT_FADE_S);
          source.stop(at + ALERT_CUT_FADE_S + 0.01);
        } catch (_error) { /* ja parou */ }
      },
    };
    source.onended = () => {
      if (ended) return;
      ended = true;
      source.disconnect();
      gain.disconnect();
      if (current === handle) current = null;
      if (onEnd) onEnd();
    };
    source.start();
    current = handle;
    disarmUnlock();
    scheduleSuspend(Math.ceil((buffer.duration || 0) * 1000));
    return true;
  }

  // Devolve se o arquivo tocou, falso quando outro pedido passou na frente e
  // nulo quando nao deu e o som do Cialai deve tocar.
  async function playFile(kind, level, mine, onEnd, terminals) {
    let bytes;
    try { bytes = await loadFile(kind); } catch (_error) { return null; }
    if (mine !== ticket) return false;
    const data = bytes ? arrayBufferOf(bytes) : null;
    if (!data || !data.byteLength) return null;
    const played = await (usePrerendered() ? playFileElement(data, level, mine, onEnd) : playFileContext(data, level, mine, onEnd));
    if (played && current) current.terminals = terminals;
    return played;
  }

  // Devolve se o som saiu. Nunca lanca erro: aviso sonoro nao derruba nada.
  // Com `file`, toca o arquivo guardado do acontecimento e, se ele faltar,
  // o som do Cialai. `onEnd` avisa o fim, para o botao de ouvir voltar.
  async function play(kind, volume, { file = false, onEnd = null, terminals = [] } = {}) {
    const pattern = ALERT_SOUNDS[kind];
    const level = normalizeAlertVolume(volume);
    if (!pattern || level <= 0) return false;
    // So o pedido mais recente toca quando o contexto volta; os outros, e
    // qualquer um com o contexto bloqueado, sao pulados. Um som novo corta o
    // arquivo que estiver tocando.
    const mine = ++ticket;
    stopCurrent();
    if (file) {
      const played = await playFile(kind, level, mine, onEnd, terminals);
      if (played !== null) return played;
      if (mine !== ticket) return false;
    }
    if (usePrerendered()) {
      const played = await playClip(kind, level, mine);
      if (played !== null) {
        if (played && onEnd) setTimer(onEnd, alertSoundLengthMs(kind));
        return played;
      }
      if (mine !== ticket) return false;
    }
    const ready = await runningContext(mine);
    if (!ready) return false;
    try {
      emit(ready, pattern, (level / 100) * ALERT_PEAK_GAIN);
    } catch (_error) {
      return false;
    }
    disarmUnlock();
    scheduleSuspend(alertSoundLengthMs(kind));
    if (onEnd) setTimer(onEnd, alertSoundLengthMs(kind));
    return true;
  }

  // Corta o som de arquivo que estiver tocando, com a saida curta.
  function stop() {
    ticket += 1;
    stopCurrent();
  }

  // Mudo: corta na hora tudo o que toca, tambem os tons do Cialai. Os tons ja
  // agendados vivem no contexto, e suspender so os guardaria para o proximo
  // som, entao o contexto e fechado e outro nasce quando houver o que tocar.
  function silence() {
    stop();
    clipReleases.forEach((release) => release());
    cancelSuspend();
    disarmUnlock();
    const closing = context;
    context = null;
    if (!closing || closing.state === 'closed' || typeof closing.close !== 'function') return;
    try { Promise.resolve(closing.close()).catch(() => {}); } catch (_error) { /* ja fechado */ }
  }

  // Para o som de arquivo de um aviso quando a pessoa chega a um dos
  // terminais que ele representa. A previa das Preferencias nao representa
  // terminal nenhum e nunca e cortada por isso.
  function stopFor(terminalId) {
    if (!current?.terminals?.includes(String(terminalId))) return false;
    stop();
    return true;
  }

  return {
    play,
    stop,
    silence,
    stopFor,
    get playingFile() { return current != null; },
    get state() { return context ? context.state : 'none'; },
    get listening() { return unlockArmed; },
    get pendingTimer() { return suspendTimer != null; },
    get clipsPlaying() { return clipsPlaying; },
  };
}

// Junta decisao, preferencias e motor. `preferences` devolve as preferencias
// normalizadas, direto ou por promessa. O unico temporizador e o que fecha uma
// rajada pendente; sem rajada, nada fica agendado.
export function createTerminalAlerts({
  sound,
  preferences,
  now = () => Date.now(),
  openedAt = now(),
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let record = createAlertRecord(openedAt);
  let timer = null;
  let timerAt = null;
  // Terminais que o ultimo som representou: chegar a um deles para o som.
  let lastTerminals = [];

  function schedule(wakeAt) {
    if (wakeAt == null) {
      if (timer != null) clearTimer(timer);
      timer = null;
      timerAt = null;
      return;
    }
    if (timer != null && timerAt === wakeAt) return;
    if (timer != null) clearTimer(timer);
    timerAt = wakeAt;
    timer = setTimer(() => {
      timer = null;
      timerAt = null;
      run({ kind: null, now: now() });
    }, Math.max(0, wakeAt - now()));
  }

  async function run(event) {
    try {
      const prefs = normalizeAlertPreferences(await preferences(), { ...DEFAULT_ALERT_PREFERENCES, sound: false });
      const result = decideAlert({ ...event, prefs, record });
      record = result.record;
      schedule(result.wakeAt);
      if (result.sound) {
        lastTerminals = Object.entries(record.played || {}).filter(([, at]) => at === event.now).map(([id]) => id);
        Promise.resolve(sound.play(result.sound, prefs.volume, { terminals: lastTerminals })).catch(() => {});
      }
      return result.sound;
    } catch (_error) {
      return null;
    }
  }

  return {
    notify({ kind, terminalId, viewed, restoring = false, now: at } = {}) {
      return run({ kind: kind ?? null, terminalId, viewed, restoring, now: typeof at === 'number' ? at : now() });
    },
    get record() { return record; },
    get pendingTimer() { return timer != null; },
    get lastTerminals() { return lastTerminals; },
  };
}

/* ── instancia do aparelho ─────────────────────────────────────────── */

const SILENT = Object.freeze({ ...DEFAULT_ALERT_PREFERENCES, sound: false });
const OPENED_AT = Date.now();
let desktopPreferences = null;
// Arquivos proprios do computador, ABA-15. A pagina do celular nao usa.
let desktopFiles = {};
let desktopLoading = null;
let engine = null;
let alerts = null;

// Quem mostra o interruptor geral fora das Preferencias, como o botao de mudo.
const preferenceListeners = new Set();

const isTauri = () => typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
const desktopShell = () => isTauri()
  || (typeof document !== 'undefined' && document.documentElement?.dataset?.shell === 'desktop');

// Preferencias valem na hora: as Preferencias do computador chamam isto a
// cada troca, e Cancelar devolve o que estava salvo.
export function setAlertPreferences(value, { stored = false } = {}) {
  desktopPreferences = normalizeAlertPreferences(value);
  if (!desktopPreferences.sound && engine) engine.silence();
  announcePreferences(stored);
  return desktopPreferences;
}

// `stored` diz que a troca ja foi para o arquivo, sem passar pelo rascunho das
// Preferencias.
function announcePreferences(stored = false) {
  preferenceListeners.forEach((listener) => listener({ stored }));
}

export function subscribeAlertPreferences(listener) {
  preferenceListeners.add(listener);
  return () => preferenceListeners.delete(listener);
}

// Interruptor geral de agora: verdadeiro com som, falso no mudo e nulo
// enquanto as preferencias nao foram lidas.
export function alertSoundEnabled() {
  if (desktopPreferences) return desktopPreferences.sound;
  return isTauri() ? null : DEFAULT_ALERT_PREFERENCES.sound;
}

// Botao de mudo da barra do topo, ABA-24. Vale na hora e grava so o
// interruptor: o volume, a escolha de cada aviso e os sons proprios ficam como
// estao. Se a gravacao falhar, o botao volta ao que era e quem chamou avisa.
export async function setAlertSoundEnabled(sound) {
  const before = desktopPreferences || DEFAULT_ALERT_PREFERENCES;
  setAlertPreferences({ ...before, sound }, { stored: true });
  if (!isTauri()) return sound;
  try {
    const { invoke } = await import('../lib/native.js');
    await invoke('alert_sound_enabled', { enabled: sound });
  } catch (error) {
    setAlertPreferences({ ...desktopPreferences, sound: before.sound }, { stored: true });
    throw error;
  }
  return sound;
}

// Mapa de arquivos proprios, devolvido pelos comandos `alert_sound_*`.
export function setAlertFiles(value) {
  desktopFiles = normalizeAlertFiles(value);
  return desktopFiles;
}

function usesFile(kind) {
  return desktopShell() && Boolean(desktopFiles[kind]);
}

// Computador: bloco `alerts` do `preferences.json`, lido uma vez pelo
// `get_preferences` no primeiro acontecimento e depois mantido pelas
// Preferencias. Fora do app, a previa usa o padrao. Leitura falha conta como
// som desligado e tenta de novo no proximo acontecimento.
function desktopAlertPreferences() {
  if (desktopPreferences) return desktopPreferences;
  if (!isTauri()) return DEFAULT_ALERT_PREFERENCES;
  if (!desktopLoading) {
    desktopLoading = import('../lib/native.js')
      .then(({ invoke }) => invoke('get_preferences'))
      .then((prefs) => {
        if (!desktopPreferences) {
          desktopPreferences = normalizeAlertPreferences(prefs?.alerts);
          desktopFiles = normalizeAlertFiles(prefs?.alerts?.files);
          announcePreferences();
        }
        return desktopPreferences;
      })
      .catch(() => SILENT)
      .finally(() => { desktopLoading = null; });
  }
  return desktopLoading;
}

// Pagina do celular: so o interruptor, por aparelho, em
// `cialai_terminals_layout`. Tipos e volume ficam no padrao.
function phoneAlertPreferences() {
  return normalizeAlertPreferences({ sound: getLayout().alertSound === true }, PHONE_ALERT_PREFERENCES);
}

export function readAlertPreferences() {
  return desktopShell() ? desktopAlertPreferences() : phoneAlertPreferences();
}

function deviceEngine() {
  if (!engine) engine = createAlertSound();
  return engine;
}

function deviceAlerts() {
  if (!alerts) {
    alerts = createTerminalAlerts({
      sound: { play: (kind, volume, { terminals = [] } = {}) => deviceEngine().play(kind, volume, { file: usesFile(kind), terminals }) },
      preferences: readAlertPreferences,
      openedAt: OPENED_AT,
    });
  }
  return alerts;
}

// Entrada do runtime. `kind` e `approval`, `delivered` ou `error`;
// `viewed` diz se o terminal esta a vista agora, pela regra de `isViewed`
// somada a aba ativa; `restoring` cobre `replaying`, `restoring` e a
// restauracao da abertura. Devolve o som que saiu agora, ou nulo, e nunca
// rejeita.
export function notifyTerminalEvent({ kind, terminalId, viewed, restoring = false, now } = {}) {
  return deviceAlerts().notify({ kind, terminalId, viewed, restoring, now });
}

// Botao de ouvir das Preferencias: toca na hora, sem passar pela decisao, o
// arquivo proprio quando houver. `onEnd` avisa o fim, para o botao voltar.
export function previewAlertSound(kind, volume, { onEnd = null } = {}) {
  return deviceEngine().play(kind, volume, { file: usesFile(kind), onEnd });
}

// Para o som de arquivo que estiver tocando.
export function stopAlertSound() {
  if (engine) engine.stop();
}

// Chegar ao terminal que chamou para o som comprido, ABA-15.
export function stopAlertSoundFor(terminalId) {
  if (!engine || terminalId == null) return;
  engine.stopFor(terminalId);
}
