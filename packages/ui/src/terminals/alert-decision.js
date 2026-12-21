// SPDX-License-Identifier: Apache-2.0
// Decisao do som de aviso dos terminais, pela decisao 084 e pelo documento 18.
// Funcao pura, no molde de `cadence.js`: recebe o acontecimento, as
// preferencias, o estado de vista, a hora e o registro dos ultimos sons, e
// devolve o som a tocar agora, ou nenhum, com o registro novo. Quem chama
// guarda o registro e, quando `wakeAt` vem preenchido, chama de novo nessa
// hora sem acontecimento para fechar a rajada. Sem rajada aberta, `wakeAt` e
// nulo e nenhum temporizador precisa existir.
//
// Regras contra barulho:
// - `approval`, `delivered` e `error` nascem ligados; `working`, `bell`,
//   `notify` e `disconnected`, da ABA-14 da 0.8.1, nascem desligados;
// - a vista nao toca, e so `viewed: false` explicito conta como fora da vista;
// - nada toca durante `replaying`, `restoring` e a abertura do app;
// - o mesmo terminal nao toca de novo em menos de 5 s;
// - sons de terminais diferentes dentro de 1 s viram um so, e vence
//   aprovacao, depois erro, desconectado, aviso do programa, sino, entregue e
//   comecou a trabalhar. Como nada vence a aprovacao, ela
//   toca na hora e a janela so engole o que vier depois; entregue e erro
//   esperam a janela fechar para saber se uma aprovacao chegou junto.

// Da maior para a menor prioridade.
export const ALERT_KINDS = Object.freeze(['approval', 'error', 'disconnected', 'notify', 'bell', 'delivered', 'working']);
const PRIORITY = Object.freeze(Object.fromEntries(ALERT_KINDS.map((kind, index) => [kind, ALERT_KINDS.length - index])));
// Os quatro acontecimentos da ABA-14, desligados por padrao.
export const EXTRA_ALERT_KINDS = Object.freeze(['working', 'bell', 'notify', 'disconnected']);
// Sino e aviso de um terminal com agente esperam uma leitura de turno: se o
// mesmo terminal trouxer aprovacao, entregue ou erro nesse prazo, toca so
// esse, pela regra dos 5 s.
export const ALERT_ATTENTION_DEFER_MS = 2500;
// Queda curta nao toca: o desconectado espera as tres primeiras tentativas
// de reconexao, de 500 ms, 1 s e 2 s.
export const ALERT_DISCONNECT_GRACE_MS = 5000;
const TOP_KIND = ALERT_KINDS[0];

export const ALERT_REPEAT_MS = 5000;
export const ALERT_BURST_MS = 1000;
// A primeira leitura de metricas depois de abrir mostra o turno de cada agente
// pela primeira vez, e a segunda chega 2 s depois. Nenhuma das duas e
// acontecimento novo para quem acabou de abrir o app.
export const ALERT_OPENING_QUIET_MS = 5000;
export const ALERT_VOLUME_DEFAULT = 70;

// Computador: os tres da 0.8.0 ligados, os quatro da 0.8.1 desligados,
// volume 70. Mesmo formato do bloco `alerts` do `preferences.json`.
export const DEFAULT_ALERT_PREFERENCES = Object.freeze({
  sound: true,
  approval: true,
  delivered: true,
  error: true,
  working: false,
  bell: false,
  notify: false,
  disconnected: false,
  volume: ALERT_VOLUME_DEFAULT,
});

// Pagina do celular: o mesmo formato com o som desligado, porque no Android
// o som da pagina sai no volume de midia.
export const PHONE_ALERT_PREFERENCES = Object.freeze({ ...DEFAULT_ALERT_PREFERENCES, sound: false });

export function normalizeAlertVolume(value, fallback = ALERT_VOLUME_DEFAULT) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(100, Math.max(0, Math.round(value)));
}

