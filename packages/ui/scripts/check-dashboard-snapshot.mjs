// SPDX-License-Identifier: Apache-2.0
// Retrato que a pagina manda ao Inicio do aplicativo e o pedido que a casca
// faz ao abrir o terminal. O retrato leva so o que a tela usa, sem e-mail, e
// o pedido vale uma vez por id.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const mocks = {
  native: 'export const invoke=async()=>null;',
  'agent-profiles-demo': 'export const demoProfiles=()=>[];export const demoProfilesEnabled=()=>false;',
};

async function load(entry) {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
    bundle: true, write: false, format: 'cjs', external: ['react', 'react-dom', 'lucide-react'],
    plugins: [{ name: 'snapshot-boundaries', setup(api) {
      api.onResolve({ filter: /\.svg\?raw$/ }, ({ path }) => ({ path, namespace: 'glyph' }));
      api.onLoad({ filter: /.*/, namespace: 'glyph' }, () => ({ contents: 'export default "<svg></svg>";', loader: 'js' }));
      api.onResolve({ filter: /\.(js|jsx)$/ }, ({ path }) => {
        const key = path.split('/').at(-1).replace(/\.jsx?$/, '');
        if (mocks[key]) return { path: key, namespace: 'fixture' };
      });
      api.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: mocks[path], loader: 'js' }));
    } }],
  });
  const window = { __CIALAI_SHELL__: null };
  const context = vm.createContext({ module: { exports: {} }, exports: {}, require, console, window,
    document: { documentElement: { lang: 'pt-BR', dataset: {} } }, localStorage: { getItem: () => null, setItem: () => {} }, navigator: { language: 'pt-BR' } });
  vm.runInContext(bundle.outputFiles[0].text, context);
  return { exports: context.module.exports, window };
}

const { exports: snapshot } = await load('../src/mobile/dashboard-snapshot.js');
const { exports: shell, window } = await load('../src/lib/shell.js');

const profiles = [
  { id: 'codex', agent: 'codex', label: 'Codex', plan: 'plus', active: true, account: 'pessoa@exemplo.com', usage: {
    status: { kind: 'ok' }, fetchedAtMs: 1000, headlineId: 'session', weeklyId: 'weekly',
    windows: [
      { id: 'session', label: 'session', usedFraction: 0.19, resetsAtMs: 5000, durationMs: 18_000_000 },
      { id: 'weekly', label: 'duration', usedFraction: 1.4, resetsAtMs: 9000, durationMs: 604_800_000 },
      { id: 'sem-numero', label: 'x' },
    ] } },
  { id: 'claude-trabalho', agent: 'claude', label: 'Trabalho', needsLogin: true, account: 'outra@exemplo.com' },
  { id: 'outro', agent: 'gemini', label: 'Fora' },
];

test('o retrato leva contas, janelas, projetos e sessoes sem o e-mail', () => {
  const result = JSON.parse(JSON.stringify(snapshot.buildDashboardSnapshot({
    accounts: profiles,
    repos: { roots: [], repos: [{ name: 'psicoapp', path: '/home/pessoa/Projects/psicoapp', root: '~/Projects' }, { name: 'sem caminho' }] },
    sessions: [{ id: 's1', name: 'psicoapp', cwd: '/home/pessoa/Projects/psicoapp', status: 'running', activity: { agent: 'codex' } }, { id: 2 }],
    now: 42,
  })));
  assert.equal(result.type, 'dashboard');
  assert.equal(result.at, 42);
  assert.doesNotMatch(JSON.stringify(result), /exemplo\.com/);
  assert.deepEqual(result.accounts.map((account) => [account.id, account.state]), [['codex', 'ok'], ['claude-trabalho', 'needsLogin']]);
  const [codex] = result.accounts;
  assert.equal(codex.plan, 'plus');
  assert.equal(codex.windows.length, 2, 'janela sem numero fica de fora');
  assert.deepEqual(codex.windows.map((window) => [window.id, window.usedFraction, window.headline, window.weekly]),
    [['session', 0.19, true, false], ['weekly', 1, false, true]]);
  assert.deepEqual(result.projects, [{ name: 'psicoapp', path: '/home/pessoa/Projects/psicoapp', root: '~/Projects' }]);
  const pink = { light: { base: '#E23B84' }, dark: { base: '#FF7AB2' } };
  assert.deepEqual(result.sessions.map(({ tone, ...session }) => session), [{ id: 's1', name: 'psicoapp', cwd: '/home/pessoa/Projects/psicoapp', status: 'running', agent: 'codex',
    color: null, icon: null, attention: null, turn: null, viewed: false, badge: null }]);
  assert.deepEqual(result.badges, {}, 'sem imagens prontas o retrato nao leva nenhuma');
  assert.deepEqual([result.sessions[0].tone.light.base, result.sessions[0].tone.dark.base], [pink.light.base, pink.dark.base], 'sem cor o tom e o rosa');
  assert.equal(codex.weeklyState, 'available');
  assert.equal(result.accounts[1].weeklyState, 'unknown', 'login pendente nao vira 0% nem sem limite');
});

