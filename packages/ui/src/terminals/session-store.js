// SPDX-License-Identifier: Apache-2.0
// Formato das sessões guardadas no armazenamento do webview.
//
// Duas chaves por aparelho. A versão 3 mora em `cialai_terminals_v3`, e
// `cialai_terminals_phone_v3` no celular, e é a fonte da verdade. A chave de
// antes, `cialai_terminals` e `cialai_terminals_phone`, guarda um espelho na
// versão 2, escrito exatamente como a 0.7.x o escreveria: cada sessão com a
// primeira aba. Quem volta para a 0.7.x abre as sessões de sempre.
//
// Versão 3: cada sessão leva a lista ordenada de terminais, com `id`, que é a
// tag, `title`, `customTitle` e o agente pedido na criação, e
// `activeTerminalId`. A versão 2 tinha um terminal por sessão, de tag igual ao
// id da sessão; a conversão mantém essa tag, e por ela o histórico e a
// retomada continuam sem renomear arquivo nenhum no disco.
//
// A versão 3 guarda em `mirror` o hash do espelho que gravou junto. Espelho
// com outro hash foi mexido depois, por uma 0.7.x ou por uma gravação que não
// chegou à versão 3, e a leitura reconcilia: sessão que sumiu do espelho
// some, sessão nova entra com uma aba e sessão que continua mantém as abas.
//
// Leitura tolerante: uma entrada inválida sai sozinha e as outras abrem. Uma
// versão que este código não conhece volta como `unknown`, e quem grava nunca
// escreve por cima dela. `trusted` diz se a leitura foi inteira: sem versão
// desconhecida, sem texto ilegível e sem entrada descartada. Só uma leitura
// inteira autoriza apagar do disco o histórico de quem não está na lista.
//
// Conta pura, sem armazenamento nem relógio, para o teste exercer só a regra.

export const STORE_VERSION = 3;
export const MIRROR_VERSION = 2;

// A mesma regra de `valid_tag` do journal.rs: letras, números, sublinhado e
// hífen, de 1 a 80 caracteres.
const TAG = /^[A-Za-z0-9_-]{1,80}$/;
const AGENT_KIND = /^[a-z0-9_-]{1,32}$/;
export const TITLE_MAX = 80;
// Caractere de controle e marca de direção de texto, que o Rust recusa num
// título: LRM, RLM, ALM, embutidos, sobreposições e isolados.
// eslint-disable-next-line no-control-regex
const TITLE_STRIP = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g;

export function validTag(value) {
  return typeof value === 'string' && TAG.test(value);
}

// Título de aba como o Rust aceita: sem controle, sem marca de direção, até
// 80 caracteres.
export function cleanTitle(value) {
  if (typeof value !== 'string') return '';
  return [...value.replace(TITLE_STRIP, '').trim()].slice(0, TITLE_MAX).join('').trim();
}

export function cleanAgent(value) {
  if (!value || typeof value !== 'object' || !AGENT_KIND.test(String(value.kind || ''))) return null;
  const profile = typeof value.profile === 'string' && value.profile && value.profile.length <= 120 ? value.profile : null;
  return { kind: value.kind, profile };
}

export function emptyStore(format = 'empty') {
  return { version: STORE_VERSION, sessions: [], selectedId: null, recent: [], format, raw: null, dropped: 0, mirror: null };
}

function recentOf(parsed) {
  return Array.isArray(parsed.recent) ? parsed.recent.filter((entry) => typeof entry === 'string') : [];
}

function terminalEntry(entry) {
  if (!entry || typeof entry !== 'object' || !validTag(entry.id)) return null;
  const title = cleanTitle(entry.title);
  return { id: entry.id, title, customTitle: Boolean(entry.customTitle) && Boolean(title), agent: cleanAgent(entry.agent) };
}

// Sessão da versão 2 ou anterior: um terminal só, com a tag igual ao id. Sem
// id, como na grade da versão 1, o id e a tag nascem na abertura.
function convertedSession(entry) {
  if (!entry || typeof entry !== 'object' || typeof entry.cwd !== 'string' || !entry.cwd) return null;
  const id = typeof entry.id === 'string' && entry.id ? entry.id : null;
  return {
    ...entry,
    id: id || undefined,
    terminals: id ? [{ id, title: '', customTitle: false, agent: null }] : [],
    activeTerminalId: id,
  };
}