// Campo ausente ou de tipo errado fica com o padrao recebido; nada alem das
// chaves conhecidas sai daqui.
export function normalizeAlertPreferences(value, defaults = DEFAULT_ALERT_PREFERENCES) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const flag = (key) => (typeof source[key] === 'boolean' ? source[key] : defaults[key] === true);
  return {
    sound: flag('sound'),
    approval: flag('approval'),
    delivered: flag('delivered'),
    error: flag('error'),
    working: flag('working'),
    bell: flag('bell'),
    notify: flag('notify'),
    disconnected: flag('disconnected'),
    volume: normalizeAlertVolume(source.volume, normalizeAlertVolume(defaults.volume)),
  };
}

// Som proprio por acontecimento, ABA-15: mapa de chave para nome e duracao,
// como o Rust grava em `alerts.files`. So entram as chaves conhecidas, nome
// nao vazio e duracao de 1 ms a 10 s; o resto e descartado.
export const ALERT_FILE_MAX_MS = 10_000;
export function normalizeAlertFiles(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const files = {};
  for (const kind of ALERT_KINDS) {
    const entry = source[kind];
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    const duration = entry?.durationMs;
    if (!name || !Number.isInteger(duration) || duration < 1 || duration > ALERT_FILE_MAX_MS) continue;
    files[kind] = { name, durationMs: duration };
  }
  return files;
}

export function createAlertRecord(openedAt = 0) {
  return { openedAt: Number(openedAt) || 0, played: {}, burst: null };
}

function allowed(prefs, kind) {
  return Boolean(prefs)
    && prefs.sound === true
    && prefs[kind] === true
    && normalizeAlertVolume(prefs.volume, 0) > 0;
}

// Uma idade negativa vem de relogio que voltou: nao prende o terminal.
function recent(at, now, window) {
  const age = now - at;
  return age >= 0 && age < window;
}

function prune(played, now) {
  const next = {};
  for (const [id, at] of Object.entries(played || {})) {
    if (recent(at, now, ALERT_REPEAT_MS)) next[id] = at;
  }
  return next;
}

function mark(played, terminals, now) {
  for (const id of terminals) played[id] = now;
}

export function decideAlert({
  kind = null,
  terminalId = null,
  viewed,
  restoring = false,
  prefs,
  now,
  record,
} = {}) {
  const base = record && typeof record === 'object' ? record : createAlertRecord(0);
  const played = prune(base.played, now);
  let burst = base.burst || null;
  let sound = null;

  // A janela que ja fechou toca o que juntou, se as preferencias ainda deixam.
  if (burst && !(now >= burst.since && now < burst.until)) {
    if (!burst.sounded && allowed(prefs, burst.kind)) {
      sound = burst.kind;
      mark(played, burst.terminals, now);
    }
    burst = null;
  }

  const result = (reason) => ({
    sound,
    reason,
    record: { openedAt: base.openedAt, played, burst },
    wakeAt: burst && !burst.sounded ? burst.until : null,
  });

  if (kind == null) return result(sound ? 'burst' : 'idle');
  if (!ALERT_KINDS.includes(kind) || terminalId == null || terminalId === '') return result('ignored');
  if (!allowed(prefs, kind)) return result('disabled');
  if (restoring === true) return result('restoring');
  if (recent(base.openedAt, now, ALERT_OPENING_QUIET_MS)) return result('opening');
  if (viewed !== false) return result('viewed');
  const id = String(terminalId);
  if (played[id] != null && recent(played[id], now, ALERT_REPEAT_MS)) return result('repeat');

  if (burst) {
    const terminals = burst.terminals.includes(id) ? burst.terminals : [...burst.terminals, id];
    if (burst.sounded) {
      // A aprovacao desta janela ja tocou e representa este terminal tambem.
      mark(played, [id], now);
      burst = { ...burst, terminals };
      return result('merged');
    }
    burst = { ...burst, terminals, kind: PRIORITY[kind] > PRIORITY[burst.kind] ? kind : burst.kind };
  } else {
    burst = { kind, since: now, until: now + ALERT_BURST_MS, terminals: [id], sounded: false };
  }

  if (burst.kind !== TOP_KIND) return result('pending');
  // Uma janela velha que fechou agora cede para a aprovacao: um som so.
  sound = TOP_KIND;
  burst = { ...burst, sounded: true };
  mark(played, burst.terminals, now);
  return result('now');
}
