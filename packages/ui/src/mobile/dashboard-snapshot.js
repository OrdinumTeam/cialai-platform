// SPDX-License-Identifier: Apache-2.0
// Retrato do computador para o Inicio do aplicativo. A tela inicial e nativa
// e nao alcanca a ponte do computador; enquanto o terminal esta aberto, a
// pagina manda a casca o que ela ja le: contas e uso dos agentes, pastas de
// projeto e sessoes. A casca guarda o ultimo retrato por computador e mostra
// a idade dele. O e-mail das contas nao sai da pagina.
//
// Cada sessao leva tambem o tom ja resolvido, o icone e o que pede atencao:
// o sino, o aviso do terminal, o processo que terminou e a vez do agente. A
// casca transforma a mudanca desses campos em aviso local, com o nome e a cor
// da sessao. `viewed` diz que a pessoa esta olhando aquela sessao no celular,
// e ai nao ha aviso.
//
// `badges` leva a imagem de cada sessao para o aviso, desenhada em
// `notice-badges.js`: cada sessao aponta a chave da dela em `badge`, e cada
// imagem vai uma vez so. Sem imagem pronta, `badge` fica nulo.
//
// Aba ou sessao encerrada a pedido, por `pty_kill` aqui ou em outro cliente,
// sai do retrato: para a casca, o que some do retrato foi fechado por alguem e
// nao vira aviso, nem de falha nem de fim.
//
// Sessao com mais de um terminal leva tambem `terminals`, um item por aba, e
// `terminalId`, a tag do terminal cujo estado os campos da sessao levam: o
// mais urgente, o mesmo do card. Sessao de um terminal sai igual a antes, sem
// os dois campos. A casca antiga ignora campo desconhecido; nenhum campo que
// ja existia muda de formato.
import { headlineWindow, readingState, weeklyWindow } from '../terminals/ui/AgentProfiles.jsx';
import { windowLabel } from '../notch/copy.js';
import { weeklyState } from '../notch/model.js';
import { paletteEntry, resolveSessionAccent } from '../terminals/session-accent.js';
import { validIcon } from '../terminals/session-icons.js';
import { sessionSummary, sessionTerminals, terminalState } from '../terminals/session-terminals.js';
import { tabTitle } from '../terminals/terminal-tabs.js';
import { translate } from '../shared/i18n.js';

export const DASHBOARD_LIMITS = Object.freeze({ accounts: 20, windows: 8, projects: 400, sessions: 100, recent: 10, text: 512, terminals: 16 });
const AGENTS = new Set(['codex', 'claude']);
// O computador nomeia o agente da sessao como o mostra, "Claude Code" ou
// "Codex"; o retrato leva o id do contrato.
const SESSION_AGENTS = Object.freeze({ codex: 'codex', claude: 'claude', 'claude code': 'claude' });
const sessionAgent = (activity) => SESSION_AGENTS[String(activity?.agent || activity?.foreground?.agent || '').toLowerCase()] || null;

const clip = (value) => (typeof value === 'string' ? value.slice(0, DASHBOARD_LIMITS.text) : '');
const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
// Sino, aviso do terminal e fim de processo. Encerramento e erro ja viram
// aviso pelo estado da sessao.
const ATTENTION_KINDS = new Set(['bell', 'notify', 'finished']);
const TURN_STATES = new Set(['busy', 'waiting', 'done', 'idle']);
export const ATTENTION_TEXT_MAX = 160;

// Semanal de uma conta nos tres estados da Barra de IA. Sem leitura vira
// `unknown`; conta sem medicao de limite, `none`. Nunca 0% por falta de dado.
function weeklyKind(profile, state) {
  if (state === 'unmetered') return 'none';
  if (state !== 'ok' && state !== 'stale') return 'unknown';
  return weeklyState({ ...profile.usage, status: { kind: state } }).kind;
}

function toneOf(color) {
  const accent = resolveSessionAccent(color);
  return {
    light: { base: accent.light.base, text: accent.light.text },
    dark: { base: accent.dark.base, text: accent.dark.text },
  };
}

function attentionOf(session) {
  const attention = session.attention;
  if (!attention || !ATTENTION_KINDS.has(attention.kind) || finite(attention.at) === null) return null;
  return { kind: attention.kind, at: attention.at, message: clip(attention.message || '').slice(0, ATTENTION_TEXT_MAX) };
}

function turnOf(session) {
  const turn = session.agentTurn;
  if (!turn || !TURN_STATES.has(turn.state)) return null;
  return { state: turn.state, waitingFor: turn.waitingFor ? clip(String(turn.waitingFor)).slice(0, 40) : null };
}

const agentLabel = (kind) => translate(`terminal.profiles.agent.${kind}`);
// Encerrado a pedido de alguem, aqui ou em outro cliente.
const closedOnRequest = (terminal) => terminal?.status === 'exited' && Boolean(terminal.exitRequested);
const titleOf = (terminal, session) => clip(tabTitle(terminal, { cwd: session.cwd, agentLabel }));

// O aviso de uma sessao com varias abas diz qual aba. O ponto final da
// mensagem sai para a frase continuar, e o limite e o mesmo da atencao. Sem
// mensagem, fica vazia, para a casca usar o texto proprio do tipo.
function attentionInTab(attention, tab) {
  if (!attention || !tab || !attention.message) return attention;
  const message = translate('terminal.phone.noticeInTab', { message: attention.message.replace(/[.。]+$/u, ''), tab });
  return { ...attention, message: message.slice(0, ATTENTION_TEXT_MAX) };
}

