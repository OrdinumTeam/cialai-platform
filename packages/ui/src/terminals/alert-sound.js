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
// `notifyTerminalEvent` e a entrada do runtime: junta a decisao de
// `alert-decision.js`, as preferencias do aparelho e o motor.

import {
  createAlertRecord,
  decideAlert,
  DEFAULT_ALERT_PREFERENCES,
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

export function createAlertSound({
  getAudioContext = browserAudioContext,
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

  // Devolve se o som saiu. Nunca lanca erro: aviso sonoro nao derruba nada.
  async function play(kind, volume) {
    const pattern = ALERT_SOUNDS[kind];
    const level = normalizeAlertVolume(volume);
    if (!pattern || level <= 0) return false;
    // So o pedido mais recente toca quando o contexto volta; os outros, e
    // qualquer um com o contexto bloqueado, sao pulados.
    const mine = ++ticket;
    if (suspending) {
      await suspending;
      if (mine !== ticket) return false;
    }
    const current = open();
    if (!current) return false;
    if (current.state !== 'running') {
      let ready = false;
      try { ready = await waitRunning(current); } catch (_error) { ready = false; }
      if (!ready) {
        armUnlock();
        return false;
      }
      if (mine !== ticket || current !== context || current.state !== 'running') return false;
    }
    try {
      emit(current, pattern, (level / 100) * ALERT_PEAK_GAIN);
    } catch (_error) {
      return false;
    }
    disarmUnlock();
    scheduleSuspend(alertSoundLengthMs(kind));
    return true;
  }

  return {
    play,
    get state() { return context ? context.state : 'none'; },
    get listening() { return unlockArmed; },
    get pendingTimer() { return suspendTimer != null; },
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
      if (result.sound) Promise.resolve(sound.play(result.sound, prefs.volume)).catch(() => {});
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
  };
}

/* ── instancia do aparelho ─────────────────────────────────────────── */

const SILENT = Object.freeze({ ...DEFAULT_ALERT_PREFERENCES, sound: false });
const OPENED_AT = Date.now();
let desktopPreferences = null;
let desktopLoading = null;
let engine = null;
let alerts = null;

const isTauri = () => typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
const desktopShell = () => isTauri()
  || (typeof document !== 'undefined' && document.documentElement?.dataset?.shell === 'desktop');

// Preferencias valem na hora: as Preferencias do computador chamam isto a
// cada troca, e Cancelar devolve o que estava salvo.
export function setAlertPreferences(value) {
  desktopPreferences = normalizeAlertPreferences(value);
  return desktopPreferences;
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
        if (!desktopPreferences) desktopPreferences = normalizeAlertPreferences(prefs?.alerts);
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
      sound: { play: (kind, volume) => deviceEngine().play(kind, volume) },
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

// Botao de ouvir das Preferencias: toca na hora, sem passar pela decisao.
export function previewAlertSound(kind, volume) {
  return deviceEngine().play(kind, volume);
}