test('cada sessao leva cor, icone, atencao e a vez do agente; so o que a casca usa', () => {
  const result = JSON.parse(JSON.stringify(snapshot.buildDashboardSnapshot({
    sessions: [
      { id: 'a', name: 'site', cwd: '/p', status: 'running', color: 'verde', icon: 'rocket',
        attention: { kind: 'bell', message: 'Pediu atenção', at: 77 }, agentTurn: { state: 'waiting', waitingFor: 'permission', sinceMs: 5 } },
      { id: 'b', cwd: '/p', status: 'running', color: 'inexistente', icon: '../x', attention: { kind: 'exited', message: 'saiu', at: 9 }, agentTurn: { state: 'pensando' } },
      { id: 'c', cwd: '/p', status: 'running', attention: { kind: 'notify', message: 'x'.repeat(400), at: 10 } },
    ],
    viewed: (session) => session.id === 'b',
  })));
  const [site, other, long] = result.sessions;
  assert.equal(site.color, 'verde');
  assert.equal(site.tone.light.base.toLowerCase(), '#1f9d5b');
  assert.match(site.tone.light.text, /^#[0-9a-f]{6}$/i);
  assert.equal(site.icon, 'rocket');
  assert.deepEqual(site.attention, { kind: 'bell', at: 77, message: 'Pediu atenção' });
  assert.deepEqual(site.turn, { state: 'waiting', waitingFor: 'permission' });
  assert.equal(site.viewed, false);
  assert.deepEqual([other.color, other.icon, other.attention, other.turn, other.viewed], [null, null, null, null, true],
    'cor e icone desconhecidos, saida do processo e estado estranho ficam de fora');
  assert.equal(long.attention.message.length, snapshot.ATTENTION_TEXT_MAX);
});

test('a imagem do aviso vai uma vez por chave, e cada sessao aponta a dela so quando ela veio', () => {
  const png = 'iVBORw0KGgoAAAA';
  const result = snapshot.buildDashboardSnapshot({
    sessions: [
      { id: 'a', cwd: '/p', status: 'running', color: 'azul' },
      { id: 'b', cwd: '/p', status: 'running', color: 'azul' },
      { id: 'c', cwd: '/p', status: 'running', color: 'verde' },
      { id: 'd', cwd: '/p', status: 'running' },
    ],
    badges: { byId: { a: 'terminal:#1a4fa0', b: 'terminal:#1a4fa0', c: 'rocket:#1f9d5b', d: 'terminal:#e23b84' }, badges: { 'terminal:#1a4fa0': png, 'rocket:#1f9d5b': png } },
  });
  assert.deepEqual(result.sessions.map((session) => session.badge), ['terminal:#1a4fa0', 'terminal:#1a4fa0', 'rocket:#1f9d5b', null], 'chave sem imagem fica nula');
  assert.deepEqual(Object.keys(result.badges), ['terminal:#1a4fa0', 'rocket:#1f9d5b']);
});

test('o semanal de cada conta vem nos tres estados da Barra de IA', () => {
  const usage = (windows, weeklyId = 'weekly', status = 'ok') => ({ status: { kind: status }, fetchedAtMs: 1, headlineId: 'session', weeklyId, windows });
  const session = { id: 'session', label: 'session', usedFraction: 0.2, durationMs: 18_000_000 };
  const states = snapshot.buildDashboardSnapshot({ accounts: [
    { id: 'zero', agent: 'claude', usage: usage([session, { id: 'weekly', label: 'weeklyAll', usedFraction: 0 }]) },
    { id: 'mensal', agent: 'codex', usage: usage([session, { id: 'weekly', label: 'duration', usedFraction: 0.4, durationMs: 30 * 86_400_000 }]) },
    { id: 'sem', agent: 'codex', usage: usage([session], null) },
    { id: 'erro', agent: 'codex', usage: { status: { kind: 'error' } } },
    { id: 'lendo', agent: 'claude', usage: { status: { kind: 'ok' } } },
    { id: 'livre', agent: 'claude', usage: { status: { kind: 'unsupported' }, windows: [] } },
  ] }).accounts.map((account) => [account.id, account.weeklyState]);
  assert.deepEqual(states, [['zero', 'available'], ['mensal', 'none'], ['sem', 'none'], ['erro', 'unknown'], ['lendo', 'unknown'], ['livre', 'none']]);
});

test('o agente da sessao chega pelo nome que o computador mostra e o projeto do Windows tem nome', () => {
  const result = snapshot.buildDashboardSnapshot({
    repos: { repos: [{ path: 'C:\\Users\\pessoa\\proj\\' }] },
    sessions: [
      { id: 'a', cwd: '/p', status: 'running', activity: { agent: 'Claude Code' } },
      { id: 'b', cwd: '/p', status: 'running', activity: { agent: null, foreground: { agent: 'Codex' } } },
      { id: 'c', cwd: '/p', status: 'running', activity: { agent: 'Gemini' } },
      { id: 'd', cwd: '/p', status: 'running' },
    ],
  });
  assert.deepEqual(result.sessions.map((session) => session.agent), ['claude', 'codex', null, null]);
  assert.equal(result.projects[0].name, 'proj');
});

test('integracoes ausentes viram listas vazias e os limites valem', () => {
  const empty = snapshot.buildDashboardSnapshot({ accounts: null, repos: null, sessions: undefined, now: 1 });
  assert.deepEqual([empty.accounts, empty.projects, empty.sessions].map((list) => list.length), [0, 0, 0]);
  assert.equal(empty.recent.length, 0);
  const many = snapshot.buildDashboardSnapshot({ repos: { repos: Array.from({ length: 900 }, (_, index) => ({ name: `p${index}`, path: `/p${index}` })) } });
  assert.equal(many.projects.length, snapshot.DASHBOARD_LIMITS.projects);
});

test('o retrato nativo preserva o apelido de padroes e nomeados sem mudar a caixa', () => {
  const result = snapshot.buildDashboardSnapshot({ accounts: [
    { id: 'codex', agent: 'codex', label: 'Minha eQUIPE', alias: 'Minha eQUIPE' },
    { id: 'claude-work', agent: 'claude', label: 'Pessoal e Trabalho', alias: 'Pessoal e Trabalho' },
  ] });
  assert.deepEqual([...result.accounts.map((account) => account.label)], ['Minha eQUIPE', 'Pessoal e Trabalho']);
});

test('as pastas recentes do telefone seguem na ordem, sem vazios e com limite', () => {
  const recent = ['/p/nova', '', 42, '/p/velha', ...Array.from({ length: 20 }, (_, index) => `/r${index}`)];
  const result = snapshot.buildDashboardSnapshot({ recent, now: 1 });
  assert.equal(result.recent.length, snapshot.DASHBOARD_LIMITS.recent);
  assert.deepEqual([...result.recent.slice(0, 3)], ['/p/nova', '/p/velha', '/r0']);
});

test('o pedido da casca vale uma vez por id', () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  window.__CIALAI_SHELL__ = { intent: { id: 'i1', kind: 'new-session', cwd: '/p' } };
  assert.deepEqual({ ...shell.takeShellIntent(storage) }, { id: 'i1', kind: 'new-session', cwd: '/p' });
  assert.equal(shell.takeShellIntent(storage), null, 'recarregar nao repete o pedido');
  window.__CIALAI_SHELL__ = { intent: { id: 'i3', kind: 'pick-project' } };
  assert.deepEqual({ ...shell.takeShellIntent(storage) }, { id: 'i3', kind: 'pick-project' });
  window.__CIALAI_SHELL__ = { intent: { id: 'i2', kind: 'apagar-tudo' } };
  assert.equal(shell.takeShellIntent(storage), null);
  window.__CIALAI_SHELL__ = {};
  assert.equal(shell.takeShellIntent(storage), null);
});