// Um item por aba, na ordem da fileira, com os mesmos tipos dos campos da
// sessao. `state` e a ordem de urgencia: approval, error, working, running,
// fresh ou idle.
function terminalView(terminal, session, viewed) {
  return {
    id: clip(String(terminal.id || '')),
    title: titleOf(terminal, session),
    status: clip(terminal.status || ''),
    agent: sessionAgent(terminal.activity),
    state: terminalState(terminal),
    attention: attentionOf(terminal),
    turn: turnOf(terminal),
    viewed: Boolean(viewed(terminal)),
    active: terminal.id === session.activeTerminalId,
  };
}

// As primeiras abas ate o limite, na ordem da fileira. A aba resumida em
// `terminalId` entra sempre: a casca avisa por item, e a mais urgente nao
// pode ficar sem aviso por estar alem do corte. Fora da lista, ela toma o
// lugar do ultimo item, e o resto segue na ordem.
function shownTerminals(terminals, summary) {
  const shown = terminals.slice(0, DASHBOARD_LIMITS.terminals);
  if (summary && !shown.includes(summary) && terminals.includes(summary)) shown[shown.length - 1] = summary;
  return shown;
}

function accountView(profile) {
  const usage = profile.usage || null;
  const state = readingState(profile);
  const headline = headlineWindow(usage);
  const weekly = weeklyWindow(usage);
  const windows = (Array.isArray(usage?.windows) ? usage.windows : [])
    .filter((window) => finite(window.usedFraction) !== null)
    .slice(0, DASHBOARD_LIMITS.windows)
    .map((window) => ({
      id: clip(String(window.id || '')),
      label: clip(windowLabel(window)),
      usedFraction: Math.min(1, Math.max(0, window.usedFraction)),
      resetsAtMs: finite(window.resetsAtMs),
      durationMs: finite(window.durationMs),
      headline: window === headline,
      weekly: window === weekly,
    }));
  return {
    id: clip(profile.id),
    agent: profile.agent,
    label: clip(profile.label || ''),
    plan: profile.plan ? clip(profile.plan) : null,
    active: Boolean(profile.active),
    state,
    fetchedAtMs: finite(usage?.fetchedAtMs),
    windows,
    weeklyState: weeklyKind(profile, state),
  };
}

// Monta o retrato a partir das respostas da ponte. Tudo o que falta vira
// lista vazia: uma integracao fora do ar nao derruba as outras.
export function buildDashboardSnapshot({ accounts, repos, sessions, recent, now = Date.now(), viewed = () => false, badges = null }) {
  const badgeOf = (id) => (typeof badges?.byId?.[id] === 'string' && badges.badges?.[badges.byId[id]] ? badges.byId[id] : null);
  return {
    type: 'dashboard',
    at: now,
    accounts: (Array.isArray(accounts) ? accounts : [])
      .filter((profile) => profile && typeof profile.id === 'string' && AGENTS.has(profile.agent))
      .slice(0, DASHBOARD_LIMITS.accounts)
      .map(accountView),
    projects: (Array.isArray(repos?.repos) ? repos.repos : [])
      .filter((repo) => repo && typeof repo.path === 'string' && repo.path)
      .slice(0, DASHBOARD_LIMITS.projects)
      .map((repo) => ({ name: clip(repo.name || repo.path.split(/[\\/]/).filter(Boolean).at(-1) || repo.path), path: clip(repo.path), root: clip(repo.root || '') })),
    sessions: (Array.isArray(sessions) ? sessions : [])
      .filter((session) => session && typeof session.id === 'string' && typeof session.cwd === 'string')
      .filter((session) => { const list = sessionTerminals(session); return !(list.length && list.every(closedOnRequest)); })
      .slice(0, DASHBOARD_LIMITS.sessions)
      .map((session) => {
        // Os campos de estado levam o resumo da sessao: o terminal mais
        // urgente, o mesmo que o card mostra. Com varias abas, `viewed` e o
        // dele: quem olha uma aba nao esta vendo a outra pedir aprovacao.
        const open = sessionTerminals(session).filter((entry) => entry && !closedOnRequest(entry));
        const terminal = (Array.isArray(session.terminals) ? sessionSummary({ terminals: open, activeTerminalId: session.activeTerminalId }) : sessionSummary(session)).terminal || session;
        const terminals = open.filter((entry) => typeof entry.id === 'string' && entry.id);
        const multi = terminals.length > 1;
        const view = {
          id: clip(session.id),
          name: clip(session.name || ''),
          cwd: clip(session.cwd),
          status: clip(terminal.status || ''),
          agent: sessionAgent(terminal.activity),
          color: paletteEntry(session.color)?.id || null,
          tone: toneOf(session.color),
          icon: validIcon(session.icon),
          attention: multi ? attentionInTab(attentionOf(terminal), titleOf(terminal, session)) : attentionOf(terminal),
          turn: turnOf(terminal),
          viewed: Boolean(multi ? viewed(terminal) : viewed(session)),
          badge: badgeOf(session.id),
        };
        if (!multi) return view;
        return {
          ...view,
          terminalId: clip(String(terminal.id)),
          terminals: shownTerminals(terminals, terminal).map((entry) => terminalView(entry, session, viewed)),
        };
      }),
    // Ultimas pastas em que o telefone abriu sessao, a mais nova primeiro.
    recent: (Array.isArray(recent) ? recent : [])
      .filter((path) => typeof path === 'string' && path && path.length <= DASHBOARD_LIMITS.text)
      .slice(0, DASHBOARD_LIMITS.recent),
    badges: badges?.badges && typeof badges.badges === 'object' ? { ...badges.badges } : {},
  };
}
