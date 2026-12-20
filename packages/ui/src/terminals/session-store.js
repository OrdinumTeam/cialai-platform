// SPDX-License-Identifier: Apache-2.0
// Formato das sessões guardadas no armazenamento do webview, em
// `cialai_terminals` no computador e `cialai_terminals_phone` no celular.
//
// Versão 3: cada sessão leva a lista ordenada de terminais, com `id`, que é a
// tag, `title`, `customTitle` e o agente pedido na criação, e
// `activeTerminalId`. A versão 2 tinha um terminal por sessão, de tag igual ao
// id da sessão; a conversão mantém essa tag, e por ela o histórico e a
// retomada continuam sem renomear arquivo nenhum no disco.
//
// Leitura tolerante: uma entrada inválida sai sozinha e as outras abrem. Uma
// versão que este código não conhece volta como `unknown`, e quem grava nunca
// escreve por cima dela.
//
// Conta pura, sem armazenamento nem relógio, para o teste exercer só a regra.

export const STORE_VERSION = 3;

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
  return { version: STORE_VERSION, sessions: [], selectedId: null, recent: [], format, raw: null, dropped: 0 };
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

// Lê o texto guardado. `format` diz de onde veio: `v3`, `v2`, `v1`, `empty`
// sem nada guardado ou ilegível, e `unknown` numa versão que este código não
// conhece. `raw` é o texto lido, para a cópia de segurança da versão 2.
export function parseStore(raw) {
  if (raw == null) return emptyStore();
  let parsed;
  try { parsed = JSON.parse(raw); } catch (_error) { return { ...emptyStore(), raw }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...emptyStore(), raw };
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
    return { version: STORE_VERSION, sessions, selectedId, recent: recentOf(parsed), format: 'v3', raw, dropped };
  }
  if (parsed.version === 2) {
    const list = Array.isArray(parsed.sessions) ? parsed.sessions : [];
    const sessions = list.map(convertedSession).filter(Boolean);
    return { version: STORE_VERSION, sessions, selectedId, recent: recentOf(parsed), format: 'v2', raw, dropped: list.length - sessions.length };
  }
  // Formato da grade antiga: so as pastas. Viram sessoes sem nome proprio.
  if (parsed.version === 1) {
    const panels = Array.isArray(parsed.panels) ? parsed.panels : [];
    const sessions = panels.filter((panel) => panel && typeof panel.cwd === 'string').map((panel) => convertedSession({ cwd: panel.cwd })).filter(Boolean);
    return { version: STORE_VERSION, sessions, selectedId: null, recent: recentOf(parsed), format: 'v1', raw, dropped: 0 };
  }
  if ('version' in parsed) return { ...emptyStore('unknown'), raw };
  return { ...emptyStore(), raw };
}

// O que vai para o armazenamento, sem os campos de leitura.
export function storeText({ sessions, selectedId, recent }) {
  return JSON.stringify({ version: STORE_VERSION, sessions, selectedId, recent });
}