test('o pedido que chega com a pagina aberta, como o toque num aviso, vale uma vez e avisa quem espera', () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  window.__CIALAI_SHELL__ = { theme: 'dark' };
  let avisos = 0;
  const parar = shell.onShellIntent(() => { avisos += 1; });
  shell.receiveShellMessage({ type: 'intent', intent: { id: 'aviso-1', kind: 'session', sessionId: 's1' } });
  assert.equal(avisos, 1);
  assert.equal(window.__CIALAI_SHELL__.theme, 'dark', 'o resto do bootstrap fica');
  assert.deepEqual({ ...shell.takeShellIntent(storage) }, { id: 'aviso-1', kind: 'session', sessionId: 's1' });
  assert.equal(shell.takeShellIntent(storage), null, 'o mesmo aviso nao abre duas vezes');
  shell.receiveShellMessage({ type: 'intent', intent: { id: 'x', kind: 'apagar-tudo' } });
  shell.receiveShellMessage({ type: 'intent' });
  assert.equal(avisos, 1, 'pedido fora do formato nao avisa');
  parar();
  shell.receiveShellMessage({ type: 'intent', intent: { id: 'aviso-2', kind: 'profiles' } });
  assert.equal(avisos, 1, 'quem parou de ouvir nao recebe');
  window.__CIALAI_SHELL__ = {};
});