// Sessão da versão 3. Sem pasta ou sem id ela sai; terminal inválido ou com
// tag repetida sai sozinho. Sem nenhum terminal válido, a sessão volta com um
// terminal de tag igual ao id, como na conversão.
function storedSession(entry, seen) {
  if (!entry || typeof entry !== 'object' || typeof entry.cwd !== 'string' || !entry.cwd) return { session: null, dropped: 1 };
  if (typeof entry.id !== 'string' || !entry.id) return { session: null, dropped: 1 };
  let dropped = 0;
  const terminals = [];
  for (const raw of Array.isArray(entry.terminals) ? entry.terminals : []) {
    const terminal = terminalEntry(raw);
    if (!terminal || seen.has(terminal.id)) { dropped += 1; continue; }
    seen.add(terminal.id);
    terminals.push(terminal);
  }
  if (!terminals.length && !seen.has(entry.id)) {
    seen.add(entry.id);
    terminals.push({ id: entry.id, title: '', customTitle: false, agent: null });
  }
  if (!terminals.length) return { session: null, dropped: dropped + 1 };
  const activeTerminalId = terminals.some((terminal) => terminal.id === entry.activeTerminalId) ? entry.activeTerminalId : terminals[0].id;
  return { session: { ...entry, terminals, activeTerminalId }, dropped };
}

// Lê o texto de uma chave. `format` diz de onde veio: `v3`, `v2`, `v1`,
// `empty` sem nada guardado, `corrupt` com texto que não se lê como
// armazenamento e `unknown` numa versão que este código não conhece. `raw` é
// o texto lido.
export function parseStore(raw) {
  if (raw == null) return emptyStore();
  let parsed;
  try { parsed = JSON.parse(raw); } catch (_error) { return { ...emptyStore('corrupt'), raw }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...emptyStore('corrupt'), raw };
  const selectedId = typeof parsed.selectedId === 'string' ? parsed.selectedId : null;
  if (parsed.version === STORE_VERSION) {
    const seen = new Set();
    const sessionIds = new Set();
    const sessions = [];
    let dropped = 0;
    for (const entry of Array.isArray(parsed.sessions) ? parsed.sessions : []) {
      if (entry && typeof entry === 'object' && sessionIds.has(entry.id)) { dropped += 1; continue; }
      const result = storedSession(entry, seen);
      dropped += result.dropped;
      if (!result.session) continue;
      sessionIds.add(result.session.id);
      sessions.push(result.session);
    }
    const mirror = typeof parsed.mirror === 'string' ? parsed.mirror : null;
    return { version: STORE_VERSION, sessions, selectedId, recent: recentOf(parsed), format: 'v3', raw, dropped, mirror };
  }
  if (parsed.version === 2) {
    const list = Array.isArray(parsed.sessions) ? parsed.sessions : [];
    const sessions = list.map(convertedSession).filter(Boolean);
    return { version: STORE_VERSION, sessions, selectedId, recent: recentOf(parsed), format: 'v2', raw, dropped: list.length - sessions.length, mirror: null };
  }
  // Formato da grade antiga: so as pastas. Viram sessoes sem nome proprio.
  if (parsed.version === 1) {
    const panels = Array.isArray(parsed.panels) ? parsed.panels : [];
    const sessions = panels.filter((panel) => panel && typeof panel.cwd === 'string').map((panel) => convertedSession({ cwd: panel.cwd })).filter(Boolean);
    return { version: STORE_VERSION, sessions, selectedId: null, recent: recentOf(parsed), format: 'v1', raw, dropped: 0, mirror: null };
  }
  if ('version' in parsed) return { ...emptyStore('unknown'), raw };
  return { ...emptyStore('corrupt'), raw };
}

// O que vai para a chave da versão 3, sem os campos de leitura. `mirror` é o
// hash do espelho gravado junto.
export function storeText({ sessions, selectedId, recent, mirror = null }) {
  return JSON.stringify({ version: STORE_VERSION, sessions, selectedId, recent, mirror });
}

/* ── espelho na versão 2 ─────────────────────────────────────────── */

// Campos da sessão na ordem em que a 0.7.x os grava. O espelho sai com o
// mesmo texto que a 0.7.x gravaria, e uma 0.7.x que abre e grava sem mudar
// nada deixa o espelho igual.
const MIRROR_FIELDS = Object.freeze(['id', 'cwd', 'name', 'customName', 'subtitle', 'color', 'icon', 'pinned', 'collapsed', 'createdAt', 'editor', 'explorer', 'browser', 'docgraph']);

// A aba que a sessão leva para a 0.7.x: a de tag igual ao id da sessão
// enquanto ela estiver aberta, que é a aba que a 0.7.x conheceu, e senão a
// primeira da fileira. É por essa tag que a 0.7.x mostra o histórico e
// retoma o agente.
export function mirrorId(session) {
  const terminals = Array.isArray(session?.terminals) ? session.terminals : [];
  if (!terminals.length || terminals.some((terminal) => terminal?.id === session.id)) return session?.id;
  return terminals[0].id;
}