// ── sessão com várias abas ──────────────────────────────────────────────
// A casca valida cada campo conhecido e derruba o retrato inteiro num formato
// errado; `terminals` é campo novo e opcional. Os tipos de cada item espelham
// os da sessão, para a validação nativa ser a mesma.
const TERMINAL_STATES = ['approval', 'error', 'working', 'running', 'fresh', 'idle'];
function assertSessionShape(session) {
  for (const key of ['id', 'name', 'cwd', 'status']) assert.equal(typeof session[key], 'string', key);
  assert.ok([null, 'codex', 'claude'].includes(session.agent));
  if (session.attention !== null) {
    assert.ok(['bell', 'notify', 'finished'].includes(session.attention.kind));
    assert.equal(typeof session.attention.at, 'number');
    assert.ok(session.attention.message.length <= snapshot.ATTENTION_TEXT_MAX);
  }
  if (session.turn !== null) {
    assert.ok(['busy', 'waiting', 'done', 'idle'].includes(session.turn.state));
    assert.ok(session.turn.waitingFor === null || session.turn.waitingFor.length <= 40);
  }
  assert.equal(typeof session.viewed, 'boolean');
}
function terminal(id, extra = {}) {
  return { id, sessionId: 'multi', status: 'running', cwd: '/p/cialai', title: '', customTitle: false, attention: null, agentTurn: null, activity: null, ...extra };
}

test('sessão de um terminal sai igual, com ou sem a lista de terminais, e sem os campos novos', () => {
  const single = { id: 's1', name: 'psicoapp', cwd: '/p', status: 'running', activity: { agent: 'codex' }, attention: { kind: 'bell', message: 'Pediu atenção.', at: 7 }, agentTurn: { state: 'waiting', waitingFor: 'permission' } };
  const plain = JSON.parse(JSON.stringify(snapshot.buildDashboardSnapshot({ sessions: [single], now: 1, viewed: () => true })));
  const wrapped = JSON.parse(JSON.stringify(snapshot.buildDashboardSnapshot({ sessions: [{ ...single, terminals: [{ ...single, sessionId: 's1' }], activeTerminalId: 's1' }], now: 1, viewed: () => true })));
  assert.deepEqual(wrapped, plain);
  assert.deepEqual(Object.keys(plain.sessions[0]), ['id', 'name', 'cwd', 'status', 'agent', 'color', 'tone', 'icon', 'attention', 'turn', 'viewed', 'badge']);
  assert.equal(plain.sessions[0].attention.message, 'Pediu atenção.', 'sem abas, a mensagem não muda');
});

test('sessão com várias abas leva o resumo da mais urgente e um item por aba', () => {
  const tabs = [
    terminal('multi', { title: 'Abas na sessão', customTitle: true, activity: { agent: 'Claude Code' }, agentTurn: { state: 'busy' } }),
    terminal('t_codex', { activity: { agent: 'Codex' }, agentTurn: { state: 'waiting', waitingFor: 'permission' }, attention: { kind: 'notify', message: 'Codex precisa de aprovação.', at: 42 } }),
    terminal('t_shell', { status: 'exited', activity: null }),
  ];
  const result = JSON.parse(JSON.stringify(snapshot.buildDashboardSnapshot({
    sessions: [{ id: 'multi', name: 'cialai', cwd: '/p/cialai', terminals: tabs, activeTerminalId: 'multi' }],
    viewed: (target) => target.id === 'multi',
  })));
  const [session] = result.sessions;
  assertSessionShape(session);
  assert.equal(session.terminalId, 't_codex', 'a aprovação passa na frente do trabalho');
  assert.deepEqual([session.status, session.agent], ['running', 'codex']);
  assert.deepEqual(session.turn, { state: 'waiting', waitingFor: 'permission' });
  assert.equal(session.attention.message, 'Codex precisa de aprovação na aba Codex', 'o aviso diz qual aba');
  assert.equal(session.attention.at, 42);
  assert.equal(session.viewed, false, 'olhar outra aba não conta como ver a que pede aprovação');
  assert.deepEqual(session.terminals, [
    { id: 'multi', title: 'Abas na sessão', status: 'running', agent: 'claude', state: 'working', attention: null, turn: { state: 'busy', waitingFor: null }, viewed: true, active: true },
    { id: 't_codex', title: 'Codex', status: 'running', agent: 'codex', state: 'approval', attention: { kind: 'notify', at: 42, message: 'Codex precisa de aprovação.' }, turn: { state: 'waiting', waitingFor: 'permission' }, viewed: false, active: false },
    { id: 't_shell', title: 'cialai', status: 'exited', agent: null, state: 'idle', attention: null, turn: null, viewed: false, active: false },
  ]);
  for (const item of session.terminals) {
    assertSessionShape({ ...item, name: item.title, cwd: '' });
    assert.ok(TERMINAL_STATES.includes(item.state));
    assert.equal(typeof item.active, 'boolean');
  }
});

test('a lista de abas tem limite e os textos seguem o limite dos campos da sessão', () => {
  const tabs = Array.from({ length: 40 }, (_, index) => terminal(index ? `t_${index}` : 'multi', { title: 'x'.repeat(900), customTitle: true, attention: index === 3 ? { kind: 'bell', message: 'y'.repeat(400), at: 9 } : null }));
  const [session] = snapshot.buildDashboardSnapshot({ sessions: [{ id: 'multi', name: 'cialai', cwd: '/p/cialai', terminals: tabs, activeTerminalId: 'multi' }] }).sessions;
  assert.equal(snapshot.DASHBOARD_LIMITS.terminals, 16);
  assert.equal(session.terminals.length, 16);
  assert.ok(session.terminals.every((item) => item.title.length === snapshot.DASHBOARD_LIMITS.text));
  assert.equal(session.terminalId, 't_3', 'a aba com sino é a mais urgente');
  assert.equal(session.attention.message.length, snapshot.ATTENTION_TEXT_MAX);
  assert.equal(session.terminals[3].attention.message.length, snapshot.ATTENTION_TEXT_MAX);
});