function mirrorEntry(session) {
  const entry = {};
  for (const field of MIRROR_FIELDS) entry[field] = field === 'id' ? mirrorId(session) : session[field];
  return entry;
}

// Texto do espelho para a chave de antes, na versão 2.
export function mirrorText({ sessions, selectedId, recent }) {
  const list = Array.isArray(sessions) ? sessions : [];
  const selected = list.find((session) => session.id === selectedId);
  return JSON.stringify({
    version: MIRROR_VERSION,
    sessions: list.map(mirrorEntry),
    selectedId: selected ? mirrorId(selected) : (selectedId ?? null),
    recent: Array.isArray(recent) ? recent : [],
  });
}

// FNV-1a de 32 bits, em base 36. Só compara o espelho com o que esta versão
// gravou; não protege contra quem quer forjar.
export function hashText(text) {
  let hash = 0x811c9dc5;
  const value = String(text ?? '');
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

// Junta a versão 3 com um espelho que mudou depois dela. A ordem, a seleção,
// as pastas recentes e os campos de cada sessão vêm do espelho, que foi o
// último a ser gravado; as abas vêm da versão 3. Sessão do espelho sem par
// na versão 3 é nova e entra com uma aba. Sessão da versão 3 sem par no
// espelho foi fechada e sai.
export function reconcileStore(model, mirror) {
  const byMirror = new Map();
  for (const session of model.sessions) {
    const key = mirrorId(session);
    if (key != null && !byMirror.has(key)) byMirror.set(key, session);
  }
  const matched = mirror.sessions.map((entry) => (entry.id != null ? byMirror.get(entry.id) || null : null));
  const used = new Set();
  const tags = new Set();
  matched.forEach((session) => {
    if (!session || used.has(session)) return;
    used.add(session);
    session.terminals.forEach((terminal) => tags.add(terminal.id));
  });
  const kept = new Set();
  const sessions = [];
  let dropped = 0;
  mirror.sessions.forEach((entry, index) => {
    const session = matched[index];
    if (session && !kept.has(session)) {
      kept.add(session);
      const fields = {};
      for (const field of MIRROR_FIELDS) if (field !== 'id' && field in entry) fields[field] = entry[field];
      sessions.push({ ...session, ...fields, id: session.id, terminals: session.terminals, activeTerminalId: session.activeTerminalId });
      return;
    }
    // Tag de sessão nova que colide com uma aba que continua: não abre duas
    // abas com a mesma tag, e a leitura deixa de ser inteira.
    if (entry.id != null && (tags.has(entry.id) || session)) { dropped += 1; return; }
    if (entry.id != null) tags.add(entry.id);
    sessions.push(entry);
  });
  const selected = mirror.selectedId != null ? byMirror.get(mirror.selectedId) : null;
  return {
    ...model,
    sessions,
    selectedId: selected && kept.has(selected) ? selected.id : mirror.selectedId,
    recent: mirror.recent,
    dropped: model.dropped + mirror.dropped + dropped,
    reconciled: true,
  };
}

const READABLE = new Set(['v1', 'v2']);

// Lê as duas chaves e decide a fonte. `current` é o texto da chave da versão
// 3 e `legacy` o da chave de antes. A chave de antes com a versão 3 é de uma
// compilação de teste da 0.8 que gravava ali, e migra para a chave nova.
export function readStores({ current = null, legacy = null } = {}) {
  const now = parseStore(current);
  const old = parseStore(legacy);
  // Na chave nova só cabe a versão 3: qualquer outra versão é de quem este
  // código não conhece.
  const nowUnknown = now.format === 'unknown' || READABLE.has(now.format);
  const unknown = nowUnknown || old.format === 'unknown';
  const corrupt = now.format === 'corrupt' || old.format === 'corrupt';
  let result;
  // Espelho na versão 1 não tem ids e não diz quem fechou o quê: a versão 3
  // fica como está, e a leitura não conta como inteira.
  let ambiguous = false;
  if (old.format === 'v3') result = { ...old, migrated: true };
  else if (now.format === 'v3') {
    if (old.format === 'v2' && hashText(legacy) !== now.mirror) result = reconcileStore(now, old);
    else {
      ambiguous = old.format === 'v1';
      result = now;
    }
  } else if (READABLE.has(old.format)) result = old;
  else result = emptyStore(old.format === 'empty' ? now.format : old.format);
  const format = unknown ? 'unknown' : result.format === 'empty' && corrupt ? 'corrupt' : result.format;
  return { ...result, format, trusted: !unknown && !corrupt && !ambiguous && !result.dropped, current, legacy };
}