test('aviso sem mensagem segue vazio com várias abas, para a casca usar o texto dela', () => {
  const tabs = [terminal('multi'), terminal('t_bell', { attention: { kind: 'bell', message: '', at: 5 } })];
  const [session] = snapshot.buildDashboardSnapshot({ sessions: [{ id: 'multi', name: 'cialai', cwd: '/p/cialai', terminals: tabs, activeTerminalId: 'multi' }] }).sessions;
  assert.equal(session.terminalId, 't_bell');
  assert.deepEqual({ ...session.attention }, { kind: 'bell', at: 5, message: '' });
});

test('a aba mais urgente entra na lista mesmo além do limite, no lugar da última', () => {
  const tabs = Array.from({ length: 30 }, (_, index) => terminal(index ? `t_${index}` : 'multi', index === 25 ? { activity: { agent: 'Codex' }, agentTurn: { state: 'waiting', waitingFor: 'permission' } } : {}));
  const [session] = snapshot.buildDashboardSnapshot({ sessions: [{ id: 'multi', name: 'cialai', cwd: '/p/cialai', terminals: tabs, activeTerminalId: 'multi' }] }).sessions;
  assert.equal(session.terminalId, 't_25');
  assert.equal(session.terminals.length, snapshot.DASHBOARD_LIMITS.terminals);
  assert.deepEqual(session.terminals.map((item) => item.id), ['multi', ...Array.from({ length: 14 }, (_, index) => `t_${index + 1}`), 't_25']);
  assert.equal(session.terminals.at(-1).state, 'approval');
  // Dentro do limite, nada muda de lugar.
  const early = tabs.map((entry, index) => (index === 25 ? terminal('t_25') : index === 4 ? { ...tabs[25], id: 't_4' } : entry));
  const [inside] = snapshot.buildDashboardSnapshot({ sessions: [{ id: 'multi', name: 'cialai', cwd: '/p/cialai', terminals: early, activeTerminalId: 'multi' }] }).sessions;
  assert.equal(inside.terminalId, 't_4');
  assert.deepEqual(inside.terminals.map((item) => item.id), ['multi', ...Array.from({ length: 15 }, (_, index) => `t_${index + 1}`)]);
});

// Fechar em outro cliente nao e falha: a aba ou a sessao encerrada a pedido
// sai do retrato, e a casca entende o que sumiu como fechado por alguem, sem
// aviso de fim nem de falha.
test('aba ou sessão encerrada a pedido não aparece no retrato, nem como falha', () => {
  const asked = { status: 'exited', exitCode: 0, exitRequested: true, activity: null };
  const tabs = [
    terminal('multi', { activity: { agent: 'Claude Code' } }),
    terminal('t_fechada', asked),
  ];
  const single = { id: 'so', name: 'so', cwd: '/p/so', ...asked };
  const failed = { id: 'falhou', name: 'falhou', cwd: '/p/falhou', status: 'exited', exitCode: 1, activity: null };
  const result = JSON.parse(JSON.stringify(snapshot.buildDashboardSnapshot({
    sessions: [{ id: 'multi', name: 'cialai', cwd: '/p/cialai', terminals: tabs, activeTerminalId: 't_fechada' }, single, failed],
  })));
  assert.deepEqual(result.sessions.map((session) => session.id), ['multi', 'falhou'], 'a sessão fechada a pedido some, a que falhou fica');
  const [multi] = result.sessions;
  assert.equal(multi.terminals, undefined, 'sobra uma aba: a sessão sai como sessão de um terminal');
  assert.equal(multi.status, 'running');
  const both = JSON.parse(JSON.stringify(snapshot.buildDashboardSnapshot({
    sessions: [{ id: 'multi', name: 'cialai', cwd: '/p/cialai', terminals: [...tabs, terminal('t_viva')], activeTerminalId: 'multi' }],
  })));
  assert.deepEqual(both.sessions[0].terminals.map((item) => item.id), ['multi', 't_viva']);
  assert.ok(both.sessions[0].terminals.every((item) => item.state !== 'error'));
});
